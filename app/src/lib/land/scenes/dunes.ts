// Dusk in the desert: huge sharp dunes, wind ripples, sand blowing off the crests, a small caravan under a large low sun.
import { DoubleSide, Matrix4, PlaneGeometry, Shape, ShapeGeometry, Vector4 } from 'three'
import { field, rand, rock, rod, solid, type Build, type Land, type Part, type V3 } from '../kit'
import { flakes, mist, place, plumes } from '../plants'
import { range } from './ocean'

// each dune: middle x, middle z, which way the crest runs, half length | height, gentle side, steep side, how far the crest swings
const D: [number, number, number, number, number, number, number, number][] = [
  [7, -16, 0.42, 40, 9, 24, 10, 3], [-30, -46, 1.12, 52, 13, 30, 17, 6], [36, -52, 2.0, 46, 10.5, 28, 15, 5], [10, -104, 0.1, 82, 16.6, 46, 24, 4],
  [-86, -150, 0.85, 100, 31, 70, 36, 9], [112, -185, 2.35, 110, 33, 72, 38, 10], [-12, -270, 0.3, 130, 22, 80, 40, 12], [-200, -320, 1.0, 190, 50, 120, 62, 14],
  [120, -400, 2.7, 200, 38, 120, 60, 15], [-40, -520, 0.15, 240, 34, 130, 70, 18], [300, -520, 2.2, 250, 62, 160, 80, 20], [-420, -640, 0.7, 300, 70, 190, 95, 20],
]
const swing = (u: number, amp: number, i: number) => amp * (Math.sin(u * 0.055 + i * 2.1) * 0.7 + Math.sin(u * 0.135 + i) * 0.3)
function height(x: number, z: number) {
  let h = 1.6 * Math.sin(x * 0.043 + z * 0.021) * Math.sin(z * 0.037 - x * 0.013) + 0.7 * Math.sin(x * 0.11 - z * 0.07), top = 0
  for (let i = 0; i < D.length; i++) {
    const [cx, cz, a, len, H, wa, wb, amp] = D[i], c = Math.cos(a), s = Math.sin(a), u = (x - cx) * c + (z - cz) * s, t = 1 - (u / len) ** 2
    if (t <= 0) continue
    const v = -(x - cx) * s + (z - cz) * c - swing(u, amp, i), w = (v > 0 ? wa : wb) * (0.35 + 0.65 * t), k = 1 - Math.sqrt(v * v + 1.1) / w
    if (k > 0) top = Math.max(top, H * Math.pow(t, 0.8) * Math.pow(k, v > 0 ? 1.55 : 1.15))
  }
  return h + top
}
// the same shape for the graphics card, so every crest is lit with a knife edge
const GLSL = /* glsl */`
uniform vec4 dA[${D.length}], dB[${D.length}];
float dune(vec2 p){
  float h=1.6*sin(p.x*.043+p.y*.021)*sin(p.y*.037-p.x*.013)+.7*sin(p.x*.11-p.y*.07), top=0.;
  for(int i=0;i<${D.length};i++){ vec4 A=dA[i],B=dB[i]; float c=cos(A.z),s=sin(A.z); vec2 q=p-A.xy; float u=q.x*c+q.y*s, t=1.-u*u/(A.w*A.w); if(t<=0.) continue;
    float v=-q.x*s+q.y*c-B.w*(sin(u*.055+float(i)*2.1)*.7+sin(u*.135+float(i))*.3), w=(v>0.?B.y:B.z)*(.35+.65*t), k=1.-sqrt(v*v+1.1)/w;
    if(k>0.) top=max(top,B.x*pow(t,.8)*pow(k,v>0.?1.55:1.15)); }
  return h+top;
}
`
const uniforms = () => ({ dA: { value: D.map(d => new Vector4(d[0], d[1], d[2], d[3])) }, dB: { value: D.map(d => new Vector4(d[4], d[5], d[6], d[7])) } })

