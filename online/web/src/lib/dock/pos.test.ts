import { describe, it, expect } from "vitest";
import { parsePlace, snapLift, snapEdge, nudge, itemAt, lensAt, onBar, farPull, HOME } from "./pos";
import { greetingFor } from "../eggs/days";

describe("bar positions", () => {
  it("reads only what it can use", () => {
    expect(parsePlace(null)).toEqual(HOME);
    expect(parsePlace("nonsense")).toEqual(HOME);
    expect(parsePlace('{"edge":"top","lift":500}')).toEqual(HOME);
    expect(parsePlace('{"edge":"left","lift":48}')).toEqual({ edge: "left", lift: 48 });
  });
  it("snaps the height on phones", () => {
    expect([-80, 20, 30, 70, 80, 500].map(snapLift)).toEqual([0, 0, 48, 48, 96, 96]);
  });
  it("snaps to the nearest edge", () => {
    expect(snapEdge(640, 780, 1280, 800)).toBe("bottom");
    expect(snapEdge(30, 400, 1280, 800)).toBe("left");
    expect(snapEdge(1260, 300, 1280, 800)).toBe("right");
    expect(snapEdge(80, 385, 844, 390)).toBe("bottom");
  });
  it("moves with the keyboard", () => {
    expect(nudge(HOME, "ArrowLeft", true).edge).toBe("left");
    expect(nudge({ edge: "left", lift: 0 }, "ArrowDown", true).edge).toBe("bottom");
    expect(nudge(HOME, "ArrowUp", false).lift).toBe(48);
    expect(nudge({ edge: "bottom", lift: 96 }, "ArrowUp", false).lift).toBe(96);
    expect(nudge({ edge: "right", lift: 96 }, "Home", true)).toEqual(HOME);
  });
  it("finds the item and lets the lens give way at the ends", () => {
    expect([-10, 0, 59, 60, 359, 900].map((x) => itemAt(x, 60, 6))).toEqual([0, 0, 0, 1, 5, 5]);
    expect(lensAt(90, 60, 6)).toBe(1);
    expect(lensAt(-600, 60, 6)).toBeGreaterThan(-0.6);
    expect(lensAt(2000, 60, 6)).toBeLessThan(5.6);
  });
  it("cancels off the bar", () => {
    expect(onBar(100, 360, 0)).toBe(true);
    expect(onBar(100, 360, 60)).toBe(false);
    expect(onBar(440, 360, 0)).toBe(false);
    expect(farPull(440, 360)).toBe(false);
    expect(farPull(480, 360)).toBe(true);
  });
});

describe("greetings", () => {
  it("knows its days", () => {
    expect(greetingFor(new Date(2027, 0, 1, 12))).toBe("newyear");
    expect(greetingFor(new Date(2026, 11, 24, 9))).toBe("xmas");
    expect(greetingFor(new Date(2026, 5, 3, 0, 0, 30))).toBe("midnight");
    expect(greetingFor(new Date(2026, 5, 3, 0, 1))).toBeNull();
  });
});
