// Game pictures: the size limits, only one's own devices, and nothing stays behind.
import { describe, expect, it } from "vitest";
import { route } from "../src/index";
import { sha256Hex } from "../src/util";
import type { Env } from "../src/env";
import { makeDb } from "./d1shim";

const BLOB = "A".repeat(100);
type Who = { user: string; device: string };

async function world() {
  const hub = () => ({ fetch: async () => Response.json({ ok: true, devices: [] }) });
  const env = { DB: makeDb(), RP_ID: "localhost", ORIGINS: "http://localhost:8787", ENVIRONMENT: "development", HUB: { idFromName: (n: string) => n, get: hub } } as unknown as Env;
  const t = Date.now();
  const tokens = new Map<string, string>();
  async function person(user: string, devices: [string, "app" | "passkey"][]) {
    await env.DB.prepare("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES (?, ?, ?, 0, ?)").bind(user, user.replace("_", ""), user, t).run();
    for (const [device, method] of devices) {
      const token = (device + "x".repeat(40)).slice(0, 40);
      tokens.set(device, token);
      await env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?)").bind(device, user, device, device, t, t).run();
      await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, device_id, method, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(await sha256Hex(token), user, device, method, t, t + 3_600_000).run();
    }
    return devices.map(([device]) => ({ user, device }));
  }
  const [annPc, annWeb, annLap] = await person("u_ann", [["dev_ann_pc", "app"], ["dev_ann_web", "passkey"], ["dev_ann_laptop", "app"]]);
  const [bob] = await person("u_bob", [["dev_bob_pc", "app"]]);
  async function call(who: Who, method: string, path: string, body?: unknown) {
    const raw = body instanceof Uint8Array;
    const headers: Record<string, string> = { authorization: "Bearer " + tokens.get(who.device) };
    if (body !== undefined) headers["content-type"] = raw ? "application/octet-stream" : "application/json";
    let res: Response;
    try { res = await route(new Request("http://localhost:8787" + path, { method, headers, body: raw ? body : body === undefined ? undefined : JSON.stringify(body) }), env); }
    catch (e: any) { return { status: e.status as number, json: { error: e.code ?? e.message } as any, bytes: new Uint8Array() }; }
    const bytes = new Uint8Array(await res.arrayBuffer());
    let json: any = {};
    try { json = JSON.parse(new TextDecoder().decode(bytes)); } catch { /* a pack */ }
    return { status: res.status, json, bytes };
  }
  const count = async (table: string) => (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<{ n: number }>())!.n;
  async function pack(fill: number, size = 1000) {
    const data = new Uint8Array(size).fill(fill);
    const id = [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map((b) => b.toString(16).padStart(2, "0")).join("");
    return { id, data };
  }
  const put = (p: { id: string; data: Uint8Array }, who = annPc) => call(who, "PUT", "/api/pc/pics/pack/" + p.id, p.data);
  const list = (ids: string[], to = [annWeb]) => call(annPc, "PUT", "/api/pc/pics", { packs: ids, copies: to.map((d) => ({ device: d.device, blob: BLOB })) });
  return { env, annPc, annWeb, annLap, bob, call, count, pack, put, list };
}

describe("game pictures", () => {
  it("takes packs from the app only, checks their name and size", async () => {
    const w = await world();
    const a = await w.pack(1);
    expect((await w.put(a, w.annWeb)).json.error).toBe("app_only");
    expect((await w.put({ id: "0".repeat(64), data: a.data })).json.error).toBe("bad_pack");
    expect((await w.put(await w.pack(2, 300 * 1024))).status).toBe(413);
    expect((await w.put(a)).status).toBe(200);
    expect((await w.put(a)).status).toBe(200);
    expect(await w.count("pic_packs")).toBe(1);
  });

  it("caps what one PC keeps", async () => {
    const w = await world();
    const ids: string[] = [];
    for (let i = 0; i < 13; i++) { const p = await w.pack(i, 250 * 1024); expect((await w.put(p)).status).toBe(200); ids.push(p.id); }
    expect((await w.list(ids)).json.error).toBe("pics_full");
    expect((await w.list(ids.slice(0, 12))).status).toBe(200);
    expect(await w.count("pic_packs")).toBe(12);
    expect((await w.list(Array(31).fill(ids[0]))).json.error).toBe("bad_pack");
  });

  it("gives packs and lists to one's own devices only", async () => {
    const w = await world();
    const a = await w.pack(1);
    await w.put(a);
    for (const to of [[w.bob], [w.annPc]]) expect((await w.list([a.id], to)).json.error).toBe("devices_changed");
    expect((await w.list(["f".repeat(64)])).json.error).toBe("packs_missing");
    expect((await w.list([a.id])).status).toBe(200);
    expect((await w.call(w.annWeb, "GET", "/api/pc/pics")).json.sets).toEqual([{ device: "dev_ann_pc", blob: BLOB }]);
    expect((await w.call(w.annWeb, "GET", `/api/pc/pics/pack/dev_ann_pc/${a.id}`)).bytes).toEqual(a.data);
    expect((await w.call(w.bob, "GET", "/api/pc/pics")).json.sets).toEqual([]);
    expect((await w.call(w.bob, "GET", `/api/pc/pics/pack/dev_ann_pc/${a.id}`)).status).toBe(404);
    expect((await w.call(w.annPc, "GET", "/api/pc/pics/mine")).json).toEqual({ packs: [a.id], devices: ["dev_ann_web"] });
  });

  it("drops what the new list no longer names", async () => {
    const w = await world();
    const a = await w.pack(1), b = await w.pack(2);
    await w.put(a); await w.put(b);
    await w.list([a.id, b.id]);
    await w.list([b.id], [w.annWeb, w.annLap]);
    expect(await w.count("pic_packs")).toBe(1);
    expect(await w.count("pic_index")).toBe(2);
  });

  it("removes everything when the PC is switched off, removed or the account goes", async () => {
    for (const gone of ["snapshot", "pics", "revoke", "account"] as const) {
      const w = await world();
      const a = await w.pack(1);
      await w.put(a);
      await w.list([a.id]);
      const r = gone === "snapshot" ? await w.call(w.annPc, "DELETE", "/api/pc/snapshot")
        : gone === "pics" ? await w.call(w.annPc, "DELETE", "/api/pc/pics")
        : gone === "revoke" ? await w.call(w.annWeb, "DELETE", "/api/devices/dev_ann_pc")
        : await w.call(w.annWeb, "DELETE", "/api/me");
      expect([gone, r.status]).toEqual([gone, 200]);
      expect([gone, await w.count("pic_packs"), await w.count("pic_index")]).toEqual([gone, 0, 0]);
    }
  });
});
