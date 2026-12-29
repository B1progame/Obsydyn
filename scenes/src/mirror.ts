// A salt flat under a finger of still water: the whole evening sky twice, a line of old posts, a small boat, far ranges.
import { BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, type Mesh, type ShaderMaterial } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { boulder, box, fbm, noise, rand, rock, solid, paint, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, place } from '../../app/src/lib/land/plants'
import { range } from '../../app/src/lib/land/scenes/ocean'

/** The water is so shallow and still that it mirrors even close by; the salt plates show through at our feet. */
function flat(l: Land) {
  const m = l.sea(0, { deep: '#3e4a5a', wave: 0.07, scale: 0.7, mirror: 1, glint: 0.35 })
  const k = (m as Mesh).material as ShaderMaterial
  k.fragmentShader = k.fragmentShader
    .replace('F=.03+.97*pow(1.-max(dot(N,V),0.),5.)', 'F=.56+.44*pow(1.-max(dot(N,V),0.),3.)')
    .replace('void main(){', `float plates(vec2 p){ vec2 i=floor(p),f=fract(p); float a=8.,b=8.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=vec2(h21(i+g),h21(i+g+17.3)); float d=length(g+.12+o*.76-f); if(d<a){ b=a; a=d; } else b=min(b,d); } return b-a; }
void main(){`)
    .replace('\nc=air(c,vW);', `
vec2 sp=vW.xz*.85+(vec2(vn(vW.xz*1.3),vn(vW.xz*1.3+9.))-.5)*.5; float ed_=plates(sp), ne=smoothstep(34.,5.,l);
float ridge=smoothstep(.085,.012,ed_)*ne*smoothstep(.25,.62,vn(vW.xz*.23)+.25*vn(vW.xz*2.));
vec3 salt=(uAmb*.5+uSunC*.11)*(.75+.4*vn(vW.xz*14.));
c=mix(c,c*.8+salt*.2,ne*.55*smoothstep(.45,.75,fb(vW.xz*.3))); c=mix(c,salt,ridge*.9);
c=air(c,vW);`)
}

/** One old post: weathered, split at the top, a crust of salt where it meets the water. */
function post(tall: number, r: () => number): BufferGeometry {
  const g = new CylinderGeometry(0.11 + r() * 0.03, 0.14 + r() * 0.04, tall + 0.5, 11, 9), p = g.attributes.position, s = r() * 9
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), k = 1 + 0.18 * noise(a * 2.2 + s, y * 1.3) + 0.09 * noise(a * 7, y * 4 + s); p.setXYZ(i, x * k + 0.04 * noise(y * 1.2, s), y + (y > tall / 2 ? 0.09 * noise(a * 3 + s, 1) : 0), z * k) }
  g.computeVertexNormals(); return g
}

function posts(l: Land) {
  const r = rand(6), wood = l.mat({
    side: DoubleSide, frag: `float a=fb(vec2(vU.x*26.,vU.y*2.5+vW.x)), b=vn(vec2(vU.x*70.,vW.y*6.));
c=mix(vec3(.028,.018,.016),vec3(.17,.11,.085),smoothstep(.3,.75,a)); c*=.75+.5*b; float salt=smoothstep(.24,.03,vW.y+(a-.5)*.3); c=mix(c,vec3(.6,.55,.56),salt); n=bend(n,vec2(vU.x*30.,vW.y*5.),1.1); c=lit(c,n,vW,0.,.7);`,
  })
  const all: BufferGeometry[] = []
  for (let i = 0; i < 24; i++) {
    const d = 7.5 + i * 2.5 + i * i * 0.14, x = 3.3 - (d - 7.5) * 0.085 + (r() - 0.5) * 0.45 + Math.sin(d * 0.05) * 1.6, z = -d, tall = (i === 3 || i === 11 ? 0.75 : 1.55) + r() * 0.45
    if (i === 7) continue
    all.push(post(tall, r).rotateY(r() * 6).rotateZ((r() - 0.5) * 0.13).rotateX((r() - 0.5) * 0.13).translate(x, tall / 2 - 0.25, z))
  }
  l.add(mergeGeometries(all)!, wood)
}

