import { beforeEach, describe, expect, it } from "vitest";
import { route } from "../src/index";
import { makeDb } from "./d1shim";
import { b64url, sha256Hex } from "../src/util";
import type { WebAuthnApi } from "../src/webauthn";
import type { Env } from "../src/env";

const ORIGIN = "http://localhost:8787";
const fakeWa: WebAuthnApi = {
  async registrationOptions() { return { options: {}, challenge: "reg" }; },
  async verifyRegistration({ response }) { return { credentialId: response.id, publicKey: "pk", counter: 0, transports: "" }; },
  async authenticationOptions() { return { options: {}, challenge: "auth" }; },
  async verifyAuthentication() { return { counter: 1 }; },
};
function makeEnv(): Env {
  const hub = { idFromName: (n: string) => n, get: () => ({ fetch: async (url: string) => Response.json(url.endsWith("/devices") ? { devices: [] } : { ok: true }) }) };
  return { DB: makeDb(), HUB: hub as any, RP_ID: "localhost", RP_NAME: "t", ORIGINS: ORIGIN, BOOTSTRAP_INVITE: "boot-strap" } as Env;
}
async function call(env: Env, method: string, path: string, body?: unknown, auth = "") {
  const headers: Record<string, string> = { origin: ORIGIN, "content-type": "application/json" };
  if (auth.startsWith("Bearer ")) headers.authorization = auth; else if (auth) headers.cookie = auth;
  const res = await route(new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, fakeWa)
    .catch((e) => { if (!e.status) throw e; return Response.json({ error: e.code }, { status: e.status }); });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}
type U = { cookie: string; id: string; deviceId: string };
let n = 0;
const key = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
async function signup(env: Env, name: string, invite: string): Promise<U> {
  const cred = "cred" + ++n + "xxxx";
  const o = await call(env, "POST", "/api/auth/register/options", { username: name, invite });
  const v = await call(env, "POST", "/api/auth/register/verify", { cid: o.json.cid, invite, devicePub: key(), deviceLabel: "T", displayName: name, response: { id: cred } });
  expect(v.status).toBe(200);
  return { cookie: v.cookie, id: v.json.user.id, deviceId: v.json.deviceId };
}
async function befriend(env: Env, a: U, bName: string, b: U) {
  await call(env, "POST", "/api/friends/request", { username: bName }, a.cookie);
  await call(env, "POST", "/api/friends/respond", { userId: a.id, accept: true }, b.cookie);
}
const TOKEN = "t".repeat(43);
const APP = "Bearer " + TOKEN;
const BLOB = "A".repeat(80);

let env: Env, ada: U, bo: U, cy: U, di: U, child: string;
beforeEach(async () => {
  env = makeEnv();
  ada = await signup(env, "ada", "boot-strap");
  const others: U[] = [];
  for (const name of ["boo", "cyn", "dia"]) {
    const inv = await call(env, "POST", "/api/admin/invites", { approve: false }, ada.cookie);
    others.push(await signup(env, name, inv.json.code));
  }
  [bo, cy, di] = others;
  await befriend(env, bo, "ada", ada);
  await befriend(env, cy, "ada", ada);
  // di is a stranger to ada
  const code = "ABCDEFGH";
  await call(env, "POST", "/api/app/link/offer", { codeHash: await sha256Hex(code), tokenHash: await sha256Hex(TOKEN), appPub: key() });
  child = (await call(env, "POST", "/api/parent/link", { code, nickname: "Mia" }, ada.cookie)).json.id;
});

