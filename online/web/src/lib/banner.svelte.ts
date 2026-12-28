// The banners for things that happen while the page is open. Unlike a push they may show the text of a
// message: it is decrypted here, in this page, and goes nowhere else.

export type NoteKind = "msg" | "missed" | "party" | "friend" | "plan" | "device" | "request";
export interface Note {
  /** one banner per key: a newer one of the same chat replaces the earlier one */
  key: string;
  kind: NoteKind;
  /** whose picture: a user or group id */
  who: string;
  title: string;
  line: string;
  href?: string;
  group?: boolean;
}
export interface Shown extends Note { at: number; left: number; n: number }

export const banners = $state({ list: [] as Shown[] });
/** how long one stays while nobody looks at it closely; things that want an answer stay longer */
const LIFE = (kind: NoteKind) => (kind === "msg" || kind === "friend" ? 6000 : 9000);

let seq = 0;
export function banner(note: Note) {
  banners.list = [{ ...note, at: Date.now(), left: LIFE(note.kind), n: ++seq }, ...banners.list.filter((x) => x.key !== note.key)].slice(0, 4);
}
export const dismissBanner = (key: string) => { banners.list = banners.list.filter((x) => x.key !== key); };
export const clearBanners = () => { banners.list = []; };
