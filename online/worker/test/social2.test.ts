import { beforeEach, describe, expect, it } from "vitest";
import { route } from "../src/index";
import { Hub, QUEUE_TTL } from "../src/hub";
import { deviceGone } from "../src/party";
import { makeDb } from "./d1shim";
import { b64url } from "../src/util";
import type { WebAuthnApi } from "../src/webauthn";
import type { Env } from "../src/env";

const ORIGIN = "http://localhost:8787";
let pushes: { to: string; body: any }[] = [];

const fakeWa: WebAuthnApi = {
  async registrationOptions() { return { options: {}, challenge: "reg" }; },
  async verifyRegistration({ response }) { return { credentialId: response.id, publicKey: "pk", counter: 0, transports: "" }; },
  async authenticationOptions() { return { options: {}, challenge: "auth" }; },
  async verifyAuthentication() { return { counter: 1 }; },
};

function makeEnv(): Env {
  const hub = {
    idFromName: (n: string) => n,
    get: (n: string) => ({
      fetch: async (_url: string, init?: any) => { pushes.push({ to: n, body: init?.body ? JSON.parse(init.body) : null }); return Response.json({ ok: true }); },
    }),
  };
  return { DB: makeDb(), HUB: hub as any, RP_ID: "localhost", RP_NAME: "t", ORIGINS: ORIGIN, BOOTSTRAP_INVITE: "boot-strap" } as Env;
}

