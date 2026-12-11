// The Obsydyn gem as a real 3D crystal, ray traced in a fragment shader. Seen from the front it is the
// logo, facet for facet. 21 shards (one per facet, each reaching to the middle of the stone) swirl in,
// hang for a moment as an exploded diamond, snap shut, and the whole stone turns to the front.
type V3 = [number, number, number]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const unit = (a: V3): V3 => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l] }

// logo units / 40, the middle of the girdle is the origin, +z looks at the viewer
const TIP: V3 = [0, -1.15, 0], MID: V3 = [0, -0.06, 0], H = 0.45, BULGE = 1.014
const facets: V3[][] = [[[-0.5, H, -0.5], [0.5, H, -0.5], [0.5, H, 0.5], [-0.5, H, 0.5]]]
for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
  const table: V3 = [0.5 * sx, H, 0.5 * sz], front: V3 = [0, 0, sz], side: V3 = [sx, 0, 0]
  const at = (k: number): V3 => [k * sx * BULGE, 0, (1 - k) * sz * BULGE]
  facets.push([table, front, at(0.3)], [table, at(0.3), side])   // crown, split where the logo has its lines
  facets.push([TIP, front, at(0.4)], [TIP, at(0.4), side])       // pavilion
}
for (const s of [1, -1]) facets.push([[-0.5, H, 0.5 * s], [0.5, H, 0.5 * s], [0, 0, s]], [[0.5 * s, H, -0.5], [0.5 * s, H, 0.5], [s, 0, 0]])

const plane = (a: V3, b: V3, c: V3, inside: V3) => {
  let n = unit(cross(sub(b, a), sub(c, a))), d = dot(n, a)
  if (dot(n, inside) > d) { n = [-n[0], -n[1], -n[2]]; d = -d }
  return [...n, d]
}
export const N = facets.length
const centre = (f: V3[]): V3 => [0, 1, 2].map(k => f.reduce((s, v) => s + v[k], 0) / f.length) as V3
const outer = facets.map(f => plane(f[0], f[1], f[2], MID))
const centres = facets.map(centre)
// every shard: its facet first, then one cut per edge towards the middle
const shard = facets.flatMap((f, i) => {
  const inside = centre([...f, MID]), out = [outer[i]]
  for (let k = 0; k < f.length; k++) out.push(plane(f[k], f[(k + 1) % f.length], MID, inside))
  while (out.length < 5) out.push(outer[i])
  return out
})

const FRAG = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 res; uniform float F, speed, seed;
uniform vec4 outer[${N}]; uniform vec4 shard[${N * 5}]; uniform vec3 mid[${N}];
const int N = ${N};
const float PI = 3.14159265;
const float SNAP = 52.0;          // the frame the stone closes
const vec2 C = vec2(0.0, 0.385);  // where the girdle sits, in half screen heights
const float SIZE = 0.5, FLOOR = -0.232;

float h1(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
float h2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sat(float x) { return clamp(x, 0.0, 1.0); }
float ramp(float a, float b, float x) { float t = sat((x - a) / (b - a)); return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
float outE(float a, float b, float x) { float t = sat((x - a) / (b - a)); return 1.0 - pow(1.0 - t, 4.0); }
mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0, -s, 0, 1, 0, s, 0, c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1, 0, 0, 0, c, s, 0, -s, c); }
mat3 axis(vec3 u, float a) { float c = cos(a), s = sin(a), i = 1.0 - c; return mat3(i*u.x*u.x+c, i*u.x*u.y+s*u.z, i*u.x*u.z-s*u.y, i*u.x*u.y-s*u.z, i*u.y*u.y+c, i*u.y*u.z+s*u.x, i*u.x*u.z+s*u.y, i*u.y*u.z-s*u.x, i*u.z*u.z+c); }

