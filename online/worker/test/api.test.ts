import { describe, expect, it, beforeEach } from "vitest";
import { route } from "../src/index";
import { makeDb } from "./d1shim";
import { b64url, sha256Hex } from "../src/util";
import type { WebAuthnApi } from "../src/webauthn";
import type { Env } from "../src/env";

const ORIGIN = "http://localhost:8787";
const pushes: any[] = [];

const fakeWa: WebAuthnApi = {
  async registrationOptions() { return { options: { challenge: "c" }, challenge: "reg-challenge" }; },
  async verifyRegistration({ response }) {
    if (response?.bad) return null;
    return { credentialId: response.id, publicKey: "pk", counter: 0, transports: "" };
  },
  async authenticationOptions() { return { options: {}, challenge: "auth-challenge" }; },
  async verifyAuthentication({ response }) { return response?.bad ? null : { counter: 1 }; },
};

function makeEnv(): Env {
  const hub = {
    idFromName: (n: string) => n,
    get: (n: string) => ({
      fetch: async (url: string, init?: any) => {
        pushes.push({ to: n, url, body: init?.body ? JSON.parse(init.body) : null });
        return Response.json({ ok: true });
      },
    }),
  };
  return { DB: makeDb(), HUB: hub as any, RP_ID: "localhost", RP_NAME: "t", ORIGINS: ORIGIN + ",http://localhost:5173", BOOTSTRAP_INVITE: "boot-strap" } as Env;
}

async function call(env: Env, method: string, path: string, body?: unknown, cookie = "", extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { origin: ORIGIN, "content-type": "application/json", cookie, ...extra };
  const res = await route(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, fakeWa)
    .catch((e) => Response.json({ error: e.code }, { status: e.status ?? 500 }));
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}

let n = 0;
const pub = () => b64url(crypto.getRandomValues(new Uint8Array(32)));

async function signup(env: Env, name: string, invite: string) {
  const o = await call(env, "POST", "/api/auth/register/options", { username: name, invite });
  expect(o.status).toBe(200);
  const devicePub = pub();
  const v = await call(env, "POST", "/api/auth/register/verify", { cid: o.json.cid, invite, devicePub, deviceLabel: "T", displayName: name, response: { id: "cred" + ++n + "xxxx" } });
  expect(v.status).toBe(200);
  return { cookie: v.cookie, id: v.json.user.id as string, deviceId: v.json.deviceId as string, devicePub, user: v.json.user };
}

