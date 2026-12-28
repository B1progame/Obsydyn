import { describe, expect, it } from "vitest";
import { before, cards, fromChild, fromPcs, parseYear, season } from "./data";
import { sampleWrapped } from "./sample";

const pc = (wrapped?: unknown[], wrapv: number | undefined = 1) => ({ data: { wrapv, wrapped } });

describe("wrapped records", () => {
  it("shows every card for a full year", () => {
    const f = fromPcs([pc(sampleWrapped(2026))]);
    expect(f.state).toBe("ok");
    const years = (f as { years: any[] }).years;
    expect(years.map((y) => y.y)).toEqual([2026, 2025]);
    expect(cards(years[0], years)).toEqual(["intro", "hours", "top", "list", "months", "rhythm", "longest", "trophies", "compare", "close"]);
    expect(before(years[0], years)).toEqual({ y: 2025, secs: 402 * 3600 });
    expect(JSON.stringify(sampleWrapped(2026)).length).toBeLessThan(3000);
  });
  it("names the honest empty states", () => {
    expect(fromPcs([]).state).toBe("nopc");
    expect(fromPcs([{ data: {} }]).state).toBe("old");
    expect(fromPcs([pc()]).state).toBe("nodata");
    expect(fromPcs([pc([{ y: 2026, secs: 0, ach: { n: 0 } }, null, { y: "x" }])]).state).toBe("nodata");
  });
  it("takes the fuller record of two PCs and never adds them up", () => {
    const f = fromPcs([pc([{ y: 2026, kind: "dated", secs: 100 }]), pc([{ y: 2026, kind: "dated", secs: 500 }])]);
    expect((f as { years: any[] }).years).toMatchObject([{ secs: 500 }]);
  });
  it("skips what launcher totals cannot say, and drops odd values", () => {
    const r = parseYear({ y: 2026, kind: "all", secs: 7200, months: Array(12).fill(5), top: [{ name: "A", secs: 1 }], cover: "https://evil/x.png", longest: { name: "A", secs: 900 } })!;
    expect(r.months).toBeNull();
    expect(r.cover).toBe("");
    expect(cards(r)).toEqual(["intro", "hours", "top", "close"]);
  });
  it("maps a family report", () => {
    const r = fromChild({ year: 2026, gamesSeconds: 3600, achievements: 0, longestSessionSeconds: 1200, busiestDay: "Saturday", topGames: [{ name: "A", seconds: 3600 }] })!;
    expect(r.bestDay).toBe(5);
    expect(cards(r)).toEqual(["intro", "hours", "top", "rhythm", "longest", "close"]);
  });
  it("offers Start its card in December and January only", () => {
    expect(season(new Date(2026, 11, 1))).toBe(2026);
    expect(season(new Date(2027, 0, 31))).toBe(2026);
    expect(season(new Date(2027, 1, 1))).toBeNull();
    expect(season(new Date(2026, 10, 30))).toBeNull();
  });
});
