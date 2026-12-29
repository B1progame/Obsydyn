// Animals made from code. A body is one smooth skin over a distance field (cones of elliptical cross section and
// ellipsoids melted together), meshed once when the scene is built; ears, tusks, fins and flippers are thin lofted blades.
// Everything faces +x, stands on y = 0 and is measured in metres.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { noise, type Land, type V3 } from '../../../app/src/lib/land/kit'

type Rig = [number, number, number, number]
type Style = {
  c: string
  k?: number
  /** which leg (its place in the gait, 0..1) and the height of its hip */
  leg?: number
  hip?: number
  /** how much it moves with the head, and as a loose tip (tail, trunk) */
  head?: number
  tip?: number
  /** ragged surface: wool */
  fluff?: number
}
type Prim = Style & { lo: V3; hi: V3; d(x: number, y: number, z: number): number }

/** A tapering limb from a to b; `wide` squeezes or widens its cross section sideways. */
function cone(a: V3, b: V3, ra: number, rb: number, s: Style, wide = 1): Prim {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = (b[2] - a[2]) / wide, L = bx * bx + by * by + bz * bz || 1e-6, R = Math.max(ra, rb), Rz = R * Math.max(1, wide)
  return {
    ...s, lo: [Math.min(a[0], b[0]) - R, Math.min(a[1], b[1]) - R, Math.min(a[2], b[2]) - Rz], hi: [Math.max(a[0], b[0]) + R, Math.max(a[1], b[1]) + R, Math.max(a[2], b[2]) + Rz],
    d(x, y, z) {
      const px = x - a[0], py = y - a[1], pz = (z - a[2]) / wide, t = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / L))
      return (Math.hypot(px - bx * t, py - by * t, pz - bz * t) - ra - (rb - ra) * t) * Math.min(1, wide)
    },
  }
}
/** A chain of cones: points and radii. */
const chain = (p: V3[], r: number[], s: Style, wide = 1, f?: (i: number) => Partial<Style>): Prim[] => p.slice(1).map((q, i) => cone(p[i], q, r[i], r[i + 1], { ...s, ...f?.(i) }, wide))
/** An ellipsoid, tipped by `a` in the side view. */
function ball(c: V3, r: V3, s: Style, a = 0): Prim {
  const co = Math.cos(a), si = Math.sin(a), R = Math.max(r[0], r[1]), m = Math.min(...r)
  return {
    ...s, lo: [c[0] - R, c[1] - R, c[2] - r[2]], hi: [c[0] + R, c[1] + R, c[2] + r[2]],
    d(x, y, z) {
      const dx = x - c[0], dy = y - c[1], u = (dx * co + dy * si) / r[0], v = (-dx * si + dy * co) / r[1], w = (z - c[2]) / r[2]
      const k = Math.hypot(u, v, w), k2 = Math.hypot(u / r[0], v / r[1], w / r[2])
      return k2 > 1e-6 ? (k * (k - 1)) / k2 : -m
    },
  }
}

const n3 = (x: number, y: number, z: number) => noise(x + z * 0.73, y - z * 0.41) * 0.6 + noise(y * 1.3 + 17, z * 1.3 + x * 0.57) * 0.4

/** One piece of a body before it is joined: positions, normals, colour and how it moves. */
export type Mesh3 = { p: number[]; n: number[]; t: number[]; r: number[]; i: number[] }
const empty = (): Mesh3 => ({ p: [], n: [], t: [], r: [], i: [] })

/** The skin over a set of shapes, as a mesh of cells `cell` metres wide. */
function skin(prims: Prim[], cell: number): Mesh3 {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]
  for (const q of prims) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q.lo[a]); hi[a] = Math.max(hi[a], q.hi[a]) }
  for (let a = 0; a < 3; a++) { lo[a] -= cell * 3; hi[a] += cell * 3 }
  const [nx, ny, nz] = [0, 1, 2].map(a => Math.ceil((hi[a] - lo[a]) / cell) + 1), sx = 1, sy = nx, sz = nx * ny
  const f = new Float32Array(nx * ny * nz).fill(1)
  for (const q of prims) {
    const k = q.k ?? cell * 1.5, m = k + cell * 2 + (q.fluff ?? 0)
    const i0 = [0, 1, 2].map(a => Math.max(0, Math.floor((q.lo[a] - m - lo[a]) / cell))), i1 = [nx, ny, nz].map((n, a) => Math.min(n - 1, Math.ceil((q.hi[a] + m - lo[a]) / cell)))
    for (let z = i0[2]; z <= i1[2]; z++) for (let y = i0[1]; y <= i1[1]; y++) for (let x = i0[0]; x <= i1[0]; x++) {
      const at = x + y * sy + z * sz, X = lo[0] + x * cell, Y = lo[1] + y * cell, Z = lo[2] + z * cell
      let d = q.d(X, Y, Z)
      if (q.fluff && d < q.fluff * 3) d -= q.fluff * (n3(X * 17, Y * 17, Z * 17) * 0.75 + n3(X * 41, Y * 41, Z * 41) * 0.35)
      const e = f[at], h = Math.max(k - Math.abs(d - e), 0) / k
      f[at] = Math.min(d, e) - h * h * k * 0.25
    }
  }
  // surface nets: one corner in every cell the skin passes through
  const out = empty(), id = new Int32Array(nx * ny * nz).fill(-1)
  const corner = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz]
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  const v = new Array<number>(8)
  const grad = (at: number, a: number) => f[at + a] - f[at - a]
  for (let z = 1; z < nz - 2; z++) for (let y = 1; y < ny - 2; y++) for (let x = 1; x < nx - 2; x++) {
    const at = x + y * sy + z * sz
    let inside = 0
    for (let c = 0; c < 8; c++) { v[c] = f[at + corner[c]]; if (v[c] < 0) inside++ }
    if (!inside || inside === 8) continue
    let px = 0, py = 0, pz = 0, m = 0
    for (const [a, b] of edges) {
      if (v[a] < 0 === v[b] < 0) continue
      const t = v[a] / (v[a] - v[b])
      px += (a & 1) + ((b & 1) - (a & 1)) * t; py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; pz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; m++
    }
    px /= m; py /= m; pz /= m
    let gx = 0, gy = 0, gz = 0
    for (let c = 0; c < 8; c++) {
      const w = (c & 1 ? px : 1 - px) * ((c >> 1) & 1 ? py : 1 - py) * (c >> 2 ? pz : 1 - pz), o = at + corner[c]
      gx += grad(o, sx) * w; gy += grad(o, sy) * w; gz += grad(o, sz) * w
    }
    const g = Math.hypot(gx, gy, gz) || 1
    id[at] = out.p.length / 3
    out.p.push(lo[0] + (x + px) * cell, lo[1] + (y + py) * cell, lo[2] + (z + pz) * cell)
    out.n.push(gx / g, gy / g, gz / g)
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) out.i.push(a, c, b, a, d, c); else out.i.push(a, b, c, a, c, d)
  }
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1; x < nx - 1; x++) {
    const at = x + y * sy + z * sz, a = f[at] < 0
    if (a !== f[at + sx] < 0) quad(id[at - sy - sz], id[at - sz], id[at], id[at - sy], !a)
    if (a !== f[at + sy] < 0) quad(id[at - sz - sx], id[at - sx], id[at], id[at - sz], !a)
    if (a !== f[at + sz] < 0) quad(id[at - sx - sy], id[at - sy], id[at], id[at - sx], !a)
  }
  // colour and movement from the shapes each corner lies on
  const cols = prims.map(q => new Color(q.c)), soft = cell * 0.55, ds = new Float64Array(prims.length)
  for (let i = 0; i < out.p.length; i += 3) {
    const X = out.p[i], Y = out.p[i + 1], Z = out.p[i + 2]
    let near = 1e9
    for (let j = 0; j < prims.length; j++) {
      const q = prims[j]
      ds[j] = X > q.lo[0] - 0.3 && X < q.hi[0] + 0.3 && Y > q.lo[1] - 0.3 && Y < q.hi[1] + 0.3 && Z > q.lo[2] - 0.3 && Z < q.hi[2] + 0.3 ? q.d(X, Y, Z) : 1e9
      near = Math.min(near, ds[j])
    }
    let W = 0, r = 0, g = 0, b = 0, leg = 0, phase = 0, pw = 0, head = 0, tip = 0
    for (let j = 0; j < prims.length; j++) {
      if (ds[j] - near > soft * 5) continue
      const q = prims[j], w = Math.exp(-(ds[j] - near) / soft), c = cols[j]
      W += w; r += c.r * w; g += c.g * w; b += c.b * w; head += (q.head ?? 0) * w; tip += (q.tip ?? 0) * w
      if (q.leg !== undefined) { const lw = Math.max(0, Math.min(1, (q.hip! - Y) / q.hip!)) * w; leg += lw; phase += q.leg * w; pw += w }
    }
    out.t.push(r / W, g / W, b / W)
    out.r.push(leg / W, pw ? phase / pw : 0, head / W, tip / W)
  }
  return out
}

