// Parents lock and unlock an account from the Obsydyn app on the PC. An account stays a normal account: there is
// no child account type. Management is tied to a secret only the parent's app keeps (the server stores its hash),
// so nothing the account itself can do (another sign-in, a second device, the app token) opens it again.
// Every time is the server's time.
import { Env, HttpError, Session } from "./env";
import { cleanText, clientIp, json, memLimit, now, randomId, rateLimit, readJson, sha256Hex, validId } from "./util";

const OFFER_TTL = 10 * 60_000;
/** after a lock began, the page may still send the signals that end a running call */
export const GRACE_MS = 60_000;
const HEX64 = /^[0-9a-f]{64}$/;
const SECRET = /^[A-Za-z0-9_-]{40,64}$/;

export interface Schedule { tz: string; wake: number; bed: (number | null)[] }
interface Row {
  user_id: string; secret_hash: string; pc: string; created_at: number; locked: number; locked_at: number; until_at: number;
  calls: number; friends: number; groups: number; schedule: string;
}
export interface Lock {
  managed: boolean;
  locked: boolean;
  /** when it opens by itself, 0 = only when a parent opens it */
  opensAt: number;
  since: number;
  by: "" | "parents" | "bedtime";
  calls: boolean; friends: boolean; groups: boolean;
}
const FREE: Lock = { managed: false, locked: false, opensAt: 0, since: 0, by: "", calls: false, friends: false, groups: false };

// ---- time -------------------------------------------------------------------------

export function validTz(tz: unknown): string {
  if (typeof tz !== "string" || tz.length > 60) throw new HttpError(400, "bad_tz");
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); } catch { throw new HttpError(400, "bad_tz"); }
  return tz;
}

/** weekday (0 = Monday) and minute of the day in a time zone */
export function localTime(tz: string, at: number): { weekday: number; minutes: number } {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at));
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return { weekday: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")), minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")) };
}

/** the next moment the clock in `tz` shows `minutes` (today or tomorrow), also across a change of summer time */
export function nextAt(tz: string, from: number, minutes: number): number {
  const start = Math.floor(from / 60_000) * 60_000;
  let t = start + (((minutes - localTime(tz, start).minutes + 1439) % 1440) + 1) * 60_000;
  let off = minutes - localTime(tz, t).minutes;
  if (off > 720) off -= 1440;
  if (off < -720) off += 1440;
  t += off * 60_000;
  return t;
}

/** The night running right now, if any. A night belongs to the weekday it starts on (as in the app). */
export function night(s: Schedule, at: number): { since: number; until: number } | null {
  const t = localTime(s.tz, at);
  const minute = Math.floor(at / 60_000) * 60_000;
  // the night that began today, then the one that began yesterday
  for (const back of [0, 1]) {
    const bed = s.bed[(t.weekday + 7 - back) % 7];
    if (bed === null || bed === undefined || bed === s.wake) continue;
    // minutes since the bedtime; a bedtime before the wake-up time (00:30) is already on the next morning
    const passed = t.minutes - bed + back * 1440 - (bed < s.wake ? 1440 : 0);
    const length = (s.wake - bed + 1440) % 1440;
    if (passed >= 0 && passed < length) return { since: minute - passed * 60_000, until: nextAt(s.tz, at, s.wake) };
  }
  return null;
}

export function parseSchedule(v: unknown): Schedule | null {
  if (v === null || v === undefined || v === "") return null;
  const o = v as Record<string, unknown>;
  const minute = (x: unknown) => Number.isInteger(x) && (x as number) >= 0 && (x as number) < 1440;
  if (!minute(o.wake) || !Array.isArray(o.bed) || o.bed.length !== 7 || !o.bed.every((b) => b === null || minute(b))) throw new HttpError(400, "bad_schedule");
  return { tz: validTz(o.tz), wake: o.wake as number, bed: o.bed as (number | null)[] };
}

export function lockOf(r: Row, at = now()): Lock {
  const manual = !!r.locked && (r.until_at === 0 || r.until_at > at);
  let n: { since: number; until: number } | null = null;
  if (r.schedule) try { n = night(JSON.parse(r.schedule) as Schedule, at); } catch { n = null; }
  const opensAt = manual && r.until_at === 0 ? 0 : Math.max(manual ? r.until_at : 0, n?.until ?? 0);
  return {
    managed: true, locked: manual || !!n, opensAt, since: manual ? r.locked_at : n?.since ?? 0,
    by: manual ? "parents" : n ? "bedtime" : "", calls: !!r.calls, friends: !!r.friends, groups: !!r.groups,
  };
}

