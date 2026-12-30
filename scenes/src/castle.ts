// A castle on its crag at sunset: keep, towers, walls and gate, an arched bridge on piers, fog in the valley, three ranges behind.
import { BufferAttribute, BufferGeometry, ConeGeometry, DoubleSide, ExtrudeGeometry, Matrix4, PlaneGeometry, Shape, Vector3 } from 'three'
import { box, boulder, fbm, field, mix, rand, ridged, rock, rod, smooth, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { fir, flakes, grass, mist, needles, place, plumes } from '../../app/src/lib/land/plants'
import { range, wooded } from '../../app/src/lib/land/scenes/ocean'

const CX = 19, CZ = -112, TOP = 30, R0 = 23
const BX = -50, BZ = -84, B0 = 19
/** The two ends of the bridge, each on the flat top of its crag. */
const BRX0 = -35, BRZ0 = -90, BRX1 = -3, BRZ1 = -105.5
const river = (x: number, z: number) => Math.abs(z + 62 + 16 * Math.sin(x * 0.028 + 1.2) + 7 * Math.sin(x * 0.09) + x * 0.15)
/** A crag: dead flat on top where things are built, ribbed cliffs and a scree foot below. */
function crag(x: number, z: number, cx: number, cz: number, r0: number, reach: number) {
  const d = Math.hypot(x - cx, z - cz)
  if (d <= r0) return TOP
  const a = Math.atan2(z - cz, x - cx), rib = fbm(a * 4.5 + cx, d * 0.05, 4) * 0.55 + (ridged(a * 7 + cz, d * 0.09, 4) - 0.5) * 0.45
  const t = Math.min(1, Math.max(0, (d - r0) / (reach * (1 + rib * smooth(0, 7, d - r0) * 1.1))))
  const cliff = t < 0.34 ? 1 - 1.75 * t : 0.405 * Math.pow(1 - (t - 0.34) / 0.66, 1.7)
  const raw = TOP * cliff + 4.2 * (ridged(a * 15 + fbm(x * 0.1, z * 0.1, 3), d * 0.12, 4) - 0.55) * smooth(0, 4, d - r0) * (1 - t)
  const step = 5.2, k = raw / step + 0.35 * fbm(x * 0.07, z * 0.07, 3), f = k - Math.floor(k)
  return Math.min(TOP - 0.3 * smooth(0, 1, d - r0), mix(raw, raw + (smooth(0.25, 0.75, f) - f) * step, 0.55 * smooth(1, 5, d - r0)))
}
const H = (x: number, z: number) => {
  const floor = 2.6 + 3.2 * fbm(x * 0.022, z * 0.022, 4) - 5 * (1 - smooth(5, 12, river(x, z)))
  // the hill the onlooker stands on
  const own = 32.4 * smooth(-42, -3, z + 3.5 * fbm(x * 0.07, 3, 3) - Math.max(0, 9 - Math.abs(x)) * 0.5) - 0.9 + 0.5 * fbm(x * 0.3, z * 0.3, 4)
  return Math.max(floor, own, crag(x, z, CX, CZ, R0, 30), crag(x, z, BX, BZ, B0, 26))
}

/** A horse and covered wagon with a lantern comes over the bridge once a round, from the toll tower to the gate. */
function wagon(l: Land) {
  const dx = BRX1 - BRX0, dz = BRZ1 - BRZ0, len = Math.hypot(dx, dz)
  const g = new PlaneGeometry(9, 5).translate(0, 1.9, 0)
  const at = new Matrix4().makeRotationY(Math.atan2(-dz, dx)).scale(new Vector3(1.3, 1.3, 1.3)).setPosition(BRX0, TOP + 0.55, BRZ0)
  l.many(g, l.mat({
    blend: true, side: DoubleSide, noAir: true,
    // round of 38 s: 26 on the way, the rest an empty bridge; at second 20 it is half way
    decl: `float wt(){ return mod(uT+31.,38.); }
float cap(vec2 p,vec2 a,vec2 b,float r0,float r1){ vec2 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return length(pa-ba*h)-mix(r0,r1,h); }`,
    place: `float t=wt(); float s=-5.+t*1.7; w.xz+=vec2(${(dx / len).toFixed(4)},${(dz / len).toFixed(4)})*s; if(t>24.5) w.y=-60.;`,
    frag: `float t=wt(), s=-5.+t*1.7; vec2 p=vec2((vU.x-.5)*9.,vU.y*5.-.6); p.y-=.025*abs(sin(t*5.6));
/* the wagon: wheels, bed, canvas tilt, driver */
float d=9.;
for(int i=0;i<2;i++){ vec2 c=vec2(i==0?-2.5:-.7,.55); vec2 q=p-c; float r=length(q), a=atan(q.y,q.x)+s/.55; float rim=abs(r-.5)-.07; float spoke=max(abs(sin(a*4.))*r-.035,r-.5); d=min(d,min(min(rim,spoke),r-.11)); }
d=min(d,max(abs(p.x+1.6)-1.35,abs(p.y-1.02)-.22));
d=min(d,max(length((p-vec2(-1.75,1.2))/vec2(1.12,1.12))-1.,1.2-p.y));
d=min(d,cap(p,vec2(-.28,1.3),vec2(-.18,1.85),.2,.15)); d=min(d,length(p-vec2(-.13,2.1))-.16); d=min(d,cap(p,vec2(-.35,2.24),vec2(.08,2.2),.05,.04));
d=min(d,cap(p,vec2(-.4,.9),vec2(.9,1.05),.05,.05));
/* the horse, walking */
d=min(d,cap(p,vec2(1.05,1.33),vec2(2.05,1.35),.4,.34));
float neck=cap(p,vec2(2.1,1.45),vec2(2.62,2.08),.25,.13); neck=min(neck,cap(p,vec2(2.6,2.14),vec2(3.02,1.82),.15,.085)); neck=min(neck,cap(p,vec2(2.58,2.22),vec2(2.62,2.45),.06,.015)); d=min(d,neck);
d=min(d,cap(p,vec2(.72,1.45),vec2(.4,.72+.06*sin(t*2.8)),.1,.05));
for(int i=0;i<4;i++){ float ph=t*5.6+(i==0?0.:i==1?3.14:i==2?1.57:4.71); float x0=i<2?1.95:1.0; vec2 hip=vec2(x0,1.15), foot=vec2(x0+.24*sin(ph),.06+.16*max(cos(ph),0.)); vec2 knee=mix(hip,foot,.52)+vec2((i<2?.1:-.12)*(.4+max(cos(ph),0.)),0.);
  d=min(d,min(cap(p,hip,knee,.13,.075),cap(p,knee,foot,.072,.055))); }
float aa=fwidth(p.x)*.8; float body=smoothstep(aa,-aa,d);
vec2 lp=p-vec2(.28,1.95+.02*sin(t*5.6+1.)); float fk=1.+(vn(vec2(uT*5.,3.))-.5)*.3;
float lamp=smoothstep(.17,.07,length(lp)); float halo=exp(-dot(lp,lp)*1.5)*fk;
vec3 dark=vec3(.012,.006,.009)+vec3(.16,.055,.014)*exp(-dot(lp,lp)*1.6)*fk+vec3(.2,.075,.03)*smoothstep(-.08,-.01,d)*smoothstep(1.3,2.4,p.y);
float inside=step(p.y,3.)*smoothstep(1.2,1.3,p.y)*smoothstep(.95,.55,length((p-vec2(-1.75,1.2))/vec2(1.12,1.12)));
dark+=vec3(.5,.22,.06)*inside*.12;
c=air(dark,vW)*body; al=body;
vec3 glow=vec3(3.4,1.7,.5)*fk; c=mix(c,glow,lamp); al=max(al,lamp); float h=halo*.55*(1.-al); c=(c*al+vec3(1.6,.75,.2)*h)/max(al+h,.001); al=al+h;
al*=smoothstep(-4.2,-1.,s)*smoothstep(${(len - 0.5).toFixed(1)},${(len - 3.5).toFixed(1)},s)*smoothstep(1.,.85,abs(vU.x*2.-1.)); if(al<.01) discard;`,
  }), [at], { order: 2 })
}

/** A skein of geese going over, high up. */
function geese(l: Land) {
  const M: Matrix4[] = [], r = rand(41)
  for (let i = 0; i < 13; i++) { const k = Math.ceil(i / 2), side = i % 2 ? 1 : -1
    M.push(new Matrix4().makeTranslation(-k * 3.4 + (r() - 0.5) * 1.2, (i ? side * k * 1.15 : 0) + (r() - 0.5) * 0.7, -130 + (r() - 0.5) * 3)) }
  l.many(new PlaneGeometry(3, 2.4), l.mat({
    blend: true, side: DoubleSide, noAir: true,
    // round of 47 s: 27 of them in the air
    decl: 'float gt(){ return mod(uT+37.,47.); }',
    place: 'float t=gt(); w.x+=-90.+t*8.; w.y+=60.+t*.22+sin(uT*.9+sd*30.)*.35; if(t>27.) w.y=-60.;',
    frag: `vec2 p=(vU-.5)*vec2(3.,2.4); float fl=sin(uT*(6.2+vK*.5)+vK*40.);
float d=length(p/vec2(.62,.2))-1.; d*=.2;
vec2 pa=p-vec2(.4,.03), ba=vec2(.62,.1); float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); d=min(d,length(pa-ba*h)-mix(.1,.055,h)); d=min(d,length(p-vec2(1.08,.14))-.09);
d=min(d,max(abs(p.y)-.11*(p.x+1.)*-2.,max(p.x+.5,-.95-p.x)));
float tip=fl*.95+.05, k=clamp(p.y/(abs(tip)<.06?.06:tip),0.,1.); float wx=mix(.08,-.38,k*k), ww=mix(.34,.04,k); float wg=max(abs(p.x-wx)-ww,max(p.y*-sign(tip),p.y*sign(tip)-abs(tip))); d=min(d,wg);
float aa=fwidth(p.x)*.8; al=smoothstep(aa,-aa,d)*.92; if(al<.01) discard; c=air(vec3(.05,.028,.035),vW);`,
  }), M, { order: 2 })
}

/** Evening fires: smoke from the hall chimney and the toll tower, lit from behind. */
function smoke(l: Land) {
  const M: Matrix4[] = []
  for (const [x, y, z] of [[CX, TOP + 14.3, CZ + 5.9], [CX + 6.5, TOP + 26, CZ - 6], [BX - 1, TOP + 13, BZ + 6]]) for (let i = 0; i < 11; i++) M.push(new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeScale(i / 11 + 0.01, 1, 1)))
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, side: DoubleSide, noAir: true,
    place: `float k=length(m[0].xyz), ph=fract(uT/15.+k); vec3 c0=m[3].xyz+vec3(-(ph*ph*9.+ph*2.)+sin(uT*.5+ph*8.)*.5*ph,ph*7.5,sin(ph*6.+m[3].x)*ph);
float z=.45+ph*2.2+sd*.3; vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
w=c0+(rt*position.x+up*position.y)*z; vH=smoothstep(0.,.08,ph)*smoothstep(1.,.3,ph); vK=k*9.+m[3].x;`,
    frag: `vec2 q=vU*2.-1.; float f=fb(q*1.8+vK*3.+vec2(uT*.1,-uT*.18)); al=smoothstep(1.,.2,length(q)+(f-.5)*1.3)*smoothstep(1.,.7,length(q))*vH*.85; if(al<.01) discard; c=mix(vec3(.065,.04,.075),vec3(.95,.55,.3),smoothstep(.3,.8,f)*(.35+.65*vU.x)); c=air(c,vW);`,
  }), M, { order: 5 })
}

