// A raked gravel garden in soft morning light, seen from the veranda: mossy stones, a stone lantern, a maple and hills behind a clay wall.
import { BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Matrix4, SphereGeometry, PlaneGeometry, Quaternion, Vector3, Vector4 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { boulder, box, fbm, field, noise, paint, rand, ridged, rock, rod, roof, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grass, fir, grow, mist, needles, place, spray, wood } from '../../app/src/lib/land/plants'
import { range, wooded } from '../../app/src/lib/land/scenes/ocean'

/** The stone groups: x, z, how far the rake circles them. */
const ISLES: [number, number, number][] = [[2.6, -3.2, 3.1], [-4.6, -7.6, 2.5], [8.2, -8.6, 2.2]]

function gravel(l: Land) {
  const m = l.mat({
    decl: 'uniform vec4 uI[3];', uniforms: { uI: { value: ISLES.map(([x, z, r]) => new Vector4(x, z, r, 0)) } },
    frag: /* glsl */`vec2 p=vW.xz; float ph=p.y+sin(p.x*.22)*.25; vec2 dir=vec2(cos(p.x*.22)*.055,1.); float near=9.;
for(int i=0;i<3;i++){ vec2 v=p-uI[i].xy; float d=length(v*vec2(.8,1.)); float k=d-uI[i].z; if(k<0.&&d<near){ near=d; ph=d+.11; dir=normalize(v*vec2(.64,1.)); } }
ph+=(vn(p*1.3)-.5)*.07+(vn(p*.35+4.)-.5)*.22;
float f=27., w=fwidth(ph*f), fade=1.-smoothstep(1.4,3.,w);
float deep=(.45+.75*fb(p*.8+11.))*fade;
float s=sin(ph*f), gr=(cos(ph*f)+.25*cos(ph*f*2.+1.))*.66*deep; vec2 g=dir*gr;
float px=length(fwidth(p*26.)), gf=1.-smoothstep(.5,1.8,px);
vec2 pb=p*26.+vec2(vn(p*11.),vn(p*11.+5.))*1.4;
float peb=vn(pb), tone=vn(p*61.), big=fb(p*.3), damp=smoothstep(.45,.75,fb(p*.17+3.));
vec3 nn=normalize(vec3(-g.x,1.,-g.y));
nn=normalize(nn+vec3(vn(pb+vec2(.3,0.))-peb,0.,vn(pb+vec2(0.,.3))-peb)*-1.8*gf);
c=mix(vec3(.27,.25,.215),vec3(.4,.375,.32),big)*(1.-.22*damp);
c*=1.+(peb-.5)*.45*gf+(tone-.5)*.3*gf;
c=mix(c,vec3(.12,.1,.08),smoothstep(.8,.93,vn(p*17.+7.))*gf*.7);
c*=mix(1.,.92+.1*s,deep);
for(int i=0;i<3;i++){ float d=length((p-uI[i].xy)*vec2(.8,1.45)); c*=mix(.62,1.,smoothstep(.9,1.75,d+(vn(p*3.)-.5)*.5)); }
c=lit(c,nn,vW,0.,.1);
// the shadow of a cloud passes over the garden now and then
vec2 cq=(p-uT*vec2(1.1,.45))*.085+vec2(2.2,7.3); c*=mix(1.03,.7,smoothstep(.52,.74,vn(cq)*.7+vn(cq*2.3+3.)*.3));`,
  })
  l.add(field(-30, 30, -15, 5, 60, 30, () => 0), m)
}

/** A broken field stone: lumps, a few flat fracture faces and pits. */
function crag(seed: number, n = 48) {
  const g = new SphereGeometry(1, n, n * 0.7 | 0), p = g.attributes.position, r = rand(seed + 40), v = new Vector3()
  const cuts = [...Array(9)].map(() => ({ n: new Vector3(r() - 0.5, r() * 0.8 - 0.2, r() - 0.5).normalize(), d: 0.62 + r() * 0.3 }))
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const { x, y, z } = v
    v.multiplyScalar(1 + 0.34 * fbm(x * 1.7 + seed * 5, z * 1.7 + y * 2.1, 4))
    for (const c of cuts) { const over = v.dot(c.n) - c.d; if (over > 0) v.addScaledVector(c.n, -over * 0.9) }
    v.multiplyScalar(1 + 0.16 * (ridged(x * 3.1 + y * 1.3 + seed, z * 3.1 - y * 2, 4) - 0.5) + 0.05 * noise(x * 11 + y * 5, z * 11 + seed))
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals(); return g
}

/** Weathered stones standing in ragged cushions of moss. */
function stones(l: Land) {
  const stone = rock(l, {
    rock: '#7d7a72', dark: '#34322e', scale: 5, bump: 2.2, rim: 0.35,
    extra: 'c*=.7+.6*vn(vec2(vW.x+vW.z,vW.y)*14.); c=mix(c,vec3(.33,.34,.27),smoothstep(.62,.76,fb(vec2(vW.x-vW.z,vW.y*1.3)*3.1))); float ms=smoothstep(.55,.9,fl.y*.6+fb(vW.xz*3.+vW.y*2.)*.8-vW.y*.35); c=mix(c,vec3(.045,.065,.015)*(.5+1.2*vn(vW.xz*31.+vW.y*23.)),ms);',
  })
  const moss = l.mat({
    frag: `float a=fb(vW.xz*2.1), b=vn(vW.xz*17.), d=vn(vW.xz*53.); n=bend(n,vW.xz*6.,2.4); c=mix(vec3(.028,.045,.012),vec3(.13,.16,.035),smoothstep(.28,.72,a))*(.45+.7*b+.55*d); c=mix(c,vec3(.14,.1,.05),smoothstep(.58,.74,fb(vW.xz*3.7+9.))*.8); c=lit(c,n,vW,.1,.35);`,
  })
  const r = rand(31), all: BufferGeometry[] = []
  const at = (x: number, z: number, sx: number, sy: number, sz: number) => all.push(crag(r() * 9).scale(sx, sy, sz).rotateY(r() * 6).translate(x, sy * 0.25, z))
  at(2.9, -3.5, 0.68, 1.45, 0.6); at(1.7, -3.0, 0.62, 0.7, 0.58); at(4.0, -2.7, 0.85, 0.36, 0.58); at(2.3, -2.3, 0.22, 0.2, 0.22)
  at(-4.9, -7.8, 0.9, 0.82, 0.75); at(-3.8, -7.2, 0.48, 0.42, 0.45)
  at(8.0, -8.8, 0.5, 1.05, 0.5); at(9.0, -8.3, 0.65, 0.4, 0.5)
  l.add(mergeGeometries(all)!, stone, undefined, { cast: true })
  for (const g of all) g.dispose()
  const BEDS: [number, number, number, number, number][] = [[2.4, -3.15, 2.3, 1.45, 0.3], [-4.5, -7.6, 1.9, 1.3, 0.28], [8.3, -8.6, 1.6, 1.1, 0.24]]
  const inBed = (x: number, z: number, b: (typeof BEDS)[number]) => 1 - Math.hypot((x - b[0]) / b[2], (z - b[1]) / b[3]) * (1 + 0.42 * fbm(x * 1.5, z * 1.5, 4))
  for (const b of BEDS) {
    l.add(field(b[0] - b[2] * 1.5, b[0] + b[2] * 1.5, b[1] - b[3] * 1.5, b[1] + b[3] * 1.5, 90, 70, (x, z) => {
      const k = inBed(x, z, b)
      return k <= 0 ? -0.05 : b[4] * Math.pow(k, 0.45) * (1 + 0.35 * fbm(x * 3, z * 3, 3)) + 0.015 * noise(x * 14, z * 14)
    }), moss, undefined, { cast: true })
  }
  grass(l, 5200, { root: '#141f07', tip: '#6f7f2a', dry: '#8a7a3c', tall: 0.1, wide: 0.007, thru: 0.5 }, {
    near: 9, far: 24, h: (x, z) => Math.max(...BEDS.map(b => b[4] * Math.pow(Math.max(0, inBed(x, z, b)), 0.45))) - 0.02, seed: 3, wide: 1,
    ok: (x, z) => BEDS.some(b => inBed(x, z, b) > -0.04),
  })
  // leaves that have fallen and lie still
  const leaf = new CircleGeometry(1, 5).rotateX(-Math.PI / 2), lm = l.mat({ side: DoubleSide, frag: `c=mix(vec3(.2,.045,.015),vec3(.33,.17,.03),vK)*(.6+.6*vn(vW.xz*40.)); c=lit(c,n,vW,0.,.2);` }), q = rand(77), lay: Matrix4[] = []
  for (let i = 0; i < 240; i++) {
    const near = i < 150, x = near ? 7.5 + (q() - 0.5) * (q() * 10) : -9 + q() * 20, z = near ? -3 + (q() - 0.5) * (q() * 9) : -10 + q() * 13, s = 0.035 + q() * 0.035
    lay.push(place([x, 0.018 + q() * 0.01, z], q() * 6.3, [s, s, s * 0.7], new Vector3((q() - 0.5) * 0.5, 1, (q() - 0.5) * 0.5)))
  }
  l.many(leaf, lm, lay)
}

/** A stone lantern: foot, post, table, light box with four openings, roof and jewel. */
function lantern(l: Land, x: number, z: number) {
  const S = '#8d8a80', D = '#76736b', p: Part[] = []
  const a = (g: Part['g'], c: string, y: number, dx = 0, dz = 0) => p.push({ g, c, at: [x + dx, y, z + dz] })
  a(rod(0.5, 0.62, 0.22, 6), D, 0.11); a(rod(0.34, 0.45, 0.14, 6), S, 0.29); a(rod(0.19, 0.24, 1.0, 10), S, 0.85)
  a(rod(0.52, 0.3, 0.2, 6), S, 1.44); a(box(0.36, 0.36, 0.36), '#ffd9a0', 1.72)
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) a(box(0.11, 0.42, 0.11), S, 1.74, u * 0.21, v * 0.21)
  a(box(0.56, 0.09, 0.56), D, 1.98)
  const t = roof(1.45, 0.42, 0.45); p.push({ g: t, c: D, at: [x, 2.01, z] })
  a(rod(0.09, 0.14, 0.14, 8), S, 2.47); a(boulder(2, 1, 10).scale(0.13, 0.15, 0.13), S, 2.62)
  l.add(solid(p), paint(l, { wear: 0.55, scale: 9, rim: 0.4, extra: 'c*=.65+.7*vn(vec2(vW.x+vW.z,vW.y)*31.); c=mix(c,vec3(.05,.07,.02),smoothstep(.55,.75,fb(vec2(vW.x-vW.z,vW.y*1.4)*5.))*.7); if(vC.r>.9&&vC.b<.5) c=vec3(1.5,.82,.32)*(.86+.3*vn(vec2(uT*5.,1.))+.1*sin(uT*13.)*vn(vec2(uT*1.3,4.)));' }), undefined, { cast: true })
}

