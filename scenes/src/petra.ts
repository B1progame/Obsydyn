// A city carved into walls of rose sandstone: a great columned front in one narrow fall of sunlight, lamps below, sand.
import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, CylinderGeometry, LatheGeometry, Matrix4, PlaneGeometry, Quaternion, SphereGeometry, Vector2, Vector3 } from 'three'
import { boulder, box, fbm, field, mix, rand, ridged, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, grass, place } from '../../app/src/lib/land/plants'

const WZ = -36, FX = 5, SUN = new Vector3(0.34, 0.72, 0.6).normalize()

/** A sheet of rows and columns bent into any form. */
function sheet(nu: number, nv: number, f: (u: number, v: number) => V3, flip = false): BufferGeometry {
  const P = new Float32Array((nu + 1) * (nv + 1) * 3), U = new Float32Array((nu + 1) * (nv + 1) * 2), I: number[] = []
  for (let j = 0, k = 0, q = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = f(i / nu, j / nv); P[k++] = p[0]; P[k++] = p[1]; P[k++] = p[2]; U[q++] = i / nu; U[q++] = j / nv
    if (i < nu && j < nv) { const a = j * (nu + 1) + i, b = a + nu + 1; if (flip) I.push(a, b, a + 1, a + 1, b, b + 1); else I.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

/** Water-worn stone: rounded shelves, upright clefts and pockets. */
const relief = (a: number, y: number) => {
  const band = y * 0.3 + 2.4 * fbm(a * 0.07, y * 0.06, 3), shelf = Math.pow(Math.abs(Math.sin(band * Math.PI)), 0.35)
  return 3.6 * (ridged(a * 0.085, y * 0.02, 5) - 0.45) + 1.5 * (ridged(a * 0.3 + 3, y * 0.07, 4) - 0.45) + 1.2 * fbm(a * 0.13, y * 0.13 + 4, 4) + 0.55 * shelf * smooth(-0.2, 0.3, fbm(a * 0.1, y * 0.15, 3)) + 0.22 * fbm(a * 0.9, y * 1.4, 3)
}
/** Tombs cut into the side walls: side, place along the wall, width, height. */
const TOMBS = [[-1, -17, 5.6, 8.2], [-1, -27, 4.2, 6], [1, -19, 4.6, 7]] as const
const width = (z: number) => mix(21, 9.5, smooth(-14, 10, z))
const flat = (s: number, z: number, y: number) => Math.max(0, ...TOMBS.filter(t => t[0] === s).map(t => smooth(t[2] / 2 + 1.4, t[2] / 2 + 0.4, Math.abs(z - t[1])) * smooth(t[3] + 2.2, t[3] + 0.6, y)))
const sideX = (s: number, z: number, y: number) => {
  const f = flat(s, z, y), r = relief(z + s * 70, y)
  return s * (width(z) + y * 0.04 - mix(r, -1.1, f) + 2.5 * fbm(z * 0.06, y * 0.04 + s * 9, 3) * (1 - f))
}
const side = (s: number) => sheet(230, 200, (u, v) => { const z = mix(19, WZ - 6, u), H = 40 + 7 * fbm(z * 0.08 + s * 5, 2, 3), y = -1 + v * (H + 1); return [sideX(s, z, y), y, z] }, s > 0)
const top = (x: number) => mix(44, 27, smooth(8, 14, x) * smooth(27, 20, x)) + 5 * fbm(x * 0.1, 7, 4)
const inNiche = (x: number, y: number) => smooth(9.4, 8.7, Math.abs(x - FX)) * smooth(25.6, 24.8, y + 0.35 * fbm(x * 0.8, 3, 3))
const backZ = (x: number, y: number) => mix(WZ + relief(x + 200, y), WZ - 2.8, inNiche(x, y))
const backWall = () => sheet(300, 230, (u, v) => {
  const x = mix(-27, 27, u), H = top(x), t = v / 0.9
  if (t <= 1) { const y = -1 + t * (H + 1); return [x, y, backZ(x, y)] }
  return [x, H + (v - 0.9) * 8, backZ(x, H) - (v - 0.9) * 120]
})

// ---------------------------------------------------------------- light
const LAMPS: V3[] = [[FX - 3.9, 2.4, WZ + 2], [FX + 3.9, 2.4, WZ + 2], [FX, 3.6, WZ - 1.6], [-14.6, 2.2, -17], [-4.6, 1, -9], [12.8, 2.2, -19]]
/** The one shaft of sun that reaches down, and the glow of the lamps. */
const LIGHT = /* glsl */`
uniform vec3 uL[6];
float beam(vec3 w){ vec3 a=w-vec3(${(FX + 1).toFixed(1)},14.,${WZ.toFixed(1)}), s=vec3(${SUN.x.toFixed(4)},${SUN.y.toFixed(4)},${SUN.z.toFixed(4)}); float d=length((a-s*dot(a,s))*vec3(1.,.8,1.)); return smoothstep(13.,5.,d+(vn(w.xy*.4+w.z*.17)-.5)*5.); }
vec3 lamps(vec3 w,vec3 n){ vec3 sum=vec3(0.); for(int i=0;i<6;i++){ vec3 v=uL[i]-w; float d2=dot(v,v); sum+=vec3(1.,.5,.17)*max(dot(n,v*inversesqrt(d2))*.75+.25,0.)/(1.+d2*.22)*(.92+.08*sin(uT*(5.+float(i))+float(i)*2.))*3.2; } return sum; }
vec3 shine(vec3 a,vec3 n,vec3 w,float rim){ float b=beam(w); vec3 c=lit(a,n,w,0.,rim); c*=.55+.75*b; c+=a*uSunC*b*(.12+.1*max(n.y,0.)); return c+a*lamps(w,n); }
`
const lampU = () => ({ uL: { value: LAMPS.map(p => new Vector3(...p)) } })

/** Banded rose sandstone. `tone` carries the carving's own shade on the built parts. */
const stone = (l: Land, carved: boolean) => l.mat({
  side: DoubleSide, colors: carved, decl: LIGHT, uniforms: lampU(),
  frag: `float u=vW.x+vW.z; float warp=fb(vec2(u*.07,vW.y*.09))*5.+vn(vec2(u*.6,vW.y*.5))*.8;
float y=vW.y+warp+u*.09; float k=fb(vec2(y*.85,3.)), m=vn(vec2(y*3.1,9.))*.7+vn(vec2(y*7.,4.))*.3, h=vn(vec2(y*.45,17.));
vec3 a=mix(vec3(.3,.105,.07),vec3(.56,.27,.17),smoothstep(.3,.66,k)); a=mix(a,vec3(.62,.42,.27),smoothstep(.62,.9,m)*.8); a=mix(a,vec3(.2,.09,.095),smoothstep(.62,.84,h)); a=mix(a,vec3(.1,.05,.042),smoothstep(.72,.95,vn(vec2(y*6.,23.)))*.5);
float g=vn(vec2(u*5.,vW.y*5.))*.65+vn(vec2(u*11.,vW.y*11.))*.35, p=vn(vec2(u,vW.y)*17.); a*=.8+.3*g+.14*p;
a*=1.-.35*smoothstep(.6,.85,vn(vec2(u*1.6,vW.y*.14)));
a*=mix(.6,1.,smoothstep(0.,2.2,vW.y+(g-.5)*2.));
${carved ? 'a=mix(a,vec3(.54,.29,.19)*(.7+.6*g),.45)*vC*(.78+.45*vn(vec2(u*.9,vW.y*1.1)));' : ''}
n=bend(n,vec2(u,vW.y)*${carved ? '4.' : '1.5'},${carved ? '.55' : '1.2'});
c=shine(a,n,vW,.2);`,
})

// ---------------------------------------------------------------- the carved fronts
const column = (p: Part[], x: number, y: number, z: number, h: number, r: number) => {
  p.push({ g: box(r * 2.7, r * 0.5, r * 2.7), c: '#ffffff', at: [x, y + r * 0.25, z] }, { g: rod(r * 1.12, r * 1.3, r * 0.5, 16), c: '#ffffff', at: [x, y + r * 0.75, z] })
  p.push({ g: rod(r * 0.84, r, h - r * 2.6, 20), c: '#f4ece8', at: [x, y + r + (h - r * 2.6) / 2, z] })
  p.push({ g: rod(r * 0.95, r * 0.95, r * 0.22, 16), c: '#ffffff', at: [x, y + h - r * 1.55, z] }, { g: rod(r * 1.35, r * 0.88, r * 1.1, 10), c: '#e2d4cc', at: [x, y + h - r * 0.9, z] }, { g: box(r * 2.8, r * 0.36, r * 2.8), c: '#ffffff', at: [x, y + h - r * 0.18, z] })
}
const cornice = (p: Part[], x: number, y: number, z: number, w: number, d: number) => {
  p.push({ g: box(w, 0.5, d), c: '#f2eae6', at: [x, y + 0.25, z] }, { g: box(w + 0.3, 0.22, d + 0.3), c: '#ffffff', at: [x, y + 0.61, z] }, { g: box(w + 0.55, 0.18, d + 0.55), c: '#ffffff', at: [x, y + 0.81, z] })
  for (let i = -w / 2 + 0.2; i < w / 2 - 0.1; i += 0.42) p.push({ g: box(0.2, 0.22, 0.2), c: '#ffffff', at: [x + i, y + 0.42, z + d / 2 + 0.08] })
}
function gablet(w: number, h: number, d: number): BufferGeometry {
  const P: number[] = [], a = [-w / 2, 0], b = [w / 2, 0], c = [0, h], f = d / 2
  P.push(...a, f, ...b, f, ...c, f)
  for (const [p, q] of [[b, c], [c, a], [a, b]]) P.push(...p, f, ...p, -f, ...q, -f, ...p, f, ...q, -f, ...q, f)
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.computeVertexNormals(); return g
}
const pediment = (p: Part[], x: number, y: number, z: number, w: number, h: number) => {
  p.push({ g: gablet(w, h, 0.5), c: '#cdbdb6', at: [x, y, z - 0.25] })
  const a = Math.atan2(h, w / 2), len = Math.hypot(h, w / 2) + 0.2
  for (const s of [-1, 1]) p.push({ g: box(len, 0.28, 1), c: '#ffffff', at: [x + s * w / 4, y + h / 2 + 0.12, z], turn: [0, 0, -s * a] })
  p.push({ g: rod(h * 0.2, h * 0.2, 0.25, 16), c: '#ffffff', at: [x, y + h * 0.36, z + 0.05], turn: [Math.PI / 2, 0, 0] })
}
/** A doorway: dark within, framed, with a lintel. */
const door = (p: Part[], dark: Part[], x: number, y: number, z: number, w: number, h: number) => {
  dark.push({ g: box(w, h, 0.1), c: '#140a07', at: [x, y + h / 2, z] })
  for (const s of [-1, 1]) p.push({ g: box(0.32, h, 0.5), c: '#ffffff', at: [x + s * (w / 2 + 0.16), y + h / 2, z + 0.1] })
  cornice(p, x, y + h, z + 0.1, w + 0.8, 0.5)
}

function treasury(p: Part[], dark: Part[]) {
  const Z = WZ - 0.9, back = WZ - 2.7
  // steps up from the sand
  for (let i = 0; i < 5; i++) p.push({ g: box(17.6 - i * 0.5, 0.25, 4.6 - i * 0.55), c: '#d8c8c0', at: [FX, 0.12 + i * 0.25, back + (4.6 - i * 0.55) / 2] })
  const Y = 1.25
  // the dim wall behind the porch, with its pilasters
  for (const x of [-7.6, -4.6, 4.6, 7.6]) p.push({ g: box(0.9, 8.6, 0.35), c: '#c8b8b2', at: [FX + x, Y + 4.3, back + 0.1] })
  for (const x of [-7.4, -4.6, -1.9, 1.9, 4.6, 7.4]) column(p, FX + x, Y, Z, 8.6, 0.56)
  door(p, dark, FX, Y, back + 0.16, 2.2, 4.4)
  for (const x of [-6, 6]) { door(p, dark, FX + x, Y, back + 0.16, 1.25, 2.4); pediment(p, FX + x, Y + 3.3, back + 0.4, 2.1, 0.7) }
  cornice(p, FX, Y + 8.6, back + 1.2, 16.4, 2.4); p.push({ g: box(16.2, 0.9, 2.3), c: '#e8dcd6', at: [FX, Y + 9.95, back + 1.2] })
  pediment(p, FX, Y + 10.4, Z, 8.6, 2.1)
  // upper storey: a round pavilion between two broken gables
  const U = Y + 12.8
  p.push({ g: box(16.4, 0.5, 2.6), c: '#f0e6e0', at: [FX, U - 0.25, back + 1.3] })
  for (const x of [-7.3, -4.7, 4.7, 7.3]) column(p, FX + x, U, Z - 0.2, 6, 0.4)
  for (const s of [-1, 1]) {
    cornice(p, FX + s * 6, U + 6, back + 1.2, 3.9, 2.3)
    const a = Math.atan2(1.5, 3.6)
    p.push({ g: gablet(3.8, 1.5, 0.45), c: '#cdbdb6', at: [FX + s * 6, U + 6.9, Z - 0.3], size: [1, 1, 1] }, { g: box(3.9, 0.22, 1), c: '#ffffff', at: [FX + s * 6, U + 8.45, Z - 0.3], turn: [0, 0, -s * a * 0.25] })
    p.push({ g: box(1.3, 4.4, 0.25), c: '#b8a8a2', at: [FX + s * 6, U + 2.6, back + 0.15] }, { g: rod(0.2, 0.36, 2.6, 8), c: '#e0d2ca', at: [FX + s * 6, U + 2, back + 0.55] }, { g: new SphereGeometry(0.28, 8, 6), c: '#e0d2ca', at: [FX + s * 6, U + 3.55, back + 0.55] })
  }
  for (let i = 0; i < 9; i++) { const a = -Math.PI / 2 + i / 8 * Math.PI; column(p, FX + Math.sin(a) * 2.5, U, back + 0.6 + Math.cos(a) * 2.1, 5.4, 0.3) }
  p.push({ g: rod(1.9, 1.9, 5.4, 20), c: '#c0b0aa', at: [FX, U + 2.7, back + 0.4] })
  p.push({ g: rod(2.9, 2.9, 0.55, 32), c: '#f6eee8', at: [FX, U + 5.68, back + 0.6] }, { g: rod(3.15, 3.15, 0.2, 32), c: '#ffffff', at: [FX, U + 6.05, back + 0.6] })
  p.push({ g: rod(0.45, 2.85, 2.1, 32), c: '#e6d8d0', at: [FX, U + 7.2, back + 0.6] }, { g: rod(0.55, 0.45, 0.4, 14), c: '#ffffff', at: [FX, U + 8.45, back + 0.6] })
  const urn = [[0.001, 0], [0.34, 0.05], [0.22, 0.3], [0.62, 0.8], [0.66, 1.05], [0.3, 1.45], [0.2, 1.6], [0.32, 1.72], [0.001, 2]].map(([x, y]) => new Vector2(x, y))
  p.push({ g: new LatheGeometry(urn, 18), c: '#f0e4dc', at: [FX, U + 8.6, back + 0.6] })
}

/** A tomb front on a side wall: pilasters, a gable and a door at the height of a person. */
function tombs(p: Part[], dark: Part[]) {
  for (const [s, z, w, h] of TOMBS) {
    const x = s * (width(z) + 0.9), own: Part[] = [], hole: Part[] = []
    for (const d of [-w / 2, -w / 4 - 0.1, w / 4 + 0.1, w / 2]) column(own, d, 0.5, 0, h * 0.68, 0.24)
    own.push({ g: box(w + 1, 0.25, 1.5), c: '#d8c8c0', at: [0, 0.12, 0.3] }, { g: box(w + 0.6, 0.25, 0.9), c: '#d8c8c0', at: [0, 0.37, 0] })
    cornice(own, 0, h * 0.68 + 0.5, -0.1, w + 0.5, 0.8); pediment(own, 0, h * 0.68 + 1.42, 0, w * 0.75, h * 0.18)
    door(own, hole, 0, 0.5, -0.2, 1.3, 2.3)
    const M = new Matrix4().makeTranslation(x, 0, z).multiply(new Matrix4().makeRotationY(-s * Math.PI / 2))
    for (const [to, from] of [[p, own], [dark, hole]] as const) for (const q of from) {
      const at = new Vector3(...(q.at ?? [0, 0, 0])).applyMatrix4(M), t = q.turn ?? [0, 0, 0]
      to.push({ ...q, at: [at.x, at.y, at.z], turn: [t[0], t[1] - s * Math.PI / 2, t[2]] })
    }
  }
  // small openings high up, long out of reach of any stair
  const r = rand(6)
  for (let i = 0; i < 16; i++) {
    const s = i % 2 ? -1 : 1, z = -6 - r() * 27, y = 9.5 + r() * 9, x = sideX(s, z, y) - s * 0.35, w = 0.6 + r() * 0.5
    if (flat(s, z, y) > 0) continue
    dark.push({ g: box(0.5, w * 1.6, w), c: '#1a0c08', at: [x + s * 0.2, y, z] })
    p.push({ g: box(0.75, 0.22, w + 0.5), c: '#d8c4ba', at: [x, y + w * 0.9, z] }, { g: box(0.8, 0.16, w + 0.3), c: '#d8c4ba', at: [x, y - w * 0.85, z] })
  }
}

const sandH = (x: number, z: number) => {
  // the drift lies against the walls, but is trodden flat before each tomb
  const tomb = Math.max(0, ...TOMBS.filter(t => t[0] === Math.sign(x) && Math.abs(x) > width(t[1]) - 5).map(t => smooth(t[2] / 2 + 2.6, t[2] / 2 + 0.8, Math.abs(z - t[1]))))
  return (0.3 * fbm(x * 0.09, z * 0.09, 4) - 0.05 + smooth(4, 0, width(z) - Math.abs(x)) * 0.8 + 0.05 * fbm(x * 0.7, z * 0.7, 3)) * (1 - tomb) + 0.02 * tomb
}

/** Iron bowls on stone posts, clay jars and small lanterns. */
function things(l: Land) {
  const p: Part[] = [], fire: Part[] = []
  for (const [x, y, z] of LAMPS.filter((_, i) => i !== 2)) {
    const g = sandH(x, z), base = Math.abs(z - WZ) < 3 ? 1.2 : g - 0.1
    p.push({ g: rod(0.11, 0.2, y - base - 0.3, 8), c: '#5a3626', at: [x, (y + base - 0.3) / 2, z] }, { g: rod(0.36, 0.14, 0.22, 10), c: '#241610', at: [x, y - 0.22, z] })
    fire.push({ g: new SphereGeometry(0.2, 8, 6), c: '#ff8a2a', at: [x, y + 0.03, z], size: [0.7, 1.7, 0.7] })
  }
  const jar = [[0.001, 0], [0.18, 0.02], [0.34, 0.3], [0.36, 0.55], [0.22, 0.82], [0.13, 0.9], [0.18, 0.98], [0.001, 0.98]].map(([x, y]) => new Vector2(x, y))
  for (const [x, z, s] of [[-5.6, -8.6, 1], [-6.3, -9.3, 0.7], [-3.8, -9.8, 0.55], [FX - 7.4, WZ + 3.3, 1.1], [FX + 7, WZ + 3.6, 0.85], [-14.2, -20, 0.9]] as const) p.push({ g: new LatheGeometry(jar, 14), c: '#8a4a2c', at: [x, sandH(x, z) - 0.06, z], size: [s, s, s] })
  l.add(solid(p), l.mat({ colors: true, side: DoubleSide, decl: LIGHT, uniforms: lampU(), frag: 'vec3 a=vC*(.7+.6*fb(vec2(vW.x+vW.z,vW.y)*7.)); c=shine(a,n,vW,.4);' }), undefined, { cast: true })
  // the tips of the flames lick to and fro
  l.add(solid(fire), l.mat({ colors: true, shape: 'float up=smoothstep(.45,1.,uv.y), ft=uT+floor(position.x*.7)*1.7; p.x+=up*(sin(ft*9.)*.035+sin(ft*5.3)*.05); p.y+=up*(vn(vec2(ft*7.,floor(position.x)))-.35)*.22;', frag: 'c=vC*(2.4+.6*sin(uT*7.+vW.x*3.)+.5*vn(vW.xy*9.+vec2(0.,-uT*3.)));' }))
}

/** One round: a flock of rock doves drops in through the gap, sweeps past the Treasury and climbs away. */
function doves(l: Land) {
  // body, tail and two wings in two joints; the bird looks along +x
  const P: number[] = [0.3, 0.02, 0, 0, 0.09, 0, -0.22, 0, 0, 0, -0.09, 0, 0, 0, 0.09, 0, 0, -0.09, -0.42, 0, 0.1, -0.42, 0, -0.1]
  const I: number[] = [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4, 0, 5, 1, 1, 5, 2, 2, 5, 3, 3, 5, 0, 2, 6, 7]
  for (const s of [-1, 1]) {
    const o = P.length / 3
    P.push(0.13, 0.02, s * 0.06, -0.12, 0.02, s * 0.06, 0.09, 0.02, s * 0.32, -0.15, 0.02, s * 0.32, -0.13, 0.02, s * 0.62)
    I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3, o + 2, o + 3, o + 4)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2))
  g.setIndex(I); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    // a curve from high on the right, down across the front and out high on the left; half way at second 20
    shape: `float ph=mod(uT-16.6,34.)-sd*1.3, k=clamp(ph/6.8,0.,1.), j=1.-k;
vec3 A=vec3(17.,29.,-25.),B=vec3(7.,3.,-21.),C=vec3(-5.,7.,-19.),D=vec3(-20.,29.,-15.);
vec3 go=A*j*j*j+B*3.*j*j*k+C*3.*j*k*k+D*k*k*k, fw=normalize((B-A)*j*j+(C-B)*2.*j*k+(D-C)*k*k);
vec3 rt=normalize(cross(fw,vec3(0.,1.,0.))), up=cross(rt,fw);
float z=abs(p.z), beat=uT*(17.+sd*5.)+sd*40., glide=smoothstep(.55,.9,sin(uT*1.3+sd*30.));
p.y+=mix(sin(beat)*z*.8+sin(beat-1.1)*max(z-.3,0.)*.5,z*.22,glide);
p=fw*p.x+up*p.y+rt*p.z; n=up;`,
    place: 'w+=go+vec3(sin(uT*1.7+sd*20.),cos(uT*1.3+sd*33.),0.)*.3; if(ph<0.||ph>6.8) w.y=-60.;',
    frag: 'c=mix(vec3(.012,.012,.02),vec3(.1,.095,.12),vK*vK)*(.8+.6*max(vN.y,0.));',
  })
  const r = rand(19), at: Matrix4[] = []
  for (let i = 0; i < 17; i++) { const s = 1.25 + r() * 0.35; at.push(new Matrix4().compose(new Vector3((r() - 0.5) * 5.5, (r() - 0.5) * 3.4, (r() - 0.5) * 5), new Quaternion(), new Vector3(s, s, s))) }
  l.many(g, m, at)
}

