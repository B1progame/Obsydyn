// Out of a station window: the night side of a world with its city lights and clouds, and the sun just rising over the rim.
import { BackSide, ConeGeometry, Data3DTexture, ExtrudeGeometry, LinearFilter, Path, RedFormat, RepeatWrapping, PlaneGeometry, Shape, SphereGeometry, Vector3 } from 'three'
import { box, paint, rand, rgb, rod, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, place } from '../../app/src/lib/land/plants'

const RAD = Math.PI / 180
const FAR = 1000, TH = 56 * RAD, R = FAR * Math.sin(TH)
const dir = (az: number, el: number) => new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el))
const AXIS = dir(17 * RAD, -59 * RAD), CENTRE = AXIS.clone().multiplyScalar(FAR)
/** The rim of the world in the direction `az`: the height above the view where space begins. */
const rim = (az: number) => { let lo = -59 * RAD, hi = 40 * RAD; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (dir(az, m).angleTo(AXIS) < TH) lo = m; else hi = m } return lo }
const SUN = dir(14 * RAD, rim(14 * RAD) + 0.55 * RAD)

// noise out of a small block of random numbers: quick to draw and quick to build
const NOISE = /* glsl */`
precision highp sampler3D; uniform sampler3D uN;
float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return textureLod(uN,(i+f+.5)/64.,0.).r; }
float f3(vec3 p){ float s=0.,a=.5; for(int i=0;i<5;i++){ s+=a*n3(p); p=p*2.03+1.7; a*=.5; } return s/.97; }
`
function block(l: Land) {
  const d = new Uint8Array(64 ** 3), r = rand(12)
  for (let i = 0; i < d.length; i++) d[i] = r() * 256 | 0
  const t = new Data3DTexture(d, 64, 64, 64)
  t.format = RedFormat; t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = t.wrapR = RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true
  return l.keep(t)
}

