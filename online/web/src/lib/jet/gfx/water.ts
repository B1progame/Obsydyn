// The water: waves out of noise, mirroring the sky (and, on a good machine, the land), the sun glittering on it.
import * as THREE from "three";
import { SKY_GLSL, type Any, type Conditions, type Uniforms } from "./env";
import { Z0, Z1 } from "./land";

export function water(u: Uniforms, c: Conditions, course: number, shore: Any): { mesh: Any; uniforms: Uniforms; place(camera: Any): void } {
  const PHASE = [0.4, 2.3, 4.4][course];
  const own: Uniforms = {
    ...u,
    uShore: { value: shore }, uMirror: { value: null }, uHasMirror: { value: 0 }, uMirrorMatrix: { value: new THREE.Matrix4() },
    uDeep: { value: new THREE.Vector3(...c.water) }, uRough: { value: c.rough }, uBase: { value: new THREE.Vector3() },
    uAmbient: { value: new THREE.Vector3(...c.ambient) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: own,
    vertexShader: `varying vec3 vWorld; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `${SKY_GLSL}
      uniform sampler2D uShore, uMirror; uniform float uHasMirror, uRough; uniform mat4 uMirrorMatrix; uniform vec3 uDeep, uAmbient;
      varying vec3 vWorld;
      vec2 wave(vec2 p, float scale, vec2 flow, float k) {
        vec2 at = p * scale + flow * uTime;
        float e = 1.0 / 256.0;
        float a = texture2D(uNoise, at).r, x = texture2D(uNoise, at + vec2(e, 0.0)).r, y = texture2D(uNoise, at + vec2(0.0, e)).r;
        return vec2(x - a, y - a) * k;
      }
      void main() {
        vec3 to = vWorld - cameraPosition;
        float dist = length(to);
        vec3 d = to / dist;
        vec2 p = vWorld.xz;
        float calm = 1.0 / (1.0 + dist * 0.0012);
        vec2 slope = wave(p, 0.0021, vec2(0.006, 0.011), 2.6) + wave(p.yx, 0.0088, vec2(-0.017, 0.013), 1.9)
          + wave(p, 0.036, vec2(0.04, -0.028), 1.05 * calm) + wave(p.yx, 0.13, vec2(-0.1, -0.07), 0.55 * calm * calm);
        slope *= uRough;
        vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
        vec3 r = reflect(d, n);
        r.y = abs(r.y) * 0.96 + 0.012;
        float fresnel = 0.022 + 0.978 * pow(1.0 - clamp(dot(-d, n), 0.0, 1.0), 5.0);
        vec3 sky = cloudLayer(vWorld, r, skyColor(r));
        if (uHasMirror > 0.5) {
          vec4 m = uMirrorMatrix * vec4(vWorld, 1.0);
          vec2 uv = m.xy / m.w + slope * vec2(0.055, 0.16) * (0.35 + calm);
          vec4 t = texture2D(uMirror, clamp(uv, 0.002, 0.998));
          sky = mix(sky, t.rgb, t.a * exp(-dist * 0.00022));
        }
        float ramp = smoothstep(0.0, 2500.0, vWorld.z);
        float mid = ramp * (380.0 * sin(vWorld.z / 2100.0 + ${PHASE.toFixed(2)}) + 130.0 * sin(vWorld.z / 830.0 + ${(PHASE * 2.3).toFixed(3)}));
        vec2 st = vec2((vWorld.x - mid + 1200.0) / 2400.0, (vWorld.z - (${Z0.toFixed(1)})) / ${(Z1 - Z0).toFixed(1)});
        float depth = 30.0;
        if (st.x > 0.0 && st.x < 1.0) depth = max(0.0, 30.0 - texture2D(uShore, st).r * 40.0);
        vec3 light = uAmbient * 2.2 + uSunColor * max(uSun.y, 0.0) * 0.6;
        vec3 deep = uDeep * (light * 0.9 + 0.12);
        vec3 shallow = vec3(0.012, 0.11, 0.10) * light * 0.55;
        vec3 body = mix(shallow, deep, smoothstep(0.0, 13.0, depth));
        // light shining through the crests toward the sun
        body += vec3(0.0, 0.06, 0.055) * uSunColor * 0.12 * pow(max(dot(d, normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0), 3.0) * clamp(slope.x + slope.y + 0.2, 0.0, 1.0);
        vec3 col = mix(body, sky, fresnel);
        // glitter: many small mirrors catching the sun
        vec3 h = normalize(uSun - d);
        float nh = max(dot(n, h), 0.0);
        float sparkle = texture2D(uNoise, p * 0.21 + uTime * vec2(0.09, 0.05)).a * texture2D(uNoise, p * 0.17 - uTime * vec2(0.06, 0.08)).g;
        col += uSunColor * (pow(nh, 700.0) * 5.0 + pow(nh, 90.0) * 0.22) * (0.35 + sparkle * 3.2) * (1.0 - uStorm * 0.9);
        // foam along the shore and on the backs of storm waves
        float surf = smoothstep(4.5, 0.0, depth + sin(uTime * 1.3 + p.x * 0.05 + p.y * 0.07) * 1.2);
        float lace = texture2D(uNoise, p * 0.033 + uTime * vec2(0.012, -0.01)).b * texture2D(uNoise, p * 0.121 - uTime * vec2(0.02, 0.03)).r;
        float foam = smoothstep(0.16, 0.38, lace + surf * 0.3) * surf;
        foam = max(foam, uStorm * smoothstep(0.34, 0.66, lace * (0.4 + 1.6 * texture2D(uNoise, p * 0.0047 + uTime * 0.014).g) + slope.x * 0.45) * 0.45 * calm);
        col = mix(col, light * 0.42, clamp(foam, 0.0, 1.0) * (0.55 + 0.45 * uStorm));
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const geometry = new THREE.PlaneGeometry(24000, 24000, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return { mesh, uniforms: own, place(camera: Any) { mesh.position.set(camera.position.x, 0, camera.position.z); } };
}
