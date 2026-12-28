// Evening in the red canyon: walls of layered stone, pillars and a great arch, a river far below mirroring the sky, one old juniper.
import { BufferAttribute, BufferGeometry } from 'three'
import { boulder, fbm, field, noise, rand, rgb, ridged, rock, smooth, type Build, type Land, type V3 } from '../kit'
import { bark, crown, flakes, grass, grow, mist, place, spray, wood } from '../plants'
import { arch, range } from './ocean'

const WATER = -70
const river = (z: number) => 8 + 30 * Math.sin(z * 0.0085 + 0.6) + 14 * Math.sin(z * 0.021 + 2)
// where the great arch stands: a rock fin running out from the right wall
const ARCH = { x: 58, z: -190, turn: -0.42, span: 46, y: -30 }

/** Cliffs and benches: hard layers stand as walls, soft ones lie as slopes. 0 at the water, 1 on the rim. */
function steps(t: number) {
  return 0.07 * smooth(0, 0.05, t) + 0.2 * smooth(0.14, 0.19, t) + 0.08 * smooth(0.19, 0.4, t) + 0.23 * smooth(0.41, 0.46, t) + 0.07 * smooth(0.46, 0.68, t) + 0.3 * smooth(0.7, 0.76, t) + 0.05 * smooth(0.76, 1, t)
}
function ground(x: number, z: number) {
  const flute = ridged(x * 0.035 + 3, z * 0.035, 5), side = x - river(z)
  const d = Math.abs(side) - 15 + fbm(x * 0.018, z * 0.018, 4) * 30 - flute * 17 + 8 - 4 * ridged(x * 0.13, z * 0.13, 3)
  const t = d / (side > 0 ? 100 : 118)
  let h = WATER - 7 + 8 * smooth(-0.04, 0.01, t) + 74 * steps(t) + 1.3 * fbm(x * 0.09, z * 0.09, 3) + 9 * smooth(0.9, 2.4, t) * Math.max(0, fbm(x * 0.006 + 7, z * 0.006, 3))
  // the fin that carries the arch
  const c = Math.cos(ARCH.turn), s = Math.sin(ARCH.turn), u = (x - ARCH.x) * c - (z - ARCH.z) * s, v = (x - ARCH.x) * s + (z - ARCH.z) * c
  const e = Math.max(Math.abs(u) / (ARCH.span * 0.82), Math.abs(v) / 15) + 0.12 * fbm(x * 0.08, z * 0.08, 4)
  h = Math.max(h, WATER - 7 + (ARCH.y - WATER + 7) * (0.45 * smooth(1.55, 1.3, e) + 0.55 * smooth(1.12, 1.0, e)))
  return h
}

/** The layered red stone, the same everywhere: the bands run level through walls, pillars and arch. */
function strata(l: Land, o: { pale?: number } = {}) {
  return l.mat({
    decl: 'uniform vec3 cA,cB,cC,cD,cS,cG;',
    uniforms: { cA: { value: rgb('#a84e30') }, cB: { value: rgb('#6e2c22') }, cC: { value: rgb('#c87e4c') }, cD: { value: rgb('#cfa27c') }, cS: { value: rgb('#9a6a48') }, cG: { value: rgb('#5c6438') } },
    frag: /* glsl */`float w=fb(vW.xz*.035)*3.2+fb(vW.xz*.2)*.7, y=vW.y+w;
float a=vn(vec2(y*.16,3.)), b=vn(vec2(y*.55,11.)), t=vn(vec2(y*1.9,23.));
vec3 st=mix(cB,cA,smoothstep(.25,.55,a)); st=mix(st,cC,smoothstep(.55,.75,a+(b-.5)*.5)); st=mix(st,cD,smoothstep(.72,.86,vn(vec2(y*.11,41.)))*.6);
st*=.72+.5*t; st*=mix(.62,1.,smoothstep(.22,.34,b));
// desert varnish running down the cliffs, grit
float run=smoothstep(.5,.8,vn(vec2((vW.x+vW.z*.7)*.42,y*.035))); st*=1.-.42*run*smoothstep(.75,.3,n.y)*smoothstep(14.,40.,distance(vW,cameraPosition));
float g=fb(vW.xz*.6+vW.y*.4); g=mix(g,.5,smoothstep(200.,800.,distance(vW,cameraPosition))); st*=.78+.45*g;
vec3 nn=bend(n,vec2(vW.x+vW.z*.6,vW.y*1.4)*.5,1.1);
// close to the camera: cracks and grit a hand wide
float close=smoothstep(34.,14.,distance(vW,cameraPosition));
if(close>0.){ vec2 q=vec2(vW.x+vW.z*.5,vW.y+vW.z*.7); nn=bend(nn,q*3.2,1.6*close); float k=abs(fb(q*1.3+fb(q*.6)*2.)-.5); st*=mix(1.,.45+.55*smoothstep(.0,.05,k),close); st*=mix(1.,.65+.7*vn(q*14.),close*.6); }
float flatness=smoothstep(.78,.95,n.y);
vec3 soil=mix(cS,cA,fb(vW.xz*.05))*(.75+.4*vn(vW.xz*1.4)); soil*=mix(1.,.55+.9*vn(vW.xz*11.),close*.7)*mix(1.,.7+.6*fb(vW.xz*3.),close);
soil=mix(soil,cG*(.6+.7*vn(vW.xz*2.6)),smoothstep(.62,.74,fb(vW.xz*.22+9.))*step(${(WATER + 1).toFixed(1)},vW.y)*.9);
c=mix(st,soil,flatness);
c*=mix(.45,1.,smoothstep(.0,3.,vW.y-(${WATER.toFixed(1)})));
c=mix(c,c*vec3(1.1,1.02,.95),${(o.pale ?? 0).toFixed(2)});
c=lit(c,nn,vW,0.,.35);`,
  })
}

