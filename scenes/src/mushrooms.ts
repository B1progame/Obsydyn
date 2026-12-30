// A forest at night: moonlight, a still pool, moss, and clusters of softly glowing fungi a little larger than life.
import { BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, LatheGeometry, Matrix4, Quaternion, Vector2, Vector3, Vector4, PlaneGeometry } from 'three'
import { boulder, fbm, field, rand, rgb, ridged, smooth, type Build, type Land } from '../../app/src/lib/land/kit'
import { crown, flakes, mist, place, spray, strew, wood, type Grown, type Limb } from '../../app/src/lib/land/plants'

const SUN: [number, number, number] = [0.2, 0.3, -1]
const pool = (x: number, z: number) => Math.hypot((x + 0.9) / 2.5, (z + 6.6) / 3.6) + fbm(x * 0.7, z * 0.7, 3) * 0.28
const h = (x: number, z: number) => {
  const d = pool(x, z)
  return -0.45 + 0.57 * smooth(0.65, 1.2, d) + (fbm(x * 0.35 + 3, z * 0.35, 4) * 0.5 + 0.2 + fbm(x * 1.7, z * 1.7, 3) * 0.07) * smooth(1, 2, d)
}

/** where the light of the fungi comes from: x, y, z and how strong */
const LAMPS: [number, number, number, number][] = [[1.9, 0.85, -5, 1], [2.9, 0.5, -5.6, 0.5], [-2.7, 0.75, -4.7, 0.35], [1.1, 0.25, -3.2, 0.14], [-3.3, 0.6, -9.5, 0.45], [4.4, 0.8, -10.5, 0.55], [0.4, 0.3, -12, 0.35], [-6, 1.2, -15, 0.6]]
/** Once a round a slow wave of light runs out from the big parasol through all the fungi. */
const WAVE = `float wave(vec3 w){ float t=mod(uT+20.,34.); float d=length((w.xz-vec2(1.9,-5.))*vec2(1.,.8)); float k=(d-(t-2.)*1.5)/1.3; return exp(-k*k)*exp(-d*.05)*smoothstep(0.,2.,t)*smoothstep(16.,11.,t); }
`
/** what a surface of colour `a` picks up from them */
const GLOW = WAVE + `uniform vec4 uL[8]; uniform vec3 uG;
vec3 glow(vec3 a,vec3 n,vec3 w){ vec3 s=vec3(0.); for(int i=0;i<8;i++){ vec3 v=uL[i].xyz-w; float d=dot(v,v); s+=uG*uL[i].w/(1.+d*2.6)*max(dot(n,v*inversesqrt(d+.02))*.7+.3,0.); } return a*s*(.88+.12*sin(uT*.62))*(1.+1.3*wave(w)); }`

/** A cap as a turned shape: `bell` high and narrow, else a broad dome; the rim waves. */
function cap(seed: number, bell: boolean, under: boolean, seg: number): BufferGeometry {
  const pts: Vector2[] = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12, r = under ? 1 - t * 0.93 : t * 1.0 + 0.001
    const dome = bell ? 1.05 * Math.pow(Math.max(0, 1 - r * r), 0.62) + 0.08 * Math.pow(Math.max(0, 1 - r * 4), 2) : 0.52 * Math.pow(Math.max(0, 1 - r * r), 0.8) + 0.07 * Math.max(0, 1 - r * 3)
    pts.push(new Vector2(r, under ? dome * 0.45 : dome))
  }
  if (!under) pts.reverse()
  const g = new LatheGeometry(pts, seg), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z), a = Math.atan2(z, x)
    const k = 1 + 0.11 * fbm(Math.cos(a) * 2 + seed, Math.sin(a) * 2, 3) * r, lift = (0.09 * fbm(Math.cos(a) * 3.5 + seed * 3, Math.sin(a) * 3.5, 3) + 0.018 * Math.sin(a * 23)) * r * r * r
    p.setXYZ(i, x * k, p.getY(i) + lift, z * k)
  }
  g.computeVertexNormals(); return g
}
function stalk(): BufferGeometry {
  const g = new CylinderGeometry(1, 1.35, 1, 14, 12, true), p = g.attributes.position
  g.translate(0, 0.5, 0)
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.5 * Math.pow(Math.max(0, 1 - y * 4), 2) - 0.18 * Math.sin(y * 3.14); p.setXYZ(i, p.getX(i) * k + Math.sin(y * 2.6) * 0.9 * (1 - y), y, p.getZ(i) * k) }
  g.computeVertexNormals(); return g
}

