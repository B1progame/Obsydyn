// Animated wallpapers, drawn from scratch on a canvas from the theme's four colours.
// Each scene paints its still parts once into layers, then moves them and draws the living parts
// (aurora curtains, waves, a scrolling grid, drifting fog) every frame.
type RGB = [number, number, number]
export type Pal = [string, string, string, string]
type Draw = (x: CanvasRenderingContext2D, t: number) => void
type C = { W: number; H: number; R: () => number; d: RGB; m: RGB; gl: RGB; ac: RGB }

const W = 1920, H = 1080
function rng(seed: number) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const hex = (h: string): RGB => { h = h.replace('#', ''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] }
const rgba = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const BLK: RGB = [0, 0, 0], WHT: RGB = [255, 255, 255]

function layer(w = W, h = H): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas'); c.width = w; c.height = h
  return [c, c.getContext('2d')!]
}
function vgrad(x: CanvasRenderingContext2D, y0: number, y1: number, stops: [number, string][]) {
  const g = x.createLinearGradient(0, y0, 0, y1); for (const [o, c] of stops) g.addColorStop(o, c); return g
}
function glow(x: CanvasRenderingContext2D, cx: number, cy: number, r: number, col: RGB, a: number) {
  const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, rgba(col, a)); g.addColorStop(1, rgba(col, 0))
  x.fillStyle = g; x.fillRect(cx - r, cy - r, r * 2, r * 2)
}
function starsTo(x: CanvasRenderingContext2D, c: C, n: number, maxY: number, w = W) {
  for (let i = 0; i < n; i++) { const s = c.R() * 1.3 + 0.3; x.fillStyle = `rgba(255,255,255,${c.R() * 0.6 + 0.1})`; x.beginPath(); x.arc(c.R() * w, Math.pow(c.R(), 1.4) * H * maxY, s, 0, 7); x.fill() }
}
/** A smooth ridge line: layered sines, `sharp` folds them into peaks. Periodic over `w` so it can scroll. */
function ridge(c: C, w: number, base: number, amp: number, rough: number, sharp = 0): number[] {
  const k = [1, 2, 5, 11, 23].map(f => Math.max(1, Math.round(f * rough)))
  const ph = k.map(() => c.R() * 7), wt = [0.45, 0.28, 0.15, 0.08, 0.04]
  const out: number[] = []
  for (let i = 0; i <= w; i += 4) {
    const u = (i / w) * Math.PI * 2
    let v = 0; k.forEach((f, j) => { const s = Math.sin(u * f + ph[j]); v += wt[j] * (sharp ? (1 - Math.abs(s)) * 2 - 1 : s) })
    out.push(base - amp * (v * 0.5 + 0.5))
  }
  return out
}
function fillRidge(x: CanvasRenderingContext2D, ys: number[], fill: string | CanvasGradient, h = H) {
  x.beginPath(); x.moveTo(0, h); ys.forEach((y, i) => x.lineTo(i * 4, y)); x.lineTo((ys.length - 1) * 4, h); x.closePath(); x.fillStyle = fill; x.fill()
}
/** Draws a layer that wraps around horizontally, shifted by `dx`. */
function wrap(x: CanvasRenderingContext2D, cv: HTMLCanvasElement, dx: number, y = 0) {
  const w = cv.width, o = ((dx % w) + w) % w
  x.drawImage(cv, -o, y); if (w - o < W) x.drawImage(cv, w - o, y)
}
function cloudBank(c: C, w: number, h: number, col: RGB, n: number, a: number): HTMLCanvasElement {
  const [cv, x] = layer(w, h)
  for (let i = 0; i < n; i++) {
    const cx = c.R() * w, cy = h * (0.35 + c.R() * 0.4), rx = 120 + c.R() * 260
    for (let j = 0; j < 7; j++) {
      const px = cx + (c.R() - 0.5) * rx * 1.6, py = cy + (c.R() - 0.5) * rx * 0.25, r = rx * (0.4 + c.R() * 0.5)
      // drawn three times so the bank wraps around without a seam
      for (const o of [-w, 0, w]) { x.save(); x.translate(px + o, py); x.scale(1, 0.32); glow(x, 0, 0, r, col, a); x.restore() }
    }
  }
  return cv
}

// ---------- scenes ----------

