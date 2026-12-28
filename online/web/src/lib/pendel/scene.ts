// One frame: the camera, the glass of the waves, every crystal and streak of light. The simulation is flat
// (way z, height y); here the track weaves a little, scenery stands in the deep, and four skies take turns.
import { HEAVY, LIGHT, STORM_Z, WORLD_LEN, height, lookOf, slope, thingY, windAt, type Run, type Thing } from "./sim";
export { lookOf };
import { SOLID_STRIDE, FX_STRIDE, WAVE_STRIDE } from "./gl";

export type V3 = [number, number, number];
export type Particle = { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; size: number; col: V3; shard?: boolean };

const HALF = 4.6, GEMS = 4, SOLIDS = 900, FXS = 2600, WAVES = 12000;
export const HAZARD: V3 = [1.0, 0.09, 0.22];
const GOLD: V3 = [1.3, 0.95, 0.45], GREEN: V3 = [0.3, 1.45, 0.6], WHITE: V3 = [0.9, 0.95, 1.0];

type Look = { zen: V3; hor: V3; sea: V3; lit: V3; glass: V3; acc: V3; sun: V3 };
/** gardens at blue hour, a canyon at dusk, a storm, the aurora over black ice */
export const LOOKS: Look[] = [
  { zen: [0.008, 0.016, 0.085], hor: [0.34, 0.27, 0.62], sea: [0.04, 0.06, 0.18], lit: [0.34, 0.38, 0.72], glass: [0.014, 0.09, 0.3], acc: [0.4, 0.85, 1.25], sun: [0.95, 0.94, 1.05] },
  { zen: [0.04, 0.016, 0.1], hor: [0.85, 0.34, 0.12], sea: [0.1, 0.035, 0.09], lit: [0.8, 0.36, 0.2], glass: [0.11, 0.035, 0.17], acc: [1.35, 0.82, 0.3], sun: [1.6, 0.95, 0.45] },
  { zen: [0.006, 0.012, 0.024], hor: [0.075, 0.17, 0.2], sea: [0.008, 0.022, 0.035], lit: [0.11, 0.21, 0.25], glass: [0.008, 0.075, 0.09], acc: [0.45, 1.05, 1.1], sun: [0.5, 0.62, 0.7] },
  { zen: [0.002, 0.006, 0.022], hor: [0.025, 0.11, 0.14], sea: [0.006, 0.028, 0.045], lit: [0.08, 0.22, 0.25], glass: [0.006, 0.07, 0.11], acc: [0.3, 1.3, 0.8], sun: [0.75, 0.95, 0.9] },
];
/** the skies come round again, each round in another order; a later round also turns its colours a little */
function turned(c: V3, round: number): V3 {
  if (!round) return c;
  const k = [0, 0.22, 0.34, 0.14][round % 4];
  return [c[0] + (c[2] - c[0]) * k, c[1] + (c[0] - c[1]) * k, c[2] + (c[1] - c[2]) * k];
}
const smooth = (t: number) => { const k = Math.max(0, Math.min(1, t)); return k * k * (3 - 2 * k); };
const mixed = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
/** pseudo random but fixed, so nothing flickers */
const rnd = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
export const bend = (z: number) => Math.sin(z / 47) * 2.4 + Math.sin(z / 113 + 1) * 1.6;

export function makeFrame() {
  return {
    cam: new Float32Array(3), right: new Float32Array(3), up: new Float32Array(3), fwd: new Float32Array(3), focal: new Float32Array(2),
    colors: new Float32Array(21), sun: new Float32Array(3), weights: new Float32Array(4),
    time: 0, bolt: 0, off: 0, rush: 0, flash: 0, origin: 0,
    wave: new Float32Array(WAVES * WAVE_STRIDE), waves: 0,
    gem: new Float32Array(GEMS * SOLID_STRIDE), gems: 0, solid: new Float32Array(SOLIDS * SOLID_STRIDE), solids: 0,
    fx: new Float32Array(FXS * FX_STRIDE), fxs: 0,
  };
}
export type Frame = ReturnType<typeof makeFrame>;

export type View = {
  run: Run; time: number; calm: boolean; aspect: number; title: boolean;
  cam: { y: number; wide: number; shake: number };
  /** where the crystal has been: z, y pairs, newest first */
  trail: number[]; parts: Particle[]; flash: number; dead: boolean; card?: boolean;
  /** a clean landing: 1 falling to 0, and how long the chain was */
  burst?: number; combo?: number;
};

