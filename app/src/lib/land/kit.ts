// Live landscapes behind the interface: sky, haze, light, shadow, sea, ground and the film look they all share.
// Everything that does not move (shadow, mirror image in the water) is drawn once; a frame is a handful of draws.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DepthTexture, DoubleSide, FrontSide, HalfFloatType, InstancedMesh, LinearFilter,
  Matrix4, Mesh, NoToneMapping, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, SphereGeometry, UnsignedIntType, Vector2, Vector3,
  Vector4, WebGLRenderer, WebGLRenderTarget, LinearSRGBColorSpace, type IUniform, type Object3D, type Side, type Texture,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { view } from './pace'

export type V3 = [number, number, number]
export type Height = (x: number, z: number) => number
/** Colours are what the eye sees (sRGB); light may be brighter than 1. */
export type Look = {
  sun: V3; sunCol: string; sunPow: number; disc?: number; glow: string; glowPow?: number
  top: string; mid: string; hor: string; sky: string; ground: string; amb: number
  /** density per metre, how fast it thins upwards, the height it lies at, the most it covers */
  haze: [number, number, number, number]
  clouds?: number; cloudCol?: string; cloudDark?: string; cloudScale?: number; stars?: number
  exposure?: number; dark?: string; light?: string; tint?: number; sat?: number; contrast?: number; bloom?: number; rays?: number; vignette?: number
}
export type Shot = { from: V3; to: V3; fov: number; sway?: V3 }

export const rgb = (c: string, k = 1) => { const x = new Color(c); return new Vector3(x.r * k, x.g * k, x.b * k) }

// ------------------------------------------------------------------ numbers that look random and never change
export function rand(seed: number) {
  let a = seed * 1e6 + 0x6d2b79f5 | 0
  return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}
const hash = (x: number, y: number) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296 }
export function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * f * (f * (f * 6 - 15) + 10), v = g * g * g * (g * (g * 6 - 15) + 10)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1
}
export function fbm(x: number, y: number, oct = 5, gain = 0.5) {
  let s = 0, a = 1, n = 0
  for (let i = 0; i < oct; i++) { s += a * noise(x, y); n += a; a *= gain; const t = x * 1.62 + y * 1.18 + 7.3; y = y * 1.62 - x * 1.18 + 3.1; x = t }
  return s / n
}
/** Sharp crests, soft valleys: 0 to 1. */
export function ridged(x: number, y: number, oct = 6) {
  let s = 0, a = 0.5, w = 1, n = 0
  for (let i = 0; i < oct; i++) { let r = 1 - Math.abs(noise(x, y)); r *= r * w; w = Math.min(1, r * 2); s += r * a; n += a; a *= 0.5; const t = x * 1.64 + y * 1.2 + 5.7; y = y * 1.64 - x * 1.2 + 9.2; x = t }
  return s / n
}
export const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
export const mix = (a: number, b: number, t: number) => a + (b - a) * t

