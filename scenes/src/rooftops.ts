// A big city at night seen from a roof terrace: pots and plants, a string of warm lamps, lit windows, haze and far towers.
import { CylinderGeometry, DoubleSide, Matrix4, PlaneGeometry, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three'
import { box, field, rand, rod, solid, type Build, type Land, type Part, type V3 } from '../../app/src/lib/land/kit'
import { flakes, spray } from '../../app/src/lib/land/plants'

/** The floor of our terrace above the street. */
const F = 30
const CELL = 24

/** Windows in rows: most dark, some warm, some cold; far away they melt into a soft shimmer. */
function city(l: Land) {
  const r = rand(21), walls: Matrix4[] = [], gear: Part[] = [], beacons: V3[] = [], vents: V3[] = []
  const unit = box(1, 1, 1).translate(0, 0.5, 0)
  const block = (x: number, y: number, z: number, w: number, h: number, d: number) => walls.push(new Matrix4().makeTranslation(x, y, z).scale(new Vector3(w, h, d)))
  for (let i = -18; i <= 18; i++) for (let j = 0; j < 24; j++) {
    const x = i * CELL + (r() - 0.5) * 3, z = -18 - j * CELL + (r() - 0.5) * 3
    if (Math.abs(x) > 80 + -z * 1.1 || Math.hypot(x - 66, z + 235) < 22) continue
    const down = Math.exp(-(((x - 95) / 75) ** 2 + ((z + 270) / 90) ** 2))
    for (const [u, v] of r() < 0.55 ? [[-4.2, 0], [4.2, 0]] : [[0, 0]]) {
      const wide = u ? 7.4 : 12 + r() * 5, deep = 10 + r() * 6
      let h = 7 + r() * r() * 24
      if (z > -75) h = Math.min(h, 14 + r() * 9)
      if (j > 4 && r() < 0.07 && x > -40) h += 14 + r() * 26
      h += down * (25 + r() * r() * 85)
      if (x < 0 && z > -300) h = Math.min(h, 30)
      block(x + u, 0, z + v, wide, h, deep)
      let top = h, tw = wide, td = deep
      for (let k = 0; k < 2 && h > 34 && r() < 0.65; k++) { tw *= 0.74; td *= 0.74; const more = 4 + r() * h * 0.16; block(x + u, top, z + v, tw, more, td); top += more }
      // what stands on a roof: parapet, plant room, tanks, masts
      const px = x + u, pz = z + v
      if (z > -200) {
        for (const e of [-1, 1]) gear.push({ g: box(tw, 0.6, 0.3), c: '#2a2a31', at: [px, top + 0.3, pz + e * (td / 2 - 0.15)] }, { g: box(0.3, 0.6, td), c: '#24242b', at: [px + e * (tw / 2 - 0.15), top + 0.3, pz] })
        gear.push({ g: box(2 + r() * 2.5, 1.2 + r() * 1.6, 2 + r() * 2), c: '#31313a', at: [px + (r() - 0.5) * (tw - 5), top + 0.9, pz + (r() - 0.5) * (td - 5)] })
        for (let k = 0; k < 3; k++) if (r() < 0.6) gear.push({ g: box(0.9, 0.55, 0.7), c: '#55575f', at: [px + (r() - 0.5) * (tw - 2), top + 0.3, pz + (r() - 0.5) * (td - 2)] })
        if (r() < 0.14) {
          const tx = px + tw * 0.24, tz = pz - td * 0.2
          for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) gear.push({ g: box(0.16, 2.4, 0.16), c: '#1f1c1b', at: [tx + a * 0.9, top + 1.2, tz + b * 0.9] })
          gear.push({ g: rod(1.45, 1.45, 2.4, 14), c: '#3b2c24', at: [tx, top + 3.6, tz] }, { g: rod(0.05, 1.6, 0.9, 14), c: '#25201f', at: [tx, top + 5.25, tz] })
        }
      }
      // some near roofs let off steam (no random number: the town must stay as it is)
      if (z > -130 && z < -30 && Math.abs(x) < 75 && (i * 7 + j * 3 + (u > 0 ? 1 : 0) + 700) % 6 === 0) vents.push([px + tw * 0.2, top + 0.6, pz])
      if (top > 62 && r() < 0.6) { const tall = 6 + r() * 14; gear.push({ g: rod(0.08, 0.3, tall, 6), c: '#2c2c33', at: [px, top + tall / 2, pz] }); beacons.push([px, top + tall, pz]) }
    }
  }
  const m = l.mat({
    shape: 'vH=floor(sd*255.);',
    frag: /* glsl */`float side=step(abs(n.y),.5); float K=floor(vH+.5)/256.; // the varying wobbles a little: hashes need it exact

if(side>.5){
  bool ax=abs(n.x)>abs(n.z); float u=ax?vW.z:vW.x; float kind=fract(K*7.31);
  vec2 size=vec2(kind<.33?1.5:kind<.66?2.3:3.1,kind<.5?3.1:3.4); vec2 g=vec2(u/size.x,vW.y/size.y)+vec2(floor(K*37.),0.); vec2 i=floor(g), f=fract(g);
  vec2 fw=fwidth(g); float aa=1.-smoothstep(.3,.75,max(fw.x,fw.y));
  float wx=smoothstep(.14-fw.x,.14+fw.x,f.x)*smoothstep(.86+fw.x,.86-fw.x,f.x), wy=smoothstep(.27-fw.y,.27+fw.y,f.y)*smoothstep(.8+fw.y,.8-fw.y,f.y);
  float k=h21(i+vec2(floor(K*91.),ax?13.:2.)), k2=h21(i*1.7+floor(K*53.)), row=h21(vec2(i.y,floor(K*71.)));
  float part=.1+.3*fract(K*3.7); float on=step(1.-part,k); if(row>.9) on=step(.2,k2); if(row<.14) on=0.;
  // now and then somebody switches a light on or off
  float own=h21(i*2.3+floor(K*29.)+5.); if(own>.86&&row>=.14){ float slot=floor(uT/(7.+fract(own*71.)*16.)+own*40.); on=step(.55,h21(i+vec2(slot,floor(K*19.)))); }
  vec3 warm=vec3(1.,.55,.22), white=vec3(.95,.82,.6), cold=vec3(.45,.66,.85);
  vec3 lc=k2<.55?warm:k2<.82?white:cold; if(kind>.7) lc=mix(lc,cold,.5);
  float blind=1.-.6*step(f.y,.8)*smoothstep(.8-h21(i+7.)*.5,.82-h21(i+7.)*.5,f.y);
  float inside=(.7+.6*vn(vec2(g.x*2.6,g.y*2.2)))*(.6+.6*f.y)*(1.-.5*step(.47,f.x)*step(f.x,.53));
  vec3 win=lc*(.12+1.3*fract(k*37.)*fract(k*53.))*inside*blind;
  vec3 wall=mix(vec3(.018,.019,.028),vec3(.04,.032,.032),step(.6,fract(K*13.)))*(.7+.6*vn(vec2(u*.4,vW.y*.3)))*(.85+.3*vn(vec2(u*6.,vW.y*6.)));
  wall*=1.-.35*smoothstep(.06,0.,f.y);
  wall=lit(wall,n,vW,0.,0.)*.9+wall*.5;
  vec3 glass=vec3(.008,.012,.022)+skyBase(reflect(normalize(vW-cameraPosition),n))*.12*(.6+.8*k);
  vec3 near_=mix(wall,mix(glass,win,on),wx*wy);
  vec3 far_=wall+mix(warm,white,.4)*(part+step(.9,row)*.4)*.13*(.4+1.2*h21(floor(g/3.)+floor(K*7.)));
  c=mix(far_,near_,aa);
  c+=vec3(.16,.075,.025)*exp(-vW.y/6.)*(.3+.7*vn(vec2(u*.15,3.)));
} else { c=vec3(.016,.017,.024)*(.6+.8*fb(vW.xz*.7)); c=lit(c,n,vW,0.,0.)+c*.6; }`,
  })
  l.many(unit, m, walls)
  l.add(solid(gear), l.mat({ colors: true, side: DoubleSide, frag: 'c=vC*(.6+.7*vn(vec2(vW.x+vW.z,vW.y*2.)*1.3)); c=lit(c,n,vW,0.,.5)+c*.4;' }))
  // red lamps on the masts
  l.many(new SphereGeometry(0.55, 8, 6), l.mat({ frag: 'float on=.35+.65*smoothstep(.6,.95,sin(uT*1.6+vK*40.)); c=vec3(2.4,.12,.06)*on;' }), beacons.map(b => new Matrix4().makeTranslation(...b)))
  steam(l, vents)
}

