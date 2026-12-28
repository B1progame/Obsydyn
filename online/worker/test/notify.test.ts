import { describe, expect, it } from "vitest";
import * as webpush from "../src/webpush";
import { route, usableIce } from "../src/index";
import { sha256Hex, unb64url } from "../src/util";
import type { Env } from "../src/env";
import { makeDb } from "./d1shim";

const APPLE = "https://web.push.apple.com/QOabc";
const t0 = Date.now();

async function setup() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
  // the hubs are stood in for: what counts here is which pushes leave the server
  const HUB = { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ ok: true, online: false, devices: [] }) }) };
  const env = { DB: makeDb(), HUB, RP_ID: "localhost", ORIGINS: "http://localhost:8787", VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey("jwk", pair.privateKey)) } as unknown as Env;
  const run = (sql: string, ...v: unknown[]) => env.DB.prepare(sql).bind(...v).run();
  const person = async (id: string, name: string) => {
    const token = id.padEnd(32, "t"), device = "dev_" + id;
    await run("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES (?, ?, ?, 0, ?)", id, id, name, t0);
    await run("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES (?, ?, 'p', 'l', ?)", device, id, t0);
    await run("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", await sha256Hex(token), id, device, t0, t0 + 3600_000);
    const call = async (method: string, path: string, body?: unknown) => {
      try {
        const r = await route(new Request("http://localhost:8787" + path, { method, headers: { origin: "http://localhost:8787", cookie: "sid=" + token, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), env);
        return (await r.json()) as any;
      } catch (e: any) { return { error: e.code }; }
    };
    return { id, device, call };
  };
  const anna = await person("user_anna", "Anna"), ben = await person("user_bob", "Ben");
  await run("INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES (?, ?, ?, 'accepted', ?)", "user_anna", "user_bob", "user_anna", t0);
  await ben.call("POST", "/api/push/subscribe", { endpoint: APPLE });
  const sent: { headers: Record<string, string> }[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (_u: unknown, init: any) => { sent.push({ headers: init.headers }); return new Response(null, { status: 201 }); }) as typeof fetch;
  const signal = (ring?: string) => anna.call("POST", "/api/signal", { to: ben.id, callId: "callcallcall", ring, copies: [{ device: ben.device, blob: "A".repeat(80) }] });
  const message = (id: string) => run("INSERT INTO messages (id, msg_id, conv_user, sender_user, sender_device, recipient_device, blob, created_at) VALUES (?, ?, 'user_anna', 'user_anna', 'dev_user_anna', ?, 'x', ?)", id, id, ben.device, Date.now() + 5);
  return { env, run, anna, ben, sent, signal, message, restore: () => (globalThis.fetch = real) };
}

describe("notifications", () => {
  it("rings only for a ringing call, says who, and turns into a missed call", async () => {
    const a = await setup();
    try {
      expect(await a.signal()).toEqual({ ok: true }); // ice, sdp, answer, hang-up: plumbing
      expect(a.sent).toHaveLength(0);
      await a.signal("start");
      await a.signal("start"); // repeated within the same seconds: one ring
      expect(a.sent).toHaveLength(1);
      expect([a.sent[0].headers.urgency, a.sent[0].headers.topic, a.sent[0].headers.ttl]).toEqual(["high", "call", "45"]);
      expect(await a.ben.call("GET", "/api/push/kind")).toMatchObject({ kind: "call", who: a.anna.id, name: "Anna" });
      await a.run("UPDATE push_subs SET last_at = last_at - 10000");
      await a.signal("start"); // still ringing later: again
      expect(a.sent).toHaveLength(2);
      await a.signal("end");
      expect([a.sent.length, a.sent[2].headers.topic]).toEqual([3, "call"]);
      expect(await a.ben.call("GET", "/api/push/kind")).toMatchObject({ kind: "missed", name: "Anna" });
    } finally { a.restore(); }
  });

  it("counts unread messages per chat, without history and without text", async () => {
    const a = await setup();
    try {
      await a.run("INSERT INTO messages (id, msg_id, conv_user, sender_user, sender_device, recipient_device, blob, created_at) VALUES ('old', 'old', 'user_anna', 'user_anna', 'x', ?, 'x', 1)", a.ben.device);
      await a.message("m1");
      await a.message("m2");
      await webpush.wake(a.env, a.ben.id, "msg", undefined, a.anna.id);
      const info = await a.ben.call("GET", "/api/push/kind");
      expect(info).toEqual({ kind: "msg", conv: a.anna.id, who: a.anna.id, name: "Anna", count: 2, unread: 2 });
      await new Promise((r) => setTimeout(r, 20));
      expect(await a.ben.call("POST", "/api/push/seen", { conv: a.anna.id })).toEqual({ ok: true });
      expect(await a.ben.call("GET", "/api/push/kind")).toMatchObject({ unread: 0, conv: "" });
    } finally { a.restore(); }
  });

  it("wakes for party invitations and friend requests, and respects what was switched off", async () => {
    const a = await setup();
    try {
      await a.anna.call("POST", "/api/party", { invite: [a.ben.id] });
      expect(a.sent).toHaveLength(1);
      expect(await a.ben.call("GET", "/api/push/kind")).toMatchObject({ kind: "party", name: "Anna" });
      expect(await a.ben.call("PUT", "/api/push/prefs", { off: ["call", "nonsense"], names: false })).toEqual({ ok: true });
      expect(await a.ben.call("GET", "/api/push/prefs")).toEqual({ off: ["call"], names: false });
      await a.signal("start");
      await a.signal("end"); // missed calls belong to calls
      expect(a.sent).toHaveLength(1);
      await webpush.wake(a.env, a.ben.id, "friend", undefined, a.anna.id);
      expect(a.sent).toHaveLength(2);
      expect(await a.ben.call("GET", "/api/push/kind")).toMatchObject({ kind: "friend", name: "" });
    } finally { a.restore(); }
  });

  it("signs as Apple expects and drops a subscription made for another key", async () => {
    const a = await setup();
    try {
      await webpush.wake(a.env, a.ben.id, "msg", undefined, a.anna.id);
      const claims = JSON.parse(new TextDecoder().decode(unb64url(a.sent[0].headers.authorization.split(".")[1])));
      expect(claims.aud).toBe("https://web.push.apple.com");
      expect(claims.sub).toBe("https://localhost:8787");
      expect(claims.exp - Date.now() / 1000).toBeLessThan(24 * 3600);
      await webpush.wake(a.env, a.ben.id, "friend", undefined, a.anna.id);
      expect(a.sent[1].headers.authorization).toBe(a.sent[0].headers.authorization); // Apple: not a new token each time
      await webpush.wake(a.env, a.ben.id, "party", (async () => Response.json({ reason: "VapidPkHashMismatch" }, { status: 400 })) as unknown as typeof fetch, a.anna.id);
      expect((await a.env.DB.prepare("SELECT COUNT(*) AS n FROM push_subs").first<{ n: number }>())!.n).toBe(0);
    } finally { a.restore(); }
  });

  it("removes port 53 from the relay addresses but keeps 5349", () => {
    expect(usableIce([{ urls: ["turn:t.example:53?transport=udp", "turns:t.example:5349?transport=tcp", "stun:s.example:53", "turn:t.example:3478"] }, { urls: "stun:x.example:53" }]))
      .toEqual([{ urls: ["turns:t.example:5349?transport=tcp", "turn:t.example:3478"] }]);
  });
});
