// Rice terraces at sunrise: water steps that mirror the sky, a farm hut with a thatched roof, mountain ranges in fog.
import { Matrix4, PerspectiveCamera, type WebGLRenderTarget } from 'three'
import { boulder, box, fbm, field, paint, rand, ridged, rock, rod, smooth, solid, mix, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grass, grow, mist, place, spray, wood } from '../../app/src/lib/land/plants'

const STEP = 0.9, HX = 12.5, HZ = -34, HK = 8
/** The valley side before it was cut into steps. */
const base = (x: number, z: number) => {
  const down = 11.5 * smooth(-95, 6, z)
  const spur = 9 * smooth(-12, -55, x + fbm(z * 0.04, 2, 3) * 12) * smooth(-130, -60, z) + 8 * smooth(24, 62, x + fbm(z * 0.05, 7, 3) * 10) * smooth(-120, -40, z)
  const roll = fbm(x * 0.045 + 3, z * 0.045, 3) * 3.2 + fbm(x * 0.11, z * 0.11 + 4, 2) * 0.45
  const b = Math.max(-0.3, down + spur + roll * smooth(-110, -80, z) + smooth(-12, 8, z) * 1.5)
  const flat = smooth(11, 5, Math.hypot(x - HX, (z - HZ) * 1.25))
  return mix(b, (HK + 0.4) * STEP, flat)
}
/** Cut into flat paddies, each with a low earth lip at its outer edge and a steep wall down to the next. */
const h = (x: number, z: number) => {
  const s = base(x, z) / STEP + 100, k = Math.floor(s), f = s - k
  const lip = smooth(0.0, 0.03, f) * smooth(0.2, 0.13, f) * 0.13
  return (k - 100 + smooth(0.86, 1, f)) * STEP + lip * (f < 0.5 ? 1 : 0)
}

