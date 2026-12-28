// The race itself, without any picture: fixed steps, its own dice, the same input gives the same race.
import { centre, clamp, gates, ground, heading, profile, solids, stacks, BRIDGE_A, BRIDGE_B, LENGTH, type Box, type Gate, type Stack } from "./course";

export const HZ = 60, STEP = 1 / HZ;
export const COUNTDOWN = 3, INTRO = 6, ARMED_AFTER = 7;
/** the field comes in flying: so far behind the start line per second of countdown */
const ROLL_IN = 185;
export const CRUISE = 225, BOOST = 345;

export interface Input { steer: number; climb: number; boost: boolean; brake: boolean; fire: boolean; missile: boolean; flare: boolean }
export const idle = (): Input => ({ steer: 0, climb: 0, boost: false, brake: false, fire: false, missile: false, flare: false });

/** how each opponent flies: lane (-1..1 across the corridor), height above the ground, skill, temper */
export interface Pilot { name: string; lane: number; alt: number; skill: number; fire: number; boost: number; weave: number }
export const PILOTS: readonly Pilot[] = [
  { name: "Kestrel", lane: -0.25, alt: 34, skill: 1.012, fire: 0.45, boost: 0.55, weave: 0.1 }, // the racer: low and clean
  { name: "Sable", lane: 0.45, alt: 60, skill: 0.985, fire: 1, boost: 0.4, weave: 0.25 }, // the hunter
  { name: "Nomad", lane: 0.1, alt: 90, skill: 0.975, fire: 0.35, boost: 0.3, weave: 0.08 }, // the careful one
  { name: "Comet", lane: -0.5, alt: 45, skill: 0.995, fire: 0.6, boost: 0.9, weave: 0.35 }, // the wild one
  { name: "Argo", lane: 0.3, alt: 48, skill: 0.99, fire: 0.7, boost: 0.5, weave: 0.18 },
];

export interface Jet {
  id: number; x: number; y: number; z: number; yaw: number; pitch: number; roll: number; speed: number;
  hp: number; boost: number; boosting: boolean; g: number;
  down: number; safe: number; finish: number; penalty: number; gate: number; passed: number;
  missiles: number; flares: number; missileWait: number; gunWait: number; flareWait: number; firing: boolean;
  lock: number; target: number; warned: number; kills: number; hurt: number; lowFor: number; top: number;
}
export interface Missile { id: number; owner: number; target: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }
export interface Flare { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number }
export type EventType = "gate" | "miss" | "shot" | "hit" | "missile" | "flare" | "down" | "boom" | "back" | "finish" | "scrape" | "go" | "decoyed";
export interface Event { type: EventType; id: number; by?: number; x: number; y: number; z: number }

export interface Options { course: number; alone?: boolean; assist?: boolean; seed?: number; intro?: boolean; peace?: boolean }
export interface Race {
  course: number; assist: boolean; alone: boolean; peace: boolean; tick: number; time: number; rng: number;
  jets: Jet[]; missiles: Missile[]; flares: Flare[]; gates: Gate[]; solids: Box[]; stacks: Stack[]; events: Event[]; nextId: number;
}

function jet(id: number, course: number, z: number, u: number, y: number): Jet {
  return { id, x: centre(course, z) + u, y, z, yaw: 0, pitch: 0, roll: 0, speed: CRUISE * 0.85, hp: 100, boost: 0.5, boosting: false, g: 1, down: 0, safe: 0, finish: 0, penalty: 0, gate: 0, passed: 0, missiles: 2, flares: 4, missileWait: 0, gunWait: 0, flareWait: 0, firing: false, lock: 0, target: -1, warned: 0, kills: 0, hurt: 0, lowFor: 0, top: 0 };
}

export function createRace(o: Options): Race {
  const course = o.course;
  const grid: [number, number, number][] = [[110, 0, 46], [190, -38, 52], [190, 38, 40], [160, -80, 60], [160, 80, 58], [130, 45, 66]];
  const wait = COUNTDOWN + (o.intro ? INTRO : 0);
  return {
    course, assist: o.assist ?? true, alone: !!o.alone, peace: !!o.peace, tick: 0, time: -wait, rng: ((o.seed ?? 1) * 2654435761) >>> 0 || 1,
    jets: (o.alone ? grid.slice(0, 1) : grid).map(([z, u, y], id) => jet(id, course, z - wait * ROLL_IN, u, y)),
    missiles: [], flares: [], gates: gates(course), solids: solids(course), stacks: stacks(course), events: [], nextId: 1,
  };
}

