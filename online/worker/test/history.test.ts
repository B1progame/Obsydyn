import { beforeEach, describe, expect, it } from "vitest";
import { route } from "../src/index";
import { newSession } from "../src/auth";
import { purge } from "../src/history";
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

/** another browser of the same account: waits until a trusted one lets it in */
async function second(env: Env, u: U, approve = true): Promise<U> {
  await env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at, approved) VALUES (?, ?, ?, 'T2', ?, ?)")
    .bind("dev2_" + ++n + "abcdef", u.id, b64url(crypto.getRandomValues(new Uint8Array(32))), Date.now(), approve ? 1 : 0).run();
  const deviceId = "dev2_" + n + "abcdef";
  const token = "t".repeat(30) + ++n;
  return { id: u.id, deviceId, cookie: (await newSession(env, new Request(ORIGIN), u.id, deviceId, "passkey", token)).split(";")[0] };
}
const piece = "B".repeat(200);
const asks = async (env: Env, u: U) => (await call(env, "GET", "/api/history", undefined, u.cookie)).json.asks;

describe("handing the history to another device", () => {
  let env: Env, alice: U, fresh: U, bob: U;
  beforeEach(async () => { env = makeEnv(); pushes = []; [alice, bob] = await circle(env, ["alice", "bob"]); fresh = await second(env, alice); pushes = []; });

  it("goes through without both being there at once, and leaves nothing behind", async () => {
    const id = (await call(env, "POST", "/api/history", {}, fresh.cookie)).json.id;
    expect(pushes).toEqual([{ to: alice.id, body: { type: "history" } }]);
    expect((await asks(env, alice))[0]).toMatchObject({ id, device: fresh.deviceId, state: "open" });
    expect((await call(env, "POST", `/api/history/${id}/begin`, {}, alice.cookie)).status).toBe(200);
    for (const seq of [0, 1]) expect((await call(env, "PUT", `/api/history/${id}/part`, { seq, blob: piece }, alice.cookie)).status).toBe(200);
    // the same piece again (a lost answer) is still one piece
    await call(env, "PUT", `/api/history/${id}/part`, { seq: 1, blob: piece }, alice.cookie);
    await call(env, "POST", `/api/history/${id}/done`, { total: 2 }, alice.cookie);
    expect((await asks(env, fresh))[0]).toMatchObject({ state: "sent", total: 2, parts: [0, 1], from: alice.deviceId });
    // asking again must not throw away what waits
    expect((await call(env, "POST", "/api/history", {}, fresh.cookie)).json.id).toBe(id);
    expect((await call(env, "GET", `/api/history/${id}/part/0`, undefined, fresh.cookie)).json).toEqual({ blob: piece, from: alice.deviceId });
    for (const seq of [0, 1]) await call(env, "DELETE", `/api/history/${id}/part/${seq}`, undefined, fresh.cookie);
    await call(env, "DELETE", `/api/history/${id}`, undefined, fresh.cookie);
    for (const t of ["history_asks", "history_parts"]) expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).toEqual({ n: 0 });
  });

  it("is for approved devices of the same account only", async () => {
    const id = (await call(env, "POST", "/api/history", {}, fresh.cookie)).json.id;
    // another person sees nothing and can do nothing
    expect(await asks(env, bob)).toEqual([]);
    for (const [m, p] of [["POST", "begin"], ["PUT", "part"], ["GET", "part/0"], ["POST", "deny"], ["DELETE", ""]]) {
      expect((await call(env, m, `/api/history/${id}${p ? "/" + p : ""}`, m === "GET" ? undefined : { seq: 0, blob: piece }, bob.cookie)).status).toBe(404);
    }
    expect((await call(env, "POST", "/api/history", { device: bob.deviceId }, alice.cookie)).status).toBe(403);
    expect((await call(env, "POST", "/api/history", { device: fresh.deviceId }, bob.cookie)).status).toBe(403);
    // a device that still waits for its yes gets and gives nothing
    const waiting = await second(env, alice, false);
    for (const u of [waiting]) {
      expect((await call(env, "GET", "/api/history", undefined, u.cookie)).status).toBe(403);
      expect((await call(env, "POST", "/api/history", {}, u.cookie)).status).toBe(403);
    }
    expect((await call(env, "POST", "/api/history", { device: waiting.deviceId }, alice.cookie)).status).toBe(403);
    // the one that asks cannot fill its own question, the sender cannot read it back
    expect((await call(env, "POST", `/api/history/${id}/begin`, {}, fresh.cookie)).status).toBe(403);
    await call(env, "POST", `/api/history/${id}/begin`, {}, alice.cookie);
    await call(env, "PUT", `/api/history/${id}/part`, { seq: 0, blob: piece }, alice.cookie);
    expect((await call(env, "GET", `/api/history/${id}/part/0`, undefined, alice.cookie)).status).toBe(403);
    expect((await call(env, "PUT", `/api/history/${id}/part`, { seq: 999, blob: piece }, alice.cookie)).status).toBe(400);
    expect((await call(env, "PUT", `/api/history/${id}/part`, { seq: 1, blob: "B".repeat(60_000) }, alice.cookie)).status).toBe(413);
  });

  it("says no, lets another device say yes, and one sender at a time", async () => {
    const other = await second(env, alice);
    const id = (await call(env, "POST", "/api/history", {}, fresh.cookie)).json.id;
    await call(env, "POST", `/api/history/${id}/deny`, {}, alice.cookie);
    expect((await asks(env, fresh))[0]).toMatchObject({ state: "denied", from: alice.deviceId });
    expect((await call(env, "POST", `/api/history/${id}/begin`, {}, other.cookie)).status).toBe(200);
    expect((await call(env, "POST", `/api/history/${id}/begin`, {}, alice.cookie)).status).toBe(409);
    expect((await call(env, "PUT", `/api/history/${id}/part`, { seq: 0, blob: piece }, alice.cookie)).status).toBe(409);
  });

  it("removing a device takes its pieces and its question along", async () => {
    const id = (await call(env, "POST", "/api/history", {}, fresh.cookie)).json.id;
    const other = await second(env, alice);
    await call(env, "POST", `/api/history/${id}/begin`, {}, other.cookie);
    await call(env, "PUT", `/api/history/${id}/part`, { seq: 0, blob: piece }, other.cookie);
    await call(env, "DELETE", "/api/devices/" + other.deviceId, undefined, alice.cookie);
    expect((await asks(env, fresh))[0]).toMatchObject({ state: "open", from: "", parts: [] });
    await call(env, "DELETE", "/api/devices/" + fresh.deviceId, undefined, alice.cookie);
    expect(await asks(env, alice)).toEqual([]);
  });

  it("runs out, and the cleaning takes it away", async () => {
    await call(env, "POST", "/api/history", {}, fresh.cookie);
    await env.DB.prepare("UPDATE history_asks SET expires_at = 1").run();
    expect(await asks(env, alice)).toEqual([]);
    await purge(env);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM history_asks").first()).toEqual({ n: 0 });
  });
});

