// An old town street on a snowy evening: timbered houses with jutting upper floors, lit shop windows, iron lamps, footprints.
import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, SphereGeometry, Vector4 } from 'three'
import { box, fbm, field, noise, rand, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, mist } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

const N_LIGHT = 22
/** Warm light from windows and lamps: where, and how strong. Filled while the street is built. */
type Lights = Vector4[]
/** Flames breathe a little, each on its own. */
const GLOW = `vec3 warm=vec3(0.); for(int i=0;i<${N_LIGHT};i++){ vec3 L=uL[i].xyz-vW; float d2=dot(L,L); float fk=1.+(vn(vec2(uT*3.1,float(i)*7.3))-.5)*.16+(vn(vec2(uT*.7,float(i)*3.1))-.5)*.1; warm+=vec3(1.,.52,.2)*uL[i].w*fk*(max(dot(n,L*inversesqrt(d2)),0.)*.8+.2)/(1.+d2*.55); }`
/** Window panes and chimney tops, noted while the street is built. */
const PANES: { at: V3; lit: boolean }[] = [], FLUES: V3[] = []
/** Glass with lamplight behind, and glass that mirrors the evening. */
const PANE = `vec3 litGlass(vec3 k,vec2 q){ float a=vn(q*vec2(1.3,.9)), b=vn(q*4.+3.); vec3 c=k*(.22+1.2*a*a+.3*b); c*=.7+.55*smoothstep(.15,.95,fract(vW.y*.77)); c*=1.-.6*smoothstep(.55,.68,vn(q*vec2(2.6,.8)+9.)); c*=1.-.35*smoothstep(.45,.8,vn(q*vec2(9.,.35))); c*=mix(vec3(1.),vec3(1.,.82,.62),vn(q*.45+5.)); return c*(1.+(vn(vec2(uT*2.7,floor(vW.z*.6)*7.+floor(vW.y*.4)))-.5)*.12); }
vec3 darkGlass(vec3 k,vec2 q,vec3 n,vec3 warm){ vec3 rf=reflect(normalize(vW-cameraPosition),n); return k*.6+skyBase(normalize(vec3(rf.x,abs(rf.y)+.05,rf.z)))*(.1+.3*smoothstep(.4,.75,fb(q*1.3)))+warm*.02; }
/* one round of 44 s: second 20 has two windows lit and one gone dark */
float lampOn(float a,float b){ float t=mod(uT,44.); return smoothstep(a,a+.5,t)*smoothstep(b+.3,b,t)*(1.-.35*smoothstep(.25,.0,abs(t-a-.55))); }`

