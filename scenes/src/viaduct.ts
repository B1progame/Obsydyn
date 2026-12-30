// A stone viaduct across a heather valley at evening; now and then a small steam train crosses it.
import { BufferAttribute, BufferGeometry, DoubleSide, ExtrudeGeometry, Matrix4, OctahedronGeometry, PlaneGeometry, Shape, Vector3 } from 'three'
import { boulder, box, fbm, field, paint, rand, rgb, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { fir, flakes, grass, mist, needles, place, plumes, strew } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

const FLOOR = -30, VZ = -128, DECK = 0.6, YAW = 0.17 // the right end lies farther away
const along = (x: number): [number, number] => [x * Math.cos(YAW), VZ - x * Math.sin(YAW)]
const bendX = (z: number) => 16 * Math.sin(z * 0.011 + 0.6) + 7 * Math.sin(z * 0.031)
const h = (x: number, z: number) => {
  const d = Math.abs(x - bendX(z))
  const side = smooth(14, 118, d), hills = side * (34 + 16 * fbm(x * 0.008 + 3, z * 0.008, 4)) + Math.max(0, d - 118) * 0.2 * (1 + 0.8 * fbm(x * 0.004, z * 0.004 + 5, 3))
  const rough = (1.8 * fbm(x * 0.035, z * 0.035, 4) + 3.2 * (ridged(x * 0.012 + 4, z * 0.012, 4) - 0.45)) * smooth(10, 45, d)
  const v = FLOOR + hills + rough + 0.25 * fbm(x * 0.2, z * 0.2, 3)
  // the spur the watcher stands on
  const k = smooth(-52, -8, z + x * 0.22 + 7 * fbm(x * 0.05, z * 0.05, 2))
  const top = 2.45 - 0.05 * x + 0.024 * Math.max(0, -x - 3) ** 1.6 + 0.35 * fbm(x * 0.14, z * 0.14, 3) + 0.05 * fbm(x, z, 2) - Math.max(0, -z - 4) * 0.11
  return v + (Math.max(v, top) - v) * k
}

/** Cut stone: courses and blocks, stains running down. */
const masonry = (l: Land) => l.mat({
  side: DoubleSide, colors: true,
  frag: `float u=vW.x*.98-vW.z*.2, row=floor(vW.y/.62); vec2 g=vec2(u/1.25+h21(vec2(row,3.))*.9,vW.y/.62); vec2 id=floor(g), f=fract(g);
float joint=1.-smoothstep(0.,.07,min(f.x,1.-f.x)*1.8)*smoothstep(0.,.09,min(f.y,1.-f.y)); if(abs(n.y)>.7) joint=0.;
float a=h21(id), b=fb(vec2(u*.25,vW.y*.12)), s=fb(vec2(u*1.3,vW.y*.09));
c=vC*(.72+.45*a)*(.7+.6*b); c=mix(c,c*vec3(.55,.6,.45),smoothstep(.52,.75,s)); c*=1.-.45*joint;
n=bend(n,vec2(u,vW.y)*2.3,.7); c=lit(c,n,vW,0.,1.3);`,
})

function viaduct(l: Land) {
  const half = 119, pitch = 17, R = 6.7, spring = DECK - R - 3.1, bottom = -48
  const wall = new Shape(); wall.moveTo(-half, bottom); wall.lineTo(half, bottom); wall.lineTo(half, DECK); wall.lineTo(-half, DECK); wall.closePath()
  const S = '#8d7867', T = '#a89380', p: Part[] = []
  for (let i = 0; i < 14; i++) {
    const c = -110.5 + i * pitch, hole = new Shape()
    hole.moveTo(c - R, bottom + 2); hole.lineTo(c - R, spring); hole.absarc(c, spring, R, Math.PI, 0, true); hole.lineTo(c + R, bottom + 2); hole.closePath(); wall.holes.push(hole)
    // ring of wedge stones around each arch
    for (let k = 0; k < 25; k++) { const a = Math.PI * (k + 0.5) / 25; p.push({ g: box(0.86, 0.95, 5.5), c: k % 2 ? T : S, at: [c + Math.cos(a) * (R + 0.4), spring + Math.sin(a) * (R + 0.4), 0], turn: [0, 0, a - Math.PI / 2] }) }
  }
  for (let i = 0; i <= 14; i++) {
    const x = -119 + i * pitch
    // buttress on both faces, a little wider at the foot, and the impost stones under the arches
    for (const s of [-1, 1]) for (let j = 0; j < 4; j++) p.push({ g: box(2.1 + j * 0.16, j ? 10 : DECK - spring + 6, 0.8 + j * 0.4), c: S, at: [x, j ? spring + 1 - j * 9.5 : (DECK + spring - 6) / 2 + 0.3, s * (2.75 + j * 0.18)] })
    p.push({ g: box(4, 0.6, 6.4), c: T, at: [x, spring, 0] }, { g: box(2.6, 1.6, 0.7), c: T, at: [x, DECK + 0.75, 3.1] }, { g: box(2.6, 1.6, 0.7), c: T, at: [x, DECK + 0.75, -3.1] })
  }
  const body = new ExtrudeGeometry(wall, { depth: 5, bevelEnabled: false, curveSegments: 24 }); body.translate(0, 0, -2.5)
  p.push({ g: body, c: S }, { g: box(half * 2, 0.45, 6.3), c: T, at: [0, DECK, 0] })
  for (const z of [2.9, -2.9]) p.push({ g: box(half * 2, 0.75, 0.4), c: S, at: [0, DECK + 0.6, z] }, { g: box(half * 2, 0.18, 0.55), c: T, at: [0, DECK + 1.06, z] })
  const m = l.add(solid(p), masonry(l), [0, 0, VZ], { cast: true }); m.rotation.y = YAW; m.updateMatrix()
}

// the train runs to the left, against the wind; one crossing every LOOP seconds
const SPEED = 6.5, LOOP = 74, START = 160
const trainX = (t: number) => START - (((t + 4) % LOOP) * SPEED)
function train(l: Land) {
  const D = '#16181c', G = '#24372f', M = '#6b2420'
  const wheel = (x: number, r: number): Part[] => [-1, 1].map(s => ({ g: rod(r, r, 0.18, 16), c: D, at: [x, r, s * 0.8] as V3, turn: [Math.PI / 2, 0, 0] as V3 }))
  // the engine faces -x
  const e: Part[] = [{ g: rod(0.92, 0.92, 4.6), c: D, at: [-1, 2.05, 0], turn: [0, 0, Math.PI / 2] }, { g: rod(0.98, 0.98, 0.5), c: D, at: [-3.45, 2.05, 0], turn: [0, 0, Math.PI / 2] },
    { g: rod(0.34, 0.26, 1.05), c: D, at: [-2.8, 3.35, 0] }, { g: rod(0.42, 0.42, 0.5), c: '#8a6a30', at: [-0.6, 3, 0] },
    { g: box(2.3, 2.6, 2.3), c: G, at: [2.3, 2.3, 0] }, { g: box(2.7, 0.2, 2.6), c: D, at: [2.35, 3.7, 0] }, { g: box(6.8, 0.35, 2.2), c: M, at: [0, 1.05, 0] }, { g: box(0.3, 0.5, 2.5), c: M, at: [-3.55, 1.05, 0] },
    ...wheel(-2.6, 0.45), ...wheel(-1, 0.75), ...wheel(0.7, 0.75), ...wheel(2.5, 0.55),
    { g: box(3, 1.7, 2.3), c: G, at: [5.3, 1.95, 0] }, { g: box(2.6, 0.35, 1.9), c: D, at: [5.3, 2.95, 0] }, ...wheel(4.6, 0.5), ...wheel(6, 0.5)]
  for (const z of [1.16, -1.16]) e.push({ g: box(0.8, 0.8, 0.05), c: '#000000', at: [2.2, 2.85, z] })
  for (let i = 0; i < 4; i++) {
    const x = 11.6 + i * 8.6
    e.push({ g: box(8, 2.2, 2.5), c: M, at: [x, 2.1, 0] }, { g: rod(1.3, 1.3, 8.1, 18), c: '#3a3538', at: [x, 3.1, 0], turn: [0, 0, Math.PI / 2], size: [0.34, 1, 0.98] }, { g: box(8.1, 0.14, 2.6), c: '#c8b48a', at: [x, 1.9, 0] }, { g: box(8.4, 0.25, 1.6), c: D, at: [x, 0.95, 0] }, ...wheel(x - 2.7, 0.45), ...wheel(x + 2.7, 0.45))
    for (let k = 0; k < 7; k++) for (const s of [1, -1]) { const q = box(0.66, 0.74, 0.04); e.push({ g: q, c: '#ffb865', at: [x - 3.3 + k * 1.1, 2.55, s * 1.27] }) }
  }
  const m = l.add(solid(e), paint(l, { wear: 0.25, scale: 3, rim: 1.5, extra: 'if(vC.r>.6&&vC.g>.35&&vC.b<.3) c=vC*1.5;' }), [0, DECK + 0.25, VZ])
  l.each(t => { const [x, z] = along(trainX(t)); m.position.set(x, DECK + 0.25, z); m.rotation.y = YAW; m.updateMatrix() })

  // puffs of steam: each one stays where it left the funnel and is carried off by the wind
  const k = l.n(150), at: Matrix4[] = []
  for (let i = 0; i < k; i++) at.push(new Matrix4().makeTranslation(i / k, ((i * 37) % k) / k, 0))
  const smoke = l.mat({
    blend: true, side: DoubleSide, noAir: true,
    place: `float age=fract(m[3].x+uT/9.), born=uT-age*9.; float x=${START.toFixed(1)}-mod(born+4.,${LOOP.toFixed(1)})*${SPEED.toFixed(1)}-2.8;
float xa=x*${Math.cos(YAW).toFixed(4)}, za=${VZ.toFixed(1)}-x*${Math.sin(YAW).toFixed(4)};
vec3 c0=vec3(xa+age*age*14.+age*9., ${(DECK + 4.3).toFixed(2)}+pow(age,.6)*6.+sin(age*9.+m[3].y*30.)*age*1.4, za+age*5.+(m[3].y-.5)*age*3.);
float z=.55+age*3.6+m[3].y*.4; vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
w=c0+(rt*position.x+up*position.y)*z; vN=vec3(0.,1.,0.); vH=age; vK=m[3].y;`,
    frag: `vec2 q=vU*2.-1.; float f=fb(q*2.2+vK*31.); float d=length(q)+(f-.5)*.9; al=smoothstep(1.,.25,d)*smoothstep(0.,.03,vH)*pow(1.-vH,1.5)*.62;
if(al<.01) discard; c=mix(uAmb*.55,uAmb*.8+uSunC*.42,clamp(q.y*.45+q.x*.35+.45+(f-.5),0.,1.)); c=air(c,vW);`,
  })
  l.many(new PlaneGeometry(2, 2), smoke, at, { order: 6 })
}

/** Geese going south: a skein that crosses the sky while the line is empty. */
function skein(l: Land) {
  const P: number[] = [], U: number[] = []
  // seen from the side and flying towards +x; uv.x: how far out on a wing, uv.y: which wing
  const tri = (pts: number[][]) => { for (const [x, y, z, u, v] of pts) { P.push(x, y, z); U.push(u, v) } }
  const bar = (a: number, ay: number, b: number, by: number, wa: number, wb: number) => { tri([[a, ay + wa, 0, 0, 0], [a, ay - wa, 0, 0, 0], [b, by + wb, 0, 0, 0]]); tri([[b, by + wb, 0, 0, 0], [a, ay - wa, 0, 0, 0], [b, by - wb, 0, 0, 0]]) }
  bar(-0.6, 0, -0.05, 0, 0.03, 0.17); bar(-0.05, 0, 0.45, 0.02, 0.17, 0.08); bar(0.45, 0.02, 1.0, 0.12, 0.06, 0.035); bar(1.0, 0.12, 1.22, 0.1, 0.07, 0.01)
  for (const side of [0, 1]) {
    const z = side ? -0.1 : 0.1
    tri([[0.35, 0, z, 0, side], [-0.3, 0, z, 0, side], [0.1, 0, z, 0.55, side]]); tri([[0.1, 0, z, 0.55, side], [-0.3, 0, z, 0, side], [-0.3, 0, z, 0.55, side]])
    tri([[0.1, 0, z, 0.55, side], [-0.3, 0, z, 0.55, side], [-0.42, 0, z, 1.25, side]])
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    shape: 'float f=uT*(4.6+sd*.6)+sd*40.-uv.y*.25; float a=sin(f)*.85+.12; p.y+=uv.x*sin(a+(uv.x>.6?sin(f-1.1)*.4:0.))*(uv.y>.5?.8:1.); p.x-=uv.x*uv.x*.14;',
    place: '{ float t=mod(uT+4.,74.); w.x+=-78.+(t-36.)*5.6; w.y+=(t-36.)*.06+sin(uT*.6+sd*9.)*.45; if(uT<.01) w.y=-60.; }',
    frag: 'c=vec3(.028,.022,.024);',
  })
  l.many(g, m, [[0, 0, 0], [-3, 1.1, -2], [-3.3, -1, 1.5], [-6.1, 2.2, -4], [-6.8, -2, 3], [-9.4, 3.3, -6], [-10.3, -3.2, 5], [-13, 4.2, -8], [-14, -4, 7], [-17, 5.3, -10], [-17.5, -5, 9]].map(([x, y, z], i) => place([x, 24 + y * 0.8, -104 + z], 0, 1.25 - (i % 3) * 0.08)))
}

