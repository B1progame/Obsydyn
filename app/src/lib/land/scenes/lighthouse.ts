// The last light after sunset: a lighthouse on a dark rock, its beam turning in the haze, long swell, storm clouds with a glowing gap.
import { BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, SphereGeometry, Vector3 } from 'three'
import { boulder, box, fbm, field, paint, rand, rock, rod, roof, solid, type Build, type Land, type Part, type V3 } from '../kit'
import { flakes, grass, mist, place, plumes } from '../plants'
import { range } from './ocean'

const AT: V3 = [27, 0, -96]        // the foot of the rock
const LAMP: V3 = [27, 33.3, -96]

/** The swell: the same waves move the mesh and light it. Long waves roll towards the camera. */
const WAVES = /* glsl */`
void wave(vec2 p, float t, out float h, out vec2 g){ h=0.; g=vec2(0.);
  float wp=vn(p*.02)*5.+vn(p*.007+9.)*9.;
  vec4 W[5]=vec4[](vec4(.18,1.,.085,1.35),vec4(-.45,1.,.14,.62),vec4(.75,.8,.24,.24),vec4(-.9,.55,.43,.09),vec4(.3,1.,.71,.05));
  for(int i=0;i<5;i++){ vec2 d=normalize(W[i].xy); float k=W[i].z, a=W[i].w, ph=dot(d,p)*k-t*sqrt(9.81*k)*.72+wp*(1.+float(i)*.4)+float(i)*2.1;
    float s=sin(ph)*.5+.5; h+=a*(s*s*2.-.75); g+=d*k*a*2.*s*cos(ph); } }
`
function swell(l: Land) {
  // a fan of water that is fine in front and coarse far away
  const g = field(-1, 1, -1, 0, 240, 260, () => 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = -p.getZ(i), d = 1 + Math.pow(v, 2.6) * 5000
    p.setXYZ(i, u * (30 + d * 1.1), 0, 14 - d)
  }
  const m = l.mat({
    decl: WAVES + 'uniform vec3 uLamp;', uniforms: { uLamp: { value: new Vector3(...LAMP) } },
    place: 'float hh; vec2 gg; wave(w.xz,uT,hh,gg); float fade=smoothstep(700.,150.,length(w.xz-cameraPosition.xz)); w.y+=hh*fade; vH=hh*fade;',
    frag: /* glsl */`vec3 e=cameraPosition-vW; float l=length(e); vec3 V=e/l; float hh; vec2 g; wave(vW.xz,uT,hh,g);
float near=1./(1.+l*.006); g*=smoothstep(900.,100.,l);
vec2 q=vW.xz; g+=(vec2(vn(q*.55+uT*.55),vn(q*.55+31.-uT*.45))-.5)*.36*(.25+near); g+=(vec2(vn(q*1.9+uT*1.1),vn(q*1.9+7.-uT*.9))-.5)*.22*near;
vec3 N=normalize(vec3(-g.x,1.,-g.y)); float F=.02+.98*pow(1.-max(dot(N,V),0.),4.6);
vec3 R=reflect(-V,N); R.y=abs(R.y)*.9+.02; vec3 sk=skyBase(normalize(R));
c=mix(vec3(.003,.011,.022)+vec3(.0,.025,.03)*smoothstep(.0,1.8,vH),sk*.85,clamp(F*1.05,0.,1.));
// each long wave shows a dark flank and a lit back
c*=.62+.6*smoothstep(-1.4,1.4,vH);
c+=uSunC*pow(max(dot(normalize(R),uSun),0.),90.)*.35;
vec3 L=uLamp-vW; L.y*=.55; float lm=pow(max(dot(normalize(R),normalize(L)),0.),140.); c+=vec3(1.,.62,.28)*lm*1.1;
// foam: broken rings around the rock, streaks on the crests
vec2 rp=vW.xz-vec2(${AT[0].toFixed(1)},${AT[2].toFixed(1)}); float r=length(rp*vec2(1.,1.15));
float fn=vn(q*.45+vec2(uT*.25,0.))*.55+vn(q*1.5-vec2(0.,uT*.5))*.3+vn(q*4.+uT)*.15;
float ring=smoothstep(34.,15.,r)*(.55+.45*sin(r*.75-uT*1.6+vn(q*.12)*8.));
float fo=smoothstep(.62,.86,fn+ring*.6-.02)*smoothstep(40.,18.,r)+smoothstep(.95,1.9,vH+(fn-.5)*1.1)*smoothstep(.45,.75,fn)*.8*smoothstep(400.,40.,l);
c=mix(c,(uAmb*1.25+uSunC*.16)*(.7+.6*fn),clamp(fo,0.,1.));`,
  })
  l.add(g, m, undefined, { order: -2 })
}

