// Reporting a person to the owner of the server and, for a managed account, also to the parents. Messages are
// end-to-end encrypted, so the server only ever gets the text the reporter picked and saw on their own screen.
import { Env, HttpError, Session } from "./env";
import { cleanText, json, now, randomId, rateLimit, readJson, validId } from "./util";
import { lockState } from "./manage";

export const REASONS = ["insult", "threat", "contact", "content", "other"] as const;
export const MAX_REPORT_MESSAGES = 20;
/** reports are deleted after this long */
export const REPORT_DAYS = 90;

/** everyone this account has met here: friends, requests either way, and people in the same group */
const KNOWN = `SELECT CASE WHEN user_a = ?1 THEN user_b ELSE user_a END AS id FROM friendships WHERE user_a = ?1 OR user_b = ?1
  UNION SELECT b.user_id FROM group_members a JOIN group_members b ON a.group_id = b.group_id WHERE a.user_id = ?1 AND b.user_id <> ?1`;

export async function people(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare(`SELECT u.id, u.username, u.display_name FROM users u WHERE u.id IN (${KNOWN}) ORDER BY u.username`).bind(s.userId)
    .all<{ id: string; username: string; display_name: string }>();
  return json({ people: r.results.map((u) => ({ id: u.id, username: u.username, displayName: u.display_name })) });
}

export async function report(req: Request, env: Env, s: Session): Promise<Response> {
  await rateLimit(env.DB, "prp:" + s.userId, 10, 3600_000);
  const body = await readJson(req, 64 * 1024);
  const target = validId(body.userId, "bad_user");
  if (!(REASONS as readonly unknown[]).includes(body.reason)) throw new HttpError(400, "bad_reason");
  const note = typeof body.note === "string" && body.note.trim() ? cleanText(body.note.replace(/\s+/g, " "), 500, "bad_note") : "";
  const list = body.messages ?? [];
  if (!Array.isArray(list) || list.length > MAX_REPORT_MESSAGES) throw new HttpError(400, "bad_messages");
  const messages = list.map((m: any) => {
    if (typeof m?.text !== "string" || !m.text || m.text.length > 4000 || !Number.isFinite(m.at)) throw new HttpError(400, "bad_messages");
    return { at: Math.trunc(m.at), mine: m.mine === true, text: m.text };
  });
  const known = await env.DB.prepare(`SELECT 1 AS x FROM (${KNOWN}) WHERE id = ?2`).bind(s.userId, target).first();
  if (!known || target === s.userId) throw new HttpError(404, "user_not_found");
  const toParent = body.toParent === true && (await lockState(env, s.userId)).managed;
  await env.DB.prepare("INSERT INTO person_reports (id, reporter, target, reason, note, messages, to_parent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(randomId(12), s.userId, target, body.reason, note, JSON.stringify(messages), toParent ? 1 : 0, now()).run();
  return json({ ok: true, toParent });
}

const owner = (s: Session) => { if (!s.isAdmin) throw new HttpError(403, "forbidden"); };

export async function ownerList(env: Env, s: Session): Promise<Response> {
  owner(s);
  const r = await env.DB.prepare(
    "SELECT p.id, p.reason, p.note, p.messages, p.to_parent, p.created_at, a.username AS reporter, t.username AS target, t.id AS target_id FROM person_reports p JOIN users a ON a.id = p.reporter JOIN users t ON t.id = p.target ORDER BY p.created_at DESC LIMIT 100",
  ).all<any>();
  return json({ reports: r.results.map((x) => ({ id: x.id, reason: x.reason, note: x.note, messages: JSON.parse(x.messages), toParent: !!x.to_parent, at: x.created_at, reporter: x.reporter, target: x.target, targetId: x.target_id })) });
}

export async function ownerDone(env: Env, s: Session, id: string): Promise<Response> {
  owner(s);
  validId(id);
  await env.DB.prepare("DELETE FROM person_reports WHERE id = ?").bind(id).run();
  return json({ ok: true });
}