type P = Part[]
const DARKWOOD = ['#2e1f16', '#36261a', '#2a1c14'], GLASS = '#18222e', LIT = '#ffb050', SNOW = '#c9d0dc'
/** A three-cornered gable: in the plane x = const, `t` thick. */
function prism(w: number, h: number, t: number): BufferGeometry {
  const a = [-w / 2, 0], b = [w / 2, 0], c = [0, h], P: number[] = []
  const v = (q: number[], x: number) => [x, q[1], q[0]]
  const tri = (...p: number[][]) => P.push(...p.flat())
  tri(v(a, t / 2), v(b, t / 2), v(c, t / 2)); tri(v(a, -t / 2), v(c, -t / 2), v(b, -t / 2))
  for (const [p, q] of [[a, c], [c, b], [b, a]]) { tri(v(p, t / 2), v(q, t / 2), v(q, -t / 2)); tri(v(p, t / 2), v(q, -t / 2), v(p, -t / 2)) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.computeVertexNormals(); return g
}

type House = { side: -1 | 1; z: number; w: number; floors: number; gable: boolean; wall: string; shop: boolean; x?: number }
/** One house: stone ground floor with door and shop, timbered floors that jut out, a steep roof under snow. */
function house(p: P, shelf: P, lights: Lights, h: House, r: () => number) {
  const X = h.x ?? 5, s = h.side, w = h.w, wood = DARKWOOD[(r() * 3) | 0]
  // u runs along the street, y up, v out into the street
  const at = (u: number, y: number, v: number): V3 => [s * (X - v), y, h.z + u]
  const put = (wu: number, hy: number, dv: number, c: string, u: number, y: number, v: number, tilt = 0) => p.push({ g: box(dv, hy, wu), c, at: at(u, y, v), turn: [tilt, 0, 0] })
  const G = 3.0, S = 2.6, J = 0.2
  const eave = G + (h.floors - 1) * S, front = (h.floors - 1) * J
  put(w, G, 6, h.wall, 0, G / 2, -3)
  for (let i = 1; i < h.floors; i++) put(w, S, 6 + i * J, h.wall, 0, G + (i - 0.5) * S, -3 + i * J / 2)
  // stone plinth, coursed
  for (let y = 0.14; y < 0.62; y += 0.24) for (let u = -w / 2; u < w / 2 - 0.1;) { const len = Math.min(0.4 + r() * 0.5, w / 2 - u); put(len - 0.025, 0.22, 0.1, ['#6d6862', '#5d5953', '#777169'][(r() * 3) | 0], u + len / 2, y, 0.02); u += len }
  const win = (u: number, y: number, v: number, lit: boolean, ww = 0.82, wh = 1.1) => {
    if (ww < 1) PANES.push({ at: at(u, y, v + 0.07), lit })
    put(ww + 0.18, wh + 0.18, 0.08, wood, u, y, v + 0.02)
    put(ww, wh, 0.04, lit ? LIT : GLASS, u, y, v + 0.055)
    put(0.05, wh, 0.03, wood, u, y, v + 0.085); for (const k of [-0.17, 0.2]) put(ww, 0.04, 0.03, wood, u, y + wh * k, v + 0.085)
    put(ww + 0.26, 0.07, 0.2, '#5a5048', u, y - wh / 2 - 0.11, v + 0.1)
    put(ww + 0.22, 0.09, 0.12, wood, u, y + wh / 2 + 0.12, v + 0.06)
    if (r() < 0.3) { const c = ['#2f4236', '#4a2a24', '#2c3a4a'][(r() * 3) | 0]; for (const e of [-1, 1]) put(ww * 0.46, wh + 0.04, 0.06, c, u + e * (ww * 0.77), y, v + 0.05) }
    if (lit && lights.length < N_LIGHT && r() < 0.22 && h.z > -30) lights.push(new Vector4(...at(u, y, v + 0.6), 0.8))
  }
  // timber frame on the upper floors
  const n = Math.max(2, Math.round(w / 1.55)), bay = w / n
  for (let i = 1; i < h.floors; i++) {
    const y0 = G + (i - 1) * S, v = i * J, mid = y0 + S / 2
    put(w + 0.04, 0.2, 0.1, wood, 0, y0 + 0.06, v + 0.02); put(w, 0.12, 0.07, wood, 0, y0 + S - 0.07, v + 0.015); put(w, 0.09, 0.06, wood, 0, y0 + 0.72, v + 0.012)
    for (let k = 0; k <= n; k++) put(0.13, S, 0.08, wood, -w / 2 + k * bay + (k === 0 ? 0.07 : k === n ? -0.07 : 0), mid, v + 0.015)
    for (let u = -w / 2 + 0.25; u < w / 2; u += 0.55) put(0.14, 0.14, 0.18, wood, u, y0 - 0.07, v - 0.08)
    for (let k = 0; k < n; k++) {
      const u = -w / 2 + (k + 0.5) * bay
      if (k === 0 || k === n - 1 || r() < 0.2) { const L = Math.hypot(bay, S - 0.72), a = Math.atan2(S - 0.72, bay); put(L - 0.05, 0.1, 0.05, wood, u, y0 + 0.72 + (S - 0.72) / 2, v + 0.01, k < n / 2 ? -a : a) }
      else { win(u, y0 + 1.55, v, r() < 0.42, Math.min(0.85, bay - 0.4)); const L = Math.hypot(bay * 0.9, 0.6), a = Math.atan2(0.6, bay * 0.9); for (const e of [-a, a]) put(L, 0.07, 0.04, wood, u, y0 + 0.39, v + 0.01, e) }
    }
  }
  // the ground floor: a door a person fits through, and a shop or two windows
  const du = (r() < 0.5 ? -1 : 1) * (w / 2 - 0.95)
  put(1.34, 2.38, 0.1, '#514a42', du, 1.19, 0.03); put(1.04, 2.16, 0.08, ['#3a2417', '#1f3029', '#3b1d19'][(r() * 3) | 0], du, 1.12, 0.07)
  for (let k = -0.34; k <= 0.35; k += 0.23) put(0.015, 2.1, 0.02, '#150f0a', du + k, 1.1, 0.115)
  put(0.07, 0.12, 0.08, '#9a7a40', du + 0.34, 1.08, 0.14); put(1.5, 0.1, 0.45, '#6f6a63', du, 0.05, 0.25)
  put(1.12, 0.36, 0.07, wood, du, 2.45, 0.03); put(0.98, 0.25, 0.03, '#c07830', du, 2.45, 0.07); for (const k of [-0.25, 0, 0.25]) put(0.035, 0.27, 0.03, wood, du + k, 2.45, 0.09); put(1.6, 0.14, 0.34, wood, du, 2.74, 0.17)
  const su = du > 0 ? du - 1.0 - Math.min(2.6, w - 2.6) / 2 : du + 1.0 + Math.min(2.6, w - 2.6) / 2, sw = Math.min(2.6, w - 2.6)
  if (h.shop && sw > 1.4) {
    put(sw + 0.24, 1.86, 0.1, wood, su, 1.6, 0.03); put(sw, 1.62, 0.03, LIT, su, 1.6, 0.075)
    for (const y of [1.02, 1.5]) put(sw, 0.035, 0.03, '#4a3016', su, y, 0.095)
    for (let u = -sw / 2 + 0.15; u < sw / 2 - 0.1; u += 0.17 + r() * 0.14) for (const y of [0.83, 1.04, 1.52]) if (r() < 0.62) {
      const bh = 0.1 + r() * 0.24, c = ['#3a1c10', '#1e2a1e', '#4a3418', '#241a22', '#5a2618'][(r() * 5) | 0]
      const k = r()
      if (k < 0.35) shelf.push({ g: new CylinderGeometry(0.02 + r() * 0.04, 0.04 + r() * 0.05, bh, 8), c, at: at(su + u, y + bh / 2, 0.11) }); else if (k < 0.65) shelf.push({ g: new SphereGeometry(0.04 + r() * 0.06, 8, 6), c, at: at(su + u, y + 0.07, 0.11) }); else shelf.push({ g: box(0.03, bh, 0.09 + r() * 0.08), c, at: at(su + u, y + bh / 2, 0.1) })
    }
    for (let u = -sw / 2; u <= sw / 2 + 0.01; u += sw / Math.round(sw / 0.62)) put(0.05, 1.66, 0.05, wood, su + u, 1.6, 0.12)
    for (const y of [0.79, 2.03, 2.4]) put(sw + 0.1, 0.06, 0.06, wood, su, y, 0.12)
    put(sw + 0.4, 0.1, 0.34, '#665c50', su, 0.7, 0.14)
    put(sw + 0.5, 0.06, 0.75, '#3a2a20', su, 2.66, 0.34)
    if (lights.length < N_LIGHT) lights.push(new Vector4(...at(su, 1.55, 0.75), 2.3))
    // an iron arm with a hanging wreath
    put(0.04, 0.04, 0.85, '#111114', su + sw / 2 + 0.25, 3.25, 0.42); put(0.03, 0.34, 0.03, '#111114', su + sw / 2 + 0.25, 3.08, 0.72)
    for (let k = 0; k < 14; k++) p.push({ g: new SphereGeometry(0.075, 6, 5), c: k % 5 ? '#1c3020' : '#6a1c14', at: at(su + sw / 2 + 0.25, 2.72 + Math.sin(k / 14 * 6.283) * 0.2, 0.72 + Math.cos(k / 14 * 6.283) * 0.2) })
  } else if (sw > 1.2) for (const e of [-0.28, 0.28]) win(su + sw * e, 1.6, 0, r() < 0.4, 0.7, 1.0)
  // the roof
  const roofC = ['#3a2a26', '#2f2b30', '#43281f'][(r() * 3) | 0]
  if (h.gable) {
    const rise = w * (0.55 + r() * 0.25), a = Math.atan2(rise, w / 2), L = Math.hypot(w / 2, rise) + 0.3
    p.push({ g: prism(w, rise, 6 + front), c: h.wall, at: at(0, eave, -3 + front / 2) })
    for (const e of [-1, 1]) {
      const mu = e * (w / 4 + Math.cos(a) * 0.12), my = eave + rise / 2 - Math.sin(a) * 0.12
      put(L, 0.14, 6.7 + front, roofC, mu, my + 0.09, -3 + front / 2, e * a)
      put(L - 0.06, 0.13, 6.62 + front, SNOW, mu + e * Math.sin(a) * 0.12, my + 0.09 + Math.cos(a) * 0.12, -3 + front / 2, e * a)
      put(L, 0.17, 0.1, wood, mu - e * Math.sin(a) * 0.09, my - Math.cos(a) * 0.09 + 0.05, front + 0.3, e * a)
    }
    put(w, 0.14, 0.1, wood, 0, eave + 0.03, front + 0.03); put(0.13, rise * 0.95, 0.07, wood, 0, eave + rise * 0.47, front + 0.02)
    put(w * 0.55, 0.11, 0.07, wood, 0, eave + rise * 0.45, front + 0.02)
    for (const e of [-1, 1]) win(e * w * 0.15, eave + rise * 0.21, front, r() < 0.3, 0.55, 0.7)
  } else {
    const rise = 2.6 + r() * 1.2, run = 3 + front / 2, a = Math.atan2(rise, run), L = Math.hypot(run, rise) + 0.35, cx = X + 3 - front / 2
    for (const e of [-1, 1]) {
      const slab = (t: number, c: string, lift: number) => p.push({ g: box(L, t, w + 0.16), c, at: [s * (cx + e * run / 2), eave + rise / 2 + lift, h.z], turn: [0, 0, -e * s * a] })
      slab(0.14, roofC, 0.02); slab(0.13, SNOW, 0.19)
    }
    for (const e of [-1, 1]) p.push({ g: prism(run * 2, rise, 0.12), c: h.wall, at: [s * cx, eave, h.z + e * (w / 2 - 0.08)], turn: [0, Math.PI / 2, 0] })
    put(w, 0.16, 0.12, wood, 0, eave + 0.02, front + 0.06)
    // a dormer
    const dv = front - 0.9, dy = eave + 0.95
    put(1.1, 1.1, 1.0, h.wall, 0, dy, dv - 0.4); win(0, dy, dv + 0.1, r() < 0.5, 0.6, 0.7); put(1.4, 0.13, 1.3, SNOW, 0, dy + 0.66, dv - 0.35)
    // icicles under the eave
    for (let u = -w / 2 + 0.1; u < w / 2; u += 0.09 + r() * 0.22) { const l_ = 0.05 + r() * r() * 0.34; p.push({ g: new ConeGeometry(0.018, l_, 5), c: '#9fb4cc', at: at(u, eave - 0.14 - l_ / 2, front + 0.3), turn: [Math.PI, 0, 0] }) }
  }
  const cu = (r() - 0.5) * (w - 1.2), top = eave + 3.4
  put(0.55, 1.8, 0.55, '#5a3a30', cu, top - 0.1, -2); put(0.7, 0.14, 0.7, SNOW, cu, top + 0.86, -2)
  FLUES.push(at(cu, top + 0.95, -2))
}

/** A cast-iron lamp with a glazed head. */
function lamp(p: P, lights: Lights, x: number, z: number) {
  const I = '#14161a'
  const a = (g: BufferGeometry, c: string, y: number, turn: V3 = [0, 0, 0]) => p.push({ g, c, at: [x, y, z], turn })
  a(rod(0.11, 0.17, 0.5, 10), I, 0.25); a(rod(0.045, 0.07, 2.7, 10), I, 1.8); a(rod(0.1, 0.06, 0.12, 8), I, 3.18)
  a(rod(0.2, 0.13, 0.4, 6), '#ffc070', 3.44)
  for (let k = 0; k < 6; k++) { const t = k * Math.PI / 3; p.push({ g: box(0.022, 0.43, 0.022), c: I, at: [x + Math.sin(t) * 0.17, 3.44, z + Math.cos(t) * 0.17], turn: [Math.cos(t) * 0.17, 0, -Math.sin(t) * 0.17] }) }
  a(rod(0.05, 0.3, 0.2, 6), I, 3.74); a(new SphereGeometry(0.19, 10, 5, 0, 6.3, 0, 1.3), SNOW, 3.7); a(rod(0.015, 0.03, 0.14, 6), I, 3.96)
  if (lights.length < N_LIGHT) lights.push(new Vector4(x, 3.42, z, 3.2))
}

const SMIN = `float smin(float a,float b){ float h=clamp(.5+.5*(b-a)/.018,0.,1.); return mix(b,a,h)-.018*h*(1.-h); }\n`
function town(l: Land) {
  const r = rand(17), p: P = [], shelf: P = [], lights: Lights = []
  PANES.length = 0; FLUES.length = 0
  const WALLS = ['#b7a488', '#a88a5c', '#8c5a48', '#7f8a78', '#b9b0a0', '#94705a', '#6f7e8c', '#a9946c']
  lamp(p, lights, 3.7, -3.5); lamp(p, lights, -3.8, -12); lamp(p, lights, 3.9, -23); lamp(p, lights, -3.6, -34); lamp(p, lights, 3.6, -46)
  for (const side of [1, -1] as (1 | -1)[]) {
    let z = side > 0 ? 5 : 7, i = 0
    while (z > -52) {
      const w = 4.4 + r() * 2.6
      house(p, shelf, lights, { side, z: z - w / 2, w, floors: r() < 0.55 ? 3 : 2, gable: (i + (side > 0 ? 0 : 1)) % 3 !== 1, wall: WALLS[(i * 3 + (side > 0 ? 0 : 5)) % WALLS.length], shop: side > 0 ? i % 3 !== 2 : i % 3 === 1, x: 5 + (r() - 0.5) * 0.5 + smooth(-18, -52, z) * side * -0.6 + smooth(-20, -52, z) * 2.4 * side * (side > 0 ? 0.2 : 0) }, r)
      z -= w + 0.04; i++
    }
  }
  // a bench, two barrels and a sledge against the walls
  for (const [x, z] of [[4.45, -0.6], [4.5, -1.45], [-4.4, -17]] as [number, number][]) { p.push({ g: rod(0.34, 0.34, 0.95, 14), c: '#4a3220', at: [x, 0.48, z] }); for (const y of [0.2, 0.75]) p.push({ g: rod(0.355, 0.355, 0.06, 14), c: '#1a1a1e', at: [x, y, z] }) }
  p.push({ g: box(0.45, 0.07, 1.7), c: '#4d3624', at: [-4.35, 0.48, -5.5] }, { g: box(0.08, 0.5, 1.7), c: '#4d3624', at: [-4.56, 0.85, -5.5] })
  for (const e of [-0.7, 0.7]) p.push({ g: box(0.42, 0.45, 0.08), c: '#17171a', at: [-4.35, 0.23, -5.5 + e] })

  // the far end of the street: a square, houses across it and the church tower
  const F = -64
  for (let x = -24, i = 0; x < 30; i++) {
    const w = 5 + r() * 3, hh = 6 + r() * 3.5
    p.push({ g: box(w, hh, 6), c: WALLS[(i * 5 + 2) % WALLS.length], at: [x + w / 2, hh / 2, F - 6 - r() * 2] })
    const rise = w * 0.6, a = Math.atan2(rise, w / 2)
    p.push({ g: prism(w, rise, 6), c: WALLS[(i * 5 + 2) % WALLS.length], at: [x + w / 2, hh, F - 6], turn: [0, Math.PI / 2, 0] })
    for (const e of [-1, 1]) p.push({ g: box(Math.hypot(w / 2, rise) + 0.25, 0.3, 6.6), c: SNOW, at: [x + w / 2 + e * w / 4, hh + rise / 2 + 0.12, F - 6], turn: [0, 0, -e * a] })
    for (let y = 1.4; y < hh - 0.5; y += 2.6) for (let u = 0.9; u < w - 0.6; u += 1.5) p.push({ g: box(0.7, 1.0, 0.1), c: r() < 0.33 ? LIT : GLASS, at: [x + u, y, F - 3 + (r() < 0.5 ? 0 : 0.01)] })
    x += w + 0.1
  }
  const tx = 2.6, tz = -76
  p.push({ g: box(6, 24, 6), c: '#7d7268', at: [tx, 12, tz] }, { g: box(6.5, 0.5, 6.5), c: '#8a8076', at: [tx, 24.2, tz] })
  for (let y = 5; y < 24; y += 6) p.push({ g: box(6.2, 0.22, 6.2), c: '#8a8076', at: [tx, y, tz] })
  p.push({ g: new ConeGeometry(4.3, 12, 4), c: '#2e3a3c', at: [tx, 30.4, tz], turn: [0, Math.PI / 4, 0] }, { g: rod(0.06, 0.06, 2, 6), c: '#9a7a40', at: [tx, 37.2, tz] })
  p.push({ g: rod(1.25, 1.25, 0.12, 24), c: '#ffd080', at: [tx, 21, tz + 3.05], turn: [Math.PI / 2, 0, 0] }, { g: box(0.09, 0.9, 0.05), c: '#15120f', at: [tx, 21.4, tz + 3.14] }, { g: box(0.65, 0.09, 0.05), c: '#15120f', at: [tx + 0.28, 21, tz + 3.14] })
  for (const y of [9, 15]) for (const u of [-1.1, 1.1]) p.push({ g: box(0.8, 2, 0.1), c: y === 9 ? LIT : '#14181f', at: [tx + u, y, tz + 3.02] }, { g: rod(0.4, 0.4, 0.1, 14), c: y === 9 ? LIT : '#14181f', at: [tx + u, y + 1, tz + 3.02], turn: [Math.PI / 2, 0, 0] })

  // what stands in the windows is indoors: no snow on it, only the lamplight behind
  l.add(solid(shelf), l.mat({ colors: true, frag: 'c=vC*(.35+.9*max(n.y,0.)+.25*vn(vec2(vW.z,vW.y)*30.))+vec3(.02,.01,.004);' }))
  while (lights.length < N_LIGHT) lights.push(new Vector4(0, -50, 0, 0))
  const uL = { value: lights }
  // three upper windows of the near houses change now and then: two are lit, one is put out
  const near = PANES.filter(w => w.at[1] > 4 && w.at[1] < 7.6 && w.at[2] < -3 && w.at[2] > -24).sort((a, b) => b.at[2] - a.at[2])
  const dark = near.filter(w => !w.lit), lit = near.filter(w => w.lit)
  const chosen = [dark.find(w => w.at[0] < 0), dark.find(w => w.at[0] > 0), lit.find(w => w.at[0] < 0) ?? lit[0]]
  const uW = { value: chosen.map(w => new Vector4(...(w?.at ?? [0, -50, 0]), 0)) }
  l.add(solid(p), l.mat({
    colors: true, side: DoubleSide, uniforms: { uL, uW }, decl: `uniform vec4 uL[${N_LIGHT}]; uniform vec4 uW[3];\n${PANE}`,
    frag: `vec2 q=vec2(vW.x+vW.z,vW.y); ${GLOW}
float on=-1.; for(int i=0;i<3;i++){ vec3 d=abs(vW-uW[i].xyz); if(d.x<.06&&d.y<.56&&d.z<.43&&((vC.r>.9&&vC.b<.5)||(vC.b>.008&&vC.b>vC.r*2.))) on=i==0?lampOn(8.,33.):i==1?lampOn(17.,39.):1.-lampOn(13.,30.); }
if(on>=0.){ c=mix(darkGlass(vec3(.009,.016,.027),q,n,warm),litGlass(vec3(1.,.434,.08),q),on); }
else if(vC.r>.9&&vC.b<.5){ c=litGlass(vC,q); }
else if(vC.b>.008&&vC.b>vC.r*2.){ c=darkGlass(vC,q,n,warm); }
else {
  float a=fb(q*1.7), gr=vn(q*23.), st=fb(vec2(q.x*5.,q.y*.6));
  vec3 base=vC*(.68+.4*a+.24*gr); base*=1.-.38*smoothstep(.45,.75,st); base*=1.-.3*smoothstep(.6,.66,fb(q*.8+11.))+.1*smoothstep(.55,.7,vn(q*6.)); base=mix(base,base*.55,smoothstep(1.2,.1,vW.y+(a-.5)));
  vec3 nn=normalize(n+vec3(vn(q*9.)-.5,vn(q*9.+4.)-.5,vn(q*9.+8.)-.5)*.3);
  float sn=smoothstep(.38,.72,n.y+(fb(vW.xz*4.)-.5)*.5); sn=max(sn,step(.55,vC.b)*step(vC.r,vC.b*.9)*.6);
  base=mix(base,vec3(.58,.64,.75)*(.74+.36*fb(vW.xz*3.+vW.y*2.)+.14*vn(vW.xz*19.+vW.y*13.)),sn);
  c=lit(base,nn,vW,0.,.25)+base*warm*1.5;
}`,
  }), undefined, { cast: true })
  return uL
}

/** Thin wood smoke from the chimneys, leaning with the light wind. */
function smoke(l: Land) {
  const at: Matrix4[] = [], r = rand(5)
  for (const f of [...FLUES.filter(f => f[2] < -5 && f[2] > -50), [-6.5, 10, -68] as V3, [9.5, 10.5, -68] as V3]) { const o = r(); for (let i = 0; i < 9; i++) at.push(new Matrix4().makeTranslation(...f).multiply(new Matrix4().makeScale((i + o) / 9, 1, 1))) }
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, side: DoubleSide, noAir: true,
    place: `float ph=fract(uT/13.+length(m[0].xyz)), k=fract(sd*7.+floor(uT/13.+length(m[0].xyz))*.37);
vec3 c0=m[3].xyz+vec3(ph*ph*4.2+ph*.8+sin(uT*.6+ph*9.+sd*9.)*.3*ph,ph*6.8,sin(ph*7.+m[3].z)*.5*ph);
float z=.35+ph*1.6+k*.25; vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
w=c0+(rt*position.x+up*position.y)*z; vH=smoothstep(0.,.1,ph)*smoothstep(1.,.35,ph); vK=m[3].z+length(m[0].xyz)*9.;`,
    frag: `vec2 q=vU*2.-1.; float f=fb(q*1.7+vK*3.+vec2(-uT*.12,-uT*.2)); al=smoothstep(1.,.15,length(q)+(f-.5)*1.3)*smoothstep(1.,.7,length(q))*vH*.62; if(al<.01) discard; c=uAmb*.72+uGlow*.26+vec3(.07,.045,.035)*(1.-vU.y); c=air(c,vW);`,
  }), at, { order: 5 })
}

