// A garden pond in late afternoon, seen from a little above: koi under the clear water, lily pads, an old red bridge to a small island.
import { BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, SphereGeometry, Vector2, Vector3, Vector4 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { box, fbm, field, noise, paint, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { bark, crown, flakes, grass, grow, place, spray, wood } from '../../app/src/lib/land/plants'

/** Below 1 is water; the island has its own shore. */
const shore = (x: number, z: number) => Math.hypot(x / 12.5, (z + 3) / 11.5) * (1 + 0.2 * fbm(x * 0.17, z * 0.17, 4))
const isle = (x: number, z: number) => 1 - Math.hypot((x + 0.6) / 2.9, (z + 10.4) / 2.0) * (1 + 0.3 * fbm(x * 0.6, z * 0.6, 3))
const h = (x: number, z: number) => {
  const s = shore(x, z)
  const bed = -1.25 + 1.2 * smooth(0.72, 1, s) + 0.55 * smooth(1, 1.12, s) + 1.3 * smooth(1.15, 2, s) + 0.07 * noise(x * 1.3, z * 1.3)
  const k = isle(x, z)
  return Math.max(bed, k > -0.35 ? -1.25 + 1.75 * smooth(-0.35, 0.45, k) : -9)
}

/** Light bent by the ripples, as it dances on everything under water. */
const WET = `float dp=max(0.,-vW.y); vec2 cq=vW.xz*2.1+vec2(vn(vW.xz*1.3+uT*.21),vn(vW.xz*1.3+9.-uT*.17))*1.6;
float ca=pow(1.-abs(vn(cq+uT*.13)-vn(cq*1.37+5.-uT*.11)),9.); c*=1.+ca*1.1*smoothstep(0.,.15,dp)*(.35+.65*shade(vW));
c=mix(c,vec3(.012,.035,.028),(1.-exp(-dp*.75))*.8);`

/** Where the fish are, so their shadows can move over the bed. */
type Shadows = { where: Vector4[]; head: Vector2[] }
function ground(l: Land, U: Shadows) {
  const m = l.mat({
    uniforms: { uF: { value: U.where }, uFd: { value: U.head } }, decl: 'uniform vec4 uF[14]; uniform vec2 uFd[14];',
    frag: `vec2 p=vW.xz; float a=fb(p*.8), b=vn(p*5.), d=vn(p*23.);
vec2 cl=p*4.3+vec2(vn(p*3.),vn(p*3.+7.))*1.3; cl+=(vec2(vn(p*11.),vn(p*11.+5.))-.5)*.75; vec2 i=floor(cl), f=fract(cl); float md=9., id=0.;
for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=vec2(h21(i+g),h21(i+g+17.)); float q=length(g+o-f); if(q<md){ md=q; id=h21(i+g+41.); } }
vec3 peb=mix(vec3(.045,.042,.032),vec3(.16,.14,.095),id*id)*(1.15-md*.7)*(.6+.8*d); peb=mix(peb,vec3(.075,.07,.045)*(.6+.8*d),.45*fb(p*2.6+4.));
vec3 bed=mix(peb,vec3(.07,.075,.035),smoothstep(.42,.68,a));
vec3 soil=mix(vec3(.022,.034,.01),vec3(.1,.13,.028),smoothstep(.3,.7,a+(b-.5)*.5))*(.55+.6*d+.4*b);
soil=mix(soil,vec3(.11,.085,.055),smoothstep(.6,.75,fb(p*1.7+3.))*.8);
float land=smoothstep(-.06,.1,vW.y+(b-.5)*.1);
vec3 nn=bend(n,p*3.,1.4); c=mix(bed,soil,land); c*=mix(1.,.55,smoothstep(.16,.02,abs(vW.y-.04)));
c=lit(c,nn,vW,0.,.1);
if(vW.y<0.){ float sh=0.; for(int i=0;i<14;i++){ float dh=uF[i].z-vW.y; if(dh<=0.) continue; vec2 v=vW.xz-(uF[i].xy-uSun.xz/uSun.y*dh); vec2 h=uFd[i]; vec2 q=vec2(dot(v,h),dot(v,vec2(-h.y,h.x))); float L=uF[i].w;
  float body=length(vec2((q.x-.04*L)/(.46*L),q.y/(.11*L))), tail=length(vec2((q.x+.55*L)/(.18*L),q.y/(.09*L))); sh=max(sh,1.-smoothstep(.6,1.35+dh*.25,min(body,tail+.25))); }
  c*=1.-.75*sh; ${WET} }`,
  })
  l.add(field(-34, 34, -44, 9, 300, 240, h), m, undefined, { cast: true })
}

function crag(seed: number, n = 30) {
  const g = new SphereGeometry(1, n, (n * 0.7) | 0), p = g.attributes.position, r = rand(seed + 40), v = new Vector3()
  const cuts = [...Array(8)].map(() => ({ n: new Vector3(r() - 0.5, r() * 0.8 - 0.15, r() - 0.5).normalize(), d: 0.66 + r() * 0.3 }))
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const { x, y, z } = v
    v.multiplyScalar(1 + 0.34 * fbm(x * 1.7 + seed * 5, z * 1.7 + y * 2.1, 4))
    for (const c of cuts) { const over = v.dot(c.n) - c.d; if (over > 0) v.addScaledVector(c.n, -over * 0.85) }
    v.multiplyScalar(1 + 0.15 * (ridged(x * 3.1 + y * 1.3 + seed, z * 3.1 - y * 2, 4) - 0.5))
    p.setXYZ(i, v.x, v.y, v.z)
  }
  g.computeVertexNormals(); return g
}

/** Stones along the water, half sunk, in one body. */
function stones(l: Land) {
  const r = rand(19), all: BufferGeometry[] = []
  const put = (x: number, z: number, s: number) => all.push(crag(r() * 9, s > 0.5 ? 34 : 20).scale(s * (0.9 + r() * 0.6), s * (0.45 + r() * 0.45), s).rotateY(r() * 6).translate(x, Math.max(-0.1, h(x, z)) + s * 0.08, z))
  for (let a = 0; a < 6.283; a += 0.075 + r() * 0.05) {
    const c = Math.cos(a), s = Math.sin(a)
    let lo = 0.5, hi = 1.6
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (shore(c * 12.5 * m, -3 + s * 11.5 * m) < 1.02) lo = m; else hi = m }
    if (r() < 0.14) continue
    put(c * 12.5 * lo, -3 + s * 11.5 * lo, 0.18 + r() * r() * r() * 1.1)
  }
  for (let i = 0; i < 26; i++) { const a = r() * 6.283; put(-0.6 + Math.cos(a) * 2.6, -10.4 + Math.sin(a) * 1.75, 0.18 + r() * r() * 0.6) }
  put(-8.3, 2.0, 0.75); put(-8.9, 3.1, 0.42); put(9.4, 1.2, 0.85)
  const m = rock(l, {
    rock: '#827d72', dark: '#33302a', scale: 4, bump: 2, rim: 0.3,
    extra: 'c*=.7+.6*vn(vec2(vW.x+vW.z,vW.y)*13.); float ms=smoothstep(.55,.85,fl.y*.55+fb(vW.xz*2.4+vW.y*2.)*.85-.12); c=mix(c,vec3(.035,.058,.012)*(.5+1.3*vn(vW.xz*29.+vW.y*21.)),ms); c*=mix(.42,1.,smoothstep(.0,.13,vW.y));',
  })
  l.add(mergeGeometries(all)!, m, undefined, { cast: true })
  for (const g of all) g.dispose()
}

