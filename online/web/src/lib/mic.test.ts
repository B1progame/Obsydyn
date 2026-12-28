import { beforeAll, describe, expect, it, vi } from "vitest";
import { askAlone, health, keepIt, reusable } from "./micrules";

const track = (muted = false, readyState = "live") => ({ muted, readyState });

describe("when the microphone is asked for", () => {
  it("never by itself on an iPhone", () => {
    expect(askAlone(true)).toBe(false);
    expect(askAlone(false)).toBe(true);
  });
  it("tells a muted track from a dead one", () => {
    expect(health(track())).toBe("fine");
    expect(health(track(true))).toBe("wait");
    expect(health(track(false, "ended"))).toBe("dead");
    expect(health(undefined)).toBe("dead");
  });
  it("uses an open one again, a delivering one first", () => {
    const muted = track(true), good = track();
    expect(reusable([null, muted, good])).toBe(good);
    expect(reusable([muted])).toBe(muted);
    expect(reusable([track(false, "ended"), null])).toBeUndefined();
  });
  it("keeps one only with the switch, in the iPhone app, in front", () => {
    const yes = { wanted: true, iosApp: true, visible: true, othersHeld: 0, alreadyKept: false, live: true };
    expect(keepIt(yes)).toBe(true);
    for (const no of [{ wanted: false }, { iosApp: false }, { visible: false }, { othersHeld: 1 }, { alreadyKept: true }, { live: false }]) expect(keepIt({ ...yes, ...no })).toBe(false);
  });
});

describe("the page while the address stands still", () => {
  const location = { hash: "#/party" };
  const replaced: string[] = [];
  const heard: string[] = [];
  let r: typeof import("./route.svelte");
  beforeAll(async () => {
    vi.stubGlobal("location", location);
    vi.stubGlobal("history", { state: null, back: () => {}, replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); location.hash = url; } });
    vi.stubGlobal("addEventListener", () => {});
    vi.stubGlobal("dispatchEvent", () => { heard.push("changed"); return true; });
    r = await import("./route.svelte");
  });
  it("changes pages in memory and writes the address once", () => {
    r.holdAddress(true);
    r.go("chats/u1");
    r.go("settings");
    expect(location.hash).toBe("#/party");
    expect(r.route.name).toBe("settings");
    expect(heard).toHaveLength(2);
    r.goBack();
    expect(r.hashNow()).toBe("#/chats/u1");
    expect(replaced).toEqual([]);
    r.holdAddress(false);
    expect(replaced).toEqual(["#/chats/u1"]);
    expect(r.hashNow()).toBe("#/chats/u1");
  });
  it("navigates as before when the microphone is closed", () => {
    r.go("home");
    expect(location.hash).toBe("#/home");
    expect(replaced).toHaveLength(1);
  });
});

describe("the microphone log", () => {
  it("keeps the last 60 with their time only, and can be cleared", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
    const log = await import("./miclog");
    log.clearLog();
    for (let i = 0; i < 70; i++) log.note("event " + i);
    expect(log.lines()).toHaveLength(60);
    expect(log.lines()[0].what).toBe("event 10");
    expect(JSON.parse(store.get("mic.log")!)).toHaveLength(60);
    expect(log.asText().split("\n")[59]).toMatch(/^\d\d:\d\d:\d\d event 69$/);
    log.noteStart("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Mobile/15E148", true);
    expect(log.lines().at(-1)!.what).toBe("app start: iOS 18.5, Home Screen");
    log.clearLog();
    expect(log.lines()).toHaveLength(0);
  });
});
