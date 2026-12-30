import { Env, HttpError, Session } from "./env";
import { childCount, isParent, MAX_CHILDREN, MAX_PARENTS, PARENTS_SQL, remove } from "./coparents";
import { MAX_DEVICES } from "./devices";
import { cleanText, clientIp, dayKey, json, memLimit, now, randomId, rateLimit, readJson, sha256Hex, validB64, validId, validPub, dayQuota } from "./util";

const HEX64 = /^[0-9a-f]{64}$/;
const CODE = /^[A-Z2-9]{8}$/;
const OFFER_TTL = 10 * 60 * 1000;
/** a sealed copy for every approved device of every parent */
const MAX_COPIES = MAX_PARENTS * MAX_DEVICES;
/** the devices of every parent of child ?1 */
const DEVICES_SQL = `SELECT id, pub, user_id FROM devices WHERE user_id IN (${PARENTS_SQL}) AND revoked = 0 AND approved = 1 ORDER BY created_at`;

function hex64(v: unknown, code: string): string {
  if (typeof v !== "string" || !HEX64.test(v)) throw new HttpError(400, code);
  return v;
}

// ---- called by the Obsydyn app (no cookie; bearer token created by the app) -------------

export async function appOffer(req: Request, env: Env): Promise<Response> {
  await rateLimit(env.DB, "offer:" + clientIp(req), 30, 3600_000);
  const body = await readJson(req, 4096);
  const codeHash = hex64(body.codeHash, "bad_code");
  const tokenHash = hex64(body.tokenHash, "bad_token");
  const appPub = validPub(body.appPub);
  await env.DB.prepare("INSERT OR REPLACE INTO link_offers (code_hash, app_pub, token_hash, expires_at, child_id) VALUES (?, ?, ?, ?, NULL)")
    .bind(codeHash, appPub, tokenHash, now() + OFFER_TTL).run();
  return json({ ok: true, expiresInSec: OFFER_TTL / 1000 });
}

export async function appLinkStatus(env: Env, url: URL): Promise<Response> {
  const codeHash = hex64(url.searchParams.get("codeHash"), "bad_code");
  const o = await env.DB.prepare("SELECT child_id, expires_at FROM link_offers WHERE code_hash = ?").bind(codeHash)
    .first<{ child_id: string | null; expires_at: number }>();
  if (!o) return json({ state: "unknown" });
  if (!o.child_id && o.expires_at < now()) return json({ state: "expired" });
  return json({ state: o.child_id ? "linked" : "waiting" });
}

async function authApp(req: Request, env: Env): Promise<{ id: string; parent: string }> {
  const m = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(req.headers.get("authorization") ?? "");
  if (!m) throw new HttpError(401, "unauthorized");
  const c = await env.DB.prepare("SELECT id, parent_user FROM children WHERE token_hash = ?").bind(await sha256Hex(m[1]))
    .first<{ id: string; parent_user: string }>();
  if (!c) throw new HttpError(401, "unauthorized");
  return { id: c.id, parent: c.parent_user };
}

export async function appKeys(req: Request, env: Env): Promise<Response> {
  const c = await authApp(req, env);
  const d = await env.DB.prepare(DEVICES_SQL).bind(c.id).all<{ id: string; pub: string; user_id: string }>();
  const version = await sha256Hex(d.results.map((x) => x.id).join(","));
  // "parentDevices" holds the devices of all parents, in the shape older apps know
  return json({ parentDevices: d.results.map((x) => ({ id: x.id, pub: x.pub })), version: version.slice(0, 16) });
}

const KINDS = ["day", "wrapped", "store"] as const;

