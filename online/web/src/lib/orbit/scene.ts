// One frame: where the camera is, which planets stand where, and every crystal and streak of light.
// The course lives on a flat strip (s along the orbit, h above ground); here it is bent round the planet.
import { rng } from "../flow/course";
import { AIR, GATE_R, RADIUS, SHIP, STEP, TRACK, drift, eruptH, forces, moonH, windA, type Placed, type Run, type World } from "./sim";
import { SOLID_STRIDE, FX_STRIDE } from "./gl";
export { glow, gemPicture } from "./sprites";

export type V3 = [number, number, number];
export type Particle = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; col: V3; shard?: boolean };

/** deep, mid, bright, air, sky, sun direction in the planet's own frame */
export const LOOKS: { deep: V3; mid: V3; bright: V3; atm: V3; sky: V3; fill: V3 }[] = [
  { deep: [0.008, 0.02, 0.075], mid: [0.055, 0.15, 0.36], bright: [0.5, 0.8, 1.0], atm: [0.28, 0.5, 1.0], sky: [0.003, 0.004, 0.016], fill: [0.12, 0.3, 0.6] },
  { deep: [0.012, 0.004, 0.006], mid: [0.11, 0.035, 0.028], bright: [1.7, 0.42, 0.06], atm: [1.0, 0.3, 0.09], sky: [0.012, 0.002, 0.007], fill: [0.7, 0.18, 0.04] },
  { deep: [0.004, 0.055, 0.075], mid: [0.07, 0.3, 0.28], bright: [0.9, 0.8, 0.52], atm: [0.22, 0.85, 0.68], sky: [0.002, 0.009, 0.014], fill: [0.1, 0.4, 0.32] },
  { deep: [0, 0, 0], mid: [0.5, 0.12, 0.02], bright: [1.5, 0.85, 0.3], atm: [1.0, 0.58, 0.24], sky: [0.006, 0.002, 0.013], fill: [0.7, 0.35, 0.1] },
];
const HAZARD: V3 = [1.0, 0.13, 0.32], SHIPLIGHT: V3 = [0.85, 0.9, 1.0], GOLD: V3 = [1.0, 0.82, 0.45];
const SOLIDS = 700, MOONS = 24, FXS = 2600;

export function makeFrame() {
  return {
    cam: new Float32Array(3), view: new Float32Array(4), focal: new Float32Array(2), twin: new Float32Array(4), twinCol: new Float32Array(3), yaw: new Float32Array(2),
    planet: new Float32Array(8), spin: new Float32Array(2), kind: new Float32Array(2),
    deep: new Float32Array(6), mid: new Float32Array(6), bright: new Float32Array(6), atm: new Float32Array(6),
    sky: new Float32Array(3), sun: new Float32Array(3), rim: new Float32Array(3), fill: new Float32Array(3), hazard: new Float32Array(HAZARD),
    /** things high on the screen step back, for the score and the title: from, to, how much stays */
    top: new Float32Array([0.62, 0.84, 0.3]),
    skySpin: 0, time: 0, rush: 0, flash: 0, heat: 0, ripple: 1, rippleAt: new Float32Array([0.5, 0.5]), vanish: new Float32Array(2),
    solid: new Float32Array(SOLIDS * SOLID_STRIDE), solids: 0, moon: new Float32Array(MOONS * SOLID_STRIDE), moons: 0,
    fx: new Float32Array(FXS * FX_STRIDE), fxs: 0,
  };
}
export type Frame = ReturnType<typeof makeFrame>;

export type View = {
  run: Run; time: number; calm: boolean; aspect: number;
  cam: { h: number; roll: number; shake: number };
  /** where the glider has been: s, h pairs, newest first */
  trail: number[]; parts: Particle[];
  /** the title is up: keep its half of the screen calm */
  title?: boolean;
  flash: number; ripple: number; rippleAt: [number, number]; dead: boolean;
};

