// End-to-end crypto helpers. Everything the server stores or relays is produced here.
//
// Box v1 (one per recipient device):
//   byte 0      = 0x01 version
//   bytes 1..32 = ephemeral X25519 public key
//   bytes 33..56 = XChaCha20-Poly1305 nonce (24 bytes, random)
//   rest        = ciphertext || tag
// key = HKDF-SHA256( DH(eph, rcpt) || DH(senderStatic, rcpt),  salt = eph||senderPub||rcptPub,  info = "obsydyn-online/v1/box" )
// The static-static DH authenticates the sender (only the holder of the sender's private key can derive the key),
// the ephemeral DH means a captured sender key alone cannot decrypt old boxes sent by that sender.
// Plaintext is length-prefixed and padded to a multiple of 64 bytes to hide exact message lengths.
import { x25519 } from "@noble/curves/ed25519";
import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";
import { sha512 } from "@noble/hashes/sha2";

const VERSION = 1;
const INFO = new TextEncoder().encode("obsydyn-online/v1/box");

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromB64url(s: string): Uint8Array {
  const p = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(p);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface KeyPair { priv: Uint8Array; pub: Uint8Array }

export function generateKeyPair(): KeyPair {
  const priv = x25519.utils.randomPrivateKey();
  return { priv, pub: x25519.getPublicKey(priv) };
}

function deriveKey(eph: Uint8Array, shared1: Uint8Array, shared2: Uint8Array, senderPub: Uint8Array, rcptPub: Uint8Array): Uint8Array {
  const ikm = new Uint8Array(64);
  ikm.set(shared1, 0);
  ikm.set(shared2, 32);
  const salt = new Uint8Array(96);
  salt.set(eph, 0);
  salt.set(senderPub, 32);
  salt.set(rcptPub, 64);
  return hkdf(sha256, ikm, salt, INFO, 32);
}

function pad(data: Uint8Array): Uint8Array {
  const total = Math.ceil((data.length + 4) / 64) * 64;
  const out = new Uint8Array(total);
  new DataView(out.buffer).setUint32(0, data.length);
  out.set(data, 4);
  return out;
}

function unpad(p: Uint8Array): Uint8Array {
  if (p.length < 4) throw new Error("bad padding");
  const n = new DataView(p.buffer, p.byteOffset, p.byteLength).getUint32(0);
  if (n > p.length - 4) throw new Error("bad padding");
  return p.slice(4, 4 + n);
}

// The static-static secret is the same for every message between two devices. Working it out costs as much
// as the other key operations, so it is remembered in memory (never stored) under the private key object.
let shared = new WeakMap<Uint8Array, Map<string, Uint8Array>>();
export const forgetSharedSecrets = () => { shared = new WeakMap(); };
function staticSecret(priv: Uint8Array, pub: Uint8Array): Uint8Array {
  let mine = shared.get(priv);
  if (!mine) shared.set(priv, (mine = new Map()));
  const k = b64url(pub);
  let s = mine.get(k);
  if (!s) mine.set(k, (s = x25519.getSharedSecret(priv, pub)));
  return s;
}

export function seal(plaintext: Uint8Array, sender: KeyPair, rcptPub: Uint8Array): string {
  const eph = generateKeyPair();
  const key = deriveKey(eph.pub, x25519.getSharedSecret(eph.priv, rcptPub), staticSecret(sender.priv, rcptPub), sender.pub, rcptPub);
  const nonce = crypto.getRandomValues(new Uint8Array(24));
  const ct = xchacha20poly1305(key, nonce).encrypt(pad(plaintext));
  const out = new Uint8Array(1 + 32 + 24 + ct.length);
  out[0] = VERSION;
  out.set(eph.pub, 1);
  out.set(nonce, 33);
  out.set(ct, 57);
  return b64url(out);
}

export function open(blob: string, me: KeyPair, senderPub: Uint8Array): Uint8Array {
  const raw = fromB64url(blob);
  if (raw.length < 57 + 16 || raw[0] !== VERSION) throw new Error("bad box");
  const eph = raw.slice(1, 33);
  const nonce = raw.slice(33, 57);
  const key = deriveKey(eph, x25519.getSharedSecret(me.priv, eph), staticSecret(me.priv, senderPub), senderPub, me.pub);
  return unpad(xchacha20poly1305(key, nonce).decrypt(raw.slice(57)));
}

export const sealJson = (obj: unknown, sender: KeyPair, rcptPub: string) =>
  seal(new TextEncoder().encode(JSON.stringify(obj)), sender, fromB64url(rcptPub));

export function openJson<T = unknown>(blob: string, me: KeyPair, senderPub: string): T {
  return JSON.parse(new TextDecoder().decode(open(blob, me, fromB64url(senderPub)))) as T;
}

/** Fingerprint of a user: hash over all their device public keys, sorted. */
export function userFingerprint(devicePubs: string[]): Uint8Array {
  const sorted = [...devicePubs].sort();
  return sha512(new TextEncoder().encode("obsydyn-fp-v1|" + sorted.join("|")));
}

/** Own messages and safety numbers use approved devices only, the same set the other side sees. */
export const approvedOnly = <T extends { approved?: number | boolean }>(devices: T[]): T[] => devices.filter((d) => d.approved !== 0 && d.approved !== false);
/** 60 digits in 12 groups of 5, identical on both sides, order independent. */
export function safetyNumber(mine: string[], theirs: string[]): string {
  const a = userFingerprint(mine);
  const b = userFingerprint(theirs);
  const [x, y] = b64url(a) < b64url(b) ? [a, b] : [b, a];
  const joined = new Uint8Array(x.length + y.length);
  joined.set(x);
  joined.set(y, x.length);
  let h = sha512(joined);
  for (let i = 0; i < 1000; i++) h = sha512(h);
  const groups: string[] = [];
  for (let i = 0; i < 12; i++) {
    const n = ((h[i * 5] << 24) | (h[i * 5 + 1] << 16) | (h[i * 5 + 2] << 8) | h[i * 5 + 3]) >>> 0;
    groups.push(String((n * 256 + h[i * 5 + 4]) % 100000).padStart(5, "0"));
  }
  return groups.join(" ");
}

/**
 * Short check for a single key (a new device, an app link): 12 digits.
 * The first six are what older versions show, so old and new can still be compared. Six alone were too few:
 * a key with the same six digits is found by trying about a million keys.
 */
export function shortCheck(pub: string): string {
  const h = sha256(fromB64url(pub));
  const six = (i: number) => String((((h[i] << 24) | (h[i + 1] << 16) | (h[i + 2] << 8) | h[i + 3]) >>> 0) % 1000000).padStart(6, "0");
  return (six(0) + six(4)).match(/.{3}/g)!.join(" ");
}

export async function sha256Hex(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
