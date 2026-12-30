// Neon: a rainy night on a canal in a future city, seen from a bridge. Towers on stone quays, a few big neon shapes, wet mirrors.
import { BufferGeometry, Color, DoubleSide, Matrix4, PlaneGeometry, TorusGeometry, Vector4, type ShaderMaterial } from 'three'
import { box, rand, rgb, rod, solid, type Build, type Land, type Part, type V3 } from '../kit'
import { flakes, mist } from '../plants'

const QUAY = 1.4, STOREY = 3
const PINK = '#ff2fa8', CYAN = '#22d8ff', AMBER = '#ffb25a'

/** The big signs; their light falls on walls, quays and water: place, reach, colour, strength. */
const LIGHTS: [number, number, number, number, string, number][] = [
  [-19, 13, -46, 17, PINK, 1.1], [19, 24, -62, 22, CYAN, 1.0], [11, 62, -250, 45, PINK, 1.3], [-22, 20, -118, 26, CYAN, 1.0],
  [-12, 4, -30, 9, AMBER, 0.8], [13, 4, -52, 9, AMBER, 0.8], [0, 10, -250, 60, '#8a4cff', 0.7], [20, 7, -30, 10, PINK, 0.7],
]
const spill = () => ({
  uLp: { value: LIGHTS.map(l => new Vector4(l[0], l[1], l[2], l[3])) },
  uLc: { value: LIGHTS.map(l => rgb(l[4], l[5])) },
})
const SPILL_DECL = `uniform vec4 uLp[${LIGHTS.length}]; uniform vec3 uLc[${LIGHTS.length}];`
/** Adds the signs' light to `add` for a surface with normal `n`. */
const SPILL = `vec3 add=vec3(0.); for(int i=0;i<${LIGHTS.length};i++){ vec3 to=uLp[i].xyz-vW; float r=length(to)/uLp[i].w; add+=uLc[i]*(.25+.75*max(dot(n,normalize(to)),0.))/(1.+r*r*r*r*2.); }`

/** Walls with storeys of windows, some lit; wet concrete, the signs' colours on it. */
const facade = (l: Land) => l.mat({
  colors: true, uniforms: spill(), decl: SPILL_DECL,
  frag: /* glsl */`float side=step(abs(n.y),.5); float u=abs(n.x)>.5?vW.z:vW.x;
vec2 cell=vec2(u/1.9,(vW.y-${QUAY.toFixed(1)})/${STOREY.toFixed(1)}); vec2 id=floor(cell), f=fract(cell); vec2 w=fwidth(cell)+.002;
float house=h21(floor(vC.xy*4000.)+vec2(abs(n.x)*7.,0.));
float wx=smoothstep(.16-w.x,.16+w.x,f.x)-smoothstep(.84-w.x,.84+w.x,f.x), wy=smoothstep(.3-w.y,.3+w.y,f.y)-smoothstep(.84-w.y,.84+w.y,f.y);
float far=smoothstep(.25,.7,max(w.x,w.y));
side*=step(.5,id.y); // the ground floor has its own doors and shop fronts
float glass=mix(wx*wy,.37,far)*side;
float k=h21(id+house*91.), row=h21(vec2(id.y,house*37.));
float on=step(.74-.2*step(.8,row),k);
// here and there somebody comes home or goes to bed
if(h21(id*3.1+house*7.)>.9) on=step(.5,fract(uT/(17.+29.*h21(id+house*3.))+h21(id*2.3)));
vec3 warm=mix(vec3(1.,.55,.22),vec3(.55,.78,1.),step(.62,h21(id*1.7+house*13.)));
float blind=.55+.45*step(h21(id+4.)*.6+.3,1.-f.y);
float people=.75+.25*vn(vec2(u*2.3,vW.y*1.7));
vec3 V=normalize(cameraPosition-vW);
float streak=fb(vec2(u*1.3,vW.y*.12));
c=vC*(.55+.6*streak)*(1.-.35*step(f.y,.08)*side);
${SPILL}
c=c*(uAmb+uSunC*max(dot(n,uSun),0.))+add*c*3.2+add*.012*(.4+streak);
vec3 pane=skyBase(reflect(-V,n))*.35+add*.05+vec3(.004,.006,.012);
vec3 room=warm*(.45+1.1*h21(id+house*5.))*blind*people;
c=mix(c,pane,glass);
c+=room*mix(on*wx*wy,.085,far)*side;`,
})

