// Lavender rows in the evening, running to an old stone farmhouse with cypresses, blue ranges behind.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, SphereGeometry, Vector3 } from 'three'
import { box, fbm, field, noise, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grass, grow, mist, place, spray, wood } from '../../app/src/lib/land/plants'

const HX = 10.5, HZ = -56, SLANT = 0.17, GAP = 1.75
const h = (x: number, z: number) => fbm(x * 0.022 + 5, z * 0.022, 3) * 1.5 * smooth(-6, -35, z) * (1 - smooth(20, 8, Math.hypot(x - HX, z - HZ))) + 0.9 * smooth(22, 8, Math.hypot(x - HX, z - HZ))
/** Where a point lies across the rows. */
const across = (x: number, z: number) => x + z * SLANT

/** A round lavender bush: a dome of thin stems, each ending in a flower spike. */
function bush(stems: number, wide: number, seed: number): BufferGeometry {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], r = rand(seed)
  for (let i = 0; i < stems; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()), lean = d * 0.95, len = 0.68 + r() * 0.34 - d * 0.1
    const root = new Vector3(Math.cos(a) * d * 0.3, 0, Math.sin(a) * d * 0.3)
    const dir = new Vector3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize()
    const side = new Vector3(-Math.sin(a + r() * 2 - 1), 0, Math.cos(a + r() * 2 - 1)).multiplyScalar(wide)
    const n = dir.clone().add(new Vector3(0, 0.6, 0)).normalize(), k = P.length / 3
    for (const [t, w] of [[0, 0.25], [0.6, 0.22], [0.76, 1], [1, 0.25]]) {
      const q = root.clone().addScaledVector(dir, len * t)
      for (const s of [-1, 1]) { P.push(q.x + side.x * w * s, q.y, q.z + side.z * w * s); N.push(n.x, n.y, n.z); U.push(s < 0 ? 0 : 1, t) }
    }
    for (let j = 0; j < 3; j++) { const o = k + j * 2; I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); return g
}

/** A tall narrow cypress with a ragged outline. */
function cypress(seed: number): BufferGeometry {
  const g = new SphereGeometry(1, 28, 44), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), v = (y + 1) / 2, a = Math.atan2(z, x)
    const wide = Math.pow(Math.sin(Math.PI * Math.pow(Math.min(0.999, v * 0.94 + 0.04), 0.62)), 0.85)
    const k = 1 + 0.3 * noise(a * 3 + seed, v * 14) + 0.16 * noise(a * 7, v * 40 + seed), r = Math.hypot(x, z) || 1e-5
    p.setXYZ(i, x / r * wide * k * 0.1, v + 0.03 * noise(a * 5, v * 20), z / r * wide * k * 0.1)
  }
  g.computeVertexNormals(); return g
}

