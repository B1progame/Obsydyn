// "Get my history from my other device". One device of an account hands its kept messages to another one, sealed
// end to end. The server only keeps the sealed pieces until the new device has picked them up, so the two never
// have to be open at the same time (Safari and the home screen app on one iPhone never are). Only approved
// devices of the same account take part; nothing here ever reaches another person or the parents' app.
import { Env, HttpError, Session } from "./env";
import { dayQuota, json, memLimit, now, randomId, readJson, validB64, validId } from "./util";

/** how long a question waits for the other device to be opened */
export const ASK_TTL = 14 * 86400_000;
/** how long sent pieces wait for the new device */
export const PART_TTL = 7 * 86400_000;
export const MAX_PARTS = 120;
export const PART_MAX = 48 * 1024;
/** a sender silent for this long may be replaced by another device */
const BUSY_MS = 10 * 60_000;

interface Ask { id: string; dst_device: string; src_device: string; state: string; total: number; updated_at: number; expires_at: number }

async function approvedOwn(env: Env, s: Session, id: string): Promise<boolean> {
  return !!(await env.DB.prepare("SELECT 1 AS x FROM devices WHERE id = ? AND user_id = ? AND revoked = 0 AND approved = 1").bind(id, s.userId).first());
}

const mine = (env: Env, s: Session, id: string) =>
  env.DB.prepare("SELECT * FROM history_asks WHERE id = ? AND user_id = ? AND expires_at > ?").bind(validId(id), s.userId, now()).first<Ask>();

async function list(env: Env, s: Session): Promise<Response> {
  const asks = (await env.DB.prepare("SELECT * FROM history_asks WHERE user_id = ? AND expires_at > ?").bind(s.userId, now()).all<Ask>()).results;
  const out = [];
  for (const a of asks) {
    const parts = a.dst_device === s.deviceId
      ? (await env.DB.prepare("SELECT seq FROM history_parts WHERE ask_id = ? ORDER BY seq").bind(a.id).all<{ seq: number }>()).results.map((p) => p.seq)
      : undefined;
    out.push({ id: a.id, device: a.dst_device, from: a.src_device, state: a.state, total: a.total, at: a.updated_at, ...(parts ? { parts } : {}) });
  }
  return json({ asks: out });
}