/** The lock of an account. The owner of the server is never managed. */
export async function lockState(env: Env, userId: string): Promise<Lock> {
  const r = await env.DB.prepare("SELECT m.* FROM managed m JOIN users u ON u.id = m.user_id WHERE m.user_id = ? AND u.is_admin = 0").bind(userId).first<Row>();
  return r ? lockOf(r) : FREE;
}

// ---- what a locked account may still do ----------------------------------------------

/** Signing in and out, its own devices, notifications, blocking, reporting and the help pages stay. Everything else,
 *  including anything added later, is closed. */
export function openWhenLocked(method: string, path: string): boolean {
  if (path === "/api/me") return method === "GET";
  if (path === "/api/ws") return true;
  if (/^\/api\/(manage|report|blocks|devices|backup|passkeys|identities|push|info)(\/|$)/.test(path)) return true;
  return method === "POST" && /^\/api\/party\/[A-Za-z0-9_-]+\/leave$/.test(path);
}

/** Throws when this request is closed for this account right now. */
export async function gate(env: Env, s: Session, req: Request, path: string, url: URL): Promise<void> {
  const l = await lockState(env, s.userId);
  if (!l.managed) return;
  const m = req.method;
  if (m === "DELETE" && path === "/api/me") throw new HttpError(403, "managed");
  if (l.locked && !openWhenLocked(m, path)) {
    // the few seconds in which a running call is hung up
    const ending = path === "/api/signal" && now() - l.since < GRACE_MS && (await req.clone().json().catch(() => null) as any)?.ring !== "start";
    if (!ending) throw new HttpError(403, "locked");
  }
  if (l.calls && m === "POST" && (path === "/api/signal" || /^\/api\/party(\/[A-Za-z0-9_-]+\/(join|invite|signal))?$/.test(path))) {
    const ending = path === "/api/signal" && (await req.clone().json().catch(() => null) as any)?.ring !== "start" && l.locked;
    if (!ending) throw new HttpError(403, "calls_locked");
  }
  if (l.friends && m === "POST" && path === "/api/friends/request") throw new HttpError(403, "friends_locked");
  if (l.friends && m === "POST" && path === "/api/friends/respond" && (await req.clone().json().catch(() => null) as any)?.accept === true) {
    throw new HttpError(403, "friends_locked");
  }
  if (l.groups) {
    if (m === "POST" && /^\/api\/groups(\/[A-Za-z0-9_-]+\/messages)?$/.test(path)) throw new HttpError(403, "groups_locked");
    if (m === "GET" && path === "/api/messages") {
      const g = await env.DB.prepare("SELECT 1 AS x FROM chat_groups WHERE id = ?").bind(url.searchParams.get("conv") ?? "").first();
      if (g) throw new HttpError(403, "groups_locked");
    }
  }
}

/** True when this must not reach the person now. A message stays stored and is read after unlocking; a call
 *  just rings out unanswered. */
export async function holdsBack(env: Env, user: string, msg: unknown): Promise<boolean> {
  const m = msg as { type?: string; from?: string; conv?: string; invite?: string };
  const incoming = !!m.from && m.from !== user;
  const call = m.type === "signal" || m.type === "party-signal" || (m.type === "party" && !!m.invite);
  if (!(call || (incoming && (m.type === "msg" || m.type === "typing")))) return false;
  const l = await lockState(env, user);
  if (!l.managed) return false;
  if (l.locked) return !(m.type === "signal" && now() - l.since < GRACE_MS);
  if (call) return l.calls;
  return m.type === "msg" && l.groups && m.conv !== m.from;
}

/** of these people, the ones that cannot be added to a party or group right now */
export async function unreachable(env: Env, ids: string[], what: "calls" | "groups"): Promise<Set<string>> {
  const out = new Set<string>();
  for (const id of ids) {
    const l = await lockState(env, id);
    if (what === "calls" ? l.locked || l.calls : l.groups) out.add(id);
  }
  return out;
}

// ---- the account's own side (website or app session) ---------------------------------

