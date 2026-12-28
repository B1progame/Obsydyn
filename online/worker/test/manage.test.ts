import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { route } from "../src/index";
import { makeDb } from "./d1shim";
import { b64url, sha256Hex } from "../src/util";
import { GRACE_MS, localTime, night, nextAt } from "../src/manage";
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
      fetch: async (url: string, init?: any) => {
        pushes.push({ to: n, body: init?.body ? JSON.parse(init.body) : null });
        return Response.json(url.endsWith("/devices") ? { devices: [] } : { ok: true });
      },
    }),
  };
  return { DB: makeDb(), HUB: hub as any, RP_ID: "localhost", RP_NAME: "t", ORIGINS: ORIGIN, BOOTSTRAP_INVITE: "boot-strap" } as Env;
}
async function call(env: Env, method: string, path: string, body?: unknown, auth = "", extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { origin: ORIGIN, "content-type": "application/json", ...extra };
  if (auth.startsWith("Bearer ")) headers.authorization = auth; else if (auth) headers.cookie = auth;
  const res = await route(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, fakeWa)
    .catch((e) => { if (!e.status) throw e; return Response.json({ error: e.code }, { status: e.status }); });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}
type U = { cookie: string; id: string; deviceId: string; cred: string };
let n = 0;
const key = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function signup(env: Env, name: string, invite: string): Promise<U> {
  const cred = "cred" + ++n + "xxxx";
  const o = await call(env, "POST", "/api/auth/register/options", { username: name, invite });
  const v = await call(env, "POST", "/api/auth/register/verify", { cid: o.json.cid, invite, devicePub: key(), deviceLabel: "T", displayName: name, response: { id: cred } });
  expect(v.status).toBe(200);
  return { cookie: v.cookie, id: v.json.user.id, deviceId: v.json.deviceId, cred };
}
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
/** another sign-in of the same account (its own session, the same device) */
async function signIn(env: Env, u: U): Promise<string> {
  const token = key();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at, method) VALUES (?, ?, ?, ?, ?, 'app')")
    .bind(await sha256Hex(token), u.id, u.deviceId, Date.now(), Date.now() + 3600_000 * 24 * 400).run();
  return "Bearer " + token;
}
const SECRET = "s".repeat(43);
const secret = { "x-manage-secret": SECRET };
/** the app on the PC asks (with its token), the account says yes on the website */
async function manageIt(env: Env, u: U): Promise<string> {
  const app = await signIn(env, u);
  const o = await call(env, "POST", "/api/manage/offer", { secretHash: await sha256Hex(SECRET), pc: "Family PC" }, app);
  expect(o.status).toBe(200);
  expect((await call(env, "POST", "/api/manage/confirm", { id: o.json.id, accept: true }, u.cookie)).status).toBe(200);
  return app;
}
const set = (env: Env, body: unknown) => call(env, "PUT", "/api/app/manage", body, "", secret);
const lock = (env: Env, extra: Record<string, unknown> = {}) => set(env, { locked: true, for: "open", tz: "Europe/Berlin", ...extra });
const blob = "A".repeat(80);
const copies = (...us: U[]) => us.map((u) => ({ device: u.deviceId, blob }));

describe("times", () => {
  const at = (s: string) => Date.parse(s);
  it("finds the next clock time, also over the change to summer time", () => {
    expect(nextAt("Europe/Berlin", at("2026-12-24T14:00:00Z"), 0)).toBe(at("2026-12-24T23:00:00Z"));
    expect(nextAt("Europe/Berlin", at("2027-03-27T21:00:00Z"), 7 * 60)).toBe(at("2027-03-28T05:00:00Z"));
    expect(localTime("Europe/Berlin", at("2026-12-24T23:30:00Z"))).toEqual({ weekday: 4, minutes: 30 }); // Friday
  });
  it("a night belongs to the day it starts on, also with a bedtime after midnight", () => {
    const bed = [null, null, null, 21 * 60, null, null, null]; // Thursday only
    const s = { tz: "Europe/Berlin", wake: 7 * 60, bed };
    expect(night(s, at("2026-12-24T21:00:00Z"))).toEqual({ since: at("2026-12-24T20:00:00Z"), until: at("2026-12-25T06:00:00Z") });
    expect(night(s, at("2026-12-25T05:00:00Z"))?.since).toBe(at("2026-12-24T20:00:00Z"));
    expect(night(s, at("2026-12-25T21:00:00Z"))).toBeNull();
    const late = { ...s, bed: [null, null, null, 30, null, null, null] };
    expect(night(late, at("2026-12-24T23:00:00Z"))).toBeNull(); // Friday 00:00, not yet
    expect(night(late, at("2026-12-25T00:00:00Z"))?.since).toBe(at("2026-12-24T23:30:00Z"));
    expect(night(late, at("2026-12-24T00:00:00Z"))).toBeNull(); // that morning belonged to Wednesday
  });
});

