// An alpine village in winter at blue hour: timber chalets with lit windows, a church tower, chimney smoke, the last pink on the summits.
import { BoxGeometry, BufferGeometry, ConeGeometry, DoubleSide, PlaneGeometry, SphereGeometry, Vector3, Matrix4 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { boulder, box, fbm, field, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part } from '../../app/src/lib/land/kit'
import { fir, flakes, grass, mist, needles, place } from '../../app/src/lib/land/plants'

/** the village street, winding in from below */
const px = (z: number) => 1.5 + 5.5 * Math.sin((z + 8) * 0.045) * smooth(-4, 34, -z) + 1.2 * Math.sin(z * 0.13)
const h = (x: number, z: number) => {
  const street = smooth(1.8, 5, Math.abs(x - px(z)))
  const near = 6.2 * (1 - smooth(-6, 38, -z)) // the slope the watcher stands on
  const rise = Math.pow(Math.max(0, Math.abs(x - 6) - 52) / 40, 1.5) * 13 + Math.max(0, -z - 125) * 0.09
  // the valley sides are cut by gullies and broken by crags
  const sides = rise * (0.62 + 0.75 * ridged(x * 0.028 + 4, z * 0.028, 5)) + Math.min(1, rise / 6) * 2.2 * fbm(x * 0.11, z * 0.11, 4)
  return near + sides + (1.1 * fbm(x * 0.045, z * 0.045, 4) + 0.12 * fbm(x * 0.3, z * 0.3, 3)) * (0.3 + 0.7 * street) - 0.25 * (1 - street)
}

/** a gable end: the triangle under a pitched roof */
function gable(w: number, rise: number, d: number): BufferGeometry {
  const g = box(w, 1, d).toNonIndexed(), p = g.attributes.position
  for (let i = 0; i < p.count; i++) { const top = p.getY(i) > 0; p.setXYZ(i, top ? 0 : p.getX(i), top ? rise : 0, p.getZ(i)) }
  g.computeVertexNormals(); return g
}
/** snow lying on a slab: soft rounded edges, uneven, a little overhang */
function drift(w: number, t: number, d: number, seed: number): BufferGeometry {
  const g = new BoxGeometry(w, t, d, Math.max(6, w * 4 | 0), 3, Math.max(6, d * 4 | 0)), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const e = Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z))
    if (y > 0) y = y * (0.3 + 0.7 * Math.sqrt(Math.max(0, Math.min(1, e / 0.45)))) + 0.14 * fbm(x * 0.9 + seed, z * 0.9, 3) + 0.04 * fbm(x * 3, z * 3 + seed, 2)
    else y -= Math.max(0, fbm(x * 2.2 + seed, z * 2.2, 3)) * 0.22 * (e < 0.2 ? 1 : 0)
    x += 0.05 * fbm(z * 3 + seed, y * 5, 2); z += 0.05 * fbm(x * 3, seed, 2)
    p.setXYZ(i, x, y, z)
  }
  g.computeVertexNormals(); return g
}

type House = [number, number, number, number, number, number] // x, z, turn, width, depth, storeys
const HOUSES: House[] = [
  [15.5, -35, -0.34, 8, 8.5, 2], [-11.5, -45, 0.42, 7, 8, 2], [27, -48, -0.55, 7.5, 8, 2], [-9.5, -62, 0.25, 6.5, 7, 2], [10, -55, -0.15, 6, 7, 1],
  [-24, -57, 0.5, 7, 7.5, 2], [36, -63, -0.4, 7, 8, 2], [-19, -79, 0.2, 7.5, 8, 2], [0, -84, 0.1, 6.5, 7, 1], [33, -86, -0.3, 8, 8, 2],
  [-35, -75, 0.6, 6, 7, 1], [-6, -102, 0.15, 7, 7, 2], [20, -104, -0.2, 7, 8, 2], [-28, -99, 0.35, 7, 7, 2], [44, -103, -0.45, 6.5, 7, 1],
  [8, -120, -0.05, 6, 7, 2], [-48, -94, 0.5, 6, 6.5, 2], [50, -78, -0.6, 6, 7, 2],
]
const CH: [number, number] = [20, -74]