/** The garden wall: clay between a stone footing and a small tiled roof. */
function wall(l: Land) {
  const p: Part[] = [], Z = -13.6
  p.push({ g: box(60, 0.4, 0.8), c: '#66635b', at: [0, 0.2, Z] }, { g: box(60, 1.75, 0.55), c: '#b08a5c', at: [0, 1.27, Z] })
  for (const y of [0.85, 1.25, 1.65]) p.push({ g: box(60, 0.05, 0.57), c: '#d9c8a4', at: [0, y, Z] })
  for (let x = -28; x <= 28; x += 3.6) p.push({ g: box(0.16, 1.8, 0.64), c: '#4a3626', at: [x, 1.3, Z] })
  p.push({ g: box(60, 0.16, 0.8), c: '#3b2c20', at: [0, 2.22, Z] })
  for (const e of [-1, 1]) p.push({ g: box(60, 0.08, 0.68), c: '#2d3138', at: [0, 2.46, Z + e * 0.28], turn: [e * 0.48, 0, 0] })
  for (let x = -29; x <= 29; x += 0.3) for (const e of [-1, 1]) p.push({ g: rod(0.055, 0.055, 0.7, 6), c: '#4a505a', at: [x, 2.51, Z + e * 0.28], turn: [Math.PI / 2 + e * 0.48, 0, 0] })
  p.push({ g: rod(0.11, 0.11, 60, 8), c: '#3a3f47', at: [0, 2.65, Z], turn: [0, 0, Math.PI / 2] })
  l.add(solid(p), paint(l, { wear: 0.4, scale: 1.7, rim: 0.25, extra: 'vec2 q=vec2(vW.x,vW.y); float st=smoothstep(.45,.75,fb(vec2(q.x*2.2,q.y*.5))), pa=fb(q*.9+5.); c*=1.-.3*st*smoothstep(.8,2.1,q.y)-.35*smoothstep(1.,.35,q.y+(pa-.5)*.5); c=mix(c,c*vec3(.75,.8,.7),smoothstep(.55,.7,pa)); c*=.86+.28*vn(q*26.+vW.z*9.);' }), undefined, { cast: true })
}