/** Warm air from the plant rooms, rising off the roofs and leaning with the wind. */
function steam(l: Land, vents: V3[]) {
  const at: Matrix4[] = []
  for (const [x, y, z] of vents) for (let k = 0; k < 4; k++) at.push(new Matrix4().makeTranslation(x, y, z))
  const m = l.mat({
    blend: true,
    // four puffs a vent, one after the other; each grows, drifts and thins out
    shape: 'float born=uT/11.+float(gl_InstanceID)*.25+sd*3.; vH=fract(born);',
    place: `float s=1.5+vH*5.5; vec3 c0=m[3].xyz+vec3(vH*vH*7.+sin(vH*5.+sd*30.)*.5, vH*7.5, 0.);
vec3 rt=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]), up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); w=c0+(rt*position.x+up*position.y)*s;`,
    frag: `vec2 h=vU*2.-1.; float f=fb(vU*3.+vK*40.+vec2(-uT*.09,-uT*.14)); al=max(0.,1.-dot(h,h))*smoothstep(.25,.75,f)*smoothstep(0.,.18,vH)*(1.-vH)*.6;
c=vec3(.14,.115,.135)+vec3(.12,.07,.035)*(1.-vH);`,
  })
  l.many(new PlaneGeometry(1, 1), m, at, { order: 5 })
}