describe("parents lock and unlock an account", { timeout: 90_000 }, () => {
  let env: Env, owner: U, kid: U, friend: U;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-24T12:00:00Z"));
    env = makeEnv(); pushes = [];
    [owner, kid, friend] = await circle(env, ["owner", "kid", "friend"]);
    await call(env, "POST", "/api/friends/request", { username: "friend" }, kid.cookie);
    await call(env, "POST", "/api/friends/respond", { userId: kid.id, accept: true }, friend.cookie);
  }, 90_000);
  afterEach(() => vi.useRealTimers());

  it("existing accounts are unmanaged and unaffected", async () => {
    const r = await call(env, "GET", "/api/manage", undefined, kid.cookie);
    expect(r.json).toMatchObject({ managed: false, locked: false, offer: null });
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(200);
  });

  it("needs the account's own yes from another sign-in, and never the owner", async () => {
    const app = await signIn(env, kid);
    const o = await call(env, "POST", "/api/manage/offer", { secretHash: await sha256Hex(SECRET), pc: "PC" }, app);
    expect((await call(env, "POST", "/api/manage/confirm", { id: o.json.id, accept: true }, app)).json.error).toBe("same_sign_in");
    expect((await call(env, "POST", "/api/manage/confirm", { id: o.json.id, accept: true }, friend.cookie)).status).toBe(404);
    expect((await set(env, { locked: true })).status).toBe(404); // nothing yet
    await call(env, "POST", "/api/manage/confirm", { id: o.json.id, accept: false }, kid.cookie);
    expect((await call(env, "GET", "/api/manage", undefined, kid.cookie)).json).toMatchObject({ managed: false, offer: null });
    expect((await call(env, "POST", "/api/manage/offer", { secretHash: await sha256Hex(SECRET), pc: "PC" }, owner.cookie)).json.error).toBe("owner_account");
  });

  it("an offer runs out", async () => {
    const o = await call(env, "POST", "/api/manage/offer", { secretHash: await sha256Hex(SECRET), pc: "PC" }, await signIn(env, kid));
    vi.setSystemTime(Date.now() + 11 * 60_000);
    expect((await call(env, "POST", "/api/manage/confirm", { id: o.json.id, accept: true }, kid.cookie)).status).toBe(404);
  });

  it("locks every sign-in: old session, app token, new sign-in, second device", async () => {
    const app = await manageIt(env, kid);
    expect((await lock(env)).status).toBe(200);
    for (const auth of [kid.cookie, app, await signIn(env, kid)]) {
      for (const [m, p] of [["GET", "/api/friends"], ["GET", "/api/inbox"], ["GET", "/api/party"], ["GET", "/api/ice"], ["PATCH", "/api/me"]] as const) {
        expect((await call(env, m, p, m === "PATCH" ? { displayName: "x" } : undefined, auth)).json.error, p).toBe("locked");
      }
    }
    const o = await call(env, "POST", "/api/auth/login/options", {});
    const v = await call(env, "POST", "/api/auth/login/verify", { cid: o.json.cid, devicePub: key(), deviceLabel: "Phone", response: { id: kid.cred } });
    expect(v.status).toBe(200);
    expect((await call(env, "GET", "/api/friends", undefined, v.cookie)).status).toBe(403);
    expect((await call(env, "GET", "/api/manage", undefined, kid.cookie)).json).toMatchObject({ managed: true, locked: true, opensAt: 0, by: "parents", pc: "Family PC" });
  });

  it("nothing the account can do unlocks or removes it", async () => {
    const app = await manageIt(env, kid);
    await lock(env);
    expect((await call(env, "PUT", "/api/app/manage", { locked: false }, app)).status).toBe(404);
    expect((await call(env, "DELETE", "/api/app/manage", undefined, kid.cookie)).status).toBe(404);
    expect((await call(env, "PUT", "/api/app/manage", { locked: false }, "", { "x-manage-secret": "t".repeat(43) })).status).toBe(404);
    // the hash the server holds is not the secret
    expect((await call(env, "PUT", "/api/app/manage", { locked: false }, "", { "x-manage-secret": await sha256Hex(SECRET) })).status).toBe(404);
    expect((await call(env, "DELETE", "/api/admin/managed/" + kid.id, undefined, kid.cookie)).status).toBe(403);
    expect((await call(env, "DELETE", "/api/me", undefined, kid.cookie)).json.error).toBe("managed");
    expect((await call(env, "POST", "/api/manage/offer", { secretHash: await sha256Hex("other"), pc: "Mine" }, app)).json.error).toBe("managed");
    await call(env, "POST", "/api/auth/logout", {}, kid.cookie);
    expect((await call(env, "GET", "/api/friends", undefined, await signIn(env, kid))).json.error).toBe("locked");
    // the parent can
    await set(env, { locked: false });
    expect((await call(env, "GET", "/api/friends", undefined, app)).status).toBe(200);
  });

  it("the owner can remove it when the PC or PIN is lost", async () => {
    await manageIt(env, kid);
    await lock(env);
    expect((await call(env, "GET", "/api/admin/managed", undefined, owner.cookie)).json.managed).toHaveLength(1);
    expect((await call(env, "DELETE", "/api/admin/managed/" + kid.id, undefined, owner.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(200);
  });

  it("for today and until a time end by the server's clock", async () => {
    await manageIt(env, kid);
    expect((await lock(env, { for: "today" })).json.opensAt).toBe(Date.parse("2026-12-24T23:00:00Z"));
    vi.setSystemTime(Date.parse("2026-12-24T22:59:00Z"));
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(403);
    vi.setSystemTime(Date.parse("2026-12-24T23:00:00Z"));
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(200);
    expect((await lock(env, { for: "time", time: "06:30" })).json.opensAt).toBe(Date.parse("2026-12-25T05:30:00Z"));
    vi.setSystemTime(Date.parse("2026-12-25T05:31:00Z"));
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(200);
    expect((await lock(env, { for: "time", time: "25:00" })).status).toBe(400);
  });

  it("the bedtime locks too when the parent chooses that", async () => {
    await manageIt(env, kid);
    await set(env, { schedule: { tz: "Europe/Berlin", wake: 420, bed: Array(7).fill(1260) } });
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(200);
    vi.setSystemTime(Date.parse("2026-12-24T20:00:00Z"));
    expect((await call(env, "GET", "/api/manage", undefined, kid.cookie)).json).toMatchObject({ locked: true, by: "bedtime", opensAt: Date.parse("2026-12-25T06:00:00Z") });
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(403);
    await set(env, { schedule: null });
    expect((await call(env, "GET", "/api/friends", undefined, kid.cookie)).status).toBe(200);
  });

  it("messages wait and arrive after unlocking; calls ring out", async () => {
    await manageIt(env, kid);
    await lock(env);
    pushes = [];
    expect((await call(env, "POST", "/api/messages", { to: kid.id, copies: copies(kid, friend) }, friend.cookie)).status).toBe(200);
    expect(pushes.filter((p) => p.to === kid.id && p.body?.type === "msg")).toHaveLength(0);
    pushes = [];
    expect((await call(env, "POST", "/api/signal", { to: kid.id, callId: "call0001", copies: copies(kid), ring: "start" }, friend.cookie)).status).toBe(200);
    expect(pushes.filter((p) => p.to === kid.id && p.body?.type === "signal")).toHaveLength(0);
    const party = await call(env, "POST", "/api/party", { invite: [kid.id] }, friend.cookie);
    expect(party.status).toBe(200);
    await set(env, { locked: false });
    const got = await call(env, "GET", "/api/messages?conv=" + friend.id, undefined, kid.cookie);
    expect(got.json.messages).toHaveLength(1);
    expect((await call(env, "GET", "/api/party", undefined, kid.cookie)).json.parties).toHaveLength(0);
  });

  it("running calls can be hung up for a moment, new ones cannot start", async () => {
    await manageIt(env, kid);
    await lock(env);
    const end = { to: friend.id, callId: "call0001", copies: copies(friend) };
    expect((await call(env, "POST", "/api/signal", end, kid.cookie)).status).toBe(200);
    expect((await call(env, "POST", "/api/signal", { ...end, ring: "start" }, kid.cookie)).status).toBe(403);
    vi.setSystemTime(Date.now() + GRACE_MS);
    expect((await call(env, "POST", "/api/signal", end, kid.cookie)).status).toBe(403);
  });

  it("a locked account leaves its party, and can still block, report and leave", async () => {
    await manageIt(env, kid);
    const p = await call(env, "POST", "/api/party", { invite: [friend.id] }, kid.cookie);
    await call(env, "POST", `/api/party/${p.json.id}/join`, {}, friend.cookie);
    await lock(env);
    const list = await call(env, "GET", "/api/party", undefined, friend.cookie);
    expect(list.json.parties[0].members.find((x: any) => x.id === kid.id).joined).toBe(false);
    expect((await call(env, "GET", "/api/report/people", undefined, kid.cookie)).json.people.map((x: any) => x.id)).toContain(friend.id);
    expect((await call(env, "POST", "/api/report", { userId: friend.id, reason: "insult", messages: [{ at: 1, text: "bad" }], toParent: true }, kid.cookie)).json.toParent).toBe(true);
    expect((await call(env, "POST", "/api/blocks", { userId: friend.id }, kid.cookie)).status).toBe(200);
    const seen = await call(env, "GET", "/api/app/manage", undefined, "", secret);
    expect(seen.json.reports[0]).toMatchObject({ reason: "insult", username: "friend", messages: [{ at: 1, mine: false, text: "bad" }] });
    expect((await call(env, "GET", "/api/admin/reports", undefined, owner.cookie)).json.reports).toHaveLength(1);
    expect((await call(env, "GET", "/api/admin/reports", undefined, friend.cookie)).status).toBe(403);
  });

  it("the finer switches: calls, new friends, groups", async () => {
    await manageIt(env, kid);
    await set(env, { calls: true, friends: true, groups: true });
    expect((await call(env, "POST", "/api/signal", { to: friend.id, callId: "call0001", copies: copies(friend), ring: "start" }, kid.cookie)).json.error).toBe("calls_locked");
    expect((await call(env, "POST", "/api/party", { invite: [friend.id] }, kid.cookie)).json.error).toBe("calls_locked");
    expect((await call(env, "POST", "/api/friends/request", { username: "owner" }, kid.cookie)).json.error).toBe("friends_locked");
    expect((await call(env, "POST", "/api/groups", { name: "G", members: [friend.id] }, kid.cookie)).json.error).toBe("groups_locked");
    // a friend cannot pull the account into a group either
    await call(env, "POST", "/api/groups", { name: "G", members: [kid.id, owner.id] }, friend.cookie);
    expect((await call(env, "GET", "/api/groups", undefined, kid.cookie)).json.groups).toHaveLength(0);
    // one-to-one chat stays open
    expect((await call(env, "POST", "/api/messages", { to: friend.id, copies: copies(kid, friend) }, kid.cookie)).status).toBe(200);
  });

  it("reports only about people one has met, and the info version is kept", async () => {
    const [x] = [await signup(env, "stranger", (await call(env, "POST", "/api/admin/invites", { approve: false }, owner.cookie)).json.code)];
    expect((await call(env, "POST", "/api/report", { userId: x.id, reason: "other" }, kid.cookie)).status).toBe(404);
    expect((await call(env, "POST", "/api/info/seen", { version: 1 }, kid.cookie)).status).toBe(200);
    expect((await call(env, "GET", "/api/manage", undefined, kid.cookie)).json.infoSeen).toBe(1);
  });
});
