// Three things drawn live, each from what is on the screen right now: a marble among the cards, weather on
// the speech bubbles, and the clock pulled through a day.
import type { Scene } from "./live";

type G = CanvasRenderingContext2D;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t: number) => { t = clamp(t); return t * t * (3 - 2 * t); };
const rectsOf = (selector: string, w: number, h: number) => [...document.querySelectorAll(selector)]
  .map((e) => e.getBoundingClientRect())
  .filter((r) => r.width > 24 && r.height > 18 && r.bottom > 0 && r.top < h && r.right > 0 && r.left < w && r.height < h * 0.75);
const round = (g: G, x: number, y: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
const glowDot = (g: G, x: number, y: number, r: number, rgb: string, a: number) => {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, `rgba(${rgb},${a})`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
};

/** the dock's lens comes loose as a glass marble and runs through the page's own cards */
export function marble(x: number, y: number, w: number, h: number): Scene {
  const cards = rectsOf("#app .panel, #app .tile, #app .cut > *, #app .card, #app .row-item, #app .gem-clock, #app .hello h1, #app .btn", w, h);
  const lit = cards.map(() => -9), trail: [number, number][] = [];
  const R = Math.min(22, w / 18), END = 9;
  let px = x, py = y - R - 8, vx = (x < w / 2 ? 1 : -1) * w * 0.55, vy = -h * 1.25, last = 0, spin = 0, home = { x: 0, y: 0 };
  // cards the marble starts inside are passed through until it has left them
  const inside = new Set(cards.map((_, i) => i).filter((i) => hit(cards[i])));
  function hit(r: DOMRect) {
    const cx = clamp(px, r.left, r.right), cy = clamp(py, r.top, r.bottom);
    return Math.hypot(px - cx, py - cy) < R ? { cx, cy } : null;
  }
  function step(dt: number, t: number) {
    vy += h * 1.3 * dt;
    px += vx * dt;
    py += vy * dt;
    spin += (vx * dt) / R;
    if (px < R) { px = R; vx = Math.abs(vx) * 0.92; }
    if (px > w - R) { px = w - R; vx = -Math.abs(vx) * 0.92; }
    if (py < R) { py = R; vy = Math.abs(vy) * 0.8; }
    // the floor throws it back up, so it does not come to rest
    if (py > h - R) { py = h - R; vy = -Math.max(Math.abs(vy) * 0.86, h * (0.9 + 0.5 * Math.abs(Math.sin(t * 7)))); }
    cards.forEach((r, i) => {
      const at = hit(r);
      if (!at) { inside.delete(i); return; }
      if (inside.has(i)) return;
      let nx = px - at.cx, ny = py - at.cy, d = Math.hypot(nx, ny);
      if (d < 0.001) { nx = 0; ny = -1; d = 1; }
      nx /= d; ny /= d;
      const into = vx * nx + vy * ny;
      if (into < 0) { vx -= 1.9 * into * nx; vy -= 1.9 * into * ny; lit[i] = t; }
      px = at.cx + nx * R; py = at.cy + ny * R;
    });
  }
  return {
    draw(g, t) {
      const back = ease((t - (END - 1)) / 0.9);
      g.fillStyle = `rgba(4,5,12,${0.35 * ease(t / 0.4) * (1 - back)})`;
      g.fillRect(0, 0, w, h);
      if (t < END - 1) {
        for (; last < t; last += 1 / 240) step(1 / 240, last);
        home = { x: px, y: py };
      } else {
        px = home.x + (x - home.x) * back;
        py = home.y + (y - home.y) * back - Math.sin(back * Math.PI) * 90;
      }
      cards.forEach((r, i) => {
        const a = Math.exp(-(t - lit[i]) * 3.2);
        if (a < 0.02) return;
        round(g, r.left - 2, r.top - 2, r.width + 4, r.height + 4, 16);
        g.strokeStyle = `rgba(170,190,255,${a})`;
        g.lineWidth = 1.5 + 2.5 * a;
        g.shadowColor = "rgba(140,110,255,0.9)";
        g.shadowBlur = 26 * a;
        g.stroke();
        g.shadowBlur = 0;
        g.fillStyle = `rgba(150,130,255,${a * 0.16})`;
        g.fill();
      });
      trail.push([px, py]);
      if (trail.length > 26) trail.shift();
      g.lineCap = "round";
      for (let i = 1; i < trail.length; i++) {
        g.strokeStyle = `hsla(${250 - i * 2},95%,75%,${(i / trail.length) * 0.5})`;
        g.lineWidth = (i / trail.length) * R * 1.1;
        g.beginPath(); g.moveTo(...trail[i - 1]); g.lineTo(...trail[i]); g.stroke();
      }
      const size = R * (1 - 0.6 * ease((t - END + 0.4) / 0.4));
      glowDot(g, px, py, size * 3, "130,120,255", 0.45);
      const body = g.createRadialGradient(px - size * 0.35, py - size * 0.4, size * 0.1, px, py, size);
      body.addColorStop(0, "rgba(255,255,255,0.95)");
      body.addColorStop(0.25, "rgba(190,215,255,0.55)");
      body.addColorStop(0.75, "rgba(90,70,200,0.55)");
      body.addColorStop(1, "rgba(210,190,255,0.9)");
      g.fillStyle = body;
      g.beginPath(); g.arc(px, py, size, 0, Math.PI * 2); g.fill();
      // the twist of colour inside the glass
      g.save();
      g.translate(px, py); g.rotate(spin);
      g.strokeStyle = "rgba(255,150,230,0.85)"; g.lineWidth = size * 0.16;
      g.beginPath(); g.ellipse(0, 0, size * 0.62, size * 0.2, 0, 0, Math.PI * 1.35); g.stroke();
      g.strokeStyle = "rgba(120,225,255,0.85)";
      g.beginPath(); g.ellipse(0, 0, size * 0.2, size * 0.62, 0, Math.PI, Math.PI * 2.35); g.stroke();
      g.restore();
      return t < END;
    },
  };
}

const BUBBLES = "#app .messages .bubble";

/** snow that really lands on the speech bubbles and stays lying there */
export function snow(w: number, h: number, rnd: () => number = Math.random): Scene | null {
  const tops = rectsOf(BUBBLES, w, h);
  if (!tops.length) return null;
  const STEP = 3, piles = tops.map((r) => new Array<number>(Math.ceil(r.width / STEP) + 1).fill(0));
  const floor = new Array<number>(Math.ceil(w / STEP) + 1).fill(0);
  const flakes = Array.from({ length: Math.round(clamp(w / 2.4, 170, 420)) }, () => ({ x: rnd() * w, y: -rnd() * h * 1.3, r: 0.8 + rnd() ** 2 * 2.8, v: 0.6 + rnd() * 0.8, p: rnd() * 7 }));
  const settle = (pile: number[], i: number, add: number, max: number) => {
    for (let d = -3; d <= 3; d++) { const k = i + d; if (k >= 0 && k < pile.length) pile[k] = Math.min(max, pile[k] + add * (1 - Math.abs(d) / 4)); }
  };
  const drift = (g: G, pile: number[], left: number, base: number, width: number) => {
    g.beginPath();
    g.moveTo(left + 3, base + 1);
    for (let i = 0; i < pile.length; i++) {
      const edge = clamp(Math.min(i, pile.length - 1 - i) / 4);
      g.lineTo(left + Math.min(i * STEP, width), base - pile[i] * edge);
    }
    g.lineTo(left + width - 3, base + 1);
    g.closePath();
    g.fill();
  };
  const END = 11;
  let last = 0;
  return {
    draw(g, t) {
      const dt = Math.min(0.05, t - last), out = 1 - ease((t - END + 1.4) / 1.4);
      last = t;
      g.globalAlpha = out;
      const sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, "rgba(40,70,150,0.34)");
      sky.addColorStop(0.6, "rgba(20,26,60,0.14)");
      sky.addColorStop(1, "rgba(60,80,150,0.2)");
      g.globalAlpha = out * ease(t / 0.8);
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      g.globalAlpha = out;
      g.fillStyle = "#eef3ff";
      for (const f of flakes) {
        const was = f.y;
        f.y += f.v * (34 + f.r * 26) * dt * 1.7;
        f.x += Math.sin(t * 1.3 + f.p) * 14 * dt;
        let landed = false;
        for (let i = 0; i < tops.length; i++) {
          const r = tops[i];
          if (f.x < r.left + 2 || f.x > r.right - 2) continue;
          const at = Math.floor((f.x - r.left) / STEP), top = r.top - piles[i][at];
          if (was <= top && f.y >= top) { settle(piles[i], at, 0.9 + f.r * 0.45, 15); landed = true; break; }
        }
        const at = clamp(Math.floor(f.x / STEP), 0, floor.length - 1);
        if (!landed && f.y >= h - floor[at]) { settle(floor, at, 0.7 + f.r * 0.3, 34); landed = true; }
        if (landed || f.y > h) { f.y = -rnd() * 80; f.x = rnd() * w; continue; }
        if (f.y > -4) { g.beginPath(); g.arc(f.x, f.y, f.r, 0, Math.PI * 2); g.fill(); }
      }
      g.shadowColor = "rgba(150,190,255,0.8)";
      g.shadowBlur = 10;
      tops.forEach((r, i) => drift(g, piles[i], r.left, r.top + 2, r.width));
      drift(g, floor, 0, h, w);
      g.shadowBlur = 0;
      g.globalAlpha = 1;
      return t < END;
    },
  };
}

