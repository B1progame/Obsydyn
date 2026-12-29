// A still mangrove channel at dusk: stilt roots and their mirror images, a wooden canoe, fireflies.
import { CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, Vector3, BufferAttribute, BufferGeometry } from 'three'
import { boulder, box, fbm, field, mix, paint, rand, rgb, ridged, rock, rod, smooth, solid, type Build, type Land, type Part } from '../../app/src/lib/land/kit'
import { flakes, grow, mist, place, spray, wood, type Grown, type Limb } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

/** Middle and half width of the channel. */
const cx = (z: number) => 5 * Math.sin((z + 10) * 0.028) + 2 * Math.sin(z * 0.071)
const half = (z: number) => mix(13, 6.5, smooth(-10, -90, z)) + 2 * fbm(z * 0.06, 3, 2)

/** One mangrove: a crooked trunk held clear of the water by arching stilt roots. */
function mangrove(seed: number, far = false): Grown {
  const r = rand(seed), lift = 2.1 + r() * 0.8
  const top = grow({ seed: seed * 7, tall: 3.4, thick: 0.24, levels: far ? 3 : 4, bends: 0.55, rise: 0.04, wide: 1.25, kids: 4 })
  const up = (v: Vector3) => v.clone().setY(v.y + lift)
  const limbs: Limb[] = top.limbs.map(l => ({ p: l.p.map(up), r: l.r }))
  const tips = top.tips.map(t => ({ at: up(t.at), dir: t.dir }))
  const root = (from: Vector3, a: number, reach: number, thick: number) => {
    const p: Vector3[] = [], q: number[] = [], n = 9, bow = 0.25 + r() * 0.55
    for (let i = 0; i <= n; i++) {
      const t = i / n, out = reach * (1 - Math.pow(1 - t, 1.7))
      const y = from.y * (1 - Math.pow(t, 1.9)) + Math.sin(t * Math.PI) * bow * (1 - t * 0.4) - t * t * 0.55
      p.push(new Vector3(from.x + Math.cos(a) * out + (r() - 0.5) * 0.14, y, from.z + Math.sin(a) * out + (r() - 0.5) * 0.14)); q.push(thick * (1 - 0.55 * t))
    }
    limbs.push({ p, r: q })
    return p
  }
  for (let i = 0; i < (far ? 8 : 13); i++) {
    const y = lift * (0.45 + r() * 0.75), a = i * 2.4 + r(), p = root(new Vector3(0, y, 0), a, 0.9 + y * (0.45 + r() * 0.45), 0.055 + r() * 0.05)
    if (!far && r() < 0.65) root(p[3], a + (r() - 0.5) * 2.2, 0.6 + r() * 0.9, 0.035)
  }
  // thin aerial roots hanging from the boughs
  for (let i = 0; i < (far ? 0 : 7); i++) {
    const t = tips[(r() * tips.length) | 0].at, len = 1 + r() * 2.6
    limbs.push({ p: [t.clone(), new Vector3(t.x + 0.05, t.y - len * 0.5, t.z), new Vector3(t.x - 0.02, Math.max(0.2, t.y - len), t.z + 0.04)], r: [0.014, 0.012, 0.008] })
  }
  limbs.push({ p: [new Vector3(0, lift * 0.55, 0), new Vector3(0.03, lift * 0.8, 0), new Vector3(0, lift + 0.15, 0)], r: [0.14, 0.22, 0.25] })
  return { limbs, tips }
}

