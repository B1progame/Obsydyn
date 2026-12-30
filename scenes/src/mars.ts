// Mars at the end of the day: a small pale sun in a blue halo, domes and a rover on the plain, dust devils, layered mesas.
import { CylinderGeometry, DoubleSide, PlaneGeometry, SphereGeometry, TorusGeometry, type BufferGeometry } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { box, fbm, field, paint, rand, ridged, rock, rod, smooth, solid, boulder, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, place } from '../../app/src/lib/land/plants'

// the base stands on levelled ground
const flat = (x: number, z: number) => smooth(1, 1.7, Math.hypot((x - 13) / 24, (z + 50) / 17))
const h = (x: number, z: number) => {
  const dunes = 1.5 * fbm(x * 0.035, z * 0.05, 4) + 0.35 * ridged(x * 0.11 + 3, z * 0.16, 3) + 0.05 * fbm(x * 0.9, z * 0.9, 2)
  const bank = 2.3 * Math.exp(-(((x + 13) / 7) ** 2 + ((z + 17) / 9) ** 2))
  return (dunes - 0.35) * (0.08 + 0.92 * flat(x, z)) + bank
}

/** Table mountains: ridges cut into steps, so the rock layers show. */
function mesas(l: Land, m: ReturnType<Land['mat']>, z: number, deep: number, wide: number, high: number, seed: number, gap = 0) {
  const nx = l.q ? 420 : 240
  l.add(field(-wide, wide, z - deep, z + deep, nx, l.q ? 90 : 56, (x, y) => {
    const v = (y - z - fbm(x / (high * 4) + seed, seed, 3) * deep * 0.5) / deep, k = smooth(0, 0.75, 1 - Math.abs(v))
    const wx = x + fbm(x / (high * 1.3) + seed, y / high, 3) * high * 0.8
    let t = Math.max(0, fbm(wx / (high * 3.2) + seed * 5, y / (high * 3.2), 4) * 1.5 + 0.34)
    t = Math.min(1, t)
    const step = 4, s = t * step, f = s - Math.floor(s)
    const terr = (Math.floor(s) + smooth(0.7, 0.97, f)) / step
    const gully = ridged(wx / (high * 0.5) + seed, y / (high * 0.9), 4)
    const low = 1 - gap * Math.exp(-(((x - high * 1.5) / (high * 5)) ** 2))
    return -1.5 + high * k * low * (terr * 1.05 + 0.17 * gully * smooth(0, 0.3, terr) + 0.04 * ridged(x / (high * 0.15), y / (high * 0.15), 3))
  }), m)
}

function dome(R: number, at: V3): BufferGeometry {
  const g = new SphereGeometry(R, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2); g.translate(...at); return g
}

// ---------------------------------------------------------------- someone checks the panels, once a minute
// out of the airlock, over to the panels, back inside
const WAY = [[13.4, -40.8], [12.2, -37.6], [-0.5, -37.8], [-3.6, -44.4]]
const num = (v: number) => v.toFixed(3)
const [W0, W1, W2, W3] = WAY.map(([x, z]) => `vec3(${num(x)},${num(h(x, z) + 0.02)},${num(z)})`)
const WALK = `float round_(){ return mod(uT+2.,60.); }
vec3 way(float d){ return d<5.?mix(${W0},${W1},d/5.):d<17.7?mix(${W1},${W2},(d-5.)/12.7):mix(${W2},${W3},clamp((d-17.7)/7.3,0.,1.)); }
// xyz where, w which way he faces; stepping: 1 while he walks
vec4 walker(out float stepping){ float t=round_(), d=t<23.?t*1.1:t<34.?25.:25.-(t-34.)*1.1; vec3 q=way(clamp(d,0.,25.));
  vec3 a=way(clamp(d-.4,0.,24.2)), b=way(clamp(d+.4,.8,25.)); float face=atan(b.x-a.x,b.z-a.z)+3.1416*smoothstep(32.6,34.,t); stepping=t<23.||(t>34.&&t<57.)?1.:0.; if(d<0.||t>56.8) q.y=-60.; return vec4(q,face); }
`

