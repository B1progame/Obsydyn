// Which browsers and apps may read and write. The first device of an account is trusted; every later one
// waits until a trusted device approves it, or it proves it holds the key from the recovery backup.
import { Env, HttpError, Session } from "./env";
import { b64url, clientIp, json, memLimit, now, randomId, rateLimit, readJson, sha256Hex, unb64url, validB64, validId, validPub } from "./util";

export const MAX_DEVICES = 10;
const MAX_WAITING = 5;
const PROOF_TTL = 5 * 60 * 1000;

/** Is this device really gone? Device ids are long random values, so asking tells a stranger nothing. */
export async function deviceState(req: Request, env: Env): Promise<Response> {
  memLimit("dstate:" + clientIp(req), 60, 60_000);
  const id = validId((await readJson(req, 256)).device, "bad_device");
  const row = await env.DB.prepare("SELECT revoked FROM devices WHERE id = ?").bind(id).first<{ revoked: number }>();
  return json({ gone: !row || row.revoked === 1 });
}

/** A one-time X25519 challenge: only the holder of a device's private key can answer it. */
export async function deviceChallenge(req: Request, env: Env): Promise<Response> {
  await rateLimit(env.DB, "dch:" + clientIp(req), 120, 3600_000);
  const pair = (await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const pub = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer);
  const cid = randomId(18);
  await env.DB.prepare("INSERT INTO challenges (id, data, expires_at) VALUES (?, ?, ?)")
    .bind(cid, JSON.stringify({ kind: "dh", jwk }), now() + PROOF_TTL).run();
  return json({ cid, serverPub: b64url(pub) });
}

export async function provesKey(env: Env, proof: any, devicePub: string): Promise<boolean> {
  if (!proof || typeof proof.cid !== "string" || typeof proof.mac !== "string") return false;
  const row = await env.DB.prepare("DELETE FROM challenges WHERE id = ? RETURNING data, expires_at")
    .bind(validId(proof.cid, "bad_cid")).first<{ data: string; expires_at: number }>();
  if (!row || row.expires_at < now()) return false;
  const data = JSON.parse(row.data);
  if (data.kind !== "dh") return false;
  try {
    const priv = await crypto.subtle.importKey("jwk", data.jwk, { name: "X25519" }, false, ["deriveBits"]);
    const pub = await crypto.subtle.importKey("raw", unb64url(devicePub) as BufferSource, { name: "X25519" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "X25519", public: pub } as any, priv, 256));
    return proof.mac === (await sha256Hex(b64url(shared) + proof.cid));
  } catch {
    return false;
  }
}

/**
 * The device row for this key. Stepping into an existing approved device needs proof of its private key,
 * otherwise anyone who knows the public key could take its place.
 */
export async function upsertDevice(env: Env, userId: string, pub: string, label: string, proof?: unknown, trusted = false, proven = false): Promise<string> {
  const existing = await env.DB.prepare("SELECT id, revoked, approved FROM devices WHERE user_id = ? AND pub = ?")
    .bind(userId, pub).first<{ id: string; revoked: number; approved: number }>();
  if (existing) {
    if (existing.revoked) {
      // only a person confirming on the website (app link) brings a removed device back
      if (!trusted) throw new HttpError(403, "device_revoked");
      await roomFor(env, userId);
      await env.DB.prepare("UPDATE devices SET revoked = 0, approved = 1 WHERE id = ?").bind(existing.id).run();
      return existing.id;
    }
    if (existing.approved && !trusted && !proven && !(await provesKey(env, proof, pub))) throw new HttpError(403, "device_proof");
    if (trusted && !existing.approved) await roomFor(env, userId);
    if (trusted && !existing.approved) await env.DB.prepare("UPDATE devices SET approved = 1 WHERE id = ?").bind(existing.id).run();
    return existing.id;
  }
  const count = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(approved), 0) AS ok FROM devices WHERE user_id = ? AND revoked = 0")
    .bind(userId).first<{ n: number; ok: number }>();
  // a device that still waits for its yes takes no place; the yes itself needs one
  const ready = count?.ok ?? 0, waits = !trusted && ready > 0;
  if (waits ? (count?.n ?? 0) - ready >= MAX_WAITING : ready >= MAX_DEVICES) throw new HttpError(409, "too_many_devices");
  const id = randomId(12);
  await env.DB.prepare("INSERT INTO devices (id, user_id, pub, label, created_at, approved) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, userId, pub, label, now(), trusted || !count?.ok ? 1 : 0).run();
  // open pages of this person hear about a device that waits for them
  if (!trusted && count?.ok) await env.HUB.get(env.HUB.idFromName(userId)).fetch("https://hub/push", { method: "POST", body: JSON.stringify({ type: "devices" }) });
  return id;
}

