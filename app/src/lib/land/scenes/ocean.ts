// Summer: a warm turquoise bay seen from a flowering cliff, tall cumulus, a rock arch, green islands, a small white sail.
import { BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Matrix4, RingGeometry, Vector3, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { boulder, fbm, field, mix, noise, rand, rgb, ridged, rock, rod, smooth, solid, box, paint, type Build, type Land, type Part, type V3 } from '../kit'
import { bark, crown, flakes, grass, grow, mist, place, plumes, spray, strew, wood } from '../plants'

const SEA = -22

// the headland: flat in front, rising to the right, falling steeply into the bay
const edge = (x: number) => 11 + 4.5 * fbm(x * 0.2 + 4, 2, 3) + Math.max(0, x - 1) * 0.35 - Math.max(0, -x) * 0.22
const h = (x: number, z: number) => {
  const d = -z
  return 0.18 * fbm(x * 0.25, z * 0.25, 4) + 0.03 * fbm(x * 1.4, z * 1.4, 2) + Math.min(2.4, 0.018 * Math.max(0, x - 2) ** 1.9) - 0.03 * d + 1.5 * Math.exp(-((x + 7.5) ** 2 + (z + 11) ** 2) / 7)
    - 26 * smooth(edge(x) - 1, edge(x) + 9, d + fbm(x * 0.5, z * 0.5, 3))
}

/** A mountain range: one connected chain of ridges with gullies and foothills, from `x0` to `x1` around depth `z`. */
export function range(l: Land, m: ShaderMaterial, o: { x0: number; x1: number; z: number; depth: number; high: number; base: number; seed: number; nx?: number; nz?: number }) {
  const H = o.high, s = o.seed
  const g = field(o.x0, o.x1, o.z - o.depth, o.z + o.depth, Math.round((o.nx ?? 360) * (l.q ? 1 : 0.6)), Math.round((o.nz ?? 80) * (l.q ? 1 : 0.6)), (x, z) => {
    const v = (z - o.z - fbm(x / (H * 2.4) + s, 1.7, 3) * o.depth * 0.45) / o.depth, k = Math.max(0, 1 - v * v)
    const ends = smooth(o.x0, o.x0 + (o.x1 - o.x0) * 0.16, x) * (1 - smooth(o.x1 - (o.x1 - o.x0) * 0.16, o.x1, x))
    const wx = x + fbm(x / H + s, z / H, 3) * H * 0.45
    const crest = ridged(wx / (H * 1.5) + s * 7, z / (H * 1.5) + 3, 6), tall = 0.72 + 0.75 * fbm(x / (H * 2.1) + s * 3, 0.4, 3)
    const gully = ridged(wx / (H * 0.34) + s, z / (H * 0.9), 4)
    return o.base - 2 + H * Math.pow(k, 1.25) * ends * tall * (0.18 + 1.25 * crest + 0.16 * gully)
  })
  return l.add(g, m)
}

/** Wooded mountains: forest on the gentle ground, bare layered rock where it is steep. */
export function wooded(l: Land, level: number, o: { forest: string; forest2: string; rock: string; cliff?: number }) {
  return l.mat({
    decl: 'uniform vec3 wA,wB,wR;', uniforms: { wA: { value: rgb(o.forest) }, wB: { value: rgb(o.forest2) }, wR: { value: rgb(o.rock) } },
    frag: /* glsl */`vec2 q=vec2(vW.x+vW.z*.4,vW.y); float a=fb(q*.016), b=fb(q*.09+a*3.), t=vn(vW.xz*.42+vW.y*.3);
float steep=smoothstep(.0,.16,${(o.cliff ?? 0.66).toFixed(2)}-n.y+(b-.5)*.55);
vec3 nn=bend(n,q*.07,2.2);
vec3 wood=mix(wA,wB,smoothstep(.3,.7,a+(b-.5)*.6))*(.55+.9*t);
float layer=vn(vec2(vW.y*.28+fb(vW.xz*.03)*4.,2.)), crack=vn(vec2((vW.x+vW.z)*.35,vW.y*.05));
vec3 stone=wR*(.6+.65*layer)*(.75+.5*crack)*(.8+.4*b);
c=mix(wood,stone,steep);
c=mix(c,wR*1.35,smoothstep(4.,.6,vW.y-(${level.toFixed(1)})));
c*=mix(.5,1.,smoothstep(0.,1.8,vW.y-(${level.toFixed(1)})));
c=lit(c,nn,vW,.12*(1.-steep),.25);`,
  })
}

/** A natural rock arch: a thick, broken tube from foot to foot. */
export function arch(seed: number, span: number, high: number, thick: number): BufferGeometry {
  const A = 170, K = 64, P: number[] = [], I: number[] = [], U: number[] = []
  for (let i = 0; i <= A; i++) {
    const t = i / A, a = Math.PI * (t * 1.16 - 0.08), c = Math.cos(a), s = Math.sin(a)
    const x = -Math.sign(c) * Math.pow(Math.abs(c), 0.75) * span / 2, y = Math.sign(s) * Math.pow(Math.abs(s), 0.7) * high
    const nx = -c * high, ny = s * span / 2, l = Math.hypot(nx, ny), R = thick * (1 + 1.1 * Math.pow(Math.abs(c), 3) + 0.25 * fbm(t * 5 + seed, 1, 3))
    for (let k = 0; k <= K; k++) {
      const b = k / K * Math.PI * 2, cb = Math.cos(b), sb = Math.sin(b)
      const r = R * (1 + 0.45 * fbm(cb * 1.6 + t * 9 + seed, sb * 1.6 + t * 4, 4) + 0.12 * fbm(cb * 5 + t * 30, sb * 5 + seed, 3))
      // weathering: hard layers stand out as ledges, soft ones are washed back, cracks run down
      const px = x + nx / l * cb * r, py = y + ny / l * cb * r, pz = sb * r * 1.15
      const layer = noise(py * 0.62 + fbm(px * 0.11, pz * 0.11, 3) * 3.4 + seed, 0.5), crack = ridged(px * 0.33 + pz * 0.2 + seed, py * 0.09, 4)
      const w = r * (0.11 * smooth(-0.2, 0.3, layer) - 0.06 - 0.24 * smooth(0.55, 0.95, crack) + 0.16 * fbm(px * 0.45, py * 0.45 + pz * 0.3, 4))
      const ux = nx / l * cb, uy = ny / l * cb * 0.5, uz = sb
      P.push(px + ux * w, py + uy * w, pz + uz * w); U.push(t, k / K)
      if (i < A && k < K) { const o = i * (K + 1) + k, n = o + K + 1; I.push(o, o + 1, n, o + 1, n + 1, n) }
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

/** Surf that breathes around the foot of a rock. */
function surf(l: Land, at: [number, number, number][]) {
  const m = l.mat({
    side: DoubleSide, blend: true,
    frag: `vec2 q=vU*2.-1.; float r=length(q); float fo=vn(vW.xz*.55+vec2(uT*.35,0.))*.6+vn(vW.xz*1.6-vec2(0.,uT*.5))*.4; float ph=sin(r*16.-uT*1.3+fb(vW.xz*.12)*9.)*.5+.5;
al=smoothstep(1.,.75,r)*smoothstep(.3,.68,fo+ph*.25+(.8-r)*.7); c=uAmb*1.1+uSunC*.42;`,
  })
  const rings = at.map(([x, z, r]) => { const g = new RingGeometry(r * 0.45, r, 56, 3), u = g.attributes.uv, p = g.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, p.getX(i) / r * 0.5 + 0.5, p.getY(i) / r * 0.5 + 0.5); g.rotateX(-Math.PI / 2); g.translate(x, SEA + 0.12, z); return g })
  l.add(mergeGeometries(rings)!, m, undefined, { order: 1 }); for (const g of rings) g.dispose()
}

/** A sail: a curved triangle. */
function sail(foot: number, high: number, belly: number, back: number): BufferGeometry {
  const N = 14, P: number[] = [], I: number[] = [], U: number[] = []
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const v = j / N, u = i / N, w = foot * (1 - v) * back
    P.push(u * w, v * high, Math.sin(u * Math.PI) * Math.sin((v * 0.8 + 0.1) * Math.PI) * belly); U.push(u, v)
    if (i < N && j < N) { const a = j * (N + 1) + i, b = a + N + 1; I.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

function boat(l: Land, at: V3, size: number) {
  const p: Part[] = [
    { g: rod(1, 0.55, 1.1, 20), c: '#f4efe6', at: [0, 0.35, 0], size: [4.4, 1, 1.25] },
    { g: box(7.2, 0.14, 1.9), c: '#9a5a34', at: [0, 0.92, 0] },
    { g: box(2.4, 0.6, 1.4), c: '#f4efe6', at: [-1.2, 1.25, 0] },
    { g: rod(0.07, 0.11, 13), c: '#5a4636', at: [0.4, 7.2, 0] },
    { g: sail(5, 11.4, 0.9, -1), c: '#fff8ea', at: [0.3, 2.1, 0] },
    { g: sail(4.2, 9.4, 0.7, 1), c: '#fbeedd', at: [0.7, 1.5, 0], turn: [0, 0, 0.06] },
  ]
  const m = l.add(solid(p), paint(l, { wear: 0.06, scale: 1, rim: 0.7, extra: 'c+=vC*uSunC*.07*smoothstep(1.,2.5,vW.y-(' + SEA.toFixed(1) + '));' }), at)
  m.scale.setScalar(size)
  // the white wake
  const wake = l.mat({ side: DoubleSide, blend: true, frag: `float u=vU.x, v=abs(vU.y*2.-1.); float fo=vn(vW.xz*1.3+vec2(uT*.8,0.)); al=smoothstep(1.,.2,u)*smoothstep(1.,.2,v/(.25+u*.75))*smoothstep(.3,.75,fo)*.75; c=uAmb+uSunC*.3;` })
  const g = field(-28, 0, -1.8, 1.8, 2, 2, () => 0)
  const u = g.attributes.uv, pos = g.attributes.position; for (let i = 0; i < u.count; i++) u.setXY(i, -pos.getX(i) / 28, pos.getZ(i) / 3.6 + 0.5)
  l.add(g, wake, [at[0] - 3 * size, SEA + 0.1, at[2]], { order: 1 })
  l.each(t => { m.position.set(at[0] + Math.sin(t * 0.03) * 3, at[1] - 0.1 + Math.sin(t * 0.9) * 0.1, at[2]); m.rotation.set(0.17 + Math.sin(t * 0.7) * 0.025, 0.55, Math.sin(t * 0.9 + 1) * 0.015, 'YXZ'); m.updateMatrix() })
}

/** Wild flowers: a thin stem and a round head of petals, bowing with the grass. */
function flowers(l: Land, count: number, head: string, heart: string, size: number, o: Parameters<typeof strew>[2]) {
  const petal = new CircleGeometry(0.5, 7)
  const parts: Part[] = [{ g: rod(0.008, 0.012, 1, 4), c: '#3f6a24', at: [0, 0.5, 0] }, { g: new CircleGeometry(size * 0.42, 8), c: heart, at: [0, 1.006, 0], turn: [-Math.PI / 2, 0, 0] }]
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; parts.push({ g: petal.clone(), c: head, at: [Math.cos(a) * size * 0.62, 1 + 0.012, Math.sin(a) * size * 0.62], turn: [-Math.PI / 2 + 0.25, -a + Math.PI / 2, 0], size: [size * 1.1, size * 1.5, 1] }) }
  petal.dispose()
  const m = l.mat({
    colors: true, side: DoubleSide,
    shape: 'float gu=gust(m[3].xz); vec2 wd=vec2(.93,.36)*uWind;',
    place: 'float tl=length(m[1].xyz), b=clamp(p.y,0.,1.); b*=b; w.xz+=wd*b*tl*(.05+gu*.3)+vec2(sin(uT*2.+sd*40.),cos(uT*1.6+sd*50.))*b*tl*.05;',
    frag: 'c=vC*(.85+.3*vK); c=lit(c,normalize(vec3(0.,1.,0.)+n*.3),vW,.6,0.);',
  })
  l.many(solid(parts), m, strew(l, l.n(count), o).map(p => place([p.x, p.y - 0.02, p.z], p.r() * 6.283, [1, 0.22 + 0.3 * p.r(), 1], new Vector3((p.r() - 0.5) * 0.5, 1, (p.r() - 0.2) * 0.6))))
}

const scene: Build = {
  look: {
    sun: [0.34, 0.3, -1], sunCol: '#ffe2b4', sunPow: 3, disc: 0.035, glow: '#ffd6a0', glowPow: 0.55,
    top: '#154d9e', mid: '#4e98d8', hor: '#e2dcc6', sky: '#a8cdf0', ground: '#7c6a48', amb: 0.75,
    haze: [0.00075, 0.012, SEA, 0.94],
    exposure: 0.83, dark: '#14305c', light: '#ffe2b4', tint: 0.32, sat: 1.04, contrast: 1.38, bloom: 0.28, rays: 0.25, vignette: 0.42,
  },
  shot: { from: [0, 2.3, 1], to: [0, 2.12, -12], fov: 39, sway: [0.3, 0.08, 0.1] },
  make(l) {
    // tall cumulus towers standing on the horizon
    l.sky(/* glsl */`{ float az=atan(d.x,-d.z), el=d.y;
  vec2 p=vec2(az*14.,el*17.); p+=(vec2(vn(p*1.7+uT*.02),vn(p*1.7+9.))-.5)*.1;
  // rounded lumps at three sizes make the edge, soft noise the shading inside
  float b1=vn(p*1.3+uT*.008), b2=vn(p*3.1+5.), b3=vn(p*7.+3.);
  float bump=(smoothstep(.0,.7,1.-abs(2.*b1-1.))-.7)*.028+(smoothstep(.0,.8,1.-abs(2.*b2-1.))-.65)*.011+(b3-.5)*.004;
  // five towers: place, half width, height
  vec3 cl[6]=vec3[](vec3(-.56,.17,.12),vec3(-.27,.2,.23),vec3(-.08,.13,.11),vec3(.17,.12,.075),vec3(.46,.19,.17),vec3(.68,.13,.1));
  float body=-1., hh=0.; for(int i=0;i<6;i++){ float u=(az-cl[i].x)/cl[i].y; float top=cl[i].z*sqrt(max(1.-u*u,0.))*(.8+.4*vn(vec2(az*22.,float(i)*7.)));
    float bd=min(top-el,(1.-abs(u))*.09)+bump; if(bd>body){ body=bd; hh=(el-.02)/max(cl[i].z,.01); } }
  float low=.028+.022*vn(vec2(az*11.,1.))-el+bump*.5; if(low>body){ body=low; hh=el/.06; }
  float edge=body; body+=bump*smoothstep(.07,0.,body-bump);
  float a=smoothstep(-.002,.022,body+(vn(p*13.)-.5)*.006)*smoothstep(.008,.03,el)*.96;
  float sm=vn(p*1.1+2.), sm2=vn(p*1.1+vec2(.45,.5)+2.), dt=vn(p*3.+1.)-vn(p*3.+vec2(1.3,1.5)+1.);
  float li=clamp(hh*.8+(sm-sm2)*.6+dt*.18+smoothstep(.04,0.,edge)*.5,0.,1.);
  vec3 cc=mix(vec3(.25,.36,.6),vec3(.98,.86,.72),smoothstep(.02,1.,li));
  cc+=uGlow*pow(max(s,0.),10.)*smoothstep(.04,0.,body)*1.2;
  cc=mix(uHor*.95,cc,smoothstep(.0,.09,el));
  c=mix(c,cc,a);
  float w=smoothstep(.55,.9,fb(vec2(az*3.+uT*.004,el*30.)))*smoothstep(.2,.34,el); c=mix(c,vec3(.8,.86,1.),w*.35*(1.-a)); }`)
    l.sea(SEA, { deep: '#087f92', wave: 0.6, scale: 0.9, mirror: 0.75, glint: 1.1 })
    // the turquoise of a shallow bay, laid thinly over the mirror
    const veil = l.mat({ blend: true, frag: `vec3 e=cameraPosition-vW; float l=length(e); float na=fb(vW.xz*.018+3.), m=fb(vW.xz*.07+vec2(uT*.03,0.));
float shallow=smoothstep(.45,.68,na+(m-.5)*.35); c=mix(vec3(.004,.1,.19),vec3(.02,.42,.34),shallow);
al=.72*smoothstep(1500.,250.,l); float sp=pow(max(dot(reflect(-e/l,normalize(vec3((vn(vW.xz*.9+uT)-.5)*.3,1.,(vn(vW.xz*.9-uT*.8)-.5)*.3))),uSun),0.),40.); c+=uSunC*sp*.5; al=max(al,sp);` })
    l.add(field(-500, 500, -1500, -20, 40, 60, () => 0), veil, [0, SEA + 0.015, 0], { order: -1 })

    const stone = rock(l, { rock: '#d6b08a', dark: '#5c443c', grow: '#465c2c', growAt: 0.7, scale: 0.16, bump: 1.6, rim: 0.7, extra: `float st=vn(vec2(vW.y*.6+fb(vW.xz*.22+vW.y*.05)*6.,1.))*.65+vn(vec2(vW.y*2.2+fb(vW.xz*.5)*3.,7.))*.35; c*=mix(vec3(.74,.62,.56),vec3(1.2,1.06,.88),smoothstep(.3,.7,st)); c*=mix(.4,1.,smoothstep(.0,3.2,vW.y-(${SEA.toFixed(1)})));` })
    const near = wooded(l, SEA, { forest: '#1f3a22', forest2: '#56662c', rock: '#a08a72' }), mid = wooded(l, SEA, { forest: '#24402f', forest2: '#4e5f38', rock: '#968678' })
    const far = wooded(l, SEA, { forest: '#33485a', forest2: '#4a5a62', rock: '#8c8494', cliff: 0.8 })
    // the great arch and its stacks
    const a = l.add(arch(3.1, 34, 26, 4.6), stone, [36, SEA, -150]); a.rotation.y = -0.22; a.updateMatrix()
    l.many(boulder(2.2, 1, 48), stone, [place([60, SEA + 5, -163], 0.5, [8, 24, 8]), place([70, SEA + 2, -150], 2, [6, 12, 6]), place([11, SEA + 1, -172], 4, [4, 9, 4]), place([52, SEA, -146], 1, [3, 4, 3])])
    // three ranges behind each other: wooded headlands, a second chain, far peaks
    range(l, near, { x0: -430, x1: -70, z: -460, depth: 95, high: 62, base: SEA, seed: 1.4 })
    range(l, near, { x0: 105, x1: 520, z: -400, depth: 100, high: 82, base: SEA, seed: 4.2 })
    range(l, mid, { x0: -900, x1: -20, z: -880, depth: 190, high: 135, base: SEA, seed: 2.6 })
    range(l, mid, { x0: 130, x1: 950, z: -960, depth: 190, high: 150, base: SEA, seed: 6.3 })
    range(l, far, { x0: -1900, x1: 1900, z: -2100, depth: 420, high: 210, base: SEA, seed: 8.1, nx: 520 })
    surf(l, [[19.5, -153.7, 15], [52.6, -146.3, 16], [61, -163, 14], [70, -150, 9], [11, -172, 7]])
    mist(l, [{ at: [-200, SEA + 8, -640], w: 1100, h: 34, a: 0.6 }, { at: [240, SEA + 10, -640], w: 900, h: 40, a: 0.55 }, { at: [0, SEA + 24, -1500], w: 3200, h: 90, a: 0.7 }])
    boat(l, [-27, SEA, -150], 1.5)
    boat(l, [-92, SEA, -320], 1)

    // the flowering headland
    const turf = l.mat({ frag: 'float a=fb(vW.xz*.9),b=vn(vW.xz*.4)*.6+vn(vW.xz*1.7)*.4; c=mix(vec3(.03,.055,.012),mix(vec3(.07,.11,.028),vec3(.18,.15,.055),smoothstep(.45,.75,b)),.35+.5*a); float cliff=smoothstep(.75,.45,n.y); c=mix(c,vec3(.3,.2,.12)*(.4+.9*fb(vec2(vW.x*.7,vW.y*2.))),cliff); c=lit(c,mix(n,vec3(0.,1.,0.),.3),vW,.35,.3);' })
    l.add(field(-34, 34, -34, 5, 150, 120, h, 0.8), turf)
    const on = (x: number, z: number) => h(x, z) > -3
    grass(l, 62000, { root: '#18280f', tip: '#6d8e3c', dry: '#b8a45a', tall: 0.27, wide: 0.016 }, { near: 1.5, far: 22, h, ok: on, power: 1.3 })
    const patch = (s: number, t: number) => (x: number, z: number) => on(x, z) && fbm(x * 0.45 + s, z * 0.45, 2) > t
    plumes(l, 110, { stalk: '#7a7a34', head: '#f2dca0', tall: 0.62 }, { near: 4, far: 17, h, seed: 9, power: 1, ok: (x, z) => on(x, z) && Math.abs(x) > 1.5 && fbm(x * 0.5 + 21, z * 0.5, 2) > 0.14 })
    flowers(l, 800, '#fff6ea', '#e8a411', 0.04, { near: 4.5, far: 17, h, seed: 2, ok: patch(3, 0.1), power: 1 })
    flowers(l, 520, '#ff5a3c', '#38121a', 0.052, { near: 4.5, far: 17, h, seed: 5, ok: patch(17, 0.18), power: 1 })
    flowers(l, 620, '#ffc51e', '#c25a08', 0.032, { near: 4.5, far: 18, h, seed: 8, ok: patch(31, 0.15), power: 1 })
    flowers(l, 420, '#a56be8', '#ffe070', 0.034, { near: 4.5, far: 14, h, seed: 11, ok: patch(47, 0.1), power: 1 })

    // a flowering bush and pale boulders at the right edge
    const bx = 6.7, bz = -10.5, t = grow({ seed: 8, tall: 0.55, thick: 0.11, levels: 4, bends: 0.6, rise: 0.04, wide: 1.25, kids: 5, lean: [-0.15, 1, 0.1] }), at: V3 = [bx, h(bx, bz) - 0.1, bz]
    l.many(wood(t, 0.006), bark(l, '#8a6a50', '#2e2018', 0.8), [place(at, 0.4, 1)], { cast: true })
    crown(l, t.tips, at, 0.4, 1, { map: spray('leaf', 5), a: '#5f9a3a', b: '#173818', each: 5, big: 0.2, spread: 0.3, thru: 0.9 })
    crown(l, t.tips, [at[0], at[1] + 0.06, at[2] + 0.08], 0.4, 1, { map: spray('blossom', 9), a: '#ff6aa8', b: '#a8145e', each: 2.6, big: 0.21, spread: 0.3, thru: 0.8, seed: 3 })
    const pale = rock(l, { rock: '#cbb59a', dark: '#5a4a44', scale: 5, bump: 1.3, rim: 1 })
    const r = rand(12)
    l.many(boulder(4), pale, ([[-5.4, -9.4, 0.62], [-6.2, -10.4, 0.4], [5.2, -9.6, 0.34], [7.6, -9.8, 0.7], [1.6, -12.4, 0.3], [-1.9, -13.5, 0.45]] as V3[]).map(([x, z, s]) => place([x, h(x, z) + s * 0.1, z], mix(0, 6, r()), s)), { cast: true })
    l.shadow([0, 0, -9], 13)

    // gulls circling far out
    const bird = new BufferGeometry(); bird.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0.3, -1.4, 0.15, -0.15, -0.3, 0, -0.1, 0, 0, 0.3, 0.3, 0, -0.1, 1.4, 0.15, -0.15, 0, 0, 0.3, -0.3, 0, -0.1, 0.3, 0, -0.1]), 3)); bird.computeVertexNormals()
    const gull = l.mat({ side: DoubleSide, place: 'w.y+=abs(position.x)*sin(uT*4.+sd*40.)*.35; w.xz+=vec2(sin(uT*.12+sd*6.),cos(uT*.12+sd*6.))*14.;', frag: 'c=vec3(.5,.52,.56);' })
    l.many(bird, gull, ([[-8, 8, -130], [2, 14, -150], [-20, 11, -170], [20, 19, -190], [27, 6, -125]] as V3[]).map(p => new Matrix4().makeTranslation(...p)))

    flakes(l, 120, { kind: 'mote', a: '#ffdca0', box: [20, 6, 14], at: [0, 2, -10], size: 0.014, fall: -0.04, drift: 0.3, power: 1.6, blur: 0.4 })
    flakes(l, 45, { kind: 'petal', a: '#ffd0e4', b: '#ff7ab0', box: [12, 4, 8], at: [2, 1.6, -7], size: 0.026, fall: 0.12, drift: 0.9 })
  },
}
export default scene
