// What grows, drifts and floats in the landscapes: grass in the wind, trees, leaves, petals, snow, mist.
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, LinearMipmapLinearFilter, Matrix4, PlaneGeometry, Quaternion, SRGBColorSpace, Vector2, Vector3, Vector4, type ShaderMaterial, type Texture } from 'three'
import { fbm, mix, rand, rgb, type Height, type Land, type V3 } from './kit'

const UP = new Vector3(0, 1, 0)
export function place(at: V3, turn = 0, size: number | V3 = 1, lean?: Vector3): Matrix4 {
  const q = new Quaternion().setFromAxisAngle(UP, turn)
  if (lean) q.premultiply(new Quaternion().setFromUnitVectors(UP, lean.clone().normalize()))
  return new Matrix4().compose(new Vector3(...at), q, typeof size === 'number' ? new Vector3(size, size, size) : new Vector3(...size))
}
function shape(P: number[], N: number[], U: number[], I: number[]): BufferGeometry {
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); return g
}
/** Points on the ground the camera sees, thick in front and thinner far away. */
export function strew(l: Land, k: number, o: { near: number; far: number; h: Height; ok?: (x: number, z: number) => boolean; seed?: number; wide?: number; power?: number }): { x: number; y: number; z: number; d: number; r: () => number }[] {
  const r = rand(o.seed ?? 1), f = l.shot.from, t = l.shot.to, a0 = Math.atan2(t[0] - f[0], -(t[2] - f[2])), half = Math.atan(Math.tan(l.shot.fov * Math.PI / 360) * 16 / 9) * (o.wide ?? 1.12), out = []
  for (let i = 0, tries = 0; i < k && tries < k * 6; tries++) {
    const d = o.near + (o.far - o.near) * Math.pow(r(), o.power ?? 1.5), a = a0 + (r() * 2 - 1) * half, x = f[0] + Math.sin(a) * d, z = f[2] - Math.cos(a) * d
    if (o.ok && !o.ok(x, z)) continue
    out.push({ x, y: o.h(x, z), z, d, r }); i++
  }
  return out
}
const WIND = 'float gu=gust(m[3].xz); vec2 wd=vec2(.93,.36)*uWind;'

export type GrassLook = { root: string; tip: string; dry?: string; tall: number; wide?: number; thru?: number }
/** Blades that bow when a gust runs over the hill. */
export function grass(l: Land, count: number, g: GrassLook, o: Parameters<typeof strew>[2]) {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], S = 4
  for (let i = 0; i <= S; i++) { const v = i / S, w = 0.5 * (1 - Math.pow(v, 1.6)) + (i === S ? 0 : 0.03); P.push(-w, v, 0, w, v, 0); N.push(-0.35, 0.5, 0.8, 0.35, 0.5, 0.8); U.push(0, v, 1, v); if (i) { const a = i * 2 - 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) } }
  const m = l.mat({
    side: DoubleSide, uniforms: { gA: { value: rgb(g.root) }, gB: { value: rgb(g.tip) }, gC: { value: rgb(g.dry ?? g.tip) } }, decl: 'uniform vec3 gA,gB,gC;',
    shape: `${WIND} vH=gu;`,
    place: 'float b=uv.y*uv.y, tall=length(m[1].xyz); w.xz+=wd*b*tall*(.08+gu*.6)+vec2(sin(uT*2.1+sd*40.),cos(uT*1.7+sd*50.))*b*tall*.07; w.y-=b*tall*gu*gu*.2; vN=normalize(mix(vN,vec3(0.,1.,0.),.72));',
    frag: `float pa=vn(vW.xz*.32)*.6+vn(vW.xz*1.7)*.4; vec3 t=mix(gB,gC,smoothstep(.4,.75,pa+(vK-.5)*.5)); c=mix(gA,t,pow(vU.y,.9))*(.72+.5*vK); c=lit(c,n,vW,(${(g.thru ?? 0.8).toFixed(2)})*(.35+.65*vU.y),0.); c*=mix(.42,1.,smoothstep(0.,.45,vU.y)); c+=uSunC*gB*pow(vU.y,3.)*vH*vH*.16;`,
  })
  const pts = strew(l, l.n(count), o), at = pts.map(p => {
    const k = p.r(), far = 1 + p.d * 0.045
    return place([p.x, p.y - 0.02, p.z], p.r() * 6.283, [(g.wide ?? 0.02) * far * (0.7 + k * 0.6), g.tall * (0.55 + 0.75 * p.r()) * (1 + 0.25 * fbm(p.x * 0.3, p.z * 0.3, 2)), 1], new Vector3((p.r() - 0.5) * 0.7, 1, (p.r() - 0.5) * 0.7))
  })
  return l.many(shape(P, N, U, I), m, at)
}

