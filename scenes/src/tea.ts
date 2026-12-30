// A tea plantation at sunrise: clipped rows that bend round the hills, mist in the hollows, a timber pavilion on a knoll.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, SphereGeometry, Vector3, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { box, fbm, field, noise, paint, rand, rgb, rod, roof, smooth, solid, type Build, type Land, type Part } from '../../app/src/lib/land/kit'
import { flakes, grass, mist, spray, strew } from '../../app/src/lib/land/plants'
import { range, wooded } from '../../app/src/lib/land/scenes/ocean'

const PX = 11.5, PZ = -24, PY = 9.6
/** x, z, height, reach of each hill. */
const HILLS: [number, number, number, number][] = [
  [-6, 32, 9.5, 24], [-30, -4, 9, 17], [14, -27, 8.2, 17], [44, -14, 11, 20], [-26, -52, 13, 20], [34, -66, 15, 25],
  [-4, -96, 13, 27], [-66, -92, 22, 34], [78, -118, 24, 38], [22, -156, 17, 40], [-48, -172, 26, 44],
]
const base = (x: number, z: number) => {
  let s = 0
  // the hills are pushed out of shape, so none is a round cone
  const wx = x + 11 * fbm(x * 0.032 + 5, z * 0.032, 3), wz = z + 9 * fbm(x * 0.032, z * 0.032 + 8, 3)
  let i = 0
  for (const [a, b, h, r] of HILLS) {
    const t = (i++ * 2.4) % 3.14, u = (wx - a) * Math.cos(t * 0.3 - 0.45) + (wz - b) * Math.sin(t * 0.3 - 0.45), v = (wz - b) * Math.cos(t * 0.3 - 0.45) - (wx - a) * Math.sin(t * 0.3 - 0.45)
    const d = (u * u / 1.7 + v * v * 1.25) / (r * r); if (d < 4) s += h * Math.exp(-d * 1.9)
  }
  s += 2.2 * fbm(x * 0.075 + 3, z * 0.075, 3) * smooth(1, 6, s)
  s += 1.8 * fbm(x * 0.035, z * 0.035, 4) + 0.35 * fbm(x * 0.16, z * 0.16, 3)
  const flat = smooth(11, 4.4, Math.hypot(x - PX, z - PZ))
  return s * (1 - flat) + PY * flat
}
/** The dirt track that climbs to the pavilion. */
const track = (x: number, z: number) => Math.abs(x - (PX - 1 + (z - PZ) * -0.28 + 3.4 * Math.sin((z - PZ) * 0.14)))
const planted = (x: number, z: number) => smooth(4.8, 6.6, Math.hypot(x - PX, z - PZ)) * (z > PZ + 3 ? smooth(0.8, 1.5, track(x, z)) : 1) * smooth(-0.5, -0.3, fbm(x * 0.028 + 9, z * 0.028, 3))
/** Which row: the whole part counts rows, the rest is the way across one. */
const phase = (x: number, z: number) => (z * 0.86 + x * 0.34 + base(x, z) * 0.75 + 4.2 * fbm(x * 0.028, z * 0.028 + 3, 3)) / 1.6
const hedge = (x: number, z: number) => {
  const f = phase(x, z), d = Math.abs(f - Math.floor(f) - 0.5) * 2 / 0.8
  return d >= 1 ? 0 : Math.pow(1 - d * d, 0.4) * planted(x, z) * (0.68 + 0.2 * noise(x * 0.9, z * 0.9) + 0.1 * noise(x * 3.1, z * 3.1))
}

