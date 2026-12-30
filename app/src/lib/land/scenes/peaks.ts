// Rose quartz: rose and mauve ridges over a sea of clouds at sunrise, a small monastery on a rock pillar, birds, a pine twig.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { box, fbm, field, noise, paint, rand, rgb, ridged, rock, rod, roof, smooth, solid, type Build, type Land, type Part } from '../kit'
import { bark, fir, flakes, grass, mist, needles, place, plumes, wood, type Grown, type Limb } from '../plants'
import { pagoda } from './sakura'
import { range } from './facets'

// the cloud sea: round heaps, three sizes
const billow = (x: number, z: number) => {
  const a = Math.abs(noise(x / 120, z / 120)), b = Math.abs(noise(x / 47 + 9, z / 47)), c = Math.abs(noise(x / 19 + 3, z / 19 + 7)), d = Math.abs(noise(x / 8 + 5, z / 8))
  return -10 + 16 * a + 10 * b + 4.5 * c + 1.4 * d + 7 * Math.max(0, fbm(x / 300, z / 300, 3))
}
// the crag the monastery stands on: a craggy column with ledges, wider towards the clouds
const PX = 36, PZ = -128, TOP = 27
// the floor of the levelled terrace
const F = TOP + 0.6
const radius = (y: number, a: number, seed: number) => {
  const d = (TOP - y) / (TOP + 16), cx = Math.cos(a), cz = Math.sin(a)
  return 12.9 * (1 + 0.95 * Math.pow(Math.max(0, d), 1.8)) * (1 + smooth(0, 0.16, d) * (0.34 * fbm(cx * 1.7 + seed, cz * 1.7 + y * 0.045, 4)
    + 0.3 * (ridged(a * 2.6 + seed * 3, y * 0.035, 4) - 0.45) + 0.13 * (ridged(a * 6 + seed, y * 0.19, 3) - 0.45)
    + 0.11 * smooth(0.35, 0.65, fbm(y * 0.21 + seed, cx * 0.8 + cz, 2) + 0.5)))
}
function crag(seed: number): BufferGeometry {
  const N = 110, M = 90, P: number[] = [], U: number[] = [], I: number[] = []
  for (let j = 0; j <= M + 1; j++) for (let i = 0; i <= N; i++) {
    const a = i / N * 6.28318, y = j > M ? TOP + 0.2 : -16 + (TOP + 16) * j / M, k = j > M ? 0 : radius(y, a % 6.28318, seed)
    P.push(Math.cos(a) * k, y, Math.sin(a) * k); U.push(i / N, j / M)
    if (i < N && j <= M) { const q = j * (N + 1) + i, t = q + N + 1; I.push(q, t, q + 1, q + 1, t, t + 1) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}
/** Small pines clinging to the ledges and the rim. */
function pines(l: Land) {
  const r = rand(12), at: Matrix4[] = []
  for (let i = 0; i < 90; i++) {
    const a = r() * 6.283, y = i < 26 ? TOP - r() * 0.8 : TOP - 2 - r() * r() * 24, k = radius(Math.min(y, TOP), a, 1) * (i < 26 ? 0.93 : 0.98), s = 1.2 + r() * r() * 2.6
    const x = Math.cos(a) * k, z = Math.sin(a) * k
    // keep the terrace and the stair free
    if ((i < 26 && Math.sin(a) > 0.25) || (Math.abs(x) < 12.5 && Math.abs(z) < 7.5 && y > TOP - 3) || (z > 0 && Math.abs(x) < 9 && y > 3)) continue
    at.push(place([PX + Math.cos(a) * k, y - 0.2, PZ + Math.sin(a) * k], r() * 6.28, [s * 1.25, s, s * 1.25], new Vector3(Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3)))
  }
  l.many(fir(4, 9, 12), needles(l, '#34303a', '#170c20', { rim: 0.35 }), at)
}

// the rock ledge at the lower left, close to the camera
const ledge = (x: number, z: number) => 24.75 - 0.2 * Math.max(0, x + 5.5) ** 1.5 - 0.5 * Math.max(0, -z - 9.5) ** 1.6 + 0.45 * fbm(x * 0.55, z * 0.55, 4) + 0.1 * fbm(x * 2.4, z * 2.4, 3)

/** One tuft of long needles around a short bit of twig, pointing up the y axis. */
function tuft(seed: number): BufferGeometry {
  const r = rand(seed), P: number[] = [], U: number[] = []
  for (let i = 0; i < 90; i++) {
    const a = r() * 6.283, up = 0.15 + r() * 0.85, out = Math.sqrt(1 - up * up * 0.8), L = 0.7 + r() * 0.35, y = r() * 0.35
    const d = new Vector3(Math.cos(a) * out, up, Math.sin(a) * out).normalize().multiplyScalar(L), s = new Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(0.012)
    P.push(-s.x, y, -s.z, s.x, y, s.z, d.x, y + d.y, d.z); U.push(0, 0, 1, 0, 0.5, 1)
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals(); return g
}
/** The pine twig hanging into the upper right corner. */
function twig(l: Land) {
  const r = rand(5), V = (x: number, y: number, z: number) => new Vector3(x, y, z)
  const limb = (p: Vector3[], a: number, b: number): Limb => ({ p, r: p.map((_, i) => a + (b - a) * i / (p.length - 1)) })
  const limbs = [
    limb([V(3.3, 28.15, -4), V(2.75, 27.83, -4.05), V(2.3, 27.72, -4.1), V(1.85, 27.52, -4.15), V(1.45, 27.5, -4.2), V(1.1, 27.58, -4.22)], 0.07, 0.012),
    limb([V(2.45, 27.75, -4.08), V(2.15, 27.45, -4), V(1.95, 27.28, -3.95), V(1.7, 27.22, -3.95)], 0.03, 0.008),
    limb([V(1.85, 27.52, -4.15), V(1.7, 27.72, -4.3), V(1.45, 27.82, -4.35)], 0.02, 0.006),
    limb([V(2.75, 27.83, -4.05), V(2.7, 27.45, -3.9), V(2.45, 27.2, -3.85), V(2.4, 26.98, -3.85)], 0.032, 0.008),
  ]
  const t: Grown = { limbs, tips: [] }
  l.add(wood(t), bark(l, '#5a3440', '#1c0e18', 1.8))
  const at: Matrix4[] = []
  for (const [k, { p }] of limbs.entries()) for (let i = k ? 1 : 2; i < p.length; i++) for (let j = 0; j < (i === p.length - 1 ? 4 : 2); j++) {
    const c = p[i].clone().lerp(p[i - 1], r() * 0.7), dir = p[i].clone().sub(p[i - 1]).normalize().add(V(r() - 0.5, r() - 0.35, (r() - 0.5) * 0.6).multiplyScalar(1.3)).normalize(), s = 0.2 + r() * 0.1
    at.push(new Matrix4().compose(c, new Quaternion().setFromUnitVectors(V(0, 1, 0), dir), V(s, s, s)))
  }
  const m = l.mat({
    side: DoubleSide, uniforms: { gA: { value: rgb('#5c6a5c') }, gB: { value: rgb('#221a2a') } }, decl: 'uniform vec3 gA,gB;',
    place: 'float e=uv.y*uv.y; w.y+=sin(uT*1.1+m[3].x*3.)*.012+e*sin(uT*2.+sd*30.)*.006; w.x+=e*sin(uT*1.4+sd*50.)*.008;',
    frag: 'c=mix(gB,gA,vU.y*(.4+.8*vK)); c=lit(c,normalize(n+vec3(0.,.7,0.)),vW,.5,0.); c+=uSunC*vec3(.35,.22,.2)*pow(vU.y,3.)*step(.55,vK)*.35;',
  })
  l.many(tuft(3), m, at)
}

function birds(l: Land) {
  const g = new BufferGeometry()
  const P = [0, 0, -0.16, 0, 0, 0.2, -0.55, 0.06, 0, 0, 0, -0.16, -0.55, 0.06, 0, -1.1, 0, 0.16, 0, 0, 0.2, 0, 0, -0.16, 0.55, 0.06, 0, 0.55, 0.06, 0, 0, 0, -0.16, 1.1, 0, 0.16]
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    shape: 'p.y+=abs(p.x)*sin(uT*(3.2+sd)+sd*40.)*.55;',
    place: 'w.x+=sin(uT*.05+sd*.8)*14.; w.y+=sin(uT*.21+sd*9.)*1.2;',
    frag: 'c=vec3(.045,.018,.04);',
  })
  const spots: [number, number, number, number][] = [[10, 38, -110, 1.1], [13.5, 40.5, -116, 0.9], [7, 42, -122, 0.8], [17, 36.5, -108, 0.7], [2, 37, -135, 0.9], [22, 45, -130, 0.75], [-4, 33, -150, 0.8]]
  l.many(g, m, spots.map(([x, y, z, s]) => place([x, y, z], 0.2, s * 1.5)))
}

/** Three cranes glide past the monastery once a round. */
function cranes(l: Land) {
  l.many(new PlaneGeometry(3.6, 3), l.mat({
    blend: true, side: DoubleSide, noAir: true,
    // round of 41 s, 19 of them in view; at second 20 they are by the pagoda
    decl: 'float kt(){ return mod(uT+29.,41.); }',
    place: 'float t=kt(); w.x+=-33.+t*3.7; w.y+=t*.1+sin(t*.55+sd*20.)*.55; if(t>19.) w.y=-60.;',
    frag: `vec2 p=(vU-.5)*vec2(3.6,3.); float t=uT+vK*11.; float glide=smoothstep(.2,.7,sin(t*.62)); float fl=mix(sin(t*5.2),.22,glide);
#define CAP(A,B,R0,R1) { vec2 pa=p-(A), ba=(B)-(A); float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); d=min(d,length(pa-ba*h)-mix(R0,R1,h)); }
float d=9.; CAP(vec2(-.35,0.),vec2(.25,.02),.09,.17); CAP(vec2(.25,.03),vec2(.95,.14),.065,.032); CAP(vec2(.95,.14),vec2(1.08,.14),.065,.05);
float body=d; d=9.; CAP(vec2(1.1,.14),vec2(1.34,.1),.028,.006); CAP(vec2(-.4,-.03),vec2(-1.25,-.1),.02,.012); float thin=d;
float tip=fl*1.15+.05, k=clamp(p.y/(abs(tip)<.08?.08:tip),0.,1.); float wx=mix(.02,-.42,k*k), ww=mix(.34,.09,k);
float wing=max(abs(p.x-wx)-ww*(1.-.18*step(.6,k)*abs(sin((p.x-wx)*34.))),max(-p.y*sign(tip),p.y*sign(tip)-abs(tip)));
float a_=min(min(body,thin),wing); float aa=fwidth(p.x)*.8; al=smoothstep(aa,-aa,a_); if(al<.01) discard;
vec3 white=vec3(.66,.54,.6)*(uAmb*.45+uSunC*.06)+uSunC*.16*smoothstep(-.07,-.008,a_); c=white;
if(wing<body) c=white*(tip>0.?.92:.72);
if(wing<body&&k>.62) c=vec3(.05,.03,.055);
if(thin<min(body,wing)) c=vec3(.08,.045,.05);
if(length(p-vec2(.96,.14))<.11&&body<.01&&p.x>.6) c=vec3(.05,.03,.05);
if(length(p-vec2(1.08,.19))<.045) c=vec3(.5,.05,.04);
c=air(c,vW);`,
  }), [[0, 30.6, -44], [-3.4, 32, -47], [-6, 29.4, -43]].map(([x, y, z]) => new Matrix4().makeTranslation(x, y, z)), { order: 6 })
}

/** Incense rising from the terrace, and shreds of cloud that drift along under the monastery. */
function drifting(l: Land) {
  const r = rand(33), M: Matrix4[] = []
  const add = (x: number, y: number, z: number, kind: number, k: number) => M.push(new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeScale(kind + 1, k + 0.001, 1)))
  for (let i = 0; i < 16; i++) add(PX + 3.2, F + 1.2, PZ + 4.5, 0, i / 16)
  for (let i = 0; i < 22; i++) add(-90 + r() * 180, 2 + r() * 7, -70 - r() * 120, 1, r())
  for (let i = 0; i < 7; i++) add(PX - 26 + r() * 52, 1.5 + r() * 6, PZ + 16 + r() * 8, 1, r())
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, side: DoubleSide, noAir: true, decl: 'varying float vKind;',
    place: `float kind=length(m[0].xyz)-1., k=length(m[1].xyz); vKind=kind; vec3 c0=m[3].xyz; vec2 z;
if(kind<.5){ float ph=fract(uT/17.+k); c0+=vec3(ph*ph*7.+ph*2.+sin(uT*.45+ph*11.)*.9*ph,ph*13.,0.); z=vec2(.3+ph*2.1); vH=smoothstep(0.,.07,ph)*smoothstep(1.,.3,ph)*.6; }
else { float per=55.+k*40., ph=fract(uT/per+k*7.3); c0.x+=(ph-.5)*60.; z=vec2(9.+k*9.,1.6+k*2.2); vH=sin(ph*3.1416)*.75; }
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+rt*position.x*z.x+up*position.y*z.y; vK=k*31.+m[3].x*.1; vN=vec3(0.,1.,0.);`,
    frag: `vec2 q=vU*2.-1.; float f=vKind<.5?fb(q*2.+vK+vec2(0.,-uT*.22)):fb(vec2(q.x*3.4-uT*.09,q.y*1.6)+vK); float d=length(q)+(f-.5)*1.4;
al=smoothstep(1.,.15,d)*smoothstep(1.,.7,length(q))*vH; if(al<.01) discard;
c=vKind<.5?mix(vec3(.5,.38,.52),vec3(.95,.74,.68),smoothstep(.3,.75,f)):mix(vec3(.4,.34,.52),vec3(.98,.72,.66),smoothstep(.3,.75,f*.5+vU.y*.6)); c=air(c,vW);`,
  }), M, { order: 5 })
}