/** The veranda we stand on: deck boards on posts, one tall post, the beam and the eave above. */
function veranda(l: Land) {
  const p: Part[] = [], r = rand(5), F = 0.72
  for (let z = 3.75, i = 0; z < 11; z += 0.36, i++) {
    let x = -13 - r() * 3
    while (x < 13) { const w = 4 + r() * 4; p.push({ g: box(w - 0.02, 0.09, 0.345), c: ['#5e4734', '#67503c', '#554030', '#625140'][(r() * 4) | 0], at: [x + w / 2, F - 0.045, z] }); x += w }
  }
  p.push({ g: box(26, 0.2, 0.2), c: '#3d2819', at: [0, F - 0.19, 3.72] })
  for (let x = -10; x <= 10; x += 2.5) { p.push({ g: box(0.18, F, 0.18), c: '#3d2819', at: [x, F / 2 - 0.05, 3.9] }); p.push({ g: rod(0.2, 0.24, 0.12, 8), c: '#77746c', at: [x, 0.05, 3.9] }) }
  p.push({ g: box(0.3, 4.4, 0.3), c: '#46301f', at: [-4.55, F + 2.2, 4.1] }, { g: box(0.44, 0.14, 0.44), c: '#2b1d13', at: [-4.55, F + 0.07, 4.1] })
  // beam, rafters and the underside of the roof
  p.push({ g: box(26, 0.34, 0.24), c: '#3a2718', at: [0, 5.12, 4.1] })
  for (let x = -10; x <= 10; x += 0.75) p.push({ g: box(0.12, 0.14, 2.6), c: '#4a3220', at: [x, 5.3, 4.5], turn: [-0.12, 0, 0] })
  p.push({ g: box(26, 0.06, 2.8), c: '#2a1c12', at: [0, 5.42, 4.5], turn: [-0.12, 0, 0] })
  l.add(solid(p), paint(l, { wear: 0.45, scale: 3, rim: 0.3, extra: 'c*=.82+.36*vn(vec2(vW.x*1.4,vW.z*38.+vW.y*38.));' }))
}

