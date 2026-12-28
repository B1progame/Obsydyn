import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, randomId, readJson, validB64, validId, validUsername, dayQuota } from "./util";
import { lockState } from "./manage";
import { blockState, blockRows, blockSets, type BlockRow } from "./blocks";
import { REPORT_DAYS } from "./report";
import { MAX_DEVICES } from "./devices";
import { clientId, earlier, store, deliveredStmt, type Earlier, type Push } from "./delivery";

export const MAX_FRIENDS = 40;
const pair = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

export async function friendIds(env: Env, userId: string): Promise<string[]> {
  const r = await env.DB.prepare(
    "SELECT CASE WHEN user_a = ?1 THEN user_b ELSE user_a END AS id FROM friendships WHERE status = 'accepted' AND (user_a = ?1 OR user_b = ?1)",
  ).bind(userId).all<{ id: string }>();
  return r.results.map((x) => x.id);
}

export async function areFriends(env: Env, a: string, b: string): Promise<boolean> {
  const [x, y] = pair(a, b);
  const r = await env.DB.prepare("SELECT 1 AS ok FROM friendships WHERE user_a = ? AND user_b = ? AND status = 'accepted'").bind(x, y).first();
  return !!r;
}

/** who sees whom online: friends, unless either one blocked the other */
export async function presenceIds(env: Env, userId: string): Promise<string[]> {
  const blocked = await blockState(env, userId);
  return (await friendIds(env, userId)).filter((id) => !blocked.any(id));
}

