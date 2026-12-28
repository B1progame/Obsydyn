import { describe, expect, it, vi } from "vitest";
import { FRESH_MS, Hub, PARTY_GRACE_MS } from "../src/hub";
import type { Env } from "../src/env";
import { makeDb } from "./d1shim";

vi.stubGlobal("WebSocketRequestResponsePair", class {});

function setup() {
  const store = new Map<string, unknown>();
  let alarm: number | null = null;
  const sockets: any[] = [];
  const socket = (deviceId: string, at = Date.now()) => {
    let attached: any = { deviceId, at };
    const ws = { sent: [] as string[], send: (s: string) => ws.sent.push(s), close: () => {}, serializeAttachment: (v: any) => (attached = v), deserializeAttachment: () => attached };
    sockets.push(ws);
    return ws;
  };
  const ctx = {
    setWebSocketAutoResponse: () => {},
    getWebSocketAutoResponseTimestamp: () => null,
    getWebSockets: (tag?: string) => sockets.filter((w) => !tag || w.deserializeAttachment().deviceId === tag),
    storage: {
      get: async (k: string) => store.get(k),
      put: async (k: string | Record<string, unknown>, v?: unknown) => { for (const [a, b] of typeof k === "string" ? [[k, v]] : Object.entries(k)) store.set(a as string, b); },
      delete: async (k: string | string[]) => { for (const x of [k].flat()) store.delete(x); },
      list: async ({ prefix }: { prefix: string }) => new Map([...store].filter(([k]) => k.startsWith(prefix))),
      getAlarm: async () => alarm,
      setAlarm: async (t: number) => { alarm = t; },
    },
  };
  const env = { DB: makeDb(), HUB: { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ online: false }) }) } } as unknown as Env;
  const hub = new Hub(ctx as unknown as DurableObjectState, env);
  const push = (msg: unknown) => hub.fetch(new Request("https://hub/push", { method: "POST", body: JSON.stringify(msg) }));
  const close = async (ws: any) => { sockets.splice(sockets.indexOf(ws), 1); await hub.webSocketError(ws); };
  return { hub, store, env, socket, push, close, alarm: () => alarm };
}
const queued = (store: Map<string, unknown>) => [...store.keys()].filter((k) => k.startsWith("q:")).length;

describe("hub", () => {
  it("keeps a signal too when the socket has gone quiet (a phone put the page to sleep)", async () => {
    const a = setup();
    a.socket("awake");
    const asleep = a.socket("asleep", Date.now() - FRESH_MS - 1000);
    await a.push({ type: "signal", toDevice: "awake", blob: "x" });
    expect(queued(a.store)).toBe(0);
    await a.push({ type: "signal", toDevice: "asleep", blob: "x" });
    expect([queued(a.store), asleep.sent.length > 0]).toEqual([1, true]);
  });

  it("holds a party seat for a while after a dropped connection, not after being thrown out", async () => {
    const a = setup();
    await a.env.DB.prepare("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES ('u1', 'u1', 'U', 0, 1)").run();
    await a.env.DB.prepare("INSERT INTO parties (id, host, created_at) VALUES ('party_one1', 'u1', 1)").run();
    await a.env.DB.prepare("INSERT INTO party_members (party_id, user_id, device_id) VALUES ('party_one1', 'u1', 'd1')").run();
    const seats = async () => (await a.env.DB.prepare("SELECT COUNT(*) AS n FROM party_members WHERE device_id = 'd1'").first<{ n: number }>())!.n;
    a.store.set("userId", "u1");
    await a.close(a.socket("d1"));
    expect([await seats(), a.alarm()! - Date.now() <= PARTY_GRACE_MS]).toEqual([1, true]);
    await a.hub.alarm(); // too early
    expect(await seats()).toBe(1);
    a.store.set("gone:d1", Date.now() - 1);
    await a.hub.alarm();
    expect(await seats()).toBe(0);

    await a.env.DB.prepare("INSERT INTO parties (id, host, created_at) VALUES ('party_two2', 'u1', 1)").run();
    await a.env.DB.prepare("INSERT INTO party_members (party_id, user_id, device_id) VALUES ('party_two2', 'u1', 'd1')").run();
    const ws = a.socket("d1");
    await a.hub.fetch(new Request("https://hub/kick", { method: "POST", body: JSON.stringify({ device: "d1" }) }));
    await a.close(ws);
    expect(await seats()).toBe(0);
  });
});