/** Clipped azalea mounds along the foot of the wall. */
function shrubs(l: Land) {
  const m = l.mat({
    frag: `vec2 q=vec2(vW.x+vW.z*.7,vW.y+vW.z*.4); float a=fb(q*2.6), b=vn(q*21.), d=vn(q*47.); n=normalize(n+vec3(vn(q*13.)-.5,vn(q*13.+4.)-.5,vn(q*13.+8.)-.5)*2.4); c=mix(vec3(.018,.032,.014),vec3(.085,.12,.035),a)*(.3+1.1*b+.7*d); c=lit(c,n,vW,.2,1.1);`,
  }), r = rand(17), all: BufferGeometry[] = []
  for (const [x, s] of [[-13, 1.2], [-11.2, 0.8], [-8.4, 1.0], [-1.6, 0.75], [0, 1.15], [1.5, 0.7], [11.4, 0.9], [13.2, 1.3], [16, 1]] as [number, number][]) {
    all.push(crag(r() * 9, 40).scale(s * 1.15, s * 0.8, s * 0.8).translate(x, s * 0.25, -12.3 + r() * 0.4))
  }
  l.add(mergeGeometries(all)!, m, undefined, { cast: true })
  for (const g of all) g.dispose()
}

function tree(l: Land, seed: number, at: V3, turn: number, size: number, a: string, b: string, o: { kind?: 'maple' | 'needle' | 'leaf'; each?: number; big?: number; lean?: V3; tall?: number; wide?: number } = {}) {
  const t = grow({ seed, tall: o.tall ?? 2.4, thick: 0.24, levels: 4, bends: 0.42, rise: 0.04, wide: o.wide ?? 1.1, lean: o.lean, kids: 4 })
  const w = l.add(wood(t, 0.012), bark(l, '#5c4636', '#1d1410', 0.9), at, { cast: true })
  w.rotation.y = turn; w.scale.setScalar(size); w.updateMatrix()
  crown(l, t.tips, at, turn, size, { map: spray(o.kind ?? 'maple', seed), a, b, each: o.each ?? 1.6, big: o.big ?? 0.5, spread: 0.42, thru: 1.1, seed })
}

