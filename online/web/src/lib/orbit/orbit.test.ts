import { describe, expect, it } from "vitest";
import { GATE_AT, HZ, bot, jump, dailySeed, makeWorld, newRun, score, step, type Event, type Run } from "./sim";
import { load, keep } from "./best";

function fly(r: Run, seconds: number, input: (r: Run) => boolean, events: Event[] = []) {
  for (let i = 0; i < seconds * HZ && r.state !== "dead"; i++) step(r, input(r), events);
  return r;
}
const days = Array.from({ length: 60 }, (_, i) => new Date(2026, 0, 1 + i * 7)).map((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);

describe("orbit", () => {
  it("is the same course for the same seed", () => {
    const a = makeWorld(7, 2), b = makeWorld(7, 2);
    a.until(900); b.until(900);
    expect(a.items).toEqual(b.items);
    expect(a.motes).toEqual(b.motes);
    expect(dailySeed("2026-12-26")).not.toBe(dailySeed("2026-12-27"));
  });
  it("every daily course can be flown through four planets and more", () => {
    const failed: string[] = [];
    for (const day of days) {
      const r = fly(newRun(dailySeed(day)), 200, bot);
      if (r.state === "dead" || r.worlds < 4) failed.push(`${day}: ${r.cause} at ${r.s.toFixed(0)} h ${r.h.toFixed(1)} world ${r.index}`);
    }
    expect(failed).toEqual([]);
  }, 60000);
  it("holding dives into the planet and ends there; letting go drifts out and lives a while", () => {
    const down = fly(newRun(1), 20, () => true);
    expect(down.state).toBe("dead");
    expect(["burn", "crash"]).toContain(down.cause);
    const up = fly(newRun(1), 3, () => false);
    expect(up.state).toBe("fly");
    expect(up.h).toBeGreaterThan(10);
  });
  it("collects light, scores, and reaches the gate", () => {
    const events: Event[] = [];
    const r = fly(newRun(5), 40, bot, events);
    expect(r.motes).toBeGreaterThan(30);
    expect(score(r)).toBeGreaterThan(1000);
    expect(events.some((e) => e.type === "gate")).toBe(true);
    expect(events.some((e) => e.type === "arrive")).toBe(true);
    expect(GATE_AT).toBeGreaterThan(400);
  });
  it("the first planet forgives: a slow hand still gets through, and the ground throws one back at first", () => {
    for (const day of days) {
      let held = false;
      // looks only ten times a second
      const r = fly(newRun(dailySeed(day)), 45, (r) => (r.tick % 12 ? held : (held = bot(r))));
      expect([day, r.cause, r.worlds > 0]).toEqual([day, "", true]);
    }
    const r = newRun(3), events: Event[] = [];
    fly(r, 4, () => true, events);
    expect(r.state).toBe("fly");
    expect(events.some((e) => e.type === "bounce")).toBe(true);
  }, 60000);
  it("every sort of planet can be flown from its start", () => {
    for (const day of days.slice(0, 30)) for (let n = 0; n < 8; n++) {
      const r = newRun(dailySeed(day));
      jump(r, n);
      fly(r, 60, bot);
      expect([day, n, r.cause]).toEqual([day, n, ""]);
    }
  }, 120000);
  it("has no last planet: the bot flies an hour on twenty days and never meets a dead end", () => {
    const failed: string[] = [];
    let planets = 0, most = 0;
    for (const day of days.slice(0, 20)) {
      const r = newRun(dailySeed(day)), events: Event[] = [];
      for (let minute = 0; minute < 60 && r.state !== "dead"; minute++) {
        fly(r, 60, bot, events);
        events.length = 0;
        most = Math.max(most, r.world.items.length + r.world.motes.length);
      }
      planets += r.worlds;
      if (r.state === "dead") failed.push(`${day}: ${r.cause} on planet ${r.index} (sort ${r.world.kind}+${r.world.guest}) at ${r.s.toFixed(0)}`);
      expect(Number.isFinite(r.points)).toBe(true);
    }
    expect(failed).toEqual([]);
    expect(planets).toBeGreaterThan(20 * 80);
    // the proof does not strip the course bare
    const full = makeWorld(dailySeed(days[0]), 40);
    full.until(600);
    expect(full.items.length).toBeGreaterThan(14);
    expect(most).toBeLessThan(220);
  }, 600000);
  it("stays the same size when one keeps missing the gate", () => {
    const r = newRun(11);
    r.gate = 1e12;
    let most = 0;
    for (let minute = 0; minute < 60; minute++) { fly(r, 60, bot); most = Math.max(most, r.world.items.length + r.world.motes.length); }
    expect([r.state, r.index]).toEqual(["fly", 0]);
    expect(r.s).toBeGreaterThan(60000);
    expect(most).toBeLessThan(220);
  }, 120000);
  it("keeps the best per day, never a friend's", () => {
    const m = new Map<string, string>(), store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    expect(keep("daily", "a", 10, store)).toBe(true);
    expect(keep("daily", "a", 5, store)).toBe(false);
    expect(load("daily", "b", store)).toBe(0);
    // scores of the old game do not count here
    expect([...m.keys()].every((k) => k.startsWith("orbit2."))).toBe(true);
    expect(keep("friend", "a", 99, store)).toBe(false);
  });
});