// ------------------------------------------------------------------ what every surface knows
export const COMMON = /* glsl */`
precision highp float;
uniform float uT, uWind, uClip, uShOn; uniform vec3 uSun, uSunC, uTop, uMid, uHor, uGlow, uAmb, uGnd; uniform vec4 uHaze;
uniform sampler2D uShMap; uniform mat4 uShM;
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
const mat2 RT=mat2(1.62,1.18,-1.18,1.62);
float fb(vec2 p){ float s=0.,a=.5; for(int i=0;i<4;i++){ s+=a*vn(p); p=RT*p+7.1; a*=.5; } return s/.9375; }
vec3 skyBase(vec3 d){
  float h=max(d.y,0.);
  vec3 c=mix(uHor,uMid,smoothstep(0.,.2,h)); c=mix(c,uTop,smoothstep(.08,.62,h));
  float s=max(dot(d,uSun),0.);
  return c+uGlow*(pow(s,5.)*.22+pow(s,28.)*.4+pow(s,220.)*.7);
}
vec3 air(vec3 c,vec3 w){
  vec3 v=w-cameraPosition; float l=length(v); vec3 d=v/l; float dy=clamp(v.y*uHaze.y,-20.,20.);
  float f=uHaze.x*l*exp(clamp(-(cameraPosition.y-uHaze.z)*uHaze.y,-20.,8.))*(abs(dy)>1e-3?(1.-exp(-dy))/dy:1.);
  return mix(c,skyBase(normalize(vec3(d.x,max(d.y,0.)*.7+.015,d.z))),min(1.-exp(-f),uHaze.w));
}
float shade(vec3 w){
  if(uShOn<.5) return 1.;
  vec3 s=(uShM*vec4(w,1.)).xyz; if(any(lessThan(s,vec3(.002)))||any(greaterThan(s,vec3(.998)))) return 1.;
  float o=0.; vec2 px=1.6/vec2(textureSize(uShMap,0)); float a=h21(floor(w.xz*90.))*6.28; vec2 r=vec2(cos(a),sin(a));
  o+=step(s.z-.0016,texture2D(uShMap,s.xy+r*px).r); o+=step(s.z-.0016,texture2D(uShMap,s.xy-r*px).r);
  o+=step(s.z-.0016,texture2D(uShMap,s.xy+vec2(-r.y,r.x)*px*1.9).r); o+=step(s.z-.0016,texture2D(uShMap,s.xy-vec2(-r.y,r.x)*px*1.9).r);
  return o*.25;
}
/* a: colour, thru: how much light comes through a leaf, rim: bright edge against the light */
vec3 lit(vec3 a,vec3 n,vec3 w,float thru,float rim){
  vec3 V=normalize(cameraPosition-w); float sh=shade(w), d=dot(n,uSun), toward=pow(max(dot(-V,uSun),0.),3.);
  vec3 L=uSunC*(max(d,0.)*(1.-thru*.5)+thru*(max(-d,0.)*.55+toward*.9))*sh+mix(uGnd,uAmb,n.y*.5+.5);
  return a*L+uSunC*rim*sh*pow(1.-abs(dot(n,V)),3.)*(.25+toward)*.35;
}
vec3 bend(vec3 n,vec2 p,float k){ float e=.35,a=fb(p),b=fb(p+vec2(e,0)),c=fb(p+vec2(0,e)); return normalize(n+vec3(a-b,0.,a-c)*k); }
float gust(vec2 p){ return vn(p*.13+vec2(uT*.55,uT*.16))*.75+vn(p*.6+vec2(uT*1.3,0.))*.25; }
`
export type Bits = {
  /** extra declarations for both halves */
  decl?: string
  /** changes `p` and `n` before the object is placed; `m` is where it goes, `sd` a number of its own (0..1) */
  shape?: string
  /** changes the placed point `w` */
  place?: string
  /** sets `c` (light, linear) and may set `al`; vW point, vN normal, vU place on the surface, vK own number, vH free value */
  frag: string
  side?: Side; blend?: boolean; add?: boolean; cover?: boolean; noAir?: boolean; uniforms?: Record<string, IUniform>; colors?: boolean; noDepth?: boolean
}

export type Quality = 0 | 1 | 2
export class Land {
  scene = new Scene()
  cam: PerspectiveCamera
  sizes = new Vector2(1, 1)
  u: Record<string, IUniform>
  bag: { dispose(): void }[] = []
  private depthOf = new Map<ShaderMaterial, ShaderMaterial>()
  private light?: { at: V3; size: number; px: number }
  /** Landscapes on GitHub read this too (terraces). What they use may not change without a new KIT number in wallnet.rs. */
  private mirror?: { rt: WebGLRenderTarget; cam: PerspectiveCamera; y: number }
  private movers: ((t: number) => void)[] = []

  constructor(public r: WebGLRenderer, public look: Look, public shot: Shot, public q: Quality) {
    const s = new Vector3(...look.sun).normalize()
    this.u = {
      uT: { value: 0 }, uWind: { value: 1 }, uClip: { value: -1e9 }, uShOn: { value: 0 }, uSun: { value: s }, uSunC: { value: rgb(look.sunCol, look.sunPow) },
      uTop: { value: rgb(look.top) }, uMid: { value: rgb(look.mid) }, uHor: { value: rgb(look.hor) }, uGlow: { value: rgb(look.glow, look.glowPow ?? 1) },
      uAmb: { value: rgb(look.sky, look.amb) }, uGnd: { value: rgb(look.ground, look.amb) }, uHaze: { value: new Vector4(...look.haze) }, uShMap: { value: null }, uShM: { value: new Matrix4() },
    }
    this.cam = new PerspectiveCamera(shot.fov, 16 / 9, 0.12, 9000)
    this.aim(0)
  }
  /** how many of something: fewer on a weak graphics chip */
  n(k: number) { return Math.round(k * [0.35, 0.7, 1][this.q]) }
  each(f: (t: number) => void) { this.movers.push(f) }
  keep<T extends { dispose(): void }>(x: T): T { this.bag.push(x); return x }