/** Low cloud creeping along the valley, through and under the arches. */
function drift(l: Land) {
  const r = rand(19), list: Matrix4[] = []
  // height, depth, width, tall, speed, how many
  for (const [y, z, w, tall, v, n] of [[-24, -98, 66, 8, 1.5, 4], [-25, -152, 100, 10, 2.1, 5], [-21, -235, 150, 14, 2.6, 4]]) {
    const span = -z * 1.4 + w * 1.5
    for (let i = 0; i < n; i++) {
      const k = new Matrix4().makeScale(w * (0.7 + r() * 0.6), tall * (0.75 + r() * 0.5), 1).setPosition((i + r() * 0.7) / n * span, y + (r() - 0.5) * 4, z + (r() - 0.5) * 16)
      // the third column of a flat card is free: speed, length of way, strength
      k.elements[8] = v * (0.85 + r() * 0.3); k.elements[9] = span; k.elements[10] = 0.34 + r() * 0.16; list.push(k)
    }
  }
  const m = l.mat({
    side: DoubleSide, blend: true, noAir: true,
    shape: 'vec2 way=m[2].xy; vH=m[2].z; m[2]=vec4(0.,0.,1.,0.);',
    place: '{ float X=mod(m[3].x+uT*way.x,way.y); w.x+=X-way.y*.5-m[3].x; vH*=smoothstep(0.,way.y*.1,X)*smoothstep(way.y,way.y*.9,X); }',
    frag: `vec2 q=vU-.5; float t=uT*.03; vec2 k=vec2(fb(vU*vec2(3.,2.)+vK*30.+vec2(t,-t*.6)),fb(vU*vec2(3.,2.)+vK*11.-vec2(t*.7,0.)));
float f=fb(vU*vec2(8.,3.2)+k*2.4+vK*7.); float round=1.-length(q*vec2(2.,2.25)+(k-.5)*1.3);
al=clamp(smoothstep(0.,.95,round+(f-.5)*2.)*vH,0.,1.)*smoothstep(.5,.3,abs(q.x))*smoothstep(.5,.28,abs(q.y));
vec3 d=normalize(vW-cameraPosition); c=skyBase(normalize(vec3(d.x,.03,d.z)))*(.8+.35*smoothstep(-.3,.4,q.y+(f-.5)*.5));`,
  })
  l.many(new PlaneGeometry(1, 1), m, list, { order: 5 })
}

