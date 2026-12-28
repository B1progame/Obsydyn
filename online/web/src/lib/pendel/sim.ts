// The physics and the course of Pendel: a crystal riding waves of glass. One input, held or not: held it is
// heavy (it dives down slopes and gathers speed), let go it is light (it flies off the crests).
// Pure functions of (seed, hold): fixed steps, no clock, no dice. The course runs towards +z, y is up.
import { rng, hash } from "../flow/course";

export const HZ = 120, STEP = 1 / HZ;
export const LIGHT = 21, HEAVY = 62, VMIN = 17, VMAX = 50, CRUISE = 26;
/** where the storm front wakes: about sixteen friendly seconds in */
export const STORM_Z = 370;
/** how fast the front comes, and how far behind it can ever fall */
/** a crack heals after this many metres; each rough landing gives the front this many */
const HEAL = 200, ROUGH_COST = 8;
export const chase = (z: number) => 24 + difficulty(z);
export const lead = (z: number) => 82 - difficulty(z) * 10;
export const WORLD_LEN = 750;

export type Knot = { z: number; y: number };
export type Pad = { z: number; great: boolean };
export type Thing = {
  id: number; kind: "thorn" | "float" | "gate" | "gap"; z: number; y: number; r: number;
  /** floaters bob: amplitude, phase */
  amp: number; phase: number;
};
export type Course = {
  seed: number; knots: Knot[]; pads: Pad[]; things: Thing[]; winds: Wind[];
  land: () => number; extra: () => number;
  ghost: Run | null; path: { z: number; y: number; air: boolean }[]; furnished: number; nextPad: number; made: number; dropped: number;
};
export type Run = {
  course: Course; tick: number; alive: boolean; began: boolean;
  z: number; y: number; vz: number; vy: number; ground: boolean;
  /** seconds in the air */
  air: number; high: number; holding: boolean;
  chain: number; best: number; score: number; far: number;
  perfects: number; gates: number; jumps: number; world: number;
  done: Set<number>; hurt: number; safe: number; ghost: boolean;
  /** the storm front, as a place on the way; it ends the run when it arrives */
  storm: number; end: "" | "hit" | "storm"; near: boolean; roughs: number;
  /** this flight started on a pad: nobody chose it, so its landing costs nothing */
  padded: boolean;
};
export type Event =
  | { type: "perfect"; chain: number; points: number }
  | { type: "rough" | "fly" | "hit" | "dead" | "land" | "storm" | "close" }
  | { type: "pad"; great: boolean; points: number }
  | { type: "gate"; points: number; id: number }
  | { type: "long"; points: number }
  | { type: "world"; world: number; points: number };

export const dailySeed = (day: string) => hash("pendel-wave:" + day);
export const difficulty = (z: number) => 1 - Math.exp(-Math.max(0, z - 450) / 1100);
export const worldOf = (z: number) => Math.floor(Math.max(0, z) / WORLD_LEN);
/** the four skies: 0 gardens, 1 canyon, 2 storm, 3 aurora. Each round brings them in another order. */
const ORDER = [[0, 1, 2, 3], [1, 3, 0, 2], [2, 0, 3, 1], [3, 2, 1, 0]];
export const lookOf = (world: number) => ORDER[Math.floor(world / 4) % 4][world % 4];
/** the pace the waves pull towards: it creeps up with the distance, and ice glides faster still */
export const cruise = (z: number) => CRUISE + difficulty(z) * 9 + (lookOf(worldOf(z)) === 3 ? 3 : 0);
/** gusts in the storm: up or down, felt only in the air */
export type Wind = { z: number; len: number; a: number };
export const windAt = (c: Course, z: number) => { for (const w of c.winds) if (z >= w.z && z < w.z + w.len) return w.a; return 0; };

