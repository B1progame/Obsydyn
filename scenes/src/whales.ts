// A humpback leaps clear of the sea off a rugged green coast on a clear morning.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, PlaneGeometry, Vector3 } from 'three'
import { boulder, fbm, field, mix, rand, ridged, rock, smooth, type Build, type Land, type V3 } from '../../app/src/lib/land/kit'
import { grass, mist, place, plumes } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

function mesh(P: number[], U: number[], I: number[]): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2))
  g.setIndex(I); g.computeVertexNormals(); return g
}
/** Smooth curve through (s, value) pairs. */
const curve = (k: [number, number][]) => (s: number) => {
  let i = 0; while (i < k.length - 2 && s > k[i + 1][0]) i++
  const [a, b] = [k[i], k[i + 1]], p = k[i - 1] ?? a, q = k[i + 2] ?? b, t = Math.min(1, Math.max(0, (s - a[0]) / (b[0] - a[0])))
  const m0 = (b[1] - p[1]) / (b[0] - p[0]) * (b[0] - a[0]), m1 = (q[1] - a[1]) / (q[0] - a[0]) * (b[0] - a[0]), t2 = t * t, t3 = t2 * t
  return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m1
}

// ---------------------------------------------------------------- the whale: head up is +y, belly is +z
const LEN = 14
const wide = curve([[0, 0.2], [0.14, 0.42], [0.3, 0.95], [0.5, 1.6], [0.66, 1.78], [0.8, 1.55], [0.9, 1.12], [0.965, 0.66], [1, 0.04]])
const back = curve([[0, 0.3], [0.14, 0.58], [0.3, 1.05], [0.5, 1.5], [0.66, 1.5], [0.8, 1.05], [0.9, 0.62], [0.965, 0.34], [1, 0.02]])
const belly = curve([[0, 0.3], [0.14, 0.55], [0.3, 1.05], [0.5, 1.75], [0.66, 2.05], [0.8, 1.9], [0.9, 1.42], [0.965, 0.84], [1, 0.05]])
const spine = (s: number) => -2.2 * (s - 0.55) * (s - 0.55)

function body(): BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = [], NS = 170, NA = 96
  for (let j = 0; j <= NS; j++) for (let i = 0; i <= NA; i++) {
    const s = j / NS, a = i / NA * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a)
    let z = c * (c > 0 ? belly(s) : back(s)), x = sn * wide(s)
    // throat pleats and the knobs on the upper jaw
    const pleat = c > 0.2 && s > 0.5 ? 1 - 0.028 * smooth(0.2, 0.5, c) * smooth(0.5, 0.6, s) * smooth(0.97, 0.9, s) * Math.pow(Math.abs(Math.sin(a * 17)), 0.4) : 1
    const knob = s > 0.82 && (c < 0.1 || s > 0.93) ? 1 + 0.13 * Math.pow(Math.max(0, Math.sin(s * 150) * Math.sin(a * 13)), 2) * smooth(0.82, 0.86, s) : 1
    x *= pleat * knob; z *= pleat * knob
    P.push(x, (s - 0.5) * LEN, z + spine(s)); U.push(i / NA, s)
    if (i < NA && j < NS) { const o = j * (NA + 1) + i; I.push(o, o + 1, o + NA + 1, o + 1, o + NA + 2, o + NA + 1) }
  }
  return mesh(P, U, I)
}
/** A long flipper or one half of the tail: a flat, tapering blade along the line `at`. */
function blade(at: (t: number) => Vector3, chord: (t: number) => number, across: Vector3, thick: number, knobs: number, part: number): BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = [], NT = 40, NA = 14
  for (let j = 0; j <= NT; j++) {
    const t = j / NT, c = at(t), along = at(Math.min(1, t + 0.02)).sub(at(Math.max(0, t - 0.02))).normalize()
    const u = across.clone().addScaledVector(along, -across.dot(along)).normalize(), n = new Vector3().crossVectors(along, u)
    const w = chord(t) * (1 + knobs * Math.pow(Math.abs(Math.sin(t * 25)), 2))
    for (let i = 0; i <= NA; i++) {
      const a = i / NA * Math.PI * 2, q = c.clone().addScaledVector(u, Math.cos(a) * w * 0.5).addScaledVector(n, Math.sin(a) * thick * (1 - t * 0.8) * (0.35 + Math.abs(Math.sin(a))))
      P.push(q.x, q.y, q.z); U.push(i / NA, part + t * 0.99)
      if (i < NA && j < NT) { const o = j * (NA + 1) + i; I.push(o, o + 1, o + NA + 1, o + 1, o + NA + 2, o + NA + 1) }
    }
  }
  return mesh(P, U, I)
}
const flipper = (side: number, up: number) => blade(
  t => new Vector3(side * (1.45 + t * (3.1 + up)), (0.62 - 0.5) * LEN - t * t * (up > 0 ? -1.6 : 2.6) - t * (up > 0 ? -0.4 : 2), 0.6 + t * 0.9 - t * t * 0.3),
  t => 1.25 * Math.pow(1 - t, 0.35) * (0.6 + 0.4 * Math.sin(Math.min(1, t * 1.6) * Math.PI * 0.62)) + 0.04, new Vector3(0, 1, 0.3).normalize(), 0.16, 0.09, 2)
