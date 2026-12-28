// What is kept of the pictures: the packs and lists exactly as they came, sealed. Its own database.
export interface Kept {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  keys(): Promise<string[]>;
  clear(): Promise<void>;
}

export function idbKept(name = "obsydyn-pics"): Kept {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise((done, fail) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  }));
  async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const tx = (await open()).transaction("kv", mode);
    const req = work(tx.objectStore("kv"));
    return new Promise((done, fail) => {
      tx.oncomplete = () => done(req.result as T);
      tx.onerror = tx.onabort = () => fail(tx.error);
    });
  }
  return {
    get: (k) => run("readonly", (s) => s.get(k)),
    put: (k, v) => run("readwrite", (s) => s.put(v, k)),
    del: (k) => run("readwrite", (s) => s.delete(k)),
    keys: () => run<IDBValidKey[]>("readonly", (s) => s.getAllKeys()).then((a) => a.map(String)),
    clear: () => run("readwrite", (s) => s.clear()),
  };
}

export function memoryKept(): Kept & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>();
  return {
    data,
    get: async <T>(k: string) => data.get(k) as T | undefined,
    put: async (k, v) => void data.set(k, v),
    del: async (k) => void data.delete(k),
    keys: async () => [...data.keys()],
    clear: async () => data.clear(),
  };
}