/** Stone, metal, roofs: the parts without windows. */
const trim = (l: Land) => l.mat({
  colors: true, uniforms: spill(), decl: SPILL_DECL,
  frag: `float a=fb(vec2(vW.x+vW.z,vW.y*2.)*.9); c=vC*(.6+.75*a); vec3 V=normalize(cameraPosition-vW); ${SPILL}
float wet=.25+.75*smoothstep(.45,.75,fb(vW.xz*.35))*step(.8,n.y);
c=c*(uAmb+uSunC*max(dot(n,uSun),0.))+add*c*3.2+add*.015*step(.8,n.y)*wet;
c+=skyBase(reflect(-V,n))*wet*pow(1.-max(dot(n,V),0.),4.)*.6;`,
})

type Kit = { walls: Part[]; stone: Part[]; glow: Part[] }
const at = (g: BufferGeometry, c: string, x: number, y: number, z: number, turn?: V3): Part => ({ g, c, at: [x, y, z], turn })

/** One house or tower standing on the quay: blocks stepping back, a ledge on every step, a parapet and things on the roof. */
function tower(k: Kit, r: () => number, x: number, z: number, w: number, d: number, floors: number, steps = 1) {
  const tint = new Color().setHSL(0.6 + r() * 0.1, 0.18 + r() * 0.15, 0.1 + r() * 0.09).getStyle()
  let y = QUAY, W = w, D = d
  for (let s = 0; s < steps; s++) {
    const n = s === steps - 1 ? floors - Math.round(floors * 0.55) * (steps > 1 ? 1 : 0) : Math.round((floors * 0.55) / (steps - 1)), H = Math.max(2, n) * STOREY
    k.walls.push(at(box(W, H, D), tint, x, y + H / 2, z))
    // upright piers at the corners and a ledge that closes the block
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.stone.push(at(box(0.45, H, 0.45), '#1c2030', x + sx * (W / 2), y + H / 2, z + sz * (D / 2)))
    for (let f = 4; f < n; f += 4) k.stone.push(at(box(W + 0.5, 0.22, D + 0.5), '#2a3044', x, y + f * STOREY, z))
    y += H
    k.stone.push(at(box(W + 0.9, 0.4, D + 0.9), '#30364a', x, y + 0.2, z))
    for (const [ex, ez, ew, ed] of [[0, D / 2, W, 0.25], [0, -D / 2, W, 0.25], [W / 2, 0, 0.25, D], [-W / 2, 0, 0.25, D]]) k.stone.push(at(box(ew, 1.1, ed), '#262b3c', x + ex, y + 0.9, z + ez))
    y += 0.4
    if (s < steps - 1) { W *= 0.74; D *= 0.74 }
  }
  // roof: plant rooms, a water tank on legs, a mast with a warning light
  k.stone.push(at(box(W * 0.35, 2.2, D * 0.35), '#232838', x - W * 0.18, y + 1.1, z + D * 0.1), at(box(W * 0.2, 1, D * 0.25), '#2c3244', x + W * 0.24, y + 0.5, z - D * 0.2))
  if (r() < 0.6) {
    k.stone.push(at(rod(1.1, 1.1, 2.2, 14), '#2e2a34', x + W * 0.2, y + 2.4, z + D * 0.2), at(rod(0.05, 1.2, 0.7, 14), '#242230', x + W * 0.2, y + 3.85, z + D * 0.2))
    for (const sx of [-0.7, 0.7]) for (const sz of [-0.7, 0.7]) k.stone.push(at(box(0.14, 1.4, 0.14), '#1a1c26', x + W * 0.2 + sx, y + 0.65, z + D * 0.2 + sz))
  }
  const mast = 3 + r() * floors * 0.5
  k.stone.push(at(rod(0.06, 0.16, mast, 6), '#2a2e3e', x - W * 0.18, y + 2.2 + mast / 2, z + D * 0.1))
  k.glow.push(at(box(0.3, 0.3, 0.3), '#ff2a30', x - W * 0.18, y + 2.3 + mast, z + D * 0.1))
}

