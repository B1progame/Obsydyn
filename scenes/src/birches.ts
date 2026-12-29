// A birch wood in golden autumn: white trunks against low sun, shafts of light, leaves coming down and a small brook.
import { DoubleSide, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { boulder, fbm, field, rand, rock, smooth, type Build, type Land } from '../../app/src/lib/land/kit'
import { crown, flakes, grass, mist, place, plumes, spray, strew, wood, type Grown, type Limb } from '../../app/src/lib/land/plants'

const SUN: [number, number, number] = [0.3, 0.27, -1]
const brook = (z: number) => -0.6 + Math.sin(z * 0.19 + 1.1) * 1.5 + Math.sin(z * 0.07) * 1.6 + smooth(-12, -55, z) * 5
const h = (x: number, z: number) => {
  const d = Math.abs(x - brook(z)), wide = 0.95 + fbm(z * 0.3, 2, 2) * 0.35
  const bank = -0.34 + 0.52 * smooth(wide - 0.5, wide + 0.55, d + fbm(x * 0.9, z * 0.9, 2) * 0.35)
  return bank + (fbm(x * 0.11, z * 0.11 + 3, 4) * 1.1 + 0.3) * smooth(wide, wide + 5, d) + fbm(x * 0.7, z * 0.7, 3) * 0.08 + 2.5 * smooth(-35, -110, z) * fbm(x * 0.02 + 8, z * 0.02, 3)
}

/** One birch: a slim, slightly wandering stem and thin branches that rise and then hang. */
function birch(seed: number, tall: number, thick: number): { stem: Grown; twigs: Grown; tips: Vector3[] } {
  const r = rand(seed), stem: Limb = { p: [], r: [] }, twigs: Limb[] = [], tips: Vector3[] = []
  let x = 0, z = 0
  for (let i = 0; i <= 12; i++) {
    const v = i / 12
    stem.p.push(new Vector3(x, v * tall, z)); stem.r.push(thick * (1 - 0.82 * v))
    x += (r() - 0.5) * 0.16; z += (r() - 0.5) * 0.16
  }
  for (let i = 0; i < 18; i++) {
    const v = 0.26 + r() * 0.72, k = Math.floor(v * 12), from = stem.p[k].clone().lerp(stem.p[Math.min(12, k + 1)], v * 12 - k)
    const a = r() * 6.283, len = (1 - v) * 3.2 + 0.7, p = [from], q = [thick * (1 - 0.82 * v) * 0.34]
    for (let j = 1; j <= 5; j++) {
      const t = j / 5
      p.push(from.clone().add(new Vector3(Math.cos(a) * len * t + (r() - 0.5) * 0.25, len * (t * 1.05 - t * t * 0.75) + (r() - 0.5) * 0.2, Math.sin(a) * len * t + (r() - 0.5) * 0.25))); q.push(q[0] * (1 - t * 0.85))
      if (j > 2) for (let n = 0; n < 2; n++) tips.push(p[j].clone().add(new Vector3((r() - 0.5) * 0.6, -r() * 0.7, (r() - 0.5) * 0.6)))
    }
    twigs.push({ p, r: q })
  }
  return { stem: { limbs: [stem], tips: [] }, twigs: { limbs: twigs, tips: [] }, tips }
}

const scene: Build = {
  look: {
    sun: SUN, sunCol: '#ffd193', sunPow: 3.4, disc: 0.03, glow: '#ffd9a0', glowPow: 0.75,
    top: '#6f89a8', mid: '#b9bcb4', hor: '#d8bd8c', sky: '#a8a89a', ground: '#6a4a1e', amb: 0.58,
    haze: [0.0115, 0.05, 0, 0.93], clouds: 0.3, cloudCol: '#f4e2c0', cloudDark: '#9a9aa0', cloudScale: 1.4,
    exposure: 0.92, dark: '#1d2420', light: '#ffe2ae', tint: 0.26, sat: 0.9, contrast: 1.3, bloom: 0.36, rays: 0.3, vignette: 0.45,
  },
  shot: { from: [0, 2.2, 4], to: [0.4, 2.7, -20], fov: 44, sway: [0.28, 0.06, 0.08] },
  make(l: Land) {
    l.sky()
    // far wooded slopes, soft behind the trunks
    const slope = l.mat({ frag: 'float a=fb(vec2(vW.x*.16,vW.y*.3+vW.z*.1)),b=fb(vec2(vW.x*.7,vW.y*.9)); c=mix(vec3(.045,.03,.012),vec3(.24,.13,.02),smoothstep(.3,.72,a*.6+b*.45)); c=lit(c,bend(n,vec2(vW.x,vW.y)*.4,3.),vW,.4,0.);' })
    l.add(field(-220, 220, -190, -90, 200, 30, (x, z) => -3 + 20 * smooth(-95, -150, z) * (0.7 + fbm(x * 0.02, z * 0.02, 4)) + fbm(x * 0.2, z * 0.2, 3) * 2.4), slope)

    // ground: moss, wet earth and a thick fall of leaves
    const soil = l.mat({ frag: `float a=fb(vW.xz*.3),b=fb(vW.xz*1.4+a*2.),f=vn(vW.xz*14.),g=vn(vW.xz*33.); c=mix(vec3(.035,.02,.008),vec3(.19,.095,.018),smoothstep(.35,.65,b*.6+f*.4)); c=mix(c,vec3(.34,.21,.035),smoothstep(.55,.8,g)*smoothstep(.3,.6,a)); c=mix(c,vec3(.04,.065,.014),smoothstep(.54,.68,fb(vW.xz*.5+7.)));
c=mix(c,vec3(.02,.016,.01),smoothstep(.05,-.12,vW.y)); c=lit(c,bend(n,vW.xz*3.,2.),vW,.25,0.);` })
    l.add(field(-70, 70, -100, 8, 260, 300, h, 1.7), soil)
    l.sea(0, { deep: '#14130a', wave: 0.16, scale: 3.5, size: 220, mirror: 1, glint: 0.5 })

    // the wood
    const white = l.mat({ frag: `float a=fb(vec2(vU.x*5.+vK*9.,vU.y*1.3)),d=vn(vec2(vU.x*9.+vK*30.,vU.y*17.)),e=fb(vec2(vU.x*24.,vU.y*7.));
c=mix(vec3(.50,.47,.40),vec3(.74,.72,.66),a); c=mix(c,vec3(.45,.33,.2),smoothstep(.55,.7,fb(vec2(vU.x*3.,vU.y*.7+vK*7.)))*.45); c*=.8+.4*e;
c=mix(c,vec3(.045,.037,.03),smoothstep(.68,.76,d)*.85); c=mix(c,vec3(.035,.028,.022),smoothstep(.6,.68,fb(vec2(vU.x*4.+vK*40.,vU.y*2.6))));
float base=smoothstep(1.5,.1,vU.y+(e-.5)*1.6); c=mix(c,mix(vec3(.025,.018,.012),vec3(.14,.11,.075),smoothstep(.4,.6,fb(vec2(vU.x*22.,vU.y*2.)))),base);
n=normalize(n+vec3(e-.5,0.,.5-e)*.5); c=lit(c,n,vW,0.,.85);`, side: DoubleSide })
    const dark = l.mat({ side: DoubleSide, frag: 'c=vec3(.13,.085,.06)*(.6+fb(vU*vec2(9.,5.))); c=lit(c,n,vW,0.,.8);' })
    const kinds = [birch(3, 14, 0.2), birch(11, 12, 0.14), birch(27, 16, 0.24), birch(41, 10, 0.09)]
    const r = rand(17), spots: { x: number; z: number; k: number; s: number; turn: number }[] = []
    for (const [x, z, k, s] of [[-6.2, -7, 2, 1.05], [-5, -13.5, 0, 1], [-8.5, -15, 1, 1], [6.4, -7.5, 0, 1.1], [4.3, -14, 1, 1], [8.6, -13, 2, 0.95], [-3.6, -22, 3, 1.1], [6.8, -21, 3, 1], [-9.5, -9, 3, 1]]) spots.push({ x, z, k, s, turn: r() * 6.283 })
    for (let z = -17; z > -85; z -= 3.6) for (let x = -52; x < 52; x += 3.9) {
      const X = x + (r() - 0.5) * 3.2, Z = z + (r() - 0.5) * 3.2, gap = Math.abs(X - brook(Z)), lane = Math.abs(X - (-Z - 4) * 0.27)
      if (gap < 2 || (Z > -55 && lane < 2.2) || r() < 0.3 || Math.abs(X) > -Z * 0.95 + 9) continue
      spots.push({ x: X, z: Z, k: (r() * 4) | 0, s: 0.75 + r() * 0.45, turn: r() * 6.283 })
    }
    const tips: Grown['tips'] = [], up = new Vector3(0, 1, 0)
    kinds.forEach((kind, k) => {
      const mine = spots.filter(p => p.k === k), at: Matrix4[] = mine.map(p => place([p.x, h(p.x, p.z) - 0.15, p.z], p.turn, p.s, new Vector3((r() - 0.5) * 0.1, 1, (r() - 0.5) * 0.1)))
      l.many(wood(kind.stem), white, at, { cast: true })
      l.many(wood(kind.twigs), dark, at, { cast: true })
      at.forEach((M, i) => { const near = mine[i].z > -26; for (let j = 0; j < kind.tips.length; j += near ? 2 : 4) tips.push({ at: kind.tips[j].clone().applyMatrix4(M), dir: up }) })
    })
    // young birches and bushes under them
    const young = strew(l, 230, { near: 13, far: 75, h, seed: 23, power: 1, ok: (x, z) => Math.abs(x - brook(z)) > 2.2 && Math.abs(x - (-z - 4) * 0.27) > 2.5 })
    for (const p of young) for (let i = 0; i < 12; i++) tips.push({ at: new Vector3(p.x + (p.r() - 0.5) * 1.6, p.y + 0.2 + p.r() * p.r() * 2.2, p.z + (p.r() - 0.5) * 1.6), dir: up })
    const leaves = spray('leaf', 21)
    crown(l, tips.filter((_, i) => i % 2 === 0), [0, 0, 0], 0, 1, { map: leaves, a: '#d99a14', b: '#5a2e04', each: 7, big: 0.5, spread: 0.6, thru: 0.95, seed: 4 })
    crown(l, tips.filter((_, i) => i % 2 === 1), [0, 0, 0], 0, 1, { map: leaves, a: '#c8b032', b: '#3c3a08', each: 5, big: 0.46, spread: 0.6, thru: 0.95, seed: 14 })

    // mossy stones in and beside the brook
    const stone = rock(l, { rock: '#67625a', dark: '#1e1c18', grow: '#43561a', growAt: 0.62, scale: 4, bump: 2.4, rim: 0.3 })
    const stones = strew(l, 170, { near: 3, far: 45, h, seed: 6, power: 1.3, ok: (x, z) => Math.abs(x - brook(z)) < 1.8 })
    l.many(boulder(3, 0.7, 16), stone, stones.map(p => { const s = 0.07 + p.r() * p.r() * 0.34; return place([p.x, p.y + s * 0.1, p.z], p.r() * 6, [s, s * 0.8, s * (0.7 + p.r() * 0.6)]) }), { cast: true })
    // a fallen stem
    l.many(wood({ limbs: [birch(9, 5, 0.17).stem.limbs[0]], tips: [] }), white, [new Matrix4().compose(new Vector3(3.2, h(3.2, -8) + 0.12, -8), new Quaternion().setFromUnitVectors(up, new Vector3(1, 0.02, -0.45).normalize()), new Vector3(1, 1, 1))], { cast: true })

    const dry = (x: number, z: number) => h(x, z) > 0.04
    // fallen leaves lying about
    const litter = l.mat({ side: DoubleSide, frag: 'float q=length((vU-.5)*vec2(1.6,1.)); if(q>.5) discard; c=mix(vec3(.16,.055,.008),mix(vec3(.5,.28,.02),vec3(.42,.38,.07),fract(vK*7.)),vK); c*=.8+.4*vn(vU*9.); c=lit(c,n,vW,.35,0.);', cover: false })
    const leaf = new PlaneGeometry(1, 1); leaf.rotateX(-Math.PI / 2)
    l.many(leaf, litter, strew(l, l.n(6400), { near: 2.5, far: 26, h, seed: 12, power: 1.3, ok: dry }).map(p => place([p.x, p.y + 0.02 + p.r() * 0.02, p.z], p.r() * 6, 0.055 + p.r() * 0.05, new Vector3((p.r() - 0.5) * 0.7, 1, (p.r() - 0.5) * 0.7))))
    grass(l, 20000, { root: '#2a2408', tip: '#a8902c', dry: '#8a7430', tall: 0.3, wide: 0.009 }, { near: 3, far: 36, h, power: 1.2, ok: (x, z) => dry(x, z) && fbm(x * 0.35, z * 0.35, 3) > 0.02 })
    plumes(l, 70, { stalk: '#5a4420', head: '#8e6c3a', tall: 0.55, slim: 0.06 }, { near: 4, far: 28, h, seed: 5, power: 1, ok: (x, z) => dry(x, z) && Math.abs(x - brook(z)) < 4 })

    // shafts of light: thin sheets along the sun's own direction
    const s = new Vector3(...SUN).normalize()
    const shaft = l.mat({
      side: DoubleSide, add: true, noAir: true,
      frag: 'float e=smoothstep(0.,.5,vU.x)*smoothstep(1.,.5,vU.x)*smoothstep(0.,.35,vU.y)*smoothstep(1.,.6,vU.y); float st=smoothstep(.35,.75,fb(vec2(vU.x*4.+vK*30.,uT*.05+vK*9.))); c=vec3(1.,.72,.36); al=e*(.1+st*1.6)*.3*smoothstep(2.,9.,length(vW-cameraPosition));',
    })
    const beam = new PlaneGeometry(1, 1), q = new Quaternion().setFromUnitVectors(up, s)
    const beams: Matrix4[] = []
    for (const [x, z, w] of [[-5, -24, 1.1], [-1, -30, 2.2], [2.5, -19, 0.8], [5, -26, 1.6], [8, -34, 2.6], [12, -28, 1.3], [-10, -40, 2], [3, -46, 3], [15, -48, 2.4]]) {
      const face = Math.atan2(-x, 4 - z)
      beams.push(new Matrix4().compose(new Vector3(x, h(x, z), z).addScaledVector(s, 9), q.clone().multiply(new Quaternion().setFromAxisAngle(up, face)), new Vector3(w, 22, 1)))
    }
    l.many(beam, shaft, beams, { order: 6 })

    mist(l, [{ at: [-12, 0.8, -40], w: 60, h: 4, a: 0.45 }, { at: [18, 1.2, -55], w: 80, h: 6, a: 0.55 }, { at: [0, 2, -85], w: 200, h: 12, a: 0.6 }])
    l.shadow([0, 0, -20], 30)
    flakes(l, 240, { kind: 'leaf', a: '#e8a414', b: '#b85a0a', box: [16, 8, 18], at: [1, 3.5, -10], size: 0.05, fall: 0.45, drift: 0.35 })
    flakes(l, 9, { kind: 'leaf', a: '#d89410', b: '#a84c08', box: [5, 3, 2], at: [0.5, 2.6, -0.4], size: 0.045, fall: 0.35, drift: 0.3, blur: 0.6 })
    flakes(l, 200, { kind: 'mote', a: '#ffd890', box: [14, 5, 16], at: [2, 2.5, -10], size: 0.01, fall: -0.02, drift: 0.12, power: 1.3 })
  },
}
export default scene