const SCENES: Record<string, (c: C) => Draw> = {
  aurora(c) {
    const hy = 0.72
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.5))], [0.55, rgba(c.d)], [hy, rgba(mix(c.m, c.d, 0.4))], [1, rgba(mix(c.d, BLK, 0.6))]]); b.fillRect(0, 0, W, H)
    starsTo(b, c, 420, 0.7)
    const [mt, mx] = layer()
    const far = ridge(c, W, H * hy, H * 0.2, 1.2, 1), near = ridge(c, W, H * (hy + 0.03), H * 0.1, 2, 1)
    fillRidge(mx, far, vgrad(mx, H * 0.5, H * hy, [[0, rgba(mix(mix(c.m, c.gl, 0.35), WHT, 0.35))], [0.35, rgba(mix(c.m, c.gl, 0.15))], [1, rgba(mix(c.d, BLK, 0.2))]]), H * hy + 2)
    fillRidge(mx, near, rgba(mix(c.d, BLK, 0.55)), H * hy + 2)
    // lake below the horizon
    mx.fillStyle = vgrad(mx, H * hy, H, [[0, rgba(mix(c.m, c.d, 0.5))], [1, rgba(mix(c.d, BLK, 0.7))]]); mx.fillRect(0, H * hy + 2, W, H)
    // the curtain colour, as one tall strip that is stretched into each ray
    const strip = (top: RGB, bot: RGB) => { const [s, sx] = layer(1, 256); sx.fillStyle = vgrad(sx, 0, 256, [[0, rgba(top, 0)], [0.45, rgba(top, 0.55)], [0.85, rgba(bot, 0.9)], [1, rgba(bot, 0)]]); sx.fillRect(0, 0, 1, 256); return s }
    const curtains = [
      { s: strip(c.ac, c.gl), base: H * 0.34, h: H * 0.3, f: 2.2, sp: 0.06, a: 0.55, ph: c.R() * 9 },
      { s: strip(mix(c.gl, WHT, 0.2), c.gl), base: H * 0.28, h: H * 0.22, f: 3.1, sp: -0.045, a: 0.4, ph: c.R() * 9 },
      { s: strip(c.ac, mix(c.ac, c.gl, 0.5)), base: H * 0.42, h: H * 0.18, f: 1.6, sp: 0.035, a: 0.35, ph: c.R() * 9 },
    ]
    const tw = Array.from({ length: 60 }, () => [c.R() * W, c.R() * H * 0.6, c.R() * 6, 0.6 + c.R() * 1.4])
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      for (const [sx, sy, ph, r] of tw) { x.fillStyle = `rgba(255,255,255,${0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 1.4 + ph))})`; x.fillRect(sx, sy, r, r) }
      x.globalCompositeOperation = 'lighter'
      for (const k of curtains) {
        for (let i = 0; i < W; i += 4) {
          const u = i / W
          const y = k.base + Math.sin(u * k.f * 6.28 + t * k.sp * 6 + k.ph) * 46 + Math.sin(u * 13 + t * 0.4 + k.ph) * 14
          const bright = 0.5 + 0.5 * Math.sin(u * 22 + t * 0.9 + k.ph * 2)
          x.globalAlpha = k.a * (0.35 + 0.65 * bright) * (0.6 + 0.4 * Math.sin(u * 3.14))
          x.drawImage(k.s, i, y - k.h, 4, k.h * (0.8 + 0.4 * bright))
        }
      }
      x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'
      x.drawImage(mt, 0, 0)
      // the sky mirrored in the lake, faint and wavering
      x.save(); x.globalAlpha = 0.5; x.globalCompositeOperation = 'lighter'
      for (let y = 0; y < H * (1 - hy) - 4; y += 6) {
        const sy = H * hy - y - 6, dy = H * hy + 4 + y
        x.drawImage(x.canvas, 0, sy, W, 6, Math.sin(y * 0.09 + t * 1.6) * (2 + y * 0.02), dy, W, 6)
      }
      x.restore()
    }
  },

  ocean(c) {
    const hy = 0.6, sx = W * 0.6, sy = H * hy - H * 0.06
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H * hy, [[0, rgba(mix(c.d, BLK, 0.3))], [0.55, rgba(c.m)], [0.9, rgba(mix(c.gl, c.ac, 0.45))], [1, rgba(mix(c.ac, WHT, 0.35))]]); b.fillRect(0, 0, W, H * hy)
    starsTo(b, c, 90, 0.35)
    glow(b, sx, sy, H * 0.9, mix(c.ac, c.gl, 0.3), 0.45)
    glow(b, sx, sy, H * 0.16, mix(c.ac, WHT, 0.5), 0.7)
    b.fillStyle = rgba(mix(c.ac, WHT, 0.65)); b.beginPath(); b.arc(sx, sy, H * 0.055, 0, 7); b.fill()
    // the sea
    b.fillStyle = vgrad(b, H * hy, H, [[0, rgba(mix(c.gl, c.m, 0.45))], [0.2, rgba(c.m)], [1, rgba(mix(c.d, BLK, 0.55))]]); b.fillRect(0, H * hy, W, H)
    // a headland on the left
    const hl = ridge(c, W, H * hy + 2, H * 0.12, 1.4).map((y, i) => Math.min(H * hy + 2, y + Math.max(0, i * 4 - W * 0.26) * 0.9))
    fillRidge(b, hl, rgba(mix(c.d, BLK, 0.45)), H * hy + 2)
    const clouds = cloudBank(c, W * 2, H * 0.5, mix(c.ac, c.gl, 0.4), 14, 0.16)
    const glit = Array.from({ length: 260 }, () => { const v = Math.pow(c.R(), 1.6); return [v, c.R() - 0.5, c.R() * 9, c.R()] })
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      x.globalCompositeOperation = 'lighter'; wrap(x, clouds, t * 9, H * 0.12); x.globalCompositeOperation = 'source-over'
      // swell lines moving toward the shore
      for (let k = 0; k < 26; k++) {
        const p = ((k + t * 0.25) % 26) / 26, y = H * hy + Math.pow(p, 1.8) * H * (1 - hy)
        x.strokeStyle = rgba(mix(c.gl, c.ac, 0.3), 0.04 + p * 0.1); x.lineWidth = 1 + p * 3
        x.beginPath()
        for (let i = 0; i <= W; i += 16) { const yy = y + Math.sin(i * (0.012 - p * 0.006) + k * 1.7 + t * 0.8) * (1 + p * 7); i ? x.lineTo(i, yy) : x.moveTo(i, yy) }
        x.stroke()
      }
      // glitter on the sun's path
      x.globalCompositeOperation = 'lighter'
      for (const [v, o, ph, r] of glit) {
        const y = H * hy + 4 + v * H * (1 - hy) * 0.95, w = 8 + v * 120 * (0.4 + r)
        const a = Math.max(0, Math.sin(t * (1.5 + r * 2) + ph)) * (0.55 - v * 0.35)
        if (a < 0.03) continue
        x.fillStyle = rgba(mix(c.ac, WHT, 0.6), a); x.fillRect(sx + o * (60 + v * 520) - w / 2, y, w, 1.5 + v * 3)
      }
      x.globalCompositeOperation = 'source-over'
    }
  },

  city(c) {
    const hy = 0.6, sx = W * 0.5, sy = H * hy, r = H * 0.25
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H * hy, [[0, rgba(mix(c.d, BLK, 0.4))], [0.6, rgba(c.m)], [1, rgba(mix(c.ac, c.m, 0.4))]]); b.fillRect(0, 0, W, H * hy)
    starsTo(b, c, 160, 0.45)
    glow(b, sx, sy, H * 0.8, c.ac, 0.35)
    b.save(); b.beginPath(); b.arc(sx, sy, r, Math.PI, 0); b.clip()
    b.fillStyle = vgrad(b, sy - r, sy, [[0, rgba(mix(c.gl, WHT, 0.3))], [1, rgba(c.ac)]]); b.fillRect(sx - r, sy - r, r * 2, r)
    b.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 7; i++) b.fillRect(sx - r, sy - r * 0.55 + i * r * 0.075, r * 2, 2 + i * 2.4)
    b.restore()
    const skyline = (far: boolean) => {
      const [cv, x] = layer(W * 2, H)
      let px = 0
      const lit: [number, number][] = []
      while (px < W * 2) {
        const w = 40 + c.R() * (far ? 80 : 120), h = (c.R() * 0.3 + 0.06) * H * (far ? 0.75 : 1)
        x.fillStyle = rgba(far ? mix(c.d, c.m, 0.45) : mix(c.d, BLK, 0.35)); x.fillRect(px, H * hy - h, w, h + 2)
        if (!far) {
          if (c.R() < 0.25) { x.fillRect(px + w / 2 - 2, H * hy - h - 40, 4, 40); lit.push([px + w / 2, H * hy - h - 40]) }
          for (let wy = H * hy - h + 12; wy < H * hy - 8; wy += 15) for (let wx = px + 6; wx < px + w - 8; wx += 12) if (c.R() < 0.28) { x.fillStyle = rgba(c.R() < 0.5 ? c.ac : c.gl, 0.55 + c.R() * 0.4); x.fillRect(wx, wy, 5, 7) }
        }
        px += w + c.R() * 6
      }
      return { cv, lit }
    }
    const far = skyline(true), near = skyline(false)
    const cars = Array.from({ length: 6 }, () => [c.R() * 9, 0.18 + c.R() * 0.3, 40 + c.R() * 70, c.R() < 0.5 ? 1 : -1])
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      wrap(x, far.cv, t * 4)
      // fliers crossing the sky
      for (const [ph, yy, sp, dir] of cars) {
        const p = ((t * sp + ph * 300) % (W + 400)) - 200, cx = dir > 0 ? p : W - p, cy = H * yy
        x.fillStyle = rgba(c.gl, 0.9); x.fillRect(cx, cy, 3, 2)
        x.fillStyle = vgrad(x, cy, cy + 2, [[0, rgba(c.ac, 0.5)], [1, rgba(c.ac, 0)]]); x.fillRect(dir > 0 ? cx - 60 : cx + 3, cy, 60, 2)
      }
      wrap(x, near.cv, t * 9)
      // blinking roof lights
      const o = ((t * 9) % near.cv.width + near.cv.width) % near.cv.width
      for (const [lx, ly] of near.lit) { const px = lx - o < -10 ? lx - o + near.cv.width : lx - o; if (px > W + 10) continue; const on = Math.sin(t * 2.4 + lx) > 0.3; if (on) glow(x, px, ly, 14, [255, 80, 90], 0.9) }
      // the floor and its grid, rolling toward you
      x.fillStyle = vgrad(x, H * hy, H, [[0, rgba(mix(c.d, BLK, 0.2))], [1, rgba(BLK)]]); x.fillRect(0, H * hy, W, H)
      x.strokeStyle = rgba(c.ac, 0.5); x.lineWidth = 1.5
      for (let i = -22; i <= 22; i++) { x.beginPath(); x.moveTo(W / 2 + i * 14, H * hy); x.lineTo(W / 2 + i * W * 0.12, H); x.stroke() }
      for (let j = 0; j < 14; j++) {
        const p = ((j + (t * 0.6) % 1) / 14), y = H * hy + Math.pow(p, 2.3) * H * (1 - hy)
        x.globalAlpha = 0.1 + p * 0.6; x.lineWidth = 1 + p * 2; x.beginPath(); x.moveTo(0, y); x.lineTo(W, y); x.stroke()
      }
      x.globalAlpha = 1
      const f = vgrad(x, H * hy - 30, H * hy + 40, [[0, rgba(c.ac, 0)], [0.5, rgba(c.ac, 0.35)], [1, rgba(c.ac, 0)]]); x.fillStyle = f; x.fillRect(0, H * hy - 30, W, 70)
    }
  },

  snowpeaks(c) { return peaks(c, true) },
  peaks(c) { return peaks(c, false) },

  forest(c) {
    const hy = 0.62
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.4))], [hy * 0.7, rgba(c.m)], [hy, rgba(mix(c.gl, c.m, 0.4))], [1, rgba(mix(c.d, BLK, 0.5))]]); b.fillRect(0, 0, W, H)
    starsTo(b, c, 160, 0.45)
    glow(b, W * 0.72, H * 0.26, H * 0.7, c.gl, 0.35)
    b.fillStyle = rgba(mix(c.ac, WHT, 0.7)); b.beginPath(); b.arc(W * 0.72, H * 0.26, H * 0.042, 0, 7); b.fill()
    const rows = [0, 1, 2, 3].map(l => {
      const [cv, x] = layer(W * 2, H)
      const ys = ridge(c, W * 2, H * (hy + l * 0.07), H * 0.07, 1 + l, 0)
      const col = mix(mix(c.m, c.d, 0.35 + l * 0.18), c.gl, 0.12 * (1 - l / 4))
      fillRidge(x, ys, rgba(col))
      x.fillStyle = rgba(col)
      for (let i = 0; i < ys.length; i += 2 + Math.floor(c.R() * 3)) {
        const tx = i * 4, ty = ys[i] + 6, th = (40 + c.R() * 70) * (1 + l * 0.45), tw = th * 0.32
        x.beginPath(); x.moveTo(tx, ty - th); for (let k = 1; k <= 4; k++) { const yy = ty - th + (th * k) / 4.4; x.lineTo(tx + tw * (k / 4) * 0.9, yy); x.lineTo(tx + tw * (k / 4) * 0.45, yy - 2) } x.lineTo(tx + tw, ty); x.lineTo(tx - tw, ty)
        for (let k = 4; k >= 1; k--) { const yy = ty - th + (th * k) / 4.4; x.lineTo(tx - tw * (k / 4) * 0.45, yy - 2); x.lineTo(tx - tw * (k / 4) * 0.9, yy) } x.closePath(); x.fill()
      }
      return cv
    })
    const fog = cloudBank(c, W * 2, H * 0.4, mix(c.gl, WHT, 0.2), 12, 0.14)
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      rows.forEach((cv, l) => { wrap(x, cv, t * (1.5 + l * 2.5)); if (l === 1) { x.globalCompositeOperation = 'lighter'; wrap(x, fog, t * 6, H * 0.42); x.globalCompositeOperation = 'source-over' } })
      x.globalCompositeOperation = 'lighter'; x.globalAlpha = 0.7; wrap(x, fog, -t * 10, H * 0.62); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over'
    }
  },

  ember(c) {
    const hy = 0.6, sx = W * 0.32, sy = H * 0.5
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.3))], [0.35, rgba(c.m)], [hy, rgba(mix(c.ac, c.gl, 0.55))], [1, rgba(mix(c.d, BLK, 0.4))]]); b.fillRect(0, 0, W, H)
    const streaks = cloudBank(c, W * 2, H * 0.6, mix(c.ac, c.gl, 0.5), 10, 0.2)
    const hills = [0, 1, 2, 3].map(l => {
      const [cv, x] = layer(W * 2, H)
      const ys = ridge(c, W * 2, H * (hy + 0.02 + l * 0.08), H * (0.1 - l * 0.012), 1 + l * 0.6)
      const col = mix(mix(c.m, c.d, 0.25 + l * 0.22), c.gl, 0.22 * (1 - l / 4))
      fillRidge(x, ys, rgba(col))
      x.fillStyle = rgba(col)
      if (l >= 1) for (let i = 0; i < ys.length; i += 6 + Math.floor(c.R() * 14)) {
        const tx = i * 4, ty = ys[i] + 4, s = (0.6 + c.R() * 0.7) * (1 + l * 0.5)
        x.fillRect(tx - 2 * s, ty - 30 * s, 4 * s, 30 * s)
        for (let k = 0; k < 5; k++) { x.beginPath(); x.arc(tx + (c.R() - 0.5) * 26 * s, ty - 38 * s - c.R() * 18 * s, (10 + c.R() * 10) * s, 0, 7); x.fill() }
      }
      return cv
    })
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      const pulse = 0.85 + 0.15 * Math.sin(t * 0.5)
      glow(x, sx, sy, H * 0.95, c.gl, 0.42 * pulse)
      glow(x, sx, sy, H * 0.2, mix(c.ac, WHT, 0.5), 0.6)
      x.fillStyle = rgba(mix(c.ac, WHT, 0.6)); x.beginPath(); x.arc(sx, sy, H * 0.07, 0, 7); x.fill()
      // light rays from the low sun
      x.save(); x.translate(sx, sy); x.rotate(Math.sin(t * 0.05) * 0.08); x.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 9; i++) { const a = i * 0.7 + 0.2; x.rotate(0.7); x.fillStyle = rgba(c.ac, 0.035 + 0.02 * Math.sin(t * 0.3 + i)); x.beginPath(); x.moveTo(0, 0); x.lineTo(W, -60 - a * 10); x.lineTo(W, 60 + a * 10); x.fill() }
      x.restore()
      x.globalCompositeOperation = 'lighter'; wrap(x, streaks, t * 7, H * 0.05); x.globalCompositeOperation = 'source-over'
      hills.forEach((cv, l) => wrap(x, cv, t * (1 + l * 3)))
    }
  },

  sakura(c) {
    const hy = 0.66
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.2))], [0.45, rgba(c.m)], [hy, rgba(mix(c.ac, c.gl, 0.6))], [1, rgba(mix(c.d, BLK, 0.3))]]); b.fillRect(0, 0, W, H)
    starsTo(b, c, 80, 0.35)
    glow(b, W * 0.6, H * 0.52, H * 0.8, mix(c.gl, WHT, 0.2), 0.35)
    // a lone, snow-capped mountain
    const mx = W * 0.6, top = H * 0.24
    b.beginPath(); b.moveTo(mx - W * 0.42, H * hy); b.quadraticCurveTo(mx - W * 0.1, H * 0.4, mx - W * 0.035, top + 8); b.lineTo(mx + W * 0.035, top + 8); b.quadraticCurveTo(mx + W * 0.1, H * 0.4, mx + W * 0.42, H * hy); b.closePath()
    b.fillStyle = vgrad(b, top, H * hy, [[0, rgba(mix(c.m, c.gl, 0.3))], [1, rgba(mix(c.m, c.d, 0.4))]]); b.fill()
    b.save(); b.clip(); b.fillStyle = rgba(mix(c.ac, WHT, 0.85), 0.9); b.beginPath(); b.moveTo(mx - W * 0.1, top + 140); for (let i = 0; i <= 16; i++) b.lineTo(mx - W * 0.1 + (W * 0.2 * i) / 16, top + 120 + Math.sin(i * 1.7) * 18 + (i % 2) * 14); b.lineTo(mx + W * 0.1, top - 10); b.lineTo(mx - W * 0.1, top - 10); b.fill(); b.restore()
    const hills = [0, 1].map(l => { const [cv, x] = layer(W * 2, H); fillRidge(x, ridge(c, W * 2, H * (hy + 0.04 + l * 0.08), H * 0.06, 1.5 + l), rgba(mix(mix(c.m, c.d, 0.4 + l * 0.25), c.ac, 0.12))); return cv })
    const mist = cloudBank(c, W * 2, H * 0.4, mix(c.ac, WHT, 0.5), 12, 0.13)
    // the cherry tree, painted once, swaying from its base
    const [tree, tx] = layer(1100, 1000)
    const bx = 520, by = 1000
    const blossoms: [number, number, number][] = []
    const branch = (x0: number, y0: number, ang: number, len: number, w: number, d: number) => {
      const x1 = x0 + Math.cos(ang) * len, y1 = y0 + Math.sin(ang) * len
      tx.strokeStyle = rgba(mix(c.d, BLK, 0.55)); tx.lineWidth = w; tx.lineCap = 'round'
      tx.beginPath(); tx.moveTo(x0, y0); tx.quadraticCurveTo((x0 + x1) / 2 + (c.R() - 0.5) * len * 0.3, (y0 + y1) / 2, x1, y1); tx.stroke()
      if (d > 5 || len < 18) { blossoms.push([x1, y1, 30 + c.R() * 40]); return }
      const n = d < 2 ? 2 : 2 + (c.R() < 0.5 ? 1 : 0)
      for (let i = 0; i < n; i++) branch(x1, y1, ang + (c.R() - 0.5) * 1.1 + (i - (n - 1) / 2) * 0.35, len * (0.7 + c.R() * 0.15), w * 0.66, d + 1)
    }
    branch(bx, by, -1.5, 220, 30, 0)
    for (const [px, py, s] of blossoms) for (let k = 0; k < 9; k++) { const col = mix(c.gl, c.ac, 0.3 + c.R() * 0.6); glow(tx, px + (c.R() - 0.5) * s * 1.6, py + (c.R() - 0.5) * s, s * (0.35 + c.R() * 0.4), col, 0.55) }
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      x.globalCompositeOperation = 'lighter'; wrap(x, mist, t * 6, H * 0.4); x.globalCompositeOperation = 'source-over'
      hills.forEach((cv, l) => wrap(x, cv, t * (2 + l * 4)))
      x.save(); x.translate(W * 0.13, H + 10); x.rotate(Math.sin(t * 0.35) * 0.01 + Math.sin(t * 0.9) * 0.003); x.scale(0.78, 0.78); x.drawImage(tree, -bx, -by); x.restore()
    }
  },

  facets(c) {
    const cols = 18, rows = 11
    const pts = Array.from({ length: (cols + 1) * (rows + 1) }, (_, i) => { const gx = i % (cols + 1), gy = Math.floor(i / (cols + 1)); const edge = !gx || !gy || gx === cols || gy === rows; return [gx * (W / cols) + (edge ? (gx ? (gx === cols ? 30 : 0) : -30) : (c.R() - 0.5) * 70), gy * (H / rows) + (edge ? (gy ? (gy === rows ? 30 : 0) : -30) : (c.R() - 0.5) * 70), c.R() * 9, (c.R() - 0.5) * 2.4, edge ? 0 : 1] })
    const tris: number[][] = []
    for (let y = 0; y < rows; y++) for (let xx = 0; xx < cols; xx++) { const a = y * (cols + 1) + xx, b2 = a + 1, d2 = a + cols + 1, e = d2 + 1; if ((xx + y) % 2) { tris.push([a, b2, e], [a, e, d2]) } else { tris.push([a, b2, d2], [b2, e, d2]) } }
    const base = mix(c.d, c.m, 0.45)
    return (x, t) => {
      const lx = W * (0.5 + 0.4 * Math.sin(t * 0.07)), ly = H * (0.3 + 0.2 * Math.cos(t * 0.05))
      x.fillStyle = rgba(base); x.fillRect(0, 0, W, H)
      const P = pts.map(([px, py, ph, z, mv]) => [px + Math.sin(t * 0.3 + ph) * 8 * mv, py + Math.cos(t * 0.25 + ph) * 8 * mv, z + Math.sin(t * 0.2 + ph) * 0.5])
      x.lineJoin = 'round'
      for (const [i, j, k] of tris) {
        const A = P[i], B = P[j], D = P[k]
        // a facet's tilt from its corner heights decides how it catches the light
        const nx = (B[2] - A[2]) * 0.5 + (D[2] - A[2]) * 0.2, ny = (D[2] - A[2]) * 0.5 + (B[2] - A[2]) * 0.2
        const cx = (A[0] + B[0] + D[0]) / 3, cy = (A[1] + B[1] + D[1]) / 3
        const dist = Math.hypot(cx - lx, cy - ly) / W
        const lit = Math.max(0, Math.min(1, 0.5 + nx * 0.35 - ny * 0.25)) * (0.25 + 0.75 * Math.max(0, 1 - dist * 1.1))
        const col = mix(mix(base, c.gl, lit * 0.9), WHT, Math.pow(lit, 3) * 0.4)
        x.fillStyle = rgba(mix(col, BLK, (cy / H) * 0.35)); x.strokeStyle = x.fillStyle
        x.beginPath(); x.moveTo(A[0], A[1]); x.lineTo(B[0], B[1]); x.lineTo(D[0], D[1]); x.closePath(); x.fill(); x.lineWidth = 1; x.stroke()
      }
      x.globalCompositeOperation = 'lighter'; glow(x, lx, ly, H * 0.6, c.ac, 0.12); x.globalCompositeOperation = 'source-over'
    }
  },

  space(c) {
    const [neb, n] = layer()
    n.fillStyle = rgba(mix(c.d, BLK, 0.5)); n.fillRect(0, 0, W, H)
    n.globalCompositeOperation = 'lighter'
    for (let i = 0; i < 70; i++) { const u = c.R(), px = W * (0.1 + u * 0.8), py = H * (0.5 + Math.sin(u * 5) * 0.22) + (c.R() - 0.5) * 220; glow(n, px, py, 80 + c.R() * 260, c.R() < 0.5 ? c.gl : c.ac, 0.05 + c.R() * 0.06) }
    n.globalCompositeOperation = 'source-over'
    const far = layer(W * 2, H), near = layer(W * 2, H)
    starsTo(far[1], c, 900, 1, W * 2); starsTo(near[1], c, 140, 1, W * 2)
    const pr = H * 0.3, px = W * 0.76, py = H * 0.72
    return (x, t) => {
      x.drawImage(neb, Math.sin(t * 0.02) * 30 - 30, Math.cos(t * 0.017) * 20 - 20, W + 60, H + 40)
      wrap(x, far[0], t * 2); wrap(x, near[0], t * 7)
      // a planet with a lit rim
      x.save(); x.beginPath(); x.arc(px, py, pr, 0, 7); x.clip()
      x.fillStyle = vgrad(x, py - pr, py + pr, [[0, rgba(mix(c.m, c.gl, 0.3))], [1, rgba(mix(c.d, BLK, 0.5))]]); x.fillRect(px - pr, py - pr, pr * 2, pr * 2)
      for (let i = 0; i < 9; i++) { x.fillStyle = rgba(i % 2 ? c.m : c.d, 0.25); x.fillRect(px - pr, py - pr + i * pr * 0.22 + Math.sin(t * 0.1 + i) * 4, pr * 2, pr * 0.1) }
      const sh = x.createRadialGradient(px + pr * 0.45, py + pr * 0.35, pr * 0.2, px + pr * 0.2, py + pr * 0.2, pr * 1.3); sh.addColorStop(0, 'rgba(0,0,0,0.85)'); sh.addColorStop(0.6, 'rgba(0,0,0,0.4)'); sh.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = sh; x.fillRect(px - pr, py - pr, pr * 2, pr * 2)
      x.restore()
      x.strokeStyle = rgba(mix(c.ac, WHT, 0.3), 0.55); x.lineWidth = 3; x.beginPath(); x.arc(px, py, pr, Math.PI * 1.05, Math.PI * 1.6); x.stroke()
      x.globalCompositeOperation = 'lighter'; glow(x, px - pr * 0.5, py - pr * 0.6, pr * 0.9, c.ac, 0.18); x.globalCompositeOperation = 'source-over'
    }
  },

  dunes(c) {
    const hy = 0.56, sx = W * 0.7, sy = H * 0.34
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.2))], [hy, rgba(mix(c.gl, c.ac, 0.4))], [1, rgba(c.m)]]); b.fillRect(0, 0, W, H)
    glow(b, sx, sy, H * 0.8, c.ac, 0.4); glow(b, sx, sy, H * 0.1, mix(c.ac, WHT, 0.7), 0.9)
    const dunes = [0, 1, 2, 3, 4].map(l => {
      const [cv, x] = layer(W * 2, H)
      const ys = ridge(c, W * 2, H * (hy + 0.04 + l * 0.09), H * (0.12 - l * 0.012), 1 + l * 0.35)
      const col = mix(mix(c.m, c.gl, 0.55 - l * 0.1), c.d, l * 0.14)
      fillRidge(x, ys, vgrad(x, H * (hy + l * 0.09) - 80, H, [[0, rgba(mix(col, c.ac, 0.25))], [0.35, rgba(col)], [1, rgba(mix(col, BLK, 0.35))]]))
      // the shaded side of each crest
      x.strokeStyle = rgba(mix(col, WHT, 0.3), 0.4); x.lineWidth = 2; x.beginPath(); ys.forEach((y, i) => (i ? x.lineTo(i * 4, y) : x.moveTo(0, y))); x.stroke()
      return cv
    })
    const haze = cloudBank(c, W * 2, H * 0.3, mix(c.ac, WHT, 0.4), 10, 0.1)
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      dunes.forEach((cv, l) => { wrap(x, cv, t * (1 + l * 2.2)); if (l === 1) { x.globalCompositeOperation = 'lighter'; wrap(x, haze, t * 14, H * (hy - 0.06)); x.globalCompositeOperation = 'source-over' } })
    }
  },

  liquid(c) {
    const blobs = Array.from({ length: 7 }, (_, i) => [c.R() * 9, 0.05 + c.R() * 0.08, 0.3 + c.R() * 0.4, i % 3])
    return (x, t) => {
      x.fillStyle = vgrad(x, 0, H, [[0, rgba(mix(c.d, BLK, 0.3))], [1, rgba(c.d)]]); x.fillRect(0, 0, W, H)
      x.globalCompositeOperation = 'lighter'
      for (const [ph, sp, r, k] of blobs) {
        const bx = W * (0.5 + 0.42 * Math.sin(t * sp + ph)), by = H * (0.5 + 0.38 * Math.cos(t * sp * 1.3 + ph * 2))
        glow(x, bx, by, H * r * (1 + 0.15 * Math.sin(t * 0.4 + ph)), [c.m, c.gl, c.ac][k], 0.35)
      }
      x.globalCompositeOperation = 'source-over'
    }
  },

  galaxy(c) {
    const st = Array.from({ length: 2600 }, () => {
      const arm = Math.floor(c.R() * 3), rr = Math.pow(c.R(), 0.7)
      return [rr, arm * (Math.PI * 2 / 3) + rr * 4.2 + (c.R() - 0.5) * (0.5 + (1 - rr) * 0.8), 0.5 + c.R() * 1.6, c.R()]
    })
    const [bg, b] = layer(); b.fillStyle = rgba(mix(c.d, BLK, 0.55)); b.fillRect(0, 0, W, H); starsTo(b, c, 300, 1)
    const cx = W * 0.55, cy = H * 0.48
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      x.globalCompositeOperation = 'lighter'
      glow(x, cx, cy, H * 0.75, c.m, 0.4); glow(x, cx, cy, H * 0.22, mix(c.ac, WHT, 0.5), 0.6)
      for (const [rr, a0, s, k] of st) {
        const a = a0 + t * 0.03 * (1.4 - rr), r = rr * H * 0.62
        const px = cx + Math.cos(a) * r * 1.25, py = cy + Math.sin(a) * r * 0.48
        x.fillStyle = rgba(k < 0.5 ? mix(c.gl, WHT, 0.3) : mix(c.ac, WHT, 0.4), 0.25 + (1 - rr) * 0.5); x.fillRect(px, py, s, s)
      }
      x.globalCompositeOperation = 'source-over'
    }
  },
  canyon(c) {
    const hy = 0.56, sx = W * 0.62, sy = H * 0.42
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.25))], [0.3, rgba(c.m)], [hy, rgba(mix(c.ac, c.gl, 0.6))], [1, rgba(mix(c.d, BLK, 0.45))]]); b.fillRect(0, 0, W, H)
    glow(b, sx, sy, H * 0.8, c.gl, 0.45); glow(b, sx, sy, H * 0.16, mix(c.ac, WHT, 0.5), 0.55)
    b.fillStyle = rgba(mix(c.ac, WHT, 0.65)); b.beginPath(); b.arc(sx, sy, H * 0.05, 0, 7); b.fill()
    // two walls of flat-topped rock with their strata, nearer ones taller and darker, open in the middle
    const walls = [0, 1, 2, 3].map(l => {
      const [cv, x] = layer()
      const col = mix(mix(c.m, c.gl, 0.3 - l * 0.07), mix(c.d, BLK, 0.3), l * 0.27)
      for (const side of [-1, 1]) {
        const reach = W * (0.47 - l * 0.08), foot = H * (0.66 + l * 0.11)
        const pts: [number, number][] = []
        let at = 0, top = H * (0.24 + l * 0.05 + c.R() * 0.08)
        while (at < reach) {
          const flat = 60 + c.R() * 130
          pts.push([at, top], [Math.min(reach, at + flat), top + c.R() * 8])
          at += flat + 6 + c.R() * 14
          top += c.R() * H * 0.11 - H * 0.02
        }
        const X = (d: number) => (side < 0 ? d : W - d)
        x.beginPath(); x.moveTo(X(0), H); pts.forEach(([d, y]) => x.lineTo(X(d), Math.min(y, foot))); x.lineTo(X(reach + 40), foot); x.lineTo(X(reach + 90), H); x.closePath()
        x.fillStyle = vgrad(x, H * 0.24, H, [[0, rgba(mix(col, c.ac, 0.22))], [1, rgba(mix(col, BLK, 0.3))]]); x.fill()
        x.save(); x.clip()
        for (let y = H * 0.3; y < H; y += 22 + c.R() * 40) { x.fillStyle = rgba(c.R() < 0.5 ? mix(col, c.ac, 0.35) : BLK, 0.22); x.fillRect(0, y, W, 3 + c.R() * 10) }
        x.restore()
      }
      return cv
    })
    const dust = cloudBank(c, W * 2, H * 0.4, mix(c.ac, c.gl, 0.4), 10, 0.14)
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      // the river at the bottom of the gorge
      x.fillStyle = rgba(mix(c.gl, c.ac, 0.5), 0.55)
      x.beginPath(); x.moveTo(W * 0.515, H * 0.7); x.lineTo(W * 0.525, H * 0.7); x.lineTo(W * 0.6, H); x.lineTo(W * 0.42, H); x.closePath(); x.fill()
      for (let i = 0; i < 26; i++) {
        const u = (i / 26 + t * 0.03) % 1, y = H * (0.71 + u * 0.29)
        x.fillStyle = rgba(mix(c.ac, WHT, 0.7), 0.3 * u); x.fillRect(W * 0.52 + Math.sin(i * 7.3) * W * 0.06 * u, y, 14 + 60 * u, 2 + 2 * u)
      }
      walls.forEach((cv, l) => {
        x.drawImage(cv, 0, 0)
        if (l < 3) { x.globalCompositeOperation = 'lighter'; wrap(x, dust, t * (6 + l * 5), H * (0.45 + l * 0.12)); x.globalCompositeOperation = 'source-over' }
      })
    }
  },
  volcano(c) {
    const hy = 0.7, px = W * 0.64, py = H * 0.36
    const [bg, b] = layer()
    b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.55))], [0.4, rgba(mix(c.d, c.m, 0.5))], [hy, rgba(mix(c.gl, c.m, 0.45))], [1, rgba(mix(c.d, BLK, 0.6))]]); b.fillRect(0, 0, W, H)
    starsTo(b, c, 160, 0.4)
    const [cone, k] = layer()
    k.beginPath(); k.moveTo(px - W * 0.36, H)
    k.quadraticCurveTo(px - W * 0.12, H * 0.66, px - 62, py)
    k.lineTo(px - 20, py + 16); k.lineTo(px + 18, py + 6); k.lineTo(px + 66, py - 4)
    k.quadraticCurveTo(px + W * 0.13, H * 0.66, px + W * 0.37, H); k.closePath()
    k.fillStyle = vgrad(k, py, H, [[0, rgba(mix(c.d, c.m, 0.35))], [1, rgba(mix(c.d, BLK, 0.55))]]); k.fill()
    const streams = [-1.4, -0.3, 0.5, 1.5].map(dir => {
      const pts: [number, number][] = [[px + dir * 30, py + 10]]
      for (let i = 1; i <= 9; i++) pts.push([px + dir * (30 + i * i * 4) + (c.R() - 0.5) * 36, py + 10 + i * (26 + c.R() * 12)])
      return pts
    })
    const hills = [0, 1].map(l => {
      const [cv, x] = layer()
      fillRidge(x, ridge(c, W, H * (0.86 + l * 0.08), H * (0.12 - l * 0.03), 2 + l, 1), rgba(mix(c.d, BLK, 0.45 + l * 0.25)))
      return cv
    })
    const smoke = Array.from({ length: 16 }, (_, i) => ({ at: i / 16, side: c.R() - 0.5, r: 40 + c.R() * 50 }))
    const sparks = Array.from({ length: 60 }, () => ({ at: c.R(), side: c.R() - 0.5, speed: 0.08 + c.R() * 0.14, s: 1 + c.R() * 2.5 }))
    const hot = mix(c.ac, WHT, 0.35)
    return (x, t) => {
      x.drawImage(bg, 0, 0)
      const pulse = 0.8 + 0.2 * Math.sin(t * 0.9)
      glow(x, px, py, H * 0.55, c.gl, 0.5 * pulse)
      for (const p of smoke) {
        const u = (p.at + t * 0.025) % 1
        glow(x, px + p.side * 60 + u * u * W * 0.22, py - u * H * 0.42, p.r + u * 170, mix(c.d, c.gl, 0.45 * (1 - u)), 0.5 * (1 - u))
      }
      x.drawImage(cone, 0, 0)
      x.lineCap = 'round'; x.lineJoin = 'round'
      streams.forEach((pts, i) => {
        const line = () => { x.beginPath(); pts.forEach(([a, y], j) => (j ? x.lineTo(a, y) : x.moveTo(a, y))); x.stroke() }
        x.setLineDash([]); x.strokeStyle = rgba(c.gl, 0.3 * pulse); x.lineWidth = 16; line()
        x.strokeStyle = rgba(c.ac, 0.75); x.lineWidth = 4; line()
        x.setLineDash([22, 46]); x.lineDashOffset = -t * (18 + i * 5); x.strokeStyle = rgba(hot, 0.9); x.lineWidth = 5; line()
      })
      x.setLineDash([]); x.lineDashOffset = 0
      glow(x, px, py + 8, 110, hot, 0.85 * pulse)
      for (const p of sparks) {
        const u = (p.at + t * p.speed) % 1
        x.fillStyle = rgba(hot, 1 - u); x.fillRect(px + p.side * (40 + u * 420), py - Math.sin(u * 2.4) * H * 0.2 * (0.5 + Math.abs(p.side)), p.s, p.s)
      }
      for (const cv of hills) x.drawImage(cv, 0, 0)
    }
  },
}
SCENES.blocks = SCENES.peaks