function random(r: Race): number {
  let x = r.rng; x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
  r.rng = x || 1;
  return x / 4294967296;
}
const emit = (r: Race, type: EventType, j: { x: number; y: number; z: number }, id: number, by?: number) => r.events.push({ type, id, by, x: j.x, y: j.y, z: j.z });

/** what a place would hit: the ground or water, a bridge, a rock */
export function solidAt(r: Race, x: number, y: number, z: number, pad = 4): "" | "ground" | "water" | "rock" {
  if (y < pad * 0.7) return "water";
  if (y - pad * 0.7 < ground(r.course, x, z, 4)) return "ground";
  for (const b of r.solids) if (z > b.z0 - pad && z < b.z1 + pad && x > b.x0 - pad && x < b.x1 + pad && y > b.y0 - pad && y < b.y1 + pad) return "rock";
  for (const s of r.stacks) if (y < s.top && Math.abs(z - s.z) < s.r + pad) { const dx = x - s.x, dz = z - s.z, rr = s.r * (1 - 0.45 * Math.max(0, y / s.top)) + pad; if (dx * dx + dz * dz < rr * rr) return "rock"; }
  return "";
}

/** where to be a little further on: the next gate or one's own lane, clear of everything */
export function aim(r: Race, j: Jet, lane: number, alt: number): { x: number; y: number; z: number } {
  const look = 120 + j.speed * 0.95;
  let z = j.z + look;
  const p = profile(z), c = centre(r.course, z);
  let x = c + lane * Math.min(p.w * 0.62, 130), y = Math.max(0, ground(r.course, x, z, 3)) + alt;
  const g = r.gates[j.gate];
  if (g && g.z - j.z < 620 && g.z > j.z) {
    const spread = g.r * 0.45;
    x = g.x + lane * spread; y = g.y + clamp(alt - 50, -spread, spread);
    // close to the ring it is the ring itself that is flown at
    if (g.z - j.z < look) { z = Math.max(j.z + 90, g.z); }
  }
  for (const b of [BRIDGE_A, BRIDGE_B]) if (b > j.z - 60 && b - j.z < 750) { x = centre(r.course, b) + lane * 60; y = 30 + alt * 0.2; }
  // over whatever rises between here and there
  let need = 14;
  for (let k = 0.25; k <= 1; k += 0.25) need = Math.max(need, ground(r.course, j.x + (x - j.x) * k, j.z + look * k, 3) + 26);
  for (const s of r.stacks) if (s.z > j.z && s.z - j.z < look + 120) {
    const at = j.x + (x - j.x) * ((s.z - j.z) / look);
    if (Math.abs(at - s.x) < s.r + 22 && Math.min(j.y, y) < s.top + 10) x = s.x + (at >= s.x ? 1 : -1) * (s.r + 45);
  }
  return { x, y: Math.max(y, need), z };
}

/** stick positions that fly towards a place */
export function towards(j: Jet, t: { x: number; y: number; z: number }): { steer: number; climb: number } {
  const want = Math.atan2(t.x - j.x, Math.max(40, t.z - j.z));
  const pitch = Math.atan2(t.y - j.y, Math.max(60, Math.hypot(t.x - j.x, t.z - j.z) * 0.55));
  return { steer: clamp((want - j.yaw) * 3.4, -1, 1), climb: clamp(pitch / 0.55, -1, 1) };
}