/** Tall stalks with a feathery head: pampas, reed, wheat. */
export function plumes(l: Land, count: number, g: { stalk: string; head: string; tall: number; full?: number; slim?: number }, o: Parameters<typeof strew>[2]) {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], r = rand(4)
  const strip = (a: Vector3, b: Vector3, w: number, u0: number, u1: number) => {
    const d = b.clone().sub(a), s = new Vector3().crossVectors(d, new Vector3(r() - 0.5, r() * 0.2, r() - 0.5)).normalize().multiplyScalar(w), k = P.length / 3, n = new Vector3().crossVectors(d, s).normalize()
    for (const [q, e, u] of [[a, 1, u0], [b, 0.12, u1]] as [Vector3, number, number][]) for (const f of [-1, 1]) { P.push(q.x + s.x * f * e, q.y + s.y * f * e, q.z + s.z * f * e); N.push(n.x, Math.abs(n.y) + 0.4, n.z); U.push(u, q.y) }
    I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
  }
  strip(new Vector3(0, 0, 0), new Vector3(0.02, 0.72, 0), 0.006, 0, 0)
  const full = Math.round((g.full ?? 84) * (l.q ? 1 : 0.6))
  for (let i = 0; i < full; i++) { const v = i / full, y = 0.5 + v * 0.44, a = r() * 6.283, s = (g.slim ?? 0.1) * Math.sin(Math.PI * (0.16 + v * 0.8)); strip(new Vector3(0.02, y, 0), new Vector3(0.02 + Math.cos(a) * s, y + 0.1 + r() * 0.06, Math.sin(a) * s), 0.0052, 0.4, 1) }
  const m = l.mat({
    side: DoubleSide, uniforms: { gA: { value: rgb(g.stalk) }, gB: { value: rgb(g.head) } }, decl: 'uniform vec3 gA,gB;', shape: `${WIND}`,
    place: 'float b=uv.y*uv.y, tall=length(m[1].xyz); w.xz+=wd*b*tall*(.05+gu*.26)+vec2(sin(uT*1.6+sd*40.),cos(uT*1.3+sd*50.))*b*tall*.035; w.y-=b*tall*gu*gu*.06;',
    frag: 'c=mix(gA,gB*(.62+.4*vK),smoothstep(.1,.5,vU.x)); c=lit(c,normalize(n+vec3(0.,.6,0.)),vW,.6*smoothstep(.1,.5,vU.x)+.1,0.);',
  })
  return l.many(shape(P, N, U, I), m, strew(l, l.n(count), o).map(p => place([p.x, p.y - 0.03, p.z], p.r() * 6.283, g.tall * (0.65 + 0.6 * p.r()), new Vector3((p.r() - 0.5) * 0.35, 1, (p.r() - 0.5) * 0.35))), { cast: true })
}

