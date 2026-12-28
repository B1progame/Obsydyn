// The order of a chat and the line of messages still on their way. Free of the page and of Svelte.

import type { MediaItem } from "./media/types";
import type { Fx } from "./effects/model";
import type { StickerId } from "./stickers/ids";

export type Status = "sending" | "sent" | "delivered" | "failed";
export interface Msg {
  id: string;
  from: string;
  mine: boolean;
  text: string;
  at: number;
  bad?: boolean;
  /** made here before sending; the server stores a send with the same one only once */
  cid?: string;
  /** own messages only */
  status?: Status;
  /** appeared while the page was open (and so may move into place) */
  fresh?: boolean;
  /** failed for want of a connection: goes again by itself once there is one */
  offline?: boolean;
  media?: MediaItem[];
  /** the device a message with media came from: the first one asked for the files */
  dev?: string;
  sticker?: StickerId;
  fx?: Fx;
  /** "a game on my PC" (media/payload.ts) */
  pg?: import("./media/payload").PlayGame;
  /** reactions by person */
  rx?: Record<string, string>;
  /** taken back by its author: only the quiet line is left */
  gone?: boolean;
  /** brought over from another of my devices: the server has no copy of it for this one */
  old?: boolean;
}

export const unsent = (m: Msg) => m.status === "sending" || m.status === "failed";
export const keyOf = (m: Msg) => m.cid ?? m.id;

/** delivered never falls back to sent */
const better = (a?: Status, b?: Status): Status | undefined => (a === "delivered" || b === "delivered" ? "delivered" : (b ?? a));

/** Puts a message from the server into a list: never twice, and an own one takes the place of its
 *  still-waiting self. Changes the entry that is there, so whoever holds it sees the change. */
export function merge(list: Msg[], m: Msg): void {
  const have = list.find((x) => x.id === m.id || (!!m.cid && x.cid === m.cid));
  if (!have) { list.push(m); return; }
  const status = m.mine ? better(have.status, m.status ?? "sent") : undefined;
  if (!m.bad) Object.assign(have, { id: m.id, at: m.at, bad: false }, have.gone ? {} : { text: m.text, ...(m.media ? { media: m.media } : {}), ...(m.sticker ? { sticker: m.sticker } : {}), ...(m.pg ? { pg: m.pg } : {}), ...(m.fx ? { fx: m.fx } : {}), ...(m.dev ? { dev: m.dev } : {}) });
  if (status) { have.status = status; have.offline = false; }
}

/** Arrived ones by the server's clock; what is still waiting stays at the end, in the order written. */
export function sortMsgs(list: Msg[]): void {
  const waiting = list.filter(unsent);
  const done = list.filter((m) => !unsent(m)).sort((a, b) => a.at - b.at);
  const next = [...done, ...waiting];
  if (next.some((m, i) => m !== list[i])) list.splice(0, list.length, ...next);
}

export function markDelivered(list: Msg[], ids: readonly string[]): boolean {
  const set = new Set(ids);
  let changed = false;
  for (const m of list) if (m.mine && set.has(m.id) && m.status !== "delivered") { m.status = "delivered"; changed = true; }
  return changed;
}

export interface Sent { msgId: string; at: number }
export interface OutboxHooks {
  /** seals and posts one message; rejects with { status, code } where the server answered */
  post(conv: string, m: Msg): Promise<Sent>;
  changed(conv: string): void;
  failed?(conv: string, code: string): void;
}

/** no answer, a server trouble or "slow down": worth trying again as it is */
const passing = (e: unknown) => {
  const s = (e as { status?: unknown })?.status;
  return typeof s !== "number" || s >= 500 || s === 429;
};

/** One line per chat: the next message goes out when the one before is stored, so the order stays. */
export function createOutbox(hooks: OutboxHooks) {
  const lines = new Map<string, Msg[]>();
  const running = new Map<string, Promise<void>>();
  let generation = 0;

  async function run(conv: string) {
    const g = generation;
    const line = lines.get(conv);
    if (!line) return; // cleared before it began
    while (line.length && g === generation) {
      const m = line[0];
      try {
        const r = await hooks.post(conv, m);
        if (g !== generation) return;
        m.id = r.msgId;
        m.at = r.at;
        if (m.status !== "delivered") m.status = "sent";
        m.offline = false;
        line.shift();
      } catch (e) {
        if (g !== generation) return;
        // the answer was lost, but the message has already come back to us: it is stored
        if (m.cid && m.id !== m.cid) { line.shift(); continue; }
        const offline = passing(e);
        // without a connection everything behind it waits too, or a later one would overtake
        for (const x of offline ? line.splice(0) : line.splice(0, 1)) { x.status = "failed"; x.offline = offline; }
        hooks.failed?.(conv, String((e as { code?: unknown })?.code ?? "network"));
      }
      hooks.changed(conv);
    }
  }

  function push(conv: string, ms: Msg[]): Promise<void> {
    const line = lines.get(conv) ?? [];
    lines.set(conv, line);
    for (const m of ms) if (!line.some((x) => keyOf(x) === keyOf(m))) { m.status = "sending"; line.push(m); }
    let p = running.get(conv);
    if (!p) {
      // started in the next turn, so that the caller's own change is on screen first
      p = Promise.resolve().then(() => run(conv)).finally(() => {
        running.delete(conv);
        if (lines.get(conv)?.length) void push(conv, []);
      });
      running.set(conv, p);
    }
    return p;
  }

  return {
    push,
    /** everything that failed in this chat, in the order it was written; `onlyOffline` for the automatic way */
    retry(conv: string, list: Msg[], onlyOffline = false): Promise<void> {
      const again = list.filter((m) => m.status === "failed" && (!onlyOffline || m.offline));
      if (!again.length) return Promise.resolve();
      const p = push(conv, again);
      hooks.changed(conv);
      return p;
    },
    /** a message still waiting is taken out of the line */
    remove(conv: string, key: string) {
      const line = lines.get(conv);
      const at = line?.findIndex((x) => keyOf(x) === key) ?? -1;
      if (at >= 0) line!.splice(at, 1);
    },
    /** signed out: nothing more goes out */
    clear() { generation++; for (const l of lines.values()) l.length = 0; lines.clear(); },
  };
}
