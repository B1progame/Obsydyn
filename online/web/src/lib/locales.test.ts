import { expect, it } from "vitest";
// @ts-ignore plain script, shared with the command line
import { check, OTHERS } from "../../scripts/lang-missing.mjs";
import { LANGS, fromBrowser } from "./i18n.svelte";

it("every language has every text, nothing more, with the same placeholders", async () => {
  const report = await check();
  expect(report.loose).toEqual([]);
  for (const lang of OTHERS) expect({ lang, ...report[lang] }).toEqual({ lang, missing: [], unknown: [], wrong: [] });
}, 30_000);

it("takes the language from the browser, Brazil apart", () => {
  expect(LANGS.filter((l) => l !== "de" && l !== "en")).toEqual(OTHERS);
  expect(fromBrowser(["pt-BR", "en"])).toBe("pt-BR");
  expect(fromBrowser(["pt-PT"])).toBe("pt");
  expect(fromBrowser(["pt"])).toBe("pt");
  expect(fromBrowser(["sv-SE", "de-AT"])).toBe("de");
  expect(fromBrowser(["ja"])).toBe("en");
});