  mat(b: Bits): ShaderMaterial {
    const both = COMMON + `varying vec3 vW,vN; varying vec2 vU; varying float vK,vH; ${b.colors ? 'varying vec3 vC;' : ''}\n${b.decl ?? ''}\n`
    const vert = `${both}${b.colors ? 'attribute vec3 tone;' : ''}
void main(){ vec3 p=position,n=normal; mat4 m=modelMatrix;
#ifdef USE_INSTANCING
m=m*instanceMatrix;
#endif
float sd=h21(m[3].xz*7.31+m[3].y); vK=sd; vU=uv; vH=0.; ${b.colors ? 'vC=tone;' : ''}
${b.shape ?? ''}
vec4 q=m*vec4(p,1.); vec3 w=q.xyz; vN=normalize(mat3(m)*n); ${b.place ?? ''}
vW=w; gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`
    const uniforms = { ...this.u, ...b.uniforms }
    const M = this.keep(new ShaderMaterial({
      uniforms, vertexShader: vert, side: b.side ?? FrontSide, transparent: !!(b.blend || b.add), depthWrite: !(b.blend || b.add), alphaToCoverage: !!b.cover, forceSinglePass: true, depthTest: !b.noDepth,
      blending: b.add ? 2 : 1,
      fragmentShader: `${both}void main(){ if(vW.y<uClip) discard; vec3 n=normalize(vN); ${b.side === DoubleSide ? 'if(!gl_FrontFacing) n=-n;' : ''} vec3 c=vec3(0.); float al=1.;\n${b.frag}\n${b.noAir ? '' : 'c=air(c,vW);'}\ngl_FragColor=vec4(max(c,0.),al); }`,
    }))
    if (!b.blend && !b.add) this.depthOf.set(M, this.keep(new ShaderMaterial({ uniforms, vertexShader: vert, side: DoubleSide, fragmentShader: `${both}void main(){ vec3 c=vec3(0.),n=vN; float al=1.;\n${b.cover ? b.frag + '\nif(al<.5) discard;' : ''}\ngl_FragColor=vec4(1.); }` })))
    return M
  }
  add(g: BufferGeometry, m: ShaderMaterial, at?: V3, o: { cast?: boolean; order?: number } = {}): Mesh {
    const x = new Mesh(this.keep(g), m)
    if (at) x.position.set(...at)
    x.frustumCulled = false; x.userData.cast = !!o.cast; x.renderOrder = o.order ?? 0
    this.still(x); this.scene.add(x); return x
  }
  many(g: BufferGeometry, m: ShaderMaterial, at: Matrix4[], o: { cast?: boolean; order?: number } = {}): InstancedMesh {
    const x = new InstancedMesh(this.keep(g), m, at.length)
    at.forEach((k, i) => x.setMatrixAt(i, k))
    x.frustumCulled = false; x.userData.cast = !!o.cast; x.renderOrder = o.order ?? 0
    this.still(x); this.scene.add(x); this.bag.push(x); return x
  }
  private still(x: Object3D) { x.updateMatrix(); x.matrixAutoUpdate = false }

  sky(extra = '') {
    const l = this.look
    const m = this.mat({
      side: DoubleSide, noAir: true, place: 'w+=cameraPosition;',
      uniforms: { uCl: { value: new Vector4(l.clouds ?? 0, l.cloudScale ?? 1, l.stars ?? 0, l.disc ?? 0.02) }, uClC: { value: rgb(l.cloudCol ?? '#ffffff') }, uClD: { value: rgb(l.cloudDark ?? l.mid) } },
      decl: 'uniform vec4 uCl; uniform vec3 uClC,uClD;',
      frag: /* glsl */`vec3 d=normalize(vW-cameraPosition); c=skyBase(d); float s=dot(d,uSun), up=max(d.y,0.);
if(uCl.z>0.){ vec2 g=vec2(atan(d.x,-d.z),asin(clamp(d.y,-1.,1.)))*110.; vec2 i=floor(g); float k=h21(i); vec2 o=fract(g)-.5-(vec2(h21(i+3.),h21(i+9.))-.5)*.7;
  c+=uCl.z*smoothstep(.12,.0,length(o))*step(.93,k)*(.25+.75*fract(k*91.))*(.75+.25*sin(uT*(.6+k*2.)+k*400.))*smoothstep(.02,.25,up)*vec3(.9,.95,1.); }
${extra}
c+=uSunC*smoothstep(1.-uCl.w*uCl.w*.5,1.-uCl.w*uCl.w*.42,s)*step(.0001,uCl.w)*1.4;
if(uCl.x>0.){ vec2 p=d.xz/(up+.16)*.55*uCl.y+vec2(uT*.004,0.); vec2 q=vec2(fb(p*vec2(.8,1.7)+3.),fb(p*vec2(.8,1.7)+9.)); float f=fb(p*vec2(.7,2.1)+q*1.5+vec2(uT*.006,0.));
  float a=smoothstep(1.-uCl.x,1.25-uCl.x*.6,f)*smoothstep(.0,.09,up); float li=smoothstep(.9,.35,f);
  vec3 cc=mix(uClD,uClC,li)+uGlow*pow(max(s,0.),9.)*(.35+li*.9); c=mix(c,cc,a*.88); }`,
    })
    const g = new SphereGeometry(1, 48, 32); g.scale(6000, 6000, 6000)
    return this.add(g, m, undefined, { order: -10 })
  }