/** One round: an airliner passes high over the town, its trail still pink from the sun below the edge of the world. */
function airliner(l: Land) {
  const m = l.mat({
    blend: true, noAir: true,
    // half way over at second 20
    shape: 'float t=mod(uT+1.,47.);',
    place: 'w.x+=t*9.5-300.; w.y+=t*.35; if(t>44.) w.y=-60.;',
    frag: `vec2 q=vec2((vU.x-1.)*90.,(vU.y-.5)*9.); // metres: the plane is at x=-6
float back=-q.x-9.; float tr=step(0.,back)*exp(-back/34.)*smoothstep(0.,5.,back); float th=.28+back*.022;
float trail=tr*smoothstep(th,th*.25,abs(q.y+sin(q.x*.19)*.12*(1.+back*.02)))*(.45+.75*fb(vec2(q.x*.2+uT*1.9,q.y*.9)));
float body=max(smoothstep(.75,.45,length(vec2((q.x+6.)*.17,q.y*1.15))),smoothstep(.55,.2,abs(q.x+8.4+q.y*.6))*step(0.,q.y)*step(q.y,1.8));
float blink=step(.9,fract(uT*.85)), twin=step(.93,fract(uT*.85+.5))+step(.93,fract(uT*.85+.62));
float red=exp(-dot(q-vec2(-5.6,.7),q-vec2(-5.6,.7))*1.4)*blink, white=exp(-dot(q-vec2(-7.,-.5),q-vec2(-7.,-.5))*1.6)*twin, green=exp(-dot(q-vec2(-3.8,-.2),q-vec2(-3.8,-.2))*3.);
c=vec3(.42,.2,.22); al=trail*.6;
c=mix(c,vec3(.13,.12,.17),body); al=max(al,body);
vec3 glow=vec3(3.,.25,.15)*red+vec3(2.6,2.6,2.9)*white+vec3(.2,1.2,.6)*green*.7; float g=min(1.,red+white+green*.7); c=mix(c,glow/max(g,.001),g); al=max(al,g);
if(al<.01) discard;`,
  })
  l.add(new PlaneGeometry(90, 9).translate(-45, 0, 0), m, [0, 82, -300], { order: 1 })
}