function house(l: Land) {
  const H: Part[] = [], glow: Part[] = []
  const add = (g: Part['g'], c: string, at: V3, turn: V3 = [0, 0, 0]) => H.push({ g, c, at, turn })
  /** Walls, gables, a tiled roof with overhang and ridge. The ridge runs along x. */
  const wing = (cx: number, w: number, d: number, tall: number, rise: number) => {
    add(box(w, tall + 1.2, d), '#b9a283', [cx, tall / 2 - 0.6, 0])
    for (let i = 0; i < 14; i++) { const v = (i + 0.5) / 14; add(box(w - 0.02, rise / 14 + 0.01, d * (1 - v)), '#b29b7d', [cx, tall + rise * v, 0]) }
    const run = d / 2 + 0.55, slope = Math.atan2(rise, d / 2), rows = 11, len = run / Math.cos(slope)
    for (const s of [1, -1]) for (let i = 0; i < rows; i++) {
      const v = (i + 0.5) / rows, z = s * run * (1 - v), y = tall + rise - run * (1 - v) * Math.tan(slope) + 0.14
      add(box(w + 0.5, 0.16, len / rows + 0.08), i % 2 ? '#a34f30' : '#8f4229', [cx, y + (i % 2) * 0.015, z], [s * (slope - 0.03), 0, 0])
    }
    add(rod(0.14, 0.14, w + 0.56, 8), '#7a3622', [cx, tall + rise + 0.2, 0], [0, 0, Math.PI / 2])
  }
  wing(0, 9.6, 6.4, 5.6, 2.1); wing(7.3, 5, 5.2, 3.1, 1.5)
  add(box(0.8, 1.7, 0.7), '#a48e74', [-2.9, 7.6, -0.9]); add(box(0.95, 0.16, 0.85), '#7a3622', [-2.9, 8.5, -0.9])
  const win = (x: number, y: number, z: number, lit: boolean, big = 1) => {
    add(box(0.95 * big, 1.25 * big, 0.08), '#d8c8ac', [x, y, z]); (lit ? glow : H).push({ g: box(0.72 * big, 1.02 * big, 0.05), c: lit ? '#ffffff' : '#242534', at: [x, y, z + 0.05] })
    add(box(0.05, 1.02 * big, 0.04), '#54433a', [x, y, z + 0.09]); add(box(0.72 * big, 0.05, 0.04), '#54433a', [x, y, z + 0.09])
    for (const s of [-1, 1]) add(box(0.4 * big, 1.22 * big, 0.07), '#4f6c96', [x + s * 0.7 * big, y, z + 0.02])
    add(box(1.15 * big, 0.12, 0.22), '#cdbb9c', [x, y - 0.68 * big, z + 0.05])
  }
  for (const [x, lit] of [[-3.1, false], [0, true], [3.1, false]] as const) win(x, 4.1, 3.2, lit)
  win(-3.1, 1.45, 3.2, true); win(3.1, 1.45, 3.2, false); win(7.3, 1.5, 2.6, true, 0.9)
  // door at ground level, stone frame, a step
  add(box(1.45, 2.35, 0.1), '#cdbb9c', [0, 1.17, 3.2]); add(box(1.1, 2.1, 0.08), '#6a3f2c', [0, 1.05, 3.26]); add(box(0.04, 2.1, 0.02), '#3c2418', [0, 1.05, 3.31]); add(box(1.7, 0.18, 0.7), '#998a76', [0, 0.05, 3.55])
  const M = new Matrix4().makeTranslation(HX, h(HX, HZ) - 0.05, HZ).multiply(new Matrix4().makeRotationY(-0.3))
  const stone = l.mat({
    colors: true, side: DoubleSide,
    frag: `vec2 q=vec2((vW.x+vW.z*.6)*2.1,vW.y*3.4); q.x+=h21(vec2(floor(q.y),3.)); vec2 f=abs(fract(q)-.5); float wall=step(.55,vC.g)*step(.3,vC.b);
float mortar=smoothstep(.4,.48,max(f.x,f.y)); c=vC*(.82+.28*fb(q*1.7)); c*=1.+wall*((h21(floor(q))-.5)*.35-mortar*.22);
c*=1.25*mix(.6,1.,smoothstep(.0,1.3,vW.y-${(h(HX, HZ)).toFixed(2)})); c=lit(c,bend(n,q*.9,.5*wall),vW,0.,.5);`,
  })
  l.add(solid(H).applyMatrix4(M), stone, undefined, { cast: true })
  l.add(solid(glow).applyMatrix4(M), l.mat({ frag: 'c=vec3(3.,1.55,.5)*(.9+.1*sin(uT*2.+vW.x*5.));' }))
}

