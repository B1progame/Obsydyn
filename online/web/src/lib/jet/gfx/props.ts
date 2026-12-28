// What stands in the landscape: the two bridges, rock needles, forests, houses with their lights, the gates.
import * as THREE from "three";
import { archY, centre, ground, noise, profile, stacks, BRIDGE_A, BRIDGE_B, DECK_A, DECK_B, TOWER_AT, type Gate } from "../course";
import type { Any, Conditions } from "./env";

const paint = (color: number, roughness = 0.55, metalness = 0.35, extra: Any = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

/** many boxes of one material in one draw */
function boxes(material: Any, list: [number, number, number, number, number, number, number?, number?][]): Any {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), material, list.length), o = new THREE.Object3D();
  list.forEach(([x, y, z, w, h, d, rz = 0, ry = 0], i) => { o.position.set(x, y, z); o.scale.set(w, h, d); o.rotation.set(0, ry, rz); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); });
  mesh.computeBoundingSphere();
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
/** a beam from one point to another, in the plane across the course or along it */
const strut = (x0: number, y0: number, x1: number, y1: number, z: number, thick: number): [number, number, number, number, number, number, number] =>
  [(x0 + x1) / 2, (y0 + y1) / 2, z, Math.hypot(x1 - x0, y1 - y0), thick, thick, Math.atan2(y1 - y0, x1 - x0)];
const tube = (points: number[][], radius: number, material: Any) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), points.length * 3, radius, 6), material);

export function bridges(course: number, c: Conditions): Any {
  const group = new THREE.Group();
  const red = paint(0x8e3a2a, 0.5, 0.45), grey = paint(0x474c55, 0.6, 0.5), road = paint(0x17181b, 0.9, 0.05), stone = paint(0x6f6a62, 0.95, 0);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.62, 0.28).multiplyScalar(c.night ? 9 : c.storm ? 3 : 1.2) });
  const lights: [number, number, number, number, number, number][] = [];
  { // the suspension bridge
    const x = centre(course, BRIDGE_A), z = BRIDGE_A, list: Parameters<typeof boxes>[1] = [], piers: Parameters<typeof boxes>[1] = [], dark: Parameters<typeof boxes>[1] = [];
    for (const s of [-1, 1]) {
      const tx = x + s * TOWER_AT;
      for (const leg of [-15, 15]) { list.push([tx, 68, z + leg, 9, 136, 9], [tx, 165, z + leg, 7, 62, 7]); }
      for (const [y, h] of [[DECK_A - 9, 9], [118, 6], [152, 5], [194, 7]]) list.push([tx, y, z, 8, h, 38]);
      piers.push([tx, -14, z, 26, 52, 52], [x + s * 690, 30, z, 70, 100, 56]);
    }
    dark.push([x, DECK_A + 1, z, 1400, 3, 24]);
    list.push([x, DECK_A - 3, z - 12.5, 1400, 5, 1.6], [x, DECK_A - 3, z + 12.5, 1400, 5, 1.6], [x, DECK_A + 4, z - 12, 1400, 0.6, 0.6], [x, DECK_A + 4, z + 12, 1400, 0.6, 0.6]);
    for (let u = -686; u < 690; u += 14) {
      for (const side of [-11.5, 11.5]) { list.push([x + u, DECK_A - 3, z + side, 0.8, 6, 0.8], strut(x + u, DECK_A - 5.5, x + u + 14, DECK_A - 0.5, z + side, 0.7)); }
      list.push([x + u, DECK_A - 5.8, z, 0.8, 0.8, 24]);
    }
    for (let u = -672; u <= 672; u += 56) lights.push([x + u, DECK_A + 9, z - 11, 1, 1, 1], [x + u, DECK_A + 9, z + 11, 1, 1, 1]);
    for (const leg of [-12, 12]) {
      const at = (u: number) => (Math.abs(u) <= TOWER_AT ? DECK_A + 12 + (196 - DECK_A - 12) * (u / TOWER_AT) ** 2 : 196 - (196 - DECK_A - 3) * ((Math.abs(u) - TOWER_AT) / (690 - TOWER_AT)) ** 0.8);
      const pts: number[][] = [];
      for (let u = -690; u <= 690; u += 23) pts.push([x + u, at(u), z + leg]);
      group.add(tube(pts, 1.25, red));
      for (let u = -672; u <= 672; u += 14) { const top = at(u); if (top > DECK_A + 4 && Math.abs(Math.abs(u) - TOWER_AT) > 9) list.push([x + u, (top + DECK_A) / 2, z + leg, 0.42, top - DECK_A, 0.42]); }
    }
    for (const s of [-1, 1]) lights.push([x + s * TOWER_AT, 201, z - 15, 2.4, 2.4, 2.4], [x + s * TOWER_AT, 201, z + 15, 2.4, 2.4, 2.4]);
    group.add(boxes(red, list), boxes(stone, piers), boxes(road, dark));
  }
  { // the arch over the river
    const x = centre(course, BRIDGE_B), z = BRIDGE_B, list: Parameters<typeof boxes>[1] = [];
    for (const leg of [-7, 7]) {
      const top: number[][] = [], low: number[][] = [];
      for (let u = -186; u <= 186; u += 12) { low.push([x + u, archY(u) - 6, z + leg]); top.push([x + u, archY(u) + 2, z + leg]); }
      group.add(tube(low, 1.7, grey), tube(top, 1.3, grey));
      for (let u = -174; u < 174; u += 12) {
        list.push([x + u, archY(u) - 2, z + leg, 0.9, 9, 0.9], strut(x + u, archY(u) - 6, x + u + 12, archY(u + 12) + 2, z + leg, 0.8));
        const h = DECK_B - archY(u) - 2;
        if (h > 3 && u % 24 === -174 % 24) list.push([x + u, DECK_B - h / 2, z + leg, 2, h, 2]);
      }
    }
    for (let u = -168; u <= 168; u += 24) list.push([x + u, archY(u) - 6, z, 1, 1, 15]);
    list.push([x, DECK_B - 3, z - 8, 700, 3.4, 1.2], [x, DECK_B - 3, z + 8, 700, 3.4, 1.2], [x, DECK_B + 4, z - 8.4, 700, 0.5, 0.5], [x, DECK_B + 4, z + 8.4, 700, 0.5, 0.5]);
    for (let u = -336; u <= 336; u += 42) lights.push([x + u, DECK_B + 7, z - 7, 0.9, 0.9, 0.9]);
    group.add(boxes(grey, list), boxes(road, [[x, DECK_B, z, 700, 2.4, 17]]));
  }
  const l = boxes(lamp, lights); l.castShadow = l.receiveShadow = false;
  group.add(l);
  return group;
}