/** The bridge: curved beams, cross planks, a railing, and posts down to the bed of the pond. */
function bridge(l: Land) {
  const X0 = 0.9, X1 = 12.4, Z = -9.6, N = 46, p: Part[] = [], RED = '#8e2b1c', DARK = '#3a2a1e'
  const at = (t: number): [number, number] => [X0 + (X1 - X0) * t, 0.55 + 0.25 * t + 1.35 * Math.sin(Math.PI * t)]
  const seg = (t0: number, t1: number, dy: number, z: number, th: number, wide: number, c: string) => {
    const a = at(t0), b = at(t1), dx = b[0] - a[0], h_ = b[1] - a[1]
    p.push({ g: box(Math.hypot(dx, h_) + 0.04, th, wide), c, at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + dy, z], turn: [0, 0, Math.atan2(h_, dx)] })
  }
  for (let i = 0; i < N; i++) {
    seg(i / N, (i + 0.86) / N, 0, Z, 0.1, 1.7, i % 3 ? '#6e503a' : '#7a5c44')
    for (const e of [-1, 1]) { seg(i / N, (i + 1) / N, -0.2, Z + e * 0.72, 0.32, 0.18, RED); seg(i / N, (i + 1) / N, 0.92, Z + e * 0.8, 0.13, 0.15, RED); seg(i / N, (i + 1) / N, 0.5, Z + e * 0.8, 0.07, 0.07, RED) }
  }
  for (let i = 0; i <= 8; i++) for (const e of [-1, 1]) {
    const [x, y] = at(i / 8)
    p.push({ g: box(0.15, 1.12, 0.15), c: RED, at: [x, y + 0.46, Z + e * 0.8] }, { g: rod(0.02, 0.12, 0.17, 8), c: DARK, at: [x, y + 1.1, Z + e * 0.8] })
  }
  for (const t of [0.3, 0.58, 0.8]) {
    const [x, y] = at(t), top = y - 0.3, bot = -1.35
    for (const e of [-1, 1]) p.push({ g: rod(0.13, 0.15, top - bot, 10), c: DARK, at: [x, (top + bot) / 2, Z + e * 0.66] })
    p.push({ g: box(0.18, 0.16, 1.7), c: DARK, at: [x, top, Z] })
  }
  for (const t of [0, 1]) { const [x, y] = at(t); p.push({ g: box(1.0, y + 0.9, 2.1), c: '#77726a', at: [x + (t ? 0.3 : -0.3), (y - 0.9) / 2 - 0.05, Z] }) }
  l.add(solid(p), paint(l, { wear: 0.5, scale: 2.4, rim: 0.4, extra: 'float gr=vn(vec2((vW.x+vW.y)*26.,vW.z*31.+vW.y*40.)); c*=.72+.55*gr; c=mix(c,vec3(.09,.075,.06),smoothstep(.62,.8,fb(vec2(vW.x*2.3+vW.z,vW.y*3.6)))*.75); c*=mix(.5,1.,smoothstep(0.,.4,vW.y));' }), undefined, { cast: true })
}

