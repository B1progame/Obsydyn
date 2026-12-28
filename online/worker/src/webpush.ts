// Web Push without any content: the push is an empty wake-up signed with our VAPID key, and the service
// worker asks the server (with the person's own session) what kind of thing happened and who caused it.
// Message text is end-to-end encrypted: the server cannot read it and it never appears in a notification.
import { Env, HttpError, Session } from "./env";
import { b64url, json, memLimit, now, readJson, unb64url, validId } from "./util";

export type PushKind = "msg" | "call" | "missed" | "party" | "friend" | "plan" | "test";
/** what a person can switch off; a missed call belongs to calls */
const SWITCHES = ["msg", "call", "party", "friend", "plan"];
const PER_USER = 5;
// one wake-up per kind and person in this time, so a burst is not ten alarms. A ringing call is repeated by
// the caller every few seconds and is let through about four times, like a phone that keeps ringing.
const QUIET: Record<string, number> = { msg: 10_000, call: 9_000, missed: 5_000 };
const QUIET_MS = 30_000;
// the server fetches this address, so only the browsers' own push services are accepted
const HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

const vapid = (env: Env): (JsonWebKey & { x: string; y: string; d: string }) | null => {
  try {
    const k = JSON.parse(env.VAPID_PRIVATE_JWK ?? "");
    return k.x && k.y && k.d ? k : null;
  } catch { return null; }
};

export function publicKey(env: Env): string | null {
  const k = vapid(env);
  if (!k) return null;
  const raw = new Uint8Array(65);
  raw[0] = 4;
  raw.set(unb64url(k.x), 1);
  raw.set(unb64url(k.y), 33);
  return b64url(raw);
}

function endpointOf(v: unknown): string {
  try {
    const u = new URL(String(v));
    if (typeof v === "string" && v.length <= 600 && u.protocol === "https:" && !u.port && HOSTS.some((h) => h.test(u.hostname))) return v;
  } catch { /* not an address */ }
  throw new HttpError(400, "bad_endpoint");
}

export async function subscribe(req: Request, env: Env, s: Session): Promise<Response> {
  const endpoint = endpointOf((await readJson(req)).endpoint);
  await env.DB.prepare("INSERT INTO push_subs (endpoint, user_id, device_id, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(endpoint) DO UPDATE SET user_id = ?2, device_id = ?3")
    .bind(endpoint, s.userId, s.deviceId, now()).run();
  await env.DB.prepare("DELETE FROM push_subs WHERE user_id = ?1 AND endpoint NOT IN (SELECT endpoint FROM push_subs WHERE user_id = ?1 ORDER BY created_at DESC LIMIT ?2)")
    .bind(s.userId, PER_USER).run();
  return json({ ok: true });
}

export async function unsubscribe(req: Request, env: Env, s: Session): Promise<Response> {
  const body = await readJson(req);
  await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?").bind(String(body.endpoint ?? ""), s.userId).run();
  return json({ ok: true });
}

async function prefsOf(env: Env, deviceId: string): Promise<{ off: string[]; names: boolean }> {
  const p = await env.DB.prepare("SELECT off, names FROM push_prefs WHERE device_id = ?").bind(deviceId).first<{ off: string; names: number }>();
  return { off: (p?.off ?? "").split(",").filter(Boolean), names: p ? !!p.names : true };
}

export async function getPrefs(env: Env, s: Session): Promise<Response> {
  return json(await prefsOf(env, s.deviceId));
}

export async function setPrefs(req: Request, env: Env, s: Session): Promise<Response> {
  const body = await readJson(req);
  if (!Array.isArray(body.off) || typeof body.names !== "boolean") throw new HttpError(400, "bad_prefs");
  const off = SWITCHES.filter((k) => (body.off as unknown[]).includes(k)).join(",");
  await env.DB.prepare("INSERT INTO push_prefs (device_id, user_id, off, names) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(device_id) DO UPDATE SET user_id = ?2, off = ?3, names = ?4")
    .bind(s.deviceId, s.userId, off, body.names ? 1 : 0).run();
  return json({ ok: true });
}

