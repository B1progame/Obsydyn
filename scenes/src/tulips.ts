// Holland on a bright spring morning: a windmill, strips of tulips, a canal and tall clouds. One wind for all.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4 } from 'three'
import { box, fbm, field, rand, rod, roof, boulder, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grow, mist, place, spray, wood } from '../../app/src/lib/land/plants'

// the wind blows away from the viewer, so the mill that faces into it shows its sails
const WX = -0.3, WZ = 0.95, YAW = Math.atan2(WX, WZ)
const CANAL = -1.6, HALF = 3.4, MX = 14.5, MZ = -44, LAND = 0.55
const h = (x: number, z: number) => LAND - 1.9 * smooth(HALF + 0.7, HALF - 0.5, Math.abs(x - CANAL)) + fbm(x * 0.3, z * 0.3, 2) * 0.06
const WIND = 'vec2 wd=vec2(.3,-.95); float gu=gust(m[3].xz);'

type Mesher = { P: number[]; N: number[]; U: number[]; I: number[] }
const done = (g: Mesher) => { const o = new BufferGeometry(); o.setAttribute('position', new BufferAttribute(new Float32Array(g.P), 3)); o.setAttribute('normal', new BufferAttribute(new Float32Array(g.N), 3)); o.setAttribute('uv', new BufferAttribute(new Float32Array(g.U), 2)); o.setIndex(g.I); return o }
/** A bent strip from rows of [x, y, z, half width]; `part` tells stem (0), leaf (1) and flower (2) apart. */
function strip(g: Mesher, rows: number[][], turn: number, part: number) {
  const c = Math.cos(turn), s = Math.sin(turn), k = g.P.length / 3
  rows.forEach(([x, y, z, w], i) => {
    for (const e of [-1, 1]) { const px = x + e * w; g.P.push(px * c - z * s, y, px * s + z * c); g.N.push(e * 0.4 * c - s, 0.35, e * 0.4 * s + c); g.U.push(part + (e + 1) * 0.2, y) }
    if (i) { const a = k + i * 2 - 2; g.I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) }
  })
}
/** One tulip, about half a metre: stem, leaves and a cup of petals. */
function tulip(fine: boolean): BufferGeometry {
  const g: Mesher = { P: [], N: [], U: [], I: [] }
  strip(g, [[0, 0, 0, 0.007], [0.008, 0.2, 0, 0.006], [0, 0.4, 0, 0.006]], 0, 0)
  if (fine) for (const a of [0.3, 2.5, 4.4]) strip(g, [[0, 0, 0.01, 0.012], [0, 0.13, 0.055, 0.034], [0, 0.24, 0.1, 0.022], [0, 0.31, 0.16, 0.002]], a, 1)
  const n = fine ? 6 : 3
  for (let i = 0; i < n; i++) {
    const r = fine ? 1 : 1.35, w = fine ? 0.032 : 0.055
    strip(g, fine
      ? [[0, 0.39, 0.012, w * 0.4], [0, 0.42, 0.052, w], [0, 0.475, 0.056, w * 0.9], [0, 0.53, 0.046 + (i % 2) * 0.012, 0.003]]
      : [[0, 0.38, 0.02, w * 0.5], [0, 0.45, 0.05 * r, w], [0, 0.53, 0.04, 0.012]], i / n * 6.283, 2)
  }
  return done(g)
}

/** Painted like a bulb field: long strips of one colour, running with the canal. */
const HUES = `vec3 hue(float x){ float i=mod(floor((x+1.6)/2.7),7.);
  return i<1.?vec3(.62,.012,.02):i<2.?vec3(.95,.55,.015):i<3.?vec3(.78,.09,.27):i<4.?vec3(.17,.025,.33):i<5.?vec3(.86,.19,.008):i<6.?vec3(.85,.78,.6):vec3(.5,.008,.09); }`
const inStrip = (x: number) => { const f = ((x + 1.6) / 2.7 % 1 + 1) % 1; return f > 0.08 && f < 0.9 }

