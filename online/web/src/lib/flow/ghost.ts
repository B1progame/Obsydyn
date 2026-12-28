// The best run, kept on this device only: score and a sparse trace of where the shard was.
export const EVERY = 3; // metres between two samples
const SCALE = 25; // 1/25 m resolution fits a signed byte

export type Best = { score: number; day: string; trace: string };

export function record(trace: number[], d: number, x: number, y: number) {
  while (trace.length / 2 <= d / EVERY && trace.length < 16000) trace.push(Math.round(x * SCALE), Math.round(y * SCALE));
}
export const pack = (trace: number[]) => btoa(String.fromCharCode(...new Uint8Array(Int8Array.from(trace).buffer)));
export function unpack(text: string): Int8Array {
  try { return new Int8Array(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer); } catch { return new Int8Array(0); }
}
/** where the ghost was at distance d, or null once its run is over */
export function at(trace: Int8Array, d: number): [number, number] | null {
  const f = d / EVERY, i = Math.floor(f), n = trace.length / 2;
  if (i < 0 || i >= n - 1) return null;
  const k = f - i;
  return [(trace[i * 2] + (trace[i * 2 + 2] - trace[i * 2]) * k) / SCALE, (trace[i * 2 + 1] + (trace[i * 2 + 3] - trace[i * 2 + 1]) * k) / SCALE];
}

type Store = Pick<Storage, "getItem" | "setItem">;
const key = (mode: string) => "flow.best." + mode;
export function load(mode: "daily" | "endless", day: string, store: Store = localStorage): Best | null {
  try {
    const b = JSON.parse(store.getItem(key(mode)) ?? "null") as Best | null;
    return b && typeof b.score === "number" && (mode === "endless" || b.day === day) ? b : null;
  } catch { return null; }
}
export function keep(mode: "daily" | "endless", day: string, score: number, trace: number[], store: Store = localStorage): boolean {
  const old = load(mode, day, store);
  if (old && old.score >= score) return false;
  try { store.setItem(key(mode), JSON.stringify({ score, day, trace: mode === "daily" ? pack(trace) : "" })); } catch { /* private mode: the run just is not remembered */ }
  return true;
}