/** Streets far below: lamps, wet-looking asphalt and the lights of cars going their way. */
function streets(l: Land) {
  l.add(field(-520, 520, -620, 20, 2, 2, () => 0), l.mat({
    frag: `vec2 p=vW.xz; vec2 q=vec2(mod(p.x-12.,24.)-12., mod(p.y+30.,24.)-12.);
float sx=abs(mod(p.x,24.)-12.), sz=abs(mod(p.y+18.,24.)-12.);
float road=max(smoothstep(4.5,3.,sx),smoothstep(4.5,3.,sz));
c=vec3(.012,.012,.017)*(.6+.8*fb(p*.2));
float lamp=exp(-pow(abs(sx-3.2)*.8,2.))*exp(-pow((fract(p.y/11.)-.5)*5.,2.))+exp(-pow(abs(sz-3.2)*.8,2.))*exp(-pow((fract(p.x/11.)-.5)*5.,2.));
c+=vec3(1.,.55,.2)*(lamp*.9+road*(.045+.06*vn(p*.05)));
float lane=step(abs(sx-1.3),.4); float way=sign(mod(p.x,24.)-12.); float t=fract((p.y*way+uT*7.+h21(vec2(floor(p.x/24.),way))*90.)/31.);
c+=lane*smoothstep(.08,.0,abs(t-.5))*(way>0.?vec3(2.2,1.9,1.4):vec3(1.8,.16,.08));
float lane2=step(abs(sz-1.3),.4); float way2=sign(mod(p.y+18.,24.)-12.); float t2=fract((p.x*way2+uT*5.+h21(vec2(floor(p.y/24.),way2+4.))*70.)/43.);
c+=lane2*smoothstep(.06,.0,abs(t2-.5))*(way2>0.?vec3(2.,1.7,1.3):vec3(1.6,.14,.07));`,
  }))
}

// ------------------------------------------------------------------ the terrace
/** Where the warm light on the terrace comes from: a few points along the strings. */
const LAMPS: V3[] = [[-5.4, F + 2.5, 3.2], [-2.6, F + 1.95, 3.1], [0.4, F + 1.85, 3.0], [3.4, F + 2.1, 2.9], [6.0, F + 2.6, 2.9], [5.9, F + 2.3, 6.4], [-5.8, F + 2.3, 6.2], [1.75, F + 0.95, 4.6]]
const GLOW = `vec3 warm=vec3(0.); vec3 LP[8]=vec3[8](${LAMPS.map(p => `vec3(${p.map(v => v.toFixed(2)).join(',')})`).join(',')});
for(int i=0;i<8;i++){ vec3 L=LP[i]-vW; float d=length(L); warm+=vec3(1.,.56,.24)*(max(dot(n,L/d),0.)*.75+.25)*(i==7?.5:1.)/(1.+d*d*1.1); }`

