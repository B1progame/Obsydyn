import { describe, expect, it } from "vitest";
import { HZ, bot, dailySeed, height, newRun, step, thingY, worldOf, WORLD_LEN, type Event, type Run } from "./sim";
import { keep, load } from "./best";

function play(run: Run, seconds: number, who: (r: Run) => boolean, out: Event[] = []) {
  let hold = true;
  for (let i = 0; i < HZ * seconds && run.alive; i++) {
    if (i && i % 6 === 0) hold = who(run);
    step(run, hold, out);
  }
  return out;
}

describe("pendel: the waves", () => {
  it("waits for the first touch", () => {
    const r = newRun(1);
    for (let i = 0; i < 100; i++) step(r, false, []);
    expect(r.tick).toBe(0);
  });
  it("is the same for the same seed and input", () => {
    const a = newRun(77), b = newRun(77);
    play(a, 40, bot); play(b, 40, bot);
    expect([a.z, a.y, a.score]).toEqual([b.z, b.y, b.score]);
    expect(a.course.things).toEqual(b.course.things);
  });
  it("the reference player crosses two worlds on 60 daily courses", () => {
    for (let d = 0; d < 60; d++) {
      const r = newRun(dailySeed(`2027-${1 + Math.floor(d / 28)}-${1 + (d % 28)}`));
      const out = play(r, 80, bot);
      expect(r.alive, `day ${d} at ${r.z}`).toBe(true);
      expect(out.filter((e) => e.type === "hit").length, `day ${d}`).toBeLessThanOrEqual(1);
      expect(worldOf(r.z), `day ${d} at ${r.z}`).toBeGreaterThanOrEqual(2);
    }
  }, 120000);
  it("cannot be lost in the first seconds, whatever the hand does", () => {
    for (const who of [() => true, () => false, (r: Run) => r.tick % 90 < 45]) {
      const r = newRun(5), out = play(r, 9, who);
      expect(r.alive).toBe(true);
      expect(out.some((e) => e.type === "hit")).toBe(false);
    }
  });
  it("letting go on the way up always clears the thorns", () => {
    let hits = 0;
    const seen = new Set<string>();
    for (let s = 1; s <= 12; s++) {
      const r = newRun(s);
      for (let i = 0; i < HZ * 90 && r.alive; i++) {
        // only what a hop clears is left standing, and the storm is held off
        r.storm = r.z - 80;
        for (let k = r.course.things.length - 1; k >= 0; k--) if (r.course.things[k].kind !== "thorn" && r.course.things[k].kind !== "gap") r.course.things.splice(k, 1);
        for (const t of r.course.things) if (t.z < r.z) seen.add(s + ":" + t.id);
        const out: Event[] = [];
        step(r, i === 0, out);
        hits += out.filter((e) => e.type === "hit" || e.type === "dead").length;
      }
    }
    expect(seen.size).toBeGreaterThan(10);
    expect(hits).toBeLessThan(2);
  });
  it("nothing stands where the reference flight goes", () => {
    const r = newRun(9);
    play(r, 60, bot);
    for (const t of r.course.things) if (t.kind !== "gate") expect(thingY(t, 0) - height(r.course, t.z)).toBeGreaterThan(-0.5);
    expect(r.z).toBeGreaterThan(WORLD_LEN);
  });
  it("an hour of play stays small and alive", () => {
    const r = newRun(dailySeed("2027-01-01"));
    let hits = 0, most = 0, hold = true;
    const out: Event[] = [];
    for (let i = 0; i < HZ * 600 && r.alive; i++) {
      if (i && i % 6 === 0) hold = bot(r);
      out.length = 0;
      step(r, hold, out);
      for (const e of out) if (e.type === "hit") hits++;
      most = Math.max(most, r.course.knots.length + r.course.things.length + r.course.path.length / 20 + r.done.size);
    }
    expect(r.alive, `at ${r.z} after ${hits} hits`).toBe(true);
    expect(r.course.winds.length).toBeLessThan(40);
    expect(most).toBeLessThan(600);
  }, 120000);
  it("holds nothing that hurts in the first twenty seconds", () => {
    for (let s = 1; s <= 30; s++) for (const t of newRun(s).course.things) if (t.kind !== "gate") expect(t.z).toBeGreaterThan(480);
  });
  it("keeps records apart from the old game", () => {
    const m = new Map<string, string>(), store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    m.set("pendel.best.endless", JSON.stringify({ score: 999999, day: "x" }));
    expect(load("endless", "x", store)).toBe(0);
    expect(keep("endless", "x", 10, store)).toBe(true);
    expect(keep("friend", "x", 99, store)).toBe(false);
  });
});
