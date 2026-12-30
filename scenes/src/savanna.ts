// Savanna at dusk: flat-topped acacias, tall dry grass, a herd far away, a huge low sun.
import { BufferAttribute, BufferGeometry, DoubleSide, Vector3, type Matrix4 } from 'three'
import { fbm, field, rand, ridged, rock, smooth, boulder, type Build, type Land, type V3 } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grass, mist, place, plumes, spray, wood, type Grown, type Limb } from '../../app/src/lib/land/plants'
import { contact, elephant, giraffe, hide } from './parts/animals'

const h = (x: number, z: number) => {
  const roll = fbm(x * 0.035 + 2, z * 0.035, 3) * 1.1 * smooth(-4, -30, z) + fbm(x * 0.21, z * 0.21 + 7, 3) * 0.16
  return roll + 0.55 * smooth(-12, -1, z) * smooth(2, -12, x)
}

/** An umbrella thorn: a crooked trunk that forks into rising limbs, under flat layers of fine leaves. */
function acacia(seed: number, tall: number, wide: number): Grown {
  const r = rand(seed), limbs: Limb[] = [], tips: Grown['tips'] = []
  const bend = (a: Vector3, b: Vector3, ra: number, rb: number, n: number, k: number) => {
    const p: Vector3[] = [], q: number[] = []
    for (let i = 0; i <= n; i++) {
      const v = i / n, c = a.clone().lerp(b, v)
      if (i && i < n) c.add(new Vector3((r() - 0.5) * k, (r() - 0.5) * k * 0.5, (r() - 0.5) * k))
      p.push(c); q.push(ra + (rb - ra) * v)
    }
    limbs.push({ p, r: q }); return p
  }
  const fork = new Vector3(0.06 * tall, tall * 0.38, 0)
  bend(new Vector3(), fork, tall * 0.045, tall * 0.03, 5, tall * 0.04)
  const pads: [number, number, number, number][] = [[-0.62, 0.86, 0.1, 0.42], [-0.2, 1.0, -0.15, 0.5], [0.3, 0.97, 0.12, 0.5], [0.7, 0.83, -0.05, 0.38], [0.05, 0.86, 0.35, 0.36], [-0.45, 0.72, -0.2, 0.25]]
  for (const [px, py, pz, pr] of pads) {
    const end = new Vector3(px * wide * 0.75, py * tall - 0.05 * tall, pz * wide * 0.75)
    const mid = fork.clone().lerp(end, 0.5).add(new Vector3(0, -tall * 0.02, 0)); mid.x += px * wide * 0.1
    bend(fork, mid, tall * 0.022, tall * 0.014, 4, tall * 0.05); bend(mid, end, tall * 0.014, tall * 0.006, 4, tall * 0.05)
    const R = pr * wide * 0.75
    for (let i = 0; i < 4; i++) { const a = i * 1.57 + r(), e = end.clone().add(new Vector3(Math.cos(a) * R * 0.7, tall * 0.04, Math.sin(a) * R * 0.7)); bend(end, e, tall * 0.006, tall * 0.002, 3, tall * 0.03) }
    for (let i = 0; i < 80; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * R
      tips.push({ at: new Vector3(end.x + Math.cos(a) * d, py * tall + (r() - 0.35) * tall * 0.035 + (1 - d / R) * tall * 0.05, end.z + Math.sin(a) * d), dir: new Vector3(0, 1, 0) })
    }
  }
  return { limbs, tips }
}

/** Elephants on the move: they cross the plain from left to right, one round in about 51 s. An instance's x is its
 *  place in the line; the legs swing with `rig` (x: how far down the leg, y: its turn in the step). */
const Z = -31, WAY = 54, PACE = 1.05
function walkers(l: Land, g: ReturnType<typeof elephant>, list: [number, number][], steps: number) {
  const ground = Array.from({ length: 30 }, (_, i) => h(-30 + i * 2, Z))
  const m = l.mat({
    colors: true, side: DoubleSide, uniforms: { uGround: { value: ground }, uStep: { value: steps } },
    decl: /* glsl */`#ifdef attribute
attribute vec4 rig;
#endif
uniform float uGround[30]; uniform float uStep;`,
    shape: `{ float ph=(uT*uStep+rig.y+sd)*6.28319; p.x+=sin(ph)*rig.x*.42; p.y+=max(cos(ph),0.)*rig.x*rig.x*.19;
p.y+=sin(ph*2.)*.025+sin(uT*1.9+sd*9.)*max(rig.z,0.)*.04; p.z+=sin(uT*1.1+sd*7.-rig.w*1.5)*rig.w*.09;
float ear=max(-rig.z,0.), flap=pow(max(sin(uT*.8+sd*17.),0.),3.); p.z+=sign(p.z)*ear*(.05+.22*flap); p.x+=ear*.1*flap; }`,
    place: `{ float x=mod(m[3].x+uT*${PACE}+5.,${WAY}.)-29.; float k=(x+30.)*.5; int i=int(clamp(k,0.,28.)); w.x+=x-m[3].x; w.y+=mix(uGround[i],uGround[i+1],fract(k)); }`,
    frag: 'c=vC*(.8+.4*fb(vW.xy*3.+vW.z)); c=lit(c,n,vW,0.,.6);',
  })
  l.many(g, m, list.map(([x, s]) => place([x, -0.05 * s, Z + (s < 0.6 ? 0.9 : 0)], 0, s)))
}