const scene: Build = {
  look: {
    sun: [0.175, 0.098, -1], sunCol: '#ffc486', sunPow: 3.1, disc: 0.036, glow: '#ff9c6a', glowPow: 0.8,
    top: '#31507e', mid: '#a78aa6', hor: '#ffc99a', sky: '#9fb0cc', ground: '#4a4436', amb: 0.7,
    haze: [0.0017, 0.03, 0, 0.93], clouds: 0.5, cloudCol: '#ffcfa8', cloudDark: '#77709a', cloudScale: 1.1,
    exposure: 0.92, dark: '#1f3050', light: '#ffdcae', tint: 0.34, sat: 1.04, contrast: 1.28, bloom: 0.34, rays: 0.36, vignette: 0.45,
  },
  shot: { from: [0, 17, 10], to: [0.5, 10.6, -38], fov: 40, sway: [0.5, 0.15, 0.2] },
  make(l: Land) {
    l.sky()
    const far = rock(l, { rock: '#6d6478', dark: '#2c2c44', grow: '#2f4438', growAt: 0.62, scale: 0.03, bump: 1.8, rim: 0.25 })
    for (const [z, D, H, seed, w] of [[-330, 90, 40, 5.2, 450], [-640, 150, 92, 1.4, 850], [-1250, 320, 215, 8.8, 1700]] as const) {
      l.add(field(-w, w, z - D, z + D, l.q ? 300 : 160, 56, (x, y) => {
        const d = Math.min(1, Math.abs(y - z - D * 0.35 * fbm(x / D, seed, 3)) / D * (1.35 - 0.7 * ridged(x / (D * 0.6) + seed, y / (D * 1.5), 3)))
        const crest = 0.25 + 0.95 * ridged(x / (D * 1.7) + seed, seed * 0.4, 4) + 0.14 * fbm(x / (D * 0.35), seed, 3)
        const gully = ridged(x / (D * 0.22) + seed, y / (D * 0.55), 5) - 0.45
        return -4 + H * Math.pow(1 - d, 1.15) * (crest + 0.28 * gully) * (1 - 0.3 * smooth(0.3, 0, Math.abs(x / w - 0.12)))
      }), far)
    }

    // the sea plane only supplies the mirror picture: it is hidden, every paddy looks into it
    const level = HK * STEP
    const plane = l.sea(level, { deep: '#203040', size: 10 }); plane.visible = false
    const mir = (l as unknown as { mirror: { rt: WebGLRenderTarget; cam: PerspectiveCamera } }).mirror
    const paddy = l.mat({
      decl: 'uniform sampler2D uMir; uniform mat4 uMirM; uniform float uStep,uMy;',
      uniforms: { uMir: { value: mir.rt.texture }, uMirM: { value: new Matrix4().multiplyMatrices(mir.cam.projectionMatrix, mir.cam.matrixWorldInverse) }, uStep: { value: STEP }, uMy: { value: level } },
      frag: /* glsl */`float off=vW.y-floor(vW.y/uStep+.5)*uStep; vec2 p=vW.xz;
float a=fb(p*.5),b=fb(p*2.6+7.);
if(abs(off)<.022 && vN.y>.985){
  vec2 g=(vec2(vn(p*.9+vec2(uT*.35,0.)),vn(p*.9+30.+vec2(0.,uT*.3)))-.5)*.01+(vec2(vn(p*3.+uT*.6),vn(p*3.+9.-uT*.5))-.5)*.005;
  vec3 V=normalize(cameraPosition-vW), N=normalize(vec3(g.x,1.,g.y)), R=reflect(-V,N); R.y=abs(R.y)+.004;
  vec3 eye=vec3(cameraPosition.x,2.*uMy-cameraPosition.y,cameraPosition.z); vec4 q=uMirM*vec4(eye+normalize(R)*90.,1.); vec2 uv=clamp(q.xy/q.w*.5+.5,.002,.998);
  vec3 mi=texture2D(uMir,uv).rgb; float F=.42+.58*pow(1.-max(dot(N,V),0.),3.);
  vec3 mud=mix(vec3(.022,.03,.022),vec3(.06,.052,.028),a)*(uAmb+uSunC*.2);
  c=mix(mud,mi,F)*(.9+.2*smoothstep(.3,.7,fb(p*.13+4.)));
  c+=uSunC*pow(max(dot(normalize(R),uSun),0.),180.)*1.6*(.5+vn(p*4.+uT));
  c*=mix(.55,1.,shade(vW)*.5+.5);
} else {
  float wallness=1.-smoothstep(.75,.99,n.y);
  vec3 grassy=mix(vec3(.035,.07,.012),vec3(.16,.19,.035),smoothstep(.3,.75,a*.5+b*.5));
  vec3 earth=mix(vec3(.04,.024,.014),vec3(.15,.092,.048),b)*(.7+.5*vn(vec2((p.x+p.y)*4.,vW.y*14.)));
  c=mix(grassy,earth,wallness*smoothstep(.62,.4,fb(vec2((p.x+p.y)*1.6,vW.y*2.)+3.)));
  c=lit(c,bend(n,p*2.5,1.4),vW,.35,.25);
}`,
    })
    // (kept out of the mirror picture, which it reads itself)
    l.add(field(-58, 62, -112, 10, l.q ? 500 : 300, l.q ? 580 : 340, h, 1.45), paddy, undefined, { cast: true }).userData.lens = true
    l.add(field(-500, 500, -600, -111.5, 120, 80, (x, z) => -0.9 + fbm(x * 0.03, z * 0.03, 3) * 2.5 * smooth(-112, -170, z)), far)
    l.add(field(-240, -57.5, -130, 12, 60, 50, (x, z) => base(-58, z) + (-58 - x) * 0.45 + fbm(x * 0.06, z * 0.06, 4) * 5 * smooth(-58, -72, x)), far)
    l.add(field(61.5, 240, -130, 12, 60, 50, (x, z) => base(62, z) + (x - 62) * 0.4 + fbm(x * 0.06, z * 0.06, 4) * 5 * smooth(62, 76, x)), far)

    // young rice in rows, only in some paddies so that most stay open mirrors
    const flatAt = (x: number, z: number) => { const y = h(x, z); return Math.abs(y - Math.round(y / STEP) * STEP) < 0.004 && Math.abs(h(x + 0.4, z) - y) < 0.01 && Math.abs(h(x, z + 0.4) - y) < 0.01 && Math.abs(h(x - 0.4, z) - y) < 0.01 && Math.abs(h(x, z - 0.4) - y) < 0.01 }
    const planted = (x: number, z: number) => flatAt(x, z) && fbm(x * 0.07 + 11, z * 0.07, 2) + 0.12 * (Math.round(h(x, z) / STEP) % 2 ? 1 : -1) > 0.12
    grass(l, 15000, { root: '#1c3410', tip: '#86b032', tall: 0.3, wide: 0.022 }, { near: 8, far: 62, h, ok: planted, power: 1.2 })
    // grass on the lips and walls
    const edge = (x: number, z: number) => { const f = base(x, z) / STEP; const r = f - Math.floor(f); return r < 0.2 || r > 0.93 }
    grass(l, 34000, { root: '#152008', tip: '#7c8c2c', dry: '#b09a48', tall: 0.28, wide: 0.02 }, { near: 6, far: 55, h, ok: edge, power: 1.25, seed: 4 })

    // the hut
    const y = HK * STEP, turn = -0.42, H: Part[] = [], wd = 5.2, dp = 3.8, wall = 2.55, foot = 0.45, rise = 1.75, over = 0.75
    const add = (g: Part['g'], c: string, at: V3, rz = 0, rx = 0) => H.push({ g, c, at, turn: [rx, 0, rz] })
    add(box(wd + 0.5, foot + 0.5, dp + 0.5), '#77706a', [0, foot / 2 - 0.25, 0])
    add(box(wd, wall, dp), '#6b4429', [0, foot + wall / 2, 0])
    for (const x of [-wd / 2, -wd / 6, wd / 6, wd / 2]) for (const z of [-dp / 2, dp / 2]) add(box(0.2, wall + 0.02, 0.2), '#38200f', [x, foot + wall / 2, z])
    for (let i = 1; i < 6; i++) add(box(wd + 0.04, 0.04, dp + 0.04), '#412715', [0, foot + i * wall / 6, 0])
    // door at floor level, window inside the wall, a step down to the ground
    add(box(1.2, 2.15, 0.1), '#2a180c', [-0.9, foot + 1.07, dp / 2 + 0.03]); add(box(0.98, 2.0, 0.08), '#8a5a30', [-0.9, foot + 1.0, dp / 2 + 0.07])
    add(box(0.07, 0.07, 0.07), '#d9b070', [-0.55, foot + 1.0, dp / 2 + 0.14])
    add(box(1.3, 0.95, 0.1), '#2a180c', [1.35, foot + 1.45, dp / 2 + 0.03])
    add(box(1.6, 0.22, 0.6), '#8a827a', [-0.9, 0.3, dp / 2 + 0.55]); add(box(1.9, 0.2, 0.55), '#827a72', [-0.9, 0.1, dp / 2 + 0.95])
    // gables, then two thick thatch slopes that meet at the ridge and overhang the walls
    const run = dp / 2 + over, slope = Math.atan2(rise, dp / 2), len = run / Math.cos(slope)
    for (let i = 0; i < 9; i++) { const v = (i + 0.5) / 9; add(box(wd - 0.02, rise / 9 + 0.01, dp * (1 - v)), '#5c3a22', [0, foot + wall + rise * v, 0]) }
    for (const s of [1, -1]) for (let i = 0; i < 6; i++) {
      const v = (i + 0.5) / 6, z = s * run * (1 - v), yy = foot + wall + rise - (run * (1 - v)) * Math.tan(slope) + 0.2
      add(box(wd + 1.1 - (i % 2) * 0.08, 0.26, len / 6 + 0.16), i % 2 ? '#a8864a' : '#8f7040', [0, yy + (i % 2) * 0.012, z], 0, s * slope)
    }
    add(rod(0.19, 0.19, wd + 1.2, 10), '#6d5230', [0, foot + wall + rise + 0.3, 0], Math.PI / 2)
    const M = new Matrix4().makeTranslation(HX, y - 0.02, HZ).multiply(new Matrix4().makeRotationY(turn))
    l.add(solid(H).applyMatrix4(M), paint(l, { wear: 0.6, scale: 5, rim: 1 }), undefined, { cast: true })
    l.add(solid([{ g: box(1.05, 0.72, 0.04), c: '#ffffff', at: [1.35, foot + 1.45, dp / 2 + 0.09] }]).applyMatrix4(M), l.mat({ frag: 'c=vec3(3.2,1.7,.55)*(.9+.1*sin(uT*3.+vW.x*4.)); vec2 q=abs(vec2(fract(vW.x*2.7),fract(vW.y*2.6))-.5); c*=1.-.7*step(.45,max(q.x,q.y));', noAir: false }))

    // trees beside the hut and on the spurs
    const leaf = spray('leaf', 9), trunk = bark(l, '#4a3626', '#1a120c', 0.8)
    const tree = (x: number, z: number, tall: number, seed: number) => {
      const t = grow({ seed, tall: tall * 0.52, thick: tall * 0.034, levels: 3, bends: 0.4, rise: 0.05, wide: 1.1, kids: 4 }), at: V3 = [x, h(x, z) - 0.2, z]
      l.many(wood(t, 0.01), trunk, [place(at)], { cast: true })
      crown(l, t.tips, at, 0, 1, { map: leaf, a: '#5f7a24', b: '#0f2018', each: 4, big: tall * 0.13, spread: tall * 0.09, thru: 0.8, seed })
    }
    tree(18.5, -36, 7.5, 31); tree(21.5, -31, 5, 37); tree(-31, -48, 8, 41); tree(-26, -68, 7, 43); tree(34, -62, 8, 47)

    // groves on the valley floor: small dark crowns in loose groups
    const grove = l.mat({ frag: 'c=vec3(.018,.04,.022)*(.6+vK); c=lit(c,bend(n,vW.xy*1.7+vW.z,2.5),vW,.25,0.);' }), rv = rand(12), spots: Matrix4[] = []
    for (let i = 0; i < 9000 && spots.length < 2200; i++) {
      const x = -230 + rv() * 460, z = -114 - rv() * 180
      if (fbm(x * 0.03, z * 0.055 + 9, 3) < 0.16) continue
      const sz = 0.55 + rv() * 0.75
      spots.push(place([x + rv() * 2, -0.9 + fbm(x * 0.03, z * 0.03, 3) * 2.5 * smooth(-112, -170, z) + sz * 0.5, z], rv() * 6, [sz, sz * (0.9 + rv() * 0.8), sz]))
    }
    l.many(boulder(6, 0.95, 7), grove, spots)

    mist(l, [{ at: [-30, 1.5, -108], w: 130, h: 7, a: 0.55 }, { at: [45, 2.5, -130], w: 160, h: 10, a: 0.6 }, { at: [0, 7, -235], w: 460, h: 28, a: 0.9 }, { at: [-90, 18, -470], w: 700, h: 52, a: 0.85 }, { at: [120, 34, -880], w: 1700, h: 100, a: 0.8 }])
    mist(l, [{ at: [HX + 2.4, level + 6.6, HZ - 0.5], w: 3.4, h: 3.2, a: 0.55 }, { at: [HX + 4.4, level + 8.2, HZ - 1], w: 5.5, h: 2.6, a: 0.35 }], '#cfc0c8')

    l.shadow([2, 6, -42], 48)
    const r = rand(3)
    const birds: V3[] = [[24, 25, -130], [29, 27, -134], [33, 24, -128]]
    const bird = l.mat({ side: 2, frag: 'c=vec3(.02,.018,.03);', place: 'w.y+=sin(uT*4.+sd*40.)*abs(position.x)*.9; w.x+=sin(uT*.1)*9.;' })
    l.many(box(2.2, 0.08, 0.22), bird, birds.map(b => place(b, 0.3 + r() * 0.2, 0.8)))
    flakes(l, 160, { kind: 'mote', a: '#ffd8a0', box: [26, 10, 30], at: [0, 11, -20], size: 0.02, fall: -0.02, drift: 0.18, power: 1.3 })
  },
}
export default scene
