// Without WebGL2: the same frame, drawn simply. Planet as a disc, crystals as diamonds, light as lines.
import { SOLID_STRIDE, FX_STRIDE } from "./gl";
import { screenOf, type Frame, type V3 } from "./scene";

export function createRenderer2d(canvas: HTMLCanvasElement) {
  const g = canvas.getContext("2d", { alpha: false });
  if (!g) return null;
  const css = (c: ArrayLike<number>, a = 1, at = 0) => `rgba(${[0, 1, 2].map((i) => Math.round(255 * Math.min(1, Math.sqrt(Math.max(0, c[at + i]))))).join(",")},${a})`;
  function draw(f: Frame) {
    const W = canvas.width, H = canvas.height, c = g!;
    const at = (p: V3): [number, number] => { const [x, y] = screenOf(f, p); return [x * W, (1 - y) * H]; };
    c.globalCompositeOperation = "source-over";
    c.fillStyle = css(f.sky); c.fillRect(0, 0, W, H);
    // the planet: its outline as the camera sees it
    const R = f.planet[3], cy = f.planet[1], cz = f.planet[2];
    if (R > 0) {
      const dy = cy - f.cam[1], dz = cz - f.cam[2], d = Math.hypot(dy, dz), rim = Math.asin(Math.min(1, R / d));
      const toward = Math.atan2(dy, dz), top = toward + rim, l = Math.sqrt(d * d - R * R);
      const [, y] = at([f.cam[0], f.cam[1] + Math.sin(top) * l, f.cam[2] + Math.cos(top) * l]);
      const rad = Math.max(W, H) * 1.3;
      const k = c.createRadialGradient(W / 2, y + rad, rad * 0.8, W / 2, y + rad, rad);
      k.addColorStop(0, css(f.deep)); k.addColorStop(0.9, css(f.mid)); k.addColorStop(1, css(f.atm));
      c.fillStyle = k; c.beginPath(); c.arc(W / 2, y + rad, rad, 0, Math.PI * 2); c.fill();
    }
    const px = (p: V3, size: number) => (size * f.focal[1] * H) / 2 / Math.max(1, p[2] - f.cam[2]);
    for (const [data, n] of [[f.moon, f.moons], [f.solid, f.solids]] as const) for (let i = 0; i < n * SOLID_STRIDE; i += SOLID_STRIDE) {
      const p: V3 = [data[i], data[i + 1], data[i + 2]], kind = data[i + 3];
      if (p[2] - f.cam[2] < 2 || data[i + 15] < 0.1) continue;
      const [x, y] = at(p), r = px(p, Math.hypot(data[i + 8], data[i + 9], data[i + 10]) * (kind === 4 ? 1 : 0.7));
      c.fillStyle = kind === 1 || kind === 4 ? css(f.hazard, data[i + 15]) : css(f.rim, data[i + 15]);
      c.beginPath();
      if (kind === 4) c.arc(x, y, r, 0, Math.PI * 2); else { c.moveTo(x, y - r); c.lineTo(x + r * 0.6, y); c.lineTo(x, y + r); c.lineTo(x - r * 0.6, y); }
      c.fill();
    }
    c.globalCompositeOperation = "lighter"; c.lineCap = "round";
    for (let i = 0; i < f.fxs * FX_STRIDE; i += FX_STRIDE) {
      const a: V3 = [f.fx[i], f.fx[i + 1], f.fx[i + 2]], b: V3 = [f.fx[i + 4], f.fx[i + 5], f.fx[i + 6]];
      if (a[2] - f.cam[2] < 2 || b[2] - f.cam[2] < 2) continue;
      const [x, y] = at(a), [x2, y2] = at(b);
      c.strokeStyle = css(f.fx, Math.min(1, f.fx[i + 7]), i + 8); c.lineWidth = Math.max(1, px(a, f.fx[i + 3]));
      c.beginPath(); c.moveTo(x, y); c.lineTo(x2 + 0.1, y2); c.stroke();
    }
  }
  return { kind: "2d" as const, resize(w: number, h: number) { canvas.width = w; canvas.height = h; }, draw, dispose() {} };
}