/** A small wooden rowing boat lying still on the water, built plank by plank. */
function boat(l: Land, x: number, z: number, turn: number) {
  const NU = 28, NV = 8
  const at = (u: number, v: number, inner: number): V3 => {
    const t = u * 2 - 1, beam = 0.72 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), t > 0 ? 2.1 : 3.4)), 0.8) * (t < -0.9 ? 0.9 : 1), sheer = 0.46 + 0.2 * t * t * t * t + 0.06 * Math.max(0, t)
    return [t * 1.9, -0.1 + (sheer + 0.1) * Math.pow(v, 1.7) + (inner ? 0.07 * (1 - v) : 0), v * (beam - inner * 0.05)]
  }
  const shell = (inner: number) => {
    const P: number[] = [], U: number[] = [], I: number[] = []
    for (const s of [-1, 1]) { const b = P.length / 3
      for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) { const q = at(i / NU, j / NV, inner); P.push(q[0], q[1], q[2] * s); U.push(i / NU, j / NV); if (i < NU && j < NV) { const a = b + j * (NU + 1) + i; I.push(a, a + 1, a + NU + 1, a + 1, a + NU + 2, a + NU + 1) } } }
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(U), 2)); g.setIndex(I); g.computeVertexNormals(); return g
  }
  const p: Part[] = [{ g: shell(0), c: '#2f6a72' }, { g: shell(1), c: '#8a6446' }]
  for (let i = 0; i < NU; i++) for (const s of [-1, 1]) { const a = at(i / NU, 1, 0), b = at((i + 1) / NU, 1, 0), dx = b[0] - a[0], dz = (b[2] - a[2]) * s; p.push({ g: box(Math.hypot(dx, dz) + 0.02, 0.06, 0.1), c: '#c7a67a', at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.01, (a[2] + b[2]) / 2 * s], turn: [0, -Math.atan2(dz, dx), Math.atan2(b[1] - a[1], dx)] }) }
  for (const [u, w] of [[0.3, 1.2], [0.56, 1.26], [0.77, 0.9]]) p.push({ g: box(0.2, 0.05, w), c: '#a5825a', at: [(u * 2 - 1) * 1.9, 0.29, 0] })
  for (const s of [-1, 1]) p.push({ g: box(2.3, 0.05, 0.06), c: '#b89468', at: [-0.1, 0.37, s * 0.22], turn: [0, s * 0.09, 0] }, { g: box(0.5, 0.025, 0.16), c: '#b89468', at: [1.25, 0.37, s * 0.33], turn: [0, s * 0.09, 0] })
  const m = l.add(solid(p), paint(l, { wear: 0.5, scale: 7, rim: .7, extra: 'c+=vC*uAmb*.16; c*=1.-.3*smoothstep(.025,.0,abs(fract(vW.y*9.)-.5)-.47); c=mix(c,vec3(.5,.45,.47)*c.r*2.+c,smoothstep(.07,.0,vW.y));' }), [x, 0, z])
  m.rotation.y = turn; m.updateMatrix()
  l.each(t => { m.rotation.set(Math.sin(t * 0.6) * 0.012, turn, Math.sin(t * 0.47) * 0.006); m.position.y = Math.sin(t * 0.8) * 0.008; m.updateMatrix() })
}

/** A loose string of birds far out, slowly beating their wings. */
function birds(l: Land) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, -0.12, 0, 0, 0.14, -1, 0, 0.1, 0, 0, -0.12, 1, 0, 0.1, 0, 0, 0.14]), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(12), 2)); g.computeVertexNormals()
  const m = l.mat({ side: DoubleSide, shape: 'p.y+=abs(p.x)*sin(uT*4.5+sd*40.)*.45;', place: 'w.x+=mod(uT*1.6,260.)-90.; w.y+=sin(uT*.4+sd*20.)*.7;', frag: 'c=vec3(.03,.022,.045);' })
  const r = rand(3)
  l.many(g, m, Array.from({ length: 9 }, (_, i) => place([-4 + i * 4.6 + r() * 3, 36 + Math.abs(i - 4) * 0.8 + r() * 1.5, -150 - r() * 12], (r() - 0.5) * 0.3, 1 + r() * 0.35)))
}