function peaks(c: C, snow: boolean): Draw {
  const hy = 0.6
  const [bg, b] = layer()
  b.fillStyle = vgrad(b, 0, H, [[0, rgba(mix(c.d, BLK, 0.45))], [hy * 0.6, rgba(c.m)], [hy, rgba(mix(c.gl, c.m, 0.35))], [1, rgba(mix(c.d, BLK, 0.5))]]); b.fillRect(0, 0, W, H)
  starsTo(b, c, 260, 0.5)
  const mx = W * 0.66, my = H * 0.2
  glow(b, mx, my, H * 0.75, c.gl, 0.4); glow(b, mx, my, H * 0.14, mix(c.ac, WHT, 0.5), 0.5)
  b.fillStyle = rgba(mix(c.ac, WHT, 0.7)); b.beginPath(); b.arc(mx, my, H * 0.045, 0, 7); b.fill()
  const ranges = [0, 1, 2, 3, 4].map(l => {
    const [cv, x] = layer(W * 2, H)
    const base = H * (0.5 + l * 0.08), amp = H * (0.26 - l * 0.035)
    const ys = ridge(c, W * 2, base, amp, 1 + l * 0.45, l < 3 ? 1 : 0)
    const col = mix(mix(c.m, c.d, 0.25 + l * 0.17), c.gl, 0.16 * (1 - l / 5))
    // the lit side of every slope, then snow on the high parts
    // a lit edge on the slopes facing the moon: the range in a lighter colour, then again a little to the right
    fillRidge(x, ys, rgba(mix(col, c.gl, 0.35)))
    x.save(); x.translate(7, 3); fillRidge(x, ys, rgba(col)); x.restore()
    x.save(); fillRidge(x, ys, 'rgba(0,0,0,0)'); x.clip()
    if (snow && l < 3) {
      // snow on the summits, thinning out down the slopes
      const line = base - amp * 0.45
      x.fillStyle = vgrad(x, base - amp, line + 30, [[0, rgba(mix(c.ac, WHT, 0.85), 0.95)], [1, rgba(mix(c.ac, WHT, 0.55), 0.7)]])
      x.beginPath()
      ys.forEach((y, i) => (i ? x.lineTo(i * 4, y) : x.moveTo(0, y)))
      for (let i = ys.length - 1; i >= 0; i--) { const y = ys[i], depth = Math.max(0, line - y) * 0.7 + (line > y ? 6 + Math.sin(i * 1.3) * 5 + Math.sin(i * 0.37) * 9 : 0); x.lineTo(i * 4, y + depth) }
      x.closePath(); x.fill()
    }
    x.restore()
    return cv
  })
  const fog = cloudBank(c, W * 2, H * 0.45, mix(c.gl, WHT, 0.3), 14, 0.15)
  return (x, t) => {
    x.drawImage(bg, 0, 0)
    ranges.forEach((cv, l) => { wrap(x, cv, t * (0.8 + l * 2.2)); x.globalCompositeOperation = 'lighter'; if (l === 1 || l === 3) wrap(x, fog, t * (5 + l * 3), H * (0.38 + l * 0.08)); x.globalCompositeOperation = 'source-over' })
  }
}

export const SCENE_IDS = Object.keys(SCENES)

/** Prepares a scene: returns a function that draws its frame at time `t` (seconds). */
export function makeScene(scene: string, pal: Pal, seed = 21): Draw {
  const c: C = { W, H, R: rng(seed), d: hex(pal[0]), m: hex(pal[1]), gl: hex(pal[2]), ac: hex(pal[3]) }
  return (SCENES[scene] ?? SCENES.peaks)(c)
}
export const SCENE_SIZE = { W, H }