/** The land itself: hedges are part of it near by, far off they are only drawn. */
function earth(l: Land) {
  const m = l.mat({
    frag: `vec2 p=vW.xz; float f=fract(vU.x), d=abs(f-.5)*2./.8, w=fwidth(vU.x), fade=1.-smoothstep(.22,.6,w);
float e=(vn(p*3.2)-.5)*.3+(vn(p*9.)-.5)*.16; float bush=(1.-smoothstep(.82,1.04,d+e))*vU.y; bush=mix(.74*vU.y,bush,fade);
float a=fb(p*.09), t=vn((p+vec2(vW.y,-vW.y)*.8)*13.), u=vn((p+vec2(-vW.y,-vW.y)*.7)*31.), mid=fb((p+vec2(vW.y,-vW.y)*.8)*1.7);
float top=1.-smoothstep(.1,.85,d);
vec3 leaf=mix(vec3(.014,.038,.012),vec3(.085,.15,.022),top*fade*.85+(1.-fade)*.4+(mid-.5)*.9);
leaf=mix(leaf,vec3(.17,.23,.035),smoothstep(.56,.78,t*.6+mid*.55)*top);
leaf*=1.+((t-.5)*.9+(u-.5)*.8)*(1.-smoothstep(.04,.2,w)); leaf=mix(leaf,leaf*vec3(1.3,1.05,.7),smoothstep(.45,.7,a));
vec3 soil=mix(vec3(.085,.045,.022),vec3(.19,.11,.055),fb(p*1.3))*(.7+.6*vn(p*8.));
vec3 verge=mix(vec3(.05,.075,.016),vec3(.14,.14,.045),fb(p*.6+5.))*(.6+.8*t);
soil=mix(verge,soil,smoothstep(.1,.6,vU.y));
c=mix(soil,leaf,bush); c*=mix(1.,.55,smoothstep(.55,1.05,d)*(1.-bush)*fade);
vec3 nn=normalize(n+vec3(vn(p*6.)-.5,0.,vn(p*6.+9.)-.5)*1.5*bush*(1.-smoothstep(.1,.4,w)));
c=lit(c,nn,vW,.16*bush,.35*bush);
// wind running over the bushes, and the shadows of clouds crossing the hills
c*=1.+(gust(p*.8)-.5)*.5*top*bush;
vec2 cl=(p-uT*vec2(1.7,.5))*.034+vec2(4.1,1.3); c*=mix(1.06,.74,smoothstep(.46,.72,vn(cl)*.68+vn(cl*2.3+3.)*.32));`,
  })
  const piece = (x0: number, x1: number, z0: number, z1: number, nx: number, nz: number, rise: number, sink = 0) => {
    const g = field(x0, x1, z0, z1, l.q ? nx : (nx * 0.7) | 0, l.q ? nz : (nz * 0.7) | 0, (x, z) => base(x, z) + hedge(x, z) * rise - sink)
    const P = g.attributes.position, U = g.attributes.uv as BufferAttribute
    for (let i = 0; i < P.count; i++) U.setXY(i, phase(P.getX(i), P.getZ(i)), planted(P.getX(i), P.getZ(i)))
    g.computeVertexNormals()
    l.add(g, m, undefined, { cast: true })
  }
  piece(-52, 52, -42, 24, 560, 470, 0.85)
  piece(-260, -50.8, -240, 40, 150, 200, 0.6, 0.22)
  piece(50.8, 260, -240, 40, 150, 200, 0.6, 0.22)
  piece(-52, 52, -240, -40.8, 180, 240, 0.6, 0.22)
}

/** Leaves standing out of the nearest hedges. */
function leaves(l: Land) {
  const r = rand(5), out: Matrix4[] = [], Z = new Vector3(0, 0, 1), d = new Vector3()
  const pts = strew(l, l.n(24000), { near: 5, far: 34, h: base, seed: 6, wide: 1.1, power: 1.25, ok: (x, z) => hedge(x, z) > 0.3 })
  for (const p of pts) {
    const s = 0.2 + r() * 0.16, y = p.y + hedge(p.x, p.z) * 0.85 + 0.03 + r() * 0.07
    d.set((r() - 0.5) * 1.5, 0.75, (r() - 0.5) * 1.5).normalize()
    out.push(new Matrix4().compose(new Vector3(p.x, y, p.z), new Quaternion().setFromUnitVectors(Z, d), new Vector3(s, s, s)))
  }
  l.many(new PlaneGeometry(1, 1), leafy(l, 4, '#819c2c', '#1d3410', 0.7), out)
}

function leafy(l: Land, seed: number, a: string, b: string, thru: number): ShaderMaterial {
  return l.mat({
    side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap; uniform vec3 gA,gB;', uniforms: { uMap: { value: l.keep(spray('leaf', seed)) }, gA: { value: rgb(a) }, gB: { value: rgb(b) } },
    place: 'w.x+=sin(uT*.9+sd*40.)*.012*uWind; vN=normalize(mat3(m)*vec3(0.,0.,1.));',
    frag: `vec4 t=texture2D(uMap,vU); al=clamp((t.a-.45)/(fwidth(t.a)+.001)+.5,0.,1.); if(al<.02) discard; c=mix(gB,gA,clamp(t.r+(vK-.5)*.9+vn(vW.xz*.7)-.75,0.,1.)); c=lit(c,normalize(vN),vW,${thru.toFixed(2)},0.); c*=1.+(gust(vW.xz*.8)-.5)*.45;`,
  })
}

