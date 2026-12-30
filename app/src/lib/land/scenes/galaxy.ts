// The Milky Way over a mountain lake: dust lanes and a warm core, dark firs, one small tent glowing from inside.
import { BufferAttribute, BufferGeometry, DoubleSide, PlaneGeometry, SphereGeometry, Vector3, type Matrix4 } from 'three'
import { boulder, box, fbm, field, mix, paint, rand, rock, rod, smooth, solid, type Build, type Land, type Part } from '../kit'
import { fir, flakes, grass, mist, needles, place, plumes } from '../plants'
import { range } from './facets'

// the shores: two spits on the sides, two tongues of land at the near edge
const isle = (x: number, z: number, cx: number, cz: number, rx: number, rz: number, high: number) => high * smooth(1.3, 0.35, Math.hypot((x - cx) / rx, (z - cz) / rz) * (1 + 0.3 * fbm(x * 0.12 + cx, z * 0.12, 4)))
const TX = 12.5, TZ = -45
const natural = (x: number, z: number) => -1 + isle(x, z, 27, -46, 23, 9, 2.3) + isle(x, z, -38, -62, 24, 10, 2.6) + isle(x, z, -12.5, -18, 8, 4.5, 2) + isle(x, z, 14, -18, 7, 4, 1.9) + isle(x, z, 12, -44, 8, 5, 0.7) + 0.14 * fbm(x * 0.6, z * 0.6, 3)
// the ground is level where the tent stands, and at the fire in front of its door
const PAD = 0.55
const shore = (x: number, z: number) => mix(natural(x, z), PAD, smooth(5, 2.8, Math.hypot(x - TX + 0.6, z - TZ - 0.8)))
// the tent's turn, and the point in front of its door
const TURN = -0.62, DOOR: [number, number] = [TX + Math.sin(TURN) * 2.6, TZ + Math.cos(TURN) * 2.6]
const far = (x: number, z: number) => {
  const d = -z - 175 + 25 * fbm(x * 0.012, 3, 3) - 90 * smooth(70, 200, Math.abs(x))
  return -2 + 7 * smooth(-4, 16, d) + 14 * smooth(20, 130, d) * (0.6 + 0.8 * fbm(x * 0.02, z * 0.02, 4))
}

const MILKY = /* glsl */`{
  vec3 C=normalize(vec3(.2,.15,-1.)), T=vec3(.6,.8,0.); T=normalize(T-C*dot(T,C)); vec3 A=cross(C,T);
  float lon=atan(dot(d,T),dot(d,C)), lat=dot(d,A), hi=smoothstep(.015,.13,d.y);
  vec2 g=vec2(lon*8.,lat*17.); g+=(vec2(fb(g*.8+2.),fb(g*.8+31.))-.5)*.9; lat+=(fb(vec2(lon*2.5,4.))-.5)*.07;
  float w=mix(.115,.055,smoothstep(0.,1.1,abs(lon)));
  float body=exp(-pow(lat/w,2.))*(.4+.6*exp(-lon*lon*.9));
  float core=exp(-lon*lon*9.-lat*lat*110.);
  float clump=fb(g*.9+3.), fine=fb(g*4.), grain=vn(g*17.);
  float lane=smoothstep(.44,.66,fb(g*vec2(.75,1.25)+9.)+(fine-.5)*.5)*exp(-pow((lat+.008)/(w*.48),2.));
  float thread=smoothstep(.55,.74,fb(g*vec2(1.6,2.8)+17.))*exp(-pow(lat/(w*.9),2.));
  float speck=vn(g*47.);
  vec3 col=mix(vec3(.045,.10,.25),vec3(.20,.15,.17),exp(-lon*lon*3.))*body*(.08+1.2*clump*clump+.8*fine*fine)*(.45+.6*grain+.55*speck*speck);
  col+=vec3(.95,.52,.20)*core*(.25+.75*clump)*(.6+.5*fine+.3*speck);
  col+=vec3(.08,.03,.09)*smoothstep(.55,.75,fb(g*.5+40.))*body;
  // the wide faint glow around the band
  col+=vec3(.020,.028,.085)*exp(-pow(lat/(w*2.6),2.));
  float dark=clamp(lane*.9+thread*.55,0.,.93);
  c+=col*(1.-dark)*hi; c=mix(c,vec3(.022,.012,.016),dark*body*.4*hi);
  // star fields, thickest in the band
  vec2 sp=vec2(atan(d.x,-d.z),asin(clamp(d.y,-1.,1.)));
  for(int k=0;k<2;k++){ float f=k==0?240.:470.; vec2 q=sp*f, i=floor(q); float h=h21(i+float(k)*17.);
    vec2 o=fract(q)-.5-(vec2(h21(i+3.),h21(i+9.))-.5)*.5;
    float on=step(1.-(.015+body*(k==0?.1:.26)),h);
    c+=mix(vec3(.65,.78,1.),vec3(1.,.82,.62),h21(i+5.))*on*smoothstep(.3,.05,length(o))*(k==0?.6:.42)*(.3+fract(h*173.))*(1.-dark*.7)*hi; }
  // a quiet shooting star, now and then
  float tm=mod(uT+9.,31.);
  if(tm<1.1){ vec2 p=d.xy/max(-d.z,.2), a=vec2(-.12,.3), dir=normalize(vec2(-.9,-.34)), head=a+dir*tm*.22;
    float along=clamp(dot(head-p,dir),0.,.09), dist=length(p-(head-dir*along));
    c+=vec3(.75,.86,1.)*smoothstep(.0022,.0,dist)*pow(1.-along/.09,2.)*sin(3.1416*tm/1.1)*.8; }
}`

