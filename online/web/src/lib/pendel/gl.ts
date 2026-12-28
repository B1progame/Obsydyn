// Pendel's WebGL2 renderer: the sky and the sea below in one pass at lower resolution, then the waves, instanced
// crystal and additive light, a bloom chain, one composite. No library.
import { FULL_VS, NOISE_FS, SKY_FS, COPY_FS, WAVE_VS, WAVE_FS, SOLID_VS, SOLID_FS, FX_VS, FX_FS, DOWN_FS, UP_FS, COMP_FS } from "./shaders";
import type { Frame } from "./scene";

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation> };
type Target = { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };

export const SOLID_STRIDE = 16, FX_STRIDE = 12, WAVE_STRIDE = 9;
/** how much of the full resolution the sky is painted in */
const SKY_SCALE = 0.6;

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
/** a double pyramid: the crystal itself */
function gemMesh() {
  const out: number[] = [];
  for (let i = 0; i < 6; i++) {
    const p = (k: number) => [Math.cos((k / 6) * Math.PI * 2), 0, Math.sin((k / 6) * Math.PI * 2)];
    for (const tip of [1, -1]) out.push(0, tip, 0, 1, 0, 0, ...p(i), 0, 1, 0, ...p(i + 1), 0, 0, 1);
  }
  return new Float32Array(out);
}

export type Renderer = NonNullable<ReturnType<typeof createRenderer>>;

/** a graphics chip that is only pretended to is slower than the flat painter. Asked on a canvas of its own:
 *  a canvas that once had a WebGL context gives no flat one any more. */
function pretended() {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return true;
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

export function createRenderer(canvas: HTMLCanvasElement) {
  if (pretended()) return null;
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const float = !!(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  const format = float ? gl.RGBA16F : gl.RGBA8, type = float ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  const enc = float ? 1 : 0.5;
  // fine screens need no smoothing of edges, and phones pay dearly for it
  const samples = Math.min((globalThis.devicePixelRatio || 1) >= 2 ? 0 : 4, Math.max(0, ...((gl.getInternalformatParameter(gl.RENDERBUFFER, format, gl.SAMPLES) as Int32Array | null) ?? [0])));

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

  const sky = compile(FULL_VS, SKY_FS), copy = compile(FULL_VS, COPY_FS), wave = compile(WAVE_VS, WAVE_FS), solid = compile(SOLID_VS, SOLID_FS), fx = compile(FX_VS, FX_FS);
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
  const prisms = shape(prismMesh()), gems = shape(gemMesh());
  const waveVao = vao(), waveBuf = buffer();
  for (let i = 0; i < 3; i++) attr(i, 3, WAVE_STRIDE, i * 3);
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
    gl.uniform3fv(p.u.uCam, f.cam); gl.uniform3fv(p.u.uR, f.right); gl.uniform3fv(p.u.uU, f.up); gl.uniform3fv(p.u.uF, f.fwd); gl.uniform2fv(p.u.uFocal, f.focal);
    const c = f.colors;
    ["uZen", "uHor", "uSea", "uLit", "uGlass", "uAcc", "uSunCol"].forEach((n, i) => gl.uniform3fv(p.u[n], c.subarray(i * 3, i * 3 + 3)));
    gl.uniform3fv(p.u.uSun, f.sun); gl.uniform4fv(p.u.uW, f.weights); gl.uniform1f(p.u.uTime, f.time); gl.uniform1f(p.u.uBolt, f.bolt);
    gl.uniform1f(p.u.uEnc, enc); gl.uniform1i(p.u.uNoise, 2);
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
    g.bindFramebuffer(g.FRAMEBUFFER, back.fb); g.viewport(0, 0, back.w, back.h);
    g.bindVertexArray(emptyVao);
    bind(2, noise);
    view(sky, f);
    g.uniform1f(sky.u.uOff, f.off);
    g.drawArrays(g.TRIANGLES, 0, 3);

    g.bindFramebuffer(g.FRAMEBUFFER, msaa.fb); g.viewport(0, 0, W, H);
    g.clearBufferfi(g.DEPTH_STENCIL, 0, 1, 0);
    g.useProgram(copy.p); bind(0, back.tex); g.uniform1i(copy.u.uTex, 0);
    g.drawArrays(g.TRIANGLES, 0, 3);

    g.enable(g.DEPTH_TEST); g.depthFunc(g.LEQUAL);
    g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    // scenery and things first, then the glass of the waves over what lies behind it
    view(solid, f);
    for (const [m, data, n] of [[gems, f.gem, f.gems], [prisms, f.solid, f.solids]] as const) {
      if (!n) continue;
      g.bindVertexArray(m.v);
      g.bindBuffer(g.ARRAY_BUFFER, m.inst);
      g.bufferData(g.ARRAY_BUFFER, data.subarray(0, n * SOLID_STRIDE), g.STREAM_DRAW);
      g.drawArraysInstanced(g.TRIANGLES, 0, m.count, n);
    }
    if (f.waves) {
      view(wave, f);
      g.bindVertexArray(waveVao);
      g.bindBuffer(g.ARRAY_BUFFER, waveBuf);
      g.bufferData(g.ARRAY_BUFFER, f.wave.subarray(0, f.waves * WAVE_STRIDE), g.STREAM_DRAW);
      g.drawArrays(g.TRIANGLES, 0, f.waves);
    }
    g.depthMask(false); g.blendFunc(g.ONE, g.ONE);
    view(fx, f);
    g.uniform2f(fx.u.uRes, W, H);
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
    g.uniform1f(comp.u.uTime, f.time % 20); g.uniform1f(comp.u.uRush, f.rush); g.uniform1f(comp.u.uFlash, f.flash); g.uniform1f(comp.u.uEnc, enc);
    g.uniform3fv(comp.u.uAcc, f.colors.subarray(15, 18));
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.activeTexture(g.TEXTURE0);
  }

  function dispose(lose = true) {
    dropTargets();
    gl!.deleteTexture(noise);
    buffers.forEach((b) => gl!.deleteBuffer(b));
    vaos.forEach((v) => gl!.deleteVertexArray(v));
    for (const p of [sky, copy, wave, solid, fx, down, up, comp]) gl!.deleteProgram(p.p);
    // hands the context back at once; browsers only allow a handful
    if (lose) gl!.getExtension("WEBGL_lose_context")?.loseContext();
  }

  return { kind: "webgl" as const, resize, draw, dispose };
}
