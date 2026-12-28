// Autumn: golden hour over a still lake that mirrors burning hills; an old maple leans over the shore beside a small jetty.
import { CanvasTexture, DoubleSide, LinearMipmapLinearFilter, Matrix4, PlaneGeometry, Quaternion, SRGBColorSpace, Vector2, Vector3, type ShaderMaterial, type Texture } from 'three'
import { box, boulder, fbm, field, mix, paint, rand, ridged, rgb, rock, rod, smooth, solid, type Build, type Height, type Land, type Part, type V3 } from '../kit'
import { bark, crown, flakes, grass, grow, mist, place, plumes, spray, wood } from '../plants'

// the near shore: a tongue of land left, a higher bank under the tree on the right
const h: Height = (x, z) => {
  const edge = -7.2 - 7.5 * smooth(1.5, 6, x) + 1.2 * fbm(x * 0.35, 3, 3) - 1.5 * smooth(-4, -9, x)
  const land = mix(-0.7, 0.3 + 0.16 * fbm(x * 0.4, z * 0.4, 4) + 0.5 * smooth(2, 7, x) + 0.16 * smooth(-3, -8, x), smooth(edge - 1.4, edge + 1.2, z))
  // a trodden landing where the jetty comes ashore, level with its planks
  return mix(land, 0.29, Math.exp(-(((x + 2.3) / 0.9) ** 2 + ((z + 5) / 0.7) ** 2)))
}

/** Rock of the far ranges: `veil` is how much of it the blue air (colour `air`) has taken, `snow` the snow line. */
export function airy(l: Land, veil: number, snow: number, air: string) {
  return l.mat({
    noAir: true, decl: 'uniform vec2 uR; uniform vec3 uV;', uniforms: { uR: { value: new Vector2(veil, snow) }, uV: { value: rgb(air) } },
    frag: `float a=fb(vW.xz*.006),b=fb(vec2(vW.x+vW.z,vW.y*1.6)*.03+a*2.); vec3 nn=bend(n,vW.xz*.02,1.6); c=mix(vec3(.022,.026,.05),vec3(.12,.09,.13),smoothstep(.3,.75,a*.5+b*.5));
c=mix(c,vec3(.6,.55,.58),smoothstep(uR.y-25.,uR.y+25.,vW.y+(b-.5)*90.)*smoothstep(.35,.7,n.y+(b-.5)*.5)); c=lit(c,nn,vW,0.,.5)*.8;
vec3 d=normalize(vW-cameraPosition); float s=pow(max(dot(d,uSun),0.),6.); vec3 v=mix(uV,uHor,s*.55); v=mix(v,uHor*.95,smoothstep(60.,-10.,vW.y)*.5);
c=mix(c,v,uR.x);`,
  })
}

/** A mountain range: one long ridge of connected summits with spurs and gullies, `high` metres, centred at depth `z`. */
export function range(l: Land, m: ShaderMaterial, o: { z: number; deep: number; x0: number; x1: number; base?: number; high: number; seed: number }) {
  const f = 1.5 / o.deep, base = o.base ?? -8
  const g = field(o.x0, o.x1, o.z - o.deep, o.z + o.deep, l.q ? 260 : 150, l.q ? 60 : 36, (x, z) => {
    const line = o.z + o.deep * 0.45 * fbm(x * f * 0.7 + o.seed, 1.7, 3), t = Math.max(0, 1 - Math.abs(z - line) / (o.deep * (z < line ? 0.7 : 1)))
    const crest = 0.48 + 0.62 * ridged(x * f * 0.55 + o.seed * 3.1, o.seed, 5) + 0.2 * fbm(x * f * 0.4, o.seed * 7, 3)
    const spur = ridged(x * f * 1.9 + fbm(x * f, z * f, 3) + o.seed, z * f * 0.9, 5)
    return base + o.high * crest * Math.pow(t, 1.15) * (0.62 + 0.75 * spur)
  })
  return l.add(g, m)
}

