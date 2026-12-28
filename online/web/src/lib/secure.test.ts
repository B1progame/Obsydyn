import { describe, expect, it } from "vitest";
import { generateKeyPair } from "./crypto";
import { openBackup, recoveryCode, sealBackup } from "./secure";

describe("recovery backup", () => {
  it("restores the key with the right code, however it is typed", () => {
    const kp = generateKeyPair(), code = recoveryCode();
    expect(code).toMatch(/^([A-Z0-9]{4}-){5}[A-Z0-9]{4}$/);
    const back = openBackup(code.toLowerCase().replace(/-/g, " "), sealBackup(code, kp.priv));
    expect(back.pub).toEqual(kp.pub);
    expect(back.priv).toEqual(kp.priv);
  });
  it("refuses a wrong code", () => {
    const blob = sealBackup(recoveryCode(), generateKeyPair().priv);
    expect(() => openBackup(recoveryCode(), blob)).toThrow();
  });
});
