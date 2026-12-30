// A desert on a world with two suns: wind-carved sandstone arches and a small farm that combs water out of the air.
import { BufferAttribute, BufferGeometry, ConeGeometry, DoubleSide, LatheGeometry, Matrix4, PlaneGeometry, SphereGeometry, TorusGeometry, Vector2, Vector3 } from 'three'
import { boulder, box, fbm, field, paint, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, grass, mist, place } from '../../app/src/lib/land/plants'

const S2 = new Vector3(0.55, 0.252, -1).normalize()
const FX = 3, FZ = -33
// long dunes with sharp crests; flat where the farm and the arch feet stand
const h = (x: number, z: number) => {
  const flat = smooth(0.8, 1.7, Math.hypot((x - FX - 1) / 14, (z - FZ) / 10))
  const wob = fbm(x * 0.03, z * 0.03, 3) * 9
  const crest = 1 - Math.abs(Math.sin((x * 0.55 + z * 0.83) * 0.085 + wob * 0.45))
  const d = 2.1 * crest * crest * (0.45 + fbm(x * 0.02 + 5, z * 0.02, 3)) + 0.9 * fbm(x * 0.045, z * 0.045, 4) + 0.05 * fbm(x * 0.7, z * 0.7, 2)
  return (d - 0.5) * (0.06 + 0.94 * flat) + 1.5 * Math.exp(-(((x + 12) / 8) ** 2 + ((z + 13) / 7) ** 2))
}

/** A sandstone arch or fin: a thick irregular band swept along `path`, cut into ledges by the wind. */
function arch(path: (t: number) => V3, thick: (t: number) => number, seed: number, N: number, M: number): BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = []
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = new Vector3(...path(t)), tan = new Vector3(...path(Math.min(1, t + 0.01))).sub(new Vector3(...path(Math.max(0, t - 0.01)))).normalize()
    const side = new Vector3(0, 0, 1), up = new Vector3().crossVectors(side, tan).normalize()
    for (let j = 0; j <= M; j++) {
      const q = j / M * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), sq = 1 / Math.pow(c * c * c * c + s * s * s * s, 0.22)
      const dir = up.clone().multiplyScalar(c).addScaledVector(side, s), p = a.clone().addScaledVector(dir, thick(t) * sq)
      const ledge = fbm(p.y * 0.95 + seed, seed * 2 + p.x * 0.03, 3) * 0.55 + (ridged(p.y * 0.42 + seed, 1.7, 3) - 0.45) * 0.45
      const lump = fbm(p.x * 0.22 + seed + p.z * 0.15, p.y * 0.3, 4) * 0.75 + (ridged(p.x * 0.6 + p.z * 0.4, p.y * 0.25 + seed, 4) - 0.45) * 0.4 + fbm(p.x * 1.3 + p.z, p.y * 1.5, 3) * 0.16
      const flute = (ridged(p.x * 0.85 + p.z * 0.55 + seed, p.y * 0.07, 4) - 0.45) * 0.32
      p.addScaledVector(dir, thick(t) * (ledge * 0.38 + lump * 0.75 + flute))
      P.push(p.x, p.y, p.z); U.push(j / M, t)
      if (i < N && j < M) { const o = i * (M + 1) + j; I.push(o, o + 1, o + M + 1, o + 1, o + M + 2, o + M + 1) }
    }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}