/** Carp body along +x (snout at .5), height y, width z, one metre to the root of the tail.
 *  u below 1.5 is skin, 2..3 fins, 5 eyes, 6 barbels. */
function koiBody(): BufferGeometry {
  const make = (P: number[], U: number[], I: number[]) => { const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g }
  /** A sheet: `f` gives the point for (u along, v across), both 0..1. */
  const sheet = (nu: number, nv: number, f: (u: number, v: number) => V3, uv: (u: number, v: number) => [number, number]) => {
    const P: number[] = [], U: number[] = [], I: number[] = []
    for (let i = 0; i <= nu; i++) for (let k = 0; k <= nv; k++) {
      P.push(...f(i / nu, k / nv)); U.push(...uv(i / nu, k / nv))
      if (i && k) { const b = i * (nv + 1) + k, a = b - nv - 1; I.push(a - 1, b - 1, a, a, b - 1, b) }
    }
    return make(P, U, I)
  }
  // from the root of the tail to the snout: t, half width, back, belly
  const K: number[][] = [[0, .016, .045, .04], [.1, .022, .044, .04], [.24, .045, .064, .056], [.42, .082, .103, .092], [.6, .105, .122, .112], [.74, .1, .108, .098], [.85, .082, .08, .072], [.93, .062, .052, .05], [.975, .042, .032, .036], [1, .008, .006, .012]]
  const at = (t: number, c: number) => {
    let i = 0
    while (i < K.length - 2 && t > K[i + 1][0]) i++
    const a = K[Math.max(0, i - 1)][c], b = K[i][c], d = K[i + 1][c], e = K[Math.min(K.length - 1, i + 2)][c], v = (t - K[i][0]) / (K[i + 1][0] - K[i][0])
    return 0.5 * (2 * b + (d - a) * v + (2 * a - 5 * b + 4 * d - e) * v * v + (3 * b - a - 3 * d + e) * v * v * v)
  }
  const parts: BufferGeometry[] = []
  parts.push(sheet(48, 28, (t, v) => { const a = v * 6.2832, c = Math.cos(a); return [t - 0.5, c * at(t, c > 0 ? 2 : 3), Math.sin(a) * at(t, 1)] }, (t, v) => [t, v]))
  // the flowing, softly forked tail; it twists a little, so it shows from above
  parts.push(sheet(12, 16, (u, v) => {
    const k = v * 2 - 1
    return [-0.48 - u * (0.19 + 0.11 * Math.pow(Math.abs(k), 1.6)), k * (0.04 + 0.11 * Math.pow(u, 0.8)), k * 0.085 * u + 0.014 * Math.sin(k * 4) * u]
  }, (u, v) => [2 + u, v]))
  // long back fin, folded a little to one side
  parts.push(sheet(4, 20, (u, v) => { const t = 0.3 + 0.36 * v, lift = 0.062 * Math.pow(Math.sin(Math.PI * (0.12 + 0.82 * v)), 0.7); return [t - 0.5 - u * 0.045, at(t, 2) - 0.006 + u * lift, u * u * 0.02] }, (u, v) => [2 + u, v]))
  // paired fins: rounded fans low on the sides
  for (const e of [-1, 1]) for (const [t, len, from, to, drop] of [[0.74, 0.19, 1.75, 2.75, 0.035], [0.46, 0.11, 2.2, 3.0, 0.03]]) {
    const z0 = at(t, 1) * 0.82, y0 = -at(t, 3) * 0.55
    parts.push(sheet(7, 10, (u, v) => { const a = from + (to - from) * v, R = len * u * (0.72 + 0.28 * Math.sin(Math.PI * v)); return [t - 0.5 + Math.cos(a) * R + (v - 0.5) * 0.025 * (1 - u), y0 - drop * u, e * (z0 + Math.sin(a) * R)] }, (u, v) => [2 + u, v]))
  }
  for (const e of [-1, 1]) {
    // eyes, and the two barbels carp have at the mouth
    const eye = new SphereGeometry(0.0115, 10, 8).translate(0.393, 0.02, e * (at(0.895, 1) - 0.005)), U = eye.attributes.uv
    for (let i = 0; i < U.count; i++) U.setXY(i, 5, 0)
    parts.push(eye)
    for (const [t, len, w] of [[0.955, 0.07, 0.006], [0.985, 0.04, 0.0045]]) parts.push(sheet(5, 1, (u, v) => [t - 0.5 + u * len * 0.35 - u * u * len * 0.5, -0.02 - u * u * 0.03, e * (at(t, 1) * 0.9 + u * len) + (v - 0.5) * w * (1 - u * 0.8)], (u, v) => [6 + u * 0.5, v]))
  }
  return mergeGeometries(parts)!
}

