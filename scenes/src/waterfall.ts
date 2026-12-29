// A deep green gorge: a tall waterfall into a still pool, mist, mossy rock, light falling from above.
import { BufferAttribute, BufferGeometry, CatmullRomCurve3, DoubleSide, PlaneGeometry, Vector3, Vector4 } from 'three'
import { boulder, fbm, field, rand, ridged, rock, smooth, type Build, type Land } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grass, grow, mist, place, spray, wood, type Grown } from '../../app/src/lib/land/plants'

const FX = 6, LIP = 29, BACK = -70
const path = new CatmullRomCurve3([[-19, 16], [-19, -12], [-23, -34], [-19, -55], [-9, -68], [FX - 5, BACK - 1], [FX + 5, BACK - 1], [18, -65], [27, -47], [21, -27], [23, -6], [25, 16]].map(([x, z]) => new Vector3(x, 0, z)), false, 'centripetal')
/** A point of the gorge wall: `u` along the gorge, `v` from the water to the rim. */
function wall(u: number, v: number): [number, number, number] {
  const p = path.getPointAt(u), t = path.getTangentAt(u), nx = -t.z, nz = t.x, s = u * path.getLength()
  const near = p.z < -55 ? smooth(11, 4, Math.abs(p.x - FX)) : 0
  const top = (33 + 17 * fbm(s * 0.045, 2.2, 4) + 9 * (ridged(s * 0.09, 4.4, 3) - 0.5)) * (1 - near) + LIP * near
  const y = -3 + (top + 3) * v
  const column = ridged(s * 0.11 + fbm(y * 0.1, s * 0.05, 2), y * 0.028, 5) - 0.45
  const step = y / 8 + fbm(s * 0.07, y * 0.02 + 5, 3) * 1.4, ledge = smooth(0.55, 1, step - Math.floor(step))
  const fine = ridged(s * 0.3, y * 0.16, 5) - 0.45, grit = ridged(s * 1.1, y * 0.8, 3) - 0.45
  const out = (column * 6.5 - ledge * 2 + fine * 3.4 + grit * 0.9) * (1 - near * 0.82) + Math.pow(Math.max(0, 1 - y / 6), 2) * 3.5 * (1 - near) - y * 0.13 * (1 - near)
  // nx/nz point into the gorge
  return [p.x + nx * out, y, p.z + nz * out]
}