/** A thin blade between two edges (ears, fins, flippers, leaves of a tail), `thick` metres through. */
function blade(front: (v: number) => V3, back: (v: number) => V3, thick: (u: number, v: number) => number, c: string, rig: (u: number, v: number) => Rig, nu = 8, nv = 12): Mesh3 {
  const out = empty(), col = new Color(c), P: Vector3[] = []
  for (let j = 0; j <= nv; j++) { const v = j / nv, a = new Vector3(...front(v)), b = new Vector3(...back(v)); for (let i = 0; i <= nu; i++) P.push(a.clone().lerp(b, i / nu)) }
  const at = (i: number, j: number) => P[Math.max(0, Math.min(nv, j)) * (nu + 1) + Math.max(0, Math.min(nu, i))]
  const N = P.map((_, k) => { const i = k % (nu + 1), j = (k / (nu + 1)) | 0; return new Vector3().subVectors(at(i + 1, j), at(i - 1, j)).cross(new Vector3().subVectors(at(i, j + 1), at(i, j - 1))).normalize() })
  for (const side of [1, -1]) {
    const base = out.p.length / 3
    P.forEach((p, k) => {
      const u = (k % (nu + 1)) / nu, v = ((k / (nu + 1)) | 0) / nv, n = N[k].lengthSq() ? N[k] : k > nu ? N[k - nu - 1] : N[k + nu + 1], h = (thick(u, v) / 2) * side
      out.p.push(p.x + n.x * h, p.y + n.y * h, p.z + n.z * h); out.n.push(n.x * side, n.y * side, n.z * side); out.t.push(col.r, col.g, col.b); out.r.push(...rig(u, v))
    })
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * (nu + 1) + i, b = a + 1, d = a + nu + 1, e = d + 1
      if (side > 0) out.i.push(a, b, e, a, e, d); else out.i.push(a, e, b, a, d, e)
    }
  }
  return out
}

/** A smooth line through points, `v` 0..1. */
const along = (p: V3[]) => (v: number): V3 => {
  const t = Math.min(p.length - 1.0001, Math.max(0, v * (p.length - 1))), i = t | 0, f = t - i
  const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]
  return [0, 1, 2].map(k => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f)) as V3
}

function join(parts: Mesh3[], tris?: { n: number }): BufferGeometry {
  const all = empty()
  for (const m of parts) { const base = all.p.length / 3; for (const k of ['p', 'n', 't', 'r'] as const) for (const x of m[k]) all[k].push(x); for (const x of m.i) all.i.push(x + base) }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(all.p), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(all.n), 3))
  g.setAttribute('tone', new BufferAttribute(new Float32Array(all.t), 3))
  g.setAttribute('rig', new BufferAttribute(new Float32Array(all.r), 4))
  g.setAttribute('uv', new BufferAttribute(new Float32Array((all.p.length / 3) * 2), 2))
  g.setIndex(all.i)
  if (tris) tris.n = all.i.length / 3
  return g
}

const BOTH = [-1, 1] as const

