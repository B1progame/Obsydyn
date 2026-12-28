import { describe, expect, it } from "vitest";
import { makeCourse, clearance, dailySeed, dayKey, stageOf, NEAR, REACH, SHIP, type Item } from "./course";
import { newRun, step, aim, score, mult, STEP, type Event } from "./sim";
import { record, pack, unpack, at, keep, load, EVERY } from "./ghost";

const seeds = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);
const gates = (items: Item[]) => items.filter((i) => i.kind === "gate") as Extract<Item, { kind: "gate" }>[];

describe("seed", () => {
  it("gives the same course for the same seed", () => {
    expect(makeCourse(42).until(2000)).toEqual(makeCourse(42).until(2000));
    expect(makeCourse(42).until(600)).not.toEqual(makeCourse(43).until(600));
  });
  it("does not depend on how far ahead it was asked for", () => {
    const a = makeCourse(9); for (let d = 100; d <= 1500; d += 37) a.until(d);
    const b = makeCourse(9).until(1500);
    expect(a.items.slice(0, b.length)).toEqual(b.slice(0, a.items.length));
  });
  it("has one seed per day", () => {
    expect(dailySeed("2026-12-24")).toBe(dailySeed("2026-12-24"));
    expect(dailySeed("2026-12-24")).not.toBe(dailySeed("2026-12-25"));
    expect(dayKey(new Date(2026, 0, 5))).toBe("2026-01-05");
  });
  it("moves through four stages", () => {
    expect([0, 700, 1400, 2100, 2800].map(stageOf)).toEqual([0, 1, 2, 3, 0]);
  });
});

describe("fairness", () => {
  it("leaves the path between two gates free of crystal", () => {
    for (const seed of seeds) {
      const items = makeCourse(seed).until(4000);
      const g = gates(items);
      for (const o of items) {
        if (o.kind === "gate") continue;
        const b = g.findIndex((q) => q.d > o.d), from = g[b - 1], to = g[b];
        expect(clearance(o, (from.x + to.x) / 2, (from.y + to.y) / 2), `seed ${seed} at ${o.d}`).toBeGreaterThan(0.2);
      }
    }
  });
  it("keeps gates inside reach and never asks for a huge swerve", () => {
    for (const seed of seeds) {
      const g = gates(makeCourse(seed).until(4000));
      for (let i = 0; i < g.length; i++) {
        expect(Math.hypot(g[i].x, g[i].y)).toBeLessThan(REACH);
        if (i) expect(Math.hypot(g[i].x - g[i - 1].x, g[i].y - g[i - 1].y)).toBeLessThan(4.5);
      }
    }
  });
  it("can be flown: a pilot that steers for the path survives 3 km on every seed", () => {
    for (const seed of seeds) {
      const run = newRun(seed);
      while (!run.dead && run.d < 3000) { pilot(run); step(run); }
      expect(run.dead, `seed ${seed} died at ${run.d}`).toBe(false);
    }
  });
});

/** aims at the next gate, or at the midpoint while crystal is still ahead */
function pilot(run: ReturnType<typeof newRun>) {
  const items = run.course.items, o = items[run.next];
  const gi = items.findIndex((q, i) => i >= run.next && q.kind === "gate");
  const to = items[gi] as Extract<Item, { kind: "gate" }>;
  let from = { x: 0, y: 0 };
  for (let i = run.next - 1; i >= 0; i--) if (items[i].kind === "gate") { from = items[i] as typeof to; break; }
  if (o.kind !== "gate") aim(run, (from.x + to.x) / 2, (from.y + to.y) / 2);
  else aim(run, to.x, to.y);
}

describe("collision", () => {
  it("measures bars and irises", () => {
    const bar: Item = { kind: "bar", d: 0, x: 0, y: 2, ang: 0, half: 6, r: 0.5, spin: 0 };
    expect(clearance(bar, 0, 2)).toBeLessThan(0);
    expect(clearance(bar, 3, 2 - 0.5 - SHIP - 0.01)).toBeGreaterThan(0);
    expect(clearance(bar, 3, 2 - 0.5 - SHIP + 0.01)).toBeLessThan(0);
    const iris: Item = { kind: "iris", d: 0, x: 1, y: 0, hole: 2 };
    expect(clearance(iris, 1, 0)).toBeCloseTo(2 - SHIP);
    expect(clearance(iris, 3.2, 0)).toBeLessThan(0);
  });
  it("ends the run on crystal, at the crystal", () => {
    const run = newRun(5);
    run.course.items.splice(0, run.course.items.length, { kind: "bar", d: 10, x: 0, y: 0, ang: 0, half: 6, r: 0.5, spin: 0 });
    const ev: Event[] = [];
    while (!run.dead) step(run, ev);
    expect(ev.at(-1)).toMatchObject({ type: "crash" });
    expect(run.d).toBe(10);
    const d = run.d; step(run, ev); expect(run.d).toBe(d);
  });
});

describe("score", () => {
  const only = (...items: Item[]) => { const run = newRun(1); run.course.items.splice(0, run.course.items.length, ...items); return run; };
  const fly = (run: ReturnType<typeof newRun>, to: number) => { const ev: Event[] = []; while (run.d < to) step(run, ev, STEP); return ev; };
  it("pays more for the centre and builds the multiplier", () => {
    const run = only({ kind: "gate", d: 5, x: 0, y: 0, r: 1.5 }, { kind: "gate", d: 10, x: 1, y: 0, r: 1.5 });
    const ev = fly(run, 11);
    expect(ev).toMatchObject([{ type: "gate", pure: true, points: 100 }, { type: "gate", pure: false, points: 100 }]);
    expect(run.flow).toBe(3);
    expect(score(run)).toBe(Math.floor(run.d) + 200);
    expect([0, 3, 6, 100].map(mult)).toEqual([1, 2, 3, 8]);
  });
  it("drops the flow on a missed gate without ending the run", () => {
    const run = only({ kind: "gate", d: 5, x: 0, y: 0, r: 1.5 }, { kind: "gate", d: 10, x: 4, y: 0, r: 1 });
    expect(fly(run, 11).map((e) => e.type)).toEqual(["gate", "miss"]);
    expect(run.flow).toBe(0);
    expect(run.dead).toBe(false);
  });
  it("rewards a near miss", () => {
    const run = only({ kind: "bar", d: 5, x: 0, y: 0.5 + SHIP + NEAR / 2, ang: 0, half: 6, r: 0.5, spin: 0 });
    expect(fly(run, 6)).toMatchObject([{ type: "near", points: 25 }]);
  });
});

describe("ghost", () => {
  it("survives packing and interpolates", () => {
    const t: number[] = [];
    record(t, 0, 0, 0); record(t, EVERY, 2, -1); record(t, EVERY * 2, 4, -2);
    const u = unpack(pack(t));
    expect(at(u, EVERY / 2)).toEqual([1, -0.5]);
    expect(at(u, 100)).toBeNull();
    expect(unpack("%%%").length).toBe(0);
  });
  it("keeps only a better run, and a daily best only for its day", () => {
    const m = new Map<string, string>(), store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(keep("daily", "a", 100, [1, 2], store)).toBe(true);
    expect(keep("daily", "a", 90, [], store)).toBe(false);
    expect(load("daily", "a", store)?.score).toBe(100);
    expect(load("daily", "b", store)).toBeNull();
    expect(keep("daily", "b", 5, [], store)).toBe(true);
    m.set("flow.best.endless", "{broken");
    expect(load("endless", "a", store)).toBeNull();
  });
});
