// Graphite, like an ink painting: steep stone pillars in a sea of fog, a bent pine on a cliff, a pale sun.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, PlaneGeometry, Vector3 } from 'three'
import { fbm, rand, ridged, smooth, type Build, type Land, type V3 } from '../kit'
import { bark, crown, flakes, mist, place, spray, wood, type Grown, type Limb } from '../plants'
import { range } from './snowpeaks'

const R0 = 10, H0 = 74

/** One sandstone pillar, its top at y = 0: fluted sides, ledges, a broken crown. */
function pillar(seed: number): BufferGeometry {
  const A = 96, Y = 150, P: number[] = [], I: number[] = [], U: number[] = []
  const radius = (a: number, v: number) => {
    const x = Math.cos(a), z = Math.sin(a), y = v * H0 / R0
    const flute = ridged(x * 1.7 + seed, z * 1.7 + y * 0.09, 4), block = ridged(x * 3.6 - seed, z * 3.6 + Math.floor(y * 1.7 + fbm(x * 2, z * 2 + seed, 2) * 2) * 0.73, 3)
    // shelves: the stone steps in and out from bed to bed
    const s = y * 0.85 + seed + 0.5 * fbm(x * 1.4, z * 1.4 + seed, 2), shelf = fbm(Math.floor(s) * 7.31, seed, 2) * (1 - 0.35 * (s - Math.floor(s)))
    const waist = 1 + 0.34 * fbm(y * 0.36 + seed, x * 0.5 + seed, 3) + 0.3 * (1 - v) ** 3
    return R0 * waist * (0.66 + 0.3 * flute + 0.22 * block + 0.34 * shelf + 0.09 * fbm(x * 6 + y * 0.6, z * 6 - y * 2.2, 3))
  }
  const top = (a: number) => H0 + R0 * (0.55 * fbm(Math.cos(a) * 2.2 + seed, Math.sin(a) * 2.2, 4))
  for (let j = 0; j <= Y; j++) for (let i = 0; i <= A; i++) {
    const a = i / A * Math.PI * 2, v = j / Y
    // the last rows close the top
    const k = Math.min(1, v / 0.9), c = Math.max(0, v - 0.9) / 0.1, r = radius(a, k) * (1 - c * 0.96) * (1 - 0.16 * k ** 8)
    const y = k * top(a) + c * (H0 + R0 * 0.5 - top(a)) + c * R0 * 0.25 * fbm(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4 + seed, 3)
    const root = Math.max(0, 1 - k / 0.14) * H0 * 3 // the foot runs on far below the picture
    P.push(Math.cos(a) * r, y - H0 - root, Math.sin(a) * r); U.push(i / A, v)
    if (i < A && j < Y) { const o = j * (A + 1) + i; I.push(o, o + A + 1, o + 1, o + 1, o + A + 1, o + A + 2) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

/** Dry-brush stone: upright strokes, dark clefts, growth on every ledge. */
const stone = (l: Land) => l.mat({
  noAir: true,
  frag: `vec2 q=vec2(vW.x+vW.z*.7,vW.y);
float stroke=fb(vec2(q.x*.95+fb(q*.12)*3.,q.y*.085)), broad=fb(q*vec2(.13,.05)+7.), bed=fb(vec2(q.x*.07,q.y*.62));
float a=smoothstep(.22,.78,stroke*.55+broad*.45);
c=vec3(mix(.008,.2,a))*(.6+.75*smoothstep(.3,.65,bed));
c*=1.-.6*smoothstep(.86,.99,1.-abs(vn(vec2(q.x*.42+fb(q*.2)*2.,q.y*.035))*2.-1.));
n=bend(n,vec2(q.x*.9,q.y*.25),1.3);
float green=smoothstep(.3,.62,n.y+(fb(q*.7)-.5)*1.1); c=mix(c,vec3(.006,.008,.009)+.028*step(.62,fb(q*2.6)),green);
c=lit(c,n,vW,0.,.12); c=air(c,vW);
// lower down the fog grows thick, until only its own colour is left
c=mix(c,skyBase(normalize(vW-cameraPosition)),smoothstep(23.,-4.,vW.y+(fb(vec2(q.x*.05+uT*.02,q.y*.09))-.5)*14.));`,
})

/** The old pine: a crooked trunk that leans out over the drop, its needles in flat clouds. */
function pine(l: Land, at: V3, size: number) {
  const V = (x: number, y: number, z = 0) => new Vector3(x, y, z)
  const limb = (p: Vector3[], a: number, b: number): Limb => ({ p, r: p.map((_, i) => a + (b - a) * i / (p.length - 1)) })
  const limbs = [
    limb([V(0.5, -0.6), V(0, 0.9), V(-0.55, 2.2, 0.2), V(-0.5, 3.5, 0.1), V(-1.15, 4.6, -0.1), V(-2.5, 5.2), V(-3.6, 6.1, 0.2), V(-4.4, 7.1), V(-4.5, 8)], 0.62, 0.13),
    limb([V(-0.5, 3.4, 0.1), V(0.6, 4.6, -0.2), V(1.1, 5.7), V(2.2, 6.2, 0.2), V(3.3, 6.3)], 0.27, 0.05),
    limb([V(-1.15, 4.6, -0.1), V(-2.6, 4.3, 0.5), V(-4.2, 4.5, 0.7), V(-5.8, 4, 0.6), V(-7.2, 4.1, 0.4)], 0.24, 0.04),
    limb([V(-3.6, 6.1, 0.2), V(-3, 7.2, -0.3), V(-1.8, 7.7, -0.3), V(-0.6, 8)], 0.16, 0.035),
    limb([V(-4.4, 7.1), V(-5.6, 7.4, 0.3), V(-6.6, 7.2, 0.3)], 0.12, 0.03),
    limb([V(1.1, 5.7), V(0.9, 6.9, 0.3), V(1.6, 7.7, 0.3)], 0.1, 0.03),
  ]
  const r = rand(17), tips: Grown['tips'] = []
  for (const [x, y, z, w, n] of [[-4.5, 8.5, 0, 2.5, 110], [-6.9, 7.45, 0.3, 1.5, 55], [-7.6, 4.45, 0.4, 2, 85], [-5.3, 4.5, 0.7, 1.4, 45], [-0.4, 8.35, -0.3, 1.8, 65], [3.5, 6.65, 0, 2, 80], [1.8, 8.1, 0.3, 1.5, 55], [-2.4, 8.1, -0.3, 1.1, 30]]) {
    for (let i = 0; i < n; i++) { const a = r() * 6.283, d = Math.sqrt(r()), h = r(); tips.push({ at: V(x + Math.cos(a) * d * w, y - 0.25 + h * h * 0.75 * (1 - d * d * 0.7), z + Math.sin(a) * d * w * 0.55), dir: V(0, 1) }) }
  }
  l.many(wood({ limbs, tips }), bark(l, '#4a4a4c', '#09090a', 1.5), [place(at, 0, size)], { cast: true })
  crown(l, tips, at, 0, size, { map: spray('needle'), a: '#515456', b: '#0c0e10', each: 4, big: 0.82, spread: 0.26, thru: 0.55 })
}

/** Billows of fog that wander through between the pillars, rising and sinking like breath. Each fades in and out far outside the picture. */
function billows(l: Land) {
  // x to start at, height, depth, width, tall, strength, speed, the length of its way
  const list: number[][] = [], r = rand(53)
  for (const [z, y, w, h, a, v, n] of [[-68, 17, 52, 17, 0.8, 1.5, 3], [-128, 20, 82, 26, 0.92, 2.3, 4], [-215, 25, 115, 32, 0.9, 3.1, 4], [-345, 30, 170, 40, 0.85, 4.0, 4], [-560, 44, 300, 56, 0.8, 5.5, 3]]) {
    const span = -z * 1.55 + w * 1.6
    for (let i = 0; i < n; i++) list.push([(i + r() * 0.6) / n * span, y + (r() - 0.5) * 8, z + (r() - 0.5) * 14, w * (0.7 + r() * 0.6), h * (0.75 + r() * 0.5), a, v * (0.85 + r() * 0.3), span])
  }
  const m = l.mat({
    side: DoubleSide, blend: true, noAir: true, shape: 'vec2 way=m[2].xy; vH=m[2].z; m[2]=vec4(0.,0.,1.,0.);',
    place: '{ float X=mod(m[3].x+uT*way.x,way.y); w.x+=X-way.y*.5-m[3].x; w.y+=sin(uT*.11+sd*30.)*2.6; vH*=smoothstep(0.,way.y*.08,X)*smoothstep(way.y,way.y*.92,X); }',
    frag: `vec2 q=vU-.5; float t=uT*.035;
vec2 k=vec2(fb(vU*vec2(3.,2.)+vK*30.+vec2(t,-t*.6)),fb(vU*vec2(3.,2.)+vK*11.-vec2(t*.7,0.)));
float f=fb(vU*vec2(4.5,2.6)+k*1.7+vK*7.);
float round=1.-length(q*vec2(2.,2.25)+(k-.5)*.9);
al=clamp(smoothstep(0.,.62,round+(f-.5)*.85)*vH,0.,1.)*smoothstep(.5,.28,abs(q.x))*smoothstep(.5,.26,abs(q.y));
vec3 d=normalize(vW-cameraPosition); c=skyBase(normalize(vec3(d.x,max(d.y,0.)+.02,d.z)))*(.94+.34*smoothstep(-.25,.35,q.y+(f-.5)*.5));`,
  })
  // an instance's third column is not needed for a flat card: it carries speed, length of way and strength
  l.many(new PlaneGeometry(1, 1), m, list.map(([x, y, z, w, h, a, v, span]) => { const k = new Matrix4().makeScale(w, h, 1).setPosition(x, y, z); k.elements[8] = v; k.elements[9] = span; k.elements[10] = a; return k }), { order: 5 })
}

/** A skein of cranes that crosses the sky before the sun once a round, seen from the side. */
function skein(l: Land) {
  const P: number[] = [], U: number[] = []
  // uv.x: how far out on a wing, uv.y: which wing
  const tri = (pts: [number, number, number, number, number][]) => { for (const [x, y, z, u, v] of pts) { P.push(x, y, z); U.push(u, v) } }
  const bar = (a: [number, number], b: [number, number], wa: number, wb: number) => { tri([[a[0], a[1] + wa, 0, 0, 0], [a[0], a[1] - wa, 0, 0, 0], [b[0], b[1] + wb, 0, 0, 0]]); tri([[b[0], b[1] + wb, 0, 0, 0], [a[0], a[1] - wa, 0, 0, 0], [b[0], b[1] - wb, 0, 0, 0]]) }
  bar([-0.55, 0], [0.05, 0.02], 0.07, 0.19); bar([0.05, 0.02], [0.6, 0], 0.19, 0.04) // body
  bar([-1.25, 0.13], [-0.5, 0], 0.035, 0.075); bar([-1.55, 0.11], [-1.25, 0.13], 0.008, 0.07) // neck, head, beak
  bar([0.55, -0.03], [1.5, -0.1], 0.03, 0.018) // legs
  for (const side of [0, 1]) {
    const z = side ? -0.1 : 0.1
    tri([[-0.4, 0, z, 0, side], [0.35, 0, z, 0, side], [-0.18, 0, z, 0.62, side]]); tri([[-0.18, 0, z, 0.62, side], [0.35, 0, z, 0, side], [0.32, 0, z, 0.62, side]])
    tri([[-0.18, 0, z, 0.62, side], [0.32, 0, z, 0.62, side], [0.3, 0, z, 1.35, side]])
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    shape: 'float go=smoothstep(-.55,.1,sin(uT*.37+sd*21.)), f=uT*(3.6+sd*.5)+sd*40.-uv.y*.25; float a=mix(.2,sin(f)*.95+.12,go); p.y+=uv.x*sin(a+(uv.x>.7?sin(f-1.1)*.4*go:0.))*(uv.y>.5?.85:1.); p.x+=uv.x*uv.x*.16;',
    place: '{ float t=mod(uT,46.); w.x+=118.-t*5.6; w.y+=t*.09+sin(uT*.5+sd*9.)*.5; }',
    frag: 'c=vec3(.011,.012,.014);',
  })
  l.many(g, m, [[0, 0, 0], [5.2, 1.7, -3], [5.8, -1.6, 2], [10.4, 3.2, -6], [11.6, -3, 4], [16.8, 4.9, -8], [17.6, -4.6, 6], [23, 6, -11], [24.5, -5.8, 9]].map(([x, y, z], i) => place([x, 59 + y, -118 + z], 0, 1.5 - (i % 3) * 0.1)))
}

const scene: Build = {
  look: {
    sun: [-0.12, 0.2, -1], sunCol: '#fff6e8', sunPow: 2.1, disc: 0.058, glow: '#d8d2c8', glowPow: 0.42,
    top: '#343a43', mid: '#676b72', hor: '#8f9093', sky: '#8a9098', ground: '#3c3e40', amb: 0.62,
    haze: [0.0085, 0.05, 0, 0.95], clouds: 0.5, cloudCol: '#a8a8a8', cloudDark: '#4a5058', cloudScale: 0.7,
    exposure: 0.82, dark: '#232b36', light: '#f4ecdf', tint: 0.5, sat: 0.14, contrast: 1.5, bloom: 0.3, rays: 0, vignette: 0.5,
  },
  shot: { from: [0, 42, 0], to: [0, 45, -100], fov: 42, sway: [0.5, 0.2, 0.2] },
  make(l) {
    // long washes of thin cloud drifting across the sun, like wet ink
    l.sky(/* glsl */`{ vec2 g=vec2(atan(d.x,-d.z)*3.2-uT*.035,(d.y-.15)*24.);
  float f=fb(g*vec2(.9,.55)+vec2(fb(g*.7+uT*.012)*2.2,0.)); float a=smoothstep(.48,.78,f)*smoothstep(.02,.1,d.y)*smoothstep(.42,.2,d.y);
  c=mix(c,mix(uTop,uHor,.45),a*.55); }`)
    const rock = stone(l), shapes = [pillar(1.3), pillar(4.6), pillar(9.1), pillar(12.7)]
    // x, z, height of the top, width, turn
    const stand: [number, number, number, number, number][][] = [
      [[-66, -150, 62, 0.95, 0], [19, -235, 71, 1.15, 2], [-215, -520, 96, 2.1, 4], [310, -640, 120, 2.6, 1]],
      [[-84, -175, 46, 0.75, 1], [62, -205, 48, 0.8, 3], [-40, -390, 74, 1.3, 5], [150, -430, 88, 1.5, 0]],
      [[-52, -160, 39, 0.5, 2], [2, -255, 52, 0.6, 4], [-130, -330, 72, 1.1, 1], [95, -330, 60, 0.9, 5]],
      [[-27, -520, 84, 1.3, 0], [70, -600, 74, 1.2, 2], [-330, -700, 110, 2.6, 3], [160, -260, 50, 0.55, 4]],
    ]
    const tufts: Grown['tips'] = [], r = rand(31)
    stand.forEach((list, i) => {
      l.many(shapes[i], rock, list.map(([x, z, top, w, turn]) => place([x, top, z], turn, w)))
      // little pines sitting on the summits
      for (const [x, z, top, w] of list) if (z > -450) for (let k = 0; k < 22; k++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * R0 * w * 0.62, cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d, tall = (1.2 + r() * 2.6) * w
        for (let j = 0; j < 9; j++) { const v = j / 9; tufts.push({ at: new Vector3(cx + (r() - 0.5) * tall * (1 - v), top + R0 * w * 0.3 + v * tall, cz + (r() - 0.5) * tall * (1 - v)), dir: new Vector3(0, 1, 0) }) }
      }
    })
    crown(l, tufts, [0, 0, 0], 0, 1, { map: spray('needle', 8), a: '#3a3d40', b: '#0a0b0d', each: 1.4, big: 2.6, spread: 0.8, thru: 0.4, cast: false })

    // far ranges, only a pale wash through the haze
    const far = l.mat({ frag: 'c=vec3(.01)+.05*fb(vec2(vW.x*.06,vW.y*.012)); c=lit(c,n,vW,0.,.2);' })
    range(l, far, { x: [-1800, 1800], z: -1600, deep: 420, tall: 270, seed: 5.3, y: -10, n: [240, 40] })
    range(l, far, { x: [-1100, 1100], z: -950, deep: 260, tall: 135, seed: 2.6, y: -8, n: [260, 56], open: x => 0.5 + 0.5 * smooth(60, 420, Math.abs(x - 40)) })
    // shrubs clinging to the stone
    const cling: Grown['tips'] = [], nearCliff = pillar(21)
    // every shrub starts at a real point of the stone's face, so none of them hangs in the air
    for (const [g, x, y, z, w, turn, deep] of [[shapes[0], -66, 62, -150, 0.95, 0, 40], [shapes[1], -84, 46, -175, 0.75, 1, 22], [shapes[0], 19, 71, -235, 1.15, 2, 40], [nearCliff, 30, 33, -52, 1.15, 0.8, 20], [shapes[1], 62, 48, -205, 0.8, 3, 24]] as [BufferGeometry, number, number, number, number, number, number][]) {
      const m = place([x, y, z], turn, w), pos = g.attributes.position, v = new Vector3(), front: Vector3[] = []
      for (let i = 0; i < pos.count; i += 7) { v.fromBufferAttribute(pos, i); if (v.y > -deep / w || v.y < -(deep + 14) / w) continue; v.applyMatrix4(m); if (v.z > z + 2 && v.y > 27) front.push(v.clone()) }
      for (let c = 0; c < 8 && front.length; c++) { const at = front[Math.floor(r() * front.length)]; for (let j = 0; j < l.n(20); j++) cling.push({ at: new Vector3(at.x + (r() - 0.5) * 2.4 * w, at.y + (r() - 0.6) * 1.6, at.z + (r() - 0.3) * w), dir: new Vector3(0, 1, 0) }) }
    }
    crown(l, cling, [0, 0, 0], 0, 1, { map: spray('needle', 12), a: '#34373a', b: '#090a0c', each: 1, big: 1.15, spread: 0.3, thru: 0.3, cast: false })

    // the near cliff at the right and a low shoulder of rock at the left
    l.many(nearCliff, rock, [place([30, 33, -52], 0.8, 1.15)], { cast: true })
    l.many(pillar(33), rock, [place([-35, 28, -55], 2.2, 0.85)], { cast: true })
    pine(l, [24, 33.6, -47], 1.55)
    const low: Grown['tips'] = []
    for (const [x, y, z, w] of [[30, 34, -48, 9], [-33, 29, -52, 6]]) for (let i = 0; i < l.n(220); i++) { const a = r() * 6.283, d = Math.sqrt(r()) * w; low.push({ at: new Vector3(x + Math.cos(a) * d, y + r() * r() * 2.4 - 0.6, z + Math.sin(a) * d * 0.7), dir: new Vector3(0, 1, 0) }) }
    crown(l, low, [0, 0, 0], 0, 1, { map: spray('needle', 5), a: '#3c4043', b: '#08090a', each: 1.3, big: 1.05, spread: 0.5, thru: 0.4 })

    // the sea of fog, far banks first
    mist(l, [
      { at: [0, 30, -720], w: 1600, h: 56, a: 0.95 }, { at: [-120, 16, -470], w: 800, h: 40, a: 0.95 }, 
      { at: [-30, 17, -300], w: 500, h: 26, a: 0.95 },  
      { at: [10, 9, -180], w: 280, h: 20, a: 1 },  
      { at: [-5, 4, -82], w: 150, h: 16, a: 0.9 }, { at: [-30, 9, -46], w: 80, h: 11, a: 0.55 }, 
    ])

    billows(l)
    skein(l)

    // a few cranes far out, circling slowly
    const wing = new PlaneGeometry(2, 0.34, 12, 1), p = wing.attributes.position
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), a = Math.abs(x); p.setXYZ(i, x, p.getY(i) * (1 - a * 0.85) + a * 0.12 - (a < 0.09 ? 0.05 : 0), 0) }
    const bird = l.mat({
      side: DoubleSide, place: 'w.y+=sin(uT*3.1+sd*40.)*abs(position.x)*.55*length(m[0].xyz); w.x+=sin(uT*.05+sd)*14.; w.y+=sin(uT*.23+sd*9.)*1.2;',
      frag: 'c=vec3(.012,.013,.015);',
    })
    l.many(wing, bird, [[-34, 62, -170, 2.1], [-27, 65, -185, 1.8], [-22, 60, -178, 1.6], [-44, 57, -196, 1.5], [-14, 67, -210, 1.4]].map(([x, y, z, s]) => place([x, y, z], 0.25, s)))

    l.shadow([10, 30, -52], 34, 1024)
    flakes(l, 60, { kind: 'mote', a: '#f2f0ea', box: [30, 14, 24], at: [0, 42, -26], size: 0.035, fall: -0.04, drift: 0.2 })
  },
}
export default scene
