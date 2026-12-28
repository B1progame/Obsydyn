// The surface of an alien moon: dark rocky plain, a crater lake, a huge ringed planet rising behind the ridge.
import { BufferGeometry, CylinderGeometry, Quaternion, Vector3, type Matrix4 } from 'three'
import { box, boulder, fbm, field, mix, paint, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part } from '../kit'
import { flakes, mist, place } from '../plants'
import { range } from './facets'

// the crater: centre, radius to the crest
const CX = 3, CZ = -62, CR = 27
const rough = (x: number, z: number) => {
  const d = -z, c = Math.hypot(x - CX, (z - CZ) * 1.12) * (1 + 0.16 * fbm(x * 0.05, z * 0.05, 4))
  const bowl = -5 * smooth(CR + 2, CR * 0.6, c), lip = 2.1 * Math.exp(-(((c - CR - 1) / 4.2) ** 2)) * (1 - 0.78 * smooth(0.1, 0.8, (z - CZ) / CR))
  // low swells further out, under the mountain ranges
  const far = smooth(120, 260, d) * 7 * ridged(x * 0.012 + 3, z * 0.012, 4)
  return 1.1 + bowl + lip * (0.7 + 0.8 * ridged(x * 0.11, z * 0.11, 4)) + far
    + 0.9 * fbm(x * 0.045, z * 0.045, 4) + 0.35 * ridged(x * 0.16, z * 0.16, 4) + 0.09 * fbm(x * 0.9, z * 0.9, 3)
    + 2.4 * smooth(-4, -15, x) * smooth(46, 12, d)
}

// the lander stands on a level patch
const LX = -13.5, LZ = -36
const ground = (x: number, z: number) => mix(rough(x, z), rough(LX, LZ), smooth(5.5, 2.8, Math.hypot(x - LX, z - LZ)))

// the planet and its rings, painted into the sky
const PLANET = /* glsl */`{
  // faint nebula
  float n=fb(vec2(d.x*2.6+d.y*1.4,d.y*4.-d.x)+fb(d.xy*5.)*1.6), band=exp(-pow((d.y-.2-d.x*.28)*5.,2.));
  c+=mix(vec3(.010,.030,.062),vec3(.060,.018,.070),smoothstep(.35,.75,fb(d.xy*3.+8.)))*smoothstep(.38,.8,n)*band*1.5;
  vec2 sg=d.xy*430., si=floor(sg);
  c+=vec3(.8,.86,1.)*step(.965,h21(si))*smoothstep(.34,.06,length(fract(sg)-.5))*(.08+band*.32)*smoothstep(.02,.2,d.y);
  vec3 P=normalize(vec3(.2,.112,-1.)), X=normalize(cross(P,vec3(0.,1.,0.))), Y=cross(X,P);
  if(dot(d,P)>.5){
    const float R=.224;
    vec2 q=vec2(dot(d,X),dot(d,Y))/dot(d,P)/R; float r=length(q), px=fwidth(r)+.001;
    // the same sun as on the ground, seen in the planet's own directions
    vec3 L=vec3(dot(uSun,X),dot(uSun,Y),-dot(uSun,P));
    // the ring plane: tilted, seen from a little above
    float ca=cos(-.3), sa=sin(-.3); vec2 e=vec2(ca*q.x+sa*q.y,-sa*q.x+ca*q.y); const float sq=.24;
    vec2 pl=vec2(e.x,e.y/sq); float rr=length(pl);
    float body=smoothstep(1.+px,1.-px,r);
    if(body>0.){
      vec3 N=vec3(q,sqrt(max(1.-r*r,0.)));
      float lat=(-sa*N.x+ca*N.y)+ (fb(vec2(e.x*2.2+uT*.004,e.y*5.))-.5)*.16;
      float a=vn(vec2(lat*9.,2.)), b=vn(vec2(lat*24.,7.)), sw=fb(vec2(e.x*5.+uT*.006+a*3.,lat*16.));
      vec3 col=mix(vec3(.10,.12,.24),vec3(.46,.30,.28),smoothstep(.3,.7,a)); col=mix(col,vec3(.72,.58,.46),smoothstep(.55,.85,b)*.7); col*=.72+.55*sw;
      float lit_=smoothstep(-.18,.55,dot(N,L));
      // the shadow the rings throw on the clouds
      float sh=1.-.5*exp(-pow((lat+.17)*22.,2.));
      vec3 pc=col*lit_*sh*1.05+vec3(.006,.009,.024);
      pc+=vec3(.16,.42,.80)*pow(r,7.)*(.18+lit_*.9);
      c=mix(c,pc,body);
    }
    // thin bright air around the edge
    float out_=max(r-1.,0.), sunside=smoothstep(-.5,.7,dot(normalize(q),normalize(L.xy+1e-4)));
    c+=vec3(.20,.52,.95)*(exp(-out_*38.)*.75+exp(-out_*8.)*.14)*(1.-body)*(.12+sunside);
    if(rr>1.3&&rr<2.35&&(e.y<0.||r>1.)){
      float g=(rr-1.3)/1.05;
      float dens=smoothstep(0.,.08,g)*smoothstep(1.,.86,g)*(.35+.65*vn(vec2(rr*26.,1.)))*(.6+.4*vn(vec2(rr*90.,5.)))*(1.-.85*exp(-pow((g-.62)*30.,2.)));
      // the planet's own shadow lies across them
      float shd=e.x>0.&&e.y>-.05?mix(.16,1.,smoothstep(.8,1.15,abs(e.y/sq*.55+e.x*.12))):1.;
      vec3 rc=mix(vec3(.66,.52,.46),vec3(.42,.46,.66),smoothstep(.2,.9,g))*shd*(.78+.3*smoothstep(1.6,-1.6,e.x));
      c=mix(c,rc,dens*.9);
    }
  }
}`