function planet(l: Land) {
  const uC = { value: CENTRE }, uR = { value: R }, uN = { value: block(l) }
  const ball = l.mat({
    noAir: true, uniforms: { uC, uR, uN }, decl: `uniform vec3 uC; uniform float uR; ${NOISE}`,
    frag: /* glsl */`vec3 N=normalize(vW-uC), V=normalize(cameraPosition-vW);
float an=uT*.0035, ca=cos(an), sa=sin(an); vec3 p=vec3(ca*N.x-sa*N.z,N.y,sa*N.x+ca*N.z);
float land=f3(p*3.4+vec3(f3(p*7.)*.8)); float dry=f3(p*9.+4.); float shore=smoothstep(.5,.515,land);
vec3 q=p*vec3(5.,9.,5.); q+=vec3(f3(p*6.+2.),f3(p*6.+8.),f3(p*6.+5.))*3.2; float cl=smoothstep(.44,.68,f3(q+uT*.004))*(.3+1.*smoothstep(.3,.7,f3(p*40.+q)));  cl=min(cl,1.);
float d=dot(N,uSun); float day=smoothstep(-.08,.3,d), dusk=smoothstep(-.34,.02,d);
vec3 ground=mix(vec3(.004,.012,.035),mix(vec3(.02,.045,.022),vec3(.11,.075,.04),smoothstep(.45,.65,dry)),shore);
c=ground*(vec3(.022,.035,.085)*9.*(1.-day)+uSunC*max(d+.12,0.)*1.6);
// cities: bright knots, a dust of villages and the roads between them
float urban=smoothstep(.52,.74,f3(p*15.+9.))*shore; float coast=smoothstep(.06,.0,abs(land-.52))*shore; urban=clamp(urban+coast*smoothstep(.42,.6,f3(p*22.)),0.,1.);
float grain=n3(p*760.), fine=n3(p*330.+7.); float lamps=smoothstep(.6,.86,grain)*smoothstep(.3,.7,fine)*urban*3.2+smoothstep(.7,.95,fine)*urban*urban*.5;
float road=smoothstep(.016,.0,abs(n3(p*48.+f3(p*20.)*2.)-.5))*smoothstep(.4,.62,f3(p*15.+9.))*shore*step(.45,grain);
float knot=smoothstep(.7,.86,f3(p*34.+3.))*urban*(.35+.9*smoothstep(.3,.8,n3(p*600.)));
c+=(vec3(1.,.55,.18)*(lamps+road*.55)+vec3(1.,.82,.5)*knot*.9)*(1.-day)*(1.-cl*.85)*1.7;
// storms on the night side: a cloud lights up from inside for a blink, now here, now there
vec3 sc=p*9., id=floor(sc); float k=fract(dot(id,vec3(.1731,.3179,.5113))*13.7); float beat=uT*(.11+.14*k)+k*9., t_=fract(beat);
float on=step(.62,fract(k*31.+floor(beat)*.618)), flash=on*(exp(-t_*38.)+.7*exp(-abs(t_-.085)*75.));
float near_=smoothstep(.44,.0,length(fract(sc)-.5));
// clouds: blue by the night, rose and gold where the sun reaches them
vec3 night=vec3(.03,.048,.11); vec3 rose=vec3(.55,.16,.07), white=vec3(.95,.82,.7);
vec3 cc=mix(night,rose*uSunC*.55,dusk); cc=mix(cc,white*uSunC*.5,day);
c=mix(c,cc,cl*.82);
c+=vec3(.55,.66,1.)*flash*near_*near_*(1.-day)*smoothstep(.05,.6,cl)*(.2+1.5*f3(p*46.))*.8;
float toward=pow(max(dot(-V,uSun),0.),24.); c+=uSunC*vec3(1.,.5,.25)*pow(max(dot(reflect(-V,N),uSun),0.),60.)*(1.-shore)*(1.-cl)*dusk*.6;
float g=pow(1.-max(dot(N,V),0.),3.5); c=mix(c,mix(vec3(.02,.09,.26),vec3(1.,.36,.08)*1.3,toward*dusk),g*(.75+.2*toward));`,
  })
  const s = new SphereGeometry(R, 220, 160); l.add(s, ball, [CENTRE.x, CENTRE.y, CENTRE.z])
  // the thin shell of air, seen edge on
  const veil = l.mat({
    add: true, noAir: true, side: BackSide, uniforms: { uC, uR, uN }, decl: `uniform vec3 uC; uniform float uR; ${NOISE}`,
    frag: /* glsl */`vec3 d=normalize(vW-cameraPosition); vec3 o=uC-cameraPosition; float t=dot(o,d); vec3 nearest=d*t-o; float alt=(length(nearest)-uR)/uR;
vec3 N=normalize(nearest); float s=max(dot(d,uSun),0.); float lit=smoothstep(-.3,.25,dot(N,uSun));
float thin=exp(-max(alt,0.)/.0065), wide=exp(-max(alt,0.)/.022);
vec3 blue=vec3(.09,.34,1.)*(.35+1.3*lit); vec3 warm=mix(vec3(1.,.22,.04),vec3(1.,.75,.4),smoothstep(.0,.012,alt));
float near=pow(s,30.), mid=pow(s,7.);
c=mix(blue,warm*2.4,clamp(near*1.2+mid*.35,0.,1.))*thin*1.1+blue*wide*.22+vec3(1.,.4,.1)*near*exp(-max(alt,0.)/.004)*2.5;
float au=smoothstep(.55,.0,abs(alt-.019)/.02)*smoothstep(.75,.2,N.x+.6)*(1.-lit); float ray=n3(vec3(N.xz*90.,uT*.12))*.7+n3(vec3(N.xz*31.+uT*.03,2.)); c+=vec3(.08,.85,.42)*au*smoothstep(.2,1.5,ray)*.42;
al=step(-.001,alt);`,
  })
  l.add(new SphereGeometry(R * 1.07, 160, 120), veil, [CENTRE.x, CENTRE.y, CENTRE.z], { order: 2 })
}