// ── elephant ─────────────────────────────────────────────────────────────────────────────────────────
export type Elephant = { calf?: boolean; walk?: boolean; trunk?: 'down' | 'curl' | 'reach'; headDown?: number; cell?: number }
/** An African bush elephant, 3.1 m at the shoulder (a calf: build it and scale to about 0.45). */
export function elephant(o: Elephant = {}): BufferGeometry {
  const c = o.calf ? '#5a4a42' : '#574a44', dk = '#3a302c', hd = o.headDown ?? 0, B: Style = { c, k: 0.2 }, H: Style = { c, k: 0.16, head: 1 }
  const hs = o.calf ? 1.12 : 1, hx = (x: number) => 1.55 + (x - 1.55) * hs, hy = (y: number) => 2.62 + (y - 2.62) * hs - hd * 0.35
  const P = (x: number, y: number, z = 0): V3 => [hx(x), hy(y), z * hs]
  const prims: Prim[] = [
    // barrel: high at the shoulders, a dip in the back, high again over the hips, rump falling away
    ball([0.55, 2.28, 0], [0.82, 0.84, 0.66], B), ball([-0.25, 2.02, 0], [1.05, 0.8, 0.76], B, 0.04), ball([-1.0, 2.24, 0], [0.7, 0.72, 0.63], B, -0.25),
    ball([-1.38, 2.0, 0], [0.34, 0.55, 0.45], B, -0.15), ball([0.95, 2.05, 0], [0.5, 0.62, 0.5], B),
    // neck and skull: a domed crown, flat forehead running into the trunk
    cone([0.9, 2.45, 0], P(1.62, 2.62), 0.6, 0.45, { c, k: 0.25, head: 0.4 }, 0.85),
    ball(P(1.68, 2.84), [0.42 * hs, 0.42 * hs, 0.39 * hs], H), ball(P(1.83, 2.55), [0.4 * hs, 0.5 * hs, 0.34 * hs], H, 0.35),
    cone(P(1.75, 2.3), P(2.05, 1.93), 0.2 * hs, 0.07, { ...H, k: 0.08 }), // lower jaw
  ]
  for (const s of BOTH) {
    prims.push(cone(P(1.95, 2.35, 0.17 * s), P(2.14, 1.99, 0.21 * s), 0.14 * hs, 0.1 * hs, { ...H, k: 0.07 })) // tusk sheaths
    prims.push(ball(P(2.075, 2.6, 0.305 * s), [0.04, 0.03, 0.032], { c: '#0a0605', k: 0.012, head: 1 }), cone(P(1.98, 2.68, 0.27 * s), P(2.14, 2.66, 0.27 * s), 0.05, 0.035, { ...H, k: 0.04 }), ball(P(2.07, 2.55, 0.29 * s), [0.07, 0.025, 0.045], { ...H, c: '#7a685c', k: 0.015 }))
  }
  // trunk
  const tr = o.trunk ?? 'down'
  const path: V3[] = tr === 'curl' ? [P(1.98, 2.6), P(2.28, 2.05), P(2.36, 1.45), P(2.3, 0.98), P(2.1, 0.86), P(1.98, 1.06)]
    : tr === 'reach' ? [P(1.98, 2.6), P(2.36, 2.2), P(2.66, 1.8), P(2.98, 1.58), P(3.28, 1.62), P(3.44, 1.82)]
      : [P(1.98, 2.6), P(2.26, 2.0), P(2.33, 1.4), P(2.31, 0.85), P(2.38, 0.42), P(2.6, 0.36)]
  if (o.calf) path.forEach((q, i) => { q[1] += i * 0.09; q[0] -= i * 0.04 })
  prims.push(...chain(path, [0.3, 0.215, 0.155, 0.115, 0.085, 0.07], { c, k: 0.07 }, 0.95, i => ({ head: 1 - i * 0.12, tip: i * i * 0.045 })))
  // legs: front pillars with a wrist, hind legs with the knee forward and the ankle set back; flat round feet
  const w = o.walk ? 1 : 0
  const front = (s: number, off: number, ph: number) => {
    const z = 0.43 * s, x = 0.72, L: Style = { c, k: 0.1, leg: ph, hip: 2.0 }
    prims.push(...chain([[x, 2.15, z * 0.9], [x + 0.02 + off * 0.3, 1.32, z], [x + 0.08 + off * 0.75, 0.55, z * 0.98], [x + 0.09 + off, 0.16, z * 0.98]], [0.4, 0.255, 0.18, 0.205], L, 0.92),
      ball([x + 0.13 + off, 0.13, z * 0.98], [0.25, 0.15, 0.23], { ...L, k: 0.07 }))
    for (const t of [-1, 0, 1]) prims.push(ball([x + 0.36 + off - Math.abs(t) * 0.04, 0.07, z + t * 0.11], [0.04, 0.06, 0.05], { c: '#8a7a66', k: 0.015, leg: ph, hip: 2.0 }))
  }
  const hind = (s: number, off: number, ph: number) => {
    const z = 0.4 * s, x = -1.08, L: Style = { c, k: 0.11, leg: ph, hip: 1.9 }
    prims.push(...chain([[x - 0.05, 2.1, z * 0.85], [x + 0.14 + off * 0.3, 1.2, z], [x - 0.04 + off * 0.75, 0.55, z], [x + off, 0.16, z]], [0.5, 0.27, 0.165, 0.19], L, 0.9),
      ball([x + 0.04 + off, 0.13, z], [0.23, 0.15, 0.21], { ...L, k: 0.07 }))
    for (const t of [-1, 0, 1]) prims.push(ball([x + 0.24 + off - Math.abs(t) * 0.04, 0.065, z + t * 0.09], [0.035, 0.05, 0.045], { c: '#8a7a66', k: 0.015, leg: ph, hip: 1.9 }))
  }
  front(1, 0.3 * w, 0.25); front(-1, -0.16 * w, 0.75); hind(1, -0.3 * w, 0); hind(-1, 0.22 * w, 0.5)
  // tail with its brush
  prims.push(...chain([[-1.62, 2.42, 0], [-1.82, 2.0, 0], [-1.84, 1.45, 0], [-1.83, 1.05, 0]], [0.1, 0.055, 0.042, 0.038], { c, k: 0.05 }, 1, i => ({ tip: 0.2 + i * 0.4 })),
    ball([-1.83, 0.88, 0], [0.07, 0.2, 0.06], { c: dk, k: 0.03, tip: 1.3 }))
  const cell = o.cell ?? 0.042
  const parts = [skin(prims, cell)]
  for (const s of BOTH) {
    // ears: the great African fan, hinged along the side of the head and lying back over the shoulder
    const top: V3[] = [P(1.66, 3.0, 0.3 * s), P(1.38, 3.2, 0.58 * s), P(0.92, 3.08, 0.74 * s), P(0.68, 2.65, 0.79 * s), P(0.76, 2.1, 0.76 * s), P(1.05, 1.72, 0.68 * s), P(1.38, 1.5, 0.55 * s)]
    const hinge: V3[] = [P(1.66, 3.0, 0.3 * s), P(1.62, 2.82, 0.36 * s), P(1.58, 2.6, 0.38 * s), P(1.57, 2.38, 0.37 * s), P(1.55, 2.2, 0.36 * s), P(1.5, 1.9, 0.42 * s), P(1.38, 1.5, 0.55 * s)]
    const ear = blade(along(hinge), along(top), u => 0.03 + 0.06 * (1 - u) ** 2 + (u > 0.9 ? 0.022 : 0), o.calf ? '#5c4a43' : '#54463f', u => [0, 0, -u * u, 0], 14, 28)
    for (let i = 0; i < ear.p.length; i += 3) {
      const u = Math.sqrt(-ear.r[(i / 3) * 4 + 2]), x = ear.p[i], y = ear.p[i + 1]
      // a cupped sheet with slow waves and a torn rim
      ear.p[i + 2] += s * u * (0.075 * Math.sin(y * 5.2 + x * 2) * u - 0.07 * Math.sin(u * 3.14159))
      if (u > 0.95) { const k = (n3(x * 9, y * 9, 3) - 0.5) * 0.09; ear.p[i] += k; ear.p[i + 1] += k * 0.5 }
    }
    parts.push(ear)
    // tusks
    if (!o.calf) {
      const tusk = along([P(2.1, 2.08, 0.2 * s), P(2.3, 1.68, 0.27 * s), P(2.54, 1.46, 0.31 * s), P(2.8, 1.45, 0.3 * s), P(2.96, 1.56, 0.25 * s)])
      parts.push(skin(Array.from({ length: 10 }, (_, i) => cone(tusk(i / 10), tusk((i + 1) / 10), 0.078 * (1 - i * 0.075), 0.078 * (1 - (i + 1) * 0.075), { c: '#cfc0a0', k: 0.02, head: 1 })), 0.024))
    }
  }
  return join(parts)
}

