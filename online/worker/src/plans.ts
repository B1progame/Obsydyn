// Game night: a day and time proposed in a chat between two or in a group. Title, games, note and each answer
// are sealed per device; the server knows the time, who is in it and who does not want to be woken.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, randomId, readJson, validId } from "./util";
import { areFriends } from "./social";
import { blockState, type BlockState } from "./blocks";
import { lockState } from "./manage";
import { copyFor, devicesOf, keep, parseCopies, type Copies } from "./copies";

export const REMIND_BEFORE = 30 * 60_000;
const AHEAD_MAX = 90 * 86400_000;
const KEPT_AFTER = 2 * 86400_000;
const SHOWN_AFTER = 12 * 3600_000;
const PER_CONV = 5;
const PER_OWNER = 15;
const MAX_COPIES = 80;
const PLAN_BLOB = 3000;
const ANSWER_BLOB = 600;

export type Push = { user: string; msg: unknown };
type Result = { res: Response; push: Push[] };
type Row = { id: string; owner: string; group_id: string | null; user_a: string | null; user_b: string | null; at: number; src_device: string; copies: string; updated_at: number };
type Conv = { group: string | null; members: string[] };

const otherOf = (p: Row, me: string) => (p.user_a === me ? p.user_b! : p.user_a!);

async function membersOf(env: Env, group: string): Promise<string[]> {
  const r = await env.DB.prepare("SELECT user_id FROM group_members WHERE group_id = ?").bind(group).all<{ user_id: string }>();
  return r.results.map((x) => x.user_id);
}

async function requireGroups(env: Env, userId: string): Promise<void> {
  if ((await lockState(env, userId)).groups) throw new HttpError(403, "groups_locked");
}

/** The plan, if this person has any business with it; "no_plan" otherwise, whatever the reason. */
async function load(env: Env, me: string, id: string): Promise<{ plan: Row; conv: Conv; blocked: BlockState }> {
  validId(id, "no_plan");
  const plan = await env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(id).first<Row>();
  if (!plan) throw new HttpError(404, "no_plan");
  const blocked = await blockState(env, me);
  if (plan.group_id) {
    const members = await membersOf(env, plan.group_id);
    if (!members.includes(me) || blocked.any(plan.owner)) throw new HttpError(404, "no_plan");
    await requireGroups(env, me);
    return { plan, conv: { group: plan.group_id, members }, blocked };
  }
  if (plan.user_a !== me && plan.user_b !== me) throw new HttpError(404, "no_plan");
  const other = otherOf(plan, me);
  if (blocked.mine.has(other) || !(await areFriends(env, me, other))) throw new HttpError(404, "no_plan");
  return { plan, conv: { group: null, members: [me, other] }, blocked };
}

/** Every device of every member needs a copy (as with messages); what a block stands between is dropped. */
async function sealedFor(env: Env, me: string, conv: Conv, blocked: BlockState, copies: Copies): Promise<{ copies: Copies; reach: string[] }> {
  const owners = await devicesOf(env, conv.members);
  const got = Object.keys(copies);
  if (got.length !== owners.size || got.some((d) => !owners.has(d))) throw new HttpError(409, "devices_changed");
  return { copies: keep(copies, (d) => !blocked.any(owners.get(d)!)), reach: conv.members.filter((u) => u === me || !blocked.any(u)) };
}

function validAt(v: unknown): number {
  const t = now();
  if (typeof v !== "number" || !Number.isInteger(v) || v < t + 60_000 || v > t + AHEAD_MAX) throw new HttpError(400, "bad_time");
  return v;
}

/** tells each person's Hub when to wake them (0: forget it) */
async function remind(env: Env, users: string[], id: string, at: number): Promise<void> {
  await Promise.allSettled(users.map((user) => env.HUB.get(env.HUB.idFromName(user))
    .fetch("https://hub/remind", { method: "POST", body: JSON.stringify({ user, id, at: at ? at - REMIND_BEFORE : 0 }) })));
}

/** `invite` marks what should also wake a closed page; it names the chat it belongs to */
const tell = (users: string[], me: string, invite?: string): Push[] =>
  users.map((user) => ({ user, msg: { type: "plans", from: me, ...(invite && user !== me ? { invite } : {}) } }));

async function notLocked(env: Env, users: string[], group: boolean): Promise<Set<string>> {
  const out = new Set<string>();
  for (const u of users) {
    const l = await lockState(env, u);
    if (!l.locked && !(group && l.groups)) out.add(u);
  }
  return out;
}

