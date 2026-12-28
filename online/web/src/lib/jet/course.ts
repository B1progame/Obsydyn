// The one long course: sea, coast, suspension bridge, river canyon, forest, snow mountains, lake.
// Pure functions of the place, so the simulation and the picture always agree about the ground.
export const LENGTH = 27000;
export const COURSES = 3; // 0 golden hour, 1 storm, 2 night

export const smooth = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function hash(x: number, y: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise(x: number, y: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash(ix, iy), hash(ix + 1, iy), u), lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), u), v) * 2 - 1;
}
export function fbm(x: number, y: number, octaves: number): number {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y) * amp; amp *= 0.5;
    const nx = x * 1.62 - y * 1.21, ny = x * 1.21 + y * 1.62; x = nx + 17.3; y = ny - 9.1;
  }
  return sum;
}

const PHASE = [0.4, 2.3, 4.4];
/** the middle of the flyable corridor at this distance */
export function centre(course: number, z: number): number {
  const p = PHASE[course] ?? 0.4, ramp = smooth(0, 2500, z);
  return ramp * (380 * Math.sin(z / 2100 + p) + 130 * Math.sin(z / 830 + p * 2.3));
}
/** which way the corridor runs there, radians from straight ahead */
export const heading = (course: number, z: number) => Math.atan((centre(course, z + 20) - centre(course, z - 20)) / 40);

//         z,     half width, left wall, right wall, floor, wall depth, roughness
const KEYS: readonly (readonly number[])[] = [
  [0, 900, 0, 0, -40, 200, 0],
  [3800, 700, 0, 0, -35, 200, 0],
  [5200, 240, 0, 170, -28, 110, 30],
  [7000, 270, 0, 190, -28, 120, 40],
  [7900, 240, 130, 160, -26, 120, 30],
  [8600, 230, 150, 170, -24, 120, 35],
  [9600, 120, 270, 250, -10, 90, 45],
  [11800, 135, 260, 280, -10, 80, 40],
  [12900, 95, 290, 270, -10, 90, 45],
  [14400, 520, 110, 90, 16, 800, 22],
  [17300, 450, 120, 120, 20, 800, 26],
  [19000, 260, 640, 700, 34, 620, 130],
  [20800, 100, 850, 800, 46, 420, 110],
  [23000, 130, 780, 860, 36, 430, 130],
  [24600, 760, 380, 460, -30, 1000, 110],
  [28500, 900, 420, 420, -35, 1100, 100],
];

export interface Profile { w: number; left: number; right: number; floor: number; depth: number; rough: number }
export function profile(z: number): Profile {
  let i = 0;
  while (i < KEYS.length - 2 && z > KEYS[i + 1][0]) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = smooth(a[0], b[0], z);
  return { w: lerp(a[1], b[1], t), left: lerp(a[2], b[2], t), right: lerp(a[3], b[3], t), floor: lerp(a[4], b[4], t), depth: lerp(a[5], b[5], t), rough: lerp(a[6], b[6], t) };
}

/** height of the ground at x, z (water lies at 0 above anything lower) */
export function ground(course: number, x: number, z: number, octaves = 5, p: Profile = profile(z)): number {
  const u = x - centre(course, z), side = u < 0 ? p.left : p.right, back = u < 0 ? 3.5 : 9.5, d = Math.abs(u) - p.w + noise(z / 310, back) * Math.min(40, p.w * 0.25) + noise(z / 74, back + 21) * Math.min(22, p.w * 0.14) + Math.abs(noise(z / 37, back + 40)) * Math.min(11, p.w * 0.07);
  let h = p.floor;
  if (d > 0 && side > 1) {
    const t = Math.min(1, d / p.depth), rise = t * t * (3 - 2 * t);
    const ridge = 1 - Math.abs(fbm(x / 520 + 3.1, z / 520, octaves));
    // cliffs stand up sharply, big mountains are shaped by their ridges
    const steep = p.depth < 160 ? smooth(0, 0.55, t) : rise;
    h += side * steep * (0.45 + 0.75 * ridge * ridge);
    if (d > p.depth) h += side * 0.35 * smooth(0, 900, d - p.depth) * Math.max(0, fbm(x / 1100, z / 1100 + 7.7, 3) * 2);
  }
  if (p.rough > 0) {
    const n = fbm(x / 190, z / 190 + 31.7, octaves), rid = 1 - Math.abs(noise(x / 75 + 9, z / 75));
    h += p.rough * (n + (rid - 0.6) * 0.22) * clamp(d / 70 + 0.12, 0, 1) * (p.floor < 0 && side <= 1 && d > 0 ? 0 : 1);
  }
  // the inland has rolling ground with a river through it
  if (z > 13200 && z < 18200) {
    const k = smooth(13200, 14400, z) * (1 - smooth(17400, 18200, z));
    h += k * 16 * fbm(x / 340, z / 340, Math.min(3, octaves));
    const river = Math.abs(u - 150 * Math.sin(z / 520));
    h -= k * (h + 7) * (1 - smooth(28, 75, river));
  }
  return h;
}