const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
const scale = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];
const mixed = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** the same colours turned round the grey axis: each later round of planets gets its own */
const TURNS = [0, 115, -70, 170, 60, -135];
function turned(c: V3, degrees: number): V3 {
  if (!degrees) return c;
  const a = (degrees * Math.PI) / 180, k = (1 - Math.cos(a)) / 3, s = Math.sin(a) / Math.sqrt(3), d = Math.cos(a) + k;
  return [Math.max(0, d * c[0] + (k - s) * c[1] + (k + s) * c[2]), Math.max(0, (k + s) * c[0] + d * c[1] + (k - s) * c[2]), Math.max(0, (k - s) * c[0] + (k + s) * c[1] + d * c[2])];
}
export function lookFor(w: { kind: number; round: number }) {
  const base = LOOKS[w.kind];
  let deg = TURNS[w.round % TURNS.length];
  // red belongs to danger: no later planet may glow red around the red things
  for (let tries = 0; deg && tries < 6; tries++) {
    const [r, g, b] = turned(base.atm, deg);
    if (!(r > g * 1.6 && r > b * 1.1)) break;
    deg += 55;
  }
  return { deep: turned(base.deep, deg), mid: turned(base.mid, deg), bright: turned(base.bright, deg), atm: turned(base.atm, deg), sky: turned(base.sky, deg), fill: turned(base.fill, deg) };
}

/** pseudo random but fixed, so nothing flickers */
const rnd = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };

/** a place on the strip, bent round the planet: s ahead of the glider, h high, x to the side */
export function place(ahead: number, h: number, x = 0): V3 {
  const a = ahead / TRACK, r = RADIUS + h;
  return [x, r * Math.cos(a) - RADIUS, r * Math.sin(a)];
}
/** turns a direction given at the glider into the same direction `ahead` further on */
function bend(v: V3, ahead: number): V3 {
  const a = ahead / TRACK, c = Math.cos(a), s = Math.sin(a);
  return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
}

function solid(f: Frame, kind: number, p: V3, ax: V3, ay: V3, az: V3, glow = 0, alpha = 1, phase = 0) {
  const moon = kind === 4, a = moon ? f.moon : f.solid, n = moon ? f.moons : f.solids;
  if (n >= (moon ? MOONS : SOLIDS)) return;
  const i = n * SOLID_STRIDE;
  a[i] = p[0]; a[i + 1] = p[1]; a[i + 2] = p[2]; a[i + 3] = kind;
  a[i + 4] = ax[0]; a[i + 5] = ax[1]; a[i + 6] = ax[2]; a[i + 7] = glow;
  a[i + 8] = ay[0]; a[i + 9] = ay[1]; a[i + 10] = ay[2]; a[i + 11] = phase;
  a[i + 12] = az[0]; a[i + 13] = az[1]; a[i + 14] = az[2]; a[i + 15] = alpha;
  if (moon) f.moons++; else f.solids++;
}
/** a crystal whose long axis points along `dir` */
function crystal(f: Frame, kind: number, p: V3, dir: V3, len: number, wide: number, thick: number, glow = 0, alpha = 1, phase = 0) {
  const l = Math.hypot(...dir) || 1, y: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  // two axes at right angles to the long one
  const ref: V3 = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const cx: V3 = [y[1] * ref[2] - y[2] * ref[1], y[2] * ref[0] - y[0] * ref[2], y[0] * ref[1] - y[1] * ref[0]];
  const m = Math.hypot(...cx) || 1, x: V3 = [cx[0] / m, cx[1] / m, cx[2] / m];
  const z: V3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  solid(f, kind, p, scale(x, wide), scale(y, len), scale(z, thick), glow, alpha, phase);
}
function light(f: Frame, a: V3, b: V3, width: number, alpha: number, col: V3, soft = 1.6) {
  const i = f.fxs * FX_STRIDE, o = f.fx;
  if (i + FX_STRIDE > o.length || alpha <= 0.003) return;
  o[i] = a[0]; o[i + 1] = a[1]; o[i + 2] = a[2]; o[i + 3] = width;
  o[i + 4] = b[0]; o[i + 5] = b[1]; o[i + 6] = b[2]; o[i + 7] = alpha;
  o[i + 8] = col[0]; o[i + 9] = col[1]; o[i + 10] = col[2]; o[i + 11] = soft;
  f.fxs++;
}
const spark = (f: Frame, p: V3, size: number, alpha: number, col: V3, soft = 2) => light(f, p, p, size, alpha, col, soft);

