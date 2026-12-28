import { describe, expect, it } from "vitest";
import { median, play, seconds, type Who } from "./bots";
import { STORM_Z, newRun } from "./sim";

const runs = (who: Who, n: number, minutes: number) => Array.from({ length: n }, (_, i) => play(who, (i + 1) * 977, minutes));

// How hard the course is, measured with three players: a blind tapper, a practised hand with slow and
// sometimes wrong fingers, and the reference flight. Medians on 24 courses: 45 s, 146 s, and ten minutes and on (before this: 114 s, 272 s).
describe("pendel: how hard", () => {
  it("ends a blind tapper after the friendly start", () => {
    const t = median(runs("tapper", 24, 5).map(seconds));
    expect(t).toBeGreaterThan(22); expect(t).toBeLessThan(50);
  }, 60000);
  it("gives a practised hand some minutes", () => {
    const t = median(runs("average", 24, 5).map(seconds));
    expect(t).toBeGreaterThan(100); expect(t).toBeLessThan(200);
  }, 120000);
  it("lets a very good one fly on", () => {
    for (const r of runs("expert", 6, 10)) expect(r.alive, `ended by ${r.end} after ${seconds(r)} s`).toBe(true);
  }, 120000);
  it("puts gaps and pairs on the way, and none in the friendly start", () => {
    const kinds = new Set<string>();
    for (let s = 1; s <= 10; s++) for (const t of play("expert", s, 1.5).course.things) kinds.add(t.kind);
    expect([...kinds].sort()).toEqual(["float", "gap", "gate", "thorn"]);
    for (let s = 1; s <= 30; s++) for (const t of newRun(s).course.things) if (t.kind !== "gate") expect(t.z).toBeGreaterThan(STORM_Z);
  }, 60000);
});