// ---------- the land ----------
function grow(c: Course) {
  const last = c.knots[c.knots.length - 1], valley = c.knots.length % 2 === 0, r = c.land, d = difficulty(last.z);
  const a = r(), b = r(), p = r(), q = r();
  // crest, valley, crest ... : the first waves are wide and gentle
  const half = last.z < 260 ? 21 + a * 4 : 16 + a * 11 - d * 2;
  const z = last.z + half;
  const amp = last.z < 260 ? 7 : 5.5 + b * 4 + d * 2;
  const floor = Math.sin(z / 190 + c.seed % 7) * 2.5;
  const y = valley ? floor : floor + amp;
  c.knots.push({ z: Math.round(z * 100) / 100, y: Math.round(y * 100) / 100 });
  if (!valley) {
    // a jump pad on the way up; before each new world a great one
    const great = z + 40 >= c.nextPad;
    if (great) { c.pads.push({ z: z - half * 0.45, great: true }); c.nextPad += WORLD_LEN; }
    else if (z > 330 && p < 0.17 && z + 140 < c.nextPad) c.pads.push({ z: z - half * 0.42, great: false });
    // well behind the crest, so that it never presses anyone into the thorns there
    if (lookOf(worldOf(z)) === 2 && q < 0.6 && !great) c.winds.push({ z: z + 17, len: 24, a: q < 0.36 ? 15 : -13 });
  }
}
function upTo(c: Course, z: number) { while (c.knots[c.knots.length - 1].z < z) grow(c); }
/** the knot at or before z (binary search: cheap and needs no cursor) */
function at(c: Course, z: number) {
  let lo = 0, hi = c.knots.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c.knots[m].z <= z) lo = m; else hi = m; }
  return lo;
}
export function height(c: Course, z: number): number {
  upTo(c, z + 1);
  const i = at(c, z), a = c.knots[i], b = c.knots[i + 1], t = Math.max(0, Math.min(1, (z - a.z) / (b.z - a.z)));
  return a.y + (b.y - a.y) * (0.5 - 0.5 * Math.cos(Math.PI * t));
}
export function slope(c: Course, z: number): number {
  upTo(c, z + 1);
  const i = at(c, z), a = c.knots[i], b = c.knots[i + 1], L = b.z - a.z, t = Math.max(0, Math.min(1, (z - a.z) / L));
  return ((b.y - a.y) * Math.PI * Math.sin(Math.PI * t)) / (2 * L);
}
export const thingY = (t: Thing, tick: number) => (t.amp ? t.y + t.amp * Math.sin(tick / HZ * 1.7 + t.phase) : t.y);

export function makeCourse(seed: number): Course {
  return {
    seed, knots: [{ z: -60, y: 2 }, { z: -34, y: 0 }, { z: -8, y: 9 }, { z: 20, y: 0 }], pads: [], things: [], winds: [],
    land: rng(seed ^ 0x3a71), extra: rng(seed ^ 0x8c19), ghost: null, path: [], furnished: 4, nextPad: WORLD_LEN, made: 0, dropped: 0,
  };
}
function emptyRun(course: Course, ghost: boolean): Run {
  upTo(course, 200);
  return {
    course, tick: 0, alive: true, began: false, z: -5, y: height(course, -5), vz: 20, vy: 0, ground: true, air: 0, high: 0, holding: false,
    chain: 1, best: 1, score: 0, far: 0, perfects: 0, gates: 0, jumps: 0, world: 0, done: new Set(), hurt: -1, safe: 0, ghost, storm: -105, end: "", near: false, roughs: 0, padded: false,
  };
}
export function newRun(seed: number): Run {
  const c = makeCourse(seed);
  ensure(c, 380);
  return emptyRun(c, false);
}

/** an endless course stays small: what lies well behind the crystal is let go */
export function drop(run: Run, floor = run.z - 120) {
  const c = run.course;
  let n = 0;
  while (n < c.knots.length - 3 && c.knots[n + 2].z < floor) n++;
  if (n) { c.knots.splice(0, n); c.furnished -= n; c.dropped += n; }
  while (c.winds.length && c.winds[0].z + c.winds[0].len < floor) c.winds.shift();
  while (c.pads.length && c.pads[0].z < floor) { run.done.delete(-1 - Math.round(c.pads[0].z)); c.pads.shift(); }
  if (c.ghost) for (const key of c.ghost.done) if (-1 - key < floor) c.ghost.done.delete(key);
  for (let i = c.things.length - 1; i >= 0; i--) if (c.things[i].z < floor) { run.done.delete(c.things[i].id); c.things.splice(i, 1); }
}