/** `tell` is true when the person's other open pages should look again */
export async function route(req: Request, env: Env, s: Session, path: string): Promise<{ res: Response; tell?: boolean } | null> {
  if (path !== "/api/history" && !path.startsWith("/api/history/")) return null;
  const m = req.method;
  memLimit("hist:" + s.userId, 600, 60_000);
  if (path === "/api/history") {
    if (m === "GET") return { res: await list(env, s) };
    if (m !== "POST") return null;
    // without a device it is this one that asks; with one, this device offers it to a device it just let in
    const body = await readJson(req, 1024);
    const dst = body.device === undefined ? s.deviceId : validId(body.device, "bad_device");
    if (!(await approvedOwn(env, s, dst))) throw new HttpError(403, "not_your_device");
    await env.DB.prepare("DELETE FROM history_asks WHERE user_id = ? AND expires_at <= ?").bind(s.userId, now()).run();
    const have = await env.DB.prepare("SELECT * FROM history_asks WHERE user_id = ? AND dst_device = ?").bind(s.userId, dst).first<Ask>();
    // already on its way: asking again must not throw away what waits
    if (have && (have.state === "sending" || have.state === "sent")) return { res: json({ id: have.id }) };
    const id = have?.id ?? randomId(12);
    await env.DB.prepare(
      "INSERT INTO history_asks (id, user_id, dst_device, state, updated_at, expires_at) VALUES (?1, ?2, ?3, 'open', ?4, ?5) " +
      "ON CONFLICT(user_id, dst_device) DO UPDATE SET state = 'open', src_device = '', total = 0, updated_at = ?4, expires_at = ?5",
    ).bind(id, s.userId, dst, now(), now() + ASK_TTL).run();
    return { res: json({ id }), tell: true };
  }

  const g = /^\/api\/history\/([A-Za-z0-9_-]+)(?:\/(begin|done|deny|part)(?:\/(\d{1,3}))?)?$/.exec(path);
  if (!g) return null;
  const [, id, act, num] = g;
  const ask = await mine(env, s, id);
  if (!ask) throw new HttpError(404, "not_found");
  const receiving = ask.dst_device === s.deviceId;

  if (!act) {
    if (m !== "DELETE") return null;
    await env.DB.prepare("DELETE FROM history_asks WHERE id = ?").bind(ask.id).run();
    return { res: json({ ok: true }), tell: true };
  }
  if (act === "part" && num !== undefined) {
    // picking up is for the receiving device alone
    if (!receiving) throw new HttpError(403, "not_your_device");
    if (m === "GET") {
      const p = await env.DB.prepare("SELECT blob FROM history_parts WHERE ask_id = ? AND seq = ?").bind(ask.id, Number(num)).first<{ blob: string }>();
      if (!p) throw new HttpError(404, "not_found");
      return { res: json({ blob: p.blob, from: ask.src_device }) };
    }
    if (m !== "DELETE") return null;
    await env.DB.prepare("DELETE FROM history_parts WHERE ask_id = ? AND seq = ?").bind(ask.id, Number(num)).run();
    return { res: json({ ok: true }) };
  }
  // everything else is the sending side
  if (receiving || !(await approvedOwn(env, s, ask.dst_device))) throw new HttpError(403, "not_your_device");
  if (act === "part") {
    if (m !== "PUT") return null;
    if (ask.state !== "sending" || ask.src_device !== s.deviceId) throw new HttpError(409, "not_sending");
    const body = await readJson(req, PART_MAX + 256);
    const seq = body.seq;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0 || seq >= MAX_PARTS) throw new HttpError(400, "bad_seq");
    const blob = validB64(body.blob, 60, PART_MAX, "bad_blob");
    await dayQuota(env.DB, s.userId, [blob]);
    await env.DB.batch([
      env.DB.prepare("INSERT INTO history_parts (ask_id, seq, blob) VALUES (?1, ?2, ?3) ON CONFLICT(ask_id, seq) DO UPDATE SET blob = ?3").bind(ask.id, seq, blob),
      env.DB.prepare("UPDATE history_asks SET updated_at = ? WHERE id = ?").bind(now(), ask.id),
    ]);
    return { res: json({ ok: true }) };
  }
  if (m !== "POST") return null;
  if (act === "begin") {
    if (ask.state === "sent" || (ask.state === "sending" && ask.src_device !== s.deviceId && ask.updated_at > now() - BUSY_MS)) throw new HttpError(409, "busy");
    await env.DB.batch([
      env.DB.prepare("DELETE FROM history_parts WHERE ask_id = ?").bind(ask.id),
      env.DB.prepare("UPDATE history_asks SET state = 'sending', src_device = ?, total = 0, updated_at = ?, expires_at = ? WHERE id = ?").bind(s.deviceId, now(), now() + PART_TTL, ask.id),
    ]);
  } else if (act === "done") {
    if (ask.state !== "sending" || ask.src_device !== s.deviceId) throw new HttpError(409, "not_sending");
    const total = (await readJson(req, 256)).total;
    if (typeof total !== "number" || !Number.isInteger(total) || total < 0 || total > MAX_PARTS) throw new HttpError(400, "bad_seq");
    await env.DB.prepare("UPDATE history_asks SET state = 'sent', total = ?, updated_at = ? WHERE id = ?").bind(total, now(), ask.id).run();
  } else {
    // "no" on one device: another one may still say yes
    if (ask.state !== "open") throw new HttpError(409, "busy");
    await env.DB.prepare("UPDATE history_asks SET state = 'denied', src_device = ?, updated_at = ? WHERE id = ?").bind(s.deviceId, now(), ask.id).run();
  }
  return { res: json({ ok: true }), tell: true };
}

/** a removed device takes its question and everything it sent with it */
export async function forgetDevice(env: Env, user: string, device: string): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM history_asks WHERE user_id = ? AND dst_device = ?").bind(user, device),
    env.DB.prepare("DELETE FROM history_parts WHERE ask_id IN (SELECT id FROM history_asks WHERE user_id = ? AND src_device = ?)").bind(user, device),
    env.DB.prepare("UPDATE history_asks SET state = 'open', src_device = '', total = 0 WHERE user_id = ? AND src_device = ?").bind(user, device),
  ]);
}

export async function purge(env: Env): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM history_parts WHERE ask_id IN (SELECT id FROM history_asks WHERE expires_at <= ?)").bind(now()),
    env.DB.prepare("DELETE FROM history_asks WHERE expires_at <= ?").bind(now()),
  ]);
}
