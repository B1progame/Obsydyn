// Winter, blue hour: one mighty peak catches the last pink light, dark snowy firs, a small warm cabin.
import { BufferAttribute, BufferGeometry, Matrix4, PlaneGeometry, Vector3 } from 'three'
import { box, boulder, fbm, field, rgb, ridged, smooth, solid, rod, type Build, type Land, type V3 } from '../kit'
import { fir, flakes, mist, needles, place, strew } from '../plants'

const CAB: [number, number] = [15.5, -44]
const h = (x: number, z: number) => {
  const d = -z
  const roll = 1.2 * fbm(x * 0.045, z * 0.045, 4) + 0.12 * fbm(x * 0.4, z * 0.4, 3)
  const bank = 0.011 * Math.max(0, -x - 6) ** 1.7 + 0.004 * Math.max(0, x - 20) ** 1.7
  const flat = smooth(4, 12, Math.hypot(x - CAB[0], z - CAB[1]))
  return (roll + bank - 0.02 * Math.min(d, 60)) * flat + (1 - flat) * -0.55 - 14 * smooth(70, 170, d)
}

/** Snow and bare rock; the pink light only reaches the high faces. */
const alp = (l: Land, from: number, to: number, scale: number) => l.mat({
  decl: 'uniform vec3 uRock,uSnow,uPink; uniform vec3 uG;',
  uniforms: { uRock: { value: rgb('#323d52') }, uSnow: { value: rgb('#c0cede') }, uPink: { value: rgb('#ff8660', 3.0) }, uG: { value: new Vector3(from, to, scale) } },
  frag: `vec2 q=vec2(vW.x+vW.z*.4,vW.y+vW.z*.3)*uG.z; float a=fb(q*.02),b=fb(q*.09+a*3.); vec3 fl=n;
vec3 nn=normalize(n+vec3(fb(vec2(vW.x*.06,vW.y*.012)*uG.z)-.5,(b-.5)*.6,fb(vec2(vW.z*.05,vW.x*.05)*uG.z)-.5)*1.5);
float streak=fb(vec2((vW.x+vW.z*.5)*.11+vW.y*.035,vW.y*.014)*uG.z);
float sn=smoothstep(.42,.72,fl.y+(b-.5)*.7+(streak-.5)*1.3+(a-.5)*.3);
vec3 alb=mix(uRock*(.6+.8*b),uSnow,sn);
float glow=smoothstep(uG.x,uG.y,vW.y+(a-.5)*(uG.y-uG.x)*.9);
float d=smoothstep(-.02,.55,dot(nn,uSun));
c=alb*(mix(uGnd,uAmb,nn.y*.5+.5)+uPink*d*glow);
c+=uPink*.1*glow*sn*pow(1.-abs(dot(n,normalize(cameraPosition-vW))),3.);`,
})

/** A whole mountain range running across the view: many summits on one crest, spurs and gullies down to the foot. */
export function range(l: Land, m: ReturnType<Land['mat']>, o: { x: [number, number]; z: number; deep: number; tall: number; seed: number; y?: number; n?: [number, number]; open?: (x: number) => number }) {
  const [nx, nz] = o.n ?? [420, 90], D = o.deep, k = l.q ? 1 : 0.55, s = o.seed
  const g = field(o.x[0], o.x[1], o.z - D, o.z + D, Math.round(nx * k), Math.round(nz * k), (x, z) => {
    const crest = (0.28 + 0.95 * ridged(x / (D * 1.25) + s, s * 0.37, 4) + 0.12 * fbm(x / (D * 0.3), s, 3)) * (o.open?.(x) ?? 1)
    const line = o.z + D * 0.3 * fbm((x / D) * 0.9 + s, 3.1, 3)
    const spur = ridged(x / (D * 0.5) + s * 3, z / (D * 1.4), 4)
    const d = Math.min(1, (Math.abs(z - line) / D) * (1.45 - 0.85 * spur))
    const body = Math.pow(1 - d, 1.2), gully = ridged(x / (D * 0.17) + s, z / (D * 0.42), 5) - 0.45
    const fine = ridged(x / (D * 0.06) + s, z / (D * 0.11), 3) - 0.45
    return o.tall * (body * crest + (0.2 * gully + 0.055 * fine) * Math.min(1, body * 2.5) * crest) - (d >= 1 ? o.tall * 0.1 : o.tall * 0.02)
  })
  return l.add(g, m, [0, o.y ?? 0, 0])
}

