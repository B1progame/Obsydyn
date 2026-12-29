// Small geometry kit for the controllers. Everything is measured in millimetres: x to the right,
// y out of the front face, v toward the top edge (the triggers). In the model z = -v, 1 unit = 100 mm.
import { BufferAttribute, BufferGeometry } from 'three'

export const MM = 0.01
export type P2 = [number, number]
export type Data = { pos: number[]; nor: number[]; idx: number[]; col?: number[]; cut?: Set<number> }

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t) }
export const gauss = (dx: number, dy: number, s: number) => Math.exp(-(dx * dx + dy * dy) / (s * s))

/** A soft closed curve through the points (Catmull-Rom). */
export function curve(pts: P2[], per = 10): P2[] {
  const out: P2[] = [], n = pts.length
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [pts[(i + n - 1) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]]
    for (let j = 0; j < per; j++) {
      const t = j / per, t2 = t * t, t3 = t2 * t
      const f = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3)
      out.push([f(0), f(1)])
    }
  }
  return out
}
/** The right half of a symmetric outline, given from top centre to bottom centre, as the whole outline. */
export function mirrored(half: P2[]): P2[] {
  return [...half, ...half.slice(1, -1).reverse().map(([x, v]) => [-x, v] as P2)]
}

/** Signed distance to a closed outline, negative inside. */
export function polyDist(poly: P2[], x: number, v: number) {
  let best = 1e12, inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j], [bx, by] = poly[i]
    const ex = bx - ax, ey = by - ay, wx = x - ax, wy = v - ay
    const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey || 1), 0, 1)
    const dx = wx - ex * t, dy = wy - ey * t
    best = Math.min(best, dx * dx + dy * dy)
    if ((ay > v) !== (by > v) && x < ax + (ex * (v - ay)) / ey) inside = !inside
  }
  return inside ? -Math.sqrt(best) : Math.sqrt(best)
}

/** The distance on a grid, its inside softened so that rounded tops get no crease along the middle. */
export function field(poly: P2[], soft = 3, cell = 0.8) {
  const xs = poly.map(p => p[0]), vs = poly.map(p => p[1])
  const x0 = Math.min(...xs) - 6, v0 = Math.min(...vs) - 6
  const w = Math.ceil((Math.max(...xs) + 6 - x0) / cell) + 1, h = Math.ceil((Math.max(...vs) + 6 - v0) / cell) + 1
  const d = new Float32Array(w * h)
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) d[j * w + i] = polyDist(poly, x0 + i * cell, v0 + j * cell)
  let b = d.slice()
  const r = Math.max(1, Math.round(soft / cell))
  if (soft > 0) for (let pass = 0; pass < 2; pass++) for (const [step, len, lines, gap] of [[1, w, h, w], [w, h, w, 1]]) {
    const next = b.slice()
    for (let l = 0; l < lines; l++) for (let i = 0; i < len; i++) {
      let s = 0
      for (let k = -r; k <= r; k++) s += b[l * gap + clamp(i + k, 0, len - 1) * step]
      next[l * gap + i * step] = s / (2 * r + 1)
    }
    b = next
  }
  return (x: number, v: number) => {
    const fx = clamp((x - x0) / cell, 0, w - 1.001), fv = clamp((v - v0) / cell, 0, h - 1.001)
    const i = fx | 0, j = fv | 0, tx = fx - i, tv = fv - j, k = j * w + i
    const at = (a: Float32Array) => (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - tv) + (a[k + w] * (1 - tx) + a[k + w + 1] * tx) * tv
    const raw = at(d)
    return soft > 0 ? raw + (at(b) - raw) * smooth(0, 6, -raw) : raw
  }
}

/** A rounded slab: d is the distance to its outline, mid/half its height there, r the edge radius. */
export function slab(d: number, y: number, mid: number, half: number, r: number) {
  const R = Math.min(r, half * 0.98), qx = d + R, qy = Math.abs(y - mid) - half + R
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - R
}

