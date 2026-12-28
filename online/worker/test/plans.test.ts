import { beforeEach, describe, expect, it } from "vitest";
import { makeDb } from "./d1shim";
import * as plans from "../src/plans";
import * as quests from "../src/quests";
import * as showcase from "../src/showcase";
import { runReminders, setReminder } from "../src/reminders";
import { deleteAccount } from "../src/auth";
import type { Env, Session } from "../src/env";

let env: Env;
let hub: { user: string; id: string; at: number }[];
const blob = "A".repeat(80);
const HOUR = 3600_000;

beforeEach(async () => {
  hub = [];
  const HUB = { idFromName: (n: string) => n, get: () => ({ fetch: async (_u: string, i: any) => { hub.push(JSON.parse(i.body)); return Response.json({}); } }) };
  env = { DB: makeDb(), HUB: HUB as any, RP_ID: "x", RP_NAME: "x", ORIGINS: "http://localhost" } as Env;
});

const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).run();
async function person(name: string): Promise<Session> {
  const userId = "user-" + name, deviceId = "dev-" + name + "-1";
  await run("INSERT INTO users (id, username, display_name, created_at) VALUES (?, ?, ?, 0)", userId, name, name);
  await run("INSERT INTO devices (id, user_id, pub, label, created_at) VALUES (?, ?, ?, 'T', 0)", deviceId, userId, "pub-" + name);
  return { userId, deviceId, method: "passkey" } as Session;
}
const befriend = (a: Session, b: Session) => {
  const [x, y] = [a.userId, b.userId].sort();
  return run("INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES (?, ?, ?, 'accepted', 0)", x, y, x);
};
const block = (a: Session, b: Session) => run("INSERT INTO blocks (blocker, blocked, created_at) VALUES (?, ?, 0)", a.userId, b.userId);
const copies = (...who: Session[]) => who.map((w) => ({ device: w.deviceId, blob }));
const req = (body: unknown, method = "POST") => new Request("http://localhost/x", { method, body: JSON.stringify(body) });
const listOf = async (s: Session) => ((await (await plans.list(env, s)).json()) as any).plans;
const code = (p: Promise<unknown>) => p.then(() => "ok", (e) => e.code as string);
const make = async (s: Session, to: Session, at = Date.now() + 5 * HOUR) =>
  ((await (await plans.create(req({ to: to.userId, at, copies: copies(s, to) }), env, s)).res.json()) as any).id as string;

describe("game night", () => {
  it("is for the two friends only, and reminds both", async () => {
    const [a, b, c] = [await person("anna"), await person("ben"), await person("cleo")];
    await befriend(a, b);
    const id = await make(a, b);
    expect((await listOf(b))[0]).toMatchObject({ id, conv: a.userId, blob });
    expect(await listOf(c)).toEqual([]);
    expect(hub.map((h) => h.user).sort()).toEqual([a.userId, b.userId]);
    expect(await plans.reminderDue(env, b.userId, id)).toEqual({ peer: a.userId });
    expect(await plans.reminderDue(env, c.userId, id)).toBeNull();
    expect(await code(plans.cancel(env, b, id))).toBe("not_owner");
    expect(await code(plans.cancel(env, c, id))).toBe("no_plan");
    expect(await code(make(a, c))).toBe("not_friends");
  });

  it("answers, stops reminding a no, and forgets answers when the time moves", async () => {
    const [a, b] = [await person("anna"), await person("ben")];
    await befriend(a, b);
    const id = await make(a, b);
    await plans.answer(req({ remind: false, copies: copies(a, b) }), env, b, id);
    expect((await listOf(a))[0].answers).toHaveLength(1);
    expect(await plans.reminderDue(env, b.userId, id)).toBeNull();
    await plans.change(req({ at: Date.now() + 9 * HOUR, copies: copies(a, b) }, "PUT"), env, a, id);
    expect((await listOf(a))[0].answers).toEqual([]);
  });

  it("lets nothing pass a block and does not say so", async () => {
    const [a, b] = [await person("anna"), await person("ben")];
    await befriend(a, b);
    await block(b, a);
    const id = await make(a, b);
    expect(await listOf(b)).toEqual([]);
    expect((await listOf(a))[0].id).toBe(id);
    expect(hub.map((h) => h.user)).toEqual([a.userId]);
    expect(await code(make(b, a))).toBe("blocked_by_you");
  });

  it("limits plans per chat, checks time and devices", async () => {
    const [a, b] = [await person("anna"), await person("ben")];
    await befriend(a, b);
    expect(await code(make(a, b, Date.now() - HOUR))).toBe("bad_time");
    expect(await code(plans.create(req({ to: b.userId, at: Date.now() + HOUR, copies: copies(a) }), env, a))).toBe("devices_changed");
    for (let i = 0; i < 5; i++) await make(a, b);
    expect(await code(make(a, b))).toBe("plan_limit");
    await deleteAccount(env, b);
    expect(await listOf(a)).toEqual([]);
  });

  it("closes group plans when the parents closed groups", async () => {
    const [a, b] = [await person("anna"), await person("ben")];
    await run("INSERT INTO chat_groups (id, name, owner, created_at) VALUES ('group-001', 'G', ?, 0)", a.userId);
    for (const u of [a, b]) await run("INSERT INTO group_members (group_id, user_id) VALUES ('group-001', ?)", u.userId);
    await plans.create(req({ group: "group-001", at: Date.now() + HOUR, copies: copies(a, b) }), env, a);
    expect(await listOf(b)).toHaveLength(1);
    await run("INSERT INTO managed (user_id, secret_hash, pc, created_at, groups) VALUES (?, 'h', 'PC', 0, 1)", b.userId);
    expect(await listOf(b)).toEqual([]);
  });
});