// one long turn that slows down all the way and ends exactly on the logo
mat3 stone(float f) {
  float left = 1.0 - sat(f / 104.0);
  float yaw = -(pow(left, 2.5) * 6.9);
  float tilt = 0.40 * (1.0 - ramp(46.0, 100.0, f));
  return rotX(tilt) * rotY(yaw);
}
// how far a shard still is from its place
void place(int i, float f, out vec3 off, out mat3 r) {
  float k = float(i), s = h1(k + 3.0);
  float order = sat((mid[i].y + 1.0) / 1.5);          // the tip arrives first, the crown last
  float p = outE(order * 9.0 + s * 4.0 - 3.0, 36.0 + order * 5.0, f);
  float shut = pow(sat((f - 41.0) / (SNAP - 41.0)), 3.0);
  float gap = 0.34 * (1.0 - shut);
  vec3 dir = normalize(mid[i] * vec3(1.0, 1.15, 1.0) + vec3(0.0, 0.05, 0.0));
  float far = 1.0 - p;
  vec3 from = normalize(vec3(dir.x, dir.y * 0.35 + (s - 0.5) * 0.9, dir.z)) * (3.4 + 3.6 * h1(k + 9.0));
  off = rotY(far * (2.6 + s * 1.2)) * (from * far) + dir * gap;
  vec3 u = normalize(vec3(h1(k + 1.0), h1(k + 2.0), h1(k + 4.0)) - 0.5);
  r = axis(u, far * (3.0 + 3.0 * s) + 0.16 * (1.0 - shut) * (s - 0.5));
}

// the studio around the stone: cool light from the left, violet from the right, pink from the floor,
// one large soft lamp above and a few small ones that make the facets flash while it turns
vec3 env(vec3 d) {
  vec3 c = vec3(0.012, 0.014, 0.04);
  c += vec3(0.03, 0.34, 1.0) * pow(sat(dot(d, vec3(-0.93, 0.05, 0.36)) * 0.5 + 0.5), 5.0) * 1.5;
  c += vec3(0.46, 0.10, 1.0) * pow(sat(dot(d, vec3(0.92, 0.12, 0.36)) * 0.5 + 0.5), 5.0) * 1.5;
  c += vec3(0.9, 0.12, 0.5) * pow(sat(dot(d, vec3(0.25, -0.94, 0.2)) * 0.5 + 0.5), 7.0) * 0.9;
  c += vec3(0.75, 0.86, 1.0) * smoothstep(0.62, 1.0, dot(d, normalize(vec3(-0.35, 0.85, 0.55)))) * 1.7;
  c += vec3(0.5, 0.75, 1.0) * smoothstep(0.95, 0.985, dot(d, normalize(vec3(-0.9, -0.1, -0.5)))) * 2.4;
  c += vec3(1.0, 0.7, 1.0) * smoothstep(0.95, 0.985, dot(d, normalize(vec3(0.8, 0.35, -0.55)))) * 2.4;
  c += vec3(1.0) * smoothstep(0.985, 0.996, dot(d, normalize(vec3(0.25, -0.35, 0.9)))) * 3.0;
  return c;
}
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }
// the colours of the logo, left to right, as light that stays in place while the stone turns through it
vec3 logo(vec3 m, float depth) {
  float x = m.x;
  vec3 c;
  if (m.y > 0.0) {
    c = mix(vec3(0.33, 0.42, 0.90), vec3(0.50, 0.62, 1.0), smoothstep(-0.6, -0.27, x));
    c = mix(c, vec3(0.84, 0.88, 1.0), smoothstep(-0.27, -0.02, x));
    c = mix(c, vec3(0.70, 0.55, 0.98), smoothstep(0.02, 0.27, x));
    c = mix(c, vec3(0.53, 0.32, 0.86), smoothstep(0.27, 0.6, x));
  } else {
    c = mix(vec3(0.13, 0.55, 0.84), vec3(0.40, 0.68, 1.0), smoothstep(-0.47, -0.13, x));
    c = mix(c, vec3(0.53, 0.48, 0.97), smoothstep(-0.13, 0.13, x));
    c = mix(c, vec3(0.78, 0.45, 0.94), smoothstep(0.13, 0.47, x));
  }
  return lin(c * depth);
}

