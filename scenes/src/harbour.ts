// An old harbour town in the last evening sun: gabled houses on a stone quay, sailing boats, their mirror images.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, PlaneGeometry, SphereGeometry, Vector3, Vector4 } from 'three'
import { box, fbm, field, paint, rand, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { mist, place } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

const QUAY = 1.4, END = -23
/** The line of the quay wall. */
const Q = (x: number) => -63 + 0.0108 * (x + 4) * (x + 4) + 1.2 * Math.sin(x * 0.11)
const yaw = (x: number) => -Math.atan((Q(x + 0.5) - Q(x - 0.5)))
/** The town hill behind the quay. */
const land = (x: number, z: number) => {
  const back = Q(x) - z, side = smooth(END - 1, END + 9, x)
  if (back < 0.3 || x < END) return -3
  return QUAY - 0.04 + side * (smooth(9.5, 13, back) * 3.2 + smooth(20, 25, back) * 4 + Math.max(0, back - 32) * 0.3 * (1 + 0.5 * fbm(x * 0.03, z * 0.03, 4)) + 0.6 * fbm(x * 0.15, z * 0.15, 3) * smooth(9.5, 14, back)) - Math.max(0, back - 100) * 0.5
}

type Town = { wall: Part[]; roof: Part[]; trim: Part[]; glass: Part[] }
/** A three-sided prism: a gable (thin) or a whole roof space, ridge running front to back. */
function prism(w: number, h: number, d: number): BufferGeometry {
  const a = [-w / 2, 0], b = [w / 2, 0], c = [0, h], f = d / 2, P: number[] = []
  const tri = (p: number[], q: number[], r: number[]) => P.push(...p, ...q, ...r)
  tri([...a, f], [...b, f], [...c, f]); tri([...b, -f], [...a, -f], [...c, -f])
  for (const [p, q] of [[b, c], [c, a], [a, b]]) { tri([...p, f], [...p, -f], [...q, -f]); tri([...p, f], [...q, -f], [...q, f]) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.computeVertexNormals(); return g
}

const WALLS = ['#a9773f', '#8a4535', '#566c7c', '#c3b291', '#687458', '#a86a52', '#b9a070', '#74423c', '#8c97a0', '#d0c4a8']
const ROOFS = ['#6e3527', '#7d3f2a', '#3c4048', '#5a3128', '#4a474a']

/** One town house; its front looks along +z of its own frame. */
function house(T: Town, r: () => number, at: V3, turn: number, w: number, floors: number, o: { side?: boolean; lit?: number } = {}) {
  const c = Math.cos(turn), s = Math.sin(turn), D = 7 + r() * 1.5, H = floors * 2.75 + 0.4
  const to = (x: number, y: number, z: number): V3 => [at[0] + c * x + s * z, at[1] + y, at[2] - s * x + c * z]
  const put = (list: Part[], g: BufferGeometry, col: string, x: number, y: number, z: number, tilt = 0, side = 0) => list.push({ g, c: col, at: to(x, y, z), turn: [0, turn + side, tilt] })
  const wall = WALLS[(r() * WALLS.length) | 0], roof = ROOFS[(r() * ROOFS.length) | 0], trim = r() < 0.75 ? '#d8d2c4' : '#3a4a44'
  put(T.wall, box(w, H, D), wall, 0, H / 2, -D / 2)
  put(T.wall, box(w + 0.1, 4, D + 0.1), '#57534e', 0, -2.02, -D / 2)
  // gable front and steep roof behind it
  const gh = w * (0.48 + r() * 0.22), stepped = r() < 0.28
  put(T.wall, prism(w, gh, 0.36), wall, 0, H, -0.18)
  put(T.wall, prism(w, gh, 0.36), wall, 0, H, -D + 0.18)
  const a = Math.atan2(gh, w / 2), len = Math.hypot(gh, w / 2) + 0.3
  for (const k of [-1, 1]) {
    const x = k * (w / 4 + Math.cos(a) * 0.15), y = H + gh / 2 - Math.sin(a) * 0.15 + 0.1
    put(T.roof, box(len, 0.14, D - 0.35), roof, x, y, -D / 2, -k * a)
    if (!stepped) put(T.trim, box(len, 0.17, 0.14), trim, x, y + 0.02, 0.06, -k * a)
  }
  if (stepped) for (let i = 0; i < 4; i++) for (const k of [-1, 1]) {
    const sw = w / 8, x = k * (w / 2 - sw * (i + 0.5)), top = gh * (i + 1) / 4 + 0.35
    put(T.wall, box(sw, top, 0.4), wall, x, H + top / 2, 0.02); put(T.trim, box(sw + 0.12, 0.12, 0.52), trim, x, H + top + 0.05, 0.02)
  }
  put(T.wall, box(0.55, 1.9, 0.55), '#6a4034', (r() - 0.5) * w * 0.5, H + gh * 0.75, -D * (0.3 + r() * 0.4))
  // cornices
  put(T.trim, box(w + 0.16, 0.2, 0.16), trim, 0, H, 0.04); put(T.trim, box(w, 0.14, 0.1), trim, 0, 3.05, 0.03)
  const warm = o.lit ?? 0.36
  const window_ = (x: number, y: number, ww: number, hh: number, z = 0.03, side = 0, lit = r() < warm) => {
    const p = (dx: number, dy: number, dz: number): [number, number, number] => side ? [x + dz * side, y + dy, z - dx * side] : [x + dx, y + dy, z + dz]
    const t = side * Math.PI / 2
    put(T.trim, box(ww + 0.18, hh + 0.18, 0.07), trim, ...p(0, 0, 0), 0, t)
    put(T.glass, box(ww, hh, 0.04), lit ? (r() < 0.5 ? '#ffa64a' : '#ffc070') : '#202830', ...p(0, 0, 0.035), 0, t)
    put(T.trim, box(0.06, hh, 0.04), trim, ...p(0, 0, 0.065), 0, t); put(T.trim, box(ww, 0.055, 0.04), trim, ...p(0, hh * 0.18, 0.065), 0, t)
    put(T.trim, box(ww + 0.3, 0.09, 0.17), '#b9b2a4', ...p(0, -hh / 2 - 0.12, 0.05), 0, t)
  }
  const cols = w > 5.6 ? 3 : 2, door = (r() * cols) | 0, gap = w / cols
  for (let f = 0; f < floors; f++) for (let i = 0; i < cols; i++) {
    const x = -w / 2 + gap * (i + 0.5)
    if (f === 0 && i === door) {
      put(T.trim, box(1.3, 2.36, 0.1), trim, x, 1.18, 0.02); put(T.trim, box(1.04, 2.16, 0.07), ['#3c2a1e', '#20343c', '#54201a'][(r() * 3) | 0], x, 1.08, 0.075)
      put(T.trim, box(1.5, 0.14, 0.45), '#8a847a', x, 0.05, 0.22)
    } else if (f === 0) window_(x, 1.55, gap * 0.62, 1.5, 0.03, 0, r() < 0.6)
    else window_(x, f * 2.75 + 1.75, Math.min(1.15, gap * 0.52), 1.45)
  }
  window_(-w * 0.16, H + gh * 0.2, 0.75, 0.95); window_(w * 0.16, H + gh * 0.2, 0.75, 0.95)
  if (gh > 2.9) window_(0, H + gh * 0.56, 0.6, 0.7)
  if (o.side) for (let f = 0; f < floors; f++) for (const z of [-D * 0.3, -D * 0.7]) window_(-w / 2 - 0.02, f * 2.75 + 1.6, 0.95, 1.35, z, -1)
}

function church(T: Town, x: number, z: number) {
  const y = land(x, z), stone = '#8d8274'
  T.wall.push({ g: box(5.4, 24, 5.4), c: stone, at: [x, y + 9, z] }, { g: box(5.8, 0.4, 5.8), c: '#a79c8c', at: [x, y + 21.2, z] })
  T.wall.push({ g: box(8, 9, 14), c: stone, at: [x + 6.5, y + 3, z] }, { g: prism(8.4, 4.4, 14.2), c: '#4a3430', at: [x + 6.5, y + 7.5, z] })
  for (let i = 0; i < 4; i++) T.wall.push({ g: prism(5.6, 4, 5.6), c: stone, at: [x, y + 21.4, z], turn: [0, i * Math.PI / 2, 0], size: [1, 0.55, 1] })
  T.roof.push({ g: rod(0.08, 3.5, 13, 8), c: '#3d5a52', at: [x, y + 28.6, z] })
  T.trim.push({ g: box(0.12, 1.6, 0.12), c: '#d0a850', at: [x, y + 35.8, z] }, { g: box(0.7, 0.12, 0.12), c: '#d0a850', at: [x, y + 35.9, z] })
  for (const [dy, hh] of [[17.5, 2.6], [11, 1.8], [5, 1.8]]) T.glass.push({ g: box(1.1, hh, 0.08), c: dy > 15 ? '#141a20' : '#ffa64a', at: [x, y + dy, z + 2.73] })
  T.trim.push({ g: rod(1.05, 1.05, 0.12, 24), c: '#e4dccb', at: [x, y + 14.4, z + 2.74], turn: [Math.PI / 2, 0, 0] }, { g: box(0.09, 0.8, 0.05), c: '#20242a', at: [x, y + 14.7, z + 2.83] }, { g: box(0.55, 0.09, 0.05), c: '#20242a', at: [x + 0.22, y + 14.4, z + 2.83] })
  T.trim.push({ g: box(1.5, 2.5, 0.12), c: '#3a281c', at: [x, y + 1.25, z + 2.72] })
}

function quay(l: Land, T: Town) {
  const stone: Part[] = [], iron: Part[] = [], r = rand(19)
  for (let x = END; x < 70; x += 2) {
    const z = Q(x + 1), t = yaw(x + 1), len = Math.hypot(2, Q(x + 2) - Q(x)) + 0.05
    stone.push({ g: box(len, 4.4, 1.6), c: r() < 0.5 ? '#6c655c' : '#756d63', at: [x + 1, QUAY - 2.25, z - 0.7], turn: [0, t, 0] }, { g: box(len, 0.22, 1.9), c: '#9a9082', at: [x + 1, QUAY - 0.05, z - 0.75], turn: [0, t, 0] })
  }
  for (let x = END + 2; x < 60; x += 6.5) {
    const z = Q(x) - 0.5
    iron.push({ g: rod(0.16, 0.21, 0.5, 10), c: '#1c1e20', at: [x, QUAY + 0.3, z] }, { g: rod(0.24, 0.24, 0.1, 10), c: '#1c1e20', at: [x, QUAY + 0.58, z] })
  }
  for (let x = END + 5; x < 58; x += 11.5) {
    const z = Q(x) - 2.2
    iron.push({ g: rod(0.07, 0.12, 3.6, 8), c: '#1a1c1e', at: [x, QUAY + 1.8, z] }, { g: box(0.5, 0.08, 0.5), c: '#1a1c1e', at: [x, QUAY + 4.06, z] })
    T.glass.push({ g: box(0.3, 0.42, 0.3), c: '#ffb058', at: [x, QUAY + 3.8, z] })
  }
  // two flights of steps down into the water
  for (const x0 of [-6, 27]) for (let i = 0; i < 9; i++) { const x = x0 + i * 0.36; stone.push({ g: box(0.38, 4, 1.3), c: '#7b7368', at: [x, QUAY - 2.05 - i * 0.2, Q(x) + 0.6], turn: [0, yaw(x), 0] }) }
  // the breakwater with its small light at the end
  for (let i = 0; i < 24; i++) stone.push({ g: box(2.1, 3.6 + r() * 0.3, 4), c: '#645e57', at: [END - 1 - i * 1.9, -0.9, Q(END) - 3.5 - i * 0.7], turn: [0, 0.35, 0] })
  const bx = END - 45, bz = Q(END) - 20
  stone.push({ g: rod(2.6, 2.9, 3, 16), c: '#706a62', at: [bx, 0.2, bz] })
  iron.push({ g: rod(0.85, 1.25, 6.5, 16), c: '#cfc8bb', at: [bx, 4.9, bz] }, { g: rod(1.15, 1.15, 0.2, 16), c: '#2a2c30', at: [bx, 8.2, bz] }, { g: rod(0.1, 0.9, 0.8, 12), c: '#7a2a20', at: [bx, 9.8, bz] }, { g: box(0.7, 1.9, 0.1), c: '#30261e', at: [bx, 2.6, bz + 1.22] })
  T.glass.push({ g: rod(0.6, 0.6, 1.1, 10), c: '#ffc070', at: [bx, 8.85, bz] })
  const cut = l.mat({
    side: DoubleSide, colors: true,
    frag: `float u=vW.x+vW.z*.6, row=floor(vW.y/.45); vec2 g=vec2(u/1.05+h21(vec2(row,3.)),vW.y/.45); vec2 id=floor(g), f=fract(g);
float joint=1.-smoothstep(0.,.06,min(f.x,1.-f.x))*smoothstep(0.,.12,min(f.y,1.-f.y)); if(abs(n.y)>.7) joint=0.;
float a=h21(id), b=fb(vec2(u*.6,vW.y*.5)); c=vC*(.7+.4*a)*(.65+.7*b);
float wet=smoothstep(.55,.2,vW.y+(b-.5)*.35); c=mix(c,vec3(.018,.028,.016),wet*.85); c*=1.-.45*joint; n=bend(n,vec2(u,vW.y)*3.,.7); c=lit(c,n,vW,0.,.5);`,
  })
  l.add(solid(stone), cut, undefined, { cast: true })
  l.add(solid(iron), paint(l, { wear: 0.35, scale: 5, rim: 0.6 }), undefined, { cast: true })
}

/** A wooden boat: hull, deck, mast and either furled or hoisted sails. */
function boat(T: { hull: Part[]; rig: Part[]; sail: Part[] }, at: V3, turn: number, len: number, hull: string, sails: boolean) {
  const P: number[] = [], U: number[] = [], S = 36, A = 16, B = len * 0.16
  const pt = (i: number, j: number): V3 => {
    const u = i / S * 2 - 1, a = j / A * Math.PI, w = B * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u - 0.08), u > 0 ? 2 : 3.4)), 0.7)
    const sheer = len * (0.075 + 0.035 * u * u * u * u + 0.012 * u), keel = -len * 0.07 * (1 - Math.pow(Math.abs(u), 4))
    return [u * len / 2, sheer - (sheer - keel) * Math.pow(Math.sin(a), 0.75), -Math.cos(a) * w]
  }
  const tri = (a: V3, b: V3, c: V3) => { P.push(...a, ...b, ...c); U.push(0, 0, 0, 0, 0, 0) }
  for (let i = 0; i < S; i++) {
    for (let j = 0; j < A; j++) { tri(pt(i, j), pt(i + 1, j), pt(i, j + 1)); tri(pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)) }
    tri(pt(i, 0), pt(i, A), pt(i + 1, 0)); tri(pt(i + 1, 0), pt(i, A), pt(i + 1, A))
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals()
  const c = Math.cos(turn), s = Math.sin(turn)
  const to = (x: number, y: number, z: number): V3 => [at[0] + c * x + s * z, at[1] + y, at[2] - s * x + c * z]
  const put = (list: Part[], geo: BufferGeometry, col: string, p: V3, tilt = 0) => list.push({ g: geo, c: col, at: to(...p), turn: [0, turn, tilt] })
  put(T.hull, g, hull, [0, 0, 0])
  const deck = len * 0.077, top = len * 1.15, mx = len * 0.06
  // white band and dark rail along the sides
  for (const side of [-1, 1]) for (let i = 1; i < S - 1; i += 2) {
    const a = pt(i, side < 0 ? A : 0), b = pt(i + 2, side < 0 ? A : 0), dx = b[0] - a[0], dz = b[2] - a[2], dy = b[1] - a[1]
    T.rig.push({ g: box(Math.hypot(dx, dz) + 0.05, 0.09, 0.09), c: '#d0c8b8', at: to((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), turn: [0, turn - Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz))] })
  }
  put(T.rig, box(len * 0.24, len * 0.05, B * 1.1), '#8a6a48', [-len * 0.18, deck + len * 0.025, 0]); put(T.rig, box(len * 0.27, 0.08, B * 1.2), '#c9c0ae', [-len * 0.18, deck + len * 0.056, 0])
  put(T.rig, rod(len * 0.006, len * 0.011, top, 8), '#8a6440', [mx, deck + top / 2, 0])
  put(T.rig, rod(len * 0.006, len * 0.006, len * 0.42, 6), '#8a6440', [mx - len * 0.21, deck + len * 0.14, 0], Math.PI / 2)
  put(T.rig, rod(len * 0.004, len * 0.004, len * 0.34, 6), '#8a6440', [len * 0.6, len * 0.14, 0], Math.PI / 2 - 0.2)
  const line = (a: V3, b: V3) => { const dx = b[0] - a[0], dy = b[1] - a[1]; T.rig.push({ g: box(Math.hypot(dx, dy), 0.025, 0.025), c: '#2c2620', at: to((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 0), turn: [0, turn, Math.atan2(dy, dx)] }) }
  line([mx, deck + top, 0], [len * 0.76, len * 0.17, 0]); line([mx, deck + top, 0], [-len * 0.48, deck + 0.1, 0])
  if (!sails) { put(T.sail, rod(len * 0.022, len * 0.022, len * 0.38, 8), '#b8aa8e', [mx - len * 0.21, deck + len * 0.165, 0], Math.PI / 2); return }
  const cloth = (a: V3, b: V3, d: V3, belly: number) => {
    const Pn: number[] = [], Un: number[] = [], N = 14
    const q = (u: number, v: number): V3 => { const e = 1 - v; return [a[0] * e * (1 - u) + b[0] * e * u + d[0] * v, a[1] * e * (1 - u) + b[1] * e * u + d[1] * v, Math.sin(u * Math.PI) * e * Math.sin(v * 2.6 + 0.3) * belly] }
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]) { Pn.push(...q((i + u) / N, (j + v) / N)); Un.push((i + u) / N, (j + v) / N) }
    const sg = new BufferGeometry(); sg.setAttribute('position', new BufferAttribute(new Float32Array(Pn), 3)); sg.setAttribute('uv', new BufferAttribute(new Float32Array(Un), 2)); sg.computeVertexNormals()
    put(T.sail, sg, '#cbb999', [0, 0, 0])
  }
  cloth([mx - 0.1, deck + len * 0.16, 0], [-len * 0.36, deck + len * 0.16, 0], [mx - 0.1, deck + top * 0.95, 0], len * 0.06)
  cloth([len * 0.7, len * 0.17, 0], [mx + len * 0.08, deck + len * 0.12, 0], [mx + 0.1, deck + top * 0.86, 0], len * 0.045)
}

