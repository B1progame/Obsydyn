// Crystal dust around the gem: it streams in with the shards, sprays off when the stone closes, and a
// little of it keeps circling. Everything follows from the frame number, so every render is the same.
const rnd = (n: number) => { const x = Math.sin(n * 91.7 + 47.3) * 43758.5453; return x - Math.floor(x) }
const sat = (x: number) => Math.min(1, Math.max(0, x))
const SNAP = 52
type P = { x: number; y: number; z: number; a: number }

const drawn = (i: number, f: number): P | null => {
  const end = 20 + rnd(i) * 31, start = end - 22 - rnd(i + 500) * 18, k = (f - start) / (end - start)
  if (k <= 0 || k >= 1) return null
  const left = Math.pow(1 - k, 1.5), far = 0.45 + left * (2.4 + rnd(i + 900) * 3.4)
  const turn = rnd(i + 1300) * 6.283 + left * (3.2 + rnd(i + 1700) * 1.6)
  const goal = -0.95 + rnd(i + 2100) * 1.35
  return { x: Math.sin(turn) * far, z: Math.cos(turn) * far, y: goal + left * (rnd(i + 2500) - 0.5) * 3.4, a: sat(k * 3) * sat((1 - k) * 7) }
}
const spray = (i: number, f: number): P | null => {
  const t = f - SNAP - rnd(i + 70) * 1.5, life = 22 + rnd(i + 300) * 44
  if (t <= 0 || t >= life) return null
  // off the seams in all directions, fast at first, then slowed by the air and sinking a little
  const turn = rnd(i + 700) * 6.283, up = (rnd(i + 1100) - 0.42) * 1.5, v = 0.10 + Math.pow(rnd(i + 1500), 2.2) * 0.34
  const way = v * (1 - Math.exp(-t * 0.085)) / 0.085, y0 = -0.9 + rnd(i + 1900) * 1.3
  const r0 = y0 > 0 ? 0.75 : 0.95 * (1 + y0 / 1.15), curl = turn + t * 0.006
  return { x: Math.sin(curl) * (r0 + way), z: Math.cos(curl) * (r0 + way), y: y0 + up * way - 0.00022 * t * t, a: sat(t * 0.8) * Math.pow(1 - t / life, 1.3) }
}
const halo = (i: number, f: number): P | null => {
  const turn = rnd(i + 60) * 6.283 + f * (0.010 + rnd(i + 160) * 0.010), r = 1.15 + rnd(i + 260) * 1.1
  return { x: Math.sin(turn) * r, z: Math.cos(turn) * r, y: -1.0 + rnd(i + 360) * 1.6 + Math.sin(f / 28 + i) * 0.05, a: 0.55 * sat((f - 58) / 22) }
}

let glow: HTMLCanvasElement | null = null
const sprite = () => {
  if (glow) return glow
  glow = document.createElement('canvas'); glow.width = glow.height = 64
  const c = glow.getContext('2d')!, g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.16, 'rgba(225,235,255,0.75)'); g.addColorStop(0.45, 'rgba(150,170,255,0.16)'); g.addColorStop(1, 'rgba(120,140,255,0)')
  c.fillStyle = g; c.fillRect(0, 0, 64, 64)
  return glow
}

export function drawDust(canvas: HTMLCanvasElement, f: number, speed: number) {
  const c = canvas.getContext('2d')!, { width: W, height: H } = canvas, u = H / 1080
  c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, W, H)
  if (f >= 118) return
  c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'
  // the same camera as the shader
  const to = (p: P) => { const k = 11 / (11 - p.z); return [W / 2 + p.x * k * 0.5 * H / 2, H / 2 - (0.385 + p.y * k * 0.5) * H / 2, k] as const }
  const inStone = (x: number, y: number) => {
    const dx = Math.abs(x - W / 2) / (H / 4), dy = ((H / 2 - y) / (H / 2) - 0.385) / 0.5
    return dy < 0.45 && dy > -1.15 && dx < (dy > 0 ? 1 - dy * 1.1 : 1 + dy / 1.15)
  }
  const out = 1 - sat((f - 104) / 12)
  for (const [n, path, size, seed] of [[300, drawn, 1, 0], [420, spray, 1.15, 5000], [34, halo, 0.9, 9000]] as const) for (let i = 0; i < n; i++) {
    const p = path(i + seed, f); if (!p) continue
    // half an open shutter before and after: fast grains draw a short streak
    const a = path(i + seed, f - 0.45 * speed) ?? p, b = path(i + seed, f + 0.45 * speed) ?? p
    const [x, y, k] = to(p), [ax, ay] = to(a), [bx, by] = to(b)
    if (x < -50 || x > W + 50 || y < -50 || y > H + 50) continue
    const behind = p.z < 0 && f > 40 && inStone(x, y) ? 0.12 : 1
    const big = Math.pow(rnd(i + seed + 33), 5), s = (0.8 + rnd(i + seed + 44) * 1.2 + big * 2.6) * size * u * k
    const twinkle = 0.55 + 0.45 * Math.sin(f * (0.25 + rnd(i + 55) * 0.35) + i * 2.4)
    const alpha = Math.min(1, p.a) * twinkle * behind * out
    if (alpha < 0.01) continue
    const side = sat((x / W - 0.3) / 0.4), white = rnd(i + seed + 66) > 0.7
    const rgb = white ? '240,245,255' : `${Math.round(90 + side * 150)},${Math.round(185 - side * 65)},255`
    const run = Math.hypot(bx - ax, by - ay)
    if (run > s * 1.5) {
      c.globalAlpha = alpha * Math.max(0.3, Math.min(1, (s * 9) / run)); c.strokeStyle = `rgb(${rgb})`; c.lineWidth = s * 1.3
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke()
    } else {
      c.globalAlpha = alpha; c.fillStyle = `rgb(${rgb})`; c.beginPath(); c.arc(x, y, s * 0.8, 0, 6.283); c.fill()
    }
    const g = s * (7 + big * 5); c.globalAlpha = alpha * 0.55 * Math.min(1, (s * 2.5) / (run + 0.01)); c.drawImage(sprite(), x - g, y - g, g * 2, g * 2)
  }
  c.globalAlpha = 1
}
