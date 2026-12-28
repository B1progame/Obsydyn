// All GLSL of Pendel. World space: x across the track, y up, z ahead; positions come in relative to an origin near
// the crystal, so that a run of many kilometres stays exact.
const HEAD = `#version 300 es
precision highp float;
`;
const CAMERA = `
uniform vec3 uCam, uR, uU, uF; uniform vec2 uFocal;
vec4 project(vec3 w) {
  vec3 d = w - uCam;
  vec3 v = vec3(dot(d, uR), dot(d, uU), dot(d, uF));
  return vec4(v.xy * uFocal, v.z * 1.0005 - 1.0, v.z);
}`;
/** the sky in one direction; also what glass and ice mirror */
const SKY = `
uniform vec3 uZen, uHor, uSea, uLit, uGlass, uAcc, uSunCol, uSun; uniform vec4 uW; // gardens, canyon, storm, aurora
uniform float uTime, uBolt; uniform sampler2D uNoise;
vec3 gradient(vec3 d) {
  float e = max(d.y, 0.0);
  vec3 c = mix(uHor, uZen, pow(smoothstep(0.0, 0.62, e), 0.6));
  float sd = max(dot(d, uSun), 0.0);
  return c + uSunCol * (pow(sd, 6.0) * 0.12 + pow(sd, 60.0) * 0.22) * (1.0 - uW.z);
}
vec3 aurora(vec3 d) {
  if (uW.w <= 0.0 || d.y <= 0.02) return vec3(0.0);
  float az = atan(d.x, d.z);
  vec3 c = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float wob = texture(uNoise, vec2(az * 0.22 + fi * 0.31, uTime * 0.006 + fi * 0.4)).r;
    float base = 0.07 + fi * 0.1 + (wob - 0.5) * 0.28;
    float h = d.y - base;
    float rays = texture(uNoise, vec2(az * 1.9 + wob * 0.6 + fi * 0.17, uTime * 0.012)).b;
    float fold = smoothstep(0.34, 0.75, texture(uNoise, vec2(az * 0.55 - uTime * 0.004 + fi * 0.27, 0.7)).r);
    float a = smoothstep(-0.006, 0.018, h) * exp(-max(h, 0.0) * (7.0 + fi * 2.0)) * fold * (0.35 + rays * rays * 2.2);
    c += mix(uAcc, vec3(0.5, 0.25, 1.0), clamp(h * 4.5 + fi * 0.2, 0.0, 1.0)) * a;
  }
  return c * uW.w * 0.6;
}`;