const scene: Build = {
  look: {
    sun: [0.46, 0.19, -1], sunCol: '#ffb86e', sunPow: 3.3, disc: 0.04, glow: '#ff8c5e', glowPow: 0.75,
    top: '#283a78', mid: '#7a6cae', hor: '#f7ac82', sky: '#8e93cc', ground: '#4c3a48', amb: 0.66,
    haze: [0.0012, 0.02, 0, 0.9], clouds: 0.55, cloudCol: '#ffbe96', cloudDark: '#5c5492', cloudScale: 0.9,
    exposure: 0.95, dark: '#232458', light: '#ffd4a2', tint: 0.32, sat: 1.06, contrast: 1.3, bloom: 0.32, rays: 0.3, vignette: 0.45,
  },
  shot: { from: [0, 3.9, 4], to: [1.6, 3.4, -30], fov: 38, sway: [0.3, 0.07, 0.15] },
  make(l: Land) {
    l.sky()
    const far = rock(l, { rock: '#5f5a86', dark: '#272650', grow: '#2f3a4c', growAt: 0.62, scale: 0.03, bump: 1.8, rim: 0.3 })
    for (const [z, D, H, seed, w, lift] of [[-300, 80, 26, 3.7, 420, 0], [-650, 160, 82, 9.2, 850, 0], [-1250, 320, 195, 2.6, 1700, 0]] as const) {
      l.add(field(-w, w, z - D, z + D, l.q ? 300 : 160, 52, (x, y) => {
        const d = Math.min(1, Math.abs(y - z - D * 0.35 * fbm(x / D, seed, 3)) / D * (1.35 - 0.7 * ridged(x / (D * 0.6) + seed, y / (D * 1.5), 3)))
        const crest = 0.35 + 0.8 * ridged(x / (D * 2) + seed, seed * 0.4, 4) + 0.14 * fbm(x / (D * 0.35), seed, 3)
        const gully = ridged(x / (D * 0.22) + seed, y / (D * 0.55), 5) - 0.45
        return -4 + lift + H * Math.pow(1 - d, 1.15) * (crest + 0.28 * gully)
      }), far)
    }
    // soil with the far rows painted on
    const soil = l.mat({
      frag: `float ac=(vW.x+vW.z*${SLANT})/${GAP}; float d=abs(fract(ac)-.5)*2.; float a=fb(vW.xz*1.3),b=vn(vW.xz*7.);
vec3 earth=mix(vec3(.11,.055,.038),vec3(.25,.14,.085),a)*(.75+.5*b);
float fade=smoothstep(26.,60.,length(vW.xz-cameraPosition.xz)); float row=smoothstep(.34,.56,d+(vn(vW.xz*3.)-.5)*.25);
vec3 bloom=mix(vec3(.085,.04,.2),vec3(.27,.14,.5),vn(vW.xz*vec2(5.,2.2)));
float field=step(-58.,vW.z)+step(20.,abs(vW.x-10.))*step(vW.z,-58.);
c=mix(earth,bloom,(1.-row)*fade*min(field,1.));
if(field<.5) c=mix(vec3(.19,.13,.05),vec3(.3,.22,.075),fb(vW.xz*.2));
float far2=smoothstep(95.,130.,-vW.z); c=mix(c,mix(vec3(.05,.07,.04),vec3(.22,.15,.07),step(.5,fract(fb(vW.xz*.018)*4.))),far2);
c=lit(c,mix(bend(n,vW.xz*3.,1.),vec3(0.,1.,0.),.3),vW,.2,0.);`,
    })
    l.add(field(-260, 260, -320, 8, 260, 220, (x, z) => h(x, z), 1.9), soil)

    // the bushes, row by row: rich close by, lighter further off
    const flower = l.mat({
      side: DoubleSide, shape: 'vH=gust(m[3].xz);',
      place: 'float bb=uv.y*uv.y; w.x+=bb*(.05+vH*.16)*uWind+sin(uT*1.8+sd*40.+w.x*3.)*bb*.02; w.z+=bb*(.02+vH*.07)*uWind; vN=normalize(mix(vN,vec3(0.,1.,0.),.45));',
      frag: 'float hd=smoothstep(.6,.72,vU.y); vec3 st=mix(vec3(.022,.042,.022),vec3(.1,.17,.085),vU.y); vec3 fw=mix(vec3(.11,.045,.3),vec3(.42,.21,.68),clamp(vK*.6+vn(vW.xz*11.+vW.y*9.)*.8-.2,0.,1.)); c=mix(st,fw,hd); c=lit(c,n,vW,.55*hd+.2,0.); c*=mix(.4,1.,smoothstep(.0,.6,vU.y)); c+=uSunC*fw*pow(vU.y,3.)*vH*.08;',
    })
    const near: Matrix4[] = [], mid: Matrix4[] = [], off: Matrix4[] = [], r = rand(2)
    for (let k = -38; k <= 30; k++) for (let z = 1; z > -52; z -= 0.56) {
      const x = k * GAP - z * SLANT + (r() - 0.5) * 0.14, d = Math.hypot(x, z - 4)
      if (Math.abs(x - (4 - z) * 0.05) > (4 - z) * 0.66 + 3) continue
      if (Math.hypot(x - HX, z - HZ) < 14) continue
      const s = 0.85 + r() * 0.3, M = place([x, h(x, z) - 0.05, z], r() * 6.283, [s * 0.95, s * (0.9 + r() * 0.2), s * 0.95])
      if (d < 13) near.push(M); else if (d < 27) mid.push(M); else off.push(M)
    }
    l.many(bush(l.q ? 260 : 150, 0.014, 1), flower, near, { cast: true })
    l.many(bush(l.q ? 90 : 60, 0.026, 2), flower, mid)
    l.many(bush(l.q ? 26 : 18, 0.055, 3), flower, off)

    house(l)
    const green = l.mat({ frag: 'float a=fb(vec2(atan(n.x,n.z)*5.,vW.y*3.)),b=vn(vec2((vW.x+vW.z)*7.,vW.y*11.)); c=mix(vec3(.008,.022,.018),vec3(.05,.1,.045),smoothstep(.3,.75,a*.6+b*.4)); c=lit(c,bend(n,vec2(vW.x+vW.z,vW.y)*3.,1.6),vW,.15,1.6);', shape: 'p.x+=sin(uT*.9+sd*30.)*p.y*p.y*.012*uWind;' })
    const cyp = (x: number, z: number, tall: number, turn: number) => place([x, h(x, z) - 0.15, z], turn, [tall * 0.95, tall, tall * 0.95])
    l.many(cypress(3), green, [cyp(2.4, -56, 12.5, 0), cyp(0.6, -58.5, 9.5, 2), cyp(3.8, -54.5, 7.5, 4), cyp(21.5, -62, 11, 1), cyp(23.4, -60, 8.5, 3), cyp(-34, -92, 11, 5), cyp(-31, -94, 9, 1.5), cyp(-27, -93, 10, 2.5), cyp(40, -100, 12, 0.7)], { cast: true })

    const leaf = spray('leaf', 11), trunk = bark(l, '#6a5848', '#241a14', 0.8)
    for (const [x, z, s, seed] of [[18, -52, 4.4, 5], [-19, -70, 5, 9], [28, -76, 6, 13], [-44, -110, 7, 17]] as const) {
      const t = grow({ seed, tall: s * 0.42, thick: s * 0.07, levels: 3, bends: 0.6, rise: 0.02, wide: 1.2, kids: 4 }), at: V3 = [x, h(x, z) - 0.2, z]
      l.many(wood(t, 0.015), trunk, [place(at)], { cast: true })
      crown(l, t.tips, at, 0, 1, { map: leaf, a: '#8c9a6a', b: '#1e2a22', each: 4, big: s * 0.13, spread: s * 0.11, thru: 0.6, seed })
    }
    mist(l, [{ at: [-40, 2, -130], w: 200, h: 9, a: 0.6 }, { at: [70, 3, -180], w: 260, h: 14, a: 0.7 }, { at: [0, 8, -380], w: 700, h: 40, a: 0.75 }, { at: [100, 34, -900], w: 1900, h: 100, a: 0.6 }])

    // dry grass between the rows close by
    grass(l, 9000, { root: '#3a2a12', tip: '#c89a54', tall: 0.17, wide: 0.009 }, { near: 3, far: 22, h, power: 1.2, ok: (x, z) => Math.abs(((across(x, z) / GAP) % 1 + 1) % 1 - 0.5) < 0.16 })
    l.shadow([4, 0, -34], 40)
    flakes(l, 240, { kind: 'mote', a: '#ffd29a', b: '#e8b0ff', box: [20, 5, 26], at: [1, 2.4, -12], size: 0.016, fall: -0.03, drift: 0.22, power: 1.4 })
    flakes(l, 30, { kind: 'petal', a: '#a678e0', b: '#7a50c0', box: [8, 3, 6], at: [1, 2.6, -3], size: 0.022, fall: 0.06, drift: 0.4, blur: 0.4 })
  },
}
export default scene
