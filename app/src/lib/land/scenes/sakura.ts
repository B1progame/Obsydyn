// Spring: an old cherry tree on a mountain ridge high over a sea full of islands; a red gate, a pagoda in the mist.
import { box, fbm, field, paint, peak, ridged, rock, rod, roof, smooth, solid, boulder, type Build, type Land, type Part } from '../kit'
import { bark, crown, flakes, grass, grow, mist, place, plumes, spray, wood } from '../plants'

const SEA = -70
const h = (x: number, z: number) => {
  const d = -z
  return 0.16 * fbm(x * 0.22, z * 0.22, 4) + 0.02 * fbm(x * 1.3, z * 1.3, 3) + 0.0085 * Math.max(0, x + 1) ** 2.1 - 0.05 * Math.max(0, -x - 5) ** 1.3 + 1.05 * Math.exp(-((x + 3.6) ** 2 + (z + 12.5) ** 2) / 7) - 0.035 * d
    - 0.012 * Math.max(0, d - 9 - x * 0.25) ** 2 - 60 * smooth(17, 42, d - Math.max(0, x) * 0.5)
}
export function gate(l: Land, x: number, z: number, y: number, turn: number, size: number) {
  const R = '#b3201c', D = '#1c1518', p: Part[] = [
    ...[-1, 1].flatMap(s => [{ g: rod(0.13, 0.16, 3.7), c: R, at: [s * 1.42, 1.85, 0] as [number, number, number], turn: [0, 0, s * 0.035] as [number, number, number] }, { g: rod(0.2, 0.23, 0.34), c: D, at: [s * 1.48, 0.12, 0] as [number, number, number] }]),
    { g: box(3.9, 0.21, 0.17), c: R, at: [0, 2.82, 0] }, { g: box(0.26, 0.56, 0.13), c: R, at: [0, 3.2, 0] }, { g: box(0.36, 0.5, 0.05), c: D, at: [0, 3.2, 0.09] },
  ]
  // the two top beams, swung upwards at the ends
  for (let i = 0; i < 24; i++) { const u = (i + 0.5) / 12 - 1, up = 0.2 * Math.abs(u) ** 2.6, a = Math.sign(u) * Math.atan(0.2 * 2.6 * Math.abs(u) ** 1.6 / 2.35)
    p.push({ g: box(0.205, 0.2, 0.24), c: R, at: [u * 2.2, 3.6 + up, 0], turn: [0, 0, a] }, { g: box(0.225, 0.15, 0.4), c: D, at: [u * 2.4, 3.78 + up * 1.1, 0], turn: [0, 0, a] }) }
  const m = l.add(solid(p), paint(l, { wear: 0.45, scale: 3, rim: 1.1 }), [x, y, z], { cast: true })
  m.rotation.y = turn; m.scale.setScalar(size); m.updateMatrix(); return m
}
export function pagoda(l: Land, at: [number, number, number], size: number, floors = 5, c = { wall: '#6d2b2a', roof: '#26222e', gold: '#c99a4a' }) {
  const p: Part[] = [{ g: box(7.4, 5, 7.4), c: '#5a5560', at: [0, -1.7, 0] }, { g: box(8.2, 0.3, 8.2), c: '#6b6570', at: [0, 0.75, 0] }]
  for (let i = 0; i < floors; i++) { const w = 4.6 - i * 0.55, y = 0.8 + i * 2.7; p.push({ g: box(w, 1.9, w), c: c.wall, at: [0, y + 0.95, 0] }, { g: box(w + 1, 0.14, w + 1), c: c.wall, at: [0, y + 0.07, 0] }, { g: roof(w + 3, 1.25, 0.34), c: c.roof, at: [0, y + 1.75, 0] }, { g: box(w + 1.5, 0.16, w + 1.5), c: c.gold, at: [0, y + 1.78, 0] })
    for (const s of [0, 1, 2, 3]) { const a = s * Math.PI / 2, f = (u: number, v: number): [number, number, number] => [Math.cos(a) * u + Math.sin(a) * v, 0, -Math.sin(a) * u + Math.cos(a) * v]
      for (const u of [-1, -0.36, 0.36, 1]) { const q = f(u * w / 2, w / 2 + 0.03); p.push({ g: box(0.16, 1.9, 0.16), c: c.gold, at: [q[0], y + 0.95, q[2]], turn: [0, a, 0] }) }
      for (const u of [-0.68, 0, 0.68]) { const q = f(u * w / 2, w / 2 + 0.02); p.push({ g: box(w * 0.2, u || i ? 0.85 : 1.55, 0.08), c: '#e9c58c', at: [q[0], y + (u || i ? 1.1 : 0.85), q[2]], turn: [0, a, 0] }) }
      const q = f(0, w / 2 + 0.46); p.push({ g: box(w + 0.95, 0.07, 0.07), c: c.gold, at: [q[0], y + 0.6, q[2]], turn: [0, a, 0] }) } }
  p.push({ g: rod(0.06, 0.12, 4), c: c.gold, at: [0, 0.8 + floors * 2.7 + 1.9, 0] })
  for (let i = 0; i < 6; i++) p.push({ g: rod(0.42 - i * 0.05, 0.42 - i * 0.05, 0.08), c: c.gold, at: [0, 0.8 + floors * 2.7 + 1 + i * 0.4, 0] })
  const m = l.add(solid(p), paint(l, { wear: 0.3, scale: 1.2, rim: 1.2 }), at); m.scale.setScalar(size); m.updateMatrix(); return m
}

