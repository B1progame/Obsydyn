// Obsidian: spires of black volcanic glass standing in still water under a big pale moon.
import { BufferAttribute, BufferGeometry, DoubleSide, PlaneGeometry, Vector3, type Matrix4, type ShaderMaterial } from 'three'
import { boulder, fbm, field, rand, ridged, rock, smooth, type Build, type Height, type Land, type V3 } from '../kit'
import { flakes, mist, place } from '../plants'

/** A mountain range running from left to right: a wandering crest of many joined summits, spurs and gullies running down, foothills in front.
 *  `deep` is how far the flanks reach, `h` the height of the higher summits, `open` can lower a stretch. */
export function range(l: Land, m: ShaderMaterial, o: { x: [number, number]; z: number; deep: number; h: number; seed: number; base?: number; open?: (x: number) => number; nx?: number; nz?: number }) {
  const at: Height = (x, z) => {
    const zc = o.z + o.deep * 0.45 * fbm(x / (o.deep * 2.2) + o.seed, o.seed * 1.3, 3)
    const wx = x + o.deep * 0.3 * fbm(x / o.deep + o.seed, z / o.deep, 3), t = (z - zc) / o.deep
    const crest = o.h * (0.14 + 1.05 * Math.pow(ridged(wx / (o.h * 3.1) + o.seed, o.seed * 1.7, 5), 1.5) + 0.42 * Math.pow(ridged(wx / (o.h * 0.9), o.seed * 4.1, 4), 1.6)) * (o.open ? o.open(x) : 1)
    const body = Math.pow(Math.max(0, 1 - Math.abs(t)), 1.25)
    const spur = ridged(wx / (o.h * 0.8) + o.seed * 3, z / (o.h * 2.1) + wx / (o.h * 6), 5)
    const fine = ridged(x / (o.h * 0.27), z / (o.h * 0.4) + o.seed, 3)
    const hills = o.h * 0.2 * ridged(x / (o.h * 0.75) + 5, z / (o.h * 0.75) + o.seed, 4) * smooth(1.5, 0.45, t) * smooth(-0.3, 0.35, t)
    return (o.base ?? 0) - o.h * 0.06 + crest * body * (1 + (spur - 0.5) * 1.1 * (1 - body * body * 0.75) + (fine - 0.45) * 0.14) + hills
  }
  const n = o.nx ?? (l.q ? 420 : 240), k = o.nz ?? (l.q ? 80 : 50)
  return l.add(field(o.x[0], o.x[1], o.z - o.deep, o.z + o.deep * 1.5, n, k, at), m)
}

/** A cut crystal: flat faces, a slanted shoulder and a point. 1 high, about 1 wide to every side. uv.x runs across a face. */
function shard(seed: number, sides: number): BufferGeometry {
  const r = rand(seed), P: number[] = [], U: number[] = []
  const ring = (y: number, k: number, slant: number) => Array.from({ length: sides }, (_, i) => {
    const a = (i + (r() - 0.5) * 0.45) / sides * 6.2832, R = k * (0.75 + r() * 0.45)
    return new Vector3(Math.cos(a) * R, y + Math.cos(a) * slant + (r() - 0.5) * 0.05, Math.sin(a) * R)
  })
  const low = ring(-0.03, 1, 0), high = ring(0.74, 0.72, 0.09), tip = new Vector3((r() - 0.5) * 0.7, 1, (r() - 0.5) * 0.5)
  const tri = (a: Vector3, ua: number, b: Vector3, ub: number, c: Vector3, uc: number) => {
    for (const [v, u] of [[a, ua], [b, ub], [c, uc]] as [Vector3, number][]) { P.push(v.x, v.y, v.z); U.push(u, v.y) }
  }
  for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides
    tri(low[i], 0, high[i], 0, low[j], 1); tri(low[j], 1, high[i], 0, high[j], 1); tri(high[i], 0, tip, 0.5, high[j], 1)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.computeVertexNormals(); return g
}

