// A bamboo grove in the morning: tall green stems, shafts of sun through the haze, a narrow path and a small stone lantern.
import { CanvasTexture, CylinderGeometry, DoubleSide, LinearMipmapLinearFilter, Matrix4, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3, type BufferGeometry, type Texture } from 'three'
import { box, boulder, fbm, field, paint, rand, rock, rod, smooth, solid, type Build, type Height, type Land, type Part } from '../kit'
import { flakes, grass, mist, place } from '../plants'
import { frond, lantern } from './maple'

const mid = (z: number) => -0.3 + 0.9 * Math.sin(z * 0.14) + 0.055 * -z
const h: Height = (x, z) => {
  const d = Math.abs(x - mid(z)), side = smooth(0.9, 2.2, d)
  return side * (0.18 + 0.25 * fbm(x * 0.4, z * 0.4, 4) + 0.04 * Math.min(12, d)) + 0.015 * fbm(x * 2, z * 2, 2)
}

/** One stem, one unit thick and one unit high: ringed joints, a little thinner at the top. */
function culm(sides: number, rows: number): BufferGeometry {
  const g = new CylinderGeometry(1, 1, 1, sides, rows, true); g.translate(0, 0.5, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), j = y * 20 % 1, k = (1 - 0.45 * y) * (j < 0.04 || j > 0.96 ? 1.12 : 1)
    p.setXYZ(i, p.getX(i) * k, y, p.getZ(i) * k)
  }
  return g
}
/** A spray of long, narrow leaves. */
function sprig(seed: number): Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256
  const x = cv.getContext('2d')!, r = rand(seed)
  for (let i = 0; i < 48; i++) {
    const px = 128 + (r() - 0.5) * 130, py = 80 + r() * 100, a = (r() - 0.5) * 2.4 + 3.14, len = 36 + r() * 40, g = 120 + r() * 135 | 0
    x.save(); x.translate(px, py); x.rotate(a); x.fillStyle = `rgb(${g},${g},${g})`
    x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(-8, -len * 0.35, 0, -len); x.quadraticCurveTo(8, -len * 0.35, 0, 0); x.fill(); x.restore()
  }
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 4; return t
}

