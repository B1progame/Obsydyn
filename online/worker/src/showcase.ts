// Favourite trophies on a profile: up to six, chosen by the person, sealed for friends' devices and their own.
// Nothing is here unless they switch it on; who may read it is decided again on every read.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, now, readJson, validId } from "./util";
import { areFriends } from "./social";
import { blockState } from "./blocks";
import { copyFor, devicesOf, keep, parseCopies } from "./copies";

const PICK_COPIES = 200;
const PICK_BLOB = 4 * 1024;
const LIST_BLOB = 48 * 1024;

type Kind = "pick" | "list";
type Row = { src_device: string; copies: string; updated_at: number };

const row = (env: Env, owner: string, kind: Kind) =>
  env.DB.prepare("SELECT s.src_device, s.copies, s.updated_at FROM showcase s JOIN devices d ON d.id = s.src_device AND d.revoked = 0 AND d.approved = 1 WHERE s.owner = ? AND s.kind = ?")
    .bind(owner, kind).first<Row>();

const mineOnly = (r: Row | null, device: string) => {
  const blob = r && copyFor(r.copies, device);
  return blob ? { device: r!.src_device, blob, at: r!.updated_at } : null;
};

function save(env: Env, s: Session, kind: Kind, copies: Record<string, string>) {
  return env.DB.prepare(
    `INSERT INTO showcase (owner, kind, src_device, copies, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(owner, kind) DO UPDATE SET src_device = excluded.src_device, copies = excluded.copies, updated_at = excluded.updated_at`,
  ).bind(s.userId, kind, s.deviceId, JSON.stringify(copies), now()).run();
}

export async function put(req: Request, env: Env, s: Session): Promise<Response> {
  memLimit("show:" + s.userId, 20, 3600_000);
  const sealed = parseCopies((await readJson(req, 900 * 1024)).copies, PICK_COPIES, PICK_BLOB);
  const owners = await devicesOf(env, [s.userId]);
  const others = Object.keys(sealed).filter((d) => !owners.has(d));
  const found = await env.DB.prepare("SELECT id, user_id FROM devices WHERE revoked = 0 AND approved = 1 AND id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(others)).all<{ id: string; user_id: string }>();
  for (const d of found.results) owners.set(d.id, d.user_id);
  const blocked = await blockState(env, s.userId);
  const friend = new Map<string, boolean>([[s.userId, true]]);
  for (const d of Object.keys(sealed)) {
    const user = owners.get(d);
    if (!user) throw new HttpError(409, "devices_changed");
    if (!friend.has(user)) friend.set(user, await areFriends(env, s.userId, user));
    if (!friend.get(user)) throw new HttpError(403, "not_friends");
  }
  await save(env, s, "pick", keep(sealed, (d) => !blocked.any(owners.get(d)!)));
  return json({ ok: true });
}

/** the PC app says what there is to choose from, to the person's own devices only */
export async function putList(req: Request, env: Env, s: Session): Promise<Response> {
  if (s.method !== "app") throw new HttpError(403, "app_only");
  memLimit("showl:" + s.userId, 20, 3600_000);
  const sealed = parseCopies((await readJson(req, 600 * 1024)).copies, 10, LIST_BLOB);
  const own = await devicesOf(env, [s.userId]);
  if (Object.keys(sealed).some((d) => !own.has(d))) throw new HttpError(409, "devices_changed");
  await save(env, s, "list", sealed);
  return json({ ok: true });
}

export async function remove(env: Env, s: Session, kind: Kind): Promise<Response> {
  await env.DB.prepare("DELETE FROM showcase WHERE owner = ? AND kind = ?").bind(s.userId, kind).run();
  return json({ ok: true });
}

export async function mine(env: Env, s: Session): Promise<Response> {
  const pick = await row(env, s.userId, "pick");
  return json({ on: !!pick, pick: mineOnly(pick, s.deviceId), list: mineOnly(await row(env, s.userId, "list"), s.deviceId) });
}

export async function ofFriend(env: Env, s: Session, friend: string): Promise<Response> {
  validId(friend, "bad_user");
  const blocked = await blockState(env, s.userId);
  if (blocked.mine.has(friend) || !(await areFriends(env, s.userId, friend))) throw new HttpError(403, "not_friends");
  // the blocked person gets the same answer as for someone who shows nothing
  if (blocked.theirs.has(friend)) return json({ showcase: null });
  return json({ showcase: mineOnly(await row(env, friend, "pick"), s.deviceId) });
}

export async function route(req: Request, env: Env, s: Session, path: string): Promise<Response | null> {
  const m = req.method;
  if (path === "/api/showcase") {
    if (m === "GET") return mine(env, s);
    if (m === "PUT") return put(req, env, s);
    return m === "DELETE" ? remove(env, s, "pick") : null;
  }
  if (path === "/api/showcase/list") {
    if (m === "PUT") return putList(req, env, s);
    return m === "DELETE" ? remove(env, s, "list") : null;
  }
  const one = /^\/api\/showcase\/([A-Za-z0-9_-]+)$/.exec(path);
  return one && m === "GET" ? ofFriend(env, s, one[1]) : null;
}
