<!-- Screen effects painted on one canvas: fireworks of crystal shards, northern lights, snow, confetti, rain on
     the glass, a comet. No flashes of the whole screen, and messages stay readable through them; with less motion asked for, one still picture that fades in and out. -->
<script lang="ts">
  import { calm } from "../ui.svelte";

  let { fx, ms }: { fx: "fireworks" | "aurora" | "snow" | "confetti" | "rain" | "comet"; ms: number } = $props();
  const still = calm();

  // fixed "random" numbers: everyone sees the same picture
  const rnd = (i: number) => { const v = Math.sin(i * 91.7 + 13.1) * 43758.5453; return v - Math.floor(v); };

  function paint(c: HTMLCanvasElement) {
    const W = c.clientWidth || innerWidth, H = c.clientHeight || innerHeight;
    // the lights are soft: a third of the pixels is enough for them
    const k = fx === "aurora" ? 1 / 3 : Math.min(devicePixelRatio || 1, 1.5);
    c.width = Math.round(W * k); c.height = Math.round(H * k);
    const x = c.getContext("2d")!;
    const accent = getComputedStyle(c).getPropertyValue("--accent").trim() || "#8aa4ff";
    const veil = (a: number) => { x.globalCompositeOperation = "source-over"; x.globalAlpha = a; x.fillStyle = "#080a14"; x.fillRect(0, 0, W, H); };
    const shard = (px: number, py: number, r: number, turn: number, color: string) => {
      const a = Math.cos(turn), b = Math.sin(turn);
      x.fillStyle = color; x.beginPath();
      x.moveTo(px + a * r * 1.8, py + b * r * 1.8); x.lineTo(px - b * r * 0.7, py + a * r * 0.7);
      x.lineTo(px - a * r, py - b * r); x.lineTo(px + b * r * 0.7, py - a * r * 0.7); x.fill();
    };

    // [when, across, down, colour]: never more than two within a second
    const bursts: [number, number, number, string][] = [[0.1, 0.3, 0.3, accent], [0.65, 0.72, 0.22, "#ff8cc8"], [1.2, 0.46, 0.46, "#5cd2e8"], [1.75, 0.68, 0.38, "#ffc062"]];
    function fireworks(t: number) {
      const size = Math.min(W, H);
      for (let n = 0; n < bursts.length; n++) {
        const [when, ax, ay, color] = bursts[n], cx = W * ax, cy = H * ay, age = t - when - 0.4;
        if (age < 0) {
          const p = 1 + age / 0.4;
          if (p <= 0) continue;
          const y = H + (cy - H) * (1 - (1 - p) * (1 - p));
          x.globalAlpha = 0.9; x.strokeStyle = color; x.lineWidth = 2;
          x.beginPath(); x.moveTo(cx, y); x.lineTo(cx, y + 34 * (1 - p) + 8); x.stroke();
          shard(cx, y, 4, -1.57, "#fff");
          continue;
        }
        if (age > 1.4) continue;
        const spread = (1 - Math.exp(-age * 3.2)) * size * 0.36, fade = Math.min(1, (1.4 - age) / 0.7);
        for (let i = 0; i < 44; i++) {
          const a = (i / 44) * 6.283 + rnd(i + n) * 0.3, far = i % 3 === 0 ? 0.55 : 0.85 + rnd(i * 7 + n) * 0.25;
          const px = cx + Math.cos(a) * spread * far, py = cy + Math.sin(a) * spread * far + age * age * size * 0.09;
          x.globalAlpha = fade * 0.35; x.strokeStyle = color; x.lineWidth = 1.5;
          x.beginPath(); x.moveTo(px, py); x.lineTo(px - Math.cos(a) * 14 * (1.4 - age), py - Math.sin(a) * 14 * (1.4 - age)); x.stroke();
          x.globalAlpha = fade * (0.75 + 0.25 * Math.sin(age * 9 + i));
          shard(px, py, 2.4 + rnd(i) * 3, a + age * (i % 2 ? 3 : -3), i % 4 === 0 ? "#fff" : color);
        }
      }
    }

    const strip = (color: string) => {
      const s = Object.assign(document.createElement("canvas"), { width: 1, height: 128 });
      const g = s.getContext("2d")!, fill = g.createLinearGradient(0, 0, 0, 128);
      fill.addColorStop(0, "transparent"); fill.addColorStop(0.55, color); fill.addColorStop(0.78, color); fill.addColorStop(1, "transparent");
      g.fillStyle = fill; g.fillRect(0, 0, 1, 128);
      return s;
    };
    const curtains = fx === "aurora" ? [strip("#4ee6b0"), strip("#5cb8ff"), strip(accent)] : [];
    function aurora(t: number) {
      x.globalCompositeOperation = "lighter";
      curtains.forEach((s, n) => {
        const step = 1 / k;
        for (let px = 0; px < W; px += step) {
          const wave = Math.sin(px / 110 + t * 0.9 + n * 2.1) * 34 + Math.sin(px / 41 - t * 1.3 + n) * 12;
          const high = H * (0.24 + 0.08 * Math.sin(px / 67 + t * 0.7 + n * 1.7));
          x.globalAlpha = 0.13 + 0.11 * Math.max(0, Math.sin(px / 19 + t * 1.6 + n * 3)) + 0.05 * Math.sin(px / 73 - t + n);
          x.drawImage(s, px, H * (n * 0.07 - 0.02) + wave * 0.8, step, high);
        }
      });
      x.globalCompositeOperation = "source-over";
      for (let i = 0; i < 40; i++) {
        x.globalAlpha = 0.25 + 0.45 * Math.max(0, Math.sin(t * 2 + i * 1.7));
        shard(rnd(i) * W, rnd(i + 99) * H * 0.7, 1.4 + rnd(i + 7) * 1.8, rnd(i + 3) * 6, "#fff");
      }
    }

    // six arms with two barbs each
    const flake = (px: number, py: number, r: number, turn: number) => {
      x.beginPath();
      for (let a = 0; a < 6; a++) {
        const c = Math.cos(turn + a * 1.047), d = Math.sin(turn + a * 1.047);
        x.moveTo(px, py); x.lineTo(px + c * r, py + d * r);
        if (r > 5) for (const side of [-0.8, 0.8]) { x.moveTo(px + c * r * 0.55, py + d * r * 0.55); x.lineTo(px + c * r * 0.55 + Math.cos(turn + a * 1.047 + side) * r * 0.35, py + d * r * 0.55 + Math.sin(turn + a * 1.047 + side) * r * 0.35); }
      }
      x.stroke();
    };
    function snow(t: number) {
      x.strokeStyle = "#eef4ff"; x.lineCap = "round";
      for (let i = 0; i < 70; i++) {
        const near = rnd(i + 5), r = 2 + near * near * 8;
        const py = ((rnd(i) * 1.25 + t * (0.07 + near * 0.14)) % 1.25) * H - H * 0.15;
        const px = rnd(i + 31) * W + Math.sin(t * (0.8 + rnd(i + 2)) + i) * 18;
        x.globalAlpha = 0.35 + near * 0.55; x.lineWidth = near > 0.6 ? 1.4 : 1;
        flake(px, py, r, t * (rnd(i + 3) - 0.5) * 2);
      }
    }

    const tints = [accent, "#ff8cc8", "#ffc062", "#5cd2e8", "#6fdcab", "#ffffff"];
    function confetti(t: number) {
      // thrown from both lower corners, then they flutter down
      for (let i = 0; i < 110; i++) {
        const left = i % 2 === 0, age = t - rnd(i + 8) * 0.35;
        if (age < 0) continue;
        const out = 1 - Math.exp(-age * 2.4);
        const px = (left ? -10 : W + 10) + (left ? 1 : -1) * out * W * (0.1 + rnd(i) * 0.85) + Math.sin(age * 4 + i) * 10 * out;
        const py = H * 0.92 - out * H * (0.35 + rnd(i + 3) * 0.55) + Math.max(0, age - 0.5) ** 2 * H * (0.07 + rnd(i + 4) * 0.07);
        if (py > H + 20) continue;
        const turn = i + age * (rnd(i + 6) - 0.5) * 9, flip = Math.abs(Math.cos(age * (3 + rnd(i + 1) * 5) + i)), r = 4 + rnd(i + 2) * 5;
        x.globalAlpha = 0.95; x.fillStyle = tints[i % tints.length];
        x.save(); x.translate(px, py); x.rotate(turn); x.scale(1, 0.2 + 0.8 * flip);
        x.beginPath(); x.moveTo(-r, 0); x.lineTo(0, -r * 0.7); x.lineTo(r, 0); x.lineTo(0, r * 0.7); x.fill();
        x.globalAlpha = 0.35; x.fillStyle = "#fff"; x.beginPath(); x.moveTo(-r, 0); x.lineTo(0, -r * 0.7); x.lineTo(r, 0); x.fill();
        x.restore();
      }
    }

    // a drop on glass: a small lens with a dark edge and one point of light
    const bead = (px: number, py: number, r: number, a: number) => {
      x.globalAlpha = a * 0.3; x.fillStyle = "#9fc2ff"; x.beginPath(); x.ellipse(px, py, r * 0.85, r, 0, 0, 6.283); x.fill();
      x.globalAlpha = a * 0.75; x.strokeStyle = "#cfe0ff"; x.lineWidth = 1; x.beginPath(); x.ellipse(px, py, r * 0.85, r, 0, 0.3, 2.8); x.stroke();
      x.globalAlpha = a; x.fillStyle = "#fff"; x.beginPath(); x.arc(px - r * 0.3, py - r * 0.4, Math.max(0.8, r * 0.2), 0, 6.283); x.fill();
    };
    function rain(t: number) {
      // streaks behind the glass
      x.strokeStyle = "#a9c4f5"; x.lineWidth = 1;
      for (let i = 0; i < 45; i++) {
        const py = ((rnd(i + 40) + t * (1.1 + rnd(i) * 0.6)) % 1) * (H + 60) - 40, px = rnd(i + 41) * W * 1.1;
        x.globalAlpha = 0.16; x.beginPath(); x.moveTo(px, py); x.lineTo(px - 4, py + 26); x.stroke();
      }
      for (let i = 0; i < 70; i++) {
        const born = rnd(i + 11) * 2.8;
        if (t > born) bead(rnd(i + 12) * W, rnd(i + 13) * H, 2 + rnd(i + 14) * 4, Math.min(1, (t - born) * 6));
      }
      // a few heavy ones that run down and leave their trail
      for (let i = 0; i < 6; i++) {
        const age = t - 0.3 - i * 0.45;
        if (age < 0) continue;
        const px = W * (0.08 + ((i * 0.618) % 1) * 0.84), y0 = H * rnd(i + 21) * 0.4, py = y0 + age * age * H * 0.09 + age * H * 0.04;
        const bend = (y: number) => px + Math.sin(y / 23 + i) * 3;
        x.globalAlpha = 0.3; x.strokeStyle = "#cfe0ff"; x.lineWidth = 2.5; x.beginPath(); x.moveTo(bend(y0), y0);
        for (let y = y0 + 10; y < py; y += 10) x.lineTo(bend(y), y);
        x.stroke();
        bead(bend(py), py, 7, 0.95);
      }
    }

    // one crystal from the upper right to the lower left, its tail and what it leaves behind
    const path = (p: number): [number, number] => [W * (1.15 - 1.4 * p), H * (0.02 + 0.5 * p + 0.12 * p * p)];
    function comet(t: number) {
      const p = t / 2.3, [hx, hy] = path(p), [bx, by] = path(p - 0.03);
      const a = Math.atan2(hy - by, hx - bx);
      x.globalCompositeOperation = "lighter"; x.lineCap = "round";
      for (let i = 22; i > 0; i--) {
        const [ax, ay] = path(p - i * 0.012), [cx, cy] = path(p - (i - 1) * 0.012);
        x.globalAlpha = 0.6 * (1 - i / 23); x.strokeStyle = i < 7 ? "#dff4ff" : accent; x.lineWidth = 1 + (1 - i / 23) * 11;
        x.beginPath(); x.moveTo(ax, ay); x.lineTo(cx, cy); x.stroke();
      }
      // splinters that stay where the comet was and glitter out
      for (let i = 0; i < 46; i++) {
        const when = i * 0.022, age = t - when * 2.3;
        if (when > p || age < 0 || age > 1.3) continue;
        const [sx, sy] = path(when);
        x.globalAlpha = (1 - age / 1.3) * (0.6 + 0.4 * Math.sin(age * 11 + i));
        shard(sx + (rnd(i) - 0.5) * 46 * (0.4 + age), sy + (rnd(i + 1) - 0.5) * 46 * (0.4 + age) + age * age * 24, 1.5 + rnd(i + 2) * 3.5, rnd(i + 3) * 6 + age * 3, i % 3 ? "#cfe6ff" : "#fff");
      }
      x.globalAlpha = 1; shard(hx, hy, 13, a, "#fff"); x.globalAlpha = 0.5; shard(hx, hy, 20, a, accent);
      x.globalCompositeOperation = "source-over";
    }

    const painters = { fireworks, aurora, snow, confetti, rain, comet };
    // how much the chat is dimmed behind each one: little, the message has to stay readable
    const dim = { fireworks: 0.3, aurora: 0, snow: 0.12, confetti: 0, rain: 0.18, comet: 0.2 };

    const draw = (t: number) => {
      x.setTransform(k, 0, 0, k, 0, 0);
      x.clearRect(0, 0, W, H);
      const life = still ? 1 : Math.max(0, Math.min(1, t / 0.35, (ms / 1000 - t) / 0.6));
      veil(dim[fx] * life);
      painters[fx](t);
      if (!still && life < 1) { x.globalCompositeOperation = "destination-in"; x.globalAlpha = life; x.fillStyle = "#000"; x.fillRect(0, 0, W, H); x.globalCompositeOperation = "source-over"; }
    };
    let frame = 0;
    if (still) draw(fx === "comet" ? 1.3 : 1.6);
    else {
      const from = performance.now();
      const tick = (now: number) => { draw(Math.max(0, now - from) / 1000); frame = requestAnimationFrame(tick); };
      frame = requestAnimationFrame(tick);
    }
    // the picture and video checks set the moment themselves
    (c as HTMLCanvasElement & { at?: (s: number) => void }).at = (s) => { cancelAnimationFrame(frame); draw(s); };
    return { destroy: () => cancelAnimationFrame(frame) };
  }
</script>

<canvas class="sky {fx}" class:still style:--ms="{ms}ms" aria-hidden="true" use:paint></canvas>

<style>
  .sky { position: fixed; inset: 0; z-index: 40; width: 100%; height: 100%; pointer-events: none; }
  /* light only adds here: dark parts of the northern lights never cover a letter */
  .sky.aurora { mix-blend-mode: screen; }
  .sky.still { animation: breathe var(--ms) ease-in-out both !important; }
  @keyframes breathe { 0%, 100% { opacity: 0; } 30%, 70% { opacity: 1; } }
</style>