const FISH = 14

function koi(l: Land, U: Shadows) {
  const m = l.mat({
    side: DoubleSide, cover: true,
    shape: `vH=floor(fract(length(m[0].xyz)*91.7)*64.);
float turn=length(m[1].xyz)>length(m[0].xyz)*1.01?1.:-1.;
float ph=p.x*5.6+uT*(2.5+fract(vH*.137)*1.3)+vH; float amp=.008+.085*pow(smoothstep(.34,-.72,p.x),1.5);
p.z+=sin(ph)*amp+turn*.26*p.x*p.x; if(uv.x>1.9&&uv.x<3.5) p.z+=sin(ph*1.3-uv.x*3.+uv.y*5.)*.018*(uv.x-2.);`,
    place: 'float dp=max(0.,-w.y); w.x+=sin(w.z*6.+uT*1.9)*.028*dp; w.z+=sin(w.x*7.-uT*1.5)*.028*dp;',
    frag: `float var=fract(vH/64.*7.31+.13), sd=floor(fract(vH/64.*3.7)*30.);
vec3 white=vec3(.52,.48,.38), red=vec3(.55,.07,.006), black=vec3(.014,.012,.012), gold=vec3(.48,.25,.03);
vec3 V=normalize(cameraPosition-vW); float fin=0.; al=1.;
if(vU.x<1.5){
  float a=vU.y*6.2832, back=cos(a); vec2 q=vec2(vU.x*3.6,sin(a)*1.15+back*.25)+sd*3.7;
  float j=(vn(q*9.)-.5)*.09+(vn(q*27.)-.5)*.05;
  float r1=smoothstep(.485,.545,fb(q*1.05)+j);
  c=mix(white,red,r1*smoothstep(-.75,-.2,back));
  if(var>.55) c=mix(c,black,smoothstep(.56,.62,fb(q*1.9+17.)+j)*smoothstep(-.5,.1,back));
  if(var>.86) c=mix(gold*(.55+.8*fb(q*2.)),white*vec3(1.,.82,.45),smoothstep(.5,.7,fb(q*.8+31.)));
  c=mix(c,white*.9,smoothstep(-.1,-.75,back));
  vec2 s=vec2(vU.x*46.,vU.y*34.); s.y+=step(1.,mod(s.x,2.))*.5; vec2 f=fract(s)-.5;
  float sc=1.-smoothstep(.3,.6,max(fwidth(s.x),fwidth(s.y))), body=smoothstep(.8,.72,vU.x);
  c*=1.+body*sc*(smoothstep(.62,.3,length(f-vec2(.18,0.)))*.34-.2);
  c*=.86+.28*vn(q*5.)-.2*smoothstep(.86,1.,back)*(1.-r1*.5);
  c*=1.-.45*smoothstep(.015,0.,abs(vU.x-.755-.03*abs(sin(a))))*smoothstep(.2,-.3,back);
  vec3 lc=lit(c,n,vW,0.,.3)*1.2;
  lc+=uSunC*pow(max(dot(reflect(-uSun,n),V),0.),18.)*(.16+body*sc*.2*h21(floor(s)));
  c=lc;
} else if(vU.x<3.5){
  float u=vU.x-2., ray=vn(vec2(vU.y*46.,u*2.+vH));
  c=mix(mix(white,red,step(.72,fract(vH/64.*5.3))*smoothstep(.7,.1,u)),white,u*.5)*(.62+.6*ray); c=lit(c,n,vW,.7,.2);
  al=mix(.9,.34,u)*(.7+.6*ray); fin=1.;
} else if(vU.x<5.5){ c=vec3(.004); c+=uSunC*pow(max(dot(reflect(-uSun,n),V),0.),30.)*.4; }
else c=lit(mix(white,red,.35)*.8,n,vW,.3,0.);
if(vW.y<0.){ ${WET} }`,
  })
  // where each fish circles: middle x and z, radius, depth, length, start, turning speed
  const F: number[][] = [
    [2.4, 0.6, 1.3, -0.2, 0.92, 2.6, 0.17], [3.3, -0.6, 2.1, -0.34, 0.78, 0.5, 0.11], [1.2, 1.5, 1.8, -0.45, 0.98, 4.4, -0.1], [4.6, 2.0, 1.5, -0.22, 0.68, 1.3, 0.15],
    [-2.6, 0.2, 2.0, -0.4, 0.86, 3.5, -0.12], [-1.4, -2.8, 1.4, -0.28, 0.62, 5.6, 0.19], [5.4, -3.4, 2.2, -0.45, 0.82, 2.2, -0.09], [-4.6, -3.6, 1.6, -0.3, 0.7, 0.1, 0.13],
    [1.5, -5.2, 2.5, -0.5, 0.74, 3.9, 0.08], [6.2, 0.2, 1.2, -0.3, 0.55, 4.9, -0.2], [-0.6, 2.6, 2.6, -0.6, 0.76, 1.9, 0.07], [0.6, -1.4, 1.7, -0.5, 0.8, 0.9, -0.1],
    [-3.6, 1.8, 1.3, -0.55, 0.66, 2.8, 0.14], [3.0, 1.7, 0.9, -0.7, 0.5, 3.3, -0.22],
  ]
  const x: InstancedMesh = l.many(koiBody(), m, F.map(() => new Matrix4()))
  const M = new Matrix4(), Q = new Quaternion(), Y = new Vector3(0, 1, 0), at = new Vector3(), s = new Vector3()
  const swim = (t: number) => {
    F.forEach(([cx, cz, R, y, len, a0, w], i) => {
      const a = a0 + t * w + 0.18 * Math.sin(t * 0.33 + i * 2.1), rr = R * (1 + 0.12 * Math.sin(t * 0.21 + i)), head = a + (Math.sign(w) * Math.PI) / 2
      at.set(cx + Math.cos(a) * rr, y + 0.04 * Math.sin(t * 0.4 + i * 2), cz + Math.sin(a) * rr)
      Q.setFromAxisAngle(Y, -head)
      const L = len * 1.2
      x.setMatrixAt(i, M.compose(at, Q, s.set(L, L * (w > 0 ? 1.03 : 1), L)))
      U.where[i].set(at.x, at.z, at.y, L); U.head[i].set(Math.cos(head), Math.sin(head))
    })
    x.instanceMatrix.needsUpdate = true
  }
  swim(20); l.each(swim)
}