function solid(f: Frame, kind: number, p: V3, ax: V3, ay: V3, az: V3, glow = 0, alpha = 1, phase = 0, gem = false) {
  const a = gem ? f.gem : f.solid, n = gem ? f.gems : f.solids;
  if (n >= (gem ? GEMS : SOLIDS)) return;
  const i = n * SOLID_STRIDE;
  a[i] = p[0]; a[i + 1] = p[1]; a[i + 2] = p[2] - f.origin; a[i + 3] = kind;
  a[i + 4] = ax[0]; a[i + 5] = ax[1]; a[i + 6] = ax[2]; a[i + 7] = glow;
  a[i + 8] = ay[0]; a[i + 9] = ay[1]; a[i + 10] = ay[2]; a[i + 11] = phase;
  a[i + 12] = az[0]; a[i + 13] = az[1]; a[i + 14] = az[2]; a[i + 15] = alpha;
  if (gem) f.gems++; else f.solids++;
}
/** a crystal whose long axis points along `dir` */
function crystal(f: Frame, kind: number, p: V3, dir: V3, len: number, wide: number, glow = 0, alpha = 1, phase = 0) {
  const l = Math.hypot(...dir) || 1, y: V3 = [dir[0] / l, dir[1] / l, dir[2] / l];
  const ref: V3 = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const cx = y[1] * ref[2] - y[2] * ref[1], cy = y[2] * ref[0] - y[0] * ref[2], cz = y[0] * ref[1] - y[1] * ref[0], m = Math.hypot(cx, cy, cz) || 1;
  const x: V3 = [cx / m, cy / m, cz / m], z: V3 = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  solid(f, kind, p, [x[0] * wide, x[1] * wide, x[2] * wide], [y[0] * len, y[1] * len, y[2] * len], [z[0] * wide, z[1] * wide, z[2] * wide], glow, alpha, phase);
}
function light(f: Frame, a: V3, b: V3, width: number, alpha: number, col: V3, soft = 1.6) {
  const i = f.fxs * FX_STRIDE, o = f.fx;
  if (i + FX_STRIDE > o.length || alpha <= 0.003) return;
  o[i] = a[0]; o[i + 1] = a[1]; o[i + 2] = a[2] - f.origin; o[i + 3] = width;
  o[i + 4] = b[0]; o[i + 5] = b[1]; o[i + 6] = b[2] - f.origin; o[i + 7] = alpha;
  o[i + 8] = col[0]; o[i + 9] = col[1]; o[i + 10] = col[2]; o[i + 11] = soft;
  f.fxs++;
}
const spark = (f: Frame, p: V3, size: number, alpha: number, col: V3, soft = 2) => light(f, p, p, size, alpha, col, soft);

/** the sky here: two looks blended where one world flows into the next */
function sky(z: number, f: Frame) {
  const at = Math.max(0, z) / WORLD_LEN, w = Math.floor(at), into = (at - w) * WORLD_LEN;
  const k = w === 0 ? 1 : smooth((into + 60) / 130);
  const from = w === 0 ? 0 : w - 1;
  const a = LOOKS[lookOf(from)], b = LOOKS[lookOf(w)];
  const keys = ["zen", "hor", "sea", "lit", "glass", "acc", "sun"] as const;
  keys.forEach((key, i) => f.colors.set(mixed(turned(a[key], Math.floor(from / 4)), turned(b[key], Math.floor(w / 4)), k), i * 3));
  f.weights.fill(0);
  f.weights[lookOf(from)] += 1 - k; f.weights[lookOf(w)] += k;
}

