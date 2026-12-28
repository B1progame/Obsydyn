// The picture after the scene: haze that deepens with distance, light shafts, glow, speed, then film response.
import * as THREE from "three";
import { SKY_GLSL, type Any, type Conditions, type Uniforms } from "./env";

const VERT = `varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export interface Look { speed: number; flash: number; hurt: number; calm: boolean; time: number; heat: [number, number, number][]; fade: number; boost: number }

export function post(renderer: Any, u: Uniforms, c: Conditions, opts: { samples: number; rays: boolean; levels: number; blur: boolean }) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const quad = new THREE.Mesh(triangle), scene = new THREE.Scene();
  quad.frustumCulled = false; scene.add(quad);
  const targets: Any[] = [], materials: Any[] = [];
  const target = (depth = false, samples = 0) => {
    const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: depth, samples });
    if (depth) t.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    targets.push(t);
    return t;
  };
  const material = (fragmentShader: string, own: Uniforms, extra: Any = {}) => {
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms: own, depthTest: false, depthWrite: false, ...extra });
    materials.push(m);
    return m;
  };
  const world = target(true, opts.samples), hazed = target(), rays = target();
  const mips = Array.from({ length: opts.levels }, () => target());

  const hazeU: Uniforms = { ...u, tColor: { value: null }, tDepth: { value: null }, tRays: { value: null }, uInverse: { value: new THREE.Matrix4() }, uEye: { value: new THREE.Vector3() }, uDensity: { value: c.haze }, uRayPower: { value: 0 } };
  const haze = material(`${SKY_GLSL}
    uniform sampler2D tColor, tDepth, tRays; uniform mat4 uInverse; uniform vec3 uEye; uniform float uDensity, uRayPower;
    varying vec2 vUv;
    void main() {
      vec3 col = texture2D(tColor, vUv).rgb;
      float depth = texture2D(tDepth, vUv).r;
      if (depth < 0.999999) {
        vec4 w = uInverse * vec4(vUv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
        vec3 to = w.xyz / w.w - uEye;
        float d = length(to);
        vec3 rd = to / d;
        // thick by the water, thin up high: the integral of an exponential along the ray
        float k = 1.0 / 420.0, y0 = max(uEye.y, 0.0), dy = (rd.y * d) * k;
        float along = abs(dy) < 0.001 ? exp(-y0 * k) : exp(-y0 * k) * (1.0 - exp(-dy)) / dy;
        float f = 1.0 - exp(-uDensity * d * along);
        vec3 air = mix(uFog, skyColor(normalize(vec3(rd.x, 0.035, rd.z))), 0.7);
        col = mix(col, air, f);
      }
      col += uSunColor * texture2D(tRays, vUv).r * uRayPower;
      gl_FragColor = vec4(col, 1.0);
    }`, hazeU);
  const rayU: Uniforms = { tDepth: { value: null }, uSunAt: { value: new THREE.Vector2() }, uAspect: { value: 1 } };
  const shafts = material(`uniform sampler2D tDepth; uniform vec2 uSunAt; uniform float uAspect; varying vec2 vUv;
    void main() {
      vec2 step = (uSunAt - vUv) / 28.0, p = vUv;
      // a different start from pixel to pixel breaks up the steps
      p += step * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      float sum = 0.0, weight = 1.0;
      for (int i = 0; i < 28; i++) {
        vec2 q = (p - uSunAt) * vec2(uAspect, 1.0);
        sum += step2(p) * weight * smoothstep(0.55, 0.0, length(q));
        p += step; weight *= 0.95;
      }
      gl_FragColor = vec4(sum / 14.0, 0.0, 0.0, 1.0);
    }`.replace("void main()", "float step2(vec2 p) { return step(0.999999, texture2D(tDepth, p).r); }\n    void main()"), rayU);

  const downU: Uniforms = { tMap: { value: null }, uTexel: { value: new THREE.Vector2() }, uCut: { value: 0 } };
  const down = material(`uniform sampler2D tMap; uniform vec2 uTexel; uniform float uCut; varying vec2 vUv;
    vec3 tap(vec2 o) { return min(texture2D(tMap, vUv + o * uTexel).rgb, vec3(40.0)); }
    void main() {
      vec3 c = (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.125 + tap(vec2(0.0)) * 0.5;
      if (uCut > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= max(0.0, l - uCut) / max(l, 0.001); }
      gl_FragColor = vec4(c, 1.0);
    }`, downU);
  const upU: Uniforms = { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } };
  const up = material(`uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tMap, vUv).rgb * 4.0;
      for (int i = -1; i <= 1; i += 2) for (int j = -1; j <= 1; j += 2) c += texture2D(tMap, vUv + vec2(float(i), float(j)) * uTexel).rgb;
      gl_FragColor = vec4(c / 8.0 * 0.82, 1.0);
    }`, upU, { blending: THREE.AdditiveBlending, transparent: true });

  const finalU: Uniforms = {
    tMap: { value: null }, tGlow: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 }, uFlash: { value: 0 }, uHurt: { value: 0 }, uFade: { value: 1 },
    uExposure: { value: c.exposure }, uHeat: { value: [new THREE.Vector3(), new THREE.Vector3()] }, uAspect: { value: 1 }, uNight: { value: c.night },
  };
  const final = material(`uniform sampler2D tMap, tGlow; uniform float uTime, uSpeed, uFlash, uHurt, uFade, uExposure, uAspect, uNight; uniform vec3 uHeat[2]; varying vec2 vUv;
    vec3 aces(vec3 x) {
      const mat3 i = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
      const mat3 o = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
      x = i * (x / 0.6);
      vec3 a = x * (x + 0.0245786) - 0.000090537, b = x * (0.983729 * x + 0.4329510) + 0.238081;
      return clamp(o * (a / b), 0.0, 1.0);
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      // air shimmering behind the burners
      for (int i = 0; i < 2; i++) {
        vec2 q = (uv - uHeat[i].xy) * vec2(uAspect, 1.0);
        float k = smoothstep(uHeat[i].z, 0.0, length(q)) * step(0.001, uHeat[i].z);
        uv += vec2(sin(uv.y * 190.0 + uTime * 37.0), cos(uv.x * 170.0 - uTime * 41.0)) * k * 0.0013;
      }
      vec3 col = texture2D(tMap, uv).rgb;
      #ifdef BLUR
      // speed: the edges of the view stream away from where one is heading
      vec2 away = uv - vec2(0.5, 0.52);
      float amount = uSpeed * smoothstep(0.16, 0.75, length(away * vec2(1.0, 0.8))) * 0.038;
      if (amount > 0.0004) {
        float jitter = hash(gl_FragCoord.xy);
        for (int i = 1; i < 8; i++) col += texture2D(tMap, uv - away * amount * ((float(i) + jitter - 0.5) / 7.0)).rgb;
        col /= 8.0;
      }
      #endif
      col += texture2D(tGlow, uv).rgb * (0.13 + uNight * 0.14);
      col = aces(col * uExposure * (1.0 + uFlash * 1.4));
      // a gentle grade: cool shadows, warm lights
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.07);
      col *= mix(vec3(0.94, 0.99, 1.08), vec3(1.04, 1.0, 0.95), smoothstep(0.05, 0.6, l));
      col = pow(max(col, 0.0), vec3(1.0 / 2.2));
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      vec2 q = vUv - 0.5;
      float edge = dot(q, q);
      col *= 1.0 - edge * 0.55;
      col = mix(col, vec3(col.r * 0.6 + 0.3, col.g * 0.25, col.b * 0.22), clamp(uHurt * edge * 1.5, 0.0, 0.55));
      col += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) * 0.022;
      gl_FragColor = vec4(col * uFade, 1.0);
    }`, finalU, { defines: opts.blur ? { BLUR: "" } : {} });

  let width = 4, height = 4;
  const sunAt = new THREE.Vector3();
  const draw = (m: Any, to: Any, clear = true) => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.autoClear = clear;
    renderer.render(scene, camera);
    renderer.autoClear = true;
  };
  return {
    world,
    resize(w: number, h: number) {
      width = w; height = h;
      world.setSize(w, h); hazed.setSize(w, h); rays.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
      mips.forEach((t, i) => t.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
    },
    /** the scene has been drawn into `world`; this makes the picture on the screen */
    run(view: Any, look: Look, to: Any = null) {
      sunAt.set(c.sun[0], c.sun[1], c.sun[2]).multiplyScalar(1000).add(view.position).project(view);
      const facing = view.getWorldDirection(new THREE.Vector3()).dot(new THREE.Vector3(...c.sun));
      const power = opts.rays && !c.storm ? Math.max(0, (facing - 0.3) / 0.7) * (c.night ? 0.25 : 0.14) : 0;
      if (power > 0) {
        rayU.tDepth.value = world.depthTexture; rayU.uSunAt.value.set(sunAt.x * 0.5 + 0.5, sunAt.y * 0.5 + 0.5); rayU.uAspect.value = width / height;
        draw(shafts, rays);
      }
      hazeU.tColor.value = world.texture; hazeU.tDepth.value = world.depthTexture; hazeU.tRays.value = rays.texture; hazeU.uRayPower.value = power;
      hazeU.uInverse.value.copy(view.projectionMatrix).multiply(view.matrixWorldInverse).invert();
      hazeU.uEye.value.copy(view.position);
      draw(haze, hazed);
      let from = hazed;
      for (let i = 0; i < mips.length; i++) {
        downU.tMap.value = from.texture; downU.uTexel.value.set(1 / from.width, 1 / from.height); downU.uCut.value = i ? 0 : c.night ? 0.8 : 1.9;
        draw(down, mips[i]); from = mips[i];
      }
      for (let i = mips.length - 1; i > 0; i--) {
        upU.tMap.value = mips[i].texture; upU.uTexel.value.set(1 / mips[i].width, 1 / mips[i].height);
        draw(up, mips[i - 1], false);
      }
      finalU.tMap.value = hazed.texture; finalU.tGlow.value = mips[0].texture;
      finalU.uTime.value = look.time; finalU.uSpeed.value = look.calm ? 0 : look.speed; finalU.uFlash.value = look.calm ? 0 : look.flash; finalU.uHurt.value = look.hurt; finalU.uFade.value = look.fade;
      finalU.uAspect.value = width / height;
      finalU.uHeat.value.forEach((v: Any, i: number) => { const h = look.calm ? undefined : look.heat[i]; v.set(h?.[0] ?? 0, h?.[1] ?? 0, h?.[2] ?? 0); });
      draw(final, to);
    },
    dispose() {
      for (const t of targets) { t.depthTexture?.dispose(); t.dispose(); }
      for (const m of materials) m.dispose();
      triangle.dispose();
    },
  };
}
