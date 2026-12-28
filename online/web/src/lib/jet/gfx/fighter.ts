// The aircraft: an original twin engined fighter, lofted from its cross sections. Nose towards +z, metres.
import * as THREE from "three";
import type { Any } from "./env";

export interface Livery { base: string; panel: string; accent: string }
export const LIVERIES: readonly Livery[] = [
  { base: "#747e8c", panel: "#58616f", accent: "#2f5bd0" }, // the player: light grey, blue
  { base: "#b09a72", panel: "#8a7452", accent: "#3b2f22" },
  { base: "#2c3340", panel: "#202632", accent: "#b23a2c" },
  { base: "#5d6b58", panel: "#465342", accent: "#c9a13a" },
  { base: "#b9bcc0", panel: "#94999f", accent: "#c2452f" },
  { base: "#4a4f5c", panel: "#383c47", accent: "#2aa7a0" },
];

/** collects triangles of many parts into one shape */
class Mesher {
  pos: number[] = []; nor: number[] = []; uv: number[] = [];
  add(g: Any, matrix?: Any) {
    const flat = g.index ? g.toNonIndexed() : g;
    if (matrix) flat.applyMatrix4(matrix);
    const p = flat.attributes.position, n = flat.attributes.normal;
    for (let i = 0; i < p.count; i += 3) {
      // the paint is laid on from above or from the side, whichever the face shows more of
      const ny = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), nx = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), nz = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
      const top = ny >= nx && ny >= nz;
      for (let k = i; k < i + 3; k++) {
        this.pos.push(p.getX(k), p.getY(k), p.getZ(k));
        this.nor.push(n.getX(k), n.getY(k), n.getZ(k));
        if (top) this.uv.push(p.getX(k) / 19 + 0.5, p.getZ(k) / 19 + 0.5);
        else this.uv.push(p.getZ(k) / 19 + 0.5, p.getY(k) / 19 + 0.12);
      }
    }
    return this;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** a skin over superellipses: [z, half width, half height, height of the middle, squareness, x] */
