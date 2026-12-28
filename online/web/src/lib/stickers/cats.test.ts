import { describe, expect, it } from "vitest";
import { CATS, findStickers, recent, used } from "./cats";
import { STICKER_IDS } from "./ids";
import { SCENES } from "./scenes";

describe("sticker picker", () => {
  it("puts every sticker into exactly one category", () => {
    expect(Object.values(CATS).flat().sort()).toEqual([...STICKER_IDS].sort());
  });
  it("has a scene for every newer sticker, with keys that run from start to end", () => {
    expect(STICKER_IDS.slice(12).sort()).toEqual(Object.keys(SCENES).sort());
    for (const [name, scene] of Object.entries(SCENES)) {
      for (const [, keys] of scene.layers) {
        if (!keys) continue;
        const at = keys.map((k) => k[0]!);
        expect([at[0], at.at(-1), [...at].sort((a, b) => a! - b!)], name).toEqual([0, 1, at]);
      }
    }
  });
  it("finds by German and English words and survives a broken store", () => {
    expect(findStickers("kuchen")).toEqual(["birthday"]);
    expect(findStickers(" Good MORNING ")).toEqual(["morning"]);
    expect(findStickers("qqqq")).toEqual([]);
    expect(recent()).toEqual([]);
    expect(() => used("gg")).not.toThrow();
  });
});