// ── giraffe ──────────────────────────────────────────────────────────────────────────────────────────
export type Giraffe = { walk?: boolean; neck?: number; cell?: number }
/** About 5 m tall. `neck` 0 is carried high, 1 lowered forward. */
export function giraffe(o: Giraffe = {}): BufferGeometry {
  const c = '#c08a48', pale = '#c9b088', dk = '#2a160c', B: Style = { c, k: 0.14 }, nk = o.neck ?? 0
  const base: V3 = [0.7, 2.62, 0], ang = 1.08 - nk * 0.6, len = 2.05
  const up = (t: number, off = 0): V3 => [base[0] + Math.cos(ang) * len * t - Math.sin(ang) * off, base[1] + Math.sin(ang) * len * t + Math.cos(ang) * off, 0]
  const top = up(1), P = (x: number, y: number, z = 0): V3 => [top[0] + x, top[1] + y, z]
  const H: Style = { c, k: 0.07, head: 1 }
  const prims: Prim[] = [
    ball([0.42, 2.42, 0], [0.58, 0.6, 0.4], B, 0.3), ball([-0.12, 2.3, 0], [0.7, 0.46, 0.38], B, 0.22), ball([-0.6, 2.22, 0], [0.42, 0.4, 0.34], B, 0.1),
    cone([0.55, 2.55, 0], up(0.2), 0.42, 0.27, { c, k: 0.2, head: 0.1 }, 0.72), cone(up(0.2), up(0.55), 0.27, 0.19, { c, k: 0.08, head: 0.4 }, 0.72), cone(up(0.55), up(1), 0.19, 0.13, { c, k: 0.06, head: 0.8 }, 0.8),
    cone([0.5, 2.98, 0], up(0.45, 0.14), 0.09, 0.05, { c, k: 0.14, head: 0.3 }, 0.6),
    // head: long face, soft muzzle
    ball(P(0.06, 0.04), [0.19, 0.15, 0.13], H, -0.35), cone(P(0.1, 0.02), P(0.46, -0.24), 0.125, 0.075, H, 0.85), ball(P(0.47, -0.27), [0.09, 0.075, 0.075], { ...H, c: '#6a4a34' }, -0.6),
  ]
  for (const i of [0, 1, 2, 3, 4, 5, 6]) prims.push(cone(up(0.05 + i * 0.135, 0.3 - i * 0.026), up(0.19 + i * 0.135, 0.275 - i * 0.026), 0.035, 0.03, { c: '#4a2410', k: 0.035, head: 0.1 + i * 0.13 }, 0.5)) // mane
  for (const s of BOTH) {
    prims.push(
      cone(P(0.0, 0.14, 0.065 * s), P(-0.05, 0.37, 0.085 * s), 0.037, 0.028, { ...H, k: 0.035 }), ball(P(-0.052, 0.39, 0.087 * s), [0.04, 0.035, 0.04], { c: dk, k: 0.015, head: 1 }),
      ...chain([P(-0.06, 0.08, 0.1 * s), P(-0.16, 0.14, 0.2 * s), P(-0.25, 0.14, 0.27 * s)], [0.04, 0.05, 0.015], { c, k: 0.025, head: 1 }, 0.8),
      ball(P(0.13, 0.055, 0.122 * s), [0.033, 0.028, 0.025], { c: '#0c0604', k: 0.01, head: 1 }),
    )
  }
  const w = o.walk ? 1 : 0, hoof = '#241a14'
  const leg = (pts: V3[], r: number[], ph: number, hip: number) => {
    prims.push(...chain(pts, r, { c, k: 0.055, leg: ph, hip }, 0.85, i => ({ c: i >= pts.length - 3 ? pale : c, k: i ? 0.045 : 0.13 })))
    const f = pts[pts.length - 1]
    prims.push(cone([f[0] + 0.02, 0.13, f[2]], [f[0] + 0.06, 0.045, f[2]], 0.068, 0.095, { c: hoof, k: 0.02, leg: ph, hip }, 0.9))
  }
  for (const s of BOTH) {
    const off = w * (s > 0 ? 0.34 : -0.14), z = 0.23 * s
    leg([[0.5, 2.55, z * 0.8], [0.66 + off * 0.1, 1.82, z], [0.62 + off * 0.5, 1.05, z], [0.6 + off * 0.85, 0.34, z], [0.63 + off, 0.14, z]], [0.27, 0.13, 0.092, 0.062, 0.07], s > 0 ? 0.25 : 0.75, 2.2)
    const ho = w * (s > 0 ? -0.34 : 0.22)
    leg([[-0.6, 2.3, z * 0.8], [-0.46 + ho * 0.15, 1.72, z], [-0.86 + ho * 0.45, 1.12, z], [-0.74 + ho * 0.85, 0.34, z], [-0.7 + ho, 0.14, z]], [0.3, 0.17, 0.085, 0.06, 0.07], s > 0 ? 0 : 0.5, 2.1)
  }
  prims.push(...chain([[-0.95, 2.42, 0], [-1.1, 2.0, 0], [-1.13, 1.55, 0], [-1.14, 1.25, 0]], [0.08, 0.045, 0.032, 0.028], { c, k: 0.04 }, 1, i => ({ tip: 0.2 + i * 0.35 })),
    ball([-1.14, 1.02, 0], [0.065, 0.27, 0.055], { c: dk, k: 0.03, tip: 1.2 }))
  return join([skin(prims, o.cell ?? 0.032)])
}

// ── sheep ────────────────────────────────────────────────────────────────────────────────────────────
export type Sheep = { pose: 'stand' | 'graze' | 'lie'; face?: 'dark' | 'pale'; cell?: number }
export function sheep(o: Sheep): BufferGeometry {
  const wool = '#c4bba4', face = o.face === 'pale' ? '#75604c' : '#1c1612', legc = o.face === 'pale' ? '#6a5846' : '#1c1612'
  const lie = o.pose === 'lie', graze = o.pose === 'graze', d = lie ? -0.34 : 0
  const W: Style = { c: wool, k: 0.09, fluff: 0.032 }
  const prims: Prim[] = [
    ball([0.02, 0.62 + d, 0], [0.47, 0.27, lie ? 0.31 : 0.26], W), ball([-0.27, 0.64 + d, 0], [0.27, 0.27, lie ? 0.3 : 0.255], W), ball([0.27, 0.62 + d, 0], [0.24, 0.29, 0.235], W),
    ball([-0.52, 0.56 + d, 0], [0.075, 0.13, 0.08], { ...W, k: 0.05 }, -0.2),
  ]
  // neck and head
  const neck: V3 = graze ? [0.64, 0.38, 0] : [0.55, 0.86 + d, 0], poll: V3 = graze ? [0.73, 0.3, 0] : [0.62, 0.99 + d, 0]
  const nose: V3 = graze ? [0.82, 0.09, 0] : [0.82, 0.87 + d, 0]
  prims.push(cone([0.34, 0.68 + d, 0], neck, 0.17, 0.09, { ...W, k: 0.08, head: 0.5, fluff: 0.022 }, 0.85))
  const F: Style = { c: face, k: 0.035, head: 1 }
  prims.push(cone(neck, poll, 0.085, 0.08, F), cone(poll, nose, 0.098, 0.062, F, 0.82), ball([poll[0] - 0.03, poll[1] + 0.045, 0], [0.085, 0.055, 0.075], { ...W, k: 0.025, head: 1, fluff: 0.016 }))
  for (const s of BOTH) prims.push(cone([poll[0], poll[1] - 0.005, 0.06 * s], [poll[0] - 0.1, poll[1] - 0.025, 0.19 * s], 0.042, 0.02, { ...F, k: 0.02 }, 0.7), ball([poll[0] + (graze ? 0.06 : 0.07), poll[1] - (graze ? 0.07 : 0.03), 0.077 * s], [0.018, 0.016, 0.015], { c: '#030201', k: 0.005, head: 1 }))
  if (lie) {
    for (const s of BOTH) prims.push(cone([0.36, 0.16, 0.14 * s], [0.62, 0.05, 0.16 * s], 0.06, 0.038, { c: legc, k: 0.03 }))
    prims.push(ball([-0.28, 0.17, 0.2], [0.2, 0.14, 0.13], W), cone([-0.3, 0.06, 0.3], [0.03, 0.04, 0.33], 0.042, 0.03, { c: legc, k: 0.02 }))
  } else {
    for (const s of BOTH) {
      const z = 0.14 * s
      prims.push(...chain([[0.29, 0.52, z], [0.3, 0.27, z], [0.295 + 0.02 * s, 0.09, z], [0.31 + 0.02 * s, 0.035, z]], [0.085, 0.041, 0.028, 0.035], { c: legc, k: 0.025, leg: s > 0 ? 0.25 : 0.75, hip: 0.55 }, 1, i => (i ? {} : { c: wool, k: 0.05 })))
      prims.push(...chain([[-0.33, 0.6, z], [-0.27, 0.42, z], [-0.41, 0.27, z], [-0.36 - 0.02 * s, 0.09, z], [-0.34 - 0.02 * s, 0.035, z]], [0.13, 0.075, 0.038, 0.028, 0.035], { c: legc, k: 0.025, leg: s > 0 ? 0 : 0.5, hip: 0.55 }, 1, i => (i ? {} : { c: wool, k: 0.06 })))
    }
  }
  return join([skin(prims, o.cell ?? 0.021)])
}