function terrace(l: Land) {
  const r = rand(5), p: Part[] = []
  // decking
  for (let z = 3.0, i = 0; z < 11; z += 0.2, i++) { let x = -10 - r() * 2; while (x < 10) { const w = 1.8 + r() * 2.6; p.push({ g: box(w - 0.012, 0.05, 0.188), c: ['#4f4238', '#584a3d', '#463a31', '#5c4e42'][(r() * 4) | 0], at: [x + w / 2, F - 0.025, z] }); x += w } }
  // the front wall with its stone coping, and the iron rail on it
  p.push({ g: box(20, 1.4, 0.3), c: '#57433c', at: [0, F - 0.25, 2.8] })
  for (let y = F + 0.06; y < F + 0.45; y += 0.1) for (let x = -9.9 + ((y * 10) | 0) % 2 * 0.14; x < 10; x += 0.29) p.push({ g: box(0.27, 0.083, 0.03), c: ['#5c423a', '#503a33', '#634a40', '#4a3833'][(r() * 4) | 0], at: [x, y, 2.96] })
  for (let x = -9.6; x < 10; x += 1.2) p.push({ g: box(1.18, 0.09, 0.44), c: r() < 0.5 ? '#8a847a' : '#7d776e', at: [x, F + 0.5, 2.8] })
  for (let x = -9.8; x <= 10; x += 0.14) p.push({ g: rod(0.011, 0.011, 0.56, 5), c: '#17171a', at: [x, F + 0.82, 2.75] })
  p.push({ g: box(20, 0.05, 0.08), c: '#1d1d21', at: [0, F + 1.11, 2.75] })
  // lamp posts
  for (const [x, z] of [[-5.9, 3.25], [6.4, 3.0]] as [number, number][]) p.push({ g: rod(0.04, 0.05, 2.75, 8), c: '#222025', at: [x, F + 1.37, z] }, { g: rod(0.13, 0.16, 0.08, 10), c: '#222025', at: [x, F + 0.04, z] })
  // a small table with two chairs, a cup and a candle glass
  const tx = 1.7, tz = 4.7
  p.push({ g: rod(0.52, 0.52, 0.045, 28), c: '#6d5138', at: [tx, F + 0.74, tz] }, { g: rod(0.04, 0.04, 0.72, 8), c: '#1d1d21', at: [tx, F + 0.37, tz] }, { g: rod(0.28, 0.3, 0.03, 16), c: '#1d1d21', at: [tx, F + 0.02, tz] })
  p.push({ g: rod(0.05, 0.04, 0.1, 10), c: '#c9c3b8', at: [tx - 0.2, F + 0.81, tz + 0.1] }, { g: rod(0.055, 0.055, 0.14, 10), c: '#ffc77a', at: [tx + 0.05, F + 0.84, tz - 0.05] }, { g: box(0.24, 0.035, 0.17), c: '#5a2f2a', at: [tx + 0.2, F + 0.78, tz + 0.18], turn: [0, 0.5, 0] })
  for (const [cx, cz, turn] of [[0.75, 4.75, 1.45], [2.65, 4.45, -1.25]] as V3[]) {
    const C = Math.cos(turn), S = Math.sin(turn)
    const put = (g: BufferGeometry, c: string, u: number, y: number, v: number, tilt = 0) => p.push({ g, c, at: [cx + C * u + S * v, F + y, cz - S * u + C * v], turn: [tilt, turn, 0] })
    for (let v = -0.18; v <= 0.19; v += 0.09) put(box(0.44, 0.03, 0.075), '#65482f', 0, 0.45, v)
    for (const u of [-0.2, 0.2]) { put(box(0.035, 0.45, 0.035), '#1d1d21', u, 0.22, 0.18); put(box(0.035, 0.92, 0.035), '#1d1d21', u, 0.46, -0.2) }
    for (const y of [0.66, 0.78, 0.89]) put(box(0.44, 0.07, 0.025), '#65482f', 0, y, -0.2)
  }
  // pots and a long planter against the wall
  const pots: [number, number, number][] = [[-5.0, 3.55, 0.34], [-4.2, 3.4, 0.22], [-3.55, 3.6, 0.28], [4.3, 3.45, 0.3], [5.15, 3.65, 0.42], [-2.4, 3.3, 0.16], [6.3, 4.6, 0.36], [-3.85, 4.9, 0.4]]
  for (const [x, z, s] of pots) p.push({ g: rod(s, s * 0.72, s * 1.5, 18), c: r() < 0.6 ? '#73503f' : '#47484d', at: [x, F + s * 0.75, z] }, { g: rod(s * 1.08, s * 1.08, s * 0.16, 18), c: '#66483a', at: [x, F + s * 1.5, z] }, { g: rod(s * 0.93, s * 0.93, 0.02, 14), c: '#1a120c', at: [x, F + s * 1.585, z] })
  for (const x of [-1.15, 3.05]) p.push({ g: box(1.3, 0.3, 0.32), c: '#3d3a38', at: [x, F + 0.15, 3.2] }, { g: box(1.22, 0.02, 0.25), c: '#171009', at: [x, F + 0.305, 3.2] })
  l.add(solid(p), l.mat({
    colors: true, side: DoubleSide,
    frag: `float a=fb(vec2(vW.x+vW.z,vW.y*3.)*4.), gr=vn(vec2(vW.x*3.,vW.z*46.+vW.y*40.)); c=vC*(.6+.55*a+.35*gr); c*=1.-.45*smoothstep(.5,.75,fb(vW.xz*1.7)); c*=.8+.4*vn(vW.xz*23.+vW.y*31.); ${GLOW}
if(n.y>.9&&vW.y<${F}.012){ float o=1.; vec3 S[9]=vec3[9](vec3(1.7,4.7,.55),vec3(.75,4.75,.34),vec3(2.65,4.45,.34),vec3(-5.,3.55,.42),vec3(-4.2,3.4,.3),vec3(-3.55,3.6,.36),vec3(4.3,3.45,.38),vec3(5.15,3.65,.52),vec3(-3.85,4.9,.5));
  for(int i=0;i<9;i++) o*=mix(.45,1.,smoothstep(.45,1.5,length(vW.xz-S[i].xy)/S[i].z)); c*=o*mix(.6,1.,smoothstep(3.,3.55,vW.z)); }
if(vC.r>.9&&vC.b<.3){ c=vec3(1.7,.85,.3)*(.85+.15*sin(uT*7.)); } else { vec3 a0=c; c=lit(a0,n,vW,0.,.25)+a0*warm*2.6; }`,
  }))
  // leaves, one call, each facing out of its own bush
  const out: Matrix4[] = [], Z = new Vector3(0, 0, 1), d = new Vector3()
  const bush = (x: number, y: number, z: number, rx: number, ry: number, rz: number, n: number, leaf: number) => {
    for (let i = l.n(n); i > 0; i--) {
      d.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
      const R = 0.35 + r() * 0.75, at = new Vector3(x + d.x * R * rx, y + d.y * R * ry, z + d.z * R * rz), s = leaf * (0.6 + r() * 0.8)
      d.add(new Vector3((r() - 0.5) * 1.4, 0.45 + (r() - 0.5), 0.3 + (r() - 0.5) * 1.2)).normalize()
      out.push(new Matrix4().compose(at, new Quaternion().setFromUnitVectors(Z, d), new Vector3(s, s, s)))
    }
  }
  for (const [x, z, s] of pots) bush(x, F + s * 2.3 + (s > 0.35 ? 0.35 : 0), z, s * 1.15, s * (s > 0.35 ? 2 : 1.2), s * 1.1, s * 1800, s * 0.42)
  for (const x of [-1.15, 3.05]) for (let u = -0.5; u <= 0.5; u += 0.25) bush(x + u, F + 0.42, 3.2, 0.2, 0.17 + r() * 0.1, 0.19, 220, 0.12)
  for (let i = 0; i < 9; i++) bush(-3.85 + (r() - 0.5) * 1.1, F + 1.35 + r() * 1.0, 4.9 + (r() - 0.5) * 0.7, 0.4, 0.3, 0.36, 230, 0.13)
  l.add(solid([[0, 0.05, 0.55, 1.25], [-0.16, 0.3, 1.1, 0.9], [0.12, -0.34, 1.0, 1.0]].map(([u, tilt, y, len]): Part => ({ g: rod(0.018, 0.04, len, 7), c: '#3a2c20', at: [-3.85 + u, F + y + 0.2, 5.0], turn: [0, 0, tilt] }))), l.mat({ colors: true, frag: `c=vC; ${GLOW} c=lit(c,n,vW,0.,.4)+vC*warm*2.;` }))
  l.many(new PlaneGeometry(1, 1), l.mat({
    side: DoubleSide, cover: true, decl: 'uniform sampler2D uMap;', uniforms: { uMap: { value: l.keep(spray('leaf', 8)) } },
    place: 'w.x+=sin(uT*1.1+sd*40.+w.y*3.)*.007*uWind; vN=normalize(mat3(m)*vec3(0.,0.,1.));',
    frag: `vec4 t=texture2D(uMap,vU); al=clamp((t.a-.45)/(fwidth(t.a)+.001)+.5,0.,1.); if(al<.02) discard; n=normalize(vN); if(!gl_FrontFacing) n=-n; vec3 a0=mix(vec3(.018,.05,.022),vec3(.1,.17,.05),clamp(t.r+(vK-.5)*.8-.2,0.,1.)); ${GLOW} c=lit(a0,n,vW,.5,0.)+a0*warm*2.8;`,
  }), out)
}