/** A small lander on four legs with a warm window and a mast. Every leg reaches the ground under it. */
function lander(l: Land, x: number, z: number) {
  const M = '#6d7486', D = '#1b1e28', y = ground(x, z), p: Part[] = [
    { g: rod(1.05, 1.15, 0.9, 8), c: M, at: [0, 1.45, 0] }, { g: rod(0.68, 1, 0.85, 8), c: '#8b90a0', at: [0, 2.3, 0] }, { g: rod(0.5, 0.68, 0.22, 8), c: D, at: [0, 2.83, 0] },
    { g: box(0.34, 0.24, 0.05), c: '#ffc27a', at: [0.12, 2.3, 0.83], turn: [-0.36, 0, 0] }, { g: rod(0.5, 0.34, 0.4, 8), c: D, at: [0, 0.85, 0] },
    { g: rod(0.025, 0.025, 1.7, 5), c: M, at: [-0.3, 3.7, 0] }, { g: rod(0.07, 0.07, 0.07, 6), c: '#ff5a4a', at: [-0.3, 4.58, 0] },
    { g: rod(0.42, 0.04, 0.12, 14), c: M, at: [0.62, 3.05, 0], turn: [0, 0, -0.9] },
  ]
  const strut = (a: Vector3, b: Vector3, r: number): BufferGeometry => {
    const d = b.clone().sub(a), g = new CylinderGeometry(r, r, d.length(), 6)
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize())); g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2); return g
  }
  for (const a of [0.45, 2.02, 3.6, 5.17]) {
    const c = Math.cos(a), s = Math.sin(a), foot = new Vector3(c * 2, ground(x + c * 2, z + s * 2) - y + 0.08, s * 2)
    p.push({ g: strut(new Vector3(c * 0.95, 1.55, s * 0.95), foot, 0.075), c: D }, { g: strut(new Vector3(c * 0.85, 0.95, s * 0.85), foot.clone().lerp(new Vector3(c * 0.95, 1.55, s * 0.95), 0.35), 0.045), c: M },
      { g: rod(0.28, 0.34, 0.12, 10), c: M, at: [foot.x, foot.y - 0.04, foot.z] })
  }
  l.add(solid(p), paint(l, { wear: 0.35, scale: 5, rim: 2, extra: 'c+=vec3(2.4,1.1,.35)*step(.8,vC.r)*step(vC.b,.3);' }), [x, y, z], { cast: true })
}

