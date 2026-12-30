import { forgetParent } from "./coparents";
import { forgetPics } from "./pics";
import { claimOwner } from "./owner";
import { Env, HttpError, Session } from "./env";
import { WebAuthnApi } from "./webauthn";
import { provesKey, upsertDevice } from "./devices";
import { listIdentities } from "./oauth";
import {
  cleanText, clientIp, json, now, randomId, rateLimit, readJson, safeEqual, sha256Hex, validB64, validId, validPub, validUsername,
} from "./util";

export const SESSION_TTL = 30 * 24 * 3600 * 1000;
export { MAX_DEVICES } from "./devices";
export const APP_TTL = 90 * 24 * 3600 * 1000;
const CHALLENGE_TTL = 5 * 60 * 1000;

export function origins(env: Env): string[] {
  return env.ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);
}

/** A live server only honours a long, own start code; the local development one never works there. */
export const isLocal = (env: Env) => env.RP_ID === "localhost";
export const startCode = (env: Env) => {
  const c = env.BOOTSTRAP_INVITE ?? "";
  return isLocal(env) || (c.length >= 16 && c !== "dev-bootstrap-invite") ? c : "";
};

export function sessionCookie(token: string, secure: boolean, maxAgeSec: number): string {
  return `sid=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure ? "; Secure" : ""}`;
}

/** The app sends a bearer token, the browser its cookie. A request with a bearer header never uses the cookie. */
export async function authenticate(req: Request, env: Env): Promise<Session | null> {
  const bearer = req.headers.get("authorization");
  const m = bearer !== null
    ? /^Bearer ([A-Za-z0-9_-]{20,64})$/.exec(bearer)
    : /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,64})/.exec(req.headers.get("cookie") ?? "");
  if (!m) return null;
  const hash = await sha256Hex(m[1]);
  const row = await env.DB.prepare(
    "SELECT s.user_id, s.device_id, s.expires_at, s.method, u.is_admin, u.blocked, u.status, d.approved, d.revoked FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN devices d ON d.id = s.device_id WHERE s.token_hash = ?",
  ).bind(hash).first<{ user_id: string; device_id: string; expires_at: number; method: string; is_admin: number; blocked: number; status: string; approved: number | null; revoked: number | null }>();
  if (!row || row.expires_at < now() || row.revoked !== 0) return null;
  // a blocked person keeps a session so clients get a clear 403; index.ts lets it do nothing else
  return { userId: row.user_id, deviceId: row.device_id, isAdmin: row.is_admin === 1, approved: row.approved === 1, admitted: row.status === "approved", method: row.method, tokenHash: hash, blocked: row.blocked === 1 };
}

export function requireSession(s: Session | null): Session {
  if (!s) throw new HttpError(401, "unauthorized");
  return s;
}

export async function newSession(env: Env, req: Request, userId: string, deviceId: string, method = "passkey", token = randomId(32), ttl = SESSION_TTL): Promise<string> {
  const t = now();
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, device_id, created_at, expires_at, method) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(await sha256Hex(token), userId, deviceId, t, t + ttl, method).run();
  return sessionCookie(token, new URL(req.url).protocol === "https:", ttl / 1000);
}

/**
 * Whoever keeps using their device stays signed in: the time starts again, at most once a day. The start of the
 * session stays as it was, so an old sign-in never counts as a fresh one. Returns the browser's cookie to set again.
 */
export async function keepSession(req: Request, env: Env, s: Session): Promise<string | null> {
  if (!s.approved || !s.admitted || s.blocked) return null;
  const app = req.headers.has("authorization");
  const ttl = app ? APP_TTL : SESSION_TTL;
  const t = now();
  const r = await env.DB.prepare("UPDATE sessions SET expires_at = ?1 WHERE token_hash = ?2 AND expires_at > ?3 AND expires_at < ?1 - 86400000")
    .bind(t + ttl, s.tokenHash, t).run();
  if (app || !r.meta.changes) return null;
  const token = /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,64})/.exec(req.headers.get("cookie") ?? "")?.[1];
  return token ? sessionCookie(token, new URL(req.url).protocol === "https:", ttl / 1000) : null;
}