/** A skiff crosses the far sand every 40 seconds with its long tail of dust; a small whirlwind wanders off to the left. */
function travel(l: Land) {
  const Z = -76, ys = Array.from({ length: 21 }, (_, i) => Math.max(h(-100 + i * 10, Z), h(-100 + i * 10, Z + 8)) + 1.1)
  const at: Matrix4[] = [], add = (kind: number, i: number) => at.push(place([0, 0, 0], 0, [kind, 1 + i, 1]))
  for (let i = 0; i < 26; i++) add(3, i)
  for (let i = 56; i >= 0; i--) add(1, i)
  add(2, 0)
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, side: DoubleSide, uniforms: { uY: { value: ys } }, decl: `uniform float uY[21]; varying vec2 vQ;
float skiffX(float t){ return -96.+8.6*t; }
float sandY(float x){ float k=clamp((x+100.)/10.,0.,19.99); int i=int(k); return mix(uY[i],uY[i+1],fract(k)); }`,
    shape: 'vQ=uv*2.-1.;',
    place: `float k=floor(length(m[0].xyz)+.5), i=length(m[1].xyz)-1.; vK=k;
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
float t=mod(uT+27.,40.), r=h21(vec2(i,5.));
if(k==1.){ float born=i*.4, age=t-born, x=skiffX(born)-2.5;
  w=vec3(x+age*(1.1+r), sandY(x)-.7+age*(.25+.3*r)+r*.5, ${Z}.+(r-.5)*3.)+(rt*position.x+up2*position.y)*(.9+sqrt(max(age,0.))*(1.7+r*.6));
  vH=age<0.||age>8.||born>22.?0.:smoothstep(0.,.25,age)*pow(1.-age/8.,1.4); vK=1.+r*.5; }
else if(k==2.){ float x=skiffX(min(t,22.)); w=vec3(x,sandY(x)+.12*sin(uT*7.),${Z}.+2.)+rt*position.x*4.4+up2*position.y*2.2; vH=t<22.?1.:0.; }
else { float a=fract(i/26.+uT*.11), turn=uT*2.2+i*2.4, wide=.5+a*a*3.4;
  w=vec3(-62.+sin(uT*.05)*14.+cos(turn)*wide+a*a*2.5, -.3+a*17., -125.+sin(turn)*wide)+(rt*position.x+up2*position.y)*(.9+a*2.4);
  vH=smoothstep(0.,.12,a)*smoothstep(1.,.45,a); vK=3.+r*.5; }
if(vH<.003) w.y=-600.;`,
    frag: `float r=length(vQ);
if(vK<1.9){ float f=fb(vQ*1.7+vK*37.+vec2(uT*.1,0.)); al=smoothstep(1.,.1,r+(f-.5)*1.1)*vH*.7*(.45+f);
  c=mix(vec3(.26,.14,.08),vec3(.92,.62,.38),smoothstep(-.7,.8,vQ.x*.5+vQ.y*.7+(f-.5))); }
else if(vK<2.5){ vec2 q=vec2(vQ.x*3.6,vQ.y*1.8);
  float hull=length(vec2(q.x/3.1,(q.y+.25+.06*q.x)/(.42-.05*q.x)))-1.; float nose=length(vec2((q.x-2.2)/1.3,(q.y+.38)/.22))-1.;
  float rider=min(length(vec2((q.x+.45-q.y*.25)/.3,(q.y-.35)/.55))-1., length(q-vec2(-.2,1.05))/.27-1.); float fin=max(abs(q.x+2.4+q.y*.5)-.28,abs(q.y-.2)-.55);
  float d=min(min(hull,nose),min(rider,fin*3.)); al=smoothstep(.07,-.05,d)*vH;
  c=vec3(.028,.016,.012)+vec3(.09,.05,.03)*smoothstep(.1,.9,vQ.y+vQ.x*.3);
  float jet=exp(-pow((q.x+3.05)*3.,2.)-pow((q.y+.25)*4.5,2.)); c=mix(c,vec3(2.6,1.4,.6),smoothstep(.1,.6,jet)); al=max(al,jet*vH); }
else { float f=fb(vQ*1.8+vK*29.+vec2(-uT*.6,uT*.2)); al=smoothstep(1.,.1,r+(f-.5)*.9)*vH*.3*(.4+f); c=mix(vec3(.30,.18,.11),vec3(.68,.47,.30),smoothstep(-.6,.8,vQ.x+(f-.5))); }`,
  }), at, { order: 5 })
}