/** Lily pads in loose families, a few flowers standing over them. */
function lilies(l: Land) {
  const pad = new CircleGeometry(1, 28, 0.25, Math.PI * 2 - 0.5).rotateX(-Math.PI / 2), p = pad.attributes.position
  for (let i = 1; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = 1 + 0.07 * noise(x * 4, z * 4); p.setXYZ(i, x * k, 0.05 * noise(x * 3 + 5, z * 3), z * k) }
  pad.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide,
    place: 'w.y+=sin(uT*.9+sd*30.+w.x*2.)*.004;',
    frag: `vec2 q=vU*2.-1.; float r=length(q), a=atan(q.y,q.x); float vein=smoothstep(.86,1.,cos(a*15.+vn(q*3.)*1.5))*smoothstep(.05,.3,r);
c=mix(vec3(.028,.07,.018),vec3(.1,.17,.028),fract(vK*7.)*.8+fb(q*3.+vK*9.)*.5-.2); c+=vein*.028;
c=mix(c,vec3(.19,.14,.03),smoothstep(.55,.72,fb(q*2.6+vK*31.))*.8); c=mix(c,vec3(.16,.05,.03),smoothstep(.82,1.,r)*step(.55,vK)); c*=1.-.6*smoothstep(.6,.74,vn(q*7.+vK*60.));
c=lit(c,n,vW,.2,.5);`,
  })
  const r = rand(44), at: Matrix4[] = [], blooms: V3[] = []
  const HEAP: [number, number, number, number][] = [[-5.6, 2.4, 1.7, 26], [-3.8, 3.9, 1.1, 9], [7.2, 3.4, 1.5, 17], [6.8, -4.8, 1.8, 24], [-6.4, -4.6, 2.0, 26], [-3.4, -7.4, 1.2, 10], [2.6, -7.6, 1.0, 8]]
  for (const [x, z, R, n] of HEAP) {
    const mine: [number, number, number][] = []
    for (let i = 0, tries = 0; i < n && tries < n * 20; tries++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * R * 1.3, px = x + Math.cos(a) * d * 1.25, pz = z + Math.sin(a) * d * 0.85, s = 0.17 + r() * r() * 0.3
      if (shore(px, pz) > 0.93 || mine.some(k => Math.hypot(k[0] - px, k[1] - pz) < (k[2] + s) * 0.86)) continue
      mine.push([px, pz, s]); at.push(place([px, 0.012 + r() * 0.01, pz], r() * 6.3, s)); i++
      if (r() < 0.09) blooms.push([px, 0.05, pz])
    }
  }
  l.many(pad, m, at, { cast: true })
  const petal = new SphereGeometry(1, 8, 6).scale(0.045, 0.018, 0.12).translate(0, 0, 0.1), all: BufferGeometry[] = []
  for (const b of blooms) for (const [n, tilt, s] of [[11, 0.35, 1], [8, 0.75, 0.85], [5, 1.15, 0.65]] as [number, number, number][])
    for (let i = 0; i < n; i++) all.push(petal.clone().scale(s, s, s).rotateX(-tilt).rotateY((i / n) * 6.283 + tilt * 3).translate(b[0], b[1] + 0.05, b[2]))
  if (all.length) l.add(mergeGeometries(all)!, l.mat({ frag: 'float d=length(vW.xz-floor(vW.xz*20.)/20.); c=mix(vec3(.62,.5,.5),vec3(.55,.17,.27),smoothstep(.06,.22,vW.y+(vn(vW.xz*30.)-.5)*.06)); c=lit(c,n,vW,.5,.3);' }), undefined, { cast: true })
  for (const g of all) g.dispose()
}