export async function status(env: Env, s: Session): Promise<Response> {
  const l = await lockState(env, s.userId);
  const row = await env.DB.prepare("SELECT u.info_seen, u.is_admin, m.pc, m.created_at FROM users u LEFT JOIN managed m ON m.user_id = u.id WHERE u.id = ?")
    .bind(s.userId).first<{ info_seen: number; is_admin: number; pc: string | null; created_at: number | null }>();
  const offer = await env.DB.prepare("SELECT id, pc, token_hash FROM manage_offers WHERE user_id = ? AND expires_at > ?")
    .bind(s.userId, now()).first<{ id: string; pc: string; token_hash: string }>();
  return json({
    ...l, now: now(), infoSeen: row?.info_seen ?? 0, pc: l.managed ? row?.pc ?? "" : "", managedSince: l.managed ? row?.created_at ?? 0 : 0,
    // "here": asked from this very sign-in, so the yes has to come from another one
    offer: offer && !l.managed ? { id: offer.id, pc: offer.pc, here: offer.token_hash === s.tokenHash } : null,
  });
}

export async function seenInfo(req: Request, env: Env, s: Session): Promise<Response> {
  const v = Number((await readJson(req, 256)).version);
  if (!Number.isInteger(v) || v < 0 || v > 1000) throw new HttpError(400, "bad_version");
  await env.DB.prepare("UPDATE users SET info_seen = ? WHERE id = ?").bind(v, s.userId).run();
  return json({ ok: true });
}