/** Broadleaf crowns beyond the wall: many leaf sprays, each facing out of its own clump. */
function foliage(l: Land, r: () => number) {
  const out: Matrix4[] = [], Z = new Vector3(0, 0, 1), d = new Vector3()
  for (let i = 0; i < 48; i++) {
    const x = -55 + r() * 110, z = -20 - r() * r() * 30, t = 0.9 + r() * r() * 2, y = smooth(-22, -90, z) * 3 + t * 0.6 + 1.5
    for (let k = l.n(90); k > 0; k--) {
      d.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
      const R = t * (0.55 + r() * 0.6), s = 0.45 + r() * 0.5
      const at = new Vector3(x + d.x * R * 1.25, y + d.y * R, z + d.z * R)
      d.add(new Vector3((r() - 0.5) * 0.9, 0.35 + (r() - 0.5) * 0.9, (r() - 0.5) * 0.9)).normalize()
      out.push(new Matrix4().compose(at, new Quaternion().setFromUnitVectors(Z, d), new Vector3(s, s, s)))
    }
  }
  const map = l.keep(spray('leaf', 21))
  l.many(new PlaneGeometry(1, 1), l.mat({
    side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: map } },
    place: 'w.x+=sin(uT*.9+sd*40.)*.03*uWind; vN=normalize(mat3(m)*vec3(0.,0.,1.));',
    frag: `vec4 t=texture2D(uMap,vU); al=clamp((t.a-.45)/(fwidth(t.a)+.001)+.5,0.,1.); if(al<.02) discard; c=mix(vec3(.02,.038,.014),vec3(.12,.15,.035),clamp(t.r+(vK-.5)*.8+vn(vW.xz*.3)-.7,0.,1.)); c=lit(c,normalize(vN),vW,.8,0.);`,
  }), out)
}

