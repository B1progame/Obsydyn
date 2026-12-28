// Glacier lagoon under a low cold sun: a wall of ice, drifting blue bergs in turquoise water, a black sand shore.
import { BufferAttribute, SphereGeometry, Vector3, Vector4, type BufferGeometry, type ShaderMaterial } from 'three'
import { boulder, fbm, field, noise, rand, ridged, smooth, type Build, type Height, type Land } from '../kit'
import { flakes, mist, place, strew } from '../plants'
import { range } from './snowpeaks'

/** Deep blue inside, pale facets, bright rims against the sun. */
const iceMat = (l: Land, o: { scale: number; drift?: number; wall?: boolean }) => l.mat({
  place: o.drift ? `w.x+=sin(uT*.045+sd*6.3)*${o.drift.toFixed(2)}; w.y+=sin(uT*.45+sd*30.)*.04; ` : '',
  frag: /* glsl */`vec3 V=normalize(cameraPosition-vW); vec2 q=vec2(vW.x+vW.z*.6,vW.y)*${o.scale.toFixed(3)};
vec3 nn=bend(n,q*1.7,.35); nn=bend(nn,vec2(vW.z,vW.x+vW.y)*${(o.scale * 6).toFixed(3)},.25);
float band=fb(vec2(q.x*.22,q.y*1.9+fb(q*.5)*2.2)), crack=1.-abs(vn(vec2(q.x*1.6+fb(q)*2.,q.y*.35))*2.-1.);
float up=smoothstep(.45,.85,n.y+(band-.5)*.5);
vec3 a=mix(vec3(.004,.085,.21),vec3(.09,.42,.54),smoothstep(.3,.72,band));
a=mix(a,vec3(.002,.03,.11),smoothstep(.9,.995,crack)*.8${o.wall ? '+smoothstep(.62,.9,vn(vec2(vW.x*.09,vW.y*.012)))*.55' : ''});
a=mix(a,vec3(.62,.78,.86),up);
vec2 k1=q*1.3+vec2(fb(q*1.1),fb(q*1.1+5.))*1.6;
float split=1.-abs(vn(k1*vec2(1.7,.6)+k1.yx*.5)*2.-1.), vein=1.-abs(vn(vec2(k1.x*.7-k1.y*1.9,k1.x*1.1+k1.y*.4)*1.6+9.)*2.-1.);
a*=1.-.55*smoothstep(.93,.995,split); a=mix(a,vec3(.72,.88,.95),smoothstep(.94,.998,vein)*.65);
float sun=max(dot(nn,uSun),0.), f=pow(1.-abs(dot(nn,V)),2.4), back=pow(max(dot(-V,uSun),0.),5.);
c=a*(mix(uGnd,uAmb,nn.y*.5+.5)+uSunC*sun*.55);
c+=vec3(.01,.2,.3)*(back*.9+.22)*(1.-up)*(.5+band);
c+=(uSunC*(.1+back*.75)+vec3(.05,.14,.18))*f*.6;
c+=uSunC*pow(max(dot(reflect(-V,nn),uSun),0.),30.)*.6;
c+=vec3(.6,.72,.75)*smoothstep(.09,.0,abs(vW.y-.06))*.35;
c*=mix(vec3(.45,.7,.75),vec3(1.),smoothstep(0.,${o.wall ? '7.' : '.5'},vW.y));`,
})

/** Smooth where the faces nearly agree, a hard edge where they meet at more than `angle`. */
function creased(g: BufferGeometry, angle: number): BufferGeometry {
  const out = g.toNonIndexed(), p = out.attributes.position, n = p.count, face: Vector3[] = [], at = new Map<string, number[]>()
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), key: string[] = []
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2)
    face.push(c.clone().sub(b).cross(a.clone().sub(b))) // its length is the area: large faces count more
  }
  for (let i = 0; i < n; i++) { const k = `${p.getX(i).toFixed(4)} ${p.getY(i).toFixed(4)} ${p.getZ(i).toFixed(4)}`; key.push(k); const l = at.get(k); if (l) l.push((i / 3) | 0); else at.set(k, [(i / 3) | 0]) }
  const N = new Float32Array(n * 3), min = Math.cos(angle), sum = new Vector3(), own = new Vector3()
  for (let i = 0; i < n; i++) {
    own.copy(face[(i / 3) | 0]).normalize(); sum.set(0, 0, 0)
    for (const f of at.get(key[i])!) if (a.copy(face[f]).normalize().dot(own) >= min) sum.add(face[f])
    if (sum.lengthSq() === 0) sum.copy(own)
    sum.normalize().toArray(N, i * 3)
  }
  out.setAttribute('normal', new BufferAttribute(N, 3)); g.dispose(); return out
}

