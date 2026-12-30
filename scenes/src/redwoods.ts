// Giant redwoods in deep fog: a footpath, a small plank bridge over a creek, ferns and slanting light.
import { BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { boulder, box, fbm, field, paint, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { crown, flakes, mist, place, spray, strew, wood, type Grown, type Limb } from '../../app/src/lib/land/plants'

const SUN: [number, number, number] = [0.34, 0.6, -1]
const creek = (x: number) => -11 + Math.sin(x * 0.23 - 0.6) * 1.3 + Math.sin(x * 0.09) * 1.2
const path = (z: number) => 1.9 + Math.sin((z + 11) * 0.11) * 2.1 * smooth(1, 9, Math.abs(z + 11))
const h = (x: number, z: number) => {
  const d = Math.abs(z - creek(x)), p = Math.abs(x - path(z))
  const bed = -0.5 + 1.12 * smooth(1.3, 2.7, d + fbm(x * 0.8, z * 0.8, 2) * 0.35)
  const rough = (fbm(x * 0.13 + 7, z * 0.13, 4) * 1.2 + fbm(x * 0.55, z * 0.55, 3) * 0.25) * smooth(0.8, 3, p) * smooth(2, 4.4, d)
  return bed + rough + Math.max(0, p - 7) * 0.05 * smooth(2, 4.4, d)
}

/** A redwood stem of radius 1: buttressed foot, deep flutes, a slow taper far out of sight. */
function stem(seed: number): BufferGeometry {
  const g = new CylinderGeometry(1, 1, 1, 66, 48, true), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), v = p.getY(i) + 0.5, y = v * v * 38 + v * 6 - 0.6, a = Math.atan2(z, x)
    const foot = 0.75 * Math.pow(Math.max(0, 1 - Math.max(0, y) / 3.4), 2.4) * (0.55 + 0.9 * ridged(x * 2.3 + seed, z * 2.3, 3))
    const flute = 0.085 * fbm(x * 4 + seed * 7, z * 4 + y * 0.09, 3) + 0.035 * Math.sin(a * 17 + fbm(y * 0.2, seed, 3) * 5)
    const R = (1 - y * 0.0085) * (1 + foot + flute)
    p.setXYZ(i, x * R + Math.sin(y * 0.07 + seed) * 0.12, y, z * R + Math.cos(y * 0.05 + seed * 2) * 0.1)
  }
  g.computeVertexNormals(); return g
}

/** A sword fern: a rosette of arching fronds with paired leaflets. */
function fern(seed: number): BufferGeometry {
  const r = rand(seed), P: number[] = [], N: number[] = [], U: number[] = []
  for (let f = 0; f < 13; f++) {
    const a = f / 13 * 6.283 + r() * 0.5, len = 0.75 + r() * 0.45, lift = 0.6 + r() * 0.7, c = Math.cos(a), s = Math.sin(a)
    const at = (t: number) => [c * len * t * 0.95, len * (t * lift - t * t * 0.72), s * len * t * 0.95]
    for (let k = 1; k < 17; k++) {
      const t = k / 17, m = at(t), n = at(t + 0.075), w = 0.17 * Math.sin(Math.PI * Math.min(0.93, t * 0.85 + 0.1)) * len
      for (const side of [-1, 1]) {
        const tip = [n[0] - s * w * side, n[1] - w * 0.22 + (r() - 0.5) * 0.03, n[2] + c * w * side], base = at(t + 0.05)
        P.push(...m, ...tip, ...base)
        for (let j = 0; j < 3; j++) N.push(c * 0.25, 1, s * 0.25)
        U.push(0, t, 1, t, 0, t)
      }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2))
  return g
}