/** A window opening with rounded corners, `k` metres wider all around. */
function opening(k: number, into: Path | Shape = new Path()) {
  const P: [number, number][] = [[-2.12 - k, -0.72 - k * 0.4], [-1.72 - k * 0.4, -1.04 - k], [1.86 + k * 0.4, -1.04 - k], [2.28 + k, -0.66 - k * 0.4], [2.28 + k, 0.86 + k * 0.4], [1.8 + k * 0.4, 1.23 + k], [-1.66 - k * 0.4, 1.23 + k], [-2.12 - k, 0.88 + k * 0.4]]
  const n = P.length, cut = 0.2
  const at = (i: number, j: number): [number, number] => { const a = P[i % n], b = P[j % n], L = Math.hypot(b[0] - a[0], b[1] - a[1]), t = Math.min(0.45, cut / L); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
  into.moveTo(...at(0, 1))
  for (let i = 1; i <= n; i++) { into.lineTo(...at(i, i - 1 + n)); into.quadraticCurveTo(...P[i % n], ...at(i, i + 1)) }
  return into
}

function cabin(l: Land) {
  const metal = l.mat({
    uniforms: { uA: { value: rgb('#7d8290') }, uF: { value: rgb('#4a86d8') } }, decl: 'uniform vec3 uA,uF;',
    frag: `vec2 p=vW.xy; float a=fb(p*3.), b=fb(p*26.); vec2 g=abs(fract(p*vec2(1.05,1.35)+vec2(.31,.12))-.5); float seam=smoothstep(.492,.5,max(g.x,g.y));
c=uA*(.035+.022*a+.012*b)*(1.-.6*seam);
vec3 S=normalize(uSun*7.-vW); float s=max(dot(n,S),0.); c+=uSunC*uA*pow(s,1.6)*.42*(.7+.6*b);
c+=uF*uA*max(dot(n,normalize(vec3(.3,-1.6,-3.)-vW)),0.)*.2; c+=uA*uA*max(dot(n,normalize(vec3(-3.,2.,1.))),0.)*.05;`,
  })
  const wall = (k: number, outer: number, depth: number, z: number) => {
    const s = new Shape(); if (outer > 5) { s.moveTo(-outer, -outer); s.lineTo(outer, -outer); s.lineTo(outer, outer); s.lineTo(-outer, outer) } else opening(outer, s)
    s.holes.push(opening(k) as Path)
    const g = new ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.04, bevelSegments: 3, curveSegments: 10 })
    g.translate(0, 0, z)
    l.add(g, metal)
  }
  wall(0.14, 8, 0.1, -3.14)     // the hull
  wall(0.045, 0.15, 0.05, -3.02) // the clamping ring
  const P: Part[] = []
  // two struts divide the glass
  for (const [x, turn] of [[-1.42, 0.2], [1.86, -0.13]]) P.push({ g: box(0.085, 2.6, 0.08), c: '#20232c', at: [x, 0.08, -3.1], turn: [0, 0, turn] }, { g: box(0.022, 2.6, 0.03), c: '#4c5260', at: [x, 0.08, -3.05], turn: [0, 0, turn] })
  // bolts around the ring
  const pts = (opening(0.097) as Path).getSpacedPoints(64)
  for (const p of pts) P.push({ g: rod(0.017, 0.019, 0.03, 8), c: '#8a8f9c', at: [p.x, p.y, -2.93], turn: [Math.PI / 2, 0, 0] })
  // a handrail below, its holders, and a small desk of switches at the right
  P.push({ g: rod(0.028, 0.028, 2.2, 12), c: '#b08a48', at: [-0.2, -1.27, -2.82], turn: [0, 0, Math.PI / 2] })
  for (const x of [-1.25, -0.2, 0.85]) P.push({ g: box(0.06, 0.06, 0.2), c: '#3a3d48', at: [x, -1.27, -2.93] })
  P.push({ g: box(0.82, 0.22, 0.09), c: '#2a2e3a', at: [1.82, -1.27, -2.9], turn: [-0.35, 0, 0] })
  l.add(solid(P), paint(l, { wear: 0.35, scale: 30, rim: 0.4, extra: 'c+=vC*uSunC*max(dot(n,normalize(uSun*7.-vW)),0.)*.25;' }))
  const G: Part[] = [], r = rand(3)
  for (let i = 0; i < 14; i++) G.push({ g: box(0.032, 0.02, 0.01), c: ['#40ffd0', '#ffb040', '#3a8cff', '#40ffd0'][i % 4], at: [1.5 + (i % 7) * 0.1, -1.24 - Math.floor(i / 7) * 0.065, -2.82 + Math.floor(i / 7) * 0.02] })
  for (const [x, y] of [[-2.34, -0.2], [-2.34, -0.3], [2.5, 0.5]]) G.push({ g: box(0.028, 0.028, 0.01), c: r() < 0.5 ? '#40ffd0' : '#ffb040', at: [x, y, -2.95] })
  l.add(solid(G), l.mat({ colors: true, frag: 'c=vC*(1.6+.5*sin(uT*1.3+floor(vW.x*31.)*7.));' }))
}

