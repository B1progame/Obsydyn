// A great cave: glowing crystal clusters on rock islands, black still water that mirrors them, one shaft of daylight.
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, TubeGeometry, Vector3 } from 'three'
import { boulder, fbm, field, rand, rgb, ridged, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, place } from '../../app/src/lib/land/plants'

const UP = new Vector3(0, 1, 0)
/** The opening in the roof, and where its light lands. */
const HOLE = new Vector3(9.5, 15.2, -42), SPOT = new Vector3(6, 0, -30)
const SUN = HOLE.clone().sub(SPOT).normalize()

/** The shell of the cave: `a` around the arch (0 right, pi left), `z` into the depth. */
function wall(a: number, z: number): V3 {
  const end = Math.sqrt(Math.max(0, Math.min(1, (z + 92) / 34)))
  const W = (19 + 4 * fbm(z * 0.06, 1.3, 3)) * end, H = (15.2 + 3 * fbm(z * 0.07, 5.1, 3)) * end
  const k = 1 + 0.3 * (0.5 - ridged(a * 2.6 + 3, z * 0.085, 5)) + 0.16 * fbm(a * 7, z * 0.22, 4) + 0.045 * fbm(a * 30, z * 0.9, 2)
  return [Math.cos(a) * W * k, Math.sin(a) * H * k, z + 1.6 * fbm(a * 5, z * 0.3, 3)]
}
function shell(na: number, nz: number): BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = []
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= na; i++) {
    const a = -0.3 + (i / na) * (Math.PI + 0.6), z = 8 - 100 * (j / nz)
    P.push(...wall(a, z)); U.push(i / na, j / nz)
    if (i < na && j < nz) { const o = j * (na + 1) + i; I.push(o, o + 1, o + na + 1, o + 1, o + na + 2, o + na + 1) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

/** A six-sided crystal, one metre tall, with flat faces and a slanted point. */
function prism(): BufferGeometry {
  const ring = (y: number, r: number) => Array.from({ length: 6 }, (_, i) => new Vector3(Math.cos(i / 6 * 6.283) * r * (i % 2 ? 1 : 0.86), y, Math.sin(i / 6 * 6.283) * r * (i % 2 ? 1 : 0.86)))
  const a = ring(0, 0.085), b = ring(0.8, 0.105), tip = new Vector3(0.025, 1, 0.01), P: number[] = [], U: number[] = []
  const tri = (...v: Vector3[]) => { for (const p of v) { P.push(p.x, p.y, p.z); U.push(0, p.y) } }
  for (let i = 0; i < 6; i++) { const j = (i + 1) % 6; tri(a[i], b[j], a[j]); tri(a[i], b[i], b[j]); tri(b[i], tip, b[j]) }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals(); return g
}

type Cluster = { at: V3; up: V3; size: number; hue: 0 | 1; n: number }
const CLUSTERS: Cluster[] = [
  { at: [7.4, 0.9, -29], up: [-0.05, 1, 0.1], size: 8.2, hue: 0, n: 34 },
  { at: [11.5, 0.5, -26], up: [0.45, 1, 0.1], size: 3.6, hue: 0, n: 16 },
  { at: [-12.5, 1.2, -34], up: [0.35, 1, 0.1], size: 5.4, hue: 1, n: 24 },
  { at: [-2.5, 0.4, -58], up: [0.05, 1, 0], size: 4.6, hue: 1, n: 18 },
  { at: [15.5, 5.5, -37], up: [-0.8, 0.7, 0.2], size: 3.8, hue: 1, n: 14 },
  { at: [6.4, 0.2, -11.5], up: [0.2, 1, 0.1], size: 1.5, hue: 1, n: 14 },
  { at: [-6.6, 0.2, -12.5], up: [-0.15, 1, 0.1], size: 1.25, hue: 0, n: 12 },
  { at: [-17, 6, -46], up: [0.8, 0.6, 0], size: 3.4, hue: 0, n: 12 },
]
const HUES = ['#22e0d0', '#b050ff']
// the lamps the rock is lit by: the biggest clusters
const LIT = [0, 2, 3, 4, 5, 6]
const LAMPS = `uniform vec3 gP[6], gK[6];
vec3 glow(vec3 w, vec3 n){ vec3 s=vec3(0.); for(int i=0;i<6;i++){ vec3 v=gP[i]-w; float l=length(v); s+=gK[i]*(.2+.8*max(dot(n,v/l),0.))/(1.+l*l*.055); } return s; }
float shaft(vec3 w){ vec3 v=w-vec3(${SPOT.toArray().map(x => x.toFixed(2)).join(',')}); vec3 d=vec3(${SUN.toArray().map(x => x.toFixed(4)).join(',')}); return smoothstep(6.5,2.2,length(v-d*dot(v,d))); }
vec3 deep(vec3 c, vec3 w){ float l=length(w-cameraPosition); return mix(c, vec3(.008,.012,.035)+vec3(.012,.03,.05)*smoothstep(30.,75.,l), 1.-exp(-l*.014)); }`

function lamps() {
  return {
    gP: { value: LIT.map(i => { const c = CLUSTERS[i]; return new Vector3(...c.at).addScaledVector(new Vector3(...c.up).normalize(), c.size * 0.55).add(new Vector3(0, 0, 0.8)) }) },
    gK: { value: LIT.map(i => rgb(HUES[CLUSTERS[i].hue], CLUSTERS[i].size * 0.42 + 0.7)) },
  }
}

const stoneOf = (l: Land, extra = '') => l.mat({
  side: DoubleSide, noAir: true, decl: LAMPS, uniforms: lamps(),
  frag: `${extra} vec2 q=vec2(vW.x+vW.z*.6,vW.y*1.2+vW.z*.4); float a=fb(q*.23),b=fb(q*1.1+a*3.); n=normalize(bend(n,q*.9,2.2)+vec3(0.,(vn(vec2(vW.x*.2+vW.z*.2,vW.y*1.7+a*3.))-.5)*.8,0.));
vec3 base=mix(vec3(.022,.02,.032),vec3(.13,.105,.12),smoothstep(.25,.75,a*.5+b*.5)); base*=.65+.7*vn(vec2((vW.x+vW.z)*.13,vW.y*.9+a*2.));
float wet=smoothstep(1.3,.0,vW.y); base*=1.-.6*wet;
c=base*(vec3(.12,.15,.27)+glow(vW,n)*1.9+uSunC*shaft(vW)*(.25+max(dot(n,uSun),0.))*1.5);
vec3 V=normalize(cameraPosition-vW); c+=glow(vW,reflect(-V,n))*(.012+.06*wet)*smoothstep(.45,.8,b);
c=deep(c,vW);`,
})

/** Water dripping from the roof: a falling bead, then rings spreading over the black water. */
function drips(l: Land) {
  // where, seconds between drops, start
  const D: [number, number, number, number][] = [[-1.6, -15, 5.3, 0], [2.6, -23, 7.1, 2.4], [-5.2, -27, 8.9, 5.1], [-.4, -40, 6.3, 1.2], [1.8, -11.5, 9.7, 6.6], [-8.5, -17, 11.3, 3.3]]
  const at: Matrix4[] = []
  D.forEach(([x, z, every, start]) => { for (const k of [1, 2]) at.push(place([x, 0.025, z], 0, [k, every, start + 1])) })
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, add: true, noAir: true, side: DoubleSide, decl: 'varying vec2 vQ; varying float vA;',
    shape: 'vQ=uv*2.-1.;',
    place: `float kind=floor(length(m[0].xyz)+.5), every=length(m[1].xyz), t=mod(uT+length(m[2].xyz),every)-1.4; vK=kind; vA=t; vec3 o=m[3].xyz;
if(kind<1.5){ w=o+vec3(position.x,0.,position.y)*2.6; if(t<0.||t>4.) w.y=-60.; }
else { vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]); float fall=t+1.4; w=o+vec3(0.,max(11.-5.6*fall*fall,0.),0.)+rt*position.x*.028+vec3(0.,(position.y+1.)*(.03+fall*.22),0.); if(t>0.) w.y=-60.; }
if(uT<.01) w.y=-60.;`,
    frag: `if(vK<1.5){ float r=length(vQ)*2.6, a=0.; for(int i=0;i<3;i++){ float t=vA-float(i)*.32; if(t>0.){ float R=t*.72; a+=exp(-pow((r-R)*(17.-t*2.),2.))*(1.-float(i)*.28)*exp(-t*.85); } }
  c=vec3(.16,.34,.55)*a*.8*smoothstep(1.,.7,length(vQ))+vec3(.5,.8,1.)*exp(-r*r*120.)*exp(-vA*9.); }
else c=vec3(.3,.55,.8)*smoothstep(1.,0.,abs(vQ.x))*smoothstep(1.,-.6,vQ.y)*.75; al=1.;`,
  }), at, { order: 7 })
}

