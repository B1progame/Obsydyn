// Morning: floating rock islands above a sea of clouds, an old rope bridge between two of them, thin waterfalls.
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide, PlaneGeometry, TubeGeometry, Vector3 } from 'three'
import { box, fbm, field, noise, paint, rand, ridged, rock, rod, solid, boulder, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bark, crown, flakes, grass, grow, mist, place, plumes, spray, wood } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

type Isle = { x: number; y: number; z: number; r: number; deep: number; seed: number }
const MAIN: Isle = { x: 13, y: 4.6, z: -44, r: 9.5, deep: 11.5, seed: 1.7 }
const SIDE: Isle = { x: -15, y: 5.2, z: -55, r: 7, deep: 9.5, seed: 5.2 }
const NEAR: Isle = { x: -10, y: 4.3, z: -12, r: 7.6, deep: 9, seed: 9.4 }

const outline = (I: Isle, a: number) => I.r * (1 + 0.3 * fbm(Math.cos(a) * 1.8 + I.seed, Math.sin(a) * 1.8, 3) + 0.08 * fbm(Math.cos(a) * 7, Math.sin(a) * 7 + I.seed, 2))
/** Height of the meadow on top of an island. */
const top = (I: Isle, x: number, z: number) => {
  const q = Math.min(1, Math.hypot(x - I.x, z - I.z) / outline(I, Math.atan2(z - I.z, x - I.x)))
  return I.y + I.r * 0.09 * (1 - q * q) + 0.55 * fbm(x * 0.23 + I.seed, z * 0.23, 3) * (1 - q ** 6) - 0.35 * q ** 8
}
const on = (I: Isle, x: number, z: number, k = 0.97) => Math.hypot(x - I.x, z - I.z) < k * outline(I, Math.atan2(z - I.z, x - I.x))