async function call(env: Env, method: string, path: string, body?: unknown, cookie = "") {
  const res = await route(new Request(ORIGIN + path, { method, headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), env, fakeWa)
    .catch((e) => Response.json({ error: e.code }, { status: e.status ?? 500 }));
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}

type U = { cookie: string; id: string; deviceId: string };
let n = 0;
async function signup(env: Env, name: string, invite: string): Promise<U> {
  const o = await call(env, "POST", "/api/auth/register/options", { username: name, invite });
  const v = await call(env, "POST", "/api/auth/register/verify", { cid: o.json.cid, invite, devicePub: b64url(crypto.getRandomValues(new Uint8Array(32))), deviceLabel: "T", displayName: name, response: { id: "cred" + ++n + "xxxx" } });
  expect(v.status).toBe(200);
  return { cookie: v.cookie, id: v.json.user.id, deviceId: v.json.deviceId };
}

/** admin + count others, all friends of the admin */
async function circle(env: Env, names: string[]): Promise<U[]> {
  const admin = await signup(env, names[0], "boot-strap");
  const users = [admin];
  for (const name of names.slice(1)) {
    const inv = await call(env, "POST", "/api/admin/invites", { approve: false }, admin.cookie);
    const u = await signup(env, name, inv.json.code);
    await call(env, "POST", "/api/friends/request", { username: names[0] }, u.cookie);
    await call(env, "POST", "/api/friends/respond", { userId: u.id, accept: true }, admin.cookie);
    users.push(u);
  }
  return users;
}

const blob = "A".repeat(80);
const copies = (...us: U[]) => us.map((u) => ({ device: u.deviceId, blob }));

describe("group chats", () => {
  let env: Env;
  beforeEach(() => { env = makeEnv(); pushes = []; });

  it("only friends can be added, members see each other's keys, everyone gets their own copy", async () => {
    const [a, b, c] = await circle(env, ["anna", "ben", "cara"]);
    expect((await call(env, "POST", "/api/groups", { name: "Crew", members: [c.id] }, b.cookie)).status).toBe(403);
    const g = await call(env, "POST", "/api/groups", { name: "Crew", members: [b.id, c.id] }, a.cookie);
    expect(g.status).toBe(200);
    const list = await call(env, "GET", "/api/groups", undefined, b.cookie);
    expect(list.json.groups[0].members).toHaveLength(3);
    expect(list.json.groups[0].members.every((m: any) => m.devices.length === 1)).toBe(true);
    const missing = await call(env, "POST", `/api/groups/${g.json.id}/messages`, { copies: copies(a, b) }, a.cookie);
    expect(missing.json.error).toBe("devices_changed");
    pushes = [];
    const sent = await call(env, "POST", `/api/groups/${g.json.id}/messages`, { copies: copies(a, b, c) }, a.cookie);
    expect(sent.status).toBe(200);
    expect(pushes.filter((p) => p.body?.type === "msg").map((p) => p.to).sort()).toEqual([a.id, b.id, c.id].sort());
    const got = await call(env, "GET", "/api/messages?conv=" + g.json.id, undefined, c.cookie);
    expect(got.json.messages).toHaveLength(1);
  });

  it("outsiders can neither post nor read, and leaving removes access", async () => {
    const [a, b, c, d] = await circle(env, ["anna", "ben", "cara", "dora"]);
    const g = await call(env, "POST", "/api/groups", { name: "Crew", members: [b.id, c.id] }, a.cookie);
    expect((await call(env, "POST", `/api/groups/${g.json.id}/messages`, { copies: copies(a, b, c) }, d.cookie)).status).toBe(404);
    await call(env, "POST", `/api/groups/${g.json.id}/messages`, { copies: copies(a, b, c) }, a.cookie);
    expect((await call(env, "DELETE", "/api/groups/" + g.json.id, undefined, c.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/groups", undefined, c.cookie)).json.groups).toHaveLength(0);
    expect((await call(env, "GET", "/api/messages?conv=" + g.json.id, undefined, c.cookie)).json.messages).toHaveLength(0);
    await call(env, "DELETE", "/api/groups/" + g.json.id, undefined, a.cookie);
    expect((await call(env, "GET", "/api/groups", undefined, b.cookie)).json.groups).toHaveLength(0);
  });
});

describe("party rooms", () => {
  let env: Env;
  beforeEach(() => { env = makeEnv(); pushes = []; });

  it("holds five people at most", async () => {
    const [a, ...rest] = await circle(env, ["anna", "ben", "cara", "dora", "eli", "finn"]);
    const p = await call(env, "POST", "/api/party", { invite: rest.map((u) => u.id) }, a.cookie);
    for (const u of rest.slice(0, 4)) expect((await call(env, "POST", `/api/party/${p.json.id}/join`, {}, u.cookie)).status).toBe(200);
    const sixth = await call(env, "POST", `/api/party/${p.json.id}/join`, {}, rest[4].cookie);
    expect(sixth.json.error).toBe("party_full");
  });

  it("relays signalling only between joined members, to their joined device", async () => {
    const [a, b, c] = await circle(env, ["anna", "ben", "cara"]);
    const p = await call(env, "POST", "/api/party", { invite: [b.id] }, a.cookie);
    const sig = (from: U, to: U) => call(env, "POST", `/api/party/${p.json.id}/signal`, { to: to.id, blob }, from.cookie);
    expect((await sig(a, b)).status).toBe(403);
    expect((await call(env, "POST", `/api/party/${p.json.id}/join`, {}, c.cookie)).status).toBe(404);
    await call(env, "POST", `/api/party/${p.json.id}/join`, {}, b.cookie);
    pushes = [];
    expect((await sig(a, b)).status).toBe(200);
    expect(pushes[0].body).toMatchObject({ type: "party-signal", toDevice: b.deviceId, from: a.id });
    expect((await sig(c, a)).status).toBe(403);
  });

  it("drops a member whose socket is gone and ends an empty room", async () => {
    const [a, b] = await circle(env, ["anna", "ben"]);
    const p = await call(env, "POST", "/api/party", { invite: [b.id] }, a.cookie);
    await call(env, "POST", `/api/party/${p.json.id}/join`, {}, b.cookie);
    await deviceGone(env, a.id, a.deviceId);
    const list = await call(env, "GET", "/api/party", undefined, b.cookie);
    expect(list.json.parties[0].members.filter((m: any) => m.joined)).toHaveLength(1);
    await deviceGone(env, b.id, b.deviceId);
    expect((await call(env, "GET", "/api/party", undefined, b.cookie)).json.parties).toHaveLength(0);
  });
});

describe("hub: signalling waits for the socket", () => {
  function makeHub() {
    const store = new Map<string, any>();
    const sockets: { tag: string; sent: any[]; send(s: string): void }[] = [];
    const ctx = {
      setWebSocketAutoResponse() {},
      getWebSockets: (tag?: string) => sockets.filter((s) => !tag || s.tag === tag),
      storage: {
        put: async (k: any, v?: any) => { if (typeof k === "string") store.set(k, v); },
        get: async (k: string) => store.get(k),
        delete: async (k: string[]) => { for (const x of k) store.delete(x); },
        list: async ({ prefix }: { prefix: string }) => new Map([...store].filter(([k]) => k.startsWith(prefix)).sort(([x], [y]) => x.localeCompare(y))),
      },
    };
    (globalThis as any).WebSocketRequestResponsePair = class {};
    const hub = new Hub(ctx as any, {} as Env);
    const socket = (tag: string) => { const s = { tag, sent: [] as any[], send(t: string) { this.sent.push(JSON.parse(t)); } }; sockets.push(s); return s; };
    const push = async (msg: unknown) => (await (await hub.fetch(new Request("https://hub/push", { method: "POST", body: JSON.stringify(msg) }))).json()) as { queued: boolean };
    const flush = (s: ReturnType<typeof socket>) => (hub as any).flush(s, s.tag) as Promise<void>;
    return { store, socket, push, flush };
  }

  it("queues a call signal for an absent device and delivers it once, in order", async () => {
    const h = makeHub();
    expect((await h.push({ type: "signal", toDevice: "dev1", blob: "one" })).queued).toBe(true);
    expect((await h.push({ type: "signal", toDevice: "dev1", blob: "two" })).queued).toBe(true);
    const s = h.socket("dev1");
    await h.flush(s);
    expect(s.sent.map((m) => m.blob)).toEqual(["one", "two"]);
    await h.flush(s);
    expect(s.sent).toHaveLength(2);
    expect((await h.push({ type: "signal", toDevice: "dev1", blob: "three" })).queued).toBe(false);
    expect(s.sent).toHaveLength(3);
  });

  it("drops signals that waited too long", async () => {
    const h = makeHub();
    await h.push({ type: "signal", toDevice: "dev1", blob: "old" });
    for (const [k, v] of h.store) if (k.startsWith("q:")) v.exp -= QUEUE_TTL + 1000;
    const s = h.socket("dev1");
    await h.flush(s);
    expect(s.sent).toHaveLength(0);
  });
});