/** the planet, its colours and the camera */
export function frameView(v: View, f: Frame) {
  const { run } = v;
  const sling = run.state === "sling" ? run.slingT : 0, e = smooth(sling);
  const look = lookFor(run.world), next = run.next ? lookFor(run.next) : look;
  // kept within one turn, so that nothing grows with the length of a flight
  const spin = (run.s / TRACK) % (Math.PI * 2);
  // the old planet falls away behind, the new one comes up from far ahead: one unbroken shot
  const old = smooth(sling * 1.25);
  f.planet[0] = 0; f.planet[1] = -RADIUS - 150 * old; f.planet[2] = -240 * old; f.planet[3] = sling > 0.82 ? 0 : RADIUS;
  if (sling > 0) {
    const far = 1 - e;
    f.planet[4] = -40 * far * far; f.planet[5] = -RADIUS - 55 * far; f.planet[6] = 430 * far; f.planet[7] = RADIUS;
  } else f.planet[7] = 0;
  f.spin[0] = spin; f.spin[1] = sling > 0 ? (e - 1) * 1.4 : 0;
  f.kind[0] = run.world.kind; f.kind[1] = run.next?.kind ?? run.world.kind;
  for (const [i, l] of [look, next].entries()) { f.deep.set(l.deep, i * 3); f.mid.set(l.mid, i * 3); f.bright.set(l.bright, i * 3); f.atm.set(l.atm, i * 3); }
  const k = smooth((sling - 0.2) / 0.7);
  f.sky.set(mixed(look.sky, next.sky, k));
  f.rim.set(mixed(look.atm, next.atm, k));
  f.fill.set(mixed(look.fill, next.fill, k));
  // the sun goes down ahead and comes up behind, once a lap; it never leaves the side entirely
  const turn = sling > 0 ? (1 - k) * spin : spin;
  const sun: V3 = [-0.62, 0.36 + 0.3 * Math.cos(turn), 0.62 - 0.55 * Math.sin(turn)];
  const sl = Math.hypot(...sun);
  f.sun.set([sun[0] / sl, sun[1] / sl, sun[2] / sl]);
  f.skySpin = (run.worlds * 2.1 + spin * (1 - e)) % (Math.PI * 2);

  // a twin planet hanging in the sky, drifting a little
  const tall_ = v.aspect < 1, twin = run.world.twin && sling < 0.5;
  const az = (tall_ ? (run.world.kind === 3 ? -0.25 : -0.2) : -0.46) + Math.sin(v.time * 0.03) * 0.03, hole = run.world.kind === 3, el = hole ? -0.04 : -0.17;
  f.twin.set([Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el), twin ? (tall_ ? 0.065 : 0.09) * (1 - sling * 2) : 0]);
  f.twinCol.set(turned(look.mid, 140));
  // the camera: behind and above, following only part of the way, so that a dive is seen
  const h = v.cam.h, tall = v.aspect < 1;
  const camY = h * 0.7 + 5.6, dist = tall ? 7.6 : 7;
  const horizon = Math.acos(RADIUS / (RADIUS + camY));
  let pitch = horizon + (tall ? 0.01 : 0.02);
  pitch -= Math.sin(Math.PI * Math.min(1, sling)) * pitch * 0.72;
  const rush = v.calm || v.dead ? 0 : Math.max(0, Math.min(1, -run.vh / 8)) * 0.75 + Math.max(0, run.v - 27) / 18 + Math.sin(Math.PI * Math.min(1, sling)) * 0.9;
  f.rush = Math.min(1, rush);
  const fovy = ((tall ? 70 : 56) + (v.calm ? 0 : f.rush * 11)) * (Math.PI / 180);
  const fy = 1 / Math.tan(fovy / 2);
  f.focal[0] = fy / v.aspect; f.focal[1] = fy;
  const sh = v.calm ? 0 : v.cam.shake * v.cam.shake * 0.35;
  const yaw = tall ? 0.135 : 0.24;
  f.yaw[0] = Math.sin(yaw); f.yaw[1] = Math.cos(yaw);
  f.cam[0] = (tall ? 1.35 : 2.1) + Math.sin(v.time * 61) * sh; f.cam[1] = camY + Math.cos(v.time * 47) * sh; f.cam[2] = -dist;
  f.view[0] = Math.sin(pitch); f.view[1] = Math.cos(pitch); f.view[2] = Math.sin(v.cam.roll); f.view[3] = Math.cos(v.cam.roll);
  f.vanish[0] = 0; f.vanish[1] = Math.max(-0.5, Math.min(0.5, Math.tan(pitch - horizon) * fy));
  f.time = v.time; f.flash = v.flash; f.ripple = v.ripple; f.rippleAt[0] = v.rippleAt[0]; f.rippleAt[1] = v.rippleAt[1];
  f.heat = run.state === "sling" ? 0 : Math.min(1, run.heat);
}