/** Sand on the move: low swirls carried over the forecourt, and now and then a thin fall of it off a ledge. */
function blown(l: Land) {
  const m = l.mat({
    side: DoubleSide, blend: true, noAir: true,
    // wide cards drift with the wind; the tall one stands still and pours
    shape: 'float tall=step(length(m[0].xyz),length(m[1].xyz)); vH=fract(uT/17.+m[3].z*.173);',
    place: 'w.x+=(1.-tall)*(vH-.5)*16.; vH=mix(vH,2.,tall);',
    frag: `vec2 q=vU, h=q*2.-1.; if(vH<1.5){
float f=fb(vec2(q.x*5.-uT*.7+vK*30.,q.y*2.4+vK*9.))*.7+fb(vec2(q.x*13.-uT*1.6,q.y*5.))*.3;
al=smoothstep(.36,.74,f)*max(0.,1.-dot(h,h))*smoothstep(0.,.3,vH)*smoothstep(1.,.7,vH)*.55; c=vec3(.62,.33,.19)*(uAmb+uSunC*.45); }
else { float t=mod(uT-13.,29.), down=1.-q.y; float on=smoothstep(down*1.6,down*1.6+.6,t)*smoothstep(down*1.6+9.,down*1.6+6.,t);
float x=h.x+sin(q.y*7.+uT*.7)*.12*down; float thread=max(0.,1.-abs(x)/(.07+down*.75));
float f=fb(vec2(x*6.,q.y*9.+uT*3.4))*.7+fb(vec2(x*14.,q.y*26.+uT*8.))*.3;
al=thread*smoothstep(.34,.7,f)*on*smoothstep(0.,.3,q.y)*smoothstep(1.,.97,q.y)*(1.-down*.45); c=vec3(.95,.66,.42)*(uAmb*.7+uSunC*.4); }`,
  })
  const card = (x: number, y: number, z: number, w: number, h: number) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion(), new Vector3(w, h, 1))
  let lip = -99
  for (let y = 4; y <= 19; y += 0.5) lip = Math.max(lip, backZ(-8.6, y))
  l.many(new PlaneGeometry(1, 1), m, [
    card(-8.6, 11, lip + 0.5, 2.6, 16),
    card(-7, 0.9, -19, 9, 1.9), card(5, 0.7, -11, 7, 1.5), card(-2, 1.2, -28, 12, 2.6), card(8, 1, -22, 9, 2), card(-4, 0.55, -5, 6, 1.1),
  ], { order: 6 })
}