/** One of the station's own solar wings, outside. */
function wing(l: Land) {
  const P: Part[] = [{ g: box(17, 0.22, 0.22), c: '#8a8478', at: [1, 0, 0] }, { g: rod(0.35, 0.35, 1.4, 12), c: '#9a9488', at: [8.8, 0, 0], turn: [0, 0, Math.PI / 2] }]
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const x = -5 + i * 3.6
    P.push({ g: box(3.3, 2.5, 0.05), c: '#141c48', at: [x, s * 1.5, 0] }, { g: box(3.4, 0.07, 0.09), c: '#b08c50', at: [x, s * 2.77, 0] }, { g: box(3.4, 0.07, 0.09), c: '#b08c50', at: [x, s * 0.24, 0] })
    for (let k = 0; k <= 6; k++) P.push({ g: box(0.035, 2.5, 0.07), c: k % 6 ? '#54608c' : '#b08c50', at: [x - 1.65 + k * 0.55, s * 1.5, 0] })
  }
  const m = l.add(solid(P), paint(l, { wear: 0.25, scale: 3, rim: 0.9, extra: 'vec3 V=normalize(cameraPosition-vW); c+=vC*vec3(.05,.09,.2)*(1.+3.*pow(max(dot(reflect(-V,n),normalize(vec3(.2,-1.,-.4))),0.),3.));' }))
  m.position.set(22.5, 11.5, -46); m.rotation.set(0.35, -0.5, 0.3); m.updateMatrix()
}

/** A supply ship drifts past on its way to the docking port, once a minute, its strobe flashing. */
function visitor(l: Land) {
  const white = '#b9b4ac', dark = '#34343c', panel = '#2c3a86', gold = '#8c6c34'
  // lying along x, nose to the right
  const flat: V3 = [0, 0, -Math.PI / 2]
  const P: Part[] = [
    { g: rod(0.95, 0.95, 3, 20), c: white, turn: flat }, { g: rod(1.02, 1.02, 1.5, 20), c: gold, at: [-2.2, 0, 0], turn: flat },
    { g: new ConeGeometry(0.95, 1.1, 20), c: white, at: [2.05, 0, 0], turn: flat }, { g: rod(0.3, 0.3, 0.4, 14), c: dark, at: [2.6, 0, 0], turn: flat },
    { g: rod(0.35, 0.6, 0.5, 14), c: dark, at: [-3.2, 0, 0], turn: flat },
    ...[-1.2, 0.1, 1.2].map(x => ({ g: rod(0.98, 0.98, 0.07, 20), c: dark, at: [x, 0, 0] as V3, turn: flat })),
    { g: box(0.3, 0.3, 0.3), c: '#ff0000', at: [1.6, 0.95, 0] }, { g: box(0.3, 0.3, 0.3), c: '#00ff00', at: [-2.2, -1.05, 0] },
  ]
  for (const s of [-1, 1]) {
    P.push({ g: rod(0.05, 0.05, 1.2, 6), c: dark, at: [-1.6, s * 1.5, 0] })
    for (let i = 0; i < 3; i++) P.push({ g: box(1.5, 1.05, 0.04), c: panel, at: [-1.6, s * (2.6 + i * 1.15), 0] }, { g: box(1.56, 0.05, 0.07), c: gold, at: [-1.6, s * (3.13 + i * 1.15), 0] })
  }
  l.add(solid(P), l.mat({
    colors: true, decl: 'float trip(){ return mod(uT+55.,60.); }',
    place: `float t=trip(), a=.95+.05*sin(t*.11), c_=cos(.38), s_=sin(.38), c2=cos(a), s2=sin(a);
mat3 roll=mat3(1.,0.,0.,0.,c2,s2,0.,-s2,c2), yaw=mat3(c_,0.,-s_,0.,1.,0.,s_,0.,c_), tip=mat3(.995,.1,0.,-.1,.995,0.,0.,0.,1.);
mat3 R=tip*yaw*roll; w=vec3(-36.+1.6*t,-.6+.085*t,-40.)+R*p*.82; vN=R*n; if(t>45.||uT<.01) w.y=-600.;`,
    frag: `vec3 V=normalize(cameraPosition-vW); vec3 S=normalize(uSun+vec3(-.25,.75,.35));
float sun=max(dot(n,S),0.), under=max(dot(n,normalize(vec3(.2,-1.,.1))),0.), rim=pow(1.-max(dot(n,V),0.),2.5);
c=vC*(uSunC*sun*.3+vec3(.09,.13,.3)*under+vec3(.035,.04,.07))+uSunC*rim*(.05+.3*max(dot(n,normalize(uSun+vec3(0.,.4,0.))),0.))*(.3+vC);
float blink=mod(uT,1.6);
if(vC.r>.9&&vC.g<.01) c=vec3(7.,.7,.4)*(step(blink,.09)+.02);
if(vC.g>.9&&vC.r<.01) c=vec3(.5,5.,1.6)*(step(.8,blink)*step(blink,.89)+.04);`,
  }))
}

