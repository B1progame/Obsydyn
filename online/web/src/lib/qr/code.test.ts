import { describe, expect, it } from "vitest";
import { linkCode, qrPath } from "./code";

const here = "https://chat.example.org";

describe("the sign-in code", () => {
  it("accepts only this site's link", () => {
    expect(linkCode(`${here}/#/link/BCDF-2345`, here)).toBe("BCDF-2345");
    expect(linkCode(`${here}/#/link/BCDF2345`, here)).toBe("BCDF-2345");
    for (const bad of [
      `https://evil.example/#/link/BCDF-2345`, `${here}.evil.example/#/link/BCDF-2345`, `${here}@evil.example/#/link/BCDF-2345`,
      `${here}/#/link/BCDF-2345/x`, `${here}/#/link/BCDF-2345?a=1`, `${here}/#/link/BCDF`, `${here}/#/party/BCDF2345`,
      `javascript:alert(1)//${here}/#/link/BCDF-2345`, ` ${here}/#/link/BCDF-2345`, "BCDF-2345",
    ]) expect(linkCode(bad, here), bad).toBeNull();
  });
  it("draws a square code", () => expect(qrPath(`${here}/#/link/BCDF-2345`, "H").n).toBeGreaterThan(20));
});