/** A soft cone of light in the haze. */
function beam(l: Land) {
  const len = 260, g = new CylinderGeometry(15, 0.9, len, 40, 24, true); g.translate(0, len / 2, 0); g.rotateZ(-Math.PI / 2)
  const m = l.mat({
    side: DoubleSide, add: true, noAir: true,
    frag: `vec3 V=normalize(cameraPosition-vW); float face=abs(dot(n,V)); float u=vU.y;
float a=pow(face,2.2)*pow(1.-u,1.8)*smoothstep(0.,.015,u); float fog=.72+.56*fb(vec2(vW.x*.035-uT*.35,vW.y*.09+vW.z*.03));
c=vec3(1.,.74,.42)*a*fog*.3;`,
  })
  const a = l.add(g, m, LAMP, { order: 8 }), b = l.add(g.clone(), m, LAMP, { order: 8 })
  a.userData.lens = b.userData.lens = true   // not in the mirror
  l.each(t => {
    const turn = 3.5 + (t - 20) * 0.22
    a.rotation.set(0, turn, 0.01); a.updateMatrix(); b.rotation.set(0, turn + Math.PI, 0.01); b.updateMatrix()
  })
  // the glow of the lantern
  const halo = l.mat({
    side: DoubleSide, add: true, noAir: true, noDepth: false,
    shape: 'vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);',
    place: 'w=m[3].xyz+(rt*position.x+up2*position.y)*length(m[0].xyz)+normalize(cameraPosition-m[3].xyz)*4.;',
    frag: 'vec2 q=vU*2.-1.; float r=length(q); c=vec3(1.,.66,.32)*(exp(-r*r*40.)*2.2+exp(-r*3.6)*.34)*smoothstep(1.,.6,r)*(.94+.06*sin(uT*3.));',
  })
  const h = l.add(new PlaneGeometry(2, 2), halo, LAMP, { order: 9 }); h.scale.setScalar(10); h.updateMatrix()
}

