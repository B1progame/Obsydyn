// Smoke, fire, spray, tracers, flares, wing tip trails and rain.
import * as THREE from "three";
import type { Any, Uniforms } from "./env";

export interface Puff { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; size: number; grow?: number; life: number; r: number; g: number; b: number; a: number; drag?: number; fall?: number; stretch?: number }

/** billboards from a fixed pool: one draw for all of them */
export function particles(u: Uniforms, max: number, additive: boolean) {
  const base = new THREE.PlaneGeometry(2, 2), geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index; geometry.setAttribute("position", base.attributes.position);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), tone = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4), axis = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  for (const a of [at, tone, axis]) a.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("iAt", at); geometry.setAttribute("iTone", tone); geometry.setAttribute("iAxis", axis);
  const material = new THREE.ShaderMaterial({
    uniforms: { uNoise: u.uNoise }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    vertexShader: `attribute vec4 iAt, iTone, iAxis; varying vec2 vUv; varying vec4 vTone; varying float vSeed, vLine;
      void main() {
        vUv = position.xy; vTone = iTone; vSeed = iAxis.w;
        vec4 m = viewMatrix * vec4(iAt.xyz, 1.0);
        vec3 along = (viewMatrix * vec4(iAxis.xyz, 0.0)).xyz;
        vLine = dot(iAxis.xyz, iAxis.xyz) > 0.0 ? 1.0 : 0.0;
        if (vLine > 0.5) {
          vec3 side = normalize(cross(along, m.xyz));
          m.xyz += along * position.x + side * position.y * iAt.w;
        } else {
          float c = cos(vSeed * 6.283), s = sin(vSeed * 6.283);
          m.xy += mat2(c, s, -s, c) * position.xy * iAt.w;
        }
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: `uniform sampler2D uNoise; varying vec2 vUv; varying vec4 vTone; varying float vSeed, vLine;
      void main() {
        float a;
        if (vLine > 0.5) a = pow(max(0.0, 1.0 - abs(vUv.y)), 2.0) * smoothstep(1.0, 0.4, abs(vUv.x));
        else {
          float r = length(vUv);
          float n = texture2D(uNoise, vUv * 0.23 + vSeed).g;
          a = smoothstep(1.0, 0.15, r + (n - 0.5) * 0.9);
        }
        if (a * vTone.a < 0.003) discard;
        gl_FragColor = vec4(vTone.rgb, a * vTone.a);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 4;
  const live: (Puff & { age: number; seed: number; ax: number; ay: number; az: number })[] = [];
  let n = 0;
  return {
    mesh,
    add(p: Puff, axis_?: [number, number, number]) {
      if (live.length >= max) live.shift();
      live.push({ ...p, age: 0, seed: (n = (n + 0.618034) % 1), ax: axis_?.[0] ?? 0, ay: axis_?.[1] ?? 0, az: axis_?.[2] ?? 0 });
    },
    update(dt: number) {
      let count = 0;
      for (let i = 0; i < live.length; i++) {
        const p = live[i];
        p.age += dt;
        if (p.age >= p.life) continue;
        const k = 1 - (p.drag ?? 0) * dt;
        p.vx = (p.vx ?? 0) * k; p.vy = (p.vy ?? 0) * k - (p.fall ?? 0) * dt; p.vz = (p.vz ?? 0) * k;
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const t = p.age / p.life;
        at.array.set([p.x, p.y, p.z, p.size + (p.grow ?? 0) * p.age], count * 4);
        tone.array.set([p.r, p.g, p.b, p.a * Math.min(1, p.age * 12 + 0.25) * (1 - t * t)], count * 4);
        axis.array.set([p.ax, p.ay, p.az, p.seed], count * 4);
        live[count++] = p;
      }
      live.length = count;
      geometry.instanceCount = count;
      at.needsUpdate = tone.needsUpdate = axis.needsUpdate = true;
    },
    clear() { live.length = 0; geometry.instanceCount = 0; },
    dispose() { geometry.dispose(); material.dispose(); base.dispose(); },
  };
}

/** the thread a wing tip draws through damp air */
export function trail(length = 20) {
  const geometry = new THREE.BufferGeometry(), pos = new Float32Array(length * 6), alpha = new Float32Array(length * 2), idx: number[] = [];
  for (let i = 0; i < length - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
  geometry.setIndex(idx);
  const material = new THREE.ShaderMaterial({
    uniforms: { uTone: { value: new THREE.Vector3(1, 1, 1) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `attribute float aAlpha; varying float vA; void main() { vA = aAlpha; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uTone; varying float vA; void main() { gl_FragColor = vec4(uTone, vA); }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 3;
  const points: { x: number; y: number; z: number; a: number }[] = [];
  return {
    mesh,
    push(x: number, y: number, z: number, a: number, camera: Any) {
      points.unshift({ x, y, z, a });
      if (points.length > length) points.pop();
      for (let i = 0; i < length; i++) {
        const p = points[Math.min(i, points.length - 1)], q = points[Math.min(i + 1, points.length - 1)];
        const dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, cx = camera.position.x - p.x, cy = camera.position.y - p.y, cz = camera.position.z - p.z;
        let sx = dy * cz - dz * cy, sy = dz * cx - dx * cz, sz = dx * cy - dy * cx;
        const w = (0.05 + i * 0.008) / (Math.hypot(sx, sy, sz) || 1);
        sx *= w; sy *= w; sz *= w;
        pos.set([p.x + sx, p.y + sy, p.z + sz, p.x - sx, p.y - sy, p.z - sz], i * 6);
        alpha[i * 2] = alpha[i * 2 + 1] = i < points.length - 1 ? p.a * (1 - i / length) : 0;
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.aAlpha.needsUpdate = true;
    },
    clear() { points.length = 0; alpha.fill(0); geometry.attributes.aAlpha.needsUpdate = true; },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

export function rain(count: number) {
  const pos = new Float32Array(count * 6), end = new Float32Array(count * 2);
  let s = 77;
  const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const x = random() * 120, y = random() * 80, z = random() * 160;
    pos.set([x, y, z, x, y, z], i * 6); end[i * 2 + 1] = 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute("aEnd", new THREE.BufferAttribute(end, 1));
  const material = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMove: { value: new THREE.Vector3() }, uFlash: { value: 0 } }, transparent: true, depthWrite: false,
    vertexShader: `uniform float uTime; uniform vec3 uMove; attribute float aEnd; varying float vA;
      void main() {
        vec3 box = vec3(120.0, 80.0, 160.0);
        vec3 p = mod(position + vec3(6.0, -46.0, 0.0) * uTime - cameraPosition, box) - box * 0.5 + cameraPosition;
        // the streak is what the eye sees of the drop's own fall and one's own speed
        p += (vec3(6.0, -46.0, 0.0) - uMove) * aEnd * 0.022;
        vA = (1.0 - aEnd) * smoothstep(3.0, 14.0, distance(p, cameraPosition));
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `uniform float uFlash; varying float vA; void main() { gl_FragColor = vec4(vec3(0.42, 0.5, 0.62) * (1.0 + uFlash * 4.0), vA * 0.34); }`,
  });
  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false; mesh.renderOrder = 6;
  return { mesh, uniforms: material.uniforms, dispose() { geometry.dispose(); material.dispose(); } };
}

/** a forked stroke from the clouds */
export function lightning() {
  const geometry = new THREE.BufferGeometry(), material = new THREE.LineBasicMaterial({ color: new THREE.Color(9, 10, 16), transparent: true });
  const mesh = new THREE.LineSegments(geometry, material);
  mesh.frustumCulled = false; mesh.visible = false;
  return {
    mesh,
    strike(x: number, z: number, seed: number) {
      let s = (seed * 7919) % 2147483646 + 1;
      const random = () => (s = (s * 16807) % 2147483647) / 2147483647 - 0.5;
      const pts: number[] = [];
      const branch = (px: number, py: number, pz: number, steps: number, drop: number, forks: boolean) => {
        for (let i = 0; i < steps && py > 0; i++) {
          const nx = px + random() * 110, ny = py - drop, nz = pz + random() * 60;
          for (const o of [0, 1.6]) pts.push(px + o, py, pz, nx + o, ny, nz);
          if (forks && i > 2 && random() > 0.3) branch(nx, ny, nz, 4, drop * 0.6, false);
          px = nx; py = ny; pz = nz;
        }
      };
      branch(x, 1500, z, 18, 86, true);
      geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
