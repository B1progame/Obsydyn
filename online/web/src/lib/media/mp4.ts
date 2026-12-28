// Takes the place where a video was made out of an MP4 or MOV file. The boxes that can carry it (udta with
// ©xyz, meta with com.apple.quicktime.location, the XMP uuid box) are renamed to "free" and filled with zeros.
// Nothing moves, so the offsets the players rely on stay right. The file is not read into memory as a whole.

const CONTAINERS = new Set(["moov", "trak", "mdia", "moof", "traf"]);
const WIPE = new Set(["udta", "meta", "©xyz", "loci"]);
const XMP = "be7acfcb97a942e89c71999491e3afac";

export async function scrubLocation(file: Blob): Promise<Blob> {
  const found: { at: number; head: number; end: number }[] = [];
  const read = async (at: number, n: number) => new Uint8Array(await file.slice(at, at + n).arrayBuffer());
  let boxes = 0;
  async function walk(from: number, to: number, depth: number): Promise<void> {
    let at = from;
    while (at + 8 <= to) {
      if (++boxes > 20_000) throw new Error("bad_video");
      const h = await read(at, 32);
      const view = new DataView(h.buffer, h.byteOffset, h.byteLength);
      let size = view.getUint32(0);
      const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
      let head = 8;
      if (size === 1) { if (h.length < 16) throw new Error("bad_video"); size = Number(view.getBigUint64(8)); head = 16; }
      else if (size === 0) size = to - at;
      if (size < head || at + size > to) {
        // some recorders leave a few stray bytes at the very end; inside a box it means the file is broken
        if (depth === 0 && boxes > 1) return;
        throw new Error("bad_video");
      }
      const xmp = type === "uuid" && [...h.subarray(head, head + 16)].map((x) => x.toString(16).padStart(2, "0")).join("") === XMP;
      if (WIPE.has(type) || xmp) found.push({ at, head, end: at + size });
      else if (CONTAINERS.has(type) && depth < 6) await walk(at + head, at + size, depth + 1);
      at += size;
    }
  }
  await walk(0, file.size, 0);
  if (!found.length) return file;
  const parts: BlobPart[] = [];
  const zeros = new Uint8Array(64 * 1024);
  let from = 0;
  for (const f of found) {
    parts.push(file.slice(from, f.at + 4), new TextEncoder().encode("free"), file.slice(f.at + 8, f.at + f.head));
    for (let left = f.end - f.at - f.head; left > 0; left -= zeros.length) parts.push(zeros.subarray(0, Math.min(left, zeros.length)).slice());
    from = f.end;
  }
  parts.push(file.slice(from));
  return new Blob(parts, { type: file.type });
}
