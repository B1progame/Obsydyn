// A clear mountain lake on an autumn morning: a jagged granite range mirrored in it, golden larches, a wooden jetty and a rowing boat.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, Vector3 } from 'three'
import { box, boulder, fbm, field, rand, rgb, ridged, rock, rod, smooth, mix, solid, paint, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { fir, flakes, grass, mist, place, plumes, strew } from '../../app/src/lib/land/plants'

/** How many metres inside the shore a point lies; below zero is water. */
const shore = (x: number, z: number) => {
  const near = z - (3.4 - 3.2 * smooth(1.5, 7, x) - 2.6 * smooth(3, 9, -x))
  const right = x - (7.4 + Math.max(0, -z - 4) * 0.42 - 9 * Math.exp(-(((z + 52) / 13) ** 2)))
  const left = -x - (10.5 + Math.max(0, -z - 8) * 0.55 - 30 * Math.exp(-(((z + 80) / 22) ** 2)))
  const far = -z - 150
  return Math.max(near, right, left, far) + 2.2 * fbm(x * 0.09, z * 0.09, 4) + 0.5 * fbm(x * 0.4, z * 0.4, 3)
}
const h = (x: number, z: number) => {
  const s = shore(x, z)
  return s > 0 ? 0.34 * Math.min(s, 3) ** 0.8 + 0.07 * Math.max(0, s - 3) + 0.14 * fbm(x * 0.6, z * 0.6, 3) * smooth(0, 1.5, s) + 9 * smooth(8, 70, s) * (0.5 + fbm(x * 0.03, z * 0.03, 3))
    : Math.max(-1.7, s * 0.3) + 0.08 * fbm(x, z, 3)
}

/** Sharp granite: one ragged crest with horns, ribs and couloirs running down to the foot. */
function crags(l: Land, m: ReturnType<Land['mat']>, o: { x0: number; x1: number; z: number; deep: number; tall: number; seed: number; n: [number, number]; lift: (x: number) => number }) {
  const s = o.seed, D = o.deep, k = l.q ? 1 : 0.55
  const g = field(o.x0, o.x1, o.z - D, o.z + D, Math.round(o.n[0] * k), Math.round(o.n[1] * k), (x, z) => {
    const u = x / D, wx = u + 0.3 * fbm(u * 1.7 + s, z / D, 3)
    const horns = ridged(wx * 1.15 + s, s * 1.3, 5), crest = (0.44 + 0.72 * horns + 0.2 * ridged(u * 4.3 + s, s, 4) + 0.1 * fbm(u * 9, s, 3)) * o.lift(x)
    const line = o.z + D * 0.28 * fbm(u * 0.8 + s, 2.2, 3)
    const rib = ridged(wx * 3.1 + s * 3, z / (D * 1.1), 5)
    const d = Math.min(1, (Math.abs(z - line) / D) * (1.55 - 1.1 * rib))
    const gully = ridged(wx * 9 + s, z / (D * 0.35), 4) - 0.45
    return o.tall * (Math.pow(1 - d, 1.2) * crest + (0.17 * gully + 0.07 * (ridged(wx * 23 + s, z / (D * 0.13), 3) - 0.45)) * Math.min(1, (1 - d) * 2.5) * crest) - (d >= 1 ? o.tall * 0.1 : 1)
  })
  return l.add(g, m)
}
const granite = (l: Land, snowAt: number, scale: number, forest: number) => l.mat({
  frag: /* glsl */`vec2 q=vec2(vW.x+vW.z*.35,vW.y*.5); float a=fb(q*${scale.toFixed(4)}*2.), b=fb(q*${scale.toFixed(4)}*11.+a*3.); vec3 fl=n;
vec3 nn=bend(n,q*${scale.toFixed(4)}*14.,3.);
float streak=vn(vec2((vW.x+vW.z*.4)*${scale.toFixed(4)}*26.+b*2.,vW.y*${scale.toFixed(4)}*3.));
c=mix(vec3(.05,.058,.078),vec3(.27,.255,.25),smoothstep(.25,.8,a*.5+b*.6))*(.7+.6*streak);
float sn=smoothstep(-.12,.12,(vW.y-${snowAt.toFixed(1)})/${(snowAt * 0.6 + 1).toFixed(1)}+(a-.5)*.9)*smoothstep(.47,.66,fl.y+(b-.5)*.6+(streak-.5)*.75);
c=mix(c,vec3(.78,.82,.9),sn);
float wood=smoothstep(.1,-.1,(vW.y-${forest.toFixed(1)})/14.+(a-.5)*1.6+(b-.5)*.6); float tree=vn(vec2(vW.x*.55,vW.y*.3+vW.z*.2)); vec3 wc=mix(vec3(.012,.035,.028),vec3(.42,.2,.012),smoothstep(.45,.72,fb(vW.xz*.035+4.)))*(.5+1.1*tree);
c=mix(c,wc,wood); c=lit(c,mix(nn,fl,sn*.5),vW,wood*.15,.2);`,
})

/** A wooden rowing boat: hull inside and out, rim, two benches and the oars laid in. */
function boat(l: Land) {
  const N = 28, M = 16, P: number[] = [], C: number[] = [], U: number[] = [], L = 1.75
  const width = (u: number) => u < 0 ? 0.68 * (1 - 0.55 * (-u) ** 3) : 0.68 * Math.pow(Math.max(0, 1 - u ** 2.4), 0.75)
  const pt = (u: number, a: number, inner: number) => {
    const w = width(u) * inner, sheer = 0.34 + 0.16 * Math.abs(u) ** 3, keel = -0.2 + 0.3 * Math.max(0, u) ** 4 + 0.1 * Math.max(0, -u) ** 4 + (1 - inner) * 0.4
    return [u * L * (0.985 + 0.015 * inner), mix(sheer, keel, Math.pow(Math.sin(a), 0.8)), Math.cos(a) * w] as V3
  }
  const col = (c: V3) => c
  const tri = (a: V3, b: V3, c: V3, k: V3) => { for (const p of [a, b, c]) { P.push(...p); C.push(...k); U.push(0, 0) } }
  const quad = (a: V3, b: V3, c: V3, d: V3, k: V3) => { tri(a, b, c, k); tri(a, c, d, k) }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const u0 = i / N * 2 - 1, u1 = (i + 1) / N * 2 - 1, a0 = j / M * Math.PI, a1 = (j + 1) / M * Math.PI
    const low = Math.abs(j + 0.5 - M / 2) < M * 0.3
    quad(pt(u0, a0, 1), pt(u1, a0, 1), pt(u1, a1, 1), pt(u0, a1, 1), col(low ? [0.035, 0.09, 0.085] : [0.42, 0.055, 0.025]))
    quad(pt(u0, a1, 0.9), pt(u1, a1, 0.9), pt(u1, a0, 0.9), pt(u0, a0, 0.9), col(j % 3 ? [0.3, 0.17, 0.07] : [0.2, 0.11, 0.045]))
  }
  for (let i = 0; i < N; i++) for (const a of [0, Math.PI]) { const u0 = i / N * 2 - 1, u1 = (i + 1) / N * 2 - 1; quad(pt(u0, a, 1.05), pt(u1, a, 1.05), pt(u1, a, 0.86), pt(u0, a, 0.86), [0.75, 0.62, 0.4]) }
  // floor boards, above the water line, so the lake never shows inside the boat
  const floorAt = (u: number): V3 => { const w = width(u) * 0.9, sheer = 0.34 + 0.16 * Math.abs(u) ** 3, keel = -0.2 + 0.3 * Math.max(0, u) ** 4 + 0.1 * Math.max(0, -u) ** 4 + 0.04
    const a = Math.asin(Math.min(1, Math.max(0, (sheer - 0.045) / (sheer - keel))) ** 1.25); return [u * L * 0.985, Math.max(0.045, keel), Math.cos(a) * w] }
  for (let i = 0; i < N; i++) { const a = floorAt(i / N * 2 - 1), b = floorAt((i + 1) / N * 2 - 1); for (let k = -3; k < 3; k++) quad([a[0], a[1], a[2] * k / 3], [b[0], b[1], b[2] * k / 3], [b[0], b[1], b[2] * (k + 1) / 3], [a[0], a[1], a[2] * (k + 1) / 3], k & 1 ? [0.16, 0.085, 0.035] : [0.11, 0.058, 0.025]) }
  for (let j = 0; j < M; j++) tri(pt(-1, j / M * Math.PI, 1), pt(-1, (j + 1) / M * Math.PI, 1), [-L, 0.42, 0], [0.42, 0.055, 0.025])
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('tone', new BufferAttribute(new Float32Array(C), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals()
  const wood = '#a07040', fit: Part[] = [
    { g: box(0.28, 0.05, 1.18), c: wood, at: [-0.45, 0.2, 0] }, { g: box(0.24, 0.05, 1.02), c: wood, at: [0.55, 0.2, 0] }, { g: box(0.3, 0.05, 0.9), c: wood, at: [-1.35, 0.22, 0] },
    ...[-1, 1].flatMap(s => [{ g: rod(0.025, 0.025, 2.1, 8), c: '#c79c62', at: [0.1, 0.3, s * 0.22] as V3, turn: [0, s * 0.07, Math.PI / 2] as V3 }, { g: box(0.5, 0.02, 0.14), c: '#c79c62', at: [1.3, 0.3, s * 0.3] as V3, turn: [0, s * 0.07, 0] as V3 }]),
  ]
  const skin = paint(l, { wear: 0.4, scale: 9, rim: 0.7 })
  return [l.add(g, skin, undefined, { cast: true }), l.add(solid(fit), skin, undefined, { cast: true })]
}

const scene: Build = {
  look: {
    sun: [0.84, 0.36, -0.4], sunCol: '#ffd29a', sunPow: 3.4, disc: 0.03, glow: '#ffdcae', glowPow: 0.5,
    top: '#154583', mid: '#4f8ac8', hor: '#c6dcec', sky: '#90b8e6', ground: '#5a5040', amb: 0.66,
    haze: [0.00075, 0.009, 0, 0.9], clouds: 0.36, cloudCol: '#fff0dc', cloudDark: '#7ea0c8', cloudScale: 1.3,
    exposure: 0.98, dark: '#0f2c52', light: '#ffe6bc', tint: 0.3, sat: 1.1, contrast: 1.34, bloom: 0.3, rays: 0.25, vignette: 0.4,
  },
  shot: { from: [0, 2.3, 7], to: [0.25, 2.75, -20], fov: 40, sway: [0.3, 0.07, 0.15] },
  make(l) {
    const r = rand(17)
    l.sky()
    l.sea(0, { deep: '#06343c', wave: 0.2, scale: 0.9, glint: 0.22 })

    crags(l, granite(l, 68, 0.012, 24), { x0: -460, x1: 500, z: -470, deep: 150, tall: 112, seed: 4.2, n: [420, 72], lift: x => 0.72 + 0.5 * Math.exp(-(((x - 70) / 110) ** 2)) + 0.22 * Math.exp(-(((x + 210) / 90) ** 2)) })
    crags(l, granite(l, 130, 0.006, 40), { x0: -1100, x1: 1100, z: -1100, deep: 250, tall: 250, seed: 8.7, n: [320, 46], lift: () => 1 })
    crags(l, granite(l, 500, 0.03, 60), { x0: -330, x1: 340, z: -255, deep: 62, tall: 36, seed: 1.4, n: [300, 50], lift: x => 0.35 + 0.65 * smooth(10, 150, Math.abs(x - 25)) })

    const soil = l.mat({ frag: `float a=fb(vW.xz*.8), b=vn(vW.xz*7.); vec3 turf=mix(vec3(.07,.075,.015),vec3(.3,.16,.02),smoothstep(.35,.7,a))*(.6+.8*b); vec3 peb=mix(vec3(.05,.055,.06),vec3(.28,.24,.19),vn(vW.xz*11.))*(.7+.6*b);
c=mix(peb,turf,smoothstep(.1,.42,vW.y+(a-.5)*.3)); c*=mix(.45,1.,smoothstep(-.02,.12,vW.y)); c=lit(c,bend(n,vW.xz*3.,1.5),vW,0.,.2);` })
    l.add(field(-36, 40, -40, 9, l.q ? 280 : 160, l.q ? 180 : 100, h), soil, undefined, { cast: true })
    l.add(field(-240, 240, -225, -39.9, l.q ? 300 : 160, l.q ? 90 : 60, h), soil)

    // larches in gold, a few dark firs between them
    const larch = fir(5, 15, 8), pine = fir(9, 13, 9)
    // boughs with ragged, open edges so they read as needles and not as cones
    const foliage = (a: string, b: string) => l.mat({
      side: DoubleSide, cover: true, uniforms: { tA: { value: rgb(a) }, tB: { value: rgb(b) } }, decl: 'uniform vec3 tA,tB;',
      place: 'w.x+=sin(uT*.8+sd*30.)*max(uv.y,0.)*max(uv.y,0.)*.012*length(m[1].xyz)*uWind;',
      frag: `float k=vn(vec2(vW.x+vW.z,vW.y)*7.)*.65+vn(vec2(vW.x-vW.z,vW.y*1.4)*17.)*.35; al=vU.y<0.?1.:step(vU.x*.42+.12,k+.08); if(al<.5) discard;
c=vU.y<0.?tB*.5:mix(tB,tA,clamp(vU.x*(.5+.7*vK)+(k-.5)*1.3,0.,1.)); c=lit(c,normalize(vN),vW,.4,.7);`,
    })
    const gold = foliage('#ffbe20', '#8a4a08'), rust = foliage('#e07c12', '#62270a'), dark = foliage('#2a5a40', '#0b2420')
    const G: Matrix4[] = [], R: Matrix4[] = [], D: Matrix4[] = []
    const tree = (x: number, z: number, tall: number, kind: number) => {
      const y = h(x, z) - 0.15, wide = tall * (0.75 + r() * 0.35)
      ;(kind < 0.55 ? G : kind < 0.78 ? R : D).push(place([x, y, z], r() * 6.28, [wide, tall, wide], new Vector3((r() - 0.5) * 0.06, 1, (r() - 0.5) * 0.06)))
    }
    // the near right bank, chosen by hand so the jetty stays free
    for (const [x, z, t, k] of [[12.2, -3.5, 7.6, 0.1], [14.5, -8, 9.5, 0.4], [11.8, -10.5, 5.2, 0.6], [16.5, -2.5, 8.5, 0.9], [15.5, -15, 8, 0.2], [13.2, -17, 4.6, 0.3], [18.5, -11, 11, 0.85], [19.5, -21, 9, 0.6], [15, -23, 6, 0.1], [22, -16, 10, 0.3], [10.8, -1.2, 3.1, 0.3], [20, -5, 9, 0.2], [-17, -13, 7.4, 0.9], [-20, -19, 9.4, 0.2], [-16, -22, 5, 0.65], [-23, -12, 8, 0.4]] as const) tree(x, z, t, k)
    for (const p of strew(l, l.n(690), { near: 22, far: 230, h, wide: 1.25, power: 1, seed: 3, ok: (x, z) => shore(x, z) > 0.8 && fbm(x * 0.05 + 2, z * 0.05, 3) > -0.28 })) tree(p.x, p.z, 4 + r() * 5 + (p.d > 100 ? 1.5 : 0), fbm(p.x * 0.04 + 9, p.z * 0.04, 3) * 1.6 + 0.5 + (r() - 0.5) * 0.5)
    for (let i = 0; i < l.n(380); i++) { const x = -190 + r() * 380, z = -152 - r() * r() * 34; if (shore(x, z) > 0.5) tree(x, z, 4 + r() * 5.5, r()) }
    l.many(larch, gold, G, { cast: true }); l.many(larch, rust, R, { cast: true }); l.many(pine, dark, D, { cast: true })

    // stones along the water, some half in it
    const stone = rock(l, { rock: '#8a857e', dark: '#222228', grow: '#8a6a18', growAt: 0.93, scale: 6, bump: 2.4, rim: 0.7 })
    const rocks: Matrix4[] = []
    for (let i = 0, t = 0; i < l.n(300) && t < 4000; t++) {
      const x = -16 + r() * 34, z = -20 + r() * 27, s = shore(x, z)
      if (s < -0.9 || s > 0.8 || (x > 0 && x < 9 && z < 1 && z > -9)) continue
      const k = 0.06 + r() ** 3 * 0.42; rocks.push(place([x, h(x, z) + k * 0.25, z], r() * 6.28, k)); i++
    }
    for (const [x, z, s] of [[-5.2, -1.5, 0.75], [-6.2, -2.1, 0.45], [-4.4, -0.8, 0.28], [-8.5, -7, 1.0], [10.5, -21, 1.3], [-13, -24, 1.6]]) rocks.push(place([x, s * 0.12, z], s * 7, [s, s * 0.8, s]))
    l.many(boulder(8, 0.62, 30), stone, rocks, { cast: true })

    // ---- the jetty: planks on two beams, on posts that stand on the bottom
    const A = new Vector3(8, 0, -0.6), B = new Vector3(1.7, 0, -5.9), along = B.clone().sub(A), len = along.length(), yaw = Math.atan2(-along.z, along.x), DECK = 0.46
    const side = new Vector3(-along.z, 0, along.x).normalize()
    const on = (t: number, s: number, y: number): V3 => [A.x + along.x * t / len + side.x * s, y, A.z + along.z * t / len + side.z * s]
    const J: Part[] = [], W = ['#8a6844', '#76563a', '#9a7a52', '#6a4e36']
    for (let t = 0.14, i = 0; t < len; t += 0.29, i++) J.push({ g: box(0.265, 0.06, 1.42 + (r() - 0.5) * 0.12), c: W[r() * 4 | 0], at: on(t, (r() - 0.5) * 0.05, DECK - 0.03 + (r() - 0.5) * 0.012), turn: [0, yaw + (r() - 0.5) * 0.035, 0] })
    for (const s of [-0.55, 0.55]) J.push({ g: box(len, 0.13, 0.13), c: '#4a3424', at: on(len / 2, s, DECK - 0.125), turn: [0, yaw, 0] })
    for (let t = len - 0.12; t > 0.5; t -= 1.75) for (const s of [-0.68, 0.68]) {
      const p = on(t, s, 0), bed = h(p[0], p[2]) - 0.3, top = DECK + (t > len - 0.5 ? 0.55 : 0.1)
      J.push({ g: rod(0.085, 0.1, top - bed, 10), c: '#57402c', at: [p[0], (top + bed) / 2, p[2]] }, { g: rod(0.095, 0.095, 0.05, 10), c: '#8a6a4a', at: [p[0], top, p[2]] })
    }
    l.add(solid(J), paint(l, { wear: 0.6, scale: 11, rim: 0.7 }), undefined, { cast: true })

    // the boat beside the end of the jetty, moving a little on the water
    const parts = boat(l), at = on(len - 2.3, -1.5, 0.02)
    const float = (t: number) => { for (const m of parts) { m.position.set(at[0], at[1] + Math.sin(t * 0.9) * 0.012, at[2]); m.rotation.set(Math.sin(t * 0.7) * 0.018, yaw + 0.1 + Math.sin(t * 0.13) * 0.025, Math.sin(t * 0.9 + 1) * 0.008); m.updateMatrix() } }
    float(0); l.each(float)
    // the line from the bow to the last post
    const post = on(len - 0.12, -0.68, DECK + 0.3), bow = new Vector3(1.72, 0.46, 0).applyAxisAngle(new Vector3(0, 1, 0), yaw + 0.1).add(new Vector3(...at))
    const line: Part[] = []
    for (let i = 0; i < 10; i++) {
      const p = (t: number) => new Vector3(...post).lerp(bow, t).add(new Vector3(0, -Math.sin(Math.PI * t) * 0.18, 0)), a = p(i / 10), b = p((i + 1) / 10), d = b.clone().sub(a)
      line.push({ g: rod(0.012, 0.012, d.length(), 5), c: '#c8b184', at: [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], turn: [0, Math.atan2(-d.z, d.x), -Math.acos(d.y / d.length())] })
    }
    l.add(solid(line), paint(l, { rim: 0.5 }))

    grass(l, 26000, { root: '#2a2408', tip: '#d8a824', dry: '#c06a14', tall: 0.34, wide: 0.012 }, { near: 3, far: 30, h, seed: 6, power: 1.2, wide: 1.2, ok: (x, z) => shore(x, z) > 0.5 && !(x > 1 && x < 9 && z < 0.8 && z > -8) })
    plumes(l, 150, { stalk: '#8a7238', head: '#f0d8a0', tall: 0.75 }, { near: 4, far: 22, h, seed: 12, power: 1, wide: 1.2, ok: (x, z) => shore(x, z) > 0.2 && shore(x, z) < 2 && !(x > 1 && x < 9 && z < 0.8 && z > -8) })
    mist(l, [{ at: [-70, 3, -140], w: 130, h: 7, a: 0.65 }, { at: [55, 3.5, -148], w: 150, h: 9, a: 0.7 }, { at: [0, 16, -330], w: 500, h: 34, a: 0.6 }], '#d8e6f2')
    l.shadow([2, 0, -8], 24)
    flakes(l, 90, { kind: 'leaf', a: '#ffb81c', b: '#e07010', box: [24, 7, 18], at: [2, 3, -8], size: 0.05, fall: 0.28, drift: 0.45 })
    flakes(l, 130, { kind: 'mote', a: '#ffe8b0', box: [20, 5, 16], at: [1, 2, -7], size: 0.012, fall: 0.01, drift: 0.1, power: 0.7 })
  },
}
export default scene