const scene: Build = {
  look: {
    sun: [0.46, 0.2, -1], sunCol: '#ffbd80', sunPow: 3.4, disc: 0.028, glow: '#ff9e60', glowPow: 0.6,
    top: '#2b4a78', mid: '#748ca8', hor: '#dcb391', sky: '#8ea0cc', ground: '#4a3a3a', amb: 0.78,
    haze: [0.00095, 0.012, FLOOR, 0.93], 
    exposure: 0.98, dark: '#22304e', light: '#ffdab0', tint: 0.32, sat: 0.86, contrast: 1.42, bloom: 0.32, rays: 0.3, vignette: 0.42,
  },
  shot: { from: [0, 6.2, 4], to: [1.5, -1.6, -100], fov: 39, sway: [0.35, 0.08, 0.15] },
  make(l) {
    // broken evening cloud with lit edges and grey bellies
    l.sky(`if(up>.04){ vec2 cp=d.xz/(up+.11)+vec2(uT*.003,0.); vec2 wp=vec2(fb(cp*.9+3.),fb(cp*.9+11.)); float big=fb(cp*vec2(.55,.85)+wp*1.2), cell=fb(cp*vec2(2.4,3.1)+wp*2.6), fine=fb(cp*vec2(7.,8.)+wp*5.);
float dens=big+(cell-.5)*.6+(fine-.5)*.22, cl=smoothstep(.46,.72,dens)*smoothstep(.04,.13,up);
float thick=smoothstep(.56,.86,dens+(fb(cp*vec2(2.4,3.1)+wp*2.6+uSun.xz*.22)-cell)*1.4);
vec3 lit_=mix(vec3(.62,.55,.56),vec3(1.25,.82,.5),pow(max(s,0.),4.)), belly=mix(vec3(.13,.17,.27),vec3(.36,.25,.22),pow(max(s,0.),5.));
c=mix(c,mix(lit_,belly,thick),cl*.9); }`)
    const ground = l.mat({
      frag: `vec2 p=vW.xz; float a=fb(p*.055), b=fb(p*.21+7.), d=fb(p*1.3), e=vn(p*7.);
c=mix(vec3(.035,.05,.016),vec3(.14,.11,.035),smoothstep(.35,.7,b));
float he=smoothstep(.46,.62,a+(b-.5)*.45); c=mix(c,mix(vec3(.05,.025,.04),vec3(.13,.055,.1),smoothstep(.3,.75,d)),he);
c=mix(c,vec3(.13,.065,.022),smoothstep(.56,.7,fb(p*.085+31.))*.8); c*=.6+.55*d+.3*e;
float steep=smoothstep(.82,.62,n.y+(d-.5)*.2); c=mix(c,vec3(.09,.075,.07)*(.6+.8*d),steep);
float rx=vW.x-(16.*sin(vW.z*.011+.6)+7.*sin(vW.z*.031))-3.*sin(vW.z*.09); float low=smoothstep(${(FLOOR + 5).toFixed(1)},${(FLOOR + 1.5).toFixed(1)},vW.y);
float wat=smoothstep(3.6,2.6,abs(rx)+(d-.5)*1.5)*low; c=mix(c,vec3(.1,.085,.06),smoothstep(5.5,3.4,abs(rx))*low*(1.-wat));
float tus=fb(p*.42+vec2(3.,9.)); c*=.72+.56*smoothstep(.3,.7,tus); c=mix(c,vec3(.13,.11,.1)*(.6+.8*e),smoothstep(.66,.74,fb(p*.16+40.)+(d-.5)*.25)*.85);
n=bend(n,p*.8,.9); n=bend(n,p*.14,2.2); c=lit(c,n,vW,.2,.2);
if(wat>0.){ vec3 V=normalize(cameraPosition-vW); vec3 N=normalize(vec3((vn(p*.5+uT*.4)-.5)*.08,1.,(vn(p*.5+20.-uT*.3)-.5)*.08)); vec3 R=reflect(-V,N); c=mix(c,skyBase(normalize(R))*.85,wat); }`,
    })
    l.add(field(-520, 520, -950, 22, 320, 220, h, 1.7), ground, undefined, { cast: true })
    viaduct(l)
    train(l)
    skein(l)
    drift(l)

    const crag = rock(l, { rock: '#716a68', dark: '#2c2c36', grow: '#474634', growAt: 0.66, scale: 0.11, bump: 3.2, rim: 0.2 })
    const far = rock(l, { rock: '#6e6e80', dark: '#2a3048', scale: 0.035, bump: 3, rim: 0.15 })
    range(l, crag, { x0: -900, x1: -40, z: -820, depth: 190, high: 120, base: -45, seed: 3.4 })
    range(l, crag, { x0: 120, x1: 1100, z: -900, depth: 200, high: 115, base: -45, seed: 7.9 })
    range(l, far, { x0: -1900, x1: 1900, z: -1750, depth: 380, high: 290, base: -60, seed: 2.2, nx: l.q ? 360 : 180 })
    range(l, far, { x0: -3400, x1: 3400, z: -3100, depth: 600, high: 540, base: -80, seed: 9.6, nx: l.q ? 360 : 180 })

    // dark pine stands on the valley sides
    const r = rand(8), trees: Matrix4[] = []
    for (let i = 0, tries = 0; i < l.n(900) && tries < 30000; tries++) {
      const x = (r() * 2 - 1) * 300, z = -45 - r() * 500, y = h(x, z)
      if (fbm(x * 0.016 + 11, z * 0.016, 3) < 0.08 || y < FLOOR + 3 || y > 22 || (Math.abs(z - (VZ - x * Math.tan(YAW))) < 10)) continue
      const s = 4 + r() * 4.5; trees.push(place([x, y - 0.3, z], r() * 6.28, [s * 1.15, s, s * 1.15])); i++
    }
    l.many(fir(5, 9, 7), needles(l, '#2c4030', '#0d171c', { rim: 1 }), trees, { cast: true })
    mist(l, [{ at: [-30, FLOOR + 7, -200], w: 190, h: 20, a: 0.6 }, { at: [50, FLOOR + 10, -330], w: 320, h: 34, a: 0.75 }, { at: [-60, FLOOR + 14, -520], w: 600, h: 55, a: 0.8 }, { at: [0, FLOOR + 34, -1200], w: 2400, h: 140, a: 0.7 }])

    // the foreground: heather, dry grass, a few weathered stones
    const stone = rock(l, { rock: '#85807a', dark: '#38343a', grow: '#5c5430', growAt: 0.88, scale: 11, bump: 3, rim: 0.25 })
    const st: [number, number, number, number][] = [[-5.6, -8.5, 0.9, 1], [-6.9, -9.6, 0.55, 2], [6.8, -11, 0.7, 3], [7.7, -10, 0.4, 5], [3.2, -16, 0.45, 4]]
    l.many(boulder(3, 0.6, 40), stone, st.map(([x, z, s, a]) => place([x, h(x, z) + s * 0.16, z], a, s)), { cast: true })
    // an old dry stone wall running down the spur
    const w = rand(17), wall: Matrix4[] = []
    for (let i = 0; i < 150; i++) {
      const u = i / 150, x = -11 + u * 6.5 + Math.sin(u * 5) * 0.8, z = -10 - u * 17
      for (let j = 0; j < 4; j++) wall.push(place([x + (w() - 0.5) * 0.2 + (j % 2) * 0.12, h(x, z) + 0.08 + j * 0.2, z + (w() - 0.5) * 0.2 - (j % 2) * 0.08], w() * 6.28, 0.17 + w() * 0.09))
    }
    l.many(boulder(6, 0.65, 10), stone, wall, { cast: true })
    const near = (x: number, z: number) => h(x, z) > -6
    const bush = (x: number, z: number) => near(x, z) && fbm(x * 0.33 + 4, z * 0.33, 3) > 0.02
    grass(l, 30000, { root: '#1c1a14', tip: '#80823c', dry: '#c09a52', tall: 0.34, wide: 0.017 }, { near: 1.6, far: 34, h, ok: near, power: 1.3 })
    grass(l, 23000, { root: '#24121c', tip: '#7e4a74', dry: '#a5718f', tall: 0.24, wide: 0.027, thru: 0.6 }, { near: 1.8, far: 40, h, ok: bush, seed: 12, power: 1.15 })
    // the small flower bells along the heather sprigs
    const bell = l.mat({ side: DoubleSide, frag: 'vec3 k=mix(vec3(.19,.05,.16),vec3(.48,.18,.38),vK); c=lit(k,normalize(n+vec3(0.,.6,0.)),vW,.7,.3);', shape: 'vH=0.;', place: 'w.x+=sin(uT*1.7+m[3].x*2.)*.012*uWind;' })
    const bells: Matrix4[] = []
    for (const q of strew(l, l.n(2000), { near: 2, far: 17, h, ok: bush, seed: 31, power: 1.1 })) for (let i = 0; i < 9; i++) bells.push(place([q.x + (q.r() - 0.5) * 0.2, q.y + 0.08 + q.r() * 0.2, q.z + (q.r() - 0.5) * 0.2], q.r() * 6.28, 0.011 + q.r() * 0.008, new Vector3(q.r() - 0.5, 1, q.r() - 0.5)))
    l.many(new OctahedronGeometry(1, 0).scale(1, 1.5, 1), bell, bells)
    plumes(l, 90, { stalk: '#6e5c34', head: '#e2b476', tall: 0.75, full: 46, slim: 0.06 }, { near: 3.5, far: 24, h, seed: 5, power: 1, ok: (x, z) => near(x, z) && fbm(x * 0.3 + 2, z * 0.3, 2) > 0.14 })
    l.shadow([0, -12, -105], 135, 4096)
    flakes(l, 160, { kind: 'mote', a: '#ffd29a', box: [20, 8, 18], at: [0, 5, -12], size: 0.014, fall: -0.04, drift: 0.3, power: 1.2 })
  },
}
export default scene