const scene: Build = {
  look: {
    sun: [SUN.x, SUN.y, SUN.z], sunCol: '#ffd2a0', sunPow: 3.2, disc: 0.017, glow: '#ff9048', glowPow: 0.13,
    top: '#01020a', mid: '#030512', hor: '#070a1c', sky: '#34406c', ground: '#1c2a50', amb: 0.55,
    haze: [0, 0, 0, 0], exposure: 1.1, dark: '#141c40', light: '#ffe4c8', tint: 0.22, sat: 1.1, contrast: 1.2, bloom: 0.7, rays: 0.38, vignette: 0.42,
  },
  shot: { from: [0, 0, 0], to: [0, 0, -10], fov: 50, sway: [0.09, 0.045, 0.03] },
  make(l) {
    l.sky(/* glsl */`for(int k=0;k<2;k++){ vec2 g=vec2(atan(d.x,-d.z),asin(clamp(d.y,-1.,1.)))*(k==0?150.:420.); vec2 i=floor(g); float h=h21(i+float(k)*31.); vec2 o=fract(g)-.5-(vec2(h21(i+3.),h21(i+9.))-.5)*.6;
  c+=smoothstep(k==0?.13:.2,.0,length(o))*step(.9,h)*(k==0?.2+1.2*pow(fract(h*97.),4.):.14)*mix(vec3(.7,.8,1.),vec3(1.,.85,.7),fract(h*53.)); }
float band=exp(-pow((d.y-.25+d.x*.42)*8.,2.)); c+=vec3(.014,.018,.042)*band*(.3+1.4*smoothstep(.35,.75,fb(d.xy*11.)))*(1.-.6*smoothstep(.45,.75,fb(d.xy*26.+5.)));`)
    planet(l)
    wing(l)
    visitor(l)
    cabin(l)
    // the glare of the sun in the glass
    const flare = l.mat({
      add: true, noAir: true, noDepth: true,
      frag: `vec3 d=normalize(vW-cameraPosition); float s=max(dot(d,uSun),0.); vec2 q=vU-.5; float e=smoothstep(.5,.1,length(q));
float a=atan(q.y,q.x); float spikes=pow(abs(cos(a*3.+.5)),90.)*exp(-length(q)*14.);
c=uSunC*(vec3(1.,.6,.3)*pow(s,900.)*.5+vec3(1.,.45,.2)*pow(s,90.)*.07+vec3(.9,.7,.5)*spikes*.35)*e*(.94+.06*sin(uT*.7)); al=1.;`,
    })
    const at: V3 = [SUN.x * 2.6, SUN.y * 2.6, SUN.z * 2.6]
    l.many(new PlaneGeometry(1.7, 1.7), flare, [place(at)], { order: 30 })
    flakes(l, 40, { kind: 'mote', a: '#ffd8a8', box: [2.6, 1.6, 1], at: [0.3, 0, -2.2], size: 0.0035, fall: 0.008, drift: 0.02, power: 0.9 })
  },
}
export default scene
