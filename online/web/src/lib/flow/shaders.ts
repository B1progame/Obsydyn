// All GLSL for the game. View space: x right, y up, z forward; the shard sits at z = 0.
const HEAD = `#version 300 es
precision highp float;
`;
const PROJECT = `
uniform vec3 uCam; uniform vec2 uLook, uBend, uFocal, uRoll;
vec4 project(vec3 w, out vec3 v) {
  float far = max(w.z, 0.0);
  w.xy += uBend * far * far;
  v = w - uCam;
  v.xy -= v.z * uLook;
  v.xy = mat2(uRoll.x, uRoll.y, -uRoll.y, uRoll.x) * v.xy;
  return vec4(v.xy * uFocal, v.z * 1.003 - 0.6, v.z);
}`;

export const PRISM_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aBary;
layout(location=2) in vec4 iC;  // centre, kind
layout(location=3) in vec4 iX;  // x axis, glow
layout(location=4) in vec4 iY;  // y axis, phase
layout(location=5) in vec4 iZ;  // z axis, alpha
${PROJECT}
out vec3 vView, vBary, vWorld; out vec4 vData;
void main() {
  vec3 w = iC.xyz + iX.xyz * aPos.x + iY.xyz * aPos.y + iZ.xyz * aPos.z;
  vWorld = w; vBary = aBary; vData = vec4(iC.w, iX.w, iY.w, iZ.w);
  gl_Position = project(w, vView);
}`;

export const PRISM_FS = HEAD + `
in vec3 vView, vBary, vWorld; in vec4 vData; out vec4 o;
uniform vec3 uFog, uRim, uHazard, uShip;
uniform vec4 uLightPos[4]; uniform vec3 uLightCol[4];
uniform float uTime, uEnc;
void main() {
  int kind = int(vData.x + 0.5);
  float glow = vData.y, phase = vData.z, alpha = vData.w;
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  vec3 v = normalize(-vView);
  if (dot(n, v) < 0.0) n = -n;
  float nv = clamp(dot(n, v), 0.0, 1.0);
  float fres = pow(1.0 - nv, 3.0);
  vec3 r = reflect(-v, n);
  float e = min(vBary.x, min(vBary.y, vBary.z));
  float edge = 1.0 - smoothstep(0.0, max(fwidth(e) * 1.5, 0.012), e);
  vec3 col;
  if (kind == 0) {
    // obsidian: nearly black glass that mirrors a sky of soft strips
    float strip = pow(max(0.0, 1.0 - abs(r.y - 0.45) * 2.4), 6.0) + 0.6 * pow(max(0.0, 1.0 - abs(r.x + 0.6) * 3.0), 8.0);
    float ahead = pow(max(dot(r, normalize(vec3(0.15, 0.3, 1.0))), 0.0), 24.0);
    float face = max(dot(n, normalize(vec3(-0.4, 0.75, -0.5))), 0.0);
    col = vec3(0.004, 0.004, 0.007) + uRim * (face * 0.022 + strip * 0.085 + ahead * 0.5 + fres * 0.2 + edge * (0.05 + 0.3 * fres));
    col += uRim * glow * (0.12 + edge * 0.9);
    for (int i = 0; i < 4; i++) {
      vec3 l = uLightPos[i].xyz - vWorld;
      float d2 = dot(l, l);
      float att = uLightPos[i].w / (1.0 + d2 * 0.16);
      vec3 ld = l * inversesqrt(d2 + 1e-4);
      float diff = max(dot(n, ld), 0.0);
      col += uLightCol[i] * att * (diff * 0.11 + pow(max(dot(r, ld), 0.0), 18.0) * 0.6 + edge * diff * 0.35);
    }
  } else if (kind == 1) {
    // crystal that ends the run: dark heart, burning edges, readable from far away
    float pulse = 0.85 + 0.15 * sin(uTime * 5.0 + phase);
    col = uHazard * (0.045 + fres * 0.55 + edge * 2.2 * pulse) + vec3(1.0, 0.85, 0.9) * edge * fres * 1.2;
    col += uHazard * pow(max(dot(r, normalize(vec3(0.2, 0.6, -0.4))), 0.0), 12.0) * 0.7;
  } else if (kind == 2) {
    col = mix(uRim, vec3(1.0), 0.35) * glow * (0.55 + edge * 1.5 + nv * 0.5);
  } else {
    vec3 iris = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + nv * 0.8 + r.y * 0.4));
    float gold = step(uShip.b, 0.5); // the golden shard keeps its colour in every stage
    col = mix(mix(uRim, uShip, 0.4), uShip, gold) * (0.05 + nv * nv * (0.2 + gold * 0.5)) + uShip * edge * 1.5 + iris * (fres * 0.8 + 0.06) * (1.0 - gold) + vec3(pow(max(dot(r, normalize(vec3(-0.3, 0.8, -0.5))), 0.0), 16.0)) * 1.3;
    col *= glow;
  }
  float z = max(vView.z, 0.0);
  float fog = 1.0 - exp(-z * z * 0.000085 * (kind == 0 ? 1.0 : 0.28));
  col = mix(col, uFog, fog);
  // things that pass the camera dissolve instead of filling the screen
  float near = smoothstep(0.8, 3.5, vView.z);
  if (kind == 4) { col = uShip * (edge * 0.8 + fres * 0.45 + 0.04); alpha *= near; }
  else if (kind != 3) col *= mix(0.25, 1.0, near);
  o = vec4(col * alpha * uEnc, alpha);
}`;

export const FX_VS = HEAD + `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iA; // start, width
layout(location=2) in vec4 iB; // end, alpha
layout(location=3) in vec4 iCol; // rgb, softness
${PROJECT}
uniform vec2 uRes;
out vec2 vUv; out vec4 vCol; out float vSoft;
void main() {
  vec3 va, vb;
  vec4 a = project(iA.xyz, va), b = project(iB.xyz, vb);
  if (a.w < 0.7 || b.w < 0.7) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 pa = a.xy / a.w * uRes * 0.5, pb = b.xy / b.w * uRes * 0.5;
  vec2 dir = pb - pa; float len = length(dir);
  dir = len > 0.001 ? dir / len : vec2(1.0, 0.0);
  vec2 side = vec2(-dir.y, dir.x);
  float wa = max(iA.w * uFocal.y * uRes.y * 0.5 / a.w, 0.7), wb = max(iA.w * uFocal.y * uRes.y * 0.5 / b.w, 0.7);
  float t = aCorner.y * 0.5 + 0.5;
  float w = mix(wa, wb, t);
  vec2 p = mix(pa - dir * wa, pb + dir * wb, t) + side * aCorner.x * w;
  vec4 c = t < 0.5 ? a : b;
  gl_Position = vec4(p / (uRes * 0.5) * c.w, c.z, c.w);
  float half_ = 0.5 * len + w;
  vUv = vec2(aCorner.x, aCorner.y * half_ / w);
  vCol = vec4(iCol.rgb, iB.w * smoothstep(0.7, 2.5, c.w));
  vSoft = iCol.a;
}`;

export const FX_FS = HEAD + `
in vec2 vUv; in vec4 vCol; in float vSoft; out vec4 o;
uniform float uEnc;
void main() {
  float d = length(vec2(vUv.x, max(abs(vUv.y) - 1.0, 0.0)));
  float a = pow(max(1.0 - d, 0.0), vSoft) * vCol.a;
  o = vec4(vCol.rgb * a * uEnc, 0.0);
}`;

export const FULL_VS = HEAD + `
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

