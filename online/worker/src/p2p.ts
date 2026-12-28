// Connection set-up for files that go from device to device: sealed blobs, passed to devices that are connected
// right now and to nobody else. Nothing is stored, nothing waits and nothing wakes a phone. The files
// themselves never come near the server.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, readJson, validB64, validId } from "./util";
import { blockState } from "./blocks";
import { lockState } from "./manage";

export async function signal(req: Request, env: Env, s: Session): Promise<Response> {
  memLimit("p2p:" + s.userId, 240, 60_000);
  const body = await readJson(req, 64 * 1024);
  const device = validId(body.device, "bad_device");
  const blob = validB64(body.blob, 60, 40 * 1024, "bad_blob");
  // the group this is about, or nothing for a chat between two
  const group = body.group === undefined ? "" : validId(body.group, "no_group");
  const target = await env.DB.prepare("SELECT user_id FROM devices WHERE id = ? AND revoked = 0 AND approved = 1").bind(device).first<{ user_id: string }>();
  if (!target || device === s.deviceId) return json({ delivered: false });
  const to = target.user_id;
  if (to !== s.userId) {
    const shared = group
      ? await env.DB.prepare("SELECT 1 AS ok FROM group_members a JOIN group_members b ON b.group_id = a.group_id WHERE a.group_id = ? AND a.user_id = ? AND b.user_id = ?").bind(group, s.userId, to).first()
      : await env.DB.prepare("SELECT 1 AS ok FROM friendships WHERE user_a = min(?1, ?2) AND user_b = max(?1, ?2) AND status = 'accepted'").bind(s.userId, to).first();
    if (!shared) throw new HttpError(403, "not_friends");
    // blocked or locked: the other side just does not answer
    if ((await blockState(env, s.userId)).any(to)) return json({ delivered: false });
    const lock = await lockState(env, to);
    if (lock.managed && (lock.locked || (group && lock.groups))) return json({ delivered: false });
  }
  const r = await env.HUB.get(env.HUB.idFromName(to)).fetch("https://hub/direct", {
    method: "POST",
    body: JSON.stringify({ device, msg: { type: "p2p", from: s.userId, fromDevice: s.deviceId, toDevice: device, ...(group ? { group } : {}), blob } }),
  });
  return json({ delivered: ((await r.json()) as { delivered?: boolean }).delivered === true });
}