type At = [number, number, number]
/** A hall with a plinth, door, windows and a swung roof; y 0 is the terrace floor. */
function hall(x: number, z: number, w: number, h: number, d: number): Part[] {
  const wall = '#86565a', wood = '#3a2430', stone = '#7c6870', glow = '#ffb45e', front = z + d / 2
  const p: Part[] = [
    { g: box(w + 0.8, 0.5, d + 0.8), c: stone, at: [x, 0.25, z] }, { g: box(w, h, d), c: wall, at: [x, h / 2 + 0.5, z] },
    { g: box(w + 0.16, 0.22, d + 0.16), c: wood, at: [x, h + 0.42, z] },
    { g: roof(w + 1.8, h * 0.72, 0.34, d + 1.8), c: '#2a1e2e', at: [x, h + 0.5, z] }, { g: box(w * 0.14, 0.24, d * 0.14), c: wood, at: [x, h * 1.72 + 0.52, z] },
    { g: box(1.2, 2.15, 0.08), c: wood, at: [x, 1.57, front + 0.02] }, { g: box(0.95, 1.95, 0.1), c: '#1c1018', at: [x, 1.47, front + 0.03] },
    { g: box(1.8, 0.25, 0.55), c: stone, at: [x, 0.125, front + 0.68] },
  ]
  for (const s of [-1, 1]) {
    p.push({ g: box(0.22, h, 0.22), c: wood, at: [x + s * w / 2, h / 2 + 0.5, front] })
    const wx = x + s * w * 0.31
    p.push({ g: box(w * 0.17 + 0.18, 1.18, 0.07), c: wood, at: [wx, 1.95, front + 0.02] }, { g: box(w * 0.17, 1, 0.1), c: glow, at: [wx, 1.95, front + 0.03] }, { g: box(0.07, 1, 0.14), c: wood, at: [wx, 1.95, front + 0.03] })
  }
  return p
}
function monastery(l: Land) {
  pagoda(l, [PX - 1, F + 0.33, PZ], 0.82, 4, { wall: '#7d3a3c', roof: '#2a1e2e', gold: '#d99d62' })
  const stone = '#776470', light = '#9a8288', wood = '#3a2430'
  const p: Part[] = [
    // the terrace: battered retaining walls sunk into the rock, with a coping
    { g: box(23, 4.5, 12.8), c: '#685562', at: [0, -5, 0] }, { g: box(22.4, 2.8, 12.3), c: stone, at: [0, -1.4, 0] }, { g: box(22.8, 0.3, 12.7), c: light, at: [0, -0.15, 0] },
    // the pagoda's door and its two steps
    { g: box(1.15, 1.55, 0.08), c: wood, at: [-1, 1.77, 1.9] }, { g: box(0.9, 1.4, 0.1), c: '#ffa850', at: [-1, 1.7, 1.91] },
    { g: box(2, 0.66, 0.5), c: light, at: [-1, 0.33, 3.1] }, { g: box(2, 0.33, 0.5), c: light, at: [-1, 0.165, 3.6] },
    // the paved way from the terrace to the head of the stair
    { g: box(2.2, 2, 7.2), c: stone, at: [0, -1.35, 9.6] },
    ...hall(6.9, -0.6, 5.2, 2.9, 3.8), ...hall(-7.7, 0, 3.2, 2.6, 2.8),
  ]
  // balustrade
  const rail = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 1.4), turn: At = [0, -Math.atan2(z1 - z0, x1 - x0), 0]
    for (let i = 0; i <= n; i++) p.push({ g: box(0.16, 1.05, 0.16), c: wood, at: [x0 + (x1 - x0) * i / n, 0.52, z0 + (z1 - z0) * i / n] })
    p.push({ g: box(len, 0.13, 0.14), c: wood, at: [(x0 + x1) / 2, 1.04, (z0 + z1) / 2], turn })
  }
  rail(-11.2, 6.1, -1.4, 6.1); rail(1.4, 6.1, 11.2, 6.1); rail(-11.2, -6.1, -11.2, 6.1); rail(11.2, -6.1, 11.2, 6.1)
  // the stair: two flights down the face of the crag into the clouds, each step bedded in the rock
  const way: [number, number][] = [[1.5708, F - 0.3], [2.3, 17], [0.85, 3]]
  for (let f = 0; f < 2; f++) {
    const [a0, y0] = way[f], [a1, y1] = way[f + 1], n = Math.round((y0 - y1) / 0.36)
    let last: At | undefined
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n, y = y0 + (y1 - y0) * i / n, k = radius(Math.min(y, TOP), a, 1) + 0.3, len = Math.abs(a1 - a0) * k / n * 1.35, turn: At = [0, Math.PI / 2 - a, 0]
      const x = Math.cos(a) * k, z = Math.sin(a) * k
      p.push({ g: box(len, 0.9, 2.6), c: i % 2 ? light : '#8d767e', at: [x, y - F - 0.45, z], turn })
      const out: At = [Math.cos(a) * (k + 1.2), y - F, Math.sin(a) * (k + 1.2)]
      if (i % 3 === 0) {
        p.push({ g: box(0.16, 1, 0.16), c: wood, at: [out[0], out[1] + 0.5, out[2]] })
        if (last) { const dx = out[0] - last[0], dy = out[1] - last[1], dz = out[2] - last[2], h = Math.hypot(dx, dz)
          p.push({ g: box(Math.hypot(h, dy), 0.11, 0.11), c: wood, at: [(out[0] + last[0]) / 2, (out[1] + last[1]) / 2 + 0.95, (out[2] + last[2]) / 2], turn: [0, -Math.atan2(dz, dx), Math.atan2(dy, h)] }) }
        last = out
      }
    }
  }
  // two stone lanterns at the gate of the terrace
  for (const s of [-1, 1]) p.push({ g: rod(0.14, 0.2, 1.1, 8), c: stone, at: [s * 1.5, 0.55, 5.4] }, { g: box(0.42, 0.34, 0.42), c: '#ffc070', at: [s * 1.5, 1.27, 5.4] }, { g: roof(0.9, 0.34, 0.3), c: '#2a1e2e', at: [s * 1.5, 1.43, 5.4] })
  l.add(solid(p), paint(l, { wear: 0.35, scale: 1.4, rim: 1.1, extra: `
// courses of stone on the walls, warm windows
float course=vW.y*1.7, col=(vW.x+vW.z)*.9+floor(course)*.47;
if(vC.b>vC.g*.9&&vC.r>.1) c*=1.-.3*max(step(.9,fract(course)),step(.95,fract(col)))*step(abs(vN.y),.5)*(.6+.4*vn(vW.xz*2.));
c+=vec3(1.5,.6,.16)*step(.8,vC.r)*step(vC.b,.22);` }), [PX, F, PZ])
}