/** Ground floor on the side facing the canal: doors a person fits through, lit shop fronts, a canopy. */
function front(k: Kit, r: () => number, side: number, x: number, z: number, d: number) {
  const face = x - side * 0.06
  for (let o = -d / 2 + 1.2; o < d / 2 - 1.4; o += 3.2) {
    const door = r() < 0.3
    if (door) {
      k.stone.push(at(box(0.14, 2.3, 1.3), '#3a4056', face, QUAY + 1.15, z + o))
      k.glow.push(at(box(0.06, 2.1, 1), '#3a2415', face - side * 0.08, QUAY + 1.05, z + o))
    } else {
      const c = r() < 0.55 ? '#b8743a' : r() < 0.5 ? '#2f8b9c' : '#9c3a72'
      k.glow.push(at(box(0.08, 1.9, 2.4), c, face, QUAY + 1.35, z + o + 0.4))
      for (let m = -1.2; m <= 1.2; m += 0.8) k.stone.push(at(box(0.14, 1.96, 0.08), '#141622', face - side * 0.04, QUAY + 1.35, z + o + 0.4 + m))
    }
  }
  k.stone.push(at(box(1.5, 0.14, d - 0.6), '#262a3a', x - side * 0.75, QUAY + 2.75, z))
}

/** Neon tube shapes in a metal frame, fixed to a wall by arms. Glowing colour, no letters. */
function signs(l: Land, k: Kit) {
  const tube = (g: BufferGeometry, c: string, x: number, y: number, z: number, turn?: V3) => k.glow.push({ g, c, at: [x, y, z], turn })
  const arm = (x0: number, x1: number, y: number, z: number) => k.stone.push(at(box(Math.abs(x1 - x0), 0.16, 0.16), '#12141e', (x0 + x1) / 2, y, z))
  // left: a tall magenta blade with cyan bars, hanging out from the house wall
  k.stone.push(at(box(3.2, 9.4, 0.4), '#0c0d16', -17.6, 12.5, -46))
  arm(-20, -16, 16.6, -46.3); arm(-20, -16, 8.4, -46.3)
  for (const x of [-19.0, -16.2]) tube(box(0.2, 9, 0.12), PINK, x, 12.5, -45.72)
  for (const y of [8, 17]) tube(box(3, 0.2, 0.12), PINK, -17.6, y, -45.72)
  tube(new TorusGeometry(0.85, 0.13, 8, 40), CYAN, -17.6, 15, -45.7)
  for (let i = 0; i < 4; i++) tube(box(1.9 - (i % 2) * 0.6, 0.34, 0.1), i % 2 ? PINK : CYAN, -17.6, 9.3 + i * 1.05, -45.7)
  // right: a great cyan ring over a triangle
  k.stone.push(at(box(8, 8, 0.4), '#0c0d16', 16.4, 24, -62.3))
  arm(12.4, 20, 27.6, -62.6); arm(12.4, 20, 20.4, -62.6)
  tube(new TorusGeometry(3.3, 0.2, 10, 90), CYAN, 16.4, 24, -62)
  tube(new TorusGeometry(2.3, 0.1, 8, 70), PINK, 16.4, 24, -62)
  for (let i = 0; i < 3; i++) { const a = i * 2.0944 + 1.5708, b = a + 2.0944, p = [Math.cos(a) * 1.7, Math.sin(a) * 1.7], q = [Math.cos(b) * 1.7, Math.sin(b) * 1.7]; tube(box(Math.hypot(q[0] - p[0], q[1] - p[1]), 0.16, 0.1), CYAN, 16.4 + (p[0] + q[0]) / 2, 24 + (p[1] + q[1]) / 2, -61.95, [0, 0, Math.atan2(q[1] - p[1], q[0] - p[0])]) }
  // on the far tower: rings of light around its storeys and a tall strip
  for (let i = 0; i < 3; i++) tube(box(12.9, 0.55, 0.2), PINK, 11, 58 + i * 2.6, -255.4)
  tube(box(0.6, 30, 0.2), CYAN, 6, 20, -253.3)
  // left middle: stacked cyan squares
  k.stone.push(at(box(4, 12, 0.4), '#0c0d16', -18.4, 20, -118.3))
  arm(-20, -16.4, 25, -118.5); arm(-20, -16.4, 15, -118.5)
  for (let i = 0; i < 3; i++) for (const [dx, dy, w, h] of [[0, 1.4, 3, 0.2], [0, -1.4, 3, 0.2], [-1.4, 0, 0.2, 3], [1.4, 0, 0.2, 3]]) tube(box(w, h, 0.12), i === 1 ? PINK : CYAN, -18.4 + dx, 16.4 + i * 3.6 + dy, -118)
}

