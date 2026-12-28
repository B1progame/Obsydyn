// Night over a still fjord: green and violet curtains of light, mirrored in the water, snow mountains, a dark fir shore.
import { Vector3, type ShaderMaterial } from 'three'
import { boulder, fbm, field, rgb, smooth, type Build, type Height, type Land } from '../kit'
import { fir, flakes, mist, needles, place, strew } from '../plants'
import { range } from './snowpeaks'

/** Adds the curtains to `c` for the direction `d`; used by the sky and, again, by the water, so both wave together. */
const AURORA = /* glsl */`{ float az=atan(d.x,-d.z), el=asin(clamp(d.y,-1.,1.)); vec3 au=vec3(0.);
for(int k=0;k<3;k++){ float f=float(k);
  float base=.085+.075*f+.055*sin(az*(2.6+f*.9)+f*2.3+uT*.07)+(fb(vec2(az*2.6+f*9.+uT*.022,f*3.7))-.5)*.2+(k==0?az*.13:-az*.05);
  float h=el-base;
  float cur=smoothstep(-.014,.022,h)*exp(-max(h,0.)*(10.5-f*2.2));
  float fold=az+sin(az*7.+uT*.11+f)*.05;
  float ray=vn(vec2(fold*46.+f*17.+h*5.,uT*.16+f))*.65+vn(vec2(fold*121.-uT*.22,f*5.))*.35;
  float part=smoothstep(.24,.72,fb(vec2(az*1.9+f*5.3-uT*.018,f*7.+1.3)));
  vec3 col=mix(vec3(.06,1.,.46),vec3(.42,.14,.95),smoothstep(.012,.17,h));
  au+=col*cur*(.3+1.5*ray*ray)*(.12+part)*(k==0?1.25:.75);
  au+=vec3(.55,1.,.8)*exp(-pow((h-.008)*95.,2.))*part*part*(.25+ray)*.34;
}
c+=au*.7*(1.-.55*smoothstep(-.08,-.5,az)*smoothstep(.13,.3,el))*(1.-.35*smoothstep(.22,.42,el)); }`

const shore: Height = (x, z) => {
  const d = -z
  const left = 3.4 * smooth(5, 24, -x - (d - 14) * 0.5), right = 2.8 * smooth(8, 24, x - (d - 14) * 0.42)
  const banks = 1.25 * smooth(5.5, 9, Math.abs(x)) * smooth(34, 16, d)
  const front = 1.55 * smooth(15.5, 8, d + fbm(x * 0.5, 3, 3) * 3) * (0.72 + 0.28 * smooth(1, 6, Math.abs(x + 1)))
  return -0.9 + (left + right + front + banks) * (1 + 0.35 * fbm(x * 0.17, z * 0.17, 4)) + 0.12 * fbm(x * 0.9, z * 0.9, 3) + 0.05 * fbm(x * 2.7, z * 2.7, 2)
}

const snowRock = (l: Land) => l.mat({
  decl: 'uniform vec3 uRock,uSnow;', uniforms: { uRock: { value: rgb('#1c2740') }, uSnow: { value: rgb('#a6bede') } },
  frag: `float b=fb(vec2(vW.x+vW.z*.4,vW.y)*.09); float streak=fb(vec2((vW.x+vW.z*.5)*.1+vW.y*.035,vW.y*.014));
vec3 nn=normalize(n+vec3(fb(vec2(vW.x*.06,vW.y*.012))-.5,(b-.5)*.5,fb(vec2(vW.z*.05,vW.x*.05))-.5)*1.4);
float sn=smoothstep(.52,.78,n.y+(b-.5)*.7+(streak-.5)*1.5)*smoothstep(4.,26.,vW.y+(b-.5)*30.);
vec3 a=mix(uRock*(.6+.8*b),uSnow,sn);
c=a*(mix(uGnd,uAmb,nn.y*.5+.5)+uSunC*smoothstep(-.05,.6,dot(nn,uSun)));
c+=vec3(.012,.11,.075)*sn*(.35+.65*max(nn.y,0.))*(.8+.2*sin(uT*.21+vW.x*.01));`,
})

