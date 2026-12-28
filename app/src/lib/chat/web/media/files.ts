// A file is encrypted once, in chunks, with its own random key, and kept and sent like that. The key travels
// only inside the sealed message. The number of a chunk is its nonce (the key is never used for anything else)
// and is bound in together with the file's id and size, so chunks cannot be swapped, moved or cut off.
import { sha256 } from "@noble/hashes/sha2";
import { b64url, fromB64url } from "../crypto";
import { CHUNK, SEGMENT, SEG_CHUNKS, TAG, chunkCount, chunkPlain, segmentCount, type MediaItem } from "./types";
import type { MediaStore } from "./store";

type FileRef = Pick<MediaItem, "id" | "size" | "key" | "hash" | "mime">;

const importKey = (key: string) => crypto.subtle.importKey("raw", fromB64url(key) as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
const params = (id: string, size: number, index: number): AesGcmParams => {
  const iv = new Uint8Array(12);
  new DataView(iv.buffer).setUint32(8, index);
  return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(`${id}|${index}|${size}`) };
};

export const newId = () => b64url(crypto.getRandomValues(new Uint8Array(16)));

/** where a chunk lies inside its stored segment */
export function chunkSlice(segment: ArrayBuffer, size: number, index: number): Uint8Array {
  const at = (index % SEG_CHUNKS) * (CHUNK + TAG);
  return new Uint8Array(segment, at, chunkPlain(size, index) + TAG);
}
export const segmentBytes = (size: number, seg: number) => {
  const plain = Math.min(SEGMENT, size - seg * SEGMENT);
  return plain + Math.ceil(plain / CHUNK) * TAG;
};

/** Encrypts `file` into the store and returns what the message must say to get it back. */
export async function seal(store: MediaStore, file: Blob, id = newId()): Promise<{ key: string; hash: string; id: string; size: number }> {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await importKey(b64url(raw));
  const hash = sha256.create();
  for (let seg = 0; seg < segmentCount(file.size); seg++) {
    const plain = new Uint8Array(await file.slice(seg * SEGMENT, (seg + 1) * SEGMENT).arrayBuffer());
    hash.update(plain);
    const out = new Uint8Array(segmentBytes(file.size, seg));
    for (let i = 0, at = 0; i * CHUNK < plain.length; i++) {
      const piece = plain.subarray(i * CHUNK, (i + 1) * CHUNK);
      const ct = new Uint8Array(await crypto.subtle.encrypt(params(id, file.size, seg * SEG_CHUNKS + i), key, piece));
      out.set(ct, at);
      at += ct.length;
    }
    await store.putSegment(id, seg, out.buffer);
  }
  return { id, size: file.size, key: b64url(raw), hash: b64url(hash.digest()) };
}

/** The plain file again, only if every chunk and the whole of it are what the message said. */
export async function unseal(store: MediaStore, item: FileRef): Promise<Blob> {
  const key = await importKey(item.key);
  const hash = sha256.create();
  const parts: Blob[] = [];
  for (let seg = 0; seg < segmentCount(item.size); seg++) {
    const stored = await store.getSegment(item.id, seg);
    if (!stored || stored.byteLength !== segmentBytes(item.size, seg)) throw new Error("incomplete");
    const plain: Uint8Array[] = [];
    const last = Math.min(chunkCount(item.size), (seg + 1) * SEG_CHUNKS);
    for (let i = seg * SEG_CHUNKS; i < last; i++) {
      const p = new Uint8Array(await crypto.subtle.decrypt(params(item.id, item.size, i), key, chunkSlice(stored, item.size, i) as BufferSource));
      hash.update(p);
      plain.push(p);
    }
    parts.push(new Blob(plain as BlobPart[]));
  }
  if (b64url(hash.digest()) !== item.hash) throw new Error("wrong_hash");
  return new Blob(parts, { type: item.mime });
}
