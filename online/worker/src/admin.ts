// The owner's desk: invite codes, people waiting to be let in, blocking.
import { Env, HttpError, Session } from "./env";
import { deleteAccount } from "./auth";
import { cleanText, json, now, readJson, sha256Hex, validId } from "./util";

function need(s: Session) {
  if (!s.isAdmin) throw new HttpError(403, "forbidden");
}

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
function inviteCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  const c = [...b].map((x) => ALPHABET[x % ALPHABET.length]).join("");
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8, 12)}`;
}
const clamp = (v: unknown, fallback: number, max: number) => Math.min(Math.max(Math.floor(Number(v ?? fallback) || fallback), 1), max);

export async function createInvite(req: Request, env: Env, s: Session): Promise<Response> {
  need(s);
  const body = await readJson(req, 1024);
  const note = body.note ? cleanText(body.note, 60, "bad_note") : "";
  const days = clamp(body.days, 7, 30), uses = clamp(body.uses, 1, 20);
  const approve = body.approve === false ? 0 : 1;
  const code = inviteCode();
  const id = await sha256Hex(code);
  await env.DB.prepare("INSERT INTO invites (code_hash, created_by, note, created_at, expires_at, max_uses, needs_approval) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(id, s.userId, note, now(), now() + days * 86400_000, uses, approve).run();
  // The code is shown exactly once; only its hash is stored.
  return json({ id, code, expiresInDays: days, maxUses: uses, needsApproval: approve === 1 });
}

export async function revokeInvite(env: Env, s: Session, id: string): Promise<Response> {
  need(s);
  await env.DB.prepare("UPDATE invites SET revoked = 1 WHERE code_hash = ?").bind(id).run();
  return json({ ok: true });
}

export async function listAdmin(env: Env, s: Session): Promise<Response> {
  need(s);
  const users = await env.DB.prepare("SELECT id, username, display_name, is_admin, blocked, status, created_at FROM users ORDER BY created_at").all();
  const invites = await env.DB.prepare("SELECT code_hash, note, created_at, expires_at, max_uses, uses, revoked, needs_approval FROM invites ORDER BY created_at DESC LIMIT 50").all();
  // of the e-mail address the owner only sees the part after the @
  const waiting = await env.DB.prepare(
    "SELECT u.id, u.username, u.display_name, u.via, u.created_at, (SELECT i.email FROM identities i WHERE i.user_id = u.id LIMIT 1) AS email FROM users u WHERE u.status = 'waiting' AND u.blocked = 0 ORDER BY u.created_at",
  ).all();
  return json({
    users: users.results.filter((u: any) => u.status === "approved").map((u: any) => ({ id: u.id, username: u.username, displayName: u.display_name, isAdmin: u.is_admin === 1, blocked: u.blocked === 1, createdAt: u.created_at })),
    requests: waiting.results.map((u: any) => ({ id: u.id, username: u.username, displayName: u.display_name, via: u.via, domain: u.email ? String(u.email).split("@").pop() : null, createdAt: u.created_at })),
    invites: invites.results.map((i: any) => ({
      id: i.code_hash, note: i.note, createdAt: i.created_at, expiresAt: i.expires_at, maxUses: i.max_uses, uses: i.uses,
      revoked: i.revoked === 1, needsApproval: i.needs_approval === 1, used: i.uses >= i.max_uses,
    })),
  });
}

export async function decide(req: Request, env: Env, s: Session, userId: string): Promise<Response> {
  need(s);
  validId(userId, "bad_user");
  const action = String((await readJson(req, 256)).action);
  if (!["accept", "decline", "block"].includes(action)) throw new HttpError(400, "bad_action");
  const row = await env.DB.prepare("SELECT status FROM users WHERE id = ?").bind(userId).first<{ status: string }>();
  if (!row || row.status === "approved") throw new HttpError(404, "not_found");
  await env.DB.prepare("UPDATE users SET status = ?, blocked = ?, decided_at = ? WHERE id = ?")
    .bind(action === "accept" ? "approved" : "declined", action === "block" ? 1 : 0, now(), userId).run();
  return json({ ok: true });
}

/** Removes a member with everything they sent or received. Never the owner. */
export async function removeUser(env: Env, s: Session, userId: string): Promise<Response> {
  need(s);
  validId(userId, "bad_user");
  if (userId === s.userId) throw new HttpError(400, "cannot_remove_self");
  const row = await env.DB.prepare("SELECT is_admin FROM users WHERE id = ?").bind(userId).first<{ is_admin: number }>();
  if (!row) throw new HttpError(404, "not_found");
  if (row.is_admin === 1) throw new HttpError(400, "cannot_remove_admin");
  await deleteAccount(env, { ...s, userId });
  return json({ ok: true });
}

export async function setBlocked(req: Request, env: Env, s: Session, userId: string): Promise<Response> {
  need(s);
  validId(userId, "bad_user");
  if (userId === s.userId) throw new HttpError(400, "cannot_block_self");
  const body = await readJson(req, 256);
  const blocked = body.blocked === true ? 1 : 0;
  const target = await env.DB.prepare("SELECT is_admin FROM users WHERE id = ?").bind(userId).first<{ is_admin: number }>();
  if (blocked && target?.is_admin === 1) throw new HttpError(400, "cannot_block_admin");
  await env.DB.prepare("UPDATE users SET blocked = ? WHERE id = ?").bind(blocked, userId).run();
  return json({ ok: true });
}