/** One island as one body: a meadow on top, broken rock hanging below. */
function body(I: Isle, n: number): BufferGeometry {
  const A = n, T = Math.round(n * 0.2), D = Math.round(n * 0.55), P: number[] = [], U: number[] = [], idx: number[] = []
  for (let j = 0; j <= T + D; j++) for (let i = 0; i < A; i++) {
    const a = (i / A) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), R = outline(I, a)
    let x: number, y: number, z: number
    if (j <= T) { const q = j / T; x = I.x + c * R * q; z = I.z + s * R * q; y = top(I, x, z) }
    else {
      const t = (j - T) / D, lip = top(I, I.x + c * R, I.z + s * R)
      // vertical cracks and ledges, several hanging teeth
      const crack = ridged(c * 3.4 + I.seed, s * 3.4 + t * 0.9, 5), ledge = noise(t * 11 + I.seed, c * 1.5 + s)
      let k = Math.pow(1 - t, 0.85) * (0.66 + 0.62 * crack) + 0.09 * ledge * (1 - t)
      k *= 1 + 0.34 * fbm(c * 4.5 + t * 6 + I.seed, s * 4.5 - t * 5, 3) * Math.min(1, t * 4) + 0.16 * Math.sign(noise(c * 7 + s * 3, t * 7 + I.seed)) * Math.min(1, t * 5) * (1 - t)
      k = k * Math.min(1, t * 9) + (1 - Math.min(1, t * 9)) * (1 - t * 0.8)
      if (j === T + D) k = 0
      x = I.x + c * R * k; z = I.z + s * R * k
      y = lip - I.deep * Math.pow(t, 0.95) * (0.75 + 0.55 * ridged(c * 2.2 + 4 + I.seed, s * 2.2, 4)) + 0.6 * fbm(x * 0.5, z * 0.5 + t * 9, 3)
      if (j === T + 1) y = lip - 0.5
    }
    P.push(x, y, z); U.push(i / A, j / (T + D))
    if (j < T + D) { const a0 = j * A + i, a1 = j * A + ((i + 1) % A); idx.push(a0, a1, a0 + A, a1, a1 + A, a0 + A) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(idx); g.computeVertexNormals(); return g
}

/** Water that leaves the lip sideways and falls freely, breaking into spray. */
function fall(l: Land, from: V3, a: number, wide: number, secs: number, seed: number) {
  const N = 40, P: number[] = [], U: number[] = [], idx: number[] = [], dx = Math.cos(a), dz = Math.sin(a)
  for (let i = 0; i <= N; i++) {
    const v = i / N, t = v * secs, w = wide * (0.5 + 1.6 * v)
    const x = from[0] + dx * 1.5 * t, y = from[1] - 4.9 * t * t, z = from[2] + dz * 1.5 * t
    P.push(x - w / 2, y, z, x + w / 2, y, z); U.push(0, v, 1, v)
    if (i < N) { const o = i * 2; idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(idx); g.computeVertexNormals()
  l.add(g, l.mat({
    side: DoubleSide, blend: true,
    frag: `float u=vU.x, v=sqrt(vU.y+.0001); float s=vn(vec2(u*9.+${seed.toFixed(1)},v*9.-uT*3.4))*.6+vn(vec2(u*23.,v*26.-uT*8.))*.4; float e=smoothstep(0.,.3,u)*smoothstep(1.,.7,u);
al=clamp(e*(.35+1.1*smoothstep(.25,.8,s))*(1.-smoothstep(.3,1.,vU.y)),0.,.92); c=(uAmb*.8+uSunC*.32)*(.75+.45*s);`,
  }), undefined, { order: 5 })
}

function tree(l: Land, I: Isle, x: number, z: number, size: number, seed: number, lean: V3, a: string, b: string) {
  const t = grow({ seed, tall: 2.6, thick: 0.24, levels: 4, bends: 0.6, rise: 0.05, wide: 1.1, lean, kids: 4 }), at: V3 = [x, top(I, x, z) - 0.15, z]
  l.many(wood(t, 0.012), bark(l, '#7a5c48', '#261a18', 1.2), [place(at, seed, size)], { cast: true })
  crown(l, t.tips, at, seed, size, { map: spray('leaf', seed), a, b, each: 9, big: 0.42, spread: 0.55, thru: 0.8 })
}

const scene: Build = {
  look: {
    sun: [0.44, 0.215, -0.86], sunCol: '#ffd29a', sunPow: 3.5, disc: 0.032, glow: '#ffc27a', glowPow: 0.75,
    top: '#2c63b4', mid: '#7fb0e0', hor: '#f6dcc0', sky: '#a9c6ee', ground: '#8a7468', amb: 0.72,
    haze: [0.0015, 0.009, -30, 0.93], clouds: 0.42, cloudCol: '#fff0d8', cloudDark: '#8d9cc4', cloudScale: 1.1,
    exposure: 0.92, dark: '#2c3c66', light: '#ffe2ba', tint: 0.3, sat: 1.1, contrast: 1.3, bloom: 0.32, rays: 0.34, vignette: 0.4,
  },
  shot: { from: [0, 8.6, 0], to: [0, 6.2, -40], fov: 40, sway: [0.35, 0.14, 0.1] },
  make(l) {
    l.sky()
    // the sea of clouds: round billows that rise and sink very slowly
    const sea = l.mat({
      place: 'w.y+=sin(uT*.22+w.x*.06+w.z*.045)*.7;',
      frag: `vec2 p=vW.xz*.11+vec2(uT*.012,0.); float a=fb(p),b=fb(p*3.7); n=bend(n,p*1.6,1.1); float d=dot(n,uSun)*.5+.5; float hi=smoothstep(-33.,-20.,vW.y+(b-.5)*4.);
vec3 shadeC=uAmb*vec3(.46,.52,.82), sunC=uAmb*.55+uSunC*.27; c=mix(shadeC,sunC,clamp(d*d*1.25*(.15+.85*hi)+(a-.5)*.25,0.,1.));`,
    })
    l.add(field(-900, 900, -1500, 30, l.q ? 300 : 150, l.q ? 230 : 120, (x, z) => -36 + 11 * Math.sqrt(Math.abs(fbm(x / 70, z / 60, 4))) + 5 * Math.sqrt(Math.abs(fbm(x / 21 + 9, z / 19, 3))) + 1.4 * Math.abs(noise(x / 6, z / 6)), 1.5), sea)
    const far = rock(l, { rock: '#8b7f92', dark: '#47456a', snow: '#f4e4da', snowAt: 80, scale: 0.02, bump: 2, rim: 0.25 })
    range(l, far, { x0: -1500, x1: 200, z: -1200, depth: 260, high: 190, base: -45, seed: 2.3, nz: 50 })
    range(l, far, { x0: -500, x1: 1800, z: -1850, depth: 330, high: 270, base: -45, seed: 7.9, nz: 46 })
    range(l, far, { x0: -2600, x1: 2600, z: -3000, depth: 450, high: 390, base: -45, seed: 4.4, nz: 36 })

    const stone = rock(l, {
      rock: '#a58872', dark: '#453640', grow: '#5c7a2c', growAt: 0.8, scale: 0.85, bump: 1.7, rim: 0.55,
      extra: `float st=vn(vec2((vW.x+vW.z)*.12,vW.y*1.7+a*2.)); float cr=vn(vec2((vW.x+vW.z*.8)*1.5+b*1.4,vW.y*.22)); float cr2=vn(vec2((vW.x-vW.z)*4.+a*3.,vW.y*.8));
c*=mix(1.,(.8+.4*st)*(.45+.55*smoothstep(.12,.45,cr))*(.7+.6*cr2),1.-gr); float mo=smoothstep(.56,.74,fb(vec2((vW.x+vW.z)*1.1,vW.y*.7))+fl.y*.12)*(1.-gr); c=mix(c,uG*(.25+.7*b),mo*.6);
n=normalize(n+vec3(cr-.5,(st-.5)*1.4,cr2-.5)*(1.-gr)*.9);`,
    })
    const N = l.q ? 180 : 100
    l.add(mergeGeometries([MAIN, SIDE, NEAR].map(I => body(I, N))), stone, undefined, { cast: true })
    // small ones far off
    const off: Isle[] = [{ x: -5, y: 14, z: -190, r: 9, deep: 17, seed: 3.1 }, { x: 62, y: 17, z: -150, r: 12, deep: 24, seed: 8.8 }, { x: -92, y: -2, z: -230, r: 20, deep: 27, seed: 6.6 }, { x: 34, y: -6, z: -120, r: 6, deep: 11, seed: 2.2 }]
    l.add(mergeGeometries(off.map(I => body(I, 80))), stone)
    const ft = grow({ seed: 8, tall: 2.4, thick: 0.25, levels: 3, wide: 1.2, kids: 4 }), fat = off.map(I => place([I.x, top(I, I.x, I.z) - 0.3, I.z], I.seed, I.r / 6))
    l.many(wood(ft, 0.03), bark(l, '#6a5248', '#241a1c'), fat)
    crown(l, fat.flatMap(M => ft.tips.map(q => ({ at: q.at.clone().applyMatrix4(M), dir: q.dir }))), [0, 0, 0], 0, 1, { map: spray('leaf', 5), a: '#8aa84a', b: '#2f4d2c', each: 5, big: 1.4, spread: 1.3, cast: false })
    const stones = [place([3, -4, -40], 1, 1.1), place([23.5, -5, -38], 2.5, 0.8), place([-7, -3, -52], 4, 0.7), place([20, -11, -47], 0.5, 1.6), place([-20, -8, -50], 3, 1)]
    // grass, plumes and stones on the meadows
    const turf = { root: '#24420f', tip: '#86b23c', dry: '#c8b256' }
    for (const [I, k, tall, wide, seed] of [[MAIN, 14000, 0.55, 0.04, 2], [SIDE, 6000, 0.55, 0.045, 3], [NEAR, 34000, 0.34, 0.018, 4]] as const) {
      const d = Math.hypot(I.x, I.z), h = (x: number, z: number) => top(I, x, z)
      // strew looks only where the camera looks, so give it the island's own band
      const o = { near: Math.max(2, d - I.r * 1.35), far: d + I.r * 1.35, h, ok: (x: number, z: number) => on(I, x, z, 1), seed, power: 1 }
      grass(l, k, { ...turf, tall, wide }, o)
      plumes(l, I === NEAR ? 90 : 60, { stalk: '#8a7c3c', head: '#f4dcae', tall: tall * 2.3 }, { ...o, seed: seed + 20, ok: (x, z) => on(I, x, z, 0.9) && fbm(x * 0.3 + 4, z * 0.3, 2) > 0.1 })
      const r = rand(seed + 50)
      for (let i = 0; i < 26; i++) { const a = r() * 6.283, q = outline(I, a) * (0.45 + 0.5 * r()), x = I.x + Math.cos(a) * q, z = I.z + Math.sin(a) * q; stones.push(place([x, h(x, z), z], r() * 6, 0.15 + r() * r() * 0.6)) }
    }
    l.many(boulder(3, 0.8, 22), stone, stones, { cast: true })
    tree(l, MAIN, 16.5, -45, 1.75, 31, [-0.18, 1, 0], '#c4d45a', '#3c6428')
    tree(l, MAIN, 20, -40, 0.9, 12, [0.3, 1, 0.1], '#b4cc52', '#335a26')
    tree(l, MAIN, 10, -49, 0.8, 17, [-0.1, 1, 0], '#d8d060', '#4c6c2a')
    tree(l, SIDE, -17, -56, 1.15, 23, [0.12, 1, 0], '#b8cc56', '#34582a')
    tree(l, SIDE, -20.5, -53, 0.7, 41, [-0.3, 1, 0], '#ccd05c', '#456428')

    // the rope bridge: hangs in one curve from post to post
    const end = (I: Isle, o: Isle): V3 => {
      const a = Math.atan2(o.z - I.z, o.x - I.x), q = outline(I, a) * 0.9, x = I.x + Math.cos(a) * q, z = I.z + Math.sin(a) * q
      return [x, top(I, x, z), z]
    }
    const A = new Vector3(...end(SIDE, MAIN)), B = new Vector3(...end(MAIN, SIDE)), along = B.clone().sub(A), turn = -Math.atan2(along.z, along.x), side = new Vector3(-along.z, 0, along.x).normalize()
    const deck = (t: number) => A.clone().lerp(B, t).add(new Vector3(0, 0.12 - 2.6 * 4 * t * (1 - t), 0))
    const parts: Part[] = [], planks = Math.round(along.length() / 0.5), r = rand(6)
    for (let i = 0; i < planks; i++) {
      const t = (i + 0.5) / planks, p = deck(t), slope = Math.atan2(deck(Math.min(1, t + 0.02)).y - deck(Math.max(0, t - 0.02)).y, along.length() * 0.04)
      parts.push({ g: box(0.38, 0.09, 1.5 + r() * 0.15), c: r() < 0.5 ? '#8a6440' : '#6f4e34', at: [p.x, p.y, p.z], turn: [0, turn, slope] })
    }
    for (const s of [-1, 1]) {
      const rope = (up: number, thick: number, c: string) => parts.push({ g: new TubeGeometry(new CatmullRomCurve3(Array.from({ length: 25 }, (_, i) => deck(i / 24).addScaledVector(side, s * 0.8).add(new Vector3(0, up, 0)))), 60, thick, 5), c })
      rope(-0.06, 0.07, '#5a4230'); rope(1.15, 0.065, '#a8865c')
      for (let i = 1; i < 18; i++) { const p = deck(i / 18).addScaledVector(side, s * 0.8); parts.push({ g: rod(0.028, 0.028, 1.22, 5), c: '#8c6e4c', at: [p.x, p.y + 0.55, p.z] }) }
      for (const [E, I] of [[A, SIDE], [B, MAIN]] as const) { const x = E.x + side.x * s * 0.95, z = E.z + side.z * s * 0.95, y = top(I, x, z); parts.push({ g: rod(0.14, 0.18, 2.2, 9), c: '#5e4230', at: [x, y + 0.85, z] }, { g: rod(0.19, 0.19, 0.16, 9), c: '#3c2a20', at: [x, y + 1.95, z] }) }
    }
    const rr = rand(31)
    for (const I of [MAIN, SIDE, NEAR]) for (let i = 0; i < 46; i++) {
      const a = 0.15 + rr() * 2.85, q = outline(I, a) * (0.9 + rr() * 0.07), x = I.x + Math.cos(a) * q, z = I.z + Math.sin(a) * q, y = top(I, x, z) - 0.5, len = 0.8 + rr() * rr() * 5, bend = rr() - 0.5
      const pts = Array.from({ length: 6 }, (_, k) => new Vector3(x + Math.sin(k * 1.3 + i) * 0.14 + bend * k * 0.14, y - len * k / 5, z + Math.cos(k * 1.7 + i) * 0.14 + 0.05 * k))
      parts.push({ g: new TubeGeometry(new CatmullRomCurve3(pts), 10, 0.02 + rr() * 0.05, 4), c: rr() < 0.55 ? '#3c5420' : '#4a3428' })
    }
    l.add(solid(parts), paint(l, { wear: 0.45, scale: 2.5, rim: 1.1 }), undefined, { cast: true })

    // water from both islands
    const spill = (I: Isle, a: number, wide: number, secs: number, seed: number) => { const q = outline(I, a) * 0.99, x = I.x + Math.cos(a) * q, z = I.z + Math.sin(a) * q; fall(l, [x, top(I, x, z) - 0.15, z], a, wide, secs, seed) }
    spill(MAIN, 1.95, 1.2, 1.75, 3); spill(MAIN, 0.75, 0.55, 1.7, 11); spill(SIDE, 1.25, 0.8, 1.6, 7)

    mist(l, [{ at: [MAIN.x - 3, -20, MAIN.z + 6], w: 34, h: 9, a: 0.75 }, { at: [-18, -20, -48], w: 36, h: 9, a: 0.6 }, { at: [40, -16, -190], w: 260, h: 30, a: 0.8 }, { at: [-150, -14, -420], w: 600, h: 60, a: 0.8 }])
    // birds far off
    const bird = l.mat({ side: DoubleSide, place: 'float f=sin(uT*4.+sd*40.)*abs(position.x); w.y+=f*.9; w.x+=sin(uT*.07+sd)*8.;', frag: 'c=vec3(.03,.035,.07);' })
    const wing = new PlaneGeometry(2, 0.22, 2, 1); { const p = wing.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) * (1 - Math.abs(p.getX(i)) * 0.8) - Math.abs(p.getX(i)) * 0.3) }
    const br = rand(77)
    l.many(wing, bird, Array.from({ length: 11 }, () => place([-6 + br() * 30, 17 + br() * 9, -120 - br() * 30], (br() - 0.5) * 0.5, 0.6 + br() * 0.4)))

    l.shadow([0, 2, -44], 32)
    flakes(l, 260, { kind: 'mote', a: '#ffdfa0', box: [34, 14, 34], at: [0, 8, -24], size: 0.035, fall: -0.05, drift: 0.3, power: 1.6 })
    flakes(l, 60, { kind: 'leaf', a: '#b8c850', b: '#7c9c34', box: [20, 8, 16], at: [-2, 8, -15], size: 0.07, fall: 0.3, drift: 0.9 })
  },
}
export default scene
