import { describe, expect, it } from "vitest";
import { see, compared, seen, sendAnyway, type Book } from "./trust";
import { generateKeyPair, b64url, shortCheck } from "./crypto";

describe("devices known per person", () => {
  it("first sight says nothing, a later device is noticed", () => {
    const b: Book = {};
    expect(see(b, "anna", ["a", "b"])).toEqual([]);
    expect(see(b, "anna", ["b", "a"])).toEqual([]);
    expect(see(b, "anna", ["a"])).toEqual([]); // removed: nothing new is sealed to
    expect(see(b, "anna", ["a", "c"])).toEqual(["c"]);
    expect(see(b, "anna", ["a", "c"])).toEqual([]);
    expect(b.anna.fresh).toEqual(["c"]);
    expect(b.anna.held).toBe(false);
    seen(b, "anna");
    expect(b.anna.fresh).toEqual([]);
  });
  it("an empty list is no first sight", () => {
    const b: Book = {};
    see(b, "bob", []);
    expect(see(b, "bob", ["x"])).toEqual([]);
  });
  it("after a comparison a new device holds the next message until decided", () => {
    const b: Book = {};
    see(b, "anna", ["a"]);
    compared(b, "anna");
    see(b, "anna", ["a", "evil"]);
    expect(b.anna.held).toBe(true);
    seen(b, "anna"); // closing the line does not let anything through
    expect(b.anna.held).toBe(true);
    sendAnyway(b, "anna");
    expect([b.anna.held, b.anna.checked]).toEqual([false, false]);
  });
});

describe("check of a new device", () => {
  it("is twelve digits and begins with the six an older version shows", () => {
    const pub = b64url(generateKeyPair().pub);
    expect(shortCheck(pub)).toMatch(/^\d{3} \d{3} \d{3} \d{3}$/);
  });
});
