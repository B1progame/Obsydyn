// One sealed copy per receiving device, kept together in one row as JSON {deviceId: blob}.
import { Env, HttpError } from "./env";
import { validB64, validId } from "./util";

export type Copies = Record<string, string>;

export function parseCopies(v: unknown, maxCount: number, maxBlob: number): Copies {
  if (!Array.isArray(v) || v.length < 1 || v.length > maxCount) throw new HttpError(400, "bad_copies");
  const out: Copies = {};
  for (const c of v as { device?: unknown; blob?: unknown }[]) {
    const device = validId(c?.device, "bad_device");
    if (Object.hasOwn(out, device)) throw new HttpError(400, "bad_copies");
    out[device] = validB64(c?.blob, 60, maxBlob, "bad_blob");
  }
  return out;
}

/** device id -> user id, for the approved devices of these people */
export async function devicesOf(env: Env, users: string[]): Promise<Map<string, string>> {
  const r = await env.DB.prepare("SELECT id, user_id FROM devices WHERE revoked = 0 AND approved = 1 AND user_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(users)).all<{ id: string; user_id: string }>();
  return new Map(r.results.map((d) => [d.id, d.user_id]));
}

export const copyFor = (json: string | null, device: string): string | null => {
  if (!json) return null;
  const all = JSON.parse(json) as Copies;
  return Object.hasOwn(all, device) ? all[device] : null;
};

export const keep = (copies: Copies, test: (device: string) => boolean): Copies =>
  Object.fromEntries(Object.entries(copies).filter(([d]) => test(d)));
