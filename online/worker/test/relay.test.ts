import { afterEach, describe, expect, it, vi } from "vitest";
import * as relay from "../src/relay";
import { route } from "../src/index";
import { sha256Hex } from "../src/util";
import type { Env, Session } from "../src/env";
import { makeDb } from "./d1shim";

const env = (over: Partial<Env> = {}) => ({ DB: makeDb(), TURN_KEY_ID: "k", TURN_API_TOKEN: "t", RP_ID: "localhost", ORIGINS: "http://localhost:8787", ...over }) as unknown as Env;
const me = (id: string) => ({ userId: id, deviceId: "dev_" + id, isAdmin: false }) as Session;
const url = (q = "?relay=1") => new URL("http://localhost:8787/api/ice" + q);
const mint: relay.Mint = async () => ({ iceServers: [{ urls: ["turn:x"], username: "u1", credential: "c" }], username: "u1" });
const body = async (r: Response) => (await r.json()) as any;
const ask = async (e: Env, s: Session) => body(await relay.ice(e, s, url(), mint));
const ringing = (e: Env, a: string, b: string) => relay.noteCall(e, a, b, "start");
const report = (e: Env, s: Session, leases: unknown) =>
  relay.used(new Request("http://localhost/api/ice/used", { method: "POST", body: JSON.stringify({ leases }) }), e, s);