/** A cat crosses the snow: walks out, sits for a while, looks about, walks on. */
function cat(l: Land) {
  l.add(new PlaneGeometry(1.2, 0.9).translate(0, 0.39, 0), l.mat({
    blend: true, side: DoubleSide, noAir: true,
    // round of 41 s; at second 20 it sits in the street
    decl: SMIN + `float ct(){ return mod(uT+1.,41.); }
float walked(float t){ return t<8.?t:t<18.?8.:t-10.; }`,
    place: `float t=ct(); w.x+=-4.7+walked(t)*.6; w.z+=-3.6; if(t>25.6) w.y=-60.;`,
    frag: `float t=ct(); vec2 p=(vU-.5)*vec2(1.2,.9)+vec2(0.,.39);
float sit=smoothstep(7.7,8.6,t)*smoothstep(18.3,17.4,t), s=walked(t)*.6/.34*6.2832;
float d=9.; vec2 a,b;
#define CAP(A,B,R0,R1) { vec2 pa=p-(A), ba=(B)-(A); float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); d=smin(d,length(pa-ba*h)-mix(R0,R1,h)); }
/* body: level when walking, upright on its haunches when sitting */
a=mix(vec2(-.16,.22),vec2(-.1,.1),sit); b=mix(vec2(.11,.23),vec2(.05,.28),sit); CAP(a,b,mix(.078,.098,sit),mix(.082,.066,sit));
vec2 hd=mix(vec2(.24,.32),vec2(.09,.41),sit)+vec2(0.,(1.-sit)*.006*sin(s*2.));
float look=sit*smoothstep(11.,11.6,t)*smoothstep(15.2,14.6,t);
hd.x-=look*.012;
CAP(b,hd,.05,.04); d=smin(d,length((p-hd)*vec2(1.,1.08))-.062);
d=smin(d,length(p-hd-vec2(mix(.052,.025,look),-.014))-.027);
vec2 e1=hd+vec2(-.035+.01*look,.045), e2=hd+vec2(.025+.012*look,.05);
CAP(e1,e1+vec2(-.008,.052),.022,.002); CAP(e2,e2+vec2(.008,.052),.022,.002);
/* four legs, in pairs */
for(int i=0;i<4;i++){ float front=i<2?1.:0., ph=s+(i==0?0.:i==1?3.1416:i==2?4.71:1.57);
  vec2 top=front>0.?vec2(.1,.2):vec2(-.15,.2); vec2 foot=vec2(top.x+.075*sin(ph)+(front>0.?.015:-.015),.012+.035*max(cos(ph),0.));
  vec2 sTop=front>0.?vec2(.055,.22):vec2(-.11,.09), sFoot=front>0.?vec2(.09+float(i)*.03,.012):vec2(.0+float(i-2)*.035,.014);
  top=mix(top,sTop,sit); foot=mix(foot,sFoot,sit); vec2 knee=mix(top,foot,.5)+vec2(front>0.?.008:-.035*(1.-sit)+.02*sit,0.);
  CAP(top,knee,front>0.?.034:.046,.022); CAP(knee,foot,.022,.018); }
/* tail: up while walking, curled round the paws when sitting, the tip flicking */
float fl=sin(uT*2.3)*smoothstep(.2,.9,sin(uT*.9));
vec2 t0=mix(vec2(-.22,.24),vec2(-.15,.06),sit), t1=mix(vec2(-.34,.31+.012*sin(s)),vec2(-.24,.025),sit), t2=mix(vec2(-.36,.43),vec2(-.1,.02),sit), t3=mix(vec2(-.31+.02*sin(s*.5),.51),vec2(.02,.025+.035*max(fl,0.)),sit);
CAP(t0,t1,.028,.024); CAP(t1,t2,.024,.022); CAP(t2,t3,.022,.016);
float aa=fwidth(p.x)*.9; float body=smoothstep(aa,-aa,d);
float sh=(1.-smoothstep(.3,1.,length((p-vec2(mix(-.03,-.05,sit),.005))/vec2(.3,.045))))*.45;
float fade=smoothstep(0.,1.2,t)*smoothstep(25.5,24.2,t);
float rim=smoothstep(-.022,-.002,d)*smoothstep(.1,.45,p.y+(p.x-.0)*.3);
vec3 fur=vec3(.012,.01,.011)*(.8+.5*vn(p*60.))+vec3(.16,.09,.045)*rim*.55;
al=max(body,sh)*fade; if(al<.01) discard; c=mix(vec3(.02,.025,.045),fur,body); c=air(c,vW);`,
  }), [0, 0, 0], { order: 6 })
}