/** The horn: sharp arêtes running down from one summit. */
function horn(l: Land, m: ReturnType<typeof alp>, at: [number, number, number], R: number, H: number, seed: number, n = 190) {
  const g = field(-R, R, -R, R, l.q ? n : n >> 1, l.q ? n : n >> 1, (x, z) => {
    const u = x / R, v = z / R, a = Math.atan2(v, u), wob = fbm(u * 3 + seed, v * 3, 3)
    const ribs = Math.pow(Math.abs(Math.sin(a * 2 + seed + wob * 1.6)), 0.6)
    const d = Math.min(1, Math.hypot(u, v) * (0.82 + 0.36 * ribs + 0.25 * wob))
    const body = Math.pow(1 - d, 1.55), e = ridged(u * 3.1 + seed * 7, v * 3.1 + 2, 6)
    return H * (body * (0.72 + 0.62 * e) + 0.055 * (e - 0.45) * (1 - d) * 3) - (d >= 1 ? H * 0.2 : 0.02 * H)
  })
  return l.add(g, m, at)
}

/** The triangle of wall under a pitched roof: half width `w`, height `hh`, `d` deep. */
function gable(w: number, hh: number, d: number): BufferGeometry {
  const z = d / 2, A = [-w, 0, z], B = [w, 0, z], C = [0, hh, z], D = [-w, 0, -z], E = [w, 0, -z], F = [0, hh, -z]
  const P = [A, B, C, E, D, F, A, C, F, A, F, D, B, E, F, B, F, C].flat()
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array((P.length / 3) * 2), 2))
  g.computeVertexNormals(); return g
}

/** Wind tears a banner of snow off the summit. */
function banner(l: Land) {
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, noAir: true,
    place: `float nr=m[3].x, k=fract(nr+uT*.019); float a=fract(nr*7.31); vec3 c0=vec3(181.+k*(181.+a*70.), 341.+a*10.-k*k*62.+sin(k*9.+uT*.35+a*6.)*9.*k, -872.);
float s=7.+k*(30.+a*18.); w=c0+vec3(position.x*s*1.7,position.y*s*.6-position.x*s*.28,0.); vH=smoothstep(0.,.07,k)*smoothstep(1.,.3,k)*(.55+.45*vn(vec2(uT*.11+nr*9.,3.))); vK=nr*40.; vN=vec3(0.,0.,1.);`,
    frag: `vec2 q=vU*2.-1.; float f=fb(vec2(q.x*2.2-uT*.22,q.y*3.4)+vK), g=fb(vec2(q.x*6.-uT*.5,q.y*9.)+vK*3.); float d=length(q)+(f-.5)*1.3+(g-.5)*.7;
al=smoothstep(1.,.15,d)*smoothstep(1.,.75,length(q))*vH*.62; if(al<.01) discard; c=mix(vec3(.3,.3,.48),vec3(1.05,.52,.45),smoothstep(.3,.72,f*.55+vU.y*.5)); c=air(c,vW);`,
  }), Array.from({ length: 34 }, (_, i) => new Matrix4().makeTranslation((i + 0.5) / 34, 0, 0)), { order: 3 })
}