/** Birds going to roost: a loose ragged flock that drifts across the face of the sun. */
function roost(l: Land) {
  const P = [-0.5, 0, 0, 0.5, 0, 0, 0, -0.16, 0, -0.14, 0.02, 0, -1.2, 0.1, 0, 0.12, -0.03, 0, 0.14, 0.02, 0, 1.2, 0.1, 0, -0.12, -0.03, 0]
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3))
  g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    shape: 'float f=uT*(7.+sd*3.)+sd*50.; p.y+=sin(f)*p.x*p.x*.55*smoothstep(-.6,.2,sin(uT*.9+sd*31.));',
    place: '{ float t=mod(uT+2.,42.); w.x+=95.-t*4.6+sin(uT*.6+sd*20.)*1.6; w.y+=sin(uT*.8+sd*33.)*.9+t*.07; }',
    frag: 'c=vec3(.03,.012,.008);',
  })
  const r = rand(61), list: Matrix4[] = []
  for (let i = 0; i < 34; i++) { const a = r() * r(); list.push(place([20 + a * 28 + r() * 5, 13.5 + (r() - 0.5) * (2.5 + a * 7), -112 - r() * 12], 0, 0.75 + r() * 0.3)) }
  l.many(g, m, list)
}

const scene: Build = {
  look: {
    sun: [0.175, 0.078, -1], sunCol: '#ffac52', sunPow: 3.2, disc: 0.062, glow: '#ff7a24', glowPow: 0.75,
    top: '#4a3052', mid: '#b4503f', hor: '#f29a48', sky: '#a97a80', ground: '#6a3a1c', amb: 0.55,
    haze: [0.0021, 0.028, 0, 0.93], clouds: 0.46, cloudCol: '#ffb366', cloudDark: '#7c3548', cloudScale: 0.9,
    exposure: 0.8, dark: '#35182c', light: '#ffd49a', tint: 0.34, sat: 1.0, contrast: 1.3, bloom: 0.34, rays: 0.34, vignette: 0.45,
  },
  shot: { from: [0, 2.5, 0], to: [0, 3.55, -20], fov: 37, sway: [0.3, 0.06, 0.1] },
  make(l: Land) {
    l.sky()
    // hills: three staggered ranges, each lower and darker in front
    const hill = rock(l, { rock: '#6e4038', dark: '#33202a', grow: '#66431f', growAt: 0.8, scale: 0.03, bump: 1.4, rim: 0.3 })
    for (const [z, D, H, seed, w] of [[-330, 70, 22, 2.3, 420], [-640, 140, 62, 7.1, 820], [-1300, 300, 170, 4.6, 1600]] as const) {
      l.add(field(-w, w, z - D, z + D, l.q ? 260 : 140, 44, (x, y) => {
        const d = Math.min(1, Math.abs(y - z - D * 0.3 * fbm(x / D, seed, 3)) / D)
        const crest = 0.3 + 0.8 * ridged(x / (D * 2.4) + seed, seed * 0.4, 4) + 0.15 * fbm(x / (D * 0.5), seed, 3)
        const gully = ridged(x / (D * 0.3) + seed, y / (D * 0.7), 4) - 0.45
        return -6 + H * smooth(0, 1, 1 - d) * (crest + 0.3 * gully) + 6 * (1 - d)
      }), hill)
    }
    const soil = l.mat({ frag: 'float a=fb(vW.xz*.6),b=fb(vW.xz*.09+4.),f=vn(vW.xz*vec2(9.,3.)); c=mix(vec3(.10,.048,.018),mix(vec3(.27,.145,.035),vec3(.38,.23,.06),smoothstep(.35,.7,b)),smoothstep(.2,.75,a*.75+f*.25)); c=lit(c,mix(bend(n,vW.xz*2.,1.6),vec3(0.,1.,0.),.3),vW,.45,0.);' })
    l.add(field(-200, 200, -300, 6, 240, 200, h, 1.9), soil)

    // the trees
    const trunk = bark(l, '#4a2a18', '#150a08', 1.1), leaves = spray('leaf', 8)
    const tree = (x: number, z: number, tall: number, wide: number, seed: number, turn: number, big = 0.3) => {
      const t = acacia(seed, tall, wide), at: V3 = [x, h(x, z) - 0.15, z]
      l.many(wood(t), trunk, [place(at, turn)], { cast: true })
      crown(l, t.tips, at, turn, 1, { map: leaves, a: '#4a3a12', b: '#140c05', each: 6, big: big * 1.35, spread: 0.3, thru: 0.35, seed })
    }
    tree(8.2, -27, 8.4, 7.2, 3, 0.2)
    tree(-19, -55, 6.6, 6, 11, 2.4, 0.34)
    tree(-38, -105, 6, 6, 5, 1.1, 0.55)
    tree(31, -92, 5.5, 5.4, 17, 4, 0.55)
    tree(-6, -170, 6, 7, 23, 0.6, 0.8)

    // the family, walking into the light, and giraffes under the far trees
    const skin = hide(l, 'elephant', { rim: 0.6 }), coat = hide(l, 'giraffe', { rim: 0.6 })
    const feet: [number, number, number, number, number, number][] = []
    const stand = (x: number, z: number, s: number, turn: number, long: number, wide: number, sink = 0.05) => {
      const y = h(x, z) - sink * s
      feet.push([x, y, z, long * s, wide * s, turn]); return place([x, y, z], turn, s)
    }
    l.many(elephant({ walk: true, cell: 0.05 }), skin, [stand(3.6, -37, 1.05, 0.12, 2.2, 1.1), stand(-12.5, -66, 0.98, 0.35, 2.2, 1.1)], { cast: true })
    l.many(elephant({ trunk: 'curl', cell: 0.055 }), skin, [stand(11.4, -41, 0.94, -0.3, 2.2, 1.1)], { cast: true })
    l.many(elephant({ trunk: 'reach', headDown: 0.15, cell: 0.065 }), skin, [stand(-5, -52, 0.9, -0.12, 2.2, 1.1)], { cast: true })
    l.many(elephant({ calf: true, walk: true, cell: 0.06 }), skin, [stand(8.2, -36, 0.46, 0.05, 2.2, 1.2)], { cast: true })
    l.many(giraffe({ walk: true, cell: 0.042 }), coat, [stand(23.5, -54, 1, 3.05, 1.4, 0.7), stand(-18, -58, 1, 0.25, 1.4, 0.7)], { cast: true })
    l.many(giraffe({ neck: 0.75, cell: 0.042 }), coat, [stand(30, -64, 0.93, 3.4, 1.4, 0.7)], { cast: true })
    contact(l, feet)
    walkers(l, elephant({ cell: 0.065 }), [[0, 0.93], [-9.5, 0.8]], 0.62)
    walkers(l, elephant({ calf: true, cell: 0.07 }), [[-4.6, 0.47]], 1.15)
    roost(l)

    mist(l, [{ at: [0, 0.5, -135], w: 300, h: 7, a: 0.55 }, { at: [30, 3, -240], w: 520, h: 16, a: 0.7 }, { at: [-60, 8, -460], w: 900, h: 36, a: 0.65 }, { at: [100, 20, -950], w: 1900, h: 90, a: 0.7 }])

    const stone = rock(l, { rock: '#7a5240', dark: '#2a1712', scale: 3, bump: 2.6, rim: 0.3 })
    const mound = boulder(4, 0.8)
    l.many(mound, stone, [place([-5.6, h(-5.6, -11) - 0.05, -11], 0.5, [0.8, 0.42, 0.6]), place([-4.7, h(-4.7, -11.6) - 0.05, -11.6], 2, [0.4, 0.26, 0.35])], { cast: true })

    grass(l, 70000, { root: '#1e1006', tip: '#96682a', dry: '#c89a50', tall: 0.44, wide: 0.014 }, { near: 1.2, far: 34, h, power: 1.35, ok: (x, z) => fbm(x * 0.22 + 3, z * 0.22, 2) > -0.55 })
    grass(l, 26000, { root: '#3a200a', tip: '#a8742e', tall: 0.22, wide: 0.02 }, { near: 30, far: 85, h, seed: 7, power: 1 })
    plumes(l, 210, { stalk: '#7a5424', head: '#d9aa6a', tall: 0.9, slim: 0.06 }, { near: 3, far: 24, h, seed: 5, power: 1, ok: (x, z) => fbm(x * 0.3 + 9, z * 0.3, 2) > 0.02 })
    l.shadow([0, 0, -32], 44)
    flakes(l, 260, { kind: 'mote', a: '#ffc870', b: '#ff9a40', box: [20, 5, 18], at: [1, 2, -10], size: 0.014, fall: -0.03, drift: 0.2, power: 1.6 })
    flakes(l, 12, { kind: 'mote', a: '#ffb45a', box: [4, 2, 2], at: [0.5, 2.2, -2.6], size: 0.012, fall: -0.02, drift: 0.08, blur: 0.8 })
  },
}
export default scene
