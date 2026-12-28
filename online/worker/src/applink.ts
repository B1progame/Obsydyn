// Device-code flow for the Obsydyn desktop app: the app shows a short code, the signed-in person confirms it
// on the website, the app collects a token. The app then is a normal device (own key, same API as the web).
// A browser without a passkey of its own (an iPhone home screen app) signs in the same way and gets a cookie.
import { Env, HttpError, Session } from "./env";
import { newSession, publicUser, origins, APP_TTL } from "./auth";
import { provesKey, upsertDevice } from "./devices";
import { cleanText, clientIp, json, now, randomId, rateLimit, readJson, sha256Hex, validPub } from "./util";

const LINK_TTL = 10 * 60 * 1000;
const ALPHABET = "BCDFGHJKLMNPQRSTVWXZ23456789";

const userCode = () => {
  const c = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return c.slice(0, 4) + "-" + c.slice(4);
};
const clean = (code: unknown) => {
  const c = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return c.length === 8 ? c.slice(0, 4) + "-" + c.slice(4) : "";
};

/** `web`: a browser has to prove its key now, because nobody asks for the proof when it collects its session. */
export async function start(req: Request, env: Env, web = false): Promise<Response> {
  await rateLimit(env.DB, "als:" + clientIp(req), 30, 3600_000);
  const body = await readJson(req);
  const pub = validPub(body.devicePub);
  if (web && !(await provesKey(env, body.proof, pub))) throw new HttpError(403, "device_proof");
  const label = cleanText(body.label ?? "Obsydyn", 40, "bad_label");
  const deviceCode = randomId(32), code = userCode();
  await env.DB.prepare("INSERT INTO app_links (code_hash, user_code, device_pub, label, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256Hex(deviceCode), code, pub, label, now() + LINK_TTL).run();
  const site = origins(env)[0];
  return json({ deviceCode, userCode: code, verifyUrl: `${site}/#/link`, verifyUrlComplete: `${site}/#/link/${code}`, interval: 3, expiresIn: LINK_TTL / 1000 });
}

export async function token(req: Request, env: Env, web = false): Promise<Response> {
  await rateLimit(env.DB, "alt:" + clientIp(req), 600, 3600_000);
  const hash = await sha256Hex(String((await readJson(req)).deviceCode ?? ""));
  const row = await env.DB.prepare("SELECT user_id, device_id, denied, expires_at FROM app_links WHERE code_hash = ?")
    .bind(hash).first<{ user_id: string | null; device_id: string | null; denied: number; expires_at: number }>();
  if (!row || row.expires_at < now()) throw new HttpError(400, "expired_token");
  if (row.denied) throw new HttpError(403, "access_denied");
  if (!row.user_id) return json({ status: "pending" });
  // one time only
  const taken = await env.DB.prepare("DELETE FROM app_links WHERE code_hash = ? RETURNING code_hash").bind(hash).first();
  if (!taken) throw new HttpError(400, "expired_token");
  if (web) return json({ status: "ok" }, 200, { "set-cookie": await newSession(env, req, row.user_id, row.device_id!, "link") });
  const raw = randomId(32);
  await newSession(env, req, row.user_id, row.device_id!, "app", raw, APP_TTL);
  return json({ status: "ok", token: raw, deviceId: row.device_id, user: await publicUser(env, row.user_id) });
}

async function pending(env: Env, code: unknown) {
  const row = await env.DB.prepare("SELECT code_hash, device_pub, label, user_id, denied, expires_at FROM app_links WHERE user_code = ?")
    .bind(clean(code)).first<{ code_hash: string; device_pub: string; label: string; user_id: string | null; denied: number; expires_at: number }>();
  if (!row || row.user_id || row.denied || row.expires_at < now()) throw new HttpError(404, "code_invalid");
  return row;
}

export async function info(env: Env, s: Session, code: string): Promise<Response> {
  await rateLimit(env.DB, "ali:" + s.userId, 60, 3600_000);
  const row = await pending(env, code);
  return json({ label: row.label, pub: row.device_pub });
}

export async function confirm(req: Request, env: Env, s: Session): Promise<Response> {
  await rateLimit(env.DB, "alc:" + s.userId, 30, 3600_000);
  const body = await readJson(req);
  const row = await pending(env, body.code);
  if (body.approve !== true) {
    await env.DB.prepare("UPDATE app_links SET denied = 1 WHERE code_hash = ?").bind(row.code_hash).run();
    return json({ ok: true });
  }
  const deviceId = await upsertDevice(env, s.userId, row.device_pub, row.label, undefined, true);
  await env.DB.prepare("UPDATE app_links SET user_id = ?, device_id = ? WHERE code_hash = ?").bind(s.userId, deviceId, row.code_hash).run();
  return json({ ok: true });
}