function pilotInput(r: Race, j: Jet, p: Pilot): Input {
  const me = r.jets[0], weave = Math.sin(r.time * 0.45 + j.id * 1.9) * p.weave;
  const t = aim(r, j, p.lane + weave, p.alt + Math.sin(r.time * 0.3 + j.id) * 10);
  const s = towards(j, t), out = idle();
  out.steer = s.steer; out.climb = s.climb;
  out.boost = j.boost > 1 - p.boost && Math.abs(s.steer) < 0.6 && Math.abs(j.x - centre(r.course, j.z)) < profile(j.z).w * 0.7;
  if (j.boosting && j.boost > 0.08) out.boost = true;
  if (!r.peace && r.time > ARMED_AFTER && me && !me.down && !me.finish) {
    // they shoot at whoever is ahead, the player first
    const temper = p.fire * (0.55 + r.course * 0.25);
    const t2 = j.target >= 0 ? r.jets[j.target] : undefined;
    if (t2) {
      const d = t2.z - j.z;
      if (d > 40 && d < 520 && Math.sin(r.time * 0.9 + j.id * 2.7) > 1 - temper * 0.55) out.fire = true;
      if (j.lock >= 1 && random(r) < temper * (t2.id === 0 ? 0.006 : 0.003)) out.missile = true;
    }
  }
  for (const m of r.missiles) if (m.target === j.id && Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z) < 260 && random(r) < 0.03) out.flare = true;
  return out;
}

/** the player's help: keeps off the ground and walls without taking the stick away */
function assisted(r: Race, j: Jet, input: Input): Input {
  const out = { ...input };
  const t = aim(r, j, clamp((j.x - centre(r.course, j.z)) / Math.min(profile(j.z).w * 0.62, 130), -1, 1) * 0.7, 45), s = towards(j, t);
  // how close is trouble along the way the nose points
  let danger = 0;
  for (const after of [0.35, 0.75, 1.2, 1.7]) {
    const x = j.x + Math.sin(j.yaw) * j.speed * after, z = j.z + Math.cos(j.yaw) * j.speed * after, y = j.y + Math.sin(j.pitch) * j.speed * after;
    if (solidAt(r, x, y, z, 14)) { danger = Math.max(danger, 1.25 - after * 0.55); break; }
  }
  j.warned = danger > 0.25 ? Math.min(1, j.warned + STEP * 6) : Math.max(0, j.warned - STEP * 3);
  const help = clamp(danger * 1.5, 0, 1);
  // with the stick let go it follows the course by itself, gently
  const restSteer = Math.abs(input.steer) < 0.08 ? 0.75 : 0, restClimb = Math.abs(input.climb) < 0.08 ? 0.8 : 0;
  out.steer = input.steer + (s.steer - input.steer) * Math.max(help, restSteer);
  out.climb = input.climb + (s.climb - input.climb) * Math.max(help, restClimb);
  return out;
}

function hurt(r: Race, j: Jet, much: number, by: number) {
  if (j.down || j.safe > 0 || j.finish) return;
  j.hp -= much; j.hurt = 1;
  emit(r, "hit", j, j.id, by);
  if (j.hp > 0) return;
  if (by !== j.id && by >= 0) r.jets[by].kills++;
  j.hp = 0; j.down = 3.2; j.boosting = false; j.firing = false; j.lock = 0;
  emit(r, "down", j, j.id, by);
}

function respawn(r: Race, j: Jet) {
  const z = j.z, c = centre(r.course, z);
  j.x = c; j.y = Math.max(0, ground(r.course, c, z)) + 60; j.yaw = heading(r.course, z); j.pitch = 0; j.roll = 0;
  for (const b of [BRIDGE_A, BRIDGE_B]) if (Math.abs(z - b) < 400) j.y = 36;
  j.speed = CRUISE * 0.8; j.hp = 100; j.down = 0; j.safe = 2.5;
  emit(r, "back", j, j.id);
}