// ── dromedary and people ─────────────────────────────────────────────────────────────────────────────
export type Camel = { load?: 'rider' | 'packs'; head?: number; cloth?: string; cell?: number }
/** A dromedary, 2 m at the hump's foot. */
export function camel(o: Camel = {}): BufferGeometry {
  const c = '#7c6048', pale = '#8c7054', dk = '#2a180e', B: Style = { c, k: 0.16 }, hu = o.head ?? 0
  const P = (x: number, y: number, z = 0): V3 => [x, y + hu * Math.max(0, x - 1.2) * 0.35, z]
  const H: Style = { c, k: 0.07, head: 1 }
  const prims: Prim[] = [
    ball([0.48, 1.55, 0], [0.55, 0.52, 0.37], B, 0.15), ball([-0.1, 1.57, 0], [0.72, 0.42, 0.39], B), ball([-0.68, 1.64, 0], [0.42, 0.36, 0.3], B, -0.3),
    ball([-0.06, 1.98, 0], [0.47, 0.34, 0.25], { c, k: 0.2 }), ball([-0.08, 2.17, 0], [0.22, 0.2, 0.17], { c: '#6a4a32', k: 0.14 }),
    // the neck drops from the chest and sweeps up to a level head
    ...chain([[0.8, 1.58, 0], P(1.22, 1.42), P(1.52, 1.62), P(1.66, 2.02), P(1.74, 2.32)], [0.29, 0.19, 0.14, 0.11, 0.105], { c, k: 0.08 }, 0.72, i => ({ head: i * 0.3 })),
    ball(P(1.82, 2.42), [0.17, 0.13, 0.11], H), cone(P(1.86, 2.41), P(2.22, 2.31), 0.11, 0.072, H, 0.8), ball(P(2.23, 2.29), [0.075, 0.075, 0.068], { ...H, c: pale }, -0.3),
    cone(P(1.9, 2.3), P(2.15, 2.21), 0.055, 0.042, { ...H, k: 0.03 }, 0.8),
  ]
  for (const s of BOTH) prims.push(cone(P(1.73, 2.5, 0.08 * s), P(1.66, 2.62, 0.13 * s), 0.04, 0.012, { c, k: 0.025, head: 1 }, 0.7), ball(P(1.9, 2.455, 0.092 * s), [0.028, 0.022, 0.022], { c: '#0c0604', k: 0.008, head: 1 }), ball(P(1.89, 2.49, 0.075 * s), [0.055, 0.022, 0.035], { ...H, k: 0.02 }))
  const leg = (pts: V3[], r: number[], ph: number) => {
    prims.push(...chain(pts, r, { c, k: 0.05, leg: ph, hip: 1.55 }, 0.85, i => ({ k: i ? 0.04 : 0.13, c: i > 1 ? pale : c })))
    const f = pts[pts.length - 1]
    prims.push(ball([f[0] + 0.05, 0.055, f[2]], [0.13, 0.065, 0.11], { c: '#4a3020', k: 0.035, leg: ph, hip: 1.55 }))
  }
  for (const s of BOTH) {
    const z = 0.22 * s
    leg([[0.55, 1.6, z * 0.8], [0.62, 1.18, z], [0.66, 0.78, z], [0.64, 0.28, z], [0.67, 0.1, z]], [0.21, 0.105, 0.085, 0.05, 0.065], s > 0 ? 0.25 : 0.75)
    leg([[-0.68, 1.68, z * 0.8], [-0.52, 1.25, z], [-0.84, 0.82, z], [-0.76, 0.26, z], [-0.72, 0.1, z]], [0.24, 0.13, 0.07, 0.048, 0.062], s > 0 ? 0 : 0.5)
  }
  prims.push(...chain([[-1.02, 1.74, 0], [-1.17, 1.45, 0], [-1.18, 1.1, 0]], [0.07, 0.038, 0.028], { c, k: 0.035 }, 1, i => ({ tip: 0.3 + i * 0.5 })), ball([-1.18, 0.98, 0], [0.055, 0.16, 0.045], { c: dk, k: 0.03, tip: 1.1 }))
  const parts = [skin(prims, o.cell ?? 0.03)]
  // saddle cloth over the hump, its load or its rider
  const cloth = o.cloth ?? '#6a2420', gear: Prim[] = []
  for (const s of BOTH) parts.push(blade(along([[0.3, 2.2, 0.13 * s], [0.35, 1.9, 0.36 * s], [0.34, 1.42, 0.41 * s]]), along([[-0.5, 2.18, 0.13 * s], [-0.56, 1.9, 0.36 * s], [-0.52, 1.45, 0.41 * s]]), () => 0.025, cloth, () => [0, 0, 0, 0], 6, 8))
  if (o.load === 'packs') {
    for (const s of BOTH) gear.push(ball([-0.12, 1.82, 0.47 * s], [0.42, 0.25, 0.17], { c: '#5a4024', k: 0.05 }, 0.08), cone([-0.55, 2.02, 0.43 * s], [0.34, 2.06, 0.43 * s], 0.12, 0.12, { c: cloth, k: 0.02 }), cone([-0.3, 1.75, 0.6 * s], [-0.3, 1.45, 0.62 * s], 0.1, 0.12, { c: '#3a2414', k: 0.02 }))
    gear.push(ball([-0.12, 2.38, 0], [0.36, 0.17, 0.3], { c: '#7a5a38', k: 0.05 }), cone([-0.42, 2.46, -0.3], [-0.38, 2.46, 0.3], 0.1, 0.1, { c: '#3c2a40', k: 0.02 }))
  }
  if (gear.length) parts.push(skin(gear, 0.035))
  if (o.load === 'rider') parts.push(skin(rider(cloth), 0.028))
  return join(parts)
}

/** A rider sitting behind the hump's crown, wrapped up, the face covered. */
function rider(robe: string): Prim[] {
  const R: Style = { c: '#232038', k: 0.07 }, wrap: Style = { c: '#b4a084', k: 0.02 }, out: Prim[] = [
    cone([-0.22, 2.38, 0], [-0.14, 2.9, 0], 0.22, 0.17, R, 1.1), cone([-0.14, 2.88, 0], [-0.1, 3.02, 0], 0.16, 0.08, R, 1.5),
    ball([-0.08, 3.18, 0], [0.11, 0.125, 0.11], { c: '#2a1a18', k: 0.03 }), ball([-0.09, 3.27, 0], [0.15, 0.095, 0.14], wrap, -0.15), cone([-0.17, 3.24, 0.03], [-0.27, 2.9, 0.06], 0.065, 0.03, wrap, 0.7),
    cone([-0.2, 2.45, 0], [-0.3, 2.3, 0], 0.26, 0.2, { c: robe, k: 0.1 }, 1.2),
  ]
  for (const s of BOTH) out.push(
    ...chain([[-0.2, 2.35, 0.12 * s], [0.24, 2.28, 0.3 * s], [0.34, 1.82, 0.42 * s]], [0.14, 0.1, 0.065], R),
    cone([0.34, 1.82, 0.42 * s], [0.46, 1.72, 0.43 * s], 0.06, 0.04, { c: '#150c08', k: 0.02 }),
    ...chain([[-0.12, 2.86, 0.2 * s], [0.02, 2.56, 0.27 * s], [0.34, 2.5, 0.1 * s]], [0.085, 0.065, 0.04], { ...R, k: 0.04 }),
  )
  return out
}