function city(l: Land) {
  const k: Kit = { walls: [], stone: [], glow: [] }, r = rand(7)
  // the quays: solid stone from under the water to street level, and the ground behind the canal's end
  for (const s of [-1, 1]) {
    k.stone.push(at(box(300, 3.4, 300), '#171a26', s * 162, QUAY - 1.7, -135), at(box(0.7, 0.28, 300), '#3a4058', s * 12.1, QUAY + 0.08, -135))
    for (let z = -16; z > -240; z -= 14) {
      // lamp posts: post, arm over the water side, hood and light
      k.stone.push(at(rod(0.08, 0.14, 4.2, 8), '#1a1d2a', s * 13.2, QUAY + 2.1, z), at(box(0.9, 0.1, 0.1), '#1a1d2a', s * 12.8, QUAY + 4.2, z), at(box(0.5, 0.14, 0.4), '#1a1d2a', s * 12.4, QUAY + 4.2, z))
      k.glow.push(at(box(0.34, 0.16, 0.28), '#ffc27a', s * 12.4, QUAY + 4.06, z))
      k.stone.push(at(rod(0.2, 0.24, 0.6, 10), '#242838', s * 12.5, QUAY + 0.3, z - 7))
    }
    // the houses along the water, side by side
    let z = -14
    while (z > -236) {
      const d = 11 + r() * 9, w = 10 + r() * 6, floors = Math.round(s < 0 ? 4 + r() * 5 + (-z) * 0.02 : 6 + r() * 8 + (-z) * 0.02)
      tower(k, r, s * (20 + w / 2), z - d / 2, w, d, floors, r() < 0.3 ? 2 : 1)
      front(k, r, s, s * 20, z - d / 2, d)
      z -= d + 0.8 + (r() < 0.2 ? 5 : 0)
    }
    // the second and third rows behind them, taller
    for (let i = 0; i < 17; i++) tower(k, r, s * (48 + r() * 80), -40 - i * 17 - r() * 14, 10 + r() * 12, 10 + r() * 12, Math.round(10 + r() * 24), r() < 0.5 ? 2 : 1)
  }
  k.stone.push(at(box(30, 3.4, 420), '#171a26', 0, QUAY - 1.7, -450))
  // the skyline at the end of the canal
  tower(k, r, 11, -262, 17, 17, 40, 3)
  for (const [x, z, w, f, st] of [[-44, -330, 22, 34, 2], [-12, -390, 18, 48, 3], [66, -300, 24, 36, 2], [22, -460, 26, 52, 3], [-80, -420, 28, 40, 2], [100, -430, 30, 46, 3], [-150, -470, 34, 30, 1], [160, -500, 36, 34, 2], [-42, -560, 30, 58, 3], [66, -620, 34, 62, 3]]) tower(k, r, x, z, w, w, f, st)

  // footbridge: a low arch on two piers that stand in the canal, railing and lamps
  for (let i = 0; i < 24; i++) {
    const u = (i + 0.5) / 12 - 1, x = u * 12.4, y = 2.1 + 2.3 * (1 - u * u), a = Math.atan((-2 * 2.3 * u) / 12.4)
    k.stone.push(at(box(1.13, 0.5, 4), '#232839', x, y, -96, [0, 0, a]), at(box(1.13, 0.1, 0.12), '#3c425c', x, y + 1.3, -94.1, [0, 0, a]), at(box(0.1, 1.1, 0.1), '#2a2f42', x, y + 0.75, -94.1))
    k.glow.push(at(box(1.13, 0.07, 0.07), CYAN, x, y - 0.22, -93.96, [0, 0, a]))
  }
  for (const x of [-7, 7]) k.stone.push(at(box(1.1, 6, 3.4), '#1c2030', x, 0.4, -96))

  // a moored boat at the right: hull half in the water, cabin, lamp on a short mast
  const bx = 9.4, bz = -33
  k.stone.push(at(box(2.6, 1, 6.4), '#1d2536', bx, 0.2, bz), at(box(1.85, 1, 1.85), '#1d2536', bx, 0.2, bz - 3.2, [0, Math.PI / 4, 0]), at(box(2.75, 0.16, 6.5), '#465070', bx, 0.72, bz),
    at(box(1.9, 1.3, 2.4), '#2a3046', bx, 1.45, bz + 1), at(box(2.15, 0.14, 2.7), '#3d4664', bx, 2.17, bz + 1), at(rod(0.04, 0.05, 1.6, 6), '#20242f', bx, 1.6, bz - 2.2), at(box(2.0, 0.07, 0.07), '#20242f', bx + 1.6, 1.0, bz + 2))
  k.glow.push(at(box(0.04, 0.55, 1.6), '#c07a3a', bx - 0.97, 1.6, bz + 1), at(box(1.3, 0.55, 0.04), '#c07a3a', bx, 1.6, bz + 2.21), at(box(0.2, 0.26, 0.2), '#ffc27a', bx, 2.5, bz - 2.2))

  // close by: the wet parapet of the bridge we stand on
  k.stone.push(at(box(16, 0.14, 0.34), '#262c40', 0, 4.42, -6.1), at(box(16, 0.08, 0.1), '#1a1e2c', 0, 3.9, -6.1), at(box(16, 0.7, 1.2), '#141824', 0, 2.9, -6.1))
  for (let x = -7.5; x <= 7.5; x += 1.25) k.stone.push(at(box(0.11, 1.2, 0.11), '#1c2132', x, 3.8, -6.1), at(rod(0.09, 0.09, 0.1, 10), '#39405a', x, 4.54, -6.1))

  signs(l, k)
  l.add(solid(k.walls), facade(l))
  l.add(solid(k.stone), trim(l))
  // everything that shines; signs breathe slowly, one after the other
  l.add(solid(k.glow), l.mat({ colors: true, frag: 'float s=step(.5,max(vC.r,vC.b)); c=vC*(1.+s*(1.7+.25*sin(uT*.9+floor(vW.z/30.)*2.))); if(vC.r<.4&&vC.g<.1) c=vC*1.2;' }))
}