/** The plank bridge, built along z around its own middle; y 0 is the underside of the stringers. */
function bridge() {
  const r = rand(5), parts: Part[] = [], L = 6, W = 1.7
  const tone = () => ['#6a4e34', '#5c432e', '#735840', '#544032'][(r() * 4) | 0]
  for (const x of [-W / 2 + 0.14, W / 2 - 0.14]) parts.push({ g: rod(0.11, 0.11, L + 0.2, 10), c: '#3e2c1e', at: [x, 0.06, 0], turn: [Math.PI / 2, 0, 0] })
  for (let z = -L / 2 + 0.1; z < L / 2; z += 0.215) parts.push({ g: box(W + r() * 0.12, 0.07, 0.19), c: tone(), at: [(r() - 0.5) * 0.04, 0.2 + r() * 0.012, z], turn: [0, (r() - 0.5) * 0.035, 0] })
  for (const x of [-W / 2 + 0.03, W / 2 - 0.03]) {
    for (const z of [-L / 2 + 0.15, -L / 6, L / 6, L / 2 - 0.15]) parts.push({ g: box(0.11, 1.55, 0.11), c: tone(), at: [x, 0.5, z] })
    parts.push({ g: rod(0.065, 0.065, L + 0.05, 9), c: '#76593c', at: [x, 1.25, 0], turn: [Math.PI / 2, 0, 0] }, { g: rod(0.04, 0.04, L - 0.2, 7), c: '#64492f', at: [x, 0.78, 0], turn: [Math.PI / 2, 0, 0] })
  }
  return solid(parts)
}

/** Wisps of fog that wander between the trunks. */
function fog(l: Land) {
  const B: [number, number, number, number, number][] = [[-9, 3.2, -22, 15, 3.4], [6, 2.2, -26, 17, 2.8], [-2, 6, -34, 22, 6], [11, 5, -22, 13, 4], [3, 1.3, -15, 9, 1.5], [-6, 1.6, -30, 16, 2.4]]
  const m = l.mat({
    side: DoubleSide, blend: true, noAir: true,
    // each drifts some way, coming and going on the road
    shape: 'vH=fract(uT/34.+sd*3.);', place: 'w.x+=(vH-.5)*17.; w.y+=sin(vH*6.28+sd*9.)*.3;',
    frag: `vec2 q=vU, hh=q*2.-1.; float f=fb(vec2(q.x*3.2-uT*.07+vK*20.,q.y*2.2+vK*9.+uT*.02))*.7+fb(vec2(q.x*8.-uT*.19,q.y*4.5+vK*30.))*.3;
al=smoothstep(.34,.72,f)*max(0.,1.-dot(hh,hh))*smoothstep(0.,.25,vH)*smoothstep(1.,.75,vH)*.5; c=skyBase(vec3(0.,.1,-1.))*.96+uGlow*.06;`,
  })
  l.many(new PlaneGeometry(1, 1), m, B.map(([x, y, z, w, h]) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion(), new Vector3(w, h, 1))), { order: 5 })
}

