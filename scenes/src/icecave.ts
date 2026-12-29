// Inside a blue glacier cave, looking out through its mouth to snow ranges under a low sun; a melt stream runs out.
import { BufferAttribute, BufferGeometry, ConeGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { boulder, fbm, field, noise, rand, rock, smooth, mix, type Build, type Land } from '../../app/src/lib/land/kit'
import { flakes, mist, place } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/snowpeaks'

const MOUTH = -13
const stream = (z: number) => 1.3 + Math.sin(z * 0.23) * 1.7 + 0.5 * Math.sin(z * 0.61 + 1)
const floor = (x: number, z: number) => {
  const d = Math.abs(x - stream(z)) - (z < MOUTH ? 1.1 + (MOUTH - z) * 0.05 : 1.15 + 0.5 * fbm(z * 0.5, 2, 3))
  return -0.55 + 0.8 * smooth(-0.3, 0.7, d + 0.3 * fbm(x, z, 3)) + 0.2 * fbm(x * 0.55, z * 0.55, 4) * smooth(0, 1, d) + (z < MOUTH - 3 ? 0.7 * fbm(x * 0.09, z * 0.09, 3) + 0.25 : 0)
}
/** Shallow cups with sharp edges between them, the way warm air hollows out ice. */
function cups(u: number, v: number) {
  const i = Math.floor(u), j = Math.floor(v)
  let best = 9
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const px = i + a + 0.5 + 0.45 * noise((i + a) * 17.3, (j + b) * 9.1), py = j + b + 0.5 + 0.45 * noise((i + a) * 5.7 + 9, (j + b) * 13.9)
    best = Math.min(best, (u - px) ** 2 + (v - py) ** 2)
  }
  return Math.max(0, 1 - best * 1.5)
}
/** The wall of the cave: `a` round the passage, `z` along it. */
function wall(a: number, z: number, out = new Vector3()) {
  const t = smooth(MOUTH, -3, z), cx = mix(2.1, 0.2, t), rx = mix(6.6, 9.4, t), ry = mix(4.9, 6.0, t), c = Math.cos(a), s = Math.sin(a)
  const big = 1 + 0.2 * fbm(c * 1.6 + z * 0.16 + 3, s * 1.6 - z * 0.13, 4) + 0.09 * fbm(c * 4 - z * 0.4, s * 4 + z * 0.3, 3)
  const wx = a * 7 + 1.4 * fbm(a * 2, z * 0.4, 3), wz = z + 1.4 * fbm(a * 3 + 7, z * 0.3, 3)
  const dip = 0.55 * cups(wx / 1.7, wz / 1.45) + 0.14 * cups(wx / 0.55 + 4, wz / 0.5 + 2)
  return out.set(cx + c * (rx * big + dip), 1.3 + s * (ry * big + dip), z)
}
function cave(n: number, m: number) {
  const P: number[] = [], I: number[] = [], LIP = 7, v = new Vector3()
  for (let j = 0; j <= m + LIP; j++) for (let i = 0; i <= n; i++) {
    const a = -Math.PI / 2 + i / n * Math.PI * 2, out = Math.max(0, j - m) / LIP
    wall(a, j <= m ? mix(9, MOUTH, j / m) : MOUTH - 0.9 * Math.sin(out * 2.4), v)
    if (out) { v.x += Math.cos(a) * out * out * 5; v.y += Math.sin(a) * out * out * 5 }
    P.push(v.x, v.y, v.z)
    if (i < n && j < m + LIP) { const k = j * (n + 1) + i; I.push(k, k + 1, k + n + 1, k + 1, k + n + 2, k + n + 1) }
  }
  const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); g.computeVertexNormals(); return g
}
/** Glacier ice: it glows where it is thin, mirrors the bright mouth, and carries old bands of grit. */
const ice = (l: Land, extra = '') => l.mat({
  side: DoubleSide,
  frag: `vec3 V=normalize(cameraPosition-vW); vec3 p=vW;
float th=fb(vec2(p.x+p.z*.7,p.y*1.3-p.z*.4)*.27), fine=fb(vec2(p.x-p.z*.8,p.y+p.z*.3)*1.7);
vec3 nn=normalize(n+(vec3(vn(p.zy*2.6),vn(p.xz*2.6+4.),vn(p.xy*2.6+8.))-.5)*.3);
vec3 M=vec3(2.,3.2,-14.5)-p; float md=length(M); M/=md; float near=exp(-max(p.z+13.,0.)*.11);
float roof=smoothstep(2.,8.,p.y)*smoothstep(.42,.75,th);
vec3 body=mix(vec3(.001,.012,.045),vec3(.006,.13,.32),smoothstep(.3,.62,th)); body=mix(body,vec3(.05,.46,.66),smoothstep(.55,.8,th+fine*.12-.06));
c=body*(.3+1.15*near)+vec3(.015,.2,.42)*roof*.9;
float face=max(dot(nn,M),0.); c+=vec3(.2,.52,.72)*face*face*near*.75;
vec3 R=reflect(-V,nn); float sp=max(dot(R,M),0.); c+=vec3(.7,.9,1.)*(pow(sp,60.)*1.3+pow(sp,8.)*.14)*(.25+near);
float fr=pow(1.-abs(dot(nn,V)),3.); c+=vec3(.08,.3,.5)*fr*(.25+near);
float y=p.y+fb(p.xz*.22)*2.2+p.z*.07; float band=smoothstep(.58,.82,vn(vec2(y*2.3,1.))*.75+vn(vec2(y*9.,5.))*.25);
c*=1.-band*.55*smoothstep(.2,.7,fine);
c+=vec3(.25,.6,.8)*smoothstep(.83,.95,vn(vec2(p.x*7.+p.z*3.,p.y*8.)))*.12*(near+.2);
c+=vec3(.6,.8,.9)*smoothstep(11.6,13.2,-p.z)*(.2+.5*fine);
${extra}`,
})