/** Big birds riding the warm air above the yard, hardly beating their wings. */
function birds(l: Land) {
  const g = new BufferGeometry(), P = [0, 0, 0.55, 0.12, 0, 0, -0.12, 0, 0, 0.12, 0, 0, 0, 0, -0.5, -0.12, 0, 0]
  for (const s of [-1, 1]) P.push(s * 0.1, 0, 0.2, s * 0.8, 0, 0.18, s * 0.8, 0, -0.16, s * 0.1, 0, 0.2, s * 0.8, 0, -0.16, s * 0.1, 0, -0.12, s * 0.8, 0, 0.18, s * 1.5, 0, -0.08, s * 0.8, 0, -0.16)
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.computeVertexNormals()
  const r = rand(5)
  l.many(g, l.mat({
    side: DoubleSide,
    place: `vec3 s0=m[3].xyz; float a=uT*(.17+s0.y*.05)+s0.x*6.28, R=7.+s0.z*9.;
vec3 o=vec3(-30.+s0.y*9.+cos(a)*R, 24.+s0.x*11.+sin(uT*.13+s0.z*9.)*1.5, -112.+sin(a)*R);
vec3 dir=vec3(-sin(a),0.,cos(a)), side=vec3(cos(a),0.,sin(a)); float out_=abs(position.x);
float flap=sin(uT*5.+s0.z*30.)*smoothstep(.86,.97,sin(uT*.37+s0.x*20.));
vec3 up=normalize(vec3(0.,1.,0.)-side*.5); side=normalize(cross(up,dir));
w=o+(side*position.x+up*(out_*(.16+.4*flap)+position.z*.32)+dir*position.z)*1.5; vN=up;`,
    frag: `c=vec3(.028,.018,.016);`,
  }), Array.from({ length: l.n(6) }, () => new Matrix4().makeTranslation(r(), r(), r())))
}