/** A small colony of bats crosses the cave and leaves through the opening, every 38 seconds. */
function bats(l: Land) {
  const g = new BufferGeometry()
  // body with ears, then two wings with a scalloped edge; x is out along the wing
  const P = [0.04, 0, 0.1, 0, 0, 0.14, 0.05, 0, -0.06, -0.04, 0, 0.1, -0.05, 0, -0.06, 0, 0, 0.14]
  const edge = [[0.02, 0.07], [0.2, 0.12], [0.34, 0.09], [0.56, -0.04], [0.42, -0.03], [0.36, -0.09], [0.28, -0.035], [0.19, -0.11], [0.12, -0.05], [0.02, -0.11]]
  for (const s of [-1, 1]) edge.forEach(([x, z], i) => { const [u, v] = edge[(i + 1) % edge.length]; P.push(s * 0.2, 0, 0.02, s * x, 0, z, s * u, 0, v) })
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.computeVertexNormals()
  const r = rand(15), at: Matrix4[] = []
  for (let i = 0; i < l.n(26); i++) at.push(new Matrix4().makeTranslation(r(), r(), r()))
  l.many(g, l.mat({
    side: DoubleSide, noAir: true, decl: LAMPS + `
vec3 flight(float u){ float v=1.-u; return v*v*v*vec3(-14.,4.5,-18.)+3.*v*v*u*vec3(-3.,7.,-22.)+3.*v*u*u*vec3(8.5,5.5,-28.)+u*u*u*vec3(9.5,20.,-43.); }`, uniforms: lamps(),
    place: `vec3 s0=m[3].xyz; float t=mod(uT+23.,38.)-s0.x*3.2, u=t/(7.6+s0.y*1.6);
vec3 a=flight(clamp(u,0.,1.)), dir=normalize(flight(clamp(u+.02,0.,1.02))-flight(clamp(u-.02,0.,1.)));
vec3 side=normalize(cross(vec3(0.,1.,0.),dir)), up=cross(dir,side); float spread=1.-.85*smoothstep(.65,1.,u);
a+=(side*sin(t*1.9+s0.z*30.)*.5+up*sin(t*2.6+s0.y*40.)*.4+(vec3(s0.z,s0.y,fract(s0.x*7.3))-.5)*vec3(3.6,2.6,3.6))*spread;
float beat=sin(t*19.+s0.z*40.), out_=abs(position.x); vec3 v=position*1.15; v.y=out_*beat*.95+out_*out_*cos(t*19.+s0.z*40.)*.45; v.x*=1.-.3*max(beat,0.); v.z*=1.9; v.y+=v.z*.85;
w=a+side*v.x+up*v.y+dir*v.z; vN=up; if(u<0.||u>1.||uT<.01) w.y=-60.;`,
    frag: `c=vec3(.001,.001,.003)+vec3(.008,.006,.014)*glow(vW,n)+uSunC*shaft(vW)*.02; c=deep(c,vW);`,
  }), at)
}

