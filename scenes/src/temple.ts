// A stepped temple in the jungle at morning: stair and doorway, roots over the stone, palms, mist, shafts of sun, a lily pool.
import { BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { box, boulder, fbm, field, rand, rgb, rod, smooth, solid, type Build, type Part, type V3 } from '../../app/src/lib/land/kit'
import { bark, flakes, grass, grow, mist, place, wood, type Grown } from '../../app/src/lib/land/plants'
import { range, wooded } from '../../app/src/lib/land/scenes/ocean'

const CX = 6.5, CZ = -36, BASE = 0.7, TIER = 2.05, TIERS = 6
const half = (i: number) => 11.6 - i * 1.5
const TOP = BASE + TIERS * TIER
const pool = (x: number, z: number) => Math.hypot((x + 0.5) / 15, (z + 6.5) / 13.5) + 0.09 * fbm(x * 0.25, z * 0.25, 3)
const h = (x: number, z: number) => {
  const p = pool(x, z), flat = smooth(16, 22, Math.hypot(x - CX, (z - CZ) * 1.1))
  return -1.1 + 1.5 * smooth(0.9, 1.08, p) + (0.55 * fbm(x * 0.13, z * 0.13, 4) + 0.3) * smooth(1, 1.4, p) * flat + 2.6 * smooth(30, 70, Math.hypot(x - CX, z - CZ)) * (0.6 + fbm(x * 0.05, z * 0.05, 3))
}

/** A palm frond crown as one piece: ribs that rise and fall, with long leaflets to both sides. */
function fronds(seed: number) {
  const P: number[] = [], U: number[] = [], r = rand(seed)
  for (let f = 0; f < 11; f++) {
    const a = f / 11 * 6.283 + r() * 0.5, c = Math.cos(a), s = Math.sin(a), L = 0.8 + r() * 0.35, lift = 0.25 + r() * 0.55, S = 22
    const rib = (t: number) => new Vector3(c * t * L, (Math.sin(t * 2) * lift - t * t * (0.55 + 0.2 * (1 - lift))) * L, s * t * L)
    for (let i = 1; i < S; i++) {
      const t = i / S, at = rib(t), next = rib(t + 1 / S), len = 0.27 * L * Math.sin(Math.PI * (0.12 + t * 0.86))
      for (const side of [-1, 1]) {
        const tip = at.clone().add(new Vector3(-s * side * len + c * len * 0.6, -len * 0.55, c * side * len + s * len * 0.6))
        P.push(at.x, at.y, at.z, next.x, next.y, next.z, tip.x, tip.y, tip.z); U.push(t, 0, t, 0, t, 1)
      }
      const w = 0.008 * (1 - t); P.push(at.x, at.y + w, at.z, at.x, at.y - w, at.z, next.x, next.y, next.z); U.push(t, 0, t, 0, t, 0)
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals(); return g
}
/** A ball of single leaves, lying mostly flat to the outside: one bushy crown. */
function clumpOfLeaves(seed: number, n: number) {
  const P: number[] = [], N: number[] = [], U: number[] = [], r = rand(seed)
  for (let i = 0; i < n; i++) {
    const y = 1 - 1.7 * (i + 0.5) / n, a = i * 2.39996, q = Math.sqrt(1 - y * y), out = new Vector3(Math.cos(a) * q, y, Math.sin(a) * q), at = out.clone().multiplyScalar(0.72 + r() * 0.45); at.y *= 0.82
    const u = new Vector3(r() - 0.5, r() - 0.7, r() - 0.5).addScaledVector(out, 0.4).normalize(), v = new Vector3().crossVectors(u, out).normalize(), L = 0.14 + r() * 0.12, k = r()
    const pt = (s: number, t: number, ux: number) => { const p = at.clone().addScaledVector(u, s * L).addScaledVector(v, t * L); P.push(p.x, p.y, p.z); N.push(out.x, out.y, out.z); U.push(k, ux) }
    pt(-1, 0, 0); pt(0, -0.48, 0.5); pt(1, 0, 1); pt(-1, 0, 0); pt(1, 0, 1); pt(0, 0.48, 0.5)
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); return g
}
/** One big jungle leaf on its stalk, arched. */
function blade() {
  const P: number[] = [], U: number[] = [], I: number[] = [], S = 14
  for (let i = 0; i <= S; i++) { const t = i / S, w = 0.3 * Math.pow(Math.sin(Math.PI * Math.min(0.98, t * 0.9 + 0.04)), 0.8), y = Math.sin(t * 2.2) * 0.45 - t * t * 0.2
    for (const k of [-1, -0.5, 0, 0.5, 1]) { P.push(k * w, y + Math.abs(k) * w * 0.35, -t); U.push(k, t) }
    if (i) for (let k = 0; k < 4; k++) { const a = (i - 1) * 5 + k; I.push(a, a + 1, a + 5, a + 1, a + 6, a + 5) } }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

const scene: Build = {
  look: {
    sun: [0.72, 0.55, 0.36], sunCol: '#ffd88a', sunPow: 3.6, disc: 0.03, glow: '#ffe4a0', glowPow: 0.6,
    top: '#447f8c', mid: '#8fbcab', hor: '#d9dfb4', sky: '#9cc4b4', ground: '#4a5238', amb: 0.68,
    haze: [0.0055, 0.04, 0, 0.93], clouds: 0.35, cloudCol: '#fff2cc', cloudDark: '#86a79c',
    exposure: 0.98, dark: '#10342e', light: '#ffe9b0', tint: 0.34, sat: 1.05, contrast: 1.34, bloom: 0.4, rays: 0.3, vignette: 0.46,
  },
  shot: { from: [-0.4, 2.5, 6], to: [0.4, 6.4, -28], fov: 44, sway: [0.35, 0.1, 0.15] },
  make(l) {
    const r = rand(5)
    l.sky()
    l.sea(0, { deep: '#0b2b22', wave: 0.22, scale: 1.4, glint: 0.4 })
    const mount = wooded(l, -6, { forest: '#24503c', forest2: '#4d7446', rock: '#6f7a68', cliff: 0.6 })
    range(l, mount, { x0: -240, x1: 160, z: -230, depth: 60, high: 52, base: -4, seed: 3.3, nx: 220, nz: 50 })
    range(l, mount, { x0: -420, x1: 460, z: -520, depth: 110, high: 185, base: -10, seed: 8.1, nx: 240, nz: 46 })

    const soil = l.mat({ frag: `float a=fb(vW.xz*.7), b=vn(vW.xz*6.); c=mix(vec3(.028,.035,.012),vec3(.07,.11,.02),smoothstep(.35,.7,a))*(.6+.8*b); c=mix(c,vec3(.12,.09,.05),smoothstep(.6,.75,fb(vW.xz*.4+9.))*.7); c*=mix(.5,1.,smoothstep(0.,.3,vW.y)); c=lit(c,bend(n,vW.xz*3.,1.5),vW,0.,.2);` })
    l.add(field(-60, 70, -80, 9, l.q ? 200 : 110, l.q ? 160 : 90, h), soil, undefined, { cast: true })

    // ---- the temple
    const P: Part[] = [], STONE = ['#9c9880', '#8d8b74', '#a8a186', '#83846f']
    const put = (w: number, ht: number, d: number, x: number, y: number, z: number, c = STONE[r() * 4 | 0]) => P.push({ g: box(w, ht, d), c, at: [CX + x, y, CZ + z] })
    put(half(0) * 2 + 2, BASE + 1.2, half(0) * 2 + 2, 0, BASE / 2 - 0.6, 0, '#7c7a66')
    for (let i = 0; i < TIERS; i++) {
      const w = half(i) * 2, y = BASE + i * TIER
      put(w, TIER, w, 0, y + TIER / 2, 0)
      put(w + 0.5, 0.26, w + 0.5, 0, y + TIER - 0.13, 0, '#b3ac8e'); put(w + 0.24, 0.2, w + 0.24, 0, y + 0.1, 0, '#76745f')
      // buttresses and sunken panels on the front
      for (const s of [-1, 1]) for (let k = 0; 3.4 + k * 2.3 < half(i) - 0.4; k++) { put(0.75, TIER - 0.5, 0.3, s * (3.4 + k * 2.3), y + TIER / 2 - 0.05, half(i) + 0.1); put(0.9, 0.9, 0.08, s * (4.55 + k * 2.3 < half(i) - 0.7 ? 4.55 + k * 2.3 : half(i) - 0.8), y + 0.95, half(i) + 0.02, '#55584a') }
    }
    // the stair: every step reaches down to the one below, two sloped cheeks at its sides
    const STEPS = 41, z0 = half(0) + 3.2, z1 = half(TIERS - 1) - 0.1, rise = TOP / STEPS, run = (z0 - z1) / STEPS
    for (let i = 0; i < STEPS; i++) { const top = (i + 1) * rise, z = z0 - (i + 0.5) * run; put(4.6, Math.min(top, 3.2), run + 0.06, 0, top - Math.min(top, 3.2) / 2, z, i % 2 ? '#b0a98c' : '#989479') }
    const ang = Math.atan2(TOP, z0 - z1), len = Math.hypot(TOP, z0 - z1)
    for (const s of [-1, 1]) P.push({ g: box(0.75, 0.75, len + 0.4), c: '#7e7c67', at: [CX + s * 2.65, TOP / 2 + 0.12, CZ + (z0 + z1) / 2], turn: [ang, 0, 0] }, { g: box(1.1, 1.2, 1.3), c: '#8d8a72', at: [CX + s * 2.65, 0.75, CZ + z0 + 0.1] })
    // shrine on top: walls, a real doorway, cornice and roof comb
    const sw = 7.4, sd = 4.6, sh = 3.3
    for (const s of [-1, 1]) put((sw - 2) / 2, sh, sd, s * (1 + (sw - 2) / 4), TOP + sh / 2, -0.9)
    put(2, sh, 0.5, 0, TOP + sh / 2, -0.9 - sd / 2 + 0.25, '#2a2c22')
    put(2.02, 0.7, sd, 0, TOP + sh - 0.35, -0.9)
    for (const s of [-1, 1]) put(0.34, 2.75, 0.34, s * 1.14, TOP + 1.37, -0.9 + sd / 2 + 0.06, '#c0b596')
    put(3, 0.36, 0.5, 0, TOP + 2.85, -0.9 + sd / 2 + 0.08, '#c0b596')
    put(sw + 0.9, 0.4, sd + 0.9, 0, TOP + sh + 0.2, -0.9, '#b3ac8e')
    put(sw - 0.6, 1.1, sd - 0.6, 0, TOP + sh + 0.95, -0.9)
    put(sw, 0.3, sd, 0, TOP + sh + 1.65, -0.9, '#b3ac8e')
    for (let k = -3; k <= 3; k++) { const tall = 1.7 - Math.abs(k) * 0.22 - (k === 2 ? 0.8 : 0); put(0.55, tall, 0.8, k * 0.86, TOP + sh + 1.8 + tall / 2, -1.3); put(0.8, 0.18, 0.9, k * 0.86, TOP + sh + 1.85 + tall, -1.3) }
    const stone = l.mat({
      colors: true, side: DoubleSide,
      frag: `vec2 q=vec2(vW.x+vW.z,vW.y); float row=floor(q.y*2.45); vec2 b=vec2(q.x*1.25+h21(vec2(row,3.))*7.,q.y*2.45); vec2 f=fract(b); float joint=step(.045,f.x)*step(.09,f.y); float id=h21(floor(b));
float a=fb(q*.55), d=fb(q*4.); c=vC*(.7+.5*id)*(.6+.8*d)*mix(.55,1.,mix(1.,joint,1.-abs(n.y)));
c*=vec3(1.05,.98,.9); c=mix(c,vec3(.035,.04,.025),smoothstep(.55,.75,fb(vec2(q.x*2.2,q.y*.25)))*.7*(1.-abs(n.y)));
float moss=smoothstep(.62,.8,a+d*.22+n.y*.2); c=mix(c,mix(vec3(.035,.075,.008),vec3(.13,.18,.02),d),moss*.92);
c=lit(c,bend(n,q*3.,1.4),vW,0.,.45);`,
    })
    l.add(solid(P), stone, undefined, { cast: true })
    // a fire deep inside the doorway
    const glow = l.mat({ side: DoubleSide, add: true, noAir: true, frag: `vec2 q=vU*2.-1.; float f=.8+.2*vn(vec2(uT*5.,3.)); al=smoothstep(1.,0.,length(q*vec2(1.3,1.)-vec2(0.,-.45)))*f; c=vec3(2.2,.7,.12);` })
    l.add(new PlaneGeometry(1.9, 2.5), glow, [CX, TOP + 1.25, CZ - 0.9 - sd / 2 + 0.55], { order: 5 })

    // ---- roots pouring over the terraces
    const rootAt = (x: number, fromTier: number, toTier: number, thick: number) => {
      const p: Vector3[] = [new Vector3(CX + x, BASE + (fromTier + 1) * TIER + 0.1, CZ + half(fromTier) - 1.2)]
      let cx = x
      for (let i = fromTier; i >= toTier; i--) {
        const y = BASE + (i + 1) * TIER, z = CZ + half(i)
        for (const [dy, dz] of [[0.12, 0.3], [-0.7, 0.28], [-1.45, 0.36], [-1.92, 0.5]]) { cx += (r() - 0.5) * 0.45; p.push(new Vector3(CX + cx, y + dy, z + dz)) }
      }
      return { p, r: p.map((_, i) => thick * (1 - 0.75 * i / p.length)) }
    }
    const roots: Grown = { limbs: [], tips: [] }
    for (const [x, a, b, t] of [[-6.2, 4, 0, 0.3], [-5.5, 4, 2, 0.18], [-6.9, 3, 0, 0.16], [-4.2, 5, 3, 0.15], [-8.4, 2, 0, 0.2], [6.6, 3, 0, 0.22], [7.3, 2, 0, 0.14], [3.4, 5, 4, 0.1]]) roots.limbs.push(rootAt(x, a, b, t))
    const trunk = bark(l, '#8a7c5c', '#2c2a1c', 0.9)
    l.add(wood(roots), trunk, undefined, { cast: true })

    // ---- leaves: round crowns with ragged edges, everywhere around
    const leaves = l.mat({
      side: DoubleSide, decl: 'uniform vec3 lA,lB,lC;', uniforms: { lA: { value: rgb('#163c1e') }, lB: { value: rgb('#4c7a26') }, lC: { value: rgb('#93a432') } },
      place: 'w.x+=sin(uT*1.3+w.y*2.+w.z)*.035*uWind;',
      frag: `float k=vU.x; c=mix(lA,mix(lB,lC,step(.72,vK)),smoothstep(.15,.95,k))*(.8+.4*vn(vW.xz*5.+vW.y*4.))*mix(.75,1.25,vU.y); vec3 nn=normalize(n+vec3(0.,.5,0.)); c=lit(c,nn,vW,.6,.25);`,
    })
    const core = l.mat({ frag: `c=vec3(.012,.03,.01)*(.6+vn(vW.xz*4.+vW.y*3.)); c=lit(c,n,vW,.2,0.);` })
    const bush = clumpOfLeaves(3, l.q ? 330 : 170), heart = boulder(3, 0.82, 9)
    heart.scale(0.7, 0.7, 0.7)
    const clump = (x: number, y: number, z: number, s: number, out: Matrix4[]) => out.push(place([x, y, z], r() * 6.28, [s, s * (0.75 + r() * 0.4), s]))
    const jungle: Matrix4[] = []
    for (let i = 0, k = l.n(950), t = 0; i < k && t < k * 6; t++) {
      const x = -75 + r() * 160, z = -16 - r() * r() * 90, d = Math.hypot((x - CX) / 1.1, z - CZ)
      if (d < 14.5 || pool(x, z) < 1.14 || (Math.abs(x - CX) < 8 && z > CZ)) continue
      const s = 0.8 + r() * 1.7 + (z < CZ ? r() * 1.6 : 0)
      clump(x, h(x, z) + s * 0.55 + (z < CZ - 8 ? r() * 2.5 : 0), z, s, jungle); i++
    }
    // growth at the water's edge and on the terraces
    for (let i = 0; i < l.n(260); i++) { const a = r() * 6.283, x = -0.5 + Math.cos(a) * 15.6, z = -6.5 + Math.sin(a) * 14; if (z > 1 || (Math.abs(x - CX) < 3.6 && z < -14)) continue; clump(x + r(), h(x, z) + 0.1, z + r(), 0.3 + r() * 0.65, jungle) }
    for (let i = 0; i < l.n(70); i++) { const t = r() * r() * 5 | 0, s = r() < 0.5 ? -1 : 1; clump(CX + s * (half(t) - r() * 0.7), BASE + (t + 1) * TIER + 0.1, CZ + half(t) - 0.3 - r() * r() * 3, 0.22 + r() * 0.42, jungle) }
    for (const [x, y, z, s] of [[-3.5, TOP + 0.3, -1.6, 0.7], [3.4, TOP + 4.1, -1.6, 0.9], [4.2, TOP + 3.5, -0.4, 0.55], [-2.4, TOP + 4.4, -0.6, 0.4]]) clump(CX + x, y, CZ + z, s, jungle)
    l.many(heart, core, jungle, { cast: true }); l.many(bush, leaves, jungle, { cast: true })

    // ---- palms
    const bend: Grown = { limbs: [{ p: [0, 1, 2, 3, 4, 5, 6].map(i => new Vector3(0.22 * (i / 6) ** 2, i / 6, 0)), r: [0.04, 0.03, 0.026, 0.023, 0.021, 0.019, 0.018] }], tips: [] }
    const stems: Matrix4[] = [], tops: Matrix4[] = []
    const palm = (x: number, z: number, tall: number, turn: number, y = h(x, z) - 0.2) => {
      stems.push(place([x, y, z], turn, tall))
      tops.push(place([x + Math.cos(turn) * 0.22 * tall, y + tall, z - Math.sin(turn) * 0.22 * tall], r() * 6.28, tall * (0.3 + r() * 0.08)))
    }
    for (const [x, z, t, a] of [[-16.5, -15, 13, 0.3], [-19, -24, 16, 2.6], [-13.5, -30, 12, 5.8], [-24, -40, 17, 1], [-9, -48, 15, 0], [-31, -22, 14, 4], [22.5, -20, 13, 3.3], [25, -33, 15, 2.7], [20.5, -46, 16, 0.4], [33, -28, 13, 5], [-41, -48, 18, 2], [38, -52, 19, 1.4], [-6, -62, 17, 3], [15, -60, 20, 5.5]]) palm(x, z, t, a)
    palm(-12.2, -3.5, 9.4, 0.15); palm(15.5, -7, 8.2, 3.0)
    l.many(wood(bend), trunk, stems, { cast: true })
    const palmLeaf = l.mat({
      side: DoubleSide, place: 'w.y+=sin(uT*.9+sd*40.+uv.x*3.)*uv.x*uv.x*.02*length(m[1].xyz); w.x+=sin(uT*.6+sd*20.)*uv.x*uv.x*.02*length(m[1].xyz)*uWind;',
      frag: `c=mix(vec3(.025,.085,.02),vec3(.19,.25,.035),clamp(vU.x*.7+vU.y*.3+(vK-.5)*.5,0.,1.)); c=lit(c,n,vW,.75,.3);`,
    })
    l.many(fronds(4), palmLeaf, tops, { cast: true })

    // ---- the pool: lily pads with a few white flowers
    const pad = new CircleGeometry(1, 22, 0.35, 5.95); pad.rotateX(-Math.PI / 2)
    const lily = l.mat({ side: DoubleSide, frag: `vec2 q=vU-.5; float v=smoothstep(.1,0.,abs(fract(atan(q.y,q.x)*2.2)-.5)); c=mix(vec3(.02,.09,.025),vec3(.1,.2,.03),vK)*(.8+.3*v)*(.75+.5*vn(vW.xz*14.)); c=mix(c,vec3(.2,.13,.03),smoothstep(.4,.5,length(q))); c=lit(c,n,vW,0.,.4);` })
    const pads: Matrix4[] = [], blooms: Matrix4[] = []
    for (const [cx, cz, k, rr] of [[-6.5, -5, 34, 3.4], [7.5, -9, 30, 3.2], [-9, -13, 22, 3], [5, -1.5, 9, 1.6], [-4.5, -0.5, 8, 1.4], [11, -16, 18, 2.6]]) for (let i = 0; i < k; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * rr, x = cx + Math.cos(a) * d * 1.3, z = cz + Math.sin(a) * d * 0.8, s = 0.13 + r() * 0.24
      if (pool(x, z) > 0.93) continue
      pads.push(place([x, 0.015 + r() * 0.006, z], r() * 6.28, s)); if (r() < 0.09) blooms.push(place([x + s * 0.3, 0.02, z], r() * 6.28, 0.1 + r() * 0.05))
    }
    l.many(pad, lily, pads)
    const petals: Part[] = []
    for (let k = 0; k < 2; k++) for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283 + k * 0.4, e = 0.55 + k * 0.5; petals.push({ g: box(0.34, 0.06, 1), c: k ? '#fff6e8' : '#f4d8d8', at: [Math.sin(a) * Math.cos(e) * 0.5, Math.sin(e) * 0.5, Math.cos(a) * Math.cos(e) * 0.5], turn: [-e, a, 0] }) }
    petals.push({ g: rod(0.18, 0.2, 0.3, 8), c: '#f2b01e', at: [0, 0.25, 0] })
    l.many(solid(petals), l.mat({ colors: true, side: DoubleSide, frag: 'c=lit(vC*.8,n,vW,.4,.3);' }), blooms)

    // ---- big leaves close to the camera, and reeds along the banks
    const big = l.mat({
      side: DoubleSide, place: 'w.y+=sin(uT*1.1+sd*30.)*uv.y*uv.y*.04*length(m[0].xyz);',
      frag: `float mid=smoothstep(.05,0.,abs(vU.x)); float vein=smoothstep(.16,0.,abs(fract((vU.y-abs(vU.x)*.22)*9.)-.5)); c=mix(vec3(.012,.055,.018),vec3(.07,.17,.03),vK*.7+vn(vW.xz*7.)*.4); c*=1.+vein*.45+mid*.9; c=lit(c,n,vW,.6,.8);`,
    })
    const fol: Matrix4[] = []
    for (const [x, y, z, s, k] of [[-4.3, 0.8, 0.8, 1.7, 13], [-6.2, 1.2, -0.8, 2, 11], [4.5, 0.75, 0.9, 1.6, 13], [6.6, 1.2, -1.2, 2.1, 11], [-12, 0.8, -9, 1.6, 8], [14.5, 0.8, -13, 1.7, 8]]) for (let i = 0; i < k; i++) {
      const a = i / k * 6.283 + r(), up = new Vector3(Math.sin(a) * -0.35, 1, Math.cos(a) * -0.35)
      fol.push(place([x + (r() - 0.5) * 0.6, y + r() * 0.5, z + (r() - 0.5) * 0.4], a, s * (0.6 + r() * 0.6), up))
    }
    l.many(blade(), big, fol, { cast: true })
    grass(l, 14000, { root: '#0c2410', tip: '#5c8c26', dry: '#9a9a38', tall: 0.55, wide: 0.018 }, { near: 3, far: 30, h, seed: 4, power: 1.1, ok: (x, z) => { const p = pool(x, z); return p > 1.0 && p < 1.28 && !(Math.abs(x - CX) < 3.5 && z < -18) } })

    // ---- birds over the trees
    const wing = new BufferGeometry(); wing.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -0.12, -1.4, 0, 0.14, 0, 0, 0.14, 0, 0, -0.12, 0, 0, 0.14, 1.4, 0, 0.14]), 3)); wing.computeVertexNormals()
    const bird = l.mat({ side: DoubleSide, shape: 'p.y+=abs(p.x)*sin(uT*5.+sd*40.)*.55;', place: 'w.x+=sin(uT*.05+sd*2.)*7.; w.y+=sin(uT*.3+sd*30.)*.7;', frag: 'c=vec3(.015,.025,.02);' })
    l.many(wing, bird, Array.from({ length: 11 }, () => place([-20 + r() * 17, 19 + r() * 7, -55 - r() * 12], 1.4 + r() * 0.4, 0.55 + r() * 0.25)))

    mist(l, [{ at: [-24, 2.5, -30], w: 36, h: 7, a: 0.75 }, { at: [30, 2.6, -40], w: 40, h: 8, a: 0.7 }, { at: [CX - 2, 1, CZ + 17], w: 34, h: 3.4, a: 0.55 }, { at: [-10, 7, -62], w: 90, h: 16, a: 0.85 }, { at: [30, 9, -90], w: 140, h: 24, a: 0.85 }, { at: [-60, 16, -170], w: 280, h: 46, a: 0.85 }, { at: [50, 30, -380], w: 800, h: 90, a: 0.8 }], '#c9dcbc')

    // shafts of sun coming down through the haze from the right
    const shaft = new PlaneGeometry(1, 1); shaft.translate(0, -0.5, 0)
    const beam = l.mat({
      side: DoubleSide, add: true, noAir: true,
      frag: `float k=vn(vec2(vU.x*6.+vK*30.+uT*.06,uT*.08))*.7+vn(vec2(vU.x*17.-uT*.09,vK*9.))*.3; float e=sin(3.1416*clamp(vU.x,0.,1.)); al=e*e*smoothstep(.0,.6,vU.y)*smoothstep(1.,.75,vU.y)*smoothstep(.4,.85,k)*.12; c=vec3(1.,.8,.38);`,
    })
    l.many(shaft, beam, Array.from({ length: 9 }, (_, i) => new Matrix4().compose(new Vector3(9 + i * 3.1 + r() * 2, 34, -28 - r() * 8), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.72 + (r() - 0.5) * 0.08), new Vector3(1.5 + r() * 3, 36 + r() * 10, 1))), { order: 6 })
    flakes(l, 260, { kind: 'mote', a: '#ffe8a0', box: [30, 10, 26], at: [0, 4.5, -12], size: 0.022, fall: 0.02, drift: 0.14, power: 0.8 })
    flakes(l, 90, { kind: 'leaf', a: '#c8a030', b: '#6a8a20', box: [20, 9, 14], at: [0, 4, -7], size: 0.07, fall: 0.3, drift: 0.35 })
    l.shadow([CX - 3, 4, -22], 34)
  },
}
export default scene
