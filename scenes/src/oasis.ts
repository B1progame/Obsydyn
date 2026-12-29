// An oasis at dusk: palms around a still pool between dunes, two tents, a camp fire, the first stars.
import { AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, SphereGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { boulder, box, fbm, field, noise, rand, rgb, ridged, rock, rod, smooth, solid, paint, mix, type Part, type Build, type Land, type V3 } from '../../app/src/lib/land/kit'
import { bark, flakes, grass, mist, place, plumes, wood, type Limb } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

const FIRE: V3 = [9.3, 0.62, -20.5]
/** Below 1 the pool, about 1 its shore. */
const pool = (x: number, z: number) => Math.hypot((x + 3.5) / 12.5, (z + 25) / 12) * (1 + 0.2 * fbm(x * 0.13, z * 0.13 + 4, 3))
const camp = (x: number, z: number) => smooth(8.5, 5, Math.hypot(x - 11, (z + 23) * 0.9))
const dune = (x: number, z: number) => {
  // long ridges with a soft windward side and a sharp crest
  const w = z + x * 0.42 + 46 * fbm(x * 0.006, z * 0.006 + 2, 3)
  const f = ((w / 118) % 1 + 1) % 1, crest = f < 0.72 ? smooth(0, 0.72, f) ** 1.5 : 1 - smooth(0.72, 1, f) ** 0.7
  return crest * (6 + 10 * Math.max(0, fbm(x * 0.008 + 7, z * 0.008, 3) + 0.4)) + 3 * fbm(x * 0.022, z * 0.022, 3)
}
const h = (x: number, z: number) => {
  const p = pool(x, z), far = smooth(1.8, 6.5, p) * (1 - 0.82 * smooth(60, 10, Math.abs(x)) * smooth(-40, -5, z))
  let y = 0.62 + dune(x, z) * far + 0.16 * fbm(x * 0.16, z * 0.16, 3)
  y += smooth(-9, 4, z) * 1.3 * smooth(2, 18, Math.abs(x + 4))
  y = mix(y, 0.6, camp(x, z))
  return y - 1.9 * smooth(1.16, 0.62, p)
}

/** One palm frond, a metre long along +x: a bowed rib with narrow leaflets on both sides. */
function frondShape(seed: number): BufferGeometry {
  const P: number[] = [], U: number[] = [], r = rand(seed), rib = (t: number) => new Vector3(t, 0.34 * t - 0.62 * t * t, 0)
  const tri = (a: Vector3, b: Vector3, c: Vector3, t: number) => { P.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); U.push(0, t, 0, t, 1, t) }
  for (let i = 0; i < 12; i++) { const a = rib(i / 12), b = rib((i + 1) / 12), w = 0.011 * (1 - i / 14); tri(a.clone().setZ(-w), a.clone().setZ(w), b, i / 12) }
  for (let i = 0; i < 46; i++) for (const s of [-1, 1]) {
    const t = 0.08 + i / 50 + r() * 0.012, a = rib(t), b = rib(t + 0.022), len = 0.27 * Math.sin(Math.PI * (0.12 + t * 0.83)) * (0.8 + r() * 0.35)
    const tip = a.clone().add(new Vector3(len * 0.6, -len * (0.25 + r() * 0.45), s * len * 0.72))
    tri(a, b, tip, t)
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals(); return g
}

function palms(l: Land) {
  const r = rand(5), limbs: Limb[] = [], fr: Matrix4[][] = [[], []], nuts: Matrix4[] = []
  // x, z, height, lean towards x and z
  const at: [number, number, number, number, number][] = [
    [15.5, -31, 13, -4, 1], [18, -34, 10.5, -1, 0], [13.5, -36, 8.5, -2.6, 0.5], [19.5, -28, 8.5, 1.8, 1], [23, -40, 12, 1, 0], [21, -16.5, 7.4, -2.8, -1],
    [-17, -35, 9, 2.6, 0], [-19.5, -33, 6.5, -0.8, 1], [-15.5, -40, 11, 0.6, 0], [2, -41, 7.5, -1.4, 0.5], [-1, -43, 5.5, 1.2, 1], [30, -62, 10, 0.5, 0], [-34, -70, 9, 1, 0],
  ]
  for (const [x, z, H, lx, lz] of at) {
    const y = h(x, z) - 0.15, p: Vector3[] = [], q: number[] = []
    for (let i = 0; i <= 10; i++) { const t = i / 10; p.push(new Vector3(x + lx * t * t, y + H * t * (1.04 - 0.04 * t), z + lz * t * t)); q.push(0.34 - 0.15 * t + (i === 0 ? 0.14 : 0) + (i === 10 ? 0.1 : 0)) }
    limbs.push({ p, r: q })
    const top = p[10]
    for (let i = 0; i < 24; i++) {
      const up = 1.05 - (i / 24) * 1.75 + (r() - 0.5) * 0.25, turn = i * 2.4 + r() * 0.5, s = H * 0.2 + 2.1 + r() * 0.8
      const Q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), up)).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (r() - 0.5) * 0.8))
      const size = s * (up < -0.4 ? 0.75 : 1)
      fr[up < -0.45 ? 1 : 0].push(new Matrix4().compose(top.clone(), Q, new Vector3(size, size, size)))
    }
    for (let i = 0; i < 9; i++) nuts.push(place([top.x + (r() - 0.5) * 0.7, top.y - 0.25 - r() * 0.35, top.z + (r() - 0.5) * 0.7], r() * 6, 0.16 + r() * 0.06))
  }
  l.many(wood({ limbs, tips: [] }), l.mat({ side: DoubleSide, frag: `float ring=fract(vU.y*3.6+vn(vec2(vU.x*9.,vU.y*2.))*.5), a=fb(vec2(vU.x*18.,vU.y*7.)); c=mix(vec3(.035,.022,.018),vec3(.2,.13,.075),a*smoothstep(.0,.55,ring)); n=normalize(n+vec3(0.,(ring-.5)*1.1,0.)); c=lit(c,n,vW,0.,1.5);` }), [new Matrix4()], { cast: true })
  const leaf = (a: string, b: string) => l.mat({
    side: DoubleSide, uniforms: { gA: { value: rgb(a) }, gB: { value: rgb(b) } }, decl: 'uniform vec3 gA,gB;',
    place: 'float k=uv.y*uv.y*length(m[0].xyz); w.y+=sin(uT*1.3+sd*40.+uv.y*2.)*k*.035*uWind; w.xz+=vec2(.93,.36)*(gust(m[3].xz)+sin(uT*1.9+sd*20.)*.2)*k*.05*uWind;',
    frag: 'c=mix(gB,gA,clamp(vK*.8+vU.y*.3,0.,1.)); c=lit(c,n,vW,.55,.5);',
  })
  const shape = frondShape(7)
  l.many(shape, leaf('#56783a', '#20382a'), fr[0], { cast: true })
  l.many(shape.clone(), leaf('#9a7440', '#4a3524'), fr[1], { cast: true })
  l.many(boulder(2, 1.25, 8), l.mat({ frag: 'c=lit(mix(vec3(.12,.045,.012),vec3(.3,.15,.03),vK),n,vW,0.,.8);' }), nuts)
}

