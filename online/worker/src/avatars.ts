// Profile pictures. The server can see them (they are not end-to-end encrypted), so who may fetch one is
// decided here: the person, friends, pending requests both ways, shared groups and the owner; never across a block.
import { Env, HttpError, Session } from "./env";
import { json, now, rateLimit, readJson, unb64url, validB64, validId } from "./util";

export const MAX_AVATAR = 40 * 1024;

/** ?1 = the one person asking or being asked about, ?2 = 1 for the owner; `other` = the column holding the second person */
const related = (other: string) => `(
  (?2 = 1 OR ${other} = ?1
   OR EXISTS (SELECT 1 FROM friendships f WHERE (f.user_a = ?1 AND f.user_b = ${other}) OR (f.user_b = ?1 AND f.user_a = ${other}))
   OR EXISTS (SELECT 1 FROM group_members x JOIN group_members y ON x.group_id = y.group_id WHERE x.user_id = ?1 AND y.user_id = ${other}))
  AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker = ?1 AND b.blocked = ${other}) OR (b.blocked = ?1 AND b.blocker = ${other})))`;

/** a suspended account's picture is for the owner's page only */
const visible = `${related("a.user_id")} AND (?2 = 1 OR EXISTS (SELECT 1 FROM users u WHERE u.id = a.user_id AND u.blocked = 0))`;

/** which pictures this person may see, with a version for the address */
export async function listAvatars(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare(`SELECT a.user_id, a.version FROM avatars a WHERE ${visible}`)
    .bind(s.userId, s.isAdmin ? 1 : 0).all<{ user_id: string; version: number }>();
  return json({ versions: Object.fromEntries(r.results.map((x) => [x.user_id, x.version])) });
}

export async function getAvatar(env: Env, s: Session, userId: string): Promise<Response> {
  validId(userId, "bad_user");
  const row = await env.DB.prepare(`SELECT a.mime, a.data FROM avatars a WHERE a.user_id = ?3 AND ${visible}`)
    .bind(s.userId, s.isAdmin ? 1 : 0, userId).first<{ mime: string; data: ArrayBuffer | number[] | Uint8Array }>();
  // the same answer for "no picture" and "not for you"
  if (!row) throw new HttpError(404, "not_found");
  return new Response(new Uint8Array(row.data as ArrayBuffer), {
    headers: {
      "content-type": row.mime === "image/webp" ? "image/webp" : "image/jpeg",
      "cache-control": "private, max-age=86400",
      "content-disposition": "inline",
      "cross-origin-resource-policy": "same-origin",
    },
  });
}

/** the type by its first bytes, never by what the sender calls it */
export function sniff(b: Uint8Array): "image/jpeg" | "image/webp" | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  const ascii = (from: number) => String.fromCharCode(...b.subarray(from, from + 4));
  if (b.length > 15 && ascii(0) === "RIFF" && ascii(8) === "WEBP") return "image/webp";
  return null;
}

export async function putAvatar(req: Request, env: Env, s: Session): Promise<Response> {
  await rateLimit(env.DB, "avatar:" + s.userId, 20, 3600_000);
  const body = await readJson(req, 64 * 1024);
  const text = validB64(body.data, 16, Math.ceil((MAX_AVATAR * 4) / 3), "bad_image");
  let bytes: Uint8Array;
  try { bytes = unb64url(text); } catch { throw new HttpError(400, "bad_image"); }
  if (bytes.length > MAX_AVATAR) throw new HttpError(413, "too_large");
  const mime = sniff(bytes);
  if (!mime) throw new HttpError(400, "bad_image");
  const version = now();
  await env.DB.prepare("INSERT INTO avatars (user_id, mime, data, version) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(user_id) DO UPDATE SET mime = ?2, data = ?3, version = ?4")
    .bind(s.userId, mime, bytes, version).run();
  return json({ ok: true, version });
}

export async function deleteAvatar(env: Env, s: Session): Promise<Response> {
  await env.DB.prepare("DELETE FROM avatars WHERE user_id = ?").bind(s.userId).run();
  return json({ ok: true });
}

/** everyone whose pages should reload the pictures after this person changed theirs */
export async function watchers(env: Env, userId: string): Promise<string[]> {
  const r = await env.DB.prepare(`SELECT u.id FROM users u WHERE u.status = 'approved' AND (u.is_admin = 1 OR ${related("u.id")})`)
    .bind(userId, 0).all<{ id: string }>();
  // the owner sees every picture, unless one of the two blocked the other
  const blocked = await env.DB.prepare("SELECT blocker, blocked FROM blocks WHERE blocker = ?1 OR blocked = ?1").bind(userId).all<{ blocker: string; blocked: string }>();
  const off = new Set(blocked.results.flatMap((x) => [x.blocker, x.blocked]).filter((id) => id !== userId));
  return r.results.map((x) => x.id).filter((id) => !off.has(id));
}