/** the reference flight runs ahead; what stands in the way is only ever put where it did not go */
export function ensure(c: Course, to: number) {
  upTo(c, to + 120);
  const g = (c.ghost ??= { ...emptyRun(c, true), began: true }), out: Event[] = [];
  // the same first touch and the same rhythm as a player, so that the two fly the same line
  let hold = g.tick ? g.holding : true;
  for (let guard = 0; g.z < to && guard < HZ * 200; guard++) {
    if (g.tick && g.tick % 6 === 0) hold = bot(g);
    step(g, hold, out);
    out.length = 0;
    if (g.tick % 3 === 0) c.path.push({ z: g.z, y: g.y, air: !g.ground });
    while (c.knots[c.furnished + 1] && g.z > c.knots[c.furnished].z + 45) furnish(c, c.furnished++);
  }
}
function furnish(c: Course, k: number) {
  const crest = c.knots[k], prev = c.knots[k - 1];
  if (!prev || crest.y <= prev.y || crest.z < 150) return;
  // the first twenty seconds or so hold nothing that hurts
  const gentle = crest.z < 500, look = lookOf(worldOf(crest.z)), round = Math.floor(worldOf(crest.z) / 4);
  const r = c.extra, d = difficulty(crest.z), a = r(), b = r(), e = r(), f = r(), g = r();
  const nearPad = c.pads.some((p) => p.great && Math.abs(p.z - crest.z) < 130);
  const near = (z: number, w: number) => c.path.filter((m) => Math.abs(m.z - z) < w);
  // from about the first minute on, things come in pairs
  const pair = crest.z > 1500;
  // a break in the glass, just past a crest: fly over it
  let gapped = false;
  if (crest.z > 900 && !nearPad && g > 1 - (0.27 + d * 0.14)) {
    const half = 3 + b * 1.6, z = crest.z + 8 + half, run_up = c.path.filter((m) => m.z > z - half - 7 && m.z < z + half + 1);
    if (run_up.length && run_up.every((m) => m.air && m.y - height(c, m.z) > 2.4)) {
      c.things.push({ id: c.made++, kind: "gap", z, y: height(c, z), r: half, amp: 0, phase: 0 });
      gapped = true;
    }
  }
  if (!gapped && !gentle && !nearPad && a < 0.39 + d * 0.28) {
    // red thorns just past a crest: whoever lets go before the top flies over them
    const z = crest.z + 7 + b * 4, path = near(z, 3), run_up = c.path.filter((m) => m.z > z - 8 && m.z < z);
    // the reference flight must already be in the air well before them, so that no hop is ever asked of it
    if (path.length && path.every((m) => m.y - height(c, m.z) > 3 && m.y - height(c, z) > 3) && run_up.every((m) => m.air)) {
      c.things.push({ id: c.made++, kind: "thorn", z, y: height(c, z) + 0.8, r: 1.15 + e * 0.25, amp: 0, phase: 0 });
      // from the second round on, some stand in two rows
      const z2 = z + 3.2;
      if (round && g < 0.45 && near(z2, 3).every((m) => m.y - height(c, m.z) > 3 && m.y - height(c, z2) > 3)) c.things.push({ id: c.made++, kind: "thorn", z: z2, y: height(c, z2) + 0.8, r: 1.15, amp: 0, phase: 0 });
    }
  }
  // a pad with a red crystal above its flight: take the jump, but do not float away on it
  if (pair && !nearPad && c.pads.some((p) => !p.great && p.z > crest.z - 34 && p.z <= crest.z)) {
    const z = crest.z + 9 + e * 10, path = near(z, 3.5);
    if (path.length && path.every((m) => m.air)) c.things.push({ id: c.made++, kind: "float", z, y: Math.max(...path.map((m) => m.y)) + 4.4, r: 1.5, amp: 0, phase: 0 });
    return;
  }
  const z = crest.z + 14 + e * 18, path = near(z, 3.5);
  if (path.length && path.every((m) => m.air)) {
    const lo = Math.min(...path.map((m) => m.y)), hi = Math.max(...path.map((m) => m.y)), ground = height(c, z);
    if (f < 0.3 || (gentle && f < 0.6)) {
      c.things.push({ id: c.made++, kind: "gate", z, y: path[path.length >> 1].y + 0.7, r: 3, amp: 0, phase: 0 });
      // and one that is only reached by diving under the red above it
      if (pair && g < 0.7) c.things.push({ id: c.made++, kind: "float", z: z - 1, y: hi + 4.6, r: 1.5, amp: 0, phase: 0 });
    }
    // the canyon is full of red stars; under the aurora they ride up and down
    else if (!gentle && !nearPad && f < 0.3 + 0.21 + d * 0.27 + (look === 1 ? 0.2 : 0)) {
      const amp = look === 3 || (round && g < 0.6) ? 1.4 + Math.min(1, round * 0.4) : 0;
      const under = lo - ground > 8 && g > 0.6;
      c.things.push({ id: c.made++, kind: "float", z, y: under ? lo - 4.2 - amp : hi + 5 + amp, r: 1.5, amp, phase: g * 6.28 });
    }
  }
  if (c.path.length > 5000) c.path.splice(0, c.path.length - 2500);
}