/** One tree of a far wood, painted once from many small leaf dabs; bright where the evening light catches it. */
function wooded(conifer: boolean, seed: number): Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256
  const x = cv.getContext('2d')!, r = rand(seed)
  for (let i = 0; i < 900; i++) {
    const v = r(), wide = conifer ? (1 - v) * 0.6 + 0.04 : Math.sqrt(Math.max(0, 1 - ((v - 0.52) * 2.05) ** 2))
    const u = (r() * 2 - 1) * wide * (0.85 + 0.3 * r()), px = 128 + u * 108, py = 248 - v * 232
    const g = Math.min(255, 70 + 120 * v + 55 * (r() - 0.5) + (r() < 0.12 ? 70 : 0)) | 0
    x.fillStyle = `rgb(${g},${g},${g})`; x.beginPath(); x.ellipse(px, py, 5 + r() * 6, 3 + r() * 4, r() * 3.14, 0, 7); x.fill()
  }
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; return t
}
/** A hill that wears an autumn wood. */
function hill(l: Land, cx: number, cz: number, rx: number, rz: number, high: number, seed: number, trees: number, size: number) {
  const top: Height = (x, z) => {
    const u = (x - cx) / rx, v = (z - cz) / rz, d = Math.hypot(u, v) * (1 + 0.25 * fbm(u * 2 + seed, v * 2, 3))
    return d >= 1 ? -6 : high * Math.pow(1 - d, 1.05) * (1 + 0.45 * fbm(u * 2.6 + seed * 3, v * 2.6, 4)) - 1
  }
  const soil = l.mat({ frag: 'float a=fb(vW.xz*.09); c=mix(vec3(.035,.014,.012),vec3(.17,.045,.012),a); c=lit(c,bend(n,vW.xz*.12,2.),vW,.3,.2);' })
  l.add(field(cx - rx, cx + rx, cz - rz, cz + rz, 90, 70, top), soil)
  const card = (map: Texture) => l.mat({
    side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: l.keep(map) } },
    shape: 'vH=uv.y;', place: 'w.x+=sin(uT*.7+sd*40.)*uv.y*.12*uWind;',
    frag: `vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.45)/ed+.5,0.,1.); if(al<.02) discard;
float pa=vn(vW.xz*.019+4.)*.65+vn(vW.xz*.07)*.35; float k=clamp(pa+(vK-.5)*.6,0.,1.);
vec3 a=mix(vec3(.13,.008,.018),vec3(.5,.04,.012),smoothstep(.22,.45,k)); a=mix(a,vec3(.85,.2,.008),smoothstep(.45,.62,k)); a=mix(a,vec3(.95,.48,.03),smoothstep(.66,.82,k)); a=mix(a,vec3(.015,.05,.045),step(.82,fract(vK*7.3)));
float g=t.r; c=a*(.12+2.1*g*g)*mix(.35,1.,smoothstep(0.,.6,vH)); c*=uAmb*.8+uSunC*(.19+.36*smoothstep(.45,1.,g)*vH);`,
  })
  const r = rand(seed * 11), at: [Matrix4[], Matrix4[]] = [[], []], k = l.n(trees), f = l.shot.from
  for (let i = 0, tries = 0; i < k && tries < k * 5; tries++) {
    const x = cx + (r() * 2 - 1) * rx, z = cz + (r() * 1.55 - 0.55) * rz, y = top(x, z)
    if (y < 0.3) continue
    const s = size * (0.7 + r() * 0.75), conifer = fbm(x * 0.03, z * 0.03 + seed, 2) + (r() - 0.5) * 0.3 > 0.22 ? 1 : 0, tall = conifer ? s * 2.9 : s * 2.2
    at[conifer].push(place([x, y + tall * 0.42, z], Math.atan2(f[0] - x, f[2] - z), [s * (conifer ? 2.1 : 2.3), tall, 1])); i++
  }
  l.many(new PlaneGeometry(1, 1), card(wooded(false, seed * 3)), at[0]); l.many(new PlaneGeometry(1, 1), card(wooded(true, seed * 5)), at[1])
}