/** A point of the ridge tent. The cloth hangs a little between the poles and draws in between ridge and pegs.
 *  side -1/1, k 0 front to 1 back, v 0 ground to 1 ridge. */
function skin(side: number, k: number, v: number): [number, number, number] {
  const sag = Math.sin(Math.PI * k), ridge = 1.55 - 0.11 * sag, half = 1.3 + 0.03 * Math.cos(k * Math.PI * 6)
  const draw = 1 - 0.2 * Math.sin(Math.PI * v) * (0.35 + 0.65 * sag)
  return [side * half * (1 - v) * draw, ridge * v, 1.5 - k * 3]
}
/** uv.x says which part: 0..1 the two sides, 2..3 the front, 4..5 the back; uv.y up. Front faces +z. */
function tent(): BufferGeometry {
  const P: number[] = [], U: number[] = [], N = 16, M = 8
  const tri = (v: number[][], u: number[][]) => { v.forEach(p => P.push(...p)); u.forEach(p => U.push(...p)) }
  const quad = (a: number[], b: number[], c: number[], d: number[], ua: number[], ub: number[], uc: number[], ud: number[]) => { tri([a, b, c], [ua, ub, uc]); tri([c, b, d], [uc, ub, ud]) }
  for (const s of [-1, 1]) for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i / N, b = (i + 1) / N, c = j / M, d = (j + 1) / M
    quad(skin(s, a, c), skin(s, b, c), skin(s, a, d), skin(s, b, d), [a, c], [b, c], [a, d], [b, d])
  }
  for (const [k, u0] of [[0, 2], [1, 4]]) for (let j = 0; j < M; j++) {
    const c = j / M, d = (j + 1) / M, at = (q: number, v: number) => { const l = skin(-1, k, v), r = skin(1, k, v); return [l[0] + (r[0] - l[0]) * q, l[1], l[2]] }
    for (let i = 0; i < 8; i++) { const a = i / 8, b = (i + 1) / 8; quad(at(a, c), at(b, c), at(a, d), at(b, d), [u0 + a, c], [u0 + b, c], [u0 + a, d], [u0 + b, d]) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals(); return g
}

function camp(l: Land) {
  const y = PAD - 0.02, size = 1.15
  const cloth = l.mat({
    side: DoubleSide, uniforms: { uLamp: { value: new Vector3(TX, y + 0.55, TZ) } }, decl: 'uniform vec3 uLamp;',
    frag: /* glsl */`float flick=.96+.04*sin(uT*3.1)*sin(uT*1.7);
// the lamp inside: brightest close to it, fading towards the ridge and the ends
float near=exp(-dot(vW-uLamp,vW-uLamp)*.62);
float fold=.82+.36*vn(vec2(vU.x*19.+vn(vU*7.)*2.,vU.y*3.5));
vec3 weave=vec3(.20,.052,.014)+vec3(2.1,.86,.22)*near;
if(vU.x<1.5){ float seam=1.-.4*smoothstep(.012,.003,abs(fract(vU.x*3.+.5)-.5))-.35*smoothstep(.07,.02,vU.y)-.3*smoothstep(.95,.99,vU.y);
  c=weave*seam*fold*flick; }
else if(vU.x<3.5){ vec2 q=vec2(vU.x-2.5,vU.y); float half_=.27*(1.-q.y/.82);
  float door=step(abs(q.x),half_)*step(q.y,.82), flap=step(abs(q.x+half_+.035),.045)*step(q.y,.8);
  vec3 inside=mix(vec3(1.9,.9,.27),vec3(.45,.14,.035),smoothstep(.05,.75,q.y)); inside*=1.-.55*step(q.y,.17+.05*vn(vec2(q.x*26.,3.)))-.3*step(abs(q.x-.07),.05)*step(q.y,.34);
  c=weave*fold*(1.-.4*smoothstep(.014,.004,abs(abs(q.x)-half_-.012)))*flick; c=mix(c,inside*flick,door); c=mix(c,weave*.45,flap); }
else c=vec3(.075,.028,.018)*fold;`,
  })
  const m = l.add(tent(), cloth, [TX, y, TZ]); m.rotation.y = TURN; m.scale.setScalar(size); m.updateMatrix()
  // poles, guy lines down to pegs, a log to sit on
  const p: Part[] = [], wood = '#1c130f', cord = '#8c7a66'
  const line = (a: number[], b: number[], r: number, c: string) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz)
    p.push({ g: rod(r, r, len, 5), c, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], turn: [Math.atan2(dz, dy), 0, -Math.asin(dx / len)] })
  }
  for (const e of [1, -1]) {
    line([0, 0, e * 1.53], [0, 1.68, e * 1.53], 0.028, wood)
    line([0, 1.62, e * 1.53], [0, 0.03, e * 2.65], 0.009, cord)
    p.push({ g: rod(0.02, 0.035, 0.22, 5), c: wood, at: [0, 0.07, e * 2.68], turn: [e * -0.5, 0, 0] })
    for (const s of [-1, 1]) { line(skin(s, e > 0 ? 0.12 : 0.88, 0.45), [s * 2.05, 0.03, e * 1.55], 0.007, cord); p.push({ g: rod(0.02, 0.035, 0.2, 5), c: wood, at: [s * 2.08, 0.06, e * 1.56], turn: [0, 0, s * -0.5] }) }
  }
  p.push({ g: rod(0.17, 0.19, 1.5, 10), c: '#2a1a12', at: [-1.5, 0.17, 2.45], turn: [0, 0.5, Math.PI / 2] }, { g: box(0.36, 0.3, 0.26), c: '#232c3a', at: [1.55, 0.15, 1.5], turn: [0, 0.4, 0] })
  const g = l.add(solid(p), paint(l, { wear: 0.3, scale: 6, rim: 0.3, extra: `c+=vC*vec3(2.6,1.1,.3)*exp(-dot(vW.xz-vec2(${DOOR[0].toFixed(2)},${DOOR[1].toFixed(2)}),vW.xz-vec2(${DOOR[0].toFixed(2)},${DOOR[1].toFixed(2)}))*.16);` }), [TX, y, TZ])
  g.rotation.y = TURN; g.scale.setScalar(size); g.updateMatrix()
}

