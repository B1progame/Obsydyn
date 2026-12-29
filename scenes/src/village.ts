// A white village with blue domes on a volcanic cliff above a deep blue sea, at midday: stairs to a small quay, a windmill, bougainvillea.
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Matrix4, SphereGeometry, Vector3 } from 'three'
import { boulder, box, fbm, field, paint, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { crown, flakes, grass, place, spray } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

const CX = 56, CZ = -128, RX = 58, RZ = 52
/** 0 in the middle of the headland, 1 at the water. */
const rr = (x: number, z: number) => Math.hypot((x - CX) / (x > CX ? RX * 2.2 : RX), (z - CZ) / RZ) * (1 + 0.16 * fbm(x * 0.045, z * 0.045, 4))
const h = (x: number, z: number) => {
  const r = rr(x, z), wall = smooth(1.02, 0.84, r), top = Math.max(0, 0.86 - r) * 30 + 2.5 * fbm(x * 0.05 + 2, z * 0.05, 3) * smooth(0.95, 0.6, r)
  const gully = (ridged(x * 0.11, z * 0.11, 4) - 0.5) * 7 * smooth(1.08, 0.95, r) * smooth(0.74, 0.9, r)
  return -4 + wall * 20 + top + gully + 0.5 * fbm(x * 0.4, z * 0.4, 3) * wall
}

type P = Part[]
const WHITE = ['#e6e2d8', '#ddd5c6', '#e8e6e0', '#d6cdbc', '#e2d0b8', '#e4e0d6', '#d9c3a8', '#cfd2d2'], BLUE = '#255490', SHADE = '#22384f', STONE = '#8a7466'
/** A part that sits on a house: turned with it around its middle. */
const on = (p: P, at: V3, turn: number) => (g: BufferGeometry, c: string, u: number, y: number, v: number, t: V3 = [0, 0, 0], size?: V3) =>
  p.push({ g, c, at: [at[0] + Math.cos(turn) * u + Math.sin(turn) * v, at[1] + y, at[2] - Math.sin(turn) * u + Math.cos(turn) * v], turn: [t[0], t[1] + turn, t[2]], size })
const dome = (R: number) => new SphereGeometry(R, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2)

/** A box with worn, rounded edges, as thick whitewash makes them. */
function soft(w: number, hh: number, d: number, k = 0.16): BufferGeometry {
  const g = new BoxGeometry(w, hh, d, 4, 4, 4), p = g.attributes.position, n = g.attributes.normal, half = [w / 2, hh / 2, d / 2], R = Math.min(k, w * 0.3, hh * 0.3, d * 0.3)
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)].map((x, a) => { const j = Math.round(x / half[a] * 2); return j === 0 ? 0 : Math.sign(j) * (Math.abs(j) === 2 ? half[a] : half[a] - R) })
    const c = v.map((x, a) => Math.max(-half[a] + R, Math.min(half[a] - R, x))), e = v.map((x, a) => x - c[a]), len = Math.hypot(...e) || 1
    p.setXYZ(i, c[0] + e[0] / len * R, c[1] + e[1] / len * R, c[2] + e[2] / len * R); if (len > 1e-6) n.setXYZ(i, e[0] / len, e[1] / len, e[2] / len)
  }
  return g
}