/** rock needles, built of the same stuff and coloured by the same shader as the land */
export function rocks(course: number, material: Any): Any {
  const pos: number[] = [], nor: number[] = [], sun: number[] = [];
  stacks(course).forEach((s, n) => {
    const g = new THREE.CylinderGeometry(0.42, 1, 1, 22, 18, false), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(z, x), cx = Math.cos(a) * 2.1, cz = Math.sin(a) * 2.1;
      // buttresses, ledges and a broken top
      const k = 1 + noise(cx + n * 7.1, cz + y * 2.2) * 0.34 + noise(cx * 2.7 + y * 3, cz * 2.7 + n) * 0.2 + noise(y * 13 + n, a * 2) * 0.13 + noise(a * 9, y * 24 + n) * 0.07;
      p.setXYZ(i, x * k, y + (y > 0.49 ? noise(x * 4 + n, z * 4) * 0.13 : 0), z * k);
    }
    g.scale(s.r, s.top + 12, s.r); g.rotateY(n * 2.3); g.translate(s.x, s.top / 2 - 6, s.z);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    const fp = flat.attributes.position, fn = flat.attributes.normal;
    for (let i = 0; i < fp.count; i++) { pos.push(fp.getX(i), fp.getY(i), fp.getZ(i)); nor.push(fn.getX(i), fn.getY(i), fn.getZ(i)); sun.push(1, Math.min(1, 0.5 + Math.max(0, fp.getY(i)) / 60)); }
    g.dispose(); flat.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("aSun", new THREE.Float32BufferAttribute(sun, 2));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.castShadow = mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  return group;
}

/** one conifer: ragged skirts of boughs, darker underneath than at their tips */
function conifer(): Any {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], around = 11;
  const tiers: [number, number, number][] = [[0.3, 0.1, 0.3], [0.265, 0.24, 0.29], [0.215, 0.4, 0.27], [0.165, 0.55, 0.25], [0.115, 0.69, 0.2], [0.07, 0.82, 0.18]];
  tiers.forEach(([r, y, h], t) => {
    const rim = Array.from({ length: around }, (_, i) => { const a = (i / around) * Math.PI * 2 + t * 1.7, k = i % 2 ? 0.66 : 1.08; return [Math.cos(a) * r * k, y + (i % 2 ? 0.05 : -0.015), Math.sin(a) * r * k]; });
    for (let i = 0; i < around; i++) {
      const p = rim[i], q = rim[(i + 1) % around];
      for (const [v, shade] of [[p, i % 2 ? 0.75 : 1.25], [[0, y + h, 0], 0.55], [q, (i + 1) % around % 2 ? 0.75 : 1.25]] as [number[], number][]) {
        pos.push(v[0], v[1], v[2]);
        const out = Math.hypot(v[0], v[2]) || 1;
        nor.push((v[0] / out) * 0.7, 0.62, (v[2] / out) * 0.7);
        const k = shade * (0.7 + y * 0.55);
        col.push(k, k, k);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export function forest(course: number, sun: readonly number[], density: number): { group: Any; chunks: { z: number; mesh: Any }[] } {
  const group = new THREE.Group(), chunks: { z: number; mesh: Any }[] = [];
  const geometry = conifer(), material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.9, side: THREE.DoubleSide });
  const o = new THREE.Object3D(), tint = new THREE.Color();
  let s = 4711 + course;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let z0 = 4800; z0 < 26800; z0 += 500) {
    const matrices: Any[] = [], colors: Any[] = [];
    const inland = z0 > 13000 && z0 < 18500;
    for (let i = 0; i < 3400 * density; i++) {
      const z = z0 + random() * 500, p = profile(z), u = (random() * 2 - 1) * (inland ? 900 : p.w + 420), x = centre(course, z) + u;
      // woods come in patches
      const patch = noise(x / 210, z / 210) + noise(x / 61, z / 61) * 0.45;
      if (patch < (inland ? 0.06 : -0.02)) continue;
      const y = ground(course, x, z, 4);
      if (y < 4 || y > 250 + noise(x / 90, z / 90) * 40) continue;
      if (Math.abs(y - ground(course, x + 7, z, 3)) > 7 || Math.abs(y - ground(course, x, z + 7, 3)) > 7) continue;
      const tall = 11 + random() * 13 * (0.6 + Math.max(0, patch));
      o.position.set(x, y - 1, z); o.scale.set(tall * (0.8 + random() * 0.4), tall, tall * (0.8 + random() * 0.4)); o.rotation.set(0, random() * 6.3, 0); o.updateMatrix();
      matrices.push(o.matrix.clone());
      let lit = 1;
      for (const t of [40, 120, 320]) if (ground(course, x + sun[0] * t, z + sun[2] * t, 3) > y + 10 + sun[1] * t) lit = 0.45;
      const warm = random();
      colors.push(tint.setRGB((0.026 + warm * warm * 0.085) * lit, (0.066 + warm * 0.042) * lit, (0.028 + 0.012 * random()) * lit).clone());
    }
    if (!matrices.length) continue;
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    matrices.forEach((m, i) => { mesh.setMatrixAt(i, m); mesh.setColorAt(i, colors[i]); });
    mesh.computeBoundingSphere();
    group.add(mesh); chunks.push({ z: z0 + 250, mesh });
  }
  return { group, chunks };
}

/** walls with windows, the lit ones picked by a fixed rule */
function windows(): [Any, Any] {
  const make = (lit: boolean) => {
    const c = document.createElement("canvas"); c.width = c.height = 128;
    const g = c.getContext("2d")!;
    g.fillStyle = lit ? "#000" : "#9a948a"; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const k = (x * 31 + y * 17 + x * y * 7) % 13;
      g.fillStyle = lit ? (k < 4 ? (k === 0 ? "#cfe0ff" : "#ffbf6a") : "#000") : "#2c3440";
      g.fillRect(x * 16 + 4, y * 16 + 4, 8, 9);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
    return t;
  };
  return [make(false), make(true)];
}

export function towns(course: number, c: Conditions): Any {
  const group = new THREE.Group(), [day, lit] = windows();
  const wall = new THREE.MeshStandardMaterial({ map: day, roughness: 0.8, metalness: 0.05, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: c.night ? 3.2 : c.storm ? 0.9 : 0.05 });
  const roof = new THREE.MeshStandardMaterial({ color: 0x63332a, roughness: 0.8, flatShading: true });
  const houses: Parameters<typeof boxes>[1] = [], roofs: Parameters<typeof boxes>[1] = [], lamps: Parameters<typeof boxes>[1] = [];
  let s = 991 + course;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // [where along, how far off the middle, spread, how many, how tall]
  for (const [z, off, spread, many, tall] of [[6400, 420, 260, 170, 26], [8600, -420, 200, 110, 20], [15000, -330, 220, 90, 9], [16500, 380, 280, 150, 10], [17300, -520, 200, 80, 9], [25600, 560, 300, 130, 16]]) {
    let placed = 0;
    for (let i = 0; i < many * 3 && placed < many; i++) {
      const at = z + (random() - 0.5) * spread * 2.6, x = centre(course, at) + off + (random() - 0.5) * spread * 1.6;
      const y = ground(course, x, at, 4);
      if (y < 3 || y > 260 || Math.abs(y - ground(course, x + 10, at, 3)) > 6) continue;
      placed++;
      const w = 8 + random() * 9, h = 4 + random() * random() * tall * 0.8, d = 8 + random() * 9, turn = Math.floor(random() * 4) * 0.4;
      houses.push([x, y + h / 2 - 1, at, w, h, d, 0, turn]);
      roofs.push([x, y + h - 1 + (h < 16 ? 2.2 : 0.4), at, w + 1.2, h < 16 ? 4.4 : 1, d + 1.2, 0, turn]);
      if (random() < 0.8) lamps.push([x + w, y + 4, at + d, 1.1, 1.1, 1.1]);
    }
  }
  if (houses.length) {
    const walls = boxes(wall, houses), tone = new THREE.Color();
    const tints = [0xffffff, 0xf2dcc0, 0xd9c3a5, 0xc9d0d6, 0xe8b99a, 0xb9a894];
    houses.forEach((_, i) => walls.setColorAt(i, tone.set(tints[(i * 7) % tints.length])));
    const gable = new THREE.ConeGeometry(0.7071, 1, 4);
    gable.rotateY(Math.PI / 4);
    const tops = boxes(roof, roofs);
    tops.geometry.dispose(); tops.geometry = gable;
    group.add(walls, tops);
  }
  if (c.night || c.storm) {
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.55, 0.2).multiplyScalar(c.night ? 14 : 4) });
    // street lamps along the shore road
    for (let z = 5300; z < 8100; z += 46) { const x = centre(course, z) + profile(z).w + 26; const y = ground(course, x, z, 4); if (y > 1) lamps.push([x, y + 6, z, 1.2, 1.2, 1.2]); }
    const m = boxes(glow, lamps); m.castShadow = m.receiveShadow = false;
    group.add(m);
  }
  return group;
}