const scene: Build = {
  look: {
    sun: [0.03, 0.135, -1], sunCol: '#ffbc8e', sunPow: 2.7, disc: 0.04, glow: '#ffa57e', glowPow: 0.72,
    top: '#3a5080', mid: '#9a8cae', hor: '#f0b6a0', sky: '#9ba6c8', ground: '#60465a', amb: 0.7,
    haze: [0.00074, 0.009, 0, 0.95], clouds: 0.5, cloudCol: '#ffd9c2', cloudDark: '#6c709c', cloudScale: 0.95,
    exposure: 0.9, dark: '#27284e', light: '#ffdcc4', tint: 0.22, sat: 0.98, contrast: 1.35, bloom: 0.32, rays: 0.38, vignette: 0.45,
  },
  shot: { from: [0, 26, 0], to: [0, 29, -40], fov: 37, sway: [0.16, 0.05, 0.12] },
  make(l) {
    l.sky()
    // one long range in three layers, lower where the sun comes up
    const layer = (c: string, d: string, snow: string, at: number) => rock(l, { rock: c, dark: d, snow, snowAt: at, scale: 0.075, bump: 2, rim: 0.25 })
    const dip = (low: number, wide: number) => (x: number) => low + (1 - low) * smooth(30, wide, Math.abs(x - 10))
    range(l, layer('#46364c', '#120e22', '#f0d4cc', 118), { x: [-640, 640], z: -540, deep: 110, h: 132, seed: 3.1, base: -14, open: dip(0.2, 340) })
    range(l, layer('#5c4a66', '#1e1a38', '#f4dcd4', 170), { x: [-1100, 1100], z: -1050, deep: 210, h: 235, seed: 7.7, base: -14, open: dip(0.55, 420) })
    range(l, layer('#77688a', '#3a3860', '#ffe4d4', 255), { x: [-2000, 2000], z: -2000, deep: 420, h: 400, seed: 1.9, base: -14, open: dip(0.68, 700) })

    const cloud = l.mat({
      // the whole sea of cloud swells and rolls, very slowly
      place: 'w.y+=(sin(w.x*.045+uT*.23)*sin(w.z*.031-uT*.17)*1.5+sin((w.x+w.z)*.09+uT*.31)*.55)*smoothstep(-20.,-60.,w.z);',
      decl: 'uniform vec3 gA,gB,gC;', uniforms: { gA: { value: rgb('#62658e') }, gB: { value: rgb('#b797a6') }, gC: { value: rgb('#ffdfc4', 1.08) } },
      frag: /* glsl */`vec2 p=vW.xz*.045+vec2(uT*.035,uT*.008); vec2 e=vec2(.5,0.);
float a=fb(p+fb(p*.6)), ax=fb(p+e.xy+fb(p*.6)), az=fb(p+e.yx+fb(p*.6));
float far=1./(1.+length(vW-cameraPosition)*.0016);
vec2 p2=p*3.1+a*2.; float g=fb(p2);
vec3 nn=normalize(n+vec3(a-ax,0.,a-az)*2.4*far+vec3(g-fb(p2+e.xy),0.,g-fb(p2+e.yx))*1.1*far);
float lift=smoothstep(-6.,15.,vW.y+(a-.5)*9.);
float d=clamp(dot(nn,normalize(uSun+vec3(-.55,.35,.15)))*.75+.35,0.,1.);
c=mix(gA,gB,clamp(d*.75+lift*.45-.1,0.,1.)); c=mix(c,gC,smoothstep(.55,1.05,d*.6+lift*.55)*.85);
vec3 V=normalize(vW-cameraPosition); c+=uGlow*pow(max(dot(V,uSun),0.),6.)*.28*lift;`,
    })
    l.add(field(-1700, 1700, -2600, -20, 300, 240, billow, 1.7), cloud)
    cranes(l)
    drifting(l)

    const stone = rock(l, { rock: '#8a6a66', dark: '#261a2a', grow: '#4a4a40', growAt: 0.55, scale: 0.34, bump: 1.3, rim: 0.12, extra: 'c*=.55+.75*smoothstep(.3,.72,fb(vec2((vW.x+vW.z)*.75,vW.y*.09)));' })
    l.add(crag(1), stone, [PX, 0, PZ])
    pines(l)
    monastery(l)
    mist(l, [{ at: [PX - 8, 4, PZ + 30], w: 80, h: 13, a: 0.7 }, { at: [-120, 12, -330], w: 330, h: 32, a: 0.7 }, { at: [190, 14, -380], w: 360, h: 36, a: 0.7 }, { at: [0, 26, -900], w: 1500, h: 110, a: 0.75 }], '#cfa5ac')
    birds(l)

    const near = rock(l, { rock: '#5c3a50', dark: '#1d0f22', grow: '#4a3a3a', growAt: 0.75, scale: 2.6, bump: 1.6, rim: 1.1 })
    l.add(field(-13, 1.5, -13, -4, 150, 100, ledge), near)
    const on = (x: number, z: number) => x < -1.6 && z > -10.6 && z < -5 && ledge(x, z) > 23.6
    grass(l, 5000, { root: '#24121c', tip: '#8a5a52', dry: '#b98a68', tall: 0.22, wide: 0.009 }, { near: 5, far: 13, h: ledge, ok: (x, z) => on(x, z) && fbm(x * 1.2, z * 1.2, 2) > -0.05, power: 1 })
    plumes(l, 40, { stalk: '#8a5f58', head: '#f4bcae', tall: 0.55, slim: 0.08 }, { near: 5.5, far: 12, h: ledge, ok: on, seed: 8, power: 1 })
    twig(l)
    flakes(l, 140, { kind: 'mote', a: '#ffd2bc', box: [20, 8, 18], at: [0, 27, -12], size: 0.022, fall: -0.04, drift: 0.14, power: 0.9 })
    flakes(l, 26, { kind: 'petal', a: '#ffc9c4', b: '#e795ae', box: [12, 5, 8], at: [0, 27, -8], size: 0.04, fall: 0.22, drift: 0.55, blur: 0.3 })
  },
}
export default scene