/** Two strings of lamps that hang between the posts. */
function strings(l: Land) {
  const wire: Part[] = [], bulbs: Matrix4[] = [], r = rand(33)
  const run = (a: V3, b: V3, sag: number, n: number) => {
    let last = new Vector3(...a)
    for (let i = 1; i <= n * 4; i++) {
      const t = i / (n * 4), at = new Vector3(...a).lerp(new Vector3(...b), t); at.y -= sag * 4 * t * (1 - t)
      const d = at.clone().sub(last), len = d.length()
      wire.push({ g: box(len + 0.004, 0.012, 0.012), c: '#0c0c0e', at: [(at.x + last.x) / 2, (at.y + last.y) / 2, (at.z + last.z) / 2], turn: [0, Math.atan2(-d.z, d.x), Math.asin(d.y / len)] })
      if (i % 4 === 2) { wire.push({ g: rod(0.022, 0.022, 0.06, 6), c: '#141416', at: [at.x, at.y - 0.035, at.z] }); bulbs.push(new Matrix4().makeTranslation(at.x, at.y - 0.11 - r() * 0.012, at.z)) }
      last = at
    }
  }
  run([-5.9, F + 2.73, 3.25], [6.4, F + 2.73, 3.0], 0.85, 27)
  run([6.4, F + 2.73, 3.0], [5.6, F + 2.9, 11], 0.6, 16)
  run([-5.9, F + 2.73, 3.25], [-6.4, F + 3.0, 11], 0.6, 16)
  // the strings swing a little in the night air, most where they hang lowest
  const SWAY = `float hang=clamp((${(F + 2.75).toFixed(2)}-w.y)/.8,0.,1.); w.z+=sin(uT*.9+w.x*.3)*.05*hang*uWind; w.x+=sin(uT*.63+w.z)*.012*hang;`
  l.add(solid(wire), l.mat({ colors: true, place: SWAY, frag: 'c=vC;' }))
  l.many(new SphereGeometry(0.045, 10, 8).scale(1, 1.3, 1), l.mat({ place: SWAY, frag: 'vec3 V=normalize(cameraPosition-vW); c=vec3(1.,.55,.2)*(1.1+2.2*pow(abs(dot(n,V)),3.))*(.93+.07*sin(uT*2.+vK*30.));' }), bulbs)
}