/** Shade trees standing among the rows: stems in one body, crowns in another. */
function trees(l: Land) {
  const r = rand(27), stems: BufferGeometry[] = [], out: Matrix4[] = [], Z = new Vector3(0, 0, 1), d = new Vector3()
  const T: [number, number, number][] = [
    [-22, -6, 1.25], [-25, -11, 0.9], [19.5, -29, 1.3], [21.5, -25, 0.95], [-27, -50, 1.1], [-19, -55, 0.8], [34, -62, 1.2], [29, -66, 0.9], [39, -60, 1],
    [-4, -94, 1.3], [-62, -88, 1.4], [46, -18, 1.1], [8, -66, 1], [-44, -30, 1.2], [58, -44, 1.3], [70, -112, 1.5], [-12, -140, 1.4], [20, -150, 1.3],
  ]
  for (const [x, z, k] of T) {
    const y = base(x, z), tall = 4.2 * k
    stems.push(rod(0.06 * k, 0.17 * k, tall, 8).translate(x, y + tall / 2, z))
    for (let b = 0; b < 4; b++) stems.push(rod(0.02 * k, 0.06 * k, 1.7 * k, 6).translate(0, 0.85 * k, 0).rotateZ((r() - 0.5) * 1.8).rotateY(r() * 6.3).translate(x, y + tall * (0.55 + 0.12 * b), z))
    for (let c = 0; c < 7; c++) {
      const cx = x + (r() - 0.5) * 3.4 * k, cy = y + tall * (0.68 + r() * 0.55), cz = z + (r() - 0.5) * 2.8 * k, R = (0.7 + r() * 0.75) * k
      for (let i = l.n(120); i > 0; i--) {
        d.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
        const at = new Vector3(cx + d.x * R * 1.15, cy + d.y * R * 0.7, cz + d.z * R), s = (0.4 + r() * 0.35) * k
        d.add(new Vector3((r() - 0.5) * 0.9, 0.4, (r() - 0.5) * 0.9)).normalize()
        out.push(new Matrix4().compose(at, new Quaternion().setFromUnitVectors(Z, d), new Vector3(s, s, s)))
      }
    }
  }
  l.add(mergeGeometries(stems)!, l.mat({ frag: 'c=vec3(.075,.052,.035)*(.6+.8*vn(vec2(vW.x*22.+vW.z*22.,vW.y*6.))); c=lit(c,n,vW,0.,.7);' }), undefined, { cast: true })
  for (const g of stems) g.dispose()
  l.many(new PlaneGeometry(1, 1), leafy(l, 12, '#64802e', '#14240f', 0.95), out, { cast: true })
}

/** One round: a skein of egrets crosses the valley, then the sky is empty for half a minute. */
function egrets(l: Land) {
  // body, then two wings in two joints; the bird looks along +x
  const P: number[] = [0.7, 0.06, 0, 0.1, 0.14, 0, -0.5, 0, 0, 0.04, -0.13, 0, 0, 0, 0.12, 0, 0, -0.12, -0.85, -0.04, 0]
  const I: number[] = [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4, 0, 5, 1, 1, 5, 2, 2, 5, 3, 3, 5, 0, 2, 1, 6]
  for (const s of [-1, 1]) {
    const o = P.length / 3
    P.push(0.22, 0.03, s * 0.08, -0.22, 0.03, s * 0.08, 0.2, 0.03, s * 0.55, -0.28, 0.03, s * 0.55, -0.16, 0.03, s * 1.18)
    I.push(o, o + 1, o + 2, o + 2, o + 1, o + 3, o + 2, o + 3, o + 4)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2))
  g.setIndex(I); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    // flying time in seconds; the flock is half way over at second 20
    shape: 'float ph=mod(uT-12.,40.); float beat=ph*(8.2+sd*.8)+sd*30.; float z=abs(p.z); float glide=smoothstep(.2,.7,sin(ph*.7+sd*20.)); p.y+=mix(sin(beat)*z*.55+sin(beat-1.1)*max(z-.5,0.)*.6,z*.16,glide)-sin(beat)*.04*(1.-glide);',
    place: 'w.x-=ph*7.6-66.; w.y+=sin(ph*.55+sd*9.)*.55+ph*.07; w.z+=sin(ph*.23+sd*4.)*.8; if(ph>17.) w.y=-60.; vN=normalize(vec3(0.,.8,.5));',
    frag: 'c=lit(vec3(.95,.93,.86),vN,vW,.35,0.)*1.15;',
  })
  const r = rand(41), at: Matrix4[] = []
  // a loose slanting line, the leader in front (towards -x)
  const L: [number, number, number][] = [[0, 0, 0], [2.6, 0.6, -1.5], [4.6, 0.2, 1.8], [5.9, 1.2, -3], [8.1, 0.9, -4.6], [9.4, 0.3, 3.4], [12.6, 1.5, -5.8]]
  for (const [x, y, z] of L) {
    const s = 0.95 + r() * 0.15
    at.push(new Matrix4().compose(new Vector3(x - 4 + r() * 0.8, 16.3 + y + r() * 0.5, -30 + z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI), new Vector3(s, s, s)))
  }
  l.many(g, m, at, { order: 1 })
}