/** Once a round a one-horse sleigh with a lantern comes down the village street. */
const DRIVE = `float st(){ return mod(uT+39.3,42.); }
float roadX(float z){ return 1.5+5.5*sin((z+8.)*.045)*smoothstep(-4.,34.,-z)+1.2*sin(z*.13); }
vec3 road(float z){ return vec3(roadX(z),6.2*(1.-smoothstep(-6.,38.,-z))-.2,z); }
`
const ON_ROAD = `float t=st(); float z0=-92.+t*3.1; vec3 o=road(z0), fw=normalize(road(z0+1.)-o), rt=normalize(cross(vec3(0.,1.,0.),fw)), up=cross(fw,rt);`
function sleigh(l: Land) {
  const P: Part[] = []
  const bx = (w: number, h: number, d: number, c: string, x: number, y: number, z: number, tilt = 0) => P.push({ g: box(w, h, d), c, at: [x, y, z], turn: [tilt, 0, 0] })
  const tube = (a: number, b: number, len: number, c: string, x: number, y: number, z: number, tilt = 0) => P.push({ g: rod(a, b, len, 10), c, at: [x, y, z], turn: [tilt, 0, 0] })
  const ball = (w: number, h: number, d: number, c: string, x: number, y: number, z: number, tilt = 0) => P.push({ g: new SphereGeometry(0.5, 12, 9), c, at: [x, y, z], turn: [tilt, 0, 0], size: [w, h, d] })
  const HIDE = '#6e432a', MANE = '#1c1210', WOOD = '#6a201c', IRON = '#15151a'
  // the horse, ahead at +z
  ball(0.66, 0.74, 0.8, HIDE, 0, 1.24, 1.24); ball(0.56, 0.66, 1.1, HIDE, 0, 1.2, 1.7); ball(0.62, 0.72, 0.72, HIDE, 0, 1.24, 2.14)
  tube(0.13, 0.23, 0.85, HIDE, 0, 1.64, 2.46, 0.75); ball(0.27, 0.3, 0.42, HIDE, 0, 1.98, 2.82, 0.55); ball(0.18, 0.2, 0.44, HIDE, 0, 1.82, 3.03, 0.7)
  bx(0.07, 0.6, 0.12, MANE, 0, 1.84, 2.32, 0.75); for (const x of [-0.09, 0.09]) P.push({ g: new ConeGeometry(0.045, 0.18, 6), c: HIDE, at: [x, 2.19, 2.74] })
  tube(0.05, 0.13, 0.75, MANE, 0, 1.08, 0.86, 0.45); tube(0.33, 0.33, 0.07, '#8a2020', 0, 1.24, 2.0, Math.PI / 2)
  for (const x of [-0.2, 0.2]) for (const z of [1.18, 2.18]) { tube(0.11, 0.065, 0.55, HIDE, x, 0.76, z); tube(0.055, 0.045, 0.5, MANE, x, 0.27, z); ball(0.14, 0.11, 0.17, '#d8d0c4', x, 0.06, z + 0.02) }
  // shafts, runners curled up in front, the box with its driver and a lantern
  for (const x of [-0.45, 0.45]) { bx(0.05, 0.05, 2.0, IRON, x, 0.95, 0.9, -0.1); bx(0.09, 0.07, 2.5, IRON, x * 1.35, 0.09, -0.9); bx(0.08, 0.07, 0.55, IRON, x * 1.35, 0.27, 0.52, -0.75); for (const z of [-1.5, -0.3]) bx(0.06, 0.4, 0.06, IRON, x * 1.35, 0.3, z) }
  bx(1.25, 0.12, 2.0, WOOD, 0, 0.55, -0.9); for (const x of [-0.6, 0.6]) bx(0.08, 0.45, 2.0, WOOD, x, 0.8, -0.9)
  bx(1.25, 0.75, 0.1, WOOD, 0, 0.95, -1.9, -0.2); bx(1.25, 0.55, 0.1, WOOD, 0, 0.85, 0.12, 0.3)
  bx(1.1, 0.16, 0.7, '#7a1c1c', 0, 0.98, -0.45); ball(0.62, 0.82, 0.46, '#2c3a5c', 0, 1.34, -0.75); ball(0.26, 0.29, 0.27, '#a87a66', 0, 1.86, -0.72); tube(0.14, 0.17, 0.16, '#241c1c', 0, 2.02, -0.73); tube(0.23, 0.23, 0.03, '#241c1c', 0, 1.95, -0.73); ball(0.36, 0.14, 0.34, '#a02c24', 0, 1.69, -0.7)
  ball(0.46, 0.66, 0.38, '#2a4a34', -0.3, 1.2, -1.45); ball(0.23, 0.25, 0.23, '#a87a66', -0.3, 1.63, -1.45); ball(0.27, 0.16, 0.27, '#c8c0b0', -0.3, 1.75, -1.45)
  bx(0.05, 0.8, 0.05, IRON, 0.62, 1.4, 0.1); bx(0.2, 0.26, 0.2, '#ffc060', 0.62, 1.9, 0.1); bx(0.26, 0.06, 0.26, IRON, 0.62, 2.07, 0.1)
  l.add(solid(P), l.mat({
    colors: true, side: DoubleSide, decl: DRIVE + 'varying float vOn;',
    shape: `float t0=st(); if(p.z>.85&&p.y<1.05){ float ph=t0*7.5+(p.x>0.?3.14:0.)+(p.z>1.7?1.57:0.); float k=clamp((1.05-p.y)/1.,0.,1.); p.z+=sin(ph)*.34*k; p.y+=max(cos(ph),0.)*.24*k*k; }
if(p.z>2.&&p.y>1.5) p.y+=.035*sin(t0*15.); p*=1.18;`,
    place: `{ ${ON_ROAD} w=o+rt*p.x+up*p.y+fw*p.z; vN=normalize(rt*n.x+up*n.y+fw*n.z); vOn=smoothstep(0.,4.,t); if(t>29.) w=vec3(0.,-60.,0.); }`,
    frag: `if(h21(gl_FragCoord.xy)>vOn) discard;
if(vC.r>.9&&vC.b<.5){ c=vC*(2.6+vn(vec2(uT*5.,1.))*.5); }
else { c=lit(vC,n,vW,0.,1.3)+vC*(uAmb*.3+vec3(.6,.3,.1)*max(n.y*.5+n.x*.5+.25,0.)); c=mix(c,vec3(.36,.4,.52),smoothstep(.93,1.,n.y)*.25); }`,
  }))
  // the lantern's light on the snow and in the air around it
  const g = new PlaneGeometry(2, 2)
  l.many(g, l.mat({
    add: true, side: DoubleSide, noAir: true, decl: DRIVE + 'varying float vA,vKind;',
    place: `{ ${ON_ROAD} vKind=step(1.5,length(m[0].xyz)); vec3 lp=o+rt*.73+up*2.25+fw*.12;
if(vKind>.5){ w=o+rt*(position.x*4.2+.6)+fw*(position.y*5.+.4); w.y=road(w.z).y+.3; }
else { vec3 cr=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), cu=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=lp+(cr*position.x+cu*position.y)*1.1; }
vA=smoothstep(0.,4.,t)*step(t,29.)*(.92+.16*vn(vec2(uT*5.,1.))); if(t>29.) w.y=-60.; }`,
    frag: `vec2 q=vU*2.-1.; float d=length(q); if(d>1.) discard; float f=(1.-d)*(1.-d);
c=vec3(1.,.5,.17)*vA*(vKind>.5?f*.55:f*f*1.1+smoothstep(.16,.06,d)*1.2); al=1.;`,
  }), [new Matrix4(), new Matrix4().makeScale(2, 1, 1)], { order: 6 })
}