function camera(v: View, f: Frame) {
  const { run } = v, tall = v.aspect < 1, wide = v.cam.wide;
  const a = tall ? 0.5 : 0.82, ahead = tall ? 7.5 : 9;
  // the still for the games page: close, the crystal a little above the middle
  const tz = v.card ? run.z + 1 : run.z + ahead, T: V3 = [bend(tz), v.card ? run.y - 0.6 : v.cam.y, tz];
  const D = v.card ? 15 : (tall ? 27 : 23) + wide * 20, H = v.card ? 3.2 : (tall ? 8 : 4.6) + wide * 13;
  const sh = v.calm ? 0 : v.cam.shake * v.cam.shake * 0.4;
  const C: V3 = [T[0] + D * Math.sin(a) + Math.sin(v.time * 61) * sh, T[1] + H + Math.cos(v.time * 47) * sh, T[2] - D * Math.cos(a)];
  let F: V3 = [T[0] - C[0], T[1] - C[1], T[2] - C[2]];
  const l = Math.hypot(...F);
  F = [F[0] / l, F[1] / l, F[2] / l];
  const rl = Math.hypot(F[2], F[0]), R: V3 = [F[2] / rl, 0, -F[0] / rl];
  const U: V3 = [F[1] * R[2] - F[2] * R[1], F[2] * R[0] - F[0] * R[2], F[0] * R[1] - F[1] * R[0]];
  f.origin = Math.floor(run.z / 16) * 16;
  f.cam.set([C[0], C[1], C[2] - f.origin]); f.right.set(R); f.up.set(U); f.fwd.set(F);
  const rush = v.calm || v.dead ? 0 : Math.max(0, Math.min(1, (Math.hypot(run.vz, run.vy) - 30) / 18));
  f.rush = Math.min(1, rush + (v.calm ? 0 : (v.burst ?? 0) * 0.8));
  const fovy = ((tall ? 64 : 46) + rush * 7 + wide * 7) * (Math.PI / 180), fy = 1 / Math.tan(fovy / 2);
  // on very tall screens the height gives way, so that the way ahead stays in the picture
  const k = tall && v.aspect < 0.5 ? v.aspect / 0.5 : 1;
  f.focal[0] = (fy / v.aspect) * k; f.focal[1] = fy * k;
  // the moon or sun stands ahead, a little to the right of the way
  const az = -a + (tall ? 0.13 : 0.34), sy = 0.1 + wide * 0.02, sl = Math.hypot(1, sy);
  f.sun.set([Math.sin(az) / sl, sy / sl, Math.cos(az) / sl]);
  f.off = f.origin % 2048;
}

/** where a point lands on the screen, -1..1 */
export function screenOf(f: Frame, p: V3): [number, number] {
  const d = [p[0] - f.cam[0], p[1] - f.cam[1], p[2] - f.origin - f.cam[2]];
  const dot = (v: Float32Array) => d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
  const z = dot(f.fwd) || 1;
  return [(dot(f.right) * f.focal[0]) / z, (dot(f.up) * f.focal[1]) / z];
}

/** the marks of one ribbon: way, height, the normal's two parts, side to side. Reused, so a frame makes no rubbish. */
const marks = new Float64Array(5 * 400);
function corner(f: Frame, x: number, y: number, z: number, nx: number, ny: number, nz: number, a: number, b: number, c: number) {
  const o = f.wave, i = f.waves++ * WAVE_STRIDE;
  o[i] = x; o[i + 1] = y; o[i + 2] = z - f.origin;
  o[i + 3] = nx; o[i + 4] = ny; o[i + 5] = nz;
  o[i + 6] = a; o[i + 7] = b; o[i + 8] = c;
}
/** a ribbon of glass with a top and a body that fades into the clouds */
function ribbon(f: Frame, from: number, to: number, stepAt: (z: number) => number, x: (z: number) => number, h: (z: number) => number, m: (z: number) => number, half: number, far: boolean, wrap: number) {
  let n = 0;
  for (let z = from; n < 400; z += stepAt(z)) {
    const at = Math.min(z, to), k = m(at), l = Math.sqrt(1 + k * k), i = n++ * 5;
    marks[i] = at; marks[i + 1] = h(at); marks[i + 2] = 1 / l; marks[i + 3] = -k / l; marks[i + 4] = x(at);
    if (at >= to) break;
  }
  const top = far ? 2 : 0, side = far ? 3 : 1, drop = 26;
  // farthest first: glass lies over glass
  for (let i = n - 2; i >= 0; i--) {
    if (f.waves + 12 > WAVES) return;
    const p = i * 5, q = p + 5;
    const a = marks[p], ya = marks[p + 1], ua = marks[p + 2], wa = marks[p + 3], xa = marks[p + 4], va = a - wrap;
    const b = marks[q], yb = marks[q + 1], ub = marks[q + 2], wb = marks[q + 3], xb = marks[q + 4], vb = b - wrap;
    const r = xa + half, s = xb + half, l = xa - half, t = xb - half;
    corner(f, r, ya - drop, a, 1, 0, 0, drop, va, side); corner(f, s, yb - drop, b, 1, 0, 0, drop, vb, side); corner(f, s, yb, b, 1, 0, 0, 0, vb, side);
    corner(f, r, ya - drop, a, 1, 0, 0, drop, va, side); corner(f, s, yb, b, 1, 0, 0, 0, vb, side); corner(f, r, ya, a, 1, 0, 0, 0, va, side);
    corner(f, r, ya, a, 0, ua, wa, 1, va, top); corner(f, s, yb, b, 0, ub, wb, 1, vb, top); corner(f, t, yb, b, 0, ub, wb, -1, vb, top);
    corner(f, r, ya, a, 0, ua, wa, 1, va, top); corner(f, t, yb, b, 0, ub, wb, -1, vb, top); corner(f, l, ya, a, 0, ua, wa, -1, va, top);
  }
}
function waves(v: View, f: Frame) {
  const c = v.run.course, z = v.run.z, wrap = Math.floor(z / 256) * 256;
  f.waves = 0;
  // two ranges of glass far behind the way, rolling on their own: depth, never in the way
  for (const [off, low, len, half] of [[-58, -12, 41, 7], [-27, -9, 29, 4.5]] as const) {
    const h = (s: number) => low + Math.sin(s / len) * 4.5 + Math.sin(s / (len * 0.43) + 2) * 2;
    const m = (s: number) => (Math.cos(s / len) * 4.5) / len + (Math.cos(s / (len * 0.43) + 2) * 2) / (len * 0.43);
    const st = 7;
    ribbon(f, Math.floor((z - 70) / st) * st, z + 210, () => st, (s) => bend(s) * 0.4 + off, h, m, half, true, wrap);
  }
  const start = Math.floor((z - 48) / 1.5) * 1.5;
  // the way, farthest piece first, with its breaks left open
  const gaps = c.things.filter((t) => t.kind === "gap" && t.z + t.r > start && t.z - t.r < z + 220).sort((a, b) => b.z - a.z);
  let to = z + 220;
  const piece = (from: number) => { if (to > from) ribbon(f, from, to, (s) => (s < z + 75 ? 1.5 : 4.5), bend, (s) => height(c, s), (s) => slope(c, s), HALF, false, wrap); };
  for (const g of gaps) { piece(Math.max(start, g.z + g.r)); to = g.z - g.r; }
  piece(start);
}