/** The sails: four stocks with their lattices and half furled cloth, around the axle. */
function sails(): BufferGeometry {
  const P: Part[] = [], add = (a: number, w: number, hi: number, d: number, x: number, y: number, z: number, c: string) =>
    P.push({ g: box(w, hi, d), c, at: [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z], turn: [0, 0, a] })
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2
    add(a, 0.3, 11, 0.22, 0, 5.5, 0, '#d8d0bc')
    for (const x of [0.75, 1.5, 2.25]) add(a, 0.09, 8.7, 0.07, x, 6.6, 0.04, '#e8e0cc')
    for (let y = 2.25; y <= 11; y += 0.62) add(a, 2.2, 0.09, 0.07, 1.14, y, 0.05, '#e8e0cc')
    add(a, 1.15, 8.4, 0.03, 0.72, 6.6, -0.03, '#b4522e')
    add(a, 0.55, 8.7, 0.05, -0.42, 6.6, 0.02, '#c9bfa8')
  }
  P.push({ g: rod(0.55, 0.55, 0.8, 10), c: '#2a2220', turn: [Math.PI / 2, 0, 0] })
  return solid(P)
}

/** A mill standing at x,z: brick foot, gallery on struts, thatched eight-sided body, turning cap. */
function mill(l: Land, x: number, z: number, size: number, speed: number, start: number) {
  const P: Part[] = [], lamps: Part[] = []
  const add = (g: Part['g'], c: string, at: V3, turn: V3 = [0, 0, 0]) => P.push({ g, c, at, turn })
  const face = Math.PI / 8 // a flat side looks forward
  add(rod(4.25, 4.7, 4.4, 8), '#8a3e2c', [0, 1.7, 0], [0, face, 0])
  add(rod(2.55, 3.95, 9.4, 8), '#4a3c28', [0, 8.55, 0], [0, face, 0])
  for (let i = 0; i < 8; i++) { // the white trim down every corner of the body
    const a = i * Math.PI / 4 + face, lean = Math.atan2(1.4, 9.4), r = 3.27
    P.push({ g: box(0.17, 9.5, 0.17), c: '#d9d2c0', at: [Math.sin(a) * r, 8.55, Math.cos(a) * r], turn: [-lean, a, 0] })
  }
  // gallery: a deck resting on struts that reach the brick wall, with a railing
  add(rod(6, 6, 0.22, 16), '#6b5138', [0, 3.95, 0])
  for (let i = 0; i < 16; i++) {
    const a = i / 16 * 6.283, s = Math.sin(a), c = Math.cos(a)
    add(box(0.14, 2.45, 0.14), '#5a432e', [s * 5.1, 3.0, c * 5.1], [0.74, a, 0])
    add(box(0.11, 1.05, 0.11), '#e6dfce', [s * 5.85, 4.55, c * 5.85])
    add(box(2.32, 0.09, 0.09), '#e6dfce', [Math.sin(a + 0.196) * 5.74, 5.05, Math.cos(a + 0.196) * 5.74], [0, a + 0.196, 0])
  }
  // door and windows sit in the flat front
  const front = (y: number, out: number, w: number, hi: number, c: string, dx = 0) => add(box(w, hi, 0.12), c, [dx, y, out])
  front(0.62, 4.5, 1.5, 2.45, '#e6dfce'); front(0.55, 4.56, 1.12, 2.15, '#2e5a44')
  for (const [y, dx] of [[2.55, -1.3], [2.55, 1.3]] as const) { front(y, 4.3, 0.95, 0.95, '#e6dfce', dx); lamps.push({ g: box(0.7, 0.7, 0.05), c: '#ffffff', at: [dx, y, 4.38] }) }
  for (const y of [6, 9.1]) { const out = (3.95 - (y - 3.85) / 9.4 * 1.4) * 0.924 + 0.04; front(y, out, 0.9, 1.15, '#e6dfce'); front(y, out + 0.05, 0.66, 0.92, '#1c2430') }
  // cap: a boat shaped hood on a white ring, the axle pointing out of its front
  add(rod(2.9, 2.75, 0.5, 16), '#e6dfce', [0, 13.45, 0])
  add(roof(4.9, 2.9, 0.05, 5.8), '#2c2a30', [0, 13.65, 0])
  add(box(2.2, 1.6, 1.6), '#2c2a30', [0, 14.4, 2.3]); add(rod(0.3, 0.3, 2.6, 8), '#1c1716', [0, 14.6, 3.6], [Math.PI / 2, 0, 0])
  add(box(0.25, 0.25, 9), '#5a432e', [0, 9.8, -5.4], [-0.78, 0, 0]) // the tail pole that turns the cap
  const y = h(x, z) - 0.05
  const M = new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeRotationY(YAW)).multiply(new Matrix4().makeScale(size, size, size))
  const mat = l.mat({
    colors: true, side: DoubleSide,
    frag: `vec3 lp=vW; float red=step(vC.g*2.2,vC.r)*step(.1,vC.r); vec2 q=vec2((lp.x+lp.z)*3.2,lp.y*6.5); q.x+=mod(floor(q.y),2.)*.5; vec2 f=abs(fract(q)-.5);
float thatch=vn(vec2((lp.x-lp.z)*9.,lp.y*1.3))*.6+vn(vec2((lp.x+lp.z)*17.,lp.y*5.))*.4;
c=vC*(.8+.35*fb(vec2(lp.x+lp.z,lp.y)*1.7)); float soft=step(vC.r,.09)*step(.03,vC.r); c*=mix(1.,.6+.8*thatch,soft);
c*=1.-red*smoothstep(.36,.47,max(f.x*.8,f.y))*.45; c=lit(c,n,vW,0.,.7);`,
  })
  l.add(solid(P).applyMatrix4(M), mat, undefined, { cast: true })
  l.add(solid(lamps).applyMatrix4(M), l.mat({ frag: 'c=vec3(1.5,.85,.3);' }))
  const out = 4.75 * size, blade = l.add(sails(), mat, [x + Math.sin(YAW) * out, y + 14.6 * size, z + Math.cos(YAW) * out])
  blade.scale.setScalar(size); blade.rotation.order = 'YXZ'; blade.matrixAutoUpdate = true
  l.each(t => blade.rotation.set(0, YAW, start + t * speed))
}

