// A ringed gas giant seen from inside its outer debris: slowly tumbling rocks and a small mining station on one of them.
import { BufferGeometry, ConeGeometry, DoubleSide, SphereGeometry, TorusGeometry, Vector3 } from 'three'
import { box, fbm, paint, rand, ridged, rod, smooth, solid, type Build, type Land, type Part } from '../../app/src/lib/land/kit'
import { flakes, place } from '../../app/src/lib/land/plants'

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const g3 = (v: Vector3) => `vec3(${v.x.toFixed(5)},${v.y.toFixed(5)},${v.z.toFixed(5)})`
/** a direction by how far right and up it is, in degrees */
const dirAt = (az: number, el: number) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return V(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)) }
const SUN = V(0.86, 0.34, 0.36).normalize()
const PC = dirAt(14, 4.5).multiplyScalar(1000), PR = 245
// the ring lies in a tilted plane that passes well below the camera
const RN = V(1, -0.2, 0.06).cross(PC.clone().sub(V(0, -105, 0))).normalize()
const O = dirAt(15.5, -10.5).multiplyScalar(66) // the mined rock

/** An irregular rock: lumps, ledges and craters. */
function stone(seed: number, n: number, flatTop = 9): BufferGeometry {
  const g = new SphereGeometry(1, n, Math.round(n * 0.7)), p = g.attributes.position, r = rand(seed)
  const holes = Array.from({ length: 11 }, () => ({ at: V(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), size: 0.16 + r() ** 2 * 0.45 }))
  const v = V(0, 0, 0)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const x = v.x, y = v.y, z = v.z
    let k = 1 + 0.5 * fbm(x * 1.3 + z * 0.7 + seed * 5, y * 1.3 - z * 0.9 + seed, 3) + 0.22 * (ridged(x * 2.1 - y + seed, z * 2.1 + y * 0.6, 3) - 0.45) + 0.09 * fbm(x * 5 + y * 3, z * 5 - y * 2 + seed, 3)
    for (const h of holes) { const d = v.distanceTo(h.at) / h.size; if (d < 1.35) k += h.size * (d < 1 ? -0.26 * (1 - d * d) : 0) + h.size * 0.07 * Math.exp(-(((d - 1) / 0.16) ** 2)) }
    let yy = y * k
    if (yy > flatTop) yy = flatTop + (yy - flatTop) * 0.08
    p.setXYZ(i, x * k, yy, z * k)
  }
  g.computeVertexNormals(); return g
}