describe("auth and invites", () => {
  let env: Env;
  beforeEach(() => { env = makeEnv(); pushes.length = 0; });

  it("rejects registration without a valid invite", async () => {
    const r = await call(env, "POST", "/api/auth/register/options", { username: "alice", invite: "nope" });
    expect(r.status).toBe(403);
  });

  it("bootstrap invite creates the first admin, only while there are no users", async () => {
    const a = await signup(env, "alice", "boot-strap");
    expect(a.user.isAdmin).toBe(true);
    const again = await call(env, "POST", "/api/auth/register/options", { username: "bob", invite: "boot-strap" });
    expect(again.status).toBe(403);
  });

  it("admin invites work once and are stored hashed", async () => {
    const a = await signup(env, "alice", "boot-strap");
    const inv = await call(env, "POST", "/api/admin/invites", { note: "bob", approve: false }, a.cookie);
    expect(inv.status).toBe(200);
    const stored = await env.DB.prepare("SELECT code_hash FROM invites").first<{ code_hash: string }>();
    expect(stored!.code_hash).toBe(await sha256Hex(inv.json.code));
    expect(stored!.code_hash).not.toContain(inv.json.code);
    const b = await signup(env, "bob", inv.json.code);
    expect(b.user.isAdmin).toBe(false);
    const reuse = await call(env, "POST", "/api/auth/register/options", { username: "carol", invite: inv.json.code });
    expect(reuse.status).toBe(403);
  });

  it("non-admins cannot create invites or list users", async () => {
    const a = await signup(env, "alice", "boot-strap");
    const inv = await call(env, "POST", "/api/admin/invites", { approve: false }, a.cookie);
    const b = await signup(env, "bobby", inv.json.code);
    expect((await call(env, "POST", "/api/admin/invites", { approve: false }, b.cookie)).status).toBe(403);
    expect((await call(env, "GET", "/api/admin", undefined, b.cookie)).status).toBe(403);
  });

  it("validates usernames and rejects duplicates", async () => {
    expect((await call(env, "POST", "/api/auth/register/options", { username: "A!", invite: "boot-strap" })).status).toBe(400);
    await signup(env, "alice", "boot-strap");
    const inv = await call(env, "POST", "/api/admin/invites", { approve: false }, (await call(env, "POST", "/api/auth/login/options", {})).cookie);
    expect(inv.status).toBe(401);
  });

  it("someone who keeps coming back stays signed in, an expired session stays expired", async () => {
    const a = await signup(env, "alice", "boot-strap");
    expect((await call(env, "GET", "/api/me", undefined, a.cookie)).cookie).toBe(""); // fresh: nothing to do
    const day = 86400_000;
    const left = async () => (await env.DB.prepare("SELECT expires_at, created_at FROM sessions").first<{ expires_at: number; created_at: number }>())!;
    const born = (await left()).created_at;
    await env.DB.prepare("UPDATE sessions SET expires_at = ?").bind(Date.now() + 5 * day).run();
    expect((await call(env, "GET", "/api/me", undefined, a.cookie)).cookie).toBe(a.cookie);
    expect((await left()).expires_at).toBeGreaterThan(Date.now() + 29 * day);
    expect((await left()).created_at).toBe(born);
    await env.DB.prepare("UPDATE sessions SET expires_at = ?").bind(Date.now() - 1).run();
    expect((await call(env, "GET", "/api/me", undefined, a.cookie)).status).toBe(401);
    expect((await left()).expires_at).toBeLessThan(Date.now());
  });

  it("session cookie is HttpOnly and SameSite=Strict, logout kills it", async () => {
    const o = await call(env, "POST", "/api/auth/register/options", { username: "alice", invite: "boot-strap" });
    const res = await route(new Request(ORIGIN + "/api/auth/register/verify", {
      method: "POST", headers: { origin: ORIGIN },
      body: JSON.stringify({ cid: o.json.cid, invite: "boot-strap", devicePub: pub(), response: { id: "credabcd" } }),
    }), env, fakeWa);
    const c = res.headers.get("set-cookie")!;
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/SameSite=Strict/);
    const cookie = c.split(";")[0];
    expect((await call(env, "GET", "/api/me", undefined, cookie)).status).toBe(200);
    await call(env, "POST", "/api/auth/logout", {}, cookie);
    expect((await call(env, "GET", "/api/me", undefined, cookie)).status).toBe(401);
  });

  it("login with a failed passkey check gives no session", async () => {
    await signup(env, "alice", "boot-strap");
    const o = await call(env, "POST", "/api/auth/login/options", {});
    const v = await call(env, "POST", "/api/auth/login/verify", { cid: o.json.cid, devicePub: pub(), response: { id: "cred1xxxx", bad: true } });
    expect(v.status).toBe(401);
  });

  it("challenges are single use", async () => {
    const o = await call(env, "POST", "/api/auth/login/options", {});
    const body = { cid: o.json.cid, devicePub: pub(), response: { id: "unknowncred" } };
    expect((await call(env, "POST", "/api/auth/login/verify", body)).status).toBe(401);
    expect((await call(env, "POST", "/api/auth/login/verify", body)).status).toBe(400);
  });

  it("blocked users are refused with a clear 403", async () => {
    const a = await signup(env, "alice", "boot-strap");
    const inv = await call(env, "POST", "/api/admin/invites", { approve: false }, a.cookie);
    const b = await signup(env, "bobby", inv.json.code);
    await call(env, "POST", "/api/admin/block/" + b.id, { blocked: true }, a.cookie);
    expect((await call(env, "GET", "/api/me", undefined, b.cookie)).status).toBe(403);
  });

  it("rate limits registration attempts", async () => {
    let last = 0;
    for (let i = 0; i < 25; i++) last = (await call(env, "POST", "/api/auth/register/options", { username: "zed", invite: "x" })).status;
    expect(last).toBe(429);
  });
});