const charged = async (e: Env) => (await e.DB.prepare("SELECT COALESCE(SUM(charged),0) AS n FROM relay_leases").first<{ n: number }>())!.n;

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("relay limit", () => {
  it("reads the limit: default, maximum, off, and nonsense means off", () => {
    const month = (v?: string) => relay.limits({ RELAY_GB_LIMIT: v } as Env).month / relay.GB;
    expect([month(), month("500"), month("5000"), month("0"), month("-3"), month("lots")]).toEqual([200, 500, 900, 0, 0, 0]);
    expect(relay.RESERVE).toBe(1_350_000_000);
  });

  it("gives STUN only without asking, and a relay only to people in a call or party", async () => {
    const e = env();
    expect(await body(await relay.ice(e, me("anna111111"), url(""), mint))).toMatchObject({ turn: true, reason: "direct" });
    expect(await charged(e)).toBe(0);
    expect(await ask(e, me("anna111111"))).toMatchObject({ turn: false, reason: "not_in_call" });
    await ringing(e, "anna111111", "benni11111");
    expect(await ask(e, me("benni11111"))).toMatchObject({ turn: true, ttl: 3600 });
    expect(await charged(e)).toBe(relay.RESERVE);
  });

  it("stops at the monthly budget, also for requests side by side", async () => {
    const e = env({ RELAY_GB_LIMIT: "4", RELAY_DAY_GB: "4", RELAY_PERSON_DAY_GB: "100" }); // room for two
    await ringing(e, "anna111111", "benni11111");
    const all = await Promise.all(Array.from({ length: 8 }, () => ask(e, me("anna111111"))));
    expect(all.filter((r) => r.turn)).toHaveLength(2);
    expect(all.filter((r) => !r.turn).every((r) => r.reason === "limit" && r.iceServers[0].urls[0].startsWith("stun:"))).toBe(true);
    expect(await charged(e)).toBeLessThanOrEqual(4 * relay.GB);
  });

  it("limits one person per day, not the others", async () => {
    const e = env({ RELAY_PERSON_DAY_GB: "2" });
    await ringing(e, "anna111111", "benni11111");
    expect((await ask(e, me("anna111111"))).turn).toBe(true);
    expect((await ask(e, me("anna111111"))).turn).toBe(false);
    expect((await ask(e, me("benni11111"))).turn).toBe(true);
  });

  it("starts afresh in a new month, and a lease over the border counts in both", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2027, 0, 31, 10));
    const e = env({ RELAY_GB_LIMIT: "2", RELAY_DAY_GB: "2" });
    await ringing(e, "anna111111", "benni11111");
    expect((await ask(e, me("anna111111"))).turn).toBe(true);
    expect((await ask(e, me("anna111111"))).turn).toBe(false);
    vi.setSystemTime(Date.UTC(2027, 1, 1, 1));
    await ringing(e, "anna111111", "benni11111");
    expect((await ask(e, me("anna111111"))).turn).toBe(true);
    vi.setSystemTime(Date.UTC(2027, 1, 28, 23, 30));
    await ringing(e, "anna111111", "benni11111");
    await e.DB.prepare("DELETE FROM relay_leases").run();
    expect((await ask(e, me("anna111111"))).turn).toBe(true);
    vi.setSystemTime(Date.UTC(2027, 2, 1, 0, 10)); // the lease from 23:30 is still alive
    expect((await ask(e, me("anna111111"))).turn).toBe(false);
  });

  it("fails closed when the count cannot be read, and hands nothing out when Cloudflare fails", async () => {
    const e = env();
    await ringing(e, "anna111111", "benni11111");
    const broken = { ...e, DB: { prepare: () => { throw new Error("D1 daily limit"); } } } as unknown as Env;
    const spy = vi.fn(mint);
    expect(await body(await relay.ice(broken, me("anna111111"), url(), spy))).toMatchObject({ turn: false, reason: "counter" });
    expect(spy).not.toHaveBeenCalled();
    expect(await body(await relay.ice(e, me("anna111111"), url(), async () => null))).toMatchObject({ turn: false, reason: "unavailable" });
    expect(await charged(e)).toBe(0);
    expect(await ask({ ...e, RELAY_GB_LIMIT: "0" }, me("anna111111"))).toMatchObject({ turn: false, reason: "off" });
  });

  it("lowers a charge only after revoking, once, for the owner of it, never below the floor", async () => {
    const e = env();
    await ringing(e, "anna111111", "benni11111");
    const { lease } = await ask(e, me("anna111111"));
    let ok = false;
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => { calls.push(u); return new Response(null, { status: ok ? 204 : 500 }); });
    await report(e, me("anna111111"), [{ id: lease, bytes: 0 }]);
    expect(await charged(e)).toBe(relay.RESERVE); // not revoked: stays
    ok = true;
    await report(e, me("benni11111"), [{ id: lease, bytes: 0 }]);
    await report(e, me("anna111111"), [{ id: lease, bytes: -5 }, { id: lease, bytes: "0" }]);
    expect(await charged(e)).toBe(relay.RESERVE);
    await report(e, me("anna111111"), [{ id: lease, bytes: 0 }]);
    expect(await charged(e)).toBe(450_000_000); // an hour at 1 Mbit/s, however early the report
    await report(e, me("anna111111"), [{ id: lease, bytes: 0 }]);
    expect(calls.at(-1)).toContain("/credentials/u1/revoke");
    expect(calls).toHaveLength(2);
    expect(relay.chargeAfter(relay.RESERVE, 100e9)).toBe(relay.RESERVE); // never more than reserved
    expect(relay.chargeAfter(relay.RESERVE, 800_000_000)).toBe(960_000_000);
  });

  it("counts requests by sample and shows the card to the owner only; version tells nothing else", async () => {
    const e = env();
    await relay.countRequest(e, 0);
    await relay.countRequest(e, 0.9);
    await expect(relay.costs(e, me("anna111111"))).rejects.toMatchObject({ status: 403 });
    expect(await body(await relay.costs(e, { ...me("anna111111"), isAdmin: true }))).toMatchObject({ requestsToday: 20, relay: { limitGb: 200, usedGb: 0 } });
    const v = await body(await route(new Request("http://localhost:8787/api/version"), e));
    expect(Object.keys(v).sort()).toEqual(["date", "version"]);
  });

  it("is wired into the routes: a ringing signal lets both ends ask", async () => {
    const HUB = { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ ok: true, online: false, devices: [] }) }) };
    const e = env({ HUB } as any);
    const t = Date.now(), run = (sql: string, ...v: unknown[]) => e.DB.prepare(sql).bind(...v).run();
    for (const id of ["anna111111", "benni11111"]) {
      await run("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES (?, ?, ?, 0, ?)", id, id, id, t);
      await run("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES (?, ?, 'p', 'l', ?)", "dev_" + id, id, t);
      await run("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", await sha256Hex(id.padEnd(32, "t")), id, "dev_" + id, t, t + 3600_000);
    }
    await run("INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES ('anna111111', 'benni11111', 'anna111111', 'accepted', ?)", t);
    const as = (id: string, method: string, path: string, b?: unknown) =>
      route(new Request("http://localhost:8787" + path, { method, headers: { origin: "http://localhost:8787", cookie: "sid=" + id.padEnd(32, "t") }, body: b ? JSON.stringify(b) : undefined }), e).then(body);
    vi.stubGlobal("fetch", async () => Response.json({ iceServers: [{ urls: ["turn:t.example:3478", "turn:t.example:53"], username: "abc", credential: "x" }] }));
    expect(await as("benni11111", "GET", "/api/ice?relay=1")).toMatchObject({ turn: false, reason: "not_in_call" });
    await as("anna111111", "POST", "/api/signal", { to: "benni11111", callId: "callcallcall", ring: "start", copies: [{ device: "dev_benni11111", blob: "A".repeat(80) }] });
    const got = await as("benni11111", "GET", "/api/ice?relay=1");
    expect(got).toMatchObject({ turn: true, iceServers: [{ urls: ["turn:t.example:3478"], username: "abc" }] });
  });
});
