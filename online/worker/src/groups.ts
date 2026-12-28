import { Env, HttpError, Session } from "./env";
import { cleanText, json, memLimit, now, randomId, readJson, validB64, validId, dayQuota } from "./util";
import { areFriends } from "./social";
import { blockState, blockRows, blockSets, type BlockRow } from "./blocks";
import { unreachable } from "./manage";
import { clientId, earlier, store, type Earlier } from "./delivery";

export const MAX_GROUP = 8;
/** every device of every member gets its own sealed copy */
const MAX_COPIES = 80;

type Push = { user: string; msg: unknown };

async function memberIds(env: Env, groupId: string): Promise<string[]> {
  const r = await env.DB.prepare("SELECT user_id FROM group_members WHERE group_id = ?").bind(groupId).all<{ user_id: string }>();
  return r.results.map((x) => x.user_id);
}

async function requireMember(env: Env, groupId: string, userId: string): Promise<string[]> {
  const ids = await memberIds(env, groupId);
  if (!ids.includes(userId)) throw new HttpError(404, "no_group");
  return ids;
}

/** Groups I am in, with each member's device keys (needed to seal to them and to verify their messages). */
export async function listGroups(env: Env, s: Session): Promise<Response> {
  const groups = await env.DB.prepare(
    "SELECT g.id, g.name, g.owner FROM chat_groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.created_at",
  ).bind(s.userId).all<{ id: string; name: string; owner: string }>();
  const out = [];
  for (const g of groups.results) {
    const members = await env.DB.prepare(
      "SELECT u.id, u.username, u.display_name FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.username",
    ).bind(g.id).all<{ id: string; username: string; display_name: string }>();
    const devices = await env.DB.prepare(
      "SELECT d.id, d.user_id, d.pub, d.label FROM devices d JOIN group_members m ON m.user_id = d.user_id WHERE m.group_id = ? AND d.revoked = 0 AND d.approved = 1",
    ).bind(g.id).all<{ id: string; user_id: string; pub: string; label: string }>();
    out.push({
      id: g.id, name: g.name, owner: g.owner,
      members: members.results.map((u) => ({
        id: u.id, username: u.username, displayName: u.display_name,
        devices: devices.results.filter((d) => d.user_id === u.id).map((d) => ({ id: d.id, pub: d.pub, label: d.label })),
      })),
    });
  }
  return json({ groups: out });
}

export async function createGroup(req: Request, env: Env, s: Session): Promise<{ res: Response; push: Push[] }> {
  memLimit("grp:" + s.userId, 20, 3600_000);
  const body = await readJson(req);
  const name = cleanText(body.name, 40, "bad_name");
  if (!Array.isArray(body.members)) throw new HttpError(400, "bad_members");
  const others = [...new Set(body.members.map((m) => validId(m, "bad_user")))].filter((m) => m !== s.userId);
  if (others.length < 1 || others.length > MAX_GROUP - 1) throw new HttpError(400, "bad_members");
  for (const o of others) if (!(await areFriends(env, s.userId, o))) throw new HttpError(403, "not_friends");
  const blocked = await blockState(env, s.userId);
  if (others.some((o) => blocked.mine.has(o))) throw new HttpError(403, "blocked_by_you");
  const away = await unreachable(env, others, "groups"); // groups locked by their parents
  const joining = others.filter((o) => !blocked.theirs.has(o) && !away.has(o)); // someone who blocked us is left out without a word
  const id = randomId(12);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO chat_groups (id, name, owner, created_at) VALUES (?, ?, ?, ?)").bind(id, name, s.userId, now()),
    ...[s.userId, ...joining].map((u) => env.DB.prepare("INSERT INTO group_members (group_id, user_id) VALUES (?, ?)").bind(id, u)),
  ]);
  return { res: json({ id }), push: [s.userId, ...joining].map((user) => ({ user, msg: { type: "groups" } })) };
}

/** A member leaves. If the owner leaves, the group and all its messages are deleted. */
export async function leaveGroup(env: Env, s: Session, groupId: string): Promise<{ res: Response; push: Push[] }> {
  validId(groupId, "no_group");
  const ids = await requireMember(env, groupId, s.userId);
  const g = await env.DB.prepare("SELECT owner FROM chat_groups WHERE id = ?").bind(groupId).first<{ owner: string }>();
  if (g?.owner === s.userId || ids.length <= 2) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM messages WHERE conv_user = ?").bind(groupId),
      env.DB.prepare("DELETE FROM chat_groups WHERE id = ?").bind(groupId),
    ]);
  } else {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM messages WHERE conv_user = ?1 AND recipient_device IN (SELECT id FROM devices WHERE user_id = ?2)").bind(groupId, s.userId),
      env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?").bind(groupId, s.userId),
    ]);
  }
  return { res: json({ ok: true }), push: ids.map((user) => ({ user, msg: { type: "groups" } })) };
}

export async function sendGroupMessage(req: Request, env: Env, s: Session, groupId: string): Promise<{ res: Response; push: Push[] }> {
  memLimit("msg:" + s.userId, 120, 60_000);
  validId(groupId, "no_group");
  // 8 people with 5 devices each are 40 copies; a copy may be as large as in a chat between two
  const body = await readJson(req, 1400 * 1024);
  const raw = body.copies;
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_COPIES) throw new HttpError(400, "bad_copies");
  const copies = raw.map((c: any) => ({ device: validId(c?.device, "bad_device"), blob: validB64(c?.blob, 60, 16 * 1024, "bad_blob") }));
  const cid = clientId(body.cid);
  // membership, everyone's devices, blocks and a possible earlier try: one round trip
  const [members, devices, blocks, before] = await env.DB.batch<any>([
    env.DB.prepare("SELECT user_id FROM group_members WHERE group_id = ?").bind(groupId),
    env.DB.prepare("SELECT d.id, d.user_id FROM devices d JOIN group_members m ON m.user_id = d.user_id WHERE m.group_id = ? AND d.revoked = 0 AND d.approved = 1").bind(groupId),
    blockRows(env, s.userId),
    earlier(env, s.deviceId, cid),
  ]);
  if (!members.results.some((m: any) => m.user_id === s.userId)) throw new HttpError(404, "no_group");
  const owner = new Map((devices.results as { id: string; user_id: string }[]).map((d) => [d.id, d.user_id]));
  const got = new Set(copies.map((c) => c.device));
  if (got.size !== copies.length || got.size !== owner.size || copies.some((c) => !owner.has(c.device))) {
    throw new HttpError(409, "devices_changed");
  }
  const first = (before.results as Earlier[])[0];
  if (cid && first) return { res: json({ msgId: first.msg_id, at: first.created_at }), push: [] };
  // blocked either way: the group stays, but nothing passes between these two
  const blocked = blockSets(blocks.results as BlockRow[], s.userId);
  const deliver = copies.filter((c) => !blocked.any(owner.get(c.device)!));
  await dayQuota(env.DB, s.userId, deliver.map((c) => c.blob));
  const r = await store(env, s, cid, deliver.map((c) => ({ device: c.device, blob: c.blob, conv: groupId })));
  return {
    res: json({ msgId: r.msgId, at: r.at }),
    push: r.twice ? [] : deliver.map((c) => ({
      user: owner.get(c.device)!,
      msg: { type: "msg", msgId: r.msgId, from: s.userId, fromDevice: s.deviceId, toDevice: c.device, conv: groupId, blob: c.blob, at: r.at, ...(cid && owner.get(c.device) === s.userId ? { cid } : {}) },
    })),
  };
}
