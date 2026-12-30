// Late evening: a lantern-lit stone stair climbs through deep red maples to a gate standing in the mist.
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, LinearMipmapLinearFilter, Matrix4, PlaneGeometry, Quaternion, Shape, ShapeGeometry, SRGBColorSpace, Vector2, Vector3, type Texture } from 'three'
import { box, fbm, field, rand, rod, roof, smooth, solid, boulder, rock, type Build, type Height, type Land, type Part, type V3 } from '../kit'
import { bark, crown, flakes, grow, mist, place, spray, wood } from '../plants'
import { gate } from './sakura'

const FOOT = -3, DEEP = 0.5, RISE = 0.165, TOP = 50
const mid = (z: number) => -0.5 + 0.1 * -z + 0.45 * Math.sin(z * 0.21)
const climb = (z: number) => Math.min(TOP, Math.max(0, (FOOT - z) / DEEP)) * RISE
const LANDING = FOOT - TOP * DEEP
const h: Height = (x, z) => {
  // the ground stays low and flat beneath the wide landing where the gate stands
  const d = Math.abs(x - mid(z)), top = smooth(LANDING + 1.5, LANDING, z) * smooth(LANDING - 7, LANDING - 4, z), side = smooth(1.3 + top * 1.7, 2.4 + top * 2.2, d)
  return climb(z) - 0.2 + side * (0.22 + 0.2 * Math.min(14, d - 1.3) + 0.45 * fbm(x * 0.3, z * 0.3, 4))
}

// where the stone lanterns stand: z, and which side of the stair
const LAMPS: [number, number][] = [[-5.6, -1], [-7.6, 1], [-11, -1], [-13.5, 1], [-17, -1], [-19.5, 1], [-23.5, -1], [-26, 1]]
const lampAt = ([z, s]: [number, number]): V3 => [mid(z) + s * 1.6, climb(z) + 0.1, z]
const LIGHT = 'uniform vec3 uL[8]; vec3 lamps(vec3 w,vec3 n){ float s=0.; for(int i=0;i<8;i++){ vec3 d=uL[i]-w; float q=dot(d,d); s+=(.25+.75*max(dot(n,d*inversesqrt(q)),0.))/(1.+q*1.5)*(.92+.08*sin(uT*(2.3+float(i)*.37)+float(i)*9.)*sin(uT*1.1+float(i))); } return vec3(5.,1.8,.45)*s; }'