/** Surface nets: a smooth mesh of the surface where f is zero, its normals taken from f itself. */
export function surface(f: (x: number, y: number, v: number) => number, lo: number[], hi: number[], cell: number): Data {
  const n = [0, 1, 2].map(a => Math.ceil((hi[a] - lo[a]) / cell) + 1)
  const [nx, ny, nv] = n
  const s = new Float32Array(nx * ny * nv)
  for (let k = 0; k < nv; k++) for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) s[(k * ny + j) * nx + i] = f(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell)
  const pos: number[] = [], nor: number[] = [], idx: number[] = []
  const vert = new Int32Array(nx * ny * nv).fill(-1)
  const off = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1]
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  const e = 0.35
  const grad = (x: number, y: number, v: number) => [f(x + e, y, v) - f(x - e, y, v), f(x, y + e, v) - f(x, y - e, v), f(x, y, v + e) - f(x, y, v - e)].map(g => g / (2 * e))
  for (let k = 0; k < nv - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = (k * ny + j) * nx + i
    let m = 0
    for (let b = 0; b < 8; b++) if (s[c + off[b]] < 0) m |= 1 << b
    if (m === 0 || m === 255) continue
    let x = 0, y = 0, v = 0, count = 0
    for (const [a, b] of edges) {
      if (((m >> a) & 1) === ((m >> b) & 1)) continue
      const t = s[c + off[a]] / (s[c + off[a]] - s[c + off[b]])
      x += (a & 1) + ((b & 1) - (a & 1)) * t
      y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t
      v += (a >> 2) + ((b >> 2) - (a >> 2)) * t
      count++
    }
    x = lo[0] + (i + x / count) * cell; y = lo[1] + (j + y / count) * cell; v = lo[2] + (k + v / count) * cell
    // pulled onto the surface, so that no staircase is left
    let g = grad(x, y, v)
    for (let it = 0; it < 2; it++) {
      const len = g[0] * g[0] + g[1] * g[1] + g[2] * g[2] || 1
      const d = clamp(f(x, y, v) / len, -cell * 0.6, cell * 0.6)
      x -= g[0] * d; y -= g[1] * d; v -= g[2] * d
      g = grad(x, y, v)
    }
    const len = Math.hypot(g[0], g[1], g[2]) || 1
    vert[c] = pos.length / 3
    pos.push(x, y, -v)
    nor.push(g[0] / len, g[1] / len, -g[2] / len)
  }
  const tri = (a: number, b: number, c: number) => {
    const p = (q: number, t: number) => pos[q * 3 + t]
    const ux = p(b, 0) - p(a, 0), uy = p(b, 1) - p(a, 1), uz = p(b, 2) - p(a, 2)
    const wx = p(c, 0) - p(a, 0), wy = p(c, 1) - p(a, 1), wz = p(c, 2) - p(a, 2)
    const dot = (uy * wz - uz * wy) * (nor[a * 3] + nor[b * 3] + nor[c * 3]) + (uz * wx - ux * wz) * (nor[a * 3 + 1] + nor[b * 3 + 1] + nor[c * 3 + 1])
      + (ux * wy - uy * wx) * (nor[a * 3 + 2] + nor[b * 3 + 2] + nor[c * 3 + 2])
    if (dot >= 0) idx.push(a, b, c); else idx.push(a, c, b)
  }
  const step = [1, nx, nx * ny]
  for (let k = 0; k < nv - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const c = (k * ny + j) * nx + i
    for (let a = 0; a < 3; a++) {
      if ((s[c] < 0) === (s[c + step[a]] < 0)) continue
      const u = step[(a + 1) % 3], w = step[(a + 2) % 3]
      const q = [vert[c - u - w], vert[c - w], vert[c], vert[c - u]]
      if (q.some(t => t === undefined || t < 0)) continue
      tri(q[0], q[1], q[2]); tri(q[0], q[2], q[3])
    }
  }
  return { pos, nor, idx }
}