/** One house on the slope: a footing down into the rock, walls, a flat or vaulted roof, doors and windows towards the sea. */
function house(p: P, x: number, z: number, w: number, d: number, tall: number, turn: number, r: () => number) {
  const c = Math.cos(turn), s = Math.sin(turn), hs = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([i, j]) => h(x + c * i * w / 2 + s * j * d / 2, z - s * i * w / 2 + c * j * d / 2))
  const lo = Math.min(...hs), floor = Math.max(...hs) - 0.3, add = on(p, [x, floor, z], turn), white = WHITE[(r() * WHITE.length) | 0]
  const foot = floor - lo + 1.5
  add(soft(w + 0.14, foot, d + 0.14), r() < 0.2 ? STONE : white, 0, -foot / 2 + 0.05, 0)
  add(soft(w, tall + 0.2, d, 0.24), white, 0, tall / 2 - 0.05, 0)
  const k = r()
  if (k < 0.2) add(new CylinderGeometry(d / 2 - 0.08, d / 2 - 0.08, w - 0.2, 20, 1, false, 0, Math.PI), white, 0, tall, 0, [0, 0, Math.PI / 2], [0.4 + r() * 0.3, 1, 1])
  else {
    for (const e of [-1, 1]) { add(soft(w, 0.3 + r() * 0.25, 0.26, 0.11), white, 0, tall + 0.16, e * (d / 2 - 0.14)); add(soft(0.26, 0.28 + r() * 0.2, d, 0.11), white, e * (w / 2 - 0.14), tall + 0.15, 0) }
    add(box(w - 0.5, 0.06, d - 0.5), r() < 0.5 ? '#b9a48c' : '#a4795e', 0, tall + 0.08, 0)
  }
  // a small room on the roof, a chimney, or a wing to one side
  const kind = r()
  if (kind < 0.22 && w > 4) { const ww = w * (0.4 + r() * 0.2), u = (r() - 0.5) * (w - ww); add(soft(ww, 2.3, d * 0.6, 0.22), white, u, tall + 1.15, -d * 0.18); add(box(0.75, 1, 0.1), SHADE, u, tall + 1.25, d * 0.12 + 0.01) }
  else if (kind < 0.5) { const u = (r() - 0.5) * w * 0.7; add(soft(0.45, 0.7 + r() * 0.5, 0.45, 0.1), white, u, tall + 0.6, -d * 0.25); add(soft(0.62, 0.14, 0.62, 0.05), white, u, tall + 1.2, -d * 0.25) }
  if (r() < 0.35) { const ww = 1.8 + r() * 1.4, hh = 2.2 + r() * 0.6, e = r() < 0.5 ? -1 : 1, deep = hh + floor - lo; add(soft(ww, deep, d * 0.7, 0.2), WHITE[(r() * WHITE.length) | 0], e * (w / 2 + ww / 2 - 0.25), hh - deep / 2, d * 0.12); add(box(0.6, 0.75, 0.1), SHADE, e * (w / 2 + ww / 2 - 0.25), 1.35, d * 0.47 + 0.01) }
  // door and windows on the two faces we can see: front (+v) and left (-u)
  const paintC = r() < 0.55 ? '#2c5f95' : r() < 0.4 ? '#4c7f86' : r() < 0.6 ? '#76463a' : '#6d6257'
  const du = (r() - 0.5) * Math.max(0, w - 1.9), arched = r() < 0.4
  add(soft(1.3, 2.3, 0.14, 0.05), '#cbc2b2', du, 1.15, d / 2); add(box(0.92, 2.08, 0.1), paintC, du, 1.04, d / 2 + 0.05)
  if (arched) { add(new CylinderGeometry(0.65, 0.65, 0.14, 16, 1, false, Math.PI / 2, Math.PI), '#cbc2b2', du, 2.3, d / 2, [-Math.PI / 2, 0, 0]); add(new CylinderGeometry(0.46, 0.46, 0.1, 16, 1, false, Math.PI / 2, Math.PI), paintC, du, 2.1, d / 2 + 0.05, [-Math.PI / 2, 0, 0]) }
  if (r() < 0.25) add(soft(1.7, 0.12, 0.8, 0.05), white, du, 2.95, d / 2 + 0.35)
  for (let y = 1.5; y < tall - 0.6; y += 2.6 + r() * 0.3) {
    const n = Math.max(1, Math.round(w / 2.4 + r() - 0.7))
    for (let i = 0; i < n; i++) {
      const u = -w / 2 + (i + 0.5) * w / n + (r() - 0.5) * 0.5; if ((Math.abs(u - du) < 1.2 && y < 3) || r() < 0.18) continue
      const ww = 0.45 + r() * 0.4, hh = 0.6 + r() * 0.55
      add(box(ww + 0.18, hh + 0.18, 0.06), '#cfc7b8', u, y, d / 2 + 0.005); add(box(ww, hh, 0.08), SHADE, u, y, d / 2 + 0.015); add(box(0.05, hh, 0.11), '#d8d2c6', u, y, d / 2 + 0.02); add(soft(ww + 0.3, 0.1, 0.24, 0.04), white, u, y - hh / 2 - 0.1, d / 2 + 0.07)
      if (r() < 0.45) for (const e of [-1, 1]) add(box(ww * 0.55, hh + 0.04, 0.07), paintC, u + e * (ww * 0.8 + 0.04), y, d / 2 + 0.05)
    }
    for (const v of [-d / 4, d / 4]) if (r() < 0.6) { add(box(0.07, 0.95, 0.72), '#cfc7b8', -w / 2, y, v); add(box(0.1, 0.78, 0.55), SHADE, -w / 2 - 0.01, y, v); add(soft(0.24, 0.1, 0.86, 0.04), white, -w / 2 - 0.07, y - 0.5, v) }
  }
  // an outside stair up to the roof
  if (r() < 0.16 && tall < 4) { const n = 11; for (let i = 0; i < n; i++) { const top = (i + 1) * tall / n, deep = top + floor - lo; add(box(0.34, deep, 1), white, w / 2 - 0.2 - (n - i) * 0.3, top - deep / 2, d / 2 + 0.5) } }
  return floor + tall
}