// ---------------------------------------------------------------- a canoe with a lantern, and the fire
// it paddles from the left and goes behind the tent's spit; not there when the mirror image is drawn (second 0)
const BOATZ = -88
const BOAT = `float boatX(){ return uT<.01?-400.:-62.+1.7*mod(uT+6.,75.); }
`

function canoe(l: Land) {
  const P: number[] = [], U: number[] = [], NS = 24, NA = 10
  const at = (i: number, j: number) => {
    const s = i / NS * 2 - 1, a = j / NA * Math.PI, w = 0.46 * Math.pow(Math.max(0, 1 - s * s), 0.55), top = 0.3 + 0.34 * s ** 4
    return [s * 2.35, top - Math.sin(a) * (top + 0.16) * (1 - 0.35 * s ** 6), Math.cos(a) * w]
  }
  const tri = (...v: number[][]) => v.forEach(p => { P.push(...p); U.push(0, 0) })
  for (let i = 0; i < NS; i++) for (let j = 0; j < NA; j++) { tri(at(i, j), at(i + 1, j), at(i, j + 1)); tri(at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)) }
  const hull = new BufferGeometry(); hull.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); hull.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); hull.computeVertexNormals()
  const coat = '#232b40', parts: Part[] = [
    { g: hull, c: '#2a1c18' },
    { g: rod(0.17, 0.27, 0.74, 9), c: coat, at: [-0.55, 0.68, 0], turn: [0, 0, -0.14] },
    { g: new SphereGeometry(0.15, 10, 8), c: '#4a3428', at: [-0.47, 1.22, 0] },
    { g: rod(0.02, 0.17, 0.09, 9), c: '#1a1614', at: [-0.47, 1.36, 0] },
    { g: rod(0.06, 0.07, 0.56, 6), c: coat, at: [-0.3, 0.8, 0.2], turn: [0, 0, 1.25] },
    // the paddle: the only thing with no blue in it, so the shader can swing it
    { g: rod(0.024, 0.024, 1.5, 5), c: '#4a3000', at: [-0.05, 0.56, 0.5] }, { g: box(0.17, 0.46, 0.03), c: '#4a3000', at: [-0.05, -0.2, 0.5] },
    { g: rod(0.02, 0.02, 0.66, 5), c: '#141010', at: [1.75, 0.68, 0] }, { g: box(0.16, 0.22, 0.16), c: '#ffb860', at: [1.75, 1.08, 0] },
  ]
  l.add(solid(parts), l.mat({
    colors: true, side: DoubleSide, decl: BOAT,
    shape: 'if(tone.b<.001){ float a=.5*sin(uT*2.3)-.12; vec2 q=p.xy-vec2(-.05,.82); p.xy=vec2(-.05,.82+.07*max(cos(uT*2.3),0.))+mat2(cos(a),sin(a),-sin(a),cos(a))*q; }',
    place: `vH=length(p-vec3(1.75,1.08,0.)); w+=vec3(boatX(),.02*sin(uT*1.9),0.); if(uT<.01) w.y-=60.;`,
    frag: `c=lit(vC,n,vW,0.,.5)+vC*vec3(5.,2.4,.8)*exp(-vH*vH*.55)+vec3(2.6,1.35,.45)*step(.8,vC.r)*step(vH,.2);`,
  }), [0, 0, BOATZ])
}