const scene: Build = {
  look: {
    sun: [0.355, 0.225, -0.908], sunCol: '#ffdcae', sunPow: 2.6, disc: 0.022, glow: '#ffc9a0', glowPow: 0.5,
    top: '#1d548f', mid: '#5e97c8', hor: '#d6dbe2', sky: '#8db4e0', ground: '#3a5878', amb: 0.8,
    haze: [0.00055, 0.006, 0, 0.9], clouds: 0.4, cloudCol: '#fff0e0', cloudDark: '#7f9cc0',
    exposure: 0.98, dark: '#08264a', light: '#eaf6ff', tint: 0.25, sat: 1.08, contrast: 1.3, bloom: 0.55, rays: 0.4, vignette: 0.45,
  },
  shot: { from: [-0.3, 1.8, 4], to: [0.5, 2.45, -16], fov: 50, sway: [0.3, 0.09, 0.2] },
  make(l) {
    const r = rand(8)
    l.sky()
    l.sea(0, { deep: '#052a40', wave: 0.45, scale: 1.7, glint: 0 })
    const k = l.q ? 1 : 0.55
    l.add(cave(Math.round(440 * k), Math.round(230 * k)), ice(l))

    // the floor: wet grit and stones in the cave, snow outside
    const ground = l.mat({
      frag: `float a=fb(vW.xz*1.1), b=fb(vW.xz*7.+a*4.); float out_=smoothstep(-11.5,-14.5,vW.z+(a-.5)*3.);
vec3 grit=mix(vec3(.008,.016,.026),vec3(.06,.09,.12),smoothstep(.35,.75,b)); grit=mix(grit,vec3(.2,.36,.46),smoothstep(.55,.75,fb(vW.xz*.8+5.))*.6); grit*=mix(.35,1.,smoothstep(0.,.2,vW.y));
vec3 V=normalize(cameraPosition-vW); vec3 nn=bend(n,vW.xz*5.,1.6); vec3 M=normalize(vec3(2.,3.2,-15.)-vW); float near=exp(-max(vW.z+13.,0.)*.13);
vec3 inside=grit*(uAmb*.6+vec3(.7,.95,1.2)*max(dot(nn,M),0.)*near*2.6)+vec3(.45,.7,.9)*pow(max(dot(reflect(-V,nn),M),0.),22.)*near*.35;
vec3 snow=vec3(.6,.68,.82)*(.9+.14*b); snow=lit(snow,bend(n,vW.xz*.7,.7),vW,0.,.2); snow+=uSunC*step(.93,vn(vW.xz*14.))*.12;
c=mix(inside,snow,out_);`,
    })
    l.add(field(-22, 24, -90, 8, Math.round(300 * k), Math.round(340 * k), floor, 1.6), ground)
    l.add(field(-200, 200, -210, -88, 80, 30, (x, z) => 0.3 + 2.4 * fbm(x * 0.04, z * 0.04, 4) * smooth(-88, -120, z) + 0.45), ground)

    // stones lit only by what comes in through the mouth: dark, wet, a cold sheen on top
    const stone = l.mat({ frag: `float a=fb(vW.xz*9.+vW.y*7.); vec3 nn=bend(n,vW.xz*8.,1.2); vec3 V=normalize(cameraPosition-vW), M=normalize(vec3(2.,3.2,-14.)-vW); float near=exp(-max(vW.z+13.,0.)*.11);
c=vec3(.018,.028,.042)*(.5+a)*(uAmb*.9+vec3(1.,1.6,2.2)*max(dot(nn,M),0.)*(.4+near*2.))+vec3(.35,.6,.85)*pow(max(dot(reflect(-V,nn),M),0.),14.)*(.12+near*.5)+vec3(.01,.05,.1)*max(nn.y,0.);` })
    const rocks: Matrix4[] = [], lumps: Matrix4[] = []
    for (let i = 0; i < l.n(360); i++) {
      const z = 3 - r() * r() * 24, x = stream(z) + (r() < 0.5 ? -1 : 1) * (0.7 + r() * r() * 7), s = 0.035 + r() ** 4 * 0.34
      rocks.push(place([x, floor(x, z) + s * 0.2, z], r() * 6.28, s))
    }
    // fallen blocks of clear ice
    for (const [x, z, s] of [[-4.4, -2.6, 0.75], [-5.6, -3.4, 1.1], [-3.3, -1.8, 0.3], [5.2, -3.2, 0.62], [6.4, -4.4, 0.95], [-6.6, -8, 1.2], [8.2, -9.5, 1.0], [3.6, -1.4, 0.2], [-1.2, -6.4, 0.18], [4.1, -10, 0.45], [-3.6, -11.5, 0.6]]) {
      lumps.push(place([x, floor(x, z) + s * 0.3, z], r() * 6.28, [s, s * (0.55 + r() * 0.35), s * 0.85]))
      for (let i = 0; i < 5; i++) { const px = x + (r() - 0.5) * s * 4, pz = z + (r() - 0.5) * s * 3, q = s * (0.08 + r() * 0.17); lumps.push(place([px, floor(px, pz) + q * 0.3, pz], r() * 6.28, q)) }
    }
    const chunk = boulder(6, 0.9, 40)
    { const p = chunk.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      // a few flat broken faces, edges left soft
      let k = 1; for (const [a, b, c, d] of [[0.8, 0.5, 0.33, 0.72], [-0.6, 0.77, 0.2, 0.62], [0.1, 0.45, -0.89, 0.75], [-0.75, 0.2, 0.63, 0.8], [0.3, 0.95, -0.05, 0.55]]) { const q = x * a + y * b + z * c; if (q * k > d) k = d / q }
      const bumpy = k * (1 + 0.09 * fbm(x * 3 + z, y * 3, 3)); p.setXYZ(i, x * bumpy, y * bumpy, z * bumpy) } chunk.computeVertexNormals() }
    l.many(boulder(2, 0.6, 14), stone, rocks)
    l.many(chunk, ice(l, 'vec3 R2=reflect(-V,nn); c=c*.55+vec3(.01,.09,.17)*(.4+fine)+vec3(.35,.65,.85)*pow(1.-abs(dot(nn,V)),2.5)*.7+vec3(.9,.97,1.)*pow(max(R2.y,0.),6.)*.3;'), lumps)

    // icicles along the roof of the mouth, each rooted in the ice
    const cone = new ConeGeometry(1, 1, 7, 4, true); cone.rotateX(Math.PI); cone.translate(0, -0.5, 0)
    { const p = cone.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), w = 1 + 0.35 * Math.sin(y * 17) * (1 + y); p.setXYZ(i, p.getX(i) * w, y, p.getZ(i) * w) } cone.computeVertexNormals() }
    const drip = l.mat({ side: DoubleSide, blend: true, frag: `vec3 V=normalize(cameraPosition-vW); float fr=pow(1.-abs(dot(n,V)),2.); c=vec3(.07,.34,.55)+vec3(.6,.85,1.)*(fr*.8+pow(max(dot(reflect(-V,n),uSun),0.),6.)*1.2); al=.55+.4*fr;` })
    const hang: Matrix4[] = [], v = new Vector3()
    for (let c = 0; c < 26; c++) {
      const a0 = 0.45 + r() * 2.25, z0 = MOUTH + 0.15 + r() * r() * 3.5
      for (let i = 0, n = 2 + r() * 7; i < n; i++) {
        const a = a0 + (r() - 0.5) * 0.14, z = Math.max(MOUTH + 0.05, z0 + (r() - 0.5) * 0.5), len = 0.18 + r() * r() * (z0 < MOUTH + 1.2 ? 1.7 : 1)
        wall(a, z, v)
        hang.push(new Matrix4().compose(new Vector3(v.x - Math.cos(a) * 0.04, v.y - Math.sin(a) * 0.04 + 0.12, v.z), new Quaternion(), new Vector3(0.035 + len * 0.055, len, 0.035 + len * 0.055)))
      }
    }
    l.many(cone, drip, hang, { order: 3 })

    // outside: three ranges, one behind the other
    const near = rock(l, { rock: '#4a5a74', dark: '#1d2942', snow: '#dfe8fa', snowAt: 3, scale: 0.09, bump: 1.8, rim: 0.3 })
    const far = rock(l, { rock: '#56688a', dark: '#2a3a5c', snow: '#e6e8f4', snowAt: 10, scale: 0.03, bump: 2.2, rim: 0.2 })
    range(l, near, { x: [-200, 220], z: -230, deep: 60, tall: 30, seed: 2.2, n: [280, 60], open: x => 0.35 + 0.65 * smooth(5, 70, Math.abs(x - 15)) })
    range(l, far, { x: [-440, 500], z: -520, deep: 130, tall: 122, seed: 5.6, n: [320, 70], open: x => 0.6 + 0.4 * smooth(10, 160, Math.abs(x - 90)) })
    range(l, far, { x: [-800, 900], z: -1150, deep: 220, tall: 270, seed: 9.3, n: [260, 46] })
    mist(l, [{ at: [20, 7, -185], w: 260, h: 16, a: 0.8 }, { at: [-20, 18, -380], w: 560, h: 46, a: 0.7 }], '#dfe6f0')

    // light falling in through the mouth
    const shaft = new PlaneGeometry(1, 1); shaft.translate(0, -0.5, 0)
    const beam = l.mat({
      side: DoubleSide, add: true, noAir: true,
      frag: `float k=vn(vec2(vU.x*5.+vK*30.+uT*.05,uT*.07))*.7+vn(vec2(vU.x*15.-uT*.08,vK*9.))*.3; float e=sin(3.1416*clamp(vU.x,0.,1.)); al=e*e*smoothstep(.0,.55,vU.y)*smoothstep(1.,.7,vU.y)*smoothstep(.25,.8,k)*.1; c=vec3(.75,.9,1.);`,
    })
    l.many(shaft, beam, Array.from({ length: 5 }, (_, i) => new Matrix4().compose(new Vector3(2 + i * 1.2 + r(), 6.2, -11.5 + r() * 2), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.62 + (r() - 0.5) * 0.1), new Vector3(0.6 + r() * 1.4, 7 + r() * 3, 1))), { order: 6 })

    flakes(l, 420, { kind: 'snow', a: '#ffffff', box: [18, 9, 12], at: [2, 3.5, -20], size: 0.035, fall: 0.4, drift: 0.7 })
    flakes(l, 110, { kind: 'mote', a: '#bfe8ff', box: [10, 6, 14], at: [1, 2.6, -6], size: 0.012, fall: 0.03, drift: 0.12, power: 0.7 })
    flakes(l, 14, { kind: 'mote', a: '#d8f4ff', box: [9, 7, 6], at: [1, 3.5, -9], size: 0.018, fall: 2.2, drift: 0, power: 0.8 })
  },
}
export default scene
