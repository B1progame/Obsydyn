// A pack of game pictures, the other half of obsydyn-online/src/pics.rs.
import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { fromB64url } from "../crypto";

export const PACK_MAX = 256 * 1024;
export const GAMES_MAX = 400;
const AAD = new TextEncoder().encode("obsydyn-online/v1/pics");

export interface Pic { id: string; title: string; jpeg: Uint8Array }
export interface PackRef { id: string; k: string }
export interface Index { t: "pics"; v: 1; packs: PackRef[] }

export const isPackRef = (p: unknown): p is PackRef => !!p && /^[0-9a-f]{64}$/.test((p as PackRef).id) && typeof (p as PackRef).k === "string";

/** `nonce || ciphertext` of `[u32 length][[id, title, length]...][pictures]`. Throws when anything is off. */
export function openPack(bytes: Uint8Array, k: string): Pic[] {
  if (bytes.length < 44 || bytes.length > PACK_MAX) throw new Error("bad_pack");
  const plain = xchacha20poly1305(fromB64url(k), bytes.subarray(0, 24), AAD).decrypt(bytes.subarray(24));
  const len = new DataView(plain.buffer, plain.byteOffset, 4).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(plain.subarray(4, 4 + len))) as [string, string, number][];
  if (!Array.isArray(head) || head.length > GAMES_MAX) throw new Error("bad_pack");
  let at = 4 + len;
  return head.map(([id, title, n]) => {
    if (typeof id !== "string" || typeof title !== "string" || !Number.isInteger(n) || n < 0 || at + n > plain.length) throw new Error("bad_pack");
    const jpeg = plain.subarray(at, (at += n));
    return { id, title, jpeg };
  });
}