// where a ray leaves a convex body it is inside of
float leave(vec3 p, vec3 d, int a, int n, bool whole, out vec3 nn) {
  float t = 1e9; nn = vec3(0, 1, 0);
  for (int j = 0; j < n; j++) {
    vec4 q = whole ? outer[j] : shard[a + j];
    float v = dot(q.xyz, d); if (v < 1e-4) continue;
    float s = (q.w - dot(q.xyz, p)) / v; if (s < t && s > 1e-4) { t = s; nn = q.xyz; }
  }
  return t;
}
// light breaking inside: bounces until it gets out, a little differently for each colour
vec3 inner(vec3 p, vec3 d, vec3 n, mat3 M, int a, int cnt, bool whole) {
  vec3 col = vec3(0.0);
  for (int ch = 0; ch < 3; ch++) {
    float ior = 2.05 + float(ch) * 0.07;
    vec3 q = p - n * 1e-3, r = refract(d, n, 1.0 / ior), nn; float w = 1.0, sum = 0.0;
    for (int b = 0; b < 5; b++) {
      float t = leave(q, r, a, cnt, whole, nn); if (t > 1e8) break;
      q += r * t; w *= exp(-t * 0.16);
      vec3 x = refract(r, -nn, ior);
      if (dot(x, x) > 0.0) { float fr = 0.12 + 0.88 * pow(1.0 - abs(dot(x, nn)), 5.0); sum += w * (1.0 - fr) * env(M * x)[ch]; w *= fr; }
      r = reflect(r, nn); q -= nn * 1e-3;
      if (w < 0.03) break;
    }
    sum += w * 0.05; col[ch] = sum;
  }
  return col / (1.0 + col * 0.55);   // bright lamps seen through the glass glow, they never turn into white patches
}

struct Hit { float t; vec3 n, p; int id; float edge; };
bool enter(vec3 ro, vec3 rd, int a, int n, bool whole, out float t0, out int id) {
  t0 = -1e9; float t1 = 1e9; id = -1;
  for (int j = 0; j < n; j++) {
    vec4 q = whole ? outer[j] : shard[a + j];
    float v = dot(q.xyz, rd), s = q.w - dot(q.xyz, ro);
    if (abs(v) < 1e-6) { if (s < 0.0) return false; continue; }
    s /= v; if (v < 0.0) { if (s > t0) { t0 = s; id = j; } } else t1 = min(t1, s);
  }
  return t0 < t1 && t0 > 0.0;
}
float edgeOf(vec3 p, int id, int a, int n, bool whole) {
  vec4 me = whole ? outer[id] : shard[a + id]; float e = 1e9;
  for (int j = 0; j < n; j++) {
    if (j == id) continue;
    vec4 q = whole ? outer[j] : shard[a + j];
    float c = dot(q.xyz, me.xyz); if (c > 0.99999) continue;
    e = min(e, (q.w - dot(q.xyz, p)) / sqrt(1.0 - c * c));
  }
  return e;
}