// black glass: mirrors the night sky, catches the moon, bright rim on the side that turns to it.
// SP is the point the patterns sit on, ON the normal that picks a face's tone.
const GLASS = /* glsl */`vec3 V=normalize(cameraPosition-vW); vec3 d=-V;
vec2 q=vec2(SP.x+SP.z*.6,SP.y);
float a=fb(q*vec2(.55,.16)+vK*31.), b=fb(q*vec2(1.6,.5)+a*4.);
vec3 nn=normalize(n+vec3(a-.5,(b-.5)*.6,0.)*.34);
vec3 R=reflect(-V,nn); float F=pow(1.-max(dot(nn,V),0.),3.);
vec3 sk=skyBase(normalize(vec3(R.x,abs(R.y)*.8+.02,R.z)));
vec3 side=normalize(uSun-d*dot(uSun,d));
float turn=max(dot(n,side),0.);
c=vec3(.0022,.0042,.0105)*(.6+b);
// every cut face has its own tone, with glassy shell-shaped breaks inside
float cut=h21(floor(ON.xz*9.+ON.y*5.)+vK*17.);
float shell=fb(q*vec2(.42,.3)+vec2(cut*40.,vK*9.));
float arc=1.-smoothstep(.0,.09,abs(fract(shell*5.)-.5));
c+=sk*(.04+.55*F)*(.1+2.1*cut*cut)*(.45+1.1*smoothstep(.35,.7,b));
c+=sk*arc*smoothstep(.4,.7,a)*.5;
c+=vec3(.012,.034,.085)*smoothstep(.56,.72,shell)*(.25+cut)*1.6;
// long soft streaks, as if the moon shone a little way into the glass
float st=smoothstep(.62,.9,vn(vec2(vU.x*5.+cut*30.,SP.y*.13+vK*7.)));
c+=vec3(.016,.05,.13)*st*smoothstep(.1,.9,vU.y)*(.3+turn);
c+=vec3(.010,.026,.062)*pow(turn,1.5)*(.3+1.4*a)*smoothstep(0.,.55,vU.y);
c+=uSunC*pow(max(dot(R,uSun),0.),18.)*.5;
float fw=fwidth(vU.x)+.001; float edge=1.-smoothstep(fw*.6,fw*1.9,min(vU.x,1.-vU.x));
c+=vec3(.20,.40,.80)*edge*(.06+pow(turn,1.6)*1.8)*(.3+.7*smoothstep(.0,.6,vU.y))*(.4+1.2*a);
c+=vec3(.16,.34,.72)*pow(1.-abs(dot(n,V)),3.)*turn*2.2;
c*=mix(.35,1.,smoothstep(-.2,2.8,HY));
// every half minute a cold light climbs through the glass, from the foot to the points
float run=mod(uT+26.-vW.x*.05,32.), rise=(HY-(run*1.5-3.))/1.3;
c+=vec3(.07,.19,.46)*exp(-rise*rise)*(.16+1.7*edge+.8*st+arc*.5);`

const glass = (l: Land) => l.mat({
  // normals stay true although the crystals are stretched
  shape: 'n/=vec3(dot(m[0].xyz,m[0].xyz),dot(m[1].xyz,m[1].xyz),dot(m[2].xyz,m[2].xyz));',
  frag: '\n#define SP vW\n#define ON n\n#define HY vW.y\n' + GLASS,
})

/** Loose splinters that have risen from the water and wheel slowly round the two groups.
 *  An instance's place holds: start on the ring (0..1), radius, height; its matrix scale is the length.
 *  The water's own mirror is drawn only once, so their image on it is drawn here (`mirror`). */
const loose = (l: Land, mirror: boolean) => l.mat({
  side: DoubleSide, blend: mirror,
  decl: 'varying vec3 vL,vO; varying float vHi;',
  place: /* glsl */`{ vec3 P=m[3].xyz; float len=length(m[0].xyz); bool far=P.x>1.; float turn=far?-.062:.084;
float a=fract(P.x)*6.2832+uT*turn*(.85+.3*sd);
vec3 C=far?vec3(-25.,0.,-86.):vec3(14.,0.,-54.);
vec3 at=C+vec3(cos(a)*P.y, P.z+sin(a+2.2)*1.5+sin(uT*.31+sd*40.)*.45, sin(a)*P.y*.6);
vec3 q=(position-vec3(0.,.5,0.))*vec3(.34,1.,.28)*len, nn=normal/vec3(.34,1.,.28);
float u=uT*(.07+.11*sd)+sd*50., t=sin(uT*.13+sd*20.)*.55+(sd-.5)*.9;
mat3 Y=mat3(cos(u),0.,-sin(u), 0.,1.,0., sin(u),0.,cos(u)), Z=mat3(cos(t),sin(t),0., -sin(t),cos(t),0., 0.,0.,1.);
vL=q+vec3(sd*17.,3.+sd*5.,0.); vO=normalize(nn);
w=at+Z*(Y*q); vHi=w.y; vN=normalize(Z*(Y*nn));
if(uT<.01) w.y=-60.; ${mirror ? 'vec3 e=cameraPosition, b=vec3(w.x,-w.y,w.z); w=e+(b-e)*((e.y-.03)/(e.y-b.y)); w.x+=sin(w.z*2.6+uT*1.1)*.07+sin(w.z*7.-uT*1.7)*.03;' : ''} }`,
  frag: '\n#define SP vL\n#define ON vO\n#define HY vHi\n' + GLASS + (mirror ? ' c*=.5; al=.72;' : ''),
})

