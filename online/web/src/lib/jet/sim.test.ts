import { describe, expect, it } from "vitest";
import { centre, gates, ground, BRIDGE_A, DECK_A, LENGTH } from "./course";
import { ARMED_AFTER, createRace, idle, place, solidAt, standings, step, HZ, type Race } from "./sim";

const run = (r: Race, seconds: number, input = idle()) => { for (let i = 0; i < seconds * HZ; i++) step(r, input); };
const finite = (r: Race) => r.jets.every((j) => [j.x, j.y, j.z, j.speed, j.yaw, j.pitch, j.roll, j.boost, j.hp].every(Number.isFinite)) && r.missiles.every((m) => [m.x, m.y, m.z].every(Number.isFinite));

describe("the course", () => {
  it("has water at sea, a canyon and mountains", () => {
    expect(ground(0, centre(0, 1000), 1000)).toBeLessThan(0);
    expect(ground(0, centre(0, 12300) + 260, 12300)).toBeGreaterThan(90);
    expect(ground(0, centre(0, 21000) + 700, 21000)).toBeGreaterThan(400);
  });
  it("puts every gate in free air", () => {
    for (let c = 0; c < 3; c++) {
      const r = createRace({ course: c });
      for (const g of gates(c)) expect(solidAt(r, g.x, g.y, g.z, 3), `course ${c} gate at ${g.z}`).toBe("");
    }
  });
  it("can be flown under the bridge, but not through it", () => {
    const r = createRace({ course: 0 }), x = centre(0, BRIDGE_A);
    expect(solidAt(r, x, 40, BRIDGE_A)).toBe("");
    expect(solidAt(r, x, DECK_A, BRIDGE_A)).toBe("rock");
  });
});

describe("the race", () => {
  it("is the same race for the same input", () => {
    const a = createRace({ course: 0 }), b = createRace({ course: 0 });
    run(a, 40); run(b, 40);
    expect(a.jets).toEqual(b.jets);
  });
  for (let course = 0; course < 3; course++) {
    it(`lets every opponent finish course ${course}, and a player who only lets the assist fly`, () => {
      const r = createRace({ course });
      let downs = 0, crashes = 0;
      for (let i = 0; i < 220 * HZ && r.jets.some((j) => !j.finish); i++) {
        step(r, idle());
        for (const e of r.events) if (e.type === "down") { downs++; if (e.by === e.id) crashes++; }
      }
      console.log("course", course, "times", standings(r).map((s) => `${s.id}:${s.time.toFixed(0)}`).join(" "), "downs", downs, "crashes", crashes, "gates", r.jets.map((j) => j.passed).join(","));
      expect(r.jets.filter((j) => !j.finish)).toEqual([]);
      expect(crashes).toBeLessThan(5);
      expect(r.jets[0].passed).toBeGreaterThan(gates(course).length * 0.6);
    }, 60000);
  }
  it("takes a gate, and counts a missed one", () => {
    const r = createRace({ course: 0, alone: true });
    const seen = new Set<string>();
    for (let i = 0; i < 12 * HZ; i++) { step(r, idle()); for (const e of r.events) seen.add(e.type); }
    expect(seen.has("gate")).toBe(true);
    const g = r.gates[r.jets[0].gate], j = r.jets[0];
    j.z = g.z - 1; j.x = g.x + 200; j.y = 80;
    step(r, idle());
    expect(j.penalty).toBeGreaterThan(0);
  });
  it("crashes into the water without help", () => {
    const r = createRace({ course: 0, alone: true, assist: false });
    let down = false;
    for (let i = 0; i < 8 * HZ && !down; i++) { step(r, { ...idle(), climb: -1 }); down = r.jets[0].down > 0; }
    expect(down).toBe(true);
    run(r, 4);
    expect(r.jets[0].down).toBe(0);
  });
  it("keeps off the water with help", () => {
    const r = createRace({ course: 0, alone: true });
    let down = false;
    for (let i = 0; i < 20 * HZ; i++) { step(r, { ...idle(), climb: -0.6 }); down ||= r.jets[0].down > 0; }
    expect(down).toBe(false);
  });
});

describe("boost and weapons", () => {
  it("burns boost and fills it again flying low", () => {
    const r = createRace({ course: 0, alone: true });
    run(r, 4);
    const j = r.jets[0];
    j.boost = 1;
    run(r, 2, { ...idle(), boost: true });
    expect(j.boost).toBeLessThan(0.75);
    expect(j.speed).toBeGreaterThan(260);
    j.boost = 0.1; j.y = 14;
    for (let i = 0; i < HZ; i++) { j.y = 14; step(r, idle()); }
    expect(j.boost).toBeGreaterThan(0.2);
  });
  it("locks on and a missile brings the other down", () => {
    const r = createRace({ course: 0 });
    run(r, ARMED_AFTER);
    const [me, other] = r.jets;
    for (const o of r.jets.slice(2)) o.z = -5000;
    let fired = false, down = false;
    for (let i = 0; i < 9 * HZ && !down; i++) {
      if (!fired) { other.x = me.x; other.y = me.y; other.z = me.z + 300; }
      step(r, { ...idle(), missile: me.lock >= 1 && !fired });
      if (r.missiles.some((m) => m.owner === 0)) fired = true;
      down = other.down > 0;
      other.flares = 0;
    }
    expect(fired).toBe(true);
    expect(down).toBe(true);
    expect(me.kills).toBe(1);
  });
  it("shakes off a missile with flares", () => {
    const r = createRace({ course: 0 });
    run(r, ARMED_AFTER);
    const me = r.jets[0];
    let lost = 0;
    for (let k = 0; k < 4; k++) {
      me.flares = 4; me.flareWait = 0;
      r.missiles.push({ id: 90 + k, owner: 1, target: 0, x: me.x, y: me.y, z: me.z - 200, vx: 0, vy: 0, vz: 300, life: 6 });
      step(r, { ...idle(), flare: true });
      lost += r.events.filter((e) => e.type === "decoyed").length;
      r.missiles.length = 0;
    }
    expect(lost).toBeGreaterThan(1);
  });
  it("stays finite through a long wild flight", () => {
    for (let course = 0; course < 3; course++) {
      const r = createRace({ course, assist: course !== 2 });
      let s = 7;
      const i = idle();
      for (let t = 0; t < 200 * HZ; t++) {
        if (t % 40 === 0) { s = (s * 16807) % 2147483647; i.steer = ((s % 200) - 100) / 100; i.climb = ((s % 140) - 70) / 100; i.boost = s % 3 === 0; i.fire = s % 2 === 0; i.missile = s % 5 === 0; i.flare = s % 7 === 0; i.brake = s % 11 === 0; }
        step(r, i);
        if (t % 60 === 0) expect(finite(r)).toBe(true);
      }
      expect(r.jets[0].z).toBeGreaterThan(LENGTH * 0.5);
      expect(place(r)).toBeGreaterThanOrEqual(1);
    }
  }, 90000);
});
