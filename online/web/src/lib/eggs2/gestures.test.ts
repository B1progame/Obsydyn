import { describe, expect, it } from "vitest";
import { circle, isWord, knocks, lateNight } from "./gestures";
import { splinters } from "./shatter";

describe("hidden gestures", () => {
  it("needs five quick knocks on one spot", () => {
    const k = knocks();
    expect([0, 1, 2, 3].map((i) => k(10, 10, i * 200))).toEqual([false, false, false, false]);
    expect(k(12, 11, 800)).toBe(true);
    const slow = knocks();
    expect([0, 1, 2, 3, 4, 5].some((i) => slow(10, 10, i * 700))).toBe(false);
    const apart = knocks();
    expect([0, 1, 2, 3, 4].some((i) => apart(i * 100, 10, i * 100))).toBe(false);
  });
  it("needs a full circle in one direction", () => {
    const at = (a: number) => ({ x: Math.cos(a) * 100, y: Math.sin(a) * 100 }), c = { x: 0, y: 0 };
    const full = circle(50, 200);
    expect(Array.from({ length: 41 }, (_, i) => full(at(i * 0.16), c)).filter(Boolean)).toHaveLength(1);
    const half = circle(50, 200);
    expect(Array.from({ length: 80 }, (_, i) => half(at(Math.sin(i / 10) * 1.5), c)).some(Boolean)).toBe(false);
  });
  it("knows the word and the hour", () => {
    expect(isWord(" Aurora ")).toBe(true);
    expect(isWord("aurora borealis")).toBe(false);
    expect(lateNight(new Date(2026, 0, 2, 3, 0))).not.toBeNull();
    expect(lateNight(new Date(2026, 0, 2, 5, 0))).toBeNull();
  });
  it("cuts a pane into splinters that cover it", () => {
    let s = 1;
    const parts = splinters(400, 800, 120, 300, () => ((s = (s * 16807) % 2147483647) / 2147483647));
    const area = parts.reduce((sum, p) => sum + Math.abs(p.reduce((a, q, i) => a + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0)) / 2, 0);
    expect(area).toBeCloseTo(400 * 800, 0);
  });
});