// ---------- a step ----------
export function step(run: Run, hold: boolean, out: Event[]) {
  if (!run.alive) return;
  // nothing moves before the first touch
  if (!run.began) { if (!hold) return; run.began = true; }
  run.tick++;
  if (run.safe > 0) run.safe -= STEP;
  run.holding = hold;
  const c = run.course, g = hold ? HEAVY : LIGHT, z0 = run.z;
  if (run.ground) {
    const m = slope(c, run.z), ct = 1 / Math.sqrt(1 + m * m), st = m * ct;
    let v = Math.hypot(run.vz, run.vy);
    // heavy pulls hard down a slope; uphill the weight costs less than it gives
    v += (-(m > 0 ? (hold ? 38 : 9) : g * 0.8) * st + (cruise(run.z) - v) * 0.18) * STEP;
    v = Math.max(VMIN, Math.min(VMAX, v));
    const z = run.z + v * ct * STEP, y = height(c, z), m2 = slope(c, z);
    const flown = run.y + v * st * STEP - 0.5 * g * STEP * STEP;
    const crest = !hold && m > 0 && m2 <= 0;
    run.z = z; run.vz = v * ct; run.vy = v * st;
    if (!hold && (flown > y + 1e-4 || crest)) {
      // off the crest, never weakly: the thorns behind it are always cleared
      run.ground = false; run.air = 0; run.high = 0;
      run.vy = Math.max(run.vy, 12); run.vz = Math.max(run.vz, 18);
      run.y = Math.max(y, flown);
      out.push({ type: "fly" });
    } else { run.y = y; run.vy = v * (m2 / Math.sqrt(1 + m2 * m2)); run.vz = v / Math.sqrt(1 + m2 * m2); }
  } else {
    run.air += STEP;
    run.vy = Math.max(-48, run.vy - (g - windAt(c, run.z)) * STEP);
    run.vz += (cruise(run.z) - run.vz) * 0.06 * STEP;
    run.z += run.vz * STEP; run.y += run.vy * STEP;
    const y = height(c, run.z);
    run.high = Math.max(run.high, run.y - y);
    if (run.y <= y) land(run, y, out);
  }
  for (const p of c.pads) {
    if (p.z < run.z - 6) continue;
    if (p.z > run.z + 6) break;
    const key = -1 - Math.round(p.z);
    // a great pad reaches high: nobody misses the next world
    if (!run.done.has(key) && Math.abs(p.z - run.z) < (p.great ? 3.5 : 2.6) && run.y - height(c, run.z) < (p.great ? 14 : 2.6)) {
      run.done.add(key);
      run.ground = false; run.air = 0; run.high = 0; run.padded = true;
      run.vy = p.great ? 34 : 25; run.vz = Math.max(run.vz, p.great ? 31 : 27); run.y += 0.3;
      const points = (p.great ? 300 : 60) * run.chain; run.score += points; run.jumps++;
      out.push({ type: "pad", great: p.great, points });
    }
  }
  // a light crystal hops over thorns by itself: red on the ground only catches the heavy one
  if (!hold && !run.ghost) for (const t of c.things) {
    // at the last moment, and only if it would really be touched
    const ahead = t.z - run.z - (t.kind === "gap" ? t.r : 0);
    if ((t.kind !== "thorn" && t.kind !== "gap") || run.done.has(t.id) || ahead < 0 || ahead > 3.2 || run.y - (t.kind === "gap" ? height(c, run.z) : t.y) > 1.4) continue;
    run.ground = false; run.vy = Math.max(run.vy, 16); run.vz = Math.max(run.vz, 18);
  }
  for (const t of c.things) {
    if (t.z < run.z - 6 || run.done.has(t.id)) continue;
    if (t.z > run.z + 40) continue;
    if (run.ghost) break;
    const dz = t.z - run.z, dy = thingY(t, run.tick) - (run.y + 0.7);
    if (t.kind === "gate") {
      if (z0 < t.z && run.z >= t.z && Math.abs(dy) < t.r) {
        run.done.add(t.id); run.gates++;
        const points = 120 * run.chain; run.score += points;
        out.push({ type: "gate", points, id: t.id });
      }
    } else if (run.safe <= 0 && (t.kind === "gap" ? Math.abs(dz) < t.r - 0.8 && run.y - height(c, run.z) < 0.3 : dz * dz + dy * dy < (t.r * 0.75 + 0.4) ** 2)) {
      run.safe = 1.3; run.done.add(t.id);
      if (run.hurt > run.z) { run.alive = false; run.end = "hit"; out.push({ type: "dead" }); return; }
      run.storm += 14;
      // out of a break it is thrown back up
      if (t.kind === "gap") { run.ground = false; run.air = 0; run.vy = 18; }
      // the first touch cracks the crystal; it heals after a while
      run.hurt = run.z + HEAL; run.chain = 1;
      run.vz *= 0.7; if (!run.ground) run.vy = Math.max(run.vy * 0.5, 6);
      out.push({ type: "hit" });
    }
  }
  if (run.z > run.far) { run.score += Math.floor(run.z) - Math.floor(run.far); run.far = run.z; }
  if (!run.ghost) {
    // behind the crystal the storm: it never falls further back than its lead, and a slow flight lets it close in
    if (run.z < STORM_Z) run.storm = run.z - lead(run.z);
    else {
      if (z0 < STORM_Z) out.push({ type: "storm" });
      // close behind it tires a little: a last chance for whoever finds the rhythm again
      run.storm = Math.max(run.storm + chase(run.z) * (run.z - run.storm < 34 ? 0.86 : 1) * STEP, run.z - lead(run.z));
      const gap = run.z - run.storm;
      if (gap <= 0) { run.alive = false; run.end = "storm"; out.push({ type: "dead" }); return; }
      if (!run.near && gap < 34) { run.near = true; out.push({ type: "close" }); }
      else if (run.near && gap > 52) run.near = false;
    }
  }
  const w = worldOf(run.z);
  if (w > run.world) {
    run.world = w;
    const points = 500 * run.chain; run.score += points;
    out.push({ type: "world", world: w, points });
  }
  if (!run.ghost && c.ghost) {
    // a little of the reference flight with every step, never a whole stretch in one frame
    if (c.ghost.z < run.z + 340) ensure(c, c.ghost.z + 0.5);
    if (run.tick % 240 === 0) drop(run);
  }
}
function land(run: Run, y: number, out: Event[]) {
  const m = slope(run.course, run.z), ct = 1 / Math.sqrt(1 + m * m), st = m * ct;
  const speed = Math.hypot(run.vz, run.vy) || 1, along = run.vz * ct + run.vy * st, fit = along / speed;
  let v = Math.max(along, speed * 0.8);
  if (run.air > 0.6) {
    if (run.air > 1.9) { const points = Math.round(run.air * 40) * run.chain; run.score += points; out.push({ type: "long", points }); }
    if (fit > 0.972 && m < -0.12) {
      run.chain = Math.min(8, run.chain + 1); run.best = Math.max(run.best, run.chain); run.perfects++; run.storm -= 7;
      v = speed * 1.07;
      const points = 100 * run.chain; run.score += points;
      out.push({ type: "perfect", chain: run.chain, points });
    } else if (fit < 0.82 && !run.padded) { run.chain = 1; v = Math.max(along, 0) * 0.7; run.storm += ROUGH_COST; run.roughs++; out.push({ type: "rough" }); }
    else out.push({ type: "land" });
  }
  v = Math.max(VMIN, Math.min(VMAX, v));
  run.ground = true; run.padded = false; run.air = 0; run.y = y; run.vz = v * ct; run.vy = v * st;
}

// ---------- the reference player ----------
/** how well a flight from here would meet the ground: the weight held (or not) for `k` thirtieths, then the other way */
function meets(run: Run, first: boolean, k: number) {
  const c = run.course;
  let z = run.z, y = run.y, vy = run.vy;
  for (let i = 0; i < 120; i++) {
    vy -= (((i < k ? first : !first) ? HEAVY : LIGHT) - windAt(c, z)) / 30; z += run.vz / 30; y += vy / 30;
    if (y <= height(c, z)) break;
  }
  const m = slope(c, z), fit = (run.vz + vy * m) / Math.sqrt((1 + m * m) * (run.vz * run.vz + vy * vy));
  return fit + (m < -0.12 ? 0.15 : 0);
}
export function bot(run: Run): boolean {
  if (run.ground) return slope(run.course, run.z + run.vz * 0.09) < -0.04;
  if (run.vy > 12) return false;
  let held = -9, free = -9;
  for (const k of [4, 9, 16, 30, 120]) { held = Math.max(held, meets(run, true, k)); free = Math.max(free, meets(run, false, k)); }
  return held > free + 0.01;
}