function loft(sections: number[][], around = 28, caps = true): Any {
  const pos: number[] = [], idx: number[] = [];
  for (const [z, w, h, y, e = 2, x = 0] of sections) for (let i = 0; i < around; i++) {
    const a = (i / around) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    pos.push(x + Math.sign(c) * Math.abs(c) ** (2 / e) * w, y + Math.sign(s) * Math.abs(s) ** (2 / e) * h, z);
  }
  // sections run from the nose backwards
  for (let r = 0; r < sections.length - 1; r++) for (let i = 0; i < around; i++) {
    const a = r * around + i, b = r * around + ((i + 1) % around), c = a + around, d = b + around;
    idx.push(a, c, b, b, c, d);
  }
  if (caps) for (const [r, flip] of [[0, false], [sections.length - 1, true]] as const) {
    const [z, , , y, , x = 0] = sections[r], mid = pos.length / 3;
    pos.push(x, y, z);
    for (let i = 0; i < around; i++) { const a = r * around + i, b = r * around + ((i + 1) % around); if (flip) idx.push(mid, b, a); else idx.push(mid, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** a flying surface from its outline [z of leading, z of trailing edge] at two distances outwards */
function blade(root: [number, number], tip: [number, number], x0: number, x1: number, thick: number, tipThick: number, side: number): Any {
  const chord = [0, 0.06, 0.2, 0.42, 0.72, 1], shape = [0.05, 0.62, 0.96, 1, 0.62, 0.06], n = chord.length;
  const ring = (x: number, lead: number, trail: number, t: number) => {
    const top = chord.map((c, i) => [x * side, (shape[i] * t) / 2, lead + (trail - lead) * c]);
    const low = chord.map((c, i) => [x * side, (-shape[i] * t) / 2, lead + (trail - lead) * c]).reverse();
    return [...top, ...low];
  };
  const a = ring(x0, root[0], root[1], thick), b = ring(x1, tip[0], tip[1], tipThick), pos: number[] = [];
  // the winding that faces outwards differs between the left and the right side
  const tri = (p: number[], q: number[], r: number[]) => { if (side > 0) pos.push(...p, ...q, ...r); else pos.push(...p, ...r, ...q); };
  for (let i = 0; i < n * 2; i++) { const j = (i + 1) % (n * 2); tri(a[i], a[j], b[i]); tri(a[j], b[j], b[i]); }
  for (let i = 1; i < n * 2 - 1; i++) { tri(b[0], b[i], b[i + 1]); tri(a[0], a[i + 1], a[i]); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** panel lines, rivets, tone patches and streaks; also used as relief */
function skin(l: Livery): { map: Any; bump: Any } {
  const size = 1024;
  const make = () => { const c = document.createElement("canvas"); c.width = c.height = size; return [c, c.getContext("2d")!] as const; };
  const [color, g] = make(), [relief, b] = make();
  g.fillStyle = l.base; g.fillRect(0, 0, size, size);
  b.fillStyle = "#808080"; b.fillRect(0, 0, size, size);
  let s = 12345;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // two tones of the camouflage
  g.fillStyle = l.panel;
  for (let i = 0; i < 16; i++) {
    g.beginPath();
    const x = random() * size, y = random() * size;
    for (let k = 0; k < 9; k++) { const a = (k / 9) * 6.283, r = 30 + random() * 110; g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.6); }
    g.globalAlpha = 0.7; g.fill(); g.globalAlpha = 1;
  }
  for (let i = 0; i < 260; i++) { g.fillStyle = random() < 0.5 ? "#000" : "#fff"; g.globalAlpha = 0.035; g.fillRect(random() * size, random() * size, 20 + random() * 70, 14 + random() * 50); }
  g.globalAlpha = 1;
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    for (const [ctx, style, w] of [[g, "rgba(12,16,22,0.55)", 1.6], [b, "#303030", 2.2]] as const) { ctx.strokeStyle = style; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); }
  };
  for (let y = 40; y < size; y += 58 + random() * 30) {
    line(0, y, size, y + (random() - 0.5) * 8);
    for (let x = random() * 90; x < size; x += 70 + random() * 120) line(x, y, x + (random() - 0.5) * 20, y + 70);
    g.fillStyle = "rgba(10,12,18,0.4)";
    for (let x = 6; x < size; x += 13) g.fillRect(x, y + 4, 1.6, 1.6);
  }
  // hatches
  for (let i = 0; i < 70; i++) {
    const x = random() * size, y = random() * size, w = 14 + random() * 40, h = 10 + random() * 30;
    line(x, y, x + w, y); line(x + w, y, x + w, y + h); line(x + w, y + h, x, y + h); line(x, y + h, x, y);
  }
  // soot and wear running backwards
  for (let i = 0; i < 200; i++) {
    const x = random() * size, y = random() * size, len = 20 + random() * 90;
    const grad = g.createLinearGradient(x, y + len, x, y);
    grad.addColorStop(0, "rgba(20,18,16,0)"); grad.addColorStop(1, "rgba(20,18,16,0.14)");
    g.fillStyle = grad; g.fillRect(x, y, 1 + random() * 4, len);
  }
  // stripes across the wing tips and a band behind the radome, seen from above
  g.fillStyle = l.accent;
  const u = (m: number) => (m / 19 + 0.5) * size, v = (m: number) => (0.5 - m / 19) * size;
  for (const s2 of [-1, 1]) g.fillRect(u(s2 * 5.7) - 22, v(1), 44, v(-6) - v(1));
  g.fillRect(u(-1.1), v(6.9), u(1.1) - u(-1.1), 16);
  const map = new THREE.CanvasTexture(color), bump = new THREE.CanvasTexture(relief);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = bump.anisotropy = 8;
  return { map, bump };
}

export interface Shared { dark: Any; metal: Any; glass: Any; seat: Any; flameGeometry: Any; flame: () => Any; dispose(): void }
export function sharedParts(): Shared {
  const dark = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.75, metalness: 0.3, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ color: 0x6d6258, roughness: 0.38, metalness: 0.95, side: THREE.DoubleSide, envMapIntensity: 1.2 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x241c0c, roughness: 0.04, metalness: 0.85, envMapIntensity: 2.4, transparent: true, opacity: 0.82, clearcoat: 1 });
  const seat = new THREE.MeshStandardMaterial({ color: 0x20231f, roughness: 0.8 });
  const flameGeometry = new THREE.CylinderGeometry(0.5, 0.06, 1, 20, 24, true);
  flameGeometry.rotateX(Math.PI / 2); flameGeometry.translate(0, 0, -0.5);
  const flame = () => new THREE.ShaderMaterial({
    uniforms: { uPower: { value: 0 }, uTime: { value: 0 }, uHot: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `varying float vAlong; varying vec3 vN; varying vec3 vView; void main() { vAlong = -position.z; vec4 m = modelViewMatrix * vec4(position, 1.0); vView = -m.xyz; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * m; }`,
    fragmentShader: `uniform float uPower, uTime, uHot; varying float vAlong; varying vec3 vN, vView;
      void main() {
        float face = abs(dot(normalize(vN), normalize(vView)));
        float fade = pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.6) * pow(face, 1.5);
        // the standing shock rings of a burner at full power
        float rings = pow(0.5 + 0.5 * cos(vAlong * 34.0 - 0.6), 6.0) * uHot * (1.0 - vAlong);
        float flicker = 0.9 + 0.1 * sin(uTime * 71.0 + vAlong * 17.0) * sin(uTime * 43.0);
        vec3 col = mix(vec3(1.0, 0.36, 0.1), vec3(0.32, 0.48, 1.0), smoothstep(0.05, 0.55, vAlong) * uHot);
        col = mix(col, vec3(1.0, 0.86, 0.72), clamp(rings + (1.0 - smoothstep(0.0, 0.16, vAlong)) * 0.7, 0.0, 1.0));
        gl_FragColor = vec4(col * (1.4 + rings * 3.5) * fade * flicker * uPower * 3.2, 1.0);
      }`,
  });
  return { dark, metal, glass, seat, flameGeometry, flame, dispose() { for (const x of [dark, metal, glass, seat, flameGeometry]) x.dispose(); } };
}

export interface Fighter {
  group: Any; cockpitHidden: Any[]; nozzles: Any[]; tips: Any[];
  /** stick and throttle, shown on the surfaces and the burners */
  animate(steer: number, climb: number, brake: boolean, throttle: number, boost: boolean, time: number): void;
  dispose(): void;
}

export function fighter(livery: Livery, shared: Shared): Fighter {
  const textures = skin(livery);
  const paint = new THREE.MeshStandardMaterial({ map: textures.map, bumpMap: textures.bump, bumpScale: 1.4, roughness: 0.46, metalness: 0.5, envMapIntensity: 0.85 });
  const body = new Mesher(), dark = new Mesher(), metal = new Mesher(), seat = new Mesher();
  const M = () => new THREE.Matrix4();
  // fuselage with its chined nose, the spine behind the canopy
  body.add(loft([
    [9.6, 0.02, 0.02, 0.02], [9.0, 0.17, 0.13, 0.02], [8.0, 0.36, 0.28, 0.03], [6.6, 0.56, 0.45, 0.04, 1.8], [5.0, 0.74, 0.56, 0.06, 1.7], [3.4, 0.92, 0.6, 0.06, 1.8],
    [1.6, 1.2, 0.64, 0.02, 2.4], [-0.6, 1.35, 0.6, 0, 3], [-3.2, 1.25, 0.52, 0.02, 3], [-5.6, 0.85, 0.42, 0.02, 2.6], [-8.0, 0.3, 0.2, 0.06], [-9.3, 0.06, 0.06, 0.08],
  ]));
  body.add(loft([[3.6, 0.3, 0.2, 0.55], [1.4, 0.55, 0.5, 0.45], [-1.5, 0.5, 0.42, 0.34], [-4.8, 0.3, 0.2, 0.3], [-6.8, 0.04, 0.04, 0.25]], 18));
  for (const s of [-1, 1]) {
    // intake and engine trunk
    body.add(loft([[3.0, 0.6, 0.56, -0.32, 6, s * 1.24], [1.2, 0.68, 0.62, -0.3, 5, s * 1.22], [-1.5, 0.7, 0.6, -0.22, 3.4, s * 1.08], [-5.0, 0.72, 0.62, -0.1, 2.4, s * 0.86], [-7.4, 0.64, 0.62, -0.05, 2, s * 0.82]], 24, false));
    dark.add(new THREE.PlaneGeometry(1.02, 0.94), M().makeTranslation(s * 1.24, -0.32, 2.45));
    dark.add(loft([[3.02, 0.56, 0.52, -0.32, 6, s * 1.24], [2.4, 0.5, 0.46, -0.32, 6, s * 1.24]], 24, false));
    // nozzle petals and the dark throat behind them
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const petal = new THREE.BoxGeometry(0.26, 0.04, 1.15);
      petal.translate(0, 0, -0.57); petal.rotateX(0.13); petal.translate(0, 0.62, 0); petal.rotateZ(a);
      metal.add(petal, M().makeTranslation(s * 0.82, -0.05, -7.3));
    }
    metal.add(loft([[-7.2, 0.65, 0.65, -0.05, 2, s * 0.82], [-7.75, 0.56, 0.56, -0.05, 2, s * 0.82]], 24, false));
    dark.add(new THREE.CircleGeometry(0.55, 20), M().makeRotationY(Math.PI).setPosition(s * 0.82, -0.05, -7.55));
    // strakes running forward from the wing root, then the wing
    body.add(blade([5.6, 1.6], [0.6, -0.4], 0.55, 1.95, 0.1, 0.05, s), M().makeTranslation(0, 0.12, 0));
    body.add(blade([2.0, -4.3], [-2.9, -4.7], 1.5, 6.5, 0.34, 0.08, s), M().makeTranslation(0, 0.04, 0));
    // wing tip rail and missile, missiles under the wing
    for (const [x, y, z] of [[6.62, 0.04, -3.6], [4.3, -0.42, -2.6], [3.0, -0.44, -2.2]]) {
      body.add(new THREE.BoxGeometry(0.11, 0.16, 2.2), M().makeTranslation(s * x, y + 0.02, z));
      metal.add(loft([[z + 1.9, 0.02, 0.02, y - 0.14, 2, s * x], [z + 1.5, 0.11, 0.11, y - 0.14, 2, s * x], [z - 1.3, 0.11, 0.11, y - 0.14, 2, s * x]], 10));
      for (const a of [0.785, -0.785]) { const fin = new THREE.BoxGeometry(0.5, 0.015, 0.3); fin.rotateZ(a); metal.add(fin, M().makeTranslation(s * x, y - 0.14, z - 1.15)); }
    }
    // fin, standing a little outwards
    const fin = blade([-3.2, -7.2], [-6.5, -7.7], 0, 3.0, 0.2, 0.07, 1);
    fin.rotateZ(Math.PI / 2 - s * 0.36);
    body.add(fin, M().makeTranslation(s * 1.42, 0.3, 0));
  }
  // cockpit: tub, seat and the pilot's helmet under the glass
  dark.add(new THREE.BoxGeometry(0.9, 0.1, 2.6), M().makeTranslation(0, 0.6, 4.1));
  seat.add(new THREE.BoxGeometry(0.5, 0.75, 0.22), M().makeRotationX(-0.22).setPosition(0, 0.86, 3.35));
  seat.add(new THREE.SphereGeometry(0.21, 16, 12), M().makeTranslation(0, 1.18, 3.55));
  seat.add(new THREE.BoxGeometry(0.62, 0.34, 0.34), M().makeTranslation(0, 0.78, 3.6));

  const group = new THREE.Group();
  const geometry: Any[] = [];
  const mesh = (m: Mesher, material: Any, shadow = true) => {
    const g = m.build(); geometry.push(g);
    const x = new THREE.Mesh(g, material); x.castShadow = shadow; x.receiveShadow = shadow; group.add(x);
    return x;
  };
  mesh(body, paint);
  mesh(dark, shared.dark, false); mesh(metal, shared.metal); const seatMesh = mesh(seat, shared.seat, false);
  const canopyGeometry = loft([[6.3, 0.03, 0.03, 0.55], [5.6, 0.36, 0.34, 0.6], [4.6, 0.55, 0.68, 0.58], [3.4, 0.55, 0.72, 0.56], [2.4, 0.4, 0.5, 0.55], [1.5, 0.08, 0.1, 0.6]], 24);
  geometry.push(canopyGeometry);
  const canopy = new THREE.Mesh(canopyGeometry, shared.glass);
  group.add(canopy);
  // the frame hoop of the canopy
  const hoop = new THREE.TorusGeometry(0.555, 0.028, 6, 24, Math.PI);
  hoop.scale(1, 1.3, 1); hoop.translate(0, 0.57, 4.7); geometry.push(hoop);
  const frame = new THREE.Mesh(hoop, shared.dark);
  group.add(frame);

  /** a hinged surface: built about its hinge so it can turn */
  const surface = (x: number, y: number, z: number, shape: Any) => {
    const g = new Mesher().add(shape).build(); geometry.push(g);
    const holder = new THREE.Group(), hinge = new THREE.Mesh(g, paint);
    holder.position.set(x, y, z); holder.add(hinge); hinge.castShadow = true; group.add(holder);
    return hinge;
  };
  const sides = [-1, 1].map((s) => {
    const flap = surface(0, 0.04, -4.42, blade([0.05, -0.75], [-0.1, -0.7], 1.6, 3.9, 0.1, 0.07, s));
    const aileron = surface(0, 0.04, -4.62, blade([0.06, -0.62], [-0.05, -0.5], 4.05, 6.4, 0.07, 0.05, s));
    const tail = surface(s * 1.35, -0.05, -6.9, blade([1.0, -1.7], [-1.35, -2.05], 0, 2.5, 0.16, 0.05, s));
    const rudderShape = blade([0.1, -0.7], [-0.05, -0.55], 0.25, 2.5, 0.08, 0.05, 1);
    rudderShape.rotateZ(Math.PI / 2 - s * 0.36);
    const rudder = surface(s * 1.42, 0.3, -7.25, rudderShape);
    return { s, flap, aileron, tail, rudder };
  });
  const flames = [-1, 1].map((s) => {
    const outer = new THREE.Mesh(shared.flameGeometry, shared.flame()), core = new THREE.Mesh(shared.flameGeometry, shared.flame());
    for (const f of [outer, core]) { f.position.set(s * 0.82, -0.05, -7.7); f.renderOrder = 5; f.frustumCulled = false; group.add(f); }
    return { outer, core };
  });
  const own: Any[] = [paint, textures.map, textures.bump];
  const lamp = (color: number, x: number, y: number, z: number) => {
    const g = new THREE.SphereGeometry(0.07, 8, 6), m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(6) });
    geometry.push(g); own.push(m);
    const l = new THREE.Mesh(g, m); l.position.set(x, y, z); group.add(l);
    return l;
  };
  lamp(0xff2010, 6.68, 0.06, -3.1); lamp(0x20ff60, -6.68, 0.06, -3.1);
  const strobe = lamp(0xffffff, 0, 0.45, -8.6);
  const marker = (x: number, y: number, z: number) => { const o = new THREE.Object3D(); o.position.set(x, y, z); group.add(o); return o; };
  const nozzles = [-1, 1].map((s) => marker(s * 0.82, -0.05, -8.4));
  const tips = [-1, 1].map((s) => marker(s * 6.55, 0.02, -4.5));

  let roll = 0, pitch = 0, power = 0.5;
  return {
    group, cockpitHidden: [canopy, seatMesh, frame], nozzles, tips,
    animate(steer, climb, brake, throttle, boost, time) {
      roll += (steer - roll) * 0.2; pitch += (climb - pitch) * 0.2;
      power += ((boost ? 1 : brake ? 0.15 : throttle) - power) * 0.12;
      for (const p of sides) {
        p.aileron.rotation.x = p.s * roll * 0.36;
        p.flap.rotation.x = brake ? -0.6 : p.s * roll * 0.1;
        p.tail.rotation.x = -pitch * 0.3 + p.s * roll * 0.1;
        p.rudder.rotation.y = -roll * 0.16 + (brake ? p.s * 0.4 : 0);
      }
      const hot = Math.max(0, (power - 0.55) / 0.45);
      for (const f of flames) for (const [m, r, len, k] of [[f.outer, 1.08, 2.0 + hot * 5.2, 0.34 + hot * 0.42], [f.core, 0.62, 1.2 + hot * 3.0, 0.5 + hot * 0.7]] as const) {
        m.scale.set(r, r, len);
        m.material.uniforms.uPower.value = k * Math.min(1, power * 1.8);
        m.material.uniforms.uHot.value = hot;
        m.material.uniforms.uTime.value = time;
      }
      strobe.visible = time % 1.3 < 0.07;
    },
    dispose() {
      for (const g of geometry) g.dispose();
      for (const o of own) o.dispose();
      for (const f of flames) { f.outer.material.dispose(); f.core.material.dispose(); }
    },
  };
}