function tower(l: Land) {
  const W = '#d9d2c8', R = '#7c2420', D = '#17171d', p: Part[] = [
    // a stone plinth sunk into the rock, then the shaft
    { g: rod(3.9, 4.8, 7, 32), c: '#4a4450', at: [0, -3, 0] }, { g: rod(4.05, 4.05, 0.35, 32), c: '#6a6468', at: [0, 0.6, 0] },
    { g: rod(2.1, 3.1, 7, 32), c: W, at: [0, 3.5, 0] },
    // door, a person high, on the plinth
    { g: box(1.3, 2.25, 0.5), c: '#6a6468', at: [-0.6, 1.9, 2.82] }, { g: box(0.95, 2.05, 0.5), c: '#3a1c18', at: [-0.6, 1.8, 2.9] }, { g: rod(1.85, 2.1, 6, 32), c: R, at: [0, 10, 0] }, { g: rod(1.65, 1.85, 6, 32), c: W, at: [0, 16, 0] },
    { g: rod(2.3, 1.68, 0.7, 32), c: '#8a8486', at: [0, 18.65, 0] }, { g: rod(2.55, 2.55, 0.28, 32), c: D, at: [0, 19.14, 0] },
    { g: rod(1.22, 1.22, 0.62, 24), c: W, at: [0, 19.59, 0] },
    { g: rod(1.15, 1.15, 0.4, 24), c: D, at: [0, 22.35, 0] }, { g: roof(3.4, 1.4, 0.1), c: '#40151a', at: [0, 22.5, 0] }, { g: new SphereGeometry(0.35, 12, 8), c: D, at: [0, 23.9, 0] }, { g: rod(0.05, 0.05, 1.3), c: D, at: [0, 24.6, 0] },
    // the keeper's house on its footing
    { g: box(7.5, 9, 4.9), c: '#4a4450', at: [6, -4.9, -0.5] },
    { g: box(0.95, 2.05, 0.1), c: '#3a1c18', at: [3.6, 0.6, 1.72] }, { g: box(0.55, 3, 0.55), c: '#4a3034', at: [8, 4.4, -0.5] },
    { g: box(7, 3.4, 4.4), c: '#b9b0a6', at: [6, 1.3, -0.5] }, { g: roof(8.4, 2.4, 0.08, 5.6), c: '#3a1c1e', at: [6, 3, -0.5] },
  ]
  for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; p.push({ g: box(0.08, 1, 0.08), c: D, at: [Math.cos(a) * 2.4, 19.9, Math.sin(a) * 2.4] }); p.push({ g: box(0.66, 0.08, 0.08), c: D, at: [Math.cos(a) * 2.4, 20.4, Math.sin(a) * 2.4], turn: [0, -a + Math.PI / 2, 0] }) }
  for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; p.push({ g: box(0.1, 2.3, 0.1), c: D, at: [Math.cos(a) * 1.12, 20.95, Math.sin(a) * 1.12] }) }
  const y = LAMP[1] - 21
  l.add(solid(p), paint(l, { wear: 0.3, scale: 1.4, rim: 1.4 }), [AT[0], y, AT[2]], { cast: true })
  // lit glass and windows
  const glow: Part[] = [{ g: rod(0.95, 0.95, 2.1, 20), c: '#ffd9a0', at: [0, 20.95, 0] }, ...[5, 12].map(wy => ({ g: box(0.55, 0.9, 0.2), c: '#ffb560', at: [-0.5, wy, 2.75 - wy * 0.07] as V3 })), { g: box(0.8, 0.9, 0.1), c: '#ffb560', at: [4.6, 1.7, 1.75] }, { g: box(0.8, 0.9, 0.1), c: '#ff9a48', at: [6.8, 1.7, 1.75] }]
  const lit = l.mat({ colors: true, frag: 'c=vC*(vW.y>' + (LAMP[1] - 1.3).toFixed(1) + '?4.2:1.7)*(.92+.08*vn(vW.xy*3.+uT*.7));' })
  l.add(solid(glow), lit, [AT[0], y, AT[2]])
}