/** where a point lands on the screen, 0..1 from the lower left */
export function screenOf(f: Frame, p: V3): [number, number] {
  const wx = p[0] - f.cam[0], dy = p[1] - f.cam[1], wz = p[2] - f.cam[2];
  const dx = wx * f.yaw[1] + wz * f.yaw[0], dz = wz * f.yaw[1] - wx * f.yaw[0];
  const vy = dy * f.view[1] + dz * f.view[0], vz = dz * f.view[1] - dy * f.view[0];
  return [0.5 + (dx * f.focal[0]) / vz / 2, 0.5 + (vy * f.focal[1]) / vz / 2];
}

function glider(v: View, f: Frame) {
  const { run } = v;
  const tilt = Math.max(-0.42, Math.min(0.42, run.vh * 0.045)), cs = Math.cos(tilt), sn = Math.sin(tilt);
  const nose: V3 = [0, sn, cs], upv: V3 = [0, cs, -sn];
  const K = 0.86;
  const at = (x: number, y: number, z: number): V3 => [x * K, run.h + (upv[1] * y + nose[1] * z) * K, (upv[2] * y + nose[2] * z) * K];
  const hot = Math.min(1, run.heat), col = mixed(f.rim as unknown as V3, [1.6, 0.5, 0.1], hot);
  // hull, two swept wings, a fin
  crystal(f, 0, at(0, 0, 0.12), nose, 0.99, 0.215, 0.145, 1);
  for (const side of [-1, 1]) {
    crystal(f, 0, at(side * 0.52, -0.02, -0.28), [side * 0.82, upv[1] * 0.08 + nose[1] * -0.58, nose[2] * -0.58], 0.7, 0.12, 0.04, 1);
    crystal(f, 0, at(side * 0.2, -0.03, -0.5), nose, 0.5, 0.085, 0.085, 0.8);
    // light off the wing tips
    spark(f, at(side * 1.0, 0, -0.6), 0.13, 0.9, col);
  }
  crystal(f, 0, at(0, 0.2, -0.42), [0, upv[1] * 0.75 - nose[1] * 0.66, upv[2] * 0.75 - nose[2] * 0.66], 0.46, 0.035, 0.11, 0.9);
  const thrust = run.held ? 1 : 0.55;
  spark(f, at(0, 0, -0.82), 0.22 + thrust * 0.08, 0.95, SHIPLIGHT, 1.4);
  spark(f, at(0, 0, -0.7), 0.95 + thrust * 0.35, 0.09 + thrust * 0.06 + hot * 0.25, col);
  light(f, at(0, 0, -0.8), at(0, 0, -1.9 - thrust), 0.1, 0.5, col, 1.2);
}