function forest(l: Land) {
  const barkM = l.mat({
    side: DoubleSide,
    frag: `float a=fb(vec2(vU.x*7.,vU.y*2.)),b=fb(vec2(vU.x*19.,vU.y*7.)); n=normalize(n+vec3(a-.5,b-.5,.5-a)*.9);
c=mix(vec3(.022,.018,.015),vec3(.16,.13,.1),smoothstep(.3,.75,a*.55+b*.45)); c=mix(c,vec3(.2,.21,.17),smoothstep(.62,.78,fb(vW.xz*2.+vW.y*1.3))*.55);
float tide=smoothstep(.75,.3,vW.y+(b-.5)*.3); c=mix(c,vec3(.012,.018,.01),tide); c=lit(c,n,vW,0.,1.1);`,
  })
  const kinds = [mangrove(3), mangrove(11), mangrove(19), mangrove(23, true)]
  const where: Matrix4[][] = [[], [], [], []], leaves: Matrix4[] = []
  const r = rand(5)
  const plant = (x: number, z: number, s: number, dense: number) => {
    const k = z < -46 || Math.abs(x - cx(z)) > half(z) + 9 ? 3 : (r() * 3) | 0, M = place([x, -0.05, z], r() * 6.28, s)
    where[k].push(M)
    const tips = kinds[k].tips, keep = k === 3 ? Math.min(1, dense * 2.6) : dense
    for (const t of tips) {
      if (r() > keep) continue
      const p = t.at.clone().add(new Vector3(r() - 0.5, (r() - 0.45) * 0.7, r() - 0.5).multiplyScalar(0.85)).applyMatrix4(M)
      // keep the sky over the channel open
      if (Math.abs(p.x - cx(p.z)) < half(p.z) * 0.3 && p.y > 4) continue
      const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(r() - 0.5, r() * 0.8, r() - 0.3).normalize()), sz = s * (0.6 + r() * 0.55) / Math.sqrt(keep)
      leaves.push(new Matrix4().compose(p, q, new Vector3(sz, sz, sz)))
    }
  }
  // the near trees are placed by hand so they frame the water
  for (const [x, z, s] of [[-11.5, -9, 1.25], [-15.5, -19, 1.4], [-10.5, -27, 0.95], [13.5, -16, 1.15], [17, -28, 1.35], [-17, -7, 1.2], [18, -10, 1.3]] as const) plant(x, z, s, 0.95)
  for (const side of [-1, 1]) {
    for (let z = -34; z > -135; z -= 5 + r() * 2.5) plant(cx(z) + side * (half(z) + 1 + r() * 2), z, 0.8 + r() * 0.45, z > -70 ? 0.6 : 0.35)
    for (let i = 0; i < 20; i++) { const z = -2 - r() * 130; plant(cx(z) + side * (half(z) + 7 + r() * 16), z, 0.95 + r() * 0.6, 0.35) }
  }
  for (let i = 0; i < 26; i++) { const z = -150 - r() * 50; plant((r() * 2 - 1) * 75, z, 1 + r() * 0.8, 0.28) }
  kinds.forEach((k, i) => l.many(wood(k, i === 3 ? 0.03 : 0.011), barkM, where[i], { cast: true }))
  const map = l.keep(spray('leaf', 7))
  const leafM = l.mat({
    side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: map } },
    place: 'w.x+=sin(uT*.9+sd*60.)*.025*uWind; w.y+=sin(uT*1.3+sd*31.)*.012;',
    frag: `vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.45)/ed+.5,0.,1.); if(al<.02) discard;
c=mix(vec3(.008,.02,.012),vec3(.075,.105,.03),clamp(t.r*1.2-.3+(vK-.5)*.8,0.,1.)); c=lit(c,normalize(n+vec3(0.,.5,0.)),vW,.85,0.);`,
  })
  l.many(new PlaneGeometry(1, 1), leafM, leaves, { cast: true })
}

