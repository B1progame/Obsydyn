// A summit observatory on a clear night: open dome slit, turning star sky, a lamp path, a sea of clouds below.
import { CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { boulder, box, fbm, field, mix, rand, ridged, rock, rod, roof, smooth, solid, type Build, type Land, type Part } from '../../app/src/lib/land/kit'
import { fir, flakes, needles, place } from '../../app/src/lib/land/plants'

const T = 6, CX = 11, CZ = -40, R = 6.6
const px = (z: number) => CX * smooth(0, 30, -z) + 2.6 * Math.sin(z * 0.19) * (1 - smooth(22, 32, -z))
// the summit: a flat ridge along the path, falling away in crags on every other side
const h = (x: number, z: number) => {
  const base = mix(3.2, T, smooth(-6, 30, -z))
  const xc = mix(-1, CX, smooth(0, 36, -z)), W = 8 + 5.5 * smooth(20, 34, -z)
  const e = Math.hypot(Math.max(Math.abs(x - xc) - W, 0), Math.max(-54 - z, 0))
  const onPath = smooth(1.1, 3, Math.abs(x - px(z))), terrace = smooth(10.5, 13, Math.hypot(x - CX, z - CZ))
  const rough = (0.55 * fbm(x * 0.17, z * 0.17, 4) + 0.3 * ridged(x * 0.45, z * 0.45, 4) + 0.06 * fbm(x * 1.8, z * 1.8, 2)) * onPath * terrace
  const crag = (ridged(x * 0.085 + 3, z * 0.085, 6) - 0.45) * Math.min(e, 9) * 0.95 + (ridged(x * 0.33, z * 0.33 + 7, 4) - 0.4) * Math.min(e, 3) * 0.6
  return base + rough - Math.pow(e, 1.22) * 0.85 + crag
}
// the telescope's mouth and the way it looks, for the guide laser
const MOUTH = 'vec3(9.11,16.62,-34.98)', AIM = 'normalize(vec3(-.257,.682,.684))'
const LAMPS: [number, number][] = [[-5, 1], [-11, -1], [-17, 1], [-23, -1], [-29, 1]]

/** Every 42 seconds the telescope sends up its sodium laser for a while, to steady its view. */
function guideLaser(l: Land) {
  const g = new PlaneGeometry(2, 1, 1, 40); g.translate(0, 0.5, 0)
  l.add(g, l.mat({
    blend: true, add: true, noAir: true, side: DoubleSide, decl: 'varying vec2 vQ;',
    shape: 'vQ=vec2(uv.x*2.-1.,uv.y);',
    place: `float s=position.y*position.y*48.; vec3 o=${MOUTH}+${AIM}*s, side=normalize(cross(${AIM},o-cameraPosition)); vQ.y=s;
w=o+side*position.x*length(o-cameraPosition)*.0085;`,
    frag: `float ph=mod(uT+30.,42.), on=smoothstep(0.,2.5,ph)*smoothstep(21.,18.,ph); float x=abs(vQ.x);
float core=exp(-x*x*60.), halo=exp(-x*x*5.)*.16*(1.-x); float dust=.75+.5*vn(vec2(vQ.y*1.4-uT*.8,3.))*vn(vec2(vQ.y*.35-uT*.25,9.));
c=vec3(1.,.56,.12)*(core*1.05+halo)*dust*on*exp(-vQ.y*.028)*smoothstep(0.,.5,vQ.y); al=1.;`,
  }), undefined, { order: 11 })
}

/** Smoke from the warden's stove, carried off by the night wind. */
function chimney(l: Land, x: number, y: number, z: number) {
  const at: Matrix4[] = []
  for (let i = 0; i < 34; i++) at.push(new Matrix4().makeTranslation(x, y, z).scale(new Vector3(i / 34 + 0.001, 1, 1)))
  l.many(new PlaneGeometry(2, 2), l.mat({
    blend: true, noAir: true, decl: 'varying vec2 vQ;', shape: 'vQ=uv*2.-1.;',
    place: `float i=length(m[0].xyz), a=fract(uT/11.+i);
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),up2=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
w=m[3].xyz+vec3(a*a*6.+sin(a*9.+uT*.6)*.4*a, a*3.6+sin(i*40.)*.2*a, 0.)+(rt*position.x+up2*position.y)*(.24+a*1.25); vK=i; vH=smoothstep(0.,.05,a)*pow(1.-a,1.6);`,
    frag: `float f=fb(vQ*1.8+vK*40.+vec2(-uT*.2,uT*.1)); al=smoothstep(1.,.1,length(vQ)+(f-.5)*.8)*vH*.5*(.5+f);
c=mix(vec3(.07,.09,.14),vec3(.22,.26,.36),smoothstep(-.6,.8,vQ.y+vQ.x*.4+(f-.5)))+vec3(.12,.05,.01)*smoothstep(.75,1.,vH);`,
  }), at, { order: 10 })
}

const scene: Build = {
  look: {
    sun: [0.5, 0.34, -1], sunCol: '#c3d3ee', sunPow: 2.0, disc: 0.012, glow: '#7388ac', glowPow: 0.5,
    top: '#05080f', mid: '#111a2c', hor: '#3a4a66', sky: '#54688c', ground: '#1a1d26', amb: 0.62,
    haze: [0.0007, 0.004, -8, 0.82],
    exposure: 1.12, dark: '#1c2234', light: '#e8ecf4', tint: 0.14, sat: 0.92, contrast: 1.25, bloom: 0.55, rays: 0.03, vignette: 0.4,
  },
  shot: { from: [0, 8.6, 7], to: [1.2, 11.4, -40], fov: 43, sway: [0.35, 0.1, 0.2] },
  make(l) {
    // the sky turns slowly round its pole: stars and the Milky Way
    l.sky(`vec3 P=normalize(vec3(-.3,.45,-.84)); float an=uT*.004; vec3 dr=d*cos(an)+cross(P,d)*sin(an)+P*dot(P,d)*(1.-cos(an));
vec3 M=normalize(vec3(.79,-.59,-.17)); float off=dot(dr,M)+(fb(dr.xy*4.+dr.z*3.)-.5)*.09; float band=exp(-pow(off*6.,2.));
float cl=fb(dr.xy*11.+dr.z*6.), cl2=fb(dr.yz*29.+dr.x*13.), cl3=fb(dr.zx*67.+dr.y*31.), up0=smoothstep(.0,.2,up);
float dust=smoothstep(.45,.72,fb(dr.xz*14.+dr.y*9.+4.)*.65+cl2*.35)*exp(-pow(off*13.,2.));
c+=1.35*band*up0*(vec3(.038,.043,.058)*smoothstep(.2,.9,cl)+vec3(.05,.04,.036)*smoothstep(.4,.85,cl2)*cl+vec3(.02)*cl3)*(1.-.75*dust);
for(int k=0;k<3;k++){ float sc=k==0?110.:k==1?260.:520.; vec3 g=dr*sc, ce=floor(g); float a=h21(ce.xy+ce.z*37.7), b=h21(ce.zx+ce.y*11.3);
 float th=k==0?.94:k==1?.91-band*.2:.88-band*.5; vec3 jit=vec3(h21(ce.xy+2.),h21(ce.yz+5.),h21(ce.zx+8.))-.5; float pt=smoothstep(.25,.02,length(fract(g)-.5-jit*.4));
 c+=pt*step(th,a)*up0*(1.-.7*dust)*(k==0?1.5*b*b*b+.08:k==1?.4*b*b+.04:.16*b)*mix(vec3(.72,.82,1.),vec3(1.,.86,.68),h21(ce.xz+5.))*(.88+.12*sin(uT*(1.+b*2.)+a*300.)); }
// a falling star now and then, high on the left
float mt=mod(uT+14.,27.), mk=floor((uT+14.)/27.);
if(mt<1.2&&d.z<0.){ vec2 u=d.xy/-d.z, a0=vec2(-.5+.34*h21(vec2(mk,3.)),.34+.07*h21(vec2(mk,7.))), dir=normalize(vec2(1.,-.4-.3*h21(vec2(mk,11.))));
  vec2 q=u-(a0+dir*mt*.2); float back=clamp(-dot(q,dir),0.,.1), al_=1.-back/.1, off=length(q+dir*back);
  c+=vec3(.75,.86,1.)*smoothstep(0.,.18,mt)*smoothstep(1.2,.5,mt)*(smoothstep(.0022,.0002,off)*al_*al_*1.3+exp(-off*520.)*.18*al_+exp(-length(q)*320.)*.4); }`)

    // lamp light, shared by everything near the path
    const lamps = LAMPS.map(([z, s]) => new Vector3(px(z) + s * 1.75, h(px(z) + s * 1.75, z) + 1.05, z))
    lamps.push(new Vector3(CX, T + 2.75, CZ + 7.3))
    const uni = { uL: { value: lamps } }
    const LAMP = `uniform vec3 uL[${lamps.length}]; vec3 lampL(vec3 w,vec3 nn){ vec3 s=vec3(0.); for(int i=0;i<${lamps.length};i++){ vec3 v=uL[i]-w; float q=dot(v,v); s+=vec3(1.,.58,.26)*(.2+.8*max(dot(nn,v*inversesqrt(q)),0.))*(i==${lamps.length - 1}?4.:2.)/(1.+q*.9); } return s; }`

    // summit ground: rock, old snow in the hollows, the trodden path
    const ground = l.mat({
      uniforms: uni,
      decl: LAMP + ` float path(vec2 p){ float z=p.y; float x=${CX}.*smoothstep(0.,30.,-z)+2.6*sin(z*.19)*(1.-smoothstep(22.,32.,-z)); return smoothstep(1.35,.7,abs(p.x-x)+(fb(p*2.)-.5)*.8)*step(-33.,z); }`,
      frag: `vec2 q=vec2(vW.x+vW.z*.2,vW.y*1.3+vW.z*.6); float a=fb(q*.25), b=fb(q*1.4+a*3.), g=fb(q*6.+b*2.); vec3 fl=n; n=bend(n,q*1.1,1.6); n=bend(n,q*4.5,.9);
c=mix(vec3(.028,.029,.035),vec3(.13,.122,.115),smoothstep(.3,.75,a*.5+b*.5))*(.65+.7*g);
float sn=smoothstep(.76,.95,fl.y+(fb(vW.xz*.55)-.5)*.55+(g-.5)*.3)*smoothstep(.38,.64,fb(vW.xz*.19+3.)+(b-.5)*.45);
c=mix(c,vec3(.44,.48,.57)*(.75+.4*b),sn); n=normalize(mix(n,bend(fl,vW.xz*.9,.6),sn));
float pa=path(vW.xz); float grit=vn(vW.xz*14.); float cob=smoothstep(.3,.75,vn(vW.xz*3.2+vn(vW.xz*1.3)*2.));
c=mix(c,vec3(.085,.07,.058)*(.6+.6*cob+.35*grit)*(.8+.4*a),pa); n=normalize(mix(n,bend(fl,vW.xz*3.,.8),pa*.85));
vec3 al_=c; c=lit(c,n,vW,0.,.25); c+=al_*lampL(vW,n);`,
    })
    l.add(field(-75, 75, -100, 14, l.q ? 300 : 190, l.q ? 250 : 160, h, 1.25), ground, undefined, { cast: true })

    const stone = rock(l, { rock: '#5a5a60', dark: '#24242a', snow: '#a3afc6', snowAt: -20, scale: 1.8, bump: 2.6, rim: 0.5 })
    const r = rand(8), rocks = []
    for (let i = 0; i < l.n(700); i++) {
      const x = (r() - 0.5) * 60, z = 6 - r() * 60, s = 0.04 + r() ** 5 * 0.6
      if (Math.abs(x - px(z)) < 1.5 + s || Math.hypot(x - CX, z - CZ) < 11.5) continue
      rocks.push(place([x, h(x, z) - s * 0.2, z], r() * 6.3, [s * (0.8 + r() * 0.6), s * (0.6 + r() * 0.7), s]))
    }
    // broken crags along both edges of the summit
    for (let i = 0; i < l.n(150); i++) {
      const z = 2 - r() * 40, xc = mix(-1, CX, smooth(0, 36, -z)), W = 8 + 5.5 * smooth(20, 34, -z), x = xc + (i % 2 ? 1 : -1) * (W - 0.6 + r() * 3.5), s = 0.25 + r() ** 2 * 0.9
      if (Math.hypot(x - CX, z - CZ) > 12) rocks.push(place([x, h(x, z) - s * 0.3, z], r() * 6.3, [s, s * (0.7 + r()), s * 0.8]))
    }
    for (const [x, z, s] of [[-9.5, -7, 2.1], [-7.2, -4.4, 0.9], [8.6, -6, 1.3], [9.8, -10, 0.7], [-10, -15, 1.4]]) rocks.push(place([x, h(x, z) + s * 0.1, z], x, s))
    l.many(boulder(11, 0.6, 24), stone, rocks, { cast: true })

    // a few crooked snow pines on the slopes
    const pines = []
    for (const [x, z, s] of [[-13.5, -14, 6.5], [-11, -19, 4.2], [-15.5, -22, 5.2], [-9.5, -26, 3], [-18, -12, 4.5], [27, -30, 5.5], [30, -37, 4], [25, -22, 3.2], [-6, -44, 3.6], [-9, -40, 2.6], [-12.4, -16, 3], [-16, -18, 3.8]]) pines.push(place([x, h(x, z) - 0.25, z], x * 3, [s * 1.15, s, s * 1.15]))
    l.many(fir(2, 16, 11), needles(l, '#1a2a2c', '#070c10', { snow: '#8c9ab4', rim: 0.8 }), pines, { cast: true })

    // ---------------------------------------------------------------- the observatory
    const building = l.mat({
      colors: true, side: DoubleSide, uniforms: uni, decl: LAMP,
      frag: `float a=fb(vec2(vW.x+vW.z,vW.y*.7)*3.); c=vC*(.65+.55*a);
float row=floor(vW.y*2.6); float u=(vW.x+vW.z*.7)*1.5+mod(row,2.)*.5+vn(vec2(row,vW.x))*.15; float stone=step(abs(n.y),.5)*step(vC.r,.2)*step(vC.r,vC.b*.99);
float joint=max(smoothstep(.09,.0,fract(vW.y*2.6)),smoothstep(.07,.0,fract(u)));
c*=mix(1.,(1.-.4*joint)*(.72+.56*h21(vec2(floor(u),row))),stone);
c*=1.-.3*smoothstep(.55,.85,vn(vec2((vW.x+vW.z)*5.,vW.y*.6)))*step(abs(n.y),.6); vec3 al_=c; c=lit(c,n,vW,0.,.8); c+=al_*lampL(vW,n);`,
    })
    const P: Part[] = [], G: Part[] = []
    const wall = '#74747c', trim = '#8a8a90', dark = '#27282e', wood = '#3a2c25', metal = '#a2a8b2'
    // footing and round wall
    P.push({ g: rod(R + 0.55, R + 1.1, 3, 40), c: wall, at: [CX, T - 1.4, CZ] }, { g: rod(R, R + 0.12, 4.4, 40), c: wall, at: [CX, T + 2.2, CZ] })
    P.push({ g: new TorusGeometry(R + 0.12, 0.26, 8, 72), c: trim, at: [CX, T + 4.4, CZ], turn: [Math.PI / 2, 0, 0] }, { g: new TorusGeometry(R + 0.55, 0.14, 6, 72), c: trim, at: [CX, T + 0.12, CZ], turn: [Math.PI / 2, 0, 0] })
    // porch and door, person-high, facing the path
    P.push({ g: box(3, 3, 1.3), c: wall, at: [CX, T + 1.5, CZ + R + 0.2] }, { g: box(3.5, 0.22, 1.8), c: trim, at: [CX, T + 3.1, CZ + R + 0.35] }, { g: box(1.5, 2.35, 0.1), c: dark, at: [CX, T + 1.18, CZ + R + 0.88] }, { g: box(2.6, 0.16, 1), c: trim, at: [CX, T + 0.06, CZ + R + 1.3] })
    G.push({ g: box(1.1, 2.1, 0.05), c: '#b4773f', at: [CX, T + 1.1, CZ + R + 0.94] }, { g: box(0.34, 0.2, 0.2), c: '#ffe0b0', at: [CX, T + 2.75, CZ + R + 0.98] })
    P.push({ g: box(0.08, 2.1, 0.04), c: wood, at: [CX, T + 1.1, CZ + R + 0.98] }, { g: box(1.1, 0.08, 0.04), c: wood, at: [CX, T + 1.45, CZ + R + 0.98] })
    // windows round the wall, set in their frames
    for (const a of [-1.15, -0.75, -0.4, 0.45, 0.8, 1.15]) {
      const x = CX + Math.sin(a) * (R + 0.04), z = CZ + Math.cos(a) * (R + 0.04)
      P.push({ g: box(0.95, 1.4, 0.16), c: trim, at: [x, T + 2.1, z], turn: [0, a, 0] })
      G.push({ g: box(0.66, 1.1, 0.04), c: a === -0.4 || a === 0.45 ? '#b07438' : '#141a28', at: [x + Math.sin(a) * 0.09, T + 2.1, z + Math.cos(a) * 0.09], turn: [0, a, 0] })
      P.push({ g: box(0.06, 1.1, 0.04), c: wood, at: [x + Math.sin(a) * 0.12, T + 2.1, z + Math.cos(a) * 0.12], turn: [0, a, 0] }, { g: box(0.66, 0.05, 0.04), c: wood, at: [x + Math.sin(a) * 0.12, T + 2.2, z + Math.cos(a) * 0.12], turn: [0, a, 0] })
    }
    // the dome: shell with an open slit that runs over the top
    const SLIT = 0.34
    const shell = l.mat({
      side: DoubleSide, uniforms: uni, decl: LAMP,
      frag: `vec3 o=vW-vec3(${CX}.,${(T + 4.5).toFixed(1)},${CZ}.); float ca=${Math.cos(SLIT).toFixed(4)}, sa=${Math.sin(SLIT).toFixed(4)}; float sx=o.x*ca+o.z*sa, sz=o.z*ca-o.x*sa;
if(abs(sx)<1.35&&sz>-1.6) discard;
if(!gl_FrontFacing){ c=vec3(.01,.008,.01)+vec3(.3,.11,.05)*.22*smoothstep(4.5,.5,o.y)*(.6+.4*fb(vec2(atan(o.z,o.x)*7.,o.y))); }
else{ float az=atan(o.z,o.x); float seam=smoothstep(.02,.0,abs(fract(az*5.0)-.5)*.2); float ring=smoothstep(.03,.0,abs(fract(o.y*.55)-.5)*.3);
 float panel=h21(vec2(floor(az*5.+.5),floor(o.y*.55+.5)));
 c=vec3(.34,.355,.38)*(.82+.14*panel+.22*fb(vec2(az*4.,o.y*.6)))*(1.-.35*max(seam,ring));
 c*=1.-.3*smoothstep(.45,.85,vn(vec2(az*38.,o.y*.35))*.6+fb(vec2(az*14.,o.y*1.4))*.4); vec3 al_=c; c=lit(c,n,vW,0.,1.2);
 vec3 V=normalize(cameraPosition-vW); c+=uSunC*pow(max(dot(reflect(-V,n),uSun),0.),10.)*.2+al_*lampL(vW,n); }`,
    })
    l.add(new SphereGeometry(R, 72, 28, 0, Math.PI * 2, 0, Math.PI / 2), shell, [CX, T + 4.5, CZ], { cast: true })
    // rails along both edges of the slit
    for (const s of [-1.42, 1.42]) {
      const g = new TorusGeometry(Math.sqrt(R * R - s * s) + 0.06, 0.11, 6, 48, Math.PI * 0.5 + 0.26)
      g.rotateY(-Math.PI / 2); g.translate(s, 0, 0); g.rotateY(-SLIT); g.translate(CX, T + 4.5, CZ)
      P.push({ g, c: metal })
    }
    // the telescope looking out of the slit, on its pier
    const tel = (parts: Part[]) => { const g = solid(parts); g.rotateX(0.82); g.rotateY(-SLIT); g.translate(CX, T + 5.6, CZ); return g }
    l.add(tel([
      { g: new CylinderGeometry(0.95, 0.95, 7.4, 24, 1, true), c: '#aab0ba', at: [0, 3.4, 0] }, { g: new CylinderGeometry(1.08, 1.08, 0.9, 24, 1, true), c: dark, at: [0, 6.9, 0] },
      { g: new TorusGeometry(1.08, 0.08, 6, 32), c: metal, at: [0, 7.35, 0], turn: [Math.PI / 2, 0, 0] }, { g: new TorusGeometry(0.98, 0.12, 6, 32), c: '#7a684c', at: [0, 3.2, 0], turn: [Math.PI / 2, 0, 0] },
      { g: rod(0.18, 0.18, 2.4, 10), c: dark, at: [1.15, 6, 0] },
    ]), building, undefined, { cast: true })
    P.push({ g: rod(0.8, 1.2, 5.6, 14), c: dark, at: [CX, T + 2.8, CZ] })

    // the warden's house beside the dome
    const hx = CX + 10, hz = CZ + 0.5
    P.push({ g: box(6.4, 3.4, 5), c: wall, at: [hx, T + 1.2, hz] }, { g: box(0.6, 1.4, 0.6), c: wall, at: [hx + 1.8, T + 4.3, hz] })
    const rf = roof(7.3, 1.9, 0.05, 5.9); l.add(rf, l.mat({ side: DoubleSide, uniforms: uni, decl: LAMP, frag: 'float a=fb(vW.xz*1.7), s=fb(vW.xz*.7+vW.y*2.); c=mix(vec3(.07,.065,.07),vec3(.45,.5,.6)*(.82+.3*a),smoothstep(.3,.55,s+(vU.y-.3)*.25)); c=lit(c,n,vW,0.,.7);' }), [hx, T + 2.85, hz], { cast: true })
    for (const x of [-1.9, 0, 1.9]) {
      P.push({ g: box(1.05, 1.25, 0.14), c: trim, at: [hx + x, T + 1.55, hz + 2.52] })
      G.push({ g: box(0.78, 0.98, 0.05), c: x === 0 ? '#141a28' : '#b67c3e', at: [hx + x, T + 1.55, hz + 2.59] })
      P.push({ g: box(0.06, 0.98, 0.04), c: wood, at: [hx + x, T + 1.55, hz + 2.62] }, { g: box(0.78, 0.05, 0.04), c: wood, at: [hx + x, T + 1.55, hz + 2.62] })
    }
    // weather mast with guy wires and a red lamp
    const mx = CX - 10.4, mz = CZ - 3
    for (let i = 0; i < 6; i++) P.push({ g: rod(0.07, 0.09, 1.8, 6), c: metal, at: [mx, T + 0.9 + i * 1.8, mz] }, { g: box(0.7 - i * 0.07, 0.05, 0.05), c: metal, at: [mx, T + 1.8 + i * 1.8, mz] })
    for (const s of [-1, 1]) P.push({ g: rod(0.016, 0.016, 10.2, 4), c: metal, at: [mx + s * 1.95, T + 4.6, mz], turn: [0, 0, s * 0.4] })
    G.push({ g: new SphereGeometry(0.13, 10, 8), c: '#d8402e', at: [mx, T + 10.9, mz] })
    // terrace railing, open where the path arrives
    let last: [number, number] | undefined
    for (let i = -11; i <= 11; i++) {
      const a = i * 0.15, x = CX + Math.sin(a) * 10.4, z = CZ + Math.cos(a) * 10.4
      if (Math.abs(x - CX) < 1.7) { last = undefined; continue }
      P.push({ g: rod(0.05, 0.06, 1.1, 6), c: dark, at: [x, h(x, z) + 0.5, z] })
      if (last) { const dx = x - last[0], dz = z - last[1]; P.push({ g: box(Math.hypot(dx, dz), 0.07, 0.07), c: metal, at: [(x + last[0]) / 2, T + 1.02, (z + last[1]) / 2], turn: [0, Math.atan2(-dz, dx), 0] }) }
      last = [x, z]
    }
    // the small lamps along the path: post, arm, lantern hanging from it
    LAMPS.forEach(([z, s], i) => {
      const x = lamps[i].x, y = h(x, z), out = x + s * 0.3
      P.push({ g: rod(0.05, 0.07, 1.6, 6), c: dark, at: [out, y + 0.7, z] }, { g: box(0.42, 0.06, 0.06), c: dark, at: [x + s * 0.13, y + 1.45, z] }, { g: rod(0.02, 0.17, 0.13, 6), c: dark, at: [x, y + 1.32, z] }, { g: box(0.2, 0.04, 0.2), c: dark, at: [x, y + 0.93, z] })
      G.push({ g: box(0.17, 0.3, 0.17), c: '#f0b060', at: [x, y + 1.1, z] })
    })
    l.add(solid(P), building, undefined, { cast: true })
    l.add(solid(G), l.mat({ colors: true, side: DoubleSide, frag: 'c=vC*2.4; c*=(.85+.15*sin(uT*1.7+vW.x*3.))*(.7+.6*vn(vW.xy*3.+vW.z)); if(vW.y>16.) c=vC*(.3+3.4*smoothstep(.25,.0,abs(mod(uT,2.4)-.25)));' }))

    // ---------------------------------------------------------------- far ranges standing out of the clouds
    const snowy = rock(l, { rock: '#343a4a', dark: '#161a26', snow: '#8b99b4', snowAt: -6, scale: 0.035, bump: 1.6, rim: 0.3 })
    const range = (z: number, deep: number, wide: number, high: number, seed: number, dip: number) => l.add(field(-wide, wide, z - deep, z + deep, l.q ? 380 : 220, l.q ? 96 : 56, (x, y) => {
      const v = (y - z - fbm(x / (high * 3) + seed, seed, 3) * deep * 0.6) / deep, k = smooth(0, 1, 1 - Math.abs(v))
      const e = ridged(x / (high * 1.35) + seed, y / (high * 1.35), 7), m = 0.55 + 0.75 * fbm(x / (high * 2.6) + seed * 3, 2.2, 3)
      return -34 + high * k * Math.max(0.1, m - dip * Math.exp(-(((x + wide * 0.14) / (wide * 0.2)) ** 2))) * (0.35 + 1.05 * e + 0.08 * ridged(x / (high * 0.2), y / (high * 0.2), 3))
    }), snowy)
    range(-330, 90, 420, 46, 2.7, 0.55)
    range(-640, 160, 800, 100, 7.1, 0.45)
    range(-1300, 260, 1700, 205, 4.4, 0.2)

    // the sea of clouds: a low soft floor, and over it many torn banks of vapour, moonlit on their tops
    const cloud = l.mat({
      frag: `vec2 p=vW.xz*.011+vec2(uT*.006,uT*.002); vec2 wq=vec2(fb(p*1.7),fb(p*1.7+8.)); float f=fb(p+wq*2.4), f2=fb(p*vec2(3.5,6.)+wq*4.-vec2(uT*.008,0.)), f3=fb(p*vec2(13.,21.)+f2*5.);
float top=smoothstep(.28,.82,f*.55+f2*.33+f3*.12); vec3 V=normalize(cameraPosition-vW);
c=mix(vec3(.016,.025,.05),vec3(.105,.132,.2),top); c*=.85+.3*smoothstep(-19.,-8.,vW.y);
c+=uSunC*.12*pow(max(dot(-V,uSun),0.),7.)*(.2+top*f3*1.8);`,
    })
    l.add(field(-1700, 1700, -1900, 20, l.q ? 300 : 180, l.q ? 220 : 130, (x, z) => -18 + 4 * Math.pow(Math.max(0, fbm(x * 0.022, z * 0.022, 5) + 0.45), 1.6) + 1.6 * fbm(x * 0.07, z * 0.07, 4), 1.9), cloud)
    // vapour: cards of broken cloud, ragged at every edge
    const rc = rand(21), puffs = []
    for (let i = 0; i < l.n(110); i++) {
      const d = 40 + 520 * rc() ** 1.4, x = (rc() - 0.5) * d * 2.1, z = -d, wide = 24 + d * 0.22 + rc() * 30
      if (Math.abs(x - 6) < 34 + wide * 0.5 && d < 100) continue
      puffs.push(new Matrix4().compose(new Vector3(x, -13.5 + rc() * 3.5 + d * 0.004, z), new Quaternion(), new Vector3(wide, 5 + rc() * 7 + d * 0.012, 1)))
    }
    l.many(new PlaneGeometry(1, 1), l.mat({
      side: DoubleSide, blend: true,
      frag: `vec2 q=vU; vec2 p=vec2(q.x*5.+vK*31.+uT*.02,q.y*2.6+vK*17.); float w=fb(p*1.3); float f=fb(p+w*1.6)*.7+fb(p*3.7+w*3.)*.3;
float e=(1.-pow(abs(q.x*2.-1.),2.))*smoothstep(0.,.3,q.y)*smoothstep(1.,.25,q.y);
al=smoothstep(.42,.78,f*.75+e*.38)*smoothstep(0.,.5,e)*.82; float top=smoothstep(.25,.85,q.y+(f-.5)*1.3);
c=mix(vec3(.022,.033,.064),vec3(.14,.17,.25),top); vec3 V=normalize(cameraPosition-vW); c+=uSunC*.1*pow(max(dot(-V,uSun),0.),5.)*top;`,
    }), puffs.sort((a, b) => a.elements[14] - b.elements[14]), { order: 4 })

    guideLaser(l); chimney(l, hx + 1.8, T + 5.05, hz)

    l.shadow([6, 4, -30], 38)
    flakes(l, 90, { kind: 'mote', a: '#aebcd8', box: [34, 10, 30], at: [0, 9, -16], size: 0.016, fall: 0.06, drift: 0.7, power: 0.6 })
  },
}
export default scene
