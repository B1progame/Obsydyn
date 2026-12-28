// Weekly tasks with friends: an opt-in circle. Each device picks its own task from its own library; what it
// shares (which kind, done or not) is sealed for the circle's devices. No scores are kept and nothing wakes.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, randomId, readJson, validId } from "./util";
import { areFriends } from "./social";
import { blockState } from "./blocks";
import { lockState } from "./manage";
import { copyFor, devicesOf, keep, parseCopies } from "./copies";

export const MAX_PEOPLE = 8;
const MAX_JOINED = 3;
const MAX_COPIES = 80;
const STATE_BLOB = 600;
const STATE_KEPT = 21 * 86400_000;
const CIRCLE_KEPT = 120 * 86400_000;

export type Push = { user: string; msg: unknown };
type Result = { res: Response; push: Push[] };

const tell = (users: string[]): Push[] => users.map((user) => ({ user, msg: { type: "quests" } }));

async function allowed(env: Env, userId: string): Promise<void> {
  // a circle is a group of people: the parents' group switch closes it too
  if ((await lockState(env, userId)).groups) throw new HttpError(403, "groups_locked");
}

async function people(env: Env, quest: string): Promise<{ owner: string; all: { user_id: string; joined: number }[] }> {
  validId(quest, "no_quest");
  const q = await env.DB.prepare("SELECT owner FROM quests WHERE id = ?").bind(quest).first<{ owner: string }>();
  const r = await env.DB.prepare("SELECT user_id, joined FROM quest_people WHERE quest_id = ?").bind(quest).all<{ user_id: string; joined: number }>();
  if (!q) throw new HttpError(404, "no_quest");
  return { owner: q.owner, all: r.results };
}

/** Invited or in it; and only as long as the one who opened it is still a friend. */
async function mine(env: Env, me: string, quest: string) {
  const p = await people(env, quest);
  const row = p.all.find((x) => x.user_id === me);
  const blocked = await blockState(env, me);
  if (!row || (p.owner !== me && (blocked.any(p.owner) || !(await areFriends(env, me, p.owner))))) throw new HttpError(404, "no_quest");
  return { ...p, row, blocked };
}

async function joinedCount(env: Env, userId: string): Promise<number> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM quest_people WHERE user_id = ? AND joined = 1").bind(userId).first<{ n: number }>();
  return r?.n ?? 0;
}

/** Opens one's own circle (or adds to it) and invites friends. */
export async function invite(req: Request, env: Env, s: Session): Promise<Result> {
  memLimit("qst:" + s.userId, 20, 3600_000);
  const body = await readJson(req, 4 * 1024);
  if (!Array.isArray(body.invite) || body.invite.length > MAX_PEOPLE - 1) throw new HttpError(400, "bad_members");
  const wanted = [...new Set(body.invite.map((i) => validId(i, "bad_user")))].filter((i) => i !== s.userId);
  await allowed(env, s.userId);
  const blocked = await blockState(env, s.userId);
  for (const u of wanted) {
    if (blocked.mine.has(u)) throw new HttpError(403, "blocked_by_you");
    if (!(await areFriends(env, s.userId, u))) throw new HttpError(403, "not_friends");
  }
  const have = await env.DB.prepare("SELECT id FROM quests WHERE owner = ?").bind(s.userId).first<{ id: string }>();
  if (!have && (await joinedCount(env, s.userId)) >= MAX_JOINED) throw new HttpError(409, "quest_limit");
  const id = have?.id ?? randomId(12);
  const already = have ? (await people(env, id)).all.map((x) => x.user_id) : [s.userId];
  // someone who blocked us is never invited and we are not told
  const add = wanted.filter((u) => !already.includes(u) && !blocked.theirs.has(u));
  if (already.length + add.length > MAX_PEOPLE) throw new HttpError(409, "quest_full");
  const t = now();
  await env.DB.batch([
    ...(have ? [env.DB.prepare("UPDATE quests SET updated_at = ? WHERE id = ?").bind(t, id)] : [
      env.DB.prepare("INSERT INTO quests (id, owner, updated_at) VALUES (?, ?, ?)").bind(id, s.userId, t),
      env.DB.prepare("INSERT INTO quest_people (quest_id, user_id, joined, updated_at) VALUES (?, ?, 1, ?)").bind(id, s.userId, t),
    ]),
    ...add.map((u) => env.DB.prepare("INSERT OR IGNORE INTO quest_people (quest_id, user_id, joined, updated_at) VALUES (?, ?, 0, ?)").bind(id, u, t)),
  ]);
  return { res: json({ id }), push: tell([s.userId, ...add]) };
}

export async function join(env: Env, s: Session, quest: string): Promise<Result> {
  memLimit("qst:" + s.userId, 20, 3600_000);
  const c = await mine(env, s.userId, quest);
  await allowed(env, s.userId);
  if (!c.row.joined) {
    if ((await joinedCount(env, s.userId)) >= MAX_JOINED) throw new HttpError(409, "quest_limit");
    await env.DB.prepare("UPDATE quest_people SET joined = 1, updated_at = ? WHERE quest_id = ? AND user_id = ?").bind(now(), quest, s.userId).run();
  }
  return { res: json({ ok: true }), push: tell(c.all.filter((x) => x.joined || x.user_id === s.userId).map((x) => x.user_id)) };
}