/** A nomad tent: cloth over a ridge on two poles, pegged to the flat ground, the front open and warm inside. */
function tent(l: Land, x: number, z: number, turn: number, W: number, H: number, D: number, cloth: string, stripe: string) {
  const P: number[] = [], U: number[] = [], I: number[] = [], NU = 24, NV = 16
  const prof = (s: number) => { const a = Math.abs(s); return a < 0.72 ? 1 - a * 0.72 : 0.482 * Math.pow((1 - a) / 0.28, 0.85) } // ridge, eave, peg
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
    const s = i / NU * 2 - 1, t = j / NV, sag = 1 - 0.1 * Math.sin(Math.PI * t) - 0.02 * Math.abs(Math.sin(i * 1.3)) * Math.sin(Math.PI * t)
    P.push(s * W, prof(s) * H * sag, (t - 0.5) * D); U.push((s + 1) / 2, t)
    if (i < NU && j < NV) { const a = j * (NU + 1) + i; I.push(a, a + 1, a + NU + 1, a + 1, a + NU + 2, a + NU + 1) }
  }
  // back wall, and two flaps drawn aside at the front
  const fan = (zz: number, from: number, to: number, pull: number) => {
    const base = P.length / 3, n = 8
    for (let i = 0; i <= n; i++) { const s = mix(from, to, i / n); P.push(s * W, prof(s) * H, zz); U.push((s + 1) / 2, 0); P.push((from + (s - from) * pull) * W, 0, zz + (pull < 1 ? 0.12 * Math.sin(i * 2) : 0)); U.push((s + 1) / 2, 0) }
    for (let i = 0; i < n; i++) { const a = base + i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  }
  fan(-D / 2 + 0.02, -1, 1, 1); fan(D / 2 - 0.05, -1, -0.12, 0.4); fan(D / 2 - 0.05, 1, 0.12, 0.4)
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals()
  const y = h(x, z), m = l.add(g, l.mat({
    side: DoubleSide, uniforms: { gA: { value: rgb(cloth) }, gB: { value: rgb(stripe) }, uF: { value: new Vector3(...FIRE) } }, decl: 'uniform vec3 gA,gB,uF;',
    frag: `float st=step(.66,fract(vU.x*7.+vn(vU*vec2(3.,7.))*.12))*step(.1,abs(vU.x-.5)); float a=fb(vU*vec2(38.,9.)), w_=fb(vU*vec2(5.,6.)), weave=vn(vU*vec2(260.,190.));
float crease=fb(vec2(vU.x*26.+fb(vU*5.)*3.,vU.y*3.))-.5, drape=sin(vU.y*19.+w_*7.+vU.x*3.);
c=mix(gA,gB,st*.55*(.5+a))*(.55+.4*a+.5*w_)*(.85+.3*weave);
float patch_=step(.72,vn(floor(vU*vec2(9.,5.))*1.7+3.))*step(.12,fract(vU.x*9.))*step(.12,fract(vU.y*5.)); c=mix(c,c*vec3(.72,.8,.95),patch_*.7);
c=mix(c,vec3(.2,.11,.06)*(.7+.6*a),smoothstep(.75,.0,vW.y-.6+(a-.5)*.7)*.6);
c*=1.-.3*smoothstep(.04,.0,abs(fract(vU.x*6.)-.5)-.46);
n=normalize(n+vec3(crease*1.7,drape*.14,crease*.6+drape*.18));
vec3 base=c; c=lit(c,n,vW,.14,.45); vec3 f=uF+vec3(0.,.7,0.)-vW; float d=length(f); c+=base*vec3(2.6,1.,.3)*(.12+.88*max(dot(n,f/d),0.))/(1.+d*d*.16)*(.9+.1*sin(uT*5.)*sin(uT*3.1));
if(!gl_FrontFacing) c=base*vec3(1.5,.68,.23)*(1.25-vW.y*.3)*(.75+.5*w_)*(1.+crease);`,
  }), [x, y, z], { cast: true })
  m.rotation.y = turn; m.updateMatrix()
  const c = Math.cos(turn), s = Math.sin(turn), w = (u: number, up: number, v: number): V3 => [x + c * u + s * v, y + up, z - s * u + c * v]
  const ropes: Part[] = []
  const rope = (a: V3, b: V3) => { const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), len = d.length(), g = box(0.018, len, 0.018).applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize())); ropes.push({ g, c: '#8a7458', at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as V3 }) }
  const peg = (at: V3) => ropes.push({ g: rod(0.02, 0.035, 0.26, 6), c: '#3c2a1c', at: [at[0], at[1] + 0.08, at[2]] as V3 })
  for (const e of [-1, 1]) {
    const end = w(0, 0, e * (D / 2 + 1.25)); end[1] = h(end[0], end[2]); rope(w(0, H + 0.2, e * (D / 2 + 0.02)), end); peg(end)
    for (const u of [-1, 1]) { const g_ = w(u * (W + 0.85), 0, e * D * 0.42); g_[1] = h(g_[0], g_[2]); rope(w(u * W * 0.72, H * 0.48, e * D * 0.4), g_); peg(g_) }
  }
  l.add(solid(ropes), paint(l, { wear: 0.4, scale: 9, rim: 1.2 }), undefined, { cast: true })
  l.add(solid([
    { g: rod(0.06, 0.07, H + 0.35), c: '#4a3020', at: w(0, (H + 0.35) / 2, D / 2 + 0.02) }, { g: rod(0.06, 0.07, H + 0.3), c: '#4a3020', at: w(0, (H + 0.3) / 2, -D / 2 - 0.05) },
    { g: box(W * 1.3, 0.05, D * 0.9), c: '#4e201a', at: w(0, 0.03, 0.2), turn: [0, turn, 0] }, { g: box(W * 0.9, 0.055, D * 0.7), c: '#7c5a38', at: w(0, 0.035, 0.2), turn: [0, turn, 0] },
    { g: box(0.9, 0.3, 0.45), c: '#7a2e36', at: w(-W * 0.35, 0.2, -D * 0.28), turn: [0, turn, 0] }, { g: box(0.8, 0.28, 0.45), c: '#2d4a66', at: w(W * 0.3, 0.19, -D * 0.3), turn: [0, turn + 0.2, 0] },
  ]), paint(l, { wear: 0.4, scale: 5, extra: `c+=vC*vec3(.28,.12,.04)*fb(vW.xz*7.)*2.*smoothstep(2.8,.4,length(vW-vec3(${w(0, 1, 0).map(v => v.toFixed(2)).join(',')})));` }))
}