/** The still water moves a little: long swells catching the moon, rings spreading from the two groups. */
function swell(l: Land) {
  const g = new PlaneGeometry(150, 130, 1, 1); g.rotateX(-Math.PI / 2)
  const m = l.mat({
    blend: true, add: true, noAir: true,
    frag: /* glsl */`vec2 p=vW.xz; float dist=length(cameraPosition-vW);
float nz=vn(p*vec2(.09,.16)+vec2(uT*.05,0.));
float y=p.y*.75+nz*5.+sin(p.x*.11+uT*.12)*2.-uT*.55; float wd=fwidth(y)+.02;
float line=smoothstep(.55+wd,1.,sin(y))*smoothstep(.45,.8,vn(p*vec2(.07,.3)+vec2(-uT*.07,uT*.04)))/(1.+wd*3.);
float ring=0.;
for(int i=0;i<2;i++){ vec2 o=i==0?vec2(13.5,-52.):vec2(-25.,-85.); float r=length((p-o)*vec2(1.,1.45));
  float k=r*.85-uT*.9+float(i)*2.; float fw=fwidth(k)+.02;
  ring+=smoothstep(.72,1.,sin(k))/(1.+fw*2.5)*exp(-max(r-14.,0.)*.11)*smoothstep(10.,16.,r)*smoothstep(.2,.6,vn(vec2(atan(p.y-o.y,p.x-o.x)*4.,r*.2-uT*.2))); }
float path=exp(-pow((p.x+p.y*.245)/(2.5-p.y*.05),2.));
float spark=smoothstep(.76,.96,vn(p*vec2(3.2,4.6)+vec2(uT*.5,uT*.9)))*step(.55,vn(p*.7-uT*.3))*path/(1.+dist*.03);
float fade=smoothstep(120.,45.,dist)*smoothstep(5.,14.,dist);
c=vec3(.10,.22,.48)*(line*.13+ring*.22)*fade+vec3(.45,.62,.95)*spark*.4; al=1.;`,
  })
  l.add(g, m, [0, 0.03, -68], { order: 1 })
}

