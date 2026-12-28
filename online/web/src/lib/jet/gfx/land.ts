// The ground: strips of land along the course, their colour made in the shader, their long shadows baked once.
import * as THREE from "three";
import { centre, ground, profile } from "../course";
import type { Any, Conditions, Uniforms } from "./env";

export const Z0 = -3000, Z1 = 30000, CHUNK = 500;

/** distances from the middle of the corridor at which the ground is sampled: close together where one flies */
function columns(coarse: number): number[] {
  const side: number[] = [0];
  for (let u = 0; u < 4200;) { u += (u < 290 ? 11 : u < 620 ? 22 : u < 1300 ? 52 : 190) * coarse; side.push(u); }
  return [...side.slice(1).reverse().map((u) => -u), ...side];
}

export function landMaterial(u: Uniforms, c: Conditions): Any {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0, envMapIntensity: 0.55 });
  m.onBeforeCompile = (shader: Any) => {
    shader.uniforms.uNoise = u.uNoise;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aSun;\nvarying vec2 vSun;\nvarying vec3 vWorld;\nvarying vec3 vUp;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvSun = aSun; vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vUp = normalize(mat3(modelMatrix) * objectNormal);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D uNoise;
        varying vec2 vSun; varying vec3 vWorld; varying vec3 vUp;
        vec4 n4(vec2 p) { return texture2D(uNoise, p); }
        vec3 bumpOf;
        float wetness;
        vec3 landColor() {
          vec3 p = vWorld, up = normalize(vUp);
          float flatness = up.y;
          // rock is read from the side on steep faces, so it does not smear
          vec2 side = abs(up.x) > abs(up.z) ? p.zy : p.xy;
          vec4 big = n4(p.xz * 0.00062), mid = n4(p.xz * 0.0071 + 0.37);
          vec4 rockN = mix(n4(side * 0.0085), n4(p.xz * 0.0085), smoothstep(0.55, 0.85, flatness));
          vec4 fine = mix(n4(side * 0.061), n4(p.xz * 0.061), smoothstep(0.55, 0.85, flatness));
          float wob = big.g * 46.0 + mid.r * 9.0;
          float strata = n4(vec2(p.x * 0.0006, (p.y + wob) * 0.021)).b * 0.7 + rockN.b * 0.3;
          vec3 rock = mix(vec3(0.085, 0.074, 0.068), vec3(0.230, 0.188, 0.152), smoothstep(0.25, 0.8, strata));
          // gullies and buttresses, broad dark and light down the face
          rock *= 0.66 + 0.7 * n4(vec2((side.x + wob) * 0.0046, side.y * 0.0011)).g;
          rock = mix(rock, vec3(0.30, 0.215, 0.145), smoothstep(0.55, 0.8, big.b) * 0.6);
          rock *= 0.62 + rockN.r * 0.78;
          // dark cracks running down
          rock *= 1.0 - 0.45 * smoothstep(0.62, 0.82, n4(vec2(side.x * 0.021, side.y * 0.0033)).a) * (1.0 - flatness);
          vec3 grass = mix(vec3(0.030, 0.060, 0.016), vec3(0.135, 0.125, 0.038), smoothstep(0.3, 0.75, mid.g));
          grass = mix(grass, vec3(0.020, 0.042, 0.018), smoothstep(0.5, 0.68, big.r));
          grass *= 0.75 + fine.g * 0.55;
          // the worked land: fields in a slightly turned grid with hedges between
          float farm = smoothstep(13300.0, 14300.0, p.z) * (1.0 - smoothstep(17300.0, 18100.0, p.z)) * smoothstep(0.93, 0.985, flatness) * (1.0 - smoothstep(34.0, 55.0, p.y));
          if (farm > 0.001) {
            vec2 q = mat2(0.94, -0.34, 0.34, 0.94) * p.xz / vec2(128.0, 186.0);
            q.x += step(1.0, mod(q.y, 2.0)) * 0.5;
            vec2 cell = floor(q), f = fract(q);
            float h = fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5);
            vec3 crop = h < 0.3 ? vec3(0.21, 0.150, 0.042) : h < 0.55 ? vec3(0.055, 0.105, 0.020) : h < 0.72 ? vec3(0.125, 0.072, 0.038) : h < 0.87 ? vec3(0.085, 0.125, 0.028) : vec3(0.165, 0.140, 0.070);
            crop *= 0.86 + 0.22 * sin((h > 0.5 ? f.x : f.y) * 120.0) * 0.5 + fine.r * 0.25;
            float hedge = 1.0 - smoothstep(0.018, 0.04, min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)));
            crop = mix(crop, vec3(0.012, 0.026, 0.010), hedge);
            grass = mix(grass, crop, farm * step(mid.b, 0.72));
          }
          float green = smoothstep(0.72, 0.9, flatness + (mid.b - 0.5) * 0.28) * (1.0 - smoothstep(215.0, 330.0, p.y + big.g * 90.0));
          vec3 col = mix(rock, grass, green);
          // scree under the faces
          col = mix(col, vec3(0.16, 0.14, 0.125) * (0.6 + fine.b), smoothstep(0.6, 0.78, flatness) * (1.0 - green) * smoothstep(0.45, 0.7, mid.a));
          float shore = 1.0 - smoothstep(1.5, 6.0, p.y + mid.r * 3.0);
          col = mix(col, mix(vec3(0.22, 0.175, 0.115), rock, 1.0 - smoothstep(0.7, 0.92, flatness)) * (0.8 + fine.r * 0.35), shore);
          wetness = 1.0 - smoothstep(0.2, 2.6, p.y + fine.g * 1.6);
          col *= 1.0 - wetness * 0.55;
          float snow = smoothstep(285.0, 395.0, p.y + (mid.g - 0.5) * 150.0 + (big.r - 0.5) * 130.0) * smoothstep(0.38, 0.72, flatness + (rockN.g - 0.5) * 0.55);
          col = mix(col, vec3(0.78, 0.81, 0.86) * (0.9 + fine.a * 0.16), snow);
          // relief: the slope of the noise itself bends the light
          float e = 0.012;
          vec2 at = mix(side, p.xz, smoothstep(0.55, 0.85, flatness)) * 0.017;
          float h0 = n4(at).r, hx = n4(at + vec2(e, 0.0)).r, hz = n4(at + vec2(0.0, e)).r;
          vec3 t = normalize(cross(up, vec3(0.0, 0.0, 1.0)) + 1e-4), b = cross(t, up);
          bumpOf = -(t * (hx - h0) + b * (hz - h0)) * mix(15.0, 2.6, snow) * (1.0 - green * 0.6) * (1.0 - smoothstep(600.0, 2600.0, distance(cameraPosition, p)));
          return col;
        }`)
      .replace("#include <map_fragment>", "diffuseColor.rgb = landColor();")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(roughness, 0.35, wetness);")
      .replace("#include <normal_fragment_maps>", "normal = normalize(normal + (viewMatrix * vec4(bumpOf, 0.0)).xyz);")
      .replace("#include <aomap_fragment>", `
        reflectedLight.directDiffuse *= vSun.x; reflectedLight.directSpecular *= vSun.x;
        reflectedLight.indirectDiffuse *= vSun.y; reflectedLight.indirectSpecular *= vSun.y * vSun.y;`);
  };
  m.customProgramCacheKey = () => "jet-land-" + c.night;
  return m;
}

/** how much of the sun and of the open sky a point gets */
function sunAt(course: number, sun: readonly number[], x: number, y: number, z: number): number {
  let lit = 1;
  for (const t of [22, 48, 90, 160, 270, 440, 720, 1150]) {
    const py = y + sun[1] * t;
    if (py > 1500) break;
    const over = ground(course, x + sun[0] * t, z + sun[2] * t, 3) - py;
    if (over > 0) { lit = Math.min(lit, Math.max(0, 1 - over / (t * 0.11 + 3))); if (lit === 0) break; }
  }
  return lit;
}

export function landChunk(course: number, c: Conditions, material: Any, index: number, coarse: number): Any {
  const z0 = Z0 + index * CHUNK, rows = Math.round(CHUNK / (16 * coarse)), dz = CHUNK / rows;
  const us = columns(coarse), cols = us.length;
  // one row more on each side, so that neighbouring strips are lit alike
  const h = new Float32Array((rows + 3) * cols), xs = new Float32Array((rows + 3) * cols);
  for (let r = 0; r < rows + 3; r++) {
    const z = z0 + (r - 1) * dz, p = profile(z), mid = centre(course, z);
    for (let k = 0; k < cols; k++) { xs[r * cols + k] = mid + us[k]; h[r * cols + k] = ground(course, mid + us[k], z, 5, p); }
  }
  const n = (rows + 1) * cols;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), sun = new Float32Array(n * 2);
  for (let r = 0; r <= rows; r++) {
    const z = z0 + r * dz;
    for (let k = 0; k < cols; k++) {
      const i = (r + 1) * cols + k, v = r * cols + k, x = xs[i], y = h[i];
      pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z;
      const l = k ? i - 1 : i, rr = k < cols - 1 ? i + 1 : i;
      const ux = xs[rr] - xs[l], uy = h[rr] - h[l];
      const zx = xs[i + cols] - xs[i - cols], zy = h[i + cols] - h[i - cols], zz = 2 * dz;
      let nx = -zz * uy, ny = zz * ux, nz = zx * uy - zy * ux;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
      const near = Math.abs(us[k]) < 1500;
      sun[v * 2] = y < -3 || !near ? 1 : sunAt(course, c.sun, x, y + 1.5, z);
      // hollows see less of the sky than ridges
      const around = (h[Math.max(0, i - 4 * 1)] + h[Math.min(h.length - 1, i + 4)] + h[Math.max(0, i - cols * 2)] + h[Math.min(h.length - 1, i + cols * 2)]) / 4;
      sun[v * 2 + 1] = Math.max(0.6, Math.min(1, 1 - (around - y) / 130));
    }
  }
  const idx = new Uint32Array(rows * (cols - 1) * 6);
  let j = 0;
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols - 1; k++) {
    const a = r * cols + k, b = a + 1, d = a + cols, e = d + 1;
    idx[j++] = a; idx[j++] = d; idx[j++] = b; idx[j++] = b; idx[j++] = d; idx[j++] = e;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("aSun", new THREE.BufferAttribute(sun, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/** the depth of the water along the course, for foam and shallows */
export function shoreTexture(course: number): Any {
  const W = 128, H = 1100, data = new Uint8Array(W * H * 4);
  for (let r = 0; r < H; r++) {
    const z = Z0 + ((r + 0.5) / H) * (Z1 - Z0), p = profile(z), mid = centre(course, z);
    for (let k = 0; k < W; k++) {
      const h = ground(course, mid + ((k + 0.5) / W) * 2400 - 1200, z, 4, p);
      const v = Math.max(0, Math.min(255, ((h + 30) / 40) * 255));
      data.set([v, v, v, 255], (r * W + k) * 4);
    }
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