export const SKY_FS = HEAD + `
in vec2 vUv; out vec4 o;
uniform vec3 uFog, uRim; uniform vec2 uVanish; uniform float uAspect, uTime, uOpen, uEnc, uPulse;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 p = (vUv * 2.0 - 1.0 - uVanish) * vec2(uAspect, 1.0) / min(uAspect, 1.0);
  float r = length(p), a = atan(p.y, p.x);
  vec3 col = uFog;
  float core = exp(-r * r * 38.0), halo = exp(-r * 4.2);
  float rays = noise(vec2(a * 9.0, uTime * 0.25)) * noise(vec2(a * 23.0 + 4.0, -uTime * 0.18));
  col += uRim * (halo * (0.16 + rays * 0.6) * (1.0 + uPulse) + core * 0.55);
  // the far gem everything flies towards
  vec2 q = p * vec2(1.6, 1.0);
  float gem = smoothstep(0.052, 0.047, abs(q.x) + abs(q.y));
  float facet = 0.35 + 0.65 * step(0.0, q.x) * 0.5 + 0.5 * step(0.0, q.y);
  col = mix(col, mix(uRim, vec3(1.0), 0.6) * facet * 1.3, gem);
  if (uOpen > 0.0) {
    float band = noise(vec2(p.x * 2.2 + uTime * 0.06, p.y * 0.7)) ;
    float aur = pow(max(0.0, 1.0 - abs(p.y - 0.28 - band * 0.5) * 2.6), 3.0) * (0.4 + 0.6 * noise(vec2(p.x * 14.0, uTime * 0.2)));
    col += uOpen * (uRim * aur * 0.33 + vec3(0.45, 0.3, 0.9) * aur * aur * 0.2);
    vec2 g = p * 46.0;
    float star = step(0.985, hash(floor(g))) * smoothstep(0.35, 0.0, length(fract(g) - 0.5));
    col += uOpen * star * vec3(0.8, 0.9, 1.0) * 0.8;
  }
  o = vec4(col * uEnc, 1.0);
}`;

