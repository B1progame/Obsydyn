// Block and mute. Blocking is enforced here, on the server: the blocker is told plainly ("blocked_by_you"),
// the blocked person is never told anything; what they send is accepted and goes nowhere.
import { Env, HttpError, Session } from "./env";
import { dropBlocked } from "./coparents";
import { json, memLimit, now, readJson, validId } from "./util";

/** everyone this person has blocked, and everyone who has blocked them */
export async function blockState(env: Env, userId: string): Promise<BlockState> {
  const r = await blockRows(env, userId).all<BlockRow>();
  return blockSets(r.results, userId);
}

export type BlockRow = { blocker: string; blocked: string };
export type BlockState = { mine: Set<string>; theirs: Set<string>; any: (id: string) => boolean };
/** the query and its reading apart, so that a send can put it in one batch with its other questions */
export const blockRows = (env: Env, userId: string) => env.DB.prepare("SELECT blocker, blocked FROM blocks WHERE blocker = ?1 OR blocked = ?1").bind(userId);
export function blockSets(rows: BlockRow[], userId: string): BlockState {
  const mine = new Set(rows.filter((x) => x.blocker === userId).map((x) => x.blocked));
  const theirs = new Set(rows.filter((x) => x.blocked === userId).map((x) => x.blocker));
  return { mine, theirs, any: (id) => mine.has(id) || theirs.has(id) };
}

/** true when a message from `sender` must not wake or ring `user` */
export async function isMuted(env: Env, user: string, conv: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS ok FROM mutes WHERE user_id = ? AND conv = ? AND (until_at = 0 OR until_at > ?)").bind(user, conv, now()).first());
}

export async function listBlocks(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare("SELECT u.id, u.username, u.display_name FROM blocks b JOIN users u ON u.id = b.blocked WHERE b.blocker = ? ORDER BY u.username")
    .bind(s.userId).all<{ id: string; username: string; display_name: string }>();
  return json({ blocked: r.results.map((u) => ({ id: u.id, username: u.username, displayName: u.display_name })) });
}

export async function block(req: Request, env: Env, s: Session): Promise<string> {
  memLimit("blk:" + s.userId, 60, 3600_000);
  const other = validId((await readJson(req)).userId, "bad_user");
  if (other === s.userId) throw new HttpError(400, "cannot_block_self");
  // only someone one has met here: a friend, a request, or a shared group. No probing for ids.
  const known = await env.DB.prepare(
    `SELECT 1 AS ok FROM friendships WHERE (user_a = ?1 AND user_b = ?2) OR (user_a = ?2 AND user_b = ?1)
     UNION SELECT 1 FROM group_members a JOIN group_members b ON a.group_id = b.group_id WHERE a.user_id = ?1 AND b.user_id = ?2`,
  ).bind(s.userId, other).first();
  if (!known) throw new HttpError(404, "user_not_found");
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO blocks (blocker, blocked, created_at) VALUES (?, ?, ?)").bind(s.userId, other, now()),
    env.DB.prepare("DELETE FROM sealed WHERE kind = 'trophies' AND ((owner = ?1 AND dst_device IN (SELECT id FROM devices WHERE user_id = ?2)) OR (owner = ?2 AND dst_device IN (SELECT id FROM devices WHERE user_id = ?1)))").bind(s.userId, other),
    ...dropBlocked(env, s.userId, other),
  ]);
  return other;
}

export async function unblock(env: Env, s: Session, other: string): Promise<string> {
  validId(other, "bad_user");
  await env.DB.prepare("DELETE FROM blocks WHERE blocker = ? AND blocked = ?").bind(s.userId, other).run();
  return other;
}

export async function listMutes(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare("SELECT conv, until_at FROM mutes WHERE user_id = ? AND (until_at = 0 OR until_at > ?)").bind(s.userId, now()).all<{ conv: string; until_at: number }>();
  return json({ mutes: r.results.map((m) => ({ conv: m.conv, until: m.until_at })) });
}

/** hours: 1 or 8, 0 = until turned on again, null = sound back on */
export async function setMute(req: Request, env: Env, s: Session): Promise<Response> {
  memLimit("mute:" + s.userId, 120, 3600_000);
  const body = await readJson(req);
  const conv = validId(body.conv, "bad_conv");
  if (body.hours === null) {
    await env.DB.prepare("DELETE FROM mutes WHERE user_id = ? AND conv = ?").bind(s.userId, conv).run();
    return json({ ok: true, conv, until: null });
  }
  if (body.hours !== 0 && body.hours !== 1 && body.hours !== 8) throw new HttpError(400, "bad_hours");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM mutes WHERE user_id = ?").bind(s.userId).first<{ n: number }>();
  if ((count?.n ?? 0) >= 200) throw new HttpError(409, "mute_limit");
  const until = body.hours === 0 ? 0 : now() + body.hours * 3600_000;
  await env.DB.prepare("INSERT INTO mutes (user_id, conv, until_at) VALUES (?1, ?2, ?3) ON CONFLICT (user_id, conv) DO UPDATE SET until_at = ?3").bind(s.userId, conv, until).run();
  return json({ ok: true, conv, until });
}