/** Cuts a mesh along the line where m is zero: [where m < 0, the rest], with a clean edge. */
export function split(d: Data, m: (x: number, v: number) => number): [Data, Data] {
  const n = d.pos.length / 3, val = new Float32Array(n)
  for (let i = 0; i < n; i++) val[i] = m(d.pos[i * 3], -d.pos[i * 3 + 2])
  return [-1, 1].map(side => {
    const out: Data = { pos: [], nor: [], idx: [], cut: new Set() }
    const seen = new Map<string, number>()
    const put = (a: number, b: number) => {
      const key = a === b ? `${a}` : a < b ? `${a}_${b}` : `${b}_${a}`
      let i = seen.get(key)
      if (i === undefined) {
        const t = a === b ? 0 : val[a] / (val[a] - val[b])
        i = out.pos.length / 3
        for (let c = 0; c < 3; c++) {
          out.pos.push(d.pos[a * 3 + c] + (d.pos[b * 3 + c] - d.pos[a * 3 + c]) * t)
          out.nor.push(d.nor[a * 3 + c] + (d.nor[b * 3 + c] - d.nor[a * 3 + c]) * t)
        }
        seen.set(key, i)
        if (a !== b) out.cut!.add(i)
      }
      return i
    }
    for (let t = 0; t < d.idx.length; t += 3) {
      const tri = [d.idx[t], d.idx[t + 1], d.idx[t + 2]]
      const poly: number[] = []
      for (let k = 0; k < 3; k++) {
        const a = tri[k], b = tri[(k + 1) % 3]
        const ia = val[a] * side >= 0, ib = val[b] * side >= 0
        if (ia) poly.push(put(a, a))
        if (ia !== ib) poly.push(put(a, b))
      }
      for (let k = 2; k < poly.length; k++) out.idx.push(poly[0], poly[k - 1], poly[k])
    }
    return out
  }) as [Data, Data]
}

export function resample(poly: P2[], n: number): P2[] {
  const len = poly.map((p, i) => Math.hypot(poly[(i + 1) % poly.length][0] - p[0], poly[(i + 1) % poly.length][1] - p[1]))
  const total = len.reduce((a, b) => a + b, 0)
  const out: P2[] = []
  let i = 0, at = 0
  for (let k = 0; k < n; k++) {
    const want = (k / n) * total
    while (at + len[i] < want) at += len[i++]
    const t = (want - at) / (len[i] || 1), a = poly[i], b = poly[(i + 1) % poly.length]
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return out
}

export const circle = (r: number, ry = r, n = 48): P2[] => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2
  return [Math.cos(a) * r, Math.sin(a) * ry]
})
/** A rectangle with round corners, turned by `turn`. */
export function rounded(w: number, h: number, r: number, turn = 0): P2[] {
  const out: P2[] = []
  for (const [cx, cy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
    for (let i = 0; i <= 8; i++) {
      const a = (a0 + i / 8) * Math.PI / 2
      const x = cx * (w / 2 - r) + Math.cos(a) * r, y = cy * (h / 2 - r) + Math.sin(a) * r
      out.push([x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn)])
    }
  }
  return out
}

function normals(pos: number[], idx: number[]): number[] {
  const nor = new Array(pos.length).fill(0)
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3]
    const u = [0, 1, 2].map(k => pos[b + k] - pos[a + k]), w = [0, 1, 2].map(k => pos[c + k] - pos[a + k])
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) nor[i + k] += n[k]
  }
  for (let i = 0; i < nor.length; i += 3) {
    const l = Math.hypot(nor[i], nor[i + 1], nor[i + 2]) || 1
    nor[i] /= l; nor[i + 1] /= l; nor[i + 2] /= l
  }
  return nor
}