function astronaut(l: Land) {
  const suit = '#cfc4ba', dark = '#3a3030', parts: Part[] = []
  for (const s of [-1, 1]) parts.push(
    { g: box(0.2, 0.8, 0.24), c: suit, at: [s * 0.14, 0.5, 0] }, { g: box(0.22, 0.13, 0.34), c: dark, at: [s * 0.14, 0.07, 0.04] },
    { g: box(0.15, 0.68, 0.18), c: suit, at: [s * 0.4, 1.1, 0] }, { g: box(0.14, 0.13, 0.16), c: dark, at: [s * 0.4, 0.72, 0] })
  parts.push({ g: box(0.58, 0.66, 0.34), c: suit, at: [0, 1.22, 0] }, { g: box(0.46, 0.58, 0.26), c: '#a89c94', at: [0, 1.3, -0.29] },
    { g: box(0.6, 0.09, 0.36), c: '#d8702c', at: [0, 1.02, 0] }, { g: new SphereGeometry(0.23, 16, 12), c: suit, at: [0, 1.74, 0] },
    { g: new SphereGeometry(0.17, 14, 10), c: '#1c1a22', at: [0, 1.74, 0.09] })
  const g = solid(parts)
  l.add(g, l.mat({
    colors: true, decl: WALK,
    shape: `float go; walker(go); float t=uT*4.6, side=sign(p.x);
float leg=step(p.y,.9)*step(abs(p.x),.27), arm=step(.3,abs(p.x))*step(p.y,1.45);
if(leg>.5){ float k=clamp((.9-p.y)/.9,0.,1.); p.z+=sin(t)*side*k*.3*go; p.y+=max(cos(t)*side,0.)*k*.09*go; }
else if(arm>.5){ float k=clamp((1.45-p.y)/.75,0.,1.); p.z+=-sin(t)*side*k*.2*go+(1.-go)*k*(.32+.07*sin(uT*2.1+side*2.)); p.y+=(1.-go)*k*k*.25; }
p.y+=abs(cos(t))*.04*go;`,
    place: 'float go2; vec4 a=walker(go2); float c_=cos(a.w), s_=sin(a.w); mat3 R=mat3(c_,0.,-s_,0.,1.,0.,s_,0.,c_); w=a.xyz+R*p*1.08; vN=R*n;',
    frag: 'c=lit(vC,n,vW,0.,2.2)+vC*(uAmb*.2+uSunC*.04*max(n.y,0.));',
  }))
}

// ---------------------------------------------------------------- far off, a ship lifts for orbit, every 44 seconds
const SHIP = `float lift(){ return mod(uT+32.,44.); }
vec3 ship(float t){ return vec3(-56.+.36*t*t, -5.+1.15*t*t*(1.-.0045*t), -330.); }
`
function launch(l: Land) {
  const at = [], kind = (k: number, i: number) => at.push(place([0, 0, 0], 0, [k, 1 + i, 1]))
  kind(4, 0)
  for (let i = 0; i < 70; i++) kind(1, i)
  kind(3, 0); kind(2, 0)
  const m = l.mat({
    blend: true, noAir: true, side: DoubleSide, decl: 'varying vec2 vQ;\n' + SHIP + WALK,
    shape: 'vQ=uv*2.-1.;',
    place: /* glsl */`float k=floor(length(m[0].xyz)+.5), i=length(m[1].xyz)-1.; vH=0.; vK=k;
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
float t=lift(), on=step(t,19.);
if(k==1.){ float born=i*.23, age=t-born, r=h21(vec2(i,3.));
  vec3 o=ship(born)-vec3(0.,4.,0.)+vec3(age*.85+sin(i*.7+age*.3)*age*.25,age*.12,0.);
  w=o+(rt*position.x+up2*position.y)*(2.2+sqrt(max(age,0.))*2.1+r);
  vH=age<0.||age>15.?0.:smoothstep(0.,.5,age)*pow(1.-age/15.,1.5); vK=1.+r*.5; }
else if(k<3.5){ vec3 o=ship(t); vec3 dir=normalize(ship(t+.5)-ship(max(t-.5,0.))+vec3(0.,.001,0.)), sd_=normalize(cross(dir,vec3(0.,0.,1.)));
  if(k==3.) w=o+sd_*position.x*1.1+dir*(position.y*4.+3.6); else w=o+sd_*position.x*13.+dir*(position.y*17.-6.);
  vH=on*smoothstep(0.,.6,t); }
else { float go; vec4 a=walker(go); float along=(position.y+1.)*4.6; w=vec3(a.x,a.y+.05,a.z)+vec3(-.26,0.,.966)*along+vec3(.966,0.,.26)*position.x*(.34+along*.02); vH=a.y<-9.?0.:smoothstep(-40.2,-38.8,a.z); }
if(vH<.002) w.y=-600.;`,
    frag: /* glsl */`float r=length(vQ);
if(vK<1.9){ float f=fb(vQ*1.6+vK*37.+vec2(uT*.05,0.)); al=smoothstep(1.,.15,r+(f-.5)*.9)*vH*.55*(.5+f);
  c=mix(vec3(.30,.13,.12),vec3(1.05,.66,.50),smoothstep(-.6,.8,vQ.x*.8+vQ.y*.5+(f-.5))); }
else if(vK<2.5){ vec2 q=vec2(vQ.x*13., (vQ.y)*17.-6.); float fl=.85+.15*vn(vec2(uT*23.,1.));
  float core=exp(-q.x*q.x*.9)*smoothstep(-14.,0.,q.y)*smoothstep(1.2,0.,q.y)*fl, glow=pow(max(1.-r,0.),3.);
  al=clamp(core*1.4+glow*.6,0.,1.)*vH; c=mix(vec3(1.6,.6,.25),vec3(5.,3.8,2.4),core); }
else if(vK<3.5){ float body=smoothstep(1.,.7,abs(vQ.x)-.0+max(vQ.y-.35,0.)*1.5)*smoothstep(1.,.9,abs(vQ.y));
  al=body*vH; c=mix(vec3(.12,.06,.07),vec3(.9,.66,.55),smoothstep(-.1,.8,vQ.x)); }
else { al=smoothstep(1.,.25,abs(vQ.x))*smoothstep(1.,-.6,vQ.y)*vH*.6; c=vec3(.035,.008,.008); }`,
  })
  l.many(new PlaneGeometry(2, 2), m, at, { order: 2 })
}