async function wakeList(env: Env, reach: string[], me: string, group: string | null): Promise<Push[]> {
  const awake = await notLocked(env, reach, !!group);
  return reach.map((user) => tell([user], me, awake.has(user) ? group ?? me : undefined)[0]);
}

export async function create(req: Request, env: Env, s: Session): Promise<Result> {
  memLimit("plan:" + s.userId, 30, 3600_000);
  const body = await readJson(req, 300 * 1024);
  const at = validAt(body.at);
  const sealed = parseCopies(body.copies, MAX_COPIES, PLAN_BLOB);
  const blocked = await blockState(env, s.userId);
  let conv: Conv;
  let pair: [string | null, string | null] = [null, null];
  if (body.group !== undefined) {
    const group = validId(body.group, "no_group");
    const members = await membersOf(env, group);
    if (!members.includes(s.userId)) throw new HttpError(404, "no_group");
    await requireGroups(env, s.userId);
    conv = { group, members };
  } else {
    const to = validId(body.to, "bad_user");
    if (to === s.userId || !(await areFriends(env, s.userId, to))) throw new HttpError(403, "not_friends");
    if (blocked.mine.has(to)) throw new HttpError(403, "blocked_by_you");
    conv = { group: null, members: [s.userId, to] };
    pair = s.userId < to ? [s.userId, to] : [to, s.userId];
  }
  const { copies, reach } = await sealedFor(env, s.userId, conv, blocked, sealed);
  const mine = await env.DB.prepare("SELECT COUNT(*) AS n FROM plans WHERE owner = ? AND at > ?").bind(s.userId, now()).first<{ n: number }>();
  const here = conv.group
    ? await env.DB.prepare("SELECT COUNT(*) AS n FROM plans WHERE group_id = ? AND at > ?").bind(conv.group, now()).first<{ n: number }>()
    : await env.DB.prepare("SELECT COUNT(*) AS n FROM plans WHERE user_a = ? AND user_b = ? AND at > ?").bind(pair[0], pair[1], now()).first<{ n: number }>();
  if ((mine?.n ?? 0) >= PER_OWNER || (here?.n ?? 0) >= PER_CONV) throw new HttpError(409, "plan_limit");
  const id = randomId(12);
  await env.DB.prepare("INSERT INTO plans (id, owner, group_id, user_a, user_b, at, src_device, copies, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, s.userId, conv.group, pair[0], pair[1], at, s.deviceId, JSON.stringify(copies), now()).run();
  await remind(env, reach, id, at);
  return { res: json({ id }), push: await wakeList(env, reach, s.userId, conv.group) };
}

export async function change(req: Request, env: Env, s: Session, id: string): Promise<Result> {
  memLimit("plan:" + s.userId, 30, 3600_000);
  const body = await readJson(req, 300 * 1024);
  const at = validAt(body.at);
  const sealed = parseCopies(body.copies, MAX_COPIES, PLAN_BLOB);
  const { plan, conv, blocked } = await load(env, s.userId, id);
  if (plan.owner !== s.userId) throw new HttpError(403, "not_owner");
  const { copies, reach } = await sealedFor(env, s.userId, conv, blocked, sealed);
  const moved = at !== plan.at;
  await env.DB.batch([
    env.DB.prepare("UPDATE plans SET at = ?, src_device = ?, copies = ?, updated_at = ? WHERE id = ?").bind(at, s.deviceId, JSON.stringify(copies), now(), id),
    // a yes was to the old time
    ...(moved ? [env.DB.prepare("DELETE FROM plan_answers WHERE plan_id = ?").bind(id)] : []),
  ]);
  if (moved) await remind(env, reach, id, at);
  return { res: json({ ok: true }), push: moved ? await wakeList(env, reach, s.userId, conv.group) : tell(reach, s.userId) };
}

export async function cancel(env: Env, s: Session, id: string): Promise<Result> {
  memLimit("plan:" + s.userId, 30, 3600_000);
  const { plan, conv, blocked } = await load(env, s.userId, id);
  if (plan.owner !== s.userId) throw new HttpError(403, "not_owner");
  const reach = conv.members.filter((u) => u === s.userId || !blocked.any(u));
  await env.DB.prepare("DELETE FROM plans WHERE id = ?").bind(id).run();
  await remind(env, reach, id, 0);
  return { res: json({ ok: true }), push: tell(reach, s.userId) };
}

export async function answer(req: Request, env: Env, s: Session, id: string): Promise<Result> {
  memLimit("plana:" + s.userId, 60, 3600_000);
  const body = await readJson(req, 100 * 1024);
  if (typeof body.remind !== "boolean") throw new HttpError(400, "bad_answer");
  const sealed = parseCopies(body.copies, MAX_COPIES, ANSWER_BLOB);
  const { plan, conv, blocked } = await load(env, s.userId, id);
  const { copies, reach } = await sealedFor(env, s.userId, conv, blocked, sealed);
  await env.DB.prepare(
    `INSERT INTO plan_answers (plan_id, user_id, remind, src_device, copies) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(plan_id, user_id) DO UPDATE SET remind = excluded.remind, src_device = excluded.src_device, copies = excluded.copies`,
  ).bind(id, s.userId, body.remind ? 1 : 0, s.deviceId, JSON.stringify(copies)).run();
  await remind(env, [s.userId], id, body.remind ? plan.at : 0);
  return { res: json({ ok: true }), push: tell(reach, s.userId) };
}

export async function list(env: Env, s: Session): Promise<Response> {
  const groups = !(await lockState(env, s.userId)).groups;
  const r = await env.DB.prepare(
    `SELECT p.* FROM plans p WHERE p.at > ?2 AND (
       ((p.user_a = ?1 OR p.user_b = ?1) AND EXISTS (SELECT 1 FROM friendships f WHERE f.user_a = p.user_a AND f.user_b = p.user_b AND f.status = 'accepted'))
       OR (?3 = 1 AND p.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?1)))
     ORDER BY p.at LIMIT 50`,
  ).bind(s.userId, now() - SHOWN_AFTER, groups ? 1 : 0).all<Row>();
  const blocked = await blockState(env, s.userId);
  const seen = r.results.filter((p) => !blocked.mine.has(p.owner) && !(!p.group_id && blocked.mine.has(otherOf(p, s.userId))) && copyFor(p.copies, s.deviceId));
  const answers = seen.length
    ? (await env.DB.prepare("SELECT plan_id, user_id, src_device, copies FROM plan_answers WHERE plan_id IN (SELECT value FROM json_each(?))")
        .bind(JSON.stringify(seen.map((p) => p.id))).all<{ plan_id: string; user_id: string; src_device: string; copies: string }>()).results
    : [];
  return json({
    plans: seen.map((p) => ({
      id: p.id, owner: p.owner, group: p.group_id, conv: p.group_id ?? otherOf(p, s.userId), at: p.at, updated: p.updated_at,
      device: p.src_device, blob: copyFor(p.copies, s.deviceId),
      answers: answers.filter((a) => a.plan_id === p.id && !blocked.any(a.user_id) && copyFor(a.copies, s.deviceId))
        .map((a) => ({ user: a.user_id, device: a.src_device, blob: copyFor(a.copies, s.deviceId) })),
    })),
  });
}

/** Asked by the person's Hub when its alarm goes off: is this still worth waking them for? */
export async function reminderDue(env: Env, userId: string, id: string): Promise<{ peer: string } | null> {
  try {
    const { plan } = await load(env, userId, id);
    const sealed = [...(await devicesOf(env, [userId])).keys()].some((d) => copyFor(plan.copies, d));
    if (plan.at <= now() || !sealed) return null;
    if ((await lockState(env, userId)).locked) return null;
    const a = await env.DB.prepare("SELECT remind FROM plan_answers WHERE plan_id = ? AND user_id = ?").bind(id, userId).first<{ remind: number }>();
    return a && !a.remind ? null : { peer: plan.group_id ?? otherOf(plan, userId) };
  } catch (e) {
    if (e instanceof HttpError) return null;
    throw e;
  }
}

export async function purge(env: Env): Promise<void> {
  await env.DB.prepare("DELETE FROM plans WHERE at < ?").bind(now() - KEPT_AFTER).run();
}

/** null: not one of these routes */
export async function route(req: Request, env: Env, s: Session, path: string): Promise<Result | null> {
  const m = req.method;
  if (path === "/api/plans") {
    if (m === "GET") return { res: await list(env, s), push: [] };
    if (m === "POST") return create(req, env, s);
  }
  const one = /^\/api\/plans\/([A-Za-z0-9_-]+)(\/answer)?$/.exec(path);
  if (!one) return null;
  if (one[2]) return m === "POST" ? answer(req, env, s, one[1]) : null;
  if (m === "PUT") return change(req, env, s, one[1]);
  return m === "DELETE" ? cancel(env, s, one[1]) : null;
}
