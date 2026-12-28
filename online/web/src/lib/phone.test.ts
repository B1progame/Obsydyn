import { describe, expect, it } from "vitest";
import { micDead, watchPause } from "./phone";
import { staleAnswer } from "./rtc";

describe("phone", () => {
  it("tells when the system mutes the microphone and when it gives it back", () => {
    const track = Object.assign(new EventTarget(), { muted: false, readyState: "live" });
    const stream = { getAudioTracks: () => [track] } as unknown as MediaStream;
    const seen: boolean[] = [];
    const stop = watchPause(stream, (p) => seen.push(p));
    track.dispatchEvent(new Event("mute"));
    track.dispatchEvent(new Event("unmute"));
    stop();
    track.dispatchEvent(new Event("mute"));
    expect(seen).toEqual([true, false]);
  });

  it("asks for the microphone again only if the system does not give it back", async () => {
    const track = Object.assign(new EventTarget(), { muted: true, readyState: "live" });
    const stream = { getAudioTracks: () => [track] } as unknown as MediaStream;
    setTimeout(() => (track.muted = false), 250);
    expect(await micDead(stream)).toBe(false);
    track.muted = true;
    expect(await micDead(stream, 300)).toBe(true);
    track.readyState = "ended"; // over for good: no waiting
    const start = Date.now();
    expect(await micDead(stream)).toBe(true);
    expect(Date.now() - start).toBeLessThan(150);
    expect(await micDead(null)).toBe(false);
  });

  it("an answer to an earlier offer does not count, one without a number (an older page) does", () => {
    expect([staleAnswer(1, 2), staleAnswer(2, 2), staleAnswer(undefined, 2)]).toEqual([true, false, false]);
  });
});