const scene: Build = {
  look: {
    sun: [0.86, 0.4, -0.3], sunCol: '#ffe2b0', sunPow: 3.1, disc: 0, glow: '#ffd49a', glowPow: 0.7,
    top: '#1c4f9a', mid: '#4f8fd0', hor: '#cfe0e8', sky: '#a8c4ec', ground: '#5a5438', amb: 0.72,
    haze: [0.0016, 0.03, 0, 0.88], clouds: 0,
    exposure: 0.95, dark: '#1c3460', light: '#ffeac4', tint: 0.26, sat: 1.06, contrast: 1.28, bloom: 0.24, rays: 0, vignette: 0.42,
  },
  shot: { from: [-1, 5.6, 7], to: [1.2, 6.6, -30], fov: 42, sway: [0.35, 0.1, 0.15] },
  make(l: Land) {
    l.u.uWind.value = 0
    // heaped clouds: billows lit from the sun's side, flat and blue underneath
    l.sky(`{ vec2 p=vec2(atan(d.x,-d.z)*3.1+uT*.004,d.y*6.5);
  float m=fb(p*vec2(.55,.8)+vec2(3.1,7.)), f=m*.72+fb(p*2.3+5.)*.34+fb(p*6.1)*.12;
  float m2=fb((p+vec2(.22,.16))*vec2(.55,.8)+vec2(3.1,7.)), f2=m2*.72+fb((p+vec2(.22,.16))*2.3+5.)*.34+fb((p+vec2(.22,.16))*6.1)*.12;
  float side=smoothstep(-.7,.5,d.x); float a=smoothstep(.6,.7,f+side*.05-d.y*.22)*smoothstep(0.,.05,d.y);
  float li=clamp((f-f2)*4.2+.45+(f-.72)*-.4,0.,1.);
  c=mix(c,mix(vec3(.3,.4,.62),vec3(1.12,1.02,.9),li),a*.97); }`)
    l.sea(0, { deep: '#143a44', wave: 0.22, scale: 2.2, mirror: 0.95, glint: 0.3, size: 1500 })

    const soil = l.mat({
      decl: HUES,
      frag: `float a=fb(vW.xz*1.5), dist=length(vW.xz-cameraPosition.xz); float f=fract((vW.x+1.6)/2.7); float bed=smoothstep(.05,.11,f)*smoothstep(.93,.87,f);
float bank=smoothstep(5.1,4.5,abs(vW.x-(${CANAL.toFixed(2)})));
vec3 grass=mix(vec3(.04,.09,.012),vec3(.17,.27,.035),smoothstep(.25,.75,fb(vW.xz*.7)*.6+vn(vW.xz*9.)*.4));
vec3 bloom=mix(grass*.7,hue(vW.x)*(.6+.7*vn(vW.xz*vec2(11.,6.))),smoothstep(12.,42.,dist)*.95+.05*step(.6,vn(vW.xz*8.)));
c=mix(grass,bloom,bed*(1.-bank));
float far=smoothstep(120.,190.,-vW.z); c=mix(c,mix(grass,vec3(.3,.2,.05),step(.55,fract(fb(vec2(vW.x*.02,vW.z*.012))*5.))),far);
if(vW.y<.3) c=vec3(.06,.045,.03)*(.6+a);
c=lit(c,mix(bend(n,vW.xz*3.,.8),vec3(0.,1.,0.),.3),vW,.3,0.);`,
    })
    // fine where the canal banks are, coarse to the sides
    l.add(field(CANAL - 6, CANAL + 6, -320, 14, 60, 260, h, 2), soil)
    const unseen = (o: { userData: Record<string, unknown> }) => { o.userData.lens = true }
    unseen(l.add(field(-240, CANAL - 6, -320, 14, 60, 60, h, 1.5), soil))
    unseen(l.add(field(CANAL + 6, 240, -320, 14, 60, 60, h, 1.5), soil))

    const flower = l.mat({
      side: DoubleSide, decl: HUES + ' varying vec3 vT;',
      shape: `${WIND} vH=gu; `,
      place: 'vT=hue(m[3].x); float b=min(uv.y*uv.y*4.,1.); w.xz+=wd*b*(.02+gu*.085)+vec2(sin(uT*2.+sd*40.),cos(uT*1.7+sd*50.))*b*.012; vN=normalize(mix(vN,vec3(0.,1.,0.),.3));',
      frag: `float part=floor(vU.x+.001); if(part>1.5){ float up=smoothstep(.39,.53,vU.y); c=vT*(.55+.6*up)*(.85+.3*vK); c=mix(c,vec3(.8,.6,.1),step(.9,vK)*.5*(1.-up)); c=lit(c,n,vW,.75,.3); }
else { c=mix(vec3(.02,.06,.018),vec3(.11,.24,.07),smoothstep(0.,.35,vU.y))*(.8+.4*vK); c=lit(c,n,vW,.55,0.); }`,
    })
    const near: Matrix4[] = [], mid: Matrix4[] = [], r = rand(6)
    for (let z = 3; z > -52; z -= 0.3) for (let x = -34; x < 36; x += 0.29) {
      const px = x + (r() - 0.5) * 0.2, pz = z + (r() - 0.5) * 0.24, d = Math.hypot(px + 1, pz - 7)
      if (Math.abs(px + 1 - (7 - pz) * 0.07) > (7 - pz) * 0.72 + 2) continue
      if (Math.abs(px - CANAL) < 5 || !inStrip(px) || Math.hypot(px - MX, pz - MZ) < 8) continue
      if (d > 18 && r() < smooth(18, 46, d) * 0.85 + 0.1) continue
      const s = 0.85 + r() * 0.35, M = place([px, h(px, pz) - 0.01, pz], r() * 6.283, [s, s * (0.9 + r() * 0.25), s])
      if (d < 15) near.push(M); else mid.push(M)
    }
    unseen(l.many(tulip(true), flower, near.slice(0, l.n(6200)), { cast: true }))
    unseen(l.many(tulip(false), flower, mid.slice(0, l.n(15000))))

    // grass and reeds along the water
    const blade: Mesher = { P: [], N: [], U: [], I: [] }
    for (let i = 0; i < 7; i++) strip(blade, [[0, 0, 0, 0.012], [0, 0.55, 0.03 + i * 0.012, 0.008], [0, 0.85 + (i % 3) * 0.08, 0.1 + i * 0.022, 0.001]], i * 0.9, 1)
    const reed = l.mat({
      side: DoubleSide, shape: `${WIND} vH=gu;`,
      place: 'float b=uv.y*uv.y, tall=length(m[1].xyz); w.xz+=wd*b*tall*(.08+gu*.4)+vec2(sin(uT*2.1+sd*40.),cos(uT*1.7+sd*50.))*b*tall*.05; vN=normalize(mix(vN,vec3(0.,1.,0.),.6));',
      frag: 'c=mix(vec3(.018,.045,.008),mix(vec3(.17,.31,.04),vec3(.36,.36,.08),vn(vW.xz*.8)),vU.y)*(.75+.5*vK); c=lit(c,n,vW,.8,0.);',
    })
    const banks: Matrix4[] = []
    for (let i = 0; i < l.n(7000); i++) {
      const side = r() < 0.5 ? -1 : 1, x = CANAL + side * (HALF - 0.1 + r() * 1.7), z = 4 - Math.pow(r(), 1.6) * 75, s = 0.16 + r() * r() * 0.34
      banks.push(place([x, h(x, z) - 0.03, z], r() * 6.283, s * (1 + Math.max(0, -z) * 0.012)))
    }
    l.many(done(blade), reed, banks)

    mill(l, MX, MZ, 1, 0.42, 0.55)
    const before = l.scene.children.length
    mill(l, -46, -150, 0.85, 0.42, 1.2)
    l.scene.children.slice(before).forEach(unseen)
    // the sails turn, so their mirror image in the canal is drawn anew each frame
    l.each(t => { if (t > 0) l.reflect() })

    // poplar rows and farms on the horizon
    const tree = l.mat({ frag: 'c=mix(vec3(.012,.035,.02),vec3(.06,.12,.035),fb(vec2(vW.x+vW.z,vW.y)*1.4)); c=lit(c,bend(n,vec2(vW.x,vW.y)*.9,2.),vW,.2,.8);' })
    const trees: Matrix4[] = []
    for (let i = 0; i < 240; i++) {
      const x = -260 + i * 2.2 + r() * 1.4, row = fbm(x * 0.035, 3, 2)
      if (row > -0.12) trees.push(place([x, LAND + 3.2, -205 - r() * 3], r() * 6, [1.2 + r() * 0.5, 3.4 + r() * 1.6, 1.3]))
      if (row < 0.05) trees.push(place([x, LAND + 1.6, -285 - r() * 8], r() * 6, [2.6 + r() * 2, 2 + r() * 1.5, 2.4]))
    }
    const leaf = spray('leaf', 5), trunk = bark(l, '#5a4636', '#211810', 0.8)
    for (const [x, z, s, seed] of [[30, -73, 7, 4], [-35, -92, 8, 12]] as const) {
      const t = grow({ seed, tall: s * 0.45, thick: s * 0.045, levels: 3, bends: 0.4, rise: 0.05, wide: 1.2, kids: 4 }), at: V3 = [x, LAND - 0.2, z]
      unseen(l.many(wood(t, 0.015), trunk, [place(at)], { cast: true }))
      unseen(crown(l, t.tips, at, 0, 1, { map: leaf, a: '#86b038', b: '#1a3820', each: 4, big: s * 0.17, spread: s * 0.12, thru: 0.8, seed }))
    }
    l.many(boulder(9, 1, 12), tree, trees, { cast: true })
    const farm: Part[] = []
    for (const [x, z, w, turn] of [[24, -150, 11, 0.2], [-22, -180, 9, -0.3], [58, -120, 8, -0.5]] as const) {
      farm.push({ g: box(w, 4, 6), c: '#a8503a', at: [x, LAND + 1.6, z], turn: [0, turn, 0] })
      farm.push({ g: rod(1, 1, 1, 3).rotateY(Math.PI / 2).rotateZ(Math.PI / 2), c: '#4a302c', at: [x, LAND + 4.55, z], size: [w + 0.8, 2, 4], turn: [0, turn, 0] })
    }
    unseen(l.add(solid(farm), l.mat({ colors: true, side: DoubleSide, frag: 'c=lit(vC,n,vW,0.,.5);' })))

    mist(l, [{ at: [-40, 1.6, -175], w: 260, h: 6, a: 0.55 }, { at: [70, 2, -250], w: 360, h: 10, a: 0.6 }])
    l.scene.children.slice(-1).forEach(unseen) // the mist
    l.shadow([4, 0, -30], 42)
    flakes(l, 120, { kind: 'mote', a: '#fff0c8', box: [20, 7, 24], at: [1, 3.4, -10], size: 0.016, fall: -0.02, drift: 0.1, power: 1.2 }).userData.lens = true
  },
}
export default scene
