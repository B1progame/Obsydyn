// Turns the state of a run into what the renderer draws: camera, colours, crystal and light.
import { TUNNEL, STAGE_LEN, stageOf, hash, type Item } from "./course";
import { mult, type Run } from "./sim";
import { SOLID_STRIDE, FX_STRIDE } from "./gl";

type V3 = [number, number, number];
type Look = { fog: V3; rim: V3; open: number };
export const STAGES: Look[] = [
  { fog: [0.018, 0.008, 0.048], rim: [0.55, 0.36, 1.0], open: 0 },   // obsidian canyon
  { fog: [0.006, 0.028, 0.055], rim: [0.36, 0.78, 1.0], open: 0 },   // glacier hall
  { fog: [0.038, 0.014, 0.012], rim: [1.0, 0.6, 0.34], open: 0 },    // ember rift
  { fog: [0.003, 0.02, 0.03], rim: [0.26, 0.95, 0.72], open: 1 },    // aurora void
];
const HAZARD: V3 = [1.0, 0.13, 0.36];
const SHIP: V3 = [0.75, 0.87, 1], GOLD: V3 = [1.0, 0.74, 0.28];

export type Particle = { x: number; y: number; d: number; vx: number; vy: number; vd: number; life: number; max: number; size: number; col: V3; shard?: boolean };

export type World = {
  run: Run; time: number; calm: boolean; aspect: number;
  cam: { x: number; y: number; roll: number };
  ghost: [number, number] | null;
  trail: number[]; // x, y, d triples, newest first
  parts: Particle[];
  passed: Map<number, number>; // item index -> time it was flown through
  gold: boolean;
  ripple: number; rippleAt: [number, number]; flash: number; shake: number; pulse: number; dead: boolean;
};

export type Frame = ReturnType<typeof makeFrame>;
export function makeFrame() {
  return {
    cam: [0, 0, 0] as V3, look: [0, 0] as [number, number], bend: [0, 0] as [number, number], focal: [1, 1] as [number, number], roll: [1, 0] as [number, number],
    fog: [0, 0, 0] as V3, rim: [0, 0, 0] as V3, hazard: HAZARD, ship: SHIP, open: 0, time: 0, pulse: 0,
    vanish: [0, 0] as [number, number], rippleAt: [0.5, 0.5] as [number, number], ripple: 1, chroma: 0, flash: 0,
    lightPos: new Float32Array(16), lightCol: new Float32Array(12),
    solid: new Float32Array(3200 * SOLID_STRIDE), solids: 0, ghosts: 0,
    fx: new Float32Array(1400 * FX_STRIDE), fxs: 0,
  };
}

// fixed pseudo random numbers per ring, so the walls stand still while we fly past them
const NOISE = Float32Array.from({ length: 4096 }, (_, i) => (hash("n" + i) % 100000) / 100000);
const rnd = (a: number, b: number) => NOISE[(Math.imul(a, 131) + Math.imul(b, 7919) + 17) & 4095];
const mix = (a: V3, b: V3, k: number, out: V3) => { for (let i = 0; i < 3; i++) out[i] = a[i] + (b[i] - a[i]) * k; };

/** one crystal: centre, long axis (unit) with half length, and two thicknesses */
function crystal(f: Frame, kind: number, cx: number, cy: number, cz: number, ux: number, uy: number, uz: number, len: number, wide: number, thick: number, glow = 0, phase = 0, alpha = 1) {
  const i = (f.solids + f.ghosts) * SOLID_STRIDE, a = f.solid;
  if (i + SOLID_STRIDE > a.length) return;
  // two axes at right angles to the long one
  let sx = uy, sy = -ux, sz = 0;
  let s = Math.hypot(sx, sy);
  if (s < 1e-3) { sx = 1; sy = 0; s = 1; }
  sx /= s; sy /= s;
  const tx = uy * sz - uz * sy, ty = uz * sx - ux * sz, tz = ux * sy - uy * sx;
  a[i] = cx; a[i + 1] = cy; a[i + 2] = cz; a[i + 3] = kind;
  a[i + 4] = sx * wide; a[i + 5] = sy * wide; a[i + 6] = sz * wide; a[i + 7] = glow;
  a[i + 8] = ux * len; a[i + 9] = uy * len; a[i + 10] = uz * len; a[i + 11] = phase;
  a[i + 12] = tx * thick; a[i + 13] = ty * thick; a[i + 14] = tz * thick; a[i + 15] = alpha;
  if (kind === 4) f.ghosts++; else f.solids++;
}