function stem(seed: number): BufferGeometry {
  const g = new CylinderGeometry(1, 1, 1, 30, 40, true), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), v = p.getY(i) + 0.5, y = v * v * 9 + v * 5 - 0.4
    const R = (1 - y * 0.014) * (1 + 1.1 * Math.pow(Math.max(0, 1 - Math.max(0, y) / 1.5), 2.6) * (0.3 + 1.2 * ridged(x * 2.1 + seed, z * 2.1, 3)) + 0.13 * fbm(x * 3 + seed, z * 3 + y * 0.3, 3))
    p.setXYZ(i, x * R + Math.sin(y * 0.22 + seed) * 0.25, y, z * R)
  }
  g.computeVertexNormals(); return g
}

function fern(seed: number): BufferGeometry {
  const r = rand(seed), P: number[] = [], N: number[] = [], U: number[] = []
  for (let f = 0; f < 11; f++) {
    const a = f / 11 * 6.283 + r() * 0.5, len = 0.7 + r() * 0.5, lift = 0.7 + r() * 0.7, c = Math.cos(a), s = Math.sin(a)
    const at = (t: number) => [c * len * t * 0.9, len * (t * lift - t * t * 0.7), s * len * t * 0.9]
    for (let k = 1; k < 16; k++) {
      const t = k / 16, m = at(t), n = at(t + 0.08), w = 0.16 * Math.sin(Math.PI * Math.min(0.93, t * 0.85 + 0.1)) * len
      for (const side of [-1, 1]) { P.push(...m, n[0] - s * w * side, n[1] - w * 0.2, n[2] + c * w * side, ...at(t + 0.052)); for (let j = 0; j < 3; j++) N.push(c * 0.25, 1, s * 0.25); U.push(0, t, 1, t, 0, t) }
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2))
  return g
}

// a small card that always faces the camera, round `at`, `z` to every side
const CARD = 'vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=at+(rt*position.x+up2*position.y)*z; vN=vec3(0.,1.,0.);'

/** Spores drifting out from under the two parasols, rising and leaning away on the night air. */
function spores(l: Land) {
  const r = rand(77), k = l.n(260), list: Matrix4[] = []
  for (let i = 0; i < k; i++) list.push(new Matrix4().makeTranslation(i % 3 ? 0 : 1, r(), r()))
  const m = l.mat({
    side: DoubleSide, blend: true, add: true, noAir: true, decl: WAVE,
    place: `{ vec3 s=m[3].xyz; bool small=s.x>.5; float life=fract(uT/11.+s.y), a=s.z*6.2832+sd*3.;
vec3 from=small?vec3(2.66,.5,-4.66):vec3(1.79,.82,-4.96); float R=(small?.2:.36)*sqrt(fract(sd*7.3));
float out_=R+.34*life;
vec3 at=from+vec3(cos(a)*out_-.75*life*life+.06*sin(uT*.9+sd*30.+life*6.), -.1*sin(life*3.14)+.95*life*life, sin(a)*out_*.8+.05*cos(uT*.7+sd*20.));
float z=.0055+.006*fract(sd*13.7); vH=smoothstep(0.,.12,life)*smoothstep(1.,.45,life)*(.55+.45*sin(uT*(1.3+sd*2.)+sd*40.))*(1.+1.6*wave(from)); ${CARD} }`,
    frag: 'float d=length(vU*2.-1.); al=smoothstep(1.,.15,d)*vH*.85; c=vec3(.3,1.,.72);',
  })
  l.many(new PlaneGeometry(2, 2), m, list, { order: 11 })
}