/** The fire: tongues of flame, its stones and logs, sparks and a thin smoke. */
function fire(l: Land) {
  const [x, y, z] = FIRE, stone = rock(l, { rock: '#6d5a50', dark: '#2a2020', scale: 8, rim: 0.4 })
  l.many(boulder(4, 0.7, 10), stone, Array.from({ length: 11 }, (_, i) => place([x + Math.cos(i * 0.571) * 0.72, y + 0.05, z + Math.sin(i * 0.571) * 0.72], i, 0.17 + (i % 3) * 0.03)))
  l.add(solid([0, 1, 2, 3].map(i => ({ g: new CylinderGeometry(0.09, 0.11, 1.05, 8), c: '#2a160c', at: [Math.sin(i * 1.57) * 0.22, 0.27, Math.cos(i * 1.57) * 0.22] as V3, turn: [-1.05, i * 1.57, 0] as V3 }))), paint(l, { wear: 0.5, extra: 'c+=vec3(2.2,.5,.05)*smoothstep(.55,.8,fb(vW.xz*14.+vW.y*9.))*smoothstep(1.1,.7,vW.y);' }), [x, y, z])
  const flame = l.mat({
    blend: true, add: true, noAir: true, side: DoubleSide,
    place: 'float i=m[3].x; vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]); w=vec3(uF.x,uF.y,uF.z)+rt*(position.x*(.95-i*.12)+(i-2.)*.14)+vec3(0.,(position.y+.5)*(1.7-abs(i-2.)*.34),(i-2.)*.05); vK=i;',
    uniforms: { uF: { value: new Vector3(...FIRE) } }, decl: 'uniform vec3 uF;',
    frag: `vec2 q=vec2(vU.x*2.-1.,vU.y); float f=fb(vec2(q.x*2.2+vK*7.,q.y*2.6-uT*2.1+vK*3.)); float d=abs(q.x+(f-.5)*q.y*1.1)-(1.-q.y)*.62*smoothstep(0.,.22,q.y+.04); al=smoothstep(.18,-.22,d+(f-.5)*.7*q.y)*smoothstep(1.,.45,q.y); if(al<.01) discard;
c=mix(vec3(2.6,.42,.03),vec3(4.2,2.3,.6),smoothstep(.55,0.,q.y+abs(q.x)*.5))*(.62+f*.5); al*=.8;`,
  })
  flame.blending = AdditiveBlending
  l.many(new PlaneGeometry(1, 1), flame, [0, 1, 2, 3, 4].map(i => new Matrix4().makeTranslation(i, 0, 0)), { order: 8 })
  // a soft warm halo around it
  l.add(new PlaneGeometry(4.6, 3.6), l.mat({ blend: true, add: true, noAir: true, noDepth: true, frag: 'float d=length((vU-.5)*2.); al=pow(max(0.,1.-d),3.)*(.17+.015*sin(uT*4.3)*sin(uT*2.7)); c=vec3(1.3,.5,.12);' }), [x, y + 0.8, z + 0.5], { order: 9 })
  flakes(l, 45, { kind: 'ember', a: '#ffb050', b: '#ff5a18', box: [1.6, 4.5, 1.6], at: [x, y + 2.8, z], size: 0.022, fall: -0.55, drift: 0.14, power: 2 })
}

