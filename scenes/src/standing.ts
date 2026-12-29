// A circle of standing stones on a moor at dawn: heather, low fog, long shadows and crows.
import { BoxGeometry, BufferAttribute, BufferGeometry, SphereGeometry, Vector3, type Matrix4 } from 'three'
import { fbm, field, rand, ridged, rock, rod, smooth, solid, boulder, type Build, type Land, type V3 } from '../../app/src/lib/land/kit'
import { flakes, grass, mist, place, strew } from '../../app/src/lib/land/plants'

const RING = { x: 4.5, z: -25, r: 8.5 }
const h = (x: number, z: number) => {
  const roll = fbm(x * 0.03 + 4, z * 0.03, 4) * 2.2 * smooth(-3, -22, z) + fbm(x * 0.17, z * 0.17 + 2, 3) * 0.42 + fbm(x * 0.7, z * 0.7, 2) * 0.07
  const d = Math.hypot(x - RING.x, z - RING.z), flat = smooth(RING.r + 10, RING.r - 2, d)
  const fall = -3.5 * smooth(-42, -110, z) * (1 - flat)
  return roll * (1 - flat * 0.85) + flat * 0.9 + fall + 0.5 * smooth(-10, 2, z) * smooth(1, -9, x)
}

/** One weathered menhir: a split slab, narrower at the top, nowhere flat or straight. */
function menhir(seed: number): BufferGeometry {
  const g = new BoxGeometry(1, 1, 1, 18, 40, 10), p = g.attributes.position, r = rand(seed)
  const skew = (r() - 0.5) * 0.5, top = 0.68 + r() * 0.24
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * 2, z = p.getZ(i) * 2
    const y = p.getY(i) + 0.5
    const round = 1 / Math.pow(Math.pow(Math.abs(x), 5) + Math.pow(Math.abs(z), 5) + 1e-5, 0.2), side = Math.min(1, Math.max(Math.abs(x), Math.abs(z)))
    if (side > 0.999) { x *= Math.min(1, round * 1.04); z *= Math.min(1, round * 1.04) }
    const taper = (1 - (1 - top) * Math.pow(y, 2.2)) * (1 - 0.32 * smooth(0.82, 1, y) ** 2), lump = 1 + 0.3 * fbm(x * 1.1 + seed * 9, y * 3.2 + z, 4) + 0.08 * fbm(x * 4 + z * 3, y * 13 + seed, 3) + 0.07 * fbm(x * 9 - z * 5 + seed, y * 26, 2) - 0.2 * ridged(x * 0.9 + z * 0.7 + seed, y * 2.4, 3)
    const crown = y + (fbm(x * 0.8 + seed, z * 0.8, 2) * 0.09 + x * skew * 0.22 - 0.07 * x * x) * smooth(0.8, 1, y)
    p.setXYZ(i, x * 0.5 * taper * lump + skew * 0.14 * y * y, crown, z * 0.5 * taper * lump)
  }
  g.computeVertexNormals(); return g
}

/** A heather bush: a dome of fine stems, each ending in a spike of small bells. */
function heather(seed: number): BufferGeometry {
  const r = rand(seed), P: number[] = [], N: number[] = [], U: number[] = []
  const tri = (a: number[], b: number[], c: number[], u: number[], n: Vector3) => { P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) N.push(n.x, n.y, n.z); U.push(0, u[0], 1, u[1], 0.5, u[2]) }
  for (let i = 0; i < 30; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()), x = Math.cos(a) * d * 0.55, z = Math.sin(a) * d * 0.55
    const top = [x * 1.55 + (r() - 0.5) * 0.14, (1 - d * d * 0.6) * (0.7 + r() * 0.5), z * 1.55 + (r() - 0.5) * 0.14]
    const n = new Vector3(x * 1.6, 0.8, z * 1.6).normalize(), sx = -Math.sin(a) * 0.012, sz = Math.cos(a) * 0.012
    tri([x * 0.5 - sx, 0, z * 0.5 - sz], [x * 0.5 + sx, 0, z * 0.5 + sz], top, [0, 0, 0.75], n)
    for (let k = 0; k < 4; k++) {
      const v = 0.55 + k * 0.14, bx = x * 0.5 + (top[0] - x * 0.5) * v, by = top[1] * v, bz = z * 0.5 + (top[2] - z * 0.5) * v, b = r() * 6.283, s = 0.045
      tri([bx - s * 0.5, by, bz], [bx + s * 0.5, by, bz], [bx + Math.cos(b) * s * 1.4, by + s * 1.5, bz + Math.sin(b) * s * 1.4], [0.8 + k * 0.04, 0.8 + k * 0.04, 1], n)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2))
  return g
}