export type CapOpts = { h: number; bevel?: number; depth?: number; dome?: number; base?: (x: number, v: number) => number; at?: P2; ease?: number }
/** A key, a plate: an outline (anticlockwise, seen from the front) raised with a round edge. */
export function cap(outline: P2[], o: CapOpts): Data {
  const n = 72
  let pts = resample(outline, n)
  // corners are eased a little: a sharp one would fold the round edge over itself
  for (let it = 0; it < (o.ease ?? 8); it++) pts = pts.map((p, i) => [(pts[(i + n - 1) % n][0] + 2 * p[0] + pts[(i + 1) % n][0]) / 4, (pts[(i + n - 1) % n][1] + 2 * p[1] + pts[(i + 1) % n][1]) / 4] as P2)
  const { h, bevel = 0.8, depth = 2, dome = 0, base = () => 0, at = [0, 0] } = o
  const mid: P2 = [pts.reduce((a, p) => a + p[0], 0) / n, pts.reduce((a, p) => a + p[1], 0) / n]
  const out = pts.map((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n]
    const nx = b[1] - a[1], ny = a[0] - b[0], l = Math.hypot(nx, ny) || 1
    return [nx / l, ny / l] as P2
  })
  const rings: { inset: number; y: number; k: number }[] = [{ inset: 0, y: -depth, k: 1 }, { inset: 0, y: h - bevel, k: 1 }]
  for (let i = 1; i <= 5; i++) { const a = (i / 5) * Math.PI / 2; rings.push({ inset: bevel * (1 - Math.cos(a)), y: h - bevel + bevel * Math.sin(a), k: 1 }) }
  // large plates get more rings, so that they stay smooth where the shell under them curves
  const wide = Math.max(...pts.map(p => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]))) > 20
  for (const k of wide ? [0.94, 0.86, 0.78, 0.7, 0.62, 0.54, 0.46, 0.38, 0.3, 0.22, 0.14, 0.07] : [0.82, 0.62, 0.42, 0.22]) rings.push({ inset: bevel, y: h, k })
  const pos: number[] = [], idx: number[] = []
  const put = (x: number, y: number, v: number) => pos.push(at[0] + x, y + base(at[0] + x, at[1] + v), -(at[1] + v))
  for (const r of rings) pts.forEach((p, i) => {
    const x = p[0] - out[i][0] * r.inset, v = p[1] - out[i][1] * r.inset
    put(mid[0] + (x - mid[0]) * r.k, r.y + (r.y >= h ? dome * (1 - r.k * r.k) : 0), mid[1] + (v - mid[1]) * r.k)
  })
  put(mid[0], h + dome, mid[1])
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) {
    const a = r * n + i, b = r * n + ((i + 1) % n)
    idx.push(a, b, b + n, a, b + n, a + n)
  }
  const top = (rings.length - 1) * n, centre = rings.length * n
  for (let i = 0; i < n; i++) idx.push(top + i, top + ((i + 1) % n), centre)
  return { pos, nor: normals(pos, idx), idx }
}

/** A flat line of width w along the points, lying at the height y(x, v). */
export function line(pts: P2[], w: number, y: (x: number, v: number) => number, closed = false): Data {
  const dense: P2[] = []
  const count = closed ? pts.length : pts.length - 1
  for (let i = 0; i < count; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length]
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.8))
    for (let k = 0; k < steps; k++) dense.push([a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps])
  }
  if (!closed) dense.push(pts[pts.length - 1])
  const n = dense.length, pos: number[] = [], idx: number[] = []
  for (let i = 0; i < n; i++) {
    const a = dense[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = dense[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]
    const tx = b[0] - a[0], tv = b[1] - a[1], l = Math.hypot(tx, tv) || 1
    for (const s of [1, -1]) {
      const x = dense[i][0] + (tv / l) * s * w / 2, v = dense[i][1] - (tx / l) * s * w / 2
      pos.push(x, y(x, v), -v)
    }
  }
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = i * 2, b = ((i + 1) % n) * 2
    idx.push(a, b, b + 1, a, b + 1, a + 1)
  }
  return { pos, nor: normals(pos, idx), idx }
}

