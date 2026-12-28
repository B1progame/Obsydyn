import { describe, expect, it } from "vitest";
import { linkParts } from "./links";

describe("links in messages", () => {
  it("makes an address a link and leaves the full stop as text", () => {
    expect(linkParts("see https://example.com/a?b=1.")).toEqual([
      { text: "see " }, { text: "https://example.com/a?b=1", href: "https://example.com/a?b=1" }, { text: "." },
    ]);
  });
  it("takes no other schemes and no name before an @", () => {
    for (const t of ["javascript:alert(1)", "ftp://x.de", "https://bank.de@evil.de/x", "www.example.com"]) expect(linkParts(t)).toEqual([{ text: t }]);
  });
  it("shows a look-alike host as what it really is", () => {
    expect(linkParts("https://аpple.com")[0].text).toMatch(/^https:\/\/xn--/);
  });
});