/** The water itself: the kit's mirror, made clear enough to look into, with rings where fish come up. */
function water(l: Land) {
  const s = l.sea(0, { deep: '#16301f', wave: 0.16, scale: 2.2, size: 60, mirror: 1, glint: 0.04 })
  const m = s.material as ShaderMaterial
  m.transparent = true; m.depthWrite = false
  const rings = [[3.1, 1.9, 0], [-2.2, -1.6, 2.3], [5.6, -2.4, 4.1], [-5, 0.4, 1.2]].map(([x, z, o]) => `{ vec2 v=vW.xz-vec2(${x.toFixed(2)},${z.toFixed(2)}); float d=length(v), age=fract(uT*.16+${(o / 5).toFixed(2)}), R=age*2.3; float w=sin((d-R)*19.)*exp(-pow((d-R)*3.6,2.))*(1.-age); g+=v/max(d,.05)*w*.085; }`).join('\n')
  m.fragmentShader = m.fragmentShader
    .replace('vec3 N=normalize(vec3(g.x,1.,g.y));', `${rings}\nvec3 N=normalize(vec3(g.x,1.,g.y));`)
    .replace('c=air(c,vW);', `{ vec3 murk=uDeep*(uAmb+uSunC*.12); vec3 gli=max(c-mix(murk,mi,clamp(F*1.15,0.,1.)),0.);
float F2=clamp(.02+F*1.5,0.,1.); float a_=F2+(1.-F2)*.2; c=(mi*F2+murk*(a_-F2))/a_+gli/max(a_,.45); al=a_; }\nc=air(c,vW);`)
}