function light(f: Frame, ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, alpha: number, col: V3, soft = 1.6) {
  const i = f.fxs * FX_STRIDE, a = f.fx;
  if (i + FX_STRIDE > a.length) return;
  a[i] = ax; a[i + 1] = ay; a[i + 2] = az; a[i + 3] = width;
  a[i + 4] = bx; a[i + 5] = by; a[i + 6] = bz; a[i + 7] = alpha;
  a[i + 8] = col[0]; a[i + 9] = col[1]; a[i + 10] = col[2]; a[i + 11] = soft;
  f.fxs++;
}

const RING = 4.2, FAR = 150;

function walls(f: Frame, d: number) {
  for (let ring = Math.floor((d - 8) / RING); ring * RING < d + FAR; ring++) {
    const at = ring * RING, z = at - d, stage = stageOf(at);
    const inStage = ((at % STAGE_LEN) + STAGE_LEN) % STAGE_LEN;
    // a tall doorway of light marks the start of every new stage
    if (at > 100 && inStage < RING) {
      for (let i = 0; i < 24; i++) {
        const a = ((i + 0.5) / 24) * Math.PI * 2, R = TUNNEL + 0.4;
        crystal(f, 2, Math.cos(a) * R, Math.sin(a) * R, z, -Math.sin(a), Math.cos(a), 0, R * 0.14, 0.14, 0.14, 0.9);
      }
    }
    const n = stage === 3 ? 7 : 18;
    for (let i = 0; i < n; i++) {
      const p = rnd(ring, i), q = rnd(ring, i + 40), s = rnd(ring, i + 80);
      if (stage === 0) {
        // jagged canyon: long blades leaning into the flight direction
        const a = ((i + q * 0.8) / n) * Math.PI * 2, R = TUNNEL + 1.1 + p * 2.6;
        const lean = 0.5 + s * 1.2, tw = (p - 0.5) * 0.9;
        const ux = -Math.sin(a) * tw, uy = Math.cos(a) * tw, ul = Math.hypot(ux, uy, lean);
        crystal(f, 0, Math.cos(a) * R, Math.sin(a) * R, z + q * 3, ux / ul, uy / ul, lean / ul, 2.2 + s * 3, 0.55 + q * 0.9, 0.5 + p * 0.8);
      } else if (stage === 1) {
        // glacier hall: fluted columns along the walls and a rib every few rings
        const a = (i / n) * Math.PI * 2, R = TUNNEL + 1.3;
        crystal(f, 0, Math.cos(a) * R, Math.sin(a) * R, z, 0, 0, 1, RING * 0.62, 0.62 + (i % 3 === 0 ? 0.45 : 0), 0.62, 0, 0);
        if (ring % 5 === 0) crystal(f, 0, Math.cos(a) * (R - 0.7), Math.sin(a) * (R - 0.7), z, -Math.sin(a), Math.cos(a), 0, R * 0.21, 0.34, 0.34, i % 6 === 0 ? 0.5 : 0.12);
      } else if (stage === 2) {
        // ember rift: overlapping plates that twist round the tunnel
        const a = (i / n) * Math.PI * 2 + ring * 0.17, R = TUNNEL + 1.2 + (i % 2) * 0.9;
        const ux = -Math.sin(a), uy = Math.cos(a);
        crystal(f, 0, Math.cos(a) * R, Math.sin(a) * R, z, ux * 0.8, uy * 0.8, 0.6, 2.1 + p, 1.1, 0.22 + q * 0.2, i % 9 === 0 && ring % 2 === 0 ? 0.55 : 0);
      } else {
        // aurora void: loose monoliths, the sky shows through
        if (p < 0.45) continue;
        const a = ((i + q) / n) * Math.PI * 2, R = TUNNEL + 2 + s * 9;
        const ux = (q - 0.5) * 0.5, uy = 1, uz = (s - 0.5) * 0.7, ul = Math.hypot(ux, uy, uz);
        crystal(f, 0, Math.cos(a) * R, Math.sin(a) * R, z + p * 4, ux / ul, uy / ul, uz / ul, 1.6 + p * 4, 0.5 + s * 0.8, 0.5 + q * 0.6, q > 0.88 ? 0.4 : 0);
      }
    }
  }
}