const scene: Build = {
  look: {
    sun: [-0.2, 0.035, -1], sunCol: '#ff8a5c', sunPow: 1.5, disc: 0, glow: '#ff7440', glowPow: 0.75,
    top: '#070f26', mid: '#1f2448', hor: '#6d4a66', sky: '#6a78b0', ground: '#241c2c', amb: 0.6,
    haze: [0.0016, 0.028, 0, 0.9],
    exposure: 0.96, dark: '#152448', light: '#ffc996', tint: 0.34, sat: 1.1, contrast: 1.42, bloom: 0.62, rays: 0.18, vignette: 0.45,
  },
  shot: { from: [0, 9, 4], to: [0, 11.6, -96], fov: 39, sway: [0.35, 0.14, 0.1] },
  make(l) {
    // a storm deck with a torn glowing gap over the horizon
    l.sky(/* glsl */`{ float el=d.y, az=atan(d.x,-d.z);
  vec2 p=d.xz/(max(el,0.)+.22); vec2 wq=vec2(fb(p*1.1+2.),fb(p*1.1+8.));
  float f=fb(p*vec2(.9,2.)+wq*1.6+vec2(uT*.008,0.)); float det=fb(p*vec2(3.,6.)+wq*3.);
  float gapH=.062+.04*(vn(vec2(az*3.+1.,uT*.004))-.5)+(det-.5)*.045;
  float cover=smoothstep(gapH-.01,gapH+.045,el+(f-.5)*.1+(det-.5)*.03);
  vec3 dark=mix(vec3(.005,.008,.022),vec3(.05,.052,.11),smoothstep(.32,.7,f+(det-.5)*.6));
  float under=smoothstep(.2,.0,el-gapH)*smoothstep(.35,.75,det+f*.5-.1); float toS=pow(max(dot(d,uSun),0.),5.);
  dark+=vec3(.9,.22,.12)*under*(.05+.6*toS);
  dark=mix(dark,vec3(.085,.095,.2),smoothstep(.6,.86,f)*smoothstep(.12,.4,el)*.8);
  dark*=.55+.75*smoothstep(.3,.7,fb(p*vec2(1.6,2.6)+wq*2.+5.));
  float open=smoothstep(.012,.04,el)*(1.-cover);
  c+=vec3(1.,.48,.18)*open*toS*.9+vec3(.3,.12,.14)*open*.3;
  float bar=smoothstep(.56,.72,fb(vec2(az*5.+uT*.006,el*90.)))*smoothstep(.02,.035,el)*(1.-cover);
  c=mix(c,vec3(.12,.06,.1),bar*.85);
  c=mix(c,dark,cover*.95); }`)
    swell(l)
    const stone = rock(l, { rock: '#4c4450', dark: '#14121c', scale: 0.3, bump: 2.2, rim: 1.5, extra: 'c*=mix(.45,1.,smoothstep(.3,3.,vW.y)); c+=vec3(1.,.55,.25)*.02*smoothstep(14.,4.,distance(vW,vec3(' + LAMP[0] + '.,14.,' + LAMP[2] + '.)));' })
    const r = rand(3), stones: Matrix4[] = [place([27, 2, -96], 0.3, [11, 11.5, 9]), place([35, 1.5, -97], 2, [10, 8, 8]), place([19.5, 0, -93], 4, [6, 5.5, 5]), place([43, 0, -95], 1, [8, 5, 6])]
    for (let i = 0; i < 26; i++) { const a = r() * 6.283, d = 9 + r() * 12, s = 1 + r() * 2.6; stones.push(place([29 + Math.cos(a) * d * 1.25, -0.3 + r() * 0.8, -96 + Math.sin(a) * d * 0.55], r() * 6, [s, s * (0.6 + r() * 0.8), s])) }
    stones.push(place([34.5, 6.5, -94], 1.2, [4.6, 4.6, 3.4]), place([30, 6.5, -93.2], 3.6, [3.2, 3.6, 2.8]), place([25, 7, -93.6], 2.2, [4, 4.4, 3.2]))   // the rock closes round the plinth and footing
    l.many(boulder(6, 1, 46), stone, stones, { cast: true })
    tower(l); beam(l)
    // three coastal ranges behind each other, the far ones paler
    const far = rock(l, { rock: '#2e2c42', dark: '#0d0c1a', scale: 0.05, bump: 1.5, rim: 0.25 })
    range(l, far, { x0: -760, x1: -90, z: -880, depth: 130, high: 46, base: 0, seed: 2.4, nx: 300, nz: 60 })
    range(l, far, { x0: 110, x1: 800, z: -760, depth: 120, high: 52, base: 0, seed: 5.3, nx: 300, nz: 60 })
    range(l, far, { x0: -1500, x1: 500, z: -1700, depth: 260, high: 100, base: 0, seed: 8.8, nx: 360, nz: 60 })
    range(l, far, { x0: -200, x1: 2000, z: -2700, depth: 380, high: 190, base: 0, seed: 3.1, nx: 320, nz: 60 })
    mist(l, [{ at: [-120, 5, -420], w: 760, h: 22, a: 0.55 }, { at: [180, 6, -600], w: 900, h: 30, a: 0.6 }, { at: [40, 2, -120], w: 110, h: 9, a: 0.35 }])

    // spray thrown up at the rock
    const spume = l.mat({
      side: DoubleSide, blend: true,
      shape: 'vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);',
      place: 'float ph=fract(uT*.17+sd); vH=sin(ph*3.14159); vK=ph; w=m[3].xyz+(rt*position.x*(.5+ph)+vec3(0.,position.y*(.4+ph*.8)+ph*1.6,0.))*length(m[0].xyz);',
      frag: 'vec2 q=vU*2.-1.; float f=fb(vec2(q.x*4.+vW.x*.3,q.y*2.5-vK*4.)), f2=vn(vec2(q.x*13.,q.y*9.-vK*12.)); al=smoothstep(.9,.0,length(q*vec2(1.,1.15))+(f-.5)*1.9)*smoothstep(.2,.8,f2*.6+f*.6)*vH*.6; c=(uAmb*1.3+uSunC*.2);',
    })
    l.many(new PlaneGeometry(2, 2), spume, ([[18, 0.2, -86, 4], [25, 0, -83.5, 3], [34, 0, -84, 3.5], [43, 0, -87, 3], [13, 0, -90, 2.5]] as number[][]).map(([x, y, z, s]) => place([x, y, z], 0, s)), { order: 6 })

    // the dark ledge we stand on, with dry grass in the storm wind
    const h = (x: number, z: number) => 6.1 + 1.6 * Math.exp(-((x + 9) ** 2) / 14) + 1.1 * Math.exp(-((x - 10) ** 2) / 18) + 0.45 * fbm(x * 0.4, z * 0.4, 4) + 0.12 * fbm(x * 1.6, z * 1.6, 3) + 0.55 * Math.abs(fbm(x * 0.9 + 7, z * 0.9, 3)) - 0.15 - 0.09 * (-z) - 0.5 * Math.max(0, -z - 9 - 1.5 * fbm(x * 0.3, 1, 3)) ** 2
    const ledge = rock(l, { rock: '#2b2834', dark: '#07060c', grow: '#161c14', growAt: 0.82, scale: 1.6, bump: 1.1, rim: 0.25 })
    l.add(field(-18, 18, -18, 5, 200, 130, h), ledge)
    const s = rand(8)
    l.many(boulder(1, 0.8, 34), ledge, ([[-7.6, -9, 1.25], [-9.2, -7.5, 1.6], [-5.8, -10, 0.55], [8.8, -9.5, 0.95], [10.4, -8, 1.4], [3.5, -10.6, 0.3]]).map(([x, z, k]) => place([x, h(x, z) + k * 0.1, z], s() * 6, k)))
    const on = (x: number, z: number) => h(x, z) > 3.5 && Math.abs(x) + fbm(x, z, 2) * 2 > 2.6 && fbm(x * 0.35 + 3, z * 0.35, 3) > -0.05
    l.u.uWind.value = 1.8
    grass(l, 11000, { root: '#08080c', tip: '#3c3a34', dry: '#77603e', tall: 0.34, wide: 0.012, thru: 1 }, { near: 4.5, far: 14, h, ok: on, power: 1.2 })
    plumes(l, 60, { stalk: '#2a2420', head: '#8c6c58', tall: 0.9, full: 46 }, { near: 5.5, far: 12, h, seed: 3, power: 1, ok: (x, z) => on(x, z) && Math.abs(x) > 4 })
    l.shadow([10, 0, -60], 60)

    // gulls riding the wind
    const bird = new BufferGeometry(); bird.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0.3, -1.4, 0.15, -0.15, -0.3, 0, -0.1, 0, 0, 0.3, 0.3, 0, -0.1, 1.4, 0.15, -0.15, 0, 0, 0.3, -0.3, 0, -0.1, 0.3, 0, -0.1]), 3)); bird.computeVertexNormals()
    const gull = l.mat({ side: DoubleSide, place: 'w.y+=abs(position.x)*sin(uT*3.+sd*40.)*.3+sin(uT*.4+sd*9.)*1.5; w.x+=sin(uT*.1+sd*6.)*9.;', frag: 'c=vec3(.03,.025,.045);' })
    l.many(bird, gull, ([[6, 26, -100], [13, 34, -112], [46, 30, -105], [-4, 19, -130]] as V3[]).map(p => new Matrix4().makeTranslation(...p)))
    flakes(l, 260, { kind: 'mote', a: '#aab8dc', box: [40, 14, 26], at: [6, 9, -18], size: 0.018, fall: 0.25, drift: 2.4, power: 0.7, blur: 0.5 })
  },
}
export default scene