const scene: Build = {
  look: {
    sun: [0.38, 0.13, -1], sunCol: '#ffd6a0', sunPow: 3.2, disc: 0.018, glow: '#ffbe80', glowPow: 0.75,
    top: '#33495c', mid: '#718a92', hor: '#cdb08e', sky: '#8a97a0', ground: '#6e4c34', amb: 0.85,
    haze: [0.0016, 0.02, 0, 0.88], clouds: 0.36, cloudCol: '#e8c9a4', cloudDark: '#7c7678', cloudScale: 1.3,
    exposure: 1.08, dark: '#2a2c38', light: '#ffe4c2', tint: 0.2, sat: 0.95, contrast: 1.3, bloom: 0.45, rays: 0.12, vignette: 0.42,
  },
  shot: { from: [0, 4.2, 8], to: [1.6, 6.6, -40], fov: 43, sway: [0.35, 0.08, 0.2] },
  make(l) {
    // the second sun: smaller, redder, higher
    l.sky(`vec3 s2=vec3(${S2.x.toFixed(4)},${S2.y.toFixed(4)},${S2.z.toFixed(4)}); float q=max(dot(d,s2),0.);
c+=vec3(1.,.36,.16)*(pow(q,60.)*.2+pow(q,600.)*.5); c+=vec3(3.2,1.35,.55)*smoothstep(.999935,.999955,q);`)
    const SECOND = `vec3 s2=vec3(${S2.x.toFixed(4)},${S2.y.toFixed(4)},${S2.z.toFixed(4)});`

    // ---------------------------------------------------------------- sand: wind ripples, gravel, footprints to the door
    const sand = l.mat({
      frag: `float a=fb(vW.xz*.09),b=fb(vW.xz*.7),g=vn(vW.xz*11.); float dist=length(vW-cameraPosition); float far=1./(1.+dist*.035);
float ph=(vW.x*.55+vW.z*.83)*9.+fb(vW.xz*.3)*22.+fb(vW.xz*1.4)*4.; float rp=sin(ph); float amp=far*smoothstep(.3,.65,fb(vW.xz*.16+4.))*smoothstep(.75,.95,n.y);
n=normalize(n+vec3(.17,0.,.26)*(rp+.35*sin(ph*2.))*amp); n=bend(n,vW.xz*2.6,.7*far);
c=mix(vec3(.20,.105,.055),vec3(.40,.25,.135),smoothstep(.2,.8,a*.55+b*.45)); c*=.86+.28*g*far+.14*(1.-far); c=mix(c,vec3(.13,.085,.06),smoothstep(.6,.85,fb(vW.xz*.45+9.))*.45);
c=mix(c,vec3(.07,.055,.045),step(.86,vn(vW.xz*7.))*.55*far);
float px=1.2+(3.-1.2)*smoothstep(2.,-27.,vW.z); float step_=floor(vW.z*1.5); float foot=smoothstep(.2,.1,length(vec2(vW.x-px-mod(step_,2.)*.45+.22,(fract(vW.z*1.5)-.5)*.7)))*step(vW.z,4.)*step(-27.,vW.z); c*=1.-.4*foot;
${SECOND} vec3 al_=c; c=lit(c,n,vW,0.,.18); c+=al_*vec3(1.,.42,.2)*.55*max(dot(n,s2),0.);`,
    })
    l.add(field(-220, 220, -300, 14, l.q ? 380 : 220, l.q ? 320 : 180, h, 1.75), sand, undefined, { cast: true })

    // ---------------------------------------------------------------- the arches and fins
    const strata = 'float st=vn(vec2(vW.y*1.3+a*.8,3.))*.6+vn(vec2(vW.y*4.+b*2.,9.))*.4; c*=.5+1.05*st; c=mix(c,c*vec3(1.15,.82,.7),smoothstep(.45,.7,vn(vec2(vW.y*.55,21.))));c*=1.-.3*smoothstep(.55,.85,vn(vec2(vW.x*1.7+vW.z,vW.y*.2)));'
    const stone = rock(l, { rock: '#a2704e', dark: '#50352a', scale: 0.55, bump: 2.1, rim: 0.35, extra: strata })
    const big = (cx: number, cz: number, span: number, high: number, r: number, seed: number) => l.add(arch(t => {
      const q = Math.PI * (1 - t), c = Math.cos(q), s = Math.sin(q)
      return [cx + Math.sign(c) * Math.pow(Math.abs(c), 0.72) * span * (1 + 0.1 * c), -2 + Math.pow(s, 0.55) * (high + 2) * (1 - 0.08 * c), cz + 1.5 * c]
    }, t => r * (0.62 + 1.1 * Math.pow(Math.abs(2 * t - 1), 2.2) + 0.25 * fbm(t * 7, seed, 3) + (t < 0.5 ? 0.25 * (1 - 2 * t) : 0)), seed, l.q ? 240 : 140, l.q ? 72 : 44), stone, undefined, { cast: true })
    big(20, -60, 13.5, 17.5, 2.3, 1.4)
    big(-33, -118, 10, 15, 2.2, 6.2)
    const fin = (x: number, z: number, tall: number, r: number, seed: number) => l.add(arch(t => [x + Math.sin(t * 5 + seed) * r * 0.25, -2 + t * (tall + 2), z], t => r * (1.25 - 0.75 * t + 0.3 * fbm(t * 6, seed, 3)) * smooth(0, 0.07, 1.015 - t), seed, 80, 44), stone, undefined, { cast: true })
    fin(39, -68, 14, 3.4, 2); fin(45, -74, 9, 3, 5); fin(-52, -105, 17, 4, 8); fin(-44, -112, 10, 3.4, 3); fin(64, -130, 24, 7, 4); fin(-15, -190, 14, 4, 9)

    // fallen blocks and gravel
    const r = rand(12), rocks = []
    for (let i = 0; i < l.n(900); i++) {
      const d = 5 + 75 * r() ** 1.7, x = (r() - 0.5) * d * 1.7, z = 8 - d, s = 0.03 + r() ** 6 * 0.55
      if (Math.hypot((x - FX) / 13, (z - FZ) / 9) < 1) continue
      rocks.push(place([x, h(x, z) - s * 0.15, z], r() * 6.3, [s, s * (0.6 + r() * 0.6), s]))
    }
    for (const [cx, cz, k] of [[6, -59, 34], [34, -60, 34], [39, -68, 20]]) for (let i = 0; i < l.n(k); i++) { const x = cx + (r() - 0.5) * 9, z = cz + 2 + r() * 6, s = 0.2 + r() ** 3 * 1.3; rocks.push(place([x, h(x, z) - s * 0.2, z], r() * 6.3, s)) }
    for (const [x, z, s, a] of [[-8.4, -5, 1.3, 1], [-6.6, -3.4, 0.5, 2], [-10.5, -8, 0.7, 4], [10, -7, 0.6, 5]]) rocks.push(place([x, h(x, z) + s * 0.1, z], a, s))
    l.many(boulder(6, 0.65, 20), stone, rocks, { cast: true })
    // the dry stone wall round the yard, open towards the path
    const wall = []
    for (let i = 0; i < 190; i++) {
      const a = i / 190 * Math.PI * 2, x = FX + 0.5 + Math.cos(a) * 11.5, z = FZ + Math.sin(a) * 8, gate = Math.sin(a) > 0.8 && Math.abs(x - 1.8) < 2.6
      if (gate) continue
      for (let k = 0; k < 3; k++) if (k < 2 || r() > 0.4) wall.push(place([x + (r() - 0.5) * 0.18, h(x, z) + 0.12 + k * 0.27, z + (r() - 0.5) * 0.18], r() * 6.3, [0.26 + r() * 0.16, 0.19 + r() * 0.09, 0.22 + r() * 0.14]))
    }
    l.many(boulder(9, 0.8, 9), rock(l, { rock: '#8e6c50', dark: '#4a3628', scale: 2.2, bump: 1.6, rim: 0.3 }), wall, { cast: true })

    // dry bunch grass in clumps
    const tuft = (x: number, z: number) => fbm(x * 0.14 + 9, z * 0.14, 3) > 0.22 && Math.hypot((x - FX) / 12, (z - FZ) / 8) > 1 && Math.abs(x - 2.5) > 2.5
    grass(l, 9000, { root: '#4a3a24', tip: '#a8905c', dry: '#7c7048', tall: 0.55, wide: 0.014, thru: 0.7 }, { near: 4, far: 60, h, ok: tuft, seed: 4, power: 1.2 })

    // ---------------------------------------------------------------- the farm
    const adobe = l.mat({
      colors: true, side: DoubleSide,
      frag: `float a=fb(vec2(vW.x+vW.z,vW.y*1.4)*1.3), b=fb(vec2(vW.x-vW.z,vW.y)*7.); c=vC*(.72+.38*a+.16*b);
c*=1.-.3*smoothstep(1.1,.0,vW.y-.1+(b-.5)*.8); c*=1.-.22*smoothstep(.55,.85,vn(vec2((vW.x+vW.z)*4.,vW.y*.45))); n=bend(n,vec2(vW.x+vW.z,vW.y)*3.,.5);
${SECOND} vec3 al_=c; c=lit(c,n,vW,0.,.8); c+=al_*(vec3(1.,.42,.2)*.55*max(dot(n,s2),0.)+uAmb*.45+vec3(.14,.08,.04));`,
    })
    const P: Part[] = [], G: Part[] = []
    const clay = '#a9825c', trim = '#80603f', dark = '#2a1f18', wood = '#4e3824', metal = '#8e8780', canvas = '#bcae90', y0 = h(FX, FZ)
    // a block of rammed earth whose walls lean in as they rise
    const batter = (w: number, H: number, d: number, lean = 0.9) => { const g = box(w, H, d), q = g.attributes.position; for (let i = 0; i < q.count; i++) if (q.getY(i) > 0) { q.setX(i, q.getX(i) * lean); q.setZ(i, q.getZ(i) * lean) } g.computeVertexNormals(); return g }
    const block = (x: number, z: number, w: number, H: number, d: number) => {
      P.push({ g: batter(w, H + 0.5, d), c: clay, at: [x, y0 + (H - 0.5) / 2, z] }, { g: batter(w + 0.25, 0.6, d + 0.25, 0.97), c: trim, at: [x, y0 + 0.05, z] })
      const tw = w * 0.9, td = d * 0.9
      for (const [ox, oz, bw, bd] of [[0, td / 2 - 0.12, tw, 0.24], [0, -td / 2 + 0.12, tw, 0.24], [tw / 2 - 0.12, 0, 0.24, td], [-tw / 2 + 0.12, 0, 0.24, td]]) P.push({ g: box(bw, 0.42, bd), c: clay, at: [x + ox, y0 + H + 0.16, z + oz] })
      for (let k = -w / 2 + 0.7; k < w / 2 - 0.5; k += 0.72) P.push({ g: rod(0.09, 0.1, 0.55, 8), c: wood, at: [x + k, y0 + H - 0.4, z + d * 0.45 + 0.2], turn: [Math.PI / 2, 0, 0] })
    }
    const window_ = (x: number, y: number, z: number, lit_: boolean) => {
      P.push({ g: box(0.72, 0.82, 0.3), c: dark, at: [x, y, z - 0.1] }, { g: box(0.95, 0.14, 0.4), c: wood, at: [x, y + 0.48, z] }, { g: box(0.85, 0.1, 0.4), c: trim, at: [x, y - 0.45, z] })
      if (lit_) G.push({ g: box(0.56, 0.66, 0.04), c: '#c47f42', at: [x, y, z + 0.06] })
      P.push({ g: box(0.05, 0.66, 0.04), c: wood, at: [x, y, z + 0.1] }, { g: box(0.56, 0.05, 0.04), c: wood, at: [x, y, z + 0.1] })
    }
    // the house: one storey and a half, plank door two metres high, deep small windows
    block(FX, FZ, 6.6, 3.3, 5)
    const front = FZ + 2.5 * 0.96
    P.push({ g: box(1.15, 2.1, 0.12), c: wood, at: [FX - 1, y0 + 1.04, front + 0.04] }, { g: box(1.6, 0.18, 0.45), c: wood, at: [FX - 1, y0 + 2.2, front + 0.05] }, { g: box(1.5, 0.14, 0.7), c: trim, at: [FX - 1, y0 + 0.06, front + 0.35] })
    for (const k of [-0.3, 0, 0.3]) P.push({ g: box(0.025, 2.05, 0.02), c: dark, at: [FX - 1 + k, y0 + 1.04, front + 0.11] })
    window_(FX + 1.1, y0 + 1.6, front, true); window_(FX + 2.4, y0 + 1.6, front, false); window_(FX - 2.5, y0 + 1.7, front, true)
    // the wind tower that draws air down into the house
    P.push({ g: batter(1.7, 3.6, 1.7, 0.92), c: clay, at: [FX + 1.8, y0 + 4.9, FZ - 1] }, { g: box(1.9, 0.18, 1.9), c: trim, at: [FX + 1.8, y0 + 6.75, FZ - 1] })
    for (const k of [-0.45, 0, 0.45]) P.push({ g: box(0.22, 1.2, 0.06), c: dark, at: [FX + 1.8 + k, y0 + 5.9, FZ - 0.2] }, { g: box(0.06, 1.2, 0.22), c: dark, at: [FX + 1.8 - 0.8, y0 + 5.9, FZ - 1 + k] })
    // store room beside it, a cloth awning on poles in front, a ladder to the roof
    block(FX + 5.6, FZ - 0.6, 3.8, 2.4, 3.8)
    P.push({ g: box(1.3, 1.8, 0.1), c: dark, at: [FX + 5.3, y0 + 0.9, FZ - 0.6 + 1.84] })
    for (const x of [2.9, 6.9]) P.push({ g: rod(0.05, 0.07, 2.5, 6), c: wood, at: [FX + x, y0 + 1.15, FZ + 4.2] })
    P.push({ g: box(4.4, 0.04, 2.9), c: '#9c7a5c', at: [FX + 4.9, y0 + 2.36, FZ + 2.8], turn: [-0.02, 0, 0] })
    for (const s of [-0.25, 0.25]) P.push({ g: rod(0.035, 0.035, 4.2, 6), c: wood, at: [FX - 3.55 + s * 0.2, y0 + 1.85, FZ + 1 + s], turn: [0, 0, -0.14] })
    for (let k = 0; k < 11; k++) P.push({ g: box(0.06, 0.04, 0.5), c: wood, at: [FX - 3.82 + k * 0.047, y0 + 0.3 + k * 0.33, FZ + 1] })
    // water tank on stone feet, with its pipe to the house
    for (const [dx, dz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) P.push({ g: box(0.25, 1, 0.25), c: trim, at: [FX - 6 + dx, y0 + 0.4, FZ + 1 + dz] })
    P.push({ g: rod(1.15, 1.15, 2.1, 24), c: metal, at: [FX - 6, y0 + 1.95, FZ + 1] }, { g: new SphereGeometry(1.15, 24, 8, 0, Math.PI * 2, 0, 0.9), c: metal, at: [FX - 6, y0 + 2.28, FZ + 1] }, { g: rod(0.07, 0.07, 3, 8), c: dark, at: [FX - 4.4, y0 + 1.05, FZ + 1], turn: [0, 0, Math.PI / 2] })
    for (const y of [1.2, 1.95, 2.7]) P.push({ g: new TorusGeometry(1.17, 0.04, 4, 32), c: dark, at: [FX - 6, y0 + y, FZ + 1], turn: [Math.PI / 2, 0, 0] })
    // the water combs: tall masts hung with funnels of cloth that catch the night's dew
    for (const [x, z, tall] of [[-9.5, -36, 9], [-13.5, -31, 7], [13.5, -37, 8.5], [16.5, -30, 6.5], [-6, -43, 8]]) {
      const y = h(x, z)
      P.push({ g: rod(0.08, 0.13, tall + 0.4, 8), c: metal, at: [x, y + tall / 2 - 0.2, z] }, { g: rod(0.42, 0.5, 0.75, 16), c: clay, at: [x, y + 0.33, z] })
      for (let i = 0; i < 3; i++) {
        const yy = y + tall - i * 1.45, R = 0.85 + i * 0.12
        P.push({ g: new ConeGeometry(R, 0.95, 14, 1, true), c: canvas, at: [x, yy - 0.5, z], turn: [Math.PI, i * 0.4, 0] }, { g: new TorusGeometry(R, 0.035, 4, 14), c: dark, at: [x, yy - 0.02, z], turn: [Math.PI / 2, 0, i * 0.4] })
        for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + i * 0.4; P.push({ g: rod(0.012, 0.012, 1.25, 4), c: dark, at: [x + Math.cos(a) * R / 2, yy + 0.33, z + Math.sin(a) * R / 2], turn: [Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9] }) }
      }
      for (const s of [-1, 1]) P.push({ g: rod(0.015, 0.015, tall * 0.86, 4), c: dark, at: [x + s * tall * 0.17, y + tall * 0.4, z], turn: [0, 0, s * 0.4] })
    }
    // jars by the door
    const jar = () => new LatheGeometry([[0.001, 0], [0.18, 0.02], [0.33, 0.3], [0.3, 0.55], [0.13, 0.72], [0.17, 0.82]].map(p => new Vector2(p[0], p[1])), 16)
    for (const [x, z, s] of [[0.1, 3, 1], [0.6, 2.85, 0.75], [-2.6, 2.95, 0.9]]) P.push({ g: jar(), c: '#9a5c40', at: [FX + x, h(FX + x, FZ + z) - 0.03, FZ + z], size: [s, s, s] })
    l.add(solid(P), adobe, undefined, { cast: true })
    l.add(solid(G), paint(l, { wear: 0, extra: 'c=vC*2.4*(.8+.2*vn(vW.xy*5.))*(.95+.05*sin(uT*2.3));' }))

    // ---------------------------------------------------------------- far mesas and ranges, paler with every step
    const farRock = rock(l, { rock: '#8c6450', dark: '#463430', scale: 0.04, bump: 1.4, rim: 0.1, extra: strata.replace('1.3', '.16').replace('4.', '.5').replace('.55,21', '.07,21').replace('1.7+vW.z', '.12+vW.z*.07') })
    const range = (z: number, deep: number, wide: number, high: number, seed: number) => l.add(field(-wide, wide, z - deep, z + deep, l.q ? 420 : 240, l.q ? 90 : 56, (x, y) => {
      const v = (y - z - fbm(x / (high * 4) + seed, seed, 3) * deep * 0.5) / deep, k = smooth(0, 0.75, 1 - Math.abs(v))
      const wx = x + fbm(x / (high * 1.3) + seed, y / high, 3) * high * 0.9
      const t = Math.min(1, Math.max(0, fbm(wx / (high * 3.4) + seed * 5, y / (high * 3.4), 4) * 1.7 + 0.22))
      const s = t * 3, f = s - Math.floor(s), terr = (Math.floor(s) + smooth(0.62, 0.95, f)) / 3
      const open = 1 - 0.75 * Math.exp(-(((x + z * -0.38) / (high * 3)) ** 2))
      return -2 + high * k * open * (terr + 0.22 * ridged(wx / (high * 0.45) + seed, y / (high * 0.7), 4) * smooth(0, 0.35, t) + 0.05 * ridged(x / (high * 0.13), y / (high * 0.13), 3))
    }), farRock)
    range(-310, 70, 520, 38, 1.9)
    range(-640, 150, 1100, 95, 5.3)
    range(-1300, 300, 2200, 190, 8.1)
    mist(l, [{ at: [-90, 3, -200], w: 260, h: 14, a: 0.45 }, { at: [110, 4, -420], w: 400, h: 24, a: 0.55 }, { at: [-60, 6, -850], w: 900, h: 50, a: 0.6 }])

    travel(l); birds(l)

    l.shadow([6, 0, -40], 50)
    flakes(l, 260, { kind: 'mote', a: '#e8b880', box: [34, 8, 28], at: [0, 3, -12], size: 0.016, fall: 0.02, drift: 2.2, power: 0.55 })
  },
}
export default scene