/** A broken chunk: a ball cut by flat faces, then roughened. */
function chunk(seed: number, cuts = 13, fine = 72): BufferGeometry {
  const r = rand(seed), P = Array.from({ length: cuts }, () => ({ n: new Vector3(r() - 0.5, r() - 0.42, r() - 0.5).normalize(), d: 0.55 + r() * 0.45 }))
  P.push({ n: new Vector3(0, -1, 0), d: 0.35 })
  for (const c of P) c.d *= 0.92 + 0.12 * r()
  const g = new SphereGeometry(1, fine, fine * 0.7 | 0), p = g.attributes.position, v = new Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize(); let k = 1.25
    for (const c of P) { const a = v.dot(c.n); if (a > 0.05) k = Math.min(k, c.d / a) }
    // steps and splinters where pieces have broken off
    k *= 1 + 0.07 * fbm(v.x * 2.2 + seed, v.y * 2.2 + v.z * 1.8, 3) - 0.11 * ridged(v.x * 3 + v.y * 1.4, v.z * 3 + seed, 3)
    k *= 1 + 0.05 * smooth(-0.04, 0.04, fbm(v.x * 2.6 - seed, v.z * 2.6 + v.y * 3.1, 2))
    p.setXYZ(i, v.x * k, v.y * k, v.z * k)
  }
  // faces stay smooth, the breaks between them stay sharp
  g.computeVertexNormals(); return creased(g, 0.42)
}

/** The glacier's front: towers and clefts, the top falling back into the ice field. */
function wall(l: Land, m: ShaderMaterial, x0: number, x1: number, z: number, tall: number, seed: number) {
  const g = field(x0, x1, -1, 0, l.q ? 700 : 380, l.q ? 56 : 36, () => 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), v = -p.getZ(i), face = Math.min(1, v / 0.82), back = Math.max(0, v - 0.82) / 0.18
    const H = tall * (0.55 + 0.45 * ridged(x * 0.022 + seed, 1.7, 4) + 0.22 * fbm(x * 0.006 + seed, 4, 3) + 0.1 * noise(x * 0.11, seed))
    const y = face * H + back * H * 0.12
    const out = 17 * ridged(x * 0.028 + seed * 3, y * 0.006, 4) + 6 * ridged(x * 0.1, y * 0.022 + seed, 4) + 1.6 * fbm(x * 0.35, y * 0.2, 3)
    p.setXYZ(i, x, y - 1, z + out - face * face * 9 - back * 120)
  }
  g.computeVertexNormals(); return l.add(g, m)
}

const beach: Height = (x, z) => {
  const d = -z + fbm(x * 0.18, 2, 3) * 3.5 - Math.max(0, -x - 2) * 0.55 - Math.max(0, x - 5) * 0.45
  return -0.7 + 1.5 * smooth(19, 7, d) + 0.11 * fbm(x * 0.5, z * 0.5, 4) + 0.025 * fbm(x * 3, z * 3, 2)
}

/** Where the great bergs stand (x, z, half width, half depth): the water around them glows from the ice below. */
const BERGS: [number, number, number, number][] = [[-24, -62, 9, 8], [11, -41, 5.6, 5.4], [15.5, -40, 3.2, 3], [46, -120, 16, 13], [7, -44, 2, 2], [19.5, -49, 3.6, 3.6], [-33, -55, 4, 3.4], [-6.5, -27, 1.6, 1.4]]