// every moored boat rolls and heaves on its own: x, z, heading, length of each
const ROCK = /* glsl */`vL=w; { int k=0; float near=1e9; for(int i=0;i<8;i++){ vec2 v=w.xz-uB[i].xy; float d=dot(v,v)/(uB[i].w*uB[i].w); if(d<near){ near=d; k=i; } }
vec4 b=uB[k]; float ph=b.x*1.7, a=sin(uT*1.25+ph)*.024+sin(uT*.73+ph*2.1)*.016; vec2 across=vec2(sin(b.z),cos(b.z)); float d=dot(w.xz-b.xy,across), up=w.y-.2;
w.y+=d*a+sin(uT*.95+ph)*.045; w.xz-=across*up*a; }`
/** `paint` of the kit, for things that move: the patterns stay on the wood. */
const moored = (l: Land, boats: Vector4[], frag: string) => l.mat({
  colors: true, side: DoubleSide, uniforms: { uB: { value: boats } }, decl: 'uniform vec4 uB[8]; varying vec3 vL;', place: ROCK, frag,
})

/** A boat under sail that crosses the harbour, one passage in 52 s, with its wake and its image in the water. */
function passer(l: Land) {
  const F = { hull: [] as Part[], rig: [] as Part[], sail: [] as Part[] }
  boat(F, [0, 0.04, 0], Math.PI, 8.6, '#5c2b1f', true)
  // the wake: two arms spreading from the stern and a churned strip, drawn on the water only (white marks them)
  const P: number[] = [], U: number[] = []
  const strip = (x0: number, x1: number, z0: number, z1: number, w0: number, w1: number) => {
    for (let i = 0; i < 12; i++) {
      const at = (t: number, side: number) => [x0 + (x1 - x0) * t, 0.04, z0 + (z1 - z0) * t + side * (w0 + (w1 - w0) * t)]
      for (const [t, sd] of [[i, -1], [i + 1, -1], [i, 1], [i + 1, -1], [i + 1, 1], [i, 1]]) { P.push(...at(t / 12, sd)); U.push(t / 12, sd) }
    }
  }
  strip(-3.6, 9, -0.2, -4.4, 0.3, 1.2); strip(-3.6, 9, 0.2, 4.4, 0.3, 1.2); strip(3.6, 18, 0, 0, 0.7, 2.2)
  const wake = new BufferGeometry(); wake.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); wake.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2))
  wake.setAttribute('normal', new BufferAttribute(new Float32Array(P.map((_, i) => i % 3 === 1 ? 1 : 0)), 3))
  const g = solid([...F.hull, ...F.rig, ...F.sail, { g: wake, c: '#ffffff' }])
  const make = (mirror: boolean) => l.mat({
    colors: true, side: DoubleSide, blend: mirror, decl: 'varying vec3 vL;',
    place: /* glsl */`vL=w; { float a=sin(uT*1.1)*.016+.03; w.y+=position.z*a*step(.1,position.y)+sin(uT*1.3)*.04*step(.1,position.y);
w.x+=42.-mod(uT+51.4,52.)*1.55; w.z+=-31.; if(uT<.01) w.y=-60.;
${mirror ? 'else if(vC.r<.95||vC.g<.95){ vec3 e=cameraPosition, b=vec3(w.x,-w.y,w.z); w=e+(b-e)*((e.y-.03)/(e.y-b.y)); w.x+=sin(w.z*2.1+uT*1.6)*.12+sin(w.z*5.3-uT*2.2)*.06; }' : ''} }`,
    frag: `float mark=step(.95,vC.r)*step(.95,vC.g)*step(.95,vC.b);
float g1=fb(vec2(vL.x+vL.z,vL.y*.6)*3.), seam=smoothstep(.0,.06,abs(fract(vL.y*1.1)-.5));
c=vC*(.7+.4*g1)*(.92+.08*seam); c=lit(c,n,vW,step(.6,vC.r)*.6,.5);
${mirror ? `c=mix(c,vC*(uAmb*.6+uSunC*.12),step(.3,vC.r)*.7); c*=.7; al=.93*(.65+.35*smoothstep(.2,.55,vn(vec2(vW.x*.8,vW.z*3.+uT*1.4))));
if(mark>.5){ float a=vn(vec2(vL.x*1.6-uT*2.4,vL.z*3.)), b=vn(vec2(vL.x*.6+uT*.3,vL.z*1.3)); c=vec3(.62,.57,.6)*(uAmb+.3);
al=smoothstep(.34,.68,a*.6+b*.4)*(1.-vU.x*vU.x)*smoothstep(1.,.3,abs(vU.y))*.85; }` : 'if(mark>.5) discard;'}`,
  })
  l.add(g, make(false))
  l.add(g.clone(), make(true), undefined, { order: 2 })
}