/** Flukes, lying in the x-z plane around the origin, the stem running along -y. */
const fluke = (side: number) => blade(
  t => new Vector3(side * t * 2.8, t * t * 0.9 + 0.26 * Math.max(0, 1 - t * 4.5), -t * t * 0.5),
  t => 1.5 * Math.pow(1 - t, 0.62) + 0.05 + 0.12 * Math.abs(Math.sin(t * 34)) * t, new Vector3(0, 1, 0), 0.17, 0, 4)

/** The small, hooked fin on a humpback's back, sitting on a low hump. */
const dorsal = () => blade(
  t => new Vector3(0, (0.34 - 0.5) * LEN - t * t * 1.1 - t * 0.2, -back(0.34) + spine(0.34) + 0.18 - t * 0.72),
  t => 1.7 * Math.pow(1 - t, 1.3) + 0.12, new Vector3(0, 1, 0), 0.17, 0, 4)

const skin = (l: Land) => l.mat({
  side: DoubleSide,
  frag: `float part=floor(vU.y*.5)*2., s=vU.y-part; float a=fb(vec2(vW.x*1.3+vW.z,vW.y*1.3)), b=fb(vec2(vW.x+vW.z*.7,vW.y)*5.), d=vn(vec2(vW.x*2.+vW.z,vW.y)*9.);
vec3 dark=vec3(.014,.019,.026)*(.55+.9*a+.25*d), pale=vec3(.34,.35,.34)*(.55+.7*b);
float w=0.;
if(part<1.){ float ca=cos(vU.x*6.2832); w=smoothstep(.3,.6,ca+(a-.5)*1.3+(b-.5)*.5)*smoothstep(.36,.56,s+(a-.5)*.35);
  float groove=pow(abs(sin(vU.x*6.2832*17.)),.35); pale*=mix(1.,.35+.65*groove,smoothstep(.5,.6,s)*smoothstep(.97,.9,s));
  float jaw=smoothstep(.012,.004,abs(s-.855-.11*smoothstep(.2,-.6,ca)+.02))*step(ca,.75)*step(-.55,ca); w*=1.-jaw; dark*=1.-.8*jaw;
  float eye=smoothstep(.05,.02,length(vec2((abs(vU.x-.5)-.28)*4.,(s-.79)*9.))); dark*=1.-eye; w*=1.-eye; }
else if(part<3.) w=smoothstep(.34,.66,a+(b-.5)*.8+.08);
else w=smoothstep(.55,.75,a+(b-.5)*.6)*.7;
w=max(w,step(.84,b)*step(.5,a)*.6);
c=mix(dark,pale,clamp(w,0.,1.)); n=bend(n,vW.xy*2.4,.3);
c=lit(c,n,vW,0.,1.1);
vec3 V=normalize(cameraPosition-vW), R=reflect(-V,n); float F=pow(1.-max(dot(n,V),0.),3.); float wet=smoothstep(.35,.75,fb(vec2(vW.x*2.+vW.z,vW.y*.7+uT*.35))); c+=skyBase(normalize(vec3(R.x,abs(R.y),R.z)))*(.025+.32*F)*(.6+.8*wet)+uSunC*(pow(max(dot(R,uSun),0.),14.)*.09+pow(max(dot(R,uSun),0.),90.)*.5)*wet;
vec3 H=normalize(V+vec3(-.3,.75,.55)); c+=mix(uTop,vec3(dot(uTop,vec3(.333))),.6)*pow(max(dot(n,H),0.),40.)*(.2+.35*smoothstep(.4,.8,d)*wet);`,
})

