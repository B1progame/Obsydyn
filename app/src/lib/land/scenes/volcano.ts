// Night: a dark volcano with a glowing crater, thin lava streams and a lit ash plume over a black lake; a cracked ridge in front.
import { BufferAttribute, BufferGeometry, DoubleSide, Matrix4, PlaneGeometry, Vector3 } from 'three'
import { boulder, fbm, field, rand, ridged, rock, smooth, type Build, type Land, type V3 } from '../kit'
import { flakes, mist, place, plumes } from '../plants'
import { range } from './ocean'

const C: V3 = [120, 0, -760]                   // middle of the mountain
const R = 520, HIGH = 232, MOUTH = 34
const TOP = HIGH * Math.pow(1 - MOUTH / R, 1.9) - 5

/** Once a round the mountain throws: E is the seconds since it began, burst() how bright the mouth is. */
const BURST = `float E(){ return mod(uT+17.,34.); }
float burst(){ float e=E(); return smoothstep(0.,.7,e)*(exp(-max(e-4.,0.)*.55))*(.82+.18*sin(e*11.)*sin(e*4.3)); }
`

/** A steep cone with a broken crater and gullies running down it. */
function cone(l: Land): BufferGeometry {
  const NR = l.q ? 190 : 120, NA = l.q ? 440 : 280, P: number[] = [], I: number[] = [], U: number[] = []
  for (let j = 0; j <= NR; j++) for (let i = 0; i <= NA; i++) {
    const a = i / NA * Math.PI * 2, cx = Math.sin(a), cz = Math.cos(a), r = Math.pow(j / NR, 1.25) * R
    const out = Math.max(r, MOUTH), k = Math.max(0, 1 - out / R)
    let h = HIGH * Math.pow(k, 1.9)
    const rough = smooth(MOUTH * 0.5, MOUTH * 2.4, r)
    h += rough * k * (34 * (ridged(cx * 3.4 + r * 0.004, cz * 3.4 + r * 0.004, 5) - 0.5) + 13 * (ridged(cx * 11 + 3, cz * 11 + r * 0.006, 4) - 0.5)) + 5 * fbm(cx * r * 0.02, cz * r * 0.02, 4) * k
    h += 24 * fbm(cx * r * 0.006 + 4, cz * r * 0.006, 4) * smooth(MOUTH * 2, R * 0.5, r)
    // the broken rim and the hollow inside it
    const rim = 9 * fbm(cx * 2.6 + 1, cz * 2.6, 4) + 4 * ridged(cx * 7, cz * 7, 3)
    if (r < MOUTH * 1.5) h += rim * smooth(MOUTH * 1.5, MOUTH, r)
    if (r < MOUTH) h -= (1 - (r / MOUTH) ** 2) * 30
    P.push(C[0] + cx * r, h - 5, C[2] + cz * r); U.push(i / NA, j / NR)
    if (i < NA && j < NR) { const o = j * (NA + 1) + i, n = o + NA + 1; I.push(o, n, o + 1, o + 1, n, n + 1) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

function mountain(l: Land) {
  const m = l.mat({
    side: DoubleSide, uniforms: { uC: { value: new Vector3(...C) } }, decl: 'uniform vec3 uC;\n' + BURST,
    frag: /* glsl */`vec2 q=vW.xz-uC.xz; float r=length(q), a=atan(q.x,q.y);
float g=fb(vec2(a*14.,r*.03)), gg=fb(vW.xz*.09+vW.y*.05);
vec3 nn=bend(n,vW.xz*.06+vW.y*.05,1.8);
vec3 rk=mix(vec3(.008,.007,.01),vec3(.034,.028,.032),smoothstep(.3,.72,g*.6+gg*.4));
c=lit(rk,nn,vW,0.,.5);
// the crater breathes light over its own flanks
float br=.88+.12*sin(uT*.9)*sin(uT*.37+2.);
c+=vec3(.5,.07,.01)*exp(-max(r-${MOUTH.toFixed(1)},0.)/38.)*(.12+.55*gg)*.55*br;\n// the throw lights the upper flanks\nbr+=1.6*burst(); c+=vec3(.55,.12,.015)*exp(-r/120.)*(.15+.9*gg)*burst()*.45;
if(r<${(MOUTH * 1.02).toFixed(1)}){ float hot=smoothstep(.45,.75,fb(vW.xz*.13+vec2(uT*.1,0.))); float deep=smoothstep(${(TOP - 4).toFixed(1)},${(TOP - 28).toFixed(1)},vW.y);
  c+=mix(vec3(.55,.06,.005),vec3(3.6,1.35,.28),hot*deep)*(.25+1.1*deep)*br; }
// thin streams that find their own way down
vec4 S[7]=vec4[](vec4(-.30,470.,1.,0.),vec4(.12,240.,.7,2.),vec4(.52,380.,.85,4.),vec4(-.82,300.,.75,6.),vec4(-1.35,200.,.6,9.),vec4(1.15,280.,.65,12.),vec4(-.05,150.,.5,15.));
float core=0., halo=0.;
for(int i=0;i<7;i++){ vec4 s=S[i]; float wob=(vn(vec2(r*.018,s.w))-.5)*.34+(vn(vec2(r*.07,s.w+5.))-.5)*.09;
  float da=abs(mod(a-s.x-wob+3.14159,6.28318)-3.14159)*r;
  float fork=abs(mod(a-s.x-wob-(vn(vec2(r*.012,s.w+9.))-.45)*.3*smoothstep(${MOUTH.toFixed(1)}*2.,s.y,r)+3.14159,6.28318)-3.14159)*r;
  float on=smoothstep(s.y,s.y*.55,r)*step(${(MOUTH * 0.92).toFixed(1)},r);
  float w=(.6+2.4*vn(vec2(r*.045,s.w+3.)))*s.z*(1.+r*.0022);
  float dm=min(da,mix(da,fork,step(s.y*.3,r)));
  core=max(core,smoothstep(w,w*.2,dm)*on); halo=max(halo,exp(-dm/(w*3.5))*on); }
float flow=vn(vec2(a*90.,r*.11-uT*.7))*.6+vn(vec2(a*220.,r*.3-uT*1.3))*.4;
float cool=smoothstep(60.,430.,r);
vec3 lava=mix(vec3(.75,.07,.004),vec3(3.4,1.15,.18),smoothstep(.35,.75,flow)*(1.-cool*.75));
c=mix(c,lava*(1.+.7*burst()*smoothstep(260.,40.,r)),core*(.7+.3*flow)); c+=vec3(.32,.035,.004)*halo*(1.-core)*.6;`,
  })
  l.add(cone(l), m, undefined, { cast: true })
}

/** Ash and steam: soft round clouds that rise and drift with the wind, lit from below by the fire. */
function smoke(l: Land, at: V3, o: { n: number; rise: number; drift: number; from: number; grow: number; speed: number; glow: number; alpha: number }) {
  const r = rand(o.n + o.rise), list: Matrix4[] = []
  for (let i = 0; i < l.n(o.n); i++) list.push(new Matrix4().makeTranslation(r(), r(), r()))
  const m = l.mat({
    side: DoubleSide, blend: true,
    place: /* glsl */`vec3 s=m[3].xyz; float t=fract(s.x+uT*${o.speed.toFixed(4)}); vH=t; vK=s.y;
float sz=${o.from.toFixed(1)}+pow(t,.75)*${o.grow.toFixed(1)}*(.7+.6*s.y);
vec3 c0=vec3(${at.map(v => v.toFixed(1)).join(',')})+vec3(pow(t,1.7)*${o.drift.toFixed(1)},pow(t,.8)*${o.rise.toFixed(1)},0.)+vec3(s.y-.5,(s.z-.5)*.6,s.z-.5)*sz*.9;
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x+up2*position.y)*sz; vN=vec3(0.,0.,1.);`,
    frag: `vec2 q=vU*2.-1.; vec2 p=q*2.1+vK*19.+vec2(uT*.03,-uT*.06); float d0=length(q); if(d0>1.7) discard; float f=fb(p+vn(p*1.7)*1.3), f2=vn(p*3.1+4.)*.65+vn(p*7.)*.35;
float d=length(q)+(f-.5)*1.25+(f2-.5)*.45; al=smoothstep(.95,.35,d)*smoothstep(0.,.05,vH)*smoothstep(1.,.55,vH)*${o.alpha.toFixed(2)};
float under=smoothstep(.45,-.85,q.y+(f-.5)*1.4);
vec3 ash=mix(vec3(.012,.011,.018),vec3(.075,.07,.1),smoothstep(.35,.75,f2)*smoothstep(-.3,.9,q.y-q.x*.6));
float hot=exp(-vH*${o.glow.toFixed(1)});
c=ash+vec3(1.15,.27,.035)*hot*(.2+1.1*under*(.4+f))+vec3(.11,.022,.008)*under*(1.-vH);`,
  })
  l.many(new PlaneGeometry(2, 2), m, list, { order: 3 })
}

/** Lava bombs: thrown from the mouth, arcing over and rolling down the flanks as they cool.
 *  `mirror` draws their image in the lake, which the kit's own mirror (drawn once) cannot show. */
function bombs(l: Land, mirror: boolean) {
  const r = rand(41), list: Matrix4[] = []
  for (let i = 0; i < l.n(900); i++) list.push(new Matrix4().makeTranslation(r(), r(), r()))
  const m = l.mat({
    side: DoubleSide, blend: true, add: true, noAir: true, decl: BURST + 'varying float vAge;',
    place: /* glsl */`{ vec3 s=m[3].xyz; float k=fract(sd*17.31), k2=fract(sd*53.7);
// a first great throw, then smaller ones after it
float born=s.x<.55?s.x*1.4:s.x<.78?2.2+(s.x-.55)*3.:4.6+(s.x-.78)*5.;
float t=(E()-born)*1.55, a=s.y*6.2832, out_=pow(s.z,.8)*(9.+10.*k);
float vy=(21.+35.*k2*k2+12.*k)*(born<2.?1.:.72);
vec3 mouth=vec3(${C[0].toFixed(1)}+cos(a)*k2*13.,${(TOP - 7).toFixed(1)},${C[2].toFixed(1)}+sin(a)*k*13.);
vec3 v=vec3(cos(a)*out_,vy-9.8*t,sin(a)*out_);
vec3 c0=mouth+vec3(cos(a)*out_*t, vy*t-4.9*t*t, sin(a)*out_*t);
float far=length(c0.xz-vec2(${C[0].toFixed(1)},${C[2].toFixed(1)}));
float land=${HIGH.toFixed(1)}*pow(max(1.-max(far,${MOUTH.toFixed(1)})/${R.toFixed(1)},0.),1.9)+4.;
bool down=c0.y<land&&v.y<0.; if(down){ c0.y=land; v=vec3(cos(a)*3.,-2.,sin(a)*3.); }
float age=t/(9.+5.*k); vAge=age;
vH=step(0.,t)*smoothstep(1.,.55,age)*(down?.6:1.);
vec3 toEye=normalize(cameraPosition-c0), dir=normalize(v), across=normalize(cross(dir,toEye));
float sz=.75+1.7*k*k*k; float len=sz+min(length(v),50.)*.085;
w=c0+across*position.x*sz+dir*position.y*len; vN=toEye;
if(vH<=0.||uT<.01) w=vec3(0.,-60.,0.);
${mirror ? 'else { vec3 e=cameraPosition, b=vec3(w.x,-w.y,w.z); w=e+(b-e)*((e.y-.6)/(e.y-b.y)); w.x+=sin(w.z*.55+uT*1.6)*1.3+sin(w.z*1.9-uT*2.3)*.5; }' : ''} }`,
    frag: `vec2 q=vU*2.-1.; float d=length(q); al=smoothstep(1.,.25,d)*vH*${mirror ? '.3' : '1.'};
c=mix(vec3(4.2,1.9,.45),vec3(1.1,.13,.01),smoothstep(0.,.55,vAge))*(1.-.55*smoothstep(.45,1.,vAge));`,
  })
  l.many(new PlaneGeometry(2, 2), m, list, { order: mirror ? 2 : 6 })
}

/** The dark ash thrown with them: it boils up, leans with the wind and thins away. Lit by sparks of its own lightning. */
function blast(l: Land) {
  const r = rand(83), list: Matrix4[] = []
  for (let i = 0; i < l.n(46); i++) list.push(new Matrix4().makeTranslation(r(), r(), r()))
  const m = l.mat({
    side: DoubleSide, blend: true, decl: BURST,
    place: /* glsl */`{ vec3 s=m[3].xyz; float t=(E()-.3-s.x*4.5)/17.; vH=t; vK=s.y;
float g=clamp(t,0.,1.), sz=14.+pow(g,.55)*46.*(.7+.6*s.y);
vec3 c0=vec3(${C[0].toFixed(1)},${(TOP + 4).toFixed(1)},${C[2].toFixed(1)})+vec3(pow(g,1.8)*190.,pow(g,.6)*(120.+80.*s.z),0.)+vec3(s.y-.5,(s.z-.5)*.4,s.z-.5)*(24.+g*80.);
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x+up2*position.y)*sz; vN=vec3(0.,0.,1.);
if(t<=0.||t>=1.||uT<.01) w=vec3(0.,-600.,0.); }`,
    frag: `vec2 q=vU*2.-1.; float d0=length(q); if(d0>1.) discard; vec2 p=q*2.3+vK*31.+vec2(uT*.04,-uT*.09);
float f=fb(p+vn(p*1.7)*1.4), f2=vn(p*3.3+4.)*.65+vn(p*7.3)*.35;
float d=d0+(f-.5)*1.2+(f2-.5)*.5; al=smoothstep(.85,.35,d)*smoothstep(1.,.8,d0)*smoothstep(0.,.06,vH)*smoothstep(1.,.45,vH)*.85;
float under=smoothstep(.4,-.8,q.y+(f-.5)*1.4);
c=mix(vec3(.01,.009,.015),vec3(.07,.062,.092),smoothstep(.35,.75,f2)*smoothstep(-.3,.9,q.y-q.x*.6));
c+=vec3(1.4,.36,.045)*exp(-vH*7.)*(.25+1.1*under*(.4+f))+vec3(.16,.035,.008)*under*burst();
float tick=floor(uT*11.); float zap=step(.9,h21(vec2(tick,3.)))*step(2.,E())*step(E(),9.)*(1.-fract(uT*11.));
c+=vec3(.55,.5,.95)*zap*smoothstep(.5,.0,length(q-(vec2(h21(vec2(vK,tick)),h21(vec2(tick,vK)))-.5)))*step(.6,h21(vec2(vK*9.,tick)));`,
  })
  l.many(new PlaneGeometry(2, 2), m, list, { order: 4 })
}

const scene: Build = {
  look: {
    sun: [-0.42, 0.3, -0.86], sunCol: '#9fb4ea', sunPow: 1.05, disc: 0.0085, glow: '#6f7fc0', glowPow: 0.35,
    top: '#070a1c', mid: '#171a38', hor: '#3a2a44', sky: '#4a527c', ground: '#32161a', amb: 0.55,
    haze: [0.0006, 0.009, 0, 0.82], stars: 1.6,
    exposure: 1.02, dark: '#10142e', light: '#ffc492', tint: 0.26, sat: 1.04, contrast: 1.4, bloom: 0.7, rays: 0, vignette: 0.44,
  },
  shot: { from: [0, 13, 10], to: [0, 33, -300], fov: 40, sway: [0.8, 0.2, 0.2] },
  make(l) {
    // the fire colours the air above the mouth
    const g = new Vector3(C[0], TOP + 22, C[2]).sub(new Vector3(0, 13, 10)).normalize()
    l.sky(/* glsl */`{ float ee=mod(uT+17.,34.), bu=smoothstep(0.,.7,ee)*exp(-max(ee-4.,0.)*.55)*(.82+.18*sin(ee*11.)*sin(ee*4.3));
  vec3 gd=vec3(${g.x.toFixed(4)},${g.y.toFixed(4)},${g.z.toFixed(4)}); float a=length((d-gd)*vec3(1.,1.25,1.));
  float cl=smoothstep(.45,.8,fb(vec2(atan(d.x,-d.z)*3.+uT*.004,d.y*13.)+fb(d.xy*7.)));
  c=mix(c,vec3(.028,.03,.062),cl*smoothstep(.02,.15,d.y)*.7);
  c+=(vec3(.36,.07,.018)*exp(-a*7.5)+vec3(.09,.018,.012)*exp(-a*2.6))*(.75+.6*cl)+(vec3(.5,.13,.02)*exp(-a*9.)+vec3(.16,.035,.015)*exp(-a*3.2))*bu*(.7+.6*cl);
  float way=exp(-pow((d.y-.34-(d.x)*.55)*7.,2.)); c+=vec3(.012,.014,.03)*way*fb(d.xy*26.)*2.; }`)
    l.sea(0, { deep: '#05080f', wave: 0.22, scale: 0.35, mirror: 1, glint: 0.7 })
    mountain(l)
    smoke(l, [C[0], TOP - 4, C[2]], { n: 100, rise: 205, drift: 310, from: 17, grow: 62, speed: 0.011, glow: 7, alpha: 0.82 })
    blast(l)
    bombs(l, false)
    bombs(l, true)
    // ranges: dark shores near, paler ones behind
    const dark = rock(l, { rock: '#262231', dark: '#08070d', scale: 0.06, bump: 1.8, rim: 0.35 })
    range(l, dark, { x0: -560, x1: -90, z: -520, depth: 110, high: 54, base: 0, seed: 7.2, nx: 260, nz: 60 })
    range(l, dark, { x0: 300, x1: 700, z: -430, depth: 90, high: 46, base: 0, seed: 2.9, nx: 220, nz: 50 })
    range(l, dark, { x0: -1500, x1: -60, z: -1200, depth: 230, high: 140, base: 0, seed: 4.6, nx: 340, nz: 56 })
    range(l, dark, { x0: 260, x1: 1600, z: -1350, depth: 240, high: 150, base: 0, seed: 9.3, nx: 340, nz: 56 })
    range(l, dark, { x0: -2600, x1: 2600, z: -2500, depth: 400, high: 210, base: 0, seed: 1.2, nx: 420, nz: 56 })
    mist(l, [{ at: [-260, 8, -640], w: 700, h: 30, a: 0.5 }, { at: [260, 7, -380], w: 520, h: 22, a: 0.45 }, { at: [0, 20, -1600], w: 3000, h: 100, a: 0.6 }])
    // where the longest stream meets the lake, steam goes up
    const sa = -0.3, sx = C[0] + Math.sin(sa) * 455, sz = C[2] + Math.cos(sa) * 455
    smoke(l, [sx, 2, sz], { n: 26, rise: 46, drift: 52, from: 5, grow: 17, speed: 0.022, glow: 5, alpha: 0.5 })

    // the black ridge we stand on, split with glowing cracks
    const h = (x: number, z: number) => {
      const d = 10 - z
      return 8.1 + 3.2 * Math.exp(-((x + 17) ** 2) / 60) + 2.6 * Math.exp(-((x - 18) ** 2) / 50) + 1.4 * fbm(x * 0.16, z * 0.16, 4) + 1.1 * ridged(x * 0.33, z * 0.33, 4) + 0.18 * fbm(x * 1.7, z * 1.7, 3)
        - 0.085 * d - 0.45 * Math.max(0, d - 24 - 4 * fbm(x * 0.15, 3, 3)) ** 1.7
    }
    const crust = l.mat({
      frag: /* glsl */`vec2 q=vW.xz; vec3 nn=bend(n,q*1.7+vW.y,2.2); float g=fb(q*.8+vW.y*.6);
c=lit(mix(vec3(.005,.004,.006),vec3(.028,.022,.026),g),nn,vW,0.,.6);
vec2 wp=q*.34+vec2(fb(q*.5),fb(q*.5+7.))*1.8; float k=abs(fb(wp)-.5); float line=smoothstep(.015,.002,k);
float patch_=smoothstep(.46,.68,fb(q*.12+3.)); float pulse=.6+.4*sin(uT*.8+fb(q*.3)*14.);
c+=(vec3(2.2,.5,.05)*line+vec3(.16,.022,.002)*smoothstep(.07,0.,k))*patch_*pulse*smoothstep(10.4,7.8,vW.y);`,
    })
    l.add(field(-30, 30, -30, 10, 300, 230, h), crust, undefined, { cast: true })
    const r = rand(6), stones = ([[-12, -9, 1.9], [-15, -6, 2.4], [-9, -11, 0.8], [13.5, -10, 1.6], [16, -7, 2.3], [10, -12.5, 0.6], [-3, -14, 0.45], [4.6, -13, 0.3]]).map(([x, z, s]) => place([x, h(x, z) + s * 0.1, z], r() * 6, s))
    l.many(boulder(9, 0.85, 34), crust, stones, { cast: true })
    plumes(l, 26, { stalk: '#0a0709', head: '#1c1014', tall: 1.1, full: 34, slim: 0.07 }, { near: 14, far: 22, h, seed: 4, power: 1, ok: x => Math.abs(x) > 7 })
    l.shadow([60, 0, -700], 520)

    flakes(l, 260, { kind: 'ember', a: '#ff8a2a', b: '#ff4410', box: [40, 18, 26], at: [2, 13, -16], size: 0.028, fall: -0.45, drift: 0.7, power: 3 })
    flakes(l, 120, { kind: 'ember', a: '#ff9a3a', b: '#ff5212', box: [220, 120, 120], at: [C[0] + 30, TOP + 45, C[2] + 60], size: 0.55, fall: -5, drift: 5, power: 2.4 })
  },
}
export default scene