const scene: Build = {
  look: {
    sun: [SUN.x, SUN.y, SUN.z], sunCol: '#fff0da', sunPow: 3.3, disc: 0, glow: '#6e5a48', glowPow: 0.5,
    top: '#020308', mid: '#04060d', hor: '#070912', sky: '#4a566e', ground: '#4a3428', amb: 0.34,
    haze: [0.00075, 0, 0, 0.55],
    exposure: 1.1, dark: '#141826', light: '#fff0dc', tint: 0.16, sat: 0.95, contrast: 1.3, bloom: 0.5, rays: 0, vignette: 0.38,
  },
  shot: { from: [0, 0, 0], to: [2.4, -1.6, -40], fov: 45, sway: [0.5, 0.25, 0.3] },
  make(l) {
    // ---------------------------------------------------------------- deep space, the giant and its rings
    l.sky(`vec3 S=uSun, C=${g3(PC)}, N=${g3(RN)}; float R=${PR}.;
vec3 M=normalize(vec3(.5,-.83,.24)); float off=dot(d,M)+(fb(d.xy*4.+d.z*3.)-.5)*.14; float band=exp(-pow(off*5.,2.));
float n1=fb(d.xy*7.+d.z*4.), n2=fb(d.yz*17.+d.x*9.+n1*2.);
c+=band*(vec3(.022,.024,.036)*smoothstep(.25,.85,n1)+vec3(.026,.016,.012)*smoothstep(.45,.85,n2)*n1)*(1.-.8*smoothstep(.5,.72,fb(d.xz*15.+d.y*11.)));
c+=vec3(.002,.008,.012)*smoothstep(.45,.9,fb(d.zy*3.+2.))+vec3(.009,.003,.01)*smoothstep(.5,.9,fb(d.xz*2.6+7.));
for(int k=0;k<3;k++){ float sc=k==0?120.:k==1?300.:600.; vec3 g=d*sc, ce=floor(g); float a=h21(ce.xy+ce.z*37.7), b=h21(ce.zx+ce.y*11.3);
 vec3 jit=vec3(h21(ce.xy+2.),h21(ce.yz+5.),h21(ce.zx+8.))-.5; float pt=smoothstep(.28,.03,length(fract(g)-.5-jit*.4)); float th=k==0?.955:k==1?.93-band*.12:.9-band*.3;
 c+=pt*step(th,a)*(k==0?1.3*b*b*b+.06:k==1?.34*b*b+.03:.13*b)*mix(vec3(.7,.8,1.),vec3(1.,.84,.66),h21(ce.xz+5.)); }
float bb=dot(d,C), disc=bb*bb-(dot(C,C)-R*R); float tp=1e9;
if(disc>0.){ float sq=sqrt(disc); tp=bb-sq; vec3 h=(d*tp-C)/R;
 vec3 X=normalize(cross(N,vec3(0.,0.,1.))), Z=cross(X,N); float lat=dot(h,N); float lon=atan(dot(h,Z),dot(h,X))+uT*.0025;
 vec2 q=vec2(lon*2.2,lat*9.); float w1=fb(q*1.3+fb(q*2.7)*1.6), w2=fb(q*4.+w1*3.), w3=fb(q*vec2(9.,14.)+w2*4.);
 float la=lat+(w1-.47)*.09+(w2-.47)*.035+(w3-.47)*.012;
 float s1=vn(vec2(la*13.,1.)), s2=vn(vec2(la*31.,7.)), s3=vn(vec2(la*75.,3.));
 vec3 al=mix(vec3(.19,.085,.045),vec3(.66,.52,.34),smoothstep(.22,.76,s1*.62+s2*.38));
 al=mix(al,vec3(.33,.2,.12),smoothstep(.55,.85,s2)*.6); al*=.82+.36*s3; al*=.86+.28*w2+.14*(w3-.5);
 al=mix(al,vec3(.075,.12,.19),smoothstep(.45,.88,abs(lat)+(w1-.5)*.14));
 vec2 sp=vec2((mod(lon+1.9,6.2832)-3.1416)*.9,(lat+.3)*3.4); float sd=length(sp*vec2(1.,1.55))+(w2-.5)*.22;
 al=mix(al,vec3(.42,.16,.08)*(.75+.6*fb(vec2(atan(sp.y,sp.x)*2.+length(sp)*14.,length(sp)*9.))),smoothstep(.34,.2,sd));
 al=mix(al,vec3(.7,.6,.46),smoothstep(.07,.0,abs(sd-.38))*.7);
 float mu=max(dot(h,-d),0.), nl=dot(h,S); float day=pow(smoothstep(-.24,.95,nl+(w2-.5)*.06),1.15);
 float shr=1.; float den=dot(S,N); float ts=-dot(h*R,N)/den; if(ts>0.){ float rr=length(h*R+S*ts)/R; shr=1.-.78*smoothstep(1.34,1.42,rr)*smoothstep(2.32,2.2,rr)*(.35+.65*smoothstep(.3,.7,vn(vec2(rr*22.,2.))))*smoothstep(.02,.05,abs(rr-1.95)); }
 vec3 pc=al*day*(.28+.72*pow(mu,.55))*2.05*shr;
 pc+=vec3(.16,.3,.55)*pow(1.-mu,3.2)*smoothstep(-.2,.5,nl)*1.25+al*.012*(1.-day);
 float edge=smoothstep(0.,R*R*1.6,disc)*.0+smoothstep(0.,2200.,disc);
 c=mix(c+vec3(.05,.1,.2)*day,pc,edge); }
else{ float miss=sqrt(max(dot(C,C)-bb*bb,0.))/R-1.; vec3 h=normalize(d*bb-C); c+=vec3(.12,.24,.46)*exp(-max(miss,0.)*42.)*smoothstep(-.2,.6,dot(h,S))*step(0.,bb); }
float dn=dot(d,N); float tr=dot(C,N)/(abs(dn)<1e-5?1e-5:dn);
if(tr>0.&&tr<tp){ vec3 q=d*tr-C; float r=length(q)/R;
 float main_=smoothstep(1.33,1.42,r)*smoothstep(2.34,2.24,r)*smoothstep(.015,.045,abs(r-1.97))*(.25+.75*smoothstep(.22,.75,vn(vec2(r*26.,4.))*.65+vn(vec2(r*95.,9.))*.35));
 main_*=mix(.45,1.,smoothstep(1.55,1.75,r));
 float outer=smoothstep(2.5,3.1,r)*smoothstep(4.9,3.8,r)*smoothstep(.4,.8,vn(vec2(r*8.,11.))*.7+vn(vec2(r*41.,1.))*.3)*.2;
 float al=clamp(main_*.92+outer,0.,1.)*(.86+.28*fb(q.xz*.06));
 float b2=dot(q,S); float shad=(b2<0.)?smoothstep(.96,1.04,length(q-S*b2)/R):1.;
 vec3 rc=mix(vec3(.23,.17,.13),vec3(.6,.52,.41),vn(vec2(r*11.,13.)))*(.14+1.35*shad);
 c=mix(c,rc,al); }`)

    // ---------------------------------------------------------------- rock: dusty, pitted, lit hard from one side
    const planet = PC.clone().normalize()
    const rockMat = (spin: number) => l.mat({
      decl: `varying vec3 vO,vT;
float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec2 a=i.xy+i.z*vec2(37.,17.); float x=mix(mix(h21(a),h21(a+vec2(1,0)),f.x),mix(h21(a+vec2(0,1)),h21(a+vec2(1,1)),f.x),f.y); a+=vec2(37.,17.); return mix(x,mix(mix(h21(a),h21(a+vec2(1,0)),f.x),mix(h21(a+vec2(0,1)),h21(a+vec2(1,1)),f.x),f.y),f.z); }`,
      // the station's rock stays still (its own turn would otherwise depend on where it stands)
      shape: spin === 0 ? 'vO=p*1.6+3.; vT=vec3(0.);' : `vO=p*(1.+sd)+sd*7.; vT=vec3(0.);
{ vec3 ax=normalize(vec3(h21(vec2(sd,1.))-.5,h21(vec2(sd,2.))-.5,h21(vec2(sd,3.))-.5)); float an=sd*40.+uT*${spin.toFixed(3)}*(.3+h21(vec2(sd,4.))); float cs=cos(an), sn=sin(an);
 p=p*cs+cross(ax,p)*sn+ax*dot(ax,p)*(1.-cs); n=n*cs+cross(ax,n)*sn+ax*dot(ax,n)*(1.-cs); }`,
      frag: `vec3 o=vO*2.; float a=n3(o*1.3)*.6+n3(o*3.1)*.4, b=n3(o*4.+a*3.)*.65+n3(o*9.)*.35, g=n3(o*19.)*.6+n3(o*43.)*.4;
float dist=length(vW-cameraPosition); float near=1./(1.+dist*.02);
vec3 bp=o*7.; float b0=n3(bp)*.7+n3(bp*3.3)*.3; vec3 gr=vec3(n3(bp+vec3(.3,0.,0.))*.7+n3((bp+vec3(.3,0.,0.))*3.3)*.3, n3(bp+vec3(0.,.3,0.))*.7+n3((bp+vec3(0.,.3,0.))*3.3)*.3, n3(bp+vec3(0.,0.,.3))*.7+n3((bp+vec3(0.,0.,.3))*3.3)*.3)-b0;
n=normalize(n-gr*1.5*near);
c=mix(vec3(.038,.033,.031),vec3(.165,.14,.12),smoothstep(.25,.75,a*.55+b*.45))*(.6+.8*g);
c=mix(c,vec3(.24,.22,.2),smoothstep(.72,.9,n3(o*11.))*.55);
float sl=max(dot(n,uSun),0.); float shp=shade(vW);
vec3 al_=c; c=al_*(uSunC*sl*sl*.45+uSunC*sl*.55)*shp+al_*mix(uGnd,uAmb,n.y*.5+.5)*.55+al_*vec3(.5,.32,.18)*max(dot(n,${g3(planet)}),0.)*.5;
vec3 Vv=normalize(cameraPosition-vW); c+=uSunC*pow(1.-max(dot(n,Vv),0.),3.)*max(dot(n,uSun),0.)*.05;`,
    })
    const tumbling = rockMat(0.11), held = rockMat(0)

    // the river of debris: from the lower left foreground out towards the rings
    const r = rand(31)
    const path = (s: number) => ({ az: -30 + 46 * smooth(0, 1, s) + Math.sin(s * 5) * 5, el: -19 + 15 * Math.pow(s, 0.6), d: 14 + 620 * Math.pow(s, 2) })
    const swarm = (count: number, size: (r: number) => number, from: number, to: number, spread: number) => {
      const at = []
      for (let i = 0; i < count; i++) {
        const s = from + (to - from) * r(), c = path(s), az = c.az + (r() + r() + r() - 1.5) * spread * 1.6, el = c.el + (r() + r() + r() - 1.5) * spread * 0.55, d = c.d * (0.8 + r() * 0.45)
        const q = dirAt(az, el).multiplyScalar(d), k = size(r()) * (0.35 + d * 0.012)
        if (q.distanceTo(O) < 24 || q.distanceTo(O.clone().multiplyScalar(0.55)) < 9) continue
        at.push(place([q.x, q.y, q.z], r() * 6.3, [k, k * (0.55 + r() * 0.45), k * (0.7 + r() * 0.5)]))
      }
      return at
    }
    l.many(stone(3, 44), tumbling, swarm(l.n(60), q => 0.16 + q ** 4 * 1.7, 0.05, 0.6, 10))
    l.many(stone(8, 40), tumbling, swarm(l.n(60), q => 0.14 + q ** 4 * 1.4, 0.1, 0.75, 13))
    l.many(stone(12, 16), tumbling, swarm(l.n(600), q => 0.08 + q ** 5 * 1.1, 0.06, 1, 11))
    l.many(stone(5, 7), tumbling, swarm(l.n(3600), q => 0.035 + q ** 6 * 0.6, 0.08, 1, 9))
    // a few loose ones elsewhere, and two big ones near the edge of the picture
    const loose = [[-37, -18, 24, 2.6], [-27, -23, 17, 1.2], [34, -17, 30, 3.1], [30, -6, 120, 4.5], [-18, -2, 190, 5], [37, 12, 170, 3], [-6, -15, 46, 1.5], [3, -18, 34, 0.8]].map(([az, el, d, k], i) => { const q = dirAt(az, el).multiplyScalar(d); return place([q.x, q.y, q.z], i * 2.1, [k, k * 0.75, k * 0.9]) })
    l.many(stone(21, 64), tumbling, loose)

    // ---------------------------------------------------------------- the mining station, on a rock cut flat on top
    const base = stone(44, l.q ? 120 : 80, 0.42)
    base.scale(13, 11, 11); base.rotateY(0.5)
    l.add(base, held, [O.x, O.y - 5.7, O.z], { cast: true })
    const deck = O.y + 0.05
    const P: Part[] = [], G: Part[] = []
    const hull = '#b4b0a6', worn = '#8a847a', dark = '#3a3a40', orange = '#a4582c', metal = '#9a9ca2'
    const X = O.x, Z = O.z
    // levelled deck plates on stub legs
    P.push({ g: rod(8.6, 8.9, 0.35, 10), c: dark, at: [X, deck - 0.1, Z] })
    for (let i = 0; i < 10; i++) { const a = i / 10 * 6.283; P.push({ g: rod(0.3, 0.4, 4.6, 8), c: dark, at: [X + Math.cos(a) * 6.4, deck - 2.3, Z + Math.sin(a) * 6.4] }) }
    // two pressure modules lying side by side, joined by a short tube
    for (const [mx, mz, len] of [[-2.6, -1.6, 7], [1.6, -3.8, 5.5]]) {
      P.push({ g: rod(1.5, 1.5, len, 24), c: hull, at: [X + mx, deck + 1.75, Z + mz], turn: [0, 0, Math.PI / 2] })
      for (const s of [-1, 1]) P.push({ g: new SphereGeometry(1.5, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), c: worn, at: [X + mx + s * len / 2, deck + 1.75, Z + mz], turn: [0, 0, -s * Math.PI / 2], size: [1, 0.55, 1] })
      for (let i = -2; i <= 2; i++) P.push({ g: new TorusGeometry(1.53, 0.07, 5, 28), c: dark, at: [X + mx + i * len * 0.22, deck + 1.75, Z + mz], turn: [0, Math.PI / 2, 0] })
      for (const s of [-0.3, 0.3]) P.push({ g: box(0.5, 0.5, 2), c: dark, at: [X + mx + s * len, deck + 0.3, Z + mz] })
      for (let i = 0; i < 4; i++) if (mz > -2 || i % 2) G.push({ g: box(0.36, 0.28, 0.06), c: '#d8a060', at: [X + mx - len * 0.3 + i * len * 0.2, deck + 2.05, Z + mz + 1.5] })
    }
    P.push({ g: rod(0.7, 0.7, 2.4, 14), c: worn, at: [X - 0.4, deck + 1.5, Z - 2.7], turn: [Math.PI / 2, 0, 0] })
    // airlock with a door a person's height, and a rail
    P.push({ g: box(1.7, 2.5, 1.5), c: worn, at: [X - 4.6, deck + 1.3, Z + 0.2] }, { g: box(0.95, 2, 0.08), c: dark, at: [X - 4.6, deck + 1.1, Z + 0.97] })
    G.push({ g: box(0.34, 0.34, 0.04), c: '#e0b070', at: [X - 4.6, deck + 1.7, Z + 1.02] }, { g: box(0.3, 0.1, 0.08), c: '#fff0d0', at: [X - 4.6, deck + 2.42, Z + 0.97] })
    for (let i = 0; i < 17; i++) { const a = 0.35 + i * 0.15, x = X + Math.cos(a) * 8.3, z = Z + Math.sin(a) * 8.3; P.push({ g: rod(0.04, 0.04, 1.1, 5), c: metal, at: [x, deck + 0.6, z] }); if (i) { const b = a - 0.15, x0 = X + Math.cos(b) * 8.3, z0 = Z + Math.sin(b) * 8.3; P.push({ g: box(Math.hypot(x - x0, z - z0), 0.05, 0.05), c: metal, at: [(x + x0) / 2, deck + 1.12, (z + z0) / 2], turn: [0, Math.atan2(-(z - z0), x - x0), 0] }) } }
    // the drill derrick: four legs, braces, the shaft going into the rock
    const dx = X + 5, dz = Z + 0.4
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P.push({ g: rod(0.09, 0.11, 9.3, 6), c: orange, at: [dx + a * 0.95, deck + 4.5, dz + b * 0.95], turn: [-b * 0.13, 0, a * 0.13] })
    for (let i = 0; i < 6; i++) {
      const y = 0.6 + i * 1.5, w = 1.55 - y * 0.13
      for (const s of [-1, 1]) {
        P.push({ g: box(w * 2, 0.08, 0.08), c: orange, at: [dx, deck + y, dz + s * w] }, { g: box(0.08, 0.08, w * 2), c: orange, at: [dx + s * w, deck + y, dz] })
        P.push({ g: box(Math.hypot(w * 2, 1.5), 0.05, 0.05), c: orange, at: [dx, deck + y + 0.75, dz + s * (w - 0.1)], turn: [0, 0, (i % 2 ? 1 : -1) * Math.atan2(1.5, w * 2)] })
      }
    }
    P.push({ g: rod(0.22, 0.22, 9, 10), c: metal, at: [dx, deck + 4.2, dz] }, { g: box(1.1, 0.8, 1.1), c: dark, at: [dx, deck + 9.3, dz] }, { g: rod(0.9, 1.1, 0.9, 16), c: dark, at: [dx, deck + 0.5, dz] })
    G.push({ g: new SphereGeometry(0.14, 8, 6), c: '#e03a24', at: [dx, deck + 9.9, dz] })
    // ore silos, solar wings, a dish on a mast
    for (const [ox, oz] of [[2.4, 3.6], [4.6, 3.9]]) P.push({ g: rod(0.9, 0.9, 2.4, 18), c: worn, at: [X + ox, deck + 1.9, Z + oz] }, { g: new ConeGeometry(0.9, 0.7, 18), c: dark, at: [X + ox, deck + 0.4, Z + oz], turn: [Math.PI, 0, 0] }, { g: new SphereGeometry(0.9, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), c: hull, at: [X + ox, deck + 3.1, Z + oz], size: [1, 0.5, 1] })
    for (const s of [-1, 1]) {
      const px = X - 2.2 + s * 5.6
      P.push({ g: rod(0.09, 0.09, 4.6, 6), c: metal, at: [px, deck + 2.3, Z - 6.2] })
      for (let i = 0; i < 4; i++) P.push({ g: box(1.15, 2.3, 0.06), c: '#1c2444', at: [px - 1.9 + i * 1.27, deck + 4.9, Z - 6.2], turn: [-0.35, 0, 0] }, { g: box(1.18, 0.04, 0.08), c: metal, at: [px - 1.9 + i * 1.27, deck + 4.9, Z - 6.15], turn: [-0.35, 0, 0] })
      P.push({ g: box(5.1, 0.08, 0.08), c: metal, at: [px, deck + 4.55, Z - 6.1] })
    }
    P.push({ g: rod(0.07, 0.1, 6, 8), c: metal, at: [X - 6.4, deck + 3, Z - 1] }, { g: new SphereGeometry(1.2, 24, 8, 0, Math.PI * 2, 0, 0.85), c: hull, at: [X - 6.4, deck + 6.5, Z - 1], turn: [-2.2, 0.5, 0] })
    // landing pad lights
    for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; G.push({ g: box(0.18, 0.12, 0.18), c: i % 2 ? '#e0a050' : '#d8d0c0', at: [X - 1.6 + Math.cos(a) * 2.6, deck + 0.14, Z + 4.4 + Math.sin(a) * 2.2] }) }
    l.add(solid(P), paint(l, { wear: 0.55, scale: 1.7, rim: 0.9, extra: 'c*=.75+.45*fb(vec2(vW.x*2.3+vW.z,vW.y*3.1)); c+=vC*vec3(.5,.32,.18)*.06;' }), undefined, { cast: true })
    const lamps = l.mat({ colors: true, side: DoubleSide, frag: `c=vC*2.6; if(vW.y>${(deck + 9.6).toFixed(2)}) c*=.2+step(.55,fract(uT*.35));` })
    l.add(solid(G), lamps)

    // an ore hauler leaving, engines burning
    const H: Part[] = [], F: Part[] = [], hp = dirAt(4.5, -2.5).multiplyScalar(95)
    H.push({ g: box(5.2, 1.3, 1.7), c: worn, at: [0, 0, 0] }, { g: box(1.5, 1, 1.4), c: hull, at: [3.2, 0.1, 0] }, { g: box(0.4, 0.35, 1.2), c: dark, at: [3.9, 0.35, 0] }, { g: box(5.6, 0.25, 0.35), c: dark, at: [-0.2, -0.75, 0] })
    for (const x of [-1.5, 0.2, 1.7]) H.push({ g: rod(0.75, 0.75, 1.45, 16), c: orange, at: [x, 0.85, 0], turn: [0, 0, Math.PI / 2] })
    for (const s of [-0.55, 0.55]) { H.push({ g: rod(0.3, 0.45, 0.8, 14), c: dark, at: [-2.9, -0.05, s], turn: [0, 0, Math.PI / 2] }); F.push({ g: rod(0.26, 0.26, 0.06, 14), c: '#bcd8ff', at: [-3.32, -0.05, s], turn: [0, 0, Math.PI / 2] }) }
    const ship = (parts: Part[]) => { const g = solid(parts); g.rotateZ(0.08); g.rotateY(-0.35); g.translate(hp.x, hp.y, hp.z); return g }
    l.add(ship(H), paint(l, { wear: 0.5, scale: 1.5, rim: 1.2 }))
    l.add(ship(F), l.mat({ colors: true, side: DoubleSide, frag: 'c=vC*4.*(.92+.08*sin(uT*23.));' }))

    l.shadow([O.x, O.y - 3, O.z], 20)
    flakes(l, 420, { kind: 'mote', a: '#c8a888', box: [60, 26, 50], at: [0, -6, -32], size: 0.022, fall: 0.01, drift: 0.35, power: 0.35 })
  },
}
export default scene