/** A few fireflies wandering over the moss, and two pale moths that keep coming back to the big cap. */
function insects(l: Land) {
  const r = rand(91), list: Matrix4[] = []
  for (let i = 0; i < 17; i++) {
    const moth = i < 2, x = moth ? 1.9 : -3.6 + r() * 7.4, z = moth ? -4.85 : -3.4 - r() * r() * 9, y = moth ? 1.14 + i * 0.12 : 0.3 + r() * 1.1
    list.push(new Matrix4().makeScale(moth ? 2 : 1, 1, 1).setPosition(x, y, z))
  }
  const m = l.mat({
    side: DoubleSide, blend: true, noAir: true, decl: 'varying float vMoth;',
    place: `{ vec3 home=m[3].xyz; vMoth=step(1.5,length(m[0].xyz)); float t=uT+sd*200.; vec3 at; float z;
if(vMoth>.5){ float a=uT*(.55+.2*sd)+sd*40.; at=home+vec3(cos(a)*.52+.13*sin(t*2.3), .14*sin(a*1.7)+.05*sin(t*5.1), sin(a)*.3+.1*cos(t*1.9)); z=.038; }
else { at=home+vec3(sin(t*.21)*.7+sin(t*.57)*.25, sin(t*.33)*.22+sin(t*.9)*.08, cos(t*.17)*.8+sin(t*.49)*.2); z=.034; }
vH=vMoth>.5?1.:smoothstep(.1,.75,sin(t*.9+sin(t*.37)*2.)); ${CARD} }`,
    frag: `vec2 q=vU*2.-1.;
if(vMoth>.5){ float open=.3+.7*abs(sin(uT*15.+vK*30.)); vec2 p=vec2(abs(q.x)/open,q.y-abs(q.x)*.35);
  float wing=smoothstep(1.,.82,length((p-vec2(.48,.12))*vec2(1.9,2.1))), hind=smoothstep(1.,.8,length((p-vec2(.3,-.32))*vec2(2.8,3.)));
  float body=smoothstep(1.,.6,length(q*vec2(8.,2.2))); al=max(max(wing,hind)*.85,body); c=mix(vec3(.34,.52,.46)*(.7+.5*wing),vec3(.07,.08,.07),body); }
else { float d=length(q); al=(smoothstep(.3,.08,d)+exp(-d*d*5.)*.45*smoothstep(1.,.6,d))*vH; c=vec3(.75,1.,.35)*(1.+smoothstep(.3,0.,d)); }`,
  })
  l.many(new PlaneGeometry(2, 2), m, list, { order: 12 })
}

/** Dew dripping into the pool: rings that widen and die, in three places. */
function drips(l: Land) {
  const g = new PlaneGeometry(5.4, 7.4); g.rotateX(-Math.PI / 2)
  const m = l.mat({
    blend: true, add: true, noAir: true,
    frag: `vec2 p=vW.xz; float sum=0.;
for(int i=0;i<3;i++){ float fi=float(i), period=7.+fi*2.3, t=mod(uT+fi*3.1,period), round=floor((uT+fi*3.1)/period);
  vec2 o=vec2(-.9,-6.3)+(vec2(h21(vec2(fi,round)),h21(vec2(round,fi+5.)))-.5)*vec2(2.4,3.2);
  float d=length(p-o), R=t*.3, age=smoothstep(0.,.25,t)*smoothstep(4.4,.8,t);
  for(int k=0;k<3;k++){ float rk=R-float(k)*.13; if(rk>0.){ float x=(d-rk)/(.03+fwidth(d)*1.5+t*.006); sum+=exp(-x*x)*(1.-float(k)*.3)*age; } }
}
float near=smoothstep(2.9,1.2,length((p-vec2(-.9,-6.6))*vec2(1.2,.8)));
c=vec3(.28,.46,.75)*sum*.22*near*(.6+.8*vn(p*3.+uT*.3)); al=1.;`,
  })
  l.add(g, m, [-0.9, 0.006, -6.6], { order: 1 })
}