export interface Box { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }
export const BRIDGE_A = 8150, BRIDGE_B = 11450;
/** suspension bridge: where its towers stand, measured from the middle */
export const TOWER_AT = 135, DECK_A = 76, DECK_B = 150;
export const archY = (u: number) => 132 - 132 * (u / 175) ** 2;

export function solids(course: number): Box[] {
  const out: Box[] = [];
  const a = centre(course, BRIDGE_A), b = centre(course, BRIDGE_B);
  out.push({ x0: a - 700, x1: a + 700, y0: DECK_A - 6, y1: DECK_A + 5, z0: BRIDGE_A - 13, z1: BRIDGE_A + 13 });
  for (const s of [-1, 1]) for (const leg of [-15, 15]) out.push({ x0: a + s * TOWER_AT - 6, x1: a + s * TOWER_AT + 6, y0: -60, y1: 195, z0: BRIDGE_A + leg - 6, z1: BRIDGE_A + leg + 6 });
  out.push({ x0: b - 340, x1: b + 340, y0: DECK_B - 4, y1: DECK_B + 4, z0: BRIDGE_B - 9, z1: BRIDGE_B + 9 });
  for (let u = -170; u < 170; u += 20) {
    const y = (archY(u) + archY(u + 20)) / 2;
    out.push({ x0: b + u, x1: b + u + 20, y0: y - 9, y1: y + 5, z0: BRIDGE_B - 8, z1: BRIDGE_B + 8 });
  }
  return out;
}

/** rock needles out in the sea and by the coast */
export interface Stack { x: number; z: number; r: number; top: number }
export function stacks(course: number): Stack[] {
  const out: Stack[] = [];
  for (let i = 0; i < 46; i++) {
    const z = 1900 + i * 118 + noise(i, course + 0.5) * 60, side = hash(i, 11 + course) < 0.55 ? -1 : 1;
    const off = 70 + hash(i, 29) * (z < 4600 ? 380 : 120);
    if (z > 5200 && side > 0) continue;
    out.push({ x: centre(course, z) + side * off, z, r: 12 + hash(i, 5) * 24, top: 35 + hash(i, 17) * 110 });
  }
  return out;
}

export interface Gate { x: number; y: number; z: number; r: number }
export const GATE_R = 34;
export function gates(course: number): Gate[] {
  const out: Gate[] = [];
  for (let i = 0; ; i++) {
    const z = 900 + i * 980;
    if (z > LENGTH - 700) break;
    const p = profile(z), c = centre(course, z);
    let u = Math.sin(i * 2.1 + course) * Math.min(70, p.w * 0.45);
    let y = Math.max(0, p.floor) + 48 + 18 * Math.sin(i * 1.7);
    for (const s of stacks(course)) if (Math.abs(s.z - z) < 140 && Math.abs(c + u - s.x) < s.r + GATE_R + 20) u = s.x > c + u ? s.x - c - s.r - GATE_R - 25 : s.x - c + s.r + GATE_R + 25;
    if (Math.abs(z - BRIDGE_A) < 500 || Math.abs(z - BRIDGE_B) < 500) { y = 42; u *= 0.3; }
    y = Math.max(y, ground(course, c + u, z) + GATE_R + 6, GATE_R + 6);
    out.push({ x: c + u, y, z, r: GATE_R });
  }
  return out;
}