/** A water taxi comes up out of the haze, runs down the canal and passes below us: one round in 52 s. */
const WAY = 'float boatZ(){ return -262.+mod(uT+18.,52.)*5.; }'
function taxi(l: Land) {
  const P: Part[] = []
  // the bow points at us (+z)
  P.push(at(box(3, 0.9, 6.2), '#141a28', 0, 0.35, 0), at(box(2.12, 0.9, 2.12), '#141a28', 0, 0.35, 3.1, [0, Math.PI / 4, 0]), at(box(3.15, 0.14, 6.3), '#3a4260', 0, 0.84, 0), at(box(2.24, 0.14, 2.24), '#3a4260', 0, 0.84, 3.1, [0, Math.PI / 4, 0]))
  P.push(at(box(2.3, 1.15, 3.4), '#20273a', 0, 1.45, -0.7), at(box(2.55, 0.14, 3.8), '#3c4462', 0, 2.1, -0.7), at(box(1.9, 0.66, 0.06), '#e8a85c', 0, 1.5, 1.02))
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) P.push(at(box(0.06, 0.6, 0.62), '#e8a85c', s * 1.16, 1.52, -2.0 + i * 0.82))
    P.push(at(box(0.05, 0.08, 5.9), '#2ad8ff', s * 1.53, 0.62, 0), at(box(0.22, 0.2, 0.1), '#fff2d8', s * 0.5, 0.66, 4.45), at(box(0.2, 0.2, 0.1), '#ff2a30', s * 1.1, 0.66, -3.16))
  }
  P.push(at(rod(0.04, 0.05, 0.9, 6), '#20242f', 0, 2.6, -1.6), at(box(0.2, 0.2, 0.2), '#ff2fa8', 0, 3.1, -1.6))
  const where = 'w+=vec3(-2.6,sin(uT*1.9)*.04,boatZ()); if(uT<.01) w.y-=60.;'
  l.add(solid(P), l.mat({
    colors: true, uniforms: spill(), decl: SPILL_DECL + WAY, place: where,
    frag: `float shine=step(.3,max(vC.r,vC.b)); ${SPILL} c=vC*(uAmb+uSunC*max(dot(n,uSun),0.))*(1.-shine)+add*vC*3.*(1.-shine)+vC*shine*2.1; c+=add*.02*step(.8,n.y)*(1.-shine);`,
  }))
  // what it does to the water: its lights standing in it, the lamp's pool ahead, the wake spreading behind
  const g = new PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2)
  const wake = l.mat({
    side: DoubleSide, blend: true, add: true, noAir: true, decl: WAY,
    place: 'float bz=boatZ(); w=vec3(-2.6+position.x*22.,.06,bz+mix(-34.,max(-bz*.5,14.),vU.y)); vU=vec2(position.x*22.,w.z-bz); if(uT<.01) w.y=-60.;',
    frag: `vec2 q=vU; float x=q.x, z=q.y; float rip=vn(vec2(vW.x*1.4,vW.z*3.-uT*2.6)), rip2=vn(vec2(vW.x*3.,vW.z*.9+uT*1.7));
float xx=x+(rip-.5)*.7;
float far=clamp(-boatZ()*.34,5.,60.);
float down=step(3.2,z)*smoothstep(3.+far,3.,z)*smoothstep(.3,.8,rip2+.25);
float warm=smoothstep(.55,.1,abs(abs(xx)-1.05))*down, cool=smoothstep(.22,.02,abs(abs(xx)-1.55))*down, head=smoothstep(.3,.04,abs(abs(xx)-.5))*down;
float pool=exp(-xx*xx*.35)*smoothstep(4.,6.,z)*smoothstep(16.,6.,z);
float back=max(-z-2.,0.), arm=1.4+back*.34, foam=smoothstep(.9,.1,abs(abs(x+(rip-.5)*1.3)-arm))*step(z,0.)*exp(-back*.075);
float churn=smoothstep(1.6,.2,abs(x))*step(z,-3.)*exp(-back*.13)*smoothstep(.45,.8,vn(vec2(x*3.,z*2.+uT*7.)));
c=vec3(.9,.5,.2)*warm*.55+vec3(.1,.7,.95)*cool*.4+vec3(.95,.85,.65)*(head*.5+pool*.16)+vec3(.24,.22,.46)*(foam*(.35+rip)*.8+churn*.7); al=1.;`,
  })
  l.add(g, wake, undefined, { order: 2 })
}

