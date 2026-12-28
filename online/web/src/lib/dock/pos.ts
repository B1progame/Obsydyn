// Where the bar may rest and what a finger on it means. Pure, so it can be tested.

export type Edge = "bottom" | "left" | "right";
export type Place = { edge: Edge; lift: number };
export const HOME: Place = { edge: "bottom", lift: 0 };
/** phones: how far above its usual spot the bar may rest */
export const LIFTS = [0, 48, 96];

export function parsePlace(raw: string | null): Place {
  try {
    const p = JSON.parse(raw ?? "") as Partial<Place>;
    return { edge: p.edge === "left" || p.edge === "right" ? p.edge : "bottom", lift: LIFTS.includes(p.lift as number) ? p.lift! : 0 };
  } catch { return { ...HOME }; }
}

export const snapLift = (px: number) => LIFTS.reduce((a, b) => (Math.abs(b - px) < Math.abs(a - px) ? b : a));

/** wide screens: the edge the finger is closest to, measured as a share of the screen */
export function snapEdge(x: number, y: number, width: number, height: number): Edge {
  const d: [Edge, number][] = [["bottom", (height - y) / height], ["left", x / width], ["right", (width - x) / width]];
  return d.sort((a, b) => a[1] - b[1])[0][0];
}

/** one step with the arrow keys (held with Shift) */
export function nudge(p: Place, key: string, wide: boolean): Place {
  if (key === "Home" || key === "Escape") return { ...HOME };
  if (wide) return { ...p, edge: key === "ArrowLeft" ? "left" : key === "ArrowRight" ? "right" : key === "ArrowDown" ? "bottom" : p.edge };
  const at = LIFTS.indexOf(p.lift) + (key === "ArrowUp" ? 1 : key === "ArrowDown" ? -1 : 0);
  return { ...p, lift: LIFTS[Math.max(0, Math.min(LIFTS.length - 1, at))] };
}

/** the item under the finger; `along` is measured from the start of the row of items */
export const itemAt = (along: number, size: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor(along / size)));

/** where the lens sits (in item widths), giving way like rubber past both ends */
export function lensAt(along: number, size: number, count: number): number {
  const raw = along / size - 0.5, max = count - 1;
  const soft = (over: number) => 0.6 * (1 - 1 / (1 + over));
  return raw < 0 ? -soft(-raw) : raw > max ? max + soft(raw - max) : raw;
}

/** letting go counts only on the bar: `off` is the distance beside it, `along` the distance on it */
export const onBar = (along: number, length: number, off: number) => off <= 36 && along >= -24 && along <= length + 24;
/** pulled far past one of the ends */
export const farPull = (along: number, length: number, limit = 110) => along < -limit || along > length + limit;