function danger(v: View, f: Frame, it: Placed, ahead: number, fade: number) {
  const { run, time } = v;
  const hit = run.state === "dead" && run.killer === it.id;
  const blink = hit ? 1.2 + Math.sin(time * 14) * 0.6 : 0;
  if (it.k === "rock") {
    const p = place(ahead, it.h);
    for (let i = 0; i < 4; i++) {
      const a = rnd(it.id, i) * 6.28 + time * (0.15 + rnd(it.id, i + 9) * 0.25), b = rnd(it.id, i + 4) * 2 - 1, c = Math.sqrt(1 - b * b);
      crystal(f, 1, p, [Math.cos(a) * c, b, Math.sin(a) * c], it.r * (i ? 1.05 : 1.4), it.r * (i ? 0.3 : 0.46), it.r * (i ? 0.3 : 0.46), blink, fade, it.id + i);
    }
    spark(f, p, it.r * 2.2, 0.07 * fade, HAZARD);
  } else if (it.k === "moon") {
    const h = moonH(it, it.s - run.s), p = place(ahead, h), a = time * 0.12 + it.id, c = Math.cos(a) * it.r, s = Math.sin(a) * it.r;
    solid(f, 4, p, [c, 0, -s], [0, it.r, 0], [s, 0, c], blink, fade, rnd(it.id, 2));
    spark(f, p, it.r * 1.9, 0.055 * fade + blink * 0.1, HAZARD);
    // the way it has swung
    for (let i = 1; i <= 7; i++) {
      const past = moonH(it, it.s - run.s + i * 2.2);
      if (Math.abs(past - h) > 0.25) spark(f, place(ahead, past), it.r * (0.5 - i * 0.05), 0.07 * fade * (1 - i / 8), HAZARD);
    }
  } else if (it.k === "ring") {
    // a sheet of broken crystal; its two edges burn, the free way is above or below
    const from = Math.max(it.s, run.s - 8), to = Math.min(it.s + it.len, run.s + 90);
    for (let s = it.s + Math.ceil((from - it.s) / 2.4) * 2.4; s <= to; s += 2.4) {
      const n = Math.round((s - it.s) * 8), a = s - run.s, size = 0.2 + rnd(n, 3) * 0.16;
      // in the way: red shards, close together at the wall's height
      crystal(f, 1, place(a, it.h + (rnd(n, 7) - 0.5) * it.th * 0.4, (rnd(n, 0) - 0.5) * 2.8), bend([rnd(n, 11) - 0.5, (rnd(n, 12) - 0.5) * 0.25, rnd(n, 13) - 0.3], a), size * 1.7, size * 0.55, size * 0.4, blink, fade, n);
      // beside the way: a little dull stone, never red
      if (n % 3 === 0) {
        const x = (rnd(n, 1) < 0.5 ? -1 : 1) * (3.6 + rnd(n, 2) * 5);
        crystal(f, 3, place(a, it.h + (rnd(n, 8) - 0.5) * 1.6, x), bend([rnd(n, 14) - 0.5, rnd(n, 15) - 0.5, rnd(n, 16) - 0.5], a), size * 1.2, size * 0.45, size * 0.35, 0, fade * 0.6, n);
      }
    }
    // struts between the two edges, so that it reads as a wall and not as rails
    for (let s = it.s + Math.ceil((from - it.s) / 5) * 5; s <= to; s += 5) {
      for (const x of [-1.5, 1.5]) light(f, place(s - run.s, it.h - it.th / 2, x), place(s - run.s, it.h + it.th / 2, x), 0.04, 0.4 * fade, HAZARD, 1);
      light(f, place(s - run.s, it.h, -1.5), place(s - run.s, it.h, 1.5), it.th * 0.6, 0.07 * fade, HAZARD, 1.2);
    }
    for (let s = from; s < to; s += 3) {
      const s2 = Math.min(to, s + 3), end = smooth((s - it.s) / 3) * smooth((it.s + it.len - s) / 3);
      for (const x of [-1.5, 1.5]) for (const e of [-0.5, 0.5]) light(f, place(s - run.s, it.h + e * it.th, x), place(s2 - run.s, it.h + e * it.th, x), 0.045, (0.55 + blink * 0.3) * fade * end, HAZARD, 1);
    }
  } else if (it.k === "erupt") {
    const d = it.s - run.s, top = eruptH(it, d), ground = place(ahead, 0.1);
    const ember: V3 = [1.7, 0.45, 0.05], hotc: V3 = [2.0, 1.35, 0.45];
    const near = smooth(1 - (d - 55) / 40), up = it.top > 0 ? top / it.top : 0;
    // the warning: the ground boils, and a dashed frame shows how high it will reach
    spark(f, ground, 3 + up * 3, (0.3 + 0.18 * Math.sin(time * 11)) * near * fade, ember, 1.5);
    for (const x of [-1.1, 1.1]) {
      for (let y = (time * 2.5) % 1.1; y < it.top - 0.3; y += 1.1) light(f, place(ahead, y, x), place(ahead, y + 0.5, x), 0.06, (0.75 - up * 0.45) * near * fade, HAZARD, 1);
    }
    const beat = 0.65 + 0.35 * Math.sin(time * 9);
    light(f, place(ahead, it.top, -1.35), place(ahead, it.top, 1.35), 0.09, near * fade * beat, HAZARD, 1);
    for (const x of [-1.35, 1.35]) light(f, place(ahead, it.top, x), place(ahead, it.top - 0.7, x), 0.08, near * fade * beat, HAZARD, 1);
    if (top > 0.3) {
      // the column: a white-hot core in a body of fire, broken rock riding up in it
      const head = place(ahead, top);
      // close to the eye the fire stays see-through
      const soft = fade * (0.3 + 0.7 * smooth(d / 18));
      light(f, ground, head, it.w * 1.4, 0.45 * soft, ember, 1.4);
      light(f, ground, head, it.w * 0.65, 0.65 * soft, ember, 1.1);
      light(f, ground, head, 0.22, 0.85 * soft, hotc, 0.9);
      spark(f, head, 2.2, 0.5 * soft, ember, 1.4);
      spark(f, head, 0.8, 0.75 * soft, hotc, 1.6);
      for (let i = 0; i * 1.5 < top; i++) {
        const y = (i * 1.5 + time * 5) % top, a = rnd(it.id, i) * 6.28 + time * 2;
        crystal(f, 1, place(ahead + Math.sin(a) * 0.45, y, Math.cos(a) * 0.45), bend([Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3], ahead), 0.5, 0.25, 0.25, 0.7 + blink, fade, i);
      }
      for (let i = 0; i < 44; i++) {
        const t = (time * (0.6 + rnd(it.id, i) * 0.7) + rnd(it.id, i + 20)) % 1, a = rnd(it.id, i + 40) * 6.28, spread = 0.4 + t * 3.2 * rnd(it.id, i + 60);
        const y = Math.max(0.15, top * (0.55 + t * 0.7) - t * t * top * 0.75);
        const p = place(ahead + Math.sin(a) * spread, y, Math.cos(a) * spread);
        light(f, p, [p[0], p[1] - 0.45 * (1 - t), p[2]], 0.13 * (1 - t * 0.6), (1 - t) * fade, i % 3 ? ember : hotc, 1.2);
      }
      for (let i = 0; i < 18; i++) {
        const u = (i / 18) * 6.2831, q = ((i + 1) / 18) * 6.2831, r = 1 + ((time * 2.2) % 1) * 3.5;
        light(f, place(ahead + Math.sin(u) * r, 0.15, Math.cos(u) * r), place(ahead + Math.sin(q) * r, 0.15, Math.cos(q) * r), 0.09, (1 - (r - 1) / 3.5) * up * fade, ember, 1.2);
      }
    }
  } else if (it.k === "wind") {
    const dir = Math.sign(it.a), pale: V3 = [0.6, 1.0, 0.85];
    for (let i = 0; i < 46; i++) {
      const s = it.s + rnd(it.id, i) * it.len, a = s - run.s;
      if (a < -6 || a > 75) continue;
      const k = Math.abs(windA(it, s) / it.a), t = (rnd(it.id, i + 50) + time * (0.55 + rnd(it.id, i + 90) * 0.4)) % 1;
      const h = 1 + (dir > 0 ? t : 1 - t) * 12, x = (rnd(it.id, i + 130) - 0.5) * 9;
      light(f, place(a, h, x), place(a, h - dir * 2.2, x), 0.045, 0.6 * k * Math.sin(t * Math.PI), pale, 1);
    }
    // arrows where it begins, so that nobody is surprised
    for (let i = 0; i < 3; i++) {
      const h = 4 + i * 2.6 + ((time * 2.5 * dir) % 2.6);
      for (const x of [-2.6, 2.6]) for (const side of [-1, 1]) light(f, place(it.s - run.s, h + dir * 0.5, x), place(it.s - run.s, h - dir * 0.2, x + side * 0.55), 0.06, 0.55 * fade, pale, 1);
    }
  } else {
    // a tide: rings of light falling inwards
    for (let n = 0; n < 4; n++) {
      const s = it.s + (it.len * (n + 0.5)) / 4, a = s - run.s;
      if (a < -5 || a > 75) continue;
      const t = (time * 0.55 + n * 0.25) % 1, r = 8.5 - t * 6;
      for (let i = 0; i < 20; i++) {
        const u = (i / 20) * 6.2831, w = ((i + 0.6) / 20) * 6.2831;
        light(f, place(a, Math.max(0.2, 7 - t * 4 + Math.sin(u) * r), Math.cos(u) * r), place(a, Math.max(0.2, 7 - t * 4 + Math.sin(w) * r), Math.cos(w) * r), 0.06, 0.5 * Math.sin(t * Math.PI) * fade, [0.8, 0.5, 1.5], 1);
      }
    }
  }
}