const scene: Build = {
  look: {
    sun: [-0.94, 0.24, -0.08], sunCol: '#cfdcff', sunPow: 2.9, disc: 0, glow: '#5f7ac0', glowPow: 0.5,
    top: '#02030a', mid: '#090d22', hor: '#27355e', sky: '#384262', ground: '#120d18', amb: 0.62,
    haze: [0.0024, 0.028, 0, 0.9], stars: 0.75,
    exposure: 1.02, dark: '#1a1f44', light: '#ffe0cc', tint: 0.22, sat: 0.95, contrast: 1.28, bloom: 0.42, rays: 0, vignette: 0.48,
  },
  shot: { from: [0, 8, 0], to: [0, 9.6, -40], fov: 37, sway: [0.35, 0.08, 0.2] },
  make(l) {
    l.sky(PLANET)
    l.sea(0.35, { deep: '#030714', wave: 0.015, scale: 1.2, glint: 0, mirror: 1 })
    const dust = rock(l, { rock: '#57535e', dark: '#1d1b22', scale: 0.55, bump: 1.7, rim: 0.5, extra: 'float cr=vn(vW.xz*.55+fb(vW.xz*.2)*3.); c*=.8+.4*smoothstep(.3,.7,fb(vW.xz*.11)); c+=vec3(.012,.012,.02)*smoothstep(.07,.0,abs(cr-.5))*step(vW.y,6.);' })
    l.add(field(-75, 85, -115, -2, 260, 210, ground, 1.25), dust, undefined, { cast: true })
    l.add(field(-520, 560, -620, -114.5, 300, 130, ground, 1.3), dust)

    // three mountain ranges, lower where the planet rises
    const hill = (c: string, d: string) => rock(l, { rock: c, dark: d, scale: 0.12, bump: 1.8, rim: 0.4 })
    const room = (low: number, at: number, wide: number) => (x: number) => low + (1 - low) * smooth(wide * 0.3, wide, Math.abs(x - at))
    range(l, hill('#3c384f', '#100f1c'), { x: [-420, 460], z: -230, deep: 46, h: 40, seed: 4.2, open: room(0.45, 25, 130) })
    range(l, hill('#474361', '#151426'), { x: [-700, 760], z: -370, deep: 80, h: 88, seed: 8.6, open: room(0.55, 60, 230) })
    range(l, hill('#55527a', '#1d1c36'), { x: [-1100, 1200], z: -640, deep: 140, h: 170, seed: 2.7, open: room(0.55, 110, 380) })

    const stone = rock(l, { rock: '#58535e', dark: '#141219', scale: 1.6, bump: 1.8, rim: 1.2 })
    const r = rand(31), rocks: Matrix4[] = [], more: Matrix4[] = []
    for (let i = 0; i < 420; i++) {
      const d = 8 + Math.pow(r(), 1.5) * 85, x = (r() * 2 - 1) * d * 0.66, z = -d, y = ground(x, z), s = 0.07 + Math.pow(r(), 4) * 0.8
      if (y > 0.6) (i % 2 ? rocks : more).push(place([x, y + s * 0.05, z], r() * 6.28, s))
    }
    // the big ones framing the lower corners
    const big = (x: number, z: number, s: number, t: number) => rocks.push(place([x, ground(x, z) + s * 0.05, z], t, s))
    big(-8.6, -17, 2.1, 1); big(-6.2, -14.5, 0.8, 4); big(9.8, -17.5, 1.7, 2); big(7.6, -14.8, 0.6, 5); big(12, -21, 1.2, 3)
    const flat = (g: BufferGeometry) => { const x = g.toNonIndexed(); x.computeVertexNormals(); g.dispose(); return x }
    l.many(flat(boulder(4, 0.55, 14)), stone, rocks, { cast: true }); l.many(flat(boulder(9, 0.7, 11)), stone, more, { cast: true })

    lander(l, LX, LZ)
    l.shadow([0, 0, -35], 42)
    mist(l, [{ at: [CX, 0.7, CZ], w: 52, h: 2.6, a: 0.4 }, { at: [0, 8, -140], w: 280, h: 18, a: 0.55 }, { at: [40, 16, -330], w: 800, h: 50, a: 0.6 }], '#2c3c6c')
    flakes(l, 90, { kind: 'mote', a: '#b9ccff', box: [30, 8, 26], at: [0, 7, -18], size: 0.028, fall: 0.02, drift: 0.14, power: 0.8 })
  },
}
export default scene
