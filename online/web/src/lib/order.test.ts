import { expect, test, vi } from "vitest";
import { inOrder } from "./rtc";

test("a slow message is not overtaken, other people do not wait, a failure or a hang does not block", async () => {
  vi.useFakeTimers();
  const sent: string[] = [];
  const post = (name: string, ms: number, fail = false) => () => new Promise<void>((ok, no) => setTimeout(() => { sent.push(name); fail ? no(new Error("x")) : ok(); }, ms));
  inOrder("a", post("answer", 900));
  inOrder("a", post("offer", 0));
  inOrder("b", post("other", 100));
  await vi.advanceTimersByTimeAsync(1000);
  expect(sent).toEqual(["other", "answer", "offer"]);
  const failed = inOrder("a", post("lost", 10, true)).catch(() => "failed");
  inOrder("a", post("next", 0));
  await vi.advanceTimersByTimeAsync(50);
  expect(await failed).toBe("failed");
  expect(sent.at(-1)).toBe("next");
  inOrder("a", () => new Promise(() => {}));
  inOrder("a", post("after the hang", 0));
  await vi.advanceTimersByTimeAsync(3100);
  expect(sent.at(-1)).toBe("after the hang");
  vi.useRealTimers();
});