/** Old whitewash: patches, rain streaks, lumpy plaster. */
const lime = (l: Land) => l.mat({
  colors: true, side: DoubleSide,
  frag: `float u=vW.x+vW.z*.83, a=fb(vec2(u*.55,vW.y*.55)), st=fb(vec2(u*2.6,vW.y*.3)), g=fb(vec2(u*3.5,vW.y*4.));
c=vC*(.9+.18*a); c=mix(c,c*vec3(.82,.74,.62),smoothstep(.55,.8,st)*.75); c=mix(c,c*vec3(.72,.7,.68),smoothstep(.62,.82,a*.55+g*.45)*.6); c*=.94+.12*g;
n=bend(n,vec2(u,vW.y)*1.7,.55); c=lit(c,n,vW,0.,.18);`,
})

/** A church: nave, a drum with windows, the blue dome, and a wall with bells. */
function church(p: P, x: number, z: number, size: number, turn: number) {
  const floor = Math.max(h(x, z), h(x - 3, z + 3), h(x + 3, z + 3)), add = on(p, [x, floor, z], turn), W = '#ece9e2'
  const g = (w: number, hh: number, d: number) => box(w * size, hh * size, d * size), a = (q: BufferGeometry, c: string, u: number, y: number, v: number, t?: V3) => add(q, c, u * size, y * size, v * size, t)
  a(g(7.4, 12, 7.4), W, 0, -6, 0); a(g(7, 5, 7), W, 0, 2.5, 0); a(g(7.5, 0.3, 7.5), W, 0, 5.05, 0)
  a(rod(2.9 * size, 2.9 * size, 2.2 * size, 16), W, 0, 6.3, 0); a(rod(3.1 * size, 3.1 * size, 0.25 * size, 24), W, 0, 7.45, 0)
  a(dome(2.85 * size), BLUE, 0, 7.5, 0); a(rod(0.45 * size, 0.55 * size, 0.6 * size), W, 0, 10.55, 0); a(dome(0.45 * size), BLUE, 0, 10.85, 0); a(g(0.1, 1.1, 0.1), '#e8e4da', 0, 11.7, 0); a(g(0.6, 0.1, 0.1), '#e8e4da', 0, 11.85, 0)
  for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4; a(g(0.55, 1.2, 0.1), SHADE, Math.sin(t) * 2.89, 6.3, Math.cos(t) * 2.89, [0, t, 0]) }
  a(g(1.4, 2.6, 0.12), BLUE, 0, 1.3, 3.52); a(rod(0.7 * size, 0.7 * size, 0.12, 20), BLUE, 0, 2.6, 3.52, [Math.PI / 2, 0, 0])
  // bell wall beside it
  a(g(4.4, 14, 1), W, -5.6, -1, 2.5)
  for (const u of [-1.9, 0, 1.9]) a(g(0.6, 2.4, 1), W, -5.6 + u, 7.2, 2.5)
  a(g(4.4, 0.5, 1), W, -5.6, 8.6, 2.5); a(g(2.5, 2, 1), W, -5.6, 9.8, 2.5); a(rod(1.25 * size, 1.25 * size, size, 16), W, -5.6, 10.8, 2.5, [Math.PI / 2, 0, 0])
  for (const u of [-0.95, 0.95]) a(rod(0.18 * size, 0.42 * size, 0.7 * size), '#6b5330', -5.6 + u, 7.2, 2.5)
}