const scene: Build = {
  look: {
    sun: [0.42, 0.085, -1], sunCol: '#ff8a52', sunPow: 2.6, disc: 0, glow: '#ff7a3c', glowPow: 0.75,
    top: '#0a1236', mid: '#34356c', hor: '#d9785c', sky: '#56609c', ground: '#5a3038', amb: 1.15,
    haze: [0.0011, 0.01, 0, 0.9], clouds: 0.34, cloudCol: '#ff9a74', cloudDark: '#2c2a58', cloudScale: 1.2, stars: 1,
    exposure: 1.2, dark: '#1c2150', light: '#ffc89a', tint: 0.3, sat: 0.9, contrast: 1.35, bloom: 0.55, rays: 0.12, vignette: 0.42,
  },
  shot: { from: [0, 7.2, 5], to: [0.8, 3.4, -30], fov: 42, sway: [0.35, 0.08, 0.15] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#12213c', wave: 0.16, scale: 2.2, mirror: 1, glint: 0.25, size: 1800 })
    const sand = l.mat({
      uniforms: { uF: { value: new Vector3(...FIRE) } }, decl: 'uniform vec3 uF;',
      frag: `vec2 p=vW.xz; float a=fb(p*.035), b=fb(p*.4), g=vn(p*9.);
c=mix(vec3(.3,.13,.065),vec3(.52,.27,.12),a)*(.86+.22*b+.1*g);
float wet=smoothstep(.55,.02,vW.y); float green=smoothstep(.62,.3,vW.y+(fb(p*.55)-.5)*.9)*step(.0,vW.y);
c=mix(c,mix(vec3(.035,.06,.022),vec3(.09,.11,.035),fb(p*2.3)),green*.92); c*=1.-.4*wet;
float l_=length(vW-cameraPosition); float rip=sin((p.x*.82+p.y*.57)*9.+fb(p*.55)*9.)*smoothstep(90.,12.,l_)*(1.-green);
n=normalize(n+vec3(.82,0.,.57)*rip*.2); vec3 nn=bend(n,p*2.4,.25), alb=c; c=lit(c,nn,vW,0.,1.1); c+=alb*(uTop*2.2+uMid*.7)*max(nn.y,0.)*.8; c+=alb*uSunC*pow(clamp(1.-dot(nn,normalize(cameraPosition-vW)),0.,1.),2.)*smoothstep(25.,90.,l_)*.55*smoothstep(1.5,5.,vW.y);
vec3 f=uF+vec3(0.,.75,0.)-vW; float d=length(f); vec3 gn=bend(nn,p*7.,1.8); c+=mix(vec3(.4,.2,.1),vec3(.08,.12,.04),green)*vec3(3.4,1.25,.34)*max(dot(gn,f/d),0.)*3.6/(1.+d*d*.85)*(.45+.8*vn(p*5.)+.4*vn(p*23.))*(.9+.1*sin(uT*5.)*sin(uT*3.1));`,
    })
    l.add(field(-420, 420, -760, 14, 420, 330, h, 1.9), sand, undefined, { cast: true })
    palms(l)
    tent(l, 14.6, -23, -0.55, 2.8, 3.1, 4.4, '#5c3a30', '#76503c')
    tent(l, 10.6, -29, 0.14, 2.5, 2.8, 3.8, '#6c5e50', '#4a4044')
    fire(l)
    // water jars and a saddle cloth by the fire
    // round clay jars: belly, neck and lip
    const jar = (u: number, v: number, q: number): Part[] => { const y = h(u, v), c = '#6e4430'; return [{ g: new SphereGeometry(0.24 * q, 18, 14), c, at: [u, y + 0.25 * q, v] as V3, size: [1, 1.12, 1] as V3 }, { g: new CylinderGeometry(0.09 * q, 0.13 * q, 0.18 * q, 16), c, at: [u, y + 0.56 * q, v] as V3 }, { g: new CylinderGeometry(0.13 * q, 0.1 * q, 0.05 * q, 16), c, at: [u, y + 0.66 * q, v] as V3 }] }
    l.add(solid([...jar(11.3, -20.2, 1.3), ...jar(11.75, -20.5, 1), ...jar(10.95, -19.7, 0.8), { g: box(1.5, 0.05, 1), c: '#46231c', at: [11.9, h(11.9, -18.4) + 0.03, -18.4], turn: [0, 0.6, 0] }, { g: rod(0.2, 0.2, 1.3), c: '#5a4030', at: [10.4, h(10.4, -18.2) + 0.18, -18.2], turn: [0, 0.4, Math.PI / 2] }]), paint(l, { wear: 0.4, scale: 6, rim: 1.4, extra: 'c+=vC*vec3(.5,.22,.08);' }), undefined, { cast: true })

    // the desert goes on: rocky ranges far off
    const stone = rock(l, { rock: '#8a5a58', dark: '#3c2c48', scale: 0.03, bump: 1.8, rim: 0.3 })
    range(l, stone, { x0: -1500, x1: -100, z: -950, depth: 200, high: 95, base: -8, seed: 4.4, nx: l.q ? 260 : 140 })
    range(l, stone, { x0: -900, x1: 1600, z: -1500, depth: 280, high: 180, base: -10, seed: 8.2, nx: l.q ? 300 : 150 })
    mist(l, [{ at: [-60, 6, -420], w: 800, h: 26, a: 0.55 }, { at: [120, 10, -800], w: 1500, h: 60, a: 0.7 }])

    const shore = (x: number, z: number) => { const y = h(x, z); return y > 0.02 && y < 0.95 && camp(x, z) < 0.3 }
    plumes(l, 520, { stalk: '#3c5028', head: '#a89458', tall: 1.05, full: 40, slim: 0.07 }, { near: 12, far: 55, h, seed: 8, power: 1, ok: (x, z) => shore(x, z) && noise(x * 0.3, z * 0.3) > 0.05 })
    grass(l, 26000, { root: '#10200e', tip: '#5a7a34', dry: '#9a8a44', tall: 0.42, wide: 0.022 }, { near: 8, far: 48, h, ok: shore, seed: 3, power: 1 })
    grass(l, 4200, { root: '#2a1c10', tip: '#a88448', tall: 0.5, wide: 0.012 }, { near: 4, far: 26, h, seed: 9, power: 1, ok: (x, z) => h(x, z) > 0.9 && camp(x, z) < 0.1 && ridged(x * 0.22, z * 0.22, 3) > 0.66 })
    // scrub around the foot of every palm, so each one stands in something
    const tuft = mergeGeometries([0, 1, 2, 3].map(i => frondShape(20 + i).rotateZ(0.7 + i * 0.17).rotateY(i * 1.7)))!
    const scrub = l.mat({ side: DoubleSide, frag: 'c=mix(vec3(.02,.04,.018),vec3(.11,.14,.045),vK*.6+vU.y*.4); c=lit(c,n,vW,.6,.5);' })
    const tufts: Matrix4[] = []
    for (const [x, z] of [[15.5, -31], [18, -34], [13.5, -36], [19.5, -28], [23, -40], [21, -16.5], [-17, -35], [-19.5, -33], [-15.5, -40], [2, -41], [-1, -43], [30, -62], [-34, -70]] as const) {
      const r = rand(x * 7 + z)
      for (let i = 0; i < l.n(62); i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 2.4, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; tufts.push(place([px, h(px, pz) - 0.05, pz], r() * 6.28, (0.9 + r() * 0.9) * (1 - d / 3.6), new Vector3((r() - 0.5) * 1.3, 1, (r() - 0.5) * 1.3))) }
    }
    l.many(tuft, scrub, tufts, { cast: true })
    // trodden sand, pebbles and dry twigs around the camp
    const pr = rand(64), bits: Matrix4[] = []
    for (let i = 0; i < 420; i++) { const a = pr() * 6.28, d = 0.9 + pr() ** 0.7 * 6, x = FIRE[0] + Math.cos(a) * d, z = FIRE[2] + Math.sin(a) * d; if (h(x, z) < 0.45) continue; const q = 0.02 + pr() ** 3 * 0.11; bits.push(place([x, h(x, z) + q * 0.2, z], pr() * 6, [q * (1 + pr()), q * 0.6, q])) }
    l.many(boulder(21, 0.8, 7), rock(l, { rock: '#7a5640', dark: '#2e1e1a', scale: 14, rim: 0.3 }), bits, { cast: true })
    const rocks = rock(l, { rock: '#96624c', dark: '#3a2630', scale: 3, bump: 1.6, rim: 0.7 })
    const st: [number, number, number, number][] = [[-9.5, -10.5, 1.1, 1], [-10.9, -11.4, 0.6, 2], [-7.9, -11, 0.35, 3], [5, -12.4, 0.5, 4], [-14, -17, 0.8, 5]]
    l.many(boulder(5), rocks, st.map(([x, z, s, a]) => place([x, h(x, z) + s * 0.14, z], a, s)), { cast: true })
    l.shadow([2, 0, -28], 38)
  },
}
export default scene