export const FULL_VS = HEAD + `
out vec2 vUv;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUv = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

/** painted once: tileable noise. r soft clouds, g cell borders, b fine grain, a ridges */
export const NOISE_FS = HEAD + `
in vec2 vUv; out vec4 o;
vec2 hash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float value(vec2 p, float n) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  float a = hash2(mod(i, n)).x, b = hash2(mod(i + vec2(1, 0), n)).x, c = hash2(mod(i + vec2(0, 1), n)).x, d = hash2(mod(i + vec2(1, 1), n)).x;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 uv, float n) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * value(uv * n, n); n *= 2.0; a *= 0.5; } return s / 0.97; }
float cells(vec2 uv, float n) {
  vec2 p = uv * n, i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), r = g + hash2(mod(i + g, n)) - f; float d = length(r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return d2 - d1;
}
void main() {
  vec2 warp = vec2(fbm(vUv + 0.31, 6.0), fbm(vUv + 0.73, 6.0)) - 0.5;
  o = vec4(fbm(vUv, 4.0), cells(vUv + warp * 0.11, 7.0), fbm(vUv + 0.17, 32.0), 1.0 - abs(fbm(vUv + warp * 0.3, 8.0) * 2.0 - 1.0));
}`;

export const SKY_FS = HEAD + `
in vec2 vUv; out vec4 o;
uniform vec3 uCam, uR, uU, uF; uniform vec2 uFocal; uniform float uOff, uEnc;
${SKY}
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
const float SEA = -16.0;
void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 d = normalize(uF + uR * ndc.x / uFocal.x + uU * ndc.y / uFocal.y);
  float az = atan(d.x, d.z);
  vec3 col = gradient(d);
  if (d.y > -0.02) {
    // stars over the clear nights
    float night = uW.x * 0.8 + uW.w;
    if (night > 0.0) {
      vec3 g = d * 90.0, cell = floor(g); float h = hash(cell);
      if (h > 0.94) col += vec3(0.8, 0.87, 1.0) * smoothstep(0.2, 0.0, length(fract(g) - 0.5)) * (h - 0.94) * 26.0 * night * smoothstep(0.03, 0.2, d.y) * (0.75 + 0.25 * sin(uTime * 2.0 + h * 90.0));
    }
    // moon or sun, large and low
    float sd = dot(d, uSun), r = uW.y > 0.5 ? 0.11 : 0.062;
    float disc = smoothstep(cos(r), cos(r * 0.95), sd) * (1.0 - uW.z);
    float mare = texture(uNoise, d.xy * 3.1 + d.z).r;
    col = mix(col, uSunCol * (0.82 + uW.y * 0.75) * (0.72 + mare * 0.55 * (1.0 - uW.y)), disc);
    col += aurora(d);
    // rolling storm clouds overhead
    if (uW.z > 0.0 && d.y > 0.0) {
      vec2 p = d.xz / (d.y + 0.12);
      float n = texture(uNoise, p * 0.09 + vec2(uTime * 0.01, 0.0)).r * 0.65 + texture(uNoise, p * 0.27 - vec2(0.0, uTime * 0.02)).r * 0.45;
      float m = smoothstep(0.4, 0.85, n);
      col = mix(col, uZen * 0.5 + uHor * (1.0 - n) * 0.45, m * uW.z);
      col += uAcc * uBolt * pow(m, 2.0) * 0.9 * uW.z;
    }
    // two ranges far away: soft peaks, or flat-topped towers in the canyon
    for (int i = 1; i >= 0; i--) {
      float fi = float(i);
      float n = texture(uNoise, vec2(az * (0.55 + fi * 0.35) + fi * 0.37, 0.21 + fi * 0.3)).r;
      float sn = texture(uNoise, vec2(az * (0.8 + fi * 0.4), 0.63)).r * 5.0;
      float steps = (floor(sn) + smoothstep(0.55, 0.95, fract(sn))) / 5.0 + (texture(uNoise, vec2(az * 5.0, 0.4)).b - 0.5) * 0.08;
      float h = mix((n - 0.42) * (0.2 + fi * 0.12), (steps - 0.4) * (0.34 + fi * 0.2), uW.y) + 0.012 + fi * 0.022;
      float below = smoothstep(h + 0.002, h - 0.002, d.y);
      vec3 rock = mix(uHor, uZen * 0.35 + uSea * 0.3, 0.72 - fi * 0.3);
      rock += uAcc * smoothstep(h - 0.012, h, d.y) * 0.12;
      col = mix(col, rock, below);
    }
  }
  if (d.y < -0.004) {
    float t = (uCam.y - SEA) / -d.y;
    vec2 p = uCam.xz + d.xz * t; p.y += uOff;
    vec2 sunward = normalize(uSun.xz) * 9.0;
    vec2 drift = vec2(uTime * 0.7, uTime * 0.25);
    float a = texture(uNoise, (p + drift) / 256.0).r, b = texture(uNoise, (p - drift) * 3.0 / 256.0).r;
    float n = a * 0.68 + b * 0.42;
    float n2 = texture(uNoise, (p + drift + sunward) / 256.0).r * 0.68 + texture(uNoise, (p - drift + sunward) * 3.0 / 256.0).r * 0.42;
    float body = smoothstep(0.36, 0.78, n);
    float lit = clamp((n - n2) * 6.0 + 0.35, 0.0, 1.0);
    vec3 cloud = mix(uSea, uLit, lit * body) + uSunCol * pow(max(dot(normalize(d.xz), normalize(uSun.xz)), 0.0), 8.0) * lit * body * 0.25;
    vec3 sea = mix(uSea * 0.45, cloud, body);
    if (uW.w > 0.0) {
      // black ice, cracked, mirroring the curtains above
      float crack = 1.0 - smoothstep(0.0, 0.07, texture(uNoise, p / 128.0).g);
      vec3 rd = reflect(d, normalize(vec3((a - 0.5) * 0.08, 1.0, (b - 0.5) * 0.08)));
      float fres = 0.12 + 0.88 * pow(1.0 - clamp(-d.y, 0.0, 1.0), 4.0);
      vec3 ice = uSea * 0.5 + (gradient(rd) + aurora(rd) * 1.3) * fres + uAcc * crack * 0.14;
      sea = mix(sea, ice, uW.w);
    }
    sea += uAcc * uBolt * body * 0.25 * uW.z;
    col = mix(sea, mix(uHor, col, 0.25), smoothstep(90.0, 1100.0, t));
  }
  o = vec4(col * uEnc, 1.0);
}`;

export const COPY_FS = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uTex;
void main() { o = texture(uTex, vUv); }`;

