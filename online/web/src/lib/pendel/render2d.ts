// Without WebGL2: the same frame, painted flat. Sky, the waves as shaded faces, crystals and light on top.
import { SOLID_STRIDE, FX_STRIDE, WAVE_STRIDE } from "./gl";
import type { Frame } from "./scene";

export function createRenderer2d(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d");
  if (!c) return null;
  let w = canvas.width, h = canvas.height;
  const rgb = (r: number, g: number, b: number, a = 1) => {
    // bright colours keep their hue instead of running into white
    const top = Math.max(1, r, g, b);
    return `rgba(${[r, g, b].map((v) => Math.round(255 * Math.pow(Math.max(0, v) / top, 0.6)))},${a})`;
  };
  function draw(f: Frame) {
    const g = c!, col = (i: number, k = 1, a = 1) => rgb(f.colors[i * 3] * k, f.colors[i * 3 + 1] * k, f.colors[i * 3 + 2] * k, a);
    const P = (x: number, y: number, z: number): [number, number, number] | null => {
      const dx = x - f.cam[0], dy = y - f.cam[1], dz = z - f.cam[2];
      const vz = dx * f.fwd[0] + dy * f.fwd[1] + dz * f.fwd[2];
      if (vz < 1) return null;
      return [w / 2 + ((dx * f.right[0] + dy * f.right[1] + dz * f.right[2]) * f.focal[0] * w) / (2 * vz), h / 2 - ((dx * f.up[0] + dy * f.up[1] + dz * f.up[2]) * f.focal[1] * h) / (2 * vz), vz];
    };
    // the horizon, as the camera sees it
    const level = Math.max(0.05, Math.min(0.9, 0.5 - (-f.fwd[1] / Math.hypot(f.fwd[0], f.fwd[2])) * f.focal[1] * 0.5));
    const sky = g.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, col(0)); sky.addColorStop(level, col(1)); sky.addColorStop(Math.min(1, level + 0.1), col(3, 0.7)); sky.addColorStop(1, col(2, 0.6));
    g.globalCompositeOperation = "source-over";
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    const face = (pts: ([number, number, number] | null)[], fill: string) => {
      if (pts.some((p) => !p)) return;
      g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p![0], p![1]) : g.moveTo(p![0], p![1]))); g.closePath();
      g.fillStyle = fill; g.fill();
    };
    for (let i = 0; i < f.solids; i++) {
      const o = i * SOLID_STRIDE, s = f.solid, kind = s[o + 3];
      const at = (x: number, y: number, z: number) => P(s[o] + s[o + 4] * x + s[o + 8] * y + s[o + 12] * z, s[o + 1] + s[o + 5] * x + s[o + 9] * y + s[o + 13] * z, s[o + 2] + s[o + 6] * x + s[o + 10] * y + s[o + 14] * z);
      const top = at(0, 1.1, 0), low = at(0, -1.1, 0), l = at(-1, 0, 0), r = at(1, 0, 0), m = at(0, 0, -1);
      const fill = (k: number) => (kind === 1 ? rgb(k, 0.05, 0.2 * k) : kind === 4 ? col(4, k * 1.4) : kind === 0 ? rgb(0.7 * k, 0.85 * k, k) : col(5, k * 0.6));
      face([top, l, low, m], fill(0.75)); face([top, m, low, r], fill(1));
    }
    const v = f.wave;
    for (let i = 0; i < f.waves; i += 6) {
      const at = (n: number) => (i + n) * WAVE_STRIDE, o = at(0), kind = v[o + 8];
      const down = Math.max(0, v[o + 5] * 2);
      const fill = kind === 1 || kind === 3 ? col(4, kind === 1 ? 0.8 : 0.45) : col(4, (kind === 0 ? 1.5 : 0.8) + down * 2.5 + (Math.floor(v[o + 7] / 4) & 1) * 0.3);
      face([0, 1, 2, 5].map((n) => P(v[at(n)], v[at(n) + 1], v[at(n) + 2])), fill);
      if (kind === 0) {
        g.strokeStyle = col(5, 0.9, 0.8); g.lineWidth = 1.5;
        for (const [a, b] of [[0, 1], [5, 2]]) { const p = P(v[at(a)], v[at(a) + 1], v[at(a) + 2]), q = P(v[at(b)], v[at(b) + 1], v[at(b) + 2]); if (p && q) { g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(q[0], q[1]); g.stroke(); } }
      }
    }
    for (let i = 0; i < f.gems; i++) {
      const o = i * SOLID_STRIDE, s = f.gem;
      const tip = (k: number) => P(s[o] + s[o + 8] * k, s[o + 1] + s[o + 9] * k, s[o + 2] + s[o + 10] * k);
      const mid = tip(0);
      if (!mid) continue;
      const r = (0.75 * f.focal[1] * h) / (2 * mid[2]);
      face([tip(1), [mid[0] - r, mid[1], mid[2]], tip(-1), [mid[0] + r, mid[1], mid[2]]], "#e8f2ff");
    }
    g.globalCompositeOperation = "lighter";
    g.lineCap = "round";
    for (let i = 0; i < f.fxs; i++) {
      const o = i * FX_STRIDE, x = f.fx, a = P(x[o], x[o + 1], x[o + 2]), b = P(x[o + 4], x[o + 5], x[o + 6]);
      if (!a || !b) continue;
      const size = Math.max(0.6, (x[o + 3] * f.focal[1] * h) / (2 * a[2]));
      // wide faint glows cost much on a slow machine and add little here
      if (x[o + 7] < 0.2) continue;
      g.strokeStyle = rgb(x[o + 8], x[o + 9], x[o + 10], Math.min(1, x[o + 7])); g.lineWidth = size;
      g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0] + 0.1, b[1]); g.stroke();
    }
  }
  return {
    kind: "2d" as const,
    resize(nw: number, nh: number) { w = canvas.width = Math.round(nw * 0.7); h = canvas.height = Math.round(nh * 0.7); },
    draw,
    dispose() { /* nothing held */ },
  };
}