/** Every light that moves: lantern, its long reflection and wake, the flames and their glow on the water. */
function lights(l: Land) {
  const fx = TX - 2.7, fz = TZ + 2.3, fy = shore(fx, fz)
  const kind = (k: number, x: number, y: number, z: number) => place([x, y, z], 0, [k, 1, 1])
  const at = [kind(1, 1.75, 1.08, BOATZ + 0.1), kind(2, 1.75, 1.08, BOATZ), kind(3, -2, 0.04, BOATZ),
    kind(4, fx, fy, fz), kind(4, fx - 0.16, fy, fz + 0.12), kind(4, fx + 0.15, fy - 0.02, fz + 0.1), kind(5, fx, fy + 0.3, fz + 0.2), kind(6, fx, fy + 0.35, fz)]
  const m = l.mat({
    blend: true, add: true, noAir: true, side: DoubleSide, decl: 'varying vec2 vQ;\n' + BOAT,
    shape: 'vQ=uv*2.-1.;',
    place: /* glsl */`float k=floor(length(m[0].xyz)+.5); vH=k; vec3 o=m[3].xyz;
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
if(k<3.5) o.x+=boatX();
if(k==1.) w=o+(rt*position.x+up2*position.y)*.85;
else if(k==3.) w=o+vec3(position.x*4.2-1.6,0.,position.y*(.9-position.x*.55));
else if(k==4.) w=o+rt*position.x*(.3-.08*vQ.y)+vec3(0.,(position.y+1.)*.46,0.);
else if(k==5.) w=o+(rt*position.x+up2*position.y)*1.7;
else { vec3 a=vec3(o.x,-o.y,o.z)+rt*position.x*(k==2.?.3:.55)+vec3(0.,position.y*(k==2.?1.5:1.1),0.); w=cameraPosition+(a-cameraPosition)*((cameraPosition.y-.04)/(cameraPosition.y-a.y)); }
if(uT<.01) w.y=-60.;`,
    frag: /* glsl */`float r=length(vQ), g=max(1.-r,0.), flick=.82+.3*vn(vec2(uT*7.,2.))*vn(vec2(uT*2.3,5.));
if(vH<1.5) c=vec3(1.,.56,.18)*(g*g*g*.55+smoothstep(.2,.04,r)*2.2)*(.9+.1*sin(uT*5.3));
else if(vH<2.5){ float x=vQ.x+(vn(vec2(vW.z*.9+uT*1.3,vW.z*.3))-.5)*1.1; c=vec3(1.,.5,.15)*smoothstep(.75,0.,abs(x))*g*(.25+1.1*smoothstep(.35,.75,vn(vec2(vW.z*2.2-uT*1.7,3.))))*.8; }
else if(vH<3.5){ float t=(1.-vQ.x)*.5, arm=abs(abs(vQ.y)-(.12+.8*t)); c=vec3(.17,.24,.46)*smoothstep(.2,0.,arm)*(1.-t)*(1.-t)*smoothstep(1.,.85,vQ.x)*smoothstep(1.,.7,abs(vQ.y))*(.45+.8*vn(vec2(vQ.x*16.+uT*3.,vQ.y*5.))); }
else if(vH<4.5){ float y=vQ.y*.5+.5; float n_=fb(vec2(vQ.x*2.2+vK*30.,y*2.6-uT*2.6+vK*9.));
  float d=abs(vQ.x+(n_-.5)*1.1*y)-.62*(1.-y)*smoothstep(0.,.22,y)-(n_-.45)*.5;
  float f=smoothstep(.18,-.22,d)*smoothstep(1.,.45,y); c=mix(vec3(1.,.22,.03),vec3(1.,.72,.28),smoothstep(.25,-.3,d)*(1.-y))*f*1.2*flick; }
else if(vH<5.5) c=vec3(1.,.40,.10)*g*g*g*.42*flick;
else { float x=vQ.x+(vn(vec2(vW.z*.9+uT*1.3,7.))-.5)*.9; c=vec3(1.,.38,.08)*smoothstep(.9,0.,abs(x))*g*(.5+vn(vec2(vW.z*2.-uT*1.5,1.)))*.45*flick; }`,
  })
  l.many(new PlaneGeometry(2, 2), m, at, { order: 12 })

  // a thin thread of smoke, leaning with the night air
  const r = rand(4), puffs: Matrix4[] = []
  for (let i = 0; i < 26; i++) puffs.push(place([fx, fy + 0.55, fz], 0, [i / 26 + 0.001, 1, 1]))
  const smoke = l.mat({
    blend: true, noAir: true, decl: 'varying vec2 vQ;', shape: 'vQ=uv*2.-1.;',
    place: `float i=length(m[0].xyz), a=fract(uT/9.+i);
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
w=m[3].xyz+vec3(-a*a*2.2+sin(a*7.+uT*.5)*.3*a, a*4.2, 0.)+(rt*position.x+up2*position.y)*(.13+a*.75); vH=smoothstep(0.,.07,a)*(1.-a)*(1.-a); vK=i; if(uT<.01) w.y=-60.;`,
    frag: `al=smoothstep(1.,.1,length(vQ))*vH*.42*(.4+fb(vQ*1.8+vK*40.+uT*.25)); c=mix(vec3(.12,.15,.26),vec3(.5,.22,.08),smoothstep(.55,.95,vH));`,
  })
  l.many(new PlaneGeometry(2, 2), smoke, puffs, { order: 11 })
}

