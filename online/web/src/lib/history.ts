// What goes from one of a person's devices to another, and how it is put in there. Free of the page and of
// Svelte; history.svelte.ts does the talking.
import { sortMsgs, unsent, type Msg } from "./msgs";

export interface Chat { conv: string; msgs: Msg[] }

/** plain bytes per piece: sealed and written as text it stays well below the server's limit */
export const PART_BYTES = 28_000;
/** what a chat keeps on a device */
export const KEPT = 100;

const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** what of one chat is worth sending: what arrived, could be read and has not run out */
export function portable(msgs: readonly Msg[], tooOld: number): Msg[] {
  return msgs.filter((m) => !m.bad && !unsent(m) && m.at > tooOld).map(({ fresh: _, offline: __, old: ___, ...m }) => m);
}

/** cut into pieces; the order of the chats and of their messages stays */
export function pieces(chats: readonly Chat[], max = PART_BYTES): Chat[][] {
  const out: Chat[][] = [];
  let part: Chat[] = [], used = 0;
  const close = () => { if (part.length) out.push(part); part = []; used = 0; };
  for (const c of chats) {
    let open: Chat | null = null;
    for (const m of c.msgs) {
      const n = size(m) + 1;
      if (used && used + n > max) { close(); open = null; }
      if (!open) { open = { conv: c.conv, msgs: [] }; part.push(open); used += c.conv.length + 24; }
      open.msgs.push(m);
      used += n;
    }
  }
  close();
  return out;
}

const fine = (m: unknown): m is Msg => {
  const o = m as Msg;
  return !!o && typeof o.id === "string" && !!o.id && typeof o.from === "string" && typeof o.at === "number" && Number.isFinite(o.at) && typeof o.text === "string";
};

/**
 * Puts the messages of another device into a chat: never twice, a message taken back stays taken back, and what
 * this device has itself is not overwritten. Returns how many were not here before.
 */
export function importInto(list: Msg[], incoming: unknown, me: string): number {
  if (!Array.isArray(incoming)) return 0;
  let added = 0;
  const byId = new Map(list.map((m) => [m.id, m]));
  for (const raw of incoming) {
    if (!fine(raw)) continue;
    const { fresh: _, offline: __, bad: ___, ...rest } = raw;
    const m: Msg = { ...rest, mine: raw.from === me, old: true };
    const have = byId.get(m.id) ?? (m.cid ? list.find((x) => x.cid === m.cid && x.from === m.from) : undefined);
    if (!have) {
      list.push(m);
      byId.set(m.id, m);
      added++;
      continue;
    }
    if (have.gone || have.from !== m.from) continue;
    if (m.gone) {
      // taken back while this device did not have the message yet
      delete have.media; delete have.sticker; delete have.pg; delete have.fx; delete have.rx; delete have.dev;
      Object.assign(have, { text: "", bad: false, gone: true });
    } else if (have.bad) {
      Object.assign(have, m, { bad: false });
      added++;
    } else {
      if (m.rx) have.rx = { ...m.rx, ...have.rx };
      if (have.mine && m.status === "delivered") have.status = "delivered";
    }
  }
  sortMsgs(list);
  if (list.length > KEPT) list.splice(0, list.length - KEPT);
  return added;
}

/** the files of these messages, for "also fetch photos and files (x MB)" */
export function filesOf(chats: readonly Chat[]): { conv: string; msg: Msg; item: NonNullable<Msg["media"]>[number] }[] {
  return chats.flatMap((c) => c.msgs.flatMap((msg) => (msg.old ? msg.media ?? [] : []).map((item) => ({ conv: c.conv, msg, item }))));
}