const scene: Build = {
  look: {
    sun: [0.82, 0.16, -0.55], sunCol: '#ffb6a0', sunPow: 0.85, disc: 0, glow: '#d8989c', glowPow: 0.75,
    top: '#172544', mid: '#374f7c', hor: '#8c93b0', sky: '#7d97cc', ground: '#39425c', amb: 0.9,
    haze: [0.0017, 0.012, 0, 0.84], clouds: 0.34, cloudCol: '#c99aa4', cloudDark: '#47567c', cloudScale: 1.2, stars: 0.5,
    exposure: 1.05, dark: '#1a2440', light: '#ffe6cc', tint: 0.18, sat: 0.84, contrast: 1.28, bloom: 0.6, rays: 0, vignette: 0.42,
  },
  shot: { from: [0, 14, 12], to: [2.6, 10.6, -55], fov: 42, sway: [0.4, 0.12, 0.25] },
  make(l) {
    // a falling star now and then
    l.sky(`float mt=mod(uT+9.,31.); if(mt<1.3){ vec2 sq=vec2(atan(d.x,-d.z),asin(clamp(d.y,-1.,1.))); vec2 a0=vec2(-.42,.285), a1=vec2(-.13,.185), dir=normalize(a1-a0);
vec2 hd=mix(a0,a1,mt/1.3); float back=dot(hd-sq,dir), off=length(hd-sq-dir*back); float tail=step(0.,back)*smoothstep(.11,0.,back);
c+=vec3(.85,.9,1.)*(smoothstep(.0022,.0004,off)*tail*tail+smoothstep(.006,0.,length(sq-hd))*.8)*sin(mt/1.3*3.1416)*1.1; }`)
    const wood: BufferGeometry[] = [], glow: BufferGeometry[] = [], snow: BufferGeometry[] = []
    const lights: Vector3[] = [], chimneys: Vector3[] = []
    const r = rand(41)

    const chalet = ([x, z, turn, w, d, storeys]: House, seed: number) => {
      const P: Part[] = [], G: Part[] = [], S: BufferGeometry[] = []
      const timber = ['#5a3b28', '#6a452c', '#4c3226', '#72513a'][seed % 4], beam = '#33221a', stone = '#77726e', trim = '#a89478'
      const base = 2.7, H = base + (storeys - 1) * 2.55, pitch = 0.44, over = 0.95, rise = (w / 2) * Math.tan(pitch), f = d / 2
      // stone ground floor sunk into the earth, timber above, boards in the gables
      P.push({ g: box(w, base + 1.6, d), c: stone, at: [0, base / 2 - 0.8, 0] })
      if (storeys > 1) P.push({ g: box(w + 0.16, H - base, d + 0.16), c: timber, at: [0, (H + base) / 2, 0] }, { g: box(w + 0.3, 0.2, d + 0.3), c: beam, at: [0, base + 0.05, 0] })
      P.push({ g: gable(w + 0.16, rise, d + 0.14), c: timber, at: [0, H, 0] })
      for (const s of [-1, 1]) for (const k of [-1, 1]) P.push({ g: box(0.24, H - (storeys > 1 ? base : 0), 0.24), c: beam, at: [s * (w / 2 + 0.06), storeys > 1 ? (H + base) / 2 : H / 2, k * (f + 0.06)] })
      // the roof: two boards leaning on the ridge, rafters under the eaves, deep snow on top
      const run = w / 2 + over, len = run / Math.cos(pitch), yr = H + rise
      for (const s of [-1, 1]) {
        const cx = s * run / 2, cy = yr - run / 2 * Math.tan(pitch) + 0.1
        P.push({ g: box(len, 0.16, d + 1.7), c: beam, at: [cx, cy, 0.15], turn: [0, 0, -s * pitch] })
        const g = drift(len + 0.06, 0.5, d + 1.62, seed + s); g.translate(0, 0.33, 0); g.rotateZ(-s * pitch); g.translate(cx, cy, 0.15); S.push(g)
        for (let k = -f + 0.3; k < f; k += 1.1) P.push({ g: box(over, 0.14, 0.14), c: beam, at: [s * (w / 2 + over / 2), H - 0.12, k] })
      }
      const ridge = drift(0.75, 0.34, d + 1.6, seed * 3); ridge.translate(0, yr + 0.5, 0.15); S.push(ridge)
      // windows with frames, bars, shutters; only some are lit
      const win = (wx: number, wy: number, wz: number, side: number, on: boolean, ww = 0.9, wh = 1.05) => {
        const at = (dx: number, dy: number, out: number): [number, number, number] => side === 0 ? [wx + dx, wy + dy, wz + out] : [wx + side * out, wy + dy, wz - side * dx]
        const t: [number, number, number] = [0, side * Math.PI / 2, 0]
        P.push({ g: box(ww + 0.24, wh + 0.24, 0.12), c: trim, at: at(0, 0, 0.03), turn: t })
        G.push({ g: box(ww, wh, 0.04), c: on ? ['#d9934a', '#e8a55c', '#c97c38'][(r() * 3) | 0] : '#151b2a', at: at(0, 0, 0.09), turn: t })
        P.push({ g: box(0.06, wh, 0.04), c: beam, at: at(0, 0, 0.12), turn: t }, { g: box(ww, 0.05, 0.04), c: beam, at: at(0, wh * 0.12, 0.12), turn: t })
        for (const s of [-1, 1]) P.push({ g: box(ww * 0.46, wh + 0.14, 0.07), c: seed % 3 === 0 ? '#3e4c3a' : seed % 3 === 1 ? '#6a2e26' : beam, at: at(s * (ww / 2 + ww * 0.25 + 0.12), 0, 0.08), turn: t })
        const sn = drift(ww + 0.4, 0.14, 0.3, wx * 7 + wy); sn.rotateY(side * Math.PI / 2); sn.translate(...at(0, -wh / 2 - 0.12, 0.14)); S.push(sn)
      }
      // door a person high with a little step; windows either side
      const dx = w * (seed % 2 ? -0.24 : 0.24)
      P.push({ g: box(1.3, 2.3, 0.14), c: trim, at: [dx, 1.12, f + 0.03] }, { g: box(1.05, 2.05, 0.08), c: beam, at: [dx, 1.05, f + 0.1] }, { g: box(1.6, 0.6, 0.7), c: stone, at: [dx, -0.24, f + 0.4] })
      G.push({ g: box(0.2, 0.26, 0.16), c: '#e6a456', at: [dx + 0.9, 2.05, f + 0.14] })
      win(-dx, 1.55, f, 0, r() > 0.25)
      if (w > 6.8) win(-dx * 0.1, 1.55, f, 0, r() > 0.5, 0.75)
      for (let s = 1; s < storeys; s++) for (const k of [-0.27, 0.05, 0.31]) win(k * w, base + 1.35 + (s - 1) * 2.55, f + 0.08, 0, r() > 0.35, 0.82)
      win(0, H + rise * 0.32, f + 0.08, 0, r() > 0.5, 0.7, 0.75)
      for (const side of [-1, 1]) for (const k of [-0.24, 0.24]) { win(side * (w / 2), 1.55, k * d, side, r() > 0.6, 0.8); if (storeys > 1) win(side * (w / 2 + 0.08), base + 1.35, k * d, side, r() > 0.55, 0.8) }
      if (storeys > 1) {
        // balcony on brackets, across the gable front
        P.push({ g: box(w + 0.7, 0.14, 1.2), c: beam, at: [0, base + 0.1, f + 0.6] }, { g: box(w + 0.7, 0.12, 0.12), c: trim, at: [0, base + 1.1, f + 1.15] })
        for (let k = -w / 2 - 0.28; k <= w / 2 + 0.3; k += 0.26) P.push({ g: box(0.13, 0.9, 0.05), c: timber, at: [k, base + 0.62, f + 1.15] })
        for (const s of [-1, 0, 1]) P.push({ g: box(0.14, 0.14, 1.3), c: beam, at: [s * w / 2.05, base - 0.35, f + 0.45], turn: [-0.45, 0, 0] })
        const sn = drift(w + 0.75, 0.16, 0.2, seed * 11); sn.translate(0, base + 1.23, f + 1.15); S.push(sn)
      }
      // chimney through the roof
      const chx = w * (seed % 2 ? 0.2 : -0.2), chz = -d * 0.18
      P.push({ g: box(0.72, 2.2, 0.72), c: stone, at: [chx, yr + 0.1, chz] }, { g: box(0.95, 0.14, 0.95), c: beam, at: [chx, yr + 1.28, chz] })
      const cap = drift(0.95, 0.2, 0.95, seed); cap.translate(chx, yr + 1.42, chz); S.push(cap)
      // firewood stacked against the wall
      for (let j = 0; j < 4; j++) for (let i = 0; i < 9; i++) P.push({ g: rod(0.13, 0.13, 0.7, 7), c: (i + j) % 3 ? '#7a5838' : '#4e3826', at: [-w / 2 - 0.4, 0.14 + j * 0.23, -f + 1 + i * 0.27 + (j % 2) * 0.12], turn: [0, 0, Math.PI / 2] })
      const y = h(x, z), M = new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeRotationY(turn))
      const a = solid(P), b = solid(G); a.applyMatrix4(M); b.applyMatrix4(M); wood.push(a); glow.push(b)
      for (const g of S) { g.applyMatrix4(M); snow.push(g.index ? g.toNonIndexed() : g) }
      chimneys.push(new Vector3(chx, yr + 1.5, chz).applyMatrix4(M))
      lights.push(new Vector3(dx, 1.8, f + 1.4).applyMatrix4(M))
    }
    HOUSES.forEach((o, i) => chalet(o, i + 1))

    // ---------------------------------------------------------------- the church: nave, tower with clock and belfry, shingled spire
    {
      const [x, z] = CH, y = h(x, z), P: Part[] = [], G: Part[] = [], S: BufferGeometry[] = []
      const plaster = '#b4aca0', dark = '#2c2624', slate = '#343844', trim = '#7e766c'
      P.push({ g: box(9, 9, 15), c: plaster, at: [0, 3.3, -8] }, { g: gable(9, 4.6, 15), c: plaster, at: [0, 7.8, -8] })
      for (const s of [-1, 1]) {
        const pitch = 0.8, run = 5.1, len = run / Math.cos(pitch), cx = s * run / 2, cy = 7.8 + 4.6 - run / 2 * Math.tan(pitch) + 0.12
        P.push({ g: box(len, 0.2, 15.8), c: slate, at: [cx, cy, -8], turn: [0, 0, -s * pitch] })
        const g = drift(len * 0.93, 0.36, 15.6, 60 + s); g.translate(-s * 0.15, 0.28, 0); g.rotateZ(-s * pitch); g.translate(cx, cy, -8); S.push(g)
        for (const k of [-12.5, -8.5, -4.5]) { P.push({ g: box(0.2, 3, 1.3), c: trim, at: [s * 4.52, 3.6, k] }, { g: rod(0.65, 0.65, 0.2, 20), c: trim, at: [s * 4.52, 5.1, k], turn: [0, 0, Math.PI / 2] }); G.push({ g: box(0.06, 2.8, 1), c: '#c98a48', at: [s * 4.63, 3.6, k] }, { g: rod(0.5, 0.5, 0.06, 20), c: '#c98a48', at: [s * 4.63, 5.1, k], turn: [0, 0, Math.PI / 2] }); P.push({ g: box(0.08, 3.2, 0.08), c: dark, at: [s * 4.67, 3.8, k] }, { g: box(0.08, 0.08, 1), c: dark, at: [s * 4.67, 4, k] }) }
      }
      const T = 19
      P.push({ g: box(5.2, T + 1.5, 5.2), c: plaster, at: [0, T / 2 - 0.75, 2] }, { g: box(5.7, 0.35, 5.7), c: trim, at: [0, T, 2] }, { g: box(5.5, 0.25, 5.5), c: trim, at: [0, 12, 2] })
      // door two and a half metres with an arch, steps
      P.push({ g: box(2, 2.6, 0.2), c: trim, at: [0, 1.3, 4.62] }, { g: box(1.6, 2.4, 0.1), c: dark, at: [0, 1.2, 4.74] }, { g: rod(1, 1, 0.2, 24), c: trim, at: [0, 2.6, 4.62], turn: [Math.PI / 2, 0, 0] }, { g: box(3, 0.6, 1.4), c: trim, at: [0, -0.25, 5.2] })
      G.push({ g: rod(0.72, 0.72, 0.06, 24), c: '#b9783c', at: [0, 2.7, 4.72], turn: [Math.PI / 2, 0, 0] })
      for (const [dx, dz, t] of [[0, 2.64, 0], [2.64, 0, Math.PI / 2], [-2.64, 0, -Math.PI / 2]]) {
        P.push({ g: box(1.5, 2.3, 0.1), c: dark, at: [dx, 16.4, 2 + dz], turn: [0, t, 0] }, { g: rod(0.75, 0.75, 0.1, 20), c: dark, at: [dx, 17.55, 2 + dz], turn: [Math.PI / 2, 0, -t] })
        for (let k = 0; k < 5; k++) P.push({ g: box(1.4, 0.07, 0.16), c: trim, at: [dx * 1.02, 15.5 + k * 0.42, 2 + dz * 1.02], turn: [0, t, 0] })
        G.push({ g: rod(1.02, 1.02, 0.06, 32), c: '#c8b48c', at: [dx * 1.01, 13.7, 2 + dz * 1.01], turn: [Math.PI / 2, 0, -t] })
        P.push({ g: box(0.09, 0.66, 0.04), c: dark, at: [dx * 1.04, 13.98, 2 + dz * 1.04], turn: [0, t, 0] }, { g: box(t ? 0.04 : 0.5, 0.09, t ? 0.5 : 0.04), c: dark, at: [dx * 1.04 + (t ? 0 : 0.2), 13.7, 2 + dz * 1.04 - (t ? Math.sign(dx) * 0.2 : 0)] })
        G.push({ g: box(0.4, 1.3, 0.05), c: '#a86c34', at: [dx, 7.5, 2 + dz], turn: [0, t, 0] })
      }
      P.push({ g: new ConeGeometry(4, 11.5, 8), c: slate, at: [0, T + 5.9, 2], turn: [0, Math.PI / 8, 0] }, { g: rod(0.07, 0.07, 1.8, 6), c: trim, at: [0, T + 12.3, 2] }, { g: box(0.8, 0.09, 0.09), c: trim, at: [0, T + 12.6, 2] })
      const lip = drift(5.9, 0.3, 5.9, 77); lip.translate(0, T + 0.3, 2); S.push(lip)
      const M = new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeRotationY(-0.28))
      const a = solid(P), b = solid(G); a.applyMatrix4(M); b.applyMatrix4(M); wood.push(a); glow.push(b)
      for (const g of S) { g.applyMatrix4(M); snow.push(g.toNonIndexed()) }
      lights.push(new Vector3(0, 2.4, 6.4).applyMatrix4(M))
    }

    // street lamps, and a rail fence beside the street
    const F: Part[] = [], Fg: Part[] = []
    for (const [z, s] of [[-24, 1], [-40, -1], [-56, 1], [-70, -1], [-92, 1]]) {
      const x = px(z) + s * 2.6, y = h(x, z)
      F.push({ g: rod(0.07, 0.1, 3.6, 8), c: '#22242c', at: [x, y + 1.5, z] }, { g: box(0.7, 0.07, 0.07), c: '#22242c', at: [x - s * 0.3, y + 3.28, z] }, { g: rod(0.04, 0.26, 0.2, 8), c: '#22242c', at: [x - s * 0.6, y + 3.14, z] })
      Fg.push({ g: box(0.26, 0.36, 0.26), c: '#eaaa58', at: [x - s * 0.6, y + 2.86, z] })
      lights.push(new Vector3(x - s * 0.6, y + 2.8, z))
    }
    for (const side of [-1, 1]) for (let z = -2; z > -44; z -= 1.9) {
      const x = px(z) + side * 2.5, x2 = px(z - 1.9) + side * 2.5, y = h(x, z), y2 = h(x2, z - 1.9)
      F.push({ g: box(0.16, 1.5, 0.16), c: '#3e2c22', at: [x, y + 0.35, z] }, { g: box(0.22, 0.12, 0.22), c: '#c4cce0', at: [x, y + 1.14, z] })
      for (const k of [0.5, 0.9]) F.push({ g: box(Math.hypot(x2 - x, 1.9), 0.09, 0.07), c: '#4a3428', at: [(x + x2) / 2, (y + y2) / 2 + k, z - 0.95], turn: [0, Math.atan2(1.9, x2 - x), Math.atan2(y2 - y, 1.9)] })
    }
    wood.push(solid(F)); glow.push(solid(Fg))

    // ---------------------------------------------------------------- materials
    const N = lights.length, uni = { uL: { value: lights } }
    const LAMP = `uniform vec3 uL[${N}]; vec3 lampL(vec3 w,vec3 nn){ vec3 s=vec3(0.); for(int i=0;i<${N};i++){ vec3 v=uL[i]-w; float q=dot(v,v); if(q<90.) s+=vec3(1.,.5,.17)*(.25+.75*max(dot(nn,v*inversesqrt(q)),0.))*(1.-q/90.)*2.1/(1.+q*.3); } return s; }`
    l.add(mergeGeometries(wood), l.mat({
      colors: true, side: DoubleSide, uniforms: uni, decl: LAMP,
      frag: `float a=fb(vec2(vW.x+vW.z,vW.y*.6)*2.2), g=vn(vec2((vW.x+vW.z)*7.,vW.y*1.3));
float wd=step(vC.b*1.6,vC.r); float board=smoothstep(.1,.0,fract(vW.y*3.8)); float stone=step(abs(vC.r-vC.b),.06)*step(.12,vC.r)*step(vC.r,.3);
vec2 q=vec2((vW.x+vW.z)*2.2+mod(floor(vW.y*3.),2.)*.5,vW.y*3.); float joint=max(smoothstep(.12,.0,fract(q.x)),smoothstep(.14,.0,fract(q.y)));
c=vC*(.62+.5*a+.28*g*wd); c*=1.-.45*board*wd*step(abs(n.y),.5); c*=mix(1.,(1.-.4*joint)*(.65+.7*h21(floor(q))),stone);
vec3 al_=c; c=lit(c,n,vW,0.,.7); c+=al_*lampL(vW,n)*.6;`,
    }), undefined, { cast: true })
    l.add(mergeGeometries(glow), l.mat({ colors: true, side: DoubleSide, frag: 'float fl=vn(vec2((vW.x+vW.z)*2.6,vW.y*2.)); c=vC*(1.25+1.6*fl)*(.97+.03*sin(uT*2.+vW.x));' }))
    const snowMat = l.mat({
      side: DoubleSide, uniforms: uni, decl: LAMP,
      frag: `float a=fb(vW.xz*.8+vW.y), g=vn(vW.xz*9.+vW.y*4.); n=bend(n,vW.xz*1.8+vW.y,.45);
c=vec3(.62,.67,.78)*(.88+.18*a+.06*g); vec3 al_=c; c=lit(c,n,vW,0.,.45); c+=al_*lampL(vW,n)*.45;`,
    })
    l.add(mergeGeometries(snow), snowMat, undefined, { cast: true })
    const ground = l.mat({
      uniforms: uni,
      decl: LAMP + ` float street(vec2 p){ float z=p.y; float x=1.5+5.5*sin((z+8.)*.045)*smoothstep(-4.,34.,-z)+1.2*sin(z*.13); return abs(p.x-x); }`,
      frag: `float a=fb(vW.xz*.09), b=fb(vW.xz*.7), g=vn(vW.xz*11.); float far=1./(1.+length(vW-cameraPosition)*.03);
vec3 fl=n; n=bend(n,vW.xz*.55,.7); n=bend(n,vW.xz*3.,.35*far);
c=vec3(.58,.64,.76)*(.86+.2*a+.1*b+.07*g*far);
float crag=smoothstep(.86,.72,fl.y+(fb(vW.xz*.23)-.5)*.3+(b-.5)*.12)*step(48.,abs(vW.x-6.)); c=mix(c,vec3(.035,.045,.075)*(.6+1.1*fb(vec2(vW.x+vW.z,vW.y*3.)*.35)),crag);
float sd=street(vW.xz)+(b-.5)*.7; float road=smoothstep(2.,1.1,sd); float rut=smoothstep(.28,.08,abs(sd-.75))*road;
c=mix(c,vec3(.21,.22,.26)*(.75+.5*g)+vec3(.2,.22,.27)*smoothstep(.5,.75,b),road*.85); c*=1.-.35*rut;
float tracks=step(.5,fract((vW.x*.8+vW.z*.35)*.9))*smoothstep(.22,.12,length(fract(vW.xz*vec2(1.3,1.6))-.5))*smoothstep(.12,.0,abs(vW.x+8.+vW.z*.35+sin(vW.z*.2)*2.)-.4); c*=1.-.3*tracks;
vec3 al_=c; c=lit(c,n,vW,0.,.1); c+=al_*lampL(vW,n);
c+=vec3(.5,.55,.8)*step(.995,vn(vW.xz*23.))*far*.25;`,
    })
    l.add(field(-150, 160, -260, 16, l.q ? 380 : 240, l.q ? 360 : 220, h, 1.5), ground, undefined, { cast: true })

    // ---------------------------------------------------------------- forest: on the valley sides and behind the village
    const trees = [], big = []
    const free = (x: number, z: number) => Math.abs(x - px(z)) > 4 && HOUSES.every(o => Math.hypot(x - o[0], z - o[1]) > 8) && Math.hypot(x - CH[0], z - CH[1] + 5) > 13
    for (let i = 0; i < l.n(2300); i++) {
      const x = (r() - 0.5) * 290 + 5, z = -28 - r() * 225
      const wild = Math.abs(x - 6) > 48 || z < -130
      if (!free(x, z) || (wild ? fbm(x * 0.035, z * 0.035, 3) < -0.12 : r() > 0.05)) continue
      const s = 3.5 + r() * 6
      // close to the watcher only the finer fir will do
      ;(z > -52 && !wild ? big : trees).push(place([x, h(x, z) - 0.3, z], r() * 6.3, [s * 1.1, s, s * 1.1]))
    }
    for (const [x, z, s] of [[-20, -16, 10], [-25, -24, 8], [-17, -27, 6], [-29, -12, 9], [-23, -36, 7], [30, -20, 8.5], [35, -28, 10], [27, -12, 6], [41, -18, 9], [-15, -6, 5]]) big.push(place([x, h(x, z) - 0.4, z], x, [s * 1.1, s, s * 1.1]))
    const pine = needles(l, '#1c2c30', '#080e14', { snow: '#8f9cbc', rim: 0.5 })
    l.many(fir(3, 8, 8), pine, trees, { cast: true })
    // the near firs get ragged boughs and patchy snow
    const nearPine = l.mat({
      side: DoubleSide, cover: true,
      frag: `float k=vn(vec2(vW.x*17.+vW.z*11.,vW.y*19.)), m=fb(vec2(vW.x+vW.z,vW.y*1.6)*2.6); al=vU.y<0.?1.:step(vU.x*.75+k*.55,1.02); if(al<.5) discard;
c=mix(vec3(.006,.012,.014),vec3(.025,.05,.05),vU.x*(.5+.8*k)); float s=smoothstep(.34,.7,vU.x*.55+m*.75+(k-.5)*.35-.1)*step(0.,vU.y); c=mix(c,vec3(.34,.4,.53)*(.7+.5*k),s); c=lit(c,normalize(vN),vW,.35,.5);`,
    })
    l.many(fir(7, 30, 17), nearPine, big, { cast: true })

    // snow-capped stones and dry stalks poking through on the near slope
    const stones = [], sr = rand(9)
    for (let i = 0; i < 70; i++) { const x = (sr() - 0.5) * 70, z = 2 - sr() * 34, q = 0.15 + sr() ** 3 * 0.9; if (free(x, z) && Math.abs(x - px(z)) > 4) stones.push(place([x, h(x, z) - q * 0.3, z], sr() * 6.3, [q * 1.3, q * 0.7, q])) }
    l.many(boulder(5, 0.8, 16), rock(l, { rock: '#3c4256', dark: '#181c2a', snow: '#aab6d4', snowAt: -20, scale: 1.3, bump: 1.6, rim: 0.3 }), stones, { cast: true })
    grass(l, 2600, { root: '#2a2624', tip: '#8c8478', tall: 0.55, wide: 0.012, thru: 0.4 }, { near: 8, far: 46, h, ok: (x, z) => fbm(x * 0.2 + 5, z * 0.2, 3) > 0.2 && Math.abs(x - px(z)) > 3.6 && free(x, z), seed: 6, power: 1 })

    // ---------------------------------------------------------------- mountains: forested foothills and two great ranges with the last light on them
    const glowSnow = 'float al_h=smoothstep(uR.z+20.,uR.z+190.,vW.y+(a-.5)*30.); c+=vec3(1.05,.36,.27)*sn*al_h*max(dot(n,normalize(vec3(.9,.25,.2)))+.15,0.);'
    const hill = rock(l, { rock: '#1c2a36', dark: '#0c141e', snow: '#7c8aac', snowAt: 24, scale: 0.09, bump: 2.4, rim: 0.1 })
    const peaks = rock(l, { rock: '#39415a', dark: '#1a2034', snow: '#a8b4d4', snowAt: 22, scale: 0.028, bump: 1.7, rim: 0.2, extra: glowSnow })
    const range = (m: ReturnType<typeof rock>, z: number, deep: number, wide: number, high: number, seed: number, dip: number) => l.add(field(-wide, wide, z - deep, z + deep, l.q ? 440 : 240, l.q ? 110 : 60, (x, y) => {
      const v = (y - z - fbm(x / (high * 3) + seed, seed, 3) * deep * 0.55) / deep, k = smooth(0, 1, 1 - Math.abs(v))
      const e = ridged(x / (high * 1.2) + seed, y / (high * 1.2), 7), mm = 0.6 + 0.8 * fbm(x / (high * 2.2) + seed * 3, 2.2, 3)
      return -4 + high * k * Math.max(0.12, mm - dip * Math.exp(-(((x - wide * 0.04) / (wide * 0.22)) ** 2))) * (0.28 + 1.12 * e + 0.09 * ridged(x / (high * 0.17), y / (high * 0.17), 3))
    }), m)
    range(hill, -330, 80, 480, 62, 3.3, 0.55)
    range(peaks, -620, 190, 900, 200, 8.6, 0.25)
    range(peaks, -1250, 300, 1900, 330, 2.2, 0.1)
    mist(l, [{ at: [-40, 5, -140], w: 170, h: 11, a: 0.55 }, { at: [70, 7, -185], w: 190, h: 14, a: 0.6 }, { at: [0, 16, -265], w: 420, h: 26, a: 0.6 }, { at: [-200, 30, -450], w: 500, h: 45, a: 0.5 }, { at: [240, 34, -470], w: 500, h: 45, a: 0.5 }])

    // ---------------------------------------------------------------- smoke: rises from every chimney and leans with the wind
    const puffs: Matrix4[] = []
    for (const c of chimneys) for (let i = 0; i < l.n(14); i++) puffs.push(new Matrix4().makeScale(1, 1, 1).setPosition(c.x, c.y + i * 0.0007, c.z).multiply(new Matrix4().makeScale(1 + i * 0.001, 1, 1)))
    l.many(new PlaneGeometry(2, 2), l.mat({
      side: DoubleSide, blend: true,
      decl: '',
      place: `{ float t=fract(uT*.055+float(gl_InstanceID%14)/14.+h21(m[3].xz)); vH=t; vK=h21(vec2(float(gl_InstanceID),3.));
vec3 c0=m[3].xyz+vec3(t*t*4.5+t*.8+sin(t*9.+vK*6.)*.25*t, t*6.5, t*t*.9+cos(t*7.+vK*9.)*.2*t);
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x+up2*position.y)*(.22+t*1.7); vN=vec3(0.,1.,0.); }`,
      frag: `vec2 q=vU*2.-1.; float f=fb(q*1.6+vK*20.+vec2(0.,-uT*.25)); float e=smoothstep(1.,.15,length(q)+(f-.5)*.9);
al=e*smoothstep(.0,.05,vH)*pow(1.-vH,1.1)*.85*smoothstep(.15,.6,f+.15); c=mix(vec3(.19,.2,.28),vec3(.52,.48,.56),clamp(q.y*.5+.5+(f-.5),0.,1.));`,
    }), puffs, { order: 7 })

    sleigh(l)
    l.shadow([4, 0, -60], 75)
    flakes(l, 900, { kind: 'snow', a: '#dce4f8', box: [55, 24, 55], at: [0, 11, -20], size: 0.04, fall: 0.8, drift: 0.55, blur: 0.4 })
    flakes(l, 25, { kind: 'snow', a: '#dce4f8', box: [16, 9, 8], at: [0, 12, 4], size: 0.045, fall: 0.8, drift: 0.5, blur: 0.9, lens: true })
  },
}
export default scene
