// A supercell over the prairie: a slowly turning storm cloud marched through 3D noise, one curtain of rain, rare lightning, a farm in the wheat.
import { BufferAttribute, BufferGeometry, DataTexture, DoubleSide, HalfFloatType, LinearFilter, Mesh, OrthographicCamera, PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLRenderTarget } from 'three'
import { boulder, box, fbm, field, noise, rand, rgb, rod, smooth, solid, paint, mix, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, grass, place, plumes } from '../../app/src/lib/land/plants'
const FARM: V3 = [17, 0, -66]
const swell = (x: number, z: number) => 1.8 * fbm(x * 0.012 + 3, z * 0.012, 3) + 0.25 * fbm(x * 0.09, z * 0.09, 3) + 2.2 * smooth(-30, 8, z) * smooth(4, -22, x)
const h = (x: number, z: number) => mix(swell(x, z), 0.5, smooth(30, 14, Math.hypot((x - FARM[0] - 2) * 0.8, z - FARM[2])))
/** The dirt track from the foreground to the yard. */
const road = (z: number) => 3 + (FARM[0] - 5) * smooth(2, -58, z) + 3.5 * Math.sin(z * 0.075)

/** The piece of sky the storm is painted on: azimuth and height, in radians. */
const SKY = { az: 1.15, lo: -0.02, hi: 0.66 }

/* The storm itself, in kilometres: a turning tower on a flat dark base, a ragged shelf in front,
   scud below it, the anvil far above and one curtain of rain down to the ground. */