const scene: Build = {
  look: {
    sun: [-0.7, 0.42, 0.35], sunCol: '#9fc4ff', sunPow: 0.62, disc: 0, glow: '#1a5a66', glowPow: 0.3,
    top: '#030818', mid: '#0a1c38', hor: '#1f4a5e', sky: '#3c6c8c', ground: '#0c1622', amb: 0.55,
    haze: [0.0005, 0.012, 0, 0.9], stars: 0.85,
    exposure: 1.12, dark: '#0a1a34', light: '#d8fff0', tint: 0.18, sat: 1.1, contrast: 1.25, bloom: 0.55, rays: 0, vignette: 0.36,
  },
  shot: { from: [0, 3.2, 2], to: [0, 10.4, -100], fov: 42, sway: [0.35, 0.08, 0.15] },
  make(l) {
    l.sky(`al=0.; ${AURORA}`)

    const rm = snowRock(l)
    // three connected ranges, one behind the other, opening on the fjord
    const open = (from: number, to: number, least: number, mid = 0) => (x: number) => least + (1 - least) * smooth(from, to, Math.abs(x - mid))
    range(l, rm, { x: [-1700, 1700], z: -1750, deep: 420, tall: 420, seed: 3.2, y: -4, n: [360, 60] })
    range(l, rm, { x: [-1100, 1100], z: -880, deep: 260, tall: 285, seed: 1.7, y: -3, open: open(40, 520, 0.22, -30) })
    range(l, rm, { x: [-560, 560], z: -420, deep: 140, tall: 135, seed: 8.6, y: -2, open: open(70, 260, 0) })

    // the water: the standard sea for the mirrored land, with its own surface so the sky in it keeps waving
    const water = l.sea(0, { deep: '#04101e' }), old = water.material as ShaderMaterial
    water.material = l.mat({
      decl: 'uniform sampler2D uMir; uniform mat4 uMirM;', uniforms: { uMir: old.uniforms.uMir, uMirM: old.uniforms.uMirM },
      frag: /* glsl */`vec3 e=cameraPosition-vW; float len=length(e); vec3 V=e/len; vec2 p=vW.xz; float far=1./(1.+len*.012);
vec2 g=(vec2(vn(p*.09+uT*.07),vn(p*.09+40.-uT*.06))-.5)*.5+(vec2(vn(p*vec2(.35,1.1)+vec2(uT*.2,0.)),vn(p*vec2(.35,1.1)+70.+vec2(0.,uT*.18)))-.5)*.55*far+(vec2(vn(p*2.2+uT*.6),vn(p*2.2+9.-uT*.5))-.5)*.25*far;
g*=.085; vec3 R=reflect(-V,normalize(vec3(g.x,1.,g.y))); R.y=abs(R.y)+.004; vec3 d=normalize(R);
c=skyBase(d); ${AURORA}
vec4 q=uMirM*vec4(vW,1.); vec4 mi=texture2D(uMir,clamp(q.xy/q.w*.5+.5+vec2(g.x*.25,g.y*.9),0.001,.999));
c=mix(c,mi.rgb,mi.a); c=c*mix(.42,.72,smoothstep(8.,60.,len))+vec3(.003,.01,.02);
c+=vec3(.05,.2,.17)*smoothstep(.72,.95,vn(p*vec2(.12,.9)+vec2(uT*.1,uT*.05)))*far*.5;`,
    })

    mist(l, [{ at: [-120, 5, -300], w: 420, h: 16, a: 0.55 }, { at: [150, 6, -450], w: 620, h: 22, a: 0.6 }, { at: [0, 10, -900], w: 1400, h: 50, a: 0.55 }], '#1c4a56')

    const ground = l.mat({ frag: 'n=bend(n,vW.xz*1.3,.8); float s=smoothstep(.55,.85,n.y+(fb(vW.xz*.8)-.5)*.8)*smoothstep(.0,.5,vW.y); c=mix(vec3(.012,.018,.026),vec3(.12,.19,.28),s); c=lit(c,n,vW,0.,.4); c+=vec3(0.,.018,.013)*s;' })
    l.add(field(-60, 60, -90, 6, 300, 220, shore, 1.7), ground)
    const needle = needles(l, '#0e2027', '#030a10', { snow: '#31506a', rim: 0.7 })
    const tree = (x: number, z: number, s: number, turn: number) => place([x, shore(x, z) - 0.2, z], turn, s)
    const woods = strew(l, l.n(560), { near: 17, far: 85, h: shore, seed: 4, wide: 1.3, power: 1.1, ok: (x, z) => shore(x, z) > 0.35 })
    l.many(fir(3, 15, 11), needle, woods.map(p => tree(p.x, p.z, 1.6 + p.r() * 3.4 * Math.min(1, p.y + 0.3), p.r() * 6)))
    l.many(fir(7, 30, 17), needle, [tree(-9.4, -13.5, 8.8, 1), tree(-12, -16, 7, 2), tree(-7.2, -13, 4.6, 4), tree(-6.1, -14.8, 2.6, 0), tree(11.6, -16, 7.4, 3), tree(9.4, -14, 3.6, 5), tree(13.8, -19, 9, 2)])

    const stone = l.mat({ frag: 'n=bend(n,vW.xz*4.+vW.y*3.,.8); float s=smoothstep(.55,.9,n.y+(fb(vW.xz*4.)-.5)*.5); c=mix(vec3(.01,.016,.024),vec3(.1,.17,.25),s); c=lit(c,n,vW,0.,1.);' })
    l.many(boulder(3, 0.6), stone, [[-4.6, -10, 0.85], [-3.2, -11.6, 0.4], [-6, -9, 1.2], [4.8, -10.5, 0.6], [6.4, -9.4, 1.0], [2.4, -14, 0.3], [-1.6, -19, 0.45], [7.5, -22, 0.8]].map(([x, z, s], i) => place([x, Math.max(-0.1, shore(x, z)) + s * 0.1, z], i * 1.9, s)))
    const stalk = l.mat({ frag: 'c=vec3(.006,.012,.018); c=lit(c,n,vW,0.,1.);', shape: 'p.x+=p.y*p.y*(sd-.5)*.5+sin(uT*1.1+sd*30.)*p.y*p.y*.08;' })
    const reeds = strew(l, l.n(900), { near: 8, far: 15, h: shore, seed: 12, power: 1, wide: 1.2, ok: (x, z) => shore(x, z) > -0.3 && fbm(x * 0.55, z * 0.55, 2) > 0.02 })
    l.many(fir(1, 1, 2).scale(0.08, 1, 0.08), stalk, reeds.map(p => place([p.x, Math.max(-0.15, p.y) - 0.04, p.z], p.r() * 6, [1, 0.3 + p.r() * 0.6, 1], new Vector3((p.r() - 0.5) * 0.7, 1, (p.r() - 0.5) * 0.7))))

    flakes(l, 90, { kind: 'mote', a: '#7dffc4', b: '#9fb8ff', box: [24, 5, 20], at: [0, 2, -16], size: 0.022, fall: -0.05, drift: 0.1, power: 1.6 })
    flakes(l, 260, { kind: 'snow', a: '#bcd6f0', box: [30, 14, 30], at: [0, 6, -18], size: 0.022, fall: 0.3, drift: 0.2 })
  },
}
export default scene
