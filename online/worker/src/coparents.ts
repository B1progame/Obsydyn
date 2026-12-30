// Several parents for one child. The one who linked the PC (children.parent_user) may invite up to three more
// from the own friends list; each of them says yes before seeing anything. Only that first parent removes others,
// everybody may leave, and a removed parent loses the stored reports in the same step. A managed account (one that
// parents lock) can neither invite nor be invited, so a child cannot add parents to itself.
import { Env, HttpError, Session } from "./env";
import { blockState } from "./blocks";
import { lockState } from "./manage";
import { json, memLimit, now, rateLimit, readJson, validId } from "./util";

export const MAX_PARENTS = 4;
export const MAX_CHILDREN = 8;

/** every parent of child ?1: the one who linked it and those who accepted */
export const PARENTS_SQL = "SELECT parent_user FROM children WHERE id = ?1 UNION SELECT user_id FROM child_parents WHERE child_id = ?1 AND status = 'accepted'";

/** children of account ?1, linked or accepted */
const MINE_SQL = "SELECT c.id FROM children c WHERE c.parent_user = ?1 OR EXISTS (SELECT 1 FROM child_parents p WHERE p.child_id = c.id AND p.user_id = ?1 AND p.status = 'accepted')";

export async function childCount(env: Env, userId: string): Promise<number> {
  return (await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${MINE_SQL})`).bind(userId).first<{ n: number }>())?.n ?? 0;
}

export async function isParent(env: Env, child: string, userId: string): Promise<boolean> {
  return !!(await env.DB.prepare(`SELECT 1 AS ok FROM (${PARENTS_SQL}) WHERE parent_user = ?2`).bind(child, userId).first());
}

async function ownerOf(env: Env, child: string): Promise<string | null> {
  return (await env.DB.prepare("SELECT parent_user FROM children WHERE id = ?").bind(child).first<{ parent_user: string }>())?.parent_user ?? null;
}

const person = (r: { id: string; username: string; display_name: string }) => ({ id: r.id, username: r.username, displayName: r.display_name });

export async function listChildren(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare(`SELECT id, parent_user, nickname, app_pub, created_at, last_upload FROM children WHERE id IN (${MINE_SQL}) ORDER BY created_at`)
    .bind(s.userId).all<any>();
  const children = [];
  for (const c of r.results) {
    const own = c.parent_user === s.userId;
    const p = await env.DB.prepare(
      `SELECT u.id, u.username, u.display_name, 0 AS pending, c.created_at AS at FROM children c JOIN users u ON u.id = c.parent_user WHERE c.id = ?1
       UNION ALL
       SELECT u.id, u.username, u.display_name, p.status = 'pending', p.created_at FROM child_parents p JOIN users u ON u.id = p.user_id WHERE p.child_id = ?1
       ORDER BY at`,
    ).bind(c.id).all<any>();
    children.push({
      id: c.id, nickname: c.nickname, appPub: c.app_pub, createdAt: c.created_at, lastUpload: c.last_upload, owner: own,
      // who has not answered yet is only the inviting parent's business
      parents: p.results.filter((x) => own || !x.pending).map((x) => ({ ...person(x), owner: x.id === c.parent_user, pending: !!x.pending })),
    });
  }
  const inv = await env.DB.prepare(
    `SELECT c.id AS child, c.nickname, u.id, u.username, u.display_name FROM child_parents p
     JOIN children c ON c.id = p.child_id AND c.parent_user = p.invited_by JOIN users u ON u.id = c.parent_user
     WHERE p.user_id = ? AND p.status = 'pending' AND u.blocked = 0 ORDER BY p.created_at`,
  ).bind(s.userId).all<any>();
  const blocked = await blockState(env, s.userId);
  return json({
    children,
    invites: inv.results.filter((x) => !blocked.any(x.id)).map((x) => ({ childId: x.child, nickname: x.nickname, from: person(x) })),
    maxParents: MAX_PARENTS,
  });
}

/** an accepted friendship without a block; anything else is the same "not_friends", so nobody can be looked up */
async function friends(env: Env, a: string, b: string): Promise<boolean> {
  const [x, y] = a < b ? [a, b] : [b, a];
  const f = await env.DB.prepare(
    "SELECT 1 AS ok FROM friendships f JOIN users u ON u.id = ?3 WHERE f.user_a = ?1 AND f.user_b = ?2 AND f.status = 'accepted' AND u.status = 'approved' AND u.blocked = 0",
  ).bind(x, y, b).first();
  return !!f && !(await blockState(env, a)).any(b);
}

export async function invite(req: Request, env: Env, s: Session, child: string): Promise<Response> {
  await rateLimit(env.DB, "copar:" + s.userId, 20, 3600_000);
  validId(child, "bad_child");
  const target = validId((await readJson(req, 512)).userId, "bad_user");
  if ((await ownerOf(env, child)) !== s.userId) throw new HttpError(404, "no_child");
  if ((await lockState(env, s.userId)).managed) throw new HttpError(403, "managed");
  if (target === s.userId || !(await friends(env, s.userId, target))) throw new HttpError(403, "not_friends");
  if ((await lockState(env, target)).managed) throw new HttpError(403, "managed_account");
  if (await env.DB.prepare("SELECT 1 AS x FROM child_parents WHERE child_id = ? AND user_id = ?").bind(child, target).first()) {
    throw new HttpError(409, "already_invited");
  }
  // open invitations count too; the check and the insert are one statement
  const r = await env.DB.prepare(
    "INSERT INTO child_parents (child_id, user_id, invited_by, status, created_at) SELECT ?1, ?2, ?3, 'pending', ?4 WHERE (SELECT COUNT(*) FROM child_parents WHERE child_id = ?1) < ?5",
  ).bind(child, target, s.userId, now(), MAX_PARENTS - 1).run();
  if (!r.meta.changes) throw new HttpError(409, "parent_limit");
  return json({ ok: true });
}

export async function respond(req: Request, env: Env, s: Session, child: string): Promise<Response> {
  memLimit("coans:" + s.userId, 30, 3600_000);
  validId(child, "bad_child");
  const accept = (await readJson(req, 256)).accept === true;
  const p = await env.DB.prepare(
    "SELECT c.parent_user AS owner FROM child_parents p JOIN children c ON c.id = p.child_id AND c.parent_user = p.invited_by WHERE p.child_id = ? AND p.user_id = ? AND p.status = 'pending'",
  ).bind(child, s.userId).first<{ owner: string }>();
  if (!p) throw new HttpError(404, "no_invite");
  if (!accept) {
    await env.DB.prepare("DELETE FROM child_parents WHERE child_id = ? AND user_id = ? AND status = 'pending'").bind(child, s.userId).run();
    return json({ ok: true });
  }
  if ((await lockState(env, s.userId)).managed) throw new HttpError(403, "managed");
  if (!(await friends(env, s.userId, p.owner))) throw new HttpError(403, "not_friends");
  if ((await childCount(env, s.userId)) >= MAX_CHILDREN) throw new HttpError(409, "child_limit");
  await env.DB.prepare("UPDATE child_parents SET status = 'accepted' WHERE child_id = ? AND user_id = ?").bind(child, s.userId).run();
  return json({ ok: true });
}

/** the report copies sealed for one account's devices */
const forgetCopies = (env: Env, child: string, userId: string) =>
  env.DB.prepare("DELETE FROM reports WHERE child_id = ? AND recipient_device IN (SELECT id FROM devices WHERE user_id = ?)").bind(child, userId);

/** What a block takes away: the blocked person is no longer a parent of the children this account manages. */
export const dropBlocked = (env: Env, owner: string, blocked: string) => [
  env.DB.prepare("DELETE FROM reports WHERE child_id IN (SELECT id FROM children WHERE parent_user = ?1) AND recipient_device IN (SELECT id FROM devices WHERE user_id = ?2)").bind(owner, blocked),
  env.DB.prepare("DELETE FROM child_parents WHERE user_id = ?2 AND child_id IN (SELECT id FROM children WHERE parent_user = ?1)").bind(owner, blocked),
];

/** Removes one parent, or oneself. When the first parent leaves and others stay, the longest standing one takes over;
 *  when nobody stays, the child is unlinked. */
export async function remove(env: Env, s: Session, child: string, target: string): Promise<Response> {
  memLimit("corm:" + s.userId, 30, 3600_000);
  validId(child, "bad_child");
  validId(target, "bad_user");
  const owner = await ownerOf(env, child);
  const self = target === s.userId;
  const row = await env.DB.prepare("SELECT status FROM child_parents WHERE child_id = ? AND user_id = ?").bind(child, s.userId).first<{ status: string }>();
  // the first parent manages the others; everybody else only the own place (also to turn an invitation down)
  if (!owner || !(owner === s.userId || (self && row))) throw new HttpError(404, "no_child");
  if ((await lockState(env, s.userId)).managed) throw new HttpError(403, "managed");
  if (self && owner === s.userId) await leaveAsOwner(env, child, s.userId);
  else {
    await env.DB.batch([
      forgetCopies(env, child, target),
      env.DB.prepare("DELETE FROM child_parents WHERE child_id = ? AND user_id = ?").bind(child, target),
    ]);
  }
  return json({ ok: true });
}

async function leaveAsOwner(env: Env, child: string, owner: string): Promise<void> {
  const next = await env.DB.prepare(
    "SELECT p.user_id FROM child_parents p JOIN users u ON u.id = p.user_id WHERE p.child_id = ? AND p.status = 'accepted' AND u.blocked = 0 ORDER BY p.created_at LIMIT 1",
  ).bind(child).first<{ user_id: string }>();
  if (!next) {
    await env.DB.prepare("DELETE FROM children WHERE id = ? AND parent_user = ?").bind(child, owner).run();
    return;
  }
  await env.DB.batch([
    forgetCopies(env, child, owner),
    env.DB.prepare("UPDATE children SET parent_user = ? WHERE id = ? AND parent_user = ?").bind(next.user_id, child, owner),
    env.DB.prepare("DELETE FROM child_parents WHERE child_id = ? AND user_id = ?").bind(child, next.user_id),
    // invitations of the parent who left are void: they rested on that parent's friendships
    env.DB.prepare("DELETE FROM child_parents WHERE child_id = ? AND status = 'pending'").bind(child),
  ]);
}

/** before an account is deleted: its children go to the other parents, its copies go away */
export async function forgetParent(env: Env, userId: string): Promise<void> {
  const owned = await env.DB.prepare("SELECT id FROM children WHERE parent_user = ?").bind(userId).all<{ id: string }>();
  for (const c of owned.results) await leaveAsOwner(env, c.id, userId);
  await env.DB.prepare("DELETE FROM reports WHERE recipient_device IN (SELECT id FROM devices WHERE user_id = ?)").bind(userId).run();
}
