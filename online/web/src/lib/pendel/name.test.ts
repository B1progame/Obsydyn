import { describe, expect, it } from "vitest";
import { S } from "../lang";

// The game is called "Welle" and "Wave" wherever a person reads it; "pendel" lives on in ids and links only.
describe("pendel: the name people see", () => {
  it("is Welle in German and Wave in English", () => expect(S["pendel.name"]).toEqual(["Welle", "Wave"]));
  it("leaves the old name in no text of either language", () => {
    for (const [key, pair] of Object.entries(S)) for (const text of pair) expect(text.replace(/pendel-\d+|\/pendel\b/g, ""), key).not.toMatch(/pendel|pendulum/i);
  });
  it("leaves it out of the views as written text", () => {
    const views = import.meta.glob("../../views/*.svelte", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
    for (const [file, source] of Object.entries(views)) {
      // what stands between tags, without scripts, styles, comments and {expressions}
      const shown = source.replace(/<(script|style)[\s\S]*?<\/\1>|<!--[\s\S]*?-->|\{[^{}]*\}/g, "").match(/>[^<>]+</g) ?? [];
      expect(shown.join(" "), file).not.toMatch(/pendel|pendulum/i);
    }
  });
});