const PART = 36;
/** islands, monoliths, ice: fixed by their place, so they are the same every time one passes */
function scenery(v: View, f: Frame) {
  const { run, time } = v;
  for (let k = Math.floor((run.z - 60) / PART); k * PART < run.z + 230; k++) {
    const z0 = k * PART, w = Math.max(0, Math.floor(z0 / WORLD_LEN)), look = lookOf(w), round = Math.floor(w / 4);
    const far = 1 - smooth((z0 - run.z - 170) / 60);
    for (let i = 0; i < 3; i++) {
      const id = k * 7 + i, a = rnd(id, 1), b = rnd(id, 2), c = rnd(id, 3), d = rnd(id, 4);
      const z = z0 + (i + a) * (PART / 3), near = i === 2;
      const x = bend(z) + (near ? -(10 + b * 6) : -(19 + b * 30));
      if (look === 0) {
        // floating gardens: a rock with a crown of crystal
        const y = (near ? -7 : -3) + c * (near ? 6 : 17) + Math.sin(time * 0.35 + id) * 0.5, s = (near ? 1.6 : 2.2) + d * 2.4;
        crystal(f, 4, [x, y - s * 0.85, z], [0.08, -1, 0.05], s * 1.25, s * 0.95, 0, far, a);
        crystal(f, 4, [x, y + s * 0.12, z], [0, 1, 0], s * 0.35, s * 1.15, 0, far, b);
        for (let j = 0; j < 4; j++) {
          const u = rnd(id, j + 10) * 6.28, r = rnd(id, j + 20) * s * 0.75, len = s * (0.35 + rnd(id, j + 30) * 0.75);
          const p: V3 = [x + Math.cos(u) * r, y + len * 0.75, z + Math.sin(u) * r];
          crystal(f, 3, p, [Math.cos(u) * 0.3, 1, Math.sin(u) * 0.3], len, len * 0.2, j === 0 ? 0.8 : j < 3 ? 0.28 : 0.1, far);
          if (j === 0) spark(f, p, len * 1.7, 0.16 * far, [0.6, 0.7, 1.2]);
        }
      } else if (look === 1) {
        // the canyon: broad banded towers, stepped, with veins of amber glass
        if (near && d < 0.45) continue;
        const top = (near ? -4 : 4) + c * (near ? 5 : 18), s = (near ? 2 : 4.2) + d * 3.4;
        // a long prism's point is cut off by a second, wider and shorter one: flat ledges
        // a cluster of them, side by side and leaning apart
        for (const [hi, k, dx, dz] of [[top, 0.7, 0, 0], [top - 6 - b * 4, 1, -s * 0.9, s * 0.8], [top - 12 - b * 5, 0.75, s * 0.85, -s * 0.7]] as const) crystal(f, 4, [x + dx, hi - 20, z + dz], [dx * 0.012, 1, dz * 0.012], 24, s * k, 1, far, a + k);
        if (b > 0.45) crystal(f, 3, [x + s * 1.1, top - 9, z + s * 0.4], [0.06, 1, 0.02], 9, s * 0.16, 0.7, far);
        if (round) crystal(f, 3, [x, top + 6, z], [0.3, 1, 0], 2.2, 0.55, 0.8, far);
      } else if (look === 2) {
        // the storm: black spires leaning into the wind
        const top = (near ? -3 : 2) + c * (near ? 5 : 16), len = (top + 24) / 2, s = (near ? 0.9 : 1.4) + d * 1.6;
        crystal(f, 4, [x, top - len, z], [-0.12 - d * 0.1, 1, -0.16], len, s, 0.4, far, a);
        crystal(f, 4, [x + 2.4, top - len * 1.5, z + 2], [0.2, 1, -0.1], len * 0.6, s * 0.6, 0.4, far, b);
      } else {
        // the ice: shards lying low under the curtains
        const y = -15 + c * 4, s = 2.2 + d * 4;
        for (let j = 0; j < 4; j++) {
          const u = rnd(id, j + 40) - 0.5;
          crystal(f, 3, [x + j * 1.3 - 2, y + s * 0.6, z + u * 5], [u * 0.9, 1, rnd(id, j + 50) - 0.5], s * (1 - j * 0.16), s * 0.24, j === 0 && b > 0.5 ? 0.35 : 0, far);
        }
      }
      // round after round something new stands there: a beacon of light
      if (round && i === 0 && a > 0.4) light(f, [x, -14, z], [x, 18 + b * 14, z], 0.35, 0.1 * far, [f.colors[15], f.colors[16], f.colors[17]], 1.4);
    }
  }
}