function sand(l: Land) {
  // a fan of ground, fine in front and coarse far away
  const g = field(-1, 1, -1, 0, l.q ? 600 : 360, l.q ? 720 : 440, () => 0), p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), v = -p.getZ(i), d = v * 100 + Math.pow(v, 3) * 2500, x = u * (20 + d * 0.95), z = 6 - d
    p.setXYZ(i, x, height(x, z) - Math.max(0, d - 900) * 0.04, z)
  }
  g.computeVertexNormals()
  const m = l.mat({
    decl: GLSL, uniforms: uniforms(),
    frag: /* glsl */`vec3 e=cameraPosition-vW; float l=length(e); vec3 V=e/l; vec2 q=vW.xz;
float ee=.12+l*.0016; float h0=dune(q); vec3 N=normalize(vec3(h0-dune(q+vec2(ee,0.)),ee,h0-dune(q+vec2(0.,ee))));
// wind ripples, bent by the slope
float near=smoothstep(170.,16.,l); float warp=fb(q*.16)*13.+fb(q*.7)*3.4; vec2 wd=normalize(vec2(.55,1.));
float ph=dot(q,wd)*5.2+warp+h0*1.2; float rc=cos(ph+.6*sin(ph)); float amp=near*smoothstep(.55,.92,N.y)*(.55+.45*vn(q*.3));
// none right on a crest: the wind sweeps it smooth
if(l<60.){ float bend2=dune(q+vec2(1.4,0.))+dune(q-vec2(1.4,0.))+dune(q+vec2(0.,1.4))+dune(q-vec2(0.,1.4))-4.*h0; amp*=smoothstep(-.55,-.12,bend2); }
vec3 Ng=N; N=normalize(N+vec3(wd.x,0.,wd.y)*rc*.27*amp*(.4+.9*fb(q*.09+7.)));
float d=dot(N,uSun);
float sun=smoothstep(-.14,.16,d)*mix(.25,1.,max(shade(vW),smoothstep(46.,24.,l)));
float grain=fb(q*.04+3.), fine=vn(q*7.)*near;
vec3 warm=mix(vec3(.55,.135,.036),vec3(.92,.34,.09),smoothstep(.3,.75,grain))*(.92+.16*fine);
vec3 cool=mix(vec3(.045,.016,.062),vec3(.11,.035,.095),clamp(N.y*.8+N.z*.3,0.,1.))*(.92+.16*fine);
c=mix(cool,warm*(.62+.9*clamp(d,0.,.6)),sun);
c+=vec3(.14,.04,.07)*max(N.y,0.)*.25;
// glancing light along the ridges and glitter of single grains
c+=vec3(1.,.42,.16)*pow(1.-clamp(dot(Ng,V),0.,1.),4.)*.3*smoothstep(-.1,.3,d);
c+=vec3(1.,.7,.4)*step(.985,h21(floor(q*24.)))*sun*near*.5;
// low threads of sand running with the wind, stronger in the gusts
if(l<120.){ float run=vn(vec2(q.x*.3-uT*1.5+vn(q*.23)*3.,q.y*1.5+vn(q*.11+4.)*7.)), blow=smoothstep(.42,.75,vn(vec2(q.x*.06-uT*.3,q.y*.09)));
  c+=mix(vec3(.11,.05,.06),vec3(.75,.33,.13),sun)*smoothstep(.56,.86,run)*blow*smoothstep(120.,30.,l)*smoothstep(.5,.85,Ng.y)*.5; }`,
  })
  l.add(g, m, undefined, { cast: true })
}

