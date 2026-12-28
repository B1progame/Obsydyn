// What a message says about its media, and the checks on it. Everything here arrives from another person, so
// nothing is taken on trust: unknown kinds, sizes and shapes are dropped, names are never used at all.

export const CHUNK = 32 * 1024;
export const SEG_CHUNKS = 32;
export const SEGMENT = CHUNK * SEG_CHUNKS;
export const TAG = 16;
export const MAX_ITEMS = 10;
export const MAX_SIDE = 8192;
export const MAX_PIXELS = 40_000_000;
/** the whole sealed payload of a message: one copy may be 16 KiB of base64 on the server */
export const MAX_PAYLOAD = 11_000;

export type Kind = "photo" | "video" | "gif";
export const MIMES: Record<Kind, readonly string[]> = {
  photo: ["image/jpeg", "image/webp"],
  gif: ["image/gif"],
  video: ["video/mp4", "video/quicktime", "video/webm"],
};
export const MAX_BYTES: Record<Kind, number> = { photo: 15 * 1024 * 1024, gif: 15 * 1024 * 1024, video: 210 * 1024 * 1024 };

/** a tiny picture as plain colour values, so that no image decoder sees what somebody else made up */
export interface Preview { w: number; h: number; d: string }
export interface MediaItem {
  id: string;
  kind: Kind;
  mime: string;
  size: number;
  w: number;
  h: number;
  /** seconds, videos only */
  dur?: number;
  /** the file's own AES key */
  key: string;
  /** SHA-256 of the plain file */
  hash: string;
  preview?: Preview;
}

const ID = /^[A-Za-z0-9_-]{16,32}$/;
const B43 = /^[A-Za-z0-9_-]{43}$/;
const B64 = /^[A-Za-z0-9_-]*$/;
const int = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function parsePreview(v: unknown): Preview | undefined {
  if (!Array.isArray(v) || v.length !== 3) return undefined;
  const [w, h, d] = v;
  if (!int(w, 1, 32) || !int(h, 1, 32) || typeof d !== "string" || !B64.test(d) || d.length !== Math.ceil((w * h * 3 * 4) / 3)) return undefined;
  return { w, h, d };
}

export function parseItem(v: unknown): MediaItem | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const kind = o.k as Kind;
  if (kind !== "photo" && kind !== "video" && kind !== "gif") return null;
  if (typeof o.i !== "string" || !ID.test(o.i) || typeof o.m !== "string" || !MIMES[kind].includes(o.m)) return null;
  if (!int(o.s, 1, MAX_BYTES[kind]) || !int(o.w, 1, MAX_SIDE) || !int(o.h, 1, MAX_SIDE) || o.w * o.h > MAX_PIXELS) return null;
  if (typeof o.key !== "string" || !B43.test(o.key) || typeof o.x !== "string" || !B43.test(o.x)) return null;
  const item: MediaItem = { id: o.i, kind, mime: o.m, size: o.s, w: o.w, h: o.h, key: o.key, hash: o.x };
  if (kind === "video" && typeof o.d === "number" && o.d >= 0 && o.d < 86_400) item.dur = Math.round(o.d);
  const preview = parsePreview(o.p);
  if (preview) item.preview = preview;
  return item;
}

/** An album is all or nothing: one bad entry makes the whole list unusable. */
export function parseMedia(v: unknown): MediaItem[] | null {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_ITEMS) return null;
  const items = v.map(parseItem);
  if (items.some((i) => !i) || new Set(items.map((i) => i!.id)).size !== items.length) return null;
  return items as MediaItem[];
}

export const wireItem = (m: MediaItem) => ({
  i: m.id, k: m.kind, m: m.mime, s: m.size, w: m.w, h: m.h, ...(m.dur !== undefined ? { d: m.dur } : {}), key: m.key, x: m.hash,
  ...(m.preview ? { p: [m.preview.w, m.preview.h, m.preview.d] } : {}),
});

/** how large the preview of each of `n` items may be, so that the message stays within the server's limit */
export function previewSide(n: number, textBytes = 0): number {
  // about 260 bytes of each item are spoken for by its id, key, hash and numbers
  const room = (MAX_PAYLOAD - textBytes - 150) / Math.max(1, n) - 260;
  const side = Math.floor(Math.sqrt(Math.max(0, room) / 4));
  return side < 4 ? 0 : Math.min(24, side);
}

export const bytesOf = (s: string) => new TextEncoder().encode(s).length;

export const chunkCount = (size: number) => Math.ceil(size / CHUNK);
export const segmentCount = (size: number) => Math.ceil(size / SEGMENT);
export const chunkPlain = (size: number, i: number) => Math.min(CHUNK, size - i * CHUNK);
