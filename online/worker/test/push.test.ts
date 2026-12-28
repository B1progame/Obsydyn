import { describe, expect, it } from "vitest";
import * as webpush from "../src/webpush";
import { route } from "../src/index";
import { sha256Hex, unb64url } from "../src/util";
import type { Env } from "../src/env";
import { makeDb } from "./d1shim";

async function setup() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  const env = { DB: makeDb(), RP_ID: "localhost", ORIGINS: "http://localhost:8787", VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)) } as unknown as Env;
  const t = Date.now(), token = "t".repeat(32);
  await env.DB.prepare("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES ('user_one1', 'one', 'One', 0, ?)").bind(t).run();
  await env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES ('device_one', 'user_one1', 'p', 'l', ?)").bind(t).run();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at) VALUES (?, 'user_one1', 'device_one', ?, ?)").bind(await sha256Hex(token), t, t + 3600_000).run();
  const call = async (method: string, path: string, body?: unknown) => {
    try {
      const r = await route(new Request("http://localhost:8787" + path, { method, headers: { origin: "http://localhost:8787", cookie: "sid=" + token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), env);
      return { status: r.status, json: (await r.json()) as any };
    } catch (e: any) { return { status: e.status as number, json: { error: e.code } }; }
  };
  const sent: { url: string; init: any }[] = [];
  let answer = 201;
  const http = (async (url: string, init: any) => { sent.push({ url, init }); return new Response(null, { status: answer }); }) as unknown as typeof fetch;
  return { env, pair, call, sent, http, gone: () => (answer = 410) };
}
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc";

describe("web push", () => {
  it("accepts only the browsers' own push services", async () => {
    const { call } = await setup();
    for (const bad of ["http://fcm.googleapis.com/x", "https://evil.example/x", "https://fcm.googleapis.com.evil.example/x", "https://127.0.0.1/x", "https://fcm.googleapis.com:8443/x", "nonsense"]) {
      expect((await call("POST", "/api/push/subscribe", { endpoint: bad })).json.error, bad).toBe("bad_endpoint");
    }
    for (const good of [ENDPOINT, "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://db5p.notify.windows.com/w/?token=x"]) {
      expect((await call("POST", "/api/push/subscribe", { endpoint: good })).status, good).toBe(200);
    }
  });

  it("wakes with a correctly signed, empty message and says only what kind it was", async () => {
    const { env, pair, call, sent, http } = await setup();
    expect(unb64url((await call("GET", "/api/push/key")).json.key)).toHaveLength(65);
    await call("POST", "/api/push/subscribe", { endpoint: ENDPOINT });
    await webpush.wake(env, "user_one1", "msg", http);
    expect(sent).toHaveLength(1);
    expect(sent[0].init.body).toBeUndefined();
    const [, jwt] = /^vapid t=([^,]+), k=/.exec(sent[0].init.headers.authorization)!;
    const [head, claims, sig] = jwt.split(".");
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pair.publicKey, unb64url(sig) as BufferSource, new TextEncoder().encode(head + "." + claims))).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(unb64url(claims))).aud).toBe("https://fcm.googleapis.com");
    expect((await call("GET", "/api/push/kind")).json).toEqual({ kind: "msg", conv: "", who: "", name: "", count: 0, unread: 0 });
    await webpush.wake(env, "user_one1", "msg", http); // a burst is one wake-up
    expect(sent).toHaveLength(1);
    await webpush.wake(env, "user_one1", "call", http);
    expect([sent.length, sent[1].init.headers.urgency]).toEqual([2, "high"]);
  });

  it("the test push needs a subscription of this very device and is rate limited", async () => {
    const { call } = await setup();
    for (let i = 0; i < 3; i++) expect((await call("POST", "/api/push/test")).json.error).toBe("not_subscribed");
    expect((await call("POST", "/api/push/test")).status).toBe(429);
  });

  it("forgets dead subscriptions and never wakes a signed-out or blocked person", async () => {
    const a = await setup();
    await a.call("POST", "/api/push/subscribe", { endpoint: ENDPOINT });
    await a.env.DB.prepare("UPDATE users SET blocked = 1").run();
    await webpush.wake(a.env, "user_one1", "msg", a.http);
    await a.env.DB.prepare("UPDATE users SET blocked = 0").run();
    await a.env.DB.prepare("UPDATE sessions SET expires_at = 1").run();
    await webpush.wake(a.env, "user_one1", "msg", a.http);
    expect(a.sent).toHaveLength(0);
    await a.env.DB.prepare("UPDATE sessions SET expires_at = ?").bind(Date.now() + 3600_000).run();
    a.gone();
    await webpush.wake(a.env, "user_one1", "msg", a.http);
    expect((await a.env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs").first<{ n: number }>())!.n).toBe(0);
  });

  it("stays off without a key and never breaks the action that caused it", async () => {
    const a = await setup();
    await a.call("POST", "/api/push/subscribe", { endpoint: ENDPOINT });
    await webpush.wake(a.env, "user_one1", "msg", (async () => { throw new Error("push service down"); }) as unknown as typeof fetch);
    a.env.VAPID_PRIVATE_JWK = undefined;
    await webpush.wake(a.env, "user_one1", "call", a.http);
    expect([a.sent.length, (await a.call("GET", "/api/push/key")).json.key]).toEqual([0, null]);
  });
});