const scene: Build = {
  look: {
    sun: [0.13, 0.27, -1], sunCol: '#ffe6a0', sunPow: 3.3, disc: 0.04, glow: '#fff0a8', glowPow: 0.8,
    top: '#275a52', mid: '#79b08c', hor: '#d2e6a4', sky: '#7ab0a0', ground: '#2a3a18', amb: 0.62,
    haze: [0.031, 0.02, 0, 0.96],
    exposure: 0.86, dark: '#0f3038', light: '#fff0b8', tint: 0.3, sat: 1.1, contrast: 1.6, bloom: 0.4, rays: 0.5, vignette: 0.55,
  },
  shot: { from: [0, 1.75, 2], to: [0.25, 3.05, -13], fov: 44, sway: [0.22, 0.06, 0.15] },
  make(l) {
    l.sky()
    const PATH = 'float pd=abs(vW.x-(-.3+.9*sin(vW.z*.14)-.055*vW.z));'
    const soil = l.mat({ frag: `${PATH} float a=fb(vW.xz*1.3),b=vn(vW.xz*14.); c=mix(vec3(.016,.022,.008),vec3(.06,.085,.02),a); c=mix(c,vec3(.19,.13,.035),smoothstep(.62,.82,vn(vW.xz*7.+5.))*.7);
vec3 sand=mix(vec3(.12,.085,.045),vec3(.27,.2,.1),a)*(.75+.5*b); c=mix(sand,c,smoothstep(.6,1.05,pd+(a-.5)*.6)); c=lit(c,bend(n,vW.xz*3.,1.2),vW,.2,.3);` })
    l.add(field(-30, 30, -48, 3, 170, 170, h), soil)

    const stem = l.mat({
      decl: '', shape: 'vH=p.y;', place: 'float sw=sin(uT*.7+sd*40.+vH*1.5)*vH*vH*.12*uWind; w.x+=sw; w.z+=sw*.4;',
      frag: `float j=fract(vH*20.); vec3 a=mix(vec3(.035,.13,.035),vec3(.2,.33,.035),fract(vK*5.3)); a=mix(a,vec3(.34,.3,.04),step(.86,fract(vK*9.7)));
a*=.75+.5*fb(vec2(vU.x*22.,vH*30.+vK*40.)); a=mix(a,vec3(.5,.55,.3),smoothstep(.035,.0,abs(j-.05))*.8); a*=1.-.6*smoothstep(.05,.0,abs(j-.985));
vec3 V=normalize(cameraPosition-vW); float side=1.-abs(dot(n,V)), sh=shade(vW);
c=lit(a,n,vW,0.,0.)*.8+a*uSunC*pow(side,1.5)*.25; float s=dot(n,uSun); c+=uSunC*vec3(.75,.9,.35)*pow(side,3.)*(.1+.45*max(s+.5,0.))*(.35+.65*sh)*.5;
c+=a*uSunC*.3*smoothstep(.55,.85,vn(vec2(vW.x*.9+vW.y*.35,vW.y*.3-vW.x*.9)))*(1.-side);`,
    })
    const r = rand(3), stems: Matrix4[] = [], tops: { x: number; z: number; tall: number; lx: number; lz: number; y: number }[] = []
    const stand = (x: number, z: number, thick: number, tall: number) => {
      const lx = (r() - 0.5) * 0.09 + (x - mid(z) > 0 ? -0.012 : 0.012), lz = (r() - 0.5) * 0.06, y = h(x, z) - 0.15
      stems.push(place([x, y, z], r() * 6.28, [thick, tall, thick], new Vector3(lx, 1, lz)))
      tops.push({ x, y, z, tall, lx, lz })
    }
    // the ones that frame the picture
    for (const [x, z, t] of [[-3.3, -4.2, 0.13], [-2.55, -5.3, 0.085], [-4.3, -6, 0.11], [3.6, -4.8, 0.14], [4.3, -5.6, 0.09], [3.3, -8.4, 0.1], [-2.3, -8.6, 0.1], [5.3, -7, 0.12], [-5.6, -8, 0.12]] as const) stand(x, z, t, 13 + r() * 3)
    for (let i = 0, k = l.n(1000); i < k;) {
      const z = -6 - Math.pow(r(), 1.2) * 40, x = mid(z) + (r() < 0.5 ? -1 : 1) * (1.45 + Math.pow(r(), 1.25) * 20)
      if (fbm(x * 0.3, z * 0.3, 2) < -0.18 || (x > mid(z) && x < 4 && z > -10)) continue
      stand(x, z, 0.05 + r() * 0.065, 10 + r() * 7); i++
    }
    l.many(culm(9, 80), stem, stems.filter((_, i) => tops[i].z > -15), { cast: true })
    l.many(culm(7, 40), stem, stems.filter((_, i) => tops[i].z <= -15), { cast: true })

    // leaves high up, and a few hanging low into the picture
    const map = l.keep(sprig(5))
    const leaf = l.mat({
      side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: map } },
      place: 'float fl=sin(uT*1.7+sd*50.); w.x+=fl*.04*uWind*(1.-uv.y); w.y+=sin(uT*1.3+sd*30.)*.02;',
      frag: `vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.42)/ed+.5,0.,1.); if(al<.02) discard;
vec3 a=mix(vec3(.02,.09,.035),vec3(.2,.34,.03),t.r*fract(vK*7.1)); c=a*(uAmb*.8+uSunC*(.08+.75*pow(max(dot(normalize(vW-cameraPosition),uSun),0.),5.)));`,
    })
    const leaves: Matrix4[] = [], q = rand(17)
    const hang = (at: Vector3, s: number) => leaves.push(new Matrix4().compose(at, new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (q() - 0.5) * 1.3).premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (q() - 0.5) * 1.6)), new Vector3(s, s, s)))
    const k = l.n(3000)
    for (let i = 0; i < k; i++) {
      const t = tops[(q() * tops.length) | 0], v = 0.42 + q() * 0.58, s = 0.7 + q() * 1.1
      hang(new Vector3(t.x + t.lx * t.tall * v + (q() - 0.5) * 1.4, t.y + t.tall * v, t.z + t.lz * t.tall * v + (q() - 0.5) * 1.4), s)
    }
    for (let i = 0; i < 70; i++) { const s = i < 35 ? -1 : 1; hang(new Vector3(s * (2.2 + q() * 2.4), 4.1 + q() * 1.6 - (s > 0 ? 0 : 0.2), -4.6 - q() * 2.5), 0.55 + q() * 0.6) }
    l.many(new PlaneGeometry(1, 1), leaf, leaves)

    // stepping stones, a low bamboo rail along the path, and the lantern
    const stone = rock(l, { rock: '#7c8070', dark: '#2c342c', grow: '#4a6a20', growAt: 0.85, scale: 5, bump: 1.1, rim: 0.8 })
    const steps: Matrix4[] = []
    for (let z = -1.5; z > -30; z -= 0.72) { const x = mid(z) + (q() - 0.5) * 0.35; steps.push(place([x, h(x, z) - 0.04, z], q() * 6.28, [0.33 + q() * 0.08, 0.14, 0.27 + q() * 0.06])) }
    l.many(boulder(4, 0.6, 16), rock(l, { rock: '#77786c', dark: '#34382e', scale: 7, bump: 0.8, rim: 0.3 }), steps)
    const rail: Part[] = []
    for (const s of [-1, 1]) for (let z = -2.5; z > -26; z -= 1.3) if (s < 0 || z < -6.4) {
      const x = mid(z) + s * 1.02, nx = mid(z - 1.3) + s * 1.02, turn = Math.atan2(nx - x, -1.3)
      rail.push({ g: rod(0.045, 0.05, 0.62, 8), c: '#8a7a34', at: [x, h(x, z) + 0.27, z] })
      for (const y of [0.3, 0.5]) rail.push({ g: rod(0.028, 0.028, 1.34, 7), c: '#a89440', at: [(x + nx) / 2, h(x, z) + y, z - 0.65], turn: [Math.PI / 2, turn, 0] })
    }
    l.add(solid(rail), paint(l, { wear: 0.5, scale: 8, rim: 1.1 }), undefined, { cast: true })
    const lx = mid(-5.4) + 1.45, ly = h(lx, -5.4) - 0.03
    const lamp = place([lx, ly, -5.4], -0.4, 1.1)
    l.many(lantern(l), l.mat({ colors: true, side: DoubleSide, frag: 'float a=fb(vec2(vW.x+vW.z,vW.y)*9.); c=vC*(.35+.75*a); c=mix(c,vec3(.05,.1,.02),smoothstep(.55,.72,fb(vW.xy*4.+3.))); c=lit(c,n,vW,0.,1.3);' }), [lamp], { cast: true })
    l.many(box(0.25, 0.25, 0.25).translate(0, 1.02, 0), l.mat({ noAir: true, frag: 'c=vec3(3.5,1.6,.4)*(.9+.1*sin(uT*2.7)*sin(uT*1.3));' }), [lamp])
    for (const [x, z, s] of [[-2.4, -4.4, 0.45], [-1.9, -3.9, 0.2], [2.55, -4.2, 0.36], [-3, -11, 0.6], [3.4, -13, 0.5]] as const) l.many(boulder(7, 0.7), stone, [place([x, h(x, z) + s * 0.2, z], x * 3, s)], { cast: true })

    // ferns
    const fern = l.mat({
      side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: l.keep(frond(8)) } },
      place: 'w.x+=sin(uT*1.1+sd*30.)*uv.y*.03*uWind;',
      frag: 'vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.3)/ed+.5,0.,1.); if(al<.02) discard; c=mix(vec3(.012,.06,.025),vec3(.2,.34,.045),t.r*(.3+.7*fract(vK*7.))); c=lit(c,vec3(0.,1.,0.),vW,.7,0.)*mix(.4,1.,smoothstep(0.,.6,vU.y));',
    })
    const tufts: Matrix4[] = []
    for (let i = 0, n = l.n(900); i < n;) {
      const z = -2.6 - Math.pow(q(), 1.5) * 26, x = mid(z) + (q() < 0.5 ? -1 : 1) * (1.2 + q() * q() * 7), s = 0.3 + q() * q() * 0.65
      if (fbm(x * 0.8 + 4, z * 0.8, 2) < -0.05) continue
      tufts.push(place([x, h(x, z) + s * 0.34, z], (q() - 0.5) * 1.6, s)); i++
    }
    l.many(new PlaneGeometry(1.3, 1), fern, tufts)
    grass(l, 14000, { root: '#0c1806', tip: '#6a8c28', dry: '#b0a044', tall: 0.2, wide: 0.012 }, { near: 1.6, far: 18, h, ok: (x, z) => Math.abs(x - mid(z)) > 0.75 && fbm(x * 0.9, z * 0.9, 2) > 0 })

    // shafts of light
    const beam = l.mat({
      side: DoubleSide, blend: true, add: true, noAir: true,
      place: 'vec3 c0=m[3].xyz, ax=normalize(vec3(.34,1.,-.42)), sdv=normalize(cross(ax,cameraPosition-c0)); w=c0+ax*position.y*12.+sdv*position.x*length(m[0].xyz);',
      frag: 'float e=pow(max(1.-abs(vU.x*2.-1.),0.),2.)*smoothstep(0.,.3,vU.y)*smoothstep(1.,.6,vU.y); float f=fb(vec2(vU.x*5.+vK*30.,uT*.05+vK*7.)); al=1.; c=uSunC*vec3(.85,1.,.6)*e*smoothstep(.25,.75,f)*.075;',
    })
    const beams: Matrix4[] = []
    for (let i = 0; i < 16; i++) beams.push(new Matrix4().compose(new Vector3(-7 + q() * 17, 2.4 + q() * 2.6, -6 - q() * 15), new Quaternion(), new Vector3(0.5 + q() * 1.3, 1, 1)))
    l.many(new PlaneGeometry(1, 1), beam, beams, { order: 9 })
    mist(l, [{ at: [0, 1.1, -16], w: 24, h: 2.6, a: 0.5 }, { at: [-6, 1.6, -26], w: 36, h: 5, a: 0.7 }, { at: [8, 1.4, -32], w: 40, h: 5, a: 0.7 }])

    l.shadow([0, 2, -11], 15)
    flakes(l, 220, { kind: 'leaf', a: '#d8e45a', b: '#6a9a2a', box: [16, 7, 18], at: [0, 3, -11], size: 0.05, fall: 0.26, drift: 0.4 })
    flakes(l, 140, { kind: 'mote', a: '#ffeea0', box: [12, 5, 14], at: [0, 2.2, -9], size: 0.012, fall: -0.03, drift: 0.1, power: 1.8 })
    flakes(l, 5, { kind: 'leaf', a: '#8aa42a', b: '#4a6a14', box: [1.6, 1, 0.4], at: [0.2, 2.1, 0.6], size: 0.05, fall: 0.03, drift: 0.05, blur: 0.8, lens: true })
  },
}
export default scene
