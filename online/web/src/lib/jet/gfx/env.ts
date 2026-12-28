// Light and weather of the three courses, and the pieces of shader that sky, water and haze share.
import * as THREE from "three";

export type Any = any;
export interface Conditions {
  sun: [number, number, number]; sunColor: [number, number, number]; zenith: [number, number, number]; horizon: [number, number, number];
  fog: [number, number, number]; haze: number; cover: number; cloudLit: [number, number, number]; cloudShade: [number, number, number];
  ambient: [number, number, number]; bounce: [number, number, number]; exposure: number; night: number; storm: number; water: [number, number, number]; rough: number;
}
const dir = (azimuth: number, up: number): [number, number, number] => [Math.sin(azimuth) * Math.cos(up), Math.sin(up), Math.cos(azimuth) * Math.cos(up)];

export const CONDITIONS: readonly Conditions[] = [
  // golden hour: the sun low ahead and to the left, long shadows, warm haze against a deep blue top
  { sun: dir(0.62, 0.17), sunColor: [5.0, 2.55, 1.05], zenith: [0.018, 0.07, 0.25], horizon: [0.62, 0.3, 0.17], fog: [0.27, 0.22, 0.25], haze: 0.00007, cover: 0.44, cloudLit: [1.15, 0.55, 0.3], cloudShade: [0.085, 0.075, 0.15], ambient: [0.3, 0.38, 0.62], bounce: [0.24, 0.17, 0.12], exposure: 0.85, night: 0, storm: 0, water: [0.004, 0.035, 0.05], rough: 1 },
  // storm: a lid of cloud, cold light, rain
  { sun: dir(-0.5, 0.42), sunColor: [0.75, 0.83, 0.96], zenith: [0.042, 0.055, 0.075], horizon: [0.2, 0.235, 0.27], fog: [0.14, 0.17, 0.2], haze: 0.00024, cover: 0.93, cloudLit: [0.3, 0.34, 0.4], cloudShade: [0.036, 0.046, 0.062], ambient: [0.34, 0.41, 0.52], bounce: [0.08, 0.09, 0.1], exposure: 1.12, night: 0, storm: 1, water: [0.012, 0.03, 0.035], rough: 2.3 },
  // night: moon ahead, stars, the lights of towns
  { sun: dir(0.38, 0.33), sunColor: [0.42, 0.55, 0.85], zenith: [0.0026, 0.0052, 0.018], horizon: [0.022, 0.038, 0.082], fog: [0.012, 0.022, 0.048], haze: 0.00011, cover: 0.34, cloudLit: [0.1, 0.135, 0.22], cloudShade: [0.008, 0.012, 0.028], ambient: [0.075, 0.12, 0.23], bounce: [0.015, 0.018, 0.028], exposure: 1.45, night: 1, storm: 0, water: [0.001, 0.006, 0.014], rough: 0.7 },
];

export type Uniforms = Record<string, { value: Any }>;
export function uniforms(c: Conditions, noise: Any): Uniforms {
  const v = (a: readonly number[]) => ({ value: new THREE.Vector3(...a) });
  return {
    uSun: v(c.sun), uSunColor: v(c.sunColor), uZenith: v(c.zenith), uHorizon: v(c.horizon), uFog: v(c.fog),
    uHaze: { value: c.haze }, uCover: { value: c.cover }, uCloudLit: v(c.cloudLit), uCloudShade: v(c.cloudShade),
    uNight: { value: c.night }, uStorm: { value: c.storm }, uTime: { value: 0 }, uNoise: { value: noise }, uFlash: { value: 0 },
  };
}

/** skyColor(direction) without clouds, cloudLayer(origin, direction, colour) on top of it */
export const SKY_GLSL = /* glsl */ `
uniform vec3 uSun, uSunColor, uZenith, uHorizon, uFog, uCloudLit, uCloudShade;
uniform float uCover, uNight, uStorm, uTime, uFlash;
uniform sampler2D uNoise;
vec3 skyColor(vec3 d) {
  float h = max(d.y, 0.0), mu = max(dot(d, uSun), 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(min(h * 1.6, 1.0), 0.55));
  // the warm side of the sky around the sun, the cool side away from it
  float side = dot(normalize(d.xz + 1e-5), normalize(uSun.xz));
  col = mix(col, col * vec3(0.55, 0.68, 1.0), (0.5 - 0.5 * side) * (1.0 - h) * (1.0 - uStorm));
  col += uSunColor * (pow(mu, 5.0) * 0.09 + pow(mu, 48.0) * 0.12 + pow(mu, 700.0) * 0.5) * (1.0 - h * 0.55) * (1.0 - uStorm * 0.9);
  return col + vec3(0.55, 0.62, 0.8) * uFlash * 0.5;
}
float cloudDensity(vec2 p) {
  float n = texture2D(uNoise, p * 0.000052).r * 0.58 + texture2D(uNoise, p * 0.00017).g * 0.29 + texture2D(uNoise, p * 0.00061).b * 0.13;
  float edge = 1.0 - uCover;
  return smoothstep(edge * 0.62 + 0.17, edge * 0.62 + 0.45, n);
}
vec3 cloudLayer(vec3 o, vec3 d, vec3 col) {
  if (d.y < 0.004) return col;
  float t = (1900.0 - o.y) / d.y;
  vec2 p = o.xz + d.xz * t + vec2(uTime * 9.0, uTime * 3.0);
  float a = cloudDensity(p);
  if (a > 0.002) {
    // lit from the sun's side: less cloud that way means a brighter edge
    float toward = cloudDensity(p + uSun.xz * 420.0), thick = cloudDensity(p + uSun.xz * 130.0);
    float lit = clamp(1.0 - (toward * 0.6 + thick * 0.5) + a * 0.12, 0.0, 1.0);
    vec3 c = mix(uCloudShade, uCloudLit, lit);
    float mu = max(dot(d, uSun), 0.0);
    c += uSunColor * pow(mu, 9.0) * (1.0 - a) * 0.55 * (1.0 - uStorm);
    c += vec3(0.8, 0.85, 1.1) * uFlash * (0.3 + a);
    col = mix(col, c, a * smoothstep(0.004, 0.11, d.y));
  }
  // thin high streaks
  float t2 = (4200.0 - o.y) / d.y;
  vec2 q = o.xz + d.xz * t2;
  float s = smoothstep(0.55, 0.85, texture2D(uNoise, vec2(q.x * 0.000022, q.y * 0.000075)).g) * (1.0 - uStorm) * smoothstep(0.02, 0.2, d.y);
  return mix(col, mix(uCloudLit, uHorizon, 0.35), s * 0.35);
}
`;