  /** The sea. `y` its height. What stands around it is mirrored: drawn once, moved by the waves. */
  sea(y: number, o: { deep: string; wave?: number; scale?: number; size?: number; mirror?: number; glint?: number; foam?: string } ) {
    const rt = this.keep(new WebGLRenderTarget(this.q ? 1024 : 640, this.q ? 576 : 360, { type: HalfFloatType }))
    const c = this.cam.clone(); c.fov = this.shot.fov * 1.12
    const f = this.shot.from, t = this.shot.to
    c.position.set(f[0], 2 * y - f[1], f[2]); c.lookAt(t[0], 2 * y - t[1], t[2]); c.aspect = 16 / 9; c.updateProjectionMatrix(); c.updateMatrixWorld()
    this.mirror = { rt, cam: c, y }
    const g = new PlaneGeometry(1, 1); g.rotateX(-Math.PI / 2); const z = o.size ?? 16000; g.scale(z, 1, z)
    const m = this.mat({
      decl: 'uniform sampler2D uMir; uniform mat4 uMirM; uniform vec3 uDeep,uFoam; uniform vec4 uSea;',
      uniforms: { uMir: { value: rt.texture }, uMirM: { value: new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse) }, uDeep: { value: rgb(o.deep) }, uFoam: { value: rgb(o.foam ?? '#000000') }, uSea: { value: new Vector4(o.wave ?? 1, o.scale ?? 1, o.mirror ?? 1, o.glint ?? 1) } },
      frag: /* glsl */`vec3 e=cameraPosition-vW; float l=length(e); vec3 V=e/l; vec2 p=vW.xz*uSea.y;
float far=1./(1.+l*.0011*uSea.y); vec2 g=vec2(0.);
g+=(vec2(vn(p*.06+uT*.12),vn(p*.06+40.-uT*.1))-.5)*1.1; g+=(vec2(vn(p*.21+vec2(uT*.35,0.)),vn(p*.21+70.+vec2(0.,uT*.3)))-.5)*.9; g+=(vec2(vn(p*.8+uT*.8),vn(p*.8+20.-uT*.7))-.5)*.6*far;
g*=.16*uSea.x*mix(.35,1.,far); vec3 N=normalize(vec3(g.x,1.,g.y)); float F=.03+.97*pow(1.-max(dot(N,V),0.),5.);
vec3 R=reflect(-V,N); R.y=abs(R.y)+.01; vec3 sk=skyBase(normalize(R)); vec4 q=uMirM*vec4(vW,1.); vec2 uvm=q.xy/q.w*.5+.5+vec2(g.x*.12,g.y*.32);
vec2 ed=smoothstep(vec2(0.),vec2(.04),uvm)*smoothstep(vec2(0.),vec2(.04),1.-uvm); vec3 mi=mix(sk,texture2D(uMir,clamp(uvm,0.,1.)).rgb,ed.x*ed.y*uSea.z);
c=mix(uDeep*(uAmb+uSunC*.12),mi,clamp(F*1.15,0.,1.));
float gl=pow(max(dot(normalize(R),uSun),0.),260.)*2.2+pow(max(dot(normalize(R),uSun),0.),24.)*.12; c+=uSunC*gl*uSea.w*(.55+.9*step(.62,vn(p*1.7+uT*.9)));
c+=uFoam*smoothstep(.74,.92,vn(p*.09+uT*.05)*.55+vn(p*.9+uT*.4)*.45)*far;`,
    })
    return this.add(g, m, [f[0], y, f[2] - z * 0.3], { order: -2 })
  }

  /** Light only falls once: what `cast` marks throws a shadow around `at`, `size` metres to every side. */
  shadow(at: V3, size: number, px = 2048) { this.light = { at, size, px } }
  /** Runs `f` with only the shadow throwers there, in their depth clothes. */
  private dressed<T>(f: () => T): T {
    const back: [Mesh, ShaderMaterial, boolean][] = []
    this.scene.traverse((o: Object3D) => { const m = o as Mesh; if (m.isMesh) back.push([m, m.material as ShaderMaterial, m.visible]) })
    for (const [m, k] of back) { const d = this.depthOf.get(k); m.visible = !!(m.userData.cast && d); if (d) m.material = d }
    try { return f() } finally { for (const [m, k, v] of back) { m.material = k; m.visible = v } }
  }
  /** Has the graphics driver build every shader in the background, so the interface never waits for them. */
  async ready() {
    const all = [this.r.compileAsync(this.scene, this.cam)]
    if (this.light) all.push(this.dressed(() => this.r.compileAsync(this.scene, this.cam)))
    await Promise.all(all)
  }
  cast() {
    if (!this.light) return
    const { at, size, px } = this.light
    const rt = this.keep(new WebGLRenderTarget(px, px)); rt.depthTexture = new DepthTexture(px, px, UnsignedIntType)
    const c = new OrthographicCamera(-size, size, size, -size, 1, size * 8), s = this.u.uSun.value as Vector3
    c.position.set(...at).addScaledVector(s, size * 4); c.lookAt(...at); c.updateMatrixWorld()
    this.u.uShM.value = new Matrix4().makeTranslation(0.5, 0.5, 0.5).multiply(new Matrix4().makeScale(0.5, 0.5, 0.5)).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse)
    this.dressed(() => { this.r.setRenderTarget(rt); this.r.clear(); this.r.render(this.scene, c); this.r.setRenderTarget(null) })
    this.u.uShMap.value = rt.depthTexture; this.u.uShOn.value = 1
  }
  reflect() {
    if (!this.mirror) return
    const { rt, cam, y } = this.mirror
    this.u.uClip.value = y + 0.02
    const hide: Object3D[] = []
    this.scene.traverse((o: Object3D) => { const m = o as Mesh; if (m.isMesh && m.visible && (m.renderOrder === -2 || m.userData.lens)) { hide.push(m); m.visible = false } })
    this.r.setRenderTarget(rt); this.r.clear(); this.r.render(this.scene, cam); this.r.setRenderTarget(null)
    for (const m of hide) m.visible = true
    this.u.uClip.value = -1e9
  }
  aim(t: number) {
    const { from: f, to: o, sway: s = [0.35, 0.12, 0] } = this.shot
    this.cam.position.set(f[0] + Math.sin(t * 0.071) * s[0], f[1] + Math.sin(t * 0.053 + 1) * s[1], f[2] + Math.sin(t * 0.041) * s[2])
    this.cam.lookAt(o[0], o[1], o[2])
  }
  move(t: number) { this.u.uT.value = t; this.aim(t); for (const f of this.movers) f(t) }
  dispose() { for (const b of this.bag) b.dispose(); this.bag = []; this.scene.clear() }
}

