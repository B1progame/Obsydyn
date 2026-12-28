// Proof that this browser holds its device key, and the recovery backup of that key.
import { x25519 } from "@noble/curves/ed25519";
import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";
import { b64url, fromB64url, type KeyPair } from "./crypto";
import { api } from "./api";

const enc = new TextEncoder();
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function proof(kp: KeyPair): Promise<{ cid: string; mac: string }> {
  const c = await api<{ cid: string; serverPub: string }>("POST", "/api/auth/device-challenge", {});
  const shared = x25519.getSharedSecret(kp.priv, fromB64url(c.serverPub));
  return { cid: c.cid, mac: hex(sha256(enc.encode(b64url(shared) + c.cid))) };
}

const ALPHABET = "BCDFGHJKLMNPQRSTVWXZ23456789";
/** 24 characters, about 115 bits: long enough that no password stretching is needed. */
export function recoveryCode(): string {
  const chars = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return chars.match(/.{4}/g)!.join("-");
}
const keyFrom = (code: string) => hkdf(sha256, enc.encode(code.toUpperCase().replace(/[^A-Z0-9]/g, "")), undefined, enc.encode("obsydyn recovery v1"), 32);

export function sealBackup(code: string, priv: Uint8Array): string {
  const nonce = crypto.getRandomValues(new Uint8Array(24));
  const ct = xchacha20poly1305(keyFrom(code), nonce).encrypt(priv);
  const out = new Uint8Array(24 + ct.length);
  out.set(nonce); out.set(ct, 24);
  return b64url(out);
}
/** Throws when the code is wrong. */
export function openBackup(code: string, blob: string): KeyPair {
  const raw = fromB64url(blob);
  const priv = xchacha20poly1305(keyFrom(code), raw.subarray(0, 24)).decrypt(raw.subarray(24));
  return { priv, pub: x25519.getPublicKey(priv) };
}