const MARCH = /* glsl */`
precision highp float;
varying vec2 vU; uniform sampler2D uN; uniform float uTime; uniform vec3 uSun;
float n3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); vec2 uv=i.xy+vec2(37.,17.)*i.z+f.xy; vec2 g=textureLod(uN,(uv+.5)/256.,0.).rg; return mix(g.y,g.x,f.z); }
float f4(vec3 p){ return .5*n3(p)+.25*n3(p*2.03+7.)+.125*n3(p*4.1+19.)+.0625*n3(p*8.3+3.)+.031; }
float f2(vec3 p){ return .6*n3(p)+.3*n3(p*2.03+7.)+.05; }
const vec2 CEN=vec2(-1.8,-12.6);
float cloud(vec3 p, bool fine){
  float h=p.y; if(h<.45||h>9.6) return 0.;
  vec2 q=p.xz-CEN; float r=length(q*vec2(.92,1.12));
  float d=0.;
  if(h<8.4&&r<11.){
    float an=uTime*.004+h*.2-r*.07; vec2 t=mat2(cos(an),-sin(an),sin(an),cos(an))*q;
    vec3 s=vec3(t.x*.62,h*1.25,t.y*.62);
    float n=fine?f4(s):f2(s);
    float R=mix(7.2,4.3,smoothstep(1.4,3.8,h))+1.6*smoothstep(4.6,7.4,h);
    float base=1.3+(n3(vec3(t*.8,3.))-.5)*.28;
    d=clamp((R-r)*.55+(n-.52)*4.2,0.,1.)*smoothstep(base-.04,base+.1,h)*(1.-smoothstep(7.2,8.4,h));
    /* the shelf: a low wedge running round the front of the base */
    float front=smoothstep(-.1,.6,q.y/(r+.01));
    float low=mix(.82,1.2,n3(vec3(t*1.3,9.)));
    float wedge=1.-length(vec2((r-7.)*.62,(h-low-.34-(7.-r)*.17)*1.9));
    float n2=f4(vec3(t.x*1.5,h*3.6,t.y*1.5));
    d=max(d,clamp(wedge*1.25+(n2-.53)*3.6,0.,1.)*front*smoothstep(.62,.95,h+(n2-.5)*.6));
    /* scud: torn rags hanging under the base */
    if(h<1.25&&r<8.4) d=max(d,smoothstep(.6,.82,f4(vec3(p.x*2.1+uTime*.01,h*3.2,p.z*2.1)))*front*smoothstep(4.4,6.2,r)*smoothstep(.55,.85,h)*smoothstep(1.25,.95,h)*.7);
  }
  if(h>6.6){
    vec2 e=(p.xz-vec2(3.,-18.))/vec2(23.,14.); float a=1.-length(e);
    if(a>-.5){ float n=f2(vec3(p.x*.12-uTime*.002,h*.6,p.z*.3))+.05*(n3(vec3(p.x*.5,h,p.z*1.6))-.5); d=max(d,clamp(a*1.3+(n-.53)*1.9,0.,1.)*smoothstep(6.6,7.5,h+(n-.5))*(1.-smoothstep(8.3,9.6,h))*.34); }
  }
  if(fine&&d>0.&&d<.85) d=clamp(d-(1.-d)*(f2(p*4.2+vec3(uTime*.012,0.,0.))-.25)*.75,0.,1.);
  return d;
}
float rain(vec3 p){
  if(p.y>1.45) return 0.;
  float x=p.x-p.y*.75; vec2 q=(vec2(x,p.z)-vec2(-1.7,-7.6))/vec2(1.55,1.3);
  float e=smoothstep(1.25,.25,length(q)+(n3(vec3(x*1.1,p.y*.25,p.z*1.1))-.5)*.9);
  if(e<=0.) return 0.;
  return e*(.35+.9*n3(vec3(x*5.5,p.y*.3,p.z*5.5))+.35*n3(vec3(x*17.,p.y*.6,p.z*17.)));
}
void main(){
  float az=mix(-AZ,AZ,vU.x), el=mix(LO,HI,vU.y);
  vec3 d=vec3(sin(az)*cos(el), sin(el), -cos(az)*cos(el));
  float far=min(34., 9.8/max(d.y,.003)), t=clamp(.45/max(d.y,.001),2.6,4.6);
  float j=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  t+=j*max(.04,t*.008);
  vec3 sun=normalize(vec3(.85,.2,-.25)), col=vec3(0.); float T=1.;
  float toward=pow(max(dot(d,uSun),0.),3.);
  for(int i=0;i<200;i++){
    if(t>far||T<.012) break;
    vec3 p=d*t; float dt=max(.055,t*.0125);
    float c=cloud(p,true), rn=rain(p);
    if(c>.003){
      float tau=0., s=.12;
      for(int k=0;k<5;k++){ tau+=cloud(p+sun*s,false)*s; s*=1.85; }
      float h=p.y;
      vec3 amb=mix(vec3(.010,.017,.022),vec3(.085,.115,.14),smoothstep(1.15,3.6,h));
      amb=mix(amb,vec3(.3,.33,.36),smoothstep(4.5,8.,h));
      amb+=vec3(.11,.075,.035)*smoothstep(1.9,.9,h)*smoothstep(-6.,7.,p.x);
      vec3 li=vec3(1.05,.74,.46)*(exp(-tau*2.1)*(.5+1.6*toward)+.16*exp(-tau*.35))*smoothstep(.8,3.,h);
      vec3 lc=amb*(.75+.5*f2(p*1.7))+li;
      lc=mix(vec3(.24,.2,.15),lc,exp(-max(t-5.,0.)*.035));
      float a=1.-exp(-c*3.1*dt);
      col+=T*a*lc; T*=1.-a;
    }
    if(rn>.003){
      vec3 rc=mix(vec3(.05,.072,.088),vec3(.17,.165,.145),toward*.7+.06)*(.85+.3*smoothstep(1.2,.0,p.y));
      float a=1.-exp(-rn*1.05*dt);
      col+=T*a*rc; T*=1.-a;
    }
    t+=dt;
  }
  gl_FragColor=vec4(col, T<.012?0.:T);
}`

/** When the lightning shows: a quick rise and a soft fade, once every seventeen seconds. */
const STRIKE = 'float ph=mod(uT,17.); float flash=smoothstep(8.,8.12,ph)*(1.-smoothstep(8.25,9.3,ph));'
const BOLT = -0.2 // azimuth of the lightning