/** The one who leads: walking, in a long robe, with a staff. */
export function walker(cell = 0.026): BufferGeometry {
  const R: Style = { c: '#2a2444', k: 0.08 }, wrap: Style = { c: '#a89478', k: 0.02 }, leg = (ph: number): Style => ({ c: '#1c1426', k: 0.05, leg: ph, hip: 0.95 })
  const prims: Prim[] = [
    cone([0, 1.42, 0], [0.01, 0.56, 0], 0.17, 0.27, R, 1.05), cone([0, 1.3, 0], [0.03, 1.55, 0], 0.18, 0.1, R, 1.35),
    ball([0.06, 1.7, 0], [0.1, 0.12, 0.1], { c: '#2a1a14', k: 0.03 }), ball([0.04, 1.79, 0], [0.14, 0.09, 0.13], wrap, -0.1), cone([-0.04, 1.75, 0.02], [-0.16, 1.38, 0.05], 0.06, 0.03, wrap, 0.7),
    ...chain([[0, 0.9, 0.1], [0.16, 0.48, 0.12], [0.24, 0.06, 0.12]], [0.11, 0.075, 0.05], leg(0.25)),
    ...chain([[-0.02, 0.9, -0.1], [-0.1, 0.48, -0.12], [-0.28, 0.08, -0.12]], [0.11, 0.075, 0.05], leg(0.75)),
    cone([0.24, 0.04, 0.12], [0.37, 0.035, 0.12], 0.045, 0.035, leg(0.25)), cone([-0.28, 0.05, -0.12], [-0.16, 0.035, -0.12], 0.045, 0.035, leg(0.75)),
    ...chain([[0.02, 1.45, 0.24], [0.14, 1.18, 0.3], [0.4, 1.2, 0.28]], [0.08, 0.055, 0.035], { ...R, k: 0.035 }),
    ...chain([[0.02, 1.45, -0.24], [-0.08, 1.12, -0.29], [-0.2, 0.95, -0.27]], [0.08, 0.055, 0.035], { ...R, k: 0.035 }),
  ]
  const staff = skin([cone([0.5, 0.02, 0.28], [0.38, 1.66, 0.28], 0.022, 0.018, { c: '#3a2414' })], 0.016)
  return join([skin(prims, cell), staff])
}

// ── sea turtle ───────────────────────────────────────────────────────────────────────────────────────
/** A green turtle, shell 1.3 units long. rig: place on the shell, what it is (0 skin, 1 back, 2 belly), how far out on a flipper. */
export function turtle(): BufferGeometry {
  const edge = (a: number): [number, number] => { const x = Math.cos(a), z = Math.sin(a); return [x * 0.68 + (x < -0.8 ? (x + 0.8) * 0.3 : 0), z * 0.56 * (1 - 0.3 * Math.max(0, -x) ** 2) * (1 + 0.05 * Math.max(0, x))] }
  const dome = (id: number, height: (r: number) => number, c: string, inset: number): Mesh3 => {
    const out = empty(), col = new Color(c), na = 96, nr = 22
    const at = (j: number, i: number): Vector3 => { const r = Math.min(1, j / nr), [x, z] = edge((i / na) * 6.28319); return new Vector3(x * r * inset, height(r), z * r * inset) }
    for (let j = 0; j <= nr; j++) for (let i = 0; i <= na; i++) {
      const p = at(j, i), r = j / nr, n = new Vector3().subVectors(at(Math.max(1, j), i + 1), at(Math.max(1, j), i - 1)).cross(new Vector3().subVectors(at(j + 1, i), at(Math.max(0, j - 1), i))).normalize()
      if (j === 0) n.set(0, 1, 0)
      if (id === 11 && n.y < 0) n.negate(); if (id === 12 && n.y > 0) n.negate()
      const [ex, ez] = edge((i / na) * 6.28319)
      out.p.push(p.x, p.y, p.z); out.n.push(n.x, n.y, n.z); out.t.push(col.r, col.g, col.b); out.r.push((ex / 0.68) * r, (ez / 0.56) * r, id, 0)
    }
    for (let j = 0; j < nr; j++) for (let i = 0; i < na; i++) { const a = j * (na + 1) + i, b = a + 1, d = a + na + 1; out.i.push(a, b, d + 1, a, d + 1, d) }
    return out
  }
  const S: Style = { c: '#59603c', k: 0.05 }
  const body: Prim[] = [
    cone([0.45, -0.02, 0], [0.8, 0.02, 0], 0.15, 0.11, { ...S, k: 0.08, head: 0.4 }, 1.15), ball([0.88, 0.04, 0], [0.17, 0.12, 0.125], { ...S, head: 1 }),
    cone([0.94, 0.04, 0], [1.08, 0.0, 0], 0.09, 0.042, { c: '#8a8258', k: 0.04, head: 1 }, 0.95), ball([0.0, -0.04, 0], [0.55, 0.09, 0.35], S),
    cone([-0.55, -0.04, 0], [-0.82, -0.05, 0], 0.07, 0.015, S),
  ]
  for (const s of BOTH) body.push(ball([0.95, 0.08, 0.098 * s], [0.05, 0.043, 0.034], { c: '#030302', k: 0.008, head: 1 }), ball([0.94, 0.105, 0.088 * s], [0.06, 0.025, 0.04], { ...S, k: 0.025, head: 1 }))
  const parts = [dome(11, r => 0.012 + 0.27 * (1 - r ** 2.2) ** 0.75, '#6a4a1c', 1), dome(12, r => 0.012 - 0.14 * (1 - r ** 4) ** 0.6, '#948660', 0.995), skin(body, 0.022)]
  for (const s of BOTH) {
    // long wing-like front flippers, short rounded paddles behind
    const lead = along([[0.5, -0.04, 0.28 * s], [0.66, -0.02, 0.66 * s], [0.5, 0.02, 1.02 * s], [0.2, 0.07, 1.34 * s], [-0.12, 0.1, 1.52 * s]])
    const trail = along([[0.02, -0.06, 0.38 * s], [0.12, -0.05, 0.66 * s], [0.04, -0.01, 0.98 * s], [-0.1, 0.05, 1.3 * s], [-0.14, 0.1, 1.52 * s]])
    parts.push(blade(lead, trail, (u, v) => 0.11 * (1 - 0.82 * v) * (1 - 0.75 * u), '#434b2a', (_, v) => [0, 0, 0, v * 1.0 + 0.001], 9, 20))
    const l2 = along([[-0.42, -0.06, 0.24 * s], [-0.6, -0.07, 0.46 * s], [-0.82, -0.07, 0.6 * s], [-0.97, -0.07, 0.61 * s]])
    const t2 = along([[-0.62, -0.08, 0.13 * s], [-0.83, -0.08, 0.22 * s], [-1.0, -0.07, 0.42 * s], [-0.985, -0.07, 0.6 * s]])
    parts.push(blade(l2, t2, (u, v) => 0.075 * (1 - 0.7 * v) * (1 - 0.6 * u), '#434b2a', (_, v) => [0, 0, 0, -v * 0.35], 7, 12))
  }
  return join(parts)
}