function fly(r: Race, j: Jet, input: Input, factor: number) {
  if (j.down > 0) {
    j.down -= STEP; j.roll += STEP * 7; j.speed *= 1 - STEP * 0.5;
    j.y = Math.max(Math.max(0, ground(r.course, j.x, j.z, 3)) + 2, j.y - STEP * 28);
    j.z += j.speed * STEP * 0.6;
    if (j.down <= 0) respawn(r, j);
    return;
  }
  j.safe = Math.max(0, j.safe - STEP); j.hurt = Math.max(0, j.hurt - STEP * 2);
  const wantRoll = input.steer * 1.25, before = j.yaw, pitchBefore = j.pitch;
  j.roll += (wantRoll - j.roll) * Math.min(1, STEP * 6);
  j.yaw += Math.sin(j.roll) * (input.brake ? 1.2 : 0.95) * STEP;
  const run = heading(r.course, j.z);
  j.yaw = clamp(j.yaw, run - 0.85, run + 0.85);
  let wantPitch = input.climb * 0.55;
  if (j.y > 620) wantPitch = Math.min(wantPitch, (680 - j.y) / 200);
  j.pitch += (wantPitch - j.pitch) * Math.min(1, STEP * 3.6);
  const turn = Math.hypot((j.yaw - before) * HZ, (j.pitch - pitchBefore) * HZ);
  j.g += (1 + (turn * j.speed) / 40 - j.g) * Math.min(1, STEP * 8);

  j.boosting = input.boost && j.boost > 0.02;
  const gone = j.boosting && !j.finish;
  j.boost = clamp(j.boost - (gone ? STEP * 0.22 : 0), 0, 1);
  // risk pays: low over the ground or close along rock fills the tank
  const low = j.y - Math.max(0, ground(r.course, j.x, j.z, 3));
  let risk = low < 55 ? 1 - Math.max(0, low - 15) / 40 : 0;
  if (ground(r.course, j.x - 48, j.z, 3) > j.y || ground(r.course, j.x + 48, j.z, 3) > j.y) risk = Math.max(risk, 0.9);
  j.lowFor = risk;
  if (!gone) j.boost = clamp(j.boost + STEP * (0.012 + risk * 0.15), 0, 1);
  const want = (gone ? BOOST : input.brake ? CRUISE - 85 : CRUISE) * factor - Math.sin(j.pitch) * 90;
  j.speed += (want - j.speed) * Math.min(1, STEP * (gone ? 1.5 : 0.9));
  j.top = Math.max(j.top, j.speed);

  const step = j.speed * STEP, zWas = j.z;
  let wind = 0;
  if (r.course === 1) wind = (Math.sin(r.time * 0.83) + Math.sin(r.time * 2.1 + j.id) * 0.5) * 7;
  j.x += Math.sin(j.yaw) * Math.cos(j.pitch) * step + wind * STEP;
  j.y += Math.sin(j.pitch) * step;
  j.z += Math.cos(j.yaw) * Math.cos(j.pitch) * step;
  // nobody leaves the race: far out of the corridor the air pushes back
  const c = centre(r.course, j.z), far = Math.abs(j.x - c) - 900;
  if (far > 0) j.x -= Math.sign(j.x - c) * Math.min(far, 120 * STEP);

  const g = r.gates[j.gate];
  if (g && j.z >= g.z && zWas < g.z) {
    j.gate++;
    if (Math.hypot(j.x - g.x, j.y - g.y) < g.r + 5) { j.passed++; j.boost = clamp(j.boost + 0.16, 0, 1); if (j.passed % 3 === 0) j.missiles = Math.min(4, j.missiles + 1); j.flares = Math.min(4, j.flares + 1); emit(r, "gate", g, j.id); }
    else { if (!j.finish) j.penalty += 2; emit(r, "miss", g, j.id); }
  }

  const hit = solidAt(r, j.x, j.y, j.z);
  if (hit && j.safe <= 0) {
    const soft = hit !== "rock" && (j.id !== 0 ? true : r.assist) && j.pitch > -0.2 && ground(r.course, j.x + Math.sin(j.yaw) * 60, j.z + 60, 3) - j.y < 45;
    if (soft) {
      // a graze: back up and slower, the airframe takes some of it
      j.y = Math.max(ground(r.course, j.x, j.z, 4), 0) + 6; j.pitch = Math.max(0.22, j.pitch); j.speed *= 0.86; j.safe = 0.5;
      j.x += (centre(r.course, j.z) - j.x) * 0.05;
      emit(r, "scrape", j, j.id);
      if (j.id === 0) { j.hp = Math.max(1, j.hp - 8); j.hurt = 1; }
    } else if (j.finish) j.y += 40;
    else { j.hp = 0; j.down = 2.6; j.boosting = false; j.lock = 0; emit(r, "down", j, j.id, j.id); j.y += 6; }
  } else if (hit) j.y = Math.max(j.y, Math.max(ground(r.course, j.x, j.z, 4), 0) + 8);

  if (!j.finish && j.z >= LENGTH) { j.finish = r.time + j.penalty; emit(r, "finish", j, j.id); }
}