const scene: Build = {
  look: {
    sun: [0.42, 0.15, -0.9], sunCol: '#ffa854', sunPow: 3.6, disc: 0.04, glow: '#ff9c4c', glowPow: 0.72,
    top: '#22405f', mid: '#8b7183', hor: '#f3b278', sky: '#7482bc', ground: '#4c3a4c', amb: 0.78,
    haze: [0.0026, 0.026, 4, 0.93], clouds: 0.56, cloudCol: '#ffc28a', cloudDark: '#5c4a6c', cloudScale: 1.05,
    exposure: 0.98, dark: '#1e2448', light: '#ffd29c', tint: 0.34, sat: 1.08, contrast: 1.34, bloom: 0.45, rays: 0.4, vignette: 0.45,
  },
  shot: { from: [0, 35, 6], to: [1.5, 36.5, -100], fov: 40, sway: [0.45, 0.14, 0.2] },
  make(l) {
    const r = rand(23)
    l.sky()
    l.sea(1.1, { deep: '#1a2c3c', wave: 0.3, scale: 0.6, glint: 0.8 })

    // ---- land
    const stoneland = rock(l, { rock: '#97807a', dark: '#2a2030', grow: '#48541f', growAt: 0.7, scale: 0.6, bump: 3, rim: 0.7, extra: 'c*=.76+.3*smoothstep(.3,.7,vn(vec2(vW.y*.9+fb(vW.xz*.3)*6.,vW.x*.2)))+.35*smoothstep(.35,.75,vn(vec2((vW.x+vW.z*.7)*1.3,vW.y*.13))); c=mix(c,c*vec3(.34,.55,.45),smoothstep(11.,5.,vW.y)*smoothstep(.35,.6,fb(vW.xz*.045)+.12));' })
    l.add(field(-110, 90, -175, -40, l.q ? 380 : 200, l.q ? 270 : 140, H), stoneland, undefined, { cast: true })
    l.add(field(-60, 60, -40, 9, l.q ? 200 : 110, l.q ? 110 : 60, H), stoneland, undefined, { cast: true })
    l.add(field(-340, 340, -330, -174.9, 150, 40, H), stoneland)
    for (const s of [-1, 1]) l.add(field(s < 0 ? -340 : 89.9, s < 0 ? -109.9 : 340, -175, -40, 60, 40, H), stoneland)
    const hills = wooded(l, 2, { forest: '#23332c', forest2: '#4a4a2a', rock: '#7a6670', cliff: 0.62 })
    range(l, hills, { x0: -520, x1: 560, z: -420, depth: 95, high: 46, base: -2, seed: 3.1, nx: 300, nz: 50 })
    const blue = rock(l, { rock: '#6a5c78', dark: '#30284a', snow: '#f0c8b8', snowAt: 92, scale: 0.025, bump: 2.2, rim: 0.3 })
    range(l, blue, { x0: -900, x1: 950, z: -850, depth: 160, high: 112, base: -5, seed: 6.4, nx: 320, nz: 46 })
    range(l, blue, { x0: -1600, x1: 1600, z: -1700, depth: 300, high: 260, base: -10, seed: 2.7, nx: 300, nz: 40 })

    const crags: Matrix4[] = []
    for (const [cx, cz, r0, reach] of [[CX, CZ, R0, 30], [BX, BZ, B0, 26]]) for (let i = 0, t = 0; i < l.n(260) && t < 3000; t++) {
      const a = r() * 6.283, d = r0 + 1.5 + r() ** 1.3 * reach * 0.8, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, y = H(x, z), size = 0.6 + r() * r() * 2.4
      // never up against the plateau or between the bridge piers
      const along = ((x - BRX0) * (BRX1 - BRX0) + (z - BRZ0) * (BRZ1 - BRZ0)) / ((BRX1 - BRX0) ** 2 + (BRZ1 - BRZ0) ** 2), off = Math.hypot(x - BRX0 - (BRX1 - BRX0) * along, z - BRZ0 - (BRZ1 - BRZ0) * along)
      if (y < 3 || y > TOP - size * 2 || (along > -0.1 && along < 1.1 && off < 5)) continue
      crags.push(place([x, y - size * 0.2, z], r() * 6.28, [size * 0.8, size * (1 + r() * 1.1), size * 0.8], new Vector3(Math.cos(a) * 0.15, 1, Math.sin(a) * 0.15))); i++
    }
    l.many(boulder(9, 0.85, 14), rock(l, { rock: '#8a746e', dark: '#2a2030', scale: 0.9, bump: 2.6, rim: 0.7 }), crags, { cast: true })

    // ---- the castle. Everything stands within R0 of the middle of the crag, where the ground is exactly TOP.
    const S: Part[] = [], R: Part[] = [], W: Part[] = []
    const STONE = ['#b09a86', '#a48e7e', '#bba590'], SLATE = '#3c3a52', TILE = '#6a2f2c'
    const at = (x: number, y: number, z: number): V3 => [CX + x, TOP + y, CZ + z]
    const block = (w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0, c = STONE[r() * 3 | 0]) => S.push({ g: box(w, h, d), c, at: at(x, y, z), turn: [0, yaw, 0] })
    const win = (x: number, y: number, z: number, yaw: number, w = 0.55, h = 1.15, lit = r() < 0.7) => {
      W.push({ g: box(w, h, 0.12), c: lit ? '#ffb050' : '#141018', at: at(x, y, z), turn: [0, yaw, 0] })
      const sx = Math.sin(yaw), cz = Math.cos(yaw)
      block(w + 0.4, 0.2, 0.34, x + sx * 0.07, y - h / 2 - 0.08, z + cz * 0.07, yaw, '#c8b098'); block(w + 0.34, 0.24, 0.28, x + sx * 0.05, y + h / 2 + 0.1, z + cz * 0.05, yaw, '#c8b098')
    }
    const merlons = (ax: number, az: number, bx: number, bz: number, y: number) => {
      const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax), n = Math.floor(len / 1.5)
      for (let i = 0; i < n; i++) { const t = (i + 0.5) / n; block(0.8, 0.9, 0.5, ax + (bx - ax) * t, y + 0.45, az + (bz - az) * t, yaw) }
    }
    const flags: V3[] = []
    /** A round tower: battered foot, corbelled head, cone roof that overhangs, windows up the side. */
    const tower = (x: number, z: number, rad: number, high: number, roof: number, slate = SLATE, flag = false) => {
      S.push({ g: rod(rad, rad * 1.18, 6, 24), c: '#94807a', at: at(x, -1, z) }, { g: rod(rad, rad, high, 24), c: STONE[0], at: at(x, high / 2, z) })
      S.push({ g: rod(rad + 0.55, rad, 0.9, 24), c: '#8a766c', at: at(x, high + 0.45, z) }, { g: rod(rad + 0.55, rad + 0.55, 1.3, 24), c: STONE[2], at: at(x, high + 1.55, z) })
      R.push({ g: new ConeGeometry(rad + 1.05, roof, 24, 4, true), c: slate, at: at(x, high + 2.2 + roof / 2, z) })
      S.push({ g: rod(0.07, 0.11, 2.2, 6), c: '#d0a050', at: at(x, high + 2.2 + roof + 0.9, z) })
      if (flag) flags.push(at(x, high + 2.2 + roof + 1.7, z))
      for (let y = 4.5, i = 0; y < high - 1.5; y += 3.3, i++) { const a = 1.75 + Math.sin(i * 2.4 + x) * 0.75; win(x + Math.cos(a) * rad, y, z + Math.sin(a) * rad, Math.PI / 2 - a) }
      for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + 0.35; win(x + Math.cos(a) * (rad + 0.55), high + 1.55, z + Math.sin(a) * (rad + 0.55), Math.PI / 2 - a, 0.35, 0.6, r() < 0.3) }
    }
    const gable = (w: number, h: number, d: number) => { const s = new Shape(); s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(0, h); const g = new ExtrudeGeometry(s, { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); return g }

    // curtain wall round the edge, with a walk and battlements
    const corner = [138, 196, 250, 305, 2, 55, 108].map(a => [Math.cos(a * Math.PI / 180) * 19.5, Math.sin(a * Math.PI / 180) * 19.5] as const)
    corner.forEach(([ax, az], i) => {
      const [bx, bz] = corner[(i + 1) % corner.length], len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(-(bz - az), bx - ax), mx = (ax + bx) / 2, mz = (az + bz) / 2
      block(len, 10.5, 1.5, mx, 2.25, mz, yaw, STONE[1]); block(len, 0.35, 2, mx, 7.4, mz, yaw, '#8a766c')
      const nl = Math.hypot(mx, mz), ox = mx / nl * 0.72, oz = mz / nl * 0.72
      merlons(ax + ox, az + oz, bx + ox, bz + oz, 7.55)
      if (i) for (let k = 1; k < 4; k++) win(ax + (bx - ax) * k / 4 + mx / nl * 0.76, 4.6, az + (bz - az) * k / 4 + mz / nl * 0.76, Math.atan2(mx, mz), 0.25, 0.9, r() < 0.25)
      if (i) tower(ax, az, 2.7, 10.5 + (i % 3) * 1.6, 5.4 + (i % 2), i % 3 === 1 ? TILE : SLATE, i === 3)
    })
    // gatehouse on the side of the bridge: two towers, a pointed arch, oak doors at road level
    const ga = Math.atan2(BRZ1 - CZ, BRX1 - CX), gx = Math.cos(ga), gz = Math.sin(ga), gyaw = Math.PI / 2 - ga, px = -gz, pz = gx
    const G = (out: number, along: number) => [gx * out + px * along, gz * out + pz * along] as const
    for (const s of [-1, 1]) { const [x, z] = G(20.2, s * 3.9); tower(x, z, 2.2, 11.5, 5, TILE, s > 0) }
    { const [x, z] = G(19.6, 0); block(6, 6, 2.6, x, 8, z, gyaw); block(6.4, 0.4, 3, x, 11.2, z, gyaw, '#8a766c'); R.push({ g: gable(6.4, 2.8, 3.6), c: TILE, at: at(x, 11.4, z), turn: [0, gyaw, 0] })
      for (const s of [-1, 1]) { const [a, b] = G(19.6, s * 2.45); block(1.2, 5, 2.6, a, 2.5, b, gyaw) }
      const arch = new Shape(); arch.moveTo(-1.75, 0); arch.lineTo(1.75, 0); arch.lineTo(1.75, 2.9); arch.quadraticCurveTo(1.6, 4.4, 0, 5); arch.quadraticCurveTo(-1.6, 4.4, -1.75, 2.9)
      const door = new ExtrudeGeometry(arch, { depth: 0.25, bevelEnabled: false }); const [a, b] = G(20.0, 0); S.push({ g: door, c: '#3a2416', at: at(a, 0, b), turn: [0, gyaw, 0] })
      for (const s of [-1.2, -0.6, 0, 0.6, 1.2]) { const [c, d] = G(20.28, s); block(0.07, 4.1 - Math.abs(s) * 0.6, 0.06, c, (4.1 - Math.abs(s) * 0.6) / 2, d, gyaw, '#171010') }
      for (const s of [-2.3, 2.3]) { const [c, d] = G(21.05, s); W.push({ g: box(0.28, 0.5, 0.28), c: '#ffa040', at: at(c, 3.4, d), turn: [0, gyaw, 0] }); block(0.1, 0.1, 0.6, c - gx * 0.25, 3.75, d - gz * 0.25, gyaw, '#171010') }
      for (const s of [-1.6, 0, 1.6]) { const [c, d] = G(20.95, s); win(c, 8.2, d, gyaw, 0.5, 1, true) } }
    // the keep with four corner turrets and a steep hip roof
    { const x = 4, z = -4, w = 12, d = 10, h = 20
      block(w, h, d, x, h / 2, z); block(w + 0.8, 0.5, d + 0.8, x, h + 0.25, z, 0, '#8a766c'); block(w + 0.5, 0.35, d + 0.5, x, 8, z, 0, '#8a766c')
      const hip = new ConeGeometry(Math.SQRT1_2, 1, 4, 5, true); hip.rotateY(Math.PI / 4); hip.scale(w + 1, 9, d + 1); R.push({ g: hip.toNonIndexed(), c: SLATE, at: at(x, h + 5, z) })
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const tx = x + sx * w / 2, tz = z + sz * d / 2
        S.push({ g: rod(1.35, 0.5, 2.6, 14), c: '#8a766c', at: at(tx, h - 4.3, tz) }, { g: rod(1.35, 1.35, 6.2, 14), c: STONE[2], at: at(tx, h + 0.1, tz) }); R.push({ g: new ConeGeometry(1.75, 4.6, 14, 3, true), c: SLATE, at: at(tx, h + 5.5, tz) })
        if (sz > 0) win(tx, h + 1, tz + 1.35, 0, 0.45, 0.9) }
      for (const y of [11, 14.6, 17.8]) for (const u of [-3.4, -1.1, 1.1, 3.4]) { win(x + u, y, z + d / 2 + 0.02, 0); if (Math.abs(u) > 3) { win(x - w / 2 - 0.02, y, z + u * 0.8, -Math.PI / 2); win(x + w / 2 + 0.02, y, z + u * 0.8, Math.PI / 2) } }
      S.push({ g: rod(0.09, 0.13, 3, 6), c: '#d0a050', at: at(x, h + 10.6, z) }); flags.push(at(x, h + 11.8, z)) }
    // the tall watch tower and the great hall
    tower(-8, -7, 2.9, 25, 9, SLATE, true)
    tower(12.5, 0, 2.3, 18, 7, SLATE)
    { const x = -4, z = 6.5, w = 13, d = 7, h = 9
      block(w, h, d, x, h / 2, z, 0.12); R.push({ g: gable(w + 0.9, 4.6, d + 1.1), c: TILE, at: at(x, h, z), turn: [0, 0.12, 0] })
      const c = Math.cos(0.12), s = Math.sin(0.12)
      for (let i = -2; i <= 2; i++) { const u = i * 2.4, v = d / 2 + 0.03; win(x + u * c + v * s, 5.6, z - u * s + v * c, 0.12, 0.8, 2.2, true) ; if (i) win(x + u * c + v * s, 2.1, z - u * s + v * c, 0.12, 0.6, 1) }
      block(0.9, 3.4, 0.9, x + 4, h + 3.4, z - 0.6, 0.12) }

    // ---- the bridge: one wall of stone with three arches, its piers reaching down into the ground
    const A = new Vector3(BRX0, TOP, BRZ0), B = new Vector3(BRX1, TOP, BRZ1), span = B.clone().sub(A), len = span.length(), byaw = Math.atan2(-span.z, span.x), WIDE = 4.6
    const ground = (s: number) => { let low = 1e9; for (const v of [-WIDE / 2, 0, WIDE / 2]) for (const u of [-1.6, 0, 1.6]) { const x = A.x + span.x * (s + u) / len - span.z * v / len, z = A.z + span.z * (s + u) / len + span.x * v / len; low = Math.min(low, H(x, z)) } return low - 1.5 }
    const piers = [0, len * 0.34, len * 0.67, len], PW = 1.7, deck = -0.02
    const side = new Shape(); side.moveTo(-1, TOP + deck)
    side.lineTo(-1, ground(0))
    piers.forEach((s, i) => {
      if (i === piers.length - 1) return
      const a = s + PW, b = piers[i + 1] - PW, rad = (b - a) / 2, spring = TOP - 2.6 - rad
      side.lineTo(a, ground(s)); side.lineTo(a, spring); side.absarc((a + b) / 2, spring, rad, Math.PI, 0, true); side.lineTo(b, ground(piers[i + 1]))
    })
    side.lineTo(len + 1, ground(len)); side.lineTo(len + 1, TOP + deck)
    const wallG = new ExtrudeGeometry(side, { depth: WIDE, bevelEnabled: false, curveSegments: 20 }); wallG.translate(0, 0, -WIDE / 2)
    const on = (s: number, v: number, y: number): V3 => [A.x + span.x * s / len - span.z * v / len, y, A.z + span.z * s / len + span.x * v / len]
    S.push({ g: wallG, c: '#a89280', at: [A.x, 0, A.z], turn: [0, byaw, 0] })
    for (const v of [-WIDE / 2 + 0.15, WIDE / 2 - 0.15]) { S.push({ g: box(len + 2, 0.9, 0.4), c: '#b8a290', at: on(len / 2, v, TOP + 0.4), turn: [0, byaw, 0] }, { g: box(len + 2, 0.3, 0.7), c: '#8a766c', at: on(len / 2, v * 1.06, TOP - 0.2), turn: [0, byaw, 0] })
      for (let s = 1; s < len; s += 3.6) S.push({ g: box(0.55, 0.5, 0.55), c: '#c0aa98', at: on(s, v, TOP + 1.05), turn: [0, byaw, 0] }) }
    // cutwaters on the piers, lamps on posts
    for (const s of [piers[1], piers[2]]) for (const v of [-1, 1]) { const g0 = ground(s), ht = TOP - 6 - g0; S.push({ g: rod(0.5, 1.5, ht, 4), c: '#94807a', at: on(s, v * (WIDE / 2 + 0.2), g0 + ht / 2), turn: [0, byaw, 0] }) }
    for (const s of [len * 0.17, len * 0.5, len * 0.84]) { const p = on(s, -WIDE / 2 + 0.2, TOP + 2); S.push({ g: rod(0.07, 0.09, 2.6, 6), c: '#171010', at: p }); W.push({ g: box(0.34, 0.45, 0.34), c: '#ffa840', at: [p[0], p[1] + 1.5, p[2]] }); R.push({ g: new ConeGeometry(0.4, 0.35, 4), c: '#20182a', at: [p[0], p[1] + 1.9, p[2]] }) }

    // the far end of the bridge: a small toll tower on the other crag
    S.push({ g: rod(2.4, 2.7, 9, 18), c: STONE[1], at: [BX - 1, TOP + 3.5, BZ + 6] }); R.push({ g: new ConeGeometry(3.3, 5, 18, 3, true), c: TILE, at: [BX - 1, TOP + 10.5, BZ + 6] })
    for (const [a, y] of [[1.0, 3], [0.6, 6], [1.5, 6]]) W.push({ g: box(0.5, 0.9, 0.12), c: '#ffb050', at: [BX - 1 + Math.cos(a) * 2.5, TOP + y, BZ + 6 + Math.sin(a) * 2.5], turn: [0, Math.PI / 2 - a, 0] })

    const masonry = l.mat({
      colors: true, side: DoubleSide,
      frag: `vec2 q=vec2(vW.x*.8+vW.z*.62,vW.y); float row=floor(q.y*1.9); vec2 b=vec2(q.x*1.05+h21(vec2(row,3.))*7.,q.y*1.9); vec2 f=fract(b); float joint=step(.05,f.x)*step(.09,f.y);
float a=fb(q*.22), d=fb(q*2.6); c=vC*(.72+.45*h21(floor(b)))*(.7+.6*d)*mix(.62,1.,mix(1.,joint,1.-abs(n.y)));
c*=1.-.45*smoothstep(.52,.8,fb(vec2(q.x*.9,q.y*.09)))*(1.-abs(n.y)); c=mix(c,vec3(.05,.07,.02),smoothstep(.62,.82,a+d*.2)*smoothstep(8.,0.,vW.y-${TOP.toFixed(1)})*.6);
c=lit(c,bend(n,q*1.6,.9),vW,0.,1.1);`,
    })
    l.add(solid(S), masonry, undefined, { cast: true })
    const slates = l.mat({
      colors: true, side: DoubleSide,
      frag: `float row=vW.y*2.6; vec2 q=vec2((vW.x+vW.z)*2.4+step(.5,fract(row*.5))*.5,row); float t=h21(floor(q)); c=vC*(.65+.7*t)*mix(.6,1.,step(.14,fract(row))); c=lit(c,n,vW,0.,1.5);`,
    })
    l.add(solid(R), slates, undefined, { cast: true })
    l.add(solid(W), l.mat({ colors: true, side: DoubleSide, frag: 'float lit_=step(.3,vC.r); c=vC*mix(1.,2.6+.25*sin(uT*3.+vW.x*4.+vW.y*7.)*vn(vec2(uT*2.,vW.x)),lit_);' }))
    // pennants in the wind
    const tri = new BufferGeometry(); { const P: number[] = [], U: number[] = [], N = 10; for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N, ha = 0.55 * (1 - a), hb = 0.55 * (1 - b)
      P.push(a * 3.6, ha, 0, a * 3.6, -ha, 0, b * 3.6, hb, 0, b * 3.6, hb, 0, a * 3.6, -ha, 0, b * 3.6, -hb, 0); U.push(a, 0, a, 0, b, 0, b, 0, a, 0, b, 0) }
      tri.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); tri.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); tri.computeVertexNormals() }
    const cloth = l.mat({ side: DoubleSide, shape: 'p.z+=sin(p.x*2.2-uT*4.+sd*20.)*.3*uv.x; p.y+=sin(p.x*1.7-uT*3.1+sd*9.)*.14*uv.x-uv.x*uv.x*.35;', frag: 'c=lit(vec3(.45,.03,.03),n,vW,.7,.4);' })
    l.many(tri, cloth, flags.map(p => place(p, -0.25, 1)))

    // ---- woods in the valley and on the slopes, dark against the fog
    const pine = fir(7, 11, 8), green = needles(l, '#2c4a34', '#0c1a1c', { rim: 1.2 })
    const woods = []
    for (let i = 0, t = 0; i < l.n(1100) && t < 9000; t++) {
      const x = -190 + r() * 380, z = -30 - r() * r() * 250, y = H(x, z)
      const steep = Math.abs(H(x + 1, z) - H(x - 1, z)) + Math.abs(H(x, z + 1) - H(x, z - 1))
      if (y < 1.8 || y > 24 || steep > 2.4 || fbm(x * 0.03 + 5, z * 0.03, 3) < -0.12 || Math.hypot(x - CX, z - CZ) < 26) continue
      const tall = 3.2 + r() * 4.6; woods.push(place([x, y - 0.4, z], r() * 6.28, [tall * 0.95, tall, tall * 0.95])); i++
    }
    l.many(pine, green, woods, { cast: true })
    // two old pines and rocks frame the view
    const framePine = fir(3, 30, 15)
    l.many(framePine, needles(l, '#31492a', '#080f10', { rim: 1.8 }), ([[-15, -19, 16], [-11.8, -22, 10.5], [-19, -23, 14], [-9.5, -25, 6.5], [15.5, -18, 13], [18.5, -21, 17], [12.5, -20, 7.5]] as const).map(([x, z, t]) => place([x, H(x, z) - 0.5, z], x, [t, t, t])), { cast: true })
    const stone = rock(l, { rock: '#8c786e', dark: '#2a2230', grow: '#4a4a1c', growAt: 0.8, scale: 1.6, bump: 1.6, rim: 1 })
    l.many(boulder(5, 0.7, 24), stone, ([[-7.6, -9, 1.7], [-6, -8, 0.8], [8.6, -10, 1.9], [6.8, -8.5, 0.7], [11, -14, 1.2], [-11, -13, 1.4], [1.5, -13, 0.6]] as const).map(([x, z, s]) => place([x, H(x, z) + s * 0.15, z], s * 5, s)), { cast: true })
    grass(l, 30000, { root: '#1c1a08', tip: '#b08a2c', dry: '#8a4a14', tall: 0.55, wide: 0.02 }, { near: 4, far: 30, h: H, seed: 9, power: 1.2, ok: (x, z) => H(x, z) > 22 })
    plumes(l, 170, { stalk: '#7a5a2a', head: '#ffcf8a', tall: 1.15 }, { near: 6, far: 26, h: H, seed: 14, power: 1, ok: (x, z) => H(x, z) > 23 && Math.abs(x) > 3 + 2 * fbm(z, x, 2) })

    mist(l, [{ at: [CX + 4, 7, CZ + 40], w: 90, h: 13, a: 0.75 }, { at: [-55, 6, -56], w: 100, h: 12, a: 0.65 }, { at: [70, 8, -108], w: 100, h: 18, a: 0.8 }, { at: [-20, 9, -135], w: 130, h: 22, a: 0.85 }, { at: [0, 9, -205], w: 380, h: 30, a: 0.85 }, { at: [120, 12, -310], w: 520, h: 42, a: 0.8 }, { at: [-160, 12, -320], w: 520, h: 40, a: 0.8 }, { at: [0, 24, -600], w: 1400, h: 80, a: 0.75 }], '#e6a98c')

    // rooks round the towers
    const wing = new BufferGeometry(); wing.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -0.12, -1.3, 0, 0.12, 0, 0, 0.15, 0, 0, -0.12, 0, 0, 0.15, 1.3, 0, 0.12]), 3)); wing.computeVertexNormals()
    const bird = l.mat({ side: DoubleSide, shape: 'p.y+=abs(p.x)*sin(uT*5.5+sd*40.)*.55;', place: 'w.x+=sin(uT*.13+sd*7.)*8.; w.z+=cos(uT*.13+sd*7.)*4.; w.y+=sin(uT*.31+sd*30.)*1.2;', frag: 'c=vec3(.02,.014,.022);' })
    l.many(wing, bird, Array.from({ length: 14 }, () => place([CX - 26 + r() * 22, TOP + 24 + r() * 10, CZ - 5 + r() * 14], 1.2 + r() * 0.8, 0.45 + r() * 0.3)))

    wagon(l)
    geese(l)
    smoke(l)

    l.shadow([CX - 10, 18, CZ + 6], 52)
    flakes(l, 140, { kind: 'mote', a: '#ffc070', box: [26, 9, 24], at: [0, 34, -12], size: 0.022, fall: 0.02, drift: 0.2, power: 0.9 })
    flakes(l, 70, { kind: 'leaf', a: '#c86a18', b: '#7a2a10', box: [24, 9, 16], at: [0, 34, -10], size: 0.06, fall: 0.4, drift: 0.8 })
  },
}
export default scene