/** A pillar left standing: its waist and ledges follow the hard and soft layers. */
function pillar(seed: number, high: number, r0: number, r1: number): BufferGeometry {
  const A = 70, K = 48, P: number[] = [], I: number[] = [], U: number[] = []
  for (let j = 0; j <= A; j++) {
    const v = j / A, y = v * high, ledge = smooth(-0.1, 0.25, noise(y * 0.17 + seed * 3, 0.5)) * 0.3 + smooth(-0.1, 0.2, noise(y * 0.65 + seed, 1.5)) * 0.12
    const R = (r0 + (r1 - r0) * Math.pow(v, 0.8)) * (0.84 + ledge * 0.7) * (1 + 0.8 * Math.pow(1 - v, 3)) * (1 + 0.1 * smooth(0.88, 0.93, v)) * (1 - 0.3 * smooth(0.95, 1, v))
    for (let k = 0; k <= K; k++) {
      const a = k / K * Math.PI * 2, cx = Math.cos(a), cz = Math.sin(a)
      const r = j === A ? 0.01 : R * (1 + 0.65 * fbm(cx * 1.3 + seed, cz * 1.3 + y * 0.045, 3) - 0.34 * smooth(0.5, 0.95, ridged(cx * 2.4 + seed * 5, cz * 2.4 + y * 0.015, 3)) + 0.09 * fbm(cx * 6 + y * 0.2, cz * 6, 3))
      P.push(cx * r, y + (j === A ? -0.6 : 0) + 0.8 * noise(cx * 2 + seed, cz * 2) * smooth(0.9, 1, v), cz * r); U.push(k / K, v)
      if (j < A && k < K) { const o = j * (K + 1) + k, n = o + K + 1; I.push(o, n, o + 1, o + 1, n, n + 1) }
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

/** A far line of table mountains. */
function mesas(l: Land, z: number, high: number, seed: number, m: ReturnType<typeof strata>) {
  const g = field(-1500, 1500, z - 160, z + 160, l.q ? 360 : 240, 48, (x, zz) => {
    const k = Math.max(0, 1 - ((zz - z) / 160) ** 2), f = fbm(x * 0.0052 + seed, zz * 0.006, 4) + 0.07 * ridged(x * 0.03, zz * 0.03, 3) - 0.04
    return -40 + k * high * (0.3 * smooth(-0.3, 0.1, f) + 0.45 * smooth(-0.02, 0.05, f) + 0.25 * smooth(0.17, 0.21, f)) - 14 * (1 - k)
  })
  l.add(g, m, undefined, { cast: false })
}

const scene: Build = {
  look: {
    sun: [-0.82, 0.34, -0.46], sunCol: '#ffb069', sunPow: 3.6, disc: 0.02, glow: '#ffb070', glowPow: 0.7,
    top: '#2c4f96', mid: '#8f9ac6', hor: '#f4bd90', sky: '#8f9ed8', ground: '#8a4434', amb: 0.66,
    haze: [0.00085, 0.012, WATER, 0.9], clouds: 0.52, cloudCol: '#ffd0a8', cloudDark: '#8d7aa8', cloudScale: 0.9,
    exposure: 0.95, dark: '#30285a', light: '#ffd4a0', tint: 0.28, sat: 0.98, contrast: 1.34, bloom: 0.3, rays: 0.2, vignette: 0.4,
  },
  shot: { from: [0, 6, 12], to: [1, -8, -130], fov: 40, sway: [0.5, 0.15, 0.2] },
  make(l) {
    l.sky()
    l.sea(WATER, { deep: '#123a34', wave: 0.28, scale: 0.5, mirror: 1, glint: 0.6 })

    // the canyon itself: a fan of ground, fine in front
    const g = field(-1, 1, -1, 0, l.q ? 480 : 320, l.q ? 540 : 360, () => 0), p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = -p.getZ(i), d = v * 190 + Math.pow(v, 3) * 1100, x = u * (110 + d * 0.85), z = -4 - d
      p.setXYZ(i, x, ground(x, z), z)
    }
    g.computeVertexNormals()
    const stone = strata(l)
    l.add(g, stone, undefined, { cast: true })

    // pillars standing free in the canyon, each on its own footing
    for (const [dx, z, top, r0, r1, seed] of [[-13, -150, -6, 8, 4.6, 1.3], [-25, -176, -20, 6, 3.4, 4.1], [20, -300, 2, 13, 8, 2.2], [-34, -390, -8, 10, 6, 6.6], [6, -560, -4, 16, 10, 8.4], [-60, -128, -14, 7, 4, 3.3]]) {
      const x = river(z) + dx, base = ground(x, z) - 4
      l.add(pillar(seed, top - base, r0, r1), stone, [x, base, z], { cast: true })
    }
    const a = l.add(arch(6.4, ARCH.span, 30, 3.4), stone, [ARCH.x, ARCH.y - 1.5, ARCH.z], { cast: true }); a.rotation.y = ARCH.turn; a.updateMatrix()
    // fallen blocks along the water
    const r = rand(17), blocks = []
    for (let i = 0; i < 150; i++) {
      const z = -30 - r() * 420, side = r() < 0.5 ? -1 : 1, x = river(z) + side * (9 + r() * 22), y = ground(x, z), s = 0.7 + r() * r() * 3.6
      if (y > WATER - 1 && y < WATER + 24) blocks.push(place([x, y + s * 0.1, z], r() * 6, s))
    }
    l.many(boulder(5, 0.75, 16), stone, blocks, { cast: true })

    mesas(l, -900, 100, 3.1, strata(l, { pale: 0.3 })); mesas(l, -1450, 150, 8.7, stone)
    const blue = rock(l, { rock: '#6a5878', dark: '#2c2444', scale: 0.02, bump: 1.6, rim: 0.3 })
    range(l, blue, { x0: -2600, x1: 2600, z: -2700, depth: 420, high: 260, base: -40, seed: 5.5, nx: 340, nz: 48 })
    mist(l, [{ at: [10, -52, -260], w: 300, h: 26, a: 0.6 }, { at: [-20, -44, -520], w: 700, h: 50, a: 0.7 }, { at: [0, -20, -1150], w: 2400, h: 90, a: 0.6 }], '#d99a86')

    // the rim we stand on
    const lip = (x: number) => 15 + 3.5 * fbm(x * 0.13 + 2, 4, 3) - 5 * Math.exp(-((x + 1) ** 2) / 30) + 3 * Math.exp(-((x - 8) ** 2) / 18)
    const h = (x: number, z: number) => {
      const d = 12 - z, over = Math.max(0, d - lip(x) - 1.2 * fbm(x * 0.7, z * 0.7, 3))
      return 0.5 * fbm(x * 0.2, z * 0.2, 4) + 0.14 * fbm(x * 1.2, z * 1.2, 3) + 2.6 * Math.exp(-((x - 9) ** 2 + (z + 3) ** 2) / 20) + 4.2 * Math.exp(-((x + 12) ** 2 + (z + 2) ** 2) / 22) - 0.06 * d
        - Math.min(40, Math.floor(over * 0.8) * 2.2 + 3 * over * over)
    }
    l.add(field(-24, 24, -16, 14, 260, 200, h), stone, undefined, { cast: true })
    l.many(boulder(2, 0.6, 30), stone, ([[-8.4, -2, 0.9], [-9.6, 0, 1.3], [-5.5, -2.6, 0.35], [9.6, -5.6, 0.8], [6.2, -3, 0.3], [11.5, -2, 1.4], [-2.4, -1, 0.2], [3.1, 0.5, 0.26], [-11, -2.5, 1.5], [-12.6, -1, 1], [-9.8, -3.6, 0.6], [7.4, -3.2, 0.55], [8.2, -1.4, 0.4]] as V3[]).map(([x, z, s]) => place([x, h(x, z) + s * 0.12, z], x * 3, s)), { cast: true })
    const on = (x: number, z: number) => h(x, z) > -0.9 && fbm(x * 0.4 + 5, z * 0.4, 3) > 0.05
    grass(l, 9000, { root: '#2a1c10', tip: '#b08c4a', dry: '#7c7a44', tall: 0.34, wide: 0.011, thru: 1 }, { near: 4, far: 22, h, ok: on, power: 1.1 })

    // the old juniper, rooted in a crack on the right
    const jx = 9.1, jz = -3.2, at: V3 = [jx, h(jx, jz) - 0.15, jz]
    const t = grow({ seed: 31, tall: 2.5, thick: 0.36, levels: 4, bends: 0.95, rise: 0.02, wide: 1.15, kids: 4, lean: [-0.3, 1, 0.05] })
    l.many(wood(t, 0.006), bark(l, '#8a6a56', '#22130f', 1.3), [place(at, 0.5, 1.15)], { cast: true })
    crown(l, t.tips, at, 0.5, 1.15, { map: spray('needle', 4), a: '#6f8a68', b: '#0f2018', each: 10, big: 0.34, spread: 0.3, thru: 0.8 })

    l.shadow([0, -30, -170], 230, l.q ? 4096 : 2048)
    flakes(l, 260, { kind: 'mote', a: '#ffcf9a', box: [30, 12, 26], at: [0, 2, -12], size: 0.018, fall: -0.03, drift: 0.5, power: 1.2, blur: 0.45 })
  },
}
export default scene
