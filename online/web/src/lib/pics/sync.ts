// Fetches what is new, keeps it sealed, and hands out the pictures. No framework, so that it can be tested.
import { isPackRef, openPack, type Index, type Pic } from "./pack";
import type { Kept } from "./store";

export interface Set_ { device: string; blob: string; pub: string }

export interface Wire {
  /** the lists made for this device */
  sets(): Promise<{ device: string; blob: string }[]>;
  pack(device: string, id: string): Promise<Uint8Array>;
  /** the key of one of my own approved devices */
  pubOf(device: string): string | undefined;
  openList(blob: string, pub: string): Index;
}

/** the pictures of everything listed, from what is kept here and, where `wire` says so, from the server */
export async function collect(user: string, kept: Kept, wire: Wire, online: boolean): Promise<Map<string, Pic[]>> {
  const listKey = "sets:" + user;
  let sets = (await kept.get<Set_[]>(listKey)) ?? [];
  if (online) {
    sets = (await wire.sets()).flatMap((s) => {
      const pub = wire.pubOf(s.device);
      return pub ? [{ ...s, pub }] : [];
    });
  }
  const out = new Map<string, Pic[]>();
  const wanted = new Set<string>();
  for (const set of sets) {
    let list: Index;
    try { list = wire.openList(set.blob, set.pub); } catch { continue; } // sealed for an older key of this browser
    if (list?.t !== "pics" || !Array.isArray(list.packs)) continue;
    for (const ref of list.packs.filter(isPackRef).slice(0, 30)) {
      const key = "pack:" + ref.id;
      wanted.add(key);
      try {
        let bytes = await kept.get<Uint8Array>(key);
        const fresh = !bytes;
        if (!bytes) {
          if (!online) continue;
          bytes = await wire.pack(set.device, ref.id);
        }
        out.set(ref.id, openPack(bytes, ref.k));
        if (fresh) await kept.put(key, bytes);
      } catch { /* the next time */ }
    }
  }
  if (online) {
    await kept.put(listKey, sets);
    for (const key of await kept.keys()) if (key.startsWith("pack:") && !wanted.has(key)) await kept.del(key);
  }
  return out;
}

export const nameKey = (name: string) => name.trim().toLowerCase();
