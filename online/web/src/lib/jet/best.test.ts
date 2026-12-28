import { describe, expect, it } from "vitest";
import { clock, dareSeed, keep, load, open, readSeed } from "./best";

const store = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; };

describe("jet results", () => {
  it("keeps the better place, then the better time", () => {
    const s = store();
    expect(keep(0, "race", { time: 130, place: 3 }, s)).toBe(true);
    expect(keep(0, "race", { time: 120, place: 4 }, s)).toBe(false);
    expect(keep(0, "race", { time: 140, place: 1 }, s)).toBe(true);
    expect(keep(0, "race", { time: 139, place: 1 }, s)).toBe(true);
    expect(load(0, "race", s)).toEqual({ time: 139, place: 1 });
  });
  it("opens the next course only for a win", () => {
    const s = store();
    expect(open(s)).toBe(1);
    keep(0, "race", { time: 130, place: 2 }, s);
    expect(open(s)).toBe(1);
    keep(0, "race", { time: 130, place: 1 }, s);
    expect(open(s)).toBe(2);
  });
  it("packs course and time into a dare", () => {
    expect(readSeed(dareSeed(2, 125.34))).toEqual({ course: 2, time: 125.34 });
    expect(String(dareSeed(2, 1e9)).length).toBeLessThanOrEqual(10);
    expect(readSeed(5)).toBeNull();
    expect(clock(125.349)).toBe("2:05.35");
  });
});