/** A round wire through points in space (x, y, v). */
export function wire(pts: number[][], r: number, closed = false, sides = 8): Data {
  const n = pts.length, pos: number[] = [], nor: number[] = [], idx: number[] = []
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]
    const t = [b[0] - a[0], b[1] - a[1], -(b[2] - a[2])]
    const tl = Math.hypot(t[0], t[1], t[2]) || 1
    t.forEach((_, k) => (t[k] /= tl))
    const ref = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]
    const u = [t[1] * ref[2] - t[2] * ref[1], t[2] * ref[0] - t[0] * ref[2], t[0] * ref[1] - t[1] * ref[0]]
    const ul = Math.hypot(u[0], u[1], u[2]) || 1
    u.forEach((_, k) => (u[k] /= ul))
    const w = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]]
    const taper = !closed && (i === 0 || i === n - 1) ? 0.3 : 1
    for (let s = 0; s < sides; s++) {
      const q = (s / sides) * Math.PI * 2
      const d = [0, 1, 2].map(k => u[k] * Math.cos(q) + w[k] * Math.sin(q))
      pos.push(pts[i][0] + d[0] * r * taper, pts[i][1] + d[1] * r * taper, -pts[i][2] + d[2] * r * taper)
      nor.push(d[0], d[1], d[2])
    }
  }
  for (let i = 0; i < (closed ? n : n - 1); i++) for (let s = 0; s < sides; s++) {
    const a = i * sides + s, b = i * sides + ((s + 1) % sides), c = ((i + 1) % n) * sides
    const d = c + s, e = c + ((s + 1) % sides)
    idx.push(a, b, e, a, e, d)
  }
  return { pos, nor, idx }
}

/** Turned on a lathe around y: profile points are [radius, height], from the outside bottom to the centre. */
export function lathe(profile: P2[], seg = 72, wobble?: (angle: number, i: number) => number): Data {
  const pos: number[] = [], idx: number[] = []
  profile.forEach(([r, y], i) => {
    for (let s = 0; s < seg; s++) {
      const a = (s / seg) * Math.PI * 2, k = wobble ? wobble(a, i) : 1
      pos.push(Math.cos(a) * r * k, y, -Math.sin(a) * r * k)
    }
  })
  for (let i = 0; i + 1 < profile.length; i++) for (let s = 0; s < seg; s++) {
    const a = i * seg + s, b = i * seg + ((s + 1) % seg)
    idx.push(a, b, b + seg, a, b + seg, a + seg)
  }
  return { pos, nor: normals(pos, idx), idx }
}

export function move(d: Data, x: number, y: number, v: number): Data {
  return { ...d, pos: d.pos.map((p, i) => p + (i % 3 === 0 ? x : i % 3 === 1 ? y : -v)) }
}
export function merge(list: Data[]): Data {
  const out: Data = { pos: [], nor: [], idx: [], col: [] }
  for (const d of list) {
    const base = out.pos.length / 3
    for (const p of d.pos) out.pos.push(p)
    for (const p of d.nor) out.nor.push(p)
    for (const i of d.idx) out.idx.push(i + base)
    for (let i = 0; i < d.pos.length; i++) out.col!.push(d.col ? d.col[i] : 1)
  }
  return out
}

export function geometry(d: Data): BufferGeometry {
  const g = new BufferGeometry()
  const n = d.pos.length / 3
  const pos = new Float32Array(d.pos.length), uv = new Float32Array(n * 2)
  for (let i = 0; i < d.pos.length; i++) pos[i] = d.pos[i] * MM
  // the grain is laid on flat, at one size everywhere
  for (let i = 0; i < n; i++) { uv[i * 2] = (d.pos[i * 3] + d.pos[i * 3 + 1] * 0.7) / 14; uv[i * 2 + 1] = (d.pos[i * 3 + 2] + d.pos[i * 3 + 1] * 0.7) / 14 }
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(d.nor), 3))
  g.setAttribute('uv', new BufferAttribute(uv, 2))
  g.setAttribute('color', new BufferAttribute(d.col ? new Float32Array(d.col) : new Float32Array(n * 3).fill(1), 3))
  g.setIndex(d.idx)
  return g
}