const ahead = (j: Jet, o: { x: number; y: number; z: number }) => {
  const dx = o.x - j.x, dy = o.y - j.y, dz = o.z - j.z, d = Math.hypot(dx, dy, dz) || 1;
  const cos = (dx * Math.sin(j.yaw) * Math.cos(j.pitch) + dy * Math.sin(j.pitch) + dz * Math.cos(j.yaw) * Math.cos(j.pitch)) / d;
  return { d, angle: Math.acos(clamp(cos, -1, 1)) };
};

function arms(r: Race, j: Jet, input: Input) {
  j.missileWait -= STEP; j.gunWait -= STEP; j.flareWait -= STEP;
  j.firing = false;
  if (j.down || j.finish || r.time < 0) { j.lock = 0; return; }
  // the nearest one in front is the one the sights take
  let best = -1, score = 1e9;
  for (const o of r.jets) {
    if (o === j || o.down || o.finish) continue;
    const a = ahead(j, o), s = a.d * (1 + a.angle * 6);
    if (a.d < 1500 && a.angle < 0.3 && s < score) { best = o.id; score = s; }
  }
  if (best !== j.target) { j.target = best; j.lock = 0; }
  j.lock = best >= 0 && r.time > ARMED_AFTER && j.missiles > 0 ? Math.min(1, j.lock + STEP / (j.id ? 1.8 : 1.1)) : Math.max(0, j.lock - STEP * 3);
  if (input.fire && !r.peace && r.time > ARMED_AFTER) {
    j.firing = true;
    if (j.gunWait <= 0) {
      j.gunWait = 0.09;
      emit(r, "shot", j, j.id);
      const t = best >= 0 ? r.jets[best] : undefined;
      if (t) {
        const a = ahead(j, t);
        // the player's aim gets a little help, the others scatter
        const cone = j.id === 0 ? 0.055 + 5 / a.d : 0.02 + 3 / a.d;
        if (a.d < 800 && a.angle < cone && (j.id === 0 || random(r) < 0.3)) hurt(r, t, j.id === 0 ? 5 : 2 + r.course * 0.6, j.id);
      }
    }
  }
  if (input.missile && !r.peace && j.missiles > 0 && j.missileWait <= 0 && r.time > ARMED_AFTER) {
    j.missiles--; j.missileWait = 1.1;
    const v = j.speed + 40;
    r.missiles.push({ id: r.nextId++, owner: j.id, target: j.lock >= 1 ? j.target : -1, x: j.x, y: j.y - 2, z: j.z + 6, vx: Math.sin(j.yaw) * Math.cos(j.pitch) * v, vy: Math.sin(j.pitch) * v, vz: Math.cos(j.yaw) * Math.cos(j.pitch) * v, life: 6 });
    emit(r, "missile", j, j.id);
    j.lock = 0;
  }
  if (input.flare && j.flares > 0 && j.flareWait <= 0) {
    j.flares--; j.flareWait = 0.8;
    for (const s of [-1, 1]) r.flares.push({ x: j.x, y: j.y - 2, z: j.z - 4, vx: s * 22 + Math.sin(j.yaw) * j.speed * 0.55, vy: -8, vz: Math.cos(j.yaw) * j.speed * 0.55, life: 2.6 });
    emit(r, "flare", j, j.id);
    for (const m of r.missiles) if (m.target === j.id && Math.hypot(m.x - j.x, m.y - j.y, m.z - j.z) < 600 && random(r) < (j.id === 0 ? 0.92 : 0.7)) { m.target = -1; emit(r, "decoyed", m, j.id); }
  }
}