/** The sky with the storm on it. The storm is marched into a picture a strip at a time and faded over, so a frame costs little. */
function storm(l: Land) {
  const data = new Uint8Array(256 * 256 * 4), r = rand(77), base = new Uint8Array(65536)
  for (let i = 0; i < 65536; i++) base[i] = (r() * 256) | 0
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) data.set([base[y * 256 + x], base[((y - 17) & 255) * 256 + ((x - 37) & 255)], 0, 255], (y * 256 + x) * 4)
  const tex = l.keep(new DataTexture(data, 256, 256)); tex.wrapS = tex.wrapT = RepeatWrapping; tex.magFilter = tex.minFilter = LinearFilter; tex.needsUpdate = true

  const W = [1024, 1600, 2048][l.q], H = [320, 500, 640][l.q], N = 40
  let shots = [0, 1, 2].map(() => l.keep(new WebGLRenderTarget(W, H, { type: HalfFloatType, depthBuffer: false })))
  const march = l.keep(new ShaderMaterial({
    uniforms: { uN: { value: tex }, uTime: { value: 0 }, uSun: l.u.uSun, uTile: { value: new Vector2(0, 1) } },
    vertexShader: 'varying vec2 vU; uniform vec2 uTile; void main(){ vU=vec2(mix(uTile.x,uTile.y,uv.x),uv.y); gl_Position=vec4(vU*2.-1.,0.,1.); }',
    fragmentShader: MARCH.replace(/\bAZ\b/g, SKY.az.toFixed(3)).replace(/\bLO\b/g, SKY.lo.toFixed(3)).replace(/\bHI\b/g, SKY.hi.toFixed(3)), depthTest: false, depthWrite: false,
  }))
  const scene = new Scene(), cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new Mesh(l.keep(new PlaneGeometry(2, 2)), march)
  quad.frustumCulled = false; scene.add(quad)
  const paintStrip = (into: WebGLRenderTarget, i: number) => {
    march.uniforms.uTile.value.set(i / N, (i + 1) / N)
    const clear = l.r.autoClear; l.r.autoClear = false; l.r.setRenderTarget(into); l.r.render(scene, cam); l.r.setRenderTarget(null); l.r.autoClear = clear
  }

  const uA = { value: shots[0].texture }, uB = { value: shots[1].texture }, uMix = { value: 0 }
  const sky = l.mat({
    side: DoubleSide, noAir: true, place: 'w+=cameraPosition;',
    uniforms: { uA, uB, uMix }, decl: 'uniform sampler2D uA,uB; uniform float uMix;',
    frag: `vec3 d=normalize(vW-cameraPosition); c=skyBase(d); float az=atan(d.x,-d.z), el=asin(clamp(d.y,-1.,1.));
float st=fb(vec2(az*3.+uT*.002,el*34.+fb(vec2(az*7.,el*20.))*1.5)); c=mix(c,vec3(.15,.17,.17),smoothstep(.46,.74,st)*smoothstep(.0,.03,el)*smoothstep(.3,.09,el)*.7);
float hi=fb(vec2(az*2.2+el*3.,el*11.)+fb(vec2(az*5.,el*9.))); c=mix(c,vec3(.62,.55,.45),smoothstep(.55,.85,hi)*smoothstep(.12,.3,el)*.5);
vec2 uv=vec2((az+${SKY.az})/${2 * SKY.az}, (el-(${SKY.lo}))/${(SKY.hi - SKY.lo).toFixed(3)});
vec2 px=.8/vec2(textureSize(uA,0)); vec4 k=vec4(0.); for(int i=0;i<4;i++){ vec2 o=uv+px*vec2(float(i%2)*2.-1.,float(i/2)*2.-1.); k+=.25*mix(texture2D(uA,o),texture2D(uB,o),uMix); } float in_=step(abs(uv.x-.5),.5)*step(uv.y,1.); k=mix(vec4(0.,0.,0.,1.),k,in_);
c*=mix(1.,.45,smoothstep(.06,.34,el)*smoothstep(.45,-.55,az)); c=c*k.a+k.rgb*mix(1.,.62,smoothstep(.16,.42,el)*smoothstep(.1,-.7,az));
${STRIKE} float lit_=fb(vec2(az*17.,el*30.)); c+=(c*1.1+vec3(.03,.035,.06))*flash*(1.-k.a*.8)*smoothstep(.34,.0,length(vec2(az-(${BOLT}),(el-.15)*1.7))+(lit_-.5)*.3)*(.4+1.2*lit_);`,
  })
  const g = new SphereGeometry(1, 48, 32); g.scale(6000, 6000, 6000)
  l.add(g, sky, undefined, { order: -10 })

  let strip = -1
  l.each(t => {
    if (strip < 0) { // the first picture at once
      march.uniforms.uTime.value = t
      for (const to of [shots[0], shots[1]]) for (let i = 0; i < N; i++) { paintStrip(to, i); l.r.getContext().flush() }
      strip = 0; return
    }
    if (strip === 0) march.uniforms.uTime.value = t
    paintStrip(shots[2], strip++)
    uMix.value = strip / N
    if (strip >= N) { strip = 0; shots = [shots[1], shots[2], shots[0]]; uA.value = shots[0].texture; uB.value = shots[1].texture; uMix.value = 0 }
  })
}

