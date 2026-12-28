import { beforeEach, describe, expect, it } from "vitest";
import { route } from "../src/index";
import { makeDb } from "./d1shim";
import { b64url } from "../src/util";
import type { WebAuthnApi } from "../src/webauthn";
import type { Env } from "../src/env";

const ORIGIN = "http://localhost:8787";
const wa: WebAuthnApi = {
  async registrationOptions() { return { options: {}, challenge: "r" }; },
  async verifyRegistration({ response }) { return { credentialId: response.id, publicKey: "pk", counter: 0, transports: "" }; },
  async authenticationOptions() { return { options: {}, challenge: "a" }; },
  async verifyAuthentication() { return { counter: 1 }; },
};
let pushes: { to: string; path: string; body: any }[] = [];
function makeEnv(): Env {
  const hub = {
    idFromName: (n: string) => n,
    get: (n: string) => ({
      fetch: async (input: any, init?: any) => {
        const url = typeof input === "string" ? input : input.url;
        pushes.push({ to: n, path: new URL(url).pathname, body: init?.body ? JSON.parse(init.body) : null });
        return Response.json({ ok: true, devices: [] });
      },
    }),
  };
  return { DB: makeDb(), HUB: hub as any, RP_ID: "localhost", RP_NAME: "t", ORIGINS: ORIGIN, BOOTSTRAP_INVITE: "boot-strap" } as Env;
}
async function call(env: Env, method: string, path: string, body?: unknown, cookie = "", extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { origin: ORIGIN, "content-type": "application/json", cookie, ...extra };
  const res = await route(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, wa)
    .catch((e) => Response.json({ error: e.code }, { status: e.status ?? 500 }));
  const bytes = new Uint8Array(await res.arrayBuffer());
  const type = res.headers.get("content-type") ?? "";
  return { status: res.status, json: type.includes("json") ? JSON.parse(new TextDecoder().decode(bytes)) : null, bytes, headers: res.headers, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}
let n = 0;
const pub = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
let env: Env, admin: Awaited<ReturnType<typeof signup>>;
async function signup(name: string, invite?: string) {
  if (!invite) invite = (await call(env, "POST", "/api/admin/invites", { approve: false }, admin.cookie)).json.code as string;
  const o = await call(env, "POST", "/api/auth/register/options", { username: name, invite });
  const v = await call(env, "POST", "/api/auth/register/verify", { cid: o.json.cid, invite, devicePub: pub(), deviceLabel: "T", displayName: name, response: { id: "av" + ++n + "xxxx" } });
  expect(v.status).toBe(200);
  return { cookie: v.cookie, id: v.json.user.id as string, deviceId: v.json.deviceId as string };
}
const image = (head: number[], size = 200) => { const b = new Uint8Array(size); b.set(head); return b64url(b); };
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const WEBP = [...new TextEncoder().encode("RIFF"), 1, 0, 0, 0, ...new TextEncoder().encode("WEBPVP8 ")];
const upload = (who: { cookie: string }, data = image(JPEG)) => call(env, "PUT", "/api/me/avatar", { data }, who.cookie);
const sees = async (who: { cookie: string }, of: { id: string }) => {
  const got = await call(env, "GET", "/api/avatar/" + of.id + "?v=1", undefined, who.cookie);
  const listed = (await call(env, "GET", "/api/avatars", undefined, who.cookie)).json.versions[of.id];
  expect(!!listed).toBe(got.status === 200);
  return got.status === 200;
};

describe("profile pictures", () => {
  beforeEach(async () => { env = makeEnv(); pushes = []; n += 100; admin = await signup("owner", "boot-strap"); });

  it("serves it with a fixed type, nosniff and private caching", async () => {
    const a = await signup("anna");
    expect((await upload(a)).status).toBe(200);
    const r = await call(env, "GET", "/api/avatar/" + a.id, undefined, a.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(r.headers.get("cache-control")).toContain("private");
    expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect([...r.bytes.slice(0, 3)]).toEqual(JPEG.slice(0, 3));
    expect((await upload(a, image(WEBP))).status).toBe(200);
    expect((await call(env, "GET", "/api/avatar/" + a.id, undefined, a.cookie)).headers.get("content-type")).toBe("image/webp");
  });

  it("refuses wrong signatures, too large pictures, no session and a foreign origin", async () => {
    const a = await signup("anna");
    const svg = b64url(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'));
    expect((await upload(a, svg)).json.error).toBe("bad_image");
    expect((await upload(a, image([0x89, 0x50, 0x4e, 0x47]))).json.error).toBe("bad_image");
    expect((await upload(a, image(JPEG, 40 * 1024 + 1))).status).toBeGreaterThanOrEqual(400);
    expect((await upload(a, image(JPEG, 40 * 1024))).status).toBe(200);
    expect((await upload(a, image(JPEG, 60 * 1024))).status).toBe(413);
    expect((await upload({ cookie: "" })).status).toBe(401);
    expect((await call(env, "GET", "/api/avatar/" + a.id)).status).toBe(401);
    expect((await call(env, "PUT", "/api/me/avatar", { data: image(JPEG) }, a.cookie, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("is visible to self, friends, pending requests both ways, groups and the owner; not to strangers", async () => {
    const [a, friend, asked, asker, mate, stranger] = [await signup("anna"), await signup("fred"), await signup("asked"), await signup("asker"), await signup("mate"), await signup("stranger")];
    for (const u of [a, friend, asked, asker, mate, stranger]) expect((await upload(u)).status).toBe(200);
    const request = (from: { cookie: string }, username: string) => call(env, "POST", "/api/friends/request", { username }, from.cookie);
    await request(a, "fred"); await call(env, "POST", "/api/friends/respond", { userId: a.id, accept: true }, friend.cookie);
    await request(a, "asked");
    await request(asker, "anna");
    await env.DB.prepare("INSERT INTO chat_groups (id, name, owner, created_at) VALUES ('group-one', 'g', ?, 1)").bind(a.id).run();
    for (const u of [a, mate]) await env.DB.prepare("INSERT INTO group_members (group_id, user_id) VALUES ('group-one', ?)").bind(u.id).run();
    for (const other of [friend, asked, asker, mate]) {
      expect(await sees(other, a)).toBe(true);
      expect(await sees(a, other)).toBe(true);
    }
    expect(await sees(a, a)).toBe(true);
    expect(await sees(admin, stranger)).toBe(true);
    expect(await sees(stranger, a)).toBe(false);
    expect(await sees(a, stranger)).toBe(false);
    expect((await call(env, "GET", "/api/avatar/" + a.id, undefined, stranger.cookie)).status).toBe(404);

    // a change is pushed to exactly those people
    pushes = [];
    await upload(a);
    const told = pushes.filter((p) => p.body?.type === "avatars").map((p) => p.to).sort();
    expect(told).toEqual([a, friend, asked, asker, mate, admin].map((u) => u.id).sort());

    // blocked, either way round: nothing, the owner included
    await call(env, "POST", "/api/blocks", { userId: friend.id }, a.cookie);
    expect(await sees(friend, a)).toBe(false);
    expect(await sees(a, friend)).toBe(false);
    await env.DB.prepare("INSERT INTO blocks (blocker, blocked, created_at) VALUES (?, ?, 1)").bind(admin.id, a.id).run();
    expect(await sees(admin, a)).toBe(false);
    pushes = [];
    await upload(a);
    expect(pushes.filter((p) => p.body?.type === "avatars").map((p) => p.to)).not.toContain(admin.id);
    expect(pushes.map((p) => p.to)).not.toContain(friend.id);
  });

  it("goes with removal and with the account", async () => {
    const a = await signup("anna");
    await upload(a);
    expect((await call(env, "DELETE", "/api/me/avatar", undefined, a.cookie)).status).toBe(200);
    expect(await sees(a, a)).toBe(false);
    await upload(a);
    expect((await call(env, "DELETE", "/api/me", undefined, a.cookie)).status).toBe(200);
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM avatars").first<{ n: number }>())!.n).toBe(0);
  });

  it("an unapproved device can neither see nor set one; approval and removal wake the waiting page", async () => {
    const a = await signup("anna");
    await upload(a);
    await env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at, approved) VALUES ('waiting-dev', ?, ?, 'New phone', 1, 0)").bind(a.id, pub()).run();
    await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at, method) VALUES (?, ?, 'waiting-dev', 1, ?, 'passkey')")
      .bind(await (await import("../src/util")).sha256Hex("w".repeat(43)), a.id, Date.now() + 1e6).run();
    const w = { cookie: "sid=" + "w".repeat(43) };
    for (const [method, path] of [["GET", "/api/avatars"], ["GET", "/api/avatar/" + a.id], ["PUT", "/api/me/avatar"], ["DELETE", "/api/me/avatar"], ["POST", "/api/devices/approve"]] as const) {
      const r = await call(env, method, path, method === "GET" ? undefined : { id: "waiting-dev", data: image(JPEG) }, w.cookie);
      expect(r.json.error).toBe("device_pending");
    }
    // it learns when its own approved devices were last here, nothing is approved by looking
    await call(env, "GET", "/api/me", undefined, a.cookie);
    const me = await call(env, "GET", "/api/me", undefined, w.cookie);
    expect(me.json.approved).toBe(false);
    expect(me.json.devices.find((d: any) => d.id === a.deviceId).last_seen).toBeGreaterThan(0);
    expect(me.json.devices.find((d: any) => d.id === "waiting-dev").last_seen).toBe(0);

    pushes = [];
    await call(env, "GET", "/api/devices/wait", undefined, w.cookie);
    expect(pushes).toEqual([{ to: "wait:waiting-dev", path: "/ws", body: null }]);
    expect((await call(env, "GET", "/api/devices/wait", undefined, w.cookie, { origin: "https://evil.example" })).status).toBe(403);

    pushes = [];
    expect((await call(env, "POST", "/api/devices/approve", { id: "waiting-dev" }, a.cookie)).status).toBe(200);
    expect(pushes.some((p) => p.to === "wait:waiting-dev" && p.body.type === "recheck")).toBe(true);
    expect(pushes.some((p) => p.to === a.id && p.body.type === "devices")).toBe(true);
    pushes = [];
    await call(env, "DELETE", "/api/devices/waiting-dev", undefined, a.cookie);
    expect(pushes.some((p) => p.to === "wait:waiting-dev")).toBe(true);
  });

  it("limits how often it can be changed", async () => {
    const a = await signup("anna");
    for (let i = 0; i < 20; i++) expect((await upload(a)).status).toBe(200);
    expect((await upload(a)).status).toBe(429);
  });
});
