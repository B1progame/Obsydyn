// My PC, trophies for friends, block and mute: what the server refuses.
import { describe, expect, it } from "vitest";
import { route } from "../src/index";
import { sha256Hex } from "../src/util";
import type { Env } from "../src/env";
import { makeDb } from "./d1shim";

const BLOB = "A".repeat(100);
type Who = { user: string; device: string };

async function world() {
  const online = new Set<string>(), pushed: { user: string; msg: any }[] = [], kicked: string[] = [];
  const hub = (user: string) => ({
    fetch: async (url: string, init?: RequestInit) => {
      const path = new URL(url).pathname, body = JSON.parse((init?.body as string) ?? "{}");
      if (path === "/push") pushed.push({ user, msg: body });
      if (path === "/kick" && body.device) { kicked.push(body.device); online.delete(body.device); }
      if (path === "/devices") return Response.json({ devices: [...online] });
      if (path === "/direct") { const delivered = online.has(body.device); if (delivered) pushed.push({ user, msg: body.msg }); return Response.json({ delivered }); }
      return Response.json({ ok: true });
    },
  });
  const env = { DB: makeDb(), RP_ID: "localhost", ORIGINS: "http://localhost:8787", ENVIRONMENT: "development", HUB: { idFromName: (n: string) => n, get: (n: string) => hub(n) } } as unknown as Env;
  const t = Date.now();
  const tokens = new Map<string, string>();
  async function person(user: string, devices: [string, "app" | "passkey"][]) {
    await env.DB.prepare("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES (?, ?, ?, 0, ?)").bind(user, user.replace("_", ""), user, t).run();
    for (const [device, method] of devices) {
      await env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES (?, ?, ?, 'x', ?)").bind(device, user, "pub" + device, t).run();
      const token = (device + "x".repeat(40)).slice(0, 40);
      tokens.set(device, token);
      await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at, method) VALUES (?, ?, ?, ?, ?, ?)").bind(await sha256Hex(token), user, device, t, t + 3600_000, method).run();
    }
    return devices.map(([device]) => ({ user, device }));
  }
  const call = async (who: Who, method: string, path: string, body?: unknown) => {
    try {
      const r = await route(new Request("http://localhost:8787" + path, { method, headers: { authorization: "Bearer " + tokens.get(who.device), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), env);
      return { status: r.status, json: (await r.json()) as any };
    } catch (e: any) { return { status: e.status as number, json: { error: e.code } as any }; }
  };
  const friends = (a: string, b: string, status = "accepted", requester = a) => {
    const [x, y] = a < b ? [a, b] : [b, a];
    return env.DB.prepare("INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES (?, ?, ?, ?, ?)").bind(x, y, requester, status, t).run();
  };
  const [annPc, annWeb] = await person("user_ann", [["dev_ann_pc", "app"], ["dev_ann_web", "passkey"]]);
  const [bob] = await person("user_bob", [["dev_bob_web", "passkey"]]);
  const [eve] = await person("user_eve", [["dev_eve_web", "passkey"]]);
  await friends("user_ann", "user_bob");
  return { env, call, person, friends, annPc, annWeb, bob, eve, online, pushed, kicked };
}

describe("my PC", () => {
  const share = (w: Awaited<ReturnType<typeof world>>) => w.call(w.annPc, "PUT", "/api/pc/snapshot", { copies: [{ device: w.annWeb.device, blob: BLOB }] });

  it("takes a picture only from the app, only for one's own devices, only of a limited size", async () => {
    const w = await world();
    expect((await w.call(w.annWeb, "PUT", "/api/pc/snapshot", { copies: [{ device: w.annPc.device, blob: BLOB }] })).json.error).toBe("app_only");
    for (const device of [w.bob.device, w.annPc.device]) expect((await w.call(w.annPc, "PUT", "/api/pc/snapshot", { copies: [{ device, blob: BLOB }] })).json.error).toBe("devices_changed");
    expect((await w.call(w.annPc, "PUT", "/api/pc/snapshot", { copies: [{ device: w.annWeb.device, blob: "A".repeat(200_000) }] })).json.error).toBe("bad_blob");
    expect((await share(w)).status).toBe(200);
    expect((await w.call(w.annWeb, "GET", "/api/pc")).json.pcs).toMatchObject([{ device: "dev_ann_pc", online: false }]);
    expect((await w.call(w.bob, "GET", "/api/pc")).json.pcs).toEqual([]);
  });

  it("passes a command on only to one's own sharing PC while it is connected", async () => {
    const w = await world();
    const start = (from: Who, to: string, blob = BLOB) => w.call(from, "POST", "/api/pc/command", { to, blob });
    expect((await start(w.annWeb, w.annPc.device)).json.error).toBe("pc_off");
    await share(w);
    expect((await start(w.annWeb, w.annPc.device)).json.error).toBe("pc_offline");
    w.online.add(w.annPc.device);
    expect((await start(w.bob, w.annPc.device)).json.error).toBe("not_your_device");
    expect((await start(w.annWeb, w.bob.device)).json.error).toBe("not_your_device");
    expect((await start(w.annWeb, w.annPc.device, "A".repeat(3000))).json.error).toBe("bad_blob");
    expect((await start(w.annWeb, w.annPc.device)).status).toBe(200);
    expect(w.pushed.at(-1)).toMatchObject({ user: "user_ann", msg: { type: "pc-command", fromDevice: "dev_ann_web", toDevice: "dev_ann_pc" } });
    expect((await w.env.DB.prepare("SELECT COUNT(*) AS n FROM sealed WHERE blob = ?").bind(BLOB).first<{ n: number }>())!.n).toBe(1); // only the picture
  });

  it("allows a few commands a minute", async () => {
    const w = await world();
    // the limit is kept per server process, so this needs a person of its own
    const [pc, web] = await w.person("user_rate", [["dev_rate_pc", "app"], ["dev_rate_web", "passkey"]]);
    await w.call(pc, "PUT", "/api/pc/snapshot", { copies: [{ device: web.device, blob: BLOB }] });
    w.online.add(pc.device);
    const answers = [];
    for (let i = 0; i < 9; i++) answers.push((await w.call(web, "POST", "/api/pc/command", { to: pc.device, blob: BLOB })).status);
    expect(answers.filter((s) => s === 200)).toHaveLength(6);
    expect(answers.at(-1)).toBe(429);
  });

  it("ends a removed device's access at once", async () => {
    const w = await world();
    await share(w);
    w.online.add(w.annPc.device);
    await w.call(w.annPc, "DELETE", "/api/devices/dev_ann_web");
    expect(w.kicked).toContain("dev_ann_web");
    expect((await w.call(w.annWeb, "GET", "/api/pc")).status).toBe(401);
    expect((await w.env.DB.prepare("SELECT COUNT(*) AS n FROM sealed").first<{ n: number }>())!.n).toBe(0);
  });
});

describe("trophies for friends", () => {
  const put = (w: Awaited<ReturnType<typeof world>>, device: string, blob = BLOB) => w.call(w.annPc, "PUT", "/api/trophies", { copies: [{ device, blob }] });
  it("go to friends only and leave with the switch or the friendship", async () => {
    const w = await world();
    expect((await put(w, w.eve.device)).json.error).toBe("not_friends");
    expect((await put(w, w.annWeb.device)).json.error).toBe("devices_changed");
    expect((await put(w, w.bob.device, "A".repeat(20_000))).json.error).toBe("bad_blob");
    expect((await put(w, w.bob.device)).status).toBe(200);
    expect((await w.call(w.bob, "GET", "/api/trophies/user_ann")).json.trophies).toHaveLength(1);
    expect((await w.call(w.eve, "GET", "/api/trophies/user_ann")).json.error).toBe("not_friends");
    await w.call(w.annPc, "DELETE", "/api/trophies");
    expect((await w.call(w.bob, "GET", "/api/trophies/user_ann")).json.trophies).toEqual([]);
    await put(w, w.bob.device);
    await w.call(w.bob, "DELETE", "/api/friends/user_ann");
    expect((await w.env.DB.prepare("SELECT COUNT(*) AS n FROM sealed").first<{ n: number }>())!.n).toBe(0);
  });
});

describe("block", () => {
  const message = (w: Awaited<ReturnType<typeof world>>, from: Who, to: string) =>
    w.call(from, "POST", "/api/messages", { to, copies: [w.annPc, w.annWeb, w.bob].map((d) => ({ device: d.device, blob: BLOB })) });
  const stored = async (w: Awaited<ReturnType<typeof world>>, device: string) => (await w.env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE recipient_device = ?").bind(device).first<{ n: number }>())!.n;

  it("cannot be used on strangers or oneself", async () => {
    const w = await world();
    expect((await w.call(w.annWeb, "POST", "/api/blocks", { userId: "user_eve" })).json.error).toBe("user_not_found");
    expect((await w.call(w.annWeb, "POST", "/api/blocks", { userId: "user_ann" })).json.error).toBe("cannot_block_self");
  });

  it("stops messages, calls, parties, trophies and requests without telling the blocked person", async () => {
    const w = await world();
    await w.call(w.annPc, "PUT", "/api/trophies", { copies: [{ device: w.bob.device, blob: BLOB }] });
    expect((await w.call(w.annWeb, "POST", "/api/blocks", { userId: "user_bob" })).status).toBe(200);
    w.pushed.length = 0;
    // the blocked person: everything looks accepted and nothing arrives
    expect((await message(w, w.bob, "user_ann")).status).toBe(200);
    expect([await stored(w, w.annWeb.device), await stored(w, w.bob.device)]).toEqual([0, 1]);
    expect((await w.call(w.bob, "POST", "/api/signal", { to: "user_ann", callId: "call_1234", copies: [{ device: w.annWeb.device, blob: BLOB }] })).status).toBe(200);
    expect((await w.call(w.bob, "POST", "/api/party", { invite: ["user_ann"] })).status).toBe(200);
    expect((await w.call(w.annWeb, "GET", "/api/party")).json.parties).toEqual([]);
    expect(w.pushed.filter((p) => p.user === "user_ann" && p.msg.type !== "friends")).toEqual([]);
    expect((await w.call(w.bob, "GET", "/api/friends")).json.friends[0].blocked).toBeUndefined();
    expect((await w.call(w.bob, "GET", "/api/trophies/user_ann")).json.trophies).toEqual([]);
    // the blocker is told plainly
    expect((await message(w, w.annWeb, "user_bob")).json.error).toBe("blocked_by_you");
    expect((await w.call(w.annWeb, "POST", "/api/signal", { to: "user_bob", callId: "call_5678", copies: [{ device: w.bob.device, blob: BLOB }] })).json.error).toBe("blocked_by_you");
    expect((await w.call(w.annWeb, "POST", "/api/party", { invite: ["user_bob"] })).json.error).toBe("blocked_by_you");
    expect((await w.call(w.annPc, "PUT", "/api/trophies", { copies: [{ device: w.bob.device, blob: BLOB }] })).status).toBe(200);
    expect((await w.call(w.bob, "GET", "/api/trophies/user_ann")).json.trophies).toEqual([]);
    expect((await w.call(w.annWeb, "GET", "/api/friends")).json.friends[0].blocked).toBe(true);
    // and it can be undone
    await w.call(w.annWeb, "DELETE", "/api/blocks/user_bob");
    expect((await message(w, w.bob, "user_ann")).status).toBe(200);
    expect(await stored(w, w.annWeb.device)).toBe(1);
  });

  it("holds inside a shared group and for a new friend request", async () => {
    const w = await world();
    await w.friends("user_ann", "user_eve");
    await w.friends("user_bob", "user_eve");
    const group = (await w.call(w.eve, "POST", "/api/groups", { name: "Trio", members: ["user_ann", "user_bob"] })).json.id;
    await w.call(w.annWeb, "POST", "/api/blocks", { userId: "user_bob" });
    const copies = [w.annPc, w.annWeb, w.bob, w.eve].map((d) => ({ device: d.device, blob: BLOB }));
    expect((await w.call(w.bob, "POST", `/api/groups/${group}/messages`, { copies })).status).toBe(200);
    expect([await stored(w, w.annWeb.device), await stored(w, w.eve.device)]).toEqual([0, 1]);
    await w.call(w.annWeb, "DELETE", "/api/friends/user_bob");
    w.pushed.length = 0;
    expect((await w.call(w.bob, "POST", "/api/friends/request", { username: "userann" })).json.status).toBe("pending");
    expect((await w.call(w.annWeb, "GET", "/api/friends")).json.incoming).toEqual([]);
    expect(w.pushed.filter((p) => p.user === "user_ann" && p.msg.type === "friends")).toEqual([]);
    expect((await w.call(w.annWeb, "POST", "/api/friends/request", { username: "userbob" })).json.error).toBe("blocked_by_you");
  });
});

describe("mute", () => {
  it("takes 1 hour, 8 hours, until switched on, and nothing else", async () => {
    const w = await world();
    const mute = (hours: unknown) => w.call(w.bob, "PUT", "/api/mutes", { conv: "user_ann", hours });
    for (const bad of [2, -1, "1", undefined]) expect((await mute(bad)).json.error).toBe("bad_hours");
    expect((await mute(1)).json.until).toBeGreaterThan(Date.now() + 3500_000);
    expect((await mute(0)).json.until).toBe(0);
    expect((await w.call(w.bob, "GET", "/api/mutes")).json.mutes).toEqual([{ conv: "user_ann", until: 0 }]);
    await mute(null);
    expect((await w.call(w.bob, "GET", "/api/mutes")).json.mutes).toEqual([]);
  });
});