/** light to gather, and the ribbon that joins it: the good line, drawn into the air */
function motes(v: View, f: Frame, w: World, fade: number) {
  const { run, time } = v;
  const list = w.motes;
  const rim = f.rim as unknown as V3, pale = mixed(rim, [1, 1, 1], 0.55);
  let prev: V3 | null = null, prevS = 0;
  for (let i = Math.max(0, run.mote - 3); i < list.length; i++) {
    const m = list[i], a = m.s - run.s;
    if (a > 72) break;
    if (a < -7) continue;
    const p = place(a, m.h), dim = fade * (1 - smooth((a - 50) / 22));
    if (prev && m.s - prevS < 4) {
      light(f, prev, p, 0.2, 0.07 * dim, rim, 1.5);
      light(f, prev, p, 0.018, 0.42 * dim, pale, 1);
    }
    prev = p; prevS = m.s;
    if (m.got) continue;
    const turn = time * 2.2 + i * 0.7;
    crystal(f, 2, p, bend([Math.sin(turn) * 0.25, 1, 0], a), 0.3, 0.13, 0.13, 1.0, dim, turn);
    spark(f, p, 0.42, 0.18 * dim, pale);
  }
}

function gate(v: View, f: Frame) {
  const { run, time } = v;
  const a = run.gate - run.s;
  if (run.state !== "fly" || a > 130 || a < -3) return;
  const h = run.gateH, k = smooth((130 - a) / 40);
  const at = (u: number, r: number, z = 0): V3 => place(a + z, h + Math.sin(u) * r, Math.cos(u) * r);
  const col: V3 = [1.0, 0.86, 0.6];
  for (let i = 0; i < 6; i++) {
    const u = (i / 6) * 6.2831 + time * 0.5, w = u + 6.2831 / 6;
    light(f, at(u, GATE_R), at(w, GATE_R), 0.13, 0.95 * k, col, 1.2);
    light(f, at(u, GATE_R), at(w, GATE_R), 0.7, 0.1 * k, col, 1.6);
    crystal(f, 2, at(u + 0.52, GATE_R + 0.75), bend([Math.cos(u + 0.52), Math.sin(u + 0.52), 0], a), 0.75, 0.2, 0.2, 0.9 * k, 1);
    const u2 = (i / 6) * 6.2831 - time * 0.8;
    light(f, at(u2, GATE_R * 0.68, 1.5), at(u2 + 0.6, GATE_R * 0.68, 1.5), 0.05, 0.6 * k, col, 1);
  }
  // the way through: rays running into it
  for (let i = 0; i < 14; i++) {
    const t = (rnd(i, 1) + time * 1.3) % 1, u = rnd(i, 2) * 6.2831, r = GATE_R * (1.9 - t * 1.5);
    light(f, at(u, r, -5 + t * 6), at(u, r * 0.86, -4 + t * 6), 0.05, 0.55 * k * Math.sin(t * Math.PI), col, 1);
  }
  spark(f, place(a, h), GATE_R * 1.5, 0.1 * k, col, 1.4);
  // a column of light from the ground marks it from far away
  light(f, place(a, 0), place(a, Math.max(0.3, h - GATE_R - 0.6)), 0.3, 0.2 * k, col, 1.6);
}