export const WAVE_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aData; // across (-1..1) or depth, way along, kind
${CAMERA}
out vec3 vWorld, vNormal, vData;
void main() { vWorld = aPos; vNormal = aNormal; vData = aData; gl_Position = project(aPos); }`;

export const WAVE_FS = HEAD + `
in vec3 vWorld, vNormal, vData; out vec4 o;
uniform vec3 uCam; uniform float uEnc;
${SKY}
void main() {
  int kind = int(vData.z + 0.5);
  float u = vData.x, along = vData.y;
  vec3 v = normalize(uCam - vWorld);
  float dist = length(uCam - vWorld);
  vec3 col; float alpha = 1.0;
  if (kind == 0 || kind == 2) {
    vec3 n = normalize(vNormal);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 4.0);
    vec3 r = reflect(-v, n); r.y = abs(r.y);
    float n1 = texture(uNoise, vec2(u * 0.3, along / 32.0)).r, n2 = texture(uNoise, vec2(u * 0.55 + uTime * 0.015, along / 16.0)).g;
    // where the way falls the glass shines: that is where to be heavy
    float down = clamp(n.z * 2.1, 0.0, 1.0), up = clamp(-n.z * 2.1, 0.0, 1.0);
    col = uGlass * (0.55 + 0.75 * max(dot(n, uSun), 0.0) + n1 * 0.5) * (1.0 - up * 0.45);
    col += uAcc * down * down * 0.11;
    col += (gradient(r) + aurora(r)) * fres * 0.8;
    col += uSunCol * pow(max(dot(r, uSun), 0.0), 90.0) * 0.55;
    col += uAcc * (1.0 - smoothstep(0.0, 0.05, n2)) * (0.1 + down * 0.14);
    float line = 1.0 - smoothstep(0.0, 0.07 + dist * 0.0022, abs(fract(along / 4.0) - 0.5));
    col += uAcc * line * (0.1 + down * 0.22) * (1.0 - smoothstep(40.0, 110.0, dist));
    float edge = smoothstep(0.86, 0.985, abs(u));
    col += mix(uAcc, vec3(1.0), 0.25) * edge * (kind == 0 ? 0.95 : 0.2);
    if (kind == 2) col *= 0.55;
  } else {
    // the body of the wave: clear near the top, gone into the clouds below
    float depth = u;
    float streak = texture(uNoise, vec2(along / 48.0, depth * 0.012)).r;
    col = mix(uGlass * (1.15 + streak), uGlass * 0.25 + uSea * 0.4, smoothstep(0.0, 14.0, depth));
    col += uAcc * (exp(-depth * 1.6) * 0.5 + smoothstep(0.58, 0.8, streak) * exp(-depth * 0.18) * 0.16);
    float rib = 1.0 - smoothstep(0.0, 0.05, abs(fract(along / 8.0) - 0.5));
    col += uAcc * rib * exp(-depth * 0.22) * 0.16;
    alpha = 0.97 * (1.0 - smoothstep(6.0, 24.0, depth));
    if (kind == 3) { col *= 0.55; alpha *= 0.85; }
  }
  float fog = smoothstep(55.0, 230.0, dist);
  col = mix(col, uHor, fog * 0.92);
  alpha *= 1.0 - smoothstep(170.0, 240.0, dist);
  o = vec4(col * alpha * uEnc, alpha);
}`;

export const SOLID_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aBary;
layout(location=2) in vec4 iC;  // centre, kind
layout(location=3) in vec4 iX;  // x axis, glow
layout(location=4) in vec4 iY;  // y axis, phase
layout(location=5) in vec4 iZ;  // z axis, alpha
${CAMERA}
out vec3 vBary, vWorld, vLocal; out vec4 vData;
void main() {
  vec3 w = iC.xyz + iX.xyz * aPos.x + iY.xyz * aPos.y + iZ.xyz * aPos.z;
  vWorld = w; vBary = aBary; vLocal = aPos; vData = vec4(iC.w, iX.w, iY.w, iZ.w);
  gl_Position = project(w);
}`;

