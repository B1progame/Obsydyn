// Movement, collision and score. No drawing, no sound: what happened comes back as events.
import { REACH, NEAR, clearance, baseSpeed, makeCourse, type Course, type Item } from "./course";

export type Event =
  | { type: "gate"; pure: boolean; x: number; y: number; flow: number; points: number }
  | { type: "miss" }
  | { type: "near"; x: number; y: number; points: number }
  | { type: "crash"; x: number; y: number };

export type Run = {
  course: Course; next: number;
  d: number; t: number; speed: number;
  x: number; y: number; vx: number; vy: number;
  tx: number; ty: number;
  flow: number; bonus: number; gates: number; pures: number; dead: boolean;
};

export function newRun(seed: number): Run {
  const course = makeCourse(seed);
  course.until(260);
  return { course, next: 0, d: 0, t: 0, speed: baseSpeed(0), x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, flow: 0, bonus: 0, gates: 0, pures: 0, dead: false };
}

export const mult = (flow: number) => Math.min(8, 1 + Math.floor(flow / 3));
export const score = (run: Run) => Math.floor(run.d) + run.bonus;

export function aim(run: Run, x: number, y: number) {
  const out = Math.hypot(x, y);
  const k = out > REACH ? REACH / out : 1;
  run.tx = x * k; run.ty = y * k;
}

export const STEP = 1 / 120;
const FOLLOW = 0.055; // seconds; short, so the shard feels glued to the thumb

export function step(run: Run, out: Event[] = [], dt = STEP): Event[] {
  if (run.dead) return out;
  const x0 = run.x, y0 = run.y, d0 = run.d;
  const k = 1 - Math.exp(-dt / FOLLOW);
  run.x += (run.tx - run.x) * k;
  run.y += (run.ty - run.y) * k;
  run.vx = (run.x - x0) / dt; run.vy = (run.y - y0) / dt;
  run.speed = baseSpeed(run.d) + (mult(run.flow) - 1) * 0.9;
  run.d += run.speed * dt; run.t += dt;
  run.course.until(run.d + 240);
  const items = run.course.items;
  while (run.next < items.length && items[run.next].d <= run.d) {
    const it: Item = items[run.next++];
    const a = (it.d - d0) / (run.d - d0);
    const px = x0 + (run.x - x0) * a, py = y0 + (run.y - y0) * a;
    if (it.kind === "gate") {
      const off = Math.hypot(px - it.x, py - it.y);
      if (off <= it.r) {
        const pure = off <= it.r * 0.42;
        run.flow += pure ? 2 : 1;
        run.gates++; if (pure) run.pures++;
        const points = (pure ? 100 : 50) * mult(run.flow);
        run.bonus += points;
        out.push({ type: "gate", pure, x: it.x, y: it.y, flow: run.flow, points });
      } else {
        if (run.flow) out.push({ type: "miss" });
        run.flow = 0;
      }
      continue;
    }
    const c = clearance(it, px, py);
    if (c < 0) {
      run.dead = true;
      run.d = it.d; run.x = px; run.y = py;
      out.push({ type: "crash", x: px, y: py });
      return out;
    }
    if (c < NEAR) {
      const points = 25 * mult(run.flow);
      run.bonus += points; run.flow++;
      out.push({ type: "near", x: px, y: py, points });
    }
  }
  return out;
}
