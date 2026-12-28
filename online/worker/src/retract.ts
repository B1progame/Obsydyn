// Removing one message from the server: for oneself (only the copy of this device) or, by its author, every
// copy there is. The text "it was deleted" reaches the others as a sealed message of its own.
import { Env, HttpError, Session } from "./env";
import { json, memLimit, validId } from "./util";

export async function remove(env: Env, s: Session, url: URL): Promise<Response> {
  memLimit("del:" + s.userId, 120, 60_000);
  const id = validId(url.searchParams.get("id"), "bad_id");
  const all = url.searchParams.get("all");
  if (all !== null && all !== "1") throw new HttpError(400, "bad_id");
  // nothing tells whether such a message exists: the answer is the same either way
  if (all) await env.DB.prepare("DELETE FROM messages WHERE msg_id = ? AND sender_user = ?").bind(id, s.userId).run();
  else await env.DB.prepare("DELETE FROM messages WHERE msg_id = ? AND recipient_device = ?").bind(id, s.deviceId).run();
  return json({ ok: true });
}