const scene: Build = {
  look: {
    sun: [-0.14, 0.17, -1], sunCol: '#ffa850', sunPow: 3.2, disc: 0.038, glow: '#ff7a2c', glowPow: 0.55,
    top: '#25386e', mid: '#8a5a7e', hor: '#e89a70', sky: '#8a86b0', ground: '#6a3a28', amb: 0.7,
    haze: [0.0008, 0.014, 0, 0.93], clouds: 0.55, cloudCol: '#ffc98c', cloudDark: '#7c5274', cloudScale: 0.9,
    exposure: 0.84, dark: '#2c2a52', light: '#ffd29a', tint: 0.22, sat: 0.94, contrast: 1.5, bloom: 0.2, rays: 0.3, vignette: 0.45,
  },
  shot: { from: [0, 2.5, 2], to: [0, 2.35, -12], fov: 39, sway: [0.25, 0.06, 0.1] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#1c2844', wave: 0.34, scale: 1.1, mirror: 1, glint: 0.18 })

    hill(l, -185, -300, 180, 110, 48, 1.7, 3600, 3.6)
    hill(l, 215, -330, 200, 130, 82, 4.3, 4200, 4)
    hill(l, -60, -640, 300, 120, 34, 8.1, 2800, 5.5)
    // two mountain ranges behind the wooded hills, blue-violet with distance, first snow on the high one
    range(l, airy(l, 0.34, 400, '#6a5688'), { z: -1400, deep: 380, x0: -1700, x1: 1700, base: -15, high: 215, seed: 2.2 })
    range(l, airy(l, 0.55, 250, '#8a6a9c'), { z: -2500, deep: 640, x0: -2800, x1: 2800, base: -20, high: 440, seed: 6.4 })
    mist(l, [{ at: [-120, 7, -250], w: 260, h: 15, a: 0.55 }, { at: [120, 9, -430], w: 520, h: 26, a: 0.7 }, { at: [-60, 30, -900], w: 1500, h: 110, a: 0.75 }])

    const soil = l.mat({ frag: 'float a=fb(vW.xz*1.4),b=vn(vW.xz*9.); c=mix(vec3(.025,.014,.006),vec3(.13,.06,.014),a); c=mix(c,vec3(.34,.09,.008),smoothstep(.62,.8,b)*smoothstep(.35,.65,a)); c*=smoothstep(-.1,.25,vW.y)*.7+.3; c=lit(c,bend(n,vW.xz*3.,1.4),vW,.2,.4);' })
    l.add(field(-20, 22, -20, 3, 170, 130, h, 0.85), soil)

    // the jetty
    const W = '#7a5034', D = '#3e2a22', p: Part[] = [], r = rand(5)
    for (let i = -4; i < 24; i++) p.push({ g: box(1.15 + r() * 0.08, 0.06, 0.24), c: (i + 8) % 4 === 1 ? '#8a5c3a' : W, at: [(r() - 0.5) * 0.04, 0.3 + (r() - 0.5) * 0.015, -i * 0.265], turn: [0, (r() - 0.5) * 0.04, 0] })
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) p.push({ g: rod(0.065, 0.075, i === 3 ? 1.75 : 1.35), c: D, at: [s * 0.6, i === 3 ? -0.05 : -0.25, -i * 2.05 - 0.1] })
    for (const s of [-1, 1]) p.push({ g: box(0.08, 0.1, 7.3), c: D, at: [s * 0.47, 0.22, -2.55] })
    const jetty = l.add(solid(p), paint(l, { wear: 0.65, scale: 4, rim: 0.9 }), [-2.1, 0, -6.2], { cast: true })
    jetty.rotation.y = -0.16; jetty.updateMatrix()

    const stone = rock(l, { rock: '#70605c', dark: '#241c24', grow: '#6a4a18', growAt: 0.75, scale: 5, bump: 1.3, rim: 1.1 })
    const stones: [number, number, number, number][] = [[-5.6, -7.6, 0.55, 1], [-6.4, -7.2, 0.3, 2], [0.3, -7.4, 0.22, 3], [1.1, -8.3, 0.4, 4], [1.8, -8.7, 0.2, 5], [6.4, -8.5, 0.45, 6], [-4.4, -5.2, 0.24, 7], [3.2, -11.5, 0.5, 8]]
    l.many(boulder(3), stone, stones.map(([x, z, s, a]) => place([x, Math.max(h(x, z), 0) + s * 0.15, z], a * 1.7, s)), { cast: true })

    // the old maple
    const tx = 6.1, tz = -10.6, at: V3 = [tx, h(tx, tz) - 0.1, tz]
    const t = grow({ seed: 33, tall: 2.5, thick: 0.34, levels: 5, bends: 0.6, rise: 0.035, wide: 1.2, lean: [-0.3, 1, 0.08], kids: 5 })
    l.many(wood(t, 0.007), bark(l, '#5c3a2a', '#150c10', 2), [place(at, 0.4, 1.08)], { cast: true })
    crown(l, t.tips, at, 0.4, 1.08, { map: spray('maple'), a: '#ffa81e', b: '#d42f0c', each: 8, big: 0.27, spread: 0.42, thru: 1.05 })
    // a second, darker red one behind it, and a low bush on the far left
    const t2 = grow({ seed: 8, tall: 1.5, thick: 0.16, levels: 4, bends: 0.5, wide: 1.2, kids: 4 }), at2: V3 = [9.3, h(9.3, -14) - 0.1, -14]
    l.many(wood(t2, 0.008), bark(l, '#3c2420', '#120a10'), [place(at2, 2, 1.2)], { cast: true })
    crown(l, t2.tips, at2, 2, 1.2, { map: spray('maple', 6), a: '#e8420c', b: '#7a0c10', each: 9, big: 0.32, spread: 0.45, seed: 3 })

    const on = (x: number, z: number) => h(x, z) > 0.04
    const onJetty = (x: number, z: number) => Math.abs(x - (-2.1 + (-6.2 - z) * 0.16)) < 0.8 && z < -4.2
    grass(l, 42000, { root: '#1c1006', tip: '#a0601a', dry: '#c89030', tall: 0.2, wide: 0.012 }, { near: 1.6, far: 20, h, ok: (x, z) => on(x, z) && !onJetty(x, z) && fbm(x * 0.6 + 2, z * 0.6, 3) > -0.08, power: 1.2 })
    plumes(l, 110, { stalk: '#6a4418', head: '#f4b860', tall: 0.62, full: 50, slim: 0.06 }, { near: 3.2, far: 14, h, seed: 9, power: 1, ok: (x, z) => on(x, z) && !onJetty(x, z) && (x < -3.2 || x > 2.2) })

    // fallen leaves on the bank and floating on the water
    const leaves = l.mat({ side: DoubleSide, frag: 'vec2 q=vU*2.-1.; float yy=q.y*.5+.5; if(abs(q.x)>.75*sin(3.1416*pow(clamp(yy,0.,1.),.8))*(1.+.35*sin(yy*19.))) discard; c=mix(vec3(.45,.02,.008),vec3(.95,.34,.01),vK); c=lit(c,n,vW,.5,0.);' })
    const lay: Matrix4[] = [], q = rand(12), flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
    for (let i = 0; i < l.n(1100); i++) {
      const x = (q() - 0.45) * 17, z = -2 - q() * q() * 15, y = Math.max(h(x, z), 0.004) + 0.012, s = 0.035 + q() * 0.035
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), q() * 6.28).multiply(flat)
      lay.push(new Matrix4().compose(new Vector3(x, y, z), turn, new Vector3(s, s * 1.3, s)))
    }
    l.many(box(1.6, 1.6, 0).toNonIndexed(), leaves, lay)

    l.shadow([0, 0, -9], 14)
    flakes(l, 240, { kind: 'leaf', a: '#ff9a14', b: '#d8300c', box: [20, 7, 18], at: [1, 2.8, -11], size: 0.065, fall: 0.3, drift: 0.55 })
    flakes(l, 40, { kind: 'leaf', a: '#ffb020', b: '#e0400e', box: [6, 3, 3], at: [1, 2.4, -2.6], size: 0.045, fall: 0.22, drift: 0.4, blur: 0.4 })
    flakes(l, 90, { kind: 'mote', a: '#ffc870', box: [16, 4, 14], at: [-1, 1.6, -9], size: 0.014, fall: -0.04, drift: 0.15, power: 1.6 })
    flakes(l, 6, { kind: 'leaf', a: '#d8440c', b: '#a81e08', box: [1.5, 0.9, 0.4], at: [0.2, 2.3, 0.6], size: 0.05, fall: 0.03, drift: 0.05, blur: 0.8, lens: true })
  },
}
export default scene
