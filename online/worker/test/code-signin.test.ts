// Sign-in by a code that a signed-in device confirms (an iPhone home screen app has no pop-ups).
import { beforeEach, describe, expect, it } from "vitest";
import { route } from "../src/index";
import { makeDb } from "./d1shim";
import { b64url, sha256Hex, unb64url } from "../src/util";
import type { WebAuthnApi } from "../src/webauthn";
import type { Env } from "../src/env";

const ORIGIN = "http://localhost:8787";
const wa: WebAuthnApi = {
  async registrationOptions() { return { options: {}, challenge: "r" }; },
  async verifyRegistration({ response }) { return { credentialId: response.id, publicKey: "pk", counter: 0, transports: "" }; },
  async authenticationOptions() { return { options: {}, challenge: "a" }; },
  async verifyAuthentication() { return { counter: 1 }; },
};
const hub = { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ online: false, devices: [] }) }) };
let env: Env;
beforeEach(() => { env = { DB: makeDb(), HUB: hub as any, RP_ID: "localhost", RP_NAME: "t", ORIGINS: ORIGIN, BOOTSTRAP_INVITE: "boot-strap" } as Env; });

async function call(method: string, path: string, body?: unknown, cookie = "") {
  const res = await route(new Request(ORIGIN + path, { method, headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) }), env, wa)
    .catch((e) => Response.json({ error: e.code ?? String(e) }, { status: e.status ?? 500 }));
  const set = ((res.headers as any).getSetCookie() as string[]).map((c) => c.split(";")[0]).join("; ");
  return { status: res.status, json: (await res.json()) as any, cookie: set };
}
async function device() {
  const pair = await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]) as CryptoKeyPair;
  const pub = b64url(new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer));
  const prove = async () => {
    const c = (await call("POST", "/api/auth/device-challenge", {})).json;
    const server = await crypto.subtle.importKey("raw", unb64url(c.serverPub) as any, { name: "X25519" } as any, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "X25519", public: server } as any, pair.privateKey, 256));
    return { cid: c.cid, mac: await sha256Hex(b64url(shared) + c.cid) };
  };
  return { pub, prove };
}
async function owner(pub: string) {
  const o = await call("POST", "/api/auth/register/options", { username: "alice", invite: "boot-strap" });
  return call("POST", "/api/auth/register/verify", { cid: o.json.cid, invite: "boot-strap", devicePub: pub, displayName: "Alice", response: { id: "cred1" } });
}

describe("sign-in with a code", () => {
  const begin = async (d: Awaited<ReturnType<typeof device>>) => (await call("POST", "/api/auth/code/start", { devicePub: d.pub, label: "Web app on iOS", proof: await d.prove() })).json;
  it("signs in once, only after a signed-in device said yes", async () => {
    const pc = await device(), phone = await device();
    const a = await owner(pc.pub);
    const c = await begin(phone);
    const early = await call("POST", "/api/auth/code/token", { deviceCode: c.deviceCode });
    expect(early.json).toEqual({ status: "pending" });
    expect(early.cookie).toBe("");
    expect((await call("POST", "/api/devices/link", { code: c.userCode, approve: true })).status).toBe(401);
    expect((await call("GET", "/api/devices/link/" + c.userCode, undefined, a.cookie)).json).toEqual({ label: "Web app on iOS", pub: phone.pub });
    expect((await call("POST", "/api/devices/link", { code: c.userCode, approve: true }, a.cookie)).status).toBe(200);
    const done = await call("POST", "/api/auth/code/token", { deviceCode: c.deviceCode });
    expect(done.json).toEqual({ status: "ok" }); // no token in the answer, only the HttpOnly cookie
    expect((await call("GET", "/api/inbox", undefined, done.cookie)).status).toBe(200);
    expect((await call("POST", "/api/auth/code/token", { deviceCode: c.deviceCode })).json.error).toBe("expired_token");
  });
  it("needs proof of the key, respects a no, and runs out", async () => {
    const pc = await device(), phone = await device();
    const a = await owner(pc.pub);
    expect((await call("POST", "/api/auth/code/start", { devicePub: phone.pub })).json.error).toBe("device_proof");
    expect((await call("POST", "/api/auth/code/start", { devicePub: phone.pub, proof: await pc.prove() })).json.error).toBe("device_proof");
    const no = await begin(phone);
    await call("POST", "/api/devices/link", { code: no.userCode, approve: false }, a.cookie);
    expect((await call("POST", "/api/auth/code/token", { deviceCode: no.deviceCode })).json.error).toBe("access_denied");
    const old = await begin(phone);
    await env.DB.prepare("UPDATE app_links SET expires_at = 1").run();
    expect((await call("POST", "/api/devices/link", { code: old.userCode, approve: true }, a.cookie)).json.error).toBe("code_invalid");
  });
  it("a device that still waits cannot let another one in", async () => {
    const pc = await device(), waiting = await device(), phone = await device();
    const a = await owner(pc.pub);
    const w = await call("POST", "/api/devices/rekey", { pub: waiting.pub, proof: await waiting.prove() }, a.cookie);
    const c = await begin(phone);
    expect((await call("POST", "/api/devices/link", { code: c.userCode, approve: true }, w.cookie)).json.error).toBe("device_pending");
  });
  it("ten devices fit, waiting ones take no place, and removing one makes room", async () => {
    const pc = await device(), phone = await device();
    const a = await owner(pc.pub);
    const me = (await env.DB.prepare("SELECT user_id AS u FROM devices").first<{ u: string }>())!.u;
    const add = (id: string, ok: number) => env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at, approved) VALUES (?, ?, ?, 'x', 1, ?)").bind(id, me, "pub-" + id, ok).run();
    for (let i = 0; i < 8; i++) await add("ready-device-" + i, 1);
    for (let i = 0; i < 4; i++) await add("waits-device-" + i, 0);
    const c = await begin(phone);
    expect((await call("POST", "/api/devices/link", { code: c.userCode, approve: true }, a.cookie)).status).toBe(200); // the tenth
    const more = await begin(await device());
    const yes = () => call("POST", "/api/devices/link", { code: more.userCode, approve: true }, a.cookie);
    expect(await yes()).toMatchObject({ status: 409, json: { error: "too_many_devices" } });
    expect((await call("POST", "/api/devices/approve", { id: "waits-device-0" }, a.cookie)).json.error).toBe("too_many_devices");
    expect((await call("DELETE", "/api/devices/ready-device-0", undefined, a.cookie)).status).toBe(200);
    expect((await yes()).status).toBe(200);
  });
});
