// All GLSL for Orbit. World space is the glider's own: x to the side, y away from the planet, z ahead.
const HEAD = `#version 300 es
precision highp float;
`;
const PROJECT = `
uniform vec3 uCam; uniform vec4 uView; uniform vec2 uFocal, uYaw; // uView: sin/cos of pitch, sin/cos of roll
vec4 project(vec3 w) {
  vec3 d = w - uCam;
  d.xz = vec2(d.x * uYaw.y + d.z * uYaw.x, d.z * uYaw.y - d.x * uYaw.x);
  vec3 v = vec3(d.x, d.y * uView.y + d.z * uView.x, d.z * uView.y - d.y * uView.x);
  v.xy = mat2(uView.w, uView.z, -uView.z, uView.w) * v.xy;
  return vec4(v.xy * uFocal, v.z * 1.002 - 0.6, v.z);
}`;
/** the planets hide what lies behind their horizon; no depth buffer needed for them */
const HIDDEN = `
uniform vec3 uCam; uniform vec4 uPlanet[2];
bool hidden(vec3 w) {
  vec3 d = w - uCam;
  for (int i = 0; i < 2; i++) {
    if (uPlanet[i].w <= 0.0) continue;
    vec3 m = uPlanet[i].xyz - uCam;
    float t = clamp(dot(m, d) / dot(d, d), 0.0, 1.0);
    if (t < 0.999 && length(m - d * t) < uPlanet[i].w - 0.04) return true;
  }
  return false;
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
uniform vec3 uCam; uniform vec4 uView; uniform vec2 uFocal, uYaw;
uniform vec4 uPlanet[2]; uniform float uSpin[2], uKind[2];
uniform vec3 uDeep[2], uMid[2], uBright[2], uAtm[2], uSkyCol, uSun;
uniform float uTime, uEnc, uSkySpin;
uniform vec4 uTwin; uniform vec3 uTwinCol;
uniform sampler2D uNoise;

vec3 turn(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, c * v.y - s * v.z, s * v.y + c * v.z); }
float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
// three flat projections of the noise, blended by the face one looks at
vec4 tri(vec3 n, float k, vec2 slide) {
  vec3 w = n * n; w *= w; w /= w.x + w.y + w.z;
  return textureGrad(uNoise, n.yz * k + slide, dFdx(n.yz * k), dFdy(n.yz * k)) * w.x
       + textureGrad(uNoise, n.zx * k + slide, dFdx(n.zx * k), dFdy(n.zx * k)) * w.y
       + textureGrad(uNoise, n.xy * k + slide, dFdx(n.xy * k), dFdy(n.xy * k)) * w.z;
}

vec3 surface(int i, int kind, vec3 n, vec3 pn, vec3 d, float dist) {
  vec3 deep = uDeep[i], mid = uMid[i], bright = uBright[i];
  vec3 sun = uSun;
  float nl = dot(n, sun);
  float day = smoothstep(-0.25, 0.55, nl);
  vec3 col;
  float facing = clamp(dot(-d, n), 0.0, 1.0);
  if (kind == 0) {
    vec4 a = tri(pn, 1.6, vec2(0.0)), b = tri(pn, 7.0, vec2(0.37));
    float land = smoothstep(0.34, 0.7, a.r * 0.75 + b.r * 0.35);
    col = mix(deep, mid, land);
    col = mix(col, bright * 0.62, smoothstep(0.62, 0.86, a.r + b.b * 0.22));
    float crack = 1.0 - smoothstep(0.0, 0.09, b.g);
    float big = 1.0 - smoothstep(0.0, 0.045, tri(pn, 2.6, vec2(0.61)).g);
    col *= 0.28 + day * 0.95;
    col += bright * (big * 0.34 + crack * 0.09 * (1.0 - land));
    vec3 h = normalize(sun - d);
    col += bright * pow(max(dot(n, h), 0.0), 40.0) * 0.5 * (1.0 - land * 0.6);
  } else if (kind == 1) {
    vec4 a = tri(pn, 2.0, vec2(0.0)), b = tri(pn, 6.5, vec2(0.21));
    col = mix(deep, mid, smoothstep(0.35, 0.75, a.r * 0.6 + b.a * 0.45)) * (0.3 + day * 1.25);
    float flow = 0.75 + 0.25 * sin(uTime * 1.3 + a.r * 30.0);
    float crack = pow(1.0 - smoothstep(0.0, 0.17, b.g), 2.0) * smoothstep(0.62, 0.36, a.r);
    float river = pow(1.0 - smoothstep(0.0, 0.12, tri(pn, 2.2, vec2(0.5)).g), 2.0);
    float lake = smoothstep(0.36, 0.22, a.r);
    col += bright * flow * (crack * 0.42 + river * 0.55 + lake * (0.14 + b.b * 0.42));
    col += bright * vec3(0.5, 0.3, 0.2) * smoothstep(0.5, 0.2, a.r) * 0.1;
  } else if (kind == 2) {
    // bands along the way, curled into storms that stream past
    vec4 w = tri(pn, 1.3, vec2(uTime * 0.004, 0.0)), f = tri(pn, 4.5, vec2(w.r * 0.6, 0.13));
    float lat = pn.x * 9.0 + (w.r - 0.5) * 3.4 + (f.r - 0.5) * 1.6;
    float band = 0.5 + 0.5 * sin(lat * 2.1);
    float thin = 0.5 + 0.5 * sin(lat * 6.7 + f.a * 3.0);
    col = mix(deep, mid, smoothstep(0.15, 0.85, band));
    col = mix(col, bright * 0.72, smoothstep(0.6, 1.0, thin) * smoothstep(0.35, 0.8, f.r));
    float eye = smoothstep(0.66, 0.82, tri(pn, 2.3, vec2(0.83)).r);
    col = mix(col, bright, eye * (0.4 + 0.6 * f.a));
    col *= 0.26 + day * 0.95;
  } else {
    // the hungry one: no ground, only matter winding into the dark, streaked along its way
    float a = atan(pn.z, pn.y);
    vec2 uv = vec2(a * 1.9, pn.x * 7.0 + a * 0.6);
    float s1 = textureGrad(uNoise, uv * vec2(0.22, 1.0) + vec2(uTime * 0.05, 0.0), vec2(0.002), vec2(0.002)).r;
    float s2 = textureGrad(uNoise, uv * vec2(0.5, 2.7) + vec2(-uTime * 0.09, 0.4), vec2(0.004), vec2(0.004)).b;
    float heat = pow(smoothstep(0.55, 0.92, s1 * 0.7 + s2 * 0.5), 2.0);
    col = mix(mid, bright, heat) * heat * 0.5 * (0.25 + 0.75 * exp(-pn.x * pn.x * 16.0)) * smoothstep(0.02, 0.4, facing);
  }
  float rim = pow(1.0 - facing, 3.2);
  col = mix(col, uAtm[i] * (0.12 + day * 0.5), clamp(rim * 0.85 + (1.0 - exp(-dist * 0.0035)) * 0.35, 0.0, 0.92) * (kind == 3 ? 0.35 : 1.0));
  col += uAtm[i] * pow(1.0 - facing, 7.0) * (0.3 + day * 0.9) * (kind == 3 ? 0.25 : 1.0);
  return col;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec2 q = ndc / uFocal;
  q = mat2(uView.w, -uView.z, uView.z, uView.w) * q;
  vec3 fwd = vec3(0.0, -uView.x, uView.y), up = vec3(0.0, uView.y, uView.x);
  vec3 d = normalize(fwd + vec3(q.x, 0.0, 0.0) + up * q.y);
  d.xz = vec2(d.x * uYaw.y - d.z * uYaw.x, d.x * uYaw.x + d.z * uYaw.y);

  float tHit = 1e9; int hit = -1; vec3 halo = vec3(0.0); vec3 dSky = d;
  // the black hole itself stands on the horizon ahead, and everything behind it bends round
  float holeness = 0.0; vec3 H = vec3(0.0, 0.0, 1.0); int hi = 0;
  for (int i = 0; i < 2; i++) {
    if (uPlanet[i].w <= 0.0 || int(uKind[i] + 0.5) != 3) continue;
    vec3 m = uPlanet[i].xyz - uCam; float far = length(m) / uPlanet[i].w;
    float k = smoothstep(1.9, 1.16, far); if (k <= holeness) continue;
    float el = 0.108 - acos(clamp(1.0 / far, 0.0, 1.0));
    holeness = k; hi = i; H = vec3(0.0, sin(el), cos(el));
  }
  if (holeness > 0.0) {
    vec3 off = d - H; float th2 = max(dot(off, off), 0.004);
    dSky = normalize(H + off * (1.0 - 0.03 * holeness / th2));
  }
  for (int i = 0; i < 2; i++) {
    float R = uPlanet[i].w; if (R <= 0.0) continue;
    int kind = int(uKind[i] + 0.5);
    vec3 m = uPlanet[i].xyz - uCam;
    float along = dot(m, d), off2 = dot(m, m) - along * along;
    float h2 = R * R - off2;
    if (h2 > 0.0 && along > 0.0) { float t = along - sqrt(h2); if (t > 0.0 && t < tHit) { tHit = t; hit = i; } }
    float b = sqrt(max(off2, 0.0)), over = max(b - R, 0.0);
    float lit = 0.25 + 0.75 * smoothstep(-0.5, 0.6, dot(normalize(d * along - m), uSun));
    float near = smoothstep(0.0, R * 0.6, along);
    halo += uAtm[i] * near * step(0.0, b - R) * (exp(-over * 0.62) * 0.95 + exp(-over * 0.09) * 0.2) * lit * (kind == 3 ? 0.3 : 1.0);
  }

  vec3 col = uSkyCol;
  vec3 s = turn(dSky, uSkySpin);
  // clouds of far gas
  float n1 = texture(uNoise, s.xy * 0.55 + s.z * 0.23).r, n2 = texture(uNoise, s.zy * 1.3 - s.x * 0.4).a;
  col += uAtm[0] * pow(smoothstep(0.42, 0.9, n1), 2.0) * (0.05 + n2 * n2 * 0.09);
  // stars
  vec3 g = s * 70.0; vec3 cell = floor(g);
  float h = hash(cell);
  if (h > 0.93) {
    vec3 jitter = vec3(hash(cell + 1.0), hash(cell + 2.0), hash(cell + 3.0)) * 0.6 + 0.2;
    float r = length(fract(g) - jitter);
    col += mix(vec3(0.55, 0.7, 1.0), vec3(1.0, 0.85, 0.7), hash(cell + 4.0)) * smoothstep(0.17, 0.0, r) * (h - 0.93) * 24.0 * (0.8 + 0.2 * sin(uTime * 2.0 + h * 90.0));
  }
  // the sun, rising and setting once a lap
  float sd = max(dot(dSky, uSun), 0.0);
  vec3 sunCol = mix(vec3(1.0, 0.93, 0.85), uAtm[0], 0.3);
  col += sunCol * (smoothstep(0.99955, 0.99975, sd) * 3.0 + pow(sd, 700.0) * 0.8 + pow(sd, 40.0) * 0.12) * (1.0 - holeness);
  if (uTwin.w > 0.0) {
    vec3 e = d - uTwin.xyz; float r = length(e) / uTwin.w;
    col += uAtm[0] * exp(-max(r - 1.0, 0.0) * 7.0) * step(1.0, r) * 0.22;
    if (r < 1.0) {
      vec3 nn = e / uTwin.w - uTwin.xyz * sqrt(1.0 - r * r);
      float lit = smoothstep(-0.2, 0.8, dot(normalize(nn), uSun));
      float land = texture(uNoise, nn.xy * 0.6 + nn.z * 0.3).r + texture(uNoise, nn.zy * 1.7).b * 0.4;
      col = uSkyCol + uTwinCol * (0.08 + lit * 1.5) * (0.35 + smoothstep(0.45, 0.95, land)) + uAtm[0] * pow(r, 5.0) * (0.15 + lit * 0.5);
    }
  }
  // the vast ring around an ice or gas world, sweeping across the sky
  for (int i = 0; i < 2; i++) {
    float R = uPlanet[i].w; int kind = int(uKind[i] + 0.5);
    if (R <= 0.0 || kind == 1 || kind == 3) continue;
    vec3 nrm = normalize(vec3(0.93, 0.36, 0.06));
    float den = dot(d, nrm); if (abs(den) < 1e-4) continue;
    float t = dot(uPlanet[i].xyz - uCam, nrm) / den;
    if (t <= 0.0 || (hit >= 0 && t > tHit)) continue;
    float r = length(uCam + d * t - uPlanet[i].xyz) / R;
    float lo = 1.32, hi2 = 1.82;
    if (r < lo || r > hi2) continue;
    float grain = texture(uNoise, vec2(r * 2.3, 0.37)).r * 0.6 + texture(uNoise, vec2(r * 11.0, 0.71)).b * 0.55;
    float a = smoothstep(0.34, 0.8, grain) * smoothstep(lo, lo + 0.07, r) * smoothstep(hi2, hi2 - 0.15, r);
    vec3 tone = mix(uAtm[i], uBright[i], grain - 0.3) * (kind == 0 ? 0.42 : 0.2);
    col = mix(col, tone, a * 0.75);
  }
  col += halo;
  float holeFront = 0.0; vec3 front = vec3(0.0);
  if (holeness > 0.0 && dot(d, H) > 0.6) {
    float RH = uFocal.x > 1.6 ? 0.108 : 0.15;
    vec3 U = vec3(0.0, H.z, -H.y);
    vec2 q2 = vec2(d.x, dot(d, U)) / RH;
    q2 = mat2(0.995, -0.1, 0.1, 0.995) * q2;
    float rho = length(q2), ang = atan(q2.y, q2.x);
    vec3 gold = uBright[hi], deep = uMid[hi];
    float doppler = 1.0 - 0.5 * clamp(q2.x / 1.8, -1.0, 1.0);
    // the shadow
    col = mix(col, vec3(0.0), smoothstep(1.04, 0.97, rho) * holeness);
    // the far side of the disc, bent up over the top and faintly under
    float swirl = texture(uNoise, vec2(ang * 0.477 + uTime * 0.035, rho * 1.9)).r;
    float fine = texture(uNoise, vec2(ang * 0.955 - uTime * 0.05, rho * 0.9)).b;
    float arch = smoothstep(1.08, 1.2, rho) * smoothstep(2.25, 1.25, rho) * (0.25 + 0.75 * smoothstep(-0.35, 0.5, q2.y));
    float grain = smoothstep(0.25, 0.8, swirl * 0.65 + fine * 0.5);
    col += mix(deep, gold, grain) * arch * (0.2 + grain * 1.1) * doppler * holeness;
    // the ring of light that circles it
    col += mix(gold, vec3(1.4), 0.6) * (exp(-pow((rho - 1.05) * 26.0, 2.0)) * 1.5 + exp(-pow((rho - 1.05) * 5.0, 2.0)) * 0.22) * holeness * (0.75 + 0.25 * doppler);
    col += gold * exp(-max(rho - 1.0, 0.0) * 1.3) * step(1.0, rho) * 0.1 * holeness;
    // the near side of the disc runs straight across in front
    float y = q2.y + 0.2 + q2.x * q2.x * 0.008;
    float band = exp(-y * y * 30.0) * smoothstep(4.2, 1.2, abs(q2.x));
    float run = texture(uNoise, vec2(q2.x * 0.11 - uTime * 0.16, y * 1.1)).r * 0.7 + texture(uNoise, vec2(q2.x * 0.33 - uTime * 0.3, y * 2.3)).b * 0.45;
    holeFront = clamp(band * holeness * 1.4, 0.0, 1.0);
    front = mix(deep, gold * 1.2 + 0.12, smoothstep(0.35, 0.8, run)) * (0.35 + run * 1.2) * doppler;
  }
  if (hit >= 0) {
    vec3 p = uCam + d * tHit, n = (p - uPlanet[hit].xyz) / uPlanet[hit].w;
    int kind = int(uKind[hit] + 0.5);
    col = surface(hit, kind, n, turn(n, uSpin[hit]), d, tHit);
    float b = length(cross(uPlanet[hit].xyz - uCam, d));
    col += uAtm[hit] * smoothstep(uPlanet[hit].w - 2.5, uPlanet[hit].w, b) * 0.55 * (0.3 + 0.7 * smoothstep(-0.4, 0.5, dot(n, uSun))) * (kind == 3 ? 0.3 : 1.0);
  }
  col = mix(col, front, holeFront);
  o = vec4(col * uEnc, 1.0);
}`;

