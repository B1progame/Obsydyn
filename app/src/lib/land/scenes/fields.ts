// Summer's end: a lone tree on a hill in endless golden pampas, towering evening clouds and far blue mountain ranges.
import { boulder, fbm, field, rock, smooth, type Build, type Height, type V3 } from '../kit'
import { bark, crown, flakes, grass, grow, mist, place, plumes, spray, wood } from '../plants'
import { airy, range } from './ember'

const TX = 4.6, TZ = -24
const h: Height = (x, z) => {
  const d = -z, knoll = 3.1 * Math.exp(-(((x - TX) / 9) ** 2 + ((z - TZ) / 8) ** 2))
  return knoll + 0.32 * fbm(x * 0.09, z * 0.09, 4) * smooth(2, 14, d) + 0.05 * fbm(x * 0.7, z * 0.7, 3) - 0.006 * d - 9 * smooth(45, 130, d)
}

// towering clouds: heaped noise, lit on the side that faces the sun
const CLOUDS = /* glsl */`{ vec2 p=vec2(atan(d.x,-d.z)*2.6+uT*.0022,d.y*7.);
  vec2 sn=normalize(vec2(atan(uSun.x,-uSun.z)*2.6-p.x+1e-3,uSun.y*7.-p.y));
  float D0=0.,D1=0.;
  for(int i=0;i<2;i++){ vec2 q=p+sn*.2*float(i); vec2 wp=q+vec2(fb(q*1.9+4.),fb(q*1.9+11.))*.55;
    float big=fb(wp*vec2(.62,.9)+vec2(2.3,7.1)), puff=abs(fb(wp*3.1)-.5)*2., fine=fb(wp*9.);
    float D=big+puff*.2+(fine-.5)*.09-.565-smoothstep(1.1,4.,q.y)*.34+smoothstep(1.5,.25,q.y)*.11;
    if(i==0) D0=D; else D1=D; }
  float al2=smoothstep(.0,.055,D0)*smoothstep(.02,.3,p.y);
  float lit2=clamp(.5+(D0-D1)*5.5,0.,1.), deep=smoothstep(.02,.24,D0);
  vec3 shadeC=mix(uClD,uMid,.25), sunC=uClC*(1.05+.25*pow(max(s,0.),4.));
  vec3 cc=mix(shadeC,sunC,lit2*(1.-deep*.35)); cc+=uGlow*pow(max(s,0.),7.)*(1.-deep)*1.1;
  cc=mix(cc,uHor,smoothstep(.75,.1,p.y)*.55); c=mix(c,cc,al2); }`

