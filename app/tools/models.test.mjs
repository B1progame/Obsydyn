// The built controller models, seen from above: every key with the recess around it lies on the shell,
// and no two keys (or a key and the touchpad) run into each other.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const KEYS = /^(Btn[ABXY]|D(Up|Down|Left|Right)|Back|Start|Guide|Mute|Capture)$/
/** the recess around a key (mm) and the shell that must be left beyond it */
const RING = 0.6, MARGIN = 2

function load(name) {
  const data = readFileSync(new URL(`../public/models/${name}.glb`, import.meta.url))
  const len = data.readUInt32LE(12)
  const g = JSON.parse(data.subarray(20, 20 + len)), bin = data.subarray(20 + len + 8)
  const read = i => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], n = a.type === 'VEC3' ? 3 : 1
    const size = a.componentType === 5126 || a.componentType === 5125 ? 4 : a.componentType === 5123 ? 2 : 1
    const stride = v.byteStride || n * size, at = (v.byteOffset || 0) + (a.byteOffset || 0)
    return Array.from({ length: a.count }, (_, j) => Array.from({ length: n }, (_, k) => {
      const o = at + j * stride + k * size
      return a.componentType === 5126 ? bin.readFloatLE(o) : a.componentType === 5125 ? bin.readUInt32LE(o) : a.componentType === 5123 ? bin.readUInt16LE(o) : bin[o]
    }))
  }
  const parts = new Map()
  for (const node of g.nodes) {
    if (node.mesh === undefined) continue
    const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1], [tx, ty, tz] = node.translation ?? [0, 0, 0]
    const points = [], tris = [], up = []
    for (const p of g.meshes[node.mesh].primitives) {
      const base = points.length
      for (const [a, b, c] of read(p.attributes.POSITION)) {
        // rotate by the node's quaternion, keep x and z (seen from above), in millimetres
        const ix = w * a + y * c - z * b, iy = w * b + z * a - x * c, iz = w * c + x * b - y * a, iw = -x * a - y * b - z * c
        up.push((iy * w - iw * y - iz * x + ix * z + ty) * 100)
        points.push([(ix * w - iw * x - iy * z + iz * y + tx) * 100, (iz * w - iw * z - ix * y + iy * x + tz) * 100])
      }
      const idx = read(p.indices)
      for (let i = 0; i < idx.length; i += 3) tris.push([base + idx[i][0], base + idx[i + 1][0], base + idx[i + 2][0]])
    }
    parts.set(node.name, { points, tris, up, pivot: [ty * 100, tz * 100] })
  }
  return parts
}

function hull(pts) {
  const s = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = list => { const h = []; for (const p of list) { while (h.length > 1 && cross(h.at(-2), h.at(-1), p) <= 0) h.pop(); h.push(p) } h.pop(); return h }
  return [...half(s), ...half(s.reverse())]
}
function toSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)
}
const inConvex = (p, h) => h.every((a, i) => { const b = h[(i + 1) % h.length]; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0 })
/** the gap between two convex outlines, 0 when they overlap */
function gap(a, b) {
  if (a.some(p => inConvex(p, b)) || b.some(p => inConvex(p, a))) return 0
  const one = (p, q) => Math.min(...p.map(v => Math.min(...q.map((w, i) => toSegment(v, w, q[(i + 1) % q.length])))))
  return Math.min(one(a, b), one(b, a))
}

function covered(parts) {
  const tris = ['Body', 'Touchpad'].flatMap(n => { const p = parts.get(n); return p ? p.tris.map(t => t.map(i => p.points[i])) : [] })
  const grid = new Map()
  for (const t of tris) {
    const xs = t.map(p => p[0]), ys = t.map(p => p[1])
    for (let x = Math.floor(Math.min(...xs) / 4); x <= Math.floor(Math.max(...xs) / 4); x++)
      for (let y = Math.floor(Math.min(...ys) / 4); y <= Math.floor(Math.max(...ys) / 4); y++) {
        const k = x + ',' + y
        if (!grid.has(k)) grid.set(k, [])
        grid.get(k).push(t)
      }
  }
  return ([px, py]) => (grid.get(Math.floor(px / 4) + ',' + Math.floor(py / 4)) ?? []).some(([a, b, c]) => {
    const s = (u, v) => (v[0] - u[0]) * (py - u[1]) - (v[1] - u[1]) * (px - u[0])
    const d = [s(a, b), s(b, c), s(c, a)]
    return d.every(v => v >= -1e-6) || d.every(v => v <= 1e-6)
  })
}

