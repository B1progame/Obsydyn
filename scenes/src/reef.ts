// Under water: a coral reef in blue depth, the sun from above through the waves, a school of fish and a turtle.
import { CircleGeometry, CylinderGeometry, DoubleSide, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three'
import { boulder, fbm, field, rand, rgb, ridged, type Build, type V3 } from '../../app/src/lib/land/kit'
import { flakes, grass, grow, place, wood } from '../../app/src/lib/land/plants'
import { fish, fishSkin, turtle, turtleSkin } from './parts/animals'

const bump = (x: number, z: number, cx: number, cz: number, r: number) => Math.exp(-(((x - cx) ** 2 + (z - cz) ** 2) / (r * r)))
const h = (x: number, z: number) => 0.45 * fbm(x * 0.21 + 3, z * 0.21, 4) + 0.16 * ridged(x * 0.6, z * 0.6, 3)
  + 3.6 * bump(x, z, 7.6, -10.5, 3.0) + 1.5 * bump(x, z, 4.4, -7.5, 1.7) + 2.3 * bump(x, z, -8.4, -10, 3.2) + 1.25 * bump(x, z, -3.3, -1.8, 1.5) + 1.35 * bump(x, z, 3.5, -1.2, 1.4)
  + 2.5 * bump(x, z, -5, -27, 6) + 4 * bump(x, z, 15, -30, 8) - 0.6 * bump(x, z, 0, -9, 4)

/** The moving net of light the waves throw onto everything below. */
const CAUSTIC = /* glsl */`float ca(vec2 p){ vec2 q=p+vec2(vn(p*.8+uT*.22),vn(p*.8+9.-uT*.2))*1.5; float a=1.-abs(vn(q+vec2(uT*.16,0.))*2.-1.), b=1.-abs(vn(q*1.35+5.-vec2(0.,uT*.19))*2.-1.); return pow(a*b,5.)*2.4; }`

const scene: Build = {
  look: {
    sun: [0.28, 0.72, -0.62], sunCol: '#c8fff4', sunPow: 2.3, disc: 0.0001, glow: '#8ff0e0', glowPow: 0.75,
    top: '#4fc4cc', mid: '#14709a', hor: '#08466b', sky: '#5fc0d8', ground: '#1a4a66', amb: 0.8,
    haze: [0.036, 0.0001, 0, 0.99],
    exposure: 1.02, dark: '#08304e', light: '#d6fff2', tint: 0.22, sat: 1.1, contrast: 1.32, bloom: 0.5, rays: 0.2, vignette: 0.5,
  },
  shot: { from: [0, 2.5, 4], to: [0.1, 3.05, -8], fov: 45, sway: [0.3, 0.12, 0.15] },
  make(l) {
    // the water itself and, high up, the surface seen from below
    l.sky(`c*=mix(.4,1.,smoothstep(-.3,.08,d.y));
if(d.y>.14){ vec2 p=d.xz/d.y*7.; float t=uT*.5; float w=vn(p*.55+vec2(t*.6,0.))+.5*vn(p*1.5-vec2(0.,t))+.25*vn(p*3.7+t*1.4); float li=smoothstep(.72,1.3,w); float near=smoothstep(.14,.5,d.y);
  c=mix(c,c*.7+vec3(.16,.5,.52)*li*(.35+2.2*pow(max(s,0.),7.)),near); c+=vec3(.6,1.,.95)*pow(max(s,0.),30.)*li*.9*near; }`)

    // sand with ripples; bare reef rock where it rises
    const floor = l.mat({
      decl: CAUSTIC,
      frag: `float a=fb(vW.xz*1.3), b=fb(vW.xz*5.+a*3.); float sand=smoothstep(.75,.25,vW.y+(a-.5)*.9);
float rip=sin((vW.x*.6+vW.z+fb(vW.xz*.5)*3.)*9.)*.5+.5;
vec3 rk=mix(vec3(.035,.05,.06),vec3(.19,.13,.12),smoothstep(.3,.7,a)); rk=mix(rk,vec3(.22,.07,.12),smoothstep(.55,.75,fb(vW.xz*2.4+7.))); rk=mix(rk,vec3(.08,.17,.09),smoothstep(.56,.76,fb(vW.xz*1.7+31.)));
vec3 sd=vec3(.42,.38,.27)*(.8+.2*rip)*(.85+.3*b);
c=mix(rk*(.45+1.1*b),sd,sand); vec3 nn=bend(n,vW.xz*2.+vW.y,mix(2.2,.5,sand));
c=lit(c,nn,vW,0.,.25); c+=uSunC*ca(vW.xz*.95+vW.y*.4)*smoothstep(.15,.9,n.y)*mix(.05,.17,sand);`,
    })
    l.add(field(-34, 34, -52, 6, l.q ? 216 : 150, l.q ? 180 : 130, h), floor, undefined, { cast: true })

    const r = rand(11)
    const onReef = (cx: number, cz: number, rx: number, k: number, low = 0.35) => {
      const out: { x: number; y: number; z: number }[] = []
      for (let i = 0, t = 0; i < k && t < k * 8; t++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * rx, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d * 0.8, y = h(x, z)
        if (y < low || (z > -0.6 && Math.abs(x) < 2.6)) continue
        out.push({ x, y, z }); i++
      }
      return out
    }
    const spots = () => [...onReef(7.6, -10.3, 4.4, 90), ...onReef(4.4, -7.3, 2.4, 40), ...onReef(-8.2, -9.8, 4.4, 66), ...onReef(-3.4, -1.9, 1.9, 26), ...onReef(3.6, -1.3, 1.9, 30), ...onReef(-2, -17, 9, 26, 0.2), ...onReef(12, -20, 8, 24)]
    const up = (x: number, z: number) => new Vector3(h(x - 0.3, z) - h(x + 0.3, z), 1.3, h(x, z - 0.3) - h(x, z + 0.3))

    // hard corals: branching, in a few warm and pale colours
    const hard = l.mat({
      side: DoubleSide, decl: CAUSTIC,
      frag: `float k=fract(vK*7.31); vec3 a=k<.3?vec3(.9,.12,.09):k<.52?vec3(1.,.42,.04):k<.72?vec3(.65,.12,.5):k<.86?vec3(.9,.68,.32):vec3(.14,.55,.5);
float g=vn(vW.xz*38.+vW.y*30.); c=a*(.6+.7*g)*mix(.55,1.7,smoothstep(.0,.55,vU.y)); c=lit(c,n,vW,.35,.8)+a*.06; c+=a*uSunC*ca(vW.xz*1.2+vW.y)*max(n.y,0.)*.3;`,
    })
    const all = spots(), more = spots(), pool = [...all, ...more]
    for (let v = 0; v < 3; v++) {
      const g = wood(grow({ seed: 5 + v * 3, tall: 0.19, thick: 0.05, levels: 3, bends: 0.6, rise: 0.2, wide: 1.35, kids: 5 }))
      l.many(g, hard, pool.filter((_, i) => i % 7 === v).map(p => place([p.x, p.y - 0.08, p.z], r() * 6.28, 0.8 + r() * r() * 1.5, up(p.x, p.z))), { cast: true })
    }
    // brain corals and soft lumps
    const brain = l.mat({
      decl: CAUSTIC,
      frag: `float k=fract(vK*5.7); vec3 a=k<.35?vec3(.3,.34,.1):k<.65?vec3(.42,.18,.1):k<.85?vec3(.14,.28,.3):vec3(.36,.1,.2);
vec2 q=vec2(vW.x+vW.z*.5,vW.y+vW.z*.3)*7.; float m=abs(sin((vn(q*1.6)+vn(q*.8+3.)*1.4)*11.)); c=a*(.45+.9*smoothstep(.15,.75,m)); n=bend(n,q*.6,1.); c=lit(c,n,vW,0.,.5); c+=a*uSunC*ca(vW.xz*1.2+vW.y)*max(n.y,0.)*.35;`,
    })
    l.many(boulder(4, 0.72, 22), brain, pool.filter((_, i) => i % 7 >= 5).map(p => place([p.x, p.y + 0.02, p.z], r() * 6.28, 0.16 + r() * r() * 0.5)), { cast: true })
    // table corals: a wide plate on a short stem
    const plate = new CircleGeometry(1, 30); plate.rotateX(-Math.PI / 2)
    { const p = plate.attributes.position; for (let i = 1; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), k = 1 + 0.3 * fbm(x * 2.3, z * 2.3, 3); p.setXYZ(i, x * k, 0.14 + 0.1 * fbm(x * 4, z * 4, 2), z * k) } plate.computeVertexNormals() }
    const stem = new CylinderGeometry(0.34, 0.12, 0.5, 9, 1, true); stem.translate(0, -0.22, 0)
    const table = l.mat({
      side: DoubleSide, decl: CAUSTIC,
      frag: `vec3 a=fract(vK*3.3)<.5?vec3(.46,.3,.14):vec3(.13,.3,.22); float g=vn(vW.xz*22.); c=a*(.5+.9*g); c=lit(c,n,vW,.2,1.); c+=a*uSunC*ca(vW.xz*1.2)*max(n.y,0.)*.45;`,
    })
    const tables: V3[] = [[6.3, 0.15, -9.2], [8.6, -0.1, -9], [5.2, 0.05, -7.3], [-6.6, 0.1, -8.4], [9.8, 0.3, -11.5]]
    const tm = tables.map(([x, lift, z]) => place([x, h(x, z) + 0.32 + lift, z], r() * 6.28, 0.45 + r() * 0.45, new Vector3((r() - 0.5) * 0.3, 1, 0.14)))
    l.many(plate, table, tm, { cast: true }); l.many(stem, table, tm, { cast: true })
    // sponges: open tubes in bunches
    const tube = new CylinderGeometry(0.11, 0.075, 1, 14, 6, true); tube.translate(0, 0.5, 0)
    { const p = tube.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.18 * Math.sin(y * 11 + p.getX(i) * 20); p.setXYZ(i, p.getX(i) * k + 0.08 * y * y, y, p.getZ(i) * k) } tube.computeVertexNormals() }
    const sponge = l.mat({ side: DoubleSide, frag: `vec3 a=fract(vK*9.1)<.55?vec3(.5,.3,.03):vec3(.2,.07,.45); c=a*(.55+.8*vn(vec2(vU.x*60.,vU.y*30.)))*(gl_FrontFacing?1.:.25)*mix(.5,1.2,vU.y); c=lit(c,n,vW,.3,.9);` })
    const tubes: Matrix4[] = []
    for (const [x, z, s] of [[3.1, -1.6, 0.75], [-7.2, -8.6, 1.4], [6.9, -8.2, 1.3], [-3.9, -2.4, 0.8], [-10, -9, 1.6]]) for (let i = 0; i < 6; i++) { const px = x + (r() - 0.5) * 0.6, pz = z + (r() - 0.5) * 0.5; tubes.push(place([px, h(px, pz) - 0.08, pz], r() * 6.28, [s * 0.9, s * (0.35 + r() * 0.65), s * 0.9], new Vector3((r() - 0.5) * 0.6, 1, (r() - 0.5) * 0.4))) }
    l.many(tube, sponge, tubes, { cast: true })
    // sea fans: a fine lattice that sways with the swell
    const fanG = new PlaneGeometry(2, 1.3, 12, 8); fanG.translate(0, 0.65, 0)
    const fan = l.mat({
      side: DoubleSide, cover: true,
      place: 'w.x+=sin(uT*.8+sd*30.+uv.y)*uv.y*uv.y*.14*length(m[1].xyz);',
      frag: `vec2 q=vec2(vU.x-.5,vU.y*.65+.02); float rr=length(q*vec2(1.,1.15)), an=atan(q.x,q.y); float w=vn(q*9.+vK*20.);
float v=smoothstep(.2,.08,abs(fract(an*9.+w*1.6+rr*3.)-.5)*(.3+rr)); float ring=smoothstep(.2,.08,abs(fract(rr*15.+w*3.+vn(q*23.))-.5)); float trunk=smoothstep(.035,.015,abs(q.x+(w-.5)*.05))*step(rr,.34);
float edge=1.-smoothstep(.4,.52,rr+(vn(q*14.)-.5)*.16); al=max(max(v,ring*.6),trunk)*edge; al=clamp((al-.25)*2.,0.,1.); if(al<.04) discard;
vec3 a=fract(vK*4.7)<.55?vec3(.5,.04,.12):vec3(.55,.2,.02); c=a*(.6+.8*w); c=lit(c,n,vW,.7,0.);`,
    })
    l.many(fanG, fan, ([[5.7, -6.6, 1.25, -0.3], [8.8, -8.6, 1.5, 0.2], [-6.2, -7.4, 1.2, 0.35], [-3, -1.6, 0.7, 0.5], [4.2, -0.9, 0.62, -0.5], [10.4, -10, 1.3, -0.1]] as const).map(([x, z, s, a]) => place([x, h(x, z) - 0.06, z], a, s)), { cast: true })

    // anemones and sea grass
    grass(l, 2600, { root: '#4a1840', tip: '#f4a6c4', tall: 0.2, wide: 0.02, thru: 0.7 }, { near: 4.5, far: 16, h, seed: 3, power: 1, ok: (x, z) => fbm(x * 0.8 + 4, z * 0.8, 3) > 0.22 && h(x, z) > 0.5 })
    grass(l, 4000, { root: '#06231c', tip: '#3d8c50', tall: 0.5, wide: 0.016, thru: 0.8 }, { near: 3.5, far: 19, h, seed: 8, power: 1.2, ok: (x, z) => fbm(x * 0.9 + 14, z * 0.9, 3) + 0.45 * fbm(x * 0.25, z * 0.25 + 8, 2) > 0.2 && h(x, z) < 0.9 && Math.abs(x - 0.8 - Math.sin(z * 0.4)) > 0.9 + 0.5 * fbm(z, x, 2) })

    // the far walls of the reef, only shapes in the blue
    const far = l.mat({ frag: 'c=vec3(.02,.05,.06)*(.5+fb(vec2(vW.x,vW.y)*.6)); c=lit(c,n,vW,0.,.3);' })
    l.many(boulder(7, 1.5, 34), far, ([[-17, -34, 6], [-9, -44, 9], [14, -38, 7], [23, -34, 9], [3, -60, 7], [-26, -28, 6]] as const).map(([x, z, s]) => place([x, -1, z], x, [s, s * 0.8, s * 0.8])))

    // fish: one school that turns slowly, a few small ones near the reef
    const drift = 'w.x+=sin(uT*.11+sd*1.4)*.9; w.y+=sin(uT*.6+sd*40.)*.09+sin(uT*.17+m[3].x*.6)*.16; w.z+=cos(uT*.5+sd*25.)*.1;'
    const school: Matrix4[] = []
    for (let i = 0, k = l.n(150); i < k; i++) {
      const u = r(), a = r() * 6.283, rad = Math.pow(r(), 0.7)
      const x = -1.4 + u * 5.8 + Math.cos(a) * rad * 0.55, y = 3.25 + Math.sin(u * 3.6) * 1.05 + Math.sin(a) * rad * 0.66, z = -9.6 - u * 1.8 + (r() - 0.5) * 2.2
      school.push(place([x, y, z], 0.1 + (r() - 0.5) * 0.22 - u * 0.35, 0.27 + r() * r() * 0.18, new Vector3(-0.28 * Math.cos(u * 3.6) + (r() - 0.5) * 0.1, 1, 0)))
    }
    l.many(fish(0.15), fishSkin(l, rgb('#103450'), rgb('#9cc4d2'), rgb('#e2bc28'), drift), school)
    l.many(fish(0.22), fishSkin(l, rgb('#c23c06'), rgb('#ffb020'), rgb('#ecc8ee'), drift), Array.from({ length: l.n(30) }, () => { const x = 3 + r() * 5.4, z = -5.2 - r() * 4.5; return place([x, h(x, z) + 0.7 + r() * 0.9, z], r() < 0.6 ? 3.14 + r() * 0.5 : r() * 0.5, 0.17 + r() * 0.13) }))

    // the turtle: a green turtle gliding, its long fore flippers beating
    {
      const t = l.add(turtle(), turtleSkin(l, CAUSTIC, 'c*=vR.z>10.5?vec3(2.4,1.75,1.05):vec3(1.25); c+=uSunC*ca(vW.xz*1.6+vW.y*.7)*max(n.y,0.)*.09;'), [2.3, 4.2, -3.9])
      t.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 3.42).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -0.78)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.16))
      t.scale.setScalar(1.12)
      l.each(tt => { t.position.set(2.3 + Math.sin(tt * 0.055) * 0.9, 4.2 + Math.sin(tt * 0.21) * 0.22, -3.9 + Math.cos(tt * 0.055) * 0.4); t.updateMatrix() })
    }

    // shafts of light standing in the water, leaning the way the sun comes
    const shaft = new PlaneGeometry(1, 1); shaft.translate(0, -0.5, 0)
    const beam = l.mat({
      side: DoubleSide, add: true, noAir: true,
      frag: `float x=vU.x; float k=vn(vec2(x*7.+vK*30.+uT*.1,uT*.13))*.7+vn(vec2(x*19.-uT*.16,vK*9.))*.3; float e=sin(3.1416*clamp(x,0.,1.)); al=e*e*smoothstep(.0,.75,vU.y)*smoothstep(1.,.8,vU.y)*smoothstep(.3,.8,k)*(.14+.1*sin(uT*.4+vK*30.));
c=vec3(.35,.85,.8);`,
    })
    const beams: Matrix4[] = []
    for (let i = 0; i < 15; i++) beams.push(new Matrix4().compose(new Vector3(-9 + i * 1.55 + r() * 1.2, 12.5, -15 + (r() - 0.5) * 9), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.3 + (r() - 0.5) * 0.07), new Vector3(0.7 + r() * 1.7, 11 + r() * 3, 1)))
    l.many(shaft, beam, beams, { order: 6 })

    flakes(l, 520, { kind: 'mote', a: '#9fe8dc', box: [20, 9, 18], at: [0, 3.5, -7], size: 0.011, fall: 0.03, drift: 0.12, power: 0.55 })
    flakes(l, 60, { kind: 'mote', a: '#d8fff8', box: [1.2, 8, 1.2], at: [6, 5, -8], size: 0.04, fall: -0.55, drift: 0.02, power: 0.8 })
    flakes(l, 26, { kind: 'mote', a: '#d8fff8', box: [0.8, 7, 0.8], at: [-6.5, 4.5, -8], size: 0.035, fall: -0.5, drift: 0.02, power: 0.7 })
    l.shadow([0, 1, -9], 14)
  },
}
export default scene
