import { describe, expect, it } from "vitest";
import { approvedOnly, b64url, fromB64url, generateKeyPair, open, openJson, safetyNumber, seal, sealJson, shortCheck } from "./crypto";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe("box v1", () => {
  it("round trips and authenticates the sender", () => {
    const a = generateKeyPair(), b = generateKeyPair();
    const blob = seal(enc("hallo Welt"), a, b.pub);
    expect(dec(open(blob, b, a.pub))).toBe("hallo Welt");
  });

  it("is not readable by someone else or with a wrong sender key", () => {
    const a = generateKeyPair(), b = generateKeyPair(), c = generateKeyPair();
    const blob = seal(enc("secret"), a, b.pub);
    expect(() => open(blob, c, a.pub)).toThrow();
    expect(() => open(blob, b, c.pub)).toThrow();
  });

  it("detects tampering at every region", () => {
    const a = generateKeyPair(), b = generateKeyPair();
    const raw = fromB64url(seal(enc("x".repeat(100)), a, b.pub));
    for (const i of [0, 5, 40, 60, raw.length - 1]) {
      const bad = raw.slice();
      bad[i] ^= 1;
      expect(() => open(b64url(bad), b, a.pub)).toThrow();
    }
  });

  it("uses fresh nonce and ephemeral key every time", () => {
    const a = generateKeyPair(), b = generateKeyPair();
    expect(seal(enc("same"), a, b.pub)).not.toBe(seal(enc("same"), a, b.pub));
  });

  it("pads lengths to 64-byte steps", () => {
    const a = generateKeyPair(), b = generateKeyPair();
    const l = (n: number) => fromB64url(seal(enc("a".repeat(n)), a, b.pub)).length;
    expect(l(1)).toBe(l(40));
    expect(l(61)).toBeGreaterThan(l(40));
  });

  it("handles unicode json and empty input", () => {
    const a = generateKeyPair(), b = generateKeyPair();
    const msg = { t: "text", text: "Grüße 🎮 – ok" };
    expect(openJson(sealJson(msg, a, b64url(b.pub)), b, b64url(a.pub))).toEqual(msg);
    expect(dec(open(seal(new Uint8Array(0), a, b.pub), b, a.pub))).toBe("");
  });
});

describe("safety numbers", () => {
  it("are symmetric, 60 digits, and change when a key changes", () => {
    const k = () => b64url(generateKeyPair().pub);
    const mine = [k()], theirs = [k(), k()];
    const n1 = safetyNumber(mine, theirs);
    expect(n1).toBe(safetyNumber(theirs, mine));
    expect(n1.replace(/ /g, "")).toMatch(/^\d{60}$/);
    expect(safetyNumber(mine, [...theirs, k()])).not.toBe(n1);
  });
  it("short check is 12 digits", () => {
    expect(shortCheck(b64url(generateKeyPair().pub))).toMatch(/^\d{3} \d{3} \d{3} \d{3}$/);
  });
});

describe("a device that still waits for approval", () => {
  it("is neither sealed to nor part of the safety number, so both sides agree", () => {
    const own = [{ pub: b64url(generateKeyPair().pub), approved: 1 }, { pub: b64url(generateKeyPair().pub), approved: 0 }];
    const theirs = [b64url(generateKeyPair().pub)];
    expect(approvedOnly(own)).toHaveLength(1);
    expect(safetyNumber(approvedOnly(own).map((d) => d.pub), theirs)).toBe(safetyNumber(theirs, [own[0].pub]));
  });
});