/** rockets that start from the speech bubbles */
export function sparks(w: number, h: number, rnd: () => number = Math.random): Scene | null {
  const tops = rectsOf(BUBBLES, w, h).slice(-6);
  if (!tops.length) return null;
  const hues = [222, 268, 192, 42, 322];
  const rockets = Array.from({ length: 11 }, (_, i) => {
    const r = tops[tops.length - 1 - (i % tops.length)];
    const x = r.left + r.width * (0.2 + rnd() * 0.6), tx = clamp(x + (rnd() - 0.5) * w * 0.45, 40, w - 40);
    const hue = hues[i % hues.length];
    return { r, x, y: r.top, tx, ty: h * (0.08 + rnd() * 0.34), at: 0.15 + i * 0.42, hue, bits: Array.from({ length: 90 }, () => ({ a: rnd() * Math.PI * 2, v: 0.35 + rnd() ** 0.5 * 0.65, s: rnd() })) };
  });
  const END = 7.6, FLY = 0.75;
  return {
    draw(g, t) {
      g.fillStyle = `rgba(3,4,14,${0.72 * ease(t / 0.4) * (1 - ease((t - END + 0.8) / 0.8))})`;
      g.fillRect(0, 0, w, h);
      g.globalCompositeOperation = "lighter";
      g.lineCap = "round";
      for (const k of rockets) {
        const age = t - k.at;
        if (age < 0) continue;
        const glow = Math.exp(-age * 4);
        if (glow > 0.03) {
          round(g, k.r.left - 1, k.r.top - 1, k.r.width + 2, k.r.height + 2, 18);
          g.strokeStyle = `hsla(${k.hue},100%,75%,${glow})`; g.lineWidth = 2; g.stroke();
        }
        if (age < FLY) {
          const at = (a: number) => { const u = 1 - (1 - clamp(a / FLY)) ** 2; return [k.x + (k.tx - k.x) * u, k.y + (k.ty - k.y) * u] as const; };
          g.strokeStyle = `hsla(${k.hue},100%,85%,0.95)`; g.lineWidth = 2.6;
          g.beginPath(); g.moveTo(...at(age - 0.12)); g.lineTo(...at(age)); g.stroke();
          continue;
        }
        const b = age - FLY, fade = 1 - ease(b / 1.9), size = Math.min(w, h) * 0.34;
        if (fade <= 0) continue;
        glowDot(g, k.tx, k.ty, size * 0.8, "150,160,255", 0.5 * Math.exp(-b * 6));
        for (const p of k.bits) {
          const at = (u: number) => { const d = size * p.v * (1 - Math.exp(-3.2 * Math.max(u, 0))); return [k.tx + Math.cos(p.a) * d, k.ty + Math.sin(p.a) * d + 46 * u * u] as const; };
          const blink = b > 0.9 ? 0.4 + 0.6 * Math.abs(Math.sin(b * 22 + p.s * 9)) : 1;
          g.strokeStyle = `hsla(${k.hue + p.s * 30},100%,${66 + p.s * 24}%,${fade * blink})`;
          g.lineWidth = 1 + p.s * 1.8;
          g.beginPath(); g.moveTo(...at(b - 0.09)); g.lineTo(...at(b)); g.stroke();
        }
      }
      g.globalCompositeOperation = "source-over";
      return t < END;
    },
  };
}