/** A thin forked bolt inside the rain. */
function lightning(l: Land) {
  const P: number[] = [], U: number[] = [], r = rand(23)
  const seg = (a: Vector3, b: Vector3, w: number) => { const s = new Vector3(b.y - a.y, a.x - b.x, 0).normalize().multiplyScalar(w); const q = [a.clone().sub(s), a.clone().add(s), b.clone().sub(s), b.clone().add(s)]; for (const [i, u] of [[0, 0], [1, 1], [2, 0], [1, 1], [3, 1], [2, 0]] as const) { P.push(q[i].x, q[i].y, q[i].z); U.push(u, 0) } }
  const bolt = (from: Vector3, n: number, step: number, w: number, lean: number) => { let p = from; for (let i = 0; i < n && p.y > 1; i++) { const q = p.clone().add(new Vector3((r() - 0.5) * step * 1.7 + lean, -step * (0.4 + r() * 0.7), 0)); seg(p, q, w * (1 - i / n * 0.6)); if (w > 0.25 && r() < 0.2) bolt(q, 3 + (r() * 7 | 0), step * 0.65, w * 0.45, (r() - 0.5) * 8); p = q } }
  bolt(new Vector3(Math.sin(BOLT) * 820, 128, -Math.cos(BOLT) * 820), 40, 5.5, 0.55, 0.5)
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals()
  l.add(g, l.mat({ blend: true, add: true, noAir: true, side: DoubleSide, frag: `${STRIKE} float e=1.-abs(vU.x*2.-1.); al=flash*e*.85*smoothstep(130.,95.,vW.y); if(al<.01) discard; c=vec3(1.7,1.85,2.6);` }), undefined, { order: 5 })
}

/** Soft shadows of clouds drifting over the fields. */
const SHADE = 'c*=mix(.42,1.08,smoothstep(.38,.64,fb(vW.xz*.016+vec2(-uT*.012,3.))))*mix(1.,.6,smoothstep(-90.,-420.,vW.z));'

/** Weathered boards. */
const boards = (l: Land) => l.mat({
  colors: true, side: DoubleSide,
  frag: `float u=(vW.x+vW.z)*3.8, a=fb(vec2(floor(u)*3.7,vW.y*.8)), g=fb(vec2(u*5.,vW.y*1.3)); float gap=smoothstep(.09,.0,min(fract(u),1.-fract(u)))*step(abs(n.y),.5);
float peel=smoothstep(.56,.72,fb(vec2(u*.9,vW.y*.55))+.18*vn(vec2(u*7.,vW.y*9.))), rain_=fb(vec2(u*2.2,vW.y*.22));
c=vC*(.62+.45*a+.25*g); c=mix(c,vec3(.1,.075,.052)*(.6+.8*g),peel*.7); c*=1.-.4*smoothstep(.5,.75,rain_); c*=mix(.55,1.,smoothstep(.5,1.7,vW.y)); c*=1.-.55*gap;
if(abs(n.y)>.5) c=vC*(.6+.6*a)*(.75+.5*vn(vec2(vW.x*1.7,vW.z*9.)))*(1.-.3*smoothstep(.12,.0,fract(vW.y*3.4)));
if(vC.r>.95) c=vC*(.55+.2*vn(vW.xy*4.)); else c=lit(c,n,vW,0.,.35);`,
})

/** A pitched roof with its two gable walls; the ridge runs along x. */
function gabled(p: Part[], at: V3, turn: number, w: number, d: number, wall: number, rise: number, colour: string, roof: string) {
  const c = Math.cos(turn), s = Math.sin(turn), w_ = (u: number, y: number, v: number): V3 => [at[0] + c * u + s * v, at[1] + y, at[2] - s * u + c * v]
  p.push({ g: box(w, wall + 0.6, d), c: colour, at: w_(0, wall / 2 - 0.3, 0), turn: [0, turn, 0] })
  for (const e of [-1, 1]) {
    const x = e * (w / 2 - 0.01), P = [[0, 0, -d / 2], [0, 0, d / 2], [0, rise, 0]].flatMap(q => q)
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(6), 2)); g.computeVertexNormals()
    p.push({ g, c: colour, at: w_(x, wall, 0), turn: [0, turn, 0] })
  }
  const slope = Math.atan2(rise, d / 2), len = Math.hypot(rise, d / 2) + 0.45
  for (const e of [-1, 1]) p.push({ g: box(w + 0.7, 0.16, len), c: roof, at: w_(0, wall + rise / 2 + 0.02 - 0.08, e * (d / 4 + 0.14)), turn: [e * slope, turn, 0] })
  p.push({ g: box(w + 0.75, 0.14, 0.34), c: '#2a2320', at: w_(0, wall + rise + 0.05, 0), turn: [0, turn, 0] })
  return w_
}