/** Low wisps of morning mist that creep along the valleys. */
function creep(l: Land) {
  const B: [number, number, number, number, number][] = [[-34, 5, -24, 24, 4.4], [26, 4.4, -34, 30, 5], [-30, 5.4, -40, 34, 5.6], [8, 5.6, -58, 40, 6.5]]
  const m = l.mat({
    side: DoubleSide, blend: true, noAir: true,
    // each wisp drifts 44 units, appearing and thinning out on the way
    shape: 'vH=fract(uT/58.+m[3].z*.137+.2);',
    place: 'w.x+=(vH-.5)*44.;',
    frag: `vec2 q=vU; float f=fb(vec2(q.x*3.4-uT*.05+vK*20.,q.y*2.2+vK*9.+uT*.012))*.7+fb(vec2(q.x*9.-uT*.16,q.y*5.+vK*30.))*.3;
vec2 h=q*2.-1.; float e=max(0.,1.-dot(h,h)); al=smoothstep(.34,.74,f)*e*smoothstep(0.,.25,vH)*smoothstep(1.,.75,vH)*.85;
vec3 d=normalize(vW-cameraPosition); c=skyBase(normalize(vec3(d.x,max(d.y,0.)+.02,d.z)))*1.06;`,
  })
  l.many(new PlaneGeometry(1, 1), m, B.map(([x, y, z, w, h]) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion(), new Vector3(w, h, 1))), { order: 5 })
}

/** An open timber pavilion: stone base down into the knoll, plank floor, posts, railing, tiled roof, a step to the track. */
function pavilion(l: Land) {
  const p: Part[] = [], W = 2.6, F = PY + 0.55, C = Math.cos(0.42), S = Math.sin(0.42)
  const put = (g: BufferGeometry, c: string, u: number, y: number, v: number, turn = 0) => p.push({ g, c, at: [PX + C * u + S * v, y, PZ - S * u + C * v], turn: [0, 0.42 + turn, 0] })
  const r = rand(3)
  for (let row = 0; row < 3; row++) for (const side of [0, 1, 2, 3]) for (let u = -W - 0.2; u < W; u += 0.66) {
    const a = side * Math.PI / 2, q = u + 0.33, e = W + 0.2
    put(box(0.63, 0.25, 0.4), ['#8b867a', '#77736a', '#948d7e', '#6d6a62'][(r() * 4) | 0], Math.cos(a) * q + Math.sin(a) * e, F - 0.36 - row * 0.27, -Math.sin(a) * q + Math.cos(a) * e, a)
  }
  put(box(W * 2 + 0.2, 0.9, W * 2 + 0.2), '#5c574e', 0, F - 0.65, 0)
  for (let v = -W; v <= W; v += 0.3) put(box(W * 2 + 0.5, 0.12, 0.28), r() < 0.5 ? '#6f5238' : '#63482f', 0, F - 0.06, v + 0.05)
  for (const u of [-W + 0.15, 0, W - 0.15]) for (const v of [-W + 0.15, 0, W - 0.15]) if (u || v) {
    put(rod(0.11, 0.13, 2.55, 10), '#5d2a1c', u, F + 1.27, v); put(rod(0.19, 0.22, 0.14, 8), '#77736a', u, F + 0.07, v)
  }
  for (const [a, open] of [[0, true], [Math.PI / 2, false], [Math.PI, false], [-Math.PI / 2, false]] as [number, boolean][]) {
    const e = W - 0.15, at = (q: number): [number, number] => [Math.cos(a) * q + Math.sin(a) * e, -Math.sin(a) * q + Math.cos(a) * e]
    for (let q = -e + 0.25; q < e; q += 0.27) if (!open || Math.abs(q) > 0.75) { const [u, v] = at(q); put(box(0.06, 0.72, 0.06), '#5d2a1c', u, F + 0.42, v, a) }
    for (const half of open ? [-1, 1] : [0]) { const [u, v] = at(half * (e + 0.75) / 2); put(box(half ? e - 0.75 : e * 2, 0.11, 0.12), '#4a2015', u, F + 0.83, v, a) }
    const [u, v] = at(0); put(box(e * 2 + 0.2, 0.22, 0.16), '#4a2015', u, F + 2.5, v, a); put(box(e * 2 + 0.1, 0.09, 0.1), '#4a2015', u, F + 2.2, v, a)
  }
  for (let i = 0; i < 3; i++) put(box(1.5, 0.2, 0.36), '#86817a', 0, F - 0.16 - i * 0.2, W + 0.42 + i * 0.34)
  put(roof(W * 2 + 2.1, 1.45, 0.24), '#3e4248', 0, F + 2.5, 0)
  put(box(W * 2 - 0.2, 0.1, W * 2 - 0.2), '#33231a', 0, F + 2.64, 0)
  put(rod(0.13, 0.3, 0.3, 8), '#2c2f34', 0, F + 4.0, 0); put(new SphereGeometry(0.17, 10, 8), '#8a6a34', 0, F + 4.28, 0)
  l.add(solid(p), paint(l, { wear: 0.5, scale: 3, rim: 0.5, extra: 'float gr=vn(vec2((vW.x+vW.z)*23.,vW.y*17.)); c*=.75+.5*gr; if(abs(vC.b-vC.r*1.35)<.02) c*=.7+.5*smoothstep(.3,.6,abs(fract((vW.x*.91-vW.z*.41)*4.)-.5)+abs(fract((vW.x*.41+vW.z*.91)*4.)-.5)*.2);' }), undefined, { cast: true })
}