/** A stag steps out of the trees, grazes, lifts his head to listen, and goes back. */
function stag(l: Land) {
  const Z = -31, X0 = -18, X1 = -3, y = Array.from({ length: 12 }, (_, i) => h(X0 + (X1 - X0) * i / 11, Z))
  l.add(new PlaneGeometry(4.4, 3.6).translate(0, 1.5, 0), l.mat({
    blend: true, noAir: true, uniforms: { uY: { value: y } },
    // round of 48 s: 13 in, 12 standing, 13 back; at second 20 he stands with his head up
    decl: `uniform float uY[12]; float dt(){ return mod(uT+1.,48.); }
float gone(float t){ return smoothstep(0.,1.,clamp(t/13.,0.,1.))*1.-smoothstep(0.,1.,clamp((t-26.)/13.,0.,1.)); }
float smin(float a,float b){ float h=clamp(.5+.5*(b-a)/.05,0.,1.); return mix(b,a,h)-.05*h*(1.-h); }`,
    place: `float t=dt(); float k=gone(t), i=k*11.; int a=int(min(floor(i),10.)); w.x+=${X0.toFixed(1)}+k*${(X1 - X0).toFixed(1)}; w.y+=mix(uY[a],uY[a+1],i-float(a))-.04; w.z+=${Z.toFixed(1)}; if(t>39.5) w.y=-60.;`,
    frag: `float t=dt(); float walk=smoothstep(0.,.6,t)*smoothstep(13.,12.,t)+smoothstep(26.,26.6,t)*smoothstep(39.,38.,t);
vec2 p=(vU-.5)*vec2(4.4,3.6)+vec2(0.,1.5); p.x*=t<25.7?1.:-1.; float s=gone(t)*${(X1 - X0).toFixed(1)}/1.3*6.2832;
float graze=smoothstep(13.2,15.,t)*smoothstep(19.6,18.4,t)+smoothstep(23.,24.,t)*smoothstep(25.6,25.,t);
float d=9.;
#define CAP(A,B,R0,R1) { vec2 pa=p-(A), ba=(B)-(A); float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); d=smin(d,length(pa-ba*h)-mix(R0,R1,h)); }
float bob=walk*.02*sin(s*2.);
CAP(vec2(-.55,1.14+bob),vec2(-.1,1.1+bob),.27,.25); CAP(vec2(-.1,1.1+bob),vec2(.42,1.16+bob),.25,.31);
vec2 hd=mix(vec2(.9,1.86),vec2(1.05,.42),graze)+vec2(walk*.03*sin(s*2.),bob);
CAP(vec2(.44,1.24+bob),hd,.2,.095);
vec2 nose=hd+mix(vec2(.3,-.09),vec2(.1,-.29),graze); CAP(hd,nose,.11,.052);
vec2 ear=hd+vec2(-.1,.08); CAP(ear,ear+vec2(-.14,.11),.045,.008);
CAP(vec2(-.82,1.22+bob),vec2(-.93,1.08+bob),.07,.035);
for(int i=0;i<4;i++){ float fr=i<2?1.:0., ph=s+(i==0?0.:i==1?3.14:i==2?4.71:1.57); vec2 top=vec2(fr>0.?.34:-.56,1.02+bob);
  float side=(i==1||i==3)?1.:0.; vec2 foot=vec2(top.x+walk*.3*sin(ph)+side*(fr>0.?.13:.17)-.04,.03+walk*.16*max(cos(ph),0.));
  vec2 knee=mix(top,foot,.52)+vec2(fr>0.?.03+walk*.05*max(cos(ph),0.):-.14,0.); CAP(top,knee,fr>0.?.09:.13,.042); CAP(knee,foot,.04,.033); }
/* antlers: the beam sweeping up and back, three tines forward */
float an=9.; vec2 r0=hd+vec2(-.04,.09); float tip=graze;
for(int i=0;i<2;i++){ vec2 o=r0+vec2(float(i)*.09,0.); vec2 a1=o+mix(vec2(-.18,.24),vec2(-.3,.06),tip), a2=a1+mix(vec2(-.08,.3),vec2(-.24,.2),tip), a3=a2+mix(vec2(.07,.24),vec2(-.04,.26),tip);
#define TINE(A,B,R) { vec2 pa=p-(A), ba=(B)-(A); float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); an=min(an,length(pa-ba*h)-R*1.3*(1.-.5*h)); }
  TINE(o,a1,.038); TINE(a1,a2,.033); TINE(a2,a3,.028); TINE(o+vec2(0.,.04),o+mix(vec2(.2,.15),vec2(.12,.22),tip),.026); TINE(a1,a1+mix(vec2(.17,.17),vec2(.06,.24),tip),.024); TINE(a2,a2+mix(vec2(.17,.12),vec2(.12,.2),tip),.022); }
float all_=min(d,an); float aa=fwidth(p.x)*.8; float a_=smoothstep(aa,-aa,all_);
float sh=(1.-smoothstep(.3,1.,length((p-vec2(-.1,.02))/vec2(1.05,.09))))*.55;
vec3 coat=vec3(.085,.046,.034)*(.8+.4*vn(p*26.));
coat=mix(coat,vec3(.34,.27,.24),smoothstep(.17,.09,length(p-vec2(-.78,1.16+bob))));
if(an<d) coat=vec3(.3,.22,.17);
vec3 col=coat*(uAmb*1.1+.12)+vec3(.55,.2,.16)*smoothstep(-.07,-.01,all_)*smoothstep(1.,1.6,p.y)*.7;
float fade=smoothstep(0.,1.5,t)*smoothstep(39.,37.5,t);
al=max(a_,sh)*fade; if(al<.01) discard; c=air(mix(vec3(.02,.035,.08),col,a_),vW);`,
  }), [0, 0, 0], { order: 5 })
}