// ------------------------------------------------------------------ trees
export type Limb = { p: Vector3[]; r: number[] }
export type Grown = { limbs: Limb[]; tips: { at: Vector3; dir: Vector3 }[] }
/** A branching tree. `bends` how crooked, `rise` how much it strives upwards, `wide` how far branches spread. */
export function grow(o: { seed: number; tall: number; thick: number; levels?: number; bends?: number; rise?: number; wide?: number; lean?: V3; kids?: number; bare?: number; drop?: number }): Grown {
  const r = rand(o.seed), limbs: Limb[] = [], tips: Grown['tips'] = [], L = o.levels ?? 5
  const go = (from: Vector3, dir: Vector3, len: number, rad: number, lv: number) => {
    const p = [from.clone()], q = [rad], n = lv === 0 ? 9 : 6, d = dir.clone(), at = from.clone(), end = lv === L ? 0.3 : 0.62
    for (let i = 1; i <= n; i++) {
      const k = (o.bends ?? 0.35) * (lv ? 1 : 0.55)
      d.add(new Vector3((r() - 0.5) * k, (r() - 0.5) * k * 0.6 + (lv ? (o.rise ?? 0.06) - (o.drop ?? 0) * lv * 0.05 : 0.05), (r() - 0.5) * k)).normalize()
      at.addScaledVector(d, len / n); p.push(at.clone()); q.push(rad * mix(1, end, i / n) * (lv === 0 && i === 1 ? 1.02 : 1))
      if (lv >= L - 1 && i > 1) tips.push({ at: at.clone(), dir: d.clone() })
      if (lv && lv < L && i >= 3 && i < n && r() < 0.5) { const s = side(d); go(at, d.clone().multiplyScalar(0.55).add(s.multiplyScalar(0.8 * (o.wide ?? 1))).normalize(), len * (0.45 + r() * 0.2), rad * mix(1, end, i / n) * 0.55, Math.min(L, lv + 2)) }
    }
    limbs.push({ p, r: q })
    if (lv >= L) return
    const kids = lv === 0 ? o.kids ?? 4 : 2 + (r() < 0.45 ? 1 : 0), a0 = r() * 6.283
    for (let i = 0; i < kids; i++) { const a = a0 + i * 6.283 / kids + (r() - 0.5) * 0.8, s = turned(d, a), w = (o.wide ?? 1) * (0.55 + r() * 0.45); go(at, d.clone().add(s.multiplyScalar(w)).normalize(), len * (lv === 0 ? 0.62 : 0.72) * (0.8 + r() * 0.4), rad * end * (0.62 + r() * 0.25), lv + 1) }
  }
  const side = (d: Vector3) => turned(d, r() * 6.283)
  const turned = (d: Vector3, a: number) => { const u = new Vector3().crossVectors(d, Math.abs(d.y) < 0.9 ? UP : new Vector3(1, 0, 0)).normalize(), v = new Vector3().crossVectors(d, u); return u.multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)) }
  go(new Vector3(), new Vector3(...(o.lean ?? [0, 1, 0])).normalize(), o.tall, o.thick, 0)
  return { limbs, tips }
}
/** The wood of a tree as one body with smooth, round limbs. */
export function wood(t: Grown, thinnest = 0): BufferGeometry {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = []
  for (const { p, r } of t.limbs) {
    if (r[0] < thinnest) continue
    const K = r[0] > 0.1 ? 14 : r[0] > 0.03 ? 7 : 4, base = P.length / 3, fine: Vector3[] = [], fr: number[] = [], sub = r[0] > 0.05 ? 3 : 1
    for (let i = 0; i < p.length - 1; i++) for (let s = 0; s < sub; s++) { const v = s / sub, a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]; const f = (k: 'x' | 'y' | 'z') => 0.5 * (2 * b[k] + (c[k] - a[k]) * v + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * v * v + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * v * v * v); fine.push(new Vector3(f('x'), f('y'), f('z'))); fr.push(mix(r[i], r[i + 1], v)) }
    fine.push(p[p.length - 1]); fr.push(r[r.length - 1])
    let u = new Vector3(1, 0.01, 0.02), len = 0
    fine.forEach((c, i) => {
      const d = (fine[i + 1] ?? c).clone().sub(fine[i - 1] ?? c).normalize(); u = u.clone().addScaledVector(d, -u.dot(d)).normalize(); const v = new Vector3().crossVectors(d, u)
      if (i) len += c.distanceTo(fine[i - 1])
      const flare = r[0] > 0.16 && c.y < 0.7 ? 1 + 0.75 * Math.pow(1 - Math.max(0, c.y) / 0.7, 2) : 1
      for (let k = 0; k <= K; k++) { const a = k / K * 6.2832, x = Math.cos(a), y = Math.sin(a), nx = u.x * x + v.x * y, ny = u.y * x + v.y * y, nz = u.z * x + v.z * y, R = fr[i] * flare * (r[0] > 0.1 ? 1 + 0.09 * Math.sin(a * 3 + len * 1.3) + 0.05 * Math.sin(a * 7 - len * 2) : 1); P.push(c.x + nx * R, c.y + ny * R, c.z + nz * R); N.push(nx, ny, nz); U.push(k / K, len) }
      if (i) for (let k = 0; k < K; k++) { const a = base + (i - 1) * (K + 1) + k, b = a + K + 1; I.push(a, a + 1, b, a + 1, b + 1, b) }
    })
  }
  return shape(P, N, U, I)
}
export const bark = (l: Land, c: string, dark: string, rim = 1) => l.mat({
  side: DoubleSide, uniforms: { gA: { value: rgb(c) }, gB: { value: rgb(dark) } }, decl: 'uniform vec3 gA,gB;',
  frag: `float a=fb(vec2(vU.x*9.,vU.y*1.6)),b=fb(vec2(vU.x*26.,vU.y*5.)); n=normalize(n+vec3(a-.5,b-.5,.5-a)*.9); c=mix(gB,gA,smoothstep(.3,.75,a*.6+b*.4)); c=lit(c,n,vW,0.,${rim.toFixed(2)});`,
})