/** Trodden snow: banks along the walls, cobbles showing through, and two trails of footprints. */
function ground(l: Land, uL: { value: Lights }) {
  l.add(field(-9, 9, -68, 9, 150, 620, (x, z) => {
    const bank = smooth(3.4, 4.7, Math.abs(x + 0.3 * noise(z * 0.7, 3))) * (0.16 + 0.1 * fbm(x * 1.5, z * 0.8, 3))
    return bank + 0.02 * fbm(x * 1.3, z * 1.3, 3) - 0.015 * Math.exp(-(x * x) / 2)
  }), l.mat({
    uniforms: { uL }, decl: `uniform vec4 uL[${N_LIGHT}];
float print_(vec2 p,float cx,float seed){ float x=p.x-cx-sin(p.y*.23+seed)*.5-(vn(vec2(p.y*.5,seed))-.5)*.25; float s=p.y/.68+seed; float i=floor(s); float side=mod(i,2.)*2.-1.;
  vec2 q=vec2(x-side*.13+(h21(vec2(i,seed))-.5)*.05,(fract(s)-.5)*.68); float a=side*.1; q=mat2(cos(a),-sin(a),sin(a),cos(a))*q;
  float toe=length((q-vec2(0.,-.05))/vec2(.068,.1)), heel=length((q-vec2(0.,.11))/vec2(.052,.055)); return min(toe,heel); }`,
    frag: `vec2 p=vW.xz; float a=fb(p*.9), b=fb(p*4.), gr=vn(p*37.);
float fade=1.-smoothstep(.03,.14,length(fwidth(p)));
float d=min(min(print_(p,-.9,1.3),print_(p,.7,4.1)),print_(p,1.9,7.7));
float hole=(1.-smoothstep(.75,1.15,d+(vn(p*24.)-.5)*.35)); float lip=smoothstep(1.7,1.15,d)*smoothstep(.85,1.15,d);
float trod=smoothstep(3.6,1.,abs(p.x+(a-.5)*2.));
float rut=smoothstep(.22,.05,abs(abs(p.x+.3+sin(p.y*.11)*.5)-.85)+(b-.5)*.14);
vec3 snow=vec3(.6,.66,.78)*(.9+.14*b+.1*gr*fade); snow=mix(snow,vec3(.36,.37,.41),trod*smoothstep(.4,.75,a*.5+b*.5));
vec2 cq=p*vec2(5.5,6.5); cq.x+=step(1.,mod(cq.y,2.))*.5; vec2 cf=fract(cq)-.5; float stone=smoothstep(.5,.3,max(abs(cf.x),abs(cf.y))+(vn(p*14.)-.5)*.2);
vec3 cob=mix(vec3(.035,.033,.035),vec3(.11,.095,.085)*(.7+.6*h21(floor(cq))),stone);
float bare=clamp(rut*.85+hole*.25,0.,1.)*trod*smoothstep(.34,.66,fb(p*.7+7.));
c=mix(snow,cob,bare); c*=1.-.42*hole-.16*rut*(1.-bare); c*=1.+.18*lip;
vec3 nn=bend(n,p*2.6,1.1); float e=.02; float dx=min(min(print_(p+vec2(e,0.),-.9,1.3),print_(p+vec2(e,0.),.7,4.1)),print_(p+vec2(e,0.),1.9,7.7)), dz=min(min(print_(p+vec2(0.,e),-.9,1.3),print_(p+vec2(0.,e),.7,4.1)),print_(p+vec2(0.,e),1.9,7.7));
nn=normalize(nn-vec3(dx-d,0.,dz-d)*(1.-smoothstep(1.,1.7,d))*1.5*fade);
${GLOW}
vec3 al_=c; c=lit(al_,nn,vW,0.,.1)+al_*warm*1.25;
c+=vec3(1.,.9,.75)*step(.987,h21(floor(p*48.)))*fade*min(dot(warm,vec3(.33)),1.)*.9;`,
  }))
}