export const SOLID_FS = HEAD + `
in vec3 vBary, vWorld, vLocal; in vec4 vData; out vec4 o;
uniform vec3 uCam; uniform float uEnc;
${SKY}
void main() {
  int kind = int(vData.x + 0.5);
  float glow = vData.y, phase = vData.z, alpha = vData.w;
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 v = normalize(uCam - vWorld);
  if (dot(n, v) < 0.0) n = -n;
  float nv = clamp(dot(n, v), 0.0, 1.0), fres = pow(1.0 - nv, 3.0);
  vec3 r = reflect(-v, n);
  float e = min(vBary.x, min(vBary.y, vBary.z));
  float edge = 1.0 - smoothstep(0.0, max(fwidth(e) * 1.5, 0.012), e);
  float sun = max(dot(n, uSun), 0.0), spec = pow(max(dot(r, uSun), 0.0), 16.0);
  vec3 col;
  if (kind == 0) {
    // the crystal: clear, splitting the light
    vec3 iris = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + nv * 0.8 + r.y * 0.4));
    col = vec3(0.5, 0.65, 0.95) * (0.16 + nv * nv * 0.3 + sun * 0.3) + vec3(0.9, 0.96, 1.0) * edge * 1.1 + iris * (fres * 0.7 + 0.16) + vec3(spec) * 0.6;
    col *= glow;
    col /= 1.0 + max(col.r, max(col.g, col.b)) * 0.18;
  } else if (kind == 1) {
    // what hurts: dark heart, burning edges, the same red everywhere
    float pulse = 0.85 + 0.15 * sin(uTime * 5.0 + phase);
    col = vec3(1.0, 0.07, 0.2) * (0.1 + fres * 0.6 + edge * 2.1 * pulse + glow * 0.4) + vec3(1.0, 0.8, 0.85) * edge * fres;
  } else if (kind == 2) {
    col = mix(uAcc, vec3(1.0), 0.35) * glow * (0.45 + edge * 1.3 + nv * 0.6);
  } else if (kind == 3) {
    vec3 tint = mix(uAcc, uGlass * 3.0, 0.35);
    col = tint * (0.13 + sun * 0.34 + fres * 0.5 + edge * (0.25 + fres * 0.5)) + gradient(r) * fres * 0.6 + uSunCol * spec * 0.5;
    col += tint * glow * (0.25 + edge * 0.8);
  } else {
    // stone and monoliths: dark, lit from the low light, a thin bright edge against the sky
    float grain = texture(uNoise, vLocal.xy * 0.6 + phase).r + texture(uNoise, vLocal.zy * 0.6 + phase).r;
    float band = smoothstep(0.55, 0.8, texture(uNoise, vec2(vWorld.y * 0.045 + phase, 0.3)).r) * uW.y;
    col = (uSea * 0.5 + uGlass * 0.45) * (0.25 + grain * 0.45) + uSunCol * sun * sun * (0.34 + uW.y * 0.3) * grain + uAcc * (fres * 0.3 + edge * 0.1 * glow + band * 0.14) + uHor * max(n.x, 0.0) * 0.22 * uW.y * (0.6 + grain);
  }
  float dist = length(vWorld - uCam);
  if (kind >= 3) col = mix(col, uHor, smoothstep(60.0, 250.0, dist) * 0.9);
  alpha *= 1.0 - smoothstep(190.0, 260.0, dist);
  alpha *= smoothstep(3.0, 7.0, dist);
  if (alpha < 0.004) discard;
  o = vec4(col * alpha * uEnc, alpha);
}`;

export const FX_VS = HEAD + `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iA; // start, width
layout(location=2) in vec4 iB; // end, alpha
layout(location=3) in vec4 iCol; // rgb, softness
${CAMERA}
uniform vec2 uRes;
out vec2 vUv; out vec4 vCol; out float vSoft, vLen;
void main() {
  vec4 a = project(iA.xyz), b = project(iB.xyz);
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
  vLen = half_ / w - 1.0;
  vCol = vec4(iCol.rgb, iB.w * smoothstep(0.7, 2.5, c.w) * (1.0 - smoothstep(190.0, 250.0, c.w)));
  vSoft = iCol.a;
}`;

export const FX_FS = HEAD + `
in vec2 vUv; in vec4 vCol; in float vSoft, vLen; out vec4 o;
uniform float uEnc;
void main() {
  float d = length(vec2(vUv.x, max(abs(vUv.y) - vLen, 0.0)));
  float a = pow(max(1.0 - d, 0.0), vSoft) * vCol.a;
  o = vec4(vCol.rgb * a * uEnc, 0.0);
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
uniform float uTime, uRush, uFlash, uEnc; uniform vec3 uAcc;
void main() {
  vec2 uv = vUv, off = (uv - 0.5) * (0.0025 + uRush * 0.008);
  vec3 col = vec3(texture(uScene, uv - off).r, texture(uScene, uv).g, texture(uScene, uv + off).b);
  col = (col + texture(uBloom, uv).rgb * 0.6) / uEnc;
  col += uAcc * uFlash * 0.25 * (0.3 + dot(uv - 0.5, uv - 0.5) * 2.5);
  col = (col * (2.2 * col + 0.05)) / (col * (2.2 * col + 0.62) + 0.14);
  vec2 v = uv - 0.5;
  col *= 1.0 - dot(v, v) * 0.6;
  col += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`;