const scene: Build = {
  look: {
    sun: [-0.86, 0.22, 0.12], sunCol: '#ff9a94', sunPow: 1.5, disc: 0, glow: '#c78d92', glowPow: 0.5,
    top: '#0c1b3c', mid: '#2f4a76', hor: '#94a0b8', sky: '#6c8cb2', ground: '#28354a', amb: 0.62,
    haze: [0.00062, 0.006, -10, 0.94], clouds: 0.4, cloudCol: '#c58ca8', cloudDark: '#33446a', cloudScale: 0.9, stars: 0.5,
    exposure: 1.05, dark: '#152c48', light: '#ffd6cc', tint: 0.28, sat: 1.0, contrast: 1.35, bloom: 0.45, rays: 0, vignette: 0.4,
  },
  shot: { from: [0, 3.6, 2], to: [0, 9.6, -100], fov: 40, sway: [0.4, 0.1, 0.2] },
  make(l) {
    // a falling star now and then
    l.sky(`float mt=mod(uT+17.,29.); if(mt<1.3){ vec2 sq=vec2(atan(d.x,-d.z),asin(clamp(d.y,-1.,1.))); vec2 a0=vec2(-.33,.375), a1=vec2(-.07,.265), dir=normalize(a1-a0);
vec2 hd=mix(a0,a1,mt/1.3); float back=dot(hd-sq,dir), off=length(hd-sq-dir*back); float tail=step(0.,back)*smoothstep(.1,0.,back);
c+=vec3(.85,.9,1.)*(smoothstep(.0018,.0003,off)*tail*tail+smoothstep(.005,0.,length(sq-hd))*.8)*sin(mt/1.3*3.1416)*1.1; }`)
    banner(l)
    stag(l)
    horn(l, alp(l, 120, 240, 1), [170, -20, -900], 560, 315, 2.35)
    // three ranges behind and in front of the summit, each paler than the one before
    range(l, alp(l, 180, 300, 1), { x: [-1900, 1900], z: -1850, deep: 420, tall: 360, seed: 2.2, y: -30, n: [360, 60] })
    range(l, alp(l, 120, 250, 1), { x: [-1300, 1300], z: -1020, deep: 300, tall: 235, seed: 7.4, y: -28 })
    const gap = (x: number) => 0.3 + 0.7 * smooth(60, 330, Math.abs(x - 20))
    range(l, alp(l, 90, 190, 2.2), { x: [-700, 700], z: -500, deep: 170, tall: 118, seed: 4.9, y: -20, open: gap })
    mist(l, [{ at: [60, 4, -330], w: 900, h: 55, a: 0.8 }, { at: [-160, -2, -200], w: 420, h: 24, a: 0.6 }, { at: [120, -3, -170], w: 360, h: 20, a: 0.55 }, { at: [0, 30, -640], w: 1500, h: 110, a: 0.55 }])

    // snow ground with warm light spilling from the cabin
    const snow = l.mat({
      uniforms: { uC: { value: new Vector3(CAB[0] - 0.6, 0, CAB[1] + 3) } }, decl: 'uniform vec3 uC;',
      frag: `n=bend(n,vW.xz*.55,.35); n=bend(n,vW.xz*3.,.12); float a=fb(vW.xz*.09);
c=mix(vec3(.29,.39,.54),vec3(.52,.63,.78),a); c=lit(c,n,vW,0.,.25);
float k=exp(-length((vW.xz-uC.xz)*vec2(.34,.22))); c+=vec3(1.3,.52,.14)*k*k*1.5*(.8+.2*fb(vW.xz*2.));
c+=vec3(.7,.8,1.)*step(.985,h21(floor(vW.xz*22.)))*.35*smoothstep(30.,6.,length(cameraPosition-vW));`,
    })
    l.add(field(-90, 90, -190, 8, 190, 200, h, 1.6), snow)

    // forest
    const needle = needles(l, '#1b3044', '#070d18', { snow: '#93a9c2', rim: 0.9 })
    const tree = (x: number, z: number, s: number, turn: number) => place([x, h(x, z) - 0.25, z], turn, [s * 1.05, s, s * 1.05])
    const far = strew(l, l.n(1100), { near: 62, far: 150, h, seed: 3, wide: 1.25, power: 1, ok: (x, z) => fbm(x * 0.04, z * 0.04, 3) + Math.abs(x) * 0.006 > 0.12 })
    l.many(fir(2, 9, 8), needle, far.map(p => tree(p.x, p.z, 3 + p.r() * 4.5, p.r() * 6)))
    const mid = strew(l, l.n(300), { near: 22, far: 66, h, seed: 8, wide: 1.3, power: 1, ok: (x, z) => (x < -11 - fbm(z * 0.1, 3) * 6 || x > 24 || (x > 7 && z < -53)) && Math.hypot(x - CAB[0], z - CAB[1]) > 8 })
    l.many(fir(5, 16, 12), needle, mid.map(p => tree(p.x, p.z, 3.5 + p.r() * 5.5, p.r() * 6)), { cast: true })
    l.many(fir(9, 30, 17), needle, [tree(-12.2, -15, 8.4, 1), tree(-15, -20, 10, 2), tree(-7.6, -18, 4.6, 4), tree(12.6, -17, 3.4, 3), tree(13.8, -15, 6.4, 5), tree(22, -38, 10.5, 2), tree(9.4, -52, 8, 0)], { cast: true })

    // cabin on a stone plinth: floor 0.3 m up, walls 2.7 m, a 2.1 m door under a porch roof, the gable closed to the ridge
    // (the ground is level at -0.55 for 4 m around the middle, so the plinth reaches it everywhere)
    const [cx, cz] = CAB, cy = -0.55, turn = -0.34, wall = '#4c3022', dark = '#2a1b16', wood = '#5c3d2c', white = '#c6d2e6', stoneC = '#4a4c55'
    type P = Parameters<typeof solid>[0][number]
    const b = (w: number, hh: number, d: number, c: string, x: number, y: number, z: number, t?: V3): P => ({ g: box(w, hh, d), c, at: [x, y, z], turn: t })
    const slope = 0.54, ridge = 3.0 + 2.6 * Math.tan(slope), lean = 0.19
    const parts: P[] = [
      b(5.5, 0.55, 4.1, stoneC, 0, 0.025, 0), b(5.2, 2.7, 3.8, wall, 0, 1.65, 0),
      { g: gable(2.6, ridge - 3.0, 3.8), c: wall, at: [0, 3.0, 0] },
      // porch: deck, step, two posts, a beam and a lean-to roof with its snow
      b(5.3, 0.4, 1.7, wood, 0, 0.1, 2.75), b(1.7, 0.26, 0.45, wood, 0, 0.02, 3.8),
      ...[-2.5, -0.95, 0.95, 2.5].map(x => b(0.14, 0.12, 0.14, stoneC, x, 0.05, 3.45)),
      ...[-2.45, 2.45].map(x => b(0.16, 2.25, 0.16, wood, x, 1.42, 3.4)),
      b(5.2, 0.16, 0.16, wood, 0, 2.52, 3.4), b(5.5, 0.1, 1.95, dark, 0, 2.74, 2.76, [lean, 0, 0]), b(5.55, 0.18, 1.9, white, 0, 2.88, 2.72, [lean, 0, 0]),
      // door with frame, boards and handle; firewood beside it
      b(1.18, 2.2, 0.08, dark, 0, 1.4, 1.95), b(0.98, 2.08, 0.06, '#3d2519', 0, 1.34, 2.01),
      ...[-0.33, 0, 0.33].map(x => b(0.02, 2.0, 0.02, dark, x, 1.34, 2.045)), b(0.07, 0.18, 0.06, '#c9a35a', 0.36, 1.3, 2.07),
    ]
    for (let i = 0; i < 7; i++) {
      const y = 0.5 + i * 0.38
      for (const x of [-1.62, 1.62]) parts.push({ g: rod(0.14, 0.14, 2.06, 8), c: wood, at: [x, y, 1.9], turn: [0, 0, Math.PI / 2] })
      if (i > 5) parts.push({ g: rod(0.14, 0.14, 1.2, 8), c: wood, at: [0, y, 1.9], turn: [0, 0, Math.PI / 2] })
      for (const x of [-2.6, 2.6]) parts.push({ g: rod(0.14, 0.14, 4.2, 8), c: wood, at: [x, y + 0.19, 0], turn: [Math.PI / 2, 0, 0] })
    }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4 - i; j++) parts.push({ g: rod(0.11, 0.11, 0.5, 8), c: j % 2 ? '#6a4a34' : '#4e3526', at: [1.45 + j * 0.23 + i * 0.115, 0.41 + i * 0.2, 2.45], turn: [Math.PI / 2, 0, 0] })
    for (const sd of [-1, 1]) {
      const mx = sd * 1.525, my = ridge - 1.525 * Math.tan(slope)
      parts.push(b(3.6, 0.16, 4.7, dark, mx, my + 0.04, 0, [0, 0, -sd * slope]), b(3.58, 0.3, 4.8, white, mx + sd * 0.12, my + 0.24, 0, [0, 0, -sd * slope]))
    }
    parts.push({ g: rod(0.22, 0.22, 4.8, 10), c: white, at: [0, ridge + 0.24, 0], turn: [Math.PI / 2, 0, 0] })
    parts.push(b(0.55, 1.9, 0.55, stoneC, 1.5, 4.15, -0.6), b(0.7, 0.12, 0.7, '#34343c', 1.5, 5.1, -0.6), b(0.62, 0.1, 0.62, white, 1.5, 5.2, -0.6))
    const put = (m: ReturnType<typeof l.add>) => { m.rotation.y = turn; m.updateMatrix() }
    put(l.add(solid(parts), l.mat({ colors: true, frag: 'float a=fb(vec2((vW.x+vW.z)*2.,vW.y*11.)); c=vC*(.7+.55*a); n=bend(n,vec2(vW.x+vW.z,vW.y)*6.,.25); c=lit(c,n,vW,0.,.5); c+=vC*vec3(.55,.22,.08)*smoothstep(3.1,.3,vW.y-(' + cy.toFixed(2) + '))*.3*step(0.,n.z);' }), [cx, cy, cz], { cast: true }))
    const panes: [number, number, number, number, number][] = [[-1.55, 1.75, 0.95, 0.9, 2.05], [1.55, 1.75, 0.95, 0.9, 2.05], [0, 3.55, 0.55, 0.5, 1.91]]
    put(l.add(solid(panes.map(([x, y, w, hh, z]) => b(w, hh, 0.05, '#ffffff', x, y, z))),
      l.mat({ frag: 'vec2 q=vU-.5; float f=fb(vec2(vW.x*4.,vW.y*3.)); c=vec3(2.3,1.05,.32)*(.6+.6*f)*(1.-dot(q,q)*1.3)*(.93+.07*sin(uT*3.+vW.x*5.)*sin(uT*1.7));' }), [cx, cy, cz]))
    put(l.add(solid(panes.flatMap(([x, y, w, hh, z]) => [
      b(0.045, hh, 0.04, '#000000', x, y, z + 0.04), b(w, 0.045, 0.04, '#000000', x, y, z + 0.04),
      b(w + 0.16, 0.08, 0.1, '#000000', x, y + hh / 2 + 0.04, z + 0.02), b(w + 0.24, 0.09, 0.16, '#000000', x, y - hh / 2 - 0.04, z + 0.04),
      b(0.08, hh, 0.09, '#000000', x - w / 2 - 0.04, y, z + 0.02), b(0.08, hh, 0.09, '#000000', x + w / 2 + 0.04, y, z + 0.02),
    ])), l.mat({ frag: 'c=vec3(.06,.033,.024)*(.7+.6*fb(vW.xy*14.)); c=lit(c,n,vW,0.,.4);' }), [cx, cy, cz]))

    // rocks under snow caps
    const stone = l.mat({ frag: 'n=bend(n,vW.xz*5.+vW.y*3.,.7); float s=smoothstep(.35,.75,n.y+(fb(vW.xz*4.)-.5)*.5); c=mix(vec3(.03,.035,.055),vec3(.46,.56,.72),s); c=lit(c,n,vW,0.,.6);' })
    l.many(boulder(3, 0.62), stone, [[-4.8, -11, 0.9], [-6.2, -12.4, 1.3], [-3.6, -13.5, 0.5], [6.4, -12, 0.55], [8.6, -16, 1.0], [2.5, -24, 0.7], [-10, -30, 1.5]].map(([x, z, s], i) => place([x, h(x, z) + s * 0.15, z], i * 1.9, s)), { cast: true })
    // dry stalks poking out of the snow close by
    const stalk = l.mat({ frag: 'c=vec3(.05,.035,.045); c=lit(c,n,vW,0.,.6);', shape: 'p.x+=p.y*p.y*(sd-.5)*.5+sin(uT*1.4+sd*30.)*p.y*p.y*.05;' })
    const tufts = strew(l, l.n(520), { near: 9, far: 17, h, seed: 12, power: 1, ok: (x, z) => fbm(x * 0.6, z * 0.6, 2) > 0.22 && Math.abs(x + 0.5) > 1.5 })
    l.many(rod(0.002, 0.009, 1, 4).translate(0, 0.5, 0), stalk, tufts.map(p => place([p.x, p.y - 0.04, p.z], p.r() * 6, [1, 0.18 + p.r() * 0.45, 1], new Vector3((p.r() - 0.5) * 0.8, 1, (p.r() - 0.5) * 0.8))), { cast: true })

    // chimney smoke, slowly rising and leaning away
    const smoke = l.mat({
      blend: true, noAir: true, uniforms: { uAt: { value: new Vector3(cx + 1.61, cy + 5.25, cz - 0.07) } }, decl: 'uniform vec3 uAt;',
      shape: 'float nr=m[3].x; m[3].xyz=vec3(0.);',
      place: 'float k=fract(nr+uT*.055); vH=k; float s=.45+k*2.4; w=uAt+vec3(k*k*5.+sin(k*7.+uT*.4)*.35+p.x*s,k*5.5+p.y*s,0.);',
      frag: 'vec2 q=vU*2.-1.; float f=fb(q*2.2+vH*9.+uT*.1); al=smoothstep(1.,.1,length(q)+(f-.5)*.9)*smoothstep(0.,.12,vH)*(1.-vH)*.42; c=vec3(.30,.27,.45)+vec3(.5,.2,.07)*(1.-smoothstep(0.,.25,vH))*.35;',
    })
    l.many(new PlaneGeometry(2, 2), smoke, Array.from({ length: 14 }, (_, i) => new Matrix4().makeTranslation(i / 14, 0, 0)), { order: 6 })

    l.shadow([4, 0, -34], 38)
    flakes(l, 1700, { kind: 'snow', a: '#dfe8ff', b: '#aebce8', box: [60, 24, 52], at: [0, 8, -27], size: 0.035, fall: 0.6, drift: 0.25 })
    flakes(l, 110, { kind: 'snow', a: '#e8eeff', box: [9, 5, 6], at: [0, 3.6, -5], size: 0.024, fall: 0.45, drift: 0.2, blur: 0.35 })
    flakes(l, 14, { kind: 'snow', a: '#cdd8ff', box: [2.4, 1.4, 0.6], at: [0, 3.7, 0.4], size: 0.03, fall: 0.12, drift: 0.05, blur: 0.4, lens: true })
  },
}
export default scene