async function saveChallenge(env: Env, data: Record<string, unknown>): Promise<string> {
  const id = randomId(18);
  await env.DB.prepare("INSERT INTO challenges (id, data, expires_at) VALUES (?, ?, ?)")
    .bind(id, JSON.stringify(data), now() + CHALLENGE_TTL).run();
  return id;
}

async function takeChallenge(env: Env, id: string): Promise<Record<string, any>> {
  const row = await env.DB.prepare("DELETE FROM challenges WHERE id = ? RETURNING data, expires_at")
    .bind(id).first<{ data: string; expires_at: number }>();
  if (!row || row.expires_at < now()) throw new HttpError(400, "challenge_expired");
  return JSON.parse(row.data);
}

export async function publicUser(env: Env, userId: string) {
  const u = await env.DB.prepare("SELECT id, username, display_name, is_admin FROM users WHERE id = ?")
    .bind(userId).first<{ id: string; username: string; display_name: string; is_admin: number }>();
  if (!u) return null;
  return { id: u.id, username: u.username, displayName: u.display_name, isAdmin: u.is_admin === 1 };
}

/** Invite codes are random, stored hashed. The bootstrap invite (env) creates the first admin. */
export async function consumeInvite(env: Env, code: string): Promise<{ admin: boolean; approve: boolean }> {
  const hash = await sha256Hex(code);
  const userCount = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if ((userCount?.n ?? 0) === 0 && startCode(env) && safeEqual(code, startCode(env))) return { admin: true, approve: false };
  const row = await env.DB.prepare("SELECT expires_at, max_uses, uses, revoked, needs_approval FROM invites WHERE code_hash = ?").bind(hash)
    .first<{ expires_at: number; max_uses: number; uses: number; revoked: number; needs_approval: number }>();
  if (!row || row.revoked || row.uses >= row.max_uses || row.expires_at < now()) throw new HttpError(403, "invite_invalid");
  return { admin: false, approve: row.needs_approval !== 0 };
}

const WAITING_MAX = 50;

/** Nobody gets an account without a valid invite; only the owner named in ADMIN_EMAILS needs none.
 *  Depending on the code the person is in at once or waits until the owner accepts them. */
async function admission(env: Env, invite: unknown, owner = false): Promise<{ admin: boolean; code: string; waiting: boolean }> {
  if (owner) return { admin: true, code: "", waiting: false };
  const code = typeof invite === "string" && invite.trim() ? cleanText(invite, 80, "invite_invalid") : "";
  if (!code) throw new HttpError(403, "invite_required");
  const { admin, approve } = await consumeInvite(env, code);
  if (!admin && approve) {
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'waiting'").first<{ n: number }>();
    if ((n?.n ?? 0) >= WAITING_MAX) throw new HttpError(429, "rate_limited");
  }
  return { admin, code, waiting: !admin && approve };
}