/** Air traffic far up between the towers: a white light ahead, a red one behind. */
function traffic(l: Land) {
  const r = rand(97), list: Matrix4[] = []
  for (let i = 0; i < 16; i++) {
    const z = i < 3 ? -105 - r() * 30 : -170 - r() * 190, y = i < 3 ? 34 + i * 6 : 30 + r() * 75 - z * 0.04
    list.push(new Matrix4().makeScale(r() < 0.5 ? -1 : 1, 1, 1).setPosition(r() * 300, y, z))
  }
  const m = l.mat({
    side: DoubleSide, blend: true, add: true, noAir: true,
    place: `{ float dir=sign(m[0].x), x=mod(m[3].x+uT*(6.+sd*9.),300.)-150.; vec3 at=vec3(x*dir,m[3].y+sin(uT*.3+sd*30.)*.8,m[3].z);
float len=4.5-m[3].z*.008; w=at+vec3(position.x*len*dir,position.y*len*.16,0.); vN=vec3(0.,0.,1.); if(uT<.01) w.y=-60.; }`,
    frag: `vec2 q=vU*2.-1.; float nose=smoothstep(.16,.03,length((q-vec2(.72,0.))*vec2(1.,.22))), tail=smoothstep(.14,.03,length((q-vec2(.3,0.))*vec2(1.,.24)));
float trail=step(q.x,.3)*smoothstep(-1.,.3,q.x)*smoothstep(.22,0.,abs(q.y)); float blink=step(.9,fract(uT*.8+vK*7.));
c=vec3(1.5,1.7,2.)*nose+vec3(1.8,.12,.18)*tail+vec3(.45,.12,.4)*trail*.35+vec3(1.5)*blink*smoothstep(.16,.03,length((q-vec2(.5,.5))*vec2(1.,.22))); al=.9;`,
  })
  l.many(new PlaneGeometry(2, 2), m, list, { order: 3 })
}

/** Fine rain, slanted by the wind. */
function rain(l: Land, count: number, box3: V3, centre: V3, width: number, alpha: number) {
  const r = rand(count), n = l.n(count), m = Array.from({ length: n }, () => new Matrix4().makeTranslation(r(), r(), r()))
  const mat = l.mat({
    blend: true, noAir: true, uniforms: { uB: { value: new Vector4(...box3, width) }, uC: { value: new Vector4(...centre, alpha) } }, decl: 'uniform vec4 uB,uC;',
    place: `vec3 s=m[3].xyz; float sp=14.+5.*fract(s.x*31.7); vec3 f=s; f.y=fract(s.y-uT*sp/uB.y); f.x=fract(s.x+uT*sp*.14/uB.x);
w=uC.xyz+(f-.5)*uB.xyz+vec3(position.x*uB.w+position.y*.14*.55,position.y*.55,0.); vN=vec3(0.,0.,1.); vH=smoothstep(0.,.1,f.x)*smoothstep(1.,.9,f.x);`,
    frag: 'float e=1.-abs(vU.x*2.-1.); al=uC.w*e*smoothstep(0.,.6,vU.y)*smoothstep(1.,.85,vU.y)*vH; c=vec3(.42,.55,.8);',
  })
  l.many(new PlaneGeometry(1, 1), mat, m, { order: 12 })
}

