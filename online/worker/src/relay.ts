// The only thing here that could ever cost money is the call relay (Cloudflare TURN): the first 1,000 GB a month
// are free, then every GB is billed, and there is no spending cap on Cloudflare's side. So this is our own cap.
// Every credential is charged in advance with a worst case (lifetime x bit rate) and lives one hour; Cloudflare
// bills nothing after it has expired. A client's measured bytes can only lower its own charge, and never below
// a floor, so that a client that reports nothing gains little. If anything here fails, there is no relay.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, randomId, readJson, utcDay } from "./util";

export const GB = 1e9;
/** how long a credential works */
export const LEASE_S = 3600;
/** assumed worst rate per connection: camera and shared screen at their relayed limits, with room to spare */
export const RATE_BIT = 3_000_000;
/** A report cannot lower the charge below this rate over the credential's whole lifetime, however early it comes:
 *  so a lying client gains at most a factor of three, whether or not a revoked credential stops at once. */
export const FLOOR_BIT = 1_000_000;
export const RESERVE = (RATE_BIT / 8) * LEASE_S;
const CALL_WINDOW = 12 * 3600_000;
const REQUEST_SAMPLE = 20;

const gb = (v: string | undefined, fallback: number, max: number) => {
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  // something unreadable switches the relay off rather than guessing
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
};
export function limits(env: Env) {
  const month = gb(env.RELAY_GB_LIMIT, 200, 900);
  return {
    month: month * GB,
    day: gb(env.RELAY_DAY_GB, month / 5, month) * GB,
    person: gb(env.RELAY_PERSON_DAY_GB, 10, 900) * GB,
  };
}
const utc = (t: number) => new Date(t);
export const monthStart = (t: number) => Date.UTC(utc(t).getUTCFullYear(), utc(t).getUTCMonth(), 1);
export const dayStart = (t: number) => Date.UTC(utc(t).getUTCFullYear(), utc(t).getUTCMonth(), utc(t).getUTCDate());

/** hands out one credential at Cloudflare; null if that did not work */
export type Mint = (env: Env, ttl: number) => Promise<{ iceServers: unknown; username: string } | null>;

const STUN = [{ urls: ["stun:stun.cloudflare.com:3478"] }];
const none = (reason: string) => json({ iceServers: STUN, turn: false, reason });
export const configured = (env: Env) => !!(env.TURN_KEY_ID && env.TURN_API_TOKEN);

/** The sum and the insert are one statement, so requests side by side cannot both take the last room. */
export async function reserve(env: Env, userId: string, t = now()): Promise<string | null> {
  const l = limits(env);
  if (!l.month) return null;
  const id = randomId(12);
  // a lease counts in every month and day it was still alive in: the one at the border counts twice, never zero times
  const r = await env.DB.prepare(
    `INSERT INTO relay_leases (id, user_id, created_at, expires_at, charged)
     SELECT ?1, ?2, ?3, ?4, ?5 WHERE
       (SELECT COALESCE(SUM(charged), 0) FROM relay_leases WHERE expires_at > ?6) + ?5 <= ?7
       AND (SELECT COALESCE(SUM(charged), 0) FROM relay_leases WHERE expires_at > ?8) + ?5 <= ?9
       AND (SELECT COALESCE(SUM(charged), 0) FROM relay_leases WHERE user_id = ?2 AND expires_at > ?8) + ?5 <= ?10`,
  ).bind(id, userId, t, t + LEASE_S * 1000, RESERVE, monthStart(t), l.month, dayStart(t), l.day, l.person).run();
  return r.meta?.changes === 1 ? id : null;
}

async function inCall(env: Env, s: Session): Promise<boolean> {
  const t = now();
  const call = await env.DB.prepare("SELECT 1 AS ok FROM relay_calls WHERE (a = ?1 OR b = ?1) AND until_at > ?2 LIMIT 1").bind(s.userId, t).first();
  if (call) return true;
  return !!(await env.DB.prepare(
    "SELECT 1 AS ok FROM party_members m JOIN parties p ON p.id = m.party_id WHERE m.user_id = ? AND m.device_id = ? AND p.created_at > ? LIMIT 1",
  ).bind(s.userId, s.deviceId, t - CALL_WINDOW).first());
}

/** a ringing call: both ends may need the relay from now on. Never stops the call itself. */
export async function noteCall(env: Env, from: string, to: string, ring: string | undefined): Promise<void> {
  if (ring !== "start") return;
  try {
    await env.DB.prepare("INSERT INTO relay_calls (a, b, until_at) VALUES (?, ?, ?) ON CONFLICT(a, b) DO UPDATE SET until_at = excluded.until_at")
      .bind(from, to, now() + CALL_WINDOW).run();
  } catch (e) { console.error("relay call", e instanceof Error ? e.message : String(e)); }
}