/** A whale tipped and turned as it leaps. */
function breach(l: Land, m: ReturnType<typeof skin>, at: V3, lean: number, twist: number) {
  const M = new Matrix4().makeTranslation(...at).multiply(new Matrix4().makeRotationZ(lean)).multiply(new Matrix4().makeRotationY(twist))
  for (const g of [body(), dorsal(), flipper(1, 0.6), flipper(-1, 0.2), fluke(1).translate(0, -LEN / 2 - 0.2, spine(0)), fluke(-1).translate(0, -LEN / 2 - 0.2, spine(0))]) {
    g.applyMatrix4(M); l.add(g, m, undefined, { cast: true })
  }
}
/** The flukes standing above the water as a second whale dives. */
function tail(l: Land, m: ReturnType<typeof skin>, at: V3, size: number, turn: number) {
  const P: number[] = [], U: number[] = [], I: number[] = [], NS = 20, NA = 24
  for (let j = 0; j <= NS; j++) for (let i = 0; i <= NA; i++) {
    const t = j / NS, a = i / NA * Math.PI * 2, r = mix(1.1, 0.24, Math.pow(t, 0.7))
    P.push(Math.sin(a) * r * 0.7, -1.5 + t * 4.4, Math.cos(a) * r + Math.sin(t * 2.6) * 0.8 - 0.8); U.push(i / NA, 0.1 + t * 0.15)
    if (i < NA && j < NS) { const o = j * (NA + 1) + i; I.push(o, o + 1, o + NA + 1, o + 1, o + NA + 2, o + NA + 1) }
  }
  const z = Math.sin(2.6) * 0.8 - 0.8
  for (const g of [mesh(P, U, I), fluke(1).translate(0, 3.2, z), fluke(-1).translate(0, 3.2, z)]) {
    g.scale(size, size, size).rotateY(turn).translate(...at); l.add(g, m, undefined, { cast: true })
  }
}

