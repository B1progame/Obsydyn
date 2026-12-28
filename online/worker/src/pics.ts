// Game pictures for a person's own devices. The server holds sealed packs and, per device, a sealed list of
// them; it checks sizes and ownership and can read nothing.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, readJson, validB64, validId } from "./util";

export const PACK_MAX = 256 * 1024;
export const TOTAL_MAX = 3 * 1024 * 1024;
export const PACKS_MAX = 30;
const INDEX_MAX = 16 * 1024; // characters of one sealed list
const ID = /^[0-9a-f]{64}$/;

const packId = (v: unknown): string => {
  if (typeof v !== "string" || !ID.test(v)) throw new HttpError(400, "bad_pack");
  return v;
};

/** every row of one PC, or of one device that is gone: packs it made and lists made for it */
export function forgetPics(env: Env, userId: string, device: string) {
  return [
    env.DB.prepare("DELETE FROM pic_packs WHERE owner = ? AND src_device = ?").bind(userId, device),
    env.DB.prepare("DELETE FROM pic_index WHERE owner = ? AND (src_device = ? OR dst_device = ?)").bind(userId, device, device),
  ];
}

export async function deletePics(env: Env, s: Session): Promise<Response> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM pic_packs WHERE owner = ? AND src_device = ?").bind(s.userId, s.deviceId),
    env.DB.prepare("DELETE FROM pic_index WHERE owner = ? AND src_device = ?").bind(s.userId, s.deviceId),
  ]);
  return json({ ok: true });
}

export async function putPack(req: Request, env: Env, s: Session, id: string): Promise<Response> {
  if (s.method !== "app") throw new HttpError(403, "app_only");
  memLimit("picput:" + s.userId, 60, 60_000);
  packId(id);
  if (Number(req.headers.get("content-length") ?? "0") > PACK_MAX) throw new HttpError(413, "too_large");
  const data = new Uint8Array(await req.arrayBuffer());
  if (data.length > PACK_MAX) throw new HttpError(413, "too_large");
  const sum = [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (data.length < 45 || sum !== id) throw new HttpError(400, "bad_pack");
  // room for one whole new set beside the listed one; what is not listed goes with the next list
  const used = await env.DB.prepare("SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS n FROM pic_packs WHERE owner = ? AND src_device = ? AND id <> ?")
    .bind(s.userId, s.deviceId, id).first<{ bytes: number; n: number }>();
  if (used!.bytes + data.length > 2 * TOTAL_MAX || used!.n >= 2 * PACKS_MAX) throw new HttpError(413, "pics_full");
  await env.DB.prepare("INSERT OR IGNORE INTO pic_packs (owner, src_device, id, size, data, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(s.userId, s.deviceId, id, data.length, data, now()).run();
  return json({ ok: true });
}

/** the list of packs, sealed for each of the person's other devices; packs that are not on it are removed */
export async function putIndex(req: Request, env: Env, s: Session): Promise<Response> {
  if (s.method !== "app") throw new HttpError(403, "app_only");
  memLimit("picidx:" + s.userId, 20, 60_000);
  const body = await readJson(req, 128 * 1024);
  if (!Array.isArray(body.packs) || body.packs.length > PACKS_MAX) throw new HttpError(400, "bad_pack");
  const ids = [...new Set(body.packs.map(packId))];
  const list = body.copies;
  if (!Array.isArray(list) || list.length < 1 || list.length > 10) throw new HttpError(400, "bad_copies");
  const copies = list.map((c: any) => ({ device: validId(c?.device, "bad_device"), blob: validB64(c?.blob, 60, INDEX_MAX, "bad_blob") }));
  if (new Set(copies.map((c) => c.device)).size !== copies.length) throw new HttpError(400, "bad_copies");
  const own = await env.DB.prepare("SELECT id FROM devices WHERE user_id = ? AND revoked = 0 AND approved = 1").bind(s.userId).all<{ id: string }>();
  const mine = new Set(own.results.map((x) => x.id));
  if (copies.some((c) => !mine.has(c.device) || c.device === s.deviceId)) throw new HttpError(409, "devices_changed");
  const there = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(size), 0) AS bytes FROM pic_packs WHERE owner = ? AND src_device = ? AND id IN (SELECT value FROM json_each(?))")
    .bind(s.userId, s.deviceId, JSON.stringify(ids)).first<{ n: number; bytes: number }>();
  if (there!.n !== ids.length) throw new HttpError(409, "packs_missing");
  if (there!.bytes > TOTAL_MAX) throw new HttpError(413, "pics_full");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM pic_packs WHERE owner = ? AND src_device = ? AND id NOT IN (SELECT value FROM json_each(?))").bind(s.userId, s.deviceId, JSON.stringify(ids)),
    env.DB.prepare("DELETE FROM pic_index WHERE owner = ? AND src_device = ?").bind(s.userId, s.deviceId),
    ...copies.map((c) => env.DB.prepare("INSERT INTO pic_index (owner, src_device, dst_device, blob, updated_at) VALUES (?, ?, ?, ?, ?)")
      .bind(s.userId, s.deviceId, c.device, c.blob, now())),
  ]);
  return json({ ok: true });
}

/** what the PC itself has there, so that it uploads nothing twice */
export async function mine(env: Env, s: Session): Promise<Response> {
  const [packs, devices] = await Promise.all([
    env.DB.prepare("SELECT id FROM pic_packs WHERE owner = ? AND src_device = ?").bind(s.userId, s.deviceId).all<{ id: string }>(),
    env.DB.prepare("SELECT dst_device FROM pic_index WHERE owner = ? AND src_device = ?").bind(s.userId, s.deviceId).all<{ dst_device: string }>(),
  ]);
  return json({ packs: packs.results.map((x) => x.id), devices: devices.results.map((x) => x.dst_device) });
}

/** the lists made for this device, one per PC that is still approved */
export async function getIndex(env: Env, s: Session): Promise<Response> {
  const r = await env.DB.prepare(
    `SELECT x.src_device, x.blob FROM pic_index x JOIN devices d ON d.id = x.src_device AND d.user_id = x.owner
     WHERE x.owner = ? AND x.dst_device = ? AND d.revoked = 0 AND d.approved = 1`,
  ).bind(s.userId, s.deviceId).all<{ src_device: string; blob: string }>();
  return json({ sets: r.results.map((x) => ({ device: x.src_device, blob: x.blob })) });
}

export async function getPack(env: Env, s: Session, device: string, id: string): Promise<Response> {
  validId(device, "bad_device");
  packId(id);
  memLimit("picget:" + s.userId, 240, 60_000);
  const row = await env.DB.prepare("SELECT data FROM pic_packs WHERE owner = ? AND src_device = ? AND id = ?").bind(s.userId, device, id).first<{ data: ArrayBuffer | number[] }>();
  if (!row) throw new HttpError(404, "not_found");
  return new Response(new Uint8Array(row.data as ArrayBuffer), { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
}