function village(l: Land) {
  const r = rand(12), p: P = [], spots: V3[] = []
  const churches: [number, number, number, number][] = [[34, -103, 0.95, -0.25], [58, -124, 0.8, -0.1], [23, -128, 0.62, -0.5]]
  for (const [x, z, s, t] of churches) church(p, x, z, s, t)
  const mill: V3 = [17, h(17, -119), -119]
  for (let z = -163; z < -82; z += 5.4) for (let x = 8; x < 128; x += 5.6) {
    const px = x + (r() - 0.5) * 3.8, pz = z + (r() - 0.5) * 3.4, k = rr(px, pz)
    if (k > 0.77 || churches.some(c => Math.hypot(px - c[0] + 3, pz - c[1]) < 9 * c[2] + 1) || Math.hypot(px - mill[0], pz - mill[2]) < 7.5 || r() < 0.08) continue
    const big = r(), w = big < 0.25 ? 2.6 + r() * 1.2 : big > 0.85 ? 6.6 + r() * 2 : 3.6 + r() * 2.2, up = r(), top = house(p, px, pz, w, 3.2 + r() * 2.4, up < 0.12 ? 7 + r() : up < 0.4 ? 5 + r() * 0.9 : 2.5 + r() * 1.3, -0.3 + (r() - 0.5) * 0.85, r)
    if (r() < 0.1) spots.push([px - w / 2, top - 1, pz + 2.4])
  }
  l.add(solid(p), lime(l), undefined, { cast: true })
  return { spots, mill }
}

/** The stair from the quay up the cliff face: every step is set where the rock has that height. */
function stair(l: Land) {
  const p: P = [], N = 130, top = 17.5
  const foot = (a: number, y: number) => { let lo = 0.6, hi = 1.3; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2, x = CX + Math.cos(a) * RX * m, z = CZ + Math.sin(a) * RZ * m; if (h(x, z) > y) lo = m; else hi = m } return new Vector3(CX + Math.cos(a) * RX * (lo + 0.012), y, CZ + Math.sin(a) * RZ * (lo + 0.012)) }
  const way: Vector3[] = []
  for (let i = 0; i <= N; i++) { const v = i / N, leg = v * 3, f = leg % 1, k = Math.floor(Math.min(2.999, leg)), along = k % 2 ? 1 - f : f; way.push(foot(2.62 - (v >= 1 ? 1 : along) * 0.42, 0.7 + v * top)) }
  for (let i = 0; i < N; i++) {
    const a = way[i], b = way[i + 1], d = b.clone().sub(a), t = Math.atan2(d.x, d.z), len = Math.hypot(d.x, d.z) + 0.35
    p.push({ g: box(1.9, 1.5, len), c: '#b09475', at: [(a.x + b.x) / 2, b.y - 0.75, (a.z + b.z) / 2], turn: [0, t, 0] })
    const nx = Math.cos(t), nz = -Math.sin(t), out = (nx * (a.x - CX) + nz * (a.z - CZ)) > 0 ? 1 : -1
    p.push({ g: box(0.3, 0.3, len * 0.7), c: '#c9b9a0', at: [(a.x + b.x) / 2 + nx * out * 1.05, b.y + 0.1, (a.z + b.z) / 2 + nz * out * 1.05], turn: [0, t, 0] })
  }
  for (let i = 0; i < N; i++) { const a = way[i], b = way[i + 1], d = b.clone().sub(a); p.push({ g: box(1.7, 0.09, Math.hypot(d.x, d.z) * 0.62), c: '#d8cbb4', at: [a.x + d.x * 0.3, b.y + 0.04, a.z + d.z * 0.3], turn: [0, Math.atan2(d.x, d.z), 0] }) }
  const q = way[0]
  p.push({ g: box(17, 3, 4.5), c: '#a99683', at: [q.x - 5, -0.5, q.z + 1], turn: [0, 0.25, 0] }, { g: box(3, 2.6, 2.6), c: '#e9e5dc', at: [q.x + 0.5, 2.2, q.z - 0.3], turn: [0, 0.25, 0] }, { g: box(0.9, 1.9, 0.1), c: BLUE, at: [q.x + 0.8, 1.95, q.z + 1.03], turn: [0, 0.25, 0] })
  l.add(solid(p), paint(l, { wear: 0.25, scale: 1.4, rim: 0.3 }), undefined, { cast: true })
  return q
}

