import { describe, expect, it } from "vitest";
import { browserKind, newer } from "./version";

describe("version", () => {
  it("knows which is newer", () => {
    expect([newer("0.10.0", "0.9.9"), newer("1.0", "1.0.0"), newer("0.2.0", "0.3.0"), newer("0.2.1", "0.2")]).toEqual([true, false, false, true]);
  });
  it("names the kind of device only", () => {
    expect(browserKind("Mozilla/5.0 (Windows NT 10.0; Win64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36 Edg/140.0")).toBe("Windows, Chrome 140");
    expect(browserKind("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604")).toBe("iOS, Safari 18");
  });
});