/** A far maple painted once from many small dabs. */
function cloud(seed: number): Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256
  const x = cv.getContext('2d')!, r = rand(seed)
  x.strokeStyle = 'rgb(20,20,20)'; x.lineWidth = 7; x.beginPath(); x.moveTo(128, 256); x.quadraticCurveTo(118, 190, 134, 120); x.stroke()
  for (let j = 0; j < 9; j++) {
    const cx = 128 + (r() - 0.5) * 150, cy = 90 + (r() - 0.5) * 100 + Math.abs(cx - 128) * 0.35
    for (let i = 0; i < 130; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()), px = cx + Math.cos(a) * d * 46, py = cy + Math.sin(a) * d * 26
      const g = Math.max(30, Math.min(255, 150 - Math.sin(a) * d * 90 + (r() - 0.5) * 70)) | 0
      x.fillStyle = `rgb(${g},${g},${g})`; x.beginPath(); x.ellipse(px, py, 4 + r() * 5, 2 + r() * 3, r() * 3.14, 0, 7); x.fill()
    }
  }
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; return t
}
/** A fern: a few arched fronds with leaflets on both sides. */
export function frond(seed: number): Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256
  const x = cv.getContext('2d')!, r = rand(seed)
  for (let f = 0; f < 9; f++) {
    const a = (f / 8 - 0.5) * 2.5 + (r() - 0.5) * 0.25, len = 120 + r() * 90, ex = 128 + Math.sin(a) * len, ey = 256 - Math.cos(a) * len * 0.95 + Math.abs(a) * 28, qx = 128 + Math.sin(a) * len * 0.35, qy = 256 - len * 0.9, g = 120 + r() * 135 | 0
    x.fillStyle = `rgb(${g},${g},${g})`
    for (let i = 2; i < 18; i++) {
      const t = i / 18, u = 1 - t, px = u * u * 128 + 2 * u * t * qx + t * t * ex, py = u * u * 256 + 2 * u * t * qy + t * t * ey, dir = Math.atan2(u * (qy - 256) + t * (ey - qy), u * (qx - 128) + t * (ex - qx))
      for (const s of [-1, 1]) { x.beginPath(); const w = 17 * (1 - t) + 4, b = dir + s * 1.15; x.ellipse(px + Math.cos(b) * w * 0.6, py + Math.sin(b) * w * 0.6, w * 0.7, 3.4, b, 0, 7); x.fill() }
    }
  }
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; return t
}
/** One round: a sika deer walks out at the head of the stair, stands before the moon, browses and goes on. */
function deer(l: Land) {
  const P: number[] = [], I: number[] = []
  // a flat shadow shape facing +x; z marks which leg a point belongs to
  const poly = (q: [number, number][], z = 0) => {
    const o = P.length / 3, s = new ShapeGeometry(new Shape(q.map(([x, y]) => new Vector2(x, y)))), at = s.attributes.position
    for (let i = 0; i < at.count; i++) P.push(at.getX(i), at.getY(i), z)
    for (const i of s.index!.array) I.push(o + i)
    s.dispose()
  }
  poly([[-0.8, 0.9], [-0.7, 1.02], [-0.5, 1.04], [-0.15, 0.96], [0.22, 1.02], [0.45, 1.24], [0.57, 1.47], [0.7, 1.56], [0.8, 1.52], [1.0, 1.38], [0.97, 1.31], [0.78, 1.33], [0.67, 1.24], [0.62, 1.02], [0.55, 0.78], [0.36, 0.64], [-0.02, 0.62], [-0.36, 0.7], [-0.56, 0.62], [-0.74, 0.74]])
  poly([[0.6, 1.5], [0.46, 1.7], [0.67, 1.56]])
  // antlers, a beam and two tines
  poly([[0.67, 1.53], [0.56, 1.77], [0.55, 1.95], [0.65, 2.13], [0.62, 1.94], [0.64, 1.8], [0.74, 1.55]])
  poly([[0.57, 1.76], [0.77, 1.89], [0.62, 1.84]]); poly([[0.55, 1.93], [0.43, 2.07], [0.58, 2.0]])
  for (const [x, leg, back] of [[0.42, 1, 0], [0.3, 2, 0], [-0.56, 3, 1], [-0.42, 4, 1]] as const) {
    const knee = back ? -0.09 : 0.02
    poly([[x - 0.1, 0.8], [x + 0.09, 0.8], [x + knee + 0.04, 0.42], [x + knee - 0.03, 0.4]], leg)
    poly([[x + knee - 0.03, 0.42], [x + knee + 0.04, 0.44], [x + 0.035, 0.06], [x + 0.06, 0], [x - 0.02, 0], [x - 0.015, 0.06]], leg)
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(P.length / 3 * 2), 2))
  g.setIndex(I); g.computeVertexNormals()
  const m = l.mat({
    side: DoubleSide, blend: true,
    // in for eight and a half seconds, seven seconds standing (head down once), and out again
    shape: `float ph=mod(uT-10.5,42.); float go=ph<8.5?ph/8.5-1.:ph<15.5?0.:(ph-15.5)/8.5; float walk=ph<8.5?smoothstep(8.5,7.5,ph):smoothstep(15.5,16.5,ph);
float head=smoothstep(10.,11.2,ph)*smoothstep(14.6,13.4,ph); float w8=smoothstep(.28,.55,p.x)*smoothstep(.85,1.15,p.y);
float a=-1.45*head*w8; vec2 r=p.xy-vec2(.36,.94); p.xy=vec2(.36,.94)+mat2(cos(a),sin(a),-sin(a),cos(a))*r;
if(p.z>.5){ float st=go*6.2*4.2+p.z*1.57+step(2.5,p.z)*1.2; float k=max(0.,.8-p.y); p.x+=sin(st)*.3*k*walk; p.y+=max(cos(st),0.)*.16*k*walk; } p.z=0.;
vH=smoothstep(0.,1.5,ph)*smoothstep(24.,22.5,ph);`,
    place: `w.x+=go*6.2; w.y+=abs(sin(go*6.2*4.2))*.03;`,
    frag: 'al=vH; if(al<.01) discard; c=vec3(.028,.006,.014);',
  })
  l.many(g, m, [new Matrix4().compose(new Vector3(mid(LANDING) + 0.1, TOP * RISE - 0.02, LANDING - 0.35), new Quaternion(), new Vector3(1.35, 1.35, 1.35))], { order: 2 })
}