/** Small fishing boats that rock gently at their moorings. */
function boats(l: Land, q: Vector3) {
  const hull = new SphereGeometry(1, 20, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
  const m = paint(l, { wear: 0.2, scale: 3, rim: 0.5 })
  const list: [number, number, number, string][] = [[q.x - 10, q.z + 6, 0.3, '#1d5fa6'], [q.x - 3, q.z + 8, -0.5, '#b23a2c'], [q.x - 19, q.z + 17, 1.2, '#e8e2d4'], [q.x - 34, q.z + 40, 0.2, '#1f7a78']]
  list.forEach(([x, z, t, c], i) => {
    const b = l.add(solid([{ g: hull.clone(), c, size: [2.6, 0.9, 1] }, { g: box(4.9, 0.1, 1.7), c: '#e9e3d5', at: [0, 0.02, 0] }, { g: box(1.4, 0.6, 1.1), c: '#d9d0bd', at: [0.7, 0.35, 0] }, { g: rod(0.05, 0.07, 3.2), c: '#5a4636', at: [-0.5, 1.6, 0] }]), m, [x, 0.45, z])
    l.each(tt => { b.rotation.set(Math.sin(tt * 0.9 + i * 2) * 0.05, t, Math.sin(tt * 0.7 + i) * 0.03); b.position.y = 0.45 + Math.sin(tt * 1.1 + i * 1.7) * 0.07; b.updateMatrix() })
  })
}

/** The windmill on the ridge; its cloth sails turn slowly in the wind. */
function windmill(l: Land, at: V3) {
  const [x, y, z] = at, m = paint(l, { wear: 0.2, scale: 2, rim: 0.4 })
  l.add(solid([{ g: rod(3, 3.3, 12, 24), c: '#ece8df', at: [0, 4, 0] }, { g: new CylinderGeometry(0.15, 3.35, 2.8, 24), c: '#8a6b45', at: [0, 11.4, 0] }, { g: box(1, 1.9, 0.2), c: BLUE, at: [-0.9, 2.2, 3.08], turn: [0, -0.28, 0] }, { g: box(0.7, 0.8, 0.2), c: SHADE, at: [-0.8, 7, 2.95], turn: [0, -0.28, 0] }]), m, at, { cast: true })
  const p: P = [{ g: rod(0.3, 0.3, 1.6), c: '#5a4230', turn: [Math.PI / 2, 0, 0], at: [0, 0, -0.5] }]
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5, c = Math.cos(a), s = Math.sin(a)
    p.push({ g: box(0.11, 6.6, 0.11), c: '#5a4230', at: [-s * 3.3, c * 3.3, 0], turn: [0, 0, a] })
    const g = new BufferGeometry().setFromPoints([new Vector3(0, 6.4, 0), new Vector3(0, 2.2, 0), new Vector3(1.55, 5.6, 0.1)]); g.computeVertexNormals(); g.setAttribute('uv', new BufferAttribute(new Float32Array(6), 2))
    g.rotateZ(a); p.push({ g, c: '#efe6d2' })
  }
  const s = l.add(solid(p), m, [x - 1.05, y + 9.4, z + 3.75])
  l.each(t => { s.rotation.set(0, -0.28, t * 0.32); s.updateMatrix() })
}

