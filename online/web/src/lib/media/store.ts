// The media kept on this device: one record per file and its encrypted segments (see files.ts), in their own
// database. What is stored is useless without the key from the message, which lies sealed in msgstore.

export interface FileRec {
  id: string;
  /** the account it belongs to */
  owner: string;
  /** the chat it belongs to, as this device names it */
  conv: string;
  /** made here ("out") or received ("in") */
  dir: "out" | "in";
  size: number;
  /** segments that are here, counted from the start */
  have: number;
  /** the whole file is here and has been checked */
  done: boolean;
  at: number;
  /** own files: devices of other people that have not fetched it yet */
  pending?: string[];
}

export interface Backend {
  get(key: string): Promise<unknown>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
  clear(): Promise<void>;
}

export function memoryBackend(): Backend & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async (k) => data.get(k),
    put: async (k, v) => { data.set(k, v); },
    del: async (k) => { data.delete(k); },
    keys: async (p) => [...data.keys()].filter((k) => k.startsWith(p)),
    clear: async () => data.clear(),
  };
}

export function idbBackend(name = "obsydyn-media"): Backend {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise((res, rej) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result);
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
    keys: async (p) => (await run("readonly", (s) => s.getAllKeys(IDBKeyRange.bound(p, p + "\uffff")))).map(String),
    clear: async () => { await run("readwrite", (s) => s.clear()); },
  };
}

export function createMediaStore(backend: Backend) {
  const rec = (id: string) => "f:" + id;
  const seg = (id: string, i: number) => `s:${id}:${i}`;
  const store = {
    get: (id: string) => backend.get(rec(id)) as Promise<FileRec | undefined>,
    put: (r: FileRec) => backend.put(rec(r.id), r),
    getSegment: (id: string, i: number) => backend.get(seg(id, i)) as Promise<ArrayBuffer | undefined>,
    putSegment: (id: string, i: number, data: ArrayBuffer) => backend.put(seg(id, i), data),
    async remove(id: string) {
      await backend.del(rec(id));
      for (const k of await backend.keys(`s:${id}:`)) await backend.del(k);
    },
    async all(): Promise<FileRec[]> {
      const out: FileRec[] = [];
      for (const k of await backend.keys("f:")) { const r = (await backend.get(k)) as FileRec | undefined; if (r) out.push(r); }
      return out;
    },
    /** bytes of plain files that are (partly) here */
    async used(owner: string): Promise<number> {
      return (await store.all()).filter((r) => r.owner === owner).reduce((n, r) => n + (r.done ? r.size : Math.min(r.size, r.have * 1024 * 1024)), 0);
    },
    /** older than `days` goes; so does everything another account left behind */
    async tidy(owner: string, days: number, now = Date.now()) {
      for (const r of await store.all()) if (r.owner !== owner || (days > 0 && r.at < now - days * 86400_000)) await store.remove(r.id);
    },
    wipe: () => backend.clear(),
  };
  return store;
}
export type MediaStore = ReturnType<typeof createMediaStore>;