// ---------------------------------------------------------------- white water
/** Drops thrown up in arcs around `at`; `r` wide, `up` fast. */
function splash(l: Land, count: number, at: V3, r: number, up: number, size: number, seed: number) {
  const q = rand(seed), k = l.n(count), M: Matrix4[] = []
  for (let i = 0; i < k; i++) M.push(new Matrix4().makeTranslation(q(), q(), q()))
  const m = l.mat({
    blend: true, side: DoubleSide, noAir: true, uniforms: { sA: { value: new Vector3(...at) } }, decl: 'uniform vec3 sA;',
    place: `vec3 s0=m[3].xyz; float a=s0.x*6.283, k2=fract(s0.y*7.31+s0.z*3.7); float vy=${up.toFixed(2)}*(.25+.75*s0.z*s0.z), T=2.*vy/9.8; float age=fract(s0.y+uT/T), t=age*T;
vec3 dir=vec3(cos(a),0.,sin(a)*.6); vec3 c0=sA+dir*(${r.toFixed(2)}*(.2+.8*k2*k2)+t*(.6+k2*2.6))+vec3(t*.7,vy*t-4.9*t*t,0.);
float z=${size.toFixed(3)}*(.25+k2*k2*1.5); vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
w=c0+(rt*position.x+up2*position.y*2.6)*z; vN=vec3(0.,1.,0.); vH=smoothstep(0.,.08,age)*smoothstep(1.,.7,age); vK=k2;`,
    frag: `float d=length(vU*2.-1.); al=smoothstep(1.,.1,d)*vH*.75; if(al<.01) discard; c=uAmb*.6+uSunC*(.24+.26*vK)+uGlow*.1; c=air(c,vW);`,
  })
  l.many(new PlaneGeometry(2, 2), m, M, { order: 8 })
}
/** Soft, torn clouds of spray. */
function puffs(l: Land, list: [number, number, number, number, number][]) {
  const m = l.mat({
    blend: true, side: DoubleSide, noAir: true,
    shape: 'vH=length(m[2].xyz); m[2]=vec4(0.,0.,1.,0.);',
    frag: `vec2 q=vU*2.-1.; float f=fb(q*3.+vK*30.+vec2(-uT*.2,uT*.35)), g=fb(q*9.+vK*9.+vec2(0.,uT*.8)), h=vn(q*34.+vK*5.+vec2(0.,uT*2.)); float d=length(q)+(f-.5)*1.5+(g-.5)*.8;
al=smoothstep(1.,.1,d)*vH*(.35+.9*smoothstep(.3,.75,g*.6+h*.4)); al=clamp(al,0.,1.)*smoothstep(0.,1.1,vW.y); if(al<.01) discard; c=uAmb*.62+uSunC*(.2+.24*f)+uGlow*.1; c=air(c,vW);`,
  })
  l.many(new PlaneGeometry(1, 1), m, list.map(([x, y, z, s, a]) => new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeScale(s, s * 0.7, a))), { order: 7 })
}
/** Churned water lying flat on the sea. */
function foam(l: Land, list: [number, number, number, number][]) {
  const g = new PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2)
  const m = l.mat({
    blend: true,
    frag: `vec2 q=vU*2.-1.; float f=fb(vW.xz*.7+vec2(uT*.12,-uT*.08)), g=fb(vW.xz*2.6-vec2(uT*.3,0.)), h=vn(vW.xz*9.); float d=length(q)+(f-.5)*1.3; float lace=smoothstep(.48,.75,g*.6+f*.25+h*.15+(1.-d)*.3);
al=smoothstep(1.,.35,d)*lace*.85; if(al<.01) discard; c=vec3(.7,.76,.78)*(uAmb*.6+uSunC*.2);`,
  })
  l.many(g, m, list.map(([x, z, sx, sz]) => new Matrix4().makeTranslation(x, 0.06, z).multiply(new Matrix4().makeScale(sx, 1, sz))), { order: 2 })
}
function gulls(l: Land, list: [number, number, number, number][]) {
  // wings in three tapering panels (arm raised, hand drooping and swept), a rounded body, a fan tail; uv.x = distance out
  const P: number[] = [], U: number[] = [], I: number[] = []
  const tri = (a: V3, b: V3, c: V3, mark = 0) => { const k = P.length / 3; for (const v of [a, b, c]) { P.push(...v); U.push(Math.abs(v[0]), mark) } I.push(k, k + 1, k + 2) }
  // station along the wing: out, height, leading edge, trailing edge (head is -z)
  const W = [[0.05, 0, -0.15, 0.12], [0.28, 0.09, -0.24, 0.07], [0.5, 0.13, -0.27, 0.05], [0.8, 0.1, -0.17, 0.08], [1.02, 0.05, -0.04, 0.12], [1.22, 0, 0.14, 0.17]]
  for (const s of [-1, 1]) for (let i = 0; i < W.length - 1; i++) {
    const [x, y, f, t] = W[i], [x2, y2, f2, t2] = W[i + 1]
    tri([s * x, y, f], [s * x2, y2, f2], [s * x, y, t]); tri([s * x2, y2, f2], [s * x2, y2, t2], [s * x, y, t])
  }
  const ring = [[-0.4, 0.008], [-0.32, 0.06], [-0.22, 0.05], [-0.06, 0.095], [0.12, 0.08], [0.3, 0.025]]
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < 8; k++) {
    const q = (j: number, m: number): V3 => [Math.cos(m * 0.7854) * ring[j][1], Math.sin(m * 0.7854) * ring[j][1], ring[j][0]]
    tri(q(i, k), q(i + 1, k), q(i, k + 1)); tri(q(i + 1, k), q(i + 1, k + 1), q(i, k + 1))
  }
  tri([0, 0, 0.24], [-0.11, 0, 0.47], [0.11, 0, 0.47]); tri([0, -0.005, -0.47], [-0.02, 0, -0.39], [0.02, 0, -0.39], 1)
  const m = l.mat({
    side: DoubleSide,
    shape: 'float go=smoothstep(-.3,.5,sin(uT*.4+sd*17.)), f=uT*(3.+sd*1.5)+sd*30.; p.y+=(sin(f)*min(uv.x,.5)*.55+sin(f-.9)*max(uv.x-.5,0.)*.7)*go;',
    place: 'w.x+=sin(uT*.17+sd*40.)*5.; w.y+=sin(uT*.29+sd*20.)*1.4;',
    frag: 'c=vU.x>1.03?vec3(.02):vU.y>.5?vec3(.5,.28,.04):vU.x>.14?vec3(.27,.3,.34):vec3(.66,.67,.68); if(cameraPosition.y<vW.y&&vU.x<1.03) c=vec3(.6,.62,.66); c=lit(c,n,vW,.45,.6);',
  })
  l.many(mesh(P, U, I), m, list.map(([x, y, z, s]) => place([x, y, z], 0.4 + x * 0.09, s)))
}