function hazards(f: Frame, it: Item, z: number, run: Run) {
  if (it.kind === "bar") {
    const ang = it.ang + it.spin * (it.d - run.d), ux = Math.cos(ang), uy = Math.sin(ang);
    // clip the bar to the tunnel so it looks wedged into the walls
    const along = -(it.x * ux + it.y * uy), mx = it.x + ux * along, my = it.y + uy * along;
    const off2 = mx * mx + my * my, R = TUNNEL + 1.4, half = Math.sqrt(Math.max(4, R * R - off2));
    crystal(f, 1, mx, my, z, ux, uy, 0, half / 0.85, it.r, it.r, 0, it.d);
    for (const side of [-1, 1]) crystal(f, 1, mx + ux * side * half * 0.86, my + uy * side * half * 0.86, z, ux, uy, 0, 0.9, it.r * 1.7, it.r * 1.7, 0, it.d);
  } else if (it.kind === "iris") {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.13, c = Math.cos(a), s = Math.sin(a);
      // edge of the opening, then blades of dark glass out to the wall
      crystal(f, 1, it.x + c * (it.hole + 0.12), it.y + s * (it.hole + 0.12), z, -s, c, 0, it.hole * 0.31, 0.12, 0.2, 0, i);
      const len = (TUNNEL + 1 - it.hole) / 2, m = it.hole + 0.35 + len;
      crystal(f, 0, it.x + c * m, it.y + s * m, z + 0.15, c, s, 0, len, 1.15 + m * 0.1, 0.25, 0.3);
    }
  }
}