/** A crow seen on the wing: body, fanned tail and two fingered wings. x is across the wings. */
function wingbird(): BufferGeometry {
  const P: number[] = [], U: number[] = []
  const tri = (...v: [number, number][]) => { for (const [x, z] of v) { P.push(x, 0, z); U.push(Math.abs(x), 0) } }
  tri([0, -0.22], [0.06, 0], [-0.06, 0]); tri([0.06, 0], [0, 0.18], [-0.06, 0]); tri([0, 0.1], [0.09, 0.3], [-0.09, 0.3])
  for (const s of [-1, 1]) { tri([0.04 * s, -0.08], [0.3 * s, -0.1], [0.05 * s, 0.09]); tri([0.3 * s, -0.1], [0.33 * s, 0.07], [0.05 * s, 0.09]); for (let k = 0; k < 4; k++) tri([0.3 * s, -0.1 + k * 0.045], [(0.52 - k * 0.025) * s, -0.085 + k * 0.065], [0.3 * s, -0.055 + k * 0.045]) }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals(); return g
}
function crow() {
  const k = '#0d0d10', ball = () => new SphereGeometry(1, 12, 9)
  return solid([
    { g: ball(), c: k, at: [0, 0.2, 0], turn: [0, 0, 0.45], size: [0.19, 0.1, 0.085] }, { g: ball(), c: k, at: [0.16, 0.34, 0], size: [0.078, 0.07, 0.062] },
    { g: rod(0.002, 0.028, 0.1, 6), c: k, at: [0.265, 0.335, 0], turn: [0, 0, -1.68] }, { g: rod(0.02, 0.05, 0.22, 6), c: k, at: [-0.21, 0.11, 0], turn: [0, 0, -1.05], size: [1, 1, 0.5] },
    { g: rod(0.01, 0.01, 0.14, 4), c: k, at: [0.03, 0.06, 0.03] }, { g: rod(0.01, 0.01, 0.14, 4), c: k, at: [-0.02, 0.06, -0.03] },
  ])
}