export const DOWN_FS = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uTexel; uniform float uCut, uEnc;
void main() {
  vec3 c = texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture(uTex, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture(uTex, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture(uTex, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  if (uCut > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= max(l - uCut * uEnc, 0.0) / max(l, 1e-4); }
  o = vec4(c, 1.0);
}`;

export const UP_FS = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uTexel;
void main() {
  vec3 c = texture(uTex, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture(uTex, vUv + uTexel * vec2(1.0, 0.0)).rgb
         + texture(uTex, vUv + uTexel * vec2(0.0, -1.0)).rgb + texture(uTex, vUv + uTexel * vec2(0.0, 1.0)).rgb;
  c = c * 0.125 + texture(uTex, vUv).rgb * 0.5;
  o = vec4(c * 0.85, 1.0);
}`;

export const COMP_FS = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uScene, uBloom;
uniform vec2 uVanish, uRippleAt; uniform float uAspect, uTime, uChroma, uRipple, uFlash, uEnc;
uniform vec3 uRim;
void main() {
  vec2 uv = vUv;
  // a near miss bends the light in a ring around the place it happened
  if (uRipple < 1.0) {
    vec2 q = (uv - uRippleAt) * vec2(uAspect, 1.0);
    float r = length(q), ring = exp(-pow((r - uRipple * 0.9) * 14.0, 2.0)) * (1.0 - uRipple);
    uv -= q / max(r, 1e-3) * ring * 0.028;
  }
  vec2 centre = uVanish * 0.5 + 0.5;
  vec2 off = (uv - centre) * uChroma;
  vec3 col = vec3(texture(uScene, uv - off).r, texture(uScene, uv).g, texture(uScene, uv + off).b);
  vec3 bloom = texture(uBloom, uv).rgb;
  // shafts of light running out from where we are heading
  vec3 shafts = vec3(0.0);
  vec2 stp = (uv - centre) / 7.0; vec2 s = uv;
  for (int i = 1; i <= 6; i++) { s -= stp; shafts += texture(uBloom, s).rgb * (1.0 - float(i) / 7.0); }
  col = (col + bloom * 0.55 + shafts * 0.09) / uEnc;
  col += uRim * uFlash * 0.25 * (0.3 + dot(uv - 0.5, uv - 0.5) * 2.5);
  // soft filmic shoulder, vignette, dither
  col = (col * (2.2 * col + 0.05)) / (col * (2.2 * col + 0.62) + 0.14);
  vec2 v = uv - 0.5;
  col *= 1.0 - dot(v, v) * 0.75;
  col += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`;