const scene: Build = {
  look: {
    sun: [0.7, 0.38, -0.6], sunCol: '#ffcf8c', sunPow: 3.0, disc: 0.022, glow: '#ffcc90', glowPow: 0.9,
    top: '#6486ac', mid: '#a7b9c6', hor: '#eedcbc', sky: '#8fabc8', ground: '#7a6a48', amb: 0.6,
    haze: [0.0062, 0.075, 1, 0.9], clouds: 0.46, cloudCol: '#ffe6c2', cloudDark: '#9d9fb2', cloudScale: 1.2,
    exposure: 0.96, dark: '#1d3040', light: '#ffdfb0', tint: 0.26, sat: 0.95, contrast: 1.26, bloom: 0.3, rays: 0.14, vignette: 0.42,
  },
  shot: { from: [-1, 16.6, 25], to: [2.5, 8.6, -20], fov: 43, sway: [0.35, 0.1, 0] },
  make(l) {
    l.sky()
    earth(l)
    leaves(l)
    trees(l)
    pavilion(l)
    // rough grass round the pavilion and along the track
    grass(l, 5000, { root: '#1c2a0c', tip: '#8b8c3c', dry: '#b09a55', tall: 0.22, wide: 0.014, thru: 0.6 }, { near: 8, far: 56, h: base, seed: 4, wide: 1, power: 1, ok: (x, z) => planted(x, z) < 0.6 && Math.hypot(x - PX, z - PZ) > 4 && track(x, z) > 0.8 })
    range(l, wooded(l, 0, { forest: '#2c4536', forest2: '#62743c', rock: '#8a857c', cliff: 0.42 }), { x0: -420, x1: 420, z: -330, depth: 90, high: 46, base: 0, seed: 1.7 })
    range(l, wooded(l, 0, { forest: '#3a5060', forest2: '#5a7076', rock: '#97929a', cliff: 0.5 }), { x0: -760, x1: 760, z: -620, depth: 130, high: 100, base: 0, seed: 4.4 })
    mist(l, [
      { at: [-20, 3.5, -36], w: 60, h: 6, a: 0.6 }, { at: [24, 4, -46], w: 64, h: 7, a: 0.7 }, { at: [6, 5, -80], w: 120, h: 11, a: 0.8 },
      { at: [-70, 6, -130], w: 180, h: 15, a: 0.85 }, { at: [70, 6, -150], w: 190, h: 14, a: 0.8 }, { at: [0, 8, -230], w: 420, h: 24, a: 0.9 }, { at: [0, 14, -460], w: 1100, h: 44, a: 0.8 },
    ])
    creep(l)
    egrets(l)
    flakes(l, 160, { kind: 'mote', a: '#ffd9a0', box: [30, 8, 22], at: [2, 13, 8], size: 0.018, fall: -0.04, drift: 0.14, power: 1.1 })
    l.shadow([2, 6, -18], 44, 2048)
  },
}
export default scene