/** A camel in side view with a wrapped rider, as one flat shadow shape. */
function camel(rider: boolean) {
  const s = new Shape(), P: [number, number][] = [
    [-1.25, 1.55], [-1.45, 0.95], [-1.34, 0.94], [-1.2, 1.3], [-1.12, 0.72], [-1.28, 0], [-1.13, 0], [-0.93, 0.72], [-0.88, 1.15], [-0.78, 0.72], [-0.8, 0], [-0.66, 0], [-0.6, 0.75], [-0.5, 1.28],
    [0.05, 1.18], [0.4, 1.22], [0.45, 0.72], [0.36, 0], [0.5, 0], [0.64, 0.72], [0.72, 1.15], [0.82, 0.7], [0.88, 0], [1.02, 0], [0.98, 0.75], [1.0, 1.35],
    [1.25, 1.55], [1.55, 2.0], [1.7, 2.38], [2.02, 2.36], [2.14, 2.5], [2.08, 2.62], [1.78, 2.68], [1.66, 2.84], [1.6, 2.66], [1.45, 2.55], [1.27, 2.1], [0.98, 1.92], [0.65, 2.02],
    [0.3, 2.36], [0.0, 2.52], [-0.35, 2.38], [-0.7, 2.02], [-1.05, 1.9]]
  s.moveTo(...P[0]); for (const q of P.slice(1)) s.lineTo(...q)
  const parts: Part[] = [{ g: new ShapeGeometry(s), c: '#1c0c18' }]
  if (rider) {
    const r = new Shape(); r.moveTo(-0.34, 2.3); r.lineTo(0.36, 2.3); r.lineTo(0.2, 3.05); r.lineTo(0.24, 3.28); r.lineTo(0.12, 3.46); r.lineTo(-0.07, 3.42); r.lineTo(-0.12, 3.2); r.lineTo(-0.26, 2.95)
    parts.push({ g: new ShapeGeometry(r), c: '#1c0c18' })
  } else {
    // rolled bundles strapped over the hump
    const b = new Shape(); b.moveTo(-0.66, 2.1); b.quadraticCurveTo(-0.72, 2.68, -0.3, 2.66); b.quadraticCurveTo(-0.05, 2.88, 0.2, 2.64); b.quadraticCurveTo(0.56, 2.58, 0.44, 2.15)
    parts.push({ g: new ShapeGeometry(b), c: '#1c0c18' })
  }
  return solid(parts)
}
function caravan(l: Land) {
  // the legs swing in pairs as the beast walks; only what is below the belly moves
  const m = l.mat({ colors: true, side: DoubleSide, shape: 'float leg=max(0.,1.-p.y)*step(.5,abs(p.x)+step(1.2,p.y)); float ph=uT*2.5+m[3].x*.9+(p.x<-1.?0.:p.x<0.?3.14:p.x<.6?1.57:4.71); p.x+=sin(ph)*.24*leg; p.y+=max(cos(ph),0.)*.1*leg;', frag: 'c=vC*.6+vec3(.012,.004,.012);' })
  const [cx, cz, a, , , , , amp] = D[3], c = Math.cos(a), s = Math.sin(a)
  const crest = (u: number): V3 => { const v = swing(u, amp, 3), x = cx + u * c - v * s, z = cz + u * s + v * c; return [x, height(x, z), z] }
  const man = (x: number): ReturnType<typeof solid> => solid([{ g: rod(0.12, 0.42, 1.5, 6), c: '#1c0c18', at: [x, 0.75, 0] }, { g: rod(0.17, 0.17, 0.32, 6), c: '#1c0c18', at: [x, 1.65, 0] }, { g: rod(0.025, 0.025, 2.2, 4), c: '#1c0c18', at: [x + 0.4, 1.1, 0] }])
  const list: [number, ReturnType<typeof solid>][] = [[-4, camel(false)], [2, camel(false)], [8, camel(true)], [14, camel(false)], [20, camel(true)], [24.6, man(0)]]
  for (const [u, g] of list) {
    const o = l.add(g, m)
    o.scale.setScalar(1.3)
    l.each(t => { // on along the crest, round out of sight and back again
      const w = (((u + (t - 20) * 0.62 + 85) % 170) + 170) % 170 - 85, p = crest(w), q = crest(w + 1.2), r = crest(w - 1.2); o.position.set(p[0], p[1] - 0.24 + Math.abs(Math.sin(t * 1.3 + u)) * 0.07, p[2]); o.rotation.set(0, 0, Math.atan2(q[1] - r[1], 2.4) * 0.8); o.updateMatrix() })
  }
}

