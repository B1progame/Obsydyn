// The device identity key lives only in this browser. The private key is stored encrypted with a
// non-extractable AES-GCM key (also kept in IndexedDB), so a copied profile file or an XSS that can read
// IndexedDB still cannot export a usable raw key without running code in this origin.
import { type KeyPair, generateKeyPair } from "./crypto";

const DB = "obsydyn-online";
const STORE = "kv";

function idb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

async function get<T>(k: string): Promise<T | undefined> {
  const db = await idb();
  return new Promise((res, rej) => {
    const q = db.transaction(STORE).objectStore(STORE).get(k);
    q.onsuccess = () => res(q.result as T | undefined);
    q.onerror = () => rej(q.error);
  });
}

async function put(k: string, v: unknown): Promise<void> {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(v, k);
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
  });
}

interface Stored { wrap: CryptoKey; iv: Uint8Array; ct: ArrayBuffer; pub: Uint8Array }

let cached: KeyPair | null = null;
let loading: Promise<KeyPair> | null = null;

export async function deviceKey(): Promise<KeyPair> {
  if (cached) return cached;
  // two tabs opened together must end up with the same key, not each with its own
  const once = () => navigator.locks ? navigator.locks.request("obsydyn-device-key", readOrMake) as unknown as Promise<KeyPair> : readOrMake();
  return (loading ??= once().finally(() => { loading = null; }));
}

async function readOrMake(): Promise<KeyPair> {
  const s = await get<Stored>("device");
  if (s) {
    const priv = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: s.iv as BufferSource }, s.wrap, s.ct));
    cached = { priv, pub: s.pub };
    return cached;
  }
  return storeKey(generateKeyPair());
}

/** Also used when a recovery backup is restored. */
export async function storeKey(kp: KeyPair): Promise<KeyPair> {
  const wrap = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, wrap, kp.priv as BufferSource);
  await put("device", { wrap, iv, ct, pub: kp.pub } satisfies Stored);
  cached = kp;
  return kp;
}

export async function forgetDeviceKey(): Promise<void> {
  cached = null;
  const db = await idb();
  await new Promise<void>((res) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete("device");
    tx.oncomplete = () => res();
  });
}