/** Broadleaf crowns: many leaf sprays, each facing out of its own clump. */
function foliage(l: Land, clumps: [number, number, number, number][], a: string, b: string, each: number, leaf: number, seed: number) {
  const r = rand(seed), out: Matrix4[] = [], Z = new Vector3(0, 0, 1), d = new Vector3()
  for (const [x, y, z, t] of clumps) for (let k = l.n(each); k > 0; k--) {
    d.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
    const R = t * (0.5 + r() * 0.65), s = leaf * (0.7 + r() * 0.7)
    const at = new Vector3(x + d.x * R * 1.2, y + d.y * R * 0.85, z + d.z * R)
    d.add(new Vector3((r() - 0.5) * 0.9, 0.35 + (r() - 0.5) * 0.9, (r() - 0.5) * 0.9)).normalize()
    out.push(new Matrix4().compose(at, new Quaternion().setFromUnitVectors(Z, d), new Vector3(s, s, s)))
  }
  const map = l.keep(spray(seed % 2 ? 'maple' : 'leaf', seed))
  const hex = (c: string) => [1, 3, 5].map(i => Math.pow(parseInt(c.slice(i, i + 2), 16) / 255, 2.2).toFixed(4)).join(',')
  l.many(new PlaneGeometry(1, 1), l.mat({
    side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: map } },
    place: 'w.x+=sin(uT*.9+sd*40.)*.025*uWind; vN=normalize(mat3(m)*vec3(0.,0.,1.));',
    frag: `vec4 t=texture2D(uMap,vU); al=clamp((t.a-.45)/(fwidth(t.a)+.001)+.5,0.,1.); if(al<.02) discard; c=mix(vec3(${hex(b)}),vec3(${hex(a)}),clamp(t.r+(vK-.5)*.8+vn(vW.xz*.6+vW.y)-.7,0.,1.)); c=lit(c,normalize(vN),vW,.8,0.);`,
  }), out, { cast: true })
}

function planting(l: Land) {
  const r = rand(61)
  const clumps = (n: number, x0: number, x1: number, z0: number, z1: number, s0: number, s1: number) => [...Array(n)].map((): [number, number, number, number] => {
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), t = s0 + r() * r() * (s1 - s0)
    return [x, Math.max(0, h(x, z)) + t * 0.55, z, t]
  })
  foliage(l, [...clumps(60, -26, 24, -25, -17.5, 0.7, 2.6), ...clumps(8, -20, -11, -15, -3, 0.6, 1.5), ...clumps(7, 13, 20, -15, -3, 0.6, 1.4)], '#5f7a2c', '#122110', 150, 0.6, 20)
  foliage(l, [...clumps(30, -30, 28, -36, -25, 1.8, 3.8)], '#4d6434', '#14231a', 120, 1.1, 22)
  // shrubbery down to the far bank, so the lawn only shows in patches
  foliage(l, [...clumps(46, -23, 22, -19.5, -14.6, 0.3, 1.25), ...clumps(14, -18, -12.6, -14, 3, 0.3, 1.0), ...clumps(12, 13.4, 18, -14, 3, 0.3, 1.0)], '#70832e', '#17240e', 130, 0.34, 24)
  // red maples
  foliage(l, [...clumps(6, 7, 13, -18, -15.5, 0.8, 1.6), [13.2, 3.4, -13, 1.4], [-13, 2.6, -13, 1.1]], '#b03c1e', '#3c0c0a', 230, 0.45, 23)
  // a crooked pine on the island
  const t = grow({ seed: 14, tall: 1.2, thick: 0.17, levels: 4, bends: 0.55, rise: -0.02, wide: 1.5, lean: [-0.25, 1, 0], kids: 4 })
  const at: V3 = [-1.0, h(-1.0, -10.6) - 0.1, -10.6]
  l.add(wood(t, 0.012), bark(l, '#54402f', '#181009', 0.9), at, { cast: true })
  crown(l, t.tips, at, 0, 1, { map: spray('needle', 5), a: '#4c662e', b: '#101e12', each: 2, big: 0.42, spread: 0.3, thru: 0.7 })
  // grass, sedge and iris leaves at the water's edge
  const edge = (lo: number, hi: number) => (x: number, z: number) => { const s = shore(x, z), k = isle(x, z); return ((s > lo && s < hi) || (k > 0.05 && k < 0.9)) && noise(x * 0.7, z * 0.7) > -0.15 }
  grass(l, 16000, { root: '#152008', tip: '#728628', dry: '#97813f', tall: 0.24, wide: 0.012, thru: 0.55 }, { near: 4, far: 36, h, seed: 3, wide: 1.2, ok: (x, z) => shore(x, z) > 1.04 || (isle(x, z) > 0.1 && isle(x, z) < 0.9) })
  grass(l, 2400, { root: '#14260c', tip: '#5d7c2a', tall: 0.85, wide: 0.022, thru: 0.6 }, { near: 5, far: 30, h, seed: 9, wide: 1.2, power: 1, ok: (x, z) => edge(1.0, 1.1)(x, z) && noise(x * 1.1 + 4, z * 1.1) > 0.2 })
}