// rgb = light, a = how much it covers
vec4 gem(vec2 uv, float f) {
  vec2 q = (uv - C) / SIZE;
  if (f > SNAP && (abs(q.x) > 1.3 || q.y > 0.9 || q.y < -1.4)) return vec4(0.0);
  vec3 ro = vec3(0, 0, 11), rd = normalize(vec3(q, -11));
  mat3 S = stone(f), iS = transpose(S);
  ro = iS * ro; rd = iS * rd;
  bool whole = f >= SNAP;
  float best = 1e9; int hit = -1, side = 0; vec3 hp, hn, hd; mat3 M = S; float far = 0.0;
  if (whole) { float t; int id; if (enter(ro, rd, 0, N, true, t, id)) { best = t; hit = id; hp = ro + rd * t; hn = outer[id].xyz; hd = rd; } }
  else for (int i = 0; i < N; i++) {
    vec3 off; mat3 r; place(i, f, off, r);
    vec3 a = transpose(r) * (ro - mid[i] - off) + mid[i], d = transpose(r) * rd; float t; int id;
    // cheap miss
    vec3 oc = mid[i] * 0.6 - a; float al = dot(oc, d); if (dot(oc, oc) - al * al > 0.75) continue;
    if (enter(a, d, i * 5, 5, false, t, id) && t < best) { best = t; hit = i; side = id; hp = a + d * t; hn = shard[i * 5 + id].xyz; hd = d; M = S * r; far = length(off); }
  }
  if (hit < 0) return vec4(0.0);
  vec3 wn = M * hn, wd = M * hd;
  float facing = sat(-dot(wn, wd)), fres = 0.06 + 0.94 * pow(1.0 - facing, 5.0);
  bool cut = !whole && side != 0;
  vec3 glass = whole ? inner(hp, hd, hn, M, 0, N, true) : inner(hp, hd, hn, M, hit * 5, 5, false);
  vec3 m = M * (cut ? hp * 0.8 : mid[hit]);
  // a soft gradient down each facet, so none of them is one flat colour
  float fall = 0.80 + 0.30 * smoothstep(-1.0, 0.5, hp.y) + 0.12 * dot(wn, normalize(vec3(-0.5, 0.6, 0.6)));
  vec3 tint = logo(m, 1.0) * fall * fall; tint = mix(vec3(dot(tint, vec3(0.3, 0.5, 0.2))), tint, 1.35);
  float rest = ramp(70.0, 108.0, f);
  vec3 c = tint * mix(0.34, 0.86, rest) + glass * mix(tint * 1.5 + 0.10, tint * 1.1 + 0.12, rest);
  c += env(reflect(wd, wn)) * fres * 1.1 + pow(sat(dot(reflect(wd, wn), normalize(vec3(-0.35, 0.8, 0.6)))), 24.0) * vec3(0.5, 0.56, 0.7);
  float e = whole ? edgeOf(hp, hit, 0, N, true) : edgeOf(hp, side, hit * 5, 5, false);
  float line = exp(-pow(e / 0.0062, 2.0));
  c += vec3(0.74, 0.82, 1.0) * line * mix(0.9, 0.62, rest);
  // the moment it closes: light runs out of the seams
  float pulse = exp(-pow((f - SNAP) / (f < SNAP ? 2.2 : 7.0), 2.0));
  c += vec3(0.52, 0.68, 1.0) * pulse * (0.16 + 1.6 * exp(-pow(e / 0.05, 2.0)));
  float dim = whole ? 1.0 : mix(1.0, 0.16, sat((far - 0.3) / 3.6)) * ramp(-6.0, 12.0, f);
  return vec4(c * dim, 1.0);
}

vec3 sky(vec2 uv, float f) {
  vec3 c = vec3(0.0005, 0.0007, 0.0024);
  float a = ramp(0.0, 46.0, f), drift = f * 0.0011;
  #define G(x, y, r, col) c += col * exp(-dot(uv - vec2(x, y), uv - vec2(x, y)) / (r * r))
  G(-0.50 + drift, 0.30, 0.66, lin(vec3(0.16, 0.34, 0.86)) * 0.20 * a);
  G(0.52 - drift, 0.22, 0.64, lin(vec3(0.46, 0.24, 0.86)) * 0.19 * a);
  G(0.02, -0.46 + drift, 0.50, lin(vec3(0.78, 0.22, 0.56)) * 0.15 * a);
  G(0.0, 0.34, 1.25, lin(vec3(0.12, 0.16, 0.46)) * 0.12 * a);
  return c;
}
vec3 dust(vec2 uv, float f) {
  vec3 c = vec3(0.0); float on = ramp(0.0, 24.0, f);
  for (int i = 0; i < 46; i++) {
    float k = float(i), z = h1(k + 5.0), s = mix(0.0016, 0.0078, z * z);
    vec2 p = vec2((h1(k) * 2.0 - 1.0) * 1.85 + sin(f / 50.0 + k) * 0.02, fract(h1(k + 90.0) + f * (0.0004 + 0.0012 * z)) * 2.2 - 1.1);
    float d = length(uv - p);
    c += vec3(0.62, 0.74, 1.0) * exp(-pow(d / s, 2.0)) * mix(0.35, 0.05, z) * on;
  }
  return c;
}

