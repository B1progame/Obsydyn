// A green valley just after rain: a soft rainbow opposite the low sun, sheep, stone walls, a river and drifting cloud shadows.
import { ConeGeometry, SphereGeometry, Vector3, type Mesh, type ShaderMaterial } from 'three'
import { boulder, fbm, field, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type V3 } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grass, grow, mist, place, spray, strew, wood } from '../../app/src/lib/land/plants'
import { contact, hide, sheep } from './parts/animals'

const river = (z: number) => -4 + Math.sin(z * 0.045 + 0.6) * 9 + Math.sin(z * 0.013) * 12 * smooth(-30, -120, z)
const h = (x: number, z: number) => {
  const d = Math.abs(x - river(z)), wide = 3 + fbm(z * 0.09, 3, 2) * 1.2
  const bank = -0.7 + 1.15 * smooth(wide - 1.6, wide + 1.4, d)
  const side = Math.pow(smooth(9, 95, d), 1.25) * (15 + 9 * fbm(x * 0.012, z * 0.012, 3)) * smooth(-290, -150, z)
  const roll = (fbm(x * 0.045 + 3, z * 0.045, 4) * 1.7 + 0.6) * smooth(wide, wide + 9, d)
  const knoll = 5.2 * smooth(-34, -2, z) * smooth(river(z) + 3, river(z) + 20, x) // the rise we stand on
  const craggy = (ridged(x * 0.05, z * 0.05, 4) - 0.4) * 3.2 * smooth(12, 40, d) + fbm(x * 0.3, z * 0.3, 3) * 0.22 * smooth(wide, wide + 3, d)
  return bank + side + Math.max(0, roll) + knoll + craggy
}

/** The shadows of clouds pass over whatever wears this. */
const SHADE = 'float cs=smoothstep(.43,.6,fb(vW.xz*.019+vec2(uT*.027,uT*.009)+5.1)*.85+vn(vW.xz*.09+uT*.1)*.15); c*=mix(vec3(.36,.45,.62),vec3(1.18,1.11,.96),cs);\n'
const cloudy = <T extends Mesh>(x: T): T => {
  const m = x.material as ShaderMaterial
  if (!m.fragmentShader.includes('float cs=')) m.fragmentShader = m.fragmentShader.replace('c=air(c,vW);', SHADE + 'c=air(c,vW);')
  return x
}

