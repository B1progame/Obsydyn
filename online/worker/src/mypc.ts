// "My PC" and trophies for friends. The server stores sealed blobs of a limited size and passes sealed
// commands on. It cannot read any of them. A command is never stored: the PC is there, or the answer is no.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, readJson, validB64, validId } from "./util";
import { areFriends } from "./social";
import { blockState } from "./blocks";

const SNAPSHOT_MAX = 128 * 1024; // characters of one sealed copy
const TROPHY_MAX = 12 * 1024;
const COMMAND_MAX = 2 * 1024;

type Copy = { device: string; blob: string };
function copies(v: unknown, count: number, max: number): Copy[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > count) throw new HttpError(400, "bad_copies");
  const out = v.map((c: any) => ({ device: validId(c?.device, "bad_device"), blob: validB64(c?.blob, 60, max, "bad_blob") }));
  if (new Set(out.map((c) => c.device)).size !== out.length) throw new HttpError(400, "bad_copies");
  return out;
}

async function ownDevices(env: Env, userId: string): Promise<Set<string>> {
  const r = await env.DB.prepare("SELECT id FROM devices WHERE user_id = ? AND revoked = 0 AND approved = 1").bind(userId).all<{ id: string }>();
  return new Set(r.results.map((x) => x.id));
}

function replace(env: Env, s: Session, kind: "pc" | "trophies", list: Copy[]) {
  return env.DB.batch([
    env.DB.prepare("DELETE FROM sealed WHERE owner = ? AND kind = ? AND src_device = ?").bind(s.userId, kind, s.deviceId),
    ...list.map((c) => env.DB.prepare("INSERT INTO sealed (owner, kind, src_device, dst_device, blob, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(s.userId, kind, s.deviceId, c.device, c.blob, now())),
  ]);
}

// ---- the PC's own picture of itself, for the person's other devices ----

export async function putSnapshot(req: Request, env: Env, s: Session): Promise<Response> {
  if (s.method !== "app") throw new HttpError(403, "app_only");
  memLimit("pcsnap:" + s.userId, 20, 60_000);
  const list = copies((await readJson(req, 1400 * 1024)).copies, 10, SNAPSHOT_MAX);
  const own = await ownDevices(env, s.userId);
  if (list.some((c) => !own.has(c.device) || c.device === s.deviceId)) throw new HttpError(409, "devices_changed");
  await replace(env, s, "pc", list);
  return json({ ok: true });
}

/** switched off on the PC: nothing of it stays */
export async function deleteSnapshot(env: Env, s: Session): Promise<Response> {
  // the pictures go with it
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sealed WHERE owner = ? AND kind = 'pc' AND src_device = ?").bind(s.userId, s.deviceId),
    env.DB.prepare("DELETE FROM pic_packs WHERE owner = ? AND src_device = ?").bind(s.userId, s.deviceId),
    env.DB.prepare("DELETE FROM pic_index WHERE owner = ? AND src_device = ?").bind(s.userId, s.deviceId),
  ]);
  return json({ ok: true });
}

export async function getSnapshots(env: Env, s: Session, online: string[]): Promise<Response> {
  const r = await env.DB.prepare(
    `SELECT x.src_device, x.blob, x.updated_at, d.label FROM sealed x JOIN devices d ON d.id = x.src_device AND d.user_id = x.owner
     WHERE x.owner = ? AND x.kind = 'pc' AND x.dst_device = ? AND d.revoked = 0 AND d.approved = 1 ORDER BY x.updated_at DESC`,
  ).bind(s.userId, s.deviceId).all<{ src_device: string; blob: string; updated_at: number; label: string }>();
  return json({ pcs: r.results.map((x) => ({ device: x.src_device, label: x.label, blob: x.blob, at: x.updated_at, online: online.includes(x.src_device) })) });
}

/** A command for one's own PC, or the PC's answer to the device that asked. Only passed on, never kept. */
export async function relay(req: Request, env: Env, s: Session, kind: "command" | "result") {
  memLimit((kind === "command" ? "pccmd:" : "pcres:") + s.userId, kind === "command" ? 6 : 30, 60_000);
  const body = await readJson(req, 8 * 1024);
  const to = validId(body.to, "bad_device");
  const blob = validB64(body.blob, 60, COMMAND_MAX, "bad_blob");
  const own = await ownDevices(env, s.userId);
  if (!own.has(to) || !own.has(s.deviceId) || to === s.deviceId) throw new HttpError(403, "not_your_device");
  const pc = kind === "command" ? to : s.deviceId;
  const shared = await env.DB.prepare("SELECT 1 AS ok FROM sealed WHERE owner = ? AND kind = 'pc' AND src_device = ?").bind(s.userId, pc).first();
  if (!shared) throw new HttpError(403, "pc_off");
  return { device: to, msg: { type: `pc-${kind}`, fromDevice: s.deviceId, toDevice: to, blob } };
}

// ---- trophies for friends ----

export async function putTrophies(req: Request, env: Env, s: Session): Promise<Response> {
  if (s.method !== "app") throw new HttpError(403, "app_only");
  memLimit("tro:" + s.userId, 20, 60_000);
  const list = copies((await readJson(req, 640 * 1024)).copies, 200, TROPHY_MAX);
  const blocked = await blockState(env, s.userId);
  const owners = await env.DB.prepare(`SELECT id, user_id FROM devices WHERE revoked = 0 AND approved = 1 AND id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify(list.map((c) => c.device))).all<{ id: string; user_id: string }>();
  const who = new Map(owners.results.map((x) => [x.id, x.user_id]));
  const friend = new Map<string, boolean>();
  for (const c of list) {
    const user = who.get(c.device);
    if (!user || user === s.userId) throw new HttpError(409, "devices_changed");
    if (!friend.has(user)) friend.set(user, await areFriends(env, s.userId, user));
    if (!friend.get(user)) throw new HttpError(403, "not_friends");
  }
  // a blocked pair gets nothing, and nobody is told: the list for the others still goes through
  await replace(env, s, "trophies", list.filter((c) => !blocked.any(who.get(c.device)!)));
  return json({ ok: true });
}

export async function deleteTrophies(env: Env, s: Session): Promise<Response> {
  await env.DB.prepare("DELETE FROM sealed WHERE owner = ? AND kind = 'trophies'").bind(s.userId).run();
  return json({ ok: true });
}

export async function getTrophies(env: Env, s: Session, friend: string): Promise<Response> {
  validId(friend, "bad_user");
  const blocked = await blockState(env, s.userId);
  if (!(await areFriends(env, s.userId, friend)) || blocked.mine.has(friend)) throw new HttpError(403, "not_friends");
  // the blocked person gets the same answer as for someone who shares nothing
  if (blocked.theirs.has(friend)) return json({ trophies: [] });
  const r = await env.DB.prepare(
    `SELECT x.src_device, x.blob, x.updated_at FROM sealed x JOIN devices d ON d.id = x.src_device AND d.revoked = 0 AND d.approved = 1
     WHERE x.owner = ? AND x.kind = 'trophies' AND x.dst_device = ? ORDER BY x.updated_at DESC LIMIT 5`,
  ).bind(friend, s.deviceId).all<{ src_device: string; blob: string; updated_at: number }>();
  return json({ trophies: r.results.map((x) => ({ device: x.src_device, blob: x.blob, at: x.updated_at })) });
}