function farm(l: Land) {
  const [fx, , fz] = FARM, y = 0.5, p: Part[] = [], T = 0.42
  // the house: two floors, a porch on posts, lit windows
  const W = gabled(p, [fx, y, fz], T, 9, 6.4, 5.2, 2.5, '#a9a195', '#4b423e')
  const win = (f: typeof W, u: number, v: number, yy: number, turn: number, lit: boolean) => p.push({ g: box(1.2, 1.45, 0.1), c: '#3a2c26', at: f(u, yy, v), turn: [0, turn, 0] }, { g: box(0.95, 1.2, 0.14), c: lit ? '#f7b468' : '#1c2428', at: f(u, yy, v), turn: [0, turn, 0] }, { g: box(0.07, 1.2, 0.17), c: '#3a2c26', at: f(u, yy, v), turn: [0, turn, 0] })
  for (const u of [-2.9, 0, 2.9]) win(W, u, 3.22, 3.9, T, u < 0)
  for (const u of [-2.9, 2.9]) win(W, u, 3.22, 1.5, T, true)
  p.push({ g: box(1.15, 2.2, 0.1), c: '#5a2e24', at: W(0, 1.3, 3.22), turn: [0, T, 0] })
  p.push({ g: box(9.4, 0.25, 2.4), c: '#6a5848', at: W(0, 0.12, 4.3), turn: [0, T, 0] }, { g: box(9.8, 0.14, 2.8), c: '#4a3a38', at: W(0, 2.85, 4.45), turn: [0.2, T, 0] })
  for (const u of [-4.5, -1.5, 1.5, 4.5]) p.push({ g: box(0.16, 2.6, 0.16), c: '#a99f90', at: W(u, 1.35, 5.3), turn: [0, T, 0] })
  p.push({ g: box(0.8, 3, 0.8), c: '#7a4636', at: W(-2.8, 7.3, -0.6), turn: [0, T, 0] })
  // the barn
  const B = gabled(p, [fx + 15, y, fz - 6], -0.62, 10, 9, 4.6, 3.6, '#6e3a2e', '#6a6664')
  p.push({ g: box(3.4, 3.4, 0.12), c: '#4a1f18', at: B(0, 1.7, 4.52), turn: [0, -0.62, 0] }, { g: box(1.4, 1.3, 0.12), c: '#2a1814', at: B(0, 5.6, 4.0), turn: [0, -0.62, 0] })
  for (const e of [-1, 1]) p.push({ g: box(0.14, 4.6, 0.14), c: '#9d9384', at: B(0, 1.7, 4.6), turn: [0, -0.62, e * 0.78] }, { g: box(0.16, 3.4, 0.14), c: '#9d9384', at: B(e * 1.7, 1.7, 4.6), turn: [0, -0.62, 0] })
  // a water trough under the pump, hay bales, and the yard fence
  p.push({ g: box(2.6, 0.6, 1), c: '#54493f', at: [fx - 9.3, y + 0.3, fz + 4.6] })
  for (const [u, v] of [[8, 4], [9.3, 3.6], [8.7, 4]] as const) p.push({ g: rod(0.7, 0.7, 1.2, 16), c: '#8f7c4c', at: [fx + u, y + (u === 8.7 ? 1.85 : 0.68), fz + v], turn: [Math.PI / 2, 0.2, 0] })
  l.add(solid(p), boards(l), undefined, { cast: true })
}