const scene: Build = {
  look: {
    sun: [-0.36, 0.38, 0.86], sunCol: '#ffd9a0', sunPow: 3.5, disc: 0, glow: '#fff0d0', glowPow: 0,
    top: '#3a536e', mid: '#728a9c', hor: '#b4bfc0', sky: '#9ab4c8', ground: '#4a5a28', amb: 0.62,
    haze: [0.0017, 0.02, 0, 0.9], clouds: 0, cloudCol: '#e4e2dc', cloudDark: '#35465c', cloudScale: 1.3,
    exposure: 1.1, dark: '#16303a', light: '#fff0cc', tint: 0.22, sat: 0.9, contrast: 1.28, bloom: 0.22, rays: 0, vignette: 0.42,
  },
  shot: { from: [0, 11.5, 2], to: [0, 12.6, -50], fov: 45, sway: [0.35, 0.08, 0.1] },
  make(l: Land) {
    // broken rain clouds: lumpy heads, grey bellies, ragged rims
    l.sky(`{ vec2 p=d.xz/(up+.22)*1.5+vec2(uT*.006,0.); vec2 q=vec2(fb(p*1.3+3.),fb(p*1.3+11.));
#define DEN(v) (fb(v*.9+q*1.1)*.62+fb(v*3.1+q*2.)*.27+fb(v*11.)*.11)
float f=DEN(p), g=DEN((p*.93)); float a=smoothstep(.43,.66,f)*smoothstep(.0,.07,up); float lit_=clamp(.55+(g-f)*5.-(f-.55)*1.3,0.,1.);
vec3 cc=mix(vec3(.10,.145,.22),vec3(.74,.72,.69),lit_); cc=mix(cc,skyBase(d),smoothstep(.2,.0,up)*.6); c=mix(c,cc,a*.93);
c+=vec3(.05)*smoothstep(.3,.55,fb(p*vec2(.6,2.4)+7.))*(1.-a)*smoothstep(.0,.2,up); }`)
    // the fells: three ranges behind each other
    const fell = rock(l, { rock: '#77736b', dark: '#2b3033', grow: '#4a5a2e', growAt: 0.74, scale: 0.05, bump: 3.2, rim: 0.15, extra: 'c=mix(c,vec3(.115,.07,.035),smoothstep(.48,.68,fb(vW.xz*.02+4.+a))*gr*.85); c=mix(c,vec3(.02,.045,.016),smoothstep(.56,.66,fb(vW.xz*.035+17.+b))*gr*.8*step(vW.y,60.));' })
    for (const [z, D, H, seed, w, cx] of [[-350, 80, 52, 3.1, 460, -40], [-620, 150, 120, 8.4, 850, 60], [-1150, 300, 250, 1.7, 1700, 0]] as const) {
      cloudy(l.add(field(cx - w, cx + w, z - D, z + D, l.q ? 300 : 150, 56, (x, y) => {
        const d = Math.min(1, Math.abs(y - z - D * 0.35 * fbm(x / D, seed, 3)) / D)
        const crest = 0.25 + 1.0 * ridged(x / (D * 2.2) + seed, seed * 0.4, 4) + 0.12 * fbm(x / (D * 0.4), seed, 3)
        const gully = ridged(x / (D * 0.35) + seed, y / (D * 0.8), 4) - 0.45
        const notch = 1 - 0.6 * Math.exp(-(((x - river(-200)) / (w * 0.22)) ** 2))
        const crag = ridged(x / (D * 0.11) + seed, y / (D * 0.16), 4) - 0.4
        return -8 + H * smooth(0, 1, 1 - d) * (crest + 0.3 * gully + 0.09 * crag) * notch + 9 * (1 - d)
      }), fell))
    }
    const meadow = l.mat({ frag: `float a=fb(vW.xz*.06),b=fb(vW.xz*.45+a*3.),f=vn(vW.xz*6.)*.6+vn(vW.xz*17.)*.4; c=mix(vec3(.030,.062,.016),vec3(.092,.145,.033),smoothstep(.3,.7,a*.6+b*.5));
c=mix(c,vec3(.17,.15,.058),smoothstep(.5,.72,fb(vW.xz*.11+9.+b))*.85); c=mix(c,vec3(.085,.052,.024),smoothstep(.6,.74,fb(vW.xz*.05+31.+a*2.))*.8);
float st=smoothstep(.34,.2,n.y+(b-.5)*.25); c=mix(c,vec3(.11,.105,.095)*(.6+.8*fb(vec2(vW.x+vW.z,vW.y*3.)*.6)),st); c*=.62+.76*f;
float wet=smoothstep(.45,.02,vW.y); c=mix(c,vec3(.035,.035,.026),wet); vec3 nn=bend(n,vW.xz*1.1,1.6); c=lit(c,nn,vW,.25,0.); vec3 V=normalize(cameraPosition-vW); c+=vec3(.10,.14,.17)*wet*pow(1.-max(V.y,0.),3.);` })
    cloudy(l.add(field(-230, 230, -300, 4, 300, 300, h, 1.45), meadow))

    l.sea(0, { deep: '#0c2a2c', wave: 0.35, scale: 1.6, size: 700, mirror: 1, glint: 0 })

    // dry stone walls that climb the sides
    const stone = rock(l, { rock: '#726e64', dark: '#2a2a27', grow: '#44541f', growAt: 0.74, scale: 1.8, bump: 3, rim: 0.2 })
    const r = rand(5), walls: ReturnType<typeof place>[][] = [[], [], []]
    const wall = (pts: [number, number][], tall = 3) => {
      for (let s = 0; s < pts.length - 1; s++) {
        const [ax, az] = pts[s], [bx, bz] = pts[s + 1], len = Math.hypot(bx - ax, bz - az), turn = -Math.atan2(bz - az, bx - ax)
        for (let j = 0; j < tall; j++) for (let t = r() * 0.3; t < len; t += 0.3 + r() * 0.2) {
          if (j > 1 && fbm(t * 0.35 + ax, az, 2) < -0.12) continue
          const k = t / len, x = ax + (bx - ax) * k + (r() - 0.5) * 0.08, z = az + (bz - az) * k + (r() - 0.5) * 0.08, g = h(x, z)
          if (g < 0.2) continue
          walls[(r() * 3) | 0].push(place([x, g + 0.08 + j * 0.25, z], turn + (r() - 0.5) * 0.4, [0.2 + r() * 0.2, 0.13 + r() * 0.12, 0.18 + r() * 0.1]))
        }
      }
    }
    wall([[6, -37], [15, -39], [26, -36], [40, -41], [58, -40]], 4)
    wall([[26, -36], [30, -54], [27, -76], [38, -102]])
    wall([[river(-52) - 6, -52], [-28, -49], [-42, -55], [-66, -52]], 4)
    wall([[-28, -49], [-33, -72], [-52, -96], [-60, -128]])
    wall([[river(-88) + 6, -88], [20, -93], [45, -86], [75, -92]])
    walls.forEach((w, i) => cloudy(l.many(boulder(i * 3 + 1, 0.85, 9), stone, w, { cast: true })))

    // trees along the water and in the folds
    const trunk = bark(l, '#4a3c2c', '#181410', 0.6), leaves = spray('leaf', 5)
    const tree = (x: number, z: number, tall: number, seed: number, big = 0.34) => {
      const t = grow({ seed, tall: tall * 0.48, thick: tall * 0.034, levels: 3, wide: 1.1, rise: 0.08, bends: 0.4 }), at: V3 = [x, h(x, z) - 0.2, z]
      cloudy(l.many(wood(t, 0.03), trunk, [place(at, seed)], { cast: true }))
      cloudy(crown(l, t.tips, at, seed, 1, { map: leaves, a: seed % 2 ? '#5a7428' : '#43602a', b: '#111e0a', each: 4.2, big: tall * 0.085, spread: tall * 0.085, thru: 0.55, seed }))
    }
    tree(-25, -38, 9, 3); tree(-33, -45, 7, 8, 0.4); tree(17, -66, 7.5, 4); tree(-17, -104, 8, 12, 0.5); tree(44, -74, 7, 9, 0.5); tree(-48, -118, 8, 15, 0.6); tree(34, -135, 8, 6, 0.6)
    // distant copses
    const copse = strew(l, 320, { near: 75, far: 280, h, seed: 21, power: 1, ok: (x, z) => h(x, z) > 0.6 && fbm(x * 0.03 + 4, z * 0.03, 3) > 0.2 })
    const clumps = copse.flatMap(p => [0, 1, 2].map(i => ({ at: new Vector3(p.x + (p.r() - 0.5) * 3.5, h(p.x, p.z) + 0.6 + i * 0.7 + p.r() * 1.2, p.z + (p.r() - 0.5) * 3.5), dir: new Vector3(0, 1, 0) })))
    cloudy(crown(l, clumps, [0, 0, 0], 0, 1, { map: leaves, a: '#47601f', b: '#0b1a08', each: 10, big: 1.9, spread: 1.3, thru: 0.3, seed: 6 }))

    // the flock: standing, grazing and lying, most with dark faces
    const coat = hide(l, 'sheep', { rim: 0.8 })
    const flock: [number, number, number][] = [[7.5, -27, 2.7], [10.5, -30, 0.4], [13.5, -25.5, 3.6], [9, -33.5, 1.2], [17, -32, 5.6], [20, -46, 2.2], [15, -50, 0.3], [11, -47, 4.1], [18.5, -55, 3], [-19, -37, 0.6], [-22, -42, 5.4], [-27, -34, 1.9], [-16, -60, 3.3], [-20, -66, 0.2], [-13, -68, 2.6], [31, -64, 1], [35, -59, 4.4], [8, -76, 2], [13, -81, 5], [-38, -68, 0.9], [-42, -63, 3.9], [24, -108, 1.5], [18, -112, 4], [8.2, -20.5, 0.5], [11.2, -21.5, 3.4]]
    // each kind takes every place in the list that carries its number
    const kinds = [{ pose: 'graze' }, { pose: 'lie' }, { pose: 'stand', face: 'pale' }] as const, pick = [0, 2, 1, 0, 0, 2]
    const feet: [number, number, number, number, number, number][] = []
    kinds.forEach((kind, k) => {
      const at = flock.filter((_, i) => pick[i % pick.length] === k).map(([x, z, a]) => { const y = h(x, z) - 0.04; feet.push([x, y, z, 0.8, 0.5, a]); return place([x, y, z], a, 1.15) })
      cloudy(l.many(sheep({ ...kind, cell: 0.036 }), coat, at, { cast: true }))
    })
    const slope = (x: number, z: number) => new Vector3(h(x - 0.4, z) - h(x + 0.4, z), 0.8, h(x, z - 0.4) - h(x, z + 0.4))
    contact(l, feet, slope, 0.55)

    // rocks by the water
    const rocks = strew(l, 160, { near: 8, far: 120, h, seed: 3, power: 1.2, ok: (x, z) => { const y = h(x, z); return y > -0.25 && y < 0.3 } })
    cloudy(l.many(boulder(7, 0.7, 12), stone, rocks.map(p => { const s = 0.2 + p.r() * p.r() * 0.8; return place([p.x, p.y, p.z], p.r() * 6, [s, s * 0.7, s]) }), { cast: true }))

    const dry = (x: number, z: number) => h(x, z) > 0.22
    cloudy(grass(l, 39000, { root: '#556a26', tip: '#8a9c44', dry: '#b4a86c', tall: 0.2, wide: 0.016 }, { near: 4, far: 48, h, power: 1.25, ok: dry }))
    cloudy(grass(l, 24000, { root: '#50642a', tip: '#80923e', dry: '#a69a5e', tall: 0.25, wide: 0.034 }, { near: 40, far: 110, h, seed: 7, power: 1, ok: dry }))
    const tuft = strew(l, 90, { near: 6, far: 55, h, seed: 41, power: 1.2, ok: (x, z) => dry(x, z) && fbm(x * 0.13 + 8, z * 0.13, 3) > 0.08 })
    const blade = l.mat({ side: 2, frag: 'c=mix(vec3(.02,.04,.008),mix(vec3(.11,.15,.035),vec3(.24,.17,.06),vK),vU.y); c=lit(c,normalize(n+vec3(0.,.6,0.)),vW,.6,0.);', place: 'w.x+=uv.y*uv.y*sin(uT*1.4+sd*30.)*.04;' })
    const rush: ReturnType<typeof place>[] = []
    for (const p of tuft) for (let i = 0; i < 26; i++) { const a = p.r() * 6.283, d = p.r() * 0.35; rush.push(place([p.x + Math.cos(a) * d, p.y - 0.03, p.z + Math.sin(a) * d], a, [0.014, 0.3 + p.r() * 0.35, 0.014], new Vector3(Math.cos(a) * d * 2, 1, Math.sin(a) * d * 2))) }
    cloudy(l.many(new ConeGeometry(1, 1, 3, 1, true).translate(0, 0.5, 0), blade, rush))
    // flowers on the near rise
    const petal = l.mat({ colors: true, frag: 'c=lit(vC,n,vW,.6,0.);' })
    for (const [col, seed, k] of [['#cfcbb8', 31, 420], ['#c9a62c', 37, 260]] as const) {
      const bloom = solid([{ g: rod(0.008, 0.008, 0.3, 4), c: '#3a6a18', at: [0, 0.15, 0] }, { g: new SphereGeometry(1, 7, 4), c: col, at: [0, 0.31, 0], size: [0.032, 0.014, 0.032] }])
      cloudy(l.many(bloom, petal, strew(l, l.n(k), { near: 6, far: 34, h, seed, power: 1.2, ok: (x, z) => dry(x, z) && fbm(x * 0.2 + seed, z * 0.2, 2) > 0.12 }).map(p => place([p.x, p.y, p.z], p.r() * 6, 0.8 + p.r() * 0.5))))
    }

    // the bow: 42 degrees round the point opposite the sun, standing in the rain far beyond the nearer ground
    const bow = l.mat({
      side: 2, add: true, noAir: true, place: 'w+=cameraPosition;',
      frag: `vec3 d=normalize(vW-cameraPosition); float a=degrees(acos(clamp(dot(d,-uSun),-1.,1.)));
float t=(a-40.2)/2.5, u=(53.6-a)/3.2;
#define HUE(x) clamp(vec3(smoothstep(.34,.74,x)+.28*smoothstep(.2,0.,x), 1.-abs(x-.5)*2.5, smoothstep(.66,.24,x)), 0., 1.)
float m=smoothstep(-.25,.25,t)*smoothstep(1.3,.82,t), m2=smoothstep(-.2,.3,u)*smoothstep(1.2,.7,u);
float fade=smoothstep(-.02,.05,d.y)*(.72+.28*fb(d.xy*6.+uT*.012));
c=(HUE(t)*m*.23 + HUE(u)*m2*.035 + vec3(.04,.045,.05)*smoothstep(28.,40.,a)*smoothstep(41.5,39.5,a))*fade*(.75+.25*smoothstep(.35,0.,d.y));`,
    })
    const dome = new SphereGeometry(380, 96, 64)
    l.add(dome, bow, undefined, { order: 6 })

    mist(l, [{ at: [-10, 2, -150], w: 260, h: 10, a: 0.55 }, { at: [50, 8, -260], w: 420, h: 30, a: 0.6 }, { at: [-80, 30, -480], w: 800, h: 70, a: 0.55 }, { at: [120, 60, -850], w: 1700, h: 150, a: 0.55 }])
    l.shadow([0, 0, -50], 75)
    flakes(l, 90, { kind: 'mote', a: '#eaf4ff', b: '#fff2c8', box: [22, 8, 20], at: [2, 11, -11], size: 0.012, fall: 0.35, drift: 0.15, power: 1.1 })
  },
}
export default scene
