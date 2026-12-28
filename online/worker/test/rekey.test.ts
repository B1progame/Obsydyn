// A browser that carries a session of another device's key (an iPhone home screen app with Safari's cookie).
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

describe("a session with another key", () => {
  it("becomes a device of its own that waits, and leaves the first session alone", async () => {
    const safari = await device(), app = await device();
    const a = await owner(safari.pub);
    const r = await call("POST", "/api/devices/rekey", { pub: app.pub, label: "Web app on iOS", proof: await app.prove() }, a.cookie);
    expect(r.status).toBe(200);
    expect(r.json.deviceId).not.toBe(a.json.deviceId);
    expect((await call("GET", "/api/inbox", undefined, r.cookie)).json.error).toBe("device_pending");
    expect((await call("GET", "/api/inbox", undefined, a.cookie)).status).toBe(200);
    const mine = (await call("GET", "/api/me", undefined, r.cookie)).json;
    expect(mine.devices.find((d: any) => d.id === mine.deviceId)).toMatchObject({ pub: app.pub, label: "Web app on iOS" });
  });
  it("needs proof of the new key, refuses the same key, and is no fresh sign-in", async () => {
    const safari = await device(), app = await device();
    const a = await owner(safari.pub);
    expect((await call("POST", "/api/devices/rekey", { pub: app.pub }, a.cookie)).json.error).toBe("device_proof");
    expect((await call("POST", "/api/devices/rekey", { pub: app.pub, proof: await safari.prove() }, a.cookie)).json.error).toBe("device_proof");
    expect((await call("POST", "/api/devices/rekey", { pub: safari.pub, proof: await safari.prove() }, a.cookie)).json.error).toBe("same_key");
    const r = await call("POST", "/api/devices/rekey", { pub: app.pub, proof: await app.prove() }, a.cookie);
    expect((await call("POST", "/api/devices/reset", {}, r.cookie)).json.error).toBe("need_passkey");
  });
  it("does not outlive the session it came from", async () => {
    const safari = await device(), app = await device();
    const a = await owner(safari.pub);
    const end = Date.now() + 60_000;
    await env.DB.prepare("UPDATE sessions SET expires_at = ?").bind(end).run();
    await call("POST", "/api/devices/rekey", { pub: app.pub, proof: await app.prove() }, a.cookie);
    const s = await env.DB.prepare("SELECT MAX(expires_at) AS m FROM sessions").first<{ m: number }>();
    expect(s!.m).toBeLessThanOrEqual(end + 5);
  });
});
