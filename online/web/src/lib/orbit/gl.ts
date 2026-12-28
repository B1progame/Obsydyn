// Orbit's WebGL2 renderer, built the way Flow's is: sky and planets in one pass at lower resolution,
// instanced crystal and additive light on top, a bloom chain, one composite. No library.
import { FULL_VS, NOISE_FS, SKY_FS, COPY_FS, SOLID_VS, SOLID_FS, FX_VS, FX_FS, DOWN_FS, UP_FS, COMP_FS } from "./shaders";
import type { Frame } from "./scene";

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation> };
type Target = { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };

export const SOLID_STRIDE = 16, FX_STRIDE = 12;
/** how much of the full resolution the planets are painted in */
const SKY_SCALE = 0.62;

type V = number[];
function prismMesh() {
  const out: number[] = [];
  const tri = (a: V, b: V, c: V) => [a, b, c].forEach((v, i) => out.push(...v, ...[[1, 0, 0], [0, 1, 0], [0, 0, 1]][i]));
  const ring = (i: number, y: number) => [Math.cos((i / 6) * Math.PI * 2), y, Math.sin((i / 6) * Math.PI * 2)];
  for (let i = 0; i < 6; i++) {
    const a = ring(i, -0.6), b = ring(i + 1, -0.6), c = ring(i + 1, 0.6), d = ring(i, 0.6);
    // in side quads the diagonal is not an edge, so it never lights up
    out.push(...a, 1, 1, 0, ...b, 0, 1, 0, ...c, 0, 1, 1);
    out.push(...a, 1, 0, 1, ...c, 0, 1, 1, ...d, 0, 0, 1);
    tri(d, c, [0, 1, 0]);
    tri(b, a, [0, -1, 0]);
  }
  return new Float32Array(out);
}
/** a lumpy ball for moons: a subdivided icosahedron, each corner pushed in or out */
function rockMesh() {
  const t = (1 + Math.sqrt(5)) / 2;
  const P: V[] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  const F = [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1];
  const unit = (v: V) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
  const bump = (v: V) => { const k = 1 + 0.13 * Math.sin(v[0] * 5.1 + v[1] * 2.3) * Math.sin(v[2] * 4.3 - v[0] * 3.1) + 0.06 * Math.sin(v[1] * 11 + v[2] * 7); return v.map((x) => x * k); };
  const out: number[] = [];
  const split = (a: V, b: V, c: V, n: number) => {
    if (!n) { for (const v of [a, b, c]) out.push(...bump(v), 1, 1, 1); return; }
    const ab = unit(a.map((x, i) => x + b[i])), bc = unit(b.map((x, i) => x + c[i])), ca = unit(c.map((x, i) => x + a[i]));
    split(a, ab, ca, n - 1); split(ab, b, bc, n - 1); split(ca, bc, c, n - 1); split(ab, bc, ca, n - 1);
  };
  for (let i = 0; i < F.length; i += 3) split(unit(P[F[i]]), unit(P[F[i + 1]]), unit(P[F[i + 2]]), 2);
  return new Float32Array(out);
}

export type Renderer = NonNullable<ReturnType<typeof createRenderer>>;