/** A dust devil that rises on the far flats, wanders, and falls apart again. */
function devil(l: Land) {
  const m = l.mat({
    side: DoubleSide, blend: true,
    place: 'float t=mod(uT-6.,47.); vH=smoothstep(0.,6.,t)*smoothstep(30.,21.,t); w.x+=t*1.7+sin(uv.y*4.-uT*.8)*3.*uv.y; if(t>30.) w.y=-60.;',
    frag: `float v=vU.y, x=vU.x*2.-1.; float wide=.16+.6*pow(v,1.6); float r=x/wide;
float spin=fb(vec2(asin(clamp(r,-1.,1.))*1.6-uT*2.6+v*9.,v*14.-uT*1.3));
al=smoothstep(1.,.25,abs(r))*smoothstep(.25,.72,spin)*smoothstep(1.,.55,v)*vH*.85;
c=mix(vec3(.34,.11,.08),vec3(.95,.45,.2),smoothstep(-.6,1.,r)*.8+.1);`,
  })
  l.add(new PlaneGeometry(17, 52).translate(0, 26, 0), m, [-68, 0, -215], { order: 2 })
}

/** Sand torn off the crests by the wind. */
function plume(l: Land) {
  const r = rand(5), at: Matrix4[] = []
  for (const [i, k] of [[1, 22], [2, 18], [3, 12], [4, 18], [5, 18], [7, 12]]) {
    const [cx, cz, a, len, , , , amp] = D[i], c = Math.cos(a), s = Math.sin(a)
    for (let j = 0; j < l.n(k); j++) {
      const u = (r() * 1.6 - 0.8) * len, v = swing(u, amp, i), x = cx + u * c - v * s, z = cz + u * s + v * c, w = 4 + r() * 6 + (i > 3 ? 9 : 0)
      at.push(new Matrix4().makeScale(w, w * (0.09 + r() * 0.09), 1).setPosition(x, height(x, z), z))
    }
  }
  const m = l.mat({
    side: DoubleSide, blend: true,
    // the foot stays on the crest, the veil trails away with the wind and lifts
    place: 'w=m[3].xyz+vec3(position.x*length(m[0].xyz)-length(m[0].xyz)*.42, (position.y+.42)*length(m[1].xyz)+(1.-uv.x)*length(m[1].xyz)*.55, 0.);',
    frag: `float u=vU.x, v=vU.y; float f=fb(vec2(u*3.+uT*.9+vK*20.,v*5.-u*1.5+vK*7.)); float st=vn(vec2(u*7.+uT*2.2+vK*9.,v*22.+vK*3.));
al=smoothstep(0.,.45,u)*smoothstep(1.,.8,u)*smoothstep(0.,.4,v)*smoothstep(1.,.35,v)*smoothstep(.38,.8,f*.75+st*.3)*.6;
float toS=pow(max(dot(normalize(vW-cameraPosition),uSun),0.),6.); c=vec3(.55,.19,.1)+vec3(1.,.5,.2)*toS*.8;`,
  })
  l.many(new PlaneGeometry(1, 1), m, at, { order: 3 })
}

