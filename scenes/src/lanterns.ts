// Night on a quiet river: paper lanterns float past wooden houses on stilts, more rise towards the moon, dark hills behind.
import { AdditiveBlending, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry } from 'three'
import { box, fbm, field, mix, paint, rand, rock, rod, smooth, solid, boulder, type Build, type Land, type Part } from '../../app/src/lib/land/kit'
import { fir, grass, mist, needles, place, plumes, flakes } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

/** Middle of the river and its half width at depth `z`. */
const mid = (z: number) => 3.2 * Math.sin(z * 0.022) * smooth(10, 45, -z)
const half = (z: number) => mix(5.6, 14.5, smooth(5, 27, -z)) - 4 * smooth(70, 130, -z)
const h = (x: number, z: number) => {
  const out = Math.abs(x - mid(z)) - half(z) - 1.3 * fbm(x * 0.12, z * 0.09, 3)
  return -1.6 + 2.3 * smooth(-2.5, 1.2, out) + 0.11 * Math.max(0, out - 2) + 0.18 * fbm(x * 0.5, z * 0.5, 3) * smooth(0, 3, out) + Math.max(0, out - 14) * 0.12 * (1 + fbm(x * 0.05, z * 0.05, 3))
}

/** A roof with two slopes and its two closed gables, on walls `w` wide and `d` deep that end at height `top`. */
function gable(p: Part[], w: number, d: number, top: number, tan: number) {
  const span = w / 2 + 0.6, ang = Math.atan(tan), ridge = top + (w / 2) * tan, len = span / Math.cos(ang)
  for (const s of [-1, 1]) {
    p.push({ g: box(len, 0.16, d + 1), c: '#232836', at: [s * span / 2, ridge - (span / 2) * tan + 0.08, 0], turn: [0, 0, -s * ang] })
    // rows of tiles
    for (let i = 0; i < 6; i++) { const x = s * span * (i + 0.6) / 6; p.push({ g: box(0.08, 0.06, d + 1.02), c: '#343c50', at: [x, ridge - Math.abs(x) * tan + 0.17, 0], turn: [0, 0, -s * ang] }) }
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array([-w / 2, top, 0, w / 2, top, 0, 0, ridge, 0]), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0.5, 1]), 2)); g.computeVertexNormals()
    p.push({ g, c: '#3c2a24', at: [0, 0, s * d / 2] })
  }
  p.push({ g: box(0.22, 0.2, d + 1.1), c: '#3a4256', at: [0, ridge + 0.2, 0] })
}

