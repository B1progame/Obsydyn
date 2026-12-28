// What is sealed inside one chat message, and what a delete means for the list.
// The extra keys sit next to `text`, so an older version of the app simply shows the text.
import type { Msg } from "../msgs";
import { parseFx, type Fx } from "../effects/model";
import { isSticker, type StickerId } from "../stickers/ids";
import { MAX_PAYLOAD, bytesOf, parseMedia, wireItem, type MediaItem } from "./types";

export const REACTIONS = ["heart", "up", "thumbdown", "laugh", "exclaim", "ask"] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface Extras {
  media?: MediaItem[];
  /** id of one of the drawn stickers */
  sticker?: StickerId;
  fx?: Fx;
  /** "a game on my PC": a name and the store's public id, nothing that could be run */
  pg?: PlayGame;
  /** this message takes another one of the same author back */
  del?: { id: string; at: number };
  /** this message is its author's reaction to another one; "" takes it back */
  re?: { id: string; r: Reaction | "" };
  /** the text is only there for an older app */
  nc?: boolean;
}
export type RichMsg = Msg;

export interface PlayGame { n: string; k: "steam" | "epic" | "gog" | ""; i: string; p?: string }
export const GAME_NAME = 80;
/** the small picture inside a message: base64 of a JPEG, nothing else */
export const MESSAGE_PIC_MAX = 8000;
export const messagePic = (v: unknown): string | undefined =>
  typeof v === "string" && v.length <= MESSAGE_PIC_MAX && v.startsWith("/9j/") && /^[A-Za-z0-9+/]+={0,2}$/.test(v) ? v : undefined;
const STORE_ID = { steam: /^\d{1,10}$/, epic: /^[A-Za-z0-9_-]{1,64}$/, gog: /^\d{1,20}$/ };
/** control characters, and the ones that turn a line of text around */
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;
export const cleanName = (s: string) => [...s.replace(UNSEEN, "").trim()].slice(0, GAME_NAME).join("").trim();

/** only the known keys survive; a wrong kind or id drops the whole card and the text remains. A picture that
 *  is none is left out, the card stays. */
export function parseGame(v: unknown): PlayGame | undefined {
  if (!v || typeof v !== "object") return;
  const { n, k, i, p } = v as Record<string, unknown>;
  const pic = messagePic(p), extra = pic ? { p: pic } : {};
  if (typeof n !== "string" || n.length > 400) return;
  const name = cleanName(n);
  if (!name) return;
  if (k === "" || k === undefined) return { n: name, k: "", i: "", ...extra };
  if ((k !== "steam" && k !== "epic" && k !== "gog") || typeof i !== "string" || !STORE_ID[k].test(i)) return;
  return { n: name, k, i, ...extra };
}

/** what may leave about a library entry of my own PC: ids of other sources can hold file names */
export function gameOf(libraryId: string, title: string): PlayGame | undefined {
  const at = libraryId.indexOf(":");
  const k = libraryId.slice(0, at), i = libraryId.slice(at + 1);
  return parseGame({ n: title, k, i }) ?? parseGame({ n: title, k: "", i: "" });
}

const ID = /^[A-Za-z0-9_-]{8,40}$/;

/** the sealed object; `text` must already be what an older app should show */
export function wire(text: string, x: Extras, to: { g?: string; to?: string }) {
  const out = {
    t: "text", text, ...to,
    ...(x.media?.length ? { media: x.media.map(wireItem) } : {}),
    ...(x.sticker ? { st: x.sticker } : {}),
    ...(x.fx ? { fx: x.fx } : {}),
    ...(x.pg ? { pg: { n: x.pg.n, k: x.pg.k, i: x.pg.i, ...(x.pg.p ? { p: x.pg.p } : {}) } } : {}),
    ...(x.del ? { del: [x.del.id, x.del.at] } : {}),
    ...(x.re ? { re: [x.re.id, x.re.r] } : {}),
    ...(x.nc ? { nc: 1 } : {}),
  };
  // the picture is the first thing to go when the message would be too big
  if (out.pg?.p && bytesOf(JSON.stringify(out)) > MAX_PAYLOAD) delete out.pg.p;
  if (bytesOf(JSON.stringify(out)) > MAX_PAYLOAD && (x.media || x.fx)) throw new Error("too_long");
  return out;
}

/** the extras of an opened payload; anything that does not check out is left away and the text remains */
export function readExtras(p: unknown, textLength: number): Extras {
  const o = (p ?? {}) as Record<string, unknown>;
  const out: Extras = {};
  const media = parseMedia(o.media);
  if (media) out.media = media;
  if (isSticker(o.st)) out.sticker = o.st;
  const fx = parseFx(o.fx, textLength);
  if (fx) out.fx = fx;
  const pg = parseGame(o.pg);
  if (pg) out.pg = pg;
  if (Array.isArray(o.del) && typeof o.del[0] === "string" && ID.test(o.del[0]) && typeof o.del[1] === "number" && Number.isFinite(o.del[1])) out.del = { id: o.del[0], at: o.del[1] };
  if (Array.isArray(o.re) && typeof o.re[0] === "string" && ID.test(o.re[0]) && (o.re[1] === "" || (REACTIONS as readonly unknown[]).includes(o.re[1]))) out.re = { id: o.re[0], r: o.re[1] as Reaction | "" };
  if (o.nc === 1 && (out.media || out.sticker || out.pg)) out.nc = true;
  return out;
}

/** one reaction per person and message; on a line that was taken back nothing sticks */
export function applyReaction(list: RichMsg[], from: string, re: { id: string; r: Reaction | "" }): boolean {
  const m = list.find((x) => x.id === re.id);
  if (!m || m.gone) return false;
  const all = { ...(m.rx ?? {}) };
  if (re.r) all[from] = re.r;
  else delete all[from];
  if (Object.keys(all).length) m.rx = all;
  else delete m.rx;
  return true;
}

const emptied = (m: RichMsg): RichMsg => {
  delete m.media; delete m.sticker; delete m.pg; delete m.fx; delete m.rx; delete m.dev;
  m.text = ""; m.bad = false; m.gone = true;
  return m;
};

/** A "delete for everyone" arrived (`by` = who the seal says it is from). Only the author's own message can
 *  be taken back. Returns the media that now has to be removed from this device. */
export function applyDelete(list: RichMsg[], by: { from: string; mine: boolean; at: number }, del: { id: string; at: number }): MediaItem[] {
  const target = list.find((m) => m.id === del.id);
  if (target) {
    if (target.from !== by.from) return [];
    const media = target.media ?? [];
    emptied(target);
    return media;
  }
  // not here (yet): the line stands where the message was, and waits in case it still comes
  list.push({ id: del.id, from: by.from, mine: by.mine, at: Math.min(del.at, by.at), text: "", gone: true });
  return [];
}

/** Called before a message is merged in. False: it has been taken back and must not come back. */
export function admit(list: RichMsg[], m: RichMsg): boolean {
  const at = list.findIndex((x) => x.id === m.id);
  if (at < 0 || !list[at].gone) return true;
  if (list[at].from === m.from) { m.media = undefined; return false; }
  list.splice(at, 1); // the line was claimed by somebody who did not write it
  return true;
}

/** the older-app text for a media message without a caption */
export function fallbackText(media: MediaItem[], words: { photo: string; video: string; gif: string; photos: string }): string {
  if (media.length > 1) return `${media.length} ${words.photos}`;
  return words[media[0].kind];
}
