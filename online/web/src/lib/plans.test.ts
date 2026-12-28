import { describe, expect, it } from "vitest";
import { cleanTrophies, convKey, pickTask, planPayload, readPlan, readQuest, readShowcase, showcasePayload, questPayload, weekKey } from "./plans";
import { PLAN_TEXTS } from "./planlang";

describe("plan formats", () => {
  it("binds a plan to writer, chat and time, and cuts long text", () => {
    const conv = convKey("b", "a", false);
    expect(conv).toBe(convKey("a", "b", false));
    const p = planPayload({ title: "x".repeat(99), games: ["One", "", "Two", "Three", "Four"], note: "a\u202eb" }, "a", conv, 5);
    expect(readPlan(p, "a", conv, 5)).toEqual({ title: "x".repeat(60), games: ["One", "Two", "Three"], note: "a b" });
    expect(readPlan(p, "a", conv, 6)).toBeNull();
    expect(readPlan(p, "b", conv, 5)).toBeNull();
  });
  it("keeps at most six favourites, each once", () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ name: "n" + (i % 8), game: "g", at: 1 }));
    expect(readShowcase(showcasePayload(many, "a"), "a")).toHaveLength(6);
    expect(cleanTrophies([{ name: "n", game: "g" }, { name: "n", game: "g" }, { name: 1 }], 6)).toHaveLength(1);
  });
});

describe("weekly task", () => {
  const games = [{ id: "1", title: "Fresh", min: 0 }, { id: "2", title: "Old", min: 900, last: 1 }];
  it("is stable within a week and never offers what the library lacks", () => {
    const w = weekKey(new Date(2026, 11, 24).getTime());
    expect(w).toBe("2026-W52");
    expect(pickTask(games, "a", w)).toEqual(pickTask(games, "a", w));
    for (let i = 0; i < 12; i++) expect(pickTask([], "a", w, i).kind).toBe("free");
    expect(new Set(Array.from({ length: 12 }, (_, i) => pickTask(games, "a", w, i).kind)).has("second")).toBe(false);
  });
  it("counts only this week's word", () => {
    const q = questPayload({ week: "2026-W52", kind: "new", done: true }, "a");
    expect(readQuest(q, "a", "2026-W52")?.done).toBe(true);
    expect(readQuest(q, "a", "2027-W01")).toBeNull();
  });
});

describe("texts", () => {
  it("has German and English for every key", () => {
    for (const [k, v] of Object.entries(PLAN_TEXTS)) expect(v.every((s) => s.length > 0), k).toBe(true);
  });
});