/** A house on stilts. Its door looks along +z before `turn`; the deck lies 1.1 m above the water. */
function house(wood: Part[], glow: Part[], x: number, z: number, turn: number, w: number, d: number) {
  const DECK = 1.1, top = DECK + 2.7, p: Part[] = [], g: Part[] = [], W = w + 1.3, D = d + 2
  const c = Math.cos(turn), s = Math.sin(turn), world = (u: number, v: number): [number, number] => [x + u * c + v * s, z - u * s + v * c]
  p.push({ g: box(W, 0.22, D), c: '#4a3428', at: [0, DECK - 0.11, 0.35] }, { g: box(W + 0.04, 0.1, D + 0.04), c: '#2a1c18', at: [0, DECK - 0.27, 0.35] })
  // stilts reach down into the bed of the river, braced crosswise
  for (const u of [-W / 2 + 0.2, 0, W / 2 - 0.2]) for (const v of [-d / 2 - 0.4, 0.3, d / 2 + 1.1]) {
    const [wx, wz] = world(u, v), foot = Math.min(h(wx, wz), DECK - 0.4) - 0.3, len = DECK - 0.2 - foot
    p.push({ g: rod(0.11, 0.13, len, 8), c: '#2c201c', at: [u, foot + len / 2, v] })
  }
  for (const v of [-d / 2 - 0.4, d / 2 + 1.1]) for (const k of [-1, 1]) p.push({ g: box(W / 2, 0.07, 0.07), c: '#2c201c', at: [k * (W / 4 - 0.1), 0.5, v], turn: [0, 0, k * 0.2] })
  // walls, corner posts and beams
  p.push({ g: box(w, 2.7, d), c: '#533a2c', at: [0, DECK + 1.35, -0.3] })
  const front = d / 2 - 0.3
  for (const u of [-w / 2, -0.62, 0.62, w / 2]) p.push({ g: box(0.16, 2.7, 0.16), c: '#2a1a16', at: [u, DECK + 1.35, front + 0.02] })
  p.push({ g: box(w + 0.1, 0.16, 0.18), c: '#2a1a16', at: [0, top - 0.3, front + 0.02] })
  // the door, two metres high, standing on the deck; windows inside the wall
  g.push({ g: box(0.95, 2, 0.04), c: '#c8782c', at: [0, DECK + 1, front + 0.02] })
  p.push({ g: box(0.05, 2, 0.05), c: '#3a2418', at: [0, DECK + 1, front + 0.05] })
  for (const u of [-1, 1]) {
    const at = u * (w / 4 + 0.31), ww = Math.min(1.1, w / 2 - 1)
    g.push({ g: box(ww, 1, 0.04), c: '#f0a048', at: [at, DECK + 1.45, front + 0.02] })
    for (let i = 0; i <= 3; i++) p.push({ g: box(0.045, 1.06, 0.05), c: '#2a1a16', at: [at - ww / 2 + i * ww / 3, DECK + 1.45, front + 0.05] })
    for (const y of [-0.52, 0, 0.52]) p.push({ g: box(ww + 0.08, 0.05, 0.05), c: '#2a1a16', at: [at, DECK + 1.45 + y, front + 0.05] })
    g.push({ g: box(0.04, 0.7, 0.8), c: '#d8883c', at: [u * (w / 2 + 0.01), DECK + 1.5, -0.3] })
    p.push({ g: box(0.06, 0.05, 0.86), c: '#2a1a16', at: [u * (w / 2 + 0.03), DECK + 1.5, -0.3] }, { g: box(0.06, 0.74, 0.05), c: '#2a1a16', at: [u * (w / 2 + 0.03), DECK + 1.5, -0.3] })
    // a red lantern on a cord under the eaves
    const lu = u * (w / 2 - 0.15), lv = d / 2 + 0.1
    p.push({ g: box(0.02, 0.6, 0.02), c: '#111', at: [lu, top - 0.25, lv] })
    g.push({ g: rod(0.16, 0.16, 0.36, 10), c: '#ff5428', at: [lu, top - 0.72, lv] })
  }
  // railing with a gap before the door
  const rv = d / 2 + 1.25
  for (const u of [-1, 1]) {
    p.push({ g: box(W / 2 - 0.7, 0.07, 0.07), c: '#4a3428', at: [u * (W / 4 + 0.35), DECK + 0.9, rv] })
    for (let i = 0; i < 5; i++) p.push({ g: box(0.07, 0.9, 0.07), c: '#3a281e', at: [u * (0.7 + i * (W / 2 - 0.75) / 4), DECK + 0.45, rv] })
  }
  // steps down to the water
  for (let i = 0; i < 6; i++) p.push({ g: box(1.1, 0.08, 0.3), c: '#3e2c22', at: [0, DECK - 0.15 - i * 0.2, rv + 0.25 + i * 0.28] })
  for (const u of [-0.55, 0.55]) p.push({ g: box(0.07, 0.14, 2.1), c: '#2c201c', at: [u, DECK - 0.72, rv + 0.95], turn: [0.62, 0, 0] })
  gable(p, w, d, top, 0.56)
  for (const [list, into] of [[p, wood], [g, glow]] as const) {
    const merged = solid(list); merged.translate(0, 0, 0.3); merged.rotateY(turn); merged.translate(x, 0, z)
    into.push({ g: merged, c: '' })
  }
}

