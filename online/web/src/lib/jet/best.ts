// Results, kept on this device only, and the code under which a friend gets the same course and time.
export type Mode = "race" | "trial";
export interface Best { time: number; place: number }
type Store = Pick<Storage, "getItem" | "setItem">;

export function load(course: number, mode: Mode, store: Store = localStorage): Best | null {
  try {
    const b = JSON.parse(store.getItem(`jet.best.${course}.${mode}`) ?? "null") as Best | null;
    return b && Number.isFinite(b.time) && Number.isFinite(b.place) ? b : null;
  } catch { return null; }
}
/** a better place beats a better time */
export function keep(course: number, mode: Mode, result: Best, store: Store = localStorage): boolean {
  const old = load(course, mode, store);
  if (old && (result.place > old.place || (result.place === old.place && result.time >= old.time))) return false;
  try { store.setItem(`jet.best.${course}.${mode}`, JSON.stringify(result)); } catch { /* private mode: not remembered */ }
  return true;
}
/** how many courses are open: each one won opens the next */
export function open(store: Store = localStorage): number {
  let n = 1;
  while (n < 3 && load(n - 1, "race", store)?.place === 1) n++;
  return n;
}

/** course and time in one number of at most ten digits, as it travels at the end of a message */
export const dareSeed = (course: number, seconds: number) => (course + 1) * 10_000_000 + Math.min(9_999_999, Math.max(1, Math.round(seconds * 100)));
export function readSeed(seed: number): { course: number; time: number } | null {
  const course = Math.floor(seed / 10_000_000) - 1, cs = seed % 10_000_000;
  return course >= 0 && course < 3 && cs > 0 ? { course, time: cs / 100 } : null;
}
export function clock(seconds: number): string {
  const cs = Math.round(seconds * 100);
  return `${Math.floor(cs / 6000)}:${String(Math.floor(cs / 100) % 60).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}