export function gateRings(list: Gate[]): { group: Any; update(next: number, time: number, passed: boolean[], eye: number, night: boolean): void } {
  const group = new THREE.Group();
  const ring = new THREE.TorusGeometry(1, 0.011, 6, 72), mark = new THREE.BoxGeometry(0.11, 0.022, 0.022);
  const rings = list.map((g) => {
    const material = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    const node = new THREE.Group();
    node.add(new THREE.Mesh(ring, material));
    for (let k = 0; k < 4; k++) { const m = new THREE.Mesh(mark, material); const a = (k * Math.PI) / 2; m.position.set(Math.cos(a) * 1.09, Math.sin(a) * 1.09, 0); m.rotation.z = a; node.add(m); }
    node.position.set(g.x, g.y, g.z); node.scale.setScalar(g.r);
    group.add(node);
    return { node, material };
  });
  return {
    group,
    update(next, time, passed, eye, night) {
      rings.forEach((r, i) => {
        r.node.visible = i >= next - 1 && i < next + 5;
        if (!r.node.visible) return;
        if (i < next) { r.material.color.setRGB(passed[i] ? 0.4 : 3, passed[i] ? 2.6 : 0.35, passed[i] ? 1.8 : 0.2); r.material.opacity = 0.3; }
        else {
          const first = i === next, k = first ? 2.3 + Math.sin(time * 4) * 0.5 : 0.8;
          r.material.color.setRGB(k * (first ? 0.55 : 0.6), k * 0.85, k * 1.15); r.material.opacity = first ? 0.95 : 0.45 - (i - next) * 0.07;
          if (night) r.material.color.multiplyScalar(0.55);
        }
        // one that is about to be flown through gets out of the way of the lens
        r.material.opacity *= Math.max(0, Math.min(1, (list[i].z - eye - 6) / 60));
      });
    },
  };
}