/** One round: an owl comes out from behind the near trunk, glides over the creek and is lost in the fog. */
function owl(l: Land) {
  const P: number[] = [], I: number[] = []
  const v = (x: number, y: number, z: number) => (P.push(x, y, z), P.length / 3 - 1)
  // body and head as rings along +x
  const ring = [[-0.34, 0.035], [-0.2, 0.1], [0, 0.15], [0.16, 0.12], [0.24, 0.14], [0.33, 0.12], [0.38, 0.02]]
  ring.forEach(([x, r], j) => {
    for (let k = 0; k < 8; k++) v(x, Math.sin(k / 8 * 6.283) * r, Math.cos(k / 8 * 6.283) * r)
    if (j) for (let k = 0; k < 8; k++) { const a = (j - 1) * 8 + k, b = (j - 1) * 8 + (k + 1) % 8; I.push(a, b, a + 8, b, b + 8, a + 8) }
  })
  // broad rounded wings with fingered ends, and a short fan of a tail
  for (const s of [-1, 1]) {
    const lead = [[0.14, 0.08], [0.2, 0.35], [0.16, 0.65], [0.06, 0.9], [-0.06, 1.05]], back = [[-0.22, 0.08], [-0.26, 0.35], [-0.27, 0.65], [-0.24, 0.9], [-0.14, 1.04]]
    const at = lead.map((a, i) => [v(a[0], 0.02, s * a[1]), v(back[i][0], 0.01, s * back[i][1])])
    for (let i = 1; i < at.length; i++) I.push(at[i - 1][0], at[i - 1][1], at[i][0], at[i][0], at[i - 1][1], at[i][1])
  }
  const t = v(-0.28, 0, 0); I.push(t, v(-0.55, 0, 0.14), v(-0.6, 0, 0), t, v(-0.6, 0, 0), v(-0.55, 0, -0.14))
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2))
  g.setIndex(I); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    // a few slow strokes, then a long glide; half way at second 20
    shape: `float ph=mod(uT-15.5,37.), k=clamp(ph/9.,0.,1.), j=1.-k;
vec3 A=vec3(-16.,8.,-12.), B=vec3(-4.,2.6,-15.), C=vec3(4.,3.6,-19.), D=vec3(15.,13.,-34.);
vec3 go=A*j*j*j+B*3.*j*j*k+C*3.*j*k*k+D*k*k*k, fw=normalize((B-A)*j*j+(C-B)*2.*j*k+(D-C)*k*k);
vec3 rt=normalize(cross(fw,vec3(0.,1.,0.))), up=cross(rt,fw);
// leaning into the turn, so the broad wings show
{ float c=cos(.6), s=sin(.6); vec3 r0=rt; rt=r0*c+up*s; up=up*c-r0*s; }
float z=abs(p.z), work=max(smoothstep(.32,.18,k),smoothstep(.62,.78,k)), beat=ph*13.;
p.y+=mix(z*.16+sin(ph*2.)*.02*z, sin(beat)*z*.55+sin(beat-1.)*max(z-.5,0.)*.45, work);
p=fw*p.x+up*p.y+rt*p.z; vec3 o=n; n=fw*o.x+up*o.y+rt*o.z;`,
    place: 'w+=go; if(ph>9.) w.y=-60.;',
    frag: 'float bar=vn(vec2(vW.x+vW.y,vW.z)*16.); c=mix(vec3(.05,.03,.016),vec3(.2,.14,.08),bar); c=lit(c,normalize(vN),vW,.35,.6);',
  })
  l.many(g, m, [new Matrix4().makeScale(1.45, 1.45, 1.45)])
}