/** A cloud of bougainvillea around a few points. */
function flowers(l: Land, at: V3, spread: V3, n: number, big: number, seed: number) {
  const r = rand(seed), tips = []
  for (let i = 0; i < n; i++) { const v = new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(Math.cbrt(r())); tips.push({ at: v.multiply(new Vector3(...spread)), dir: new Vector3(0, 1, 0) }) }
  crown(l, tips, at, 0, 1, { map: spray('leaf', 7), a: '#f23f8e', b: '#8c0f55', each: 6, big, spread: big * 0.9, thru: 0.7, seed })
}

const scene: Build = {
  look: {
    sun: [-0.72, 0.66, 0.22], sunCol: '#fff0d6', sunPow: 2.15, disc: 0, glow: '#dcecff', glowPow: 0.25,
    top: '#0b4596', mid: '#3c86cf', hor: '#b4d6ea', sky: '#8fbdea', ground: '#b09478', amb: 0.62,
    haze: [0.00042, 0.004, 0, 0.9], clouds: 0.34, cloudCol: '#ffffff', cloudDark: '#9fbcda', cloudScale: 1.1,
    exposure: 0.86, dark: '#153a6a', light: '#fff0da', tint: 0.22, sat: 1.1, contrast: 1.32, bloom: 0.2, rays: 0, vignette: 0.34,
  },
  shot: { from: [-6, 31, 12], to: [17, 18.5, -100], fov: 39, sway: [0.5, 0.15, 0.2] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#052a5c', wave: 1.1, scale: 0.55, glint: 0.5, mirror: 0.7, foam: '#000000' })
    const cliff = l.mat({
      frag: `float a=fb(vec2(vW.x+vW.z,vW.y)*.13), b=fb(vec2(vW.x-vW.z,vW.y*1.6)*.55), band=fb(vec2(vW.x*.015,vW.y*.34+a*1.3));
c=mix(vec3(.19,.075,.045),vec3(.34,.2,.11),smoothstep(.3,.66,band)); c=mix(c,vec3(.07,.05,.05),smoothstep(.55,.72,fb(vec2(vW.z*.02,vW.y*.6+a)))); c=mix(c,vec3(.5,.38,.25),smoothstep(.66,.8,band+b*.2)*.7);
float flat_=smoothstep(.72,.9,n.y+(b-.5)*.3)*step(3.,vW.y); c=mix(c,mix(vec3(.3,.22,.13),vec3(.09,.12,.035),smoothstep(.45,.62,a)),flat_);
c*=.65+.7*b; c*=mix(.45,1.,smoothstep(.1,2.2,vW.y)); n=bend(n,vec2(vW.x+vW.z,vW.y*1.4)*.6,2.2); c=lit(c,n,vW,0.,.35);
c=mix(c,vec3(.75,.8,.82),smoothstep(.9,.25,vW.y+(vn(vW.xz*.7+uT*.35)-.5)*1.4)*.8*step(.35,vn(vW.xz*.35-uT*.12)));`,
    })
    l.add(field(-12, 196, -196, -62, 330, 220, h), cliff, undefined, { cast: true })
    const { spots, mill } = village(l)
    const quay = stair(l)
    boats(l, quay)
    windmill(l, mill)

    // fallen rock along the water, so the cliff does not end in one smooth line
    const fr = rand(77), fallen: Matrix4[] = []
    for (let i = 0; i < 260; i++) { const a = 1.3 + fr() * 2.6; let lo = 0.6, hi = 1.4; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (h(CX + Math.cos(a) * RX * m, CZ + Math.sin(a) * RZ * m) > 0.3) lo = m; else hi = m }
      const m = lo + (fr() - 0.62) * 0.05, x = CX + Math.cos(a) * RX * m, z = CZ + Math.sin(a) * RZ * m, q = 0.25 + fr() ** 3 * 2.4; if (Math.hypot(x - quay.x + 5, z - quay.z - 1) < 11) continue
      fallen.push(place([x, Math.max(-0.2, h(x, z) - q * 0.2), z], fr() * 6, [q, q * (0.6 + fr() * 0.7), q])) }
    l.many(boulder(15, 0.8, 9), cliff, fallen, { cast: true })

    // cypresses and low green between the houses
    const r = rand(31), tree: Matrix4[] = []
    for (let i = 0, tries = 0; i < 90 && tries < 4000; tries++) { const x = 6 + r() * 130, z = -82 - r() * 80; if (rr(x, z) > 0.8) continue; const s = 0.6 + r() * 0.7; tree.push(place([x, h(x, z) + 2.6 * s, z], r() * 6.28, [s, s * 3.4, s])); i++ }
    l.many(boulder(9, 1, 14), l.mat({ frag: 'float a=fb(vec2(vW.x+vW.z,vW.y)*2.6); c=mix(vec3(.008,.028,.012),vec3(.07,.13,.035),a); n=bend(n,vec2(vW.x+vW.z,vW.y)*2.,2.5); c=lit(c,n,vW,.35,.5);' }), tree, { cast: true })
    spots.slice(0, 7).forEach((s, i) => flowers(l, s, [1.6, 2.1, 0.6], 22, 0.85, 40 + i))

    // far islands across the water
    const isle = rock(l, { rock: '#8a7568', dark: '#34343e', grow: '#3c4634', growAt: 0.74, scale: 0.07, bump: 3.2, rim: 0.2 })
    range(l, isle, { x0: -620, x1: -90, z: -760, depth: 150, high: 85, base: -6, seed: 2.7 })
    range(l, isle, { x0: -1500, x1: -350, z: -1600, depth: 260, high: 230, base: -10, seed: 6.1, nx: l.q ? 220 : 120 })
    range(l, isle, { x0: -500, x1: 1700, z: -2500, depth: 380, high: 260, base: -15, seed: 9.3, nx: l.q ? 260 : 140 })

    // our own terrace: the top of a whitewashed wall with pots, bougainvillea climbing over it
    const wall: P = [], W = '#ddd6c9', top = 24.9, yaw = -0.2
    const at = (u: number): [number, number] => [u, -3.6 + (u - 4) * 0.2]
    for (const [u, w, up] of [[2.9, 3.4, 0], [6.6, 4, 0.55], [10.4, 3.6, 1.15]]) { const [x, z] = at(u); wall.push({ g: soft(w, 8, 0.75, 0.2), c: W, at: [x, top + up - 4, z], turn: [0, yaw, 0] }, { g: soft(w + 0.12, 0.17, 0.95, 0.07), c: '#a98d74', at: [x, top + up + 0.08, z], turn: [0, yaw, 0] }) }
    for (const [u, sz, c, up] of [[1.8, 1.25, '#1d5fa6', 0], [2.85, 0.85, '#b0603a', 0], [3.75, 1.05, '#b0603a', 0]] as [number, number, string, number][]) {
      const [x, z] = at(u), y = top + up + 0.16
      wall.push({ g: new CylinderGeometry(0.36 * sz, 0.22 * sz, 0.66 * sz, 24), c, at: [x, y + 0.33 * sz, z] }, { g: rod(0.4 * sz, 0.4 * sz, 0.1 * sz, 24), c, at: [x, y + 0.7 * sz, z] })
      flowers(l, [x, y + 0.95 * sz, z], [0.45 * sz, 0.32 * sz, 0.4 * sz], 26, 0.2 * sz, 50 + u * 3 | 0)
    }
    l.add(solid(wall), lime(l))
    flowers(l, [7.1, top + 1.5, -3], [1.9, 1.3, 0.6], 130, 0.36, 3)
    flowers(l, [8.5, top + 3, -3.2], [1.3, 1.5, 0.7], 80, 0.38, 5)
    flowers(l, [5.7, top + 0.2, -2.55], [1.3, 0.8, 0.25], 45, 0.26, 8)
    grass(l, 2500, { root: '#2a3014', tip: '#8a9048', tall: 0.45, wide: 0.012 }, { near: 60, far: 150, h: (x, z) => h(x, z), ok: (x, z) => rr(x, z) < 0.85 && rr(x, z) > 0.74, seed: 4 })
    l.shadow([40, 10, -115], 80, 4096)
    flakes(l, 50, { kind: 'petal', a: '#f2479a', b: '#c0186e', box: [10, 5, 6], at: [3, 27, -5], size: 0.035, fall: 0.22, drift: 0.55 })
  },
}
export default scene