/** a tiling noise picture: four unrelated fields in the four channels */
export function noiseTexture(size = 256): Any {
  const data = new Uint8Array(size * size * 4);
  const lattice = (period: number, seed: number) => {
    const v = new Float32Array(period * period);
    let s = seed * 7919 + 13;
    for (let i = 0; i < v.length; i++) { s = (s * 16807) % 2147483647; v[i] = s / 2147483647; }
    return (x: number, y: number) => {
      const fx = (x / size) * period, fy = (y / size) * period, ix = fx | 0, iy = fy | 0;
      let u = fx - ix, w = fy - iy; u = u * u * (3 - 2 * u); w = w * w * (3 - 2 * w);
      const a = v[(iy % period) * period + (ix % period)], b = v[(iy % period) * period + ((ix + 1) % period)];
      const c = v[(((iy + 1) % period)) * period + (ix % period)], d = v[(((iy + 1) % period)) * period + ((ix + 1) % period)];
      return a + (b - a) * u + (c - a + (a - b + d - c) * u) * w;
    };
  };
  for (let ch = 0; ch < 4; ch++) {
    const octaves = [4, 8, 16, 32, 64].map((p, o) => lattice(p, ch * 11 + o + 1));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let sum = 0, amp = 0.5, total = 0;
      for (const o of octaves) { sum += o(x, y) * amp; total += amp; amp *= 0.56; }
      // stretched so that the whole range is used
      data[(y * size + x) * 4 + ch] = Math.max(0, Math.min(255, ((sum / total - 0.5) * 1.9 + 0.5) * 255));
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function skyMesh(u: Uniforms): Any {
  const material = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `${SKY_GLSL}
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        vec3 d = normalize(vDir);
        vec3 col = skyColor(d);
        if (uNight > 0.5) {
          vec3 g = d * 260.0, cell = floor(g);
          float s = hash(cell), r = length(fract(g) - 0.5);
          col += vec3(0.8, 0.86, 1.0) * step(0.985, s) * smoothstep(0.32, 0.0, r) * (s - 0.985) * 90.0 * smoothstep(0.02, 0.25, d.y);
          // the milky way, faint
          float band = exp(-pow(dot(d, normalize(vec3(0.6, 0.5, -0.62))) * 4.2, 2.0));
          col += vec3(0.02, 0.024, 0.038) * band * texture2D(uNoise, d.xz * 2.2).r * step(0.0, d.y);
          // the moon with its seas
          float mu = dot(d, uSun);
          if (mu > 0.9994) {
            vec3 right = normalize(cross(uSun, vec3(0.0, 1.0, 0.0))), up = cross(right, uSun);
            vec2 q = vec2(dot(d, right), dot(d, up)) / 0.031;
            float disc = smoothstep(1.0, 0.94, length(q));
            col += vec3(1.5, 1.6, 1.75) * disc * (0.55 + 0.75 * texture2D(uNoise, q * 0.21 + 0.3).g) * (0.55 + 0.45 * sqrt(max(0.0, 1.0 - dot(q, q))));
          }
        } else col += uSunColor * smoothstep(0.99983, 0.99992, dot(d, uSun)) * 14.0 * (1.0 - uStorm);
        col = cloudLayer(cameraPosition, d, col);
        // far ranges stand against the horizon
        float az = atan(d.x, d.z);
        float ridge = 0.012 + 0.052 * texture2D(uNoise, vec2(az * 0.318, 0.31)).r * smoothstep(0.1, 0.9, abs(az)) ;
        float far = smoothstep(ridge + 0.0015, ridge - 0.0015, d.y) * smoothstep(-0.02, 0.0, d.y);
        col = mix(col, mix(skyColor(vec3(d.x, 0.02, d.z)) * 0.42, uFog, 0.35), far * smoothstep(0.55, 1.1, abs(az)));
        if (d.y < 0.0) col = mix(col, uFog, smoothstep(0.0, -0.05, d.y));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), material);
  mesh.frustumCulled = false; mesh.renderOrder = 10;
  return mesh;
}
