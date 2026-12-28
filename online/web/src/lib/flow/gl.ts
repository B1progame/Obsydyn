// A small WebGL2 renderer: instanced crystal, additive light, a bloom chain. No library.
import { PRISM_VS, PRISM_FS, FX_VS, FX_FS, FULL_VS, SKY_FS, DOWN_FS, UP_FS, COMP_FS } from "./shaders";
import type { Frame } from "./scene";

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation> };
type Target = { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number };

export const SOLID_STRIDE = 16, FX_STRIDE = 12;

function prismMesh() {
  const out: number[] = [];
  const tri = (a: number[], b: number[], c: number[], quad = false) => {
    // in side quads the diagonal is not an edge, so it never lights up
    const bary = quad ? [[1, 0, 1], [0, 1, 1], [0, 0, 1]] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    [a, b, c].forEach((v, i) => out.push(...v, ...bary[i]));
  };
  const ring = (i: number, y: number) => [Math.cos((i / 6) * Math.PI * 2), y, Math.sin((i / 6) * Math.PI * 2)];
  for (let i = 0; i < 6; i++) {
    const a = ring(i, -0.78), b = ring(i + 1, -0.78), c = ring(i + 1, 0.78), d = ring(i, 0.78);
    // (a,b,c): the edge c-a is the diagonal -> component of b stays 1
    out.push(...a, 1, 1, 0, ...b, 0, 1, 0, ...c, 0, 1, 1);
    out.push(...a, 1, 0, 1, ...c, 0, 1, 1, ...d, 0, 0, 1);
    tri(d, c, [0, 1, 0]);
    tri(b, a, [0, -1, 0]);
  }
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

  const prism = compile(PRISM_VS, PRISM_FS), fx = compile(FX_VS, FX_FS), sky = compile(FULL_VS, SKY_FS);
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

  const mesh = prismMesh(), meshCount = mesh.length / 6;
  const solidVao = vao();
  buffer(mesh); attr(0, 3, 6, 0); attr(1, 3, 6, 3);
  const solidBuf = buffer();
  for (let i = 0; i < 4; i++) attr(2 + i, 4, SOLID_STRIDE, i * 4, 1);
  const fxVao = vao();
  buffer(new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1])); attr(0, 2, 2, 0);
  const fxBuf = buffer();
  for (let i = 0; i < 3; i++) attr(1 + i, 4, FX_STRIDE, i * 4, 1);
  const emptyVao = vao();
  gl.bindVertexArray(null);

  let targets: Target[] = [], msaa: { fb: WebGLFramebuffer; color: WebGLRenderbuffer; depth: WebGLRenderbuffer } | null = null;
  let W = 0, H = 0;
  const makeTarget = (w: number, h: number): Target => {
    const tex = gl.createTexture()!, fb = gl.createFramebuffer()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, format, w, h, 0, gl.RGBA, type, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  };
  const dropTargets = () => {
    for (const t of targets) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); }
    if (msaa) { gl.deleteFramebuffer(msaa.fb); gl.deleteRenderbuffer(msaa.color); gl.deleteRenderbuffer(msaa.depth); }
    targets = []; msaa = null;
  };

  function resize(w: number, h: number) {
    if (w === W && h === H) return;
    W = canvas.width = w; H = canvas.height = h;
    dropTargets();
    targets.push(makeTarget(w, h));
    for (let i = 1; i <= 5; i++) targets.push(makeTarget(Math.max(1, w >> i), Math.max(1, h >> i)));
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
    gl.uniform3fv(p.u.uCam, f.cam); gl.uniform2fv(p.u.uLook, f.look); gl.uniform2fv(p.u.uBend, f.bend);
    gl.uniform2fv(p.u.uFocal, f.focal); gl.uniform2fv(p.u.uRoll, f.roll);
  };
  const pass = (p: Prog, src: WebGLTexture, sw: number, sh: number, dst: Target) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, dst.w, dst.h);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src);
    gl.uniform1i(p.u.uTex, 0); gl.uniform2f(p.u.uTexel, 1 / sw, 1 / sh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  function draw(f: Frame) {
    if (!msaa || gl!.isContextLost()) return;
    const g = gl!;
    g.bindFramebuffer(g.FRAMEBUFFER, msaa.fb); g.viewport(0, 0, W, H);
    g.disable(g.DEPTH_TEST); g.disable(g.BLEND); g.depthMask(true);
    g.clearBufferfi(g.DEPTH_STENCIL, 0, 1, 0);
    g.bindVertexArray(emptyVao);
    g.useProgram(sky.p);
    g.uniform3fv(sky.u.uFog, f.fog); g.uniform3fv(sky.u.uRim, f.rim); g.uniform2fv(sky.u.uVanish, f.vanish);
    g.uniform1f(sky.u.uAspect, W / H); g.uniform1f(sky.u.uTime, f.time); g.uniform1f(sky.u.uOpen, f.open);
    g.uniform1f(sky.u.uEnc, enc); g.uniform1f(sky.u.uPulse, f.pulse);
    g.drawArrays(g.TRIANGLES, 0, 3);

    g.enable(g.DEPTH_TEST);
    view(prism, f);
    g.uniform3fv(prism.u.uFog, f.fog); g.uniform3fv(prism.u.uRim, f.rim); g.uniform3fv(prism.u.uHazard, f.hazard); g.uniform3fv(prism.u.uShip, f.ship);
    g.uniform4fv(prism.u.uLightPos, f.lightPos); g.uniform3fv(prism.u.uLightCol, f.lightCol);
    g.uniform1f(prism.u.uTime, f.time); g.uniform1f(prism.u.uEnc, enc);
    g.bindVertexArray(solidVao);
    g.bindBuffer(g.ARRAY_BUFFER, solidBuf);
    g.bufferData(g.ARRAY_BUFFER, f.solid.subarray(0, (f.solids + f.ghosts) * SOLID_STRIDE), g.STREAM_DRAW);
    for (let i = 0; i < 4; i++) attr(2 + i, 4, SOLID_STRIDE, i * 4, 1);
    g.drawArraysInstanced(g.TRIANGLES, 0, meshCount, f.solids);
    g.depthMask(false); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE);
    if (f.ghosts) {
      for (let i = 0; i < 4; i++) attr(2 + i, 4, SOLID_STRIDE, f.solids * SOLID_STRIDE + i * 4, 1);
      g.drawArraysInstanced(g.TRIANGLES, 0, meshCount, f.ghosts);
    }
    view(fx, f);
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
      g.uniform1f(down.u.uCut, i === 1 ? 0.45 : 0);
      pass(down, targets[i - 1].tex, targets[i - 1].w, targets[i - 1].h, targets[i]);
    }
    g.useProgram(up.p); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE);
    for (let i = targets.length - 1; i > 1; i--) pass(up, targets[i].tex, targets[i].w, targets[i].h, targets[i - 1]);
    g.disable(g.BLEND);

    g.bindFramebuffer(g.FRAMEBUFFER, null); g.viewport(0, 0, W, H);
    g.useProgram(comp.p);
    g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, targets[0].tex); g.uniform1i(comp.u.uScene, 0);
    g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D, targets[1].tex); g.uniform1i(comp.u.uBloom, 1);
    g.uniform2fv(comp.u.uVanish, f.vanish); g.uniform2fv(comp.u.uRippleAt, f.rippleAt);
    g.uniform1f(comp.u.uAspect, W / H); g.uniform1f(comp.u.uTime, f.time % 10); g.uniform1f(comp.u.uChroma, f.chroma);
    g.uniform1f(comp.u.uRipple, f.ripple); g.uniform1f(comp.u.uFlash, f.flash); g.uniform1f(comp.u.uEnc, enc);
    g.uniform3fv(comp.u.uRim, f.rim);
    g.drawArrays(g.TRIANGLES, 0, 3);
    g.activeTexture(g.TEXTURE0);
  }

  function dispose(lose = true) {
    dropTargets();
    buffers.forEach((b) => gl!.deleteBuffer(b));
    vaos.forEach((v) => gl!.deleteVertexArray(v));
    for (const p of [prism, fx, sky, down, up, comp]) gl!.deleteProgram(p.p);
    // hands the context back at once; browsers only allow a handful
    if (lose) gl!.getExtension("WEBGL_lose_context")?.loseContext();
  }

  return { kind: "webgl" as const, resize, draw, dispose };
}
