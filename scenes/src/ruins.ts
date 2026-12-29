// A drowned marble temple in clear shallow water: steps, fluted columns, fallen drums, sea grass, fish and the net of light.
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, LatheGeometry, PlaneGeometry, SphereGeometry, Vector2, Vector3, Matrix4 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { boulder, fbm, field, rand, ridged, smooth, type Build, type Land, type V3 } from '../../app/src/lib/land/kit'
import { flakes, place } from '../../app/src/lib/land/plants'

const SUN = new Vector3(0.42, 0.78, -0.46).normalize()
const TOP = 13.5 // the water surface
const TX = 7.5, TZ = -34 // the middle of the temple front
const h = (x: number, z: number) => {
  const open = smooth(0.9, 1.5, Math.hypot((x - TX) / 15, (z - TZ + 3) / 12))
  return (0.75 * fbm(x * 0.07, z * 0.07, 4) + 0.12 * ridged(x * 0.23, z * 0.3, 3) + 0.03 * fbm(x * 1.3, z * 1.3, 2)) * (0.15 + 0.85 * open) + 1.4 * Math.exp(-(((x + 11) / 6) ** 2 + ((z + 11) / 7) ** 2))
}

/** A dressed block that the sea has worn: edges rounded off unevenly, corners broken. */
function block(w: number, ht: number, d: number, seed: number, wear = 1): BufferGeometry {
  const s = (v: number) => Math.max(2, Math.min(14, Math.round(v * 4)))
  const g = new BoxGeometry(w, ht, d, s(w), s(ht), s(d)), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i)
    const ex = w / 2 - Math.abs(x), ey = ht / 2 - Math.abs(y), ez = d / 2 - Math.abs(z)
    const edge = [ex, ey, ez].sort((a, b) => a - b)[1] // near two faces at once
    const bite = Math.max(0, fbm((x + seed * 9) * 1.7 + z, (y + z * 0.6) * 1.7 + seed, 3) + 0.18) * 0.24 * wear * (1 - smooth(0, 0.3, edge)) + 0.02 * wear * fbm(x * 4 + seed, (y + z) * 4, 2)
    x -= Math.sign(x) * Math.min(bite, w * 0.3); y -= Math.sign(y) * Math.min(bite, ht * 0.3); z -= Math.sign(z) * Math.min(bite, d * 0.3)
    p.setXYZ(i, x, y, z)
  }
  g.computeVertexNormals(); return g
}
/** A fluted shaft from y 0 to `tall`, with its foot; `full` carries a capital, otherwise the top is broken off. */
function column(tall: number, R: number, full: boolean, seed: number): BufferGeometry {
  const A = 120, K = Math.round(tall * 7), P: number[] = [], U: number[] = [], I: number[] = []
  for (let j = 0; j <= K + 1; j++) for (let i = 0; i <= A; i++) {
    const a = i / A * Math.PI * 2, v = Math.min(1, j / K), flute = 1 - 0.075 * Math.pow(Math.abs(Math.sin(a * 10)), 0.6)
    const taper = 1 - 0.16 * v + 0.03 * Math.sin(v * Math.PI)
    const pit = fbm(Math.cos(a) * 3 + seed, v * tall * 1.6 + Math.sin(a) * 3, 3) * 0.05 - Math.max(0, fbm(a * 2.2 + seed * 3, v * tall * 0.9, 3) - 0.25) * 0.28
    const drum = 1 - 0.035 * Math.max(0, 1 - Math.abs(((v * tall / 1.15) % 1) - 0.5) * 2 < 0.07 ? 1 : 0)
    let y = v * tall, r = R * taper * flute * (1 + pit) * drum
    if (!full && j >= K - 1) y += fbm(Math.cos(a) * 1.1 + seed, Math.sin(a) * 1.1, 3) * 0.55
    if (!full && j === K + 1) { r *= 0.55; y = tall + fbm(Math.cos(a) * 3.1 + seed, Math.sin(a) * 3.1, 3) * 0.4 }
    if (full && j === K + 1) r = 0.001
    P.push(Math.cos(a) * r, y, Math.sin(a) * r); U.push(i / A, v)
    if (i < A && j <= K) { const o = j * (A + 1) + i; I.push(o, o + A + 1, o + 1, o + 1, o + A + 1, o + A + 2) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals()
  const lathe = (pts: number[][]) => new LatheGeometry(pts.map(p => new Vector2(p[0], p[1])), 40)
  const parts = [g, lathe([[R * 1.36, 0], [R * 1.4, 0.14], [R * 1.22, 0.24], [R * 1.26, 0.36], [R * 1.05, 0.42]])]
  if (full) {
    parts.push(lathe([[R * 0.84, tall - 0.08], [R * 0.9, tall], [R * 0.88, tall + 0.08], [R * 1.28, tall + 0.34], [R * 1.3, tall + 0.4], [0.001, tall + 0.4]]))
    const slab = block(R * 2.75, 0.32, R * 2.75, seed + 4, 0.8); slab.translate(0, tall + 0.55, 0); parts.push(slab)
  }
  return mergeGeometries(parts)
}

const scene: Build = {
  look: {
    sun: [SUN.x, SUN.y, SUN.z], sunCol: '#eafff2', sunPow: 2.6, disc: 0, glow: '#c8f4e4', glowPow: 0.55,
    top: '#3e7884', mid: '#5d98a0', hor: '#6fa4a6', sky: '#8cc4c6', ground: '#8a9a80', amb: 0.6,
    haze: [0.0105, 0.0, 0, 0.96],
    exposure: 0.94, dark: '#143a46', light: '#f4fbe8', tint: 0.18, sat: 0.9, contrast: 1.38, bloom: 0.4, rays: 0.05, vignette: 0.5,
  },
  shot: { from: [0.4, 4.3, -4], to: [1.8, 5.2, -34], fov: 46, sway: [0.45, 0.18, 0.3] },
  make(l) {
    // the surface seen from below: a restless silver ceiling, brightest towards the sun
    l.sky(`if(d.y>.02){ float t=(${TOP.toFixed(1)}-cameraPosition.y)/d.y; vec2 p=cameraPosition.xz+d.xz*t; vec2 w=vec2(fb(p*.12+uT*.09),fb(p*.12+7.-uT*.08));
 float a=fb(p*vec2(.3,.55)+w*3.+vec2(uT*.22,0.)), b=fb(p*vec2(.9,1.5)-w*4.-vec2(0.,uT*.35));
 float near=exp(-t*.026)*smoothstep(.02,.13,d.y); float sm=max(dot(normalize(vec3(d.x,d.y,d.z)),uSun),0.);
 vec3 sc=mix(vec3(.02,.09,.11),vec3(.3,.56,.56),smoothstep(.36,.68,a*.65+b*.35)); sc+=vec3(.75,.95,.85)*smoothstep(.62,.8,b*.6+a*.45)*(.2+1.4*pow(sm,4.));
 c=mix(c,sc,near*.9); }
c+=vec3(.55,.8,.68)*pow(max(dot(d,uSun),0.),7.)*.5;
c*=1.-.45*smoothstep(.02,-.3,d.y);`)

    const CAUS = `float caus(vec2 p){ p+=(vec2(vn(p*.55+uT*.21),vn(p*.55+9.-uT*.18))-.5)*1.5; vec2 i=floor(p),f=fract(p); float a=8.,b=8.;
for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(float(x),float(y)); float k=h21(i+g), m=h21(i+g+17.); vec2 o=g+.5+.42*sin(uT*(.45+k*.5)+6.28*vec2(k,m))-f; float d=dot(o,o); if(d<a){ b=a; a=d; } else if(d<b) b=d; }
float e=sqrt(b)-sqrt(a); return pow(1.-smoothstep(0.,.42,e),2.6); }
vec3 sea(vec3 al,vec3 n,vec3 w){ vec3 c=lit(al,n,w,0.,.25); vec2 q=(w.xz-uSun.xz/uSun.y*w.y)*.72; float far=1./(1.+length(w-cameraPosition)*.022);
 float k=caus(q)*(.55+.9*vn(q*.55+uT*.12)); c+=al*uSunC*k*max(dot(n,uSun)*.8+.2,0.)*shade(w)*1.7*far; c*=exp(-vec3(.02,.004,.006)*length(w-cameraPosition)); return c; }`

    // ---------------------------------------------------------------- the floor: rippled pale sand, shell grit, weed stains
    const sand = l.mat({
      decl: CAUS,
      frag: `float a=fb(vW.xz*.13), b=fb(vW.xz*.9), g=vn(vW.xz*14.); float far=1./(1.+length(vW-cameraPosition)*.05);
float rp=sin((vW.z*1.0+vW.x*.3)*7.+fb(vW.xz*.4)*16.+fb(vW.xz*1.6)*4.); n=normalize(n+vec3(.08,0.,.24)*rp*far*smoothstep(.35,.65,fb(vW.xz*.17+3.))); n=bend(n,vW.xz*3.,.6*far);
c=mix(vec3(.19,.17,.11),vec3(.42,.37,.26),smoothstep(.25,.75,a*.5+b*.5))*(.85+.3*g*far+.15*(1.-far));
c=mix(c,vec3(.075,.11,.055),smoothstep(.56,.76,fb(vW.xz*.22+9.)+(b-.5)*.5)*.8);
c=mix(c,vec3(.55,.52,.44),step(.9,vn(vW.xz*9.))*far); c=mix(c,vec3(.1,.085,.06),step(.87,vn(vW.xz*6.+31.))*.7*far);
c=sea(c,n,vW);`,
    })
    l.add(field(-90, 90, -130, 8, l.q ? 340 : 200, l.q ? 300 : 180, h, 1.5), sand, undefined, { cast: true })

    // ---------------------------------------------------------------- marble: veined, pitted, grown over low down and on ledges
    const marble = l.mat({
      side: DoubleSide, decl: CAUS,
      frag: `vec2 q=vec2(vW.x+vW.z*.6,vW.y+vW.z*.35); float a=fb(q*.6), b=fb(q*2.3+a*2.), g=fb(q*9.+b*3.);
n=bend(n,q*5.,.7); float vein=pow(1.-abs(fb(q*vec2(1.1,.55)+a*3.+b)*2.-1.),14.);
c=vec3(.66,.6,.49)*(.72+.34*a+.22*g); c=mix(c,vec3(.27,.29,.28),vein*.6); c=mix(c,vec3(.4,.3,.17),smoothstep(.52,.78,fb(q*.9+11.))*.45);
c*=1.-.45*smoothstep(.62,.8,fb(q*6.+4.))*smoothstep(.45,.7,b);
float weed=smoothstep(.5,.72,fb(q*1.4+5.)+(g-.5)*.6+smoothstep(2.4,.1,vW.y)*.24+max(n.y,0.)*.1-.08);
c=mix(c,mix(vec3(.06,.095,.035),vec3(.19,.17,.06),g),weed*.88); c*=mix(.62,1.,smoothstep(0.,1.1,vW.y+(b-.5)*.6));
c=sea(c,n,vW);`,
    })
    const r = rand(17), stones: BufferGeometry[] = []
    const lay = (w: number, ht: number, d: number, at: V3, turn: V3 = [0, 0, 0], wear = 1) => {
      const g = block(w, ht, d, r() * 40, wear); g.applyMatrix4(new Matrix4().makeRotationY(turn[1]).multiply(new Matrix4().makeRotationX(turn[0])).multiply(new Matrix4().makeRotationZ(turn[2]))); g.translate(...at); stones.push(g.toNonIndexed())
    }
    // four steps of fitted blocks up to the temple floor, each 0.32 high
    for (let s = 0; s < 4; s++) {
      const half = 12 - s * 0.55, front = TZ + 4.2 - s * 0.55, y = 0.16 + s * 0.32
      for (let x = TX - half; x < TX + half - 0.2;) { const w = Math.min(1.7 + r() * 1.3, TX + half - x); if (s > 1 || r() > 0.06) lay(w - 0.03, 0.34, 0.95, [x + w / 2, y + (r() - 0.5) * 0.04, front - 0.45], [0, (r() - 0.5) * 0.02, (r() - 0.5) * 0.008], 0.45); x += w }
      for (const side of [-1, 1]) for (let z = front - 0.9; z > TZ - 8; z -= 2) lay(0.95, 0.34, 1.96, [TX + side * (half - 0.45), y, z - 1], [0, 0, 0], 0.45)
    }
    // the floor of the temple
    for (let x = -10.3; x < 9; x += 1.72) for (let z = 1.4; z > -10; z -= 1.72) if (r() > 0.08) lay(1.68, 0.2, 1.68, [TX + x + 0.8, 1.18 + (r() - 0.5) * 0.06, TZ + z], [(r() - 0.5) * 0.015, 0, (r() - 0.5) * 0.015], 0.35)
    // the beam that still lies across the right-hand columns, the frieze on it, the broken gable above
    const colX = [-8.5, -5.1, -1.7, 1.7, 5.1, 8.5], FL = 1.3, TALL = 6.6, beam = FL + TALL + 0.72
    for (const [a, b] of [[2, 3], [3, 4], [4, 5]]) {
      const x = TX + (colX[a] + colX[b]) / 2
      lay(3.36, 0.62, 1.5, [x, beam + 0.31, TZ], [0, 0, 0], 0.7); lay(3.6, 0.16, 1.8, [x, beam + 0.7, TZ], [0, 0, 0], 1.2)
      for (let k = 0; k < 4; k++) lay(0.42, 0.62, 1.42, [x - 1.26 + k * 0.84, beam + 1.09, TZ], [0, 0, 0], 0.5)
      lay(3.34, 0.62, 1.2, [x, beam + 1.09, TZ - 0.05], [0, 0, 0], 0.5); lay(3.5, 0.22, 1.9, [x, beam + 1.51, TZ], [0, 0, 0], 1.1)
    }
    for (let k = 0; k < 9; k++) { const x = TX + 0.2 + k * 0.92, ht = 0.3 + 1.45 * Math.min(k / 4.5, (9 - k) / 4.5); if (k > 0) lay(0.9, ht, 0.8, [x, beam + 1.62 + ht / 2, TZ - 0.1], [0, 0, 0], 1) }
    // fallen: blocks of the beam, lying where they came down
    lay(3.3, 0.62, 1.4, [TX - 7.4, 0.55, TZ + 6.6], [0.05, 0.45, 0.17]); lay(2.2, 0.6, 1.3, [TX - 9.6, 0.34, TZ + 9.2], [0.2, -0.6, -0.06]); lay(1.3, 0.55, 1.2, [TX + 6.5, 0.28, TZ + 8], [0.12, 0.9, 0.1])
    lay(1.9, 0.5, 1.9, [-5.6, h(-5.6, -12.5) + 0.16, -12.5], [0.16, 0.6, 0.1]); lay(1.1, 0.7, 2.6, [-9.5, h(-9.5, -19) + 0.3, -19], [0.1, -0.8, 0.22]); lay(1.4, 0.4, 0.9, [9.6, h(9.6, -13) + 0.14, -13], [-0.1, 0.3, 0.2])
    for (let i = 0; i < 130; i++) { const x = (r() - 0.5) * 34 + 3, z = -6 - r() * 24, s = 0.08 + r() ** 3 * 0.55; lay(s * 1.6, s * 0.7, s, [x, h(x, z) + s * 0.18, z], [(r() - 0.5) * 0.7, r() * 6.3, (r() - 0.5) * 0.7], 1.4) }
    l.add(mergeGeometries(stones), marble, undefined, { cast: true })

    // ---------------------------------------------------------------- columns: standing, snapped, and in the sand
    const whole = column(TALL, 0.62, true, 1), stump = [column(4.1, 0.62, false, 5), column(2.2, 0.62, false, 9), column(5.3, 0.62, false, 13)]
    l.many(whole, marble, [2, 3, 4, 5].map(i => place([TX + colX[i], FL - 0.04, TZ], i * 1.7, 1)), { cast: true })
    l.many(stump[0], marble, [place([TX + colX[1], FL - 0.04, TZ], 1, 1), place([TX + 8.5, FL - 0.04, TZ - 7], 2, 1), place([-13, -0.2, -52], 4, 1.1)], { cast: true })
    l.many(stump[1], marble, [place([TX + colX[0], FL - 0.04, TZ], 3, 1), place([TX + 1.7, FL - 0.04, TZ - 7], 5, 1), place([TX - 5.1, FL - 0.04, TZ - 7], 1, 1), place([-11.5, h(-11.5, -26) - 0.1, -26], 2, 0.9), place([24, -0.1, -40], 2, 1)], { cast: true })
    l.many(stump[2], marble, [place([TX + 5.1, FL - 0.04, TZ - 7], 0, 1), place([-18, -0.2, -50], 1, 1.1), place([27, -0.2, -52], 3, 1.1), place([-7, -0.3, -66], 3, 1.2)], { cast: true })
    l.many(column(TALL, 0.62, true, 21), marble, [place([TX + 8.5, FL - 0.04, TZ - 3.5], 2, 1), place([-22, -0.2, -53], 1, 1.15), place([-10, -0.3, -68], 2, 1.2)], { cast: true })
    // drums rolled from a fallen shaft
    const drum = new CylinderGeometry(0.6, 0.62, 1.15, 100, 8)
    { const q = drum.attributes.position
      for (let i = 0; i < q.count; i++) {
        const x = q.getX(i), y = q.getY(i), z = q.getZ(i), a = Math.atan2(z, x), end = smooth(0.34, 0.575, Math.abs(y))
        const bite = Math.max(0, fbm(Math.cos(a) * 2.5 + y * 2, Math.sin(a) * 2.5 - y, 3) + 0.12) * 0.34 * end, k = (1 - 0.075 * Math.pow(Math.abs(Math.sin(a * 10)), 0.6)) * (1 - bite)
        q.setXYZ(i, x * k, y * (1 - bite * 0.5), z * k)
      }
      drum.computeVertexNormals() }
    const lying = (x: number, z: number, turn: number, tip: number, sink = 0.2) => new Matrix4().makeTranslation(x, h(x, z) + 0.62 - sink, z).multiply(new Matrix4().makeRotationY(turn)).multiply(new Matrix4().makeRotationZ(tip))
    l.many(drum, marble, [lying(-3.2, -17, 0.5, 1.57), lying(-4.7, -18.4, 0.65, 1.5, 0.3), lying(-6.4, -19.6, 0.3, 1.62, 0.25), lying(-8.2, -21.8, 1.2, 1.4, 0.4), lying(-7, -10.5, 2.2, 1.57, 0.45), lying(13, -20, 1.9, 1.5, 0.3), lying(5.2, -21.5, 0.2, 0.25, -0.05)], { cast: true })

    // ---------------------------------------------------------------- rocks and weed
    const stone = l.mat({ decl: CAUS, frag: 'vec2 q=vec2(vW.x+vW.z*.5,vW.y+vW.z*.4); float a=fb(q*1.2), g=fb(q*7.+a*3.); n=bend(n,q*3.,1.7); c=mix(vec3(.08,.085,.06),vec3(.28,.24,.16),a)*(.6+.8*g); c=mix(c,vec3(.09,.11,.04),smoothstep(.5,.75,fb(q*2.+3.))*max(n.y,0.)); c=sea(c,n,vW);' })
    const rocks = []
    for (let i = 0; i < l.n(520); i++) {
      const x = (r() - 0.5) * 70, z = 3 - r() ** 1.3 * 70, s = 0.05 + r() ** 4 * 0.75
      if (Math.hypot((x - TX) / 14, (z - TZ + 3) / 10) < 1) continue
      rocks.push(place([x, h(x, z) - s * 0.2, z], r() * 6.3, [s, s * (0.6 + r() * 0.5), s]))
    }
    for (const [x, z, s] of [[-10, -9, 2.3], [-7.6, -7, 1.1], [-12, -13, 1.6], [11.5, -11, 1.2], [13, -14, 1.9]]) rocks.push(place([x, h(x, z) + s * 0.1, z], x, s))
    l.many(boulder(5, 0.7, 22), stone, rocks, { cast: true })

    // sea grass: long ribbons that lean with a slow swell
    const blade = new PlaneGeometry(1, 1, 1, 8); blade.translate(0, 0.5, 0)
    const b0 = blade.attributes.position
    for (let i = 0; i < b0.count; i++) { const y = b0.getY(i); b0.setX(i, b0.getX(i) * (1 - y ** 3 * 0.85)); b0.setZ(i, y * y * 0.22) }
    blade.computeVertexNormals()
    const weed = l.mat({
      side: DoubleSide, decl: CAUS,
      place: 'float k=uv.y*uv.y, tall=length(m[1].xyz); w.x+=k*tall*(.22+.2*sin(uT*.55+w.x*.25+w.z*.2+uv.y*1.6))+k*sin(uT*1.1+sd*30.)*.08*tall; w.z+=k*sin(uT*.43+sd*20.+uv.y*2.)*.14*tall; w.y-=k*tall*.12;',
      frag: `c=mix(vec3(.022,.05,.022),mix(vec3(.17,.25,.07),vec3(.3,.23,.08),step(.7,vK)),vU.y)*(.6+.8*vK)*(.8+.4*vn(vec2(vU.x*4.,vU.y*9.+vK*30.)));
c=lit(c,n,vW,.6,0.); c+=c*caus((vW.xz-uSun.xz/uSun.y*vW.y)*.72)*1.3*vU.y;`,
    })
    const tufts = []
    const clumps: [number, number, number, number][] = [[-8, -7.5, 90, 1.5], [-11, -11, 110, 1.9], [-6, -5.5, 50, 1.0], [10, -9, 90, 1.4], [13, -13, 90, 1.9], [7.5, -6.5, 40, 0.8], [-14, -24, 120, 1.8], [-5, -27, 40, 0.9], [20, -27, 120, 2], [-2, -11, 20, 0.45], [-20, -40, 100, 2], [30, -46, 100, 2], [3, -16, 16, 0.4]]
    for (let i = 0; i < 26; i++) clumps.push([(r() - 0.5) * 80, -8 - r() * 60, 30, 0.6 + r()])
    for (const [cx, cz, n, tall] of clumps) {
      if (Math.hypot((cx - TX) / 13, (cz - TZ + 3) / 10) < 1) continue
      for (let i = 0; i < l.n(n); i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 1.5, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; tufts.push(place([x, h(x, z) - 0.05, z], r() * 6.3, [0.04 + r() * 0.035, tall * (0.4 + r() * 0.8), tall * 0.8])) }
    }
    l.many(blade, weed, tufts)

    // ---------------------------------------------------------------- fish: a silver shoal circling through the columns, and a few close by
    const body = new SphereGeometry(1, 14, 10); body.scale(1, 0.34, 0.14)
    const tail = new BufferGeometry(); tail.setAttribute('position', new BufferAttribute(new Float32Array([-0.88, 0, 0, -1.55, 0.36, 0, -1.3, 0, 0, -0.88, 0, 0, -1.3, 0, 0, -1.55, -0.36, 0, 0.3, 0.3, 0, -0.45, 0.22, 0, -0.2, 0.55, 0]), 3))
    tail.computeVertexNormals(); tail.setAttribute('uv', new BufferAttribute(new Float32Array(18), 2))
    const fish = mergeGeometries([body.toNonIndexed(), tail])
    const shoal = (count: number, size: number, C: V3, ax: number, az: number, speed: number, spread: V3, seed: number) => {
      const m = l.mat({
        side: DoubleSide, decl: 'varying vec3 vL;',
        shape: 'vL=p;',
        place: `{ vec3 o=m[3].xyz; float sc=length(m[0].xyz); float an=uT*${speed.toFixed(3)}+o.x*${(0.35 / ax).toFixed(4)}+sd*.1; vec3 f=normalize(vec3(-sin(an)*${ax.toFixed(1)},cos(an*2.)*.5,cos(an)*${az.toFixed(1)}))*${Math.sign(speed).toFixed(1)}; vec3 s=normalize(vec3(-f.z,0.,f.x)), up=cross(s,f);
 vec3 lp=p*sc; lp.z+=sin(uT*(5.+sd*3.)+sd*40.+p.x*2.5)*.22*sc*max(.4-p.x,0.);
 w=vec3(${C[0].toFixed(1)}+cos(an)*${ax.toFixed(1)},${C[1].toFixed(1)}+sin(an*2.)*.6,${C[2].toFixed(1)}+sin(an)*${az.toFixed(1)})+vec3(0.,o.y+sin(uT*.8+sd*50.)*.12,o.z)+vec3(cos(an),0.,sin(an))*o.x*.25+f*(lp.x+o.x*.5)+up*lp.y+s*lp.z;
 vN=normalize(f*n.x+up*n.y*2.+s*n.z*4.); }`,
        frag: `float back=smoothstep(-.05,.22,vL.y); c=mix(vec3(.42,.5,.5),vec3(.05,.1,.11),back)*(.8+.4*vK); c*=.75+.5*vn(vec2(vL.x*9.,vL.y*16.)+vK*40.); c=mix(c,vec3(.55,.5,.25),smoothstep(.07,.0,abs(vL.y))*.5*step(vL.x,.55)); vec3 V=normalize(cameraPosition-vW); c=lit(c,n,vW,0.,.5)+uSunC*pow(max(dot(reflect(-V,n),uSun),0.),9.)*.5;
if(vL.x>.66&&length(vec2(vL.x-.74,vL.y-.06))<.07) c=vec3(.004);`,
      })
      const rr = rand(seed), at = []
      for (let i = 0; i < l.n(count); i++) { const g = () => rr() + rr() - 1; at.push(place([g() * spread[0], g() * spread[1], g() * spread[2]], 0, size * (0.75 + rr() * 0.5))) }
      l.many(fish.clone(), m, at)
    }
    shoal(380, 0.16, [-3, 8, -34], 10, 7, 0.06, [5, 1.5, 2.4], 4)
    shoal(90, 0.14, [-2, 3.4, -36], 14, 8, -0.05, [3, 0.9, 1.6], 9)
    shoal(7, 0.27, [-2, 3.6, -17], 7, 4, 0.09, [4, 1.4, 1.6], 12)

    // ---------------------------------------------------------------- shafts of light from the surface
    const shaft = l.mat({
      side: DoubleSide, add: true, noAir: true,
      frag: `vec2 q=vU; float f=vn(vec2(q.x*7.+vK*30.+uT*.11,vK*9.))*.6+vn(vec2(q.x*19.-uT*.17,vK*3.))*.4; float e=smoothstep(0.,.3,q.x)*smoothstep(1.,.7,q.x)*smoothstep(0.,.45,q.y)*smoothstep(1.,.75,q.y);
al=smoothstep(.45,.85,f)*e*(.07+.035*sin(uT*.4+vK*20.)); c=vec3(.6,.95,.8);`,
    })
    const tilt = Math.atan2(SUN.x, SUN.y), sh = []
    for (let i = 0; i < 16; i++) sh.push(new Matrix4().makeTranslation(-20 + r() * 52, 7, -18 - r() * 30).multiply(new Matrix4().makeRotationZ(-tilt)).multiply(new Matrix4().makeScale(1.5 + r() * 3.5, 17, 1)))
    l.many(new PlaneGeometry(1, 1), shaft, sh, { order: 6 })

    l.shadow([4, 0, -32], 34)
    flakes(l, 700, { kind: 'mote', a: '#cfeee0', box: [34, 12, 30], at: [0, 5, -14], size: 0.014, fall: 0.008, drift: 0.25, power: 0.42 })
  },
}
export default scene