function things(v: View, f: Frame) {
  const { run, time } = v, c = run.course, acc: V3 = [f.colors[15], f.colors[16], f.colors[17]];
  for (const p of c.pads) {
    const ahead = p.z - run.z;
    if (ahead < -14 || ahead > 190) continue;
    const col = GREEN, used = run.done.has(-1 - Math.round(p.z)), k = used ? 0.3 : 1;
    const at = (x: number, dz: number, up: number): V3 => [bend(p.z + dz) + x, height(c, p.z + dz) + up, p.z + dz];
    for (const r of [1, 0.55]) for (let i = 0; i < 18; i++) {
      const u = (i / 18) * 6.2831, q = ((i + 1) / 18) * 6.2831;
      light(f, at(Math.cos(u) * HALF * 0.85 * r, Math.sin(u) * 2.4 * r, 0.16), at(Math.cos(q) * HALF * 0.85 * r, Math.sin(q) * 2.4 * r, 0.16), 0.13, 0.95 * k, col, 1.2);
    }
    for (let i = 0; i < 9; i++) {
      const t = (time * (0.7 + rnd(i, 1) * 0.5) + rnd(i, 2)) % 1, x = (rnd(i, 3) - 0.5) * HALF * 1.3, up = t * (p.great ? 13 : 6);
      light(f, at(x, 0, up), at(x, 0, up + (p.great ? 3 : 1.6)), 0.09, (1 - t) * 0.8 * k, col, 1.2);
    }
    if (p.great) for (const x of [-HALF * 0.85, HALF * 0.85]) light(f, at(x, 0, 0), at(x, 0, 22), 0.32, 0.4 * k, col, 1.6);
    // two arrows that climb: up from here
    for (let i = 0; i < 2; i++) {
      const up = 1.3 + ((time * 1.4 + i * 0.5) % 1) * 2.4 + 0.2 * i;
      for (const side of [-1, 1]) light(f, at(side * 1.5, 0, up), at(0, 0, up + 1.1), 0.2, 0.95 * k, col, 1.1);
    }
    spark(f, at(0, 0, 0.6), 5, 0.14 * k, col, 1.4);
  }
  for (const t of c.things) {
    const ahead = t.z - run.z;
    if (ahead < -12 || ahead > 170) continue;
    const y = thingY(t, run.tick), x = bend(t.z), dim = 1 - smooth((ahead - 130) / 40);
    if (t.kind === "gate") gate(v, f, t, x, y, dim);
    else if (t.kind === "gap") {
      // both lips of the break burn red, with shards standing at the corners
      for (const side of [-1, 1]) {
        const e = t.z + side * t.r, ye = height(c, e), xe = bend(e);
        light(f, [xe - HALF, ye + 0.15, e], [xe + HALF, ye + 0.15, e], 0.22, 0.95, HAZARD, 1.2);
        light(f, [xe - HALF, ye + 0.15, e], [xe + HALF, ye + 0.15, e], 1.1, 0.16, HAZARD, 1.6);
        for (const w of [-1, 1]) crystal(f, 1, [xe + w * HALF, ye + 0.6, e], [w * 0.3, 1, -side * 0.3], 1.5, 0.3, 0, 1, t.id + side);
      }
    } else if (t.kind === "thorn") {
      // a hedge of red points, right across the glass
      for (let i = -2; i <= 2; i++) {
        const tall = t.r * (i % 2 ? 1.05 : 1.45) * (1 - Math.abs(i) * 0.08);
        crystal(f, 1, [x + i * 1.6, y - 0.75 + tall * 0.55, t.z], [i * 0.12, 1, rnd(t.id, i + 9) * 0.5 - 0.25], tall, 0.42, 0, dim, t.id + i);
        crystal(f, 1, [x + i * 1.6 + 0.7, y - 0.55, t.z + 0.3], [0.5, 0.7, -0.4], tall * 0.6, 0.26, 0, dim, i);
      }
      spark(f, [x, y, t.z], 4, 0.12 * dim, HAZARD);
    } else {
      // a red star of shards, turning
      for (let i = 0; i < 6; i++) {
        const u = (i / 6) * 6.2831 + time * 0.7 + t.phase, q = rnd(t.id, i) * 2 - 1, s = Math.sqrt(1 - q * q);
        crystal(f, 1, [x, y, t.z], [Math.cos(u) * s, q, Math.sin(u) * s], t.r * (i ? 1 : 1.3), t.r * 0.26, 0, dim, t.id + i);
      }
      spark(f, [x, y, t.z], t.r * 2.6, 0.15 * dim, HAZARD);
      if (t.amp) for (let i = -4; i <= 4; i++) spark(f, [x, t.y + (t.amp * i) / 4, t.z], 0.14, 0.5 * dim, HAZARD);
    }
  }
}
function gate(v: View, f: Frame, t: Thing, x: number, y: number, dim: number) {
  const { run, time } = v, passed = run.done.has(t.id), k = passed ? 0.25 : dim;
  const at = (u: number, r: number): V3 => [x + Math.cos(u) * r, y + Math.sin(u) * r, t.z];
  for (let i = 0; i < 6; i++) {
    const u = (i / 6) * 6.2831 + time * 0.5, w = u + 6.2831 / 6;
    light(f, at(u, t.r), at(w, t.r), 0.14, 0.95 * k, GOLD, 1.2);
    light(f, at(u, t.r), at(w, t.r), 0.8, 0.1 * k, GOLD, 1.6);
    crystal(f, 3, at(u, t.r + 0.6), [Math.cos(u), Math.sin(u), 0], 0.7, 0.18, 0.7 * k, k);
  }
}

