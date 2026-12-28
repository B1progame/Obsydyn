import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import PcLink from "./PcLink.svelte";
import { FULL_MS, SHORT_MS, TEXT, myPcState, successMs, watchJoin, type LinkState } from "./state";
import { S } from "../lang";

const at = (s: Partial<Parameters<typeof myPcState>[0]>) => myPcState({ loaded: false, failed: false, slow: false, ...s });

describe("what My PC shows", () => {
  it("follows the load and the PC", () => {
    expect(at({})).toBe("searching");
    expect(at({ slow: true })).toBe("timeout");
    expect(at({ failed: true, slow: true })).toBe("error");
    expect(at({ loaded: true })).toBeNull();
    expect(at({ loaded: true, pc: { online: true } })).toBe("joined");
    expect(at({ loaded: true, pc: { online: false }, failed: true })).toBe("off");
  });
  it("is long once and short afterwards", () => {
    expect(successMs({ getItem: () => null })).toBe(FULL_MS);
    expect(successMs({ getItem: () => "1" })).toBe(SHORT_MS);
  });
});

describe("the picture", () => {
  const states = Object.keys(TEXT) as LinkState[];
  it.each(states)("%s: one status line in German and English, and no made-up progress", (state) => {
    const { body } = render(PcLink, { props: { phase: state, onretry: () => {} } });
    expect(body).toContain(`data-state="${state}"`);
    expect(body.match(/role="status"/g)).toHaveLength(1);
    expect(S[TEXT[state]]?.every(Boolean)).toBe(true);
    expect(body).not.toMatch(/progressbar|%</);
    // retry only where trying again can help
    expect(body.includes("btn small")).toBe(state === "error" || state === "timeout");
  });
  it("can be tapped away only over the page", () => {
    expect(render(PcLink, { props: { phase: "off", over: true, onclose: () => {} } }).body).toContain("pcl-tap");
    expect(render(PcLink, { props: { phase: "off", onclose: () => {} } }).body).not.toContain("pcl-tap");
  });
});

describe("waiting for the other device", () => {
  afterEach(() => vi.useRealTimers());
  const run = () => {
    vi.useFakeTimers();
    let online = false;
    const look = vi.fn(async () => [{ pub: "other", online: true }, { pub: "pc", online }]);
    const joined = vi.fn(), late = vi.fn();
    const stop = watchJoin("pc", { look, joined, late });
    return { look, joined, late, stop, up: () => (online = true) };
  };
  it("joins only when that device is connected", async () => {
    const r = run();
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.joined).not.toHaveBeenCalled();
    r.up();
    await vi.advanceTimersByTimeAsync(2500);
    expect(r.joined).toHaveBeenCalledOnce();
    const asked = r.look.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.look.mock.calls.length).toBe(asked);
  });
  it("says so when it takes long, once, still notices a late PC, and gives up in the end", async () => {
    const r = run();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.late).toHaveBeenCalledOnce();
    r.up();
    await vi.advanceTimersByTimeAsync(7000);
    expect(r.joined).toHaveBeenCalledOnce();
    const s = run();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    const asked = s.look.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(s.look.mock.calls.length).toBe(asked);
  });
  it("stops when the page is left", async () => {
    const r = run();
    await vi.advanceTimersByTimeAsync(1000);
    r.stop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(r.look).toHaveBeenCalledOnce();
    expect(r.late).not.toHaveBeenCalled();
  });
});