const middle = p => [0, 1].map(i => (Math.min(...p.points.map(v => v[i])) + Math.max(...p.points.map(v => v[i]))) / 2)

test('pad-ps: the seam band lies on the shell and has no spikes', () => {
  const parts = load('pad-ps')
  for (const n of ['SeamL', 'SeamR']) {
    const p = parts.get(n)
    assert.ok(p, `${n} is missing`)
    for (const t of p.tris) for (let i = 0; i < 3; i++) {
      const [a, b] = [t[i], t[(i + 1) % 3]].map(v => [...p.points[v], p.up[v]])
      const d = Math.hypot(...a.map((v, k) => v - b[k]))
      // rolling over the tip of the grip takes up to 3.5 mm, the spike this guards against had 11.6
      assert.ok(d < 5, `${n} has an edge of ${d.toFixed(1)} mm`)
    }
  }
})

test('pad-ps: the two sticks mirror each other', () => {
  const parts = load('pad-ps'), [l, r] = ['StickL', 'StickR'].map(n => middle(parts.get(n)))
  assert.ok(Math.abs(l[0] + r[0]) < 0.5, `left ${l[0].toFixed(1)}, right ${r[0].toFixed(1)}`)
  assert.ok(Math.abs(l[1] - r[1]) < 0.5, `heights ${l[1].toFixed(1)} and ${r[1].toFixed(1)}`)
})

for (const name of ['pad-ps', 'pad-xbox', 'pad-switch']) {
  test(`${name}: a stick sits in the middle of its socket`, () => {
    const parts = load(name)
    for (const n of ['StickL', 'StickR']) {
      const a = middle(parts.get(n)), b = middle(parts.get(n + 'Socket'))
      assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5, `${n} is off its socket by ${Math.hypot(a[0] - b[0], a[1] - b[1]).toFixed(2)}`)
    }
  })
}

for (const name of ['pad-ps', 'pad-xbox', 'pad-switch']) {
  test(`${name}: keys lie on the shell and do not touch each other`, () => {
    const parts = load(name), on = covered(parts)
    const keys = [...parts].filter(([n]) => KEYS.test(n)).map(([n, p]) => [n, hull(p.points)])
    assert.ok(keys.length >= 11, `only ${keys.length} keys found`)
    for (const [n, h] of keys) {
      for (const p of h) {
        for (let a = 0; a < 8; a++) {
          const q = [p[0] + Math.cos(a * Math.PI / 4) * (RING + MARGIN), p[1] + Math.sin(a * Math.PI / 4) * (RING + MARGIN)]
          assert.ok(on(q), `${n} or its ring reaches past the shell at ${q.map(v => v.toFixed(1))}`)
        }
      }
    }
    for (let i = 0; i < keys.length; i++) {
      for (let j = i + 1; j < keys.length; j++) {
        const [a, ha] = keys[i], [b, hb] = keys[j]
        // the four directions of a one-piece cross meet in the middle on purpose
        if (name !== 'pad-ps' && a[0] === 'D' && b[0] === 'D') continue
        const g = gap(ha, hb)
        assert.ok(g >= 0.9, `${a} and ${b} are ${g.toFixed(2)} mm apart`)
      }
    }
    const touch = parts.get('Touchpad')
    if (touch) {
      // the touchpad narrows downwards but has no hollows worth a key: its hull is a fair outline
      const t = hull(touch.points)
      for (const [n, h] of keys) assert.ok(gap(h, t) >= 1.2, `${n} pokes into the touchpad (${gap(h, t).toFixed(2)} mm)`)
    }
  })
}