/** This device has read a chat up to now: it no longer counts towards the number on the icon. */
export async function seen(req: Request, env: Env, s: Session): Promise<Response> {
  const conv = validId((await readJson(req)).conv, "bad_conv");
  await env.DB.prepare("INSERT INTO push_seen (device_id, user_id, conv, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(device_id, conv) DO UPDATE SET user_id = ?2, at = ?4")
    .bind(s.deviceId, s.userId, conv, now()).run();
  return json({ ok: true });
}

export async function lastKind(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare("SELECT kind, peer FROM push_subs WHERE user_id = ? AND device_id = ? ORDER BY last_at DESC LIMIT 1")
    .bind(s.userId, s.deviceId).first<{ kind: string; peer: string }>();
  const kind = r?.kind ?? "", peer = r?.peer ?? "";
  // unread = what arrived for this device since it last read that chat; before it ever said so, since it
  // subscribed (the server keeps a month of history, which is not "unread")
  const waiting = (await env.DB.prepare(
    `SELECT m.conv_user AS conv, COUNT(DISTINCT m.msg_id) AS n, MAX(m.created_at) AS t FROM messages m
     WHERE m.recipient_device = ?1 AND m.sender_user <> ?2
       AND m.created_at > COALESCE((SELECT at FROM push_seen p WHERE p.device_id = ?1 AND p.conv = m.conv_user),
                                   (SELECT MIN(created_at) FROM push_subs q WHERE q.device_id = ?1), 0)
       AND NOT EXISTS (SELECT 1 FROM mutes u WHERE u.user_id = ?2 AND u.conv = m.conv_user AND (u.until_at = 0 OR u.until_at > ?3))
     GROUP BY m.conv_user ORDER BY t DESC LIMIT 50`,
  ).bind(s.deviceId, s.userId, now()).all<{ conv: string; n: number }>()).results;
  const conv = kind === "msg" ? (waiting.find((w) => w.conv === peer)?.conv ?? waiting[0]?.conv ?? "") : "";
  let name = "";
  const who = kind === "msg" ? conv : peer;
  if (who && (await prefsOf(env, s.deviceId)).names) {
    const n = await env.DB.prepare(
      `SELECT display_name AS name FROM users WHERE id = ?1
       UNION ALL SELECT g.name FROM chat_groups g JOIN group_members gm ON gm.group_id = g.id WHERE g.id = ?1 AND gm.user_id = ?2`,
    ).bind(who, s.userId).first<{ name: string }>();
    name = n?.name ?? "";
  }
  return json({ kind, conv, who, name, count: waiting.find((w) => w.conv === conv)?.n ?? 0, unread: waiting.reduce((a, w) => a + w.n, 0) });
}

/** "Send me a test notification": only to the browser that asks. */
export async function test(env: Env, s: Session, http: typeof fetch = (i, o) => fetch(i, o)): Promise<Response> {
  memLimit("pushtest:" + s.userId, 3, 60_000);
  const key = vapid(env);
  const due = key ? await env.DB.prepare("UPDATE push_subs SET kind = 'test', peer = '', last_at = ?1 WHERE user_id = ?2 AND device_id = ?3 RETURNING endpoint")
    .bind(now(), s.userId, s.deviceId).all<{ endpoint: string }>() : { results: [] };
  if (!key || !due.results.length) throw new HttpError(409, "not_subscribed");
  let taken = false;
  for (const { endpoint } of due.results) if (await deliver(env, endpoint, "test", key, http)) taken = true;
  // the push service refused it: say so, instead of "test sent" and silence
  if (!taken) throw new HttpError(502, "push_refused");
  return json({ ok: true });
}