/** Leaving (or declining) is always possible, locked or blocked alike. The owner leaving closes the circle. */
export async function leave(env: Env, s: Session, quest: string): Promise<Result> {
  const c = await people(env, quest);
  if (!c.all.some((x) => x.user_id === s.userId)) throw new HttpError(404, "no_quest");
  if (c.owner === s.userId) await env.DB.prepare("DELETE FROM quests WHERE id = ?").bind(quest).run();
  else await env.DB.prepare("DELETE FROM quest_people WHERE quest_id = ? AND user_id = ?").bind(quest, s.userId).run();
  return { res: json({ ok: true }), push: tell(c.all.map((x) => x.user_id)) };
}

export async function share(req: Request, env: Env, s: Session, quest: string): Promise<Result> {
  memLimit("qsts:" + s.userId, 30, 3600_000);
  const sealed = parseCopies((await readJson(req, 80 * 1024)).copies, MAX_COPIES, STATE_BLOB);
  const c = await mine(env, s.userId, quest);
  if (!c.row.joined) throw new HttpError(403, "not_joined");
  await allowed(env, s.userId);
  const joined = c.all.filter((x) => x.joined).map((x) => x.user_id);
  const owners = await devicesOf(env, joined);
  if (Object.keys(sealed).some((d) => !owners.has(d))) throw new HttpError(409, "devices_changed");
  const copies = keep(sealed, (d) => !c.blocked.any(owners.get(d)!));
  await env.DB.batch([
    env.DB.prepare("UPDATE quest_people SET src_device = ?, copies = ?, updated_at = ? WHERE quest_id = ? AND user_id = ?").bind(s.deviceId, JSON.stringify(copies), now(), quest, s.userId),
    env.DB.prepare("UPDATE quests SET updated_at = ? WHERE id = ?").bind(now(), quest),
  ]);
  return { res: json({ ok: true }), push: tell(joined.filter((u) => !c.blocked.any(u))) };
}

export async function list(env: Env, s: Session): Promise<Response> {
  const rows = await env.DB.prepare(
    "SELECT q.id, q.owner, p.joined FROM quests q JOIN quest_people p ON p.quest_id = q.id WHERE p.user_id = ?",
  ).bind(s.userId).all<{ id: string; owner: string; joined: number }>();
  const blocked = await blockState(env, s.userId);
  const circles = [];
  for (const q of rows.results) {
    if (q.owner !== s.userId && (blocked.any(q.owner) || !(await areFriends(env, s.userId, q.owner)))) continue;
    const r = await env.DB.prepare(
      "SELECT p.user_id, p.joined, p.src_device, p.copies, p.updated_at, u.display_name FROM quest_people p JOIN users u ON u.id = p.user_id WHERE p.quest_id = ? ORDER BY u.username",
    ).bind(q.id).all<{ user_id: string; joined: number; src_device: string | null; copies: string | null; updated_at: number; display_name: string }>();
    const seen = r.results.filter((p) => !blocked.any(p.user_id));
    // device keys only between people who both said yes
    const devices = q.joined
      ? (await env.DB.prepare("SELECT id, user_id, pub FROM devices WHERE revoked = 0 AND approved = 1 AND user_id IN (SELECT value FROM json_each(?))")
          .bind(JSON.stringify(seen.filter((p) => p.joined).map((p) => p.user_id))).all<{ id: string; user_id: string; pub: string }>()).results
      : [];
    circles.push({
      id: q.id, owner: q.owner, joined: !!q.joined,
      people: seen.map((p) => {
        const blob = q.joined && p.joined ? copyFor(p.copies, s.deviceId) : null;
        return {
          id: p.user_id, name: p.display_name, joined: !!p.joined,
          devices: devices.filter((d) => d.user_id === p.user_id).map((d) => ({ id: d.id, pub: d.pub })),
          ...(blob ? { device: p.src_device, blob } : {}),
        };
      }),
    });
  }
  return json({ circles });
}

export async function purge(env: Env): Promise<void> {
  await env.DB.prepare("UPDATE quest_people SET copies = NULL, src_device = NULL WHERE copies IS NOT NULL AND updated_at < ?").bind(now() - STATE_KEPT).run();
  await env.DB.prepare("DELETE FROM quests WHERE updated_at < ?").bind(now() - CIRCLE_KEPT).run();
}

export async function route(req: Request, env: Env, s: Session, path: string): Promise<Result | null> {
  const m = req.method;
  if (path === "/api/quests") {
    if (m === "GET") return { res: await list(env, s), push: [] };
    if (m === "POST") return invite(req, env, s);
  }
  const one = /^\/api\/quests\/([A-Za-z0-9_-]+)\/(join|leave|state)$/.exec(path);
  if (!one) return null;
  if (one[2] === "state") return m === "PUT" ? share(req, env, s, one[1]) : null;
  if (m !== "POST") return null;
  return one[2] === "join" ? join(env, s, one[1]) : leave(env, s, one[1]);
}
