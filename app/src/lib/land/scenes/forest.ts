// Dawn in an old fir and spruce wood: a stream winds through a clearing towards misty mountain ranges; fireflies, ferns, shafts of light.
import { BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, LinearMipmapLinearFilter, Matrix4, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3, type Texture } from 'three'
import { boulder, fbm, field, mix, rand, rock, smooth, type Build, type Height } from '../kit'
import { flakes, grass, mist, place } from '../plants'
import { airy, range } from './ember'
import { frond } from './maple'

const stream = (z: number) => 0.9 + 1.7 * Math.sin(z * 0.16 + 0.4) * smooth(-3, -10, z)
const half = (z: number) => 0.85 + 2.6 * Math.exp(-(((z + 15) / 5.5) ** 2))
const h: Height = (x, z) => {
  const d = Math.abs(x - stream(z)) - half(z) + 0.45 * fbm(x * 0.7, z * 0.7, 3)
  const land = 0.22 + 0.3 * fbm(x * 0.16, z * 0.16, 4) + 0.05 * fbm(x * 1.2, z * 1.2, 2) + 0.05 * Math.min(14, Math.max(0, Math.abs(x) - 4))
  return mix(-0.55, land, smooth(-0.55, 0.7, d))
}

/** A spruce built of many painted boughs that droop from the stem; one unit high. */
function spruce(seed: number, layers: number, per: number, bends = 1): BufferGeometry {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], r = rand(seed)
  const put = (x: number, y: number, z: number, nx: number, nz: number, u: number, v: number) => { P.push(x, y, z); N.push(nx, 0.6, nz); U.push(u, v) }
  for (let j = 0; j < layers; j++) {
    const t = j / layers, R = 0.22 * Math.pow(1 - t, 0.8) + 0.02, y = 0.09 + t * 0.9
    for (let i = 0; i < per; i++) {
      const a = (i + r() * 0.8) / per * 6.283 + j * 2.4, len = R * (0.75 + r() * 0.45), w = len * 0.4, c = Math.cos(a), sn = Math.sin(a), yy = y + (r() - 0.5) * 0.035, k = P.length / 3
      for (let q = 0; q <= bends; q++) {
        const t2 = q / bends, d = len * t2, down = yy + 0.025 - len * t2 * (0.3 + 0.12 * t2)
        for (const side of [-1, 1]) put(c * d - sn * w * side, down - (q ? len * 0.07 : 0), sn * d + c * w * side, c * 0.7, sn * 0.7, (side + 1) / 2, t2)
        put(c * d, down + len * 0.035, sn * d, c * 0.7, sn * 0.7, 0.5, t2)
        if (q) { const o = k + (q - 1) * 3; I.push(o, o + 2, o + 3, o + 2, o + 5, o + 3, o + 2, o + 1, o + 5, o + 1, o + 4, o + 5) }
      }
    }
  }
  // the stem
  const k = P.length / 3
  for (let i = 0; i <= 6; i++) { const a = i / 6 * 6.283; put(Math.cos(a) * 0.017, 0, Math.sin(a) * 0.017, Math.cos(a), Math.sin(a), -1, 0); put(0, 0.96, 0, Math.cos(a), Math.sin(a), -1, 1); if (i) { const o = k + i * 2; I.push(o - 2, o, o - 1) } }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); return g
}
/** One bough seen from above: a twig with side shoots full of short needles. */
function bough(): Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 512
  const x = cv.getContext('2d')!, r = rand(2)
  x.scale(2, 2)
  const needle = (px: number, py: number, a: number, len: number) => { const g = 110 + r() * 145 | 0; x.strokeStyle = `rgb(${g},${g},${g})`; x.lineWidth = 4; x.beginPath(); x.moveTo(px, py); x.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len); x.stroke() }
  for (let i = 0; i < 17; i++) for (const s of [-1, 1]) {
    const y = 252 - i * 14 - r() * 6, a = -1.5708 + s * (0.95 + r() * 0.2), len = (112 - i * 5.6) * (0.8 + r() * 0.3)
    for (let d = 0; d < len; d += 6) { const px = 128 + Math.cos(a) * d, py = y + Math.sin(a) * d; needle(px, py, a - 0.8, 12 + r() * 7); needle(px, py, a + 0.8, 12 + r() * 7) }
  }
  for (let y = 40; y > 4; y -= 4) { needle(128, y, -2.2, 14); needle(128, y, -0.9, 14) }
  const t = new CanvasTexture(cv); t.flipY = false; t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 4; return t
}

