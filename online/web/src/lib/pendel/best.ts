// Best scores, kept on this device only. A friend's course is not a record of one's own.
// "pendel2": the waves score differently from the old swinging game, so its records stay apart.
export type Mode = "daily" | "endless" | "friend";
type Store = Pick<Storage, "getItem" | "setItem">;

export function load(mode: Mode, day: string, store: Store = localStorage): number {
  if (mode === "friend") return 0;
  try {
    const b = JSON.parse(store.getItem("pendel2.best." + mode) ?? "null") as { score: number; day: string } | null;
    return b && typeof b.score === "number" && (mode === "endless" || b.day === day) ? b.score : 0;
  } catch { return 0; }
}
export function keep(mode: Mode, day: string, score: number, store: Store = localStorage): boolean {
  if (mode === "friend" || score <= load(mode, day, store)) return false;
  try { store.setItem("pendel2.best." + mode, JSON.stringify({ score, day })); } catch { /* private mode: not remembered */ }
  return true;
}
