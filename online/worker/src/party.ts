// Party rooms: up to 5 people, WebRTC mesh. The server only keeps who is invited and who is in,
// and relays sealed signalling blobs between joined devices.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, randomId, readJson, validB64, validId } from "./util";
import { areFriends } from "./social";
import { blockState } from "./blocks";
import { unreachable } from "./manage";

export const MAX_PARTY = 5;
const MAX_INVITED = 12;
const PARTY_TTL = 12 * 3600_000;

type Push = { user: string; msg: unknown };
type Row = { user_id: string; device_id: string };

async function rows(env: Env, partyId: string): Promise<Row[]> {
  const r = await env.DB.prepare("SELECT user_id, device_id FROM party_members WHERE party_id = ?").bind(partyId).all<Row>();
  return r.results;
}

const changed = (list: Row[]): Push[] => list.map((r) => ({ user: r.user_id, msg: { type: "party" } }));

/** Parties I am invited to or in, with members and (for joined ones) their device key. */
export async function listParties(env: Env, s: Session): Promise<Response> {
  const mine = await env.DB.prepare(
    "SELECT p.id, p.host FROM parties p JOIN party_members m ON m.party_id = p.id WHERE m.user_id = ? AND p.created_at > ? ORDER BY p.created_at DESC LIMIT 10",
  ).bind(s.userId, now() - PARTY_TTL).all<{ id: string; host: string }>();
  const out = [];
  const blocked = await blockState(env, s.userId);
  for (const p of mine.results) {
    if (blocked.any(p.host)) continue;
    const m = await env.DB.prepare(
      `SELECT u.id, u.username, u.display_name, m.device_id, d.pub FROM party_members m JOIN users u ON u.id = m.user_id
       LEFT JOIN devices d ON d.id = m.device_id AND d.revoked = 0 WHERE m.party_id = ? ORDER BY u.username`,
    ).bind(p.id).all<{ id: string; username: string; display_name: string; device_id: string; pub: string | null }>();
    out.push({
      id: p.id, host: p.host,
      members: m.results.map((u) => ({
        id: u.id, username: u.username, displayName: u.display_name,
        joined: !!u.pub, deviceId: u.pub ? u.device_id : "", pub: u.pub ?? "",
      })),
    });
  }
  return json({ parties: out });
}

async function friendsOnly(env: Env, s: Session, v: unknown): Promise<string[]> {
  if (!Array.isArray(v)) throw new HttpError(400, "bad_members");
  const ids = [...new Set(v.map((m) => validId(m, "bad_user")))].filter((m) => m !== s.userId);
  if (ids.length > MAX_INVITED) throw new HttpError(400, "bad_members");
  for (const o of ids) if (!(await areFriends(env, s.userId, o))) throw new HttpError(403, "not_friends");
  const blocked = await blockState(env, s.userId);
  if (ids.some((o) => blocked.mine.has(o))) throw new HttpError(403, "blocked_by_you");
  const away = await unreachable(env, ids, "calls"); // locked by their parents: left out without a word
  return ids.filter((o) => !blocked.theirs.has(o) && !away.has(o));
}

export async function createParty(req: Request, env: Env, s: Session): Promise<{ res: Response; push: Push[] }> {
  memLimit("party:" + s.userId, 30, 3600_000);
  const body = await readJson(req);
  const invite = await friendsOnly(env, s, body.invite);
  await leaveAll(env, s.userId);
  const id = randomId(12);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO parties (id, host, created_at) VALUES (?, ?, ?)").bind(id, s.userId, now()),
    env.DB.prepare("INSERT INTO party_members (party_id, user_id, device_id) VALUES (?, ?, ?)").bind(id, s.userId, s.deviceId),
    ...invite.map((u) => env.DB.prepare("INSERT INTO party_members (party_id, user_id) VALUES (?, ?)").bind(id, u)),
  ]);
  return { res: json({ id }), push: invite.map((user) => ({ user, msg: { type: "party", invite: id, from: s.userId } })) };
}