// ---------------------------------------------------------------- the coast
type Head = { x: number; z: number; rx: number; rz: number; high: number; seed: number; lean?: number }
/** A headland: sheer broken cliffs under a rough grassy top. */
function headland(l: Land, m: ReturnType<typeof rock>, o: Head, N = 150) {
  const hf = (x: number, z: number) => {
    const u = (x - o.x) / o.rx, v = (z - o.z) / o.rz
    const d = Math.hypot(u, v) + 0.34 * fbm(x * 0.045 + o.seed, z * 0.045, 4) + 0.12 * fbm(x * 0.17, z * 0.17 + o.seed, 3)
    const wall = smooth(1.0, 0.8, d), top = o.high * (0.6 + 0.4 * smooth(0.95, 0.1, d)) * (1 + 0.32 * fbm(x * 0.035 + o.seed * 3, z * 0.035, 5) + (o.lean ?? 0) * u)
    const step = Math.min(1, wall * 1.0 + 0.09 * Math.sin(wall * 17 + fbm(x * 0.1, z * 0.1, 2) * 5))
    return -3 + 3.4 * smooth(1.22, 1.0, d) * ridged(x * 0.12, z * 0.12, 3) + (top + 3) * Math.max(0, step) + 3 * (ridged(x * 0.09 + o.seed, z * 0.09, 5) - 0.45) * wall + 0.7 * fbm(x * 0.4, z * 0.4, 3) * wall
  }
  const g = field(o.x - o.rx * 1.45, o.x + o.rx * 1.45, o.z - o.rz * 1.45, o.z + o.rz * 1.45, N, N, hf)
  const p = g.attributes.position
  // push the walls in and out so they break into buttresses
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 4 * (ridged(x * 0.11 + y * 0.03, z * 0.11, 5) - 0.5) + 1.8 * fbm(y * 0.35 + o.seed, (x + z) * 0.08, 4)
    const a = Math.atan2(z - o.z, x - o.x); p.setXYZ(i, x + Math.cos(a) * k, y, z + Math.sin(a) * k)
  }
  g.computeVertexNormals(); l.add(g, m, undefined, { cast: true })
}