const scene: Build = {
  look: {
    sun: [SUN.x, SUN.y, SUN.z], sunCol: '#ffe6bc', sunPow: 3.2, disc: 0, glow: '#ffe2b0', glowPow: 0.5,
    top: '#b4d8ff', mid: '#6c9cdc', hor: '#4a70b0', sky: '#343c66', ground: '#141022', amb: 0.8,
    haze: [0, 0, 0, 0], exposure: 1.12, dark: '#141c4c', light: '#ffe6d4', tint: 0.22, sat: 1.12, contrast: 1.28, bloom: 0.75, rays: 0.4, vignette: 0.5,
  },
  shot: { from: [0, 3, 0], to: [0.4, 4.6, -30], fov: 48, sway: [0.35, 0.1, 0.15] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#04060e', wave: 0.1, scale: 0.8, glint: 0, mirror: 1 })
    const roof = stoneOf(l, `float hr=length((vW.xz-vec2(${HOLE.x.toFixed(1)},${HOLE.z.toFixed(1)}))*vec2(1.,.75))+(fb(vW.xz*.55)-.5)*4.5; if(vW.y>9.&&hr<3.3) discard;
`)
    l.add(shell(l.q ? 240 : 140, l.q ? 230 : 130), roof)
    const stone = stoneOf(l)

    const back = field(-30, 30, -2, 18, 90, 40, (x, y) => 3.5 * ridged(x * 0.09, y * 0.11, 5) + 1.5 * fbm(x * 0.3, y * 0.3, 3))
    back.rotateX(Math.PI / 2); back.computeVertexNormals()
    l.add(back, stone, [0, 0, -77])

    // stalactites hang from the roof itself
    const r = rand(8), hang: Matrix4[] = []
    for (let i = 0; i < l.n(420) && hang.length < 300; i++) {
      const a = 0.55 + r() * 2.04, z = -16 - r() * 56, p = wall(a, z)
      if (Math.hypot(p[0] - HOLE.x, p[2] - HOLE.z) < 9) continue
      const len = 0.5 + r() ** 3 * 4.2, w = 0.14 + len * 0.11 * (0.6 + r())
      hang.push(new Matrix4().compose(new Vector3(p[0] * 0.985, p[1] - len * 0.36, p[2]), new Quaternion(), new Vector3(w, len, w)))
    }
    const cone = new ConeGeometry(1, 1, 9, 6); cone.rotateX(Math.PI)
    { const p = cone.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.35 * fbm(p.getX(i) * 4 + y * 7, p.getZ(i) * 4, 3) + (y > 0.4 ? 0.5 : 0); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) } cone.computeVertexNormals() }
    l.many(cone, stone, hang)

    // rock islands under the crystals, fallen blocks, the near bank
    const rocks: Matrix4[] = []
    for (const c of CLUSTERS) if (c.at[1] < 2) {
      const [x, , z] = c.at, s = c.size * 0.34 + 0.7
      rocks.push(place([x, -0.1, z], r() * 6, [s * 1.25, s * 0.75, s]))
      for (let i = 0; i < 9; i++) { const a = r() * 6.283, d = s * (0.8 + r() * 0.9), k = 0.15 + r() ** 2 * s * 0.42; rocks.push(place([x + Math.cos(a) * d, -k * 0.15, z + Math.sin(a) * d], r() * 6, k)) }
    }
    for (const [x, y, z, s] of [[-7.6, -0.3, -8, 2.6], [-4.8, -0.2, -6.6, 1], [8.6, -0.4, -8.4, 2.4], [3.4, -0.15, -15, 0.55], [-9, -0.3, -19, 1.9], [14, 0, -20, 3.2], [-16, 0, -25, 3.8], [16.5, 3.6, -37, 3.2], [-17.5, 4.4, -46, 3]] as const) rocks.push(place([x, y, z], s * 3, s))
    for (let i = 0; i < l.n(60); i++) { const s = r() < 0.5 ? -1 : 1, z = -10 - r() * 55, k = 0.3 + r() ** 2 * 2.2; rocks.push(place([s * (13 + r() * 6), -k * 0.1, z], r() * 6, k)) }
    l.many(boulder(6, 0.7, 30), stone, rocks)
    // stalagmites rise out of the water
    const rise = new ConeGeometry(1, 1, 10, 8); rise.translate(0, 0.5, 0)
    { const p = rise.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.4 * fbm(p.getX(i) * 3 + y * 8, p.getZ(i) * 3, 3); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) } rise.computeVertexNormals() }
    l.many(rise, stone, ([[-9, -23, 4.5], [-10.2, -24, 2.4], [-14, -30, 7], [13.5, -33, 5.5], [1.5, -48, 3], [-5.5, -46, 5], [9, -58, 6], [-12, -55, 8], [12.5, -17, 3.2], [3, -70, 7]] as const).map(([x, z, h]) => place([x, -0.2, z], x, [0.35 + h * 0.13, h, 0.35 + h * 0.13])))

    // the crystals
    const gem = [0, 1].map(k => l.mat({
      noAir: true, uniforms: { gA: { value: rgb(HUES[k]) } }, decl: `uniform vec3 gA; ${LAMPS}`, side: DoubleSide,
      frag: `vec3 V=normalize(cameraPosition-vW); float f=1.-abs(dot(n,V)); float core=pow(1.-vU.y,1.4);
float vein=fb(vec2((vW.x+vW.z)*2.2,vW.y*1.3)+vK*20.); float face=.5+.5*dot(n,normalize(vec3(-.55,.5,.66)));
c=gA*(.05+.5*face*face*face+core*.75*(.4+1.2*vein))*(.7+.6*vK)*(.93+.07*sin(uT*.8+vK*30.));
c+=mix(gA,vec3(1.),.6)*(pow(f,3.)*.75+smoothstep(.62,.75,vein)*.12+smoothstep(.9,1.,vU.y)*.35); vec3 R=reflect(-V,n); c+=vec3(.7,.85,1.)*pow(max(dot(R,normalize(vec3(.4,.6,.5))),0.),30.)*.9;
c+=uSunC*shaft(vW)*pow(max(dot(n,uSun),0.),2.)*.35;
// now and then a swell of light wanders from the great cluster out through the others
float far_=length(vW-vec3(7.4,2.,-29.)), ring=mod(uT+2.,31.)*6.5; c*=1.+.85*exp(-pow((far_-ring)/6.,2.))*smoothstep(0.,.6,mod(uT+2.,31.)); c=deep(c,vW);`,
    }))
    const sets: Matrix4[][] = [[], []]
    for (const c of CLUSTERS) {
      const up = new Vector3(...c.up).normalize()
      for (let i = 0; i < c.n; i++) {
        const big = i === 0 ? 1 : i < 4 ? 0.55 + r() * 0.2 : 0.14 + r() * r() * 0.42, spread = i === 0 ? 0 : i < 4 ? 0.45 : 1.15
        const d = up.clone().add(new Vector3((r() - 0.5) * spread * 2, (r() - 0.5) * spread, (r() - 0.5) * spread * 2)).normalize()
        const at = new Vector3(...c.at).add(new Vector3((r() - 0.5), 0, (r() - 0.5)).multiplyScalar(i ? c.size * 0.34 : 0))
        const len = c.size * big, fat = len * (0.8 + r() * 0.6)
        sets[c.hue].push(new Matrix4().compose(at, new Quaternion().setFromUnitVectors(UP, d), new Vector3(fat, len, fat)))
      }
    }
    // smaller groups on blocks along both shores
    const seats: Matrix4[] = []
    for (const [x, z, k, hue] of [[-11, -22, 1.9, 1], [-14.5, -39, 2.6, 0], [-9, -50, 2.2, 1], [13, -40, 2.6, 1], [11, -52, 2.4, 0], [15, -23, 1.8, 0], [3.5, -66, 2, 0], [-15, -18, 1.3, 1]] as const) {
      const h = k * 0.75
      seats.push(place([x, k * 0.1, z], r() * 6, [k, k * 0.9, k * 0.9]))
      for (let i = 0; i < 9; i++) {
        const d = new Vector3((r() - 0.5) * (i ? 1.7 : 0.2), 1, (r() - 0.5) * (i ? 1.2 : 0.2)).normalize(), len = k * (i ? 0.3 + r() * 0.55 : 1.35)
        sets[hue].push(new Matrix4().compose(new Vector3(x + (r() - 0.5) * k * 0.7, h * 0.85, z + (r() - 0.5) * k * 0.5), new Quaternion().setFromUnitVectors(UP, d), new Vector3(len * 1.1, len, len * 1.1)))
      }
    }
    l.many(boulder(9, 0.8, 18), stone, seats)
    drips(l); bats(l)
    const g = prism(); sets.forEach((s, k) => l.many(k ? g.clone() : g, gem[k], s))

    const vines: Part[] = []
    for (let i = 0; i < 70; i++) {
      const a = r() * 6.283, x = HOLE.x + Math.cos(a) * (3.4 + r()), z = HOLE.z + Math.sin(a) * (4.2 + r()), arc = Math.acos(Math.max(-1, Math.min(1, x / 21))), y = wall(arc, z)[1] + 0.4, len = 0.8 + r() ** 2 * 4.5
      const pts = Array.from({ length: 6 }, (_, k) => new Vector3(x + Math.sin(k * 1.4 + i) * 0.18, y - len * k / 5, z + Math.cos(k + i * 2) * 0.18))
      vines.push({ g: new TubeGeometry(new CatmullRomCurve3(pts), 10, 0.03, 4), c: '#2c4a26' })
      for (let k = 1; k < 9; k++) vines.push({ g: new PlaneGeometry(0.3, 0.16), c: r() < 0.5 ? '#3c6a2c' : '#587c30', at: [x + Math.sin(k * 0.9 + i) * 0.22, y - len * k / 9, z + Math.cos(k * 0.6 + i * 2) * 0.22], turn: [r(), r() * 6, r()] })
    }
    l.add(solid(vines), l.mat({ colors: true, side: DoubleSide, noAir: true, place: 'w.x+=sin(uT*.6+w.y*.7+w.z)*.05;', frag: 'c=vC*(.12+uSunC*.5*smoothstep(2.,11.,vW.y));' }))

    // the shaft of daylight
    const long = HOLE.distanceTo(SPOT) * 1.12
    const beam = l.mat({
      side: DoubleSide, add: true, noAir: true,
      frag: `vec3 V=normalize(cameraPosition-vW); float e=pow(abs(dot(n,V)),2.6); float a=vU.x*6.2832; float s=.45+.75*fb(vec2(cos(a)*4.+sin(a)*3.,uT*.07))+.35*(vn(vec2(cos(a)*13.+sin(a)*9.,uT*.15))-.3);
c=uSunC*e*s*smoothstep(0.,.45,vU.y)*smoothstep(1.,.9,vU.y)*.085*(.55+.45*vU.y); al=1.;`,
    })
    for (const [wide, shift] of [[1, 0], [0.55, 0.7]]) {
      const tube = new CylinderGeometry(2.7 * wide, 4.6 * wide, long, 48, 1, true)
      tube.applyQuaternion(new Quaternion().setFromUnitVectors(UP, SUN))
      const m = SPOT.clone().addScaledVector(SUN, long / 2)
      l.add(tube, beam, [m.x + shift, m.y, m.z], { order: 6 })
    }
    flakes(l, 260, { kind: 'mote', a: '#ffe4b0', box: [8, 15, 8], at: [7.6, 7, -34], size: 0.045, fall: 0.12, drift: 0.15, power: 1.5 })
    flakes(l, 130, { kind: 'mote', a: '#60ffe8', b: '#c080ff', box: [26, 9, 30], at: [0, 4.5, -22], size: 0.035, fall: -0.1, drift: 0.12, power: 1.4 })
  },
}
export default scene