/** Without ?relay=1 only the free STUN address: a relay is asked for when the direct way does not work. */
export async function ice(env: Env, s: Session, url: URL, mint: Mint): Promise<Response> {
  const l = limits(env);
  if (!configured(env)) return none("unavailable");
  if (!l.month) return none("off");
  if (url.searchParams.get("relay") !== "1") return json({ iceServers: STUN, turn: true, reason: "direct" });
  memLimit("ice:" + s.userId, 60, 3600_000);
  let id: string | null;
  try {
    if (!(await inCall(env, s))) return none("not_in_call");
    id = await reserve(env, s.userId);
  } catch (e) {
    console.error("relay count", e instanceof Error ? e.message : String(e));
    return none("counter");
  }
  if (!id) return none("limit");
  const got = await mint(env, LEASE_S);
  if (!got) {
    await env.DB.prepare("DELETE FROM relay_leases WHERE id = ?").bind(id).run().catch(() => {}); // nothing handed out
    return none("unavailable");
  }
  // without the name the credential cannot be revoked, and then its charge simply stays
  await env.DB.prepare("UPDATE relay_leases SET turn_user = ? WHERE id = ?").bind(got.username, id).run().catch(() => {});
  return json({ iceServers: got.iceServers, turn: true, lease: id, ttl: LEASE_S });
}

async function revoke(env: Env, turnUser: string): Promise<boolean> {
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/${encodeURIComponent(turnUser)}/revoke`, {
      method: "POST", headers: { authorization: `Bearer ${env.TURN_API_TOKEN}` },
    });
    return r.ok;
  } catch { return false; }
}

export function chargeAfter(charged: number, bytes: number): number {
  const actual = Math.max(Math.ceil(bytes * 1.2), (FLOOR_BIT / 8) * LEASE_S);
  return Math.max(0, Math.min(charged, actual));
}

/** The call is over: the credential is revoked and, only then, the charge lowered to what was measured. */
export async function used(req: Request, env: Env, s: Session): Promise<Response> {
  memLimit("iceused:" + s.userId, 120, 3600_000);
  const body = await readJson(req, 4096);
  const list = Array.isArray(body.leases) ? body.leases.slice(0, 8) : [];
  for (const x of list as { id?: unknown; bytes?: unknown }[]) {
    if (typeof x?.id !== "string" || typeof x.bytes !== "number" || !Number.isFinite(x.bytes) || x.bytes < 0) continue;
    const row = await env.DB.prepare("SELECT turn_user, expires_at, charged FROM relay_leases WHERE id = ? AND user_id = ? AND reported = 0")
      .bind(x.id, s.userId).first<{ turn_user: string; expires_at: number; charged: number }>();
    if (!row || !row.turn_user) continue;
    if (row.expires_at > now() && !(await revoke(env, row.turn_user))) continue;
    const next = chargeAfter(row.charged, x.bytes);
    await env.DB.prepare("UPDATE relay_leases SET charged = MIN(charged, ?), reported = 1 WHERE id = ? AND user_id = ? AND reported = 0")
      .bind(next, x.id, s.userId).run();
  }
  return json({ ok: true });
}

export async function purge(env: Env): Promise<void> {
  const t = now();
  await env.DB.prepare("DELETE FROM relay_leases WHERE expires_at < ?").bind(monthStart(t) - 31 * 86400_000).run();
  await env.DB.prepare("DELETE FROM relay_calls WHERE until_at < ?").bind(t).run();
  await env.DB.prepare("DELETE FROM usage_days WHERE day < ?").bind(utc(t - 62 * 86400_000).toISOString().slice(0, 10)).run();
}

/** Counting every request would cost a write each, so one in twenty counts for twenty. */
export async function countRequest(env: Env, roll = Math.random()): Promise<void> {
  if (roll >= 1 / REQUEST_SAMPLE) return;
  try {
    await env.DB.prepare("INSERT INTO usage_days (day, requests) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET requests = requests + excluded.requests")
      .bind(utc(now()).toISOString().slice(0, 10), REQUEST_SAMPLE).run();
  } catch { /* an estimate may miss */ }
}

/** the owner's card "costs and limits" */
export async function costs(env: Env, s: Session): Promise<Response> {
  if (!s.isAdmin) throw new HttpError(403, "forbidden");
  const t = now();
  const sum = async (since: number) =>
    (await env.DB.prepare("SELECT COALESCE(SUM(charged), 0) AS n FROM relay_leases WHERE expires_at > ?").bind(since).first<{ n: number }>())?.n ?? 0;
  const day = await env.DB.prepare("SELECT requests FROM usage_days WHERE day = ?").bind(utc(t).toISOString().slice(0, 10)).first<{ requests: number }>();
  // messages and reports written today; a row with its index entries costs about three writes
  const rows = (await env.DB.prepare("SELECT n FROM rate WHERE k = ?").bind(`rows:${utcDay()}`).first<{ n: number }>())?.n ?? 0;
  const dbBytes = Number((await env.DB.prepare("SELECT 1").all()).meta?.size_after ?? 0);
  const writesToday = rows * 3;
  return json({
    relay: { configured: configured(env), limitGb: limits(env).month / GB, usedGb: (await sum(monthStart(t))) / GB, todayGb: (await sum(dayStart(t))) / GB },
    requestsToday: day?.requests ?? 0,
    requestsFree: 100_000,
    writesToday, writesFree: 100_000, dbBytes, dbFree: 500 * 1024 * 1024,
    warn: writesToday > 70_000 || dbBytes > 350 * 1024 * 1024 || (day?.requests ?? 0) > 70_000,
  });
}
