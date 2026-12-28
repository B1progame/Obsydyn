// Turns a chosen photo into a small square picture. It is drawn onto a canvas and encoded again, so nothing
// of the file travels along: no place, no camera, no date.

export const OUT_SIZE = 256;
export const MAX_BYTES = 40 * 1024;

export interface Crop {
  /** 1 = the shorter side fills the square */
  zoom: number;
  /** centre of the square in picture pixels */
  x: number;
  y: number;
}

/** the file types taken, told apart by their first bytes; anything else (SVG included) is turned away */
export async function isPhoto(file: Blob): Promise<boolean> {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = String.fromCharCode(...b);
  return (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) // JPEG
    || (b[0] === 0x89 && ascii.slice(1, 4) === "PNG")
    || (ascii.slice(0, 4) === "RIFF" && ascii.slice(8, 12) === "WEBP")
    || (ascii.slice(4, 8) === "ftyp" && /^(heic|heix|heim|heis|hevc|mif1|msf1)/.test(ascii.slice(8, 12)));
}

/** null when this browser cannot read it (HEIC outside Safari, a broken file) */
export async function openPhoto(file: Blob): Promise<HTMLImageElement | null> {
  if (!(await isPhoto(file))) return null;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { URL.revokeObjectURL(url); return null; }
  return img.naturalWidth && img.naturalHeight ? img : null;
}

/** keeps the square inside the picture */
export function clamp(c: Crop, width: number, height: number): Crop {
  const zoom = Math.min(4, Math.max(1, c.zoom));
  const half = Math.min(width, height) / zoom / 2;
  return { zoom, x: Math.min(width - half, Math.max(half, c.x)), y: Math.min(height - half, Math.max(half, c.y)) };
}

export function draw(canvas: HTMLCanvasElement, img: HTMLImageElement, c: Crop) {
  const g = canvas.getContext("2d")!;
  const side = Math.min(img.naturalWidth, img.naturalHeight) / c.zoom;
  // JPEG has no transparency, so there is always a ground
  g.fillStyle = "#15161a";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = "high";
  g.drawImage(img, c.x - side / 2, c.y - side / 2, side, side, 0, 0, canvas.width, canvas.height);
}

const blobOf = (canvas: HTMLCanvasElement, type: string, q: number) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, q));

export async function encode(img: HTMLImageElement, c: Crop): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = OUT_SIZE;
  draw(canvas, img, c);
  for (const q of [0.86, 0.75, 0.62, 0.48, 0.34, 0.2]) {
    let out = await blobOf(canvas, "image/webp", q);
    // a browser that cannot write WebP hands back PNG instead of saying so
    if (out?.type !== "image/webp") out = await blobOf(canvas, "image/jpeg", q);
    if (out && out.size <= MAX_BYTES) return out;
  }
  throw new Error("too_large");
}

export async function base64url(blob: Blob): Promise<string> {
  let s = "";
  for (const b of new Uint8Array(await blob.arrayBuffer())) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