/** A small spray of blossoms or leaves, drawn once; white = light parts, the shader gives it its colour. */
export function spray(kind: 'blossom' | 'leaf' | 'maple' | 'needle' | 'frond', seed = 3): Texture {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256
  const x = cv.getContext('2d')!, r = rand(seed)
  const petal = (s: number) => { x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(-s * 0.62, -s * 0.42, -s * 0.5, -s * 1.06, -s * 0.1, -s); x.lineTo(0, -s * 0.9); x.lineTo(s * 0.1, -s); x.bezierCurveTo(s * 0.5, -s * 1.06, s * 0.62, -s * 0.42, 0, 0); x.fill() }
  const leaf = (s: number) => { x.beginPath(); x.moveTo(0, 0); x.quadraticCurveTo(-s * 0.42, -s * 0.45, 0, -s); x.quadraticCurveTo(s * 0.42, -s * 0.45, 0, 0); x.fill() }
  const N = { blossom: 10, leaf: 22, maple: 11, needle: 70, frond: 60 }[kind]
  for (let i = 0; i < N; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 88, v = 150 + r() * 105 | 0
    x.save(); x.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); x.rotate(r() * 6.283); x.scale(1, 0.62 + r() * 0.38)
    if (kind === 'blossom') { const s = 36 + r() * 10; for (let k = 0; k < 5; k++) { const w = Math.min(255, v + (k % 2) * 14); x.fillStyle = `rgb(${w},${w},${w})`; petal(s); x.rotate(1.2566) } x.fillStyle = 'rgb(120,120,120)'; x.beginPath(); x.arc(0, 0, 4.5, 0, 7); x.fill() }
    else if (kind === 'maple') { x.fillStyle = `rgb(${v},${v},${v})`; for (let k = -3; k <= 3; k++) { x.save(); x.rotate(k * 0.62); leaf(46 - Math.abs(k) * 7); x.restore() } }
    else if (kind === 'leaf') { x.fillStyle = `rgb(${v},${v},${v})`; leaf(40 + r() * 14) }
    else { x.strokeStyle = `rgb(${v},${v},${v})`; x.lineWidth = 3.2; x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -44 - r() * 20); x.stroke() }
    x.restore()
  }
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = 4; return t
}
/** The crown: sprays around the twig ends, lit like one round cloud so it looks full and soft. */
export function crown(l: Land, tips: Grown['tips'], at: V3, turn: number, size: number, o: { map: Texture; a: string; b: string; each: number; big: number; spread: number; thru?: number; heart?: V3; cast?: boolean; seed?: number }) {
  l.keep(o.map)
  const r = rand(o.seed ?? 9), M = place(at, turn, size), k = l.n(o.each * 100) / 100, out: Matrix4[] = [], mid = new Vector3()
  for (const t of tips) mid.add(t.at)
  mid.multiplyScalar(1 / Math.max(1, tips.length)).applyMatrix4(M)
  const grown = 1 / Math.sqrt(k / o.each)
  for (const t of tips) for (let i = k; i > 0; i--) {
    if (i < 1 && r() > i) break
    const p = new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(o.spread * Math.cbrt(r())).add(t.at).applyMatrix4(M)
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize()), s = o.big * size * grown * (0.7 + r() * 0.6)
    out.push(new Matrix4().compose(p, q, new Vector3(s, s, s)))
  }
  const m = l.mat({
    side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap; uniform vec3 gA,gB,uMid2;', uniforms: { uMap: { value: o.map }, gA: { value: rgb(o.a) }, gB: { value: rgb(o.b) }, uMid2: { value: mid } },
    shape: `${WIND}`, place: 'float fl=sin(uT*2.3+sd*60.+w.y)*.5+.5; w.xz+=wd*(gu*.10+.02)*(.4+.6*fl)*length(m[0].xyz)*1.6; w.y+=(fl-.5)*.05*length(m[0].xyz); vN=normalize(m[3].xyz-uMid2+vec3(0.,.35,0.));',
    frag: `vec4 t=texture2D(uMap,vU); float ed=fwidth(t.a)+.001; al=clamp((t.a-.45)/ed+.5,0.,1.); if(al<.02) discard; vec3 nn=normalize(vN); c=mix(gB,gA,clamp(t.r*1.15-.2+(vK-.5)*.55,0.,1.)); c=lit(c,nn,vW,${(o.thru ?? 0.9).toFixed(2)},0.);`,
  })
  return l.many(new PlaneGeometry(1, 1), m, out, { cast: o.cast ?? true })
}
/** Fir or spruce: layers of drooping boughs around a stem, all in one body. */
export function fir(seed: number, layers = 13, per = 11): BufferGeometry {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [], r = rand(seed)
  const S = 5; for (let i = 0; i <= S; i++) { const a = i / S * 6.283; P.push(Math.cos(a) * 0.016, 0, Math.sin(a) * 0.016, 0, 0.97, 0); N.push(Math.cos(a), 0, Math.sin(a), Math.cos(a), 0, Math.sin(a)); U.push(0, -1, 0, -1); if (i) { const k = i * 2; I.push(k - 2, k, k - 1) } }
  for (let j = 0; j < layers; j++) { const v = j / layers, R = 0.21 * Math.pow(1 - v, 0.85) + 0.012, y = 0.1 + v * 0.88
    for (let i = 0; i < per; i++) {
      const a = (i + r() * 0.7) / per * 6.283 + j, R2 = R * (0.72 + r() * 0.5), w = R2 * 0.36, c = Math.cos(a), s = Math.sin(a), k = P.length / 3, dy = y + (r() - 0.5) * 0.03
      const put = (d: number, e: number, h: number, u: number) => { P.push(c * d - s * e, h, s * d + c * e); N.push(c * 0.55, 0.75, s * 0.55); U.push(u, v) }
      put(0, 0, dy + 0.03, 0); put(R2 * 0.55, -w, dy - R2 * 0.2, 0.5); put(R2 * 0.55, w, dy - R2 * 0.2, 0.5); put(R2 * 0.6, 0, dy + 0.004 - R2 * 0.12, 0.6); put(R2, 0, dy - R2 * 0.42, 1)
      I.push(k, k + 1, k + 3, k, k + 3, k + 2, k + 1, k + 4, k + 3, k + 3, k + 4, k + 2)
    } }
  return shape(P, N, U, I)
}
export const needles = (l: Land, c: string, dark: string, o: { snow?: string; rim?: number } = {}) => l.mat({
  side: DoubleSide, uniforms: { gA: { value: rgb(c) }, gB: { value: rgb(dark) }, gS: { value: rgb(o.snow ?? '#000000') } }, decl: 'uniform vec3 gA,gB,gS;',
  place: 'w.x+=sin(uT*.8+sd*30.)*max(uv.y,0.)*max(uv.y,0.)*.012*length(m[1].xyz)*uWind;',
  frag: `n=abs(vN.y)>0.?normalize(vN):n; c=vU.y<0.?gB*.6:mix(gB,gA,vU.x*(.6+.5*vK)); float s=${o.snow ? 'smoothstep(.25,.6,vU.x+(vn(vW.xz*3.)-.5)*.6)*step(0.,vU.y)' : '0.'}; c=mix(c,gS,s); c=lit(c,n,vW,.35,${(o.rim ?? 0.8).toFixed(2)});`,
})