async function roomFor(env: Env, userId: string): Promise<void> {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM devices WHERE user_id = ? AND revoked = 0 AND approved = 1").bind(userId).first<{ n: number }>();
  if ((r?.n ?? 0) >= MAX_DEVICES) throw new HttpError(409, "too_many_devices");
}

export async function approveDevice(req: Request, env: Env, s: Session): Promise<{ res: Response; id: string }> {
  const id = validId((await readJson(req)).id);
  const waiting = await env.DB.prepare("SELECT 1 AS x FROM devices WHERE id = ? AND user_id = ? AND revoked = 0 AND approved = 0").bind(id, s.userId).first();
  if (waiting) await roomFor(env, s.userId);
  const r = await env.DB.prepare("UPDATE devices SET approved = 1 WHERE id = ? AND user_id = ? AND revoked = 0 RETURNING id").bind(id, s.userId).first();
  if (!r) throw new HttpError(404, "not_found");
  return { res: json({ ok: true }), id };
}

export async function putBackup(req: Request, env: Env, s: Session): Promise<Response> {
  const body = await readJson(req);
  const pub = validPub(body.pub);
  const blob = validB64(body.blob, 40, 400, "bad_backup");
  const own = await env.DB.prepare("SELECT 1 AS x FROM devices WHERE id = ? AND user_id = ? AND pub = ?").bind(s.deviceId, s.userId, pub).first();
  if (!own) throw new HttpError(400, "bad_backup");
  await env.DB.prepare("INSERT INTO backups (user_id, pub, blob, updated_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(user_id) DO UPDATE SET pub = ?2, blob = ?3, updated_at = ?4")
    .bind(s.userId, pub, blob, now()).run();
  return json({ ok: true });
}

export async function getBackup(env: Env, s: Session): Promise<Response> {
  const b = await env.DB.prepare("SELECT pub, blob FROM backups WHERE user_id = ?").bind(s.userId).first<{ pub: string; blob: string }>();
  return json({ backup: b ?? null });
}

/** A waiting browser restored the backup: it takes over that device and drops its own waiting entry. */
export async function adoptDevice(req: Request, env: Env, s: Session, tokenHash: string): Promise<Response> {
  await rateLimit(env.DB, "adopt:" + s.userId, 10, 3600_000);
  const body = await readJson(req);
  const pub = validPub(body.pub);
  const target = await env.DB.prepare("SELECT id FROM devices WHERE user_id = ? AND pub = ? AND revoked = 0 AND approved = 1")
    .bind(s.userId, pub).first<{ id: string }>();
  if (!target || !(await provesKey(env, body.proof, pub))) throw new HttpError(403, "device_proof");
  await env.DB.prepare("UPDATE sessions SET device_id = ? WHERE token_hash = ?").bind(target.id, tokenHash).run();
  if (target.id !== s.deviceId) await env.DB.prepare("DELETE FROM devices WHERE id = ? AND user_id = ? AND approved = 0").bind(s.deviceId, s.userId).run();
  return json({ ok: true, deviceId: target.id });
}

/** Every other device is lost: start over on this one. Old messages stay unreadable, friends see a new safety number. */
export async function resetDevices(env: Env, s: Session): Promise<Response> {
  const passkeys = await env.DB.prepare("SELECT COUNT(*) AS n FROM credentials WHERE user_id = ?").bind(s.userId).first<{ n: number }>();
  if (passkeys?.n && s.method !== "passkey") throw new HttpError(403, "need_passkey");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM messages WHERE recipient_device IN (SELECT id FROM devices WHERE user_id = ?1 AND id <> ?2)").bind(s.userId, s.deviceId),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1 AND device_id <> ?2").bind(s.userId, s.deviceId),
    env.DB.prepare("UPDATE devices SET revoked = 1 WHERE user_id = ?1 AND id <> ?2").bind(s.userId, s.deviceId),
    env.DB.prepare("UPDATE devices SET approved = 1 WHERE user_id = ?1 AND id = ?2").bind(s.userId, s.deviceId),
    env.DB.prepare("DELETE FROM backups WHERE user_id = ?").bind(s.userId),
    env.DB.prepare("DELETE FROM pic_packs WHERE owner = ?1 AND src_device <> ?2").bind(s.userId, s.deviceId),
    env.DB.prepare("DELETE FROM pic_index WHERE owner = ?1 AND (src_device <> ?2 OR dst_device <> ?2)").bind(s.userId, s.deviceId),
  ]);
  return json({ ok: true });
}