/** A dugout-style wooden canoe, open inside, floating with a shallow draught. */
function canoe(l: Land, x: number, z: number, turn: number) {
  const L = 2.9, P: number[] = [], C: number[] = [], U: number[] = [], I: number[] = []
  const S = 60, A = 14
  const shell = (inner: number, tone: string) => {
    const base = P.length / 3, k = rgb(tone)
    for (let j = 0; j <= S; j++) for (let i = 0; i <= A; i++) {
      const u = j / S * 2 - 1, a = i / A * Math.PI, w = 0.62 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.3)), 0.8) * (1 - inner * 0.11)
      const sheer = 0.34 + 0.34 * Math.pow(Math.abs(u), 4), keel = -0.16 + 0.4 * Math.pow(Math.abs(u), 5)
      const floor = inner ? Math.max(0.045, keel + 0.1) : keel
      P.push(u * L, sheer - (sheer - floor) * Math.pow(Math.sin(a), 0.6), -Math.cos(a) * w); C.push(k.x, k.y, k.z); U.push(j / S, i / A)
      if (j < S && i < A) { const o = base + j * (A + 1) + i; I.push(o, o + 1, o + A + 1, o + 1, o + A + 2, o + A + 1) }
    }
  }
  shell(0, '#83573a'); shell(1, '#b08660')
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('tone', new BufferAttribute(new Float32Array(C), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals()
  const parts: Part[] = [{ g, c: '#000000' }]
  // the shell keeps its own colours; the fittings are added beside it
  const fit: Part[] = []
  for (const u of [-0.55, 0.05, 0.58]) fit.push({ g: box(0.24, 0.05, 1.12 * Math.pow(1 - Math.pow(Math.abs(u), 2.3), 0.8)), c: '#7a5634', at: [u * L, 0.27, 0] })
  for (const side of [-1, 1]) for (let j = 0; j < 30; j++) {
    const at = (i: number): [number, number, number] => { const u = i / 30 * 2 - 1; return [u * L, 0.345 + 0.34 * Math.pow(Math.abs(u), 4), side * 0.6 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.3)), 0.8)] }
    const a = at(j), b = at(j + 1), dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2]
    fit.push({ g: box(Math.hypot(dx, dy, dz) + 0.02, 0.05, 0.065), c: '#9a7248', at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], turn: [0, -Math.atan2(dz, dx), Math.atan2(dy, Math.hypot(dx, dz))] })
  }
  fit.push({ g: rod(0.025, 0.025, 1.9, 8), c: '#8a6a48', at: [0.2, 0.36, 0.05], turn: [0, 0.14, Math.PI / 2] }, { g: box(0.55, 0.03, 0.19), c: '#8a6a48', at: [1.4, 0.36, -0.12], turn: [0, 0.14, 0] })
  const wear = 'c*=.75+.5*fb(vec2(vW.x*1.4+vW.z*1.4,vW.y*26.)); c*=mix(.45,1.,smoothstep(.02,.14,vW.y));'
  const m = paint(l, { wear: 0.5, scale: 5, rim: 2.6, extra: wear })
  for (const [geo, mat] of [[parts[0].g, m], [solid(fit), m]] as const) { const o = l.add(geo, mat, [x, 0, z]); o.rotation.y = turn; o.updateMatrix() }
}