export async function listFriends(env: Env, s: Session): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT f.status, f.requester, u.id, u.username, u.display_name
     FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ?1 THEN f.user_b ELSE f.user_a END
     WHERE (f.user_a = ?1 OR f.user_b = ?1) AND u.blocked = 0 ORDER BY u.username`,
  ).bind(s.userId).all<{ status: string; requester: string; id: string; username: string; display_name: string }>();
  const ids = rows.results.filter((r) => r.status === "accepted").map((r) => r.id);
  // locked by the owner for now: not in the list, but the friendship stands, so a page keeps what it has of the chat
  const held = await env.DB.prepare(
    "SELECT u.id FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ?1 THEN f.user_b ELSE f.user_a END WHERE (f.user_a = ?1 OR f.user_b = ?1) AND f.status = 'accepted' AND u.blocked = 1",
  ).bind(s.userId).all<{ id: string }>();
  const devices: Record<string, { id: string; pub: string; label: string }[]> = {};
  if (ids.length) {
    const q = `SELECT id, user_id, pub, label FROM devices WHERE revoked = 0 AND approved = 1 AND user_id IN (${ids.map(() => "?").join(",")})`;
    const d = await env.DB.prepare(q).bind(...ids).all<{ id: string; user_id: string; pub: string; label: string }>();
    for (const x of d.results) (devices[x.user_id] ??= []).push({ id: x.id, pub: x.pub, label: x.label });
  }
  const mk = (r: (typeof rows.results)[number]) => ({ id: r.id, username: r.username, displayName: r.display_name });
  const blocked = await blockState(env, s.userId);
  return json({
    friends: rows.results.filter((r) => r.status === "accepted").map((r) => ({ ...mk(r), devices: devices[r.id] ?? [], ...(blocked.mine.has(r.id) ? { blocked: true } : {}) })),
    incoming: rows.results.filter((r) => r.status === "pending" && r.requester !== s.userId && !blocked.any(r.id)).map(mk),
    outgoing: rows.results.filter((r) => r.status === "pending" && r.requester === s.userId).map(mk),
    held: held.results.map((r) => r.id),
  });
}

export async function requestFriend(req: Request, env: Env, s: Session): Promise<{ res: Response; notify: string[] }> {
  memLimit("fr:" + s.userId, 20, 3600_000);
  const body = await readJson(req);
  const username = validUsername(body.username);
  const target = await env.DB.prepare("SELECT id, blocked FROM users WHERE username = ? AND status = 'approved'").bind(username).first<{ id: string; blocked: number }>();
  // Same answer for unknown and blocked names: no user enumeration beyond the public username.
  if (!target || target.blocked) throw new HttpError(404, "user_not_found");
  if (target.id === s.userId) throw new HttpError(400, "cannot_add_self");
  if ((await blockState(env, s.userId)).mine.has(target.id)) throw new HttpError(403, "blocked_by_you");
  const [a, b] = pair(s.userId, target.id);
  const existing = await env.DB.prepare("SELECT status, requester FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b)
    .first<{ status: string; requester: string }>();
  if (existing?.status === "accepted") throw new HttpError(409, "already_friends");
  // someone who blocked us never "asks back": our request just sits there
  if (existing && existing.requester !== s.userId && (await blockState(env, s.userId)).theirs.has(target.id)) return { res: json({ ok: true, status: "pending" }), notify: [] };
  if (existing && existing.requester !== s.userId) {
    // They already asked us: asking back means yes.
    return { res: await acceptInternal(env, s, target.id), notify: [target.id] };
  }
  if (existing) throw new HttpError(409, "already_requested");
  if ((await friendIds(env, s.userId)).length >= MAX_FRIENDS) throw new HttpError(409, "friend_limit");
  await env.DB.prepare("INSERT INTO friendships (user_a, user_b, requester, status, created_at) VALUES (?, ?, ?, 'pending', ?)")
    .bind(a, b, s.userId, now()).run();
  return { res: json({ ok: true, status: "pending" }), notify: [target.id] };
}

async function acceptInternal(env: Env, s: Session, other: string): Promise<Response> {
  const [a, b] = pair(s.userId, other);
  if ((await friendIds(env, s.userId)).length >= MAX_FRIENDS) throw new HttpError(409, "friend_limit");
  await env.DB.prepare("UPDATE friendships SET status = 'accepted' WHERE user_a = ? AND user_b = ? AND status = 'pending'").bind(a, b).run();
  return json({ ok: true, status: "accepted" });
}

export async function respondFriend(req: Request, env: Env, s: Session): Promise<{ res: Response; notify: string[] }> {
  const body = await readJson(req);
  const other = validId(body.userId, "bad_user");
  const accept = body.accept === true;
  const [a, b] = pair(s.userId, other);
  const row = await env.DB.prepare("SELECT requester, status FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b)
    .first<{ requester: string; status: string }>();
  if (!row || row.status !== "pending" || row.requester === s.userId) throw new HttpError(404, "no_request");
  if (!accept) {
    await env.DB.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b).run();
    return { res: json({ ok: true, status: "declined" }), notify: [other] };
  }
  return { res: await acceptInternal(env, s, other), notify: [other] };
}

export async function removeFriend(env: Env, s: Session, other: string): Promise<{ res: Response; notify: string[] }> {
  validId(other, "bad_user");
  const [a, b] = pair(s.userId, other);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM friendships WHERE user_a = ? AND user_b = ?").bind(a, b),
    env.DB.prepare("DELETE FROM sealed WHERE kind = 'trophies' AND ((owner = ?1 AND dst_device IN (SELECT id FROM devices WHERE user_id = ?2)) OR (owner = ?2 AND dst_device IN (SELECT id FROM devices WHERE user_id = ?1)))").bind(s.userId, other),
    // only the two chats between these two people: each one's copies, filed under the other one
    env.DB.prepare("DELETE FROM messages WHERE (conv_user = ?2 AND recipient_device IN (SELECT id FROM devices WHERE user_id = ?1)) OR (conv_user = ?1 AND recipient_device IN (SELECT id FROM devices WHERE user_id = ?2))").bind(s.userId, other),
  ]);
  return { res: json({ ok: true }), notify: [other] };
}

// ---- messages (ciphertext only) -------------------------------------------------

interface Copy { device: string; blob: string }

function parseCopies(v: unknown, maxBlob: number): Copy[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 2 * MAX_DEVICES) throw new HttpError(400, "bad_copies");
  return v.map((c) => {
    const o = c as Record<string, unknown>;
    return { device: validId(o?.device, "bad_device"), blob: validB64(o?.blob, 60, maxBlob, "bad_blob") };
  });
}

export async function sendMessage(req: Request, env: Env, s: Session): Promise<{ res: Response; push: Push[] }> {
  memLimit("msg:" + s.userId, 120, 60_000);
  const body = await readJson(req, 340 * 1024); // up to 20 copies of 16 KiB
  const to = validId(body.to, "bad_user");
  const copies = parseCopies(body.copies, 16 * 1024);
  const cid = clientId(body.cid);
  const [x, y] = pair(s.userId, to);
  // everything this send has to know, in one round trip to the database
  const [friend, devices, blocks, before] = await env.DB.batch<any>([
    env.DB.prepare("SELECT 1 AS ok FROM friendships WHERE user_a = ? AND user_b = ? AND status = 'accepted'").bind(x, y),
    env.DB.prepare("SELECT id, user_id, revoked, approved FROM devices WHERE user_id IN (?, ?)").bind(s.userId, to),
    blockRows(env, s.userId),
    earlier(env, s.deviceId, cid),
  ]);
  if (!friend.results.length) throw new HttpError(403, "not_friends");
  const all = devices.results as { id: string; user_id: string; revoked: number; approved: number }[];
  const want = new Set(all.filter((d) => d.revoked === 0 && d.approved === 1).map((d) => d.id));
  const got = new Set(copies.map((c) => c.device));
  if (got.size !== copies.length || want.size !== got.size || [...want].some((d) => !got.has(d))) {
    throw new HttpError(409, "devices_changed");
  }
  const blocked = blockSets(blocks.results as BlockRow[], s.userId);
  if (blocked.mine.has(to)) throw new HttpError(403, "blocked_by_you");
  const first = (before.results as Earlier[])[0];
  if (cid && first) return { res: json({ msgId: first.msg_id, at: first.created_at }), push: [] };
  const mine = new Set(all.filter((d) => d.user_id === s.userId).map((d) => d.id));
  // blocked: it looks sent to the writer, and reaches nobody else
  const deliver = blocked.theirs.has(to) ? copies.filter((c) => mine.has(c.device)) : copies;
  await dayQuota(env.DB, s.userId, deliver.map((c) => c.blob));
  const r = await store(env, s, cid, deliver.map((c) => ({ device: c.device, blob: c.blob, conv: mine.has(c.device) ? to : s.userId })));
  const push = r.twice ? [] : deliver.map((c) => ({
    user: mine.has(c.device) ? s.userId : to,
    msg: { type: "msg", msgId: r.msgId, from: s.userId, fromDevice: s.deviceId, toDevice: c.device, conv: mine.has(c.device) ? to : s.userId, blob: c.blob, at: r.at, ...(cid && mine.has(c.device) ? { cid } : {}) },
  }));
  return { res: json({ msgId: r.msgId, at: r.at }), push };
}

export async function fetchMessages(env: Env, s: Session, url: URL): Promise<Response> {
  const conv = validId(url.searchParams.get("conv"), "bad_user");
  const before = Number(url.searchParams.get("before") ?? now() + 1);
  // only what is newer than the last message the device already keeps
  const after = Number(url.searchParams.get("after") ?? 0);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 50) || 50, 1), 100);
  if (!Number.isFinite(before) || !Number.isFinite(after)) throw new HttpError(400, "bad_before");
  const [r, d] = await env.DB.batch<any>([
    env.DB.prepare(
      "SELECT msg_id, sender_user, sender_device, blob, created_at, cid FROM messages WHERE recipient_device = ? AND conv_user = ? AND created_at < ? AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
    ).bind(s.deviceId, conv, before, after, limit),
    deliveredStmt(env, s.deviceId, conv, s.userId),
  ]);
  return json({
    messages: r.results.reverse().map((m: any) => ({ msgId: m.msg_id, from: m.sender_user, fromDevice: m.sender_device, blob: m.blob, at: m.created_at, ...(m.cid && m.sender_device === s.deviceId ? { cid: m.cid } : {}) })),
    delivered: d.results.map((m: any) => m.msg_id),
  });
}

export async function inbox(env: Env, s: Session): Promise<Response> {
  // the parents' group switch: the previews of groups stay away too
  const noGroups = (await lockState(env, s.userId)).groups;
  const r = await env.DB.prepare(
    `SELECT m.conv_user, m.msg_id, m.sender_user, m.sender_device, m.blob, m.created_at FROM messages m
     JOIN (SELECT conv_user, MAX(created_at) AS t FROM messages WHERE recipient_device = ?1 GROUP BY conv_user) x
       ON x.conv_user = m.conv_user AND x.t = m.created_at AND m.recipient_device = ?1
     WHERE ?2 = 0 OR NOT EXISTS (SELECT 1 FROM chat_groups g WHERE g.id = m.conv_user)
     ORDER BY m.created_at DESC LIMIT 100`,
  ).bind(s.deviceId, noGroups ? 1 : 0).all();
  return json({ latest: r.results.map((m: any) => ({ conv: m.conv_user, msgId: m.msg_id, from: m.sender_user, fromDevice: m.sender_device, blob: m.blob, at: m.created_at })) });
}

export async function clearConversation(env: Env, s: Session, conv: string): Promise<Response> {
  validId(conv, "bad_user");
  await env.DB.prepare("DELETE FROM messages WHERE recipient_device = ? AND conv_user = ?").bind(s.deviceId, conv).run();
  return json({ ok: true });
}

export async function purgeOld(env: Env): Promise<number> {
  const days = Math.max(1, Number(env.RETENTION_DAYS ?? "30") || 30);
  const cutoff = now() - days * 86400_000;
  const r = await env.DB.prepare("DELETE FROM messages WHERE created_at < ?").bind(cutoff).run();
  await env.DB.prepare("DELETE FROM challenges WHERE expires_at < ?").bind(now()).run();
  for (const table of ["oauth_states", "tickets", "app_links"]) await env.DB.prepare(`DELETE FROM ${table} WHERE expires_at < ?`).bind(now()).run();
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now()).run();
  await env.DB.prepare("DELETE FROM link_offers WHERE expires_at < ?").bind(now()).run();
  await env.DB.prepare("DELETE FROM rate WHERE reset_at < ?").bind(now()).run();
  await env.DB.prepare("DELETE FROM mutes WHERE until_at > 0 AND until_at < ?").bind(now()).run();
  await env.DB.prepare("DELETE FROM reports WHERE kind = 'day' AND key < ?").bind(new Date(now() - 400 * 86400_000).toISOString().slice(0, 10)).run();
  await env.DB.prepare("DELETE FROM manage_offers WHERE expires_at < ?").bind(now()).run();
  await env.DB.prepare("DELETE FROM person_reports WHERE created_at < ?").bind(now() - REPORT_DAYS * 86400_000).run();
  return r.meta?.changes ?? 0;
}

// ---- call signalling: opaque, end-to-end encrypted blobs ------------------------

export async function signal(req: Request, env: Env, s: Session): Promise<{ res: Response; push: { user: string; msg: unknown }[]; ring?: "start" | "end" }> {
  memLimit("sig:" + s.userId, 600, 60_000);
  const body = await readJson(req, 160 * 1024);
  const to = validId(body.to, "bad_user");
  const callId = validId(body.callId, "bad_call");
  const copies = parseCopies(body.copies, 48 * 1024);
  // the signal itself is sealed; the caller says only whether it rings or gave up, for the phone's notification
  const ring = body.ring === "start" || body.ring === "end" ? body.ring : undefined;
  if (!(await areFriends(env, s.userId, to))) throw new HttpError(403, "not_friends");
  const blocked = await blockState(env, s.userId);
  if (blocked.mine.has(to)) throw new HttpError(403, "blocked_by_you");
  if (blocked.theirs.has(to)) return { res: json({ ok: true }), push: [] }; // it rings out unanswered
  const cur = await env.DB.prepare("SELECT id FROM devices WHERE revoked = 0 AND approved = 1 AND user_id = ?").bind(to).all<{ id: string }>();
  const ok = new Set(cur.results.map((r) => r.id));
  const push = copies.filter((c) => ok.has(c.device)).map((c) => ({
    user: to,
    msg: { type: "signal", callId, from: s.userId, fromDevice: s.deviceId, toDevice: c.device, blob: c.blob },
  }));
  if (!push.length) throw new HttpError(409, "devices_changed");
  return { res: json({ ok: true }), push, ring };
}