/** Gulls wheeling over the water. */
function gulls(l: Land, list: [number, number, number, number][]) {
  const P: number[] = [], U: number[] = []
  const tri = (a: V3, b: V3, c: V3, tip = 0) => { for (const v of [a, b, c]) { P.push(...v); U.push(Math.abs(v[0]), tip) } }
  const W = [[0.05, -0.15, 0.12], [0.3, -0.24, 0.07], [0.62, -0.24, 0.05], [0.95, -0.1, 0.09], [1.22, 0.12, 0.16]]
  for (const s of [-1, 1]) for (let i = 0; i < W.length - 1; i++) {
    const [x, f, t] = W[i], [x2, f2, t2] = W[i + 1]
    tri([s * x, 0, f], [s * x2, 0, f2], [s * x, 0, t], i > 2 ? 1 : 0); tri([s * x2, 0, f2], [s * x2, 0, t2], [s * x, 0, t], i > 2 ? 1 : 0)
  }
  tri([0, 0.02, -0.45], [-0.09, 0, -0.05], [0.09, 0, -0.05]); tri([0, 0.02, 0.45], [0.09, 0, -0.05], [-0.09, 0, -0.05]); tri([0, 0.11, -0.05], [0, -0.04, -0.3], [0, -0.04, 0.3])
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    shape: 'float go=smoothstep(-.2,.6,sin(uT*.5+sd*17.)), f=uT*(5.+sd*2.)+sd*30.; p.y+=(sin(f)*min(uv.x,.6)*.5+sin(f-.9)*max(uv.x-.6,0.)*.6)*go+uv.x*.12;',
    place: `{ vec3 c0=m[3].xyz; float dir=sd>.5?1.:-1., a=uT*dir*(.16+sd*.08)+sd*40., R=5.+fract(sd*7.)*9.;
vec2 v=normalize(vec2(-sin(a),cos(a)*.55)*dir); vec3 q=w-c0; q=vec3(-v.y*q.x-v.x*q.z, q.y, v.x*q.x-v.y*q.z);
w=c0+q+vec3(cos(a)*R, sin(uT*.31+sd*9.)*1.3, sin(a)*R*.55); vN=vec3(0.,1.,0.); if(uT<.01) w.y=-60.; }`,
    frag: 'c=vU.y>.5?vec3(.03):vec3(.62,.6,.58); c=lit(c,n,vW,.6,.4);',
  })
  l.many(g, m, list.map(([x, y, z, k]) => place([x, y, z], 0, k)))
}