export async function inviteToParty(req: Request, env: Env, s: Session, partyId: string): Promise<{ res: Response; push: Push[] }> {
  validId(partyId, "no_party");
  const body = await readJson(req);
  const list = await rows(env, partyId);
  if (!list.some((r) => r.user_id === s.userId && r.device_id === s.deviceId)) throw new HttpError(404, "no_party");
  const have = new Set(list.map((r) => r.user_id));
  const add = (await friendsOnly(env, s, body.invite)).filter((u) => !have.has(u));
  if (have.size + add.length > MAX_INVITED) throw new HttpError(409, "party_full");
  for (const u of add) await env.DB.prepare("INSERT INTO party_members (party_id, user_id) VALUES (?, ?)").bind(partyId, u).run();
  return {
    res: json({ ok: true }),
    push: [...add.map((user) => ({ user, msg: { type: "party", invite: partyId, from: s.userId } })), ...changed(list)],
  };
}

export async function joinParty(env: Env, s: Session, partyId: string): Promise<{ res: Response; push: Push[] }> {
  validId(partyId, "no_party");
  const list = await rows(env, partyId);
  if (!list.some((r) => r.user_id === s.userId)) throw new HttpError(404, "no_party");
  if (list.filter((r) => r.device_id && r.user_id !== s.userId).length >= MAX_PARTY) throw new HttpError(409, "party_full");
  await leaveAll(env, s.userId, partyId);
  // the limit is part of the statement, so two people joining at once cannot both take the last seat
  const r = await env.DB.prepare(
    `UPDATE party_members SET device_id = ?1 WHERE party_id = ?2 AND user_id = ?3
     AND (SELECT COUNT(*) FROM party_members WHERE party_id = ?2 AND device_id <> '' AND user_id <> ?3) < ${MAX_PARTY}`,
  ).bind(s.deviceId, partyId, s.userId).run();
  if (!r.meta?.changes) throw new HttpError(409, "party_full");
  return { res: json({ ok: true }), push: changed(list) };
}

/** Leave (or decline an invite). The party ends when nobody is in it. */
export async function leaveParty(env: Env, userId: string, partyId: string): Promise<Push[]> {
  validId(partyId, "no_party");
  const list = await rows(env, partyId);
  const me = list.find((r) => r.user_id === userId);
  if (!me) return [];
  const stillIn = list.some((r) => r.user_id !== userId && r.device_id);
  if (!stillIn) await env.DB.prepare("DELETE FROM parties WHERE id = ?").bind(partyId).run();
  else await env.DB.prepare("UPDATE party_members SET device_id = '' WHERE party_id = ? AND user_id = ?").bind(partyId, userId).run();
  return changed(list);
}

/** A user is only ever in one room. */
export async function leaveAll(env: Env, userId: string, except = ""): Promise<Push[]> {
  const r = await env.DB.prepare("SELECT party_id FROM party_members WHERE user_id = ? AND device_id <> '' AND party_id <> ?")
    .bind(userId, except).all<{ party_id: string }>();
  const push: Push[] = [];
  for (const x of r.results) push.push(...(await leaveParty(env, userId, x.party_id)));
  return push;
}

/** The last socket of a device closed: take it out of its room. */
export async function deviceGone(env: Env, userId: string, deviceId: string): Promise<Push[]> {
  const r = await env.DB.prepare("SELECT party_id FROM party_members WHERE user_id = ? AND device_id = ?").bind(userId, deviceId).all<{ party_id: string }>();
  const push: Push[] = [];
  for (const x of r.results) push.push(...(await leaveParty(env, userId, x.party_id)));
  return push;
}

export async function partySignal(req: Request, env: Env, s: Session, partyId: string): Promise<{ res: Response; push: Push[] }> {
  memLimit("psig:" + s.userId, 900, 60_000);
  validId(partyId, "no_party");
  const body = await readJson(req, 80 * 1024);
  const to = validId(body.to, "bad_user");
  const blob = validB64(body.blob, 60, 48 * 1024, "bad_blob");
  const list = await rows(env, partyId);
  const me = list.find((r) => r.user_id === s.userId);
  const them = list.find((r) => r.user_id === to);
  if (!me || me.device_id !== s.deviceId || !them?.device_id) throw new HttpError(403, "not_in_party");
  if ((await blockState(env, s.userId)).any(to)) return { res: json({ ok: true }), push: [] };
  return {
    res: json({ ok: true }),
    push: [{ user: to, msg: { type: "party-signal", partyId, from: s.userId, fromDevice: s.deviceId, toDevice: them.device_id, blob } }],
  };
}