// ── fish ─────────────────────────────────────────────────────────────────────────────────────────────
/** A reef fish about 1.1 units long. `deep` sets how tall its body is. tone: white body, grey fins. */
export function fish(deep = 0.17): BufferGeometry {
  // back line, belly line and half width along the body, from snout to the narrow tail stalk
  const X = [0.5, 0.46, 0.36, 0.2, 0.02, -0.18, -0.32, -0.4, -0.45]
  const T = [0.0, 0.34, 0.68, 0.95, 1.0, 0.72, 0.36, 0.23, 0.27].map(k => k * deep)
  const Bm = [-0.04, -0.3, -0.6, -0.92, -1.0, -0.74, -0.38, -0.23, -0.27].map(k => k * deep)
  const Wd = [0.0, 0.2, 0.4, 0.52, 0.5, 0.33, 0.17, 0.08, 0.02].map(k => k * deep)
  const body = empty(), n = 10, col = new Color('#ffffff')
  const rows = X.map((x, j): V3 => [x, T[j], Bm[j]]), ring = along(rows), wide = along(X.map((x, j): V3 => [x, Wd[j], 0])), N = 13
  for (let j = 0; j <= N; j++) {
    const [x, top, low] = ring(j / N), w = Math.max(0, wide(j / N)[1])
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * 6.28319, c = Math.cos(a), s = Math.sin(a), mid = (top + low) / 2, half = (top - low) / 2
      body.p.push(x, mid + half * c, w * s)
      const nn = new Vector3(Math.max(-0.15, 0.8 - j * 0.22), (c / (half || deep * 0.3)) * 0.07, (s / (w || deep * 0.2)) * 0.07).normalize()
      body.n.push(nn.x, nn.y, nn.z); body.t.push(col.r, col.g, col.b); body.r.push(0, 0, 0, 0)
    }
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, d = a + n + 1; body.i.push(a, b, d + 1, a, d + 1, d) }
  const fin = (front: V3[], back: V3[]) => blade(along(front), along(back), () => 0.004, '#8a8a8a', () => [0, 0, 0, 1], 2, 5)
  const d = deep
  const parts = [body,
    fin([[-0.43, d * 0.22, 0], [-0.53, d * 0.75, 0], [-0.66, d * 1.15, 0]], [[-0.45, 0, 0], [-0.53, d * 0.4, 0], [-0.66, d * 1.15, 0]]),
    fin([[-0.43, -d * 0.22, 0], [-0.53, -d * 0.75, 0], [-0.66, -d * 1.15, 0]], [[-0.45, 0, 0], [-0.53, -d * 0.4, 0], [-0.66, -d * 1.15, 0]]),
    fin([[0.16, d * 0.9, 0], [0.04, d * 1.55, 0], [-0.1, d * 1.5, 0]], [[-0.3, d * 0.36, 0], [-0.28, d * 0.62, 0], [-0.22, d * 1.0, 0]]),
    fin([[-0.1, -d * 0.82, 0], [-0.18, -d * 1.3, 0], [-0.3, -d * 1.2, 0]], [[-0.34, -d * 0.3, 0], [-0.32, -d * 0.55, 0], [-0.34, -d * 0.8, 0]]),
  ]
  for (const s of BOTH) parts.push(fin([[0.21, -d * 0.1, d * 0.5 * s], [0.08, -d * 0.12, d * 0.85 * s], [-0.05, -d * 0.42, d * s]], [[0.2, -d * 0.4, d * 0.5 * s], [0.1, -d * 0.55, d * 0.7 * s], [-0.05, -d * 0.45, d * s]]))
  return join(parts)
}

// ── materials ────────────────────────────────────────────────────────────────────────────────────────
const DECL = /* glsl */`
#ifdef attribute
attribute vec4 rig;
#endif
varying vec3 vL; varying vec4 vR;
float h31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float n31(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
/* nearest cell: x the gap to its border, y its own number */
vec2 cell3(vec3 p){ vec3 i=floor(p),f=fract(p); float a=9.,b=9.,id=0.; for(int z=-1;z<=1;z++) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec3 g=vec3(x,y,z), k=i+g; vec3 o=g+vec3(h31(k),h31(k+7.1),h31(k+13.7))*.8+.1-f; float d=dot(o,o); if(d<a){ b=a; a=d; id=h31(k+3.3); } else if(d<b) b=d; } return vec2(sqrt(b)-sqrt(a),id); }
`
/** Tilts the normal by a height `hh` (metres) measured on the surface. */
const RELIEF = /* glsl */`{ vec3 dx=dFdx(vW), dy=dFdy(vW); vec3 r1=cross(dy,n), r2=cross(n,dx); float det=dot(dx,r1); vec3 g=sign(det)*(dFdx(hh)*r1+dFdy(hh)*r2); n=normalize(abs(det)*n-g); }`

/** Walking, nodding, ears, tails. `gait` is steps per second and how far a foot reaches. */
const MOVE = /* glsl */`
{ float ph=(uT*uGait.x+rig.y)*6.28319; p.x+=sin(ph)*rig.x*uGait.y; p.y+=max(cos(ph),0.)*rig.x*rig.x*uGait.y*.45;
p.y+=sin(uT*.55+sd*9.)*max(rig.z,0.)*.045; p.z+=sin(uT*.37+sd*4.)*max(rig.z,0.)*.04;
p.z+=sin(uT*1.1+sd*7.-rig.w*1.5)*rig.w*.09;
float ear=max(-rig.z,0.), flap=pow(max(sin(uT*.8+sd*17.),0.),3.); p.z+=sign(p.z)*ear*(.05+.22*flap); p.x+=ear*.1*flap; }`

export type Coat = 'elephant' | 'giraffe' | 'sheep' | 'camel'
const COAT: Record<Coat, string> = {
  // deep folded skin: creases round trunk and legs, a fine net of cracks, dust
  elephant: /* glsl */`float trunk=smoothstep(1.85,2.15,vL.x)*step(vL.y,2.4), legs=smoothstep(1.3,.8,vL.y);
float w=n31(vL*5.), ring=pow(1.-abs(sin((vL.y+vL.x*.25+w*.09)*38.)),3.)*max(trunk,legs*.7);
float fold=pow(1.-abs(n31(vL*vec3(2.2,13.,2.2)+w*.7)*2.-1.),8.)*(.35+.65*max(trunk,legs)), fine=cell3(vL*16.+w).x;
float px=length(fwidth(vL)), near=smoothstep(.018,.006,px), mid=smoothstep(.06,.02,px);
float hh=(smoothstep(0.,.3,fine)*.0025*near-(fold*.007+ring*.006)*mid)*step(vC.g,.3);
c=vC*(.82+.36*n31(vL*2.3))*(1.-(.24*fold+.2*ring)*(.4+.6*mid))*mix(1.,.84+.16*smoothstep(0.,.14,fine),near);
c=mix(c,vec3(.2,.11,.055),smoothstep(1.1,0.,vL.y)*.45*n31(vL*7.));`,
  // the net-like coat: polygon patches, pale between, plain below the knees
  giraffe: /* glsl */`vec2 k=cell3(vL*4.6+vec3(0.,0.,.5)+(n31(vL*9.)-.5)*.55);
float patch_=smoothstep(.07,.15,k.x)*smoothstep(.5,1.25,vL.y)*step(.06,vC.r)*(1.-smoothstep(.3,.45,vL.x-vL.y*.66+1.55)*step(4.3,vL.y)*.7);
vec3 base=mix(vC,vec3(.6,.45,.25),step(.06,vC.r)*.6); c=mix(base,vec3(.17,.058,.016)*(.65+.8*k.y),patch_); c*=.85+.3*n31(vL*30.);
float hh=(n31(vL*60.)*.004);`,
  // wool in soft locks; faces and legs smooth and short-haired
  sheep: /* glsl */`float wool=smoothstep(.36,.46,vC.r); float a=n31(vL*19.), b=n31(vL*46.+a), f=n31(vL*120.);
vec2 k=cell3(vL*21.+vec3(a,b,a)*1.6); float lock=smoothstep(0.,.55,k.x); float hh=(lock*.007+a*.01+b*.005+f*.002)*wool+f*.0015*(1.-wool);
c=vC*mix(.85+.3*f,(.72+.3*a+.22*b)*(.9+.2*f)*(.82+.18*lock),wool); c=mix(c,c*vec3(.72,.6,.44),wool*max(smoothstep(.55,.2,vL.y)*.7,smoothstep(.5,.8,n31(vL*3.5))*.5));`,
  camel: /* glsl */`float a=n31(vL*3.), hair=n31(vL*vec3(70.,26.,70.));
c=vC*(.75+.5*a)*(.85+.3*hair); float hh=n31(vL*40.)*.006;`,
}