/** One round of the bamboo water clapper: it fills for half a minute, tips, pours out, swings back and knocks on its stone. */
const TIP = `float st=mod(uT+5.,32.);
float tilt=.42-.06*smoothstep(22.,29.,st)-.92*smoothstep(29.,29.7,st)*smoothstep(31.,30.6,st);
if(st>31.) tilt=.42+.11*exp(-(st-31.)*5.)*abs(sin((st-31.)*13.));`
function clapper(l: Land, x: number, z: number) {
  const bamboo = (frag = '', shape = '') => l.mat({ colors: true, side: DoubleSide, shape, frag: `c=vC*(.78+.3*vn(vec2(vW.x*3.+vW.z*3.,vW.y*40.))+.12*vn(vW.xy*21.)); c=lit(c,normalize(vN),vW,.1,.5);${frag}` })
  // the basin, the knocking stone under the tail and a few stones round them, all in one piece with the posts
  const fixed: Part[] = [{ g: rod(0.62, 0.52, 0.3, 20), c: '#686660', at: [x + 1.08, 0.13, z + 0.02] }, { g: boulder(9, 0.8, 16), c: '#64625a', at: [x - 0.58, 0.12, z], size: [0.24, 0.42, 0.24] }]
  for (const [u, v, k, n] of [[1.85, 0.25, 0.3, 2], [0.45, 0.55, 0.2, 4], [1.45, -0.55, 0.36, 6], [-0.95, 0.3, 0.17, 8], [2.2, -0.35, 0.22, 3]]) fixed.push({ g: boulder(n, 0.7, 14), c: '#5e5c54', at: [x + u, k * 0.25, z + v], size: [k, k, k] })
  for (const v of [-0.17, 0.17]) fixed.push({ g: rod(0.05, 0.06, 1, 10), c: '#8a7a3a', at: [x, 0.45, z + v] })
  fixed.push({ g: rod(0.025, 0.025, 0.44, 8), c: '#2a2018', at: [x, 0.8, z], turn: [Math.PI / 2, 0, 0] })
  // the pipe that brings the water, on its own post
  fixed.push({ g: rod(0.075, 0.085, 1.85, 12), c: '#7d7436', at: [x + 1.95, 0.9, z - 0.12] }, { g: rod(0.055, 0.055, 1.1, 12), c: '#9a9048', at: [x + 1.45, 1.7, z - 0.06], turn: [0, -0.1, Math.PI / 2 - 0.08] })
  for (const y of [0.5, 1.15, 1.75]) fixed.push({ g: rod(0.092, 0.092, 0.035, 12), c: '#4a4420', at: [x + 1.95, y, z - 0.12] })
  l.add(solid(fixed), bamboo(' if(abs(vC.r-vC.g)<.03){ c=vC*(.6+.8*fb(vec2(vW.x+vW.z,vW.y)*7.)); c=mix(c,vec3(.04,.07,.012),smoothstep(.5,.66,fb(vW.xz*4.+3.))*smoothstep(.3,.8,normalize(vN).y)); c=lit(c,normalize(vN),vW,0.,.35); }'), undefined, { cast: true })
  const tube: Part[] = [{ g: rod(0.115, 0.105, 1.7, 16), c: '#a89a4c', at: [0.2, 0, 0], turn: [0, 0, -Math.PI / 2] }]
  for (const u of [-0.63, -0.08, 0.52, 1.02]) tube.push({ g: rod(0.128, 0.128, 0.045, 16), c: '#5c5426', at: [u, 0, 0], turn: [0, 0, -Math.PI / 2] })
  tube.push({ g: rod(0.082, 0.082, 0.012, 14), c: '#14120a', at: [1.052, 0, 0], turn: [0, 0, -Math.PI / 2] })
  l.add(solid(tube), bamboo('', TIP + ' mat2 R=mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt)); p.xy=R*p.xy; n.xy=R*n.xy;'), [x, 0.8, z])
  // water: the thin stream from the pipe, the gush when it tips, and the rings in the basin
  const stream = new PlaneGeometry(0.09, 1).translate(0.98, 0.5, -0.03), gush = new PlaneGeometry(0.22, 0.62).translate(0.95, 0.54, 0.13), pool = new CircleGeometry(0.52, 28).rotateX(-Math.PI / 2).translate(1.08, 0.285, 0.02)
  const m = l.mat({
    side: DoubleSide, blend: true,
    // the stream ends on whatever is under it: the mouth of the tube, or the pool once that has swung away
    shape: TIP + ` vH=0.; if(n.y<.5){ if(p.z<.05){ vH=1.; float foot=mix(.27,.8+1.02*sin(tilt)+.07,smoothstep(.0,.3,tilt)); p.y=mix(foot,1.66,p.y); } else { vH=2.*step(29.3,st)*step(st,30.9); if(vH<1.) p.y-=60.; } }`,
    frag: `if(vH>1.5){ float x=vU.x*2.-1.; float f=vn(vec2(x*5.,vU.y*7.+uT*9.)); al=smoothstep(1.,.2,abs(x))*smoothstep(.2,.75,f+.25)*.8; c=vec3(.75,.8,.78)*(uAmb*.6+uSunC*.35); }
else if(vH>.5){ float x=vU.x*2.-1.; float f=vn(vec2(x*2.,vU.y*11.+uT*7.)); al=smoothstep(1.,.25,abs(x))*(.2+.55*f); c=vec3(.8,.85,.82)*(uAmb*.7+uSunC*.4); }
else { vec2 q=vU*2.-1.; float d=length(q-vec2(-.19,.1)); float hit=step(29.3,mod(uT+5.,32.))*exp(-max(mod(uT+5.,32.)-30.9,0.)*.7);
float ring=sin(d*24.-uT*7.)*exp(-d*2.2)*(.5+1.5*hit); vec3 V=normalize(cameraPosition-vW); vec3 nn=normalize(vec3(q.x*ring*.25,1.,q.y*ring*.25));
c=vec3(.012,.02,.016)+skyBase(reflect(-V,nn))*(.18+.14*max(ring,0.))+vec3(.5,.55,.5)*smoothstep(.55,1.,ring)*.3; al=smoothstep(1.,.93,length(q)); }`,
  })
  l.add(mergeGeometries([stream, gush, pool])!, m, [x, 0, z], { order: 3 })
}