describe("is this device really gone?", () => {
  it("says so for a removed device and a deleted account, not for a session that ran out", async () => {
    const env = makeEnv();
    const [alice] = await circle(env, ["alice"]);
    const fresh = await second(env, alice);
    const gone = async (device: string) => (await call(env, "POST", "/api/auth/device-state", { device })).json.gone;
    await env.DB.prepare("UPDATE sessions SET expires_at = 1 WHERE device_id = ?").bind(fresh.deviceId).run();
    expect((await call(env, "GET", "/api/me", undefined, fresh.cookie)).status).toBe(401);
    expect(await gone(fresh.deviceId)).toBe(false);
    await call(env, "DELETE", "/api/devices/" + fresh.deviceId, undefined, alice.cookie);
    expect(await gone(fresh.deviceId)).toBe(true);
    expect(await gone(alice.deviceId)).toBe(false);
    await call(env, "DELETE", "/api/me", undefined, alice.cookie);
    expect(await gone(alice.deviceId)).toBe(true);
  });

  it("keeps a friend the owner has locked in mind", async () => {
    const env = makeEnv();
    const [alice, bob] = await circle(env, ["alice", "bob"]);
    await env.DB.prepare("UPDATE users SET blocked = 1 WHERE id = ?").bind(bob.id).run();
    const r = (await call(env, "GET", "/api/friends", undefined, alice.cookie)).json;
    expect(r.friends).toEqual([]);
    expect(r.held).toEqual([bob.id]);
  });
});