void main() {
  vec2 px = gl_FragCoord.xy; float f0 = F;
  vec2 uv0 = (px * 2.0 - res) / res.y;
  vec3 sum = vec3(0.0); const int S = 20;
  for (int s = 0; s < S; s++) {
    float a = (float(s) + h2(px + seed)) / float(S);
    vec2 j = vec2(fract(a * 7.0 + 0.37), fract(float(s) * 0.618034)) - 0.5;
    vec2 uv = ((px + j) * 2.0 - res) / res.y;
    // the shutter stays open for half a picture, so fast shards smear instead of jumping
    float f = f0 + (a - 0.5) * speed * 0.8;
    vec4 g = gem(uv, f);
    vec3 b = vec3(0.0);
    if (uv.y < FLOOR) {
      // polished floor: the stone again, upside down, blurrier and weaker with distance
      float down = FLOOR - uv.y; vec2 w = vec2(h2(px + float(s) * 17.0) - 0.5, h2(px + float(s) * 31.0 + 7.0) - 0.5);
      vec4 m = gem(vec2(uv.x, 2.0 * FLOOR - uv.y) + w * down * vec2(0.14, 0.20), f);
      b = m.rgb * 0.30 * exp(-down * 5.5) * ramp(40.0, 66.0, f);
    }
    sum += mix(b + sky(uv, f), g.rgb, g.a);
  }
  vec3 c = sum / float(S);
  float cover = gem(uv0, f0).a;
  c += dust(uv0, f0) * (1.0 - cover);
  // the stone lights the air around it
  vec2 g = uv0 - C + vec2(0.0, 0.16); float r = length(g * vec2(0.92, 1.0));
  float pulse = exp(-pow((f0 - SNAP) / (f0 < SNAP ? 2.6 : 10.0), 2.0));
  c += (vec3(0.10, 0.16, 0.42) * exp(-r * r / 0.22) * (0.10 * ramp(20.0, 60.0, f0)) + vec3(0.30, 0.42, 1.0) * exp(-r * r / 0.30) * pulse * 0.30) * (1.0 - cover * 0.7);
  // where the stone stands on the floor
  float fl = ramp(44.0, 72.0, f0), dy = uv0.y - FLOOR;
  c += vec3(0.24, 0.32, 0.9) * exp(-pow(uv0.x / 0.42, 2.0)) * exp(-pow(dy / 0.026, 2.0)) * 0.12 * fl;
  c += vec3(0.6, 0.7, 1.0) * exp(-pow(uv0.x / 0.46, 2.0)) * exp(-pow(dy / 0.0022, 2.0)) * 0.22 * fl;
  c *= 1.0 - 0.34 * smoothstep(0.9, 2.1, length(uv0 * vec2(0.86, 1.0)));
  c *= 1.0 - ramp(107.0, 120.0, f0);
  c = pow(1.0 - exp(-c * 1.25), vec3(1.0 / 2.2));
  // noise of one step, so the soft light never breaks into rings
  c += (h2(px + seed * 1.7) + h2(px.yx + seed * 2.3 + 11.0) - 1.0) / 110.0;
  o = vec4(c, 1.0);
}`

/** Prepares a canvas; the result draws one frame (0..120) into it. */
export function makeGem(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false })
  if (!gl) throw new Error('WebGL 2 is needed to render the gem')
  const prog = gl.createProgram()!
  for (const [kind, src] of [[gl.VERTEX_SHADER, '#version 300 es\nin vec2 p; void main() { gl_Position = vec4(p, 0, 1); }'], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const s = gl.createShader(kind)!; gl.shaderSource(s, src); gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    gl.attachShader(prog, s)
  }
  gl.linkProgram(prog); gl.useProgram(prog)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const at = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0)
  const u = (n: string) => gl.getUniformLocation(prog, n)
  gl.uniform2f(u('res'), canvas.width, canvas.height)
  gl.uniform4fv(u('outer'), outer.flat()); gl.uniform4fv(u('shard'), shard.flat()); gl.uniform3fv(u('mid'), centres.flat())
  const F = u('F'), speed = u('speed'), seed = u('seed')
  return (f: number, sp: number) => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform1f(F, f); gl.uniform1f(speed, sp); gl.uniform1f(seed, (f * 13.7) % 97)
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.finish()
  }
}