const dir = (vz: number, vy: number): [number, number] => { const l = Math.hypot(vz, vy) || 1; return [vz / l, vy / l]; };
/** the crystal itself: wings of shards spread while it is light, drawn in while it is heavy */
function hero(v: View, f: Frame) {
  const { run, time } = v;
  const [cz, cy] = dir(run.vz, run.vy), x = bend(run.z), y = run.y + 0.95, z = run.z;
  const heavy = run.holding, cracked = run.hurt > run.z;
  const axis: V3 = [0, cy, cz], side: V3 = [1, 0, 0], upv: V3 = [0, cz, -cy];
  const spin = time * (heavy ? 6 : 2.2), cs = Math.cos(spin), sn = Math.sin(spin);
  const rx: V3 = [side[0] * cs, upv[1] * sn, upv[2] * sn], rz: V3 = [-side[0] * sn, upv[1] * cs, upv[2] * cs];
  const len = heavy ? 1.85 : 1.55, wide = heavy ? 0.66 : 0.86, sc = (p: V3, k: number): V3 => [p[0] * k, p[1] * k, p[2] * k];
  solid(f, 0, [x, y, z], sc(rx, wide), sc(axis, len), sc(rz, wide), 1.45, 1, 0, true);
  const span = heavy ? 0.75 : 1.7, col: V3 = heavy ? [1.4, 1.0, 0.55] : [0.7, 0.9, 1.35];
  for (const s of [-1, 1]) {
    const p: V3 = [x + s * span, y + upv[1] * (heavy ? 0 : 0.25), z - cz * 0.45];
    crystal(f, 0, p, [s * (heavy ? 0.12 : 0.75), axis[1] - (heavy ? 0 : 0.3), axis[2] - (heavy ? 0 : 0.6)], heavy ? 0.6 : 0.95, 0.16, 1.1);
    light(f, p, [p[0], p[1] - cy * 2.6, p[2] - cz * 2.6], 0.11, heavy ? 0.25 : 0.6, col, 1.3);
  }
  spark(f, [x, y, z], 3.4, 0.17, col, 1.6);
  spark(f, [x, y, z], 0.9, 0.55, col, 1.8);
  if (heavy) for (let i = 0; i < 3; i++) {
    const t = (time * 3.4 + i / 3) % 1;
    light(f, [x, y + 1.2 + t * 2.4, z - 0.4], [x, y + 2 + t * 2.4, z - 0.6], 0.07, (1 - t) * 0.6, col, 1.2);
  }
  const b = v.burst ?? 0;
  if (b > 0) {
    // a clean landing: a gold ring opens round the crystal and the air streaks past
    const r = 1.4 + (1 - b) * (v.calm ? 1 : 6 + (v.combo ?? 1) * 0.5), at = (a: number): V3 => [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
    for (let i = 0; i < 24; i++) light(f, at((i / 24) * 6.283), at(((i + 1) / 24) * 6.283), 0.22 * b, b, GOLD, 1.2);
    if (!v.calm) for (let i = 0; i < 12; i++) {
      const px = x + (rnd(i, 61) - 0.5) * 9, py = y + (rnd(i, 62) - 0.3) * 6, pz = z + 6 - ((time * 40 + rnd(i, 63) * 20) % 20);
      light(f, [px, py, pz], [px, py, pz - 3.5], 0.05, b * 0.8, GOLD, 1.1);
    }
  }
  if (cracked) for (let i = 0; i < 3; i++) spark(f, [x + Math.cos(time * 4 + i * 2.1) * 1.3, y + Math.sin(time * 4 + i * 2.1) * 1.3, z], 0.3, 0.9, HAZARD);
}
/** where the flight would go with the input as it is: a line of beads, gold where the landing would be clean */
function aim(v: View, f: Frame) {
  const { run } = v, c = run.course;
  if (run.ground || v.title) return;
  const g = run.holding ? HEAVY : LIGHT;
  let z = run.z, y = run.y, vy = run.vy, n = 0;
  for (let i = 1; i <= 90; i++) {
    vy -= (g - windAt(c, z)) / 30; z += run.vz / 30; y += vy / 30;
    const low = y <= height(c, z);
    if (low) {
      const m = slope(c, z), fit = (run.vz + vy * m) / Math.sqrt((1 + m * m) * (run.vz * run.vz + vy * vy)), good = fit > 0.955 && m < -0.12;
      const col = good ? GOLD : WHITE, at = (u: number): V3 => [bend(z) + Math.cos(u) * 2.6, height(c, z + Math.sin(u) * 1.3) + 0.2, z + Math.sin(u) * 1.3];
      for (let j = 0; j < 14; j++) light(f, at((j / 14) * 6.283), at(((j + 0.8) / 14) * 6.283), good ? 0.13 : 0.07, good ? 1 : 0.4, col, 1.2);
      if (good) spark(f, [bend(z), height(c, z) + 0.4, z], 3.4, 0.28, GOLD);
      break;
    }
    if (i % 4 === 0 && n++ < 14) spark(f, [bend(z), y + 0.95, z], 0.16, 0.6 * (1 - n / 16), WHITE, 1.4);
  }
}

/** gusts: streaks running the way they push */
function winds(v: View, f: Frame) {
  const { run, time, calm } = v;
  for (const w of run.course.winds) {
    if (w.z + w.len < run.z - 10 || w.z > run.z + 150) continue;
    const up = w.a > 0, col: V3 = up ? [0.55, 1.3, 1.1] : [0.6, 0.75, 1.4], base = height(run.course, w.z + w.len / 2);
    for (let i = 0; i < (calm ? 10 : 26); i++) {
      const z = w.z + rnd(i, 31) * w.len, t = (time * (calm ? 0.25 : 0.9) + rnd(i, 32)) % 1, y = base + 2 + (up ? t : 1 - t) * 16, x = bend(z) + (rnd(i, 33) - 0.5) * 8;
      light(f, [x, y, z], [x, y + 2.2, z], 0.07, Math.sin(t * Math.PI) * 0.75, col, 1.2);
    }
  }
}
function weather(v: View, f: Frame) {
  const { run, time, calm } = v, [gardens, , storm, ice] = f.weights;
  const span = 70, n = calm ? 24 : 60;
  for (let i = 0; i < n; i++) {
    const along = run.z - 20 + ((((rnd(i, 1) * span - run.z) % span) + span) % span);
    const x = bend(along) + (rnd(i, 2) - 0.6) * 30;
    const y = v.cam.y - 9 + rnd(i, 3) * 20;
    if (rnd(i, 4) < storm) {
      const fall = (time * 22 + rnd(i, 5) * 30) % 24, yy = v.cam.y + 14 - fall;
      light(f, [x, yy, along], [x + 0.5, yy + 1.7, along + 0.4], 0.025, 0.32 * storm, [0.55, 0.75, 0.9], 1);
    } else if (rnd(i, 4) < gardens + ice + storm) {
      // slow motes of light in the clear air
      spark(f, [x + Math.sin(time * 0.7 + i), y + Math.sin(time * 0.5 + i * 2) * 0.8, along], 0.12 + rnd(i, 6) * 0.12, 0.45, [f.colors[15], f.colors[16], f.colors[17]], 1.5);
    }
  }
  // lightning, far off and never often
  f.bolt = 0;
  if (storm > 0.3 && !calm) {
    const beat = Math.floor(time / 4.2), t = time - beat * 4.2 - rnd(beat, 8) * 2.6;
    if (t > 0 && t < 0.42) {
      f.bolt = (t < 0.09 ? 1 : t < 0.16 ? 0.25 : t < 0.24 ? 0.8 : (0.42 - t) * 2) * storm;
      let x = -55 - rnd(beat, 2) * 25, z = run.z + 40 + rnd(beat, 3) * 90, y = 40;
      for (let i = 0; i < 11; i++) {
        const nx = x + (rnd(beat, i + 20) - 0.5) * 9, nz = z + (rnd(beat, i + 40) - 0.5) * 9, ny = y - 4.6;
        light(f, [x, y, z], [nx, ny, nz], 0.3, f.bolt, [0.9, 1.1, 1.5], 1);
        light(f, [x, y, z], [nx, ny, nz], 1.8, f.bolt * 0.16, [0.6, 0.9, 1.3], 1.5);
        x = nx; y = ny; z = nz;
      }
    }
  }
}

/** the storm behind: jagged light where it reaches, drawn closer in than it is so that it is seen coming */
function front(v: View, f: Frame) {
  const { run, time, calm } = v, gap = run.z - run.storm;
  if (run.z < STORM_Z || gap > 70 || v.card) return;
  const near = 1 - gap / 70, col: V3 = [1.1, 0.35, 1.5];
  for (let i = 0; i < 3 + Math.round(near * 7); i++) {
    const step = Math.floor(time * (calm ? 0.5 : 7) + i * 3.7), z = run.z - 5 - gap * 0.3 - rnd(i, 71) * 10;
    let x = bend(z) + (rnd(i, 72) - 0.5) * HALF * 4, y = height(run.course, z) + 14 + rnd(i, 73) * 6;
    for (let k = 0; k < 6; k++) {
      const nx = x + (rnd(step + k, i + 74) - 0.5) * 3, ny = y - 2.6;
      light(f, [x, y, z], [nx, ny, z + 0.6], 0.1 + near * 0.12, near * (0.35 + 0.65 * rnd(step, i + 75)), col, 1.3);
      x = nx; y = ny;
    }
  }
}
export function build(v: View, f: Frame) {
  const { run, time } = v;
  f.solids = f.gems = f.fxs = 0;
  camera(v, f);
  sky(run.z, f);
  f.time = time % 4096; f.flash = v.flash;
  waves(v, f);
  weather(v, f);
  winds(v, f);
  scenery(v, f);
  things(v, f);
  if (!v.dead) { hero(v, f); aim(v, f); }
  front(v, f);
  // the ribbon of light left behind
  const t = v.trail, col: V3 = run.chain >= 5 ? GOLD : [f.colors[15], f.colors[16], f.colors[17]];
  for (let i = 2; i + 1 < t.length; i += 2) {
    const k = 1 - i / t.length;
    light(f, [bend(t[i - 2]), t[i - 1] + 0.95, t[i - 2]], [bend(t[i]), t[i + 1] + 0.95, t[i]], 0.07 + k * (0.18 + run.chain * 0.025), k * k * 0.75, col, 1.3);
  }
  for (const p of v.parts) {
    const a = Math.min(1, (p.life / p.max) * 1.6), pos: V3 = [p.x, p.y, p.z];
    if (p.shard) crystal(f, 0, pos, [p.vx, p.vy, p.vz], p.size * 3, p.size, a, a);
    else light(f, pos, [p.x - p.vx * 0.04, p.y - p.vy * 0.04, p.z - p.vz * 0.04], p.size, a, p.col, 1.3);
  }
}
