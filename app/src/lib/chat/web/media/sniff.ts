// What a file really is, read from its first bytes: the name and the declared type are not believed.
// Also the dimensions, so that a tiny file which unpacks to something gigantic is refused before a decoder
// sees it. SVG, HTML and everything else not listed here comes out as null.
import { MAX_PIXELS, MAX_SIDE, type Kind } from "./types";

export interface Sniffed { kind: Kind; mime: string; w?: number; h?: number; frames?: number }

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const be16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const le16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const le24 = (b: Uint8Array, at: number) => le16(b, at) | (b[at + 2] << 16);
const be32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

function jpegSize(b: Uint8Array): [number, number] | null {
  let at = 2;
  while (at + 9 < b.length) {
    if (b[at] !== 0xff) return null;
    const m = b[at + 1];
    if (m === 0xff) { at++; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { at += 2; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [be16(b, at + 7), be16(b, at + 5)];
    at += 2 + be16(b, at + 2);
  }
  return null;
}

function webpSize(b: Uint8Array): [number, number] | null {
  if (b.length < 30) return null;
  const tag = ascii(b, 12, 4);
  if (tag === "VP8X") return [le24(b, 24) + 1, le24(b, 27) + 1];
  if (tag === "VP8 ") return [le16(b, 26) & 0x3fff, le16(b, 28) & 0x3fff];
  if (tag === "VP8L" && b[20] === 0x2f) {
    const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  return null;
}

/** Walks the blocks of a GIF: size, number of pictures, and the parts that only carry metadata. */
export function gifInfo(b: Uint8Array): { w: number; h: number; frames: number; drop: [number, number][] } | null {
  if (b.length < 14 || (ascii(b, 0, 6) !== "GIF89a" && ascii(b, 0, 6) !== "GIF87a")) return null;
  const w = le16(b, 6), h = le16(b, 8);
  let at = 13 + (b[10] & 0x80 ? 3 * 2 ** ((b[10] & 7) + 1) : 0);
  let frames = 0;
  const drop: [number, number][] = [];
  const skipSubBlocks = () => { while (at < b.length && b[at] !== 0) at += b[at] + 1; at++; };
  while (at < b.length) {
    const start = at;
    const id = b[at++];
    if (id === 0x3b) return { w, h, frames, drop };
    if (id === 0x2c) {
      if (at + 9 > b.length) return null;
      const fw = le16(b, at + 4), fh = le16(b, at + 6), packed = b[at + 8];
      // a picture larger than the screen it belongs to is the usual way of blowing up a decoder
      if (fw > MAX_SIDE || fh > MAX_SIDE || fw * fh > MAX_PIXELS) return null;
      at += 9 + (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0) + 1;
      skipSubBlocks();
      frames++;
    } else if (id === 0x21) {
      const label = b[at++];
      const app = label === 0xff ? ascii(b, at + 1, 11) : "";
      skipSubBlocks();
      if (label === 0xfe || (label === 0xff && app !== "NETSCAPE2.0" && app !== "ANIMEXTS1.0")) drop.push([start, at]);
    } else return null;
  }
  return null; // no end mark: cut off
}

const HEIF = new Set(["heic", "heix", "heim", "heis", "hevc", "hevx", "mif1", "msf1", "avif", "avis"]);

/** `b` is the start of the file; a GIF is only judged in full when all of it is given */
export function sniff(b: Uint8Array): Sniffed | null {
  if (b.length < 12) return null;
  const sized = (kind: Kind, mime: string, d: [number, number] | null): Sniffed | null =>
    d && d[0] >= 1 && d[1] >= 1 && d[0] <= MAX_SIDE && d[1] <= MAX_SIDE && d[0] * d[1] <= MAX_PIXELS ? { kind, mime, w: d[0], h: d[1] } : null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return sized("photo", "image/jpeg", jpegSize(b));
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return sized("photo", "image/webp", webpSize(b));
  if (ascii(b, 0, 3) === "GIF") {
    const g = gifInfo(b);
    if (!g || !g.frames || g.frames > 1500 || g.w * g.h * g.frames > 600_000_000) return null;
    const s = sized("gif", "image/gif", [g.w, g.h]);
    return s && { ...s, frames: g.frames };
  }
  if (ascii(b, 4, 4) === "ftyp" && be32(b, 0) >= 8) {
    const brand = ascii(b, 8, 4);
    if (HEIF.has(brand)) return null;
    return { kind: "video", mime: brand === "qt  " ? "video/quicktime" : "video/mp4" };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: "video", mime: "video/webm" };
  return null;
}

/** a PNG is taken as input for a new photo (screenshots, pasted pictures) but never sent as it is */
export function pngSize(b: Uint8Array): [number, number] | null {
  if (b.length < 24 || b[0] !== 0x89 || ascii(b, 1, 3) !== "PNG" || ascii(b, 12, 4) !== "IHDR") return null;
  return [be32(b, 16), be32(b, 20)];
}

/** the GIF without comments and foreign application blocks (where cameras and editors leave their traces) */
export function cleanGif(b: Uint8Array): Uint8Array | null {
  const g = gifInfo(b);
  if (!g) return null;
  const parts: Uint8Array[] = [];
  let from = 0;
  for (const [a, z] of g.drop) { parts.push(b.subarray(from, a)); from = z; }
  parts.push(b.subarray(from));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