const TRAVEL = JSON.parse(readFileSync(new URL('../src/lib/travel.json', import.meta.url)))
const PRESSED = /^(Btn[ABXY]|D(Up|Down|Left|Right)|Back|Start|Guide|Mute|Capture|Touchpad|Mouse[LR])$/

/** centres of the upward faces of a part, as [x, z, height] in mm */
function tops(p) {
  return p.tris.flatMap(t => {
    const [a, b, c] = t.map(i => [p.points[i][0], p.up[i], p.points[i][1]])
    const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k])
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]
    if (!(n[1] > 0.7 * Math.hypot(...n))) return []
    return [[(a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3, (a[1] + b[1] + c[1]) / 3]]
  })
}
/** the height of the shell at a place seen from above */
function heightOf(body) {
  const tris = body.tris.map(t => t.map(i => [body.points[i][0], body.points[i][1], body.up[i]]))
  return (x, z) => {
    let best = -Infinity
    for (const [a, b, c] of tris) {
      if (Math.min(a[0], b[0], c[0]) > x || Math.max(a[0], b[0], c[0]) < x) continue
      const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
      const u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / d
      const v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / d
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1 + 1e-6) best = Math.max(best, u * a[2] + v * b[2] + (1 - u - v) * c[2])
    }
    return best
  }
}
/** the plane through the shell just around a key: keys sit on flattened spots, a recess lies below it */
function around(body, outline) {
  const pts = body.points.map((p, i) => [p[0], p[1], body.up[i]]).filter(p => {
    if (inConvex(p, outline)) return false
    const d = Math.min(...outline.map((a, i) => toSegment(p, a, outline[(i + 1) % outline.length])))
    return d > 1.2 && d < 2.8
  })
  const mean = k => pts.reduce((s, p) => s + p[k], 0) / pts.length
  const [mx, mz, mh] = [mean(0), mean(1), mean(2)]
  let xx = 0, xz = 0, zz = 0, xh = 0, zh = 0
  for (const [x, z, h] of pts) {
    xx += (x - mx) ** 2; zz += (z - mz) ** 2; xz += (x - mx) * (z - mz); xh += (x - mx) * (h - mh); zh += (z - mz) * (h - mh)
  }
  const d = xx * zz - xz * xz, a = (xh * zz - zh * xz) / d, b = (zh * xx - xh * xz) / d
  return (x, z) => mh + a * (x - mx) + b * (z - mz)
}

for (const name of ['pad-ps', 'pad-xbox', 'pad-switch', 'mouse']) {
  test(`${name}: a pressed key stays above the shell`, () => {
    const parts = load(name), body = parts.get('Body'), exact = heightOf(body)
    const keys = [...parts].filter(([n]) => PRESSED.test(n))
    assert.ok(keys.length >= (name === 'mouse' ? 2 : 11), `only ${keys.length} keys found`)
    for (const [n, p] of keys) {
      const travel = (TRAVEL[n] ?? TRAVEL.default) * 100
      const sunk = ([x, z, h]) => [x, z, n.startsWith('Mouse') ? h + (z - p.pivot[1]) * TRAVEL.mouseHinge : h - travel]
      const faces = tops(p).map(sunk)
      assert.ok(faces.length, `${n} has no top`)
      if (n === 'Touchpad' || n.startsWith('Mouse')) {
        // a plate follows the curved shell: every bit of it has to stay outside
        for (const [x, z, h] of faces) assert.ok(h > exact(x, z) + 0.15, `${n} sinks into the shell at ${x.toFixed(1)},${z.toFixed(1)} (${(h - exact(x, z)).toFixed(2)} mm)`)
      } else {
        const rim = around(body, hull(p.points))
        const stands = Math.max(...faces.map(([x, z, h]) => h - rim(x, z)))
        assert.ok(stands > 0.15, `${n} drops below the shell surface (${stands.toFixed(2)} mm)`)
      }
    }
  })
}