/** The shaft itself, seen in the dust. */
function shaft(l: Land) {
  const along = SUN.clone(), across = new Vector3(1, 0, 0).addScaledVector(along, -along.x).normalize()
  const m = l.mat({
    side: DoubleSide, blend: true, add: true, noAir: true,
    frag: `vec2 q=vU; float f=fb(vec2(q.x*9.+vK*30.,q.y*1.4-uT*.012))*.7+fb(vec2(q.x*31.-uT*.03,q.y*3.))*.3; al=smoothstep(0.,.45,q.x)*smoothstep(1.,.55,q.x)*smoothstep(0.,.3,q.y)*smoothstep(1.,.5,q.y)*smoothstep(.3,.75,f)*.11; c=vec3(1.,.74,.46)*1.3;`,
  })
  m.blending = AdditiveBlending
  for (const [dx, dz, w] of [[-2.5, 3, 7], [3.5, 2, 8]] as const) {
    const g = new PlaneGeometry(w, 44), x = across, y = along, z = new Vector3().crossVectors(x, y)
    g.applyMatrix4(new Matrix4().makeBasis(x, y, z).setPosition(new Vector3(FX + 1 + dx, 14, WZ + dz).addScaledVector(along, 8)))
    l.add(g, m, undefined, { order: 8 })
  }
}