const scene: Build = {
  look: {
    sun: [0.34, 0.052, -1], sunCol: '#ffb479', sunPow: 2.6, disc: 0.022, glow: '#ff9a58', glowPow: 0.55,
    top: '#264468', mid: '#7795ae', hor: '#eab592', sky: '#8ba2bc', ground: '#6e5e5a', amb: 0.8,
    haze: [0.00022, 0.004, 0, 0.82], stars: 0.12,
    exposure: 0.88, dark: '#20344c', light: '#ffe0c4', tint: 0.18, sat: 0.94, contrast: 1.36, bloom: 0.25, rays: 0.18, vignette: 0.38,
  },
  shot: { from: [0, 2.15, 2], to: [0.3, 4.4, -30], fov: 46, sway: [0.3, 0.05, 0.12] },
  make(l) {
    // a real evening sky: broken altocumulus in ripples, lit from below by the low sun, and a few long bars on the horizon
    l.sky(`float sun_=pow(max(s,0.),5.);
vec2 cp=d.xz/(up+.075); cp=vec2(cp.x*.9+cp.y*.42,cp.y*.9-cp.x*.42)+vec2(uT*.0025,0.);
vec2 wp=vec2(fb(cp*.7+3.),fb(cp*.7+11.)); float big=fb(cp*vec2(.42,.6)+wp*1.3), cell=fb(cp*vec2(2.6,3.4)+wp*3.), fine=fb(cp*vec2(8.,9.5)+wp*5.);
float ac=smoothstep(.41,.68,big+(cell-.5)*.55+(fine-.5)*.2)*smoothstep(.035,.11,up)*(1.-.45*smoothstep(.34,.62,up));
float thick=smoothstep(.45,.85,big+(cell-.5)*.7);
vec3 litC=mix(vec3(.62,.42,.42),vec3(1.35,.66,.3),sun_*.8+.2*smoothstep(.3,.06,up)), shd=mix(vec3(.12,.15,.23),vec3(.3,.2,.22),sun_);
vec3 cc=mix(litC,shd,thick*smoothstep(.3,.7,fine*.4+cell*.6)); c=mix(c,cc,ac*(.55+.4*thick));
float ci=fb(cp*vec2(.35,4.2)+fb(cp*1.1)*2.); c=mix(c,vec3(.85,.66,.6),smoothstep(.55,.9,ci)*smoothstep(.12,.3,up)*.35);
float az=atan(d.x,-d.z); float bar=fb(vec2(az*2.6+uT*.001,up*75.+fb(vec2(az*9.,up*40.))*2.2));
float bm=smoothstep(.55,.72,bar)*smoothstep(.008,.022,up)*smoothstep(.12,.05,up); c=mix(c,vec3(.2,.17,.23)+vec3(.35,.14,.04)*sun_,bm*.85);
c+=vec3(1.3,.6,.22)*smoothstep(.55,.62,bar)*smoothstep(.72,.62,bar)*sun_*smoothstep(.008,.03,up)*smoothstep(.12,.05,up)*.7;`)
    flat(l)
    posts(l)
    boat(l, 0.5, -10.8, 0.45)
    birds(l)

    const far = rock(l, { rock: '#3c4456', dark: '#171c2e', scale: 0.03, bump: 3, rim: 0.12 })
    range(l, far, { x0: -900, x1: -130, z: -900, depth: 170, high: 66, base: -3, seed: 5.1, nx: l.q ? 220 : 120 })
    range(l, far, { x0: 330, x1: 1200, z: -1100, depth: 200, high: 80, base: -3, seed: 2.3, nx: l.q ? 220 : 120 })
    range(l, far, { x0: -2200, x1: 1900, z: -2300, depth: 420, high: 215, base: -8, seed: 7.7, nx: l.q ? 380 : 190 })
    range(l, far, { x0: -3800, x1: 3800, z: -3800, depth: 700, high: 420, base: -20, seed: 1.9, nx: l.q ? 380 : 190 })

    // crusts of salt that stand clear of the water close by
    const salt = rock(l, { rock: '#e6d8da', dark: '#b4a2b8', scale: 9, bump: 1.6, rim: 1 })
    const r = rand(9), bits = []
    for (let i = 0; i < 260; i++) { const d = 2.5 + r() * r() * 16, x = (r() * 2 - 1) * d * 0.9, z = 2 - d; if (fbm(x * 0.5, z * 0.5, 3) < 0.08) continue; const s = 0.025 + r() * r() * 0.11; bits.push(place([x, -s * 0.2, z], r() * 6, [s * (1 + r()), s * 0.4, s * (1 + r())])) }
    l.many(boulder(8, 0.8, 9), salt, bits)
    flakes(l, 60, { kind: 'mote', a: '#ffd0b8', box: [14, 4, 14], at: [0, 2.2, -9], size: 0.009, fall: -0.02, drift: 0.22, power: 1.1 })
  },
}
export default scene