const scene: Build = {
  look: {
    sun: [0.27, 0.15, -1], sunCol: '#ffd9c0', sunPow: 3.0, disc: 0.013, glow: '#8fb8ff', glowPow: 0.85,
    top: '#2a1822', mid: '#8d4a3c', hor: '#d68b62', sky: '#b4746a', ground: '#5a2a20', amb: 0.78,
    haze: [0.0012, 0.012, 0, 0.9], clouds: 0.3, cloudCol: '#e9a57e', cloudDark: '#7a4240', cloudScale: 1.5, stars: 0.7,
    exposure: 1.0, dark: '#3c1c30', light: '#ffd0a8', tint: 0.28, sat: 1.05, contrast: 1.35, bloom: 0.45, rays: 0.05, vignette: 0.45,
  },
  shot: { from: [0, 3.6, 0], to: [0.6, 4.6, -40], fov: 40, sway: [0.3, 0.08, 0.15] },
  make(l) {
    l.sky()
    const strata = 'float st=vn(vec2(vW.y*.33+a*.6,3.))*.6+vn(vec2(vW.y*1.1+b,9.))*.4; c*=.25+1.55*st;'
    const near = rock(l, { rock: '#a85a3a', dark: '#4a2420', grow: '#b86c42', growAt: 0.86, scale: 0.09, bump: 1.4, rim: 0.1, extra: strata })
    const far = rock(l, { rock: '#96553f', dark: '#40222a', grow: '#a8623f', growAt: 0.9, scale: 0.03, bump: 0.9, rim: 0.0, extra: strata.replace('.33', '.11').replace('1.1', '.36') })
    mesas(l, near, -240, 70, 420, 34, 1.3, 0.85)
    mesas(l, far, -520, 140, 900, 92, 6.2, 0.55)
    mesas(l, far, -1300, 300, 2200, 240, 3.9)

    // the plain: rippled sand, stones, the two tracks the rover left
    const sand = l.mat({
      decl: 'float track(vec2 p){ float x=4.4+sin((p.y+17.)*.09)*2.6-0.; float d=abs(abs(p.x-x)-1.05); return smoothstep(.34,.2,d)*step(-16.,p.y); }',
      frag: `float a=fb(vW.xz*.12),b=fb(vW.xz*.8); float far=1./(1.+length(vW-cameraPosition)*.03);
float rp=sin((vW.x*.6+vW.z*1.5)*3.6+fb(vW.xz*.35)*17.+fb(vW.xz*1.3)*4.); n=normalize(n+vec3(.1,0.,.24)*rp*far*smoothstep(.42,.72,fb(vW.xz*.21+4.))); n=bend(n,vW.xz*2.4,.9*far);
c=mix(vec3(.17,.052,.026),vec3(.40,.155,.062),smoothstep(.25,.75,a*.6+b*.4)); c*=.82+.36*vn(vW.xz*9.)*far+.1*(1.-far); c=mix(c,vec3(.09,.035,.028),step(.82,vn(vW.xz*6.))*.6*far);
float tr=track(vW.xz); float tread=step(.45,fract(vW.z*3.2)); c*=1.-tr*(.3+.28*tread); n=normalize(n+vec3(0.,0.,(tread-.5)*.9*tr));
c=lit(c,n,vW,0.,.12);`,
    })
    l.add(field(-200, 200, -260, 6, l.q ? 360 : 200, l.q ? 300 : 170, h, 1.7), sand)

    // rocks, big ones close by
    const stone = rock(l, { rock: '#6e3424', dark: '#22100f', scale: 1.6, bump: 1.6, rim: 0.2 })
    const r = rand(5), rocks = []
    for (let i = 0; i < l.n(700); i++) {
      const d = 4 + 90 * r() ** 2, x = (r() - 0.5) * d * 1.6, z = -d, s = 0.03 + r() ** 5 * 0.55
      if (flat(x, z) < 0.5 || Math.abs(x - 4.4) < 3.4 && d < 30) continue
      rocks.push(place([x, h(x, z) - s * 0.15, z], r() * 6.3, s))
    }
    for (const [x, z, s, a] of [[-6.8, -11, 1.25, 1], [-4.6, -9.6, 0.5, 2], [-8.6, -9, 0.8, 4], [10.5, -10.5, 0.7, 5], [-2.4, -12.5, 0.28, 3], [12.5, -13.5, 0.4, 1]] as const) rocks.push(place([x, h(x, z) + s * 0.1, z], a, s))
    l.many(boulder(4, 0.7, 20), stone, rocks, { cast: true })

    // ---------------------------------------------------------------- the base
    const domes: [number, number, number][] = [[15, -50, 7], [2.5, -60, 4.6], [28.5, -45, 3.8]]
    const shell = l.mat({
      side: DoubleSide,
      frag: `float u=vU.x*48., v=(vU.y-.5)*2.*11.; vec2 cell=floor(vec2(u,v)); float seam=max(smoothstep(.07,.0,min(fract(u),1.-fract(u))),smoothstep(.07,.0,min(fract(v),1.-fract(v))));
float green=step(24.,vW.x)*step(-48.,vW.z)*step(vW.z,-41.); float win=step(1.,v)*step(v,2.)*step(.14,fract(u*.5))*step(fract(u*.5),.82)*step(.2,fract(v))*step(fract(v),.85)*step(.3,h21(vec2(floor(u*.5),vW.z)));
c=vec3(.42,.34,.3)*(.8+.3*h21(cell))*(1.-.5*seam); c=mix(c,c*.55,step(v,.8)); c=lit(c,n,vW,0.,1.1); vec3 V=normalize(cameraPosition-vW); c+=uSunC*pow(max(dot(reflect(-V,n),uSun),0.),24.)*.5;
if(green>.5){ float leaf=fb(vec2(u*1.4,v*1.7)); c=mix(vec3(.02,.11,.09),vec3(.2,.62,.3),smoothstep(.4,.75,leaf)*smoothstep(8.,1.,v))+vec3(.02,.1,.12); c*=1.-.75*seam; c+=uSunC*pow(1.-abs(dot(n,V)),3.)*.35; }
c=mix(c,vec3(2.6,1.45,.55),win*(1.-green));`,
    })
    l.add(mergeGeometries(domes.map(([x, z, R]) => dome(R, [x, 0.25, z]))), shell, undefined, { cast: true })
    const P: Part[] = [], G: Part[] = [], metal = '#8c7a72', dark = '#4a3c3c'
    for (const [x, z, R] of domes) {
      P.push({ g: rod(R + 0.45, R + 0.75, 1.2, 40), c: dark, at: [x, -0.3, z] }, { g: new TorusGeometry(R + 0.04, 0.16, 6, 64), c: metal, at: [x, 0.4, z], turn: [Math.PI / 2, 0, 0] })
      P.push({ g: rod(0.3, 0.6, 0.5, 12), c: metal, at: [x, R + 0.4, z] })
    }
    const tunnel = (a: number[], b: number[]) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), turn = Math.atan2(-dz, dx)
      const g = new CylinderGeometry(1.35, 1.35, len, 20, 1, true); g.rotateZ(Math.PI / 2)
      P.push({ g, c: metal, at: [(a[0] + b[0]) / 2, 1.1, (a[1] + b[1]) / 2], turn: [0, turn, 0] })
      for (let i = 1; i < 6; i++) P.push({ g: new TorusGeometry(1.37, 0.09, 5, 24), c: dark, at: [a[0] + dx * i / 6, 1.1, a[1] + dz * i / 6], turn: [0, turn + Math.PI / 2, 0] })
    }
    tunnel(domes[0], domes[1]); tunnel(domes[0], domes[2])
    // the airlock: a door of a person's height at ground level, a lamp above it
    P.push({ g: box(3.4, 3, 3.6), c: metal, at: [13.4, 1.4, -42.4] }, { g: box(3.7, 0.25, 3.9), c: dark, at: [13.4, 3, -42.4] }, { g: box(1.5, 2.35, 0.14), c: dark, at: [13.4, 1.2, -40.58] }, { g: box(2.4, 0.18, 1.4), c: dark, at: [13.4, 0.06, -39.9] })
    G.push({ g: box(1.05, 2, 0.06), c: '#ffb45a', at: [13.4, 1.15, -40.5] }, { g: box(0.5, 0.16, 0.14), c: '#fff0c8', at: [13.4, 2.65, -40.52] })
    // mast with guy wires and a dish
    const mx = 34, mz = -62
    for (let i = 0; i < 9; i++) P.push({ g: rod(0.09, 0.12, 2.2, 6), c: metal, at: [mx, 1 + i * 2.2, mz] }, { g: box(0.8 - i * 0.05, 0.07, 0.07), c: dark, at: [mx, 2 + i * 2.2, mz] })
    for (const s of [-1, 1]) P.push({ g: rod(0.025, 0.025, 17.2, 4), c: dark, at: [mx + s * 3.5, 7.8, mz], turn: [0, 0, s * 0.42] })
    P.push({ g: new SphereGeometry(1.5, 24, 8, 0, Math.PI * 2, 0, 0.9), c: '#b8a69a', at: [mx - 0.2, 14.5, mz + 1], turn: [-1.95, 0.4, 0] })
    G.push({ g: new SphereGeometry(0.22, 10, 8), c: '#ff4030', at: [mx, 20.2, mz] })
    // solar panels on posts
    for (let i = 0; i < 5; i++) for (const row of [0, 1]) { const x = -9 + i * 3.4 - row * 1.5, z = -46 - row * 6, y = h(x, z); P.push({ g: rod(0.08, 0.1, 1.5, 6), c: dark, at: [x, y + 0.6, z] }, { g: box(2.9, 0.08, 1.7), c: '#242a48', at: [x, y + 1.45, z], turn: [0.6, 0.15, 0] }, { g: box(3, 0.05, 0.06), c: metal, at: [x, y + 1.5, z], turn: [0.6, 0.15, 0] }) }
    // crates and tanks
    P.push({ g: box(1.4, 1, 1), c: '#9a7258', at: [19.4, 0.45, -38.5], turn: [0, 0.3, 0] }, { g: box(1, 0.8, 0.9), c: '#6e6460', at: [20.8, 0.35, -38.2], turn: [0, -0.2, 0] }, { g: rod(0.75, 0.75, 2.6, 20), c: '#b0a098', at: [23, 1.3, -40] }, { g: new SphereGeometry(0.75, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), c: '#b0a098', at: [23, 2.6, -40] })

    // ---------------------------------------------------------------- the rover, seen from behind and a little from the side
    const rv = (parts: Part[], x: number, z: number, turn: number) => {
      const g = solid(parts); g.rotateY(turn); g.translate(x, h(x, z), z); return g
    }
    const body: Part[] = [], lamp: Part[] = []
    for (const s of [-1, 1]) {
      for (const x of [-1.45, 0, 1.45]) {
        body.push({ g: rod(0.52, 0.52, 0.42, 20), c: '#2a2224', at: [x, 0.5, s * 1.08], turn: [Math.PI / 2, 0, 0] }, { g: rod(0.24, 0.24, 0.46, 10), c: '#8c7a72', at: [x, 0.5, s * 1.08], turn: [Math.PI / 2, 0, 0] })
        for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; body.push({ g: box(0.09, 0.09, 0.46), c: '#1c1618', at: [x + Math.cos(a) * 0.52, 0.5 + Math.sin(a) * 0.52, s * 1.08], turn: [0, 0, a] }) }
        body.push({ g: box(0.14, 0.5, 0.14), c: '#5a4a48', at: [x, 0.78, s * 0.78] })
      }
      body.push({ g: box(3.2, 0.13, 0.13), c: '#8c7a72', at: [0, 1, s * 0.8] }, { g: box(1.5, 0.05, 0.9), c: '#242a48', at: [-0.9, 2.28, s * 0.52], turn: [s * 0.08, 0, 0.06] })
      lamp.push({ g: box(0.06, 0.12, 0.2), c: '#fff2cc', at: [2.02, 1.35, s * 0.5] }, { g: box(0.06, 0.12, 0.18), c: '#ff3820', at: [-1.92, 1.35, s * 0.62] })
    }
    body.push({ g: box(3.7, 0.55, 1.5), c: '#b8a89c', at: [0, 1.3, 0] }, { g: box(1.5, 0.75, 1.36), c: '#c4b4a8', at: [1, 1.92, 0] }, { g: box(0.7, 0.1, 1.42), c: '#5a4a48', at: [1.45, 2.33, 0] }, { g: box(1.9, 0.25, 1.2), c: '#6e5c56', at: [-0.8, 1.68, 0] })
    body.push({ g: rod(0.05, 0.06, 1.5, 8), c: '#8c7a72', at: [0.1, 2.3, -0.4] }, { g: box(0.3, 0.26, 0.55), c: '#c4b4a8', at: [0.14, 3.12, -0.4] }, { g: rod(0.012, 0.012, 1.6, 4), c: '#4a3c3c', at: [-1.7, 2.4, 0.5], turn: [0, 0, 0.15] })
    lamp.push({ g: box(0.9, 0.3, 0.04), c: '#c88848', at: [1.05, 2.04, 0.69] })
    body.push({ g: box(0.04, 0.4, 1), c: '#2c2432', at: [0.24, 2.05, 0] }, { g: box(0.9, 0.07, 1.54), c: '#d8702c', at: [-1.2, 1.5, 0] }, { g: box(0.5, 0.06, 0.06), c: '#8c7a72', at: [-1.95, 1.05, 0], turn: [0, 0, 0] })
    l.add(rv(body, 4.4, -17.5, 1.9), paint(l, { wear: 0.45, scale: 4, rim: 1.8, extra: 'c+=vC*(uAmb*.22+uSunC*.04*max(n.y,0.));' }), undefined, { cast: true })
    const lights = l.mat({ colors: true, side: DoubleSide, frag: 'c=vC*3.2; if(vW.y>18.) c*=step(.5,fract(uT*.4))*1.+.15;' })
    l.add(mergeGeometries([rv(lamp, 4.4, -17.5, 1.9), solid(G)]), lights)
    l.add(solid(P), paint(l, { wear: 0.35, scale: 1.4, rim: 1.3 }), undefined, { cast: true })

    // ---------------------------------------------------------------- dust devils far away
    const devil = l.mat({
      side: DoubleSide, blend: true,
      shape: 'float t=uv.y; p.x*=.16+t*t*.9+.05*sin(t*23.-uT*3.); p.z*=.16+t*t*.9; p.x+=sin(t*5.-uT*.7+sd*9.)*.35*t+t*t*.5; p.z+=cos(t*4.-uT*.6)*.3*t;',
      frag: `float s=fb(vec2(vU.x*9.-uT*1.1+vU.y*7.,vU.y*11.-uT*.9+vK*9.)); vec3 V=normalize(cameraPosition-vW); float e=smoothstep(.0,.75,abs(dot(n,V)));
al=clamp(e*(.25+1.1*smoothstep(.35,.75,s))*smoothstep(0.,.04,vU.y)*smoothstep(1.,.35,vU.y),0.,.66); c=vec3(.34,.19,.14)*(uAmb*1.5+uSunC*.3)+vec3(.1,.06,.04)*s;`,
    })
    const tube = new CylinderGeometry(1, 1, 1, 24, 30, true); tube.translate(0, 0.5, 0)
    l.many(tube, devil, [place([-52, -0.5, -150], 0, [9, 40, 9]), place([-112, -1, -200], 2, [7, 30, 7])], { order: 3 })

    astronaut(l); launch(l)

    l.shadow([8, 0, -35], 42)
    flakes(l, 300, { kind: 'mote', a: '#ffb080', box: [30, 8, 26], at: [0, 3, -14], size: 0.025, fall: 0.03, drift: 1.4, power: 0.8 })
  },
}
export default scene
