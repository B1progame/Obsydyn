import { describe, expect, it } from "vitest";
import { route } from "../src/index";
import type { Env } from "../src/env";
import { sha256Hex } from "../src/util";
import { makeDb } from "./d1shim";

const BLOB = "A".repeat(100);
type Who = { user: string; device: string };

async function world() {
  const pushed: { user: string; msg: any }[] = [];
  const hub = (user: string) => ({
    fetch: async (url: string, init?: RequestInit) => {
      if (new URL(url).pathname === "/push") pushed.push({ user, msg: JSON.parse((init?.body as string) ?? "{}") });
      return Response.json({ ok: true, devices: [] });
    },
  });
  const env = { DB: makeDb(), RP_ID: "localhost", ORIGINS: "http://localhost:8787", ENVIRONMENT: "development", HUB: { idFromName: (n: string) => n, get: (n: string) => hub(n) } } as unknown as Env;
  const t = Date.now();
  const tokens = new Map<string, string>();
  async function person(user: string, devices: string[]): Promise<Who[]> {
    await env.DB.prepare("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES (?, ?, ?, 0, ?)").bind(user, user.replace("_", ""), user, t).run();
    for (const device of devices) {
      await env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES (?, ?, ?, 'x', ?)").bind(device, user, "pub" + device, t).run();
      const token = (device + "x".repeat(40)).slice(0, 40);
      tokens.set(device, token);
      await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at, method) VALUES (?, ?, ?, ?, ?, 'passkey')").bind(await sha256Hex(token), user, device, t, t + 3600_000).run();
    }
    return devices.map((device) => ({ user, device }));
  }
  const call = async (who: Who, method: string, path: string, body?: unknown) => {
    try {
      const r = await route(new Request("http://localhost:8787" + path, { method, headers: { authorization: "Bearer " + tokens.get(who.device), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), env);
      return { status: r.status, json: (await r.json()) as any };
    } catch (e: any) { return { status: e.status as number, json: { error: e.code ?? String(e) } as any }; }
  };
  const friends = (a: string, b: string) => {
    const [x, y] = a < b ? [a, b] : [b, a];
    return env.DB.prepare("INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES (?, ?, ?, 'accepted', ?)").bind(x, y, a, t).run();
  };
  const [ann, ann2] = await person("user_ann", ["dev_ann_one", "dev_ann_two"]);
  const [bob] = await person("user_bob", ["dev_bob_one"]);
  const [eve] = await person("user_eve", ["dev_eve_one"]);
  await friends("user_ann", "user_bob");
  const copies = [ann, ann2, bob].map((w) => ({ device: w.device, blob: BLOB }));
  const send = (cid?: string) => call(ann, "POST", "/api/messages", { to: bob.user, copies, cid });
  const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM messages").first<{ n: number }>())!.n;
  return { env, call, friends, ann, ann2, bob, eve, pushed, send, count, copies };
}

describe("sending once", () => {
  it("a retry with the same client id stores and pushes nothing new", async () => {
    const w = await world();
    const a = await w.send("client-id-1");
    const pushes = w.pushed.length;
    const b = await w.send("client-id-1");
    expect(b.json).toEqual(a.json);
    expect(await w.count()).toBe(3);
    expect(w.pushed).toHaveLength(pushes);
    await w.send("client-id-2");
    expect(await w.count()).toBe(6);
  });

  it("the client id is told only to the sender's own devices", async () => {
    const w = await world();
    await w.send("client-id-1");
    expect(w.pushed.filter((p) => p.user === "user_bob").every((p) => !("cid" in p.msg))).toBe(true);
    expect((await w.call(w.ann, "GET", "/api/messages?conv=user_bob")).json.messages[0].cid).toBe("client-id-1");
    expect((await w.call(w.bob, "GET", "/api/messages?conv=user_ann")).json.messages[0].cid).toBeUndefined();
  });

  it("keeps order, and `after` returns only what is newer", async () => {
    const w = await world();
    const first = (await w.send("client-id-1")).json;
    await new Promise((r) => setTimeout(r, 5));
    const second = (await w.send("client-id-2")).json;
    const all = (await w.call(w.bob, "GET", "/api/messages?conv=user_ann")).json.messages;
    expect(all.map((m: any) => m.msgId)).toEqual([first.msgId, second.msgId]);
    const newer = (await w.call(w.bob, "GET", `/api/messages?conv=user_ann&after=${second.at}`)).json.messages;
    expect(newer.map((m: any) => m.msgId)).toEqual([second.msgId]);
  });

  it("the checks are as before", async () => {
    const w = await world();
    expect((await w.call(w.eve, "POST", "/api/messages", { to: "user_bob", copies: [{ device: w.bob.device, blob: BLOB }] })).json.error).toBe("not_friends");
    expect((await w.call(w.ann, "POST", "/api/messages", { to: "user_bob", copies: w.copies.slice(1) })).json.error).toBe("devices_changed");
    await w.env.DB.prepare("INSERT INTO blocks (blocker, blocked, created_at) VALUES ('user_ann', 'user_bob', 1)").run();
    expect((await w.send("client-id-9")).json.error).toBe("blocked_by_you");
    expect(await w.count()).toBe(0);
  });
});

describe("delivered", () => {
  const ack = (w: Awaited<ReturnType<typeof world>>, who: Who, ids: string[]) => w.call(who, "POST", "/api/messages/ack", { ids });
  const delivered = async (w: Awaited<ReturnType<typeof world>>) => (await w.call(w.ann, "GET", "/api/messages?conv=user_bob")).json.delivered;

  it("only once a device of the other person has said so", async () => {
    const w = await world();
    const id = (await w.send("client-id-1")).json.msgId;
    await ack(w, w.ann2, [id]); // one's own other device does not count
    await ack(w, w.eve, [id]); // nor someone who has no copy
    expect(await delivered(w)).toEqual([]);
    w.pushed.length = 0;
    expect((await ack(w, w.bob, [id])).status).toBe(200);
    expect(await delivered(w)).toEqual([id]);
    expect(w.pushed).toEqual([{ user: "user_ann", msg: { type: "delivered", conv: "user_bob", ids: [id] } }]);
  });

  it("someone who blocked the writer gets nothing, and it never reads as delivered", async () => {
    const w = await world();
    await w.env.DB.prepare("INSERT INTO blocks (blocker, blocked, created_at) VALUES ('user_bob', 'user_ann', 1)").run();
    const r = await w.send("client-id-1");
    expect(r.status).toBe(200); // it looks sent
    expect(w.pushed.filter((p) => p.user === "user_bob")).toEqual([]);
    await ack(w, w.bob, [r.json.msgId]);
    expect(await delivered(w)).toEqual([]);
  });

  it("a group counts as delivered when every other member has it", async () => {
    const w = await world();
    await w.friends("user_ann", "user_eve");
    const g = (await w.call(w.ann, "POST", "/api/groups", { name: "three", members: ["user_bob", "user_eve"] })).json.id;
    const copies = [w.ann, w.ann2, w.bob, w.eve].map((x) => ({ device: x.device, blob: BLOB }));
    const send = () => w.call(w.ann, "POST", `/api/groups/${g}/messages`, { copies, cid: "group-id-1" });
    const id = (await send()).json.msgId;
    expect((await send()).json.msgId).toBe(id);
    expect(await w.count()).toBe(4);
    const state = async () => (await w.call(w.ann, "GET", `/api/messages?conv=${g}`)).json.delivered;
    await ack(w, w.bob, [id]);
    expect(await state()).toEqual([]);
    await ack(w, w.eve, [id]);
    expect(await state()).toEqual([id]);
  });
});