/** A weathered stone lantern on the island. */
function lantern(l: Land, x: number, z: number) {
  const y0 = h(x, z) - 0.08, p: Part[] = [], S = '#8a877c', D = '#6f6c63'
  const a = (g: Part['g'], c: string, y: number, dx = 0, dz = 0) => p.push({ g, c, at: [x + dx, y0 + y, z + dz] })
  a(rod(0.36, 0.45, 0.2, 6), D, 0.1); a(rod(0.14, 0.18, 0.72, 10), S, 0.55); a(rod(0.38, 0.22, 0.15, 6), S, 0.98)
  for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) a(box(0.08, 0.3, 0.08), S, 1.2, u * 0.15, v * 0.15)
  a(box(0.24, 0.26, 0.24), '#ffd9a0', 1.19); a(rod(0.1, 0.55, 0.28, 6), D, 1.49); a(rod(0.07, 0.1, 0.12, 8), S, 1.68); a(new SphereGeometry(0.1, 10, 8), S, 1.82)
  l.add(solid(p), paint(l, { wear: 0.55, scale: 8, rim: 0.4, extra: 'if(vC.r>.9&&vC.b<.5){ c=vec3(1.1,.62,.24); } else { c*=.65+.7*vn(vec2(vW.x+vW.z,vW.y)*31.); c=mix(c,vec3(.04,.06,.015),smoothstep(.55,.75,fb(vec2(vW.x-vW.z,vW.y*1.4)*5.))*.75); }' }), undefined, { cast: true })
}

const scene: Build = {
  look: {
    sun: [0.66, 0.5, -0.56], sunCol: '#ffd6a0', sunPow: 2.7, disc: 0.02, glow: '#ffd9ae', glowPow: 0.7,
    top: '#5f88b4', mid: '#a9c0cf', hor: '#e9dcc4', sky: '#9fbbd8', ground: '#6f6a48', amb: 0.66,
    haze: [0.004, 0.03, 0, 0.8], clouds: 0.34, cloudCol: '#fff2dc', cloudDark: '#a7b0c2',
    exposure: 1.02, dark: '#1f3438', light: '#ffe4bc', tint: 0.26, sat: 0.96, contrast: 1.2, bloom: 0.25, rays: 0, vignette: 0.44,
  },
  shot: { from: [0, 7, 10.2], to: [0.5, 0, -3.2], fov: 43, sway: [0.2, 0.08, 0] },
  make(l) {
    l.sky()
    const fish: Shadows = { where: Array.from({ length: FISH }, () => new Vector4()), head: Array.from({ length: FISH }, () => new Vector2()) }
    ground(l, fish)
    stones(l)
    koi(l, fish)
    water(l)
    lilies(l)
    bridge(l)
    planting(l)
    lantern(l, 0.55, -10)
    flakes(l, 22, { kind: 'leaf', a: '#a8341a', b: '#b8792a', box: [18, 5, 14], at: [1, 2.6, -3], size: 0.07, fall: 0.28, drift: 0.4 })
    flakes(l, 140, { kind: 'mote', a: '#ffd9a0', box: [20, 4, 18], at: [2, 2, -4], size: 0.012, fall: -0.04, drift: 0.12, power: 1.1 })
    l.shadow([0, 0, -7], 20, 2048)
  },
}
export default scene