const scene: Build = {
  look: {
    sun: [-0.1, 0.2, -1], sunCol: '#ffd2a0', sunPow: 3.1, disc: 0.028, glow: '#ffb884', glowPow: 0.6,
    top: '#2a4868', mid: '#6c92a8', hor: '#d4c4b0', sky: '#6c90ac', ground: '#1c2a22', amb: 0.66,
    haze: [0.014, 0.06, 0, 0.93], clouds: 0.34, cloudCol: '#f4ccb4', cloudDark: '#587090', cloudScale: 1.2,
    exposure: 0.95, dark: '#102a3c', light: '#ffdcb0', tint: 0.3, sat: 0.98, contrast: 1.45, bloom: 0.34, rays: 0.6, vignette: 0.5,
  },
  shot: { from: [0, 2.1, 2], to: [0, 2.9, -18], fov: 43, sway: [0.25, 0.06, 0.12] },
  make(l) {
    l.sky()
    l.sea(0, { deep: '#10282a', wave: 0.11, scale: 1.3, mirror: 0.95, glint: 0.12 })

    // two ranges behind the wood
    range(l, airy(l, 0.66, 150, '#8aa4bc'), { z: -1700, deep: 420, x0: -2000, x1: 2000, base: -20, high: 330, seed: 5.1 })
    range(l, airy(l, 0.46, 400, '#6888a0'), { z: -800, deep: 220, x0: -1000, x1: 1000, base: -10, high: 105, seed: 1.9 })

    const soil = l.mat({ frag: 'float a=fb(vW.xz*.8),b=vn(vW.xz*13.); c=mix(vec3(.016,.014,.008),vec3(.035,.065,.018),smoothstep(.35,.65,a)); c=mix(c,vec3(.11,.055,.022),smoothstep(.6,.82,fb(vW.xz*2.6+4.)+(b-.5)*.3)*.7); c*=.45+.55*smoothstep(-.02,.22,vW.y); c=lit(c,bend(n,vW.xz*2.5,1.4),vW,.25,.15);' })
    l.add(field(-34, 34, -52, 3, 190, 190, h), soil)
    const beyond = l.mat({ frag: 'float a=fb(vW.xz*.05); c=mix(vec3(.01,.02,.016),vec3(.03,.055,.03),a); c=lit(c,n,vW,.3,0.);' })
    l.add(field(-700, 700, -760, -51.5, 90, 70, (x, z) => mix(h(x, -51.5), 0.6 + 7 * Math.max(0, fbm(x * 0.012, z * 0.012, 4)) * smooth(-52, -140, z), smooth(-52, -75, z))), beyond)

    // the wood: a corridor stays open over the water towards the mountains
    const skin = l.mat({
      side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: l.keep(bough()) } },
      place: 'w.x+=sin(uT*.8+sd*30.)*position.y*position.y*.01*length(m[1].xyz)*uWind;',
      frag: `float stem=step(vU.x,-.5); vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=max(clamp((t.a-.34)/ed+.5,0.,1.),stem); if(al<.02) discard;
vec3 a=mix(vec3(.006,.022,.022),vec3(.04,.11,.055),t.r*(.4+.6*vK)); a=mix(a,vec3(.02,.014,.01),stem); c=lit(a,n,vW,.3,0.)+a*uSunC*pow(max(dot(normalize(vW-cameraPosition),uSun),0.),3.)*t.r*.7;`,
    })
    const r = rand(8), near: Matrix4[][] = [[], [], []], open = (x: number, z: number) => Math.abs(x - stream(z) * 0.5) < 3.4 - z * 0.09
    for (let i = 0, k = l.n(420); i < k;) {
      const z = -6 - Math.pow(r(), 1.1) * 95, x = (r() * 2 - 1) * (14 - z * 0.75)
      if (open(x, z) || h(x, z) < 0.15 || (z > -10 && Math.abs(x) < 8.5)) continue
      const tall = 5 + r() * 9 - (Math.abs(x) < 9 - z * 0.14 ? 2 : 0), y = z > -51.5 ? h(x, z) : 0.6
      near[i % 3].push(place([x, y - 0.25, z], r() * 6.28, [tall * (0.8 + r() * 0.35), tall, tall * (0.8 + r() * 0.35)])); i++
    }
    near.forEach((at, i) => l.many(spruce(3 + i * 7, 22, 10), skin, at, { cast: true }))
    const distant: Matrix4[] = []
    for (let i = 0, k = l.n(1100); i < k; i++) {
      const z = -100 - r() * 330, x = (r() * 2 - 1) * (50 - z * 0.7), tall = 6 + r() * 9
      if (Math.abs(x) < 8 + r() * 14 && r() < 0.8) continue
      distant.push(place([x, 0.6 + 7 * Math.max(0, fbm(x * 0.012, z * 0.012, 4)) * smooth(-52, -140, z) - 0.6, z], r() * 6.28, [tall, tall, tall]))
    }
    l.many(spruce(5, 9, 6), skin, distant)
    // saplings at the edge of the clearing
    const small: Matrix4[] = []
    for (const [x, z, t] of [[-4.2, -10, 2.2], [-5, -9, 1.3], [6, -12.5, 2.6], [5.2, -11, 1.2], [-5.6, -17, 3.4], [6.8, -20, 3.8], [-3.6, -7.2, 0.8], [4.6, -8, 0.9]] as const) small.push(place([x, h(x, z) - 0.1, z], x * 3, [t * 1.25, t, t * 1.25]))
    l.many(spruce(17, 22, 11, 2), skin, small, { cast: true })

    // old trunks close by, with flared roots and ridged bark
    const stemG = new CylinderGeometry(0.72, 1, 1, 28, 40, true); stemG.translate(0, 0.5, 0)
    const p = stemG.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.9 * Math.pow(Math.max(0, 1 - y * 11), 2.4) * (0.6 + 0.5 * Math.sin(a * 5)) + 0.07 * fbm(a * 4, y * 14, 3)
      p.setXYZ(i, x * k, y, z * k)
    }
    stemG.computeVertexNormals()
    const bark = l.mat({ frag: 'float a=fb(vec2(vU.x*44.,vW.y*1.3+vK*20.)),b=fb(vec2(vU.x*130.,vW.y*7.)); n=normalize(n+vec3(a-.5,0.,b-.5)*1.3); c=mix(vec3(.012,.009,.008),vec3(.1,.065,.045),smoothstep(.35,.7,a*.65+b*.35)); c=mix(c,vec3(.04,.085,.02),smoothstep(.55,.72,fb(vec2(vU.x*9.,vW.y*2.6)+3.))*smoothstep(2.4,0.,vW.y)); c=lit(c,n,vW,0.,.35);' })
    const trunks: [number, number, number][] = [[-3.9, -5.6, 0.36], [-6, -9.5, 0.34], [-7.6, -7, 0.28], [4.8, -6.6, 0.4], [6.9, -10.5, 0.3], [-5.2, -14, 0.22], [8.4, -16, 0.3]]
    l.many(stemG, bark, trunks.map(([x, z, t]) => place([x, h(x, z) - 0.25, z], x * 2.3, [t, 17, t])), { cast: true })
    // their lower boughs hang into the top of the picture
    const boughs: Matrix4[] = []
    for (const [x, z] of trunks) for (let i = 0; i < 3; i++) boughs.push(place([x, 2.9 + i * 1.3 + r() * 0.6 - z * 0.08, z], r() * 6.28, [6.5 - i, 5, 6.5 - i]))
    l.many(spruce(23, 9, 12, 2), skin, boughs)

    // a fallen mossy log across the near bank, and stones along the water
    const logG = new CylinderGeometry(0.19, 0.24, 3.4, 18, 12); logG.rotateZ(Math.PI / 2)
    const moss = l.mat({ frag: 'float a=fb(vec2(vW.x*3.,(vW.y+vW.z)*14.)),b=fb(vW.xz*5.+vW.y*3.); c=mix(vec3(.018,.012,.008),vec3(.11,.07,.042),a); c=mix(c,vec3(.05,.11,.022)*(.6+b),smoothstep(.35,.65,n.y+b-.55)); vec2 q=vU-.5; if(abs(n.x)>.8) c=mix(vec3(.12,.075,.036),vec3(.035,.02,.012),smoothstep(.35,.65,sin(length(q)*70.+a*5.)*.5+.5)); c=lit(c,bend(n,vW.xz*6.,1.),vW,0.,.5);' })
    l.many(logG, moss, [place([-2.7, h(-2.7, -6.2) + 0.13, -6.2], 0.35, 1)], { cast: true })
    const stone = rock(l, { rock: '#70767a', dark: '#1c2426', grow: '#3c5a22', growAt: 0.66, scale: 5, bump: 1.3, rim: 0.7 })
    const stones: Matrix4[][] = [[], []], q = rand(31)
    for (let i = 0; i < 90; i++) {
      const z = -2.4 - q() * q() * 24, x = stream(z) + (q() < 0.5 ? -1 : 1) * (half(z) + q() * 0.5 - 0.2), s = 0.09 + q() * q() * 0.42
      stones[i % 2].push(place([x, Math.max(h(x, z), -0.05) + s * 0.12, z], q() * 6.28, s))
    }
    stones.forEach((at, i) => l.many(boulder(3 + i * 4, 0.65, 18), stone, at, { cast: true }))

    const fern = l.mat({
      side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: l.keep(frond(12)) } },
      place: 'w.x+=sin(uT*1.1+sd*30.)*uv.y*.02*uWind;',
      frag: 'vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.3)/ed+.5,0.,1.); if(al<.02) discard; c=mix(vec3(.008,.035,.022),vec3(.11,.22,.055),t.r*(.3+.7*fract(vK*7.))); c=lit(c,vec3(0.,1.,0.),vW,.7,0.)*mix(.35,1.,smoothstep(0.,.6,vU.y));',
    })
    const tufts: Matrix4[] = []
    for (let i = 0, k = l.n(1300); i < k;) {
      const z = -2.4 - Math.pow(q(), 1.4) * 30, x = (q() * 2 - 1) * (6 - z * 0.45), s = 0.22 + q() * q() * 0.6
      if (h(x, z) < 0.14 || fbm(x * 0.6 + 4, z * 0.6, 2) < -0.06) continue
      tufts.push(place([x, h(x, z) + s * 0.34, z], (q() - 0.5) * 1.6, s)); i++
    }
    l.many(new PlaneGeometry(1.3, 1), fern, tufts)
    grass(l, 42000, { root: '#08140c', tip: '#58783a', dry: '#8c8c48', tall: 0.2, wide: 0.012 }, { near: 1.5, far: 24, h, ok: (x, z) => h(x, z) > 0.08 && fbm(x * 0.7, z * 0.7, 2) > -0.1 })

    // shafts of light between the trunks, and mist lying on the water
    const beam = l.mat({
      side: DoubleSide, blend: true, add: true, noAir: true,
      place: 'vec3 c0=m[3].xyz, ax=normalize(vec3(-.3,1.,-.45)), sdv=normalize(cross(ax,cameraPosition-c0)); w=c0+ax*position.y*13.+sdv*position.x*length(m[0].xyz);',
      frag: 'float e=pow(max(1.-abs(vU.x*2.-1.),0.),2.)*smoothstep(0.,.3,vU.y)*smoothstep(1.,.6,vU.y); float f=fb(vec2(vU.x*5.+vK*30.,uT*.04+vK*7.)); al=1.; c=uSunC*vec3(1.,.95,.8)*e*smoothstep(.25,.75,f)*.055;',
    })
    const beams: Matrix4[] = []
    for (let i = 0; i < 14; i++) beams.push(new Matrix4().compose(new Vector3(-9 + q() * 16, 2.6 + q() * 2.6, -8 - q() * 18), new Quaternion(), new Vector3(0.5 + q() * 1.2, 1, 1)))
    l.many(new PlaneGeometry(1, 1), beam, beams, { order: 9 })
    mist(l, [{ at: [1, 0.55, -15], w: 13, h: 1.3, a: 0.5 }, { at: [-9, 1.4, -26], w: 24, h: 4, a: 0.65 }, { at: [10, 1.4, -34], w: 30, h: 4.5, a: 0.7 }, { at: [0, 2.5, -62], w: 70, h: 9, a: 0.8 }, { at: [-30, 6, -150], w: 180, h: 18, a: 0.7 }, { at: [60, 8, -280], w: 320, h: 30, a: 0.7 }])

    l.shadow([0, 2, -12], 17)
    flakes(l, 90, { kind: 'ember', a: '#d8ff70', b: '#ffd060', box: [13, 2.6, 17], at: [0, 1.4, -11], size: 0.022, fall: -0.015, drift: 0.14, power: 3 })
    flakes(l, 130, { kind: 'mote', a: '#ffe4c0', box: [12, 5, 14], at: [0, 2.4, -10], size: 0.01, fall: -0.02, drift: 0.1, power: 1.4 })
  },
}
export default scene