const scene: Build = {
  look: {
    sun: [0.2, 0.105, -1], sunCol: '#ffc690', sunPow: 2.9, disc: 0.026, glow: '#ffb888', glowPow: 0.65,
    top: '#3c4a63', mid: '#8b8fa0', hor: '#d9bfae', sky: '#8793ab', ground: '#3a3228', amb: 0.6,
    haze: [0.0055, 0.055, -1, 0.94], clouds: 0, cloudCol: '#e8c4ae', cloudDark: '#4a5068',
    exposure: 0.92, dark: '#1e2436', light: '#ffdcba', tint: 0.26, sat: 0.78, contrast: 1.26, bloom: 0.32, rays: 0.3, vignette: 0.46,
  },
  shot: { from: [0, 3.1, 3], to: [0, 3.3, -22], fov: 40, sway: [0.3, 0.06, 0.1] },
  make(l: Land) {
    l.sky(`{ vec2 p=d.xz/(up+.12)*.85+vec2(uT*.005,0.); vec2 q=vec2(fb(p*vec2(.7,1.3)+3.),fb(p*vec2(.7,1.3)+11.));
#define DEN(v) (fb(v*vec2(.7,1.5)+q*1.3)*.6+fb(v*vec2(2.4,3.6)+q*2.)*.28+fb(v*10.)*.12)
float f=DEN(p), g=DEN((p+normalize(uSun.xz-d.xz)*.09)); float a=smoothstep(.45,.72,f)*smoothstep(.0,.08,up); float li=clamp(.45+(f-g)*4.-(f-.6),0.,1.); float near=pow(max(s,0.),6.);
vec3 cc=mix(vec3(.11,.13,.21),mix(vec3(.45,.40,.42),vec3(1.05,.66,.45),near),li); cc+=vec3(1.,.55,.3)*near*smoothstep(.75,.45,f)*.55; c=mix(c,cc,a*.9); }`)

    const hill = rock(l, { rock: '#4c4440', dark: '#201c20', grow: '#3e3424', growAt: 0.6, scale: 0.05, bump: 2.6, rim: 0.3, extra: 'c=mix(c,vec3(.07,.035,.04),smoothstep(.5,.66,fb(vW.xz*.03+a))*gr*.8);' })
    for (const [z, D, H, seed, w] of [[-190, 50, 17, 5.2, 260], [-330, 80, 36, 2.9, 450], [-620, 150, 92, 9.3, 850], [-1150, 280, 190, 3.3, 1600]] as const) {
      l.add(field(-w, w, z - D, z + D, l.q ? 220 : 120, 40, (x, y) => {
        const d = Math.min(1, Math.abs(y - z - D * 0.35 * fbm(x / D, seed, 3)) / D)
        const crest = 0.25 + 0.85 * ridged(x / (D * 2.6) + seed, seed * 0.4, 4) + 0.14 * fbm(x / (D * 0.4), seed, 3)
        const gully = ridged(x / (D * 0.35) + seed, y / (D * 0.8), 4) - 0.45
        return -9 + H * smooth(0, 1, 1 - d) * (crest + 0.24 * gully) + 4 * (1 - d)
      }), hill)
    }
    const soil = l.mat({ frag: 'float a=fb(vW.xz*.11),b=fb(vW.xz*.8+a*3.),f=vn(vW.xz*9.)*.6+vn(vW.xz*27.)*.4; c=mix(vec3(.018,.014,.01),vec3(.085,.062,.026),smoothstep(.3,.7,b)); c=mix(c,vec3(.07,.035,.04),smoothstep(.5,.66,a)); c=mix(c,vec3(.04,.055,.018),smoothstep(.55,.7,fb(vW.xz*.07+13.))); c*=.5+f; c=lit(c,bend(n,vW.xz*2.4,2.2),vW,.3,0.);' })
    l.add(field(-120, 120, -190, 6, 300, 260, h, 1.7), soil)

    // the stones: a broken ring, two of them fallen, one outlier near the path
    const granite = rock(l, { rock: '#6b665f', dark: '#26252a', grow: '#3d4020', growAt: 0.8, scale: 2.2, bump: 2.2, rim: 0.22, extra: 'c=mix(c,vec3(.30,.31,.25),smoothstep(.6,.72,fb(vec2(vW.x+vW.z*.6,vW.y)*2.6+7.))*.75); c=mix(c,vec3(.23,.13,.035),smoothstep(.68,.76,fb(vec2(vW.x*.8+vW.z,vW.y*1.3)*4.2+19.))*.7); c*=.7+.6*vn(vec2(vW.x+vW.z,vW.y)*23.);' })
    const r = rand(8), stones = [0, 1, 2, 3].map(i => menhir(i * 2.7 + 1))
    const sets: Matrix4[][] = [[], [], [], []]
    let perch: V3 = [0, 0, 0]
    for (let i = 0; i < 13; i++) {
      const a = i / 13 * 6.283 + 0.25 + (r() - 0.5) * 0.16, x = RING.x + Math.cos(a) * RING.r, z = RING.z + Math.sin(a) * RING.r
      if (i === 4) continue
      const tall = 2 + r() * 1.3 + (i === 10 ? 0.8 : 0), turn = -a + Math.PI / 2 + (r() - 0.5) * 0.4
      if (i === 2) { sets[1].push(place([x, h(x, z) + 0.25, z], turn, [1, 2.7, 0.55], new Vector3(1, 0.1, 0.3))); continue }
      sets[i % 4].push(place([x, h(x, z) - 0.35, z], turn, [0.9 + r() * 0.6, tall + 0.35, 0.45 + r() * 0.25], new Vector3((r() - 0.5) * 0.14, 1, (r() - 0.5) * 0.14)))
    }
    sets[0].push(place([-3.4, h(-3.4, -15) - 0.3, -15], 0.5, [0.85, 1.75, 0.5], new Vector3(-0.1, 1, 0.04)))
    { const x = -3.4, z = -15; perch = [x, h(x, z) + 1.24, z] }
    sets[3].push(place([RING.x + 0.6, h(RING.x + 0.6, RING.z) + 0.12, RING.z], 0.3, [2.4, 0.45, 1.2]))
    sets.forEach((s, i) => l.many(stones[i], granite, s, { cast: true }))
    const pebbles = strew(l, 90, { near: 6, far: 45, h, seed: 9, power: 1 })
    l.many(boulder(5, 0.6, 12), granite, pebbles.map(p => { const s = 0.1 + p.r() * p.r() * 0.6; return place([p.x, p.y, p.z], p.r() * 6, s) }), { cast: true })

    // heather in patches, pale moor grass between
    const bell = l.mat({ side: 2, frag: 'float a=fb(vW.xz*.25+6.); vec3 top=mix(vec3(.085,.042,.065),vec3(.17,.10,.12),vK); top=mix(top,vec3(.12,.072,.032),smoothstep(.42,.68,a)); c=mix(vec3(.022,.016,.008),vec3(.06,.055,.018),smoothstep(0.,.5,vU.y)); c=mix(c,top,smoothstep(.72,.9,vU.y)); c*=.7+.6*vn(vW.xz*13.); c=lit(c,n,vW,.6,0.); c*=mix(.45,1.,smoothstep(0.,.6,vU.y));', place: 'w.xz+=vec2(.93,.36)*uv.y*uv.y*gust(m[3].xz)*.07*uWind;' })
    for (const [seed, k, near, far] of [[3, 1100, 3.5, 30], [8, 1100, 4, 38], [15, 1400, 26, 75]] as const) {
      const at = strew(l, l.n(k), { near, far, h, seed, power: 1.25, ok: (x, z) => fbm(x * 0.16 + 2, z * 0.16, 3) > -0.06 })
      l.many(heather(seed), bell, at.map(p => { const s = 0.26 + p.r() * 0.3; return place([p.x, p.y - 0.05, p.z], p.r() * 6.283, [s * 1.2, s * (0.8 + p.r() * 0.5), s * 1.2]) }))
    }
    grass(l, 26000, { root: '#2a2010', tip: '#8f7a48', dry: '#b8a06c', tall: 0.34, wide: 0.009 }, { near: 3, far: 34, h, power: 1.2, ok: (x, z) => fbm(x * 0.16 + 2, z * 0.16, 3) < 0.04 })
    grass(l, 9000, { root: '#3a2e18', tip: '#96845a', tall: 0.3, wide: 0.02 }, { near: 30, far: 70, h, seed: 7, power: 1 })

    // crows: one on the outlier, the others wheeling over the ring
    const black = l.mat({ colors: true, frag: 'c=lit(vC,n,vW,0.,0.25);' })
    l.many(crow(), black, [place(perch, -0.35, 1.15)], { cast: true })
    const wheel = l.mat({
      side: 2, frag: 'c=vec3(.010,.010,.014);',
      place: 'float t=uT*(.16+sd*.1)+sd*40., R=2.+fract(sd*13.)*5.; float f=sin(uT*(5.+sd*3.)+sd*30.)*step(-.2,sin(uT*.7+sd*20.)); vec3 o=m[3].xyz+vec3(cos(t)*R,sin(t*2.3)*.5,sin(t)*R*.6); vec3 fw=normalize(vec3(-sin(t)*R,0.,cos(t)*R*.6)), rt=normalize(cross(fw,vec3(0.,1.,0.))); float sc=length(m[0].xyz); vec3 b3=position; b3.y=abs(b3.x)*(f*.55+.08); w=o+(rt*b3.x+vec3(0.,1.,0.)*b3.y-fw*b3.z)*sc;',
    })
    const bird = rand(31)
    l.many(wingbird(), wheel, Array.from({ length: 9 }, () => place([RING.x - 3 + bird() * 9, 5.5 + bird() * 3.2, RING.z - 6 + bird() * 8], 0, 0.95)))

    mist(l, [{ at: [-22, 0.6, -34], w: 46, h: 2.6, a: 0.6 }, { at: [20, 0.5, -42], w: 60, h: 3, a: 0.65 }, { at: [-8, -0.5, -62], w: 100, h: 5, a: 0.8 }, { at: [30, -1, -95], w: 170, h: 9, a: 0.85 }, { at: [-40, -1, -140], w: 300, h: 13, a: 0.85 }, { at: [20, 2, -250], w: 520, h: 26, a: 0.75 }, { at: [-60, 6, -450], w: 900, h: 50, a: 0.6 }, { at: [7, 0.7, -21], w: 15, h: 1.1, a: 0.35 }, { at: [-9, 0.3, -18], w: 17, h: 1.2, a: 0.4 }])
    l.shadow([2, 0, -22], 32)
    flakes(l, 180, { kind: 'mote', a: '#ffd8b0', box: [18, 4, 18], at: [1, 2, -10], size: 0.011, fall: -0.02, drift: 0.18, power: 1.2 })
  },
}
export default scene