/** The material of a land animal. `gait` [steps per second, reach] makes its legs walk. */
export function hide(l: Land, coat: Coat, o: { gait?: [number, number]; rim?: number } = {}) {
  return l.mat({
    colors: true, side: DoubleSide, decl: 'uniform vec2 uGait;\n' + DECL,
    uniforms: { uGait: { value: { x: o.gait?.[0] ?? 0, y: o.gait?.[1] ?? 0 } } },
    shape: 'vL=p; vR=rig;\n' + MOVE,
    frag: `${COAT[coat]}\n${RELIEF}\nc=lit(c,n,vW,0.,${(o.rim ?? 1.5).toFixed(2)});`,
  })
}

const SHELL = /* glsl */`
/* the plates of a green turtle's back: five down the middle, four each side, a ring round the edge */
vec3 scutes(vec2 q){ float rr=length(q);
  if(rr>.83){ float a=(atan(q.y,q.x)/6.28319+.5)*24.; return vec3(min(min(fract(a),1.-fract(a))*.2,(rr-.83)*1.2),h21(vec2(floor(a),3.)),(rr-.9)*6.); }
  float d1=9.,d2=9.,id=0.; vec2 m=vec2(0.);
  for(int i=0;i<13;i++){ vec2 s; if(i<5) s=vec2(.64-float(i)*.32,0.); else { int k=i-5; s=vec2(.48-float(k/2)*.34,(k-(k/2)*2)==0?.54:-.54); }
    vec2 o=(q-s)*vec2(1.25,i<5?1.25:1.); float d=length(o); if(d<d1){ d2=d1; d1=d; id=float(i); m=q-s+vec2(.07,0.); } else if(d<d2) d2=d; }
  return vec3(min(d2-d1,(.83-rr)*1.4),h21(vec2(id,7.)),atan(m.y,m.x));
}`
/** `extra` adds light of the place (caustics). */
export function turtleSkin(l: Land, decl = '', extra = '') {
  return l.mat({
    colors: true, side: DoubleSide, decl: DECL + SHELL + decl,
    shape: 'vL=p; vR=rig;\n{ float f=rig.w; float w=sin(uT*1.25-abs(f)*1.3); p.y+=w*f*f*.42*sign(f+.0001); p.x+=cos(uT*1.25-abs(f)*1.3)*abs(f)*.12; p.y+=sin(uT*.6)*rig.z*0.; }',
    frag: `float hh=0.;
if(vR.z>10.5&&vR.z<11.5){ vec3 s=scutes(vR.xy); float seam=smoothstep(.004,.022,s.x); float ray=n31(vec3(s.z*5.+n31(vL*9.)*2.,s.y*20.,length(vR.xy)*4.));
  c=vC*(.45+.7*s.y); c=mix(c,vec3(.19,.12,.035),smoothstep(.45,.78,ray)*.65); c=mix(c,vec3(.04,.045,.02),smoothstep(.55,.8,n31(vL*13.))*.6); c=mix(vec3(.2,.17,.08),c,seam); hh=smoothstep(0.,.08,s.x)*.014; }
else if(vR.z>11.5){ c=vC*(.8+.3*n31(vL*11.)); }
else { vec2 k=cell3(vL*vec3(19.,24.,15.)); float dark=step(.0,vC.g-.03); float near=smoothstep(.03,.008,length(fwidth(vL))); c=mix(vC*.8,mix(vec3(.2,.19,.1),vC*(.35+.9*k.y),smoothstep(.01,.09,k.x)),near); c=mix(c,vC*1.6,smoothstep(.0,-.06,vL.y)*.6); c=mix(vC,c,dark); hh=smoothstep(0.,.15,k.x)*.006*dark*near; }
${RELIEF}
c=lit(c,n,vW,0.,.7);${extra}`,
  })
}

/** Scaled, silvery fish: `back` and `belly` colours, a stripe along the side; `place` is how the school drifts. */
export function fishSkin(l: Land, back: Vector3, belly: Vector3, stripe: Vector3, place: string) {
  return l.mat({
    colors: true, side: DoubleSide, decl: DECL + 'uniform vec3 fBack,fBelly,fLine;', uniforms: { fBack: { value: back }, fBelly: { value: belly }, fLine: { value: stripe } },
    shape: 'vL=p; vR=rig; p.z+=sin(uT*6.+sd*40.+p.x*6.)*.09*max(.22-p.x,0.);', place,
    frag: `float fin=step(vC.r,.6); c=mix(fBelly,fBack,smoothstep(-.06,.09,vL.y)); c=mix(c,fLine,smoothstep(.028,.006,abs(vL.y-.028))*step(-.42,vL.x)*step(vL.x,.3));
vec2 sc=vec2(vL.x*34.,vL.y*34.+step(.5,fract(vL.x*17.))*.5); c*=.86+.24*length(fract(sc)-.5);
c=mix(c,mix(mix(fBack,fBelly,.4),fLine,.4)*(.55+.4*abs(fract((vL.y+vL.x*.4)*50.)-.5)),fin);
c*=1.-.45*smoothstep(.012,.0,abs(length((vL.xy-vec2(.27,.0))*vec2(1.6,1.))-.11))*step(vL.x,.27)*(1.-fin);
float e=length(vL.xy-vec2(.38,.028)); c=mix(c,vec3(.7,.65,.45),smoothstep(.038,.03,e)); c=mix(c,vec3(.004),smoothstep(.024,.018,e));
c=lit(c,n,vW,.25,1.4); c+=uSunC*pow(max(dot(reflect(normalize(vW-cameraPosition),n),uSun),0.),9.)*.3*(1.-fin);`,
  })
}

/** Soft darkness where feet meet the ground: [x, y, z, half length, half width, turn] each. */
export function contact(l: Land, spots: [number, number, number, number, number, number][], tilt?: (x: number, z: number) => Vector3, strength = 0.6) {
  const g = new PlaneGeometry(2, 2); g.rotateX(-Math.PI / 2)
  const m = l.mat({ blend: true, noAir: true, uniforms: { uK: { value: strength } }, decl: 'uniform float uK;', frag: 'float r=length(vU-.5)*2.; al=uK*smoothstep(1.,.15,r)*smoothstep(260.,40.,length(vW-cameraPosition)); c=vec3(0.);' })
  const up = new Vector3(0, 1, 0)
  return l.many(g, m, spots.map(([x, y, z, a, b, turn]) => {
    const q = new Quaternion().setFromAxisAngle(up, turn)
    if (tilt) q.premultiply(new Quaternion().setFromUnitVectors(up, tilt(x, z).normalize()))
    return new Matrix4().compose(new Vector3(x, y + 0.04, z), q, new Vector3(a, 1, b))
  }), { order: 1 })
}