async function deliver(env: Env, endpoint: string, kind: PushKind, key: JsonWebKey, http: typeof fetch): Promise<boolean> {
  const headers: Record<string, string> = {
    authorization: await authorization(env, endpoint, key),
    // a ring is worthless a minute later; everything else may wait for the phone to come back online
    ttl: kind === "call" ? "45" : "86400",
    urgency: kind === "call" || kind === "missed" || kind === "msg" ? "high" : "normal",
  };
  // while a phone is offline, "missed call" takes the place of the ring still waiting at the push service
  if (kind === "call" || kind === "missed") headers.topic = "call";
  const r = await http(endpoint, { method: "POST", headers });
  if (r.ok) return true;
  const reason = String(((await r.json().catch(() => ({}))) as { reason?: unknown }).reason ?? "").slice(0, 60);
  // gone, or made for another key of ours: the browser has to subscribe afresh
  if (r.status === 404 || r.status === 410 || reason === "VapidPkHashMismatch") await env.DB.prepare("DELETE FROM push_subs WHERE endpoint = ?").bind(endpoint).run();
  else console.error("push refused", r.status, reason);
  return false;
}

// Apple asks not to make a new token more than once an hour
const tokens = new Map<string, { header: string; until: number }>();

async function authorization(env: Env, endpoint: string, key: JsonWebKey): Promise<string> {
  const aud = new URL(endpoint).origin;
  const site = env.ORIGINS.split(",")[0].trim().replace(/^http:/, "https:");
  const cacheKey = [aud, site, key.d].join(" ");
  const have = tokens.get(cacheKey);
  if (have && have.until > now()) return have.header;
  const enc = (o: unknown) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const body = enc({ typ: "JWT", alg: "ES256" }) + "." + enc({ aud, exp: Math.floor(now() / 1000) + 12 * 3600, sub: site });
  const signer = await crypto.subtle.importKey("jwk", { ...key, key_ops: ["sign"] }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, signer, new TextEncoder().encode(body));
  const header = `vapid t=${body}.${b64url(new Uint8Array(sig))}, k=${publicKey(env)}`;
  if (tokens.size > 50) tokens.clear();
  tokens.set(cacheKey, { header, until: now() + 3600_000 });
  return header;
}

/** Wakes this person's subscribed browsers. Never throws: a push problem must not fail the action itself.
 *  `peer` is who (or which group) caused it. */
export async function wake(env: Env, userId: string, kind: PushKind, http: typeof fetch = (i, o) => fetch(i, o), peer = ""): Promise<void> {
  const key = vapid(env);
  if (!key) return;
  try {
    const t = now();
    // only browsers that are still signed in, on an approved device, of a person who is not blocked, and
    // that did not switch this kind off
    const due = await env.DB.prepare(
      `UPDATE push_subs SET kind = ?1, peer = ?5, last_at = ?2 WHERE user_id = ?3 AND (kind <> ?1 OR peer <> ?5 OR last_at < ?4)
         AND EXISTS (SELECT 1 FROM sessions x JOIN devices d ON d.id = x.device_id JOIN users u ON u.id = x.user_id
                     WHERE x.device_id = push_subs.device_id AND x.user_id = ?3 AND x.expires_at > ?2 AND d.revoked = 0 AND d.approved = 1 AND u.blocked = 0)
         AND NOT EXISTS (SELECT 1 FROM push_prefs f WHERE f.device_id = push_subs.device_id AND instr(',' || f.off || ',', ',' || ?6 || ',') > 0)
       RETURNING endpoint`,
    ).bind(kind, t, userId, t - (QUIET[kind] ?? QUIET_MS), peer, kind === "missed" ? "call" : kind).all<{ endpoint: string }>();
    for (const { endpoint } of due.results) await deliver(env, endpoint, kind, key, http).catch((e) => console.error("push", e instanceof Error ? e.message : "failed"));
  } catch (e) {
    console.error("push", e instanceof Error ? e.message : "failed");
  }
}