/** Fence posts and two wires or rails along the track. */
function fence(l: Land) {
  const p: Part[] = []
  const line = (pts: [number, number][]) => { for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 2.6); for (let k = 0; k < n; k++) { const x = mix(ax, bx, k / n), z = mix(az, bz, k / n), x2 = mix(ax, bx, (k + 1) / n), z2 = mix(az, bz, (k + 1) / n), ya = h(x, z), yb = h(x2, z2), len = Math.hypot(x2 - x, z2 - z)
    p.push({ g: rod(0.07, 0.09, 1.55, 7), c: '#4a4036', at: [x, ya + 0.62, z], turn: [noise(x, z) * 0.1, 0, noise(z, x) * 0.1] })
    for (const up of [0.7, 1.18]) p.push({ g: box(Math.hypot(len, yb - ya), 0.08, 0.05), c: '#564a3e', at: [(x + x2) / 2, (ya + yb) / 2 + up, (z + z2) / 2], turn: [0, -Math.atan2(z2 - z, x2 - x), Math.atan2(yb - ya, len)] }) } } }
  line([-4, -12, -20, -28, -36, -44, -52].map(z => [road(z) - 2.6, z] as [number, number]))
  line([-4, -12, -20, -28, -36, -44].map(z => [road(z) + 2.6, z] as [number, number]))
  l.add(solid(p), boards(l), undefined, { cast: true })
}

/** The wind pump: a braced steel tower, a many-bladed wheel and its tail. */
function pump(l: Land) {
  const x = FARM[0] - 9, z = FARM[2] + 4, y = 0.5, H = 12, p: Part[] = [], C = '#2e3236'
  for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const lean = 1.4 / H
    p.push({ g: rod(0.07, 0.09, H + 0.4), c: C, at: [x + a * 1, y + H / 2 - 0.2, z + b * 1], turn: [-b * lean * 0.85, 0, a * lean * 0.85] })
  }
  for (let k = 0; k < 4; k++) { const y0 = k * 2.8 + 0.4, s = 2 * (1.55 - y0 / H * 1.2) * 0.98, rise = 2.6
    for (const e of [-1, 1]) for (const d of [-1, 1]) {
      p.push({ g: box(Math.hypot(s, rise), 0.06, 0.06), c: C, at: [x, y + y0 + rise / 2, z + e * s / 2], turn: [0, 0, d * Math.atan2(rise, s)] }, { g: box(0.06, 0.06, Math.hypot(s, rise)), c: C, at: [x + e * s / 2, y + y0 + rise / 2, z], turn: [d * Math.atan2(rise, s), 0, 0] })
    }
  }
  p.push({ g: box(1.3, 0.14, 1.3), c: C, at: [x, y + H, z] }, { g: rod(0.09, 0.09, 1.2), c: C, at: [x, y + H + 0.6, z] }, { g: rod(0.04, 0.04, H), c: C, at: [x, y + H / 2, z] })
  // the tail points down the wind
  const face = -0.5, ax = Math.sin(face), az = Math.cos(face), top = y + H + 1.25
  p.push({ g: box(0.08, 0.08, 3), c: C, at: [x - ax * 1.4, top, z - az * 1.4], turn: [0, face, 0] }, { g: box(0.05, 1.2, 1.3), c: '#8c6a58', at: [x - ax * 3.1, top, z - az * 3.1], turn: [0, face, 0] })
  const metal = paint(l, { wear: 0.55, scale: 3, rim: 0.7 })
  l.add(solid(p), metal, undefined, { cast: true })
  const w: Part[] = [{ g: rod(0.24, 0.24, 0.4), c: C, turn: [Math.PI / 2, 0, 0] }]
  for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2; w.push({ g: box(0.34, 1.35, 0.04), c: '#a8aaa6', at: [-Math.sin(a) * 1.55, Math.cos(a) * 1.55, 0], turn: [0, 0, a], size: [1, 1, 1] }, { g: box(0.82, 0.05, 0.05), c: C, at: [-Math.sin(a + 0.17) * 2.2, Math.cos(a + 0.17) * 2.2, 0], turn: [0, 0, a + 0.17] }, { g: box(0.045, 1.2, 0.045), c: C, at: [-Math.sin(a) * 0.55, Math.cos(a) * 0.55, 0], turn: [0, 0, a] }) }
  const wheel = l.add(solid(w), metal, [x + ax * 0.55, top, z + az * 0.55])
  l.each(t => { wheel.rotation.set(0, face, -t * 1.1 - Math.sin(t * 0.4) * 0.6); wheel.updateMatrix() })
}