// ------------------------------------------------------------------ what floats in the air
export type FlakeKind = 'petal' | 'leaf' | 'snow' | 'ember' | 'mote'
/** Falling or rising bits in a box in front of the camera, moved by the graphics card alone. */
export function flakes(l: Land, count: number, o: { kind: FlakeKind; a: string; b?: string; box: V3; at: V3; size: number; fall: number; drift: number; blur?: number; power?: number; lens?: boolean }) {
  const r = rand(o.kind.length + count), at: Matrix4[] = [], k = l.n(count)
  for (let i = 0; i < k; i++) at.push(new Matrix4().makeTranslation(r(), r(), r()))
  const B = o.box, soft = o.blur ?? 0.08, glow = o.kind === 'ember' || o.kind === 'mote', flat = glow || o.kind === 'snow'
  const m = l.mat({
    side: DoubleSide, blend: true, add: glow, noAir: glow || !!o.lens, noDepth: !!o.lens,
    uniforms: { gA: { value: rgb(o.a, o.power ?? 1) }, gB: { value: rgb(o.b ?? o.a, o.power ?? 1) }, gBox: { value: new Vector3(...B) }, gAt: { value: new Vector3(...o.at) }, gV: { value: new Vector4(o.fall, o.drift, o.size, soft) } },
    decl: 'uniform vec3 gA,gB,gBox,gAt; uniform vec4 gV;',
    place: /* glsl */`vec3 s0=m[3].xyz; float k1=fract(s0.x*57.3+s0.z*13.7),k2=fract(s0.y*91.7+s0.x*31.); vK=k1; vec3 f=s0; float sp=.6+.8*k1;
f.y=fract(s0.y-uT*gV.x*sp/gBox.y); f.x=fract(s0.x+uT*gV.y*sp/gBox.x+sin(uT*.5+k2*40.)*.25/gBox.x); f.z=fract(s0.z+uT*gV.y*.25*sp/gBox.z);
vec3 c0=gAt+(f-.5)*gBox+vec3(sin(uT*(.7+k1)+k2*30.)*.22,0.,cos(uT*(.6+k2)+k1*30.)*.22); vH=smoothstep(0.,.08,f.y)*smoothstep(1.,.92,f.y)*smoothstep(0.,.06,f.x)*smoothstep(1.,.94,f.x);
float z=gV.z*(.55+.9*k2); ${flat
      ? 'vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x+up2*position.y)*z; vN=vec3(0.,1.,0.);'
      : 'float a1=uT*(.8+k1*1.6)+k2*40.,a2=uT*(.5+k2)+k1*20.; mat3 R1=mat3(cos(a1),sin(a1),0.,-sin(a1),cos(a1),0.,0.,0.,1.),R2=mat3(1.,0.,0.,0.,cos(a2),sin(a2),0.,-sin(a2),cos(a2)); vec3 q3=vec3(position.xy,(position.x*position.x+position.y*position.y)*.7); w=c0+R1*(R2*q3)*z; vN=normalize(R1*(R2*vec3(0.,0.,1.)));'}`,
    frag: `vec2 q=vU*2.-1.; float d; ${o.kind === 'petal' ? 'float yy=q.y*.5+.5; float wd=.62*sqrt(max(sin(3.1416*pow(clamp(yy,0.,1.),.72)),0.)); float nt=smoothstep(.16,0.,abs(q.x))*.17; d=max(abs(q.x)-wd,yy-1.+nt)*1.3;' : o.kind === 'leaf' ? 'float yy=q.y*.5+.5; d=abs(q.x)-.42*sin(3.1416*pow(clamp(yy,0.,1.),.8));' : 'd=length(q)-.55;'}
al=smoothstep(gV.w,-gV.w,d)*vH; if(al<.01) discard; c=mix(gA,gB,vK); ${glow ? 'c*=.55+.45*sin(uT*(1.+vK*3.)+vK*50.);' : o.lens ? 'c*=uAmb+uSunC*.4;' : `c=lit(c,n,vW,${flat ? '.6' : '.95'},0.);`}${soft > 0.25 ? 'al*=.82;' : ''}`,
  })
  const x = l.many(new PlaneGeometry(2, 2), m, at, { order: o.lens ? 20 : glow ? 11 : 10 })
  if (o.lens) x.userData.lens = true
  return x
}
/** Banks of mist that drift slowly between the ridges. */
export function mist(l: Land, banks: { at: V3; w: number; h: number; a: number }[], c?: string) {
  const at = banks.map(b => new Matrix4().compose(new Vector3(...b.at), new Quaternion(), new Vector3(b.w, b.h, b.a)))
  const m = l.mat({
    side: DoubleSide, blend: true, noAir: true, uniforms: { gA: { value: c ? rgb(c) : new Vector3(-1, 0, 0) } }, decl: 'uniform vec3 gA;',
    shape: 'vH=length(m[2].xyz); m[2]=vec4(0.,0.,1.,0.);',
    frag: `vec2 q=vU; float f=fb(vec2(q.x*4.+vK*20.+uT*.012,q.y*1.6+vK*9.))*.75+fb(vec2(q.x*11.-uT*.02,q.y*4.+vK*30.))*.25; float e=smoothstep(0.,.25,q.x)*smoothstep(1.,.75,q.x)*smoothstep(0.,.35,q.y)*smoothstep(1.,.35,q.y);
al=clamp(smoothstep(.22,.8,f)*e*vH,0.,1.); vec3 d=normalize(vW-cameraPosition); c=gA.x<0.?skyBase(normalize(vec3(d.x,max(d.y,0.)+.02,d.z)))*1.04:gA+uGlow*pow(max(dot(d,uSun),0.),6.)*.5;`,
  })
  return l.many(new PlaneGeometry(1, 1), m, at, { order: 4 })
}
export type { ShaderMaterial, Vector2 }