// ------------------------------------------------------------------ the film look: glow, light shafts, colours
const QUAD = 'varying vec2 vU; void main(){ vU=uv; gl_Position=vec4(position.xy,0.,1.); }'
export class Film {
  private main: WebGLRenderTarget; private a: WebGLRenderTarget; private b: WebGLRenderTarget; private c: WebGLRenderTarget; private d: WebGLRenderTarget
  private scene = new Scene(); private cam = new OrthographicCamera(-1, 1, 1, -1, 0, 1); private quad: Mesh
  private pick: ShaderMaterial; private blur: ShaderMaterial; private out: ShaderMaterial; private rays: ShaderMaterial
  constructor(private r: WebGLRenderer, private land: Land) {
    const T = (s = 0) => new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: s, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: s > 0 || undefined })
    this.main = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: land.q === 2 ? 4 : land.q === 1 ? 2 : 0 })
    this.a = T(); this.b = T(); this.c = T(); this.d = T()
    const M = (uniforms: Record<string, IUniform>, f: string) => new ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader: 'varying vec2 vU;\n' + f, depthTest: false, depthWrite: false })
    const l = land.look
    this.pick = M({ t: { value: null }, px: { value: new Vector2() } }, 'uniform sampler2D t; uniform vec2 px; void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec2 o=vec2(float(i%2)*2.-1.,float(i/2)*2.-1.)*px; c+=min(texture2D(t,vU+o).rgb,vec3(6.)); } c*=.25; float l=max(c.r,max(c.g,c.b)); gl_FragColor=vec4(c*smoothstep(.75,1.9,l),1.); }')
    this.blur = M({ t: { value: null }, d: { value: new Vector2() } }, 'uniform sampler2D t; uniform vec2 d; void main(){ vec3 c=texture2D(t,vU).rgb*.227; c+=(texture2D(t,vU+d*1.385).rgb+texture2D(t,vU-d*1.385).rgb)*.316; c+=(texture2D(t,vU+d*3.23).rgb+texture2D(t,vU-d*3.23).rgb)*.0703; gl_FragColor=vec4(c,1.); }')
    this.rays = M({ t: { value: null }, s: { value: new Vector2() } }, 'uniform sampler2D t; uniform vec2 s; void main(){ vec3 c=vec3(0.); vec2 d=(s-vU)*.034; vec2 p=vU+d*.5; float w=1.; for(int i=0;i<26;i++){ c+=texture2D(t,p).rgb*w; p+=d; w*=.955; } gl_FragColor=vec4(c/17.,1.); }')
    this.out = M({ t: { value: this.main.texture }, b1: { value: null }, b2: { value: null }, ry: { value: null }, uT: land.u.uT, k: { value: new Vector4(l.exposure ?? 1, l.bloom ?? 0.5, l.rays ?? 0.4, l.vignette ?? 0.35) }, g: { value: new Vector4(l.sat ?? 1.08, l.contrast ?? 1, l.tint ?? 0.35, 0) }, dk: { value: rgb(l.dark ?? '#26304a') }, lt: { value: rgb(l.light ?? '#ffe2c0') } }, /* glsl */`
uniform sampler2D t,b1,b2,ry; uniform vec4 k,g; uniform vec3 dk,lt; uniform float uT;
vec3 film(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
void main(){ vec3 c=texture2D(t,vU).rgb+(texture2D(b1,vU).rgb*.6+texture2D(b2,vU).rgb)*k.y+texture2D(ry,vU).rgb*k.z; vec2 e=vU-.5;
c*=k.x*(1.-k.w*smoothstep(.12,.62,dot(e,e)*1.5)); c=film(c*.8); float l=dot(c,vec3(.2126,.7152,.0722));
vec3 tone=mix(dk/max(dot(dk,vec3(.333)),.001),lt/max(dot(lt,vec3(.333)),.001),smoothstep(.0,.6,l)); c=mix(c,c*tone,g.z*(.35+.65*smoothstep(0.,.35,l))); c+=dk*.02*g.z*(1.-l); c=mix(vec3(l),c,g.x);
c=pow(clamp(c,0.,1.),vec3(1./2.2)); c=mix(c,c*c*(3.-2.*c),clamp(g.y-1.,0.,1.)); float n=fract(sin(dot(gl_FragCoord.xy+fract(uT)*61.,vec2(12.9898,78.233)))*43758.5453); gl_FragColor=vec4(c+(n-.5)*.014,1.); }`)
    const G = new PlaneGeometry(2, 2)
    this.quad = new Mesh(G, this.pick); this.quad.frustumCulled = false; this.scene.add(this.quad)
  }
  async ready() { for (const m of [this.pick, this.blur, this.rays, this.out]) { this.quad.material = m; await this.r.compileAsync(this.scene, this.cam) } }
  size(w: number, h: number) {
    this.main.setSize(w, h)
    this.a.setSize(w >> 2, h >> 2); this.b.setSize(w >> 2, h >> 2); this.c.setSize(w >> 4, h >> 4); this.d.setSize(w >> 4, h >> 4)
  }
  private pass(m: ShaderMaterial, to: WebGLRenderTarget | null) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.scene, this.cam) }
  draw() {
    const { r, land } = this, S = (land.u.uSun.value as Vector3).clone().multiplyScalar(4000).add(land.cam.position).project(land.cam)
    r.setRenderTarget(this.main); r.clear(); r.render(land.scene, land.cam)
    const { a, b, c, d } = this, step = (from: WebGLRenderTarget, to: WebGLRenderTarget, x: number, y: number) => { this.blur.uniforms.t.value = from.texture; this.blur.uniforms.d.value.set(x, y); this.pass(this.blur, to) }
    this.pick.uniforms.t.value = this.main.texture; this.pick.uniforms.px.value.set(1 / this.main.width, 1 / this.main.height); this.pass(this.pick, a)
    step(a, b, 1 / a.width, 0); step(b, a, 0, 1 / a.height)
    step(a, d, 2 / a.width, 0); step(d, c, 0, 1 / c.height); step(c, d, 2.4 / c.width, 0); step(d, c, 0, 2.4 / c.height)
    const on = (land.look.rays ?? 0.4) > 0 && S.z < 1
    this.rays.uniforms.t.value = a.texture; this.rays.uniforms.s.value.set(S.x * 0.5 + 0.5, S.y * 0.5 + 0.5)
    if (on) this.pass(this.rays, b)
    const o = this.out.uniforms; o.b1.value = a.texture; o.b2.value = c.texture; o.ry.value = b.texture; o.k.value.z = on ? land.look.rays ?? 0.4 : 0
    this.pass(this.out, null)
  }
  dispose() { for (const x of [this.main, this.a, this.b, this.c, this.d, this.pick, this.blur, this.rays, this.out, this.quad.geometry]) x.dispose() }
}