/** Joins shapes that already carry their colours. */
const join = (parts: Part[]) => mergeGeometries(parts.map(p => p.g))!

const scene: Build = {
  look: {
    sun: [0.17, 0.25, -1], sunCol: '#cfe0ff', sunPow: 1.35, disc: 0.03, glow: '#7aa4e8', glowPow: 0.55,
    top: '#040820', mid: '#0e1c48', hor: '#33548a', sky: '#4a649c', ground: '#141c34', amb: 0.72,
    haze: [0.0032, 0.022, 0, 0.93], clouds: 0.34, cloudCol: '#8aa4d8', cloudDark: '#141e44', cloudScale: 1, stars: 1,
    exposure: 1.08, dark: '#101c48', light: '#ffd8a8', tint: 0.2, sat: 1.12, contrast: 1.3, bloom: 0.62, rays: 0.16, vignette: 0.46,
  },
  shot: { from: [0, 3.6, 0], to: [0.3, 4.3, -30], fov: 44, sway: [0.3, 0.09, 0.12] },
  make(l) {
    // the face of the moon
    l.sky(`{ vec3 r=normalize(cross(uSun,vec3(0.,1.,0.))), u=cross(r,uSun); vec2 m=vec2(dot(d,r),dot(d,u))/uCl.w*1.05; float in1=smoothstep(1.,.9,length(m))*step(0.,s);
c+=uSunC*in1*(-.1-.85*smoothstep(.4,.68,fb(m*2.3+5.))); }`)
    l.sea(0, { deep: '#071028', wave: 0.11, scale: 1.7, glint: 0.16, mirror: 1 })
    const hills = rock(l, { rock: '#27344f', dark: '#0d1226', grow: '#12251f', growAt: 0.5, scale: 0.06, bump: 2, rim: 0.3 })
    range(l, hills, { x0: -230, x1: 250, z: -190, depth: 55, high: 30, base: 0, seed: 3.1, nz: 50 })
    range(l, hills, { x0: -520, x1: 520, z: -380, depth: 110, high: 76, base: -2, seed: 8.6, nz: 50 })
    range(l, hills, { x0: -1100, x1: 1100, z: -800, depth: 200, high: 190, base: -5, seed: 5.4, nz: 40 })

    const earth = l.mat({ frag: 'float a=fb(vW.xz*.7),b=vn(vW.xz*4.); c=mix(vec3(.008,.016,.014),vec3(.03,.045,.026),a)*(.7+.6*b); c=mix(c,vec3(.03,.028,.03),smoothstep(.35,.05,vW.y)); c=lit(c,bend(n,vW.xz*2.,.8),vW,0.,.1);' })
    l.add(field(-80, 80, -170, 8, l.q ? 280 : 170, l.q ? 280 : 170, h, 1.3), earth)

    // firs along the banks, small stones at the water
    const r = rand(14), trees: Matrix4[] = [], stones: Matrix4[] = []
    for (let i = 0; i < 2600 && trees.length < l.n(520); i++) {
      const z = -14 - r() * 145, side = r() < 0.5 ? -1 : 1, x = mid(z) + side * (half(z) + 3 + r() ** 1.5 * 45)
      // the houses keep their places
      if (z > -62 && side > 0 && x < mid(z) + half(z) + 7 || z > -20 && x < 16 && x > -13) continue
      trees.push(place([x, h(x, z) - 0.2, z], r() * 6.3, 2.2 + r() * r() * 5))
    }
    l.many(fir(3, 11, 9), needles(l, '#14342c', '#050e10', { rim: 0.5 }), trees)
    for (let i = 0; i < l.n(150); i++) { const z = -4 - r() * 80, side = r() < 0.5 ? -1 : 1, x = mid(z) + side * (half(z) + r() * 1.2 - 0.3), k = 0.1 + r() ** 3 * 0.8; stones.push(place([x, Math.max(-0.1, h(x, z)), z], r() * 6, k)) }
    l.many(boulder(5, 0.65, 14), rock(l, { rock: '#404a64', dark: '#10121e', scale: 2, bump: 1.4, rim: 0.7 }), stones)

    // ---------------------------------------------------------------- houses, a jetty and a bridge far off
    const wood: Part[] = [], glow: Part[] = []
    house(wood, glow, 11.6, -27, -0.5, 4.8, 3.6)
    house(wood, glow, 17.2, -37, -0.62, 4.2, 3.4)
    house(wood, glow, 11.5, -49, -0.35, 3.8, 3.2)
    house(wood, glow, -15, -52, 0.55, 4.4, 3.4)
    house(wood, glow, -9.5, -68, 0.4, 3.6, 3)
    const br: Part[] = [], bz = -94, B = half(bz) + 2.5, bx = mid(bz)
    for (let i = 0; i < 48; i++) {
      const u = (i + 0.5) / 24 - 1, x = bx + u * B, y = 0.9 + 2.6 * (1 - u * u), a = Math.atan(-5.2 * u / B)
      br.push({ g: box(B / 24 + 0.06, 0.22, 2.4), c: '#4a2420', at: [x, y, bz], turn: [0, 0, a] })
      for (const v of [-1.1, 1.1]) { br.push({ g: box(B / 24 + 0.06, 0.09, 0.09), c: '#7a2c24', at: [x, y + 1, bz + v], turn: [0, 0, a] }); if (i % 3 === 0) br.push({ g: box(0.1, 1, 0.1), c: '#5a241e', at: [x, y + 0.55, bz + v] }) }
      if (i % 8 === 4) for (const v of [-0.9, 0.9]) br.push({ g: rod(0.18, 0.2, y + 1.8, 8), c: '#2c1a18', at: [x, (y - 1.8) / 2, bz + v] })
    }
    l.add(join([...wood, { g: solid(br), c: '' }]), paint(l, { wear: 0.45, scale: 2.5, rim: 0.7, extra: 'c+=vC*vec3(.75,.32,.1)*smoothstep(4.6,.2,vW.y)*.34; c+=vC*uAmb*.22; c*=.82+.3*step(.12,fract(vW.y*3.6));' }))
    l.add(join(glow), l.mat({ colors: true, side: DoubleSide, frag: 'c=vC*(1.45+.4*fb(vW.xy*3.))*(.95+.05*sin(uT*3.+floor(vW.x*.7)*9.));' }))

    // ---------------------------------------------------------------- the lanterns
    const paper = (rising: boolean) => l.mat({
      side: DoubleSide,
      shape: rising
        ? 'float up=mod(m[3].y-4.+uT*(.28+.2*sd),74.); m[3].y=4.+up; m[3].x+=sin(uT*.11+sd*20.)*1.4+up*.04; vH=smoothstep(0.,3.,up)*smoothstep(74.,60.,up);'
        : 'float ph=h21(m[3].xz)*6.28; m[3].x+=sin(uT*.13+ph*5.)*.18; m[3].z+=cos(uT*.1+ph*7.)*.18; vH=1.;',
      frag: `float y=vU.y; float edge=(1.-smoothstep(.43,.49,abs(fract(vU.x*4.)-.5)))*step(.04,y)*step(y,.95);
vec3 warm=vK<.72?vec3(1.,.42,.09):(vK<.9?vec3(1.,.2,.07):vec3(1.,.6,.3)); c=warm*(2.5-1.7*y+.6*smoothstep(.35,.0,y))*(.55+.45*edge)*(.9+.1*sin(uT*(5.+vK*4.)+vK*60.))*vH; al=1.; if(vH<.03) discard;`,
    })
    const lamp = () => { const g = new CylinderGeometry(0.27, 0.2, 0.46, 4, 1, true); g.rotateY(Math.PI / 4); g.translate(0, 0.29, 0); return g }
    const float: Matrix4[] = [], raft: Matrix4[] = [], pool: Matrix4[] = []
    const put = (x: number, z: number, k: number) => {
      const turn = r() * 6.3
      float.push(place([x, 0, z], turn, k)); raft.push(place([x, 0, z], turn, k)); pool.push(place([x, 0, z], 0, k))
    }
    // they travel in loose drifts that follow the current
    for (let i = 0; i < 900 && float.length < l.n(170); i++) {
      const z = -9 - r() ** 1.4 * 100, x = mid(z) + (r() * 2 - 1) * (half(z) - 1.4)
      if (fbm(x * 0.14 + 3, z * 0.055, 3) < 0.02 || x > 7.5 && z > -56 && z < -20) continue
      put(x, z, 0.75 + r() * 0.35)
    }
    put(-2.6, -8.5, 1.1); put(3.2, -10.5, 1); put(1.2, -13.5, 0.9)
    l.many(lamp(), paper(false), float)
    l.many(box(0.62, 0.07, 0.62), l.mat({ shape: 'float ph=h21(m[3].xz)*6.28; m[3].x+=sin(uT*.13+ph*5.)*.18; m[3].z+=cos(uT*.1+ph*7.)*.18; p.y+=.035/length(m[1].xyz);', frag: 'c=lit(vec3(.09,.05,.03),n,vW,0.,.3)+vec3(.8,.3,.06)*step(.6,n.y);' }), raft)
    // warm light lying on the water around each one
    const halo = l.mat({ add: true, side: DoubleSide, shape: 'float ph=h21(m[3].xz)*6.28; m[3].x+=sin(uT*.13+ph*5.)*.18; m[3].z+=cos(uT*.1+ph*7.)*.18; p.y+=.035;', frag: 'vec2 q=vU*2.-1.; float e=max(1.-length(q),0.); c=vec3(1.,.4,.08)*e*e*e*(.3+.25*vn(vW.xz*3.+uT*.6)); al=1.;' })
    halo.blending = AdditiveBlending
    const disc = new PlaneGeometry(2.6, 2.6); disc.rotateX(-Math.PI / 2)
    l.many(disc, halo, pool, { order: 2 }).userData.lens = true
    const sky: Matrix4[] = []
    for (let i = 0; i < l.n(115); i++) {
      const d = 34 + r() * 130, x = mid(-d) + (r() - 0.38) * d * 0.62 + 3, y = 4 + r() * 74
      sky.push(place([x, y, -d], r() * 6.3, 1 + r() * 0.4))
    }
    l.many(lamp(), paper(true), sky)

    // ---------------------------------------------------------------- close to us: reeds and grass on both banks
    const ok = (x: number, z: number) => h(x, z) > -0.35
    grass(l, 30000, { root: '#040c0c', tip: '#2c5048', dry: '#4a5c4c', tall: 0.55, wide: 0.022 }, { near: 4, far: 27, h, ok, seed: 3, power: 1.15 }).userData.lens = true
    plumes(l, 200, { stalk: '#18261c', head: '#a89a84', tall: 1.35 }, { near: 6, far: 25, h, ok: (x, z) => ok(x, z) && h(x, z) < 0.5, seed: 9, power: 1 })

    mist(l, [{ at: [-30, 2.2, -112], w: 130, h: 9, a: 0.6 }, { at: [35, 2.5, -135], w: 150, h: 11, a: 0.65 }, { at: [0, 7, -240], w: 520, h: 28, a: 0.7 }, { at: [-60, 14, -500], w: 1200, h: 60, a: 0.6 }])
    flakes(l, 70, { kind: 'mote', a: '#d8ff80', box: [30, 4, 26], at: [0, 2, -18], size: 0.03, fall: 0.01, drift: 0.14, power: 1.6 })
    // lanterns move far, so their mirror images are drawn anew
    l.each(t => { if (t > 0) l.reflect() })
  },
}
export default scene