const invite = (who: U, target: U) => call(env, "POST", `/api/parent/children/${child}/parents`, { userId: target.id }, who.cookie);
const answer = (who: U, accept = true) => call(env, "POST", `/api/parent/invites/${child}`, { accept }, who.cookie);
const remove = (who: U, target: U) => call(env, "DELETE", `/api/parent/children/${child}/parents/${target.id}`, undefined, who.cookie);
const list = async (who: U) => (await call(env, "GET", "/api/parent/children", undefined, who.cookie)).json;
const reports = (who: U) => call(env, "GET", `/api/parent/reports?child=${child}`, undefined, who.cookie);
const keys = async () => (await call(env, "GET", "/api/app/keys", undefined, APP)).json;
const upload = (devices: string[]) => call(env, "PUT", "/api/app/report", { kind: "day", key: "2026-01-01", copies: devices.map((device) => ({ device, blob: BLOB })) }, APP);
const join = async (who: U) => { expect((await invite(ada, who)).status).toBe(200); expect((await answer(who)).status).toBe(200); };
const stored = async (u: U) => (await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE recipient_device = ?").bind(u.deviceId).first<{ n: number }>())!.n;

describe("several parents", () => {
  it("counts an invitation only once it is accepted", async () => {
    expect((await invite(ada, bo)).status).toBe(200);
    expect((await reports(bo)).status).toBe(404);
    expect((await keys()).parentDevices).toHaveLength(1);
    const seen = await list(bo);
    expect(seen.children).toHaveLength(0);
    expect(seen.invites).toMatchObject([{ childId: child, nickname: "Mia", from: { username: "ada" } }]);
    expect((await answer(bo)).status).toBe(200);
    expect((await list(bo)).children[0]).toMatchObject({ id: child, owner: false, parents: [{ username: "ada", owner: true }, { username: "boo", owner: false }] });
    expect((await keys()).parentDevices.map((d: any) => d.id)).toEqual([ada.deviceId, bo.deviceId]);
    expect(Object.keys((await keys()).parentDevices[0])).toEqual(["id", "pub"]);
  });

  it("wants one copy for every device of every parent, and both read their own", async () => {
    await join(bo);
    expect((await upload([ada.deviceId])).json.error).toBe("devices_changed");
    expect((await upload([ada.deviceId, ada.deviceId])).json.error).toBe("devices_changed");
    expect((await upload([ada.deviceId, bo.deviceId])).status).toBe(200);
    expect((await reports(ada)).json.reports).toHaveLength(1);
    expect((await reports(bo)).json.reports).toHaveLength(1);
  });

  it("invites only friends, only by the first parent, at most four", async () => {
    expect((await invite(ada, di)).json.error).toBe("not_friends");
    expect((await invite(ada, ada)).json.error).toBe("not_friends");
    expect((await invite(di, bo)).status).toBe(404);
    await join(bo);
    expect((await invite(bo, cy)).status).toBe(404);
    expect((await invite(ada, bo)).json.error).toBe("already_invited");
    await join(cy);
    await befriend(env, di, "ada", ada);
    await join(di);
    const inv = await call(env, "POST", "/api/admin/invites", { approve: false }, ada.cookie);
    const eve = await signup(env, "eve", inv.json.code);
    await befriend(env, eve, "ada", ada);
    expect((await invite(ada, eve)).json.error).toBe("parent_limit");
  });

  it("never lets a managed account add or become a parent", async () => {
    await env.DB.prepare("INSERT INTO managed (user_id, secret_hash, pc, created_at) VALUES (?, 'x', 'pc', 0)").bind(bo.id).run();
    expect((await invite(ada, bo)).json.error).toBe("managed_account");
  });

  it("takes access and stored copies from a removed parent at once", async () => {
    await join(bo);
    await join(cy);
    await upload([ada.deviceId, bo.deviceId, cy.deviceId]);
    expect((await remove(bo, cy)).status).toBe(404);
    expect((await remove(bo, ada)).status).toBe(404);
    expect((await remove(di, bo)).status).toBe(404);
    expect((await remove(ada, bo)).status).toBe(200);
    expect((await reports(bo)).status).toBe(404);
    expect(await stored(bo)).toBe(0);
    expect((await upload([ada.deviceId, bo.deviceId, cy.deviceId])).json.error).toBe("devices_changed");
    // the old unlink call of another parent only means leaving
    expect((await call(env, "DELETE", `/api/parent/children/${child}`, undefined, cy.cookie)).status).toBe(200);
    expect(await stored(cy)).toBe(0);
    expect((await list(ada)).children).toHaveLength(1);
  });

  it("hands the child on when the first parent leaves, and unlinks it when nobody stays", async () => {
    await join(bo);
    await invite(ada, cy);
    await upload([ada.deviceId, bo.deviceId]);
    expect((await remove(ada, ada)).status).toBe(200);
    expect((await reports(ada)).status).toBe(404);
    expect((await list(bo)).children[0].owner).toBe(true);
    expect((await list(cy)).invites).toHaveLength(0);
    expect((await keys()).parentDevices.map((d: any) => d.id)).toEqual([bo.deviceId]);
    await remove(bo, bo);
    expect((await call(env, "GET", "/api/app/keys", undefined, APP)).status).toBe(401);
  });

  it("takes the child away from a parent the first parent blocks, not the other way round", async () => {
    await join(bo);
    await upload([ada.deviceId, bo.deviceId]);
    expect((await call(env, "POST", "/api/blocks", { userId: ada.id }, bo.cookie)).status).toBe(200);
    expect((await reports(ada)).status).toBe(200);
    expect((await call(env, "POST", "/api/blocks", { userId: bo.id }, ada.cookie)).status).toBe(200);
    expect((await reports(bo)).status).toBe(404);
    expect(await stored(bo)).toBe(0);
    expect((await list(bo)).children).toHaveLength(0);
    expect((await list(ada)).children).toHaveLength(1);
  });

  it("keeps the child when the first parent deletes the account", async () => {
    await join(bo);
    // the owner of the server cannot go, so bo passes it on to cy
    await remove(ada, ada);
    await befriend(env, cy, "boo", bo);
    expect((await invite(bo, cy)).status).toBe(200);
    await answer(cy);
    expect((await call(env, "DELETE", "/api/me", undefined, bo.cookie)).status).toBe(200);
    expect((await list(cy)).children[0]).toMatchObject({ id: child, owner: true });
  });
});