export async function createUser(env: Env, input: { id?: string; username: unknown; displayName: unknown; invite: unknown; via: string; owner?: boolean }): Promise<string> {
  const username = validUsername(input.username);
  const displayName = cleanText(input.displayName || username, 40, "bad_name");
  const { admin, code, waiting } = await admission(env, input.invite, input.owner);
  const id = input.id ?? randomId(12);
  // take one use before creating anything, so two people arriving at once cannot share a single-use code
  const hash = !admin && code ? await sha256Hex(code) : "";
  if (hash) {
    const taken = await env.DB.prepare("UPDATE invites SET uses = uses + 1 WHERE code_hash = ? AND revoked = 0 AND uses < max_uses AND expires_at >= ?").bind(hash, now()).run();
    if (!taken.meta.changes) throw new HttpError(403, "invite_invalid");
  }
  try {
    await env.DB.prepare("INSERT INTO users (id, username, display_name, is_admin, created_at, status, via) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(id, username, displayName, admin ? 1 : 0, now(), waiting ? "waiting" : "approved", input.via).run();
  } catch {
    if (hash) await env.DB.prepare("UPDATE invites SET uses = uses - 1 WHERE code_hash = ?").bind(hash).run();
    throw new HttpError(409, "username_taken");
  }
  if (hash) await env.DB.prepare("UPDATE invites SET used_by = ? WHERE code_hash = ?").bind(id, hash).run();
  return id;
}

export async function userStatus(env: Env, userId: string): Promise<string> {
  return (await env.DB.prepare("SELECT status FROM users WHERE id = ?").bind(userId).first<{ status: string }>())?.status ?? "declined";
}

const RETRY_AFTER = 24 * 3600_000;

/** A declined person may ask again after a day. */
export async function requestAgain(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare("UPDATE users SET status = 'waiting', created_at = ? WHERE id = ? AND status = 'declined' AND decided_at < ? RETURNING id")
    .bind(now(), s.userId, now() - RETRY_AFTER).first();
  if (!r) throw new HttpError(429, "too_soon");
  return json({ ok: true });
}

export async function registerOptions(req: Request, env: Env, wa: WebAuthnApi): Promise<Response> {
  await rateLimit(env.DB, "reg:" + clientIp(req), 20, 3600_000);
  const body = await readJson(req);
  const username = validUsername(body.username);
  await admission(env, body.invite);
  const taken = await env.DB.prepare("SELECT 1 AS x FROM users WHERE username = ?").bind(username).first();
  if (taken) throw new HttpError(409, "username_taken");
  const userId = randomId(12);
  const { options, challenge } = await wa.registrationOptions({ rpID: env.RP_ID, rpName: env.RP_NAME, userId, username });
  const cid = await saveChallenge(env, { kind: "reg", challenge, userId, username });
  return json({ cid, options });
}

export async function registerVerify(req: Request, env: Env, wa: WebAuthnApi): Promise<Response> {
  await rateLimit(env.DB, "regv:" + clientIp(req), 20, 3600_000);
  const body = await readJson(req);
  const cid = validId(body.cid, "bad_cid");
  const devicePub = validPub(body.devicePub);
  const deviceLabel = cleanText(body.deviceLabel ?? "Browser", 40, "bad_label");
  const ch = await takeChallenge(env, cid);
  if (ch.kind !== "reg") throw new HttpError(400, "bad_challenge");
  const cred = await wa.verifyRegistration({ response: body.response, challenge: ch.challenge, origins: origins(env), rpID: env.RP_ID });
  if (!cred) throw new HttpError(400, "verify_failed");
  await createUser(env, { id: ch.userId, username: ch.username, displayName: body.displayName ?? "Player", invite: body.invite, via: "passkey" });
  await env.DB.prepare("INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(cred.credentialId, ch.userId, cred.publicKey, cred.counter, cred.transports, now()).run();
  const deviceId = await upsertDevice(env, ch.userId, devicePub, deviceLabel);
  const cookie = await newSession(env, req, ch.userId, deviceId);
  return json({ user: await publicUser(env, ch.userId), deviceId }, 200, { "set-cookie": cookie });
}

export async function loginOptions(req: Request, env: Env, wa: WebAuthnApi): Promise<Response> {
  await rateLimit(env.DB, "log:" + clientIp(req), 60, 3600_000);
  const { options, challenge } = await wa.authenticationOptions({ rpID: env.RP_ID });
  const cid = await saveChallenge(env, { kind: "auth", challenge });
  return json({ cid, options });
}

export async function loginVerify(req: Request, env: Env, wa: WebAuthnApi): Promise<Response> {
  await rateLimit(env.DB, "logv:" + clientIp(req), 30, 3600_000);
  const body = await readJson(req);
  const cid = validId(body.cid, "bad_cid");
  const devicePub = validPub(body.devicePub);
  const deviceLabel = cleanText(body.deviceLabel ?? "Browser", 40, "bad_label");
  const ch = await takeChallenge(env, cid);
  if (ch.kind !== "auth") throw new HttpError(400, "bad_challenge");
  const credId = validB64((body.response as any)?.id, 4, 1024, "bad_credential");
  const row = await env.DB.prepare(
    "SELECT c.id, c.user_id, c.public_key, c.counter, c.transports, u.blocked FROM credentials c JOIN users u ON u.id = c.user_id WHERE c.id = ?",
  ).bind(credId).first<{ id: string; user_id: string; public_key: string; counter: number; transports: string; blocked: number }>();
  if (!row) throw new HttpError(401, "unknown_credential");
  if (row.blocked) throw new HttpError(403, "blocked");
  const res = await wa.verifyAuthentication({
    response: body.response, challenge: ch.challenge, origins: origins(env), rpID: env.RP_ID,
    credential: { id: row.id, publicKey: row.public_key, counter: row.counter, transports: row.transports },
  });
  if (!res) throw new HttpError(401, "verify_failed");
  await env.DB.prepare("UPDATE credentials SET counter = ? WHERE id = ?").bind(res.counter, row.id).run();
  const deviceId = await upsertDevice(env, row.user_id, devicePub, deviceLabel, body.proof);
  const cookie = await newSession(env, req, row.user_id, deviceId);
  return json({ user: await publicUser(env, row.user_id), deviceId }, 200, { "set-cookie": cookie });
}

/**
 * This browser holds another key than the device its session belongs to: an iPhone home screen app can start
 * with Safari's cookie but never with its key. It becomes a device of its own, which waits for approval like
 * any new one, and gets its own session that lasts no longer than the one it came with.
 */
export async function rekey(req: Request, env: Env, s: Session): Promise<Response> {
  if (req.headers.has("authorization")) throw new HttpError(403, "forbidden");
  await rateLimit(env.DB, "rekey:" + s.userId, 10, 3600_000);
  const body = await readJson(req);
  const pub = validPub(body.pub);
  if (!(await provesKey(env, body.proof, pub))) throw new HttpError(403, "device_proof");
  const old = await env.DB.prepare("SELECT s.expires_at, d.pub FROM sessions s JOIN devices d ON d.id = s.device_id WHERE s.token_hash = ?")
    .bind(s.tokenHash).first<{ expires_at: number; pub: string }>();
  if (!old || old.pub === pub) throw new HttpError(409, "same_key");
  const label = typeof body.label === "string" ? body.label.slice(0, 60) : "Browser";
  // the key is proven above; "rekey" is not a fresh sign-in, so it cannot reset the other devices
  const deviceId = await upsertDevice(env, s.userId, pub, label, undefined, false, true);
  const cookie = await newSession(env, req, s.userId, deviceId, "rekey", undefined, Math.max(1000, old.expires_at - now()));
  return json({ ok: true, deviceId }, 200, { "set-cookie": cookie });
}

export async function logout(req: Request, env: Env): Promise<Response> {
  // the desktop app signs out with its token: the token dies and its device leaves the list
  if (req.headers.has("authorization")) {
    const s = await authenticate(req, env);
    if (!s) throw new HttpError(401, "unauthorized");
    await env.DB.batch([
      env.DB.prepare("UPDATE devices SET revoked = 1 WHERE id = ? AND user_id = ?").bind(s.deviceId, s.userId),
      env.DB.prepare("DELETE FROM sessions WHERE device_id = ? AND user_id = ?").bind(s.deviceId, s.userId),
      env.DB.prepare("DELETE FROM messages WHERE recipient_device = ?").bind(s.deviceId),
      env.DB.prepare("DELETE FROM push_subs WHERE device_id = ? AND user_id = ?").bind(s.deviceId, s.userId),
      ...forgetPics(env, s.userId, s.deviceId),
    ]);
    return json({ ok: true });
  }
  const m = /(?:^|;\s*)sid=([A-Za-z0-9_-]{20,64})/.exec(req.headers.get("cookie") ?? "");
  if (m) {
    const hash = await sha256Hex(m[1]);
    // the push subscription of this browser goes with the session, even if the browser never tidies up
    await env.DB.batch([
      env.DB.prepare("DELETE FROM push_subs WHERE EXISTS (SELECT 1 FROM sessions s WHERE s.token_hash = ? AND s.user_id = push_subs.user_id AND s.device_id = push_subs.device_id)").bind(hash),
      env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(hash),
    ]);
  }
  return json({ ok: true }, 200, { "set-cookie": sessionCookie("", new URL(req.url).protocol === "https:", 0) });
}

export async function me(env: Env, s: Session, online: string[] = []): Promise<Response> {
  await claimOwner(env, s.userId);
  const user = await publicUser(env, s.userId);
  const devices = await env.DB.prepare("SELECT id, label, pub, created_at, revoked, approved, last_seen FROM devices WHERE user_id = ? ORDER BY created_at")
    .bind(s.userId).all();
  const row = await env.DB.prepare("SELECT status, decided_at, (SELECT COUNT(*) FROM credentials WHERE user_id = ?1) AS n FROM users WHERE id = ?1")
    .bind(s.userId).first<{ status: string; decided_at: number; n: number }>();
  return json({
    user, deviceId: s.deviceId, devices: devices.results.map((d) => ({ ...d, online: online.includes(d.id as string) })), approved: s.approved, passkeys: row?.n ?? 0,
    status: row?.status ?? "declined", retryAt: row?.status === "declined" ? row.decided_at + RETRY_AFTER : 0,
    identities: await listIdentities(env, s),
  });
}

export async function updateProfile(req: Request, env: Env, s: Session): Promise<Response> {
  const body = await readJson(req);
  const name = cleanText(body.displayName, 40, "bad_name");
  await env.DB.prepare("UPDATE users SET display_name = ? WHERE id = ?").bind(name, s.userId).run();
  return json({ ok: true });
}

export async function revokeDevice(env: Env, s: Session, deviceId: string): Promise<Response> {
  validId(deviceId);
  if (deviceId === s.deviceId) throw new HttpError(400, "cannot_revoke_current");
  await env.DB.prepare("UPDATE devices SET revoked = 1 WHERE id = ? AND user_id = ?").bind(deviceId, s.userId).run();
  await env.DB.prepare("DELETE FROM sessions WHERE device_id = ? AND user_id = ?").bind(deviceId, s.userId).run();
  await env.DB.batch(forgetPics(env, s.userId, deviceId));
  await env.DB.prepare("DELETE FROM messages WHERE recipient_device IN (SELECT id FROM devices WHERE id = ? AND user_id = ?)").bind(deviceId, s.userId).run();
  return json({ ok: true });
}

export async function deleteAccount(env: Env, s: Session): Promise<Response> {
  await forgetParent(env, s.userId);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM messages WHERE sender_user = ? OR conv_user = ? OR recipient_device IN (SELECT id FROM devices WHERE user_id = ?)").bind(s.userId, s.userId, s.userId),
    env.DB.prepare("DELETE FROM messages WHERE conv_user IN (SELECT id FROM chat_groups WHERE owner = ?)").bind(s.userId),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(s.userId),
  ]);
  return json({ ok: true }, 200, { "set-cookie": sessionCookie("", false, 0) });
}

/** A passkey for someone who is already signed in (for example after signing up with Google). */
export async function addPasskeyOptions(env: Env, s: Session, wa: WebAuthnApi): Promise<Response> {
  const user = await publicUser(env, s.userId);
  const { options, challenge } = await wa.registrationOptions({ rpID: env.RP_ID, rpName: env.RP_NAME, userId: s.userId, username: user!.username });
  return json({ cid: await saveChallenge(env, { kind: "add", challenge, userId: s.userId }), options });
}

export async function addPasskeyVerify(req: Request, env: Env, s: Session, wa: WebAuthnApi): Promise<Response> {
  const body = await readJson(req);
  const ch = await takeChallenge(env, validId(body.cid, "bad_cid"));
  if (ch.kind !== "add" || ch.userId !== s.userId) throw new HttpError(400, "bad_challenge");
  const cred = await wa.verifyRegistration({ response: body.response, challenge: ch.challenge, origins: origins(env), rpID: env.RP_ID });
  if (!cred) throw new HttpError(400, "verify_failed");
  await env.DB.prepare("INSERT INTO credentials (id, user_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(cred.credentialId, s.userId, cred.publicKey, cred.counter, cred.transports, now()).run();
  return json({ ok: true });
}
