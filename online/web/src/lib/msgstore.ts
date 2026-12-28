// The messages this device already has, kept so that chats open at once and only newer ones are fetched.
// Everything is sealed with a non-extractable AES-GCM key that lives in the same IndexedDB (see keystore.ts
// for what that does and does not protect against). Records are filed per account. Sign-out, account
// deletion and an ended session empty the whole store, key included.

/** where the sealed records lie; a test brings its own */
export interface Shelf {
  get(k: string): Promise<unknown>;
  put(k: string, v: unknown): Promise<void>;
  del(k: string): Promise<void>;
  keys(): Promise<string[]>;
  clear(): Promise<void>;
}

const KEY = "\u0000key";

function idbShelf(): Shelf {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise((res, rej) => {
    const r = indexedDB.open("obsydyn-msgs", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    // iOS closes the line to a page it has put to sleep: the next use opens a new one
    r.onsuccess = () => { r.result.onclose = () => { db = null; }; res(r.result); };
    r.onerror = () => { db = null; rej(r.error); };
  }));
  const run = async <T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
    const tx = (await open()).transaction("kv", mode);
    const q = act(tx.objectStore("kv"));
    return new Promise((res, rej) => {
      tx.oncomplete = () => res(q.result);
      tx.onerror = tx.onabort = () => rej(tx.error);
    });
  };
  return {
    get: (k) => run("readonly", (s) => s.get(k)),
    put: async (k, v) => { await run("readwrite", (s) => s.put(v, k)); },
    del: async (k) => { await run("readwrite", (s) => s.delete(k)); },
    keys: async () => (await run("readonly", (s) => s.getAllKeys())).map(String),
    clear: async () => { await run("readwrite", (s) => s.clear()); },
  };
}

export function createStore(shelf: Shelf) {
  let key: Promise<CryptoKey> | null = null;
  /** counts the wipes: a write that began before one must not bring anything back */
  let generation = 0;
  let line: Promise<unknown> = Promise.resolve();
  /** one thing after the other, so that a later write never lands before an earlier one or before a wipe */
  const inTurn = <T>(job: () => Promise<T>): Promise<T> => {
    const next = line.then(job);
    line = next.catch(() => {});
    return next;
  };
  const sealKey = () => (key ??= (async () => {
    const have = (await shelf.get(KEY)) as CryptoKey | undefined;
    if (have) return have;
    const made = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    await shelf.put(KEY, made);
    return made;
  })().catch((e) => { key = null; throw e; }));
  const at = (account: string, name: string) => account + "|" + name;

  return {
    save(account: string, name: string, value: unknown): Promise<void> {
      const g = generation;
      const text = JSON.stringify(value); // taken now: the caller's object goes on changing
      return inTurn(async () => {
        if (g !== generation) return;
        const iv = crypto.getRandomValues(new Uint8Array(12));
        // the name is bound in, so one record cannot be passed off as another
        const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(at(account, name)) }, await sealKey(), new TextEncoder().encode(text));
        await shelf.put(at(account, name), { iv, ct });
      });
    },
    load<T>(account: string, name: string): Promise<T | undefined> {
      return inTurn(async () => {
        const r = (await shelf.get(at(account, name))) as { iv: Uint8Array; ct: ArrayBuffer } | undefined;
        if (!r) return undefined;
        // a database that does not answer is not a broken record: that rejects, and nothing is touched
        const k = await sealKey();
        try {
          const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: r.iv as BufferSource, additionalData: new TextEncoder().encode(at(account, name)) }, k, r.ct);
          return JSON.parse(new TextDecoder().decode(plain)) as T;
        } catch {
          return undefined; // left where it is; the next write of this name takes its place
        }
      });
    },
    drop: (account: string, name: string) => inTurn(() => shelf.del(at(account, name))),
    /** the names one account has; what other accounts left behind goes */
    names(account: string): Promise<string[]> {
      return inTurn(async () => {
        const mine: string[] = [];
        for (const k of await shelf.keys()) {
          if (k === KEY) continue;
          if (k.startsWith(account + "|")) mine.push(k.slice(account.length + 1));
          else await shelf.del(k);
        }
        return mine;
      });
    },
    wipe(): Promise<void> {
      generation++;
      return inTurn(async () => { key = null; await shelf.clear(); });
    },
  };
}

export type MsgStore = ReturnType<typeof createStore>;
/** null where there is no database (old private modes): the chat then simply works without keeping anything */
export const msgStore: MsgStore | null = typeof indexedDB === "undefined" ? null : createStore(idbShelf());