// ------------------------------------------------------------------ one landscape on one canvas
export type Build = { look: Look; shot: Shot; make(l: Land): void }
export type Stage = { draw(t: number): void; cost(): number; size(w: number, h: number): void; info(): { calls: number; tris: number }; dispose(): void }
export async function stage(canvas: HTMLCanvasElement, b: Build, q: Quality, gone = () => false): Promise<Stage | undefined> {
  const r = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'low-power', failIfMajorPerformanceCaveat: true, depth: false, stencil: false })
  r.toneMapping = NoToneMapping; r.outputColorSpace = LinearSRGBColorSpace; r.info.autoReset = false; r.setPixelRatio(1)
  let land: Land | undefined, film: Film | undefined
  const end = () => { film?.dispose(); land?.dispose(); r.dispose(); r.forceContextLoss() }
  try {
    land = new Land(r, b.look, b.shot, q)
    b.make(land); film = new Film(r, land); land.move(0)
    await Promise.all([land.ready(), film.ready()])
    if (gone()) { end(); return }
    land.cast(); land.reflect()
  } catch (e) { end(); throw e }
  const L = land, F = film
  return {
    size(w, h) { r.setSize(w, h, false); F.size(w, h); L.cam.aspect = w / h; L.cam.fov = view(L.shot.fov, w / h); L.cam.updateProjectionMatrix() },
    draw(t) { r.info.reset(); L.move(t); F.draw() },
    // milliseconds for one picture, waiting until the graphics card is really done
    cost() {
      const gl = r.getContext() as WebGL2RenderingContext, px = new Uint8Array(4), once = (t: number) => { r.info.reset(); L.move(t); F.draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }
      once(20)
      // the quickest of three: something else may have been busy for a moment
      return Math.min(...[20.05, 20.1, 20.15].map(t => { const t0 = performance.now(); once(t); return performance.now() - t0 }))
    },
    info: () => ({ calls: r.info.render.calls, tris: r.info.render.triangles }),
    dispose: end,
  }
}

