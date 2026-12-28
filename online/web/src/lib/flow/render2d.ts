// Without WebGL: the same frame, drawn as glowing lines on a 2D canvas. Plain, but fully playable.
import { SOLID_STRIDE } from "./gl";
import type { Frame } from "./scene";

export function createRenderer2d(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const rgb = (c: ArrayLike<number>, a: number) => `rgba(${(c[0] * 255) | 0},${(c[1] * 255) | 0},${(c[2] * 255) | 0},${a})`;
  return {
    kind: "2d" as const,
    resize(w: number, h: number) { if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } },
    draw(f: Frame) {
      const W = canvas.width, H = canvas.height;
      const project = (x: number, y: number, z: number): [number, number, number] | null => {
        const far = Math.max(z, 0) ** 2;
        x += f.bend[0] * far - f.cam[0]; y += f.bend[1] * far - f.cam[1];
        const vz = z - f.cam[2];
        if (vz < 2) return null;
        x -= vz * f.look[0]; y -= vz * f.look[1];
        return [(1 + ((x * f.roll[0] - y * f.roll[1]) * f.focal[0]) / vz) * W / 2, (1 - ((x * f.roll[1] + y * f.roll[0]) * f.focal[1]) / vz) * H / 2, vz];
      };
      ctx.fillStyle = rgb(f.fog, 1); ctx.fillRect(0, 0, W, H);
      // far first
      const order = Array.from({ length: f.solids + f.ghosts }, (_, i) => i * SOLID_STRIDE).sort((a, b) => f.solid[b + 2] - f.solid[a + 2]);
      for (const i of order) {
        const s = f.solid, kind = s[i + 3];
        const a = project(s[i] - s[i + 8], s[i + 1] - s[i + 9], s[i + 2] - s[i + 10]);
        const b = project(s[i] + s[i + 8], s[i + 1] + s[i + 9], s[i + 2] + s[i + 10]);
        if (!a || !b) continue;
        if (kind === 1 && s[i + 2] < 0) continue; // already passed: it would cover the screen
        if (kind === 3) {
          if (Math.hypot(s[i + 8], s[i + 9], s[i + 10]) > 0.6 && Math.hypot(s[i + 8], s[i + 9], s[i + 10]) < 1) continue; // wings are part of the arrow
          // the shard as a clear arrow head; the small pieces of a crash as dots
          const c = project(s[i], s[i + 1], s[i + 2])!;
          const u = (0.36 * f.focal[1] * H) / c[2] * Math.min(1, Math.hypot(s[i + 8], s[i + 9], s[i + 10]));
          ctx.fillStyle = rgb(f.ship, 0.95);
          ctx.beginPath(); ctx.moveTo(c[0], c[1] - u); ctx.lineTo(c[0] + u * 0.8, c[1] + u * 0.6); ctx.lineTo(c[0], c[1] + u * 0.2); ctx.lineTo(c[0] - u * 0.8, c[1] + u * 0.6); ctx.fill();
          continue;
        }
        const near = (a[2] + b[2]) / 2, width = Math.hypot(s[i + 4], s[i + 5], s[i + 6]) * f.focal[1] * H / near; // its true thickness, so hits look fair
        const fade = Math.max(0.05, 1 - near / 130);
        const col = kind === 1 ? f.hazard : kind === 4 ? f.ship : f.rim;
        ctx.strokeStyle = rgb(col, kind === 0 ? fade * 0.3 : kind === 4 ? 0.3 : Math.min(1, fade * 1.2));
        ctx.lineWidth = Math.max(1, kind === 0 ? width * 0.14 : width);
        ctx.lineCap = kind === 1 ? "butt" : "round";
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
    },
    dispose() {},
  };
}
