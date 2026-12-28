import { describe, expect, it } from "vitest";
import { WORDS, dareWords, darePath, isDare, splitDare } from "./dare";
const O = "https://site.example";
describe("a dare", () => {
  it("never says the same twice in a row", () => {
    let before = "";
    for (let i = 0; i < 20; i++) { const w = dareWords("de", "Orbit", 100 + i).replace(/\d+/, ""); expect(w).not.toBe(before); before = w; }
  });
  it("knows its own words with any score, in both languages, and nothing else", () => {
    for (const l of ["de", "en"]) for (let i = 0; i < WORDS.length; i++) expect(isDare(dareWords(l, "Orbit", 1234567))).toBe(true);
    expect(isDare("Kommst du heute?")).toBe(false);
    expect(isDare(dareWords("de", "Flow", 12) + " Und bring Chips mit")).toBe(false);
  });
  it("turns only this site's game address into a card", () => {
    expect(splitDare(`Jetzt du! ${O}/#/play/orbit-123`, O)).toEqual({ text: "Jetzt du!", dare: { game: "orbit", seed: "123" } });
    expect(splitDare(`${O}/#/play/flow`, O)).toEqual({ text: "", dare: { game: "flow", seed: "" } });
    for (const x of [`x https://evil.example/#/play/orbit-1`, `x ${O}.evil.example/#/play/flow`, `x ${O}/#/chats/abc`, `x ${O}/#/play/orbit-1x`, `x ${O}/#/play/flow danach`, "nur Text"]) expect(splitDare(x, O)).toEqual({ text: x });
  });
  it("comes back from its own address", () => {
    const d = { game: "pendel", seed: "77" } as const;
    expect(splitDare(`Hallo\n${O}/${darePath(d)}`, O)).toEqual({ text: "Hallo", dare: d });
  });
});
