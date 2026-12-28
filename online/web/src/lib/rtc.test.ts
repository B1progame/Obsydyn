import { describe, expect, it, vi } from "vitest";
import { repeat, serial } from "./rtc";

describe("call signalling helpers", () => {
  it("runs signals one after the other, even when one fails", async () => {
    const q = serial();
    const seen: string[] = [];
    q(async () => { await new Promise((r) => setTimeout(r, 15)); seen.push("offer"); });
    q(async () => { throw new Error("broken"); });
    await q(async () => { seen.push("ice"); });
    expect(seen).toEqual(["offer", "ice"]);
  });

  it("repeats a send until answered and gives up after the limit", () => {
    vi.useFakeTimers();
    let sent = 0, answered = false;
    repeat(() => sent++, () => answered, 1000, 5);
    vi.advanceTimersByTime(2500);
    answered = true;
    vi.advanceTimersByTime(5000);
    expect(sent).toBe(2);
    let lost = 0;
    repeat(() => lost++, () => false, 1000, 3);
    vi.advanceTimersByTime(20_000);
    expect(lost).toBe(3);
    vi.useRealTimers();
  });
});