export const COPY_FS = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uTex;
void main() { o = texture(uTex, vUv); }`;

export const SOLID_VS = HEAD + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aBary;
layout(location=2) in vec4 iC;  // centre, kind
layout(location=3) in vec4 iX;  // x axis, glow
layout(location=4) in vec4 iY;  // y axis, phase
layout(location=5) in vec4 iZ;  // z axis, alpha
${PROJECT}
out vec3 vBary, vWorld, vLocal; out vec4 vData; out float vTop;
void main() {
  vec3 w = iC.xyz + iX.xyz * aPos.x + iY.xyz * aPos.y + iZ.xyz * aPos.z;
  vWorld = w; vBary = aBary; vLocal = aPos; vData = vec4(iC.w, iX.w, iY.w, iZ.w);
  gl_Position = project(w);
  vTop = gl_Position.y / max(gl_Position.w, 0.01);
}`;

export const SOLID_FS = HEAD + `
in vec3 vBary, vWorld, vLocal; in vec4 vData; in float vTop; out vec4 o;
uniform vec3 uRim, uHazard, uSun, uFill, uTop;
uniform float uTime, uEnc;
uniform sampler2D uNoise;
${HIDDEN}
void main() {
  if (hidden(vWorld)) discard;
  int kind = int(vData.x + 0.5);
  float glow = vData.y, phase = vData.z, alpha = vData.w;
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  vec3 v = normalize(uCam - vWorld);
  if (dot(n, v) < 0.0) n = -n;
  float nv = clamp(dot(n, v), 0.0, 1.0), fres = pow(1.0 - nv, 3.0);
  vec3 r = reflect(-v, n);
  float e = min(vBary.x, min(vBary.y, vBary.z));
  float edge = 1.0 - smoothstep(0.0, max(fwidth(e) * 1.5, 0.012), e);
  float sun = max(dot(n, uSun), 0.0), under = max(-n.y, 0.0), spec = pow(max(dot(r, uSun), 0.0), 16.0);
  vec3 col;
  if (kind == 0) {
    // the glider: a clear crystal that splits the light
    vec3 iris = 0.5 + 0.5 * cos(6.2831 * (vec3(0.0, 0.33, 0.67) + nv * 0.8 + r.y * 0.4));
    col = uRim * (0.03 + nv * nv * 0.13) + vec3(0.8, 0.9, 1.0) * edge * 0.95 + iris * (fres * 0.6 + 0.07) + vec3(spec) * 0.35 + uFill * under * 0.25;
    col *= glow;
    col /= 1.0 + max(col.r, max(col.g, col.b)) * 0.22;
  } else if (kind == 1) {
    // what ends a flight: dark heart, burning edges, the same red everywhere
    float pulse = 0.85 + 0.15 * sin(uTime * 5.0 + phase);
    col = uHazard * (0.05 + fres * 0.5 + edge * 1.9 * pulse) + vec3(1.0, 0.85, 0.9) * edge * fres;
    col += uRim * sun * 0.1 + uHazard * spec * 0.6 + uHazard * glow * 0.35;
  } else if (kind == 2) {
    col = mix(uRim, vec3(1.0), 0.4) * glow * (0.5 + edge * 1.4 + nv * 0.6);
  } else if (kind == 3) {
    vec3 stone = mix(uRim, vec3(0.32, 0.4, 0.55), 0.75);
    col = stone * (0.02 + sun * 0.12 + fres * 0.3 + edge * (0.08 + fres * 0.4)) + stone * spec * 0.3;
    col += stone * glow * (0.25 + edge * 0.8);
  } else {
    // a moon: broken stone, lit by the sun, ringed in the warning colour
    vec3 q = vLocal;
    float rock = texture(uNoise, q.xy * 0.45 + phase).r + texture(uNoise, q.zy * 0.45 + phase).r + texture(uNoise, q.xz * 1.1).b * 0.6;
    float pit = 1.0 - smoothstep(0.0, 0.22, texture(uNoise, q.xy * 0.7 + q.z * 0.31 + phase).g);
    col = mix(vec3(0.008, 0.008, 0.014), uRim * 0.09 + 0.035, smoothstep(0.8, 1.6, rock)) * (0.35 + sun * 3.2) * (1.0 - pit * 0.4);
    col += uFill * under * 0.2;
    col += uHazard * pow(1.0 - nv, 2.2) * 1.7;
  }
  // far things fade into the sky
  float dist = length(vWorld - uCam);
  alpha *= 1.0 - smoothstep(70.0, 100.0, dist);
  // and what passes the lens dissolves
  alpha *= kind == 0 ? 1.0 : smoothstep(4.0, 9.5, dist);
  if (kind != 0 && kind != 2) alpha *= mix(1.0, uTop.z, smoothstep(uTop.x, uTop.y, vTop));
  if (alpha < 0.004) discard;
  o = vec4(col * alpha * uEnc, alpha);
}`;