const scene: Build = {
  look: {
    sun: [0.12, 0.34, -1], sunCol: '#8c7ad0', sunPow: 0.55, disc: 0, glow: '#7a2c80', glowPow: 0.55,
    top: '#05060f', mid: '#131638', hor: '#3b2a5c', sky: '#4a5288', ground: '#241a38', amb: 0.75,
    haze: [0.0042, 0.016, 0, 0.9], clouds: 0.62, cloudCol: '#4c2c60', cloudDark: '#090b1c', cloudScale: 1.3,
    exposure: 1.08, dark: '#141a40', light: '#ffd8f0', tint: 0.18, sat: 1.04, contrast: 1.25, bloom: 0.75, rays: 0, vignette: 0.42,
  },
  shot: { from: [0, 6.2, 0], to: [0.6, 13, -100], fov: 46, sway: [0.3, 0.08, 0.12] },
  make(l) {
    l.sky()
    city(l)
    taxi(l)
    traffic(l)
    const water = l.sea(0, { deep: '#000000' }), old = water.material as ShaderMaterial
    water.material = l.mat({
      uniforms: { ...spill(), uMir: old.uniforms.uMir, uMirM: old.uniforms.uMirM }, decl: `uniform sampler2D uMir; uniform mat4 uMirM; ${SPILL_DECL}`,
      frag: /* glsl */`vec3 e=cameraPosition-vW; float len=length(e); vec3 V=e/len; vec2 p=vW.xz; float far=1./(1.+len*.02);
vec2 g=(vec2(vn(p*.3+uT*.25),vn(p*.3+40.-uT*.2))-.5)*.35+(vec2(vn(p*vec2(.8,2.2)+vec2(uT*.5,0.)),vn(p*vec2(.8,2.2)+70.+vec2(0.,uT*.45)))-.5)*.5*(.3+far);
// rings where drops land
for(int i=0;i<2;i++){ vec2 q=p*(1.4+float(i)*.9)+float(i)*17.3; vec2 id=floor(q), o=fract(q)-.5-(vec2(h21(id),h21(id+5.))-.5)*.5; float t=fract(uT*1.1+h21(id+9.)); float d=length(o)-t*.42;
  g+=o/max(length(o),.02)*sin(d*46.)*exp(-d*d*300.)*(1.-t)*.9*far; }
g*=.09; vec4 q=uMirM*vec4(vW,1.); vec2 uv=clamp(q.xy/q.w*.5+.5+vec2(g.x*.35,g.y*1.3),.001,.999);
vec3 mi=texture2D(uMir,uv).rgb*.4; for(int i=1;i<4;i++){ float s=float(i)*.008; mi+=(texture2D(uMir,uv+vec2(0.,s)).rgb+texture2D(uMir,uv-vec2(0.,s)).rgb)*.1; }
float F=clamp(.28+.9*pow(1.-max(dot(vec3(0.,1.,0.),V),0.),3.),0.,.95);
n=vec3(0.,1.,0.); ${SPILL}
c=vec3(.003,.005,.012)+mi*F+add*.008;`,
    })
    mist(l, [{ at: [0, 40, -520], w: 900, h: 110, a: 0.75 }, { at: [-20, 14, -250], w: 260, h: 36, a: 0.55 }, { at: [30, 6, -150], w: 90, h: 12, a: 0.4 }], '#3c2860')
    rain(l, 1400, [44, 26, 36], [0, 9, -24], 0.02, 0.22)
    rain(l, 260, [10, 8, 6], [0, 6, -5], 0.009, 0.3)
    flakes(l, 22, { kind: 'mote', a: '#ff7ac8', b: '#70dcff', box: [22, 7, 14], at: [0, 5, -20], size: 0.02, fall: -0.02, drift: 0.15, power: 1.2 })
  },
}
export default scene