export function build(w: World, f: Frame) {
  const { run, calm } = w;
  f.solids = f.ghosts = f.fxs = 0;
  f.time = w.time;

  // colours, blending into the next stage over its last stretch
  const stage = stageOf(run.d), next = (stage + 1) % 4;
  const k = Math.max(0, ((run.d % STAGE_LEN) - (STAGE_LEN - 90)) / 90);
  mix(STAGES[stage].fog, STAGES[next].fog, k, f.fog);
  mix(STAGES[stage].rim, STAGES[next].rim, k, f.rim);
  f.open = STAGES[stage].open * (1 - k) + STAGES[next].open * k;

  // camera: behind and a little above, leaning into the turns
  const portrait = w.aspect < 1;
  const back = portrait ? 7.4 : 6.2;
  const shake = calm ? 0 : w.shake;
  f.cam = [w.cam.x + Math.sin(w.time * 71) * shake * 0.25, w.cam.y + (portrait ? 2.5 : 2.1) + Math.cos(w.time * 57) * shake * 0.25, -back];
  const speed = (run.speed - 24) / 34;
  // field of view: wide enough for the tunnel on a tall phone, and it opens up with speed
  const base = portrait ? 0.56 : 0.72 * Math.min(w.aspect, 1.9); // tangent of the half angle sideways
  const tanX = base * (1 + (calm ? 0 : speed * 0.14));
  f.focal = [1 / tanX, w.aspect / tanX];
  f.look = [(run.x * 0.93 - f.cam[0]) / 30, (run.y * 0.93 + (portrait ? 1.5 : 1.1) - f.cam[1]) / 22];
  const roll = calm ? 0 : w.cam.roll;
  f.roll = [Math.cos(roll), Math.sin(roll)];
  f.bend = calm ? [0, 0] : [Math.sin(run.d * 0.0047) * 0.00052, Math.sin(run.d * 0.0031 + 1.7) * 0.0003];
  // where the far end of the tunnel lands on screen
  const vz = 130, bx = f.bend[0] * vz * vz - f.cam[0], by = f.bend[1] * vz * vz - f.cam[1], zz = vz - f.cam[2];
  const px = bx - zz * f.look[0], py = by - zz * f.look[1];
  f.vanish = [((px * f.roll[0] - py * f.roll[1]) * f.focal[0]) / zz, ((px * f.roll[1] + py * f.roll[0]) * f.focal[1]) / zz];
  f.chroma = calm ? 0 : 0.0015 + speed * 0.004 + w.shake * 0.02;
  f.ripple = calm ? 1 : w.ripple;
  f.rippleAt = w.rippleAt;
  f.flash = calm ? w.flash * 0.3 : w.flash;
  f.pulse = w.pulse;

  f.ship = w.gold ? GOLD : SHIP;
  walls(f, run.d);

  // gates and crystal in sight
  let lights = 1;
  f.lightPos.fill(0);
  f.lightPos.set([run.x, run.y + 0.2, -0.3, w.dead ? 0.3 : 1.4], 0);
  f.lightCol.set([0.6, 0.75, 1], 0);
  const items = run.course.items;
  for (let i = Math.max(0, run.next - 6); i < items.length; i++) {
    const it = items[i], z = it.d - run.d;
    if (z > FAR) break;
    if (z < -7) continue;
    if (it.kind !== "gate") { hazards(f, it, z, run); continue; }
    const hit = w.passed.get(i), since = hit === undefined ? -1 : w.time - hit;
    if (i < run.next && since < 0) continue; // flown past: gone
    // gates dim as they arrive, so the shard stays the clearest thing on screen
    const grow = since >= 0 ? 1 + since * 2.2 : 1, glow = since >= 0 ? Math.max(0, 0.9 - since * 3.5) : 0.3 + 0.5 * Math.max(0, Math.min(1, (z - 1) / 14));
    if (glow <= 0) continue;
    const spin = calm ? 0 : w.time * 0.5 + it.d;
    for (let s = 0; s < 6; s++) {
      const a = (s / 6) * Math.PI * 2 + spin * 0.4, c = Math.cos(a), sn = Math.sin(a);
      const R = it.r * grow;
      crystal(f, 2, it.x + c * R * 0.92, it.y + sn * R * 0.92, z, -sn, c, 0, R * 0.5, 0.085, 0.085, glow);
      crystal(f, 2, it.x + c * R * 1.34, it.y + sn * R * 1.34, z, c, sn, 0, 0.34, 0.075, 0.075, glow * 0.7);
    }
    // the pure centre
    if (since < 0) {
      light(f, it.x, it.y, z, it.x, it.y, z, it.r * 0.34, 0.5 + 0.15 * Math.sin(w.time * 6), f.rim, 2.4);
      light(f, it.x, it.y, z, it.x, it.y, z, it.r * 1.9, 0.09, f.rim, 1.4);
    }
    if (lights < 4 && z > -2) {
      f.lightPos.set([it.x, it.y, z, 2.6], lights * 4);
      f.lightCol.set(f.rim, lights * 3);
      lights++;
    }
  }

  // beams of light lining up the next stretch, from gate to gate
  let prev: { x: number; y: number; z: number } | null = { x: run.x, y: run.y, z: 0.8 };
  let beams = 0;
  for (let i = run.next; i < items.length && beams < 3; i++) {
    const it = items[i];
    if (it.kind !== "gate") continue;
    const z = it.d - run.d;
    if (beams) light(f, prev.x, prev.y, prev.z, it.x, it.y, z, 0.035, 0.3 / beams, f.rim, 1);
    prev = { x: it.x, y: it.y, z };
    beams++;
  }

  // the shard itself
  if (!w.dead) {
    const bankX = Math.max(-0.35, Math.min(0.35, run.vx * 0.028)), bankY = Math.max(-0.28, Math.min(0.28, run.vy * 0.028));
    const l = Math.hypot(bankX, bankY, 1);
    crystal(f, 3, run.x, run.y, 0.1, bankX / l, bankY / l, 1 / l, 1.05, 0.34, 0.2, 1);
    const tip = Math.max(-0.2, Math.min(0.2, run.vx * 0.02));
    for (const side of [-1, 1]) crystal(f, 3, run.x + side * 0.46, run.y - 0.04 - side * tip, -0.38, side * 0.6, -side * tip, 0.8, 0.62, 0.13, 0.05, 1);
    const hot = 0.5 + Math.min(1, (mult(run.flow) - 1) / 6);
    light(f, run.x, run.y, 0.4, run.x, run.y, 0.4, 0.9 + hot * 0.4, 0.07 + hot * 0.07, f.rim, 2);
    light(f, run.x, run.y, -0.95, run.x, run.y, -0.95, 0.15 + hot * 0.04, 0.95, f.ship, 1.3);
  }
  // ribbon of light it leaves behind
  const t = w.trail;
  const flowW = Math.min(1, (mult(run.flow) - 1) / 6);
  for (let i = 3; i < t.length && i < 36; i += 3) {
    const k = 1 - i / 36, z0 = t[i - 1] - run.d - 1, z1 = t[i + 2] - run.d - 1;
    if (z1 < -2.4) break; // closer to the lens it would smear
    light(f, t[i - 3], t[i - 2], z0, t[i], t[i + 1], z1, 0.03 + k * (0.05 + flowW * 0.06), k * k * (0.5 + flowW * 0.4), w.gold ? GOLD : f.rim, 1.2);
  }
  if (w.ghost) {
    const [gx, gy] = w.ghost;
    crystal(f, 4, gx, gy, 0.6, 0, 0, 1, 0.8, 0.28, 0.18, 0, 0, 0.6);
    light(f, gx, gy, 0.6, gx, gy, 0.6, 0.55, 0.13, f.ship, 2);
  }

  // streaks of dust: the sense of speed
  const dust = calm ? 26 : 90, len = calm ? 0.4 : 0.6 + speed * 3.2;
  for (let i = 0; i < dust; i++) {
    const a = rnd(i, 3) * Math.PI * 2, r = 2.2 + rnd(i, 5) * 5.5, span = 70;
    const z = ((((rnd(i, 9) * span - run.d) % span) + span) % span) - 4;
    light(f, Math.cos(a) * r, Math.sin(a) * r, z, Math.cos(a) * r, Math.sin(a) * r, z + len, 0.016, 0.16 + 0.3 * speed * (1 - z / span), f.rim, 1);
  }
  for (const p of w.parts) {
    const a = Math.min(1, p.life / p.max * 1.6), z = p.d - run.d;
    if (p.shard) {
      const l = Math.hypot(p.vx, p.vy, p.vd) || 1;
      crystal(f, 3, p.x, p.y, z, p.vx / l, p.vy / l, p.vd / l, p.size * 3, p.size, p.size * 0.35, a * 0.8);
    } else light(f, p.x, p.y, z, p.x - p.vx * 0.04, p.y - p.vy * 0.04, z - (p.vd - run.speed * (w.dead ? 0 : 1)) * 0.012, p.size, a, p.col, 1.3);
  }
}