export function createRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const float = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  const format = float ? gl.RGBA16F : gl.RGBA8, type = float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const enc = float ? 1 : 0.5;
  const samples = Math.min(4, Math.max(0, ...((gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array | null) ?? [0])));

  const compile = (vs: string, fs: string): Prog => {
    const p = gl.createProgram()!;
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const s = gl.createShader(t)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
      gl.attachShader(p, s); gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    const u: Prog["u"] = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i)!.name.replace("[0]", "");
      u[name] = gl.getUniformLocation(p, name)!;
    }
    return { p, u };
  };

  const sky = compile(FULL_VS, SKY_FS), copy = compile(FULL_VS, COPY_FS), solid = compile(SOLID_VS, SOLID_FS), fx = compile(FX_VS, FX_FS);
  const down = compile(FULL_VS, DOWN_FS), up = compile(FULL_VS, UP_FS), comp = compile(FULL_VS, COMP_FS);

  const buffers: WebGLBuffer[] = [], vaos: WebGLVertexArrayObject[] = [];
  const buffer = (data?: Float32Array) => {
    const b = gl.createBuffer()!; buffers.push(b);
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  };
  const vao = () => { const v = gl.createVertexArray()!; vaos.push(v); gl.bindVertexArray(v); return v; };
  const attr = (loc: number, size: number, stride: number, offset: number, divisor = 0) => {
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride * 4, offset * 4);
    gl.vertexAttribDivisor(loc, divisor);
  };
  const shape = (mesh: Float32Array) => {
    const v = vao();
    buffer(mesh); attr(0, 3, 6, 0); attr(1, 3, 6, 3);
    const inst = buffer();
    for (let i = 0; i < 4; i++) attr(2 + i, 4, SOLID_STRIDE, i * 4, 1);
    return { v, inst, count: mesh.length / 6 };
  };
  const prisms = shape(prismMesh()), rocks = shape(rockMesh());
  const fxVao = vao();
  buffer(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])); attr(0, 2, 2, 0);
  const fxBuf = buffer();
  for (let i = 0; i < 3; i++) attr(1 + i, 4, FX_STRIDE, i * 4, 1);
  const emptyVao = vao();
  gl.bindVertexArray(null);

  const texture = (w: number, h: number, fmt: number, t: number, wrap: number, min: number) => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, gl.RGBA, t, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  };
  // the noise every surface is made of, painted once on the graphics chip
  const NOISE = 512;
  const noise = texture(NOISE, NOISE, gl.RGBA8, gl.UNSIGNED_BYTE, gl.REPEAT, gl.LINEAR_MIPMAP_LINEAR);
  {
    const fb = gl.createFramebuffer()!, prog = compile(FULL_VS, NOISE_FS);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, noise, 0);
    gl.viewport(0, 0, NOISE, NOISE); gl.useProgram(prog.p); gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.deleteFramebuffer(fb); gl.deleteProgram(prog.p);
  }

  let targets: Target[] = [], back: Target | null = null, msaa: { fb: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  let W = 0, H = 0;
  const makeTarget = (w: number, h: number): Target => {
    const tex = texture(w, h, format, type, gl.CLAMP_TO_EDGE, gl.LINEAR), fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  };
  const dropTargets = () => {
    for (const t of back ? [...targets, back] : targets) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    if (msaa) { gl.deleteFramebuffer(msaa.fb); gl.deleteRenderbuffer(msaa.color); gl.deleteRenderbuffer(msaa.depth); }
    targets = []; msaa = null; back = null;
  };

  function resize(w: number, h: number) {
    if (w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h;
    dropTargets();
    back = makeTarget(Math.max(1, Math.round(w * SKY_SCALE)), Math.max(1, Math.round(h * SKY_SCALE)));
    targets.push(makeTarget(w, h));
    for (let i = 1; i <= 4; i++) targets.push(makeTarget(Math.max(1, w >> i), Math.max(1, h >> i)));
    const fb = gl!.createFramebuffer()!, color = gl!.createRenderbuffer()!, depth = gl!.createRenderbuffer()!;
    gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
    gl!.bindRenderbuffer(gl!.RENDERBUFFER, color);
    gl!.renderbufferStorageMultisample(gl!.RENDERBUFFER, samples, format, w, h);
    gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.RENDERBUFFER, color);
    gl!.bindRenderbuffer(gl!.RENDERBUFFER, depth);
    gl!.renderbufferStorageMultisample(gl!.RENDERBUFFER, samples, gl!.DEPTH_COMPONENT24, w, h);
    gl!.framebufferRenderbuffer(gl!.FRAMEBUFFER, gl!.DEPTH_ATTACHMENT, gl!.RENDERBUFFER, depth);
    msaa = { fb, color, depth };
  }

  const view = (p: Prog, f: Frame) => {
    gl.useProgram(p.p);
    gl.uniform3fv(p.u.uCam, f.cam); gl.uniform4fv(p.u.uView, f.view); gl.uniform2fv(p.u.uFocal, f.focal); gl.uniform2fv(p.u.uYaw, f.yaw);
  };
  const bind = (unit: number, tex: WebGLTexture) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
  const pass = (p: Prog, src: WebGLTexture, sw: number, sh: number, dst: Target) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, dst.w, dst.h);
    bind(0, src);
    gl.uniform1i(p.u.uTex, 0); gl.uniform2f(p.u.uTexel, 1 / sw, 1 / sh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  function draw(f: Frame) {
    if (!msaa || !back || gl!.isContextLost()) return;
    const g = gl!;
    g.disable(g.DEPTH_TEST); g.disable(g.BLEND); g.depthMask(true);
    // planets and sky
    g.bindFramebuffer(g.FRAMEBUFFER, back.fb); g.viewport(0, 0, back.w, back.h);
    g.bindVertexArray(emptyVao);
    view(sky, f);
    bind(2, noise); g.uniform1i(sky.u.uNoise, 2);
    g.uniform4fv(sky.u.uPlanet, f.planet); g.uniform1fv(sky.u.uSpin, f.spin); g.uniform1fv(sky.u.uKind, f.kind);
    g.uniform3fv(sky.u.uDeep, f.deep); g.uniform3fv(sky.u.uMid, f.mid); g.uniform3fv(sky.u.uBright, f.bright); g.uniform3fv(sky.u.uAtm, f.atm);
    g.uniform3fv(sky.u.uSkyCol, f.sky); g.uniform3fv(sky.u.uSun, f.sun);
    g.uniform4fv(sky.u.uTwin, f.twin); g.uniform3fv(sky.u.uTwinCol, f.twinCol); g.uniform1f(sky.u.uTime, f.time); g.uniform1f(sky.u.uEnc, enc); g.uniform1f(sky.u.uSkySpin, f.skySpin);
    g.drawArrays(g.TRIANGLES, 0, 3);

    g.bindFramebuffer(g.FRAMEBUFFER, msaa.fb); g.viewport(0, 0, W, H);
    g.clearBufferfi(g.DEPTH_STENCIL, 0, 1, 0);
    g.useProgram(copy.p); bind(0, back.tex); g.uniform1i(copy.u.uTex, 0);
    g.drawArrays(g.TRIANGLES, 0, 3);

    g.enable(g.DEPTH_TEST);
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    view(solid, f);
    g.uniform4fv(solid.u.uPlanet, f.planet); g.uniform1i(solid.u.uNoise, 2);
    g.uniform3fv(solid.u.uRim, f.rim); g.uniform3fv(solid.u.uHazard, f.hazard); g.uniform3fv(solid.u.uSun, f.sun); g.uniform3fv(solid.u.uFill, f.fill);
    g.uniform3fv(solid.u.uTop, f.top); g.uniform1f(solid.u.uTime, f.time); g.uniform1f(solid.u.uEnc, enc);
    for (const [m, data, n] of [[rocks, f.moon, f.moons], [prisms, f.solid, f.solids]] as const) {
      if (!n) continue;
      g.bindVertexArray(m.v);
      g.bindBuffer(g.ARRAY_BUFFER, m.inst);
      g.bufferData(g.ARRAY_BUFFER, data.subarray(0, n * SOLID_STRIDE), g.STREAM_DRAW);
      g.drawArraysInstanced(g.TRIANGLES, 0, m.count, n);
    }
    g.depthMask(false); g.blendFunc(g.ONE, g.ONE);
    view(fx, f);
    g.uniform4fv(fx.u.uPlanet, f.planet); g.uniform3fv(fx.u.uTop, f.top);
    g.uniform2f(fx.u.uRes, W, H); g.uniform1f(fx.u.uEnc, enc);
    g.bindVertexArray(fxVao);
    g.bindBuffer(g.ARRAY_BUFFER, fxBuf);
    g.bufferData(g.ARRAY_BUFFER, f.fx.subarray(0, f.fxs * FX_STRIDE), g.STREAM_DRAW);
    g.drawArraysInstanced(g.TRIANGLES, 0, 6, f.fxs);
    g.depthMask(true); g.disable(g.BLEND); g.disable(g.DEPTH_TEST);

    g.bindFramebuffer(g.READ_FRAMEBUFFER, msaa.fb); g.bindFramebuffer(g.DRAW_FRAMEBUFFER, targets[0].fb);
    g.blitFramebuffer(0, 0, W, H, 0, 0, W, H, g.COLOR_BUFFER_BIT, g.NEAREST);
    g.bindVertexArray(emptyVao);
    g.useProgram(down.p); g.uniform1f(down.u.uEnc, enc);
    for (let i = 1; i < targets.length; i++) {
      g.uniform1f(down.u.uCut, i === 1 ? 0.55 : 0);
      pass(down, targets[i - 1].tex, targets[i - 1].w, targets[i - 1].h, targets[i]);
    }
    g.useProgram(up.p); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE);
    for (let i = targets.length - 1; i > 1; i--) pass(up, targets[i].tex, targets[i].w, targets[i].h, targets[i - 1]);
    g.disable(g.BLEND);

    g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, W, H);
    g.useProgram(comp.p);
    bind(0, targets[0].tex); g.uniform1i(comp.u.uScene, 0);
    bind(1, targets[1].tex); g.uniform1i(comp.u.uBloom, 1);
    g.uniform1i(comp.u.uNoise, 2);
    g.uniform2fv(comp.u.uVanish, f.vanish); g.uniform2fv(comp.u.uRippleAt, f.rippleAt);
    g.uniform1f(comp.u.uAspect, W / H); g.uniform1f(comp.u.uTime, f.time % 20); g.uniform1f(comp.u.uRush, f.rush);
    g.uniform1f(comp.u.uRipple, f.ripple); g.uniform1f(comp.u.uFlash, f.flash); g.uniform1f(comp.u.uHeat, f.heat); g.uniform1f(comp.u.uEnc, enc);
    g.uniform3fv(comp.u.uRim, f.rim);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.activeTexture(g.TEXTURE0);
  }

  function dispose(lose = true) {
    dropTargets();
    gl!.deleteTexture(noise);
    buffers.forEach((b) => gl!.deleteBuffer(b));
    vaos.forEach((v) => gl!.deleteVertexArray(v));
    for (const p of [sky, copy, solid, fx, down, up, comp]) gl!.deleteProgram(p.p);
    // hands the context back at once; browsers only allow a handful
    if (lose) gl!.getExtension("WEBGL_lose_context")?.loseContext();
  }

  return { kind: "webgl" as const, resize, draw, dispose };
}
