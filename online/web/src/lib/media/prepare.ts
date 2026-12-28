// From a picked, taken or dropped file to what gets sent: photos are drawn anew (which leaves place, camera
// and time behind), GIFs lose their comment blocks, videos lose the place they were made at.
import { b64url, fromB64url } from "../crypto";
import { scrubLocation } from "./mp4";
import { cleanGif, pngSize, sniff } from "./sniff";
import { MAX_BYTES, MAX_PIXELS, MAX_SIDE, type Kind, type Preview } from "./types";

export const PHOTO_SIDE = 2560;

export interface Prepared {
  file: Blob;
  kind: Kind;
  mime: string;
  w: number;
  h: number;
  dur?: number;
  /** draws the tiny colour grid; `side` comes from how many items the message has */
  preview(side: number): Preview | undefined;
}
export class PrepareError extends Error { constructor(public code: "type" | "tooBig") { super(code); } }

export function fit(w: number, h: number, max: number): [number, number] {
  const k = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))];
}

const canvas = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });

function grid(source: CanvasImageSource, w: number, h: number, side: number): Preview | undefined {
  if (!side) return undefined;
  const [pw, ph] = fit(w, h, side).map((v) => Math.max(2, v));
  const c = canvas(pw, ph).getContext("2d", { willReadFrequently: true });
  if (!c) return undefined;
  c.drawImage(source, 0, 0, pw, ph);
  const rgba = c.getImageData(0, 0, pw, ph).data;
  const rgb = new Uint8Array(pw * ph * 3);
  for (let i = 0; i < pw * ph; i++) rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
  return { w: pw, h: ph, d: b64url(rgb) };
}

/** the preview as a small picture of our own making */
export function paintPreview(target: HTMLCanvasElement, p: Preview) {
  const rgb = fromB64url(p.d);
  if (rgb.length !== p.w * p.h * 3) return;
  target.width = p.w; target.height = p.h;
  const c = target.getContext("2d");
  if (!c) return;
  const img = c.createImageData(p.w, p.h);
  for (let i = 0; i < p.w * p.h; i++) img.data.set([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], 255], i * 4);
  c.putImageData(img, 0, 0);
}

async function photo(file: Blob): Promise<Prepared> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new PrepareError("type"); });
  if (bitmap.width * bitmap.height > MAX_PIXELS * 2) { bitmap.close(); throw new PrepareError("tooBig"); }
  const [w, h] = fit(bitmap.width, bitmap.height, PHOTO_SIDE);
  const c = canvas(w, h);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000"; // what was see-through must not end up undefined in a JPEG
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const make = (type: string) => new Promise<Blob | null>((done) => c.toBlob(done, type, 0.85));
  let out = await make("image/webp");
  if (!out || out.type !== "image/webp") out = await make("image/jpeg");
  if (!out) throw new PrepareError("type");
  return { file: out, kind: "photo", mime: out.type, w, h, preview: (side) => grid(c, w, h, side) };
}

/** width, length and a poster picture, or nothing where this browser cannot play the file */
function look(file: Blob): Promise<{ w: number; h: number; dur: number; poster: HTMLCanvasElement | null }> {
  return new Promise((res, rej) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    v.muted = true; v.playsInline = true; v.preload = "auto";
    let done = false;
    const end = (poster: HTMLCanvasElement | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      const out = { w: v.videoWidth, h: v.videoHeight, dur: Number.isFinite(v.duration) ? v.duration : 0, poster };
      v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url);
      out.w && out.h ? res(out) : rej(new PrepareError("type"));
    };
    const shot = () => {
      const [w, h] = fit(v.videoWidth || 1, v.videoHeight || 1, 640);
      const c = canvas(w, h);
      try { c.getContext("2d")!.drawImage(v, 0, 0, w, h); end(c); } catch { end(null); }
    };
    const timer = setTimeout(() => end(null), 8000);
    v.onerror = () => end(null);
    v.onloadeddata = () => { v.onseeked = shot; v.currentTime = Math.min(0.1, (v.duration || 1) / 2); };
    v.src = url;
    v.load();
  });
}

export async function prepare(file: Blob): Promise<Prepared> {
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  const png = pngSize(head);
  // HEIC and anything else the browser itself can decode is drawn anew as a photo
  const heic = head.length > 12 && String.fromCharCode(...head.subarray(4, 8)) === "ftyp" && /^(heic|heix|mif1|msf1|avif)/.test(String.fromCharCode(...head.subarray(8, 12)));
  if (png) {
    if (png[0] > MAX_SIDE * 2 || png[1] > MAX_SIDE * 2 || png[0] * png[1] > MAX_PIXELS * 2) throw new PrepareError("tooBig");
    return photo(file);
  }
  if (heic) return photo(file);
  if (String.fromCharCode(head[0], head[1], head[2]) === "GIF") {
    if (file.size > MAX_BYTES.gif) throw new PrepareError("tooBig");
    const all = new Uint8Array(await file.arrayBuffer());
    const clean = cleanGif(all);
    const info = clean && sniff(clean);
    if (!clean || !info) throw new PrepareError("type");
    const out = new Blob([clean as BlobPart], { type: "image/gif" });
    const bitmap = await createImageBitmap(out).catch(() => null);
    const c = canvas(info.w!, info.h!);
    if (bitmap) c.getContext("2d")!.drawImage(bitmap, 0, 0);
    bitmap?.close();
    return { file: out, kind: "gif", mime: "image/gif", w: info.w!, h: info.h!, preview: (side) => grid(c, info.w!, info.h!, side) };
  }
  const info = sniff(head);
  if (!info) {
    // a JPEG whose size stands behind a very large metadata block
    if (head[0] === 0xff && head[1] === 0xd8) return photo(file);
    throw new PrepareError("type");
  }
  if (info.kind === "photo") return photo(file);
  if (file.size > MAX_BYTES.video) throw new PrepareError("tooBig");
  const typed = new Blob([file], { type: info.mime });
  const clean = info.mime === "video/webm" ? typed : await scrubLocation(typed).catch(() => { throw new PrepareError("type"); });
  const seen = await look(clean);
  const [w, h] = fit(seen.w, seen.h, MAX_SIDE);
  return { file: clean, kind: "video", mime: info.mime, w, h, dur: seen.dur, preview: (side) => (seen.poster ? grid(seen.poster, seen.poster.width, seen.poster.height, side) : undefined) };
}

/** true or false where the browser says what the connection is, undefined where it does not (iPhone) */
export function onMobileData(): boolean | undefined {
  const c = (navigator as unknown as { connection?: { type?: string; saveData?: boolean } }).connection;
  if (c?.saveData) return true;
  return c?.type ? c.type === "cellular" : undefined;
}