// the colour of the sky at some hours: hour, top, bottom
const SKY: [number, number[], number[]][] = [
  [0, [3, 4, 14], [12, 14, 38]], [5, [12, 14, 44], [62, 40, 96]], [7, [58, 74, 150], [255, 150, 120]], [10, [52, 110, 215], [172, 212, 255]],
  [15, [46, 98, 205], [160, 196, 250]], [18, [62, 52, 138], [255, 128, 96]], [20, [20, 18, 62], [122, 56, 130]], [24, [3, 4, 14], [12, 14, 38]],
];
export function skyAt(hour: number): [string, string] {
  const h = ((hour % 24) + 24) % 24;
  const i = SKY.findIndex((s, n) => n > 0 && h <= s[0]);
  const a = SKY[i - 1], b = SKY[i], u = (h - a[0]) / (b[0] - a[0]);
  const mix = (x: number[], y: number[]) => `rgb(${x.map((v, k) => Math.round(v + (y[k] - v) * u)).join(",")})`;
  return [mix(a[1], b[1]), mix(a[2], b[2])];
}

export interface Sundial extends Scene {
  /** the finger is this far from where it started */
  pull(dx: number): void;
  release(): void;
}

/** the clock dragged sideways: the whole day runs past, and swings back when let go */
export function sundial(w: number, h: number, now = new Date(), lang = "en", rnd: () => number = Math.random): Sundial {
  const real = now.getHours() + now.getMinutes() / 60;
  const stars = Array.from({ length: 170 }, () => [rnd() * w, rnd() * h * 0.75, 0.4 + rnd() * 1.3, rnd() * 7]);
  const hills = [0, 1, 2].map((n) => Array.from({ length: 9 }, (_, i) => [(i / 8) * w, h * (0.74 + n * 0.07) - rnd() * h * (0.13 - n * 0.025)]));
  let want = 0, shown = 0, freed: number | null = null, from = 0, clock = 0;
  return {
    pull(dx) { if (freed === null) want = (dx / w) * 24; },
    release() { if (freed === null) { freed = clock; from = shown; } },
    draw(g, t) {
      clock = t;
      const back = freed === null ? 0 : ease((t - freed) / 1.1);
      shown = freed === null ? shown + (want - shown) * 0.22 : from * (1 - back);
      const hour = (((real + shown) % 24) + 24) % 24;
      g.globalAlpha = ease(t / 0.3) * (freed === null ? 1 : 1 - ease((t - freed - 0.9) / 0.5));
      const [top, bottom] = skyAt(hour), sky = g.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, top); sky.addColorStop(1, bottom);
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      const night = hour < 6 ? 1 - ease((hour - 4.5) / 1.5) : ease((hour - 18.5) / 1.5);
      if (night > 0) {
        g.fillStyle = "#dfe8ff";
        const base = g.globalAlpha;
        for (const [x, y, r, p] of stars) { g.globalAlpha = base * night * (0.45 + 0.55 * Math.sin(t * 2 + p) ** 2); g.beginPath(); g.arc((x + shown * 9 + w * 4) % w, y, r, 0, Math.PI * 2); g.fill(); }
        g.globalAlpha = base;
      }
      // sun by day, moon by night, each on its arc from one side to the other
      const day = hour >= 6 && hour < 18, u = day ? (hour - 6) / 12 : ((hour + 6) % 24) / 12;
      const bx = w * (0.08 + 0.84 * u), by = h * 0.72 - Math.sin(u * Math.PI) * h * 0.56, br = Math.min(34, w / 12);
      glowDot(g, bx, by, br * 5, day ? "255,210,150" : "170,190,255", 0.7);
      g.fillStyle = day ? "#fff3d6" : "#e8eeff";
      g.beginPath();
      if (day) g.arc(bx, by, br, 0, Math.PI * 2);
      else {
        // a crescent: the left edge of the disc out, a flatter curve back
        g.arc(bx, by, br, -Math.PI / 2, Math.PI / 2, true);
        g.ellipse(bx, by, br * 0.45, br, 0, Math.PI / 2, -Math.PI / 2, false);
      }
      g.fill();
      hills.forEach((line, n) => {
        const light = day ? Math.sin(u * Math.PI) : 0;
        g.fillStyle = `rgb(${Math.round(16 - n * 4 + light * (46 - n * 14))},${Math.round(16 - n * 4 + light * (40 - n * 12))},${Math.round(42 - n * 10 + light * (92 - n * 28))})`;
        g.beginPath(); g.moveTo(0, h);
        for (const [x, y] of line) g.lineTo(x, y);
        g.lineTo(w, h); g.closePath(); g.fill();
        g.strokeStyle = `rgba(200,215,255,${0.28 - n * 0.07})`; g.lineWidth = 1; g.stroke();
      });
      const d = new Date(now);
      d.setHours(Math.floor(hour), Math.floor((hour % 1) * 60));
      g.textAlign = "center";
      g.fillStyle = "#fff";
      g.shadowColor = "rgba(0,0,0,0.55)"; g.shadowBlur = 18;
      g.font = `600 ${Math.min(96, w * 0.2)}px system-ui, -apple-system, sans-serif`;
      g.fillText(d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" }), w / 2, h * 0.36);
      g.shadowBlur = 0;
      g.globalAlpha = 1;
      return freed === null || t - freed < 1.4;
    },
  };
}