function walls(nu: number, nv: number): BufferGeometry {
  const P = new Float32Array((nu + 1) * (nv + 3) * 3), I: number[] = []
  let k = 0
  for (let j = 0; j <= nv + 2; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu
    let q = wall(u, Math.min(1, j / nv))
    if (j > nv) { // the rim folds back into the forest above
      const t = path.getTangentAt(u), far = j === nv + 1 ? 4 : 26
      q = [q[0] + t.z * far, q[1] + (j === nv + 1 ? 0.6 : -3), q[2] - t.x * far]
    }
    P[k++] = q[0]; P[k++] = q[1]; P[k++] = q[2]
    if (i < nu && j < nv + 2) { const a = j * (nu + 1) + i, b = a + nu + 1; I.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g
}

/** Falling water: a sheet that leaves the lip and drops in an arc. */
function sheet(width: number, forward: number, dx: number, low = -0.3): BufferGeometry {
  const NX = 20, NY = 50, P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = []
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const v = j / NY, u = i / NX, c = u * 2 - 1
    const back = v < 0.08, f = back ? 0 : (v - 0.08) / 0.92
    const y = back ? LIP + 0.2 : LIP + 0.2 - (LIP + 0.2 - low) * f
    const z = BACK + 0.6 + (back ? -5 * (1 - v / 0.08) : forward * Math.sqrt(f) + 0.5 * (1 - c * c))
    const w = width * (0.75 + 0.55 * f) * (1 + 0.1 * fbm(f * 7, dx, 3))
    P.push(FX + dx + c * w * 0.5, y, z); N.push(c * 0.35, back ? 1 : 0.15, 1); U.push(u, v)
    if (i < NX && j < NY) { const a = j * (NX + 1) + i, b = a + NX + 1; I.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); return g
}

const bank = (x: number, z: number) => {
  const left = smooth(0, -9, x + Math.max(0, -z - 4) * 0.55), right = smooth(5, 12, x - Math.max(0, -z - 4) * 0.4)
  return -1.2 + 5.6 * left + 4.6 * right + fbm(x * 0.35, z * 0.35, 4) * 0.8 - smooth(-12, -22, z) * 4
}

const scene: Build = {
  look: {
    sun: [0.32, 0.78, -0.54], sunCol: '#fff0c4', sunPow: 3, disc: 0, glow: '#fff2c8', glowPow: 0.45,
    top: '#d8f4d8', mid: '#7fbcaa', hor: '#3f7a70', sky: '#8fc4bc', ground: '#1f3a28', amb: 0.62,
    haze: [0.0042, 0.012, 0, 0.82], clouds: 0.35, cloudCol: '#f4fff4', cloudDark: '#a9d4c8',
    exposure: 1.05, dark: '#06302e', light: '#f4f0c0', tint: 0.34, sat: 1.04, contrast: 1.32, bloom: 0.4, rays: 0.25, vignette: 0.55,
  },
  shot: { from: [0, 6.4, 9], to: [1.2, 13.2, -60], fov: 45, sway: [0.35, 0.1, 0.2] },
  make(l: Land) {
    l.sky()
    l.sea(0, { deep: '#052a26', wave: 0.5, scale: 2.2, mirror: 0.8, glint: 0.15, size: 400 })
    const stone = rock(l, {
      rock: '#77817a', dark: '#18261f', grow: '#47661a', growAt: 0.42, scale: 0.62, bump: 3.2, rim: 0.25,
      extra: 'float mo=smoothstep(.5,.72,fb(vec2(vW.x+vW.z,vW.y*1.7)*.11+9.)*.75+fb(vW.xz*.8+vW.y*.6)*.25); c=mix(c,mix(vec3(.018,.055,.008),vec3(.095,.16,.025),b),mo*.92); float wet=smoothstep(9.,1.,abs(vW.x-6.))*step(vW.z,-55.); c*=1.-.45*wet; c*=smoothstep(-.1,1.4,vW.y)*.55+.45; float cr=vn(vec2((vW.x+vW.z)*.5,vW.y*2.6)+fb(vW.xz*.4)*3.); c*=1.-.5*smoothstep(.62,.8,cr)*(1.-mo);',
    })
    l.add(walls(l.q ? 620 : 300, l.q ? 230 : 110), stone, undefined, { cast: true }).material = stone
    // the mountains beyond the lip of the fall
    for (const [z, H, seed] of [[-190, 92, 3.1], [-300, 176, 8.4]] as const) l.add(field(-260, 260, z - 60, z + 60, 200, 40, (x, y) => {
      const d = Math.min(1, Math.abs(y - z) / 60)
      return -5 + H * smooth(0, 1, 1 - d) * (0.6 + 0.4 * ridged(x / 34 + seed, y / 60, 5) + 0.12 * fbm(x / 16, y / 16, 3))
    }), stone)

    const water = l.mat({
      side: DoubleSide, blend: true,
      uniforms: { uK: { value: new Vector4(1, 0, 0, 0) } }, decl: 'uniform vec4 uK;',
      frag: /* glsl */`float u=vU.x,v=vU.y; float f=max(v-.08,0.)/.92; float t=sqrt(f+.015)*3.2-uT*1.35;
float s=vn(vec2(u*26.+sin(t*2.)*.4,t*3.2))*.55+vn(vec2(u*61.,t*7.5))*.3+vn(vec2(u*9.,t*1.7+4.))*.45;
float edge=smoothstep(0.,.24,u+(vn(vec2(t*5.,1.))-.5)*.22)*smoothstep(0.,.24,1.-u+(vn(vec2(t*5.,8.))-.5)*.22);
al=clamp((s-.36+f*.12)*2.1,0.,1.)*edge*(1.-smoothstep(.93,1.,v)*.4)*smoothstep(0.,.05,v);
c=mix(vec3(.18,.42,.42),vec3(.98,1.04,.98),smoothstep(.45,1.,s)); c*=.62+.5*smoothstep(1.,0.,f);`,
    })
    l.add(sheet(8.6, 4.4, 0), water, undefined, { order: 1 })
    l.add(sheet(5.4, 5.6, -0.6), water, undefined, { order: 2 })
    l.add(sheet(2, 2.6, 7.6), water, undefined, { order: 2 })
    // churned water where it lands
    const foam = l.mat({
      blend: true, noDepth: false,
      frag: 'vec2 q=(vW.xz-vec2(6.,-64.))/vec2(13.,9.); float d=length(q); float w=vn(vW.xz*1.3+vec2(0.,-uT*1.2))*.55+vn(vW.xz*3.4-uT*.8)*.45; al=smoothstep(1.,.15,d+(.5-w)*.8)*.95; c=vec3(.7,.86,.8)*(.6+.5*w)+vec3(.1)*sin(d*26.-uT*5.)*(1.-d);',
    })
    const disc = new PlaneGeometry(34, 26); disc.rotateX(-Math.PI / 2)
    l.add(disc, foam, [FX, 0.06, -64], { order: 1 })

    // rocks in and around the pool
    const r = rand(5)
    const at = (x: number, y: number, z: number, s: number, flat = 1) => place([x, y, z], r() * 6.283, [s, s * flat, s])
    l.many(boulder(3, 0.75), stone, [at(-1.5, 0.3, -64, 2.6), at(1, -0.2, -60.5, 1.3), at(13.5, 0.4, -63, 3), at(11, -0.1, -58, 1.2), at(-12, 0.3, -48, 3.4), at(17, 0.4, -40, 3), at(-17, 0.6, -30, 3.2), at(9, -0.15, -33, 1.1), at(-7, -0.2, -26, 1.2)], { cast: true })
    l.many(boulder(8, 0.8), stone, [at(-9.5, bank(-9.5, -6) - 0.1, -6, 2.2), at(-5.4, bank(-5.4, -7) + 0.1, -7, 1.1), at(10.6, bank(10.6, -8) - 0.1, -8, 2), at(6.8, -0.1, -10, 0.9), at(-3.6, -0.15, -12, 0.7), at(13, bank(13, -2), -2, 1.6)], { cast: true })
    l.add(field(-30, 30, -24, 12, 150, 100, bank), stone, undefined, { cast: false })

    // green on the rim and the ledges
    const tips: Grown['tips'] = [], small: Grown['tips'] = []
    for (let i = 0; i < 2600 && tips.length < 900; i++) {
      const u = r(), v = 0.985 + r() * 0.015, q = wall(u, v)
      if (Math.abs(q[0] - FX) < 9 && q[2] < -55) continue
      for (let k = 0; k < 3; k++) tips.push({ at: new Vector3(q[0] + (r() - 0.5) * 3, q[1] + r() * 1.8 - 0.4, q[2] + (r() - 0.5) * 3), dir: new Vector3(0, 1, 0) })
    }
    for (let i = 0; i < 26000 && small.length < 2200; i++) {
      const u = r(), v = 0.06 + r() * 0.86, q = wall(u, v), above = wall(u, v + 0.03)
      if (Math.abs(q[0] - FX) < 7 && q[2] < -55) continue
      // where the wall steps back there is a ledge to grow on
      const lean = Math.hypot(above[0] - q[0], above[2] - q[2])
      if (lean < 0.5 && r() > 0.12) continue
      const t = path.getTangentAt(u)
      small.push({ at: new Vector3(q[0] - t.z * 0.5, q[1] + 0.3, q[2] + t.x * 0.5), dir: new Vector3(0, 1, 0) })
    }
    const leaf = spray('leaf', 4)
    crown(l, tips, [0, 0, 0], 0, 1, { map: leaf, a: '#74a62c', b: '#163c1c', each: 5, big: 1.9, spread: 1.7, thru: 0.9, cast: false })
    crown(l, small, [0, 0, 0], 0, 1, { map: leaf, a: '#98c232', b: '#1a4018', each: 4, big: 1.15, spread: 0.9, thru: 0.9, seed: 3, cast: false })

    // ferns close by and a bough that hangs into the picture
    const ferns: Grown['tips'] = []
    for (let i = 0; i < 700 && ferns.length < 90; i++) {
      const x = -14 + r() * 29, z = -9 + r() * 10, y = bank(x, z)
      if (y < 0.5) continue
      ferns.push({ at: new Vector3(x, y + 0.25, z), dir: new Vector3(0, 1, 0) })
    }
    crown(l, ferns, [0, 0, 0], 0, 1, { map: spray('frond', 6), a: '#a6d23c', b: '#1c4a18', each: 7, big: 1.15, spread: 0.5, thru: 1, seed: 8 })
    grass(l, 14000, { root: '#0c2410', tip: '#5c9432', tall: 0.42, wide: 0.018 }, { near: 5, far: 20, h: bank, power: 1, ok: (x, z) => bank(x, z) > 0.4 })
    const bough = grow({ seed: 12, tall: 6, thick: 0.22, levels: 3, bends: 0.45, rise: -0.02, wide: 1, lean: [0.85, 0.12, -0.15], kids: 4, drop: 1 })
    const from: [number, number, number] = [-15.5, 13, -9]
    l.many(wood(bough, 0.006), bark(l, '#3c4030', '#10140c', 0.8), [place(from)], { cast: true })
    crown(l, bough.tips, from, 0, 1, { map: leaf, a: '#6a9a2c', b: '#0a2412', each: 7, big: 0.55, spread: 0.6, thru: 0.8, seed: 14 })

    // shafts of light slanting down
    const shaft = l.mat({
      side: DoubleSide, add: true, noAir: true,
      frag: 'float x=vU.x*2.-1.; float e=exp(-x*x*5.)*smoothstep(0.,.35,vU.y)*smoothstep(1.,.7,vU.y); float w=.55+.45*vn(vec2(vU.x*7.+vW.z,uT*.25)); c=vec3(.55,.68,.44)*.13*e*w; al=1.;',
    })
    for (const [x, z, w, tilt] of [[-2, -52, 6, 0.52], [7, -44, 3.4, 0.46], [15, -55, 7, 0.5], [-9, -36, 3, 0.56]] as const) {
      const g = new PlaneGeometry(w, 52); g.rotateZ(-tilt)
      l.add(g, shaft, [x + 4, 24, z], { order: 9 })
    }
    mist(l, [{ at: [FX, 3, -61], w: 26, h: 8, a: 0.9 }, { at: [FX - 2, 1.5, -57], w: 32, h: 4, a: 0.6 }, { at: [FX + 4, 7, -66], w: 20, h: 11, a: 0.4 }, { at: [-6, 1.4, -38], w: 34, h: 3.4, a: 0.5 }, { at: [10, 1, -22], w: 24, h: 2.2, a: 0.4 }, { at: [0, 30, -130], w: 220, h: 34, a: 0.8 }], '#9cc8b4')
    l.shadow([0, 14, -40], 48)
    flakes(l, 700, { kind: 'snow', a: '#e8fff4', box: [20, 13, 12], at: [FX, 6, -61], size: 0.07, fall: -0.9, drift: 0.5, blur: 0.5 })
    flakes(l, 220, { kind: 'mote', a: '#e8ff9c', box: [22, 14, 26], at: [2, 8, -18], size: 0.022, fall: 0.06, drift: 0.12, power: 1.4 })
    flakes(l, 14, { kind: 'leaf', a: '#6f9c30', b: '#4a7420', box: [6, 4, 3], at: [0, 6.4, 4], size: 0.05, fall: 0.3, drift: 0.3, blur: 0.5 })
  },
}
export default scene