const scene: Build = {
  look: {
    sun: [0.42, 0.155, -1], sunCol: '#ffa25c', sunPow: 2.4, disc: 0, glow: '#ff7a48', glowPow: 0.65,
    top: '#171745', mid: '#5a3670', hor: '#f08c5e', sky: '#8a6ac0', ground: '#5a2c30', amb: 0.7,
    haze: [0.00115, 0.012, 0, 0.93], stars: 0.6,
    exposure: 1, dark: '#2c1850', light: '#ffc890', tint: 0.3, sat: 1.1, contrast: 1.36, bloom: 0.36, rays: 0.1, vignette: 0.42,
  },
  shot: { from: [0, 17.5, 10], to: [0, 16.2, -90], fov: 39, sway: [0.5, 0.15, 0.1] },
  make(l) {
    l.sky(/* glsl */`{ float el=d.y, az=atan(d.x,-d.z);
  // a large low sun, soft rose at its foot, crossed by thin bars of cloud
  float a=acos(clamp(dot(d,uSun),-1.,1.)); float disc=smoothstep(.056,.054,a); float up=clamp((el-uSun.y)/.056*.5+.5,0.,1.);
  c=mix(c,mix(vec3(1.25,.36,.2),vec3(1.7,1.12,.55),up),disc); c+=vec3(1.,.42,.2)*exp(-a*13.)*.4;
  vec2 p=vec2(az*2.2+uT*.002,el*38.); float f=fb(p+vec2(fb(p*.7),0.)*1.6); float band=smoothstep(.56,.74,f)*smoothstep(.015,.05,el)*smoothstep(.34,.12,el);
  vec3 cc=mix(vec3(.15,.045,.16),vec3(1.,.36,.2),pow(max(dot(d,uSun),0.),9.)); c=mix(c,cc,band*.8);
  float hi=smoothstep(.55,.82,fb(vec2(az*3.+el*7.,el*24.-az*2.)+4.))*smoothstep(.1,.22,el); c=mix(c,vec3(.8,.22,.28),hi*.4);
  // one falling star in each half minute
  float mt=mod(uT-23.,33.); if(mt<1.3){ float k=mt/1.3; vec2 A=vec2(-.1,.315), B=vec2(-.34,.205), along=normalize(B-A), o=vec2(az,el)-mix(A,B,k); float x=dot(o,along), y=abs(o.x*along.y-o.y*along.x);
    float tail=smoothstep(-.11,0.,x)*step(x,0.); c+=vec3(1.15,1.,.9)*(tail*tail*smoothstep(.0022,.0003,y)+exp(-dot(o,o)*180000.))*sin(3.1416*k); } }`)
    sand(l)
    // bare desert mountains in three ranges beyond the sand
    const stone = rock(l, { rock: '#8a4a3c', dark: '#3a1c2c', scale: 0.04, bump: 1.8, rim: 0.35 })
    range(l, stone, { x0: -900, x1: -120, z: -930, depth: 150, high: 104, base: -14, seed: 3.7, nx: 300, nz: 56 })
    range(l, stone, { x0: -1500, x1: 900, z: -1500, depth: 260, high: 180, base: -30, seed: 6.4, nx: 420, nz: 56 })
    range(l, stone, { x0: -2200, x1: 2400, z: -2500, depth: 340, high: 340, base: -50, seed: 1.9, nx: 420, nz: 56 })
    caravan(l)
    l.shadow([0, 5, -110], 190)
    plume(l)
    devil(l)
    mist(l, [{ at: [-60, 6, -215], w: 420, h: 16, a: 0.6 }, { at: [90, 8, -320], w: 600, h: 28, a: 0.65 }, { at: [0, 12, -700], w: 1600, h: 70, a: 0.7 }])
    // dry tufts on the near ridge
    plumes(l, 46, { stalk: '#2a1420', head: '#b8684a', tall: 0.95, full: 40, slim: 0.06 }, { near: 14, far: 25, h: height, seed: 6, power: 1, ok: x => Math.abs(x) > 5.5 })
    l.u.uWind.value = 2
    flakes(l, 700, { kind: 'mote', a: '#ffc088', box: [40, 9, 24], at: [0, 12, -14], size: 0.016, fall: 0.02, drift: 3.4, power: 0.8, blur: 0.45 })
  },
}
export default scene