/** Now and then the wind comes down the stair and takes the fallen leaves with it. */
function gust(l: Land) {
  const r = rand(77), at: Matrix4[] = []
  for (let i = l.n(240); i > 0; i--) { const z = -5 - r() * 15, s = 0.036 + r() * 0.035; at.push(new Matrix4().makeTranslation(mid(z) + (r() - 0.5) * 2.6, climb(z) + 0.12, z).scale(new Vector3(s, s, s))) }
  const m = l.mat({
    side: DoubleSide, blend: true, decl: LIGHT, uniforms: { uL: { value: LAMPS.map(a => { const q = lampAt(a); return new Vector3(q[0], q[1] + 1.02, q[2]) }) } },
    // those higher up are caught first; each is lifted, tumbled down the steps and let go
    shape: `float ph=mod(uT-17.5,31.)-(m[3].z+20.)*-.14-sd*1.2; float k=clamp(ph/4.5,0.,1.); vH=smoothstep(0.,.08,k)*smoothstep(1.,.7,k);
float a=uT*(4.+sd*5.)+sd*40., b=uT*(3.+sd*3.)+sd*17.; mat3 R=mat3(cos(a),sin(a),0.,-sin(a),cos(a),0.,0.,0.,1.)*mat3(1.,0.,0.,0.,cos(b),sin(b),0.,-sin(b),cos(b)); p=R*p; n=R*n;`,
    place: `float roll=k*k*(3.-2.*k); w.z+=roll*(3.+sd*4.); w.y+=-roll*(3.+sd*4.)*.33+sin(3.14159*k)*(.35+fract(sd*7.)*1.5); w.x+=sin(k*9.+sd*30.)*.55*sin(3.14159*k)+sin(3.14159*k)*(fract(sd*13.)-.4)*1.2; if(vH<.001) w.y=-60.;`,
    frag: 'vec2 q=vU*2.-1.; float ang=atan(q.x,q.y); if(length(q)>.45+.55*pow(abs(cos(ang*2.5)),3.)) discard; al=vH; c=mix(vec3(.13,.006,.008),vec3(.5,.05,.012),vK*vK); c*=.4+.5*abs(n.y)+.2*abs(n.z)+lamps(vW,vec3(0.,1.,0.))*.9;',
  })
  l.many(new PlaneGeometry(2, 2), m, at, { order: 9 })
}

export function lantern(l: Land) {
  const S = '#77707a', p: Part[] = [
    { g: rod(0.26, 0.31, 0.14, 8), c: S, at: [0, 0.07, 0] }, { g: rod(0.09, 0.12, 0.62, 8), c: S, at: [0, 0.45, 0] },
    { g: rod(0.25, 0.14, 0.14, 8), c: S, at: [0, 0.82, 0] }, ...[-1, 1].flatMap(a => [-1, 1].map(b => ({ g: box(0.05, 0.27, 0.05), c: S, at: [a * 0.15, 1.02, b * 0.15] as V3 }))),
    { g: box(0.4, 0.04, 0.4), c: S, at: [0, 1.17, 0] }, { g: roof(0.78, 0.24, 0.35), c: '#4c4854', at: [0, 1.18, 0] }, { g: rod(0.02, 0.07, 0.14, 8), c: S, at: [0, 1.47, 0] },
  ]
  return solid(p)
}

