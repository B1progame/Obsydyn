// The course: a pure function of the seed. Gates trace a path; crystal is only ever placed beside that path.
export const TUNNEL = 6, REACH = 4.4, SHIP = 0.34, STAGE_LEN = 700, NEAR = 0.55;

export type Item =
  | { kind: "gate"; d: number; x: number; y: number; r: number }
  | { kind: "bar"; d: number; x: number; y: number; ang: number; half: number; r: number; spin: number }
  | { kind: "iris"; d: number; x: number; y: number; hole: number };

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** local calendar day, so "today" means the player's today */
export const dayKey = (t = new Date()) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
export const dailySeed = (day: string) => hash("flow:" + day);

export const stageOf = (d: number) => Math.floor(Math.max(0, d) / STAGE_LEN) % 4;
export const baseSpeed = (d: number) => 24 + 30 * (1 - Math.exp(-Math.max(0, d) / 1800));

export function makeCourse(seed: number) {
  const rand = rng(seed), items: Item[] = [];
  let d = 24, x = 0, y = 0, n = 0;
  const between = (a: number, b: number) => a + rand() * (b - a);

  function extend() {
    const hard = 1 - Math.exp(-d / 1600); // 0 .. 1
    const gap = 36 + 8 * hard; // metres between two gates
    // the next gate is always reachable: sideways travel is bounded well below what the shard can do
    const stride = between(1.2, 2.6 + 1.8 * hard), turn = between(0, Math.PI * 2);
    let nx = x + Math.cos(turn) * stride, ny = y + Math.sin(turn) * stride;
    const out = Math.hypot(nx, ny), max = 3.2;
    if (out > max) { nx *= max / out; ny *= max / out; }
    const nd = d + gap;
    if (n >= 4) {
      const od = d + gap / 2, px = (x + nx) / 2, py = (y + ny) / 2;
      const roll = rand(), stage = stageOf(od);
      const clear = 1.25 - 0.5 * hard; // free room around the path
      if (roll < 0.24 && n >= 7) {
        const hole = 2.5 - 0.7 * hard;
        const off = between(0, hole - SHIP - Math.min(clear, hole - SHIP - 0.2)), a = between(0, Math.PI * 2);
        items.push({ kind: "iris", d: od, x: px + Math.cos(a) * off, y: py + Math.sin(a) * off, hole });
      } else {
        const count = roll > 0.82 - 0.2 * hard ? 2 : 1;
        const first = between(0, Math.PI);
        for (let i = 0; i < count; i++) {
          const r = between(0.38, 0.55);
          // the bar runs at angle `ang`; its line sits `off` away from the path, measured across the bar
          const ang = stage === 1 ? (i ? 0 : Math.PI / 2) : first + i * Math.PI / 2;
          const side = rand() < 0.5 ? -1 : 1;
          const off = r + SHIP + clear + between(0, 0.9);
          const bx = px - Math.sin(ang) * off * side, by = py + Math.cos(ang) * off * side;
          const spin = stage === 2 || (hard > 0.5 && rand() < 0.3) ? (rand() < 0.5 ? -1 : 1) * between(0.02, 0.05) : 0;
          items.push({ kind: "bar", d: od, x: bx, y: by, ang, half: TUNNEL, r, spin });
        }
      }
    }
    d = nd; x = nx; y = ny; n++;
    items.push({ kind: "gate", d, x, y, r: 1.55 - 0.3 * hard });
  }

  return {
    seed, items,
    /** make sure the course exists up to distance `to` */
    until(to: number) { while (d < to) extend(); return items; },
  };
}
export type Course = ReturnType<typeof makeCourse>;

/** distance from the shard's centre to the crystal; negative means they touch */
export function clearance(it: Item, px: number, py: number): number {
  if (it.kind === "iris") return it.hole - SHIP - Math.hypot(px - it.x, py - it.y);
  if (it.kind === "bar") {
    const cx = Math.cos(it.ang), cy = Math.sin(it.ang);
    const t = Math.max(-it.half, Math.min(it.half, (px - it.x) * cx + (py - it.y) * cy));
    return Math.hypot(px - it.x - cx * t, py - it.y - cy * t) - it.r - SHIP;
  }
  return Infinity;
}