const scene: Build = {
  look: {
    sun: [0.0, 0.17, -1], sunCol: '#ffc09a', sunPow: 3.1, disc: 0.05, glow: '#ff9a80', glowPow: 0.7,
    top: '#6f74a8', mid: '#c79bb0', hor: '#efb9ab', sky: '#cdbcd2', ground: '#7a5a52', amb: 0.72,
    haze: [0.00062, 0.0042, SEA, 0.95], clouds: 0.52, cloudCol: '#ffd9cc', cloudDark: '#a583ac', cloudScale: 0.8,
    exposure: 0.92, dark: '#3a3560', light: '#ffdcc4', tint: 0.3, sat: 1.06, contrast: 1.35, bloom: 0.3, rays: 0.42, vignette: 0.42,
  },
  shot: { from: [0.3, 1.95, 1], to: [0.1, 1.72, -12], fov: 37, sway: [0.28, 0.07, 0.1] },
  make(l) {
    l.sky()
    l.sea(SEA, { deep: '#3b4f7c', wave: 0.8, scale: 0.45, glint: 0.8 })
    const cliff = rock(l, { rock: '#8b7480', dark: '#3b3044', grow: '#4c6350', growAt: 0.7, scale: 0.085, bump: 2.4, rim: 0.22 })
    const far = rock(l, { rock: '#8d7c90', dark: '#4a3f5c', snow: '#f3dfe0', snowAt: SEA + 520, scale: 0.02, bump: 2, rim: 0.2 })
    peak(l, cliff, [-255, SEA, -620], 185, 165, 1.3, { steep: 1.15, rough: 2.6 }); peak(l, cliff, [290, SEA, -690], 200, 190, 4.1, { steep: 1.1, rough: 2.4 })
    peak(l, cliff, [190, SEA, -1250], 240, 200, 7.7, { steep: 1.2 }); peak(l, cliff, [-520, SEA, -1150], 330, 330, 2.9, { steep: 1.15 }); peak(l, cliff, [-130, SEA, -2300], 420, 330, 5.2, { steep: 1.3 }); peak(l, cliff, [620, SEA, -1600], 460, 440, 8.4, { steep: 1.2 })
    peak(l, cliff, [-72, SEA, -300], 14, 36, 3.3, { steep: 0.55, n: 50 }); peak(l, cliff, [52, SEA, -270], 11, 27, 6.1, { steep: 0.55, n: 50 }); peak(l, cliff, [66, SEA, -285], 7, 17, 9.1, { steep: 0.55, n: 40 })
    // three long ranges on the far shore, each paler than the one before
    for (const [z, H, seed, w] of [[-3000, 700, 1.7, 3600], [-4300, 1250, 6.3, 5200], [-5500, 1900, 11.9, 6600]] as const) l.add(field(-w, w, z - 700, z + 700, l.q ? 300 : 150, 46, (x, y) => { const v = 1 - Math.abs(y - z) / 700, s = smooth(0, 1, v); return SEA - 30 + H * s * (0.22 + 0.78 * ridged(x / 1150 + seed, y / 900 + seed, 6)) * (0.62 + 0.5 * fbm(x / 2300 + seed, seed, 3)) }), far)
    const isle = [-14, SEA, -420] as [number, number, number]
    peak(l, cliff, isle, 58, 50, 12.2, { steep: 0.8, crest: 0.35 }); pagoda(l, [isle[0] - 2, SEA + 38, isle[2] + 6], 3.1)
    mist(l, [{ at: [-190, SEA + 18, -380], w: 460, h: 46, a: 0.7 }, { at: [170, SEA + 18, -410], w: 420, h: 44, a: 0.75 }, { at: [0, SEA + 36, -760], w: 1300, h: 90, a: 0.8 }, { at: [300, SEA + 60, -1350], w: 1900, h: 150, a: 0.75 }, { at: [0, SEA + 130, -2500], w: 5200, h: 330, a: 0.9 }])

    const turf = l.mat({ frag: 'float a=fb(vW.xz*.9),b=vn(vW.xz*.32)*.6+vn(vW.xz*1.7)*.4; c=mix(vec3(.028,.045,.014),mix(vec3(.10,.125,.03),vec3(.19,.15,.05),smoothstep(.4,.75,b)),.35+.5*a); c=lit(c,mix(n,vec3(0.,1.,0.),.3),vW,.4,0.);' })
    l.add(field(-34, 40, -46, 5, 150, 130, h, 0.8), turf, undefined, { cast: false })
    gate(l, -3.6, -12.5, h(-3.6, -12.5) - 0.12, 0.12, 0.82)
    const stone = rock(l, { rock: '#7d7684', dark: '#2e2937', grow: '#54612f', growAt: 0.75, scale: 6, bump: 1.2, rim: 0.9 })
    l.many(boulder(2), stone, [place([-6.4, h(-6.4, -10.5) + 0.05, -10.5], 0.4, 0.75), place([-7.4, h(-7.4, -11) + 0.02, -11], 2, 0.5), place([1.5, h(1.5, -11.4) + 0.02, -11.4], 1, 0.34), place([2.05, h(2.05, -11.6), -11.6], 3, 0.2), place([5.9, h(5.9, -8.1) + 0.05, -8.1], 4, 0.42)], { cast: true })

    const tx = 5.0, tz = -10.2, t = grow({ seed: 21, tall: 2.35, thick: 0.25, levels: 5, bends: 0.55, rise: 0.03, wide: 1.15, lean: [-0.2, 1, 0.12], kids: 4 }), at = [tx, h(tx, tz) - 0.08, tz] as [number, number, number]
    l.many(wood(t, 0.007), bark(l, '#6b4a4a', '#1f1420', 1.6), [place(at, 0.6, 1)], { cast: true })
    crown(l, t.tips, at, 0.6, 1, { map: spray('blossom'), a: '#ffe0e6', b: '#ec86a6', each: 9, big: 0.3, spread: 0.42, thru: 1 })

    const on = (x: number, z: number) => h(x, z) > -5
    grass(l, 95000, { root: '#1a2c10', tip: '#66923a', dry: '#9c9a46', tall: 0.3, wide: 0.016 }, { near: 1.1, far: 24, h, ok: on, power: 1.35 })
    plumes(l, 230, { stalk: '#7d7440', head: '#eebfa8', tall: 0.85 }, { near: 3.4, far: 20, h, seed: 5, power: 1, ok: (x, z) => on(x, z) && fbm(x * 0.35 + 9, z * 0.35, 2) > 0.12 && Math.hypot(x - tx, z - tz) > 1 })
    l.shadow([0, 0, -9], 13)
    flakes(l, 420, { kind: 'petal', a: '#ffc4d4', b: '#f58fb0', box: [22, 8, 20], at: [0, 2.6, -11], size: 0.042, fall: 0.32, drift: 0.75 })
    flakes(l, 70, { kind: 'petal', a: '#ffc4d4', b: '#f07fa6', box: [5, 3, 3], at: [0, 2, -2.2], size: 0.028, fall: 0.25, drift: 0.5, blur: 0.4 })
    flakes(l, 9, { kind: 'petal', a: '#f7a5bd', b: '#e86f98', box: [1.5, 1, 0.5], at: [0.3, 1.95, 0.05], size: 0.034, fall: 0.03, drift: 0.05, blur: 0.75, lens: true })
  },
}
export default scene