export function build(v: View, f: Frame) {
  const { run, calm, time } = v;
  f.solids = f.moons = f.fxs = 0;
  frameView(v, f);
  f.top.set(v.title ? [0.2, 0.42, 0] : [0.62, 0.84, 0.3]);
  const flying = run.state !== "sling";
  const rim = f.rim as unknown as V3;

  if (flying) {
    const w = run.world;
    // the new planet's things appear gently
    const fade = 1 - Math.max(0, run.grace);
    motes(v, f, w, fade);
    for (const it of w.items) {
      const len = it.k === "ring" || it.k === "wind" || it.k === "tide" ? it.len : 0;
      if (it.s - run.s > 92) break;
      if (it.s + len - run.s < -9) continue;
      danger(v, f, it, it.s - run.s, fade * (1 - smooth((it.s - run.s - 68) / 24)));
    }
    gate(v, f);
    // where the air begins: two fine lines that warn before it burns
    const low = smooth((6 - run.h) / 3.5);
    if (low > 0) for (const x of [-2.3, 2.3]) for (let s = 0; s < 36; s += 6) {
      const k = ((((s - run.s) % 36) + 36) % 36) - 3;
      light(f, place(k, AIR, x), place(k + 3, AIR, x), 0.05, low * (0.35 + run.heat * 0.5) * (1 - k / 36), [1.3, 0.45, 0.12], 1);
    }
  }

  if (!v.dead) {
    glider(v, f);
    // where this input leads: a few fading beads ahead
    if (run.state === "fly") {
      let h = run.h, vh = run.vh;
      const span = 84;
      for (let i = 1; i <= span; i++) {
        const ahead = run.v * STEP * i;
        [h, vh] = drift(h, vh, run.held, forces(run.world, run.s + ahead));
        if (h < 0.1) break;
        if (i % 12 === 0) spark(f, place(ahead, h), 0.09, 0.62 * (1 - i / (span + 10)), h < AIR ? [1.5, 0.5, 0.15] : SHIPLIGHT, 1.4);
      }
    }
  }
  // the ribbon of light left behind
  const t = v.trail;
  for (let i = 2; i + 1 < t.length && i < 40; i += 2) {
    const k = 1 - i / 40, a0 = t[i - 2] - run.s - 0.9, a1 = t[i] - run.s - 0.9;
    if (a1 < -3.6 || a1 > 2) break;
    light(f, place(a0, t[i - 1]), place(a1, t[i + 1]), 0.02 + k * 0.035, k * k * 0.4, run.chain >= 12 ? GOLD : rim, 1.4);
  }

  // dust streaming past: the sense of speed, strongest in a dive
  const dust = calm ? 30 : 110, len = calm ? 0.3 : 0.35 + f.rush * 3.4 + run.v * 0.025, travel = run.s + run.worlds * 977;
  for (let i = 0; i < dust; i++) {
    const span = 60;
    const a = ((((rnd(i, 9) * span - travel) % span) + span) % span) - 6;
    const side = rnd(i, 3) < 0.5 ? -1 : 1, x = side * (1.6 + rnd(i, 5) * 11), h = rnd(i, 7) * 16;
    light(f, place(a, h, x), place(a + len, h, x), 0.018, (0.14 + 0.32 * f.rush) * (1 - (a + 6) / span) + 0.04, rim, 1);
  }

  for (const p of v.parts) {
    const a = Math.min(1, (p.life / p.max) * 1.6), pos: V3 = [p.x, p.y, p.z];
    if (p.shard) crystal(f, 0, pos, [p.vx, p.vy, p.vz], p.size * 3, p.size, p.size * 0.35, a, a);
    else light(f, pos, [p.x - p.vx * 0.04, p.y - p.vy * 0.04, p.z - p.vz * 0.04], p.size, a, p.col, 1.3);
  }
}
export const SHIP_R = SHIP;