const scene: Build = {
  look: {
    sun: [0.72, 0.4, -0.52], sunCol: '#ffd9a8', sunPow: 2.5, disc: 0.022, glow: '#ffd4a0', glowPow: 0.7,
    top: '#7d9fbe', mid: '#c3d0d4', hor: '#f2e0c4', sky: '#a9bfd6', ground: '#8d7a66', amb: 0.62,
    haze: [0.0042, 0.02, 0, 0.88], clouds: 0.55, cloudCol: '#fff0da', cloudDark: '#b9bccb',
    exposure: 0.98, dark: '#2b3a48', light: '#ffe6c4', tint: 0.3, sat: 0.94, contrast: 1.2, bloom: 0.32, rays: 0.16, vignette: 0.42,
  },
  shot: { from: [0, 4.1, 11.2], to: [0.7, 1.15, -3], fov: 43, sway: [0.22, 0.07, 0] },
  make(l) {
    l.sky()
    gravel(l)
    stones(l)
    lantern(l, 6.1, -2.4)
    clapper(l, -6.6, -1.5)
    wall(l)
    shrubs(l)
    veranda(l)
    // ground beyond the wall and the hills
    const hill = wooded(l, -1, { forest: '#20382a', forest2: '#54703a', rock: '#7d7a78', cliff: 0.4 })
    l.add(field(-200, 200, -200, -15, 100, 60, (x, z) => -0.05 + smooth(-22, -90, z) * (3 + 7 * fbm(x * 0.02, z * 0.02, 4))), hill)
    range(l, hill, { x0: -230, x1: 230, z: -190, depth: 60, high: 30, base: 0, seed: 2.3 })
    range(l, wooded(l, -1, { forest: '#31465a', forest2: '#4b6070', rock: '#8a8792', cliff: 0.5 }), { x0: -520, x1: 520, z: -420, depth: 100, high: 80, base: 0, seed: 6.1 })
    mist(l, [{ at: [-30, 4, -60], w: 130, h: 10, a: 0.7 }, { at: [50, 8, -130], w: 200, h: 18, a: 0.8 }, { at: [0, 14, -290], w: 500, h: 34, a: 0.75 }])
    // trees behind the wall
    tree(l, 4, [-12.5, 0, -18], 1, 1.25, '#55762c', '#1e3418', { kind: 'leaf', each: 2.2, big: 0.62 })
    tree(l, 9, [-2.5, 0, -22], 2, 1.05, '#6d8a34', '#263c1c', { kind: 'needle', each: 2.2, big: 0.62 })
    tree(l, 7, [14, 0, -19], 0.4, 1.35, '#c9772a', '#5e2a14', { each: 2, big: 0.6 })
    // a belt of conifers beyond the wall
    const fr = rand(8), belt: Matrix4[] = []
    for (let i = 0; i < 620; i++) {
      const x = -75 + fr() * 150, z = -24 - fr() * fr() * 55
      if (x > -18 && x < 4 && z > -40 && fr() < 0.6) continue
      const t = 2 + fr() * fr() * 5
      belt.push(place([x, smooth(-22, -90, z) * 3 - 0.3, z], fr() * 6.3, [t * (1 + fr() * 0.9), t, t * (1 + fr() * 0.9)]))
    }
    l.many(fir(5, 17, 13), needles(l, '#46603a', '#111d14', { rim: 0.5 }), belt, { cast: true })
    foliage(l, fr)
    // the maple at the right, reaching over the gravel
    tree(l, 12, [11.6, 0, -4.6], 0.3, 1.45, '#e2562a', '#6e1410', { lean: [-0.34, 1, 0.1], each: 2.4, big: 0.4, tall: 2.3, wide: 1.25 })
    flakes(l, 28, { kind: 'leaf', a: '#a33c1c', b: '#b0702a', box: [16, 6, 12], at: [4, 3, -1], size: 0.07, fall: 0.3, drift: 0.55 })
    flakes(l, 160, { kind: 'mote', a: '#ffd9a0', box: [18, 5, 14], at: [2, 2.5, -2], size: 0.012, fall: -0.04, drift: 0.12, power: 1.2 })
    l.shadow([1, 1, -5], 19, 2048)
  },
}
export default scene