export async function appReport(req: Request, env: Env): Promise<Response> {
  const c = await authApp(req, env);
  memLimit("rep:" + c.id, 60, 3600_000);
  const body = await readJson(req, 1600 * 1024);
  const kind = body.kind as (typeof KINDS)[number];
  if (!KINDS.includes(kind)) throw new HttpError(400, "bad_kind");
  const key = kind === "day" ? dayKey(body.key) : validB64(body.key, 1, 32, "bad_key");
  if (!Array.isArray(body.copies) || body.copies.length < 1 || body.copies.length > MAX_COPIES) throw new HttpError(400, "bad_copies");
  // a day that has not come would never be cleaned up, and one child's app keeps only so many reports
  if (kind === "day" && key > new Date(now() + 2 * 86400_000).toISOString().slice(0, 10)) throw new HttpError(400, "bad_key");
  const kept = await env.DB.prepare("SELECT COUNT(DISTINCT kind || key) AS n, MAX(kind = ?2 AND key = ?3) AS here FROM reports WHERE child_id = ?1").bind(c.id, kind, key).first<{ n: number; here: number | null }>();
  if (kept && !kept.here && kept.n >= 200) throw new HttpError(429, "daily_limit");
  const cur = await env.DB.prepare(DEVICES_SQL).bind(c.id).all<{ id: string; user_id: string }>();
  const want = new Map(cur.results.map((r) => [r.id, r.user_id]));
  const copies = (body.copies as any[]).map((x) => ({ device: validId(x?.device, "bad_device"), blob: validB64(x?.blob, 60, 96 * 1024, "bad_blob") }));
  if (copies.length !== want.size || new Set(copies.map((x) => x.device)).size !== want.size || copies.some((x) => !want.has(x.device))) throw new HttpError(409, "devices_changed");
  // each parent's copies count against that parent's own day
  for (const parent of new Set(want.values())) await dayQuota(env.DB, parent, copies.filter((x) => want.get(x.device) === parent).map((x) => x.blob));
  const t = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM reports WHERE child_id = ? AND kind = ? AND key = ?").bind(c.id, kind, key),
    ...copies.map((x) => env.DB.prepare("INSERT INTO reports (child_id, kind, key, recipient_device, blob, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(c.id, kind, key, x.device, x.blob, t)),
    env.DB.prepare("UPDATE children SET last_upload = ? WHERE id = ?").bind(t, c.id),
  ]);
  return json({ ok: true });
}

// ---- called by the parent in the browser -------------------------------------------------

export async function parentLink(req: Request, env: Env, s: Session): Promise<Response> {
  await rateLimit(env.DB, "plink:" + s.userId, 10, 3600_000);
  const body = await readJson(req, 2048);
  const code = String(body.code ?? "").toUpperCase().replace(/[^A-Z2-9]/g, "");
  if (!CODE.test(code)) throw new HttpError(400, "bad_code");
  const nickname = cleanText(body.nickname, 30, "bad_nickname");
  if ((await childCount(env, s.userId)) >= MAX_CHILDREN) throw new HttpError(409, "child_limit");
  const ch = await sha256Hex(code);
  const o = await env.DB.prepare("SELECT app_pub, token_hash, expires_at, child_id FROM link_offers WHERE code_hash = ?").bind(ch)
    .first<{ app_pub: string; token_hash: string; expires_at: number; child_id: string | null }>();
  if (!o || o.child_id || o.expires_at < now()) throw new HttpError(404, "code_invalid");
  const id = randomId(12);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO children (id, parent_user, nickname, app_pub, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, s.userId, nickname, o.app_pub, o.token_hash, now()),
    env.DB.prepare("UPDATE link_offers SET child_id = ? WHERE code_hash = ?").bind(id, ch),
  ]);
  return json({ id, nickname, appPub: o.app_pub });
}

/** For the parent who linked the child this unlinks it for everybody; for another parent it only means leaving. */
export async function deleteChild(env: Env, s: Session, id: string): Promise<Response> {
  validId(id);
  const gone = await env.DB.prepare("DELETE FROM children WHERE id = ? AND parent_user = ?").bind(id, s.userId).run();
  if (!gone.meta.changes && await isParent(env, id, s.userId)) return remove(env, s, id, s.userId);
  return json({ ok: true });
}

export async function parentReports(env: Env, s: Session, url: URL): Promise<Response> {
  const child = validId(url.searchParams.get("child"), "bad_child");
  if (!(await isParent(env, child, s.userId))) throw new HttpError(404, "no_child");
  const kind = url.searchParams.get("kind");
  const from = url.searchParams.get("from") ?? "";
  if (!/^[0-9-]{0,10}$/.test(from)) throw new HttpError(400, "bad_from");
  const q = "SELECT kind, key, blob, updated_at FROM reports WHERE child_id = ? AND recipient_device = ? AND key >= ?" + (kind ? " AND kind = ?" : "") + " ORDER BY key DESC LIMIT 400";
  const args: unknown[] = [child, s.deviceId, from];
  if (kind) { if (!KINDS.includes(kind as any)) throw new HttpError(400, "bad_kind"); args.push(kind); }
  const r = await env.DB.prepare(q).bind(...args).all();
  return json({ reports: r.results.map((x: any) => ({ kind: x.kind, key: x.key, blob: x.blob, at: x.updated_at })) });
}
