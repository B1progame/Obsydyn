import { describe, expect, it } from "vitest";
import { codeFrom } from "./invite";

describe("invitation links", () => {
  it("reads the code behind the # and the older ?invite= form", () => {
    expect(codeFrom("#/join/ABCD-EFGH-JKLM", "")).toBe("ABCD-EFGH-JKLM");
    expect(codeFrom("", "?invite=ABCD-EFGH-JKLM")).toBe("ABCD-EFGH-JKLM");
  });
  it("takes nothing else", () => {
    for (const [h, s] of [["#/register", ""], ["#/join/", ""], ["#/join/<img src=x>", ""], ["#/join/ABCD-EFGH/x", ""], ["", "?invite=" + "A".repeat(80)], ["", ""]])
      expect(codeFrom(h, s)).toBe("");
  });
});