export const FX_VS = HEAD + `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec4 iA; // start, width
layout(location=2) in vec4 iB; // end, alpha
layout(location=3) in vec4 iCol; // rgb, softness
${PROJECT}
uniform vec2 uRes;
out vec2 vUv; out vec4 vCol; out float vSoft, vLen, vTop; out vec3 vWorld;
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
  vWorld = mix(iA.xyz, iB.xyz, t);
  vCol = vec4(iCol.rgb, iB.w * smoothstep(0.7, 2.5, c.w) * (1.0 - smoothstep(75.0, 105.0, c.w)));
  vSoft = iCol.a;
  vTop = c.y / c.w;
}`;

export const FX_FS = HEAD + `
in vec2 vUv; in vec4 vCol; in float vSoft, vLen, vTop; in vec3 vWorld; out vec4 o;
uniform float uEnc; uniform vec3 uTop;
${HIDDEN}
void main() {
  if (hidden(vWorld)) discard;
  float d = length(vec2(vUv.x, max(abs(vUv.y) - vLen, 0.0)));
  float a = pow(max(1.0 - d, 0.0), vSoft) * vCol.a * mix(1.0, uTop.z, smoothstep(uTop.x, uTop.y, vTop));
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
uniform sampler2D uScene, uBloom, uNoise;
uniform vec2 uVanish, uRippleAt; uniform float uAspect, uTime, uRush, uRipple, uFlash, uHeat, uEnc;
uniform vec3 uRim;
void main() {
  vec2 uv = vUv;
  // a close pass bends the light in a ring around the place it happened
  if (uRipple < 1.0) {
    vec2 q = (uv - uRippleAt) * vec2(uAspect, 1.0);
    float r = length(q), ring = exp(-pow((r - uRipple * 0.9) * 14.0, 2.0)) * (1.0 - uRipple);
    uv -= q / max(r, 1e-3) * ring * 0.028;
  }
  vec2 centre = uVanish * 0.5 + 0.5;
  vec2 off = (uv - centre) * (0.004 + uRush * 0.012);
  vec3 col = vec3(texture(uScene, uv - off).r, texture(uScene, uv).g, texture(uScene, uv + off).b);
  vec2 fromC = (uv - centre) * vec2(uAspect, 1.0);
  float far = smoothstep(0.18, 0.75, length(fromC) / min(1.0, uAspect * 1.6));
  if (uRush > 0.02) {
    // the edges smear outwards, and thin lines of speed run through them
    vec3 smear = col;
    for (int i = 1; i <= 4; i++) smear += texture(uScene, uv - (uv - centre) * float(i) * 0.018 * uRush).rgb;
    col = mix(col, smear / 5.0, far);
  }
  vec3 bloom = texture(uBloom, uv).rgb;
  col = (col + bloom * 0.6) / uEnc;
  if (uRush > 0.02) {
    float a = atan(fromC.y, fromC.x) / 6.2831;
    float line = texture(uNoise, vec2(a * 9.0, length(fromC) * 0.35 - uTime * 1.7)).b;
    col += mix(uRim, vec3(1.0), 0.4) * smoothstep(0.66, 0.82, line) * far * uRush * 0.3;
  }
  col += uRim * uFlash * 0.25 * (0.3 + dot(uv - 0.5, uv - 0.5) * 2.5);
  // the air burns at the edges
  if (uHeat > 0.0) {
    float edge = smoothstep(0.25, 0.75, length(uv - 0.5));
    float flicker = 0.8 + 0.4 * texture(uNoise, uv * 1.5 + vec2(0.0, uTime * 0.9)).r;
    col += vec3(1.5, 0.35, 0.08) * edge * uHeat * flicker * (0.35 + uHeat * 0.6);
  }
  // Flow's soft filmic shoulder, vignette, dither
  col = (col * (2.2 * col + 0.05)) / (col * (2.2 * col + 0.62) + 0.14);
  vec2 v = uv - 0.5;
  col *= 1.0 - dot(v, v) * 0.7;
  col += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  o = vec4(col, 1.0);
}`;
