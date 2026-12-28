import { beforeEach, describe, expect, it } from "vitest";
import { route } from "../src/index";
import { Hub, QUEUE_TTL } from "../src/hub";
import { deviceGone } from "../src/party";
import { makeDb } from "./d1shim";
import { b64url, rateLimit } from "../src/util";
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

const today = () => new Date().toISOString().slice(0, 10);

describe("review 21 to 24", () => {
  let env: Env;
  beforeEach(() => { env = makeEnv(); pushes = []; });

  it("the parents' group switch also leaves groups out of the inbox", async () => {
    const [a, b] = await circle(env, ["anna", "ben"]);
    const g = await call(env, "POST", "/api/groups", { name: "Crew", members: [b.id] }, a.cookie);
    expect((await call(env, "POST", `/api/groups/${g.json.id}/messages`, { copies: copies(a, b) }, a.cookie)).status).toBe(200);
    await call(env, "POST", "/api/messages", { to: b.id, copies: copies(a, b) }, a.cookie);
    expect((await call(env, "GET", "/api/inbox", undefined, b.cookie)).json.latest).toHaveLength(2);
    await env.DB.prepare("INSERT INTO managed (user_id, secret_hash, pc, created_at, groups) VALUES (?, 'h', 'PC', 0, 1)").bind(b.id).run();
    const inbox = await call(env, "GET", "/api/inbox", undefined, b.cookie);
    expect(inbox.json.latest.map((m: any) => m.conv)).toEqual([a.id]);
  });

  it("deleting the own account closes its open devices and tells the friends", async () => {
    const [a, b] = await circle(env, ["anna", "ben"]);
    pushes = [];
    expect((await call(env, "DELETE", "/api/me", undefined, b.cookie)).status).toBe(200);
    expect(pushes.some((p) => p.to === b.id)).toBe(true);
    expect(pushes.some((p) => p.to === a.id)).toBe(true);
  });

  it("one account cannot use up the day's writes, and the admin is warned", async () => {
    const [a, b] = await circle(env, ["anna", "ben"]);
    await env.DB.prepare("INSERT INTO rate (k, n, reset_at) VALUES (?, ?, ?)").bind(`wr:${b.id}:${today()}`, 8 * 1024 * 1024, Date.now() + 86400_000).run();
    const no = await call(env, "POST", "/api/messages", { to: a.id, copies: copies(a, b) }, b.cookie);
    expect([no.status, no.json.error]).toEqual([429, "daily_limit"]);
    expect((await call(env, "POST", "/api/messages", { to: b.id, copies: copies(a, b) }, a.cookie)).status).toBe(200);
    const costs = await call(env, "GET", "/api/admin/costs", undefined, a.cookie);
    expect(costs.json.writesToday).toBeGreaterThan(0);
    expect(costs.json.warn).toBe(false);
    await env.DB.prepare("UPDATE rate SET n = 30000 WHERE k = ?").bind(`rows:${today()}`).run();
    expect((await call(env, "GET", "/api/admin/costs", undefined, a.cookie)).json.warn).toBe(true);
  });

  it("requests sent side by side are all counted", async () => {
    const r = await Promise.allSettled(Array.from({ length: 20 }, () => rateLimit(env.DB, "x", 5, 60_000)));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(5);
  });
});