const scene: Build = {
  look: {
    sun: [0.4, 0.2, -1], sunCol: '#ffd6a6', sunPow: 3, disc: 0.019, glow: '#ffc88a', glowPow: 0.4,
    top: '#2f5684', mid: '#7698b6', hor: '#cbc2b0', sky: '#93abc8', ground: '#2a3a40', amb: 0.82,
    haze: [0.00115, 0.018, 0, 0.9], clouds: 0.56, cloudCol: '#efe2d0', cloudDark: '#667d99', cloudScale: 1.1,
    exposure: 0.88, dark: '#22364e', light: '#ffe6c8', tint: 0.2, sat: 0.9, contrast: 1.34, bloom: 0.24, rays: 0.14, vignette: 0.36,
  },
  shot: { from: [0, 8.5, 0], to: [0, 7.4, -60], fov: 40, sway: [0.4, 0.14, 0.2] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#153944', wave: 1.3, scale: 1.55, mirror: 0.8, glint: 0.08 })

    const m = skin(l), WX = 9, WZ = -44
    breach(l, m, [WX, 3.8, WZ], 0.62, -0.9)
    tail(l, m, [-13, 0, -92], 1.35, 0.5)
    splash(l, 3200, [WX + 3.2, 0.1, WZ + 0.5], 1.9, 10, 0.048, 3)
    splash(l, 1800, [WX + 3, 0.1, WZ + 1], 4.2, 6, 0.05, 8)
    splash(l, 220, [-13, 0.1, -92], 1.6, 4, 0.1, 12)
    puffs(l, [[WX + 1.6, 1.4, WZ + 2.8, 8, 0.9], [WX + 5.8, 1.2, WZ + 1.8, 7, 0.85], [WX + 3.4, 3.2, WZ - 1, 10, 0.7], [WX - 1, 0.8, WZ + 3, 6, 0.75], [WX + 8.5, 0.7, WZ + 1, 5.5, 0.6], [WX + 3, 0.9, WZ + 3.5, 9, 0.8], [-13, 0.5, -90, 5, 0.5]])
    foam(l, [[WX + 3, WZ + 1, 20, 13], [WX + 9, WZ + 4, 14, 6], [-13, -91, 11, 8]])
    gulls(l, [[-6, 17, -55, 0.8], [-1.5, 19.5, -68, 0.75], [24, 20, -62, 0.8], [31, 15, -75, 0.8], [-22, 11, -95, 0.9], [17, 23, -80, 0.75]])

    const cliff = rock(l, {
      rock: '#7d7268', dark: '#2a2a2c', grow: '#4d5c2c', growAt: 0.66, scale: 0.35, bump: 1.9, rim: 0.35,
      extra: 'c*=.7+.6*smoothstep(.3,.7,fb(vec2((vW.x+vW.z)*.55,vW.y*.16))); float tuft=fb(vec2(vW.x,vW.z)*1.6); c=mix(c,c*vec3(1.5,1.15,.6),gr*smoothstep(.52,.72,tuft)); c*=1.-.35*gr*smoothstep(.55,.35,fb(vW.xz*.6+9.)); float wet=smoothstep(2.2,.6,vW.y+(b-.5)*2.); c=mix(c,c*.35,wet); c=mix(c,vec3(.5,.55,.57),smoothstep(1.,.15,vW.y+(fb(vW.xz*1.3+vec2(uT*.3,0.))-.5)*2.6)*.85);',
    })
    headland(l, cliff, { x: 68, z: -98, rx: 28, rz: 30, high: 30, seed: 2.6, lean: 0.25 }, 180)
    headland(l, cliff, { x: -92, z: -175, rx: 52, rz: 36, high: 20, seed: 6.1, lean: -0.2 }, 160)
    headland(l, cliff, { x: -150, z: -310, rx: 80, rz: 60, high: 36, seed: 4.4 }, 110)
    headland(l, cliff, { x: 150, z: -330, rx: 70, rz: 60, high: 44, seed: 8.8 }, 110)
    // sea stacks
    const stack = rock(l, { rock: '#716a62', dark: '#222328', grow: '#465428', growAt: 0.75, scale: 0.5, bump: 2, rim: 0.4, extra: 'c=mix(c,vec3(.5,.55,.57),smoothstep(.9,.1,vW.y+(fb(vW.xz*1.3+vec2(uT*.3,0.))-.5)*2.4)*.8);' })
    l.many(boulder(4, 1, 48), stack, [
      place([35, 1, -82], 1, [3.4, 8.5, 3]), place([40, 0, -76], 4, [2.2, 2.6, 2.4]), place([-44, 1, -150], 2, [5, 13, 4.6]), place([-34, 0, -146], 5, [2.6, 3.2, 2.4]),
    ], { cast: true })
    foam(l, [[35, -82, 12, 10], [-44, -150, 16, 13], [46, -86, 26, 20], [-60, -160, 34, 18]])

    const green = rock(l, { rock: '#6e7072', dark: '#343c46', grow: '#404e34', growAt: 0.6, scale: 0.05, bump: 1.9, rim: 0.3 })
    range(l, green, { x0: -1500, x1: -190, z: -820, depth: 200, high: 120, base: -20, seed: 3.1 })
    range(l, green, { x0: 260, x1: 1500, z: -900, depth: 220, high: 150, base: -20, seed: 5.7 })
    range(l, green, { x0: -2800, x1: 2800, z: -2300, depth: 420, high: 210, base: -40, seed: 1.9, nx: l.q ? 300 : 160 })
    mist(l, [{ at: [-200, 7, -460], w: 420, h: 22, a: 0.6 }, { at: [240, 9, -520], w: 460, h: 28, a: 0.6 }, { at: [0, 16, -1500], w: 3200, h: 80, a: 0.6 }])

    // the ledge the watcher stands on, low in the left corner
    const ledge = (x: number, z: number) => {
      const d = Math.hypot((x + 12.5) / 10.5, (z + 13) / 8.5) + 0.3 * fbm(x * 0.22, z * 0.22, 4)
      return -2 + smooth(1.12, 0.62, d) * (7.3 - 0.1 * (x + 12) + 0.5 * fbm(x * 0.3 + 4, z * 0.3, 3)) + 0.8 * (ridged(x * 0.4, z * 0.4, 5) - 0.4)
    }
    l.add(field(-28, 2, -26, -1, 170, 150, ledge), rock(l, { rock: '#7e7266', dark: '#242226', grow: '#3c461c', growAt: 0.62, scale: 1.6, bump: 1.8, rim: 0.3 }), undefined, { cast: true })
    const on = (x: number, z: number) => ledge(x, z) > 3.6 && fbm(x * 0.7, z * 0.7, 3) > -0.16
    grass(l, 15000, { root: '#161c0e', tip: '#748040', dry: '#b8a06a', tall: 0.4, wide: 0.018 }, { near: 5, far: 24, h: ledge, ok: on, seed: 2, power: 1 })
    plumes(l, 120, { stalk: '#6a6040', head: '#c8ae84', tall: 0.8, full: 40, slim: 0.06 }, { near: 8, far: 22, h: ledge, ok: on, seed: 6, power: 1 })
    // sea pinks in loose cushions
    const pink = l.mat({ side: DoubleSide, frag: 'vec3 k=mix(vec3(.36,.13,.2),vec3(.68,.42,.48),vK); c=lit(k,normalize(n+vec3(0.,.8,0.)),vW,.5,.2);', place: 'w.x+=sin(uT*1.6+m[3].x*3.)*.02*uWind;' })
    const q = rand(5), buds: Matrix4[] = []
    for (let i = 0, tries = 0; i < l.n(55) && tries < 4000; tries++) {
      const x = -14 + q() * 12, z = -7 - q() * 11; if (!on(x, z) || fbm(x * 0.6, z * 0.6, 2) < 0.08) continue
      i++; const y = ledge(x, z) + 0.28 + q() * 0.16
      for (let k = 0; k < 11; k++) buds.push(place([x + (q() - 0.5) * 0.34, y + (q() - 0.5) * 0.14, z + (q() - 0.5) * 0.34], q() * 6, 0.018 + q() * 0.018))
    }
    l.many(boulder(2, 0.8, 7), pink, buds)
    l.shadow([4, 6, -50], 75, 4096)
  },
}
export default scene