const scene: Build = {
  look: {
    sun: [0.8, 0.13, -0.58], sunCol: '#f4cf9c', sunPow: 2.7, disc: 0, glow: '#f0c48a', glowPow: 0.6,
    top: '#3a4f5e', mid: '#7b8e90', hor: '#dcc193', sky: '#76898f', ground: '#4a4232', amb: 1.0,
    haze: [0.00085, 0.012, 0, 0.85],
    exposure: 1.0, dark: '#1c3038', light: '#f6dcb4', tint: 0.22, sat: 0.92, contrast: 1.34, bloom: 0.22, rays: 0.08, vignette: 0.4,
  },
  shot: { from: [0, 5.6, 5], to: [2.5, 14, -100], fov: 47, sway: [0.35, 0.08, 0.15] },
  make(l) {
    storm(l)
    lightning(l)
    const soil = l.mat({
      decl: 'uniform vec3 uA,uB,uC;', uniforms: { uA: { value: rgb('#6e6038') }, uB: { value: rgb('#a89360') }, uC: { value: rgb('#4e5334') } },
      frag: `vec2 p=vW.xz; float a=fb(p*.018), b=fb(p*.11+a*3.), g=vn(p*vec2(3.,9.));
c=mix(uA,uB,smoothstep(.35,.66,b)); c=mix(c,uC,smoothstep(.46,.62,fb(p*.0075+31.))); c*=.7+.45*g*smoothstep(160.,20.,length(vW-cameraPosition))+.15*b;
float rows=vn(vec2(p.x*.02,p.y*.11)); c*=.8+.4*smoothstep(.3,.7,rows);
float rx=p.x-(3.+12.*smoothstep(2.,-58.,p.y)+3.5*sin(p.y*.075)); float rd=smoothstep(2.1,1.5,abs(rx)+(vn(p*1.3)-.5)*.7)*step(-58.,p.y);
float rut=smoothstep(.45,.1,abs(abs(rx)-.8)); c=mix(c,vec3(.14,.1,.07)*(.8+.4*vn(p*5.))*(1.-.35*rut),rd);
c=lit(c,mix(n,vec3(0.,1.,0.),.3),vW,.25,0.); ${SHADE}`,
    })
    l.add(field(-1100, 1100, -1900, 18, 340, 300, h, 2.4), soil)
    farm(l)
    fence(l)
    pump(l)

    // shelter belts: rows of cottonwoods along the far fields
    const r = rand(41), trees = []
    for (const [x, z, n, len] of [[-330, -520, 46, 190], [-120, -900, 60, 300], [240, -640, 34, 120], [430, -1100, 60, 380], [-700, -1300, 60, 420], [66, -240, 9, 26]]) for (let i = 0; i < n; i++) {
      const px = x + (i / n) * len + (r() - 0.5) * 8, pz = z + (r() - 0.5) * 10, s = 2.6 + r() * 3.4
      trees.push(place([px, h(px, pz) + s * 0.75, pz], r() * 6, [s * 0.95, s * (0.9 + r() * 0.5), s * 0.95]))
    }
    l.many(boulder(12, 1, 16), l.mat({ frag: 'float a=fb(vec2(vW.x+vW.z,vW.y)*.9); c=mix(vec3(.012,.022,.014),vec3(.06,.075,.035),a); n=bend(n,vec2(vW.x+vW.z,vW.y)*.8,3.); c=lit(c,n,vW,.3,.1); c=mix(c,air(c,vW),.55);', noAir: true }), trees)

    // wheat: dense stalks near, thinner far; the yard and the track stay bare
    const open = (x: number, z: number) => Math.abs(x - road(z)) > 2.3 && Math.hypot((x - FARM[0] - 3) * 0.7, z - FARM[2] - 3) > 14
    const shaded = (m: Mesh) => { const k = m.material as ShaderMaterial; k.fragmentShader = k.fragmentShader.replace('\nc=air(c,vW);', `\n${SHADE}\nc=air(c,vW);`) }
    shaded(plumes(l, 7600, { stalk: '#776b40', head: '#bba56e', tall: 0.92, full: 22, slim: 0.045 }, { near: 4, far: 66, h, ok: open, seed: 5, power: 1.25 }))
    shaded(grass(l, 32000, { root: '#24240f', tip: '#8f8a4e', dry: '#a08c5a', tall: 0.55, wide: 0.014, thru: 0.55 }, { near: 3, far: 90, h, ok: open, seed: 2, power: 1.3 }))
    l.shadow([10, 0, -58], 42)
    flakes(l, 60, { kind: 'leaf', a: '#a89460', b: '#6e6440', box: [26, 6, 18], at: [0, 6, -14], size: 0.028, fall: 0.18, drift: 2.2 })
  },
}
export default scene