const scene: Build = {
  look: {
    sun: [-0.3, 0.13, -1], sunCol: '#ffbe68', sunPow: 3.3, disc: 0.03, glow: '#ff9c48', glowPow: 0.6,
    top: '#2c4a86', mid: '#7590bc', hor: '#e8bc98', sky: '#8ca0cc', ground: '#6a4c28', amb: 0.66,
    haze: [0.00028, 0.006, 0, 0.9], clouds: 0.3, cloudCol: '#ffd6a4', cloudDark: '#5c5c8e', cloudScale: 1.2,
    exposure: 0.9, dark: '#28325c', light: '#ffdca4', tint: 0.28, sat: 0.95, contrast: 1.42, bloom: 0.28, rays: 0.4, vignette: 0.45,
  },
  shot: { from: [0, 2.15, 2], to: [0, 3.5, -18], fov: 43, sway: [0.3, 0.07, 0.1] },
  make(l) {
    l.sky(CLOUDS)

    // three ranges behind each other, then wooded foothills
    range(l, airy(l, 0.66, 170, '#7280b8'), { z: -2300, deep: 420, x0: -2600, x1: 2600, base: -20, high: 310, seed: 4.2 })
    range(l, airy(l, 0.45, 400, '#66709c'), { z: -1350, deep: 280, x0: -1600, x1: 1600, base: -24, high: 140, seed: 9.6 })
    range(l, airy(l, 0.22, 400, '#6a6488'), { z: -680, deep: 180, x0: -900, x1: 900, base: -18, high: 46, seed: 2.7 })
    // the far plain, so the land runs on to the foot of the mountains
    const plain = l.mat({ frag: 'float a=fb(vW.xz*.012),b=fb(vec2(vW.x*.004,vW.z*.03)+4.); c=mix(vec3(.19,.12,.035),vec3(.34,.23,.07),a); c=mix(c,vec3(.04,.055,.045),smoothstep(.55,.7,b)); c=lit(c,n,vW,.3,0.);' })
    l.add(field(-2600, 2600, -2600, -140, 120, 80, (x, z) => -11 + 5 * fbm(x * 0.006, z * 0.006, 4), 1), plain)
    mist(l, [{ at: [-220, 0, -450], w: 620, h: 22, a: 0.6 }, { at: [240, -2, -520], w: 760, h: 26, a: 0.65 }, { at: [0, 6, -950], w: 1800, h: 60, a: 0.55 }, { at: [0, 30, -1750], w: 3600, h: 140, a: 0.5 }])

    const soil = l.mat({ frag: 'float a=fb(vW.xz*.35),b=vn(vW.xz*vec2(5.,1.6)),w=vn(vW.xz*.09+vec2(uT*.3,0.)); c=mix(vec3(.1,.06,.016),vec3(.37,.24,.06),smoothstep(.3,.75,a*.7+b*.3)); c=mix(c,vec3(.17,.085,.026),smoothstep(.55,.8,fb(vW.xz*.11+5.))); c*=.8+.35*w; c=lit(c,bend(n,vW.xz*1.5,1.2),vW,.5,.3);' })
    l.add(field(-150, 150, -170, 4, 230, 220, h, 1.5), soil)

    // the tree on its knoll
    const t = grow({ seed: 27, tall: 2.1, thick: 0.36, levels: 5, bends: 0.55, rise: 0.05, wide: 1.35, lean: [0.06, 1, 0], kids: 5 }), at: V3 = [TX, h(TX, TZ) - 0.12, TZ]
    l.many(wood(t, 0.008), bark(l, '#4a3024', '#0e0808', 2.2), [place(at, 1.2, 1.55)], { cast: true })
    crown(l, t.tips, at, 1.2, 1.55, { map: spray('leaf', 5), a: '#a88a2c', b: '#132616', each: 11, big: 0.25, spread: 0.42, thru: 0.8 })

    const clear = (x: number, z: number) => Math.hypot(x - TX, z - TZ) > 0.9
    // a path of bare ground winds towards the knoll
    const off = (x: number, z: number) => Math.abs(x - (-0.6 + 1.7 * Math.sin(z * 0.13) - 0.12 * z)) > 0.55 + 0.012 * -z
    grass(l, 70000, { root: '#2a1c08', tip: '#c4963c', dry: '#d8bc6c', tall: 0.34, wide: 0.014, thru: 0.75 }, { near: 1.3, far: 27, h, ok: (x, z) => clear(x, z) && off(x, z), power: 1.3 })
    grass(l, 26000, { root: '#362408', tip: '#b88c38', dry: '#986430', tall: 0.34, wide: 0.03, thru: 0.75 }, { near: 22, far: 75, h, ok: clear, power: 1.1, seed: 8 })
    plumes(l, 420, { stalk: '#806020', head: '#f4d09c', tall: 1.05 }, { near: 3.6, far: 36, h, seed: 5, power: 1.1, ok: (x, z) => clear(x, z) && off(x, z) && fbm(x * 0.22 + 9, z * 0.22, 2) > 0.1 })
    // the ones right in front of us, left and right
    plumes(l, 90, { stalk: '#64481c', head: '#ecc48c', tall: 1.15 }, { near: 2.6, far: 7, h, seed: 12, power: 1, ok: (x) => Math.abs(x) > 1.7 })

    const stone = rock(l, { rock: '#8a7a70', dark: '#2c2430', grow: '#6e5c28', growAt: 0.8, scale: 4, bump: 1.2, rim: 1.2 })
    for (const [x, z, s] of [[-3.8, -8, 0.5], [-3, -7.6, 0.24], [3.2, -13, 0.55], [TX - 1.6, TZ + 1.2, 0.5], [TX + 2.1, TZ + 0.6, 0.35]] as const) l.many(boulder(5), stone, [place([x, h(x, z) + s * 0.2, z], x * 2.1, s)], { cast: true })

    l.shadow([2, 1, -20], 22)
    flakes(l, 260, { kind: 'mote', a: '#ffd890', box: [22, 6, 24], at: [0, 2.4, -13], size: 0.016, fall: -0.04, drift: 0.55, power: 1.4 })
    flakes(l, 90, { kind: 'leaf', a: '#e0b050', b: '#a86c24', box: [18, 6, 18], at: [1, 3, -14], size: 0.045, fall: 0.12, drift: 1 })
    flakes(l, 30, { kind: 'mote', a: '#ffe4a8', box: [6, 3, 3], at: [0, 2, -2.2], size: 0.018, fall: -0.02, drift: 0.4, blur: 0.5, power: 1.2 })
  },
}
export default scene