const scene: Build = {
  look: {
    sun: [-0.62, 0.21, 0.55], sunCol: '#ffb273', sunPow: 2.7, disc: 0, glow: '#f0a478', glowPow: 0.3,
    top: '#2d4a74', mid: '#7c8db0', hor: '#dcb0a0', sky: '#7d93bc', ground: '#3a3236', amb: 0.82,
    haze: [0.0019, 0.02, 0, 0.9], clouds: 0.57, cloudCol: '#f0b8a0', cloudDark: '#56678e', cloudScale: 1.05,
    exposure: 0.94, dark: '#1c2e4e', light: '#ffdcb8', tint: 0.22, sat: 0.84, contrast: 1.3, bloom: 0.42, rays: 0, vignette: 0.4,
  },
  shot: { from: [-2, 8.2, 8], to: [3, 9, -55], fov: 43, sway: [0.4, 0.08, 0.2] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#0f242e', wave: 0.42, scale: 1.5, mirror: 0.95, glint: 0 })
    const T: Town = { wall: [], roof: [], trim: [], glass: [] }, r = rand(41)
    // front row, shoulder to shoulder along the quay
    for (let x = END + 3; x < 62;) {
      const w = 4.4 + r() * 2.4, m = x + w / 2, k = Math.cos(yaw(m)), px = x + w * k / 2
      house(T, r, [px, QUAY, Q(px) - 4.4], yaw(px), w - 0.05, r() < 0.25 ? 2 : r() < 0.75 ? 3 : 4, { side: x < END + 4 })
      x += w * k
      // now and then a narrow lane leads up between them
      if (r() < 0.12) x += 1.8
    }
    for (const [back, step, from, to] of [[18.5, 7.2, END + 8, 70], [30, 8.4, END + 14, 78], [46, 12, END + 18, 80]]) for (let x = from + r() * 3; x < to; x += step + r() * 2.5) {
      const z = Q(x) - back; if (back < 25 && x > 15 && x < 30) continue
      house(T, r, [x, land(x, z + 1) - 0.1, z], yaw(x) * 0.7 + (r() - 0.5) * 0.3, 4.4 + r() * 2, r() < 0.6 ? 2 : 3, { side: r() < 0.3, lit: 0.3 })
    }
    church(T, 21, Q(21) - 22)

    const plaster = l.mat({
      side: DoubleSide, colors: true,
      frag: `float u=vW.x+vW.z; float a=fb(vec2(u*.55,vW.y*.45)), b=fb(vec2(u*3.,vW.y*3.)), s=fb(vec2(u*2.2,vW.y*.16));
float brick=step(vC.g*1.6,vC.r); vec2 g=vec2(u/.5+.5*mod(floor(vW.y/.16),2.),vW.y/.16); float j=1.-step(.07,fract(g.x))*step(.18,fract(g.y));
c=vC*(.78+.42*a)*(.9+.2*b); c*=1.-brick*(j*.28-(h21(floor(g))-.5)*.25); c*=1.-.3*smoothstep(.5,.75,s); c=mix(c,c*vec3(.55,.55,.5),smoothstep(2.6,1.3,vW.y+(a-.5)*2.));
n=bend(n,vec2(u,vW.y)*5.,.25); c=lit(c,n,vW,0.,.35);`,
    })
    const tiles = l.mat({
      side: DoubleSide, colors: true,
      frag: `float row=vW.y/.26, u=(vW.x+vW.z)/.3+.5*mod(floor(row),2.); float e=smoothstep(0.,.3,fract(row)); float h=h21(vec2(floor(u),floor(row)));
c=vC*(.68+.55*h)*(.55+.45*e)*(.75+.5*fb(vW.xz*.6+vW.y)); c=mix(c,vec3(.09,.11,.04),smoothstep(.62,.8,fb(vW.xz*1.3+vW.y*2.))*.5); c=lit(c,n,vW,0.,.5);`,
    })
    const glass = l.mat({
      side: DoubleSide, colors: true,
      frag: `if(vC.r>.6&&vC.b<.35){ float k=h21(floor(vW.xy*.9)); c=vC*(.75+.9*k)*(.65+.55*vn(vW.xy*3.5)); }
else{ vec3 V=normalize(cameraPosition-vW), R=reflect(-V,n); c=vC*.2+skyBase(normalize(vec3(R.x,abs(R.y)+.05,R.z)))*(.12+.2*fb(vW.xy*.7))+uSunC*pow(max(dot(R,uSun),0.),30.)*.5; }`,
    })
    l.add(solid(T.wall), plaster, undefined, { cast: true })
    l.add(solid(T.roof), tiles, undefined, { cast: true })
    l.add(solid(T.trim), paint(l, { wear: 0.3, scale: 4, rim: 0.3 }), undefined, { cast: true })
    quay(l, T)
    l.add(solid(T.glass), glass)

    l.add(field(END - 2, 130, -200, -20, 230, 230, land), rock(l, { rock: '#6d665e', dark: '#34322f', grow: '#3c4526', growAt: 0.86, scale: 0.6, bump: 1.2, rim: 0.2 }), undefined, { cast: true })
    // gardens and woods between and above the houses
    const trees: Matrix4[] = [], leaf = l.mat({
      frag: 'float a=fb(vec2(vW.x+vW.z,vW.y)*2.3), b=vn(vec2(vW.x-vW.z,vW.y)*7.); n=normalize(n+vec3(a-.5,b-.5,a-b)*2.2); c=mix(vec3(.014,.028,.016),vec3(.1,.115,.038),smoothstep(.3,.75,a*.7+b*.3)+(vK-.5)*.5); c=lit(c,n,vW,.2,.6);',
      shape: 'p*=1.+.55*(fb(p.xy*3.+sd*20.+p.z*2.)-.5)+.3*(vn(p.zy*9.+sd*7.)-.5);',
    })
    for (let i = 0, tries = 0; i < l.n(800) && tries < 9000; tries++) {
      const x = END + 6 + r() * 130, back = 12 + r() * 90, z = Q(x) - back
      if (fbm(x * 0.07, z * 0.07, 3) < -0.08) continue
      const s = 0.7 + r() * r() * 1.7; i++; trees.push(place([x, land(x, z) + s * 0.6, z], r() * 6, [s, s * (0.9 + r() * 0.7), s]))
    }
    l.many(new SphereGeometry(1, 12, 9), leaf, trees, { cast: true })

    const F = { hull: [] as Part[], rig: [] as Part[], sail: [] as Part[] }
    const rocks: Vector4[] = []
    const float = (x: number, y: number, z: number, turn: number, len: number, col: string, sails: boolean) => { rocks.push(new Vector4(x, z, turn, len)); boat(F, [x, y, z], turn, len, col, sails) }
    const moor = (x: number, off: number, len: number, col: string, sails = false, turn = 0) => float(x, 0.04, Q(x) + off, yaw(x) + turn, len, col, sails)
    moor(-13, 5, 9, '#24384a'); moor(1.5, 4.5, 8, '#6a2a22'); moor(13, 5.5, 10, '#1e3a34', false, Math.PI); moor(34, 4, 8, '#c4bcaa'); moor(22, 3.6, 6, '#3a3430', false, 0.15)
    float(-19, 0.05, -38, 0.28, 10, '#2a2420', true)
    float(-48, 0.05, -115, -2.8, 10, '#3a2c28', true)
    float(17.5, 0.0, -24, 2.6, 4.4, '#7a5a3a', false)
    l.add(solid(F.hull), moored(l, rocks, 'float a=fb(vec2(vL.x+vL.z,vL.y*.6)*2.5); c=vC*(.55+.45*a); c=lit(c,n,vW,0.,1.); c*=mix(.4,1.,smoothstep(.02,.3,vW.y));'), undefined, { cast: true })
    l.add(solid(F.rig), moored(l, rocks, 'float a=fb(vec2(vL.x+vL.z,vL.y*.6)*6.); c=vC*(.7+.3*a); c=lit(c,n,vW,0.,.8);'), undefined, { cast: true })
    l.add(solid(F.sail), moored(l, rocks, 'float s=smoothstep(.0,.06,abs(fract(vL.y*1.1)-.5)); c=vC*(.72+.4*fb(vL.xy*1.4))*(.9+.1*s); c=lit(c,n,vW,.6,.2);'), undefined, { cast: true })
    passer(l)
    gulls(l, [[-12, 19, -48, 0.85], [-6, 23, -60, 0.8], [6, 17, -52, 0.75], [30, 22, -66, 0.85], [-24, 15, -70, 0.9], [14, 28, -85, 0.9]])

    const hill = rock(l, { rock: '#66646e', dark: '#2e3040', grow: '#39432e', growAt: 0.55, scale: 0.06, bump: 1.6, rim: 0.3 })
    range(l, hill, { x0: -700, x1: -60, z: -460, depth: 110, high: 62, base: -8, seed: 7.7 })
    range(l, hill, { x0: -10, x1: 700, z: -330, depth: 110, high: 90, base: -8, seed: 2.9 })
    range(l, hill, { x0: -2200, x1: 2200, z: -1500, depth: 350, high: 240, base: -30, seed: 5.2, nx: l.q ? 300 : 160 })
    mist(l, [{ at: [-200, 5, -300], w: 380, h: 14, a: 0.55 }, { at: [0, 12, -900], w: 1900, h: 60, a: 0.55 }])

    // smoke from a few chimneys, all leaning with the same breeze
    const q = rand(3), puffs: Matrix4[] = []
    const from: V3[] = [[-8, 17.5, Q(-8) - 8], [9, 20, Q(9) - 22], [38, 19, Q(38) - 9]]
    for (let i = 0; i < l.n(90); i++) puffs.push(new Matrix4().makeTranslation(...from[i % 3]).multiply(new Matrix4().makeScale(1 + q() * 0.001, 1, 1)).setPosition(new Vector3(...from[i % 3]).add(new Vector3(q() * 0.001, 0, 0))))
    const smoke = l.mat({
      blend: true, side: DoubleSide, noAir: true,
      place: 'float k=float(gl_InstanceID); float age=fract(h21(vec2(k,2.))+uT*.06); vec3 c0=m[3].xyz+vec3(age*age*6.+sin(age*8.+k)*age*.6,age*6.,sin(k*5.)*age); float z=.3+age*1.7; vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x+up*position.y)*z; vN=vec3(0.,1.,0.); vH=age; vK=h21(vec2(k,7.));',
      frag: 'vec2 q=vU*2.-1.; float f=fb(q*2.+vK*31.); float d=length(q)+(f-.5)*1.1; al=smoothstep(1.,.1,d)*smoothstep(0.,.06,vH)*(1.-vH)*.3; if(al<.01) discard; c=uAmb*.55+uSunC*.14*f; c=air(c,vW);',
    })
    l.many(new PlaneGeometry(2, 2), smoke, puffs, { order: 6 })
    l.shadow([8, 6, -62], 75, 4096)
  },
}
export default scene