// ------------------------------------------------------------------ ground, mountains, rocks, buildings
/** A piece of land: `nx` by `nz` fields between the corners, as high as `h` says. `near` packs the fields closer at the front edge. */
export function field(x0: number, x1: number, z0: number, z1: number, nx: number, nz: number, h: Height, near = 1): BufferGeometry {
  const P = new Float32Array((nx + 1) * (nz + 1) * 3), U = new Float32Array((nx + 1) * (nz + 1) * 2), I: number[] = []
  for (let j = 0, k = 0, q = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = mix(x0, x1, i / nx), z = mix(z1, z0, Math.pow(j / nz, near))
    P[k++] = x; P[k++] = h(x, z); P[k++] = z; U[q++] = i / nx; U[q++] = j / nz
    if (i < nx && j < nz) { const a = j * (nx + 1) + i, b = a + nx + 1; I.push(a, a + 1, b, a + 1, b + 1, b) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('uv', new BufferAttribute(U, 2)); g.setIndex(I); g.computeVertexNormals(); return g
}
/** One mountain or island: `r` metres to every side, `h` high, steeper with a larger `steep`. */
export function peak(l: Land, m: ShaderMaterial, at: V3, r: number, h: number, seed: number, o: { steep?: number; rough?: number; n?: number; base?: number; crest?: number } = {}) {
  const N = o.n ?? (l.q ? 120 : 70), f = o.rough ?? 2.2, st = o.steep ?? 1.5
  const g = field(-r, r, -r, r, N, N, (x, z) => {
    const u = x / r, v = z / r, w = fbm(u * 1.7 + seed, v * 1.7, 3) * 0.32, d = Math.min(1, Math.hypot(u, v) * (1 + w))
    const body = Math.pow(1 - d, st) * (1 + 0.35 * fbm(u * 2.3 + seed * 3, v * 2.3 + 5, 3)), e = ridged(u * f + seed * 7.7, v * f + 3.3, 6)
    return h * (body * (1 - (o.crest ?? 0.5)) + body * e * (o.crest ?? 0.5) * 1.7) - (o.base ?? 0.02) * h - (d >= 1 ? h * 0.1 : 0)
  })
  return l.add(g, m, at)
}
/** Rock with growth where it is flat enough (`grow`), snow above `snow`; `scale` is the size of the detail. */
export function rock(l: Land, o: { rock: string; dark: string; grow?: string; growAt?: number; snow?: string; snowAt?: number; scale?: number; bump?: number; rim?: number; extra?: string }) {
  return l.mat({
    decl: 'uniform vec3 uA,uB,uG,uS; uniform vec4 uR;',
    uniforms: { uA: { value: rgb(o.rock) }, uB: { value: rgb(o.dark) }, uG: { value: rgb(o.grow ?? '#000000') }, uS: { value: rgb(o.snow ?? '#000000') }, uR: { value: new Vector4(o.scale ?? 1, o.grow ? o.growAt ?? 0.62 : 2, o.snow ? o.snowAt ?? 0 : 1e9, o.bump ?? 1) } },
    frag: /* glsl */`vec2 q=vec2(vW.x+vW.z*.35,vW.y*1.1+vW.z*.5)*uR.x; float a=fb(q*.11),b=fb(q*.5+a*2.); vec3 fl=n; n=bend(n,q*.4,1.5*uR.w);
c=mix(uB,uA,smoothstep(.25,.8,a*.55+b*.55)); c*=.75+.5*smoothstep(.35,.7,fb(vec2(vW.x+vW.z,vW.y*5.)*uR.x*.12));
float gr=smoothstep(uR.y-.14,uR.y+.14,fl.y+(b-.5)*.5); c=mix(c,uG*(.55+.9*b),gr);
float sn=smoothstep(uR.z-30./uR.x*.2,uR.z+30./uR.x*.2,vW.y+(a-.5)*40./uR.x)*smoothstep(.42,.72,fl.y+(b-.5)*.45); c=mix(c,uS*(.9+.1*b),sn); ${o.extra ?? ''}
c=lit(c,mix(n,fl,sn*.6),vW,gr*.12,${(o.rim ?? 0.5).toFixed(2)});`,
  })
}
export type Part = { g: BufferGeometry; c: string; at?: V3; turn?: V3; size?: V3 }
export const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d)
export const rod = (a: number, b: number, h: number, n = 18) => new CylinderGeometry(a, b, h, n, 1)
/** Several shapes as one, each with its own colour. */
export function solid(parts: Part[]): BufferGeometry {
  const M = new Matrix4(), R = new Matrix4()
  return mergeGeometries(parts.map(({ g, c, at = [0, 0, 0], turn = [0, 0, 0], size = [1, 1, 1] }) => {
    const x = g.index ? g.toNonIndexed() : g
    M.makeTranslation(...at).multiply(R.makeRotationY(turn[1])).multiply(R.makeRotationX(turn[0])).multiply(R.makeRotationZ(turn[2])).scale(new Vector3(...size))
    x.applyMatrix4(M)
    const k = rgb(c), n = x.attributes.position.count, C = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) { C[i * 3] = k.x; C[i * 3 + 1] = k.y; C[i * 3 + 2] = k.z }
    x.setAttribute('tone', new BufferAttribute(C, 3))
    for (const a of Object.keys(x.attributes)) if (!['position', 'normal', 'uv', 'tone'].includes(a)) x.deleteAttribute(a)
    return x
  }))!
}
/** Painted wood, stone, metal: the colour comes from `solid`. Colours brighter than 1 in `glowing` shine by themselves. */
export function paint(l: Land, o: { wear?: number; scale?: number; rim?: number; extra?: string } = {}) {
  return l.mat({ colors: true, side: DoubleSide, frag: `float a=fb(vec2(vW.x+vW.z,vW.y*.6)*${(o.scale ?? 6).toFixed(3)}); c=vC*(1.-${(o.wear ?? 0.4).toFixed(2)}*(1.-a)); c=lit(c,n,vW,0.,${(o.rim ?? 0.6).toFixed(2)}); ${o.extra ?? ''}` })
}
/** A swung roof: eaves `w` wide, `h` high, corners lifted. */
export function roof(w: number, h: number, lift = 0.22, d = w): BufferGeometry {
  const P: number[] = [], I: number[] = [], U: number[] = [], N = 12, K = 8
  for (let s = 0; s < 4; s++) for (let j = 0; j <= K; j++) for (let i = 0; i <= N; i++) {
    const u = i / N * 2 - 1, v = j / K, k = 1 - v * 0.94, y = h * Math.pow(v, 1.7) + lift * h * Math.pow(Math.abs(u), 3.5) * (1 - v) * (1 - v), a = s % 2 ? d / 2 : w / 2, b = s % 2 ? w / 2 : d / 2
    const x = u * a * k, z = b * k, q = [[x, z], [z, -x], [-x, -z], [-z, x]][s]
    P.push(q[0], y, q[1]); U.push(i / N, v)
    if (i < N && j < K) { const o = s * (N + 1) * (K + 1) + j * (N + 1) + i; I.push(o, o + 1, o + N + 1, o + 1, o + N + 2, o + N + 1) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
}
/** A boulder. */
export function boulder(seed: number, flat = 0.7, n = 26): BufferGeometry {
  const g = new SphereGeometry(1, n, n * 0.7 | 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.42 * fbm(x * 1.4 + seed * 5, z * 1.4 + y * 1.9 + seed, 4) - 0.25 * ridged(x * 1.1 + y + seed, z * 1.1 - y, 3)
    p.setXYZ(i, x * k, y * k * flat, z * k)
  }
  g.computeVertexNormals(); return g
}