function missiles(r: Race) {
  for (let i = r.missiles.length - 1; i >= 0; i--) {
    const m = r.missiles[i], t = m.target >= 0 ? r.jets[m.target] : undefined;
    let speed = Math.hypot(m.vx, m.vy, m.vz);
    speed = Math.min(560, speed + 320 * STEP);
    let dx = m.vx, dy = m.vy, dz = m.vz;
    if (t && !t.down) {
      const d = Math.hypot(t.x - m.x, t.y - m.y, t.z - m.z) || 1;
      const k = Math.min(1, STEP * (m.life < 5.6 ? 3.6 : 0.5));
      const n = Math.hypot(dx, dy, dz) || 1;
      dx = dx / n + ((t.x - m.x) / d - dx / n) * k; dy = dy / n + ((t.y - m.y) / d - dy / n) * k; dz = dz / n + ((t.z - m.z) / d - dz / n) * k;
    }
    const n = Math.hypot(dx, dy, dz) || 1;
    m.vx = (dx / n) * speed; m.vy = (dy / n) * speed; m.vz = (dz / n) * speed;
    m.x += m.vx * STEP; m.y += m.vy * STEP; m.z += m.vz * STEP;
    m.life -= STEP;
    let boom = m.life <= 0 || !!solidAt(r, m.x, m.y, m.z, 1);
    for (const o of r.jets) {
      if (o.id === m.owner || o.down || o.finish) continue;
      if (Math.hypot(o.x - m.x, o.y - m.y, o.z - m.z) < (o.id === 0 ? 13 : 18)) { hurt(r, o, o.id === 0 ? 55 + r.course * 8 : 100, m.owner); boom = true; break; }
    }
    if (boom) { emit(r, "boom", m, m.owner); r.missiles.splice(i, 1); }
  }
  for (let i = r.flares.length - 1; i >= 0; i--) {
    const f = r.flares[i];
    f.vy -= 14 * STEP; f.vx *= 1 - STEP; f.vz *= 1 - STEP;
    f.x += f.vx * STEP; f.y = Math.max(1, f.y + f.vy * STEP); f.z += f.vz * STEP;
    if ((f.life -= STEP) <= 0) r.flares.splice(i, 1);
  }
}

/** one sixtieth of a second */
export function step(r: Race, input: Input): void {
  r.events.length = 0;
  r.tick++;
  const was = r.time;
  r.time += STEP;
  if (r.time < 0) {
    // rolling in: everybody holds their place in the formation
    for (const j of r.jets) {
      const g = [0, -38, 38, -80, 80, 45][j.id];
      const t = { x: centre(r.course, j.z + 300) + g, y: 50 + (j.id % 3) * 8, z: j.z + 300 };
      j.speed = ROLL_IN;
      fly(r, j, { ...idle(), ...towards(j, t) }, ROLL_IN / CRUISE);
    }
    return;
  }
  if (was < 0) emit(r, "go", r.jets[0], 0);
  const me = r.jets[0];
  for (const j of r.jets) {
    let i: Input, factor = 1;
    if (j.id === 0) {
      i = me.finish ? { ...idle(), ...towards(me, aim(r, me, 0, 70)) } : r.assist ? assisted(r, me, input) : input;
      if (!r.assist) me.warned = 0;
    } else {
      const p = PILOTS[j.id - 1];
      i = pilotInput(r, j, p);
      // the field stays together enough to be a race: a little faster behind, a little slower far ahead
      const gap = me.z - j.z;
      factor = p.skill * (0.945 + r.course * 0.028) * (1 + clamp(gap / 9000, -0.075 + r.course * 0.012, 0.11));
    }
    fly(r, j, i, factor);
    arms(r, j, i);
  }
  missiles(r);
}

/** finishing times; those still flying are reckoned on from where they are */
export function standings(r: Race): { id: number; time: number; done: boolean }[] {
  return r.jets
    .map((j) => ({ id: j.id, done: !!j.finish, time: j.finish || r.time + j.penalty + Math.max(0, LENGTH - j.z) / (CRUISE * 1.02) }))
    .sort((a, b) => a.time - b.time || a.id - b.id);
}
/** place right now, 1 is first */
export function place(r: Race): number {
  const me = r.jets[0];
  if (me.finish) return 1 + r.jets.filter((j) => j.id && j.finish && j.finish < me.finish).length;
  return 1 + r.jets.filter((j) => j.id && (j.finish || j.z > me.z)).length;
}
