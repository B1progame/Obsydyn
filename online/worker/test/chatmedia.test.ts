// The two new routes, called directly (index.ts does not know them yet): who may signal whom, and who may
// remove which copies of a message.
import { describe, expect, it } from "vitest";
import * as p2p from "../src/p2p";
import * as retract from "../src/retract";
import { sendGroupMessage } from "../src/groups";
import type { Env, Session } from "../src/env";
import { makeDb } from "./d1shim";

const BLOB = "A".repeat(100);

async function world() {
  const sent: { user: string; msg: any }[] = [];
  const HUB = { idFromName: (n: string) => n, get: (user: string) => ({ fetch: async (_u: string, init: RequestInit) => { sent.push({ user, msg: JSON.parse(init.body as string).msg }); return Response.json({ delivered: true }); } }) };
  const env = { DB: makeDb(), HUB } as unknown as Env;
  const run = (sql: string, ...v: unknown[]) => env.DB.prepare(sql).bind(...v).run();
  for (const u of ["ann", "bob", "cat", "eve"]) {
    await run("INSERT INTO users (id, username, display_name, is_admin, created_at) VALUES (?, ?, ?, 0, 0)", "user_" + u, u, u);
    await run("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES (?, ?, ?, 'x', 0)", "dev_" + u + "_one", "user_" + u, "pub" + u);
  }
  await run("INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES ('user_ann', 'user_bob', 'user_ann', 'accepted', 0)");
  await run("INSERT INTO chat_groups (id, name, owner, created_at) VALUES ('group_one_1', 'g', 'user_ann', 0)");
  for (const u of ["ann", "cat"]) await run("INSERT INTO group_members (group_id, user_id) VALUES ('group_one_1', ?)", "user_" + u);
  const as = (u: string) => ({ userId: "user_" + u, deviceId: "dev_" + u + "_one" }) as Session;
  const signal = async (u: string, body: unknown) => {
    try { return (await (await p2p.signal(new Request("http://x/api/p2p", { method: "POST", body: JSON.stringify(body) }), env, as(u))).json()) as any; }
    catch (e: any) { return { error: e.code as string }; }
  };
  return { env, run, as, signal, sent };
}

describe("set-up of a direct connection", () => {
  it("reaches friends and fellow group members and nobody else", async () => {
    const w = await world();
    expect(await w.signal("ann", { device: "dev_bob_one", blob: BLOB })).toEqual({ delivered: true });
    expect(w.sent[0].msg).toMatchObject({ type: "p2p", from: "user_ann", fromDevice: "dev_ann_one", blob: BLOB });
    expect(await w.signal("ann", { device: "dev_cat_one", blob: BLOB, group: "group_one_1" })).toEqual({ delivered: true });
    expect(await w.signal("ann", { device: "dev_cat_one", blob: BLOB })).toEqual({ error: "not_friends" });
    expect(await w.signal("eve", { device: "dev_ann_one", blob: BLOB })).toEqual({ error: "not_friends" });
    expect(await w.signal("eve", { device: "dev_ann_one", blob: BLOB, group: "group_one_1" })).toEqual({ error: "not_friends" });
    expect(w.sent).toHaveLength(2);
  });
  it("is silent for the blocked and refuses what is too large or malformed", async () => {
    const w = await world();
    await w.run("INSERT INTO blocks (blocker, blocked, created_at) VALUES ('user_bob', 'user_ann', 0)");
    expect(await w.signal("ann", { device: "dev_bob_one", blob: BLOB })).toEqual({ delivered: false });
    expect(w.sent).toHaveLength(0);
    expect((await w.signal("ann", { device: "dev_bob_one", blob: "A".repeat(50_000) })).error).toBe("bad_blob");
    expect((await w.signal("ann", { device: "../x", blob: BLOB })).error).toBe("bad_device");
    expect((await w.signal("ann", { device: "dev_nobody_1", blob: BLOB }))).toEqual({ delivered: false });
  });
});

describe("removing a message", () => {
  it("the author removes every copy, anyone else only their own", async () => {
    const w = await world();
    const add = (id: string, msg: string, sender: string, rcpt: string) =>
      w.run("INSERT INTO messages (id, msg_id, conv_user, sender_user, sender_device, recipient_device, blob, created_at) VALUES (?, ?, 'x', ?, ?, ?, ?, 0)", id, msg, "user_" + sender, "dev_" + sender + "_one", "dev_" + rcpt + "_one", BLOB);
    await add("r1", "msg_first_01", "ann", "ann"); await add("r2", "msg_first_01", "ann", "bob"); await add("r3", "msg_other_02", "bob", "ann");
    const left = async () => (await w.env.DB.prepare("SELECT id FROM messages ORDER BY id").all<{ id: string }>()).results.map((r) => r.id);
    const del = (u: string, q: string) => retract.remove(w.env, w.as(u), new URL("http://x/api/message?" + q));
    await del("bob", "id=msg_first_01&all=1");
    await del("eve", "id=msg_first_01");
    expect(await left()).toEqual(["r1", "r2", "r3"]);
    await del("bob", "id=msg_first_01");
    expect(await left()).toEqual(["r1", "r3"]);
    await del("ann", "id=msg_first_01&all=1");
    expect(await left()).toEqual(["r3"]);
    await expect(del("ann", "id=x%27--&all=1")).rejects.toMatchObject({ code: "bad_id" });
  });
});

describe("the size of a group message", () => {
  it("takes 40 copies of 16 KiB and refuses larger ones", async () => {
    const w = await world();
    const ids = ["dev_ann_one", "dev_cat_one"];
    for (const u of ["ann", "cat"]) for (let i = ids.length; i < (u === "ann" ? 21 : 40); i++) {
      const id = `dev_${u}_x${i}`;
      await w.run("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES (?, ?, ?, 'x', 0)", id, "user_" + u, "pub" + id);
      ids.push(id);
    }
    const send = async (size: number) => {
      const body = JSON.stringify({ copies: ids.map((device) => ({ device, blob: "A".repeat(size) })) });
      try { return (await sendGroupMessage(new Request("http://x/", { method: "POST", body }), w.env, w.as("ann"), "group_one_1")).res.status; }
      catch (e: any) { return e.code as string; }
    };
    expect(ids).toHaveLength(40);
    expect(await send(16 * 1024)).toBe(200);
    expect(await send(16 * 1024 + 4)).toBe("bad_blob");
  });
});