const scene: Build = {
  look: {
    sun: [0.3, 0.36, -0.88], sunCol: '#8fa6d8', sunPow: 0.75, disc: 0, glow: '#c49a98', glowPow: 0.45,
    top: '#1a2744', mid: '#3d4c70', hor: '#8a7c90', sky: '#6379aa', ground: '#4a4250', amb: 0.82,
    haze: [0.0095, 0.02, 0, 0.86], clouds: 0.62, cloudCol: '#9a8b9c', cloudDark: '#333d5c', cloudScale: 1.3,
    exposure: 1.12, dark: '#16264a', light: '#ffd9a8', tint: 0.24, sat: 0.96, contrast: 1.18, bloom: 0.42, rays: 0, vignette: 0.45,
  },
  shot: { from: [1.3, 2.05, 7.5], to: [-1.3, 3.55, -16], fov: 51, sway: [0.14, 0.05, 0.1] },
  make(l) {
    l.sky()
    const uL = town(l)
    ground(l, uL)
    smoke(l)
    cat(l)
    // snowy mountains above the roofs
    range(l, rock(l, { rock: '#4a4c58', dark: '#1c2028', snow: '#c4ccdc', snowAt: 24, scale: 0.35, rim: 0.2 }), { x0: -420, x1: 420, z: -300, depth: 80, high: 56, base: 0, seed: 3.2 })
    range(l, rock(l, { rock: '#565a6c', dark: '#2a3044', snow: '#b9c2d6', snowAt: 50, scale: 0.18, rim: 0.2 }), { x0: -760, x1: 760, z: -560, depth: 130, high: 120, base: 0, seed: 7.5 })
    mist(l, [{ at: [0, 3, -56], w: 30, h: 5, a: 0.55 }, { at: [0, 16, -240], w: 420, h: 30, a: 0.75 }])
    flakes(l, 3200, { kind: 'snow', a: '#fff4e8', power: 1.9, box: [22, 12, 40], at: [0, 6, -19], size: 0.015, fall: 0.55, drift: 0.22 })
    // larger flakes drifting down nearer by
    flakes(l, 520, { kind: 'snow', a: '#fff4e8', power: 1.6, box: [14, 8, 18], at: [0, 4, -5], size: 0.024, fall: 0.62, drift: 0.34, blur: 0.3 })
    flakes(l, 34, { kind: 'snow', a: '#fff0e0', power: 1.7, box: [8, 5, 5], at: [1, 2.6, 3.5], size: 0.013, fall: 0.5, drift: 0.25, blur: 0.5, lens: true })
    l.shadow([0, 2, -22], 34, 2048)
  },
}
export default scene