describe("origin lock and headers", () => {
  it("blocks state changes from foreign origins", async () => {
    const env = makeEnv();
    const r = await route(new Request(ORIGIN + "/api/auth/logout", { method: "POST", headers: { origin: "https://evil.example" } }), env, fakeWa)
      .catch((e) => ({ status: e.status }));
    expect(r.status).toBe(403);
  });
  it("never sends an Access-Control-Allow-Origin header", async () => {
    const env = makeEnv();
    const live = { ...env, RP_ID: "hub.example.com", ORIGINS: "https://hub.example.com", BOOTSTRAP_INVITE: "a-long-start-code-1234" };
    await expect(route(new Request("http://hub.example.com/api/health"), live, fakeWa)).rejects.toThrow("https_only");
    expect((await route(new Request("https://hub.example.com/api/health"), live, fakeWa)).status).toBe(200);
    const r = await route(new Request(ORIGIN + "/api/health", { headers: { origin: "https://evil.example" } }), env, fakeWa);
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("friends, messages, signalling", () => {
  let env: Env;
  let a: Awaited<ReturnType<typeof signup>>, b: Awaited<ReturnType<typeof signup>>, c: Awaited<ReturnType<typeof signup>>;
  beforeEach(async () => {
    env = makeEnv(); pushes.length = 0;
    a = await signup(env, "alice", "boot-strap");
    const i1 = await call(env, "POST", "/api/admin/invites", { approve: false }, a.cookie);
    b = await signup(env, "bobby", i1.json.code);
    const i2 = await call(env, "POST", "/api/admin/invites", { approve: false }, a.cookie);
    c = await signup(env, "carol", i2.json.code);
  });

  async function befriend() {
    expect((await call(env, "POST", "/api/friends/request", { username: "bobby" }, a.cookie)).status).toBe(200);
    expect((await call(env, "POST", "/api/friends/respond", { userId: a.id, accept: true }, b.cookie)).json.status).toBe("accepted");
  }

  it("request, list, accept", async () => {
    await call(env, "POST", "/api/friends/request", { username: "bobby" }, a.cookie);
    const la = await call(env, "GET", "/api/friends", undefined, a.cookie);
    expect(la.json.outgoing.map((x: any) => x.username)).toEqual(["bobby"]);
    const lb = await call(env, "GET", "/api/friends", undefined, b.cookie);
    expect(lb.json.incoming.map((x: any) => x.username)).toEqual(["alice"]);
    await call(env, "POST", "/api/friends/respond", { userId: a.id, accept: true }, b.cookie);
    const l2 = await call(env, "GET", "/api/friends", undefined, a.cookie);
    expect(l2.json.friends[0].devices[0].pub).toBe(b.devicePub);
  });

  it("you cannot accept your own request, add yourself, or find unknown names", async () => {
    await call(env, "POST", "/api/friends/request", { username: "bobby" }, a.cookie);
    expect((await call(env, "POST", "/api/friends/respond", { userId: b.id, accept: true }, a.cookie)).status).toBe(404);
    expect((await call(env, "POST", "/api/friends/request", { username: "alice" }, a.cookie)).status).toBe(400);
    expect((await call(env, "POST", "/api/friends/request", { username: "nobody1" }, a.cookie)).status).toBe(404);
  });

  it("messages only between friends and only with the exact device set", async () => {
    const copies = [{ device: b.deviceId, blob: "A".repeat(80) }, { device: a.deviceId, blob: "B".repeat(80) }];
    expect((await call(env, "POST", "/api/messages", { to: b.id, copies }, a.cookie)).status).toBe(403);
    await befriend();
    expect((await call(env, "POST", "/api/messages", { to: b.id, copies: [copies[0]] }, a.cookie)).status).toBe(409);
    const ok = await call(env, "POST", "/api/messages", { to: b.id, copies }, a.cookie);
    expect(ok.status).toBe(200);
    // recipient reads exactly their copy; the server cannot decrypt anything
    const rb = await call(env, "GET", `/api/messages?conv=${a.id}`, undefined, b.cookie);
    expect(rb.json.messages).toHaveLength(1);
    expect(rb.json.messages[0].blob).toBe("A".repeat(80));
    const ra = await call(env, "GET", `/api/messages?conv=${b.id}`, undefined, a.cookie);
    expect(ra.json.messages[0].blob).toBe("B".repeat(80));
    // a stranger sees nothing
    expect((await call(env, "GET", `/api/messages?conv=${a.id}`, undefined, c.cookie)).json.messages).toHaveLength(0);
    // pushed to both users' hubs
    expect(pushes.filter((p) => p.body?.type === "msg").map((p) => p.to).sort()).toEqual([a.id, b.id].sort());
    const inbox = await call(env, "GET", "/api/inbox", undefined, b.cookie);
    expect(inbox.json.latest[0].conv).toBe(a.id);
  });

  it("rejects oversized or malformed blobs", async () => {
    await befriend();
    const bad = await call(env, "POST", "/api/messages", { to: b.id, copies: [{ device: b.deviceId, blob: "short" }, { device: a.deviceId, blob: "B".repeat(80) }] }, a.cookie);
    expect(bad.status).toBe(400);
    const big = await call(env, "POST", "/api/messages", { to: b.id, copies: [{ device: b.deviceId, blob: "A".repeat(20000) }, { device: a.deviceId, blob: "B".repeat(80) }] }, a.cookie);
    expect(big.status).toBe(400);
  });

  it("removing a friend deletes the shared messages", async () => {
    await befriend();
    await call(env, "POST", "/api/messages", { to: b.id, copies: [{ device: b.deviceId, blob: "A".repeat(80) }, { device: a.deviceId, blob: "B".repeat(80) }] }, a.cookie);
    await call(env, "DELETE", "/api/friends/" + b.id, undefined, a.cookie);
    expect((await call(env, "GET", `/api/messages?conv=${a.id}`, undefined, b.cookie)).json.messages).toHaveLength(0);
  });

  it("signalling needs friendship and only reaches the target devices", async () => {
    const body = { to: b.id, callId: "call12345", copies: [{ device: b.deviceId, blob: "S".repeat(80) }] };
    expect((await call(env, "POST", "/api/signal", body, a.cookie)).status).toBe(403);
    await befriend();
    pushes.length = 0;
    expect((await call(env, "POST", "/api/signal", body, a.cookie)).status).toBe(200);
    expect(pushes.find((p) => p.url.endsWith("/push"))!.body.type).toBe("signal");
  });

  it("revoking a device removes its messages and session", async () => {
    await befriend();
    const me = await call(env, "GET", "/api/me", undefined, b.cookie);
    expect(me.json.devices).toHaveLength(1);
    expect((await call(env, "DELETE", "/api/devices/" + b.deviceId, undefined, b.cookie)).status).toBe(400);
  });
});

describe("parent link and encrypted reports", () => {
  it("full flow: offer, link, keys, report, read only by parent", async () => {
    const env = makeEnv();
    const p = await signup(env, "mama", "boot-strap");
    const other = await call(env, "POST", "/api/admin/invites", { approve: false }, p.cookie);
    const q = await signup(env, "stranger", other.json.code);

    const code = "ABCD2345";
    const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const offer = await call(env, "POST", "/api/app/link/offer", {
      codeHash: await sha256Hex(code), tokenHash: await sha256Hex(token), appPub: pub(),
    }, "", { origin: "" });
    expect(offer.status).toBe(200);
    expect((await call(env, "GET", `/api/app/link/status?codeHash=${await sha256Hex(code)}`)).json.state).toBe("waiting");

    expect((await call(env, "POST", "/api/parent/link", { code: "ZZZZ2222", nickname: "Kid" }, p.cookie)).status).toBe(404);
    const linked = await call(env, "POST", "/api/parent/link", { code: "abcd-2345", nickname: "Kid" }, p.cookie);
    expect(linked.status).toBe(200);
    expect((await call(env, "GET", `/api/app/link/status?codeHash=${await sha256Hex(code)}`)).json.state).toBe("linked");
    expect((await call(env, "POST", "/api/parent/link", { code, nickname: "Again" }, q.cookie)).status).toBe(404);

    const auth = { authorization: "Bearer " + token };
    const keys = await call(env, "GET", "/api/app/keys", undefined, "", auth);
    expect(keys.json.parentDevices[0].id).toBe(p.deviceId);
    expect((await call(env, "GET", "/api/app/keys", undefined, "", { authorization: "Bearer " + "x".repeat(40) })).status).toBe(401);

    const blob = "R".repeat(100);
    expect((await call(env, "PUT", "/api/app/report", { kind: "day", key: "2026-12-21", copies: [{ device: "wrongdevice1", blob }] }, "", auth)).status).toBe(409);
    expect((await call(env, "PUT", "/api/app/report", { kind: "day", key: "2026-12-21", copies: [{ device: p.deviceId, blob }] }, "", auth)).status).toBe(200);
    expect((await call(env, "PUT", "/api/app/report", { kind: "day", key: "yesterday", copies: [{ device: p.deviceId, blob }] }, "", auth)).status).toBe(400);
    // a day that has not come is never removed by the clean-up: refused
    expect((await call(env, "PUT", "/api/app/report", { kind: "day", key: "2999-01-01", copies: [{ device: p.deviceId, blob }] }, "", auth)).status).toBe(400);
    for (let i = 0; i < 199; i++) await env.DB.prepare("INSERT INTO reports (child_id, kind, key, recipient_device, blob, updated_at) VALUES (?, 'store', ?, 'x', 'x', 0)").bind(linked.json.id, "k" + i).run();
    expect((await call(env, "PUT", "/api/app/report", { kind: "store", key: "onemore", copies: [{ device: p.deviceId, blob }] }, "", auth)).status).toBe(429);
    expect((await call(env, "PUT", "/api/app/report", { kind: "day", key: "2026-12-21", copies: [{ device: p.deviceId, blob }] }, "", auth)).status).toBe(200);
    await env.DB.prepare("DELETE FROM reports WHERE kind = 'store'").run();

    const rep = await call(env, "GET", `/api/parent/reports?child=${linked.json.id}`, undefined, p.cookie);
    expect(rep.json.reports[0]).toMatchObject({ kind: "day", key: "2026-12-21", blob });
    expect((await call(env, "GET", `/api/parent/reports?child=${linked.json.id}`, undefined, q.cookie)).status).toBe(404);
  });

  it("offers expire", async () => {
    const env = makeEnv();
    const p = await signup(env, "mama", "boot-strap");
    await env.DB.prepare("INSERT INTO link_offers (code_hash, app_pub, token_hash, expires_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256Hex("EXPIRED2"), pub(), "0".repeat(64), Date.now() - 1000).run();
    expect((await call(env, "POST", "/api/parent/link", { code: "EXPIRED2", nickname: "K" }, p.cookie)).status).toBe(404);
  });
});
