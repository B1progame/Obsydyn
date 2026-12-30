// A great frozen waterfall at the head of a snowy gorge at blue hour, a small cabin with warm windows below it.
import { BufferAttribute, BufferGeometry, ConeGeometry, DoubleSide, Matrix4, Vector3, Vector4, PlaneGeometry } from 'three'
import { boulder, box, fbm, field, mix, paint, rand, rgb, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { fir, flakes, mist, needles, place } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

const BZ = -74, FX = 6, LIP = 31
const CAB: V3 = [11.5, 1.05, -28], TURN = 0.36

/** A sheet of rows and columns bent into any form. */
function sheet(nu: number, nv: number, f: (u: number, v: number) => V3, flip = false): BufferGeometry {
  const P = new Float32Array((nu + 1) * (nv + 1) * 3), U = new Float32Array((nu + 1) * (nv + 1) * 2), I: number[] = []
  for (let j = 0, k = 0, q = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const p = f(i / nu, j / nv); P[k++] = p[0]; P[k++] = p[1]; P[k++] = p[2]; U[q++] = i / nu; U[q++] = j / nv
    if (i < nu && j < nv) { const a = j * (nu + 1) + i, b = a + nu + 1; if (flip) I.push(a, b, a + 1, a + 1, b, b + 1); else I.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

// ---------------------------------------------------------------- rock walls: broken columns and ledges that hold snow
const relief = (a: number, y: number) => {
  // slanting, broken ledges: each one fades in and out along the wall
  const band = y * 0.16 + a * 0.022 + 3.4 * fbm(a * 0.05, y * 0.045, 4), step = smooth(0.6, 0.95, band - Math.floor(band)) * smooth(-0.15, 0.35, fbm(a * 0.09 + 11, y * 0.12, 3))
  const block = smooth(-0.04, 0.04, fbm(a * 0.19 + fbm(y * 0.2, a * 0.1, 2), y * 0.05 + 5, 3))
  return 5 * (ridged(a * 0.085, y * 0.024, 5) - 0.45) + 2.6 * (ridged(a * 0.24 + 7, y * 0.085, 5) - 0.45) + 1.1 * block + 0.9 * fbm(a * 0.6, y * 0.45, 4) - step * 1.9
}
const width = (z: number) => mix(31, 19, smooth(-5, -70, z)) + 3.5 * fbm(z * 0.05, 4, 3)
const top = (a: number) => 37 + 8 * fbm(a * 0.045, 9, 4)
/** side -1 left, 1 right: up the wall to the rim, then back over the snowfield above it. */
const side = (s: number) => sheet(200, 120, (u, v) => {
  const z = mix(14, BZ - 6, u), H = top(z + s * 40), t = v / 0.78
  if (t <= 1) { const y = -1.5 + t * (H + 1.5); return [s * (width(z) + y * 0.17 - relief(z + s * 100, y)), y, z] }
  const o = (v - 0.78) / 0.22, x = width(z) + H * 0.17 - relief(z + s * 100, H)
  return [s * (x + o * o * 46), H + Math.sin(o * 2.2) * 5 + fbm(z * 0.1, o * 4, 3) * 2.5 * o, z]
}, s > 0)
const lip = (x: number) => mix(top(x * 1.3 + 13), LIP, smooth(13, 6, Math.abs(x - FX)))
const wallZ = (x: number, y: number) => BZ + relief(x + 300, y) * 0.9 - y * 0.08
const head = () => sheet(200, 120, (u, v) => {
  const x = mix(-34, 34, u), H = lip(x), t = v / 0.8
  if (t <= 1) { const y = -1.5 + t * (H + 1.5); return [x, y, wallZ(x, y)] }
  const o = (v - 0.8) / 0.2
  return [x, H + o * 3 + fbm(x * 0.1, o * 5, 3) * 2 * o, wallZ(x, H) - o * o * 40]
})

// ---------------------------------------------------------------- the ice
/** Where the face of the fall stands: it swells forward in steps. */
const face = (x: number, y: number) => wallZ(x, y) + 1.6 + 1.5 * smooth(19, 17.5, y) * smooth(11, 17, y) + 3.2 * smooth(10, 7, y) + 3 * smooth(4, 0, y)
/** Many fluted columns and hanging icicles joined into one body. */
function icefall(seed: number): BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = [], r = rand(seed), K = 9
  const column = (x0: number, y0: number, y1: number, rad: number, fwd: number, point: boolean) => {
    const N = Math.max(6, Math.round((y0 - y1) * 1.7)), base = P.length / 3, ph = r() * 9
    for (let j = 0; j <= N; j++) {
      const t = j / N, y = mix(y0, y1, t), x = x0 + (x0 - FX) * 0.3 * t * t + fbm(y * 0.22 + ph, x0, 3) * 0.7
      const end = point ? Math.pow(1 - t, 0.75) : 1 + 0.9 * Math.pow(t, 5)
      const R = rad * end * (0.8 + 0.45 * Math.abs(Math.sin(y * 1.7 + ph + Math.sin(y * 0.6)))) * (1 + 0.3 * fbm(y * 1.3, ph, 3)) * smooth(0, 0.05, t + 0.01)
      const z = face(x, y) + fwd
      for (let k = 0; k <= K; k++) {
        const a = k / K * Math.PI * 2, f = 1 + 0.22 * Math.sin(a * 3 + ph + y * 0.5)
        P.push(x + Math.cos(a) * R * f, y + Math.sin(a * 2 + ph) * R * 0.25, z + Math.sin(a) * R * f); U.push(k / K, t)
        if (j && k < K) { const o = base + (j - 1) * (K + 1) + k; I.push(o, o + K + 1, o + 1, o + 1, o + K + 1, o + K + 2) }
      }
    }
  }
  // the main curtain, then thinner flutes in front of it
  for (let i = 0; i < 34; i++) { const x = FX - 6.2 + i / 33 * 12.4 + (r() - 0.5) * 0.5; column(x, lip(x) + 0.3, -0.6, 0.5 + r() * 0.5, -0.5, false) }
  for (let i = 0; i < 90; i++) { const x = FX + (r() - 0.5) * 14, y0 = r() < 0.4 ? LIP : 6 + r() * 25; column(x, y0, Math.max(-0.5, y0 - 4 - r() * 18), 0.14 + r() * r() * 0.45, 0.25 + r() * 0.4, r() < 0.55) }
  // fringes of icicles under each step
  for (const [y, n, len] of [[LIP, 70, 5], [18.2, 90, 4], [9, 80, 3]]) for (let i = 0; i < n; i++) { const x = FX + (r() - 0.5) * (15 + (LIP - y) * 0.2); column(x, y - r() * 0.8, y - 1 - r() * r() * len * 1.6, 0.09 + r() * 0.2, 0.55 + r() * 0.5, true) }
  // the narrow side strands
  for (let i = 0; i < 14; i++) { const x = FX - 11.5 + r() * 2.2, y0 = 20 + r() * 9; column(x, y0, y0 - 6 - r() * 14, 0.15 + r() * 0.35, 0.6, true) }
  // cauliflower mounds where the water struck
  for (let i = 0; i < 46; i++) { const x = FX + (r() - 0.5) * 16, h = 1 + r() * 4.5 * Math.max(0.1, 1 - Math.abs(x - FX) / 9); column(x, h, -0.6, 0.5 + r() * 0.9, 0.3 + r() * 2.2 * (1 - h / 7), false) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}
const ice = (l: Land) => l.mat({
  side: DoubleSide,
  frag: `float a=fb(vec2(vW.x*1.7,vW.y*.22)), b=fb(vec2(vW.x*6.,vW.y*.9)), d=fb(vW.xy*.22+4.), g=fb(vec2(vW.x+vW.z,vW.y)*4.);
n=normalize(n+vec3(b-.5,(g-.5)*.8,0.)*.7);
c=mix(vec3(.035,.12,.17),vec3(.3,.46,.55),smoothstep(.3,.68,a)); c=mix(c,vec3(.55,.6,.62),smoothstep(.52,.72,d*.7+b*.4));
c=mix(c,c*vec3(.9,.82,.6),smoothstep(.6,.78,fb(vec2(vW.x*.5,vW.y*.08)+20.))*.5);
c=mix(c,vec3(.72,.76,.82),smoothstep(.45,.85,n.y+(g-.5)*.5));
vec3 V=normalize(cameraPosition-vW), R=reflect(-V,n); float F=pow(1.-max(dot(n,V),0.),3.);
c=lit(c,n,vW,.3,.8); c+=vec3(.55,.75,.95)*smoothstep(.72,.92,vn(vec2(vW.x*3.6,vW.y*2.2)))*pow(max(sin(vW.x*.19+vW.y*.11-uT*.42),0.),18.)*.55; c+=vec3(.01,.05,.075)*(.4+a)*(1.-F); c+=skyBase(normalize(vec3(R.x,abs(R.y),R.z)))*F*.35+vec3(.6,.7,.85)*pow(max(dot(R,uSun),0.),30.)*.3*smoothstep(.45,.75,g);`,
})

// ---------------------------------------------------------------- the valley floor
const stream = (z: number) => FX * smooth(-26, -66, z) - 1 + 4.5 * Math.sin(z * 0.075 + 0.9)
const ground = (x: number, z: number) => {
  const d = Math.abs(x - stream(z)) + 1.8 * fbm(x * 0.12, z * 0.12, 3), w = mix(3.4, 8, smooth(-52, -66, z))
  const bank = -0.55 + smooth(w - 1, w + 2.2, d) * (1.2 + 0.7 * fbm(x * 0.09 + 3, z * 0.09, 4)) + 0.12 * fbm(x * 0.6, z * 0.6, 3) + Math.max(0, d - 14) * 0.13
  const flat = 1 - smooth(4.5, 7.5, Math.hypot(x - CAB[0], z - CAB[2]))
  return mix(bank, CAB[1], flat)
}

function cabin(l: Land) {
  const W = 5.2, D = 4.2, H = 2.55, p: Part[] = [], r = rand(31)
  const tones = ['#80593c', '#8f6847', '#6e4c34', '#9a7250']
  for (let i = 0; i < 9; i++) {
    const y = 0.16 + i * 0.29, c = () => tones[(r() * 4) | 0]
    for (const s of [-1, 1]) {
      p.push({ g: rod(0.155, 0.155, W + 0.5, 10), c: c(), at: [0, y, s * D / 2], turn: [0, 0, Math.PI / 2] })
      if (i < 8) p.push({ g: rod(0.155, 0.155, D + 0.5, 10), c: c(), at: [s * W / 2, y + 0.14, 0], turn: [Math.PI / 2, 0, 0] })
    }
  }
  // gable boards
  for (const s of [-1, 1]) for (let i = 0; i < 17; i++) { const z = -D / 2 + (i + 0.5) * D / 17, h = 1.45 * (1 - Math.abs(z) / (D / 2)) + 0.1; p.push({ g: box(0.09, h, D / 17 - 0.015), c: tones[i % 4], at: [s * W / 2, H + h / 2, z] }) }
  // roof: two boarded halves that meet at the ridge and hang well over
  const slope = Math.atan2(1.55, D / 2), len = Math.hypot(1.55, D / 2) + 0.55
  for (const s of [-1, 1]) {
    const cz = s * (Math.cos(slope) * len / 2), cy = H + 1.62 - Math.sin(slope) * len / 2
    p.push({ g: box(W + 1.1, 0.12, len), c: '#33241a', at: [0, cy, cz], turn: [s * slope, 0, 0] })
    for (const x of [-W / 2 - 0.55, W / 2 + 0.55]) p.push({ g: box(0.09, 0.22, len), c: '#43301f', at: [x, cy, cz], turn: [s * slope, 0, 0] })
  }
  // door, its frame and two small windows
  const F = D / 2 + 0.16
  p.push({ g: box(1.18, 2.16, 0.08), c: '#c8a67c', at: [-0.95, 1.07, F] }, { g: box(0.96, 2.02, 0.08), c: '#a8764a', at: [-0.95, 1.01, F + 0.03] }, { g: box(0.05, 0.16, 0.06), c: '#151515', at: [-0.6, 1.05, F + 0.1] })
  for (let i = 1; i < 4; i++) p.push({ g: box(0.015, 1.98, 0.02), c: '#2e1f13', at: [-1.43 + i * 0.24, 1.01, F + 0.08] })
  const window_ = (x: number, y: number, z: number, turn: number, w: number, h: number) => {
    const c = Math.cos(turn), s = Math.sin(turn), at = (dx: number, dy: number, dz: number): V3 => [x + c * dx + s * dz, y + dy, z - s * dx + c * dz]
    p.push({ g: box(w + 0.2, h + 0.2, 0.1), c: '#3a281a', at: at(0, 0, 0), turn: [0, turn, 0] }, { g: box(w, h, 0.04), c: '#ff9a3c', at: at(0, 0, 0.055), turn: [0, turn, 0] })
    p.push({ g: box(0.045, h, 0.04), c: '#33241a', at: at(0, 0, 0.09), turn: [0, turn, 0] }, { g: box(w, 0.045, 0.04), c: '#33241a', at: at(0, 0, 0.09), turn: [0, turn, 0] }, { g: box(w + 0.3, 0.07, 0.18), c: '#c8d0dc', at: at(0, -h / 2 - 0.1, 0.06), turn: [0, turn, 0] })
  }
  window_(1.15, 1.45, F, 0, 0.95, 0.85)
  window_(-W / 2 - 0.17, 1.45, 0.2, -Math.PI / 2, 0.75, 0.8)
  p.push({ g: box(0.16, 0.24, 0.16), c: '#ff9a3c', at: [-0.12, 1.75, F + 0.12] }, { g: box(0.24, 0.05, 0.24), c: '#1c1c1e', at: [-0.12, 1.9, F + 0.12] }, { g: box(0.04, 0.04, 0.2), c: '#1c1c1e', at: [-0.12, 1.93, F] })
  // stone footing, door step, chimney and a woodpile
  p.push({ g: box(W + 0.25, 0.7, D + 0.25), c: '#4a4a4e', at: [0, -0.3, 0] }, { g: box(1.4, 0.18, 0.6), c: '#5a5a60', at: [-0.95, -0.02, F + 0.3] })
  for (let i = 0; i < 9; i++) p.push({ g: box(0.62 + (i % 3) * 0.03, 0.22, 0.58 + (i % 2) * 0.05), c: i % 2 ? '#55525a' : '#6a665f', at: [1.5, 2.9 + i * 0.22, -0.9], turn: [0, (i % 3 - 1) * 0.05, 0] })
  for (let j = 0; j < 5; j++) for (let i = 0; i < 9 - j; i++) p.push({ g: rod(0.11, 0.11, 0.7, 8), c: (i + j) % 3 ? '#8a6840' : '#5e432b', at: [W / 2 + 0.6, 0.11 + j * 0.19, -1.5 + i * 0.23 + j * 0.11], turn: [0, 0, Math.PI / 2] })
  const m = l.add(solid(p), paint(l, { wear: 0.45, scale: 7, rim: 0.5, extra: 'if(vC.r>.8&&vC.b<.2){ float f=vn(vW.xy*5.+vec2(0.,uT*.6)); c=vec3(2.3,1.05,.32)*(.6+.55*f); }' }), CAB, { cast: true })
  m.rotation.y = TURN; m.updateMatrix()
  // thick snow lying on the roof and chimney
  const snow = l.mat({ side: DoubleSide, frag: 'float g=fb(vW.xz*5.); n=normalize(n+vec3(g-.5,0.,fb(vW.xz*5.+9.)-.5)*.5); c=lit(vec3(.66,.72,.82)*(.92+.14*g),n,vW,.1,.5);' })
  const caps = [-1, 1].map(s => sheet(60, 14, (u, v) => {
    const x = (u - 0.5) * (W + 1.06), along = v * (len - 0.05), lump = 0.19 + 0.09 * fbm(x * 1.6 + s * 4, along * 1.6, 3)
    const edge = Math.min(1, Math.min(u, 1 - u) * 14, (1 - v) * 5 + 0.25)
    return [x, H + 1.66 - Math.sin(slope) * along + lump * Math.sqrt(edge) - (v > 0.999 ? 0.16 : 0), s * Math.cos(slope) * along]
  }, s < 0))
  for (const g of [...caps, boulder(2, 0.5, 14).scale(0.45, 0.3, 0.45).translate(1.5, 4.9, -0.9)]) { const c = l.add(g, snow, CAB, { cast: true }); c.rotation.y = TURN; c.updateMatrix() }
  // smoke, drifting with the same light wind as the snow
  const world = (x: number, y: number, z: number): V3 => [CAB[0] + x * Math.cos(TURN) + z * Math.sin(TURN), CAB[1] + y, CAB[2] - x * Math.sin(TURN) + z * Math.cos(TURN)]
  const q = rand(2), at: Matrix4[] = []
  for (let i = 0; i < l.n(60); i++) at.push(new Matrix4().makeTranslation(q(), q(), q()))
  const smoke = l.mat({
    blend: true, side: DoubleSide, noAir: true, uniforms: { sA: { value: new Vector3(...world(1.5, 5, -0.9)) } }, decl: 'uniform vec3 sA;',
    place: `vec3 s0=m[3].xyz; float age=fract(s0.x+uT*.07); vec3 c0=sA+vec3(age*age*3.6+sin(age*9.+s0.y*6.)*age*.5,age*5.2,(s0.z-.5)*age*1.6); float z=.22+age*1.35; vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x+up*position.y)*z; vN=vec3(0.,1.,0.); vH=age; vK=s0.y;`,
    frag: 'vec2 q=vU*2.-1.; float f=fb(q*2.+vK*31.); float d=length(q)+(f-.5)*1.1; al=smoothstep(1.,.1,d)*smoothstep(0.,.06,vH)*(1.-vH)*.42; if(al<.01) discard; c=vec3(.2,.23,.3)*(.8+.5*f); c=air(c,vW);',
  })
  l.many(new PlaneGeometry(2, 2), smoke, at, { order: 6 })
  return world
}

/** Snow blows off the lip all the time; once a round a slab of it lets go, pours down the ice and bursts below. */
function slough(l: Land) {
  const r = rand(19), M: Matrix4[] = []
  const add = (kind: number, n: number) => { for (let i = 0; i < n; i++) M.push(new Matrix4().makeTranslation(r(), r(), r()).multiply(new Matrix4().makeScale(kind + 1, 1, 1))) }
  add(0, l.n(46)); add(1, l.n(150)); add(2, l.n(44))
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, side: DoubleSide, noAir: true, decl: 'varying float vA;',
    place: `vec3 s0=m[3].xyz; float kind=length(m[0].xyz)-1.; float t=mod(uT+10.,37.); float z, sx=1., sy=1.; vec3 c0; vA=0.;
if(kind<.5){ float per=5.+s0.z*4., ph=fract(uT/per+s0.y); float x=${FX.toFixed(1)}-7.+s0.x*14.; c0=vec3(x+ph*(2.+3.*s0.z), ${(LIP - 0.6).toFixed(1)}+s0.z*.8+ph*(1.6-5.5*ph), ${(BZ + 2.6).toFixed(1)}+ph*1.8); z=.3+ph*1.3; sx=2.3; sy=.6; vA=sin(ph*3.1416)*.36*smoothstep(.45,.8,vn(vec2(uT*.22+s0.x*2.3,s0.x*9.))); }
else if(kind<1.5){ float e=t-s0.y*s0.y*1.7; float y=${LIP.toFixed(1)}+.5-e*e*(3.6-1.1*s0.z)-e*1.5; float x=${(FX - 2.5).toFixed(1)}+(s0.x-.5)*(1.6+max(e,0.)*1.8)+sin(y*.35+s0.z*3.)*.5;
  c0=vec3(x, max(y,.6), ${(BZ + 5.5).toFixed(1)}-y*.1+3.2*smoothstep(10.,7.,y)+3.*smoothstep(4.,0.,y)+s0.z); z=.3+max(e,0.)*.42*(.6+s0.z); sy=1.9; vA=step(0.,e)*smoothstep(.6,3.,y)*.62; }
else { float e=t-2.7-s0.y*1.1; float a=(s0.x-.5)*2.; float g=1.-exp(-max(e,0.)*.9);
  c0=vec3(${(FX - 2.5).toFixed(1)}+a*(1.+g*9.), 1.+s0.z*s0.z*5.*g-.25*max(e,0.), ${(BZ + 12).toFixed(1)}+s0.z*3.+g*4.*(1.-abs(a))); z=1.1+g*(1.6+1.8*s0.z); sy=.7; vA=smoothstep(0.,.5,e)*smoothstep(5.5,1.2,e)*.6; }
if(uT<.01) vA=0.; if(vA<=0.) c0.y=-60.;
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x*sx+up*position.y*sy)*z; vN=vec3(0.,1.,0.); vK=s0.x*31.+s0.y*7.;`,
    frag: `if(vA<.005) discard; vec2 q=vU*2.-1.; float f=fb(q*2.1+vK+vec2(0.,uT*.5)), g=fb(q*6.+vK*3.+vec2(0.,uT*1.1)); float d=length(q)+(f-.5)*1.2+(g-.5)*.6;
al=smoothstep(1.,.15,d)*smoothstep(1.,.7,length(q))*vA; if(al<.01) discard; c=mix(vec3(.19,.25,.39),vec3(.56,.64,.8),smoothstep(.3,.75,f*.6+vU.y*.45)); c=air(c,vW);`,
  }), M, { order: 7 })
}

/** A fox comes out of the trees to the water, stands and listens, and trots back. */
function fox(l: Land) {
  const Z = -15, X0 = -19, X1 = -8, y = Array.from({ length: 12 }, (_, i) => ground(mix(X0, X1, i / 11), Z))
  l.add(new PlaneGeometry(2.4, 1.6).translate(0, 0.62, 0), l.mat({
    blend: true, side: DoubleSide, noAir: true, uniforms: { uY: { value: y } },
    // round of 43 s: 8 in, 9 standing, 8 back; at second 20 it stands by the water
    decl: `uniform float uY[12]; float xt(){ return mod(uT+33.,43.); }
float gone(float t){ return clamp(t/8.,0.,1.)-clamp((t-17.)/8.,0.,1.); }
float smin(float a,float b){ float h=clamp(.5+.5*(b-a)/.035,0.,1.); return mix(b,a,h)-.035*h*(1.-h); }`,
    place: `float t=xt(); float k=gone(t); float i=k*11.; int a=int(min(floor(i),10.)); w.x+=${X0.toFixed(1)}+k*${(X1 - X0).toFixed(1)}; w.y+=mix(uY[a],uY[a+1],i-float(a))-.02; w.z+=${Z.toFixed(1)}; if(t>25.) w.y=-60.;`,
    frag: `float t=xt(); float walk=1.-smoothstep(7.4,8.2,t)*smoothstep(17.4,16.6,t); float face=t<16.8?1.:-1.;
vec2 p=(vU-.5)*vec2(2.4,1.6)+vec2(0.,.62); p.x*=face; float s=gone(t)*${(X1 - X0).toFixed(1)}/.62*6.2832;
float listen=(1.-walk)*smoothstep(9.,9.8,t)*smoothstep(12.6,11.8,t), sniff=(1.-walk)*smoothstep(13.,14.,t)*smoothstep(16.2,15.4,t);
float d=9.;
#define CAP(A,B,R0,R1) { vec2 pa=p-(A), ba=(B)-(A); float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); d=smin(d,length(pa-ba*h)-mix(R0,R1,h)); }
float bob=walk*.014*sin(s*2.);
CAP(vec2(-.24,.43+bob),vec2(.2,.45+bob),.125,.14);
vec2 hd=mix(mix(vec2(.45,.63),vec2(.47,.72),listen),vec2(.55,.2),sniff)+vec2(0.,bob);
CAP(vec2(.22,.47+bob),hd,.095,.07);
vec2 nose=hd+mix(vec2(.2,-.05),vec2(.09,-.17),sniff); CAP(hd,nose,.075,.014);
vec2 e1=hd+vec2(-.04,.055), e2=hd+vec2(.035,.06); CAP(e1,e1+vec2(-.025,.12+.02*listen),.04,.004); CAP(e2,e2+vec2(.02,.12+.02*listen),.04,.004);
float legs=9.;
for(int i=0;i<4;i++){ float fr=i<2?1.:0., ph=s+(i==0?0.:i==1?3.14:i==2?3.6:.45); vec2 top=vec2(fr>0.?.19:-.23,.4+bob);
  vec2 foot=vec2(top.x+walk*.17*sin(ph)+(i==1||i==3?.055:-.02),.02+walk*.09*max(cos(ph),0.)); vec2 knee=mix(top,foot,.55)+vec2(fr>0.?.012:-.06,0.);
  vec2 pa=p-top, ba=knee-top; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); legs=min(legs,length(pa-ba*h)-mix(.05,.028,h)); pa=p-knee; ba=foot-knee; h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); legs=min(legs,length(pa-ba*h)-mix(.027,.022,h)); }
float body=d; d=9.;
float sway=sin(uT*1.7)*.02+walk*sin(s)*.02;
vec2 t0=vec2(-.3,.45+bob), t1=vec2(-.55,.36+sway), t2=vec2(-.78,.34+sway*2.+.06*listen); CAP(t0,t1,.06,.11); CAP(t1,t2,.11,.025);
float tail=d; d=min(min(body,tail),legs);
float aa=fwidth(p.x)*.8; float a_=smoothstep(aa,-aa,d);
float sh=(1.-smoothstep(.3,1.,length((p-vec2(-.05,.015))/vec2(.55,.06))))*.5;
vec3 fur=vec3(.5,.17,.04)*(.8+.4*vn(p*40.));
fur=mix(fur,vec3(.55,.55,.55),smoothstep(.03,-.03,p.y-.4-bob+.1*smoothstep(.2,.5,p.x))*step(body,min(tail,legs))*step(.05,p.x));
fur=mix(fur,vec3(.7,.72,.75),smoothstep(-.64,-.72,p.x)*step(tail,body));
if(legs<min(body,tail)-.005) fur=mix(vec3(.02,.012,.01),fur,smoothstep(.22,.36,p.y));
if(length(p-nose)<.028) fur=vec3(.008);
vec3 lightc=uAmb*.75+uSunC*(.12+.3*smoothstep(.3,.75,p.y))+vec3(.05);
fur*=lightc; fur+=vec3(.12,.15,.22)*smoothstep(-.03,-.003,d)*smoothstep(.3,.55,p.y);
float fade=smoothstep(0.,1.,t)*smoothstep(25.,24.,t);
al=max(a_,sh)*fade; if(al<.01) discard; c=air(mix(vec3(.05,.08,.15),fur,a_),vW);`,
  }), [0, 0, 0], { order: 5 })
}

const scene: Build = {
  look: {
    sun: [0.55, 0.42, 0.5], sunCol: '#b4c6ec', sunPow: 1.7, disc: 0, glow: '#9a8ea8', glowPow: 0.25,
    top: '#1f3358', mid: '#4d6890', hor: '#96a8c0', sky: '#6d8cc4', ground: '#3a4a68', amb: 1.0,
    haze: [0.0048, 0.025, 0, 0.82], clouds: 0.62, cloudCol: '#b9aab6', cloudDark: '#31476c', cloudScale: 1.3, stars: 0.5,
    exposure: 1.05, dark: '#172a4c', light: '#e4e8f4', tint: 0.22, sat: 0.74, contrast: 1.28, bloom: 0.45, rays: 0, vignette: 0.42,
  },
  shot: { from: [-1.5, 4.6, 12], to: [1.8, 11.4, -58], fov: 47, sway: [0.3, 0.1, 0.25] },
  make(l) {
    // northern lights standing slowly over the gorge
    l.sky(`float az=atan(d.x,-d.z); float fold=az*3.+.5*sin(az*5.+uT*.09)+fb(vec2(az*2.+uT*.012,uT*.03))*2.2;
float hh=(up-.29-.05*sin(fold*1.3+uT*.07))/.2; float rays=.35+.65*vn(vec2(fold*9.+uT*.11,uT*.13))*(.6+.8*vn(vec2(fold*27.-uT*.19,3.)));
float band=smoothstep(-.06,.12,hh)*exp(-max(hh,0.)*2.3), pulse=.45+.75*vn(vec2(az*2.-uT*.07,uT*.06));
c+=mix(vec3(.03,.34,.19),vec3(.1,.06,.26),smoothstep(.1,.9,hh))*band*rays*pulse*.55;`)
    const cliff = rock(l, {
      rock: '#5e5d60', dark: '#1d1e22', snow: '#c4cfe0', snowAt: -5, scale: 0.3, bump: 1.8, rim: 0.2,
      extra: 'c*=.78+.44*smoothstep(.32,.68,fb(vec2((vW.x+vW.z)*.9,vW.y*.07))); float fr=smoothstep(.55,.75,fb(vec2(vW.x+vW.z,vW.y*.6)*.45+13.))*.45; c=mix(c,uAmb*.28,fr*(1.-sn));',
    })
    for (const g of [side(-1), side(1), head()]) l.add(g, cliff, undefined, { cast: true })
    l.add(icefall(4), ice(l), undefined, { cast: true })

    // small icicles hanging from the ledges of the side walls
    const r = rand(9), frost = l.mat({ side: DoubleSide, frag: 'c=mix(vec3(.12,.24,.33),vec3(.5,.6,.68),vK); c=lit(c,n,vW,.5,1.); c+=vec3(.01,.04,.06);' })
    const hang: Matrix4[] = []
    for (let i = 0; i < l.n(80); i++) {
      const s = r() < 0.5 ? -1 : 1, z = -8 - r() * 62, y0 = 4 + r() * 24, many = 3 + r() * 9
      for (let k = 0; k < many; k++) { const zz = z + k * 0.28, y = y0 + fbm(zz * 0.3, y0, 2) * 0.6, len = 0.3 + r() * r() * 1.6; hang.push(place([s * (width(zz) + y * 0.17 - relief(zz + s * 100, y) - 0.15), y - len / 2, zz], r() * 6, [0.07 + len * 0.035, len, 0.07 + len * 0.035])) }
    }
    l.many(new ConeGeometry(1, 1, 6).rotateX(Math.PI), frost, hang)

    l.sea(0, { deep: '#0a151f', wave: 0.12, scale: 1.4, mirror: 0.9, glint: 0 })
    const lamp = new Vector4(CAB[0] + Math.sin(TURN) * 3.4, CAB[1] + 0.9, CAB[2] + Math.cos(TURN) * 3.4, 1)
    const snowM = l.mat({
      decl: 'uniform vec4 uL;', uniforms: { uL: { value: lamp } },
      frag: `vec2 p=vW.xz; float a=fb(p*.35), g=fb(p*2.2), e=vn(p*14.);
n=bend(n,p*.55,.55); n=bend(n,p*3.,.2);
c=vec3(.56,.64,.77)*(.82+.25*a+.1*g); float wet=smoothstep(.28,-.02,vW.y+(g-.5)*.2); c=mix(c,vec3(.05,.08,.12),wet*.85);
float steep=smoothstep(.8,.6,n.y); c=mix(c,vec3(.09,.1,.13),steep*.5);
c=lit(c,n,vW,.08,.25); c+=step(.985,e)*vec3(.12,.15,.2);
float d=length((vW-uL.xyz)*vec3(1.,1.6,1.)); c+=vec3(.85,.38,.11)*(1.-wet)/(1.+d*d*.32)*.8;`,
    })
    l.add(field(-46, 46, BZ - 2, 16, 250, 260, ground), snowM, undefined, { cast: true })
    cabin(l)
    // footprints from the door down to the water
    const print = l.mat({ blend: true, frag: 'float d=length((vU-.5)*2.); al=smoothstep(1.,.5,d)*.55; if(al<.01) discard; c=vec3(.07,.1,.17);' })
    const steps: Matrix4[] = [], pg = new PlaneGeometry(1, 1); pg.rotateX(-Math.PI / 2)
    for (let i = 0; i < 22; i++) {
      const t = i / 21, x = mix(CAB[0] - 2.2, stream(-20) + 4.4, t) + Math.sin(t * 6) * 0.7 + (i % 2) * 0.24, z = mix(CAB[2] + 3.4, -19, t)
      steps.push(place([x, ground(x, z) + 0.07, z], -0.9, [0.2, 1, 0.34]))
    }
    l.many(pg, print, steps)

    // snowy boulders along the water
    const stone = rock(l, { rock: '#4a4e5a', dark: '#1b1f29', snow: '#c4cfe0', snowAt: -5, scale: 1.6, bump: 1.6, rim: 0.4 })
    const stones: Matrix4[] = []
    for (let i = 0, tries = 0; i < 90 && tries < 4000; tries++) {
      const z = 8 - r() * 70, x = stream(z) + (r() < 0.5 ? -1 : 1) * (3 + r() * 3.5); if (Math.hypot(x - CAB[0], z - CAB[2]) < 5) continue
      const s = 0.25 + r() * r() * 1.3; i++; stones.push(place([x, ground(x, z) + s * 0.12, z], r() * 6, s))
    }
    l.many(boulder(5, 0.65, 18), stone, stones, { cast: true })

    // snow-laden firs: a few close by, stands along the walls and on the rim
    const green = needles(l, '#24382f', '#0a1216', { snow: '#b9c6da', rim: 0.6 }), near: Matrix4[] = [], far: Matrix4[] = []
    for (const [x, z, s] of [[-15.5, -6, 9], [-19, -13, 12], [-13, -20, 7], [-18, -28, 10], [19, -20, 9], [17.5, -34, 11], [-11.5, -2, 3.2], [15, -10, 5.5], [20, -44, 8]] as const) near.push(place([x, ground(x, z) - 0.25, z], r() * 6, [s, s, s]))
    for (let i = 0, tries = 0; i < l.n(130) && tries < 3000; tries++) {
      const z = 2 - r() * 72, s = r() < 0.5 ? -1 : 1, x = s * (width(z) - 3 - r() * r() * 11)
      if (Math.abs(x - stream(z)) < 8 || Math.abs(x - FX) < 11 && z < -55 || Math.hypot(x - CAB[0], z - CAB[2]) < 7) continue
      const h = 2.5 + r() * 5; i++; far.push(place([x, ground(x, z) - 0.2, z], r() * 6, h))
    }
    for (let i = 0; i < l.n(170); i++) {
      const s = i % 2 ? -1 : 1, z = 8 - r() * 82, H = top(z + s * 40), o = 0.08 + r() * 0.5
      far.push(place([s * (width(z) + H * 0.17 - relief(z + s * 100, H) + o * o * 46), H + Math.sin(o * 2.2) * 5 - 0.6, z], r() * 6, 3 + r() * 5))
    }
    for (let i = 0; i < 70; i++) { const x = -32 + r() * 64; if (Math.abs(x - FX) < 9) continue; far.push(place([x, lip(x) + 0.2, wallZ(x, lip(x)) - 2 - r() * 6], r() * 6, 3 + r() * 4)) }
    l.many(fir(5, 17, 13), green, near, { cast: true })
    l.many(fir(8, 11, 8), green, far, { cast: true })

    const peak = rock(l, { rock: '#44495c', dark: '#232b40', snow: '#aebbd2', snowAt: 40, scale: 0.05, bump: 1.6, rim: 0.2 })
    range(l, peak, { x0: -700, x1: 700, z: -520, depth: 140, high: 190, base: -10, seed: 6.3, nx: l.q ? 300 : 160 })
    mist(l, [{ at: [FX, 2.5, -61], w: 34, h: 6, a: 0.5 }, { at: [-6, 2, -46], w: 30, h: 4, a: 0.35 }], '#8496b4')
    flakes(l, 800, { kind: 'snow', a: '#c8d4ea', box: [44, 24, 40], at: [0, 10, -14], size: 0.035, fall: 0.8, drift: 0.35 })
    flakes(l, 26, { kind: 'snow', a: '#c8d4ea', box: [12, 8, 5], at: [0, 5, 5], size: 0.05, fall: 0.7, drift: 0.4, blur: 0.6 })
    slough(l)
    fox(l)
    l.shadow([0, 10, -42], 55, 3072)
  },
}
export default scene
