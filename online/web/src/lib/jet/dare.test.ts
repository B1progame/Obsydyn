import { describe, expect, it } from "vitest";
import { darePath, dareWords, isDare, splitDare } from "../game/dare";
import { clock, dareSeed, readSeed } from "./best";

describe("a jet challenge", () => {
  it("words a time and carries course and time in the address", () => {
    const seed = dareSeed(0, 101.5), words = dareWords("en", "Redline", clock(101.5));
    expect(words).toContain("1:41.50");
    expect(isDare(words)).toBe(true);
    const sent = splitDare(`${words} https://x.test/${darePath({ game: "jet", seed: String(seed) })}`, "https://x.test");
    expect(sent.dare).toEqual({ game: "jet", seed: String(seed) });
    expect(sent.text).toBe(words);
    expect(readSeed(Number(sent.dare!.seed))).toEqual({ course: 0, time: 101.5 });
  });
});
