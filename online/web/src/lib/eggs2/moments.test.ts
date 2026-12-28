import { describe, expect, it } from "vitest";
import { fullMoon, milestone, rubbing, visit, wishIn, type Days } from "./moments";
import { skyAt } from "./scenes";

describe("moments", () => {
  it("knows the full moon", () => {
    expect(fullMoon(new Date(Date.UTC(2026, 11, 24, 1)))).toBe(true);
    expect(fullMoon(new Date(Date.UTC(2027, 0, 22, 12)))).toBe(true);
    expect(fullMoon(new Date(Date.UTC(2027, 0, 8, 12)))).toBe(false);
    expect(fullMoon(new Date(Date.UTC(2026, 11, 29, 12)))).toBe(false);
  });
  it("counts days in a row and starts again after a gap", () => {
    let days: Days | null = null;
    for (let d = 25; d <= 31; d++) days = visit(days, new Date(2026, 11, d, 12));
    expect(days!.n).toBe(7);
    expect(milestone(days!)).toBe(true);
    expect(milestone({ ...days!, shown: 7 })).toBe(false);
    expect(visit(days, new Date(2026, 11, 31, 23))).toBe(days);
    expect(visit(days, new Date(2027, 0, 1)).n).toBe(8);
    expect(visit(days, new Date(2027, 0, 3)).n).toBe(1);
  });
  it("reads a wish only as whole words", () => {
    expect(wishIn("Frohe Weihnachten!")).toBe("snow");
    expect(wishIn("ok let it snow")).toBe("snow");
    expect(wishIn("Happy New Year")).toBe("sparks");
    expect(wishIn("Guten Rutsch dir")).toBe("sparks");
    expect(wishIn("unfrohes neues")).toBeNull();
    expect(wishIn("weihnachten ist vorbei")).toBeNull();
  });
  it("wants several real turns, quickly", () => {
    const go = (xs: number[], step: number) => { const r = rubbing(30, 4, 2000); return xs.some((x, i) => r(x, i * step)); };
    const back = [0, 60, 0, 60, 0, 60, 0];
    expect(go(back, 100)).toBe(true);
    expect(go(back, 900)).toBe(false);
    expect(go([0, 60, 120, 180, 240, 300, 360], 50)).toBe(false);
    expect(go([0, 10, 0, 10, 0, 10, 0, 10], 50)).toBe(false);
  });
  it("has a sky for every hour", () => {
    for (let h = -30; h < 50; h += 0.5) expect(skyAt(h)[0]).toMatch(/^rgb\(\d+,\d+,\d+\)$/);
  });
});