/** The tall tower that stands out from the others, with its lit crown. */
function landmark(l: Land) {
  const p: Part[] = [], x = 66, z = -235
  let y = 0
  for (const [w, h] of [[20, 62], [16, 34], [12, 22], [8, 12]]) { p.push({ g: new CylinderGeometry(w * 0.47, w * 0.52, h, 8, 1), c: '#222838', at: [x, y + h / 2, z] }, { g: new CylinderGeometry(w * 0.56, w * 0.56, 0.9, 8, 1), c: '#ffd39a', at: [x, y + h, z] }); y += h }
  p.push({ g: rod(0.2, 1.6, 26, 8), c: '#2a2d38', at: [x, y + 13, z] })
  l.add(solid(p), l.mat({
    colors: true,
    frag: `if(vC.r>.9){ c=vec3(.34,.22,.13)*(.7+.6*vn(vec2(vW.x+vW.z,vW.y)*1.7)); } else { float a=atan(vW.z-(${z}.),vW.x-(${x}.))*26.; vec2 g=vec2(a/1.3,vW.y/3.2); vec2 f=fract(g); float k=h21(floor(g)); float aa=1.-smoothstep(.35,.8,fwidth(g.y));
float w=step(.12,f.x)*step(f.x,.88)*step(.3,f.y)*step(f.y,.82); c=lit(vC,n,vW,0.,.6)+vC*.5+mix(vec3(.11,.085,.06),w*step(.66,k)*vec3(.9,.72,.45)*(.3+fract(k*31.)),aa); }`,
  }))
}

const scene: Build = {
  look: {
    sun: [0.56, 0.2, -0.8], sunCol: '#aebfe4', sunPow: 0.55, disc: 0.0075, glow: '#5a5478', glowPow: 0.5,
    top: '#050a18', mid: '#14203c', hor: '#4a3a46', sky: '#27365c', ground: '#2a1c18', amb: 0.8,
    haze: [0.0026, 0.012, 0, 0.88], clouds: 0.42, cloudCol: '#3a3648', cloudDark: '#1a1c30', stars: 0.35,
    exposure: 1.18, dark: '#122040', light: '#ffd6a4', tint: 0.22, sat: 1.0, contrast: 1.14, bloom: 0.42, rays: 0, vignette: 0.4,
  },
  shot: { from: [-0.3, F + 2.75, 10.4], to: [1.2, F + 0.7, -6], fov: 45, sway: [0.18, 0.05, 0] },
  make(l) {
    // the glow of the city lies low over the roofs
    l.sky('c+=vec3(.11,.05,.025)*exp(-up*11.)*(.55+.65*smoothstep(-.3,.8,d.x))*(.8+.4*fb(vec2(d.x*5.,d.y*14.)));')
    streets(l)
    city(l)
    landmark(l)
    terrace(l)
    strings(l)
    airliner(l)
    flakes(l, 70, { kind: 'mote', a: '#ffb060', box: [12, 3, 7], at: [0, F + 1.6, 5], size: 0.007, fall: -0.03, drift: 0.08, power: 1.1 })
  },
}
export default scene