const scene: Build = {
  look: {
    sun: [0.17, 0.11, -1], sunCol: '#ffab66', sunPow: 3.2, disc: 0.024, glow: '#f08a4c', glowPow: 0.6,
    top: '#1c3048', mid: '#566c7e', hor: '#c99a74', sky: '#6f8ca6', ground: '#1c261c', amb: 0.8,
    haze: [0.0052, 0.09, 0, 0.92], clouds: 0.55, cloudCol: '#d79a72', cloudDark: '#35485c', cloudScale: 1.2,
    exposure: 1.05, dark: '#14283a', light: '#ffd4a4', tint: 0.26, sat: 0.92, contrast: 1.26, bloom: 0.34, rays: 0.24, vignette: 0.44,
  },
  shot: { from: [0, 3.1, 6], to: [0.4, 3.0, -30], fov: 44, sway: [0.25, 0.06, 0.25] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#0d1c18', wave: 0.11, scale: 1.3, mirror: 0.95, glint: 0.03 })
    forest(l)

    // mud banks under the trees, bristling with breathing roots
    const bank = (x: number, z: number) => {
      const d = Math.abs(x - cx(z)) - half(z) - 0.5
      return -0.7 + smooth(0, 6, d) * (1.35 + 0.5 * fbm(x * 0.2, z * 0.2, 4)) + 0.22 * ridged(x * 0.6, z * 0.6, 4)
    }
    l.add(field(-60, 60, -170, 8, 220, 330, bank), rock(l, { rock: '#4a3c2c', dark: '#15120e', grow: '#27301a', growAt: 0.93, scale: 1.2, bump: 1.6, rim: 0.3 }), undefined, { cast: true })
    const spike = l.mat({ frag: 'c=lit(mix(vec3(.02,.016,.012),vec3(.09,.075,.05),vK),n,vW,0.,.8);' })
    const r = rand(12), spikes: Matrix4[] = []
    for (let i = 0; i < l.n(2600); i++) {
      const z = 2 - Math.pow(r(), 1.4) * 75, side = r() < 0.5 ? -1 : 1, x = cx(z) + side * (half(z) - 0.8 + r() * r() * 6)
      if (fbm(x * 0.35, z * 0.35, 2) < -0.05) continue
      spikes.push(place([x, Math.max(-0.05, bank(x, z) - 0.05), z], r() * 6, [1, 0.12 + r() * r() * 0.42, 1], new Vector3((r() - 0.5) * 0.4, 1, (r() - 0.5) * 0.4)))
    }
    l.many(new CylinderGeometry(0.006, 0.022, 1, 5).translate(0, 0.5, 0), spike, spikes)
    // a few stones and drowned timber
    const log = rock(l, { rock: '#655040', dark: '#1d1712', scale: 3, bump: 2, rim: 0.8 })
    l.many(boulder(8), log, [place([-6.5, 0.02, -8], 1, [0.9, 0.3, 0.6]), place([-7.6, 0, -6.8], 3, [0.5, 0.22, 0.45])], { cast: true })
    l.many(new CylinderGeometry(0.09, 0.2, 1, 9, 6), log, [
      place([-5.4, 0.16, -13], 0, [1, 3.6, 1], new Vector3(1, 0.16, 0.35)), place([10.5, 0.05, -38], 0, [1, 4, 1], new Vector3(-1, 0.14, 0.5)),
    ], { cast: true })

    canoe(l, 3.6, -9.5, 0.95)
    // the mooring pole it is tied to
    l.add(solid([{ g: rod(0.055, 0.075, 2.2, 10), c: '#5a4430', at: [0, 0.5, 0], turn: [0.04, 0, -0.07] }]), paint(l, { wear: 0.6, scale: 9, rim: 1.4 }), [5.9, 0, -10.4], { cast: true })

    // scum of fallen leaves floating along the edges
    const leaf = l.mat({ side: DoubleSide, frag: 'c=lit(mix(vec3(.09,.075,.02),vec3(.22,.12,.03),vK),n,vW,0.,0.);' })
    const floating: Matrix4[] = [], fl = new PlaneGeometry(1, 0.6); fl.rotateX(-Math.PI / 2)
    for (let i = 0; i < l.n(500); i++) {
      const z = 1 - Math.pow(r(), 1.5) * 45, side = r() < 0.6 ? -1 : 1, x = cx(z) + side * (half(z) - 1.5 - r() * r() * 6)
      if (fbm(x * 0.25 + 7, z * 0.25, 3) > 0.08) floating.push(place([x, 0.012, z], r() * 6, 0.07 + r() * 0.08))
    }
    l.many(fl, leaf, floating)

    const far = rock(l, { rock: '#3f4c4a', dark: '#1c2830', grow: '#202c20', growAt: 0.4, scale: 0.08, bump: 1.6, rim: 0.2 })
    range(l, far, { x0: -900, x1: 900, z: -620, depth: 140, high: 42, base: -8, seed: 4.2, nx: l.q ? 260 : 150 })
    mist(l, [{ at: [-4, 1.3, -55], w: 60, h: 3.6, a: 0.45 }, { at: [6, 1.8, -95], w: 90, h: 6, a: 0.65 }, { at: [0, 3, -145], w: 170, h: 10, a: 0.7 }])

    const bugs = [
      flakes(l, 130, { kind: 'mote', a: '#d6f26a', b: '#ffd766', box: [26, 3.6, 30], at: [0, 2.2, -18], size: 0.03, fall: -0.03, drift: 0.12, power: 3.4, blur: 0.5 }),
      flakes(l, 240, { kind: 'mote', a: '#cfe85a', box: [34, 5, 50], at: [0, 3, -55], size: 0.045, fall: -0.02, drift: 0.08, power: 2.6, blur: 0.5 }),
    ]
    // they move, so they stay out of the mirror that is drawn only once
    for (const b of bugs) b.userData.lens = true
    l.shadow([0, 2, -35], 55, 4096)
  },
}
export default scene