const scene: Build = {
  look: {
    sun: [0.25, 0.215, -1], sunCol: '#b9d2ff', sunPow: 1.25, disc: 0, glow: '#7fa0d8', glowPow: 0.48,
    top: '#02040c', mid: '#081228', hor: '#29416a', sky: '#2a3f66', ground: '#05080f', amb: 0.6,
    haze: [0.0024, 0.018, 0, 0.93], stars: 0.45, clouds: 0.42, cloudCol: '#40598a', cloudDark: '#0b142a', cloudScale: 0.9,
    exposure: 1.0, dark: '#14224a', light: '#cfe0ff', tint: 0.28, sat: 1.05, contrast: 1.25, bloom: 0.42, rays: 0.22, vignette: 0.5,
  },
  shot: { from: [0, 3, 0], to: [0, 6, -40], fov: 37, sway: [0.35, 0.1, 0.2] },
  make(l) {
    // the moon: a soft disc with grey seas and a halo behind the thin cloud
    l.sky(/* glsl */`{ vec3 X=normalize(cross(uSun,vec3(0.,1.,0.))), Y=cross(X,uSun); vec2 m=vec2(dot(d,X),dot(d,Y))/.064; float r=length(m);
  if(s>0.){ float disc=smoothstep(1.008,.992,r);
    float sea=smoothstep(.42,.66,fb(m*1.9+4.3)), pit=fb(m*7.+1.);
    float z=sqrt(max(1.-r*r,0.));
    vec3 moon=vec3(.60,.71,.92)*(1.18-.42*sea)*(.84+.3*pit)*(.62+.38*z);
    c=mix(c,moon,disc);
    c+=vec3(.18,.30,.55)*(exp(-max(r-1.,0.)*3.2)*.34+exp(-max(r-1.,0.)*.8)*.12)*(1.-disc);
    float band=smoothstep(.45,.8,fb(vec2(m.x*.55+uT*.045,m.y*2.6)+7.));
    c=mix(c,vec3(.040,.072,.15),band*.45*smoothstep(3.,.6,r)*smoothstep(.55,-.5,m.y));
  } }`)
    l.sea(0, { deep: '#01030a', wave: 0.012, scale: 2.2, glint: 0.03, mirror: 0.95 })
    // three jagged ranges behind each other in the moon haze, lowest under the text and the moon's foot
    const crag = (c: string, d: string, rim: number) => rock(l, { rock: c, dark: d, scale: 0.075, bump: 1.8, rim })
    range(l, crag('#0a1022', '#02040a', 0.7), { x: [-520, 520], z: -500, deep: 90, h: 58, seed: 2.3, open: x => 0.55 + 0.75 * smooth(60, 300, Math.abs(x - 20)) })
    range(l, crag('#121c36', '#050913', 0.6), { x: [-800, 800], z: -800, deep: 160, h: 135, seed: 6.1, open: x => 0.7 + 0.45 * smooth(100, 450, Math.abs(x - 80)) })
    range(l, crag('#22325a', '#0b122a', 0.4), { x: [-1300, 1300], z: -1250, deep: 260, h: 255, seed: 9.4 })

    // the rock the crystals grow out of
    const beds: [number, number, number, number, number][] = [[16, -53, 14, 9, 3.1], [-25, -86, 13, 7, 2.6], [-7.3, -13, 3.3, 2.4, 1.25], [7.7, -12.7, 3, 2.2, 1.15]]
    const bed: Height = (x, z) => {
      let y = -0.7
      for (const [cx, cz, rx, rz, h] of beds) {
        const d = Math.hypot((x - cx) / rx, (z - cz) / rz) * (1 + 0.45 * fbm(x * 0.3, z * 0.3, 4))
        y = Math.max(y, -0.7 + h * smooth(1.25, 0.25, d) * (0.55 + 0.9 * ridged(x * 0.33 + cx, z * 0.33, 4)) + 0.7 * smooth(1.3, 0.9, d))
      }
      return y
    }
    const stone = rock(l, { rock: '#111a30', dark: '#03060e', scale: 1.1, bump: 2.2, rim: 0.7 })
    const flat = (g: BufferGeometry) => { const x = g.toNonIndexed(); x.computeVertexNormals(); g.dispose(); return x }
    for (const [cx, cz, rx, rz] of beds) l.add(flat(field(cx - rx * 1.7, cx + rx * 1.7, cz - rz * 1.7, cz + rz * 1.7, 70, 52, bed)), stone)
    /** on the rock, a little sunk into it */
    const on = (x: number, z: number, sink: number): V3 => [x, Math.max(0, bed(x, z)) - sink, z]

    const G = glass(l), r = rand(7)
    const big = shard(3, 6), blade = shard(11, 5), slab = shard(19, 4)
    const lean = (x: number, z = 0) => new Vector3(x, 1, z)
    // the great cluster, right of the middle and in front of the moon's foot
    const A: Matrix4[] = [
      place(on(13.5, -55, 1.1), 0.35, [2.3, 16.5, 1.9], lean(0.04)), place(on(22.5, -52, 1), 2.1, [1.8, 10, 1.5], lean(0.26)),
      place(on(8.6, -52, 0.9), 4.0, [1.3, 7.8, 1.2], lean(-0.25)), place(on(17.5, -48, 0.7), 1.2, [1.2, 6, 1.1], lean(0.12, 0.1)),
    ]
    const B: Matrix4[] = [
      place(on(18.6, -58, 1), 0.9, [1.7, 13.2, 1.3], lean(0.14)), place(on(10.4, -58, 1), 3.1, [1.5, 11.6, 1.2], lean(-0.13)),
      place(on(26.5, -55, 0.7), 5.0, [1.1, 6.2, 1.0], lean(0.4)), place(on(6.2, -51, 0.6), 0.4, [0.8, 3.6, 0.7], lean(-0.45)),
      place(on(14.5, -47, 0.5), 2.4, [0.8, 3.2, 0.8], lean(-0.1, 0.2)),
    ]
    // a smaller, farther group on the left, kept low under the text
    A.push(place(on(-27, -86, 1), 1.7, [2.2, 11, 1.8], lean(-0.1)), place(on(-32, -87, 0.9), 0.2, [1.7, 7.2, 1.5], lean(-0.3)))
    B.push(place(on(-21.5, -84, 0.8), 2.8, [1.3, 6.8, 1.1], lean(0.22)), place(on(-17, -87, 0.5), 4.4, [0.9, 3.8, 0.9], lean(0.35)))
    // spires lost in the haze
    const feet: Matrix4[] = []
    for (let i = 0; i < 54; i++) {
      const z = -130 - r() * 300, x = (r() * 2 - 1) * -z * 0.72, H = 4 + r() * r() * 22 * (Math.abs(x + 25) < 90 ? 1 : 0.6)
      ;(i % 2 ? A : B).push(place([x, -0.3, z], r() * 6.28, [H * 0.13, H, H * 0.11], lean((r() - 0.5) * 0.35)))
      feet.push(place([x, -0.1, z], r() * 6.28, [H * 0.3, H * 0.14, H * 0.24]))
    }
    l.many(big, G, A); l.many(blade, G, B)

    // broken slabs at the feet of the groups and close to the camera
    const S: Matrix4[] = [
      place(on(9.5, -47, 0.5), 0.3, [2.6, 2.1, 0.9], lean(-0.35)), place(on(20, -47, 0.5), 1.9, [2.2, 1.7, 0.8], lean(0.45)), place(on(-24, -82, 0.5), 0.8, [2.8, 2, 1], lean(0.3)),
      place(on(-6.9, -13.5, 0.35), 0.5, [0.75, 2.5, 0.55], lean(-0.22)), place(on(-5.7, -12.8, 0.3), 2.2, [0.55, 1.45, 0.45], lean(0.3)), place(on(-8.2, -12.6, 0.3), 4.1, [0.7, 1.7, 0.6], lean(-0.5)),
      place(on(7.3, -13, 0.35), 1.1, [0.7, 1.8, 0.5], lean(0.26)), place(on(8.3, -12.2, 0.3), 3.3, [0.8, 2.8, 0.55], lean(0.4)), place(on(6.2, -12.4, 0.2), 0.2, [0.4, 0.85, 0.35], lean(-0.3)),
    ]
    for (let i = 0; i < 26; i++) {
      const left = r() < 0.5, x = (left ? -1 : 1) * (4.8 + r() * 4), z = -10.5 - r() * 4, s = 0.12 + r() * 0.3
      if (bed(x, z) > 0.05) S.push(place(on(x, z, s * 0.3), r() * 6.28, [s, s * (0.8 + r() * 1.6), s * 0.8], lean((r() - 0.5) * 0.9, (r() - 0.5) * 0.5)))
    }
    for (let i = 0; i < 70; i++) {
      const big = i < 48, x = (big ? 15 + (r() - 0.5) * 20 : -25 + (r() - 0.5) * 18), z = (big ? -49 : -83) + (r() - 0.3) * 7, w = 0.2 + r() * r() * 0.9
      if (bed(x, z) > 0.05) S.push(place(on(x, z, w * 0.3), r() * 6.28, [w, w * (0.7 + r() * 2), w * 0.8], lean((r() - 0.5) * 1.2, (r() - 0.5) * 0.6)))
    }
    l.many(slab, G, S)
    l.many(flat(boulder(5, 0.4, 10)), stone, feet)

    // the splinters that wheel round the two groups, and their image on the water
    const F: Matrix4[] = [], q = rand(23)
    for (let i = 0; i < 24; i++) {
      const far = i >= 17, k = far ? (i - 17) / 7 : i / 17
      const len = i % 6 === 2 ? 2.3 + q() * 0.7 : 0.55 + q() * q() * 1.5
      F.push(place([(far ? 2 : 0) + ((k + q() * 0.05) % 1) * 0.999, far ? 8 + q() * 4 : 13 + q() * 6, far ? 5 + q() * 4 : 4.5 + q() * 6], 0, len * 1.2))
    }
    l.many(blade, loose(l, false), F)
    l.many(shard(11, 5), loose(l, true), F, { order: 2 })
    swell(l)

    mist(l, [
      { at: [-30, 1.6, -70], w: 90, h: 5.5, a: 0.55 }, { at: [30, 1.2, -44], w: 60, h: 3.6, a: 0.45 }, { at: [0, 3.5, -118], w: 230, h: 15, a: 0.7 },
      { at: [20, 7, -230], w: 420, h: 30, a: 0.6 }, { at: [-8, 0.55, -26], w: 34, h: 1.5, a: 0.3 },
    ], '#31507f')
    flakes(l, 70, { kind: 'mote', a: '#9fc4ff', b: '#cfe0ff', box: [34, 9, 30], at: [2, 4, -24], size: 0.035, fall: -0.06, drift: 0.12, power: 0.9 })
  },
}
export default scene