const scene: Build = {
  look: {
    sun: [0.09, 0.27, -1], sunCol: '#ff9c86', sunPow: 3.4, disc: 0.026, glow: '#ff7a78', glowPow: 0.6,
    top: '#121638', mid: '#3d3168', hor: '#b9668c', sky: '#585c9c', ground: '#2a1622', amb: 1.0,
    haze: [0.0105, 0.035, 3, 0.94], clouds: 0.5, cloudCol: '#d98a9c', cloudDark: '#2e2654', cloudScale: 1, stars: 0.5,
    exposure: 1.1, dark: '#1c1e48', light: '#ffc0a0', tint: 0.28, sat: 1.0, contrast: 1.4, bloom: 0.42, rays: 0.22, vignette: 0.5,
  },
  shot: { from: [0, 2.1, 2], to: [0.55, 4.15, -17], fov: 43, sway: [0.2, 0.08, 0.15] },
  make(l) {
    l.sky()
    const uL = { value: LAMPS.map(a => { const p = lampAt(a); return new Vector3(p[0], p[1] + 1.05, p[2]) }) }

    const soil = l.mat({
      decl: LIGHT, uniforms: { uL },
      frag: 'float a=fb(vW.xz*1.1),b=vn(vW.xz*11.); c=mix(vec3(.008,.008,.012),vec3(.016,.026,.018),a); float lf=smoothstep(.56,.72,fb(vW.xz*.45+7.)+(vn(vW.xz*17.)-.5)*.5); c=mix(c,mix(vec3(.035,.006,.008),vec3(.12,.028,.012),vn(vW.xz*8.+3.))*(.4+b),lf); vec3 nn=bend(n,vW.xz*2.5,1.2); vec3 al0=c; c=lit(c,nn,vW,0.,0.)*.55+al0*lamps(vW,nn);',
    })
    l.add(field(-30, 34, -48, 3, 170, 150, h), soil)

    // the stair: every step a row of uneven stones, with two low side walls
    const r = rand(7), p: Part[] = []
    for (let i = -6; i < TOP; i++) {
      const z = FOOT - (i + 0.5) * DEEP, y = Math.max(0, i + 1) * RISE, w = 2.2
      let x = -w / 2
      while (x < w / 2 - 0.05) {
        const s = Math.min(w / 2 - x, 0.4 + r() * 0.55)
        p.push({ g: box(s - 0.025, 0.42, DEEP + 0.06), c: r() < 0.5 ? '#8a828c' : '#706a78', at: [mid(z) + x + s / 2, y - 0.21, z], turn: [0, (r() - 0.5) * 0.03, 0] })
        x += s
      }
      for (const sd of [-1, 1]) p.push({ g: box(0.3, 0.55, DEEP + 0.04), c: '#4c4852', at: [mid(z) + sd * 1.25, y - 0.19 + (r() - 0.5) * 0.04, z], turn: [0, (r() - 0.5) * 0.08, 0] })
    }
    for (let i = 0; i < 6; i++) p.push({ g: box(5.4 - i * 0.02, 0.5, 0.7), c: '#706a78', at: [mid(-29.4), TOP * RISE - 0.25, FOOT - TOP * DEEP - 0.3 - i * 0.68] })
    const stone = l.mat({
      colors: true, decl: LIGHT, uniforms: { uL },
      frag: `float a=fb(vec2(vW.x*3.,(vW.z+vW.y)*4.)),b=vn(vW.xz*23.+vW.y*9.); vec3 nn=bend(n,vec2(vW.x,vW.z+vW.y)*4.,.8); c=vC*(.45+.75*a)*(.85+.3*b);
c=mix(c,vec3(.035,.065,.02),smoothstep(.56,.72,fb(vec2(vW.x*1.3,vW.z*1.1)+3.))); c*=.55+.45*smoothstep(-.6,.2,n.y); vec3 al0=c; c=lit(c,nn,vW,0.,.9)+al0*lamps(vW,nn);`,
    })
    // every lantern stands on a small stone footing set into the slope
    for (const a of LAMPS) { const [x, y, z] = lampAt(a); p.push({ g: box(0.74, 0.7, 0.74), c: '#585260', at: [x, y - 0.35, z], turn: [0, 0.3 * a[1], 0] }) }
    l.add(solid(p), stone, undefined, { cast: true })

    // stone lanterns, their warm cores and the glow around them
    const at = LAMPS.map(a => place(lampAt(a), 0.3 * a[1], 1))
    const lanternStone = l.mat({ colors: true, side: DoubleSide, decl: LIGHT, uniforms: { uL }, frag: 'float a=fb(vec2(vW.x+vW.z,vW.y)*9.); c=vC*(.55+.6*a); vec3 al0=c; c=lit(c,n,vW,0.,.9)+al0*lamps(vW,n)*.45;' })
    l.many(lantern(l), lanternStone, at, { cast: true })
    const core = l.mat({ frag: 'float f=.9+.1*sin(uT*2.7+vK*40.)*sin(uT*1.3+vK*9.); c=mix(vec3(3.2,1.1,.2),vec3(5.,2.6,.8),smoothstep(.5,0.,length(vU-vec2(.5,.45))))*f;', noAir: true })
    l.many(box(0.25, 0.25, 0.25).translate(0, 1.02, 0), core, at)
    const halo = l.mat({
      blend: true, add: true, noAir: true,
      place: 'vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); vec3 c0=m[3].xyz+vec3(0.,1.02,0.); w=c0+normalize(cameraPosition-c0)*.35+(rt*position.x+up*position.y)*1.9;',
      frag: 'float d=length(vU-.5)*2.; al=1.; c=vec3(1.,.36,.08)*pow(max(1.-d,0.),2.6)*.55*(.92+.08*sin(uT*2.1+vK*30.));',
    })
    l.many(new PlaneGeometry(1, 1), halo, at, { order: 8 })

    deer(l)
    gust(l)
    gate(l, mid(-29.4), -29.4, TOP * RISE - 0.03, -0.06, 1.3)

    // the maples that lean over the stair
    const kinds = [
      grow({ seed: 14, tall: 1.9, thick: 0.2, levels: 5, bends: 0.75, rise: 0.012, wide: 1.35, lean: [0.35, 1, 0], kids: 4 }),
      grow({ seed: 52, tall: 2.2, thick: 0.23, levels: 5, bends: 0.65, rise: 0.02, wide: 1.25, lean: [-0.35, 1, 0.05], kids: 4 }),
    ]
    const skin = bark(l, '#3e2630', '#0c060c', 0.1), maple = spray('maple'), maple2 = spray('maple', 11)
    const trees: { k: number; x: number; z: number; s: number; turn: number; a: string; b: string; each: number; big: number }[] = [
      { k: 0, x: -4.3, z: -8.5, s: 1.15, turn: 0.2, a: '#ff3a20', b: '#7a0618', each: 9, big: 0.29 },
      { k: 1, x: 5.6, z: -10.5, s: 1.2, turn: 0.1, a: '#ff5a22', b: '#8c0a12', each: 9, big: 0.3 },
      { k: 1, x: -2.7, z: -17, s: 1.1, turn: 2.6, a: '#ff6a24', b: '#9a0e10', each: 6, big: 0.38 },
      { k: 0, x: 6.2, z: -19, s: 1.3, turn: 3.4, a: '#f0243a', b: '#66082c', each: 6, big: 0.4 },
      { k: 0, x: -3.3, z: -26, s: 1.3, turn: 0.9, a: '#e02c48', b: '#601038', each: 4, big: 0.52 },
      { k: 1, x: 7, z: -29, s: 1.4, turn: 1.7, a: '#ee3438', b: '#6a0c28', each: 4, big: 0.55 },
    ]
    const woods = kinds.map(t => wood(t, 0.012))
    kinds.forEach((t, k) => {
      const own = trees.filter(o => o.k === k)
      l.many(woods[k], skin, own.map(o => place([o.x, h(o.x, o.z) - 0.15, o.z], o.turn, o.s)), { cast: true })
      for (const o of own) crown(l, t.tips, [o.x, h(o.x, o.z) - 0.15, o.z], o.turn, o.s, { map: o.each > 7 ? maple : maple2, a: o.a, b: o.b, each: o.each, big: o.big, spread: 0.44, thru: 1.7, seed: o.z * -3 })
    })

    // the wood behind, fading into the mist
    const painted = (map: Texture, dim: number, deep = '.11,.004,.03', bright = '.38,.016,.012') => l.mat({
      side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: l.keep(map) } },
      shape: 'vH=uv.y;', place: 'w.x+=sin(uT*.6+sd*40.)*uv.y*.07*uWind;',
      frag: `vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.45)/ed+.5,0.,1.); if(al<.02) discard;
vec3 a=mix(vec3(${deep}),vec3(${bright}),smoothstep(.2,.8,fract(vK*5.7))); a=mix(a,vec3(.02,.022,.04),step(.8,fract(vK*3.1))); float g=t.r; c=a*(.2+2.*g*g)*(uAmb*1.1+uSunC*(.12+.35*smoothstep(.5,1.,g)*vH))*mix(.45,1.,vH); c*=${dim.toFixed(2)}*(.45+.9*vn(vW.xz*.23));`,
    })
    const card = painted(cloud(3), 1)
    const far: Matrix4[] = [], q = rand(21)
    for (let i = 0, k = l.n(520); i < k;) {
      const z = -11 - q() * 36, x = mid(z) + (q() < 0.5 ? -1 : 1) * (4 + q() * 17)
      if (z < -31 && Math.abs(x - mid(z)) < 4) continue
      const s = 2.6 + q() * 2.6
      far.push(new Matrix4().compose(new Vector3(x, h(x, z) + s * 0.42, z), new Quaternion(), new Vector3(s * 1.1, s, 1))); i++
    }
    l.many(new PlaneGeometry(1, 1), card, far)
    // low red and dark bushes that close the forest floor
    const low: Matrix4[] = []
    for (let i = 0, k = l.n(1100); i < k; i++) {
      const z = -5 - q() * 34, x = mid(z) + (q() < 0.5 ? -1 : 1) * (2.6 + q() * q() * 17), s = 0.5 + q() * q() * 2.4 + Math.max(0, -z - 16) * 0.04
      low.push(new Matrix4().compose(new Vector3(x, h(x, z) - s * (0.12 + q() * 0.14), z), new Quaternion(), new Vector3(s * (q() < 0.5 ? -1.4 : 1.4), s * (0.6 + q() * 0.5), 1)))
    }
    l.many(new PlaneGeometry(1, 1), painted(cloud(17), 0.62, '.035,.012,.018', '.16,.045,.022'), low)
    mist(l, [{ at: [-7, 8, -24], w: 17, h: 5, a: 0.4 }, { at: [10, 8.6, -27], w: 18, h: 6, a: 0.6 }, { at: [2, 8.4, -34], w: 40, h: 4, a: 0.6 }])

    const boulderRock = rock(l, { rock: '#54505e', dark: '#17121e', grow: '#243420', growAt: 0.6, scale: 5, bump: 1.4, rim: 0.1 })
    const stones: [number, number, number][] = [[-3, -5, 0.55], [-2.3, -4.4, 0.25], [3, -5.8, 0.5], [3.9, -5.2, 0.8], [-2.8, -10, 0.4], [3.6, -15, 0.55], [-1.8, -21, 0.5], [4.8, -23, 0.7]]
    l.many(boulder(6), boulderRock, stones.map(([x, z, s], i) => place([x, h(x, z) + s * 0.2, z], i * 1.9, s)), { cast: true })

    // ferns and low growth in the foreground, painted leaves on a few crossed cards
    const fern = l.mat({
      side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;' + LIGHT, uniforms: { uL, uMap: { value: l.keep(frond(4)) } },
      place: 'w.x+=sin(uT*1.1+sd*30.)*uv.y*.025*uWind;',
      frag: 'vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.3)/ed+.5,0.,1.); if(al<.02) discard; c=mix(vec3(.008,.02,.02),vec3(.05,.085,.035),t.r*fract(vK*7.)); vec3 al0=c; c=lit(c,vec3(0.,1.,0.),vW,.6,0.)+al0*lamps(vW,vec3(0.,1.,0.));',
    })
    const tufts: Matrix4[] = []
    for (let i = 0, k = l.n(700); i < k;) {
      const z = -2.5 - q() * q() * 24, x = mid(z) + (q() < 0.5 ? -1 : 1) * (1.5 + q() * q() * 6), s = 0.25 + q() * 0.4
      tufts.push(place([x, h(x, z) + s * 0.25, z], (q() - 0.5) * 2, s)); i++
    }
    l.many(new PlaneGeometry(1.3, 1), fern, tufts)

    // red leaves lying on the steps
    const leaves = l.mat({ side: DoubleSide, decl: LIGHT, uniforms: { uL }, frag: 'vec2 q=vU*2.-1.; float ang=atan(q.x,q.y); if(length(q)>.45+.55*pow(abs(cos(ang*2.5)),3.)) discard; c=mix(vec3(.16,.002,.012),vec3(.7,.05,.008),vK); vec3 al0=c; c=lit(c,n,vW,.4,0.)+al0*lamps(vW,n);' })
    const lay: Matrix4[] = [], flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
    for (let i = 0, k = l.n(1500); i < k; i++) {
      const step = Math.floor(q() * q() * TOP), back = q(), z = FOOT - (step + back) * DEEP, e = q() * 2 - 1
      const x = mid(FOOT - (step + 0.5) * DEEP) + Math.sign(e) * Math.pow(Math.abs(e), 0.6) * 1.05, s = 0.035 + q() * 0.035
      const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), q() * 6.28).multiply(flat)
      lay.push(new Matrix4().compose(new Vector3(x, (step + 1) * RISE + 0.016 + q() * 0.008, z), turn, new Vector3(s, s, s)))
    }
    l.many(new PlaneGeometry(2, 2), leaves, lay)

    l.shadow([1, 4, -17], 18)
    flakes(l, 260, { kind: 'leaf', a: '#ff3a1a', b: '#a80a14', box: [18, 9, 22], at: [1, 5, -13], size: 0.065, fall: 0.3, drift: 0.45 })
    flakes(l, 90, { kind: 'mote', a: '#ffb060', box: [12, 6, 18], at: [1, 4, -13], size: 0.02, fall: -0.05, drift: 0.12, power: 2.2 })
    flakes(l, 30, { kind: 'leaf', a: '#ff3a1a', b: '#9a0814', box: [6, 3.4, 3], at: [0.4, 2.6, -2.4], size: 0.042, fall: 0.22, drift: 0.35, blur: 0.4 })
    flakes(l, 6, { kind: 'leaf', a: '#b8100c', b: '#70040c', box: [1.6, 1, 0.4], at: [0.2, 2.4, 0.6], size: 0.05, fall: 0.03, drift: 0.05, blur: 0.8, lens: true })

  },
}
export default scene