describe("weekly tasks circle", () => {
  it("needs a yes before anything is shared, and leaving removes it", async () => {
    const [a, b, c] = [await person("anna"), await person("ben"), await person("cleo")];
    await befriend(a, b);
    expect(await code(quests.invite(req({ invite: [c.userId] }), env, a))).toBe("not_friends");
    const id = ((await (await quests.invite(req({ invite: [b.userId] }), env, a)).res.json()) as any).id;
    const circles = async (s: Session) => ((await (await quests.list(env, s)).json()) as any).circles;
    expect((await circles(b))[0].people.every((p: any) => !p.devices.length)).toBe(true);
    expect(await code(quests.share(req({ copies: copies(a) }), env, b, id))).toBe("not_joined");
    expect(await code(quests.join(env, c, id))).toBe("no_quest");
    await quests.join(env, b, id);
    await quests.share(req({ copies: copies(a, b) }), env, b, id);
    expect((await circles(a))[0].people.find((p: any) => p.id === b.userId)).toMatchObject({ blob, device: b.deviceId });
    await quests.leave(env, b, id);
    expect(await circles(b)).toEqual([]);
    await quests.leave(env, a, id);
    expect(await circles(a)).toEqual([]);
  });
});

describe("favourite trophies", () => {
  it("is off until chosen, for friends only, gone at once, nothing for the blocked", async () => {
    const [a, b, c] = [await person("anna"), await person("ben"), await person("cleo")];
    await befriend(a, b);
    const of = async (s: Session) => ((await (await showcase.ofFriend(env, s, a.userId)).json()) as any).showcase;
    expect(await of(b)).toBeNull();
    expect(await code(showcase.put(req({ copies: copies(a, c) }, "PUT"), env, a))).toBe("not_friends");
    await showcase.put(req({ copies: copies(a, b) }, "PUT"), env, a);
    expect(await of(b)).toMatchObject({ blob, device: a.deviceId });
    expect(await code(of(c))).toBe("not_friends");
    await block(a, b);
    expect(await of(b)).toBeNull();
    await run("DELETE FROM blocks");
    await showcase.remove(env, a, "pick");
    expect(await of(b)).toBeNull();
    expect(await code(showcase.putList(req({ copies: copies(a) }, "PUT"), env, a))).toBe("app_only");
  });
});

describe("reminder storage", () => {
  it("sets the earliest alarm and fires once", async () => {
    const map = new Map<string, number>();
    let alarm: number | null = null;
    const st = {
      get: async (k: string) => map.get(k), put: async (k: string, v: number) => void map.set(k, v), delete: async (k: string) => map.delete(k),
      list: async () => new Map(map), getAlarm: async () => alarm, setAlarm: async (t: number) => void (alarm = t),
    } as any;
    await setReminder(st, "late", 3000, 0);
    await setReminder(st, "soon", 1000, 0);
    expect(alarm).toBe(1000);
    const fired: string[] = [];
    const fire = async (id: string) => void fired.push(id);
    expect(await runReminders(st, fire, 2000)).toBe(3000);
    await runReminders(st, fire, 2000);
    expect(fired).toEqual(["soon"]);
    await setReminder(st, "late", 0, 0);
    expect(map.size).toBe(0);
  });
});