/** The app on the PC (parent PIN already checked there) asks to manage the account signed in on it. */
export async function offer(req: Request, env: Env, s: Session): Promise<Response> {
  await rateLimit(env.DB, "mof:" + s.userId, 10, 3600_000);
  const body = await readJson(req, 1024);
  const hash = String(body.secretHash ?? "");
  if (!HEX64.test(hash)) throw new HttpError(400, "bad_secret");
  const pc = cleanText(body.pc, 60, "bad_label");
  if (s.isAdmin) throw new HttpError(403, "owner_account");
  if ((await lockState(env, s.userId)).managed) throw new HttpError(409, "managed");
  const id = randomId(12);
  await env.DB.prepare("INSERT OR REPLACE INTO manage_offers (user_id, id, secret_hash, pc, token_hash, expires_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(s.userId, id, hash, pc, s.tokenHash, now() + OFFER_TTL).run();
  return json({ id, expiresInSec: OFFER_TTL / 1000 });
}

/** The account says yes or no itself, from another sign-in than the one that asked. */
export async function confirm(req: Request, env: Env, s: Session): Promise<Response> {
  memLimit("mco:" + s.userId, 20, 3600_000);
  const body = await readJson(req, 1024);
  const id = validId(body.id, "bad_offer");
  const o = await env.DB.prepare("SELECT secret_hash, pc, token_hash FROM manage_offers WHERE user_id = ? AND id = ? AND expires_at > ?")
    .bind(s.userId, id, now()).first<{ secret_hash: string; pc: string; token_hash: string }>();
  if (!o) throw new HttpError(404, "no_offer");
  if (body.accept === true) {
    if (s.isAdmin) throw new HttpError(403, "owner_account");
    if (o.token_hash === s.tokenHash) throw new HttpError(403, "same_sign_in");
    // never over an existing one: only the parent's secret or the owner ends management
    await env.DB.prepare("INSERT OR IGNORE INTO managed (user_id, secret_hash, pc, created_at) VALUES (?, ?, ?, ?)").bind(s.userId, o.secret_hash, o.pc, now()).run();
  }
  await env.DB.prepare("DELETE FROM manage_offers WHERE user_id = ?").bind(s.userId).run();
  return json({ ok: true });
}

// ---- the parent's side: the secret in x-manage-secret, no session --------------------

async function bySecret(req: Request, env: Env): Promise<Row> {
  await rateLimit(env.DB, "msec:" + clientIp(req), 600, 3600_000);
  const secret = req.headers.get("x-manage-secret") ?? "";
  const r = SECRET.test(secret)
    ? await env.DB.prepare("SELECT * FROM managed WHERE secret_hash = ?").bind(await sha256Hex(secret)).first<Row>()
    : null;
  if (!r) throw new HttpError(404, "not_managed");
  return r;
}

async function parentView(env: Env, r: Row): Promise<Response> {
  const u = await env.DB.prepare("SELECT username, display_name FROM users WHERE id = ?").bind(r.user_id).first<{ username: string; display_name: string }>();
  const reports = await env.DB.prepare(
    "SELECT p.id, p.reason, p.note, p.messages, p.created_at, t.username, t.display_name FROM person_reports p JOIN users t ON t.id = p.target WHERE p.reporter = ? AND p.to_parent = 1 ORDER BY p.created_at DESC LIMIT 20",
  ).bind(r.user_id).all<any>();
  return json({
    ...lockOf(r), now: now(), username: u?.username ?? "", displayName: u?.display_name ?? "",
    switchedOn: !!r.locked && (r.until_at === 0 || r.until_at > now()), until: r.until_at,
    schedule: r.schedule ? JSON.parse(r.schedule) : null,
    reports: reports.results.map((x) => ({ id: x.id, reason: x.reason, note: x.note, messages: JSON.parse(x.messages), at: x.created_at, username: x.username, displayName: x.display_name })),
  });
}

export async function parentGet(req: Request, env: Env): Promise<Response> {
  return parentView(env, await bySecret(req, env));
}

/** Returns the account's id too, so that the caller can tell its open pages and end what is running. */
export async function parentSet(req: Request, env: Env): Promise<{ res: Response; user: string; lock: Lock }> {
  const r = await bySecret(req, env);
  const body = await readJson(req, 2048);
  const flag = (v: unknown, old: number) => (typeof v === "boolean" ? (v ? 1 : 0) : old);
  const next: Row = { ...r, calls: flag(body.calls, r.calls), friends: flag(body.friends, r.friends), groups: flag(body.groups, r.groups) };
  if (typeof body.locked === "boolean") {
    const t = now();
    next.locked = body.locked ? 1 : 0;
    next.locked_at = body.locked ? (lockOf(r, t).by === "parents" ? r.locked_at : t) : 0;
    next.until_at = 0;
    if (body.locked && body.for === "today") next.until_at = nextAt(validTz(body.tz), t, 0);
    else if (body.locked && body.for === "time") {
      const hm = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(body.time ?? ""));
      if (!hm) throw new HttpError(400, "bad_time");
      next.until_at = nextAt(validTz(body.tz), t, Number(hm[1]) * 60 + Number(hm[2]));
    } else if (body.locked && body.for !== undefined && body.for !== "open") throw new HttpError(400, "bad_time");
  }
  if (body.schedule !== undefined) {
    const s = parseSchedule(body.schedule);
    next.schedule = s ? JSON.stringify(s) : "";
  }
  await env.DB.prepare("UPDATE managed SET locked = ?, locked_at = ?, until_at = ?, calls = ?, friends = ?, groups = ?, schedule = ? WHERE user_id = ?")
    .bind(next.locked, next.locked_at, next.until_at, next.calls, next.friends, next.groups, next.schedule, r.user_id).run();
  return { res: await parentView(env, next), user: r.user_id, lock: lockOf(next) };
}

export async function parentRemove(req: Request, env: Env): Promise<{ res: Response; user: string }> {
  const r = await bySecret(req, env);
  await env.DB.prepare("DELETE FROM managed WHERE user_id = ?").bind(r.user_id).run();
  return { res: json({ ok: true }), user: r.user_id };
}

// ---- the owner: if the PC or the PIN is lost ----------------------------------------

const owner = (s: Session) => { if (!s.isAdmin) throw new HttpError(403, "forbidden"); };

export async function ownerList(env: Env, s: Session): Promise<Response> {
  owner(s);
  const r = await env.DB.prepare("SELECT u.id, u.username, u.display_name, m.pc, m.created_at FROM managed m JOIN users u ON u.id = m.user_id ORDER BY u.username").all<any>();
  return json({ managed: r.results.map((x) => ({ id: x.id, username: x.username, displayName: x.display_name, pc: x.pc, since: x.created_at })) });
}

export async function ownerRemove(env: Env, s: Session, id: string): Promise<Response> {
  owner(s);
  validId(id, "bad_user");
  await env.DB.prepare("DELETE FROM managed WHERE user_id = ?").bind(id).run();
  return json({ ok: true });
}
