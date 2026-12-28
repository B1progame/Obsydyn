// Storing a sent message exactly once, and knowing when it arrived.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, randomId, readJson, validId } from "./util";
import { blockState } from "./blocks";

export type Push = { user: string; msg: unknown };

/** A message this device already stored under this client id (a retry after a lost answer). */
export const earlier = (env: Env, device: string, cid: string | null) =>
  env.DB.prepare("SELECT msg_id, created_at FROM messages WHERE sender_device = ? AND cid = ? LIMIT 1").bind(device, cid ?? "");
export type Earlier = { msg_id: string; created_at: number };

export const clientId = (v: unknown): string | null => (v === undefined || v === null ? null : validId(v, "bad_cid"));

/** One insert per recipient device, all or nothing. `twice` is set when the same send got there first. */
export async function store(env: Env, s: Session, cid: string | null, copies: { device: string; blob: string; conv: string }[]): Promise<{ msgId: string; at: number; twice: boolean }> {
  const msgId = randomId(12);
  const at = now();
  try {
    await env.DB.batch(copies.map((c) =>
      env.DB.prepare("INSERT INTO messages (id, msg_id, conv_user, sender_user, sender_device, recipient_device, blob, created_at, cid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(randomId(12), msgId, c.conv, s.userId, s.deviceId, c.device, c.blob, at, cid)));
  } catch (e) {
    const first = cid ? await earlier(env, s.deviceId, cid).first<Earlier>() : null;
    if (!first) throw e;
    return { msgId: first.msg_id, at: first.created_at, twice: true };
  }
  return { msgId, at, twice: false };
}

/** Of `ids` (a subquery or a list of places), those where every other person has the message on some device. */
const arrived = (ids: string) =>
  `SELECT msg_id FROM (
     SELECT o.msg_id AS msg_id, d.user_id AS person, MAX(o.delivered_at IS NOT NULL) AS ok
     FROM messages o JOIN devices d ON d.id = o.recipient_device
     WHERE o.msg_id IN (${ids}) AND d.user_id != o.sender_user
     GROUP BY o.msg_id, d.user_id
   ) GROUP BY msg_id HAVING MIN(ok) = 1`;

/** my own latest messages in this chat that have arrived */
export const deliveredStmt = (env: Env, device: string, conv: string, userId: string) =>
  env.DB.prepare(arrived("SELECT msg_id FROM messages WHERE recipient_device = ? AND conv_user = ? AND sender_user = ? ORDER BY created_at DESC LIMIT 100")).bind(device, conv, userId);

/** A device says which messages of others it has received and could read. */
export async function ack(req: Request, env: Env, s: Session): Promise<{ res: Response; push: Push[] }> {
  memLimit("ack:" + s.userId, 240, 60_000);
  const body = await readJson(req, 8 * 1024);
  if (!Array.isArray(body.ids) || body.ids.length < 1 || body.ids.length > 100) throw new HttpError(400, "bad_ids");
  const ids = [...new Set(body.ids.map((i) => validId(i, "bad_ids")))];
  const marks = ids.map(() => "?").join(",");
  // only copies addressed to this very device, and never one's own
  const mine = await env.DB.prepare(`SELECT msg_id, sender_user, conv_user FROM messages WHERE recipient_device = ? AND sender_user != ? AND delivered_at IS NULL AND msg_id IN (${marks})`)
    .bind(s.deviceId, s.userId, ...ids).all<{ msg_id: string; sender_user: string; conv_user: string }>();
  if (!mine.results.length) return { res: json({ ok: true }), push: [] };
  const found = mine.results.map((r) => r.msg_id);
  const some = found.map(() => "?").join(",");
  await env.DB.prepare(`UPDATE messages SET delivered_at = ? WHERE recipient_device = ? AND msg_id IN (${some})`).bind(now(), s.deviceId, ...found).run();
  const full = new Set((await env.DB.prepare(arrived(some)).bind(...found).all<{ msg_id: string }>()).results.map((r) => r.msg_id));
  const blocked = await blockState(env, s.userId);
  const byChat = new Map<string, { user: string; conv: string; ids: string[] }>();
  for (const r of mine.results) {
    if (!full.has(r.msg_id) || blocked.any(r.sender_user)) continue;
    // for the writer, a chat between two is filed under the reader, a group under itself
    const conv = r.conv_user === r.sender_user ? s.userId : r.conv_user;
    const k = r.sender_user + "|" + conv;
    if (!byChat.has(k)) byChat.set(k, { user: r.sender_user, conv, ids: [] });
    byChat.get(k)!.ids.push(r.msg_id);
  }
  return { res: json({ ok: true }), push: [...byChat.values()].map((c) => ({ user: c.user, msg: { type: "delivered", conv: c.conv, ids: c.ids } })) };
}