const scene: Build = {
  look: {
    sun: [0.2, 0.165, -1], sunCol: '#fff0d4', sunPow: 2.5, disc: 0.028, glow: '#ffdcae', glowPow: 0.8,
    top: '#1d4a78', mid: '#5f9cb8', hor: '#cfe2dc', sky: '#8cc0d8', ground: '#27454e', amb: 0.72,
    haze: [0.00085, 0.022, 0, 0.93], clouds: 0.46, cloudCol: '#f6e4cc', cloudDark: '#356484', cloudScale: 0.85,
    exposure: 0.86, dark: '#12405c', light: '#ffeacc', tint: 0.24, sat: 1.08, contrast: 1.35, bloom: 0.3, rays: 0.3, vignette: 0.42,
  },
  shot: { from: [0, 3.6, 2], to: [0, 5.6, -100], fov: 40, sway: [0.35, 0.08, 0.15] },
  make(l) {
    l.sky()
    // milky turquoise meltwater: the standard sea holds the mirror image, this surface gives it its own colour
    const water = l.sea(0, { deep: '#000000' }), old = water.material as ShaderMaterial
    water.material = l.mat({
      decl: `uniform sampler2D uMir; uniform mat4 uMirM; uniform vec4 uBerg[${BERGS.length}];`, uniforms: { uMir: old.uniforms.uMir, uMirM: old.uniforms.uMirM, uBerg: { value: BERGS.map(b => new Vector4(b[0], b[1], b[2], b[3])) } },
      frag: /* glsl */`vec3 e=cameraPosition-vW; float len=length(e); vec3 V=e/len; vec2 p=vW.xz; float far=1./(1.+len*.014);
vec2 g=(vec2(vn(p*.14+uT*.09),vn(p*.14+40.-uT*.08))-.5)*.6+(vec2(vn(p*vec2(.6,1.4)+vec2(uT*.3,0.)),vn(p*vec2(.6,1.4)+70.+vec2(0.,uT*.25)))-.5)*.6*far+(vec2(vn(p*3.+uT*.7),vn(p*3.+9.-uT*.6))-.5)*.3*far;
g*=.11; vec3 N=normalize(vec3(g.x,1.,g.y)); vec3 R=reflect(-V,N);
vec4 q=uMirM*vec4(vW,1.); vec3 mi=texture2D(uMir,clamp(q.xy/q.w*.5+.5+vec2(g.x*.18,g.y*.6),.001,.999)).rgb;
float F=clamp(.14+1.3*pow(1.-max(dot(N,V),0.),4.),0.,.9);
vec3 deep=mix(vec3(.001,.085,.085),vec3(.008,.3,.25),smoothstep(.25,.8,fb(p*.035+3.)))*(.55+.45*smoothstep(8.,70.,len));
float under=0.; for(int i=0;i<${BERGS.length};i++){ vec2 o=(p-uBerg[i].xy+g*9.)/uBerg[i].zw; under+=exp(-dot(o,o)*1.1); }
deep=mix(deep,vec3(.09,.55,.55),clamp(under,0.,1.)*.75);
c=mix(deep,mi*vec3(.45,.93,.9),F);
c+=uSunC*pow(max(dot(R,uSun),0.),300.)*.8*step(.55,vn(p*2.3+uT*.9));`,
    })
    const far = l.mat({ frag: 'float b=fb(vec2(vW.x+vW.z,vW.y*.6)*.05); float s=smoothstep(.45,.75,n.y+(b-.5)*1.1); vec3 a=mix(vec3(.02,.055,.085),vec3(.52,.66,.76),s); c=lit(a,bend(n,vW.xz*.05,1.),vW,0.,.5);' })
    range(l, far, { x: [-2000, 2000], z: -1750, deep: 440, tall: 370, seed: 4.6, y: -6, n: [380, 60] })
    range(l, far, { x: [-1300, 1300], z: -930, deep: 270, tall: 205, seed: 9.3, y: -6, open: x => 0.45 + 0.55 * smooth(80, 500, Math.abs(x - 150)) })
    const front = iceMat(l, { scale: 0.11, wall: true })
    wall(l, front, -420, 460, -310, 46, 1.3)

    // bergs: a few great ones placed by hand, many small pieces drifting between
    const big = iceMat(l, { scale: 0.45, drift: 0.7 })
    const A = chunk(3, 20), B = chunk(11, 16), C = chunk(27, 26)
    l.many(A, big, [place([-24, 0.7, -62], 0.7, [7.5, 5.6, 6]), place([46, 0.4, -120], 2.2, [13, 8, 10]), place([7, 0.1, -44], 4, [1.6, 1.2, 1.5])], { cast: true })
    l.many(B, big, [place([11, 0.9, -41], 1.1, [4.6, 6.4, 4.2]), place([15.5, 0.2, -40], 2.4, [2.6, 2.2, 2.4]), place([-60, 0.5, -150], 3, [16, 9, 12]), place([-6.5, 0.05, -27], 0.3, [1.2, 0.75, 1])], { cast: true })
    l.many(C, big, [place([19.5, 0.3, -49], 5, [3, 2.6, 3]), place([-33, 0.2, -55], 2, [3.4, 2.4, 3]), place([9.5, 0, -28], 2.6, [1.9, 0.8, 1.4])], { cast: true })
    const r = rand(5), bits = Array.from({ length: l.n(150) }, () => { const d = 26 + Math.pow(r(), 1.4) * 240, x = (r() - 0.5) * d * 1.5, s = (0.2 + Math.pow(r(), 3) * 2.2) * (0.6 + d / 200); return place([x, s * 0.06, -d], r() * 6.3, [s * (1 + r() * 0.6), s * (0.35 + r() * 0.4), s]) })
    l.many(chunk(41, 9, 24), big, bits)

    mist(l, [{ at: [-90, 3, -285], w: 330, h: 12, a: 0.6 }, { at: [120, 2.5, -270], w: 380, h: 10, a: 0.55 }, { at: [20, 1.2, -90], w: 150, h: 3.6, a: 0.3 }, { at: [0, 36, -700], w: 1600, h: 90, a: 0.5 }])

    // black sand with clear pieces of ice left by the tide
    const sand = l.mat({ frag: 'n=bend(n,vW.xz*2.2,.5); float wet=smoothstep(.34,.02,vW.y); float k=h21(floor(vW.xz*26.)); c=vec3(.018,.026,.033)*(.6+.8*fb(vW.xz*1.4)+.5*k); c=lit(c,n,vW,0.,.3); vec3 V=normalize(cameraPosition-vW); c+=skyBase(reflect(-V,normalize(mix(n,vec3(0.,1.,0.),.7))))*(.03+pow(1.-max(dot(n,V),0.),4.)*.6)*wet; c+=uSunC*step(.994,k)*.5*pow(max(dot(reflect(-V,n),uSun),0.),3.);' })
    l.add(field(-34, 34, -40, 6, 240, 170, beach, 1.5), sand)
    const clear = iceMat(l, { scale: 4 })
    const lie = (x: number, z: number, s: number, t: number) => place([x, Math.max(0, beach(x, z)) + s * 0.24, z], t, [s * 1.2, s * 0.75, s])
    l.many(chunk(7), clear, [lie(5.6, -10.5, 0.95, 1), lie(7.4, -12.5, 0.45, 2), lie(-6.2, -13, 0.55, 3)], { cast: true })
    l.many(chunk(19, 11, 22), clear, [lie(4.1, -11.6, 0.3, 4), lie(-4.4, -10.4, 0.26, 1), lie(-7.6, -11, 0.8, 5), ...strew(l, l.n(110), { near: 9, far: 18, h: beach, seed: 6, power: 1, wide: 1.2, ok: (x, z) => beach(x, z) > 0.02 && fbm(x * 0.5, z * 0.5, 2) > 0.05 }).map(p => lie(p.x, p.z, 0.025 + Math.pow(p.r(), 3) * 0.14, p.r() * 6))], { cast: true })
    const stone = l.mat({ frag: 'n=bend(n,vW.xz*5.+vW.y*3.,.8); c=vec3(.012,.017,.022)*(.6+fb(vW.xz*6.)); c=lit(c,n,vW,0.,1.);' })
    l.many(boulder(4, 0.6), stone, [[-8.4, -12, 1.3], [-6.9, -9.6, 0.5], [9.4, -12, 1.1], [2.6, -12.8, 0.2], [-1.8, -14, 0.14]].map(([x, z, s], i) => place([x, beach(x, z) + s * 0.1, z], i * 2.1, s)), { cast: true })

    l.shadow([0, 0, -16], 26)
    flakes(l, 260, { kind: 'snow', a: '#f4fbff', box: [40, 12, 40], at: [0, 5, -24], size: 0.022, fall: 0.2, drift: 0.5 })
    flakes(l, 40, { kind: 'mote', a: '#fff1d0', box: [12, 4, 8], at: [1, 2.4, -9], size: 0.014, fall: -0.02, drift: 0.12, power: 1.6 })
  },
}
export default scene