const scene: Build = {
  look: {
    sun: SUN, sunCol: '#ffe4b8', sunPow: 4.6, disc: 0, glow: '#ffedc8', glowPow: 0.45,
    top: '#64786e', mid: '#96a89a', hor: '#b7bfa8', sky: '#8ea498', ground: '#3c2a1c', amb: 0.85,
    haze: [0.0135, 0.012, 0, 0.95], clouds: 0,
    exposure: 1.18, dark: '#15221f', light: '#ffe8c0', tint: 0.22, sat: 0.95, contrast: 1.24, bloom: 0.3, rays: 0.18, vignette: 0.5,
  },
  shot: { from: [0, 3, 1.5], to: [0.3, 3.5, -16], fov: 50, sway: [0.22, 0.05, 0.08] },
  make(l: Land) {
    l.sky(`c*=.85+.4*smoothstep(.3,.7,fb(d.xz*3.+d.y*2.));`)
    const soil = l.mat({ frag: `float a=fb(vW.xz*.35),b=fb(vW.xz*1.6+a*2.),f=vn(vW.xz*13.),g=vn(vW.xz*vec2(31.,9.)); c=mix(vec3(.028,.014,.008),vec3(.13,.06,.025),smoothstep(.3,.7,b*.6+f*.4)); c=mix(c,vec3(.04,.07,.012),smoothstep(.5,.68,a+(f-.5)*.2)); c*=.7+.6*g;
float way=smoothstep(1.,.45,abs(vW.x-(1.9+sin((vW.z+11.)*.11)*2.1*smoothstep(1.,9.,abs(vW.z+11.))))+(b-.5)*.7); c=mix(c,mix(vec3(.12,.078,.045),vec3(.23,.165,.1),f)*(.75+.5*g),way);
c=mix(c,vec3(.015,.012,.008),smoothstep(.2,-.1,vW.y)); c=lit(c,bend(n,vW.xz*3.5,1.8),vW,.15,0.);
// patches of sun that shift as the crowns sway high above
c*=1.+(vn(vec2(vW.x+vW.z*.4,vW.z+vW.y*.6)*.75+vec2(sin(uT*.31),sin(uT*.23+2.))*.9)-.5)*.7*smoothstep(.02,.12,max(c.r,c.g));` })
    l.add(field(-60, 60, -90, 6, 260, 320, h, 1.7), soil)
    l.sea(0, { deep: '#0a120c', wave: 0.12, scale: 2.5, size: 130, mirror: 0.75, glint: 0 })

    // the giants
    const skin = l.mat({ frag: `vec2 p=vec2(vU.x*70.+vK*30.,vW.y); float a=fb(vec2(p.x*.55,p.y*.22+vn(vec2(p.x*.2,p.y*.5))*1.5)),f=ridge_,e=fb(vec2(p.x*2.6,p.y*1.3));
c=mix(vec3(.022,.01,.007),vec3(.36,.14,.058),smoothstep(.15,.85,f)); c=mix(c,vec3(.24,.16,.115),smoothstep(.5,.72,a)*.7); c*=.62+.76*e;
float moss=smoothstep(.52,.7,fb(vec2(p.x*.16,p.y*.35)+4.)+smoothstep(3.,0.,vW.y)*.22); c=mix(c,vec3(.035,.07,.012)*(.6+e),moss*.85);
n=bend(n,p*vec2(.9,.35),2.6); c=lit(c,n,vW,0.,.55); c*=1.+(vn(vec2(vW.x+vW.z*.4,vW.z+vW.y*.6)*.75+vec2(sin(uT*.31),sin(uT*.23+2.))*.9)-.5)*.7*smoothstep(.02,.12,max(c.r,c.g));`.replace('f=ridge_', 'f=abs(vn(vec2(p.x*1.15+vn(vec2(p.x*.3,p.y*.7))*2.,p.y*.11))-.5)*3.2') })
    const giants: { x: number; z: number; R: number }[] = [
      { x: -5.3, z: -5.5, R: 1.35 }, { x: -7.6, z: -17, R: 1.9 }, { x: 7.4, z: -7.5, R: 1.25 }, { x: -3.6, z: -27, R: 1.3 }, { x: 9.8, z: -20, R: 2.1 }, { x: 5.6, z: -36, R: 1.5 }, { x: -12, z: -34, R: 1.7 }, { x: 13, z: -38, R: 1.6 },
    ]
    const r = rand(29)
    for (let i = 0; i < 500 && giants.length < 58; i++) {
      const x = (r() - 0.5) * 80, z = -30 - r() * 55, R = 0.45 + r() * r() * 1.5
      if (Math.abs(x - path(z)) < R + 2.2 || giants.some(g => Math.hypot(g.x - x, g.z - z) < g.R + R + 2)) continue
      giants.push({ x, z, R })
    }
    for (let v = 0; v < 3; v++) l.many(stem(v * 3.3 + 1), skin, giants.filter((_, i) => i % 3 === v).map(g => place([g.x, h(g.x, g.z), g.z], Math.PI + (r() - 0.5) * 1.2, [g.R, 1, g.R], new Vector3((r() - 0.5) * 0.025, 1, (r() - 0.5) * 0.025))), { cast: true })

    // boughs: short dead limbs and drooping sprays of needles
    const limbs: Limb[] = [], tips: Grown['tips'] = [], up = new Vector3(0, 1, 0)
    for (const g of giants) for (let k = 0; k < 9; k++) {
      const y = 7 + r() * 17, a = r() * 6.283, len = 1.6 + r() * 3, from = new Vector3(g.x + Math.cos(a) * g.R * 0.75, y, g.z + Math.sin(a) * g.R * 0.75)
      const p = [from], q = [0.09 + r() * 0.06]
      for (let j = 1; j <= 4; j++) { const t = j / 4; p.push(from.clone().add(new Vector3(Math.cos(a) * len * t, len * (0.18 * t - 0.45 * t * t) + (r() - 0.5) * 0.2, Math.sin(a) * len * t))); q.push(q[0] * (1 - 0.8 * t)); if (y > 9) for (let n = 0; n < 3; n++) tips.push({ at: p[j].clone().add(new Vector3((r() - 0.5) * 0.9, -r() * 0.4, (r() - 0.5) * 0.9)), dir: up }) }
      if (g.z > -40) limbs.push({ p, r: q })
    }
    const deadwood = l.mat({ side: DoubleSide, frag: 'c=vec3(.07,.038,.022)*(.6+.8*fb(vU*vec2(8.,5.))); c=lit(c,n,vW,0.,.4);' })
    l.add(wood({ limbs, tips: [] }), deadwood)
    // young trees and hazel between the trunks
    const young = strew(l, 90, { near: 14, far: 60, h, seed: 23, power: 1, ok: (x, z) => Math.abs(x - path(z)) > 2.6 && Math.abs(z - creek(x)) > 2.4 })
    const shoots: Limb[] = []
    for (const p of young) {
      const tall = 1.6 + p.r() * 3.4, top = new Vector3(p.x + (p.r() - 0.5) * 0.4, p.y + tall, p.z)
      shoots.push({ p: [new Vector3(p.x, p.y - 0.1, p.z), new Vector3(p.x, p.y + tall * 0.55, p.z), top], r: [0.06, 0.035, 0.008] })
      for (let i = 0; i < 40; i++) { const v = 0.25 + p.r() * 0.75, w = (1.05 - v) * tall * 0.34; tips.push({ at: new Vector3(p.x + (p.r() - 0.5) * 2 * w, p.y + tall * v, p.z + (p.r() - 0.5) * 2 * w), dir: up }) }
    }
    l.add(wood({ limbs: shoots, tips: [] }), deadwood)
    crown(l, tips, [0, 0, 0], 0, 1, { map: spray('frond', 7), a: '#4a6a28', b: '#0a1a0c', each: 4, big: 1.05, spread: 0.55, thru: 0.55, seed: 8, cast: false })

    // ferns, thick along the creek and the path
    const green = l.mat({ side: DoubleSide, frag: 'float a=fb(vW.xz*.4); c=mix(vec3(.018,.06,.012),vec3(.10,.22,.03),clamp(vU.y*.7+vK*.4+a-.5,0.,1.)); c=mix(c,vec3(.22,.11,.025),step(.9,vK)*.8); c*=.75+.5*vn(vW.xz*17.); c=lit(c,n,vW,.6,0.); c*=mix(.55,1.,smoothstep(0.,.5,vU.y));', place: 'w.x+=sin(uT*1.1+sd*40.+w.z)*.025*uv.y*uWind;' })
    for (const [seed, k, near, far] of [[2, 330, 2.8, 16], [9, 420, 10, 34], [14, 300, 30, 62]] as const) {
      const at = strew(l, l.n(k), { near, far, h, seed, power: 1.1, ok: (x, z) => Math.abs(x - path(z)) > 1.15 && h(x, z) > 0.2 && fbm(x * 0.2 + 3, z * 0.2, 3) > -0.14 })
      l.many(fern(seed), green, at.map(p => { const s = 0.55 + p.r() * 0.65; return place([p.x, p.y - 0.06, p.z], p.r() * 6.283, s, new Vector3((p.r() - 0.5) * 0.3, 1, (p.r() - 0.5) * 0.3)) }))
    }
    const fore: [number, number, number][] = [[3.9, -3.4, 1], [5, -4.8, 1.25], [4.4, -6.6, 0.8], [-1.9, -2.8, 0.85], [3.6, -1.6, 0.7]]
    l.many(fern(5), green, fore.map(([x, z, k]) => place([x, h(x, z) - 0.05, z], x * 3, k)), { cast: true })
    // small stuff on the floor: needles, twigs, cones
    const litter = l.mat({ side: DoubleSide, frag: 'c=mix(vec3(.05,.02,.008),vec3(.28,.14,.05),vK); c=lit(c,n,vW,.2,0.);' })
    const bit = new PlaneGeometry(1, 0.09); bit.rotateX(-Math.PI / 2)
    l.many(bit, litter, strew(l, l.n(3200), { near: 2, far: 17, h, seed: 33, power: 1.1, ok: (x, z) => h(x, z) > 0.1 }).map(p => place([p.x, p.y + 0.015, p.z], p.r() * 6.283, 0.07 + p.r() * 0.2, new Vector3((p.r() - 0.5) * 0.3, 1, (p.r() - 0.5) * 0.3))))

    const stone = rock(l, { rock: '#5c5a52', dark: '#1a1b17', grow: '#37521a', growAt: 0.52, scale: 3, bump: 2.6, rim: 0.3 })
    const stones = strew(l, 130, { near: 5, far: 30, h, seed: 6, power: 1, ok: (x, z) => Math.abs(z - creek(x)) < 2.3 && Math.abs(x - path(z)) > 1.3 })
    l.many(boulder(3, 0.7, 18), stone, stones.map(p => { const s = 0.12 + p.r() * p.r() * 0.6; return place([p.x, p.y + s * 0.1, p.z], p.r() * 6, [s, s * 0.75, s * (0.7 + p.r() * 0.5)]) }), { cast: true })
    // a fallen giant
    const fallen = stem(8)
    l.many(fallen, skin, [new Matrix4().compose(new Vector3(-9.5, h(-7, -15.5) + 0.2, -14), new Quaternion().setFromUnitVectors(up, new Vector3(1, 0, -0.65).normalize()), new Vector3(0.42, 0.24, 0.42))], { cast: true })

    // the bridge rests with both ends on the banks
    const z = creek(path(-11)), at: V3 = [path(z), 0.55, z]
    l.add(bridge(), paint(l, { wear: 0.7, scale: 9, rim: 0.7, extra: 'c*=.75+.5*vn(vec2(vW.x*30.,vW.z*4.+vW.y*30.)); c=mix(c,c*vec3(.5,.9,.35),smoothstep(.55,.72,fb(vW.xz*3.+vW.y))*.6);' }), at, { cast: true })

    // light coming down between the crowns
    const s = new Vector3(...SUN).normalize()
    const shaft = l.mat({ side: DoubleSide, add: true, noAir: true, frag: 'float e=smoothstep(0.,.5,vU.x)*smoothstep(1.,.5,vU.x)*smoothstep(0.,.3,vU.y)*smoothstep(1.,.55,vU.y); float st=smoothstep(.35,.75,fb(vec2(vU.x*5.+vK*30.,uT*.05+vK*9.))); c=vec3(1.,.9,.66); al=e*(.08+st*1.3)*.11*smoothstep(3.,12.,length(vW-cameraPosition))*(.4+1.3*vn(vec2(uT*.23+vK*31.,vK*17.)));' })
    const q = new Quaternion().setFromUnitVectors(up, s), beams: Matrix4[] = []
    for (const [x, zz, w] of [[-3, -19, 1.2], [1.5, -24, 2.2], [3, -16, 0.9], [4, -42, 3], [3, -32, 1.3], [-6, -38, 2.4], [11, -28, 1.5]]) beams.push(new Matrix4().compose(new Vector3(x, 0, zz).addScaledVector(s, 11), q, new Vector3(w, 26, 1)))
    l.many(new PlaneGeometry(1, 1), shaft, beams, { order: 6 })

    mist(l, [{ at: [-10, 1, -33], w: 44, h: 4, a: 0.5 }, { at: [14, 2, -45], w: 60, h: 7, a: 0.6 }, { at: [2, 4, -62], w: 100, h: 13, a: 0.65 }, { at: [8, 0.6, -19], w: 16, h: 1.6, a: 0.35 }, { at: [-6, 0.5, -11], w: 12, h: 1, a: 0.4 }])
    fog(l)
    owl(l)
    l.shadow([0, 0, -16], 26)
    flakes(l, 220, { kind: 'mote', a: '#fff0c8', box: [12, 6, 16], at: [2, 3, -10], size: 0.01, fall: 0.02, drift: 0.07, power: 1.2 })
    flakes(l, 40, { kind: 'leaf', a: '#a86a28', b: '#70401a', box: [12, 8, 14], at: [1, 4, -9], size: 0.03, fall: 0.3, drift: 0.2 })
  },
}
export default scene