const scene: Build = {
  look: {
    sun: [SUN.x, SUN.y, SUN.z], sunCol: '#ffd2a2', sunPow: 2.6, disc: 0, glow: '#ffd0a0', glowPow: 0.2,
    top: '#6d8fc0', mid: '#aabbd4', hor: '#e6c4a8', sky: '#a58c98', ground: '#8a4a34', amb: 0.72,
    haze: [0.0042, 0.03, 0, 0.5], clouds: 0.4, cloudCol: '#f4ddc8', cloudDark: '#8a94b0',
    exposure: 1.05, dark: '#2c1c34', light: '#ffdcb4', tint: 0.22, sat: 0.9, contrast: 1.26, bloom: 0.45, rays: 0, vignette: 0.5,
  },
  shot: { from: [-1.5, 2.6, 13], to: [1.2, 9.6, -30], fov: 50, sway: [0.25, 0.07, 0.3] },
  make(l) {
    l.sky()
    const rockM = stone(l, false)
    for (const g of [side(-1), side(1), backWall()]) l.add(g, rockM, undefined, { cast: true })
    const p: Part[] = [], dark: Part[] = []
    treasury(p, dark); tombs(p, dark)
    l.add(solid(p), stone(l, true), undefined, { cast: true })
    l.add(solid(dark), l.mat({ colors: true, side: DoubleSide, decl: LIGHT, uniforms: lampU(), frag: 'c=vC*.6+vC*lamps(vW,n)*2.5;' }))

    const sand = l.mat({
      decl: LIGHT, uniforms: lampU(),
      frag: `vec2 q=vW.xz; float a=fb(q*.18), g=fb(q*2.4), e=vn(q*26.);
float rip=sin((q.x*.5+q.y)*9.+fb(q*.8)*9.); n=normalize(n+vec3(.5,0.,1.)*rip*.09*smoothstep(.4,.62,fb(q*.3+4.))); n=bend(n,q*2.2,.5);
vec3 b=mix(vec3(.3,.14,.085),vec3(.52,.28,.16),smoothstep(.3,.7,a))*(.8+.32*g+.16*e);
b=mix(b,vec3(.6,.4,.27),smoothstep(.58,.74,fb(q*.55+11.))*.5); b*=1.-.3*smoothstep(.9,.97,vn(q*6.));
c=shine(b,n,vW,0.);`,
    })
    l.add(field(-24, 24, WZ - 3, 18, 190, 220, sandH), sand, undefined, { cast: true })

    // fallen blocks and rubble at the feet of the walls, two drums of a lost column
    const r = rand(13), rubble: Matrix4[] = []
    for (let i = 0; i < l.n(520); i++) {
      const z = 12 - r() * 45, s = r() < 0.5 ? -1 : 1, x = s * (width(z) - 0.4 - r() * r() * r() * 6)
      if (TOMBS.some(t => t[0] === s && Math.abs(z - t[1]) < t[2] / 2 + 1) || Math.abs(x - FX) < 9.5 && z < WZ + 5) continue
      const k = 0.08 + r() * r() * r() * 1.1; rubble.push(place([x, sandH(x, z) + k * 0.2, z], r() * 6.3, k))
    }
    for (let i = 0; i < l.n(260); i++) { const x = (r() * 2 - 1) * 9, z = 11 - r() * r() * 38, k = 0.025 + r() * r() * r() * 0.22; rubble.push(place([x, sandH(x, z) + k * 0.2, z], r() * 6.3, k)) }
    l.many(boulder(7, 0.7, 14), rockM, rubble, { cast: true })
    const drum: Part[] = []
    for (const [x, z, turn, len] of [[8.4, -10, 0.5, 1.5], [10.1, -10.9, 0.2, 0.9], [7.4, -12.6, -0.7, 0.7]] as const) {
      const g = new CylinderGeometry(0.7, 0.72, len, 48, 8), q = g.attributes.position
      for (let i = 0; i < q.count; i++) {
        const a = Math.atan2(q.getZ(i), q.getX(i)), y = q.getY(i), k = 1 - 0.05 * Math.pow(Math.abs(Math.sin(a * 10)), 0.5) + 0.16 * fbm(a * 2 + x, y * 3, 4)
        q.setXYZ(i, q.getX(i) * k, y * (1 + 0.35 * fbm(a * 3, x, 3)), q.getZ(i) * k)
      }
      g.computeVertexNormals()
      drum.push({ g, c: '#d8c4ba', at: [x, sandH(x, z) + 0.46, z], turn: [0, turn, Math.PI / 2 + 0.06] })
    }
    l.add(solid(drum), stone(l, true), undefined, { cast: true })

    things(l)
    // dry desert grass in the corners
    grass(l, 2600, { root: '#3a2414', tip: '#a8894c', dry: '#c4a468', tall: 0.55, wide: 0.014, thru: 0.5 }, { near: 4, far: 28, h: sandH, seed: 4, power: 1, ok: (x, z) => Math.abs(x) > width(z) - 4.5 && fbm(x * 0.6, z * 0.6, 3) > 0.1 })
    shaft(l)
    blown(l)
    doves(l)
    flakes(l, 260, { kind: 'mote', a: '#ffd8a8', box: [14, 24, 12], at: [FX + 2, 12, WZ + 8], size: 0.03, fall: 0.05, drift: 0.08, power: 1.1 })
    l.shadow([0, 9, -20], 36, 3072)
  },
}
export default scene