const scene: Build = {
  look: {
    sun: SUN, sunCol: '#a8c4ff', sunPow: 1.7, disc: 0.022, glow: '#5a7cc0', glowPow: 0.6,
    top: '#050b1a', mid: '#122442', hor: '#2b4a66', sky: '#35507a', ground: '#10161a', amb: 0.62,
    haze: [0.028, 0.09, 0, 0.92], stars: 0.6, clouds: 0.35, cloudCol: '#51688c', cloudDark: '#0c1428', cloudScale: 1.3,
    exposure: 1.25, dark: '#0a1826', light: '#d4e8ff', tint: 0.18, sat: 0.95, contrast: 1.2, bloom: 0.5, rays: 0.2, vignette: 0.5,
  },
  shot: { from: [0, 1.15, 0.6], to: [0.1, 1.08, -6], fov: 46, sway: [0.14, 0.035, 0.05] },
  make(l: Land) {
    l.sky()
    const u = { uL: { value: LAMPS.map(p => new Vector4(...p)) }, uG: { value: rgb('#48e8b8', 0.95) } }
    const lamp = (frag: string, o: { place?: string } = {}) => l.mat({ side: DoubleSide, uniforms: u, decl: GLOW, frag, place: o.place })
    const soil = lamp(`float a=fb(vW.xz*.9),b=fb(vW.xz*4.+a*3.),f=vn(vW.xz*27.); vec3 al_=mix(vec3(.022,.016,.012),vec3(.095,.06,.033),smoothstep(.35,.7,b*.55+f*.45)); al_=mix(al_,vec3(.022,.075,.022)*(.6+f),smoothstep(.42,.62,a+(f-.5)*.25));
al_=mix(al_,vec3(.012,.012,.01),smoothstep(.07,-.08,vW.y)); vec3 nn=bend(n,vW.xz*7.,2.2); c=lit(al_,nn,vW,.1,0.)+glow(al_,nn,vW);`)
    l.add(field(-45, 45, -65, 3, 300, 320, h, 2), soil)
    l.sea(0, { deep: '#030c10', wave: 0.014, scale: 2, size: 90, mirror: 1, glint: 0.35 })

    // old trunks around the clearing
    const bark = lamp(`vec2 p=vec2(vU.x*42.+vK*30.,vW.y); float f=abs(vn(vec2(p.x*.9+vn(vec2(p.x*.3,p.y*2.))*1.6,p.y*.9))-.5)*3.,e=fb(vec2(p.x*2.,p.y*7.)); vec3 al_=mix(vec3(.012,.009,.007),vec3(.12,.09,.065),smoothstep(.1,.9,f))*(.5+e);
al_=mix(al_,vec3(.025,.085,.025)*(.4+1.2*fb(vW.xy*19.+vW.z*7.)),smoothstep(.5,.66,fb(vec2(p.x*.14,p.y*1.3)+4.)+smoothstep(1.2,0.,vW.y)*.28)); vec3 nn=bend(n,p*vec2(.8,3.),2.4); c=lit(al_,nn,vW,0.,.7)+glow(al_,nn,vW);`)
    const r = rand(13), trunks: { x: number; z: number; R: number }[] = [{ x: -4.3, z: -6.2, R: 0.62 }, { x: 4.5, z: -7.2, R: 0.72 }, { x: -5.2, z: -13, R: 0.55 }, { x: 2.7, z: -14, R: 0.34 }, { x: 7.6, z: -15, R: 0.6 }, { x: -2.6, z: -19, R: 0.45 }]
    for (let i = 0; i < 600 && trunks.length < 80; i++) {
      const x = (r() - 0.5) * 66, z = -15 - r() * 40, R = 0.14 + r() * r() * 0.55
      if (Math.abs(x - 0.2 * -z * 0.9) < 1.6 || trunks.some(t => Math.hypot(t.x - x, t.z - z) < t.R + R + 1.1)) continue
      trunks.push({ x, z, R })
    }
    const up = new Vector3(0, 1, 0)
    for (let v = 0; v < 3; v++) l.many(stem(v * 2.9 + 1), bark, trunks.filter((_, i) => i % 3 === v).map(t => place([t.x, h(t.x, t.z), t.z], Math.PI + (r() - 0.5), [t.R, 1.8, t.R], new Vector3((r() - 0.5) * 0.08, 1, (r() - 0.5) * 0.05))), { cast: true })
    const mossy = lamp(`float a=fb(vW.xz*6.+vW.y*4.),f=vn(vW.xz*31.+vW.y*23.); vec3 al_=mix(vec3(.04,.042,.045),vec3(.11,.105,.1),a); al_=mix(al_,vec3(.022,.08,.022)*(.4+1.3*f),smoothstep(.45,.7,n.y+(a-.5))); vec3 nn=bend(n,vW.xz*9.+vW.y*6.,2.); c=lit(al_,nn,vW,.1,.5)+glow(al_,nn,vW);`)
    // a fallen log by the water: closed at both ends, its own length lying along x
    const logAt = new Vector3(-3.5, 0.3, -5.2), logQ = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.4), logR = 0.24
    const log = new CylinderGeometry(logR, logR * 1.12, 3.4, 26, 30); log.rotateZ(-Math.PI / 2)
    { const p = log.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.14 * fbm(x * 3, Math.atan2(y, z) * 2, 3) + 0.07 * ridged(x * 1.4, Math.atan2(y, z) * 3, 3); p.setXYZ(i, x + (Math.abs(x) > 1.69 ? fbm(y * 9, z * 9, 3) * 0.05 : 0), y * k, z * k) } log.computeVertexNormals() }
    l.add(log, mossy, logAt.toArray(), { cast: true }).quaternion.copy(logQ)
    const onLog = l.scene.children[l.scene.children.length - 1]; onLog.updateMatrix()

    // boughs and leaves closing the top, black against the sky
    const tips: Grown['tips'] = [], limbs: Limb[] = []
    for (const t of trunks) for (let k = 0; k < 6; k++) {
      const y = 3.4 + r() * 5, a = r() * 6.283, len = 1 + r() * 2.4, from = new Vector3(t.x + Math.cos(a) * t.R * 0.7, y, t.z + Math.sin(a) * t.R * 0.7)
      const p = [from], q = [0.03 + r() * 0.05]
      for (let j = 1; j <= 4; j++) { const s = j / 4; p.push(from.clone().add(new Vector3(Math.cos(a) * len * s + (r() - 0.5) * 0.3, len * (0.5 * s - 0.4 * s * s) + (r() - 0.5) * 0.3, Math.sin(a) * len * s))); q.push(q[0] * (1 - 0.85 * s)); if (j > 1) for (let n = 0; n < 3; n++) tips.push({ at: p[j].clone().add(new Vector3((r() - 0.5) * 0.8, (r() - 0.5) * 0.5, (r() - 0.5) * 0.8)), dir: up }) }
      limbs.push({ p, r: q })
    }
    l.add(wood({ limbs, tips: [] }), bark)
    const young = strew(l, 70, { near: 11, far: 40, h, seed: 23, power: 1, ok: (x, z) => pool(x, z) > 1.5 && Math.abs(x + 0.18 * z) > 1.4 })
    for (const p of young) for (let i = 0; i < 45; i++) tips.push({ at: new Vector3(p.x + (p.r() - 0.5) * 1.8, p.y + p.r() * p.r() * 1.7, p.z + (p.r() - 0.5) * 1.8), dir: up })
    crown(l, tips, [0, 0, 0], 0, 1, { map: spray('leaf', 31), a: '#1c3a34', b: '#02070a', each: 2.5, big: 0.45, spread: 0.3, thru: 0.5, seed: 8, cast: false })

    // ferns and stones
    const leaf = lamp('vec3 al_=mix(vec3(.008,.028,.016),vec3(.04,.14,.055),clamp(vU.y*.8+vK*.5-.2,0.,1.))*(.7+.6*vn(vW.xz*23.)); c=lit(al_,n,vW,.55,.0)+glow(al_,vec3(0.,1.,0.),vW)*.8;', { place: 'w.x+=sin(uT*.8+sd*40.+w.z)*.012*uv.y*uWind;' })
    for (const [seed, k, near, far] of [[2, 40, 3, 9], [9, 190, 7, 20], [14, 210, 18, 40]] as const) {
      const at = strew(l, l.n(k), { near, far, h, seed, power: 1, ok: (x, z) => pool(x, z) > 1.25 && Math.hypot(x - 2.2, z + 4.6) > 2.1 && !(x > 0.2 && x < 2.7 && z > -4.8) })
      l.many(fern(seed), leaf, at.map(p => { const s = 0.3 + p.r() * 0.55; return place([p.x, p.y - 0.04, p.z], p.r() * 6.283, s) }), { cast: true })
    }
    const stones = strew(l, 180, { near: 2.2, far: 22, h, seed: 6, power: 1.3, ok: (x, z) => pool(x, z) > 0.8 && (pool(x, z) < 1.5 || fbm(x * 0.6, z * 0.6, 2) > 0.2) })
    l.many(boulder(3, 0.7, 16), mossy, stones.map(p => { const s = 0.05 + p.r() * p.r() * 0.36; return place([p.x, p.y + s * 0.05, p.z], p.r() * 6, [s, s * 0.75, s * (0.7 + p.r() * 0.5)]) }), { cast: true })
    // moss tufts and needles make the floor rough
    const tuft = new LatheGeometry([new Vector2(0.014, 0), new Vector2(0.006, 0.6), new Vector2(0.001, 1)], 3)
    const moss = lamp('vec3 al_=mix(vec3(.012,.04,.012),vec3(.06,.17,.04),vU.y*(.5+vK)); c=lit(al_,vec3(0.,1.,0.),vW,.4,0.)+glow(al_,vec3(0.,1.,0.),vW);')
    l.many(tuft, moss, strew(l, l.n(7000), { near: 1.6, far: 12, h, seed: 44, power: 1.2, ok: (x, z) => pool(x, z) > 1.05 && fbm(x * 1.3, z * 1.3, 3) > 0.02 }).map(p => place([p.x, p.y - 0.01, p.z], p.r() * 6, [0.5 + p.r() * 0.5, 0.03 + p.r() * 0.08, 0.6], new Vector3((p.r() - 0.5) * 0.9, 1, (p.r() - 0.5) * 0.9))))

    // the fungi: most are tiny bonnets, a few broad parasols
    const skin = l.mat({ side: DoubleSide, decl: WAVE, frag: `float a=vU.x*6.2832; float rim=1.-vU.y; float e=fb(vec2(cos(a),sin(a))*7.+vU.y*9.+vK*30.), line=pow(.5+.5*sin(a*46.+e*9.),3.)*fb(vec2(a*5.,vU.y*4.));
vec3 tint=mix(vec3(.10,.62,.46),vec3(.18,.50,.66),smoothstep(.4,.7,vK)); tint=mix(tint,vec3(.75,.45,.16),step(.93,vK));
vec3 al_=mix(vec3(.10,.12,.10),vec3(.22,.18,.12),e); c=lit(al_,n,vW,.2,1.1); float thin=smoothstep(.15,1.,vU.y<.5?vU.y*2.:1.);
float edge=smoothstep(.55,0.,vU.y); c+=tint*(.05+edge*(.34+line*.22)+smoothstep(.62,.8,fb(vec2(cos(a),sin(a))*13.+vU.y*21.))*.2)*(.6+.8*e)*(.8+.2*sin(uT*.8+vK*40.))*(1.+2.2*wave(vW));` })
    const gills = l.mat({ side: DoubleSide, decl: WAVE, frag: `float a=vU.x*6.2832; float line=abs(fract(vU.x*64.+vn(vec2(vU.x*200.,vU.y*3.))*.25)-.5)*2.; vec3 tint=mix(vec3(.16,.95,.66),vec3(.3,.78,1.),smoothstep(.4,.7,vK)); tint=mix(tint,vec3(1.,.66,.26),step(.93,vK));
c=tint*(.12+.72*pow(line,1.6))*(1.15-vU.y*.55)*(.8+.2*sin(uT*.8+vK*40.))*(1.+1.3*wave(vW))+vec3(.02);` })
    const flesh = l.mat({ side: DoubleSide, decl: WAVE, frag: `float f=vn(vec2(vU.x*60.,vU.y*5.)); vec3 al_=vec3(.20,.21,.18)*(.6+.7*f); c=lit(al_,n,vW,.3,.8); vec3 tint=mix(vec3(.12,.7,.5),vec3(.2,.55,.75),smoothstep(.4,.7,vK)); tint=mix(tint,vec3(.8,.5,.2),step(.93,vK)); c+=tint*(.03+.3*pow(vU.y,2.5))*(.6+.8*f)*(1.+2.*wave(vW));` })
    type F = { at: Vector3; tall: number; R: number; bell: boolean; lean: Vector3; turn: number }
    const fungi: F[] = []
    const one = (x: number, z: number, tall: number, R: number, bell: boolean, lx = 0, lz = 0, y = h(x, z)) => fungi.push({ at: new Vector3(x, y - 0.03, z), tall, R, bell, lean: new Vector3(lx, 1, lz), turn: r() * 6.283 })
    one(1.9, -5, 0.95, 0.5, false, -0.12, 0.05); one(2.55, -4.7, 0.58, 0.3, false, 0.2, 0.08); one(1.45, -4.45, 0.34, 0.19, false, -0.2, 0.15)
    one(3, -5.7, 0.62, 0.2, true, 0.18, -0.05); one(2.2, -4.2, 0.2, 0.09, true, 0.1, 0.25)
    const cluster = (cx: number, cz: number, n: number, spread: number, size: number) => {
      for (let i = 0; i < n; i++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * spread, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, s = size * (0.35 + r() * r() * 1.1)
        if (pool(x, z) < 1.02) continue
        one(x, z, s * (1.6 + r() * 1.2), s * (0.55 + r() * 0.25), true, Math.cos(a) * 0.35 + (r() - 0.5) * 0.2, Math.sin(a) * 0.35 + (r() - 0.5) * 0.2)
      }
    }
    cluster(1.6, -4.3, 30, 0.55, 0.055); cluster(2.9, -4.9, 24, 0.5, 0.06); cluster(-2.9, -4.2, 34, 0.5, 0.075); cluster(1.1, -3.1, 16, 0.3, 0.045); cluster(-3.3, -9.5, 30, 0.7, 0.11); cluster(4.4, -10.5, 36, 0.8, 0.12); cluster(0.4, -12, 24, 0.9, 0.1); cluster(-6, -15, 30, 1.4, 0.16); cluster(2, -18, 40, 4, 0.12)
    // some grow out of the log, each rooted on its bark
    for (let i = 0; i < 34; i++) {
      const x = -0.3 + r() * 1.8, th = 0.15 + r() * 1.3, out = new Vector3(0, Math.cos(th), Math.sin(th)).applyQuaternion(logQ)
      const p = new Vector3(x, 0, 0).applyQuaternion(logQ).add(logAt).addScaledVector(out, logR * 1.04)
      one(p.x, p.z, 0.07 + r() * 0.08, 0.025 + r() * 0.035, true, out.x * 0.8, out.z * 0.8, p.y)
    }
    for (const bell of [false, true]) {
      const mine = fungi.filter(f => f.bell === bell), seg = bell ? 26 : 72
      const top = (f: F) => f.at.clone().addScaledVector(f.lean.clone().normalize(), f.tall)
      const M = mine.map(f => place(top(f).toArray(), f.turn, f.R, f.lean))
      l.many(cap(bell ? 3 : 5, bell, false, seg), skin, M, { cast: !bell })
      l.many(cap(bell ? 3 : 5, bell, true, seg), gills, M)
      l.many(stalk(), flesh, mine.map(f => place(f.at.toArray(), 0, [f.R * 0.16, f.tall + f.R * 0.2, f.R * 0.16], f.lean)), { cast: true })
    }

    spores(l)
    insects(l)
    drips(l)

    mist(l, [{ at: [-1, 0.25, -9], w: 9, h: 0.8, a: 0.5 }, { at: [3, 0.6, -17], w: 30, h: 2.4, a: 0.55 }, { at: [-12, 1.2, -26], w: 44, h: 4, a: 0.6 }, { at: [6, 3, -42], w: 80, h: 9, a: 0.6 }], '#22405a')
    l.shadow([0, 0, -9], 16)
    flakes(l, 260, { kind: 'mote', a: '#7affd0', b: '#a8d8ff', box: [9, 2.6, 11], at: [0.4, 1.2, -6], size: 0.008, fall: -0.035, drift: 0.05, power: 1.5 })
    flakes(l, 14, { kind: 'mote', a: '#8cf0cc', box: [3, 1.2, 1.4], at: [0.6, 1.2, -1.6], size: 0.009, fall: -0.02, drift: 0.04, blur: 0.8 })
  },
}
export default scene
