import { HttpError } from "./env";

const enc = new TextEncoder();

export const now = () => Date.now();

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array {
  const p = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(p);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function randomId(bytes = 16): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string compare for secrets. */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });
}

export async function readJson(req: Request, maxBytes = 64 * 1024): Promise<Record<string, unknown>> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > maxBytes) throw new HttpError(413, "too_large");
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "too_large");
  try {
    const v = JSON.parse(text || "{}");
    if (v === null || typeof v !== "object" || Array.isArray(v)) throw new Error("not object");
    return v as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "bad_json");
  }
}

const USERNAME = /^[a-z0-9_]{3,24}$/;
export function validUsername(v: unknown): string {
  if (typeof v !== "string") throw new HttpError(400, "bad_username");
  const u = v.trim().toLowerCase();
  if (!USERNAME.test(u)) throw new HttpError(400, "bad_username");
  return u;
}

export function cleanText(v: unknown, max: number, code = "bad_text"): string {
  if (typeof v !== "string") throw new HttpError(400, code);
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (t.length < 1 || t.length > max) throw new HttpError(400, code);
  return t;
}

const B64 = /^[A-Za-z0-9_-]+$/;
export function validB64(v: unknown, minLen: number, maxLen: number, code = "bad_b64"): string {
  if (typeof v !== "string" || v.length < minLen || v.length > maxLen || !B64.test(v)) throw new HttpError(400, code);
  return v;
}

/** X25519 public key = 32 bytes = 43 base64url characters. */
export function validPub(v: unknown): string {
  const s = validB64(v, 43, 43, "bad_pub");
  return s;
}

export function validId(v: unknown, code = "bad_id"): string {
  return validB64(v, 8, 64, code);
}

export function dayKey(v: unknown): string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, "bad_key");
  return v;
}

/** Adds to a fixed window counter in D1 and returns the new value, in one step: requests side by side all count. */
export async function bump(db: D1Database, key: string, by: number, windowMs: number): Promise<number> {
  const t = now();
  const row = await db.prepare(
    "INSERT INTO rate (k, n, reset_at) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET " +
    "n = CASE WHEN reset_at <= ?4 THEN ?2 ELSE n + ?2 END, reset_at = CASE WHEN reset_at <= ?4 THEN ?3 ELSE reset_at END RETURNING n",
  ).bind(key, by, t + windowMs, t).first<{ n: number }>();
  return row?.n ?? by;
}

/** Fixed window rate limit (survives isolate restarts, shared by all isolates). */
export async function rateLimit(db: D1Database, key: string, max: number, windowMs: number): Promise<void> {
  if (await bump(db, key, 1, windowMs) > max) throw new HttpError(429, "rate_limited");
}

// What one account may write in a day: about 6000 message copies, or 8 MB of them. Far above real use, and
// low enough that one account cannot fill the free database or use up the day's writes for everybody.
export const DAY_BYTES = 8 * 1024 * 1024;
const COPY_MIN = 1400;
export const utcDay = () => new Date(now()).toISOString().slice(0, 10);
export async function dayQuota(db: D1Database, account: string, blobs: string[]): Promise<void> {
  const size = blobs.reduce((n, b) => n + Math.max(COPY_MIN, b.length), 0);
  if (await bump(db, `wr:${account}:${utcDay()}`, size, 86400_000) > DAY_BYTES) throw new HttpError(429, "daily_limit");
  // all accounts together, for the admin's warning
  await bump(db, `rows:${utcDay()}`, blobs.length, 2 * 86400_000);
}

export function clientIp(req: Request): string {
  return req.headers.get("cf-connecting-ip") ?? "local";
}

const mem = new Map<string, { n: number; reset: number }>();
/** Cheap per-isolate limiter for hot paths (messages, signalling). Auth uses the D1 limiter above. */
export function memLimit(key: string, max: number, windowMs: number): void {
  const t = now();
  if (mem.size > 5000) for (const [k, v] of mem) if (v.reset < t) mem.delete(k);
  const e = mem.get(key);
  if (!e || e.reset < t) { mem.set(key, { n: 1, reset: t + windowMs }); return; }
  if (e.n >= max) throw new HttpError(429, "rate_limited");
  e.n++;
}

export function unb64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}