const scene: Build = {
  look: {
    sun: [0.2, 0.16, -1], sunCol: '#9db2ea', sunPow: 1.0, disc: 0, glow: '#6a6890', glowPow: 0.36,
    top: '#02040e', mid: '#09122e', hor: '#283763', sky: '#2c3c68', ground: '#070a12', amb: 0.62,
    haze: [0.00125, 0.016, 0, 0.9], stars: 0.55,
    exposure: 1.04, dark: '#131d44', light: '#ffe2c8', tint: 0.14, sat: 1.08, contrast: 1.24, bloom: 0.55, rays: 0, vignette: 0.46,
  },
  shot: { from: [0, 4.6, 0], to: [0, 7.8, -40], fov: 37, sway: [0.3, 0.07, 0.2] },
  make(l) {
    l.sky(MILKY)
    l.sea(0, { deep: '#01040b', wave: 0.018, scale: 1.4, glint: 0, mirror: 0.92 })
    // three ranges round the lake, each paler, a saddle where the band comes down
    const stone = (c: string, d: string, snow: string, at: number) => rock(l, { rock: c, dark: d, snow, snowAt: at, scale: 0.09, bump: 1.8, rim: 0.45 })
    const saddle = (dist: number) => (x: number) => 1 - 0.55 * Math.exp(-(((x - 0.1 * dist) / (0.17 * dist)) ** 2))
    range(l, stone('#10172e', '#040711', '#8696c8', 40), { x: [-600, 600], z: -430, deep: 80, h: 68, seed: 5.3, open: saddle(430) })
    range(l, stone('#1c2544', '#080c1a', '#a2b2e0', 66), { x: [-950, 950], z: -660, deep: 140, h: 135, seed: 1.6, open: saddle(660) })
    range(l, stone('#2b355c', '#10162c', '#9aa8d8', 112), { x: [-1500, 1500], z: -1080, deep: 240, h: 230, seed: 8.8, open: saddle(1080) })

    const soil = l.mat({
      frag: /* glsl */`float a=fb(vW.xz*1.3),b=fb(vW.xz*.25); n=bend(n,vW.xz*1.6,1.2); c=mix(vec3(.004,.008,.012),vec3(.014,.022,.028),a*.6+b*.5); c=lit(c,n,vW,0.,0.);
vec2 t=vW.xz-vec2(${DOOR[0].toFixed(2)},${DOOR[1].toFixed(2)}); float grit=vn(vW.xz*9.), stones=smoothstep(.62,.8,vn(vW.xz*4.3+3.));
c+=vec3(.27,.098,.022)*(.55+.6*a+.3*grit*grit+.22*stones)*exp(-dot(t,t)*.19);
vec2 u=vW.xz-vec2(${TX.toFixed(1)},${TZ.toFixed(1)}); c*=1.-.7*exp(-pow(dot(u,u)*.28,3.)); c+=vec3(.16,.052,.012)*exp(-dot(u,u)*.11);`,
    })
    l.add(field(-70, 60, -80, -8, 220, 140, shore), soil)
    l.add(field(-420, 420, -420, -130, 200, 90, far), soil)

    const tree = fir(3, 15, 11), tree2 = fir(8, 12, 9), full = fir(5, 24, 14)
    const pine = needles(l, '#0b1626', '#03060c', { rim: 0.35 })
    const r = rand(21), A: Matrix4[] = [], B: Matrix4[] = [], C: Matrix4[] = []
    const stand = (x: number, z: number, y: number, s: number) => (z > -100 ? C : r() < 0.55 ? A : B).push(place([x, y - 0.15, z], r() * 6.28, [s * (0.8 + r() * 0.45), s, s * (0.8 + r() * 0.45)]))
    for (let i = 0, n = l.n(1500); i < n; i++) { const x = (r() * 2 - 1) * 260, z = -150 - r() * 120, y = far(x, z); if (y > 0.4) stand(x, z, y, 4 + r() * r() * 8) }
    // groups on the side spits, leaving room around the tent
    const grove = (cx: number, cz: number, rx: number, rz: number, k: number, lo: number, hi: number) => {
      for (let i = 0, tries = 0; i < k && tries < k * 8; tries++) {
        const x = cx + (r() * 2 - 1) * rx, z = cz + (r() * 2 - 1) * rz, y = shore(x, z)
        if (y < 0.25 || Math.hypot(x - TX, z - TZ) < 5.5 || (z > TZ && Math.abs(x - TX * (z / TZ)) < 4)) continue
        stand(x, z, y, lo + r() * r() * (hi - lo)); i++
      }
    }
    grove(30, -48, 18, 7, 75, 2.5, 11); grove(-40, -63, 20, 8, 80, 2.5, 11)
    for (const [x, z, s] of [[24.5, -46, 14], [28, -44, 11], [21.5, -49, 9.5], [-33, -58, 12.5], [-29.5, -60, 8.5], [18.5, -50, 7]]) stand(x, z, Math.max(0.2, shore(x, z)), s)
    for (const [x, z, s] of [[-12.6, -20, 6.4], [-11, -18.5, 3.6], [-14.5, -19, 4.6], [14.5, -19.5, 4.8], [13, -18, 2.6]]) stand(x, z, shore(x, z), s)
    l.many(tree, pine, A); l.many(tree2, pine, B); l.many(full, pine, C)

    camp(l); canoe(l); lights(l)
    const near = rock(l, { rock: '#1a2440', dark: '#05080f', scale: 2.2, bump: 1.8, rim: 1 })
    const pebbles: Matrix4[] = []
    for (let i = 0; i < 90; i++) {
      const c = [[-11, -17, 6], [13, -17, 5], [15, -41, 8], [-27, -58, 8]][i % 4], x = c[0] + (r() * 2 - 1) * c[2], z = c[1] + (r() * 2 - 1) * 3, y = shore(x, z), s = 0.12 + Math.pow(r(), 3) * 0.7
      if (y > -0.3 && Math.hypot(x - TX, z - TZ) > 5) pebbles.push(place([x, Math.max(0, y), z], r() * 6.28, s))
    }
    l.many(boulder(6, 0.55, 14), near, pebbles)
    const on = (x: number, z: number) => shore(x, z) > 0.05
    // short worn grass and stones round the tent
    grass(l, 2600, { root: '#0d0a06', tip: '#6a4420', dry: '#8a5a28', tall: 0.11, wide: 0.012, thru: 0.5 }, { near: 40, far: 51, h: shore, ok: (x, z) => { const d = Math.hypot(x - TX + 0.3, z - TZ - 0.4); return on(x, z) && d > 2.2 && d < 5.5 }, power: 1, seed: 8 })
    l.many(boulder(2, 0.5, 8), near, [[-2.6, 3.4, 0.16], [-0.4, 4.1, 0.09], [1.1, 3.7, 0.13], [-3.4, 1.6, 0.22], [2.7, 2.9, 0.19], [0.5, 2.6, 0.06], [-1.6, 4.4, 0.11]].map(([x, z, k]) => place([TX + x, PAD + k * 0.15, TZ + z], x * 7, k)))
    grass(l, 9000, { root: '#03080e', tip: '#2c4660', dry: '#3c4c68', tall: 0.42, wide: 0.014, thru: 0.6 }, { near: 14, far: 26, h: shore, ok: on, power: 1, seed: 3 })
    grass(l, 5000, { root: '#04080c', tip: '#3a4050', dry: '#5a4a40', tall: 0.28, wide: 0.02, thru: 0.6 }, { near: 39, far: 53, h: shore, ok: (x, z) => x > 6 && on(x, z) && Math.hypot(x - TX + 0.6, z - TZ - 0.8) > 3.6, power: 1, seed: 6 })
    plumes(l, 46, { stalk: '#16202e', head: '#7d8db0', tall: 1.15, slim: 0.075 }, { near: 14, far: 22, h: shore, ok: on, seed: 11, power: 1 })

    mist(l, [{ at: [-20, 2.6, -142], w: 250, h: 10, a: 0.6 }, { at: [90, 3, -135], w: 180, h: 9, a: 0.5 }, { at: [0, 26, -380], w: 800, h: 50, a: 0.5 }, { at: [-6, 0.7, -52], w: 44, h: 1.9, a: 0.35 }], '#34467a')
    flakes(l, 45, { kind: 'ember', a: '#ffb45e', b: '#ff8a3a', box: [8, 4, 6], at: [TX - 1, 2.6, TZ + 2], size: 0.045, fall: -0.1, drift: 0.15, power: 1.6 })
    flakes(l, 60, { kind: 'mote', a: '#9fbcff', box: [28, 8, 24], at: [0, 4, -20], size: 0.022, fall: -0.02, drift: 0.1, power: 0.7 })
  },
}
export default scene
