// The pictures of the last scene of Obsydyn Wrapped, drawn on canvases: a poster (1080 x 1920, art first), a wide
// year card (1920 x 1080, liquid glass on black), a square top five (1080 x 1080) and a trophy shelf (1080 x 1440).
// "Save" writes these same pixels as PNG. Every text is measured: it shrinks a little, then ends in an ellipsis, so
// nothing runs into the next line or off the picture, with 0 to 5 games, long names and German words. Text never
// sits on a game's logo: art is faded to near black before the words start.
import { artUrl } from './art'
import { api } from './api'
import { byId } from './state.svelte'
import { tr, tf, locale } from './lang.svelte'
import { hrs, fmt } from './wrapfmt'
import type { Wrap } from './wrapdata.svelte'
import type { Game } from './types'



function load(src: string, cors = true): Promise<HTMLImageElement | null> {
  return new Promise(res => {
    const i = new Image()
    if (cors) i.crossOrigin = 'anonymous'
    i.onload = () => res(i.naturalWidth ? i : null)
    i.onerror = () => res(null)
    i.src = src
  })
}
/**
 * One real picture a canvas may export. A picture from another origin taints the canvas (the PNG could not be saved),
 * so a web picture is fetched as bytes first (Rust, known art hosts only) and drawn from that data URL; data and blob
 * URLs are already clean; anything else is tried with CORS and is skipped when the server does not allow it.
 */
async function real(u: string): Promise<HTMLImageElement | null> {
  if (u.startsWith('data:') || u.startsWith('blob:')) return load(u, false)
  if (/^https:\/\//i.test(u)) {
    const d = await api.artData(u)
    if (d) { const i = await load(d, false); if (i) return i }
  }
  return load(u, true)
}
const found = new Map<string, Promise<HTMLImageElement | null>>()
const once = (u: string) => { let p = found.get(u); if (!p) { p = real(u); found.set(u, p); p.then(i => { if (!i) found.delete(u) }) } return p }
/** A game's picture for the card: its real cover or hero art, and only when none can be had the drawn art. */
async function art(g: Game, wide: boolean): Promise<HTMLImageElement | null> {
  const urls = [wide ? g.img?.hero : '', g.img?.tile, g.img?.hero].filter(Boolean) as string[]
  for (const u of urls) { const i = await once(u); if (i) return i }
  return load(artUrl(g.scene, g.palette, g.seed, wide ? 'full' : 'tile'), false)
}
function cover(c: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number, w: number, h: number, fx = 0.5, fy = 0.5) {
  const s = Math.max(w / im.naturalWidth, h / im.naturalHeight), dw = im.naturalWidth * s, dh = im.naturalHeight * s
  c.drawImage(im, x - (dw - w) * fx, y - (dh - h) * fy, dw, dh)
}
function round(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2)
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath()
}
const F = (w: number, px: number) => `${w} ${px}px "Inter Variable", "Segoe UI Variable", system-ui, sans-serif`
/** The text, cut to `max` pixels wide with an ellipsis (the font must be set). */
function fit(c: CanvasRenderingContext2D, text: string, max: number) {
  if (c.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && c.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}
/** Sets the largest font from `px` down to `min` in which the text fits `max` wide; returns the text, cut only when even `min` is too wide. */
function fitFont(c: CanvasRenderingContext2D, text: string, weight: number, px: number, min: number, max: number) {
  let p = px
  c.font = F(weight, p)
  while (p > min && c.measureText(text).width > max) { p -= 1; c.font = F(weight, p) }
  return fit(c, text, max)
}
/** A hex colour moved toward white by t (0 to 1); anything that is not #rrggbb is returned as it is. */
function lighten(hex: string, t: number) {
  const m = /^#([0-9a-f]{6})/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16), f = (v: number) => Math.round(v + (255 - v) * t)
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`
}
const alpha = (hex: string, a: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? hex + a : hex)


// ---------------------------------------------------------------------------------------------------------------
type Ctx = CanvasRenderingContext2D
type Kit = { w: Wrap; accent: string; yl: string; games: Game[]; lead: Game | undefined; big: string; unit: string; sub: string; stats: [string, string][] }
const TIER: Record<string, [string, string]> = { platinum: ['#e9f4fb', '#8fb3cc'], gold: ['#ffe08a', '#c58f1a'], silver: ['#f1f3f8', '#8d94a6'], bronze: ['#f0b283', '#9a5a2c'] }

function kit(w: Wrap, accent: string): Kit {
  const games = w.top.map(t => byId(t.id)).filter(Boolean) as Game[]
  const yl = w.all ? tf('All time') : String(w.year)
  const secs = w.dated ? w.secs : w.allTime
  const hours = secs >= 7200
  const sub = w.basis === 'dated' ? tf('played this year') : w.basis === 'all' ? tf('played in total, as your launchers counted')
    : w.since ? tf('played since {0}, as your launchers counted', new Date(w.since * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })) : tf('played this year, as your launchers counted')
  const stats: [string, string][] = []
  if (w.dated) {
    if (w.bestMonth >= 0 && w.monthsWithPlay >= 2) stats.push([new Date(w.year, w.bestMonth, 1).toLocaleDateString(locale(), { month: 'long' }), tf('Top month')])
    if (w.streak.best >= 2) stats.push([tf('{0} days', w.streak.best), tf('Longest streak')])
    if (w.sessions) stats.push([String(w.sessions), tf('Sessions')])
  }
  if (w.tro.n) stats.push([String(w.tro.n), tf('Trophies')])
  return { w, accent, yl, games, lead: games[0], big: hours ? String(Math.round(secs / 3600)) : String(Math.max(1, Math.round(secs / 60))), unit: hours ? tf('hours') : tf('minutes'), sub: w.all ? tf('played in total, as your launchers counted') : sub, stats: stats.slice(0, 4) }
}
async function canvas(w: number, h: number) {
  try { await Promise.all([document.fonts.load(F(800, 40)), document.fonts.load(F(500, 40)), document.fonts.load(F(650, 40))]) } catch { /* the system font draws instead */ }
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h
  const c = cv.getContext('2d')!
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'; c.textBaseline = 'alphabetic'
  return { cv, c }
}
/** One line of text: font, colour, position; shrinks to fit `max` pixels. */
function put(c: Ctx, text: string, x: number, y: number, o: { wt?: number; px: number; min?: number; max: number; col?: string; align?: CanvasTextAlign }) {
  c.textAlign = o.align ?? 'left'; c.fillStyle = o.col ?? '#f4f6fb'
  c.fillText(fitFont(c, text, o.wt ?? 600, o.px, o.min ?? Math.round(o.px * 0.55), o.max), x, y)
  c.textAlign = 'left'
}
/** Text on up to two lines (breaks at spaces); the last line shrinks or is cut. Returns the y after the last line. */
function two(c: Ctx, text: string, x: number, y: number, o: { wt: number; px: number; lh: number; max: number; col?: string }) {
  c.font = F(o.wt, o.px); c.fillStyle = o.col ?? '#f4f6fb'
  if (c.measureText(text).width <= o.max) { c.fillText(text, x, y); return y }
  const words = text.split(' '); let a = ''
  for (const wd of words) { if (c.measureText((a + ' ' + wd).trim()).width > o.max && a) break; a = (a + ' ' + wd).trim() }
  const rest = text.slice(a.length).trim()
  if (!rest || c.measureText(a).width > o.max) { c.fillText(fit(c, text, o.max), x, y); return y }
  c.fillText(a, x, y); c.fillText(fit(c, rest, o.max), x, y + o.lh); return y + o.lh
}
function glass(c: Ctx, x: number, y: number, w: number, h: number, r: number, a = 0.07) {
  c.fillStyle = `rgba(255,255,255,${a})`; round(c, x, y, w, h, r); c.fill()
  const g = c.createLinearGradient(x, y, x, y + h); g.addColorStop(0, 'rgba(255,255,255,0.30)'); g.addColorStop(0.4, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(255,255,255,0.12)')
  c.strokeStyle = g; c.lineWidth = 2; round(c, x + 1, y + 1, w - 2, h - 2, r - 1); c.stroke()
}
function mark(c: Ctx, k: Kit, x: number, y: number, align: 'left' | 'right' = 'left', size = 28) {
  c.font = F(650, size); const label = tf('Obsydyn Wrapped'), t = label + ' ' + k.yl, tw = c.measureText(t).width, dx = align === 'left' ? x : x - tw - size
  c.fillStyle = k.accent; c.beginPath(); c.arc(dx + size * 0.28, y - size * 0.32, size * 0.26, 0, Math.PI * 2); c.fill()
  c.fillStyle = 'rgba(244,246,251,0.9)'; c.fillText(t, dx + size * 0.8, y)
}
function medal(c: Ctx, tier: string, cx: number, cy: number, r: number) {
  const [a, b] = TIER[tier] ?? TIER.bronze
  c.save(); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = r * 0.5; c.shadowOffsetY = r * 0.2
  const g = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r); g.addColorStop(0, a); g.addColorStop(1, b)
  c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill(); c.restore()
  c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = Math.max(2, r * 0.06); c.beginPath(); c.arc(cx, cy, r * 0.74, 0, Math.PI * 2); c.stroke()
  c.fillStyle = 'rgba(0,0,0,0.28)'; c.beginPath()
  for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * 0.2 : r * 0.42, an = -Math.PI / 2 + (i * Math.PI) / 5; c.lineTo(cx + Math.cos(an) * rr, cy + Math.sin(an) * rr) }
  c.closePath(); c.fill()
}
function coverRound(c: Ctx, im: HTMLImageElement | null, g: Game, x: number, y: number, w: number, h: number, r: number, accent: string, ring = false) {
  c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 34; c.shadowOffsetY = 14; c.fillStyle = '#0a0c14'; round(c, x, y, w, h, r); c.fill(); c.restore()
  c.save(); round(c, x, y, w, h, r); c.clip()
  if (im) cover(c, im, x, y, w, h, 0.5, 0.2); else { c.fillStyle = g.palette[1]; c.fillRect(x, y, w, h) }
  c.restore()
  c.strokeStyle = ring ? accent : 'rgba(255,255,255,0.28)'; c.lineWidth = ring ? 3 : 1.5; round(c, x, y, w, h, r); c.stroke()
}
/** The art of the game as a blurred wash that fills the whole picture, plus a dark base. */
function wash(c: Ctx, im: HTMLImageElement | null, W: number, H: number, k: Kit, dim = 0.5) {
  c.fillStyle = '#05060b'; c.fillRect(0, 0, W, H)
  if (im) { c.save(); c.filter = `blur(70px) saturate(1.5) brightness(${dim})`; cover(c, im, -200, -200, W + 400, H + 400); c.restore() }
  const g = c.createRadialGradient(W * 0.8, 0, 0, W * 0.8, 0, W); g.addColorStop(0, alpha(k.accent, '40')); g.addColorStop(1, alpha(k.accent, '00')); c.fillStyle = g; c.fillRect(0, 0, W, H)
}

/** 1) Poster 1080 x 1920: the lead game's art takes the upper part and fades to black; the words stand on black. */
export async function renderPoster(w: Wrap, accent: string): Promise<string> {
  const k = kit(w, accent), W = 1080, H = 1920, M = 90
  const { cv, c } = await canvas(W, H)
  const im = k.lead ? await art(k.lead, false) : null
  c.fillStyle = '#05060b'; c.fillRect(0, 0, W, H)
  if (im) { c.save(); c.beginPath(); c.rect(0, 150, W, 910); c.clip(); c.filter = 'saturate(1.12) contrast(1.05)'; cover(c, im, 0, 150, W, 910, 0.5, 0.1); c.restore() }
  else { const g = c.createLinearGradient(0, 0, 0, 1100); g.addColorStop(0, alpha(accent, '66')); g.addColorStop(1, alpha(accent, '00')); c.fillStyle = g; c.fillRect(0, 0, W, 1100) }
  const sh = c.createLinearGradient(0, 150, 0, 1060)
  sh.addColorStop(0, '#05060b'); sh.addColorStop(0.08, 'rgba(5,6,11,0)'); sh.addColorStop(0.6, 'rgba(5,6,11,0.08)'); sh.addColorStop(0.9, 'rgba(5,6,11,0.92)'); sh.addColorStop(1, '#05060b')
  c.fillStyle = sh; c.fillRect(0, 150, W, 910); c.fillStyle = '#05060b'; c.fillRect(0, 0, W, 150)
  mark(c, k, M, 96, 'left', 30)
  if (k.lead) { c.font = F(650, 30); put(c, k.lead.title, W - M, 96, { wt: 650, px: 30, max: 380, col: 'rgba(244,246,251,0.8)', align: 'right' }) }
  // the number: huge, on black
  let bp = 360; c.font = F(800, bp)
  c.font = F(650, 64); const uw = c.measureText(k.unit).width
  while (bp > 150) { c.font = F(800, bp); if (c.measureText(k.big).width + 28 + uw <= W - M * 2) break; bp -= 10 }
  c.font = F(800, bp); const vw = c.measureText(k.big).width, by = 1420
  const ng = c.createLinearGradient(0, by - bp * 0.75, 0, by); ng.addColorStop(0, '#fff'); ng.addColorStop(1, lighten(accent, 0.5))
  c.fillStyle = ng; c.fillText(k.big, M - 10, by)
  c.font = F(650, 64); c.fillStyle = accent; c.fillText(k.unit, M + vw + 18, by)
  put(c, w.name ? w.name + ', ' + k.sub : k.sub, M, by + 62, { wt: 500, px: 34, max: W - M * 2, col: 'rgba(244,246,251,0.85)' })
  // stats in a thin row
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(M, 1520, W - M * 2, 2)
  const cols = k.stats.slice(0, 3), cw = (W - M * 2) / Math.max(1, cols.length)
  cols.forEach(([v, l], i) => { const x = M + i * cw; put(c, v, x, 1600, { wt: 800, px: 52, max: cw - 24 }); put(c, l, x, 1646, { wt: 500, px: 28, max: cw - 24, col: 'rgba(244,246,251,0.72)' }) })
  // the next games as small covers
  const rest = k.games.slice(1, 5), imgs = await Promise.all(rest.map(g => art(g, false)))
  const cwid = 112, gap = 22
  rest.forEach((g, i) => coverRound(c, imgs[i], g, M + i * (cwid + gap), 1716, cwid, Math.round(cwid * 1.5), 18, accent))
  if (w.style) { c.font = F(650, 30); const t = fitFont(c, w.style.title, 650, 30, 22, 380), tw = c.measureText(t).width + 56; const x = W - M - tw
    c.fillStyle = alpha(accent, '33'); round(c, x, 1716, tw, 62, 31); c.fill(); c.strokeStyle = alpha(accent, 'cc'); c.lineWidth = 2; round(c, x + 1, 1717, tw - 2, 60, 30); c.stroke(); c.fillStyle = '#f4f6fb'; c.fillText(t, x + 28, 1757) }
  put(c, 'Obsydyn', W - M, 1850, { wt: 650, px: 28, max: 300, col: 'rgba(244,246,251,0.7)', align: 'right' })
  return cv.toDataURL('image/png')
}

/** 2) Wide year card 1920 x 1080: liquid glass on OLED black, the numbers left, the five games in one glass panel. */
export async function renderYearCard(w: Wrap, accent: string): Promise<string> {
  const k = kit(w, accent), W = 1920, H = 1080
  const { cv, c } = await canvas(W, H)
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H)
  const im = k.lead ? await art(k.lead, true) : null
  if (im) { c.save(); c.globalAlpha = 0.55; c.filter = 'blur(90px) saturate(1.6) brightness(0.7)'; cover(c, im, 900, -200, 1300, 900); c.restore() }
  for (const [x, y, r, a] of [[260, 1000, 640, '30'], [1500, 80, 600, '26']] as [number, number, number, string][]) { const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, alpha(accent, a)); g.addColorStop(1, alpha(accent, '00')); c.fillStyle = g; c.fillRect(0, 0, W, H) }
  mark(c, k, 110, 130, 'left', 34)
  put(c, w.name || tf('Your year'), 110, 232, { wt: 800, px: 76, max: 800 })
  // the number
  let bp = 330; const unitW = () => { c.font = F(650, 70); return c.measureText(k.unit).width }
  const uw = unitW()
  while (bp > 150) { c.font = F(800, bp); if (c.measureText(k.big).width + 26 + uw <= 780) break; bp -= 10 }
  c.font = F(800, bp); const vw = c.measureText(k.big).width, by = 590
  const ng = c.createLinearGradient(0, by - bp * 0.75, 0, by); ng.addColorStop(0, '#fff'); ng.addColorStop(1, lighten(accent, 0.55))
  c.save(); c.shadowColor = alpha(accent, '88'); c.shadowBlur = 60; c.fillStyle = ng; c.fillText(k.big, 100, by); c.restore()
  c.font = F(650, 70); c.fillStyle = accent; c.fillText(k.unit, 100 + vw + 22, by)
  put(c, k.sub, 110, by + 64, { wt: 500, px: 34, max: 780, col: 'rgba(244,246,251,0.82)' })
  // stat chips
  k.stats.slice(0, 4).forEach(([v, l], i) => { const x = 110 + (i % 2) * 390, y = 720 + Math.floor(i / 2) * 128; glass(c, x, y, 370, 108, 36, 0.06); put(c, v, x + 28, y + 52, { wt: 800, px: 44, max: 314 }); put(c, l, x + 28, y + 88, { wt: 500, px: 24, max: 314, col: 'rgba(244,246,251,0.7)' }) })
  // the glass panel with the games
  const PX = 1010, PY = 120, PW = 800, PH = 840
  glass(c, PX, PY, PW, PH, 64, 0.075)
  const rows = k.games.slice(0, 5), imgs = await Promise.all(rows.map(g => art(g, false))), top = w.top[0]?.secs || 1
  const rh = Math.min(150, (PH - 70) / Math.max(1, rows.length))
  rows.forEach((g, i) => {
    const y = PY + 40 + i * rh, sz = rh - 26, t = w.top[i]
    c.fillStyle = 'rgba(244,246,251,0.5)'; c.font = F(800, 38); c.textAlign = 'center'; c.fillText(String(i + 1), PX + 52, y + sz / 2 + 14); c.textAlign = 'left'
    coverRound(c, imgs[i], g, PX + 90, y, sz, sz, 22, accent, i === 0)
    const tx = PX + 90 + sz + 28, mx = PX + PW - 48 - tx
    put(c, g.title, tx, y + 44, { wt: 740, px: 38, max: mx })
    put(c, hrs(t.secs), tx, y + 84, { wt: 650, px: 29, max: mx, col: lighten(accent, 0.35) })
    c.fillStyle = 'rgba(255,255,255,0.14)'; round(c, tx, y + sz - 20, mx, 9, 5); c.fill()
    const bg = c.createLinearGradient(tx, 0, tx + mx, 0); bg.addColorStop(0, lighten(accent, 0.4)); bg.addColorStop(1, accent); c.fillStyle = bg; round(c, tx, y + sz - 20, Math.max(12, mx * (t.secs / top)), 9, 5); c.fill()
  })
  put(c, 'Obsydyn', W - 110, 1020, { wt: 650, px: 28, max: 300, col: 'rgba(244,246,251,0.6)', align: 'right' })
  return cv.toDataURL('image/png')
}

/** 3) Square 1080 x 1080: the top five as five tall covers in one row, stepped like a podium. */
export async function renderTopFive(w: Wrap, accent: string): Promise<string> {
  const k = kit(w, accent), W = 1080, H = 1080, M = 70
  const { cv, c } = await canvas(W, H)
  const im = k.lead ? await art(k.lead, false) : null
  wash(c, im, W, H, k, 0.42)
  const sh = c.createLinearGradient(0, 0, 0, H); sh.addColorStop(0, 'rgba(5,6,11,0.35)'); sh.addColorStop(1, 'rgba(5,6,11,0.75)'); c.fillStyle = sh; c.fillRect(0, 0, W, H)
  mark(c, k, M, 96, 'left', 28)
  const n = k.games.length
  two(c, n < 2 ? tf('Your game of {0}', k.yl) : tf('These {0} took most of your {1}.', n, k.yl), M, 186, { wt: 800, px: 54, lh: 62, max: W - M * 2 })
  const rows = k.games.slice(0, 5), imgs = await Promise.all(rows.map(g => art(g, false)))
  // the first game big on the left, the next four as rows on the right
  const bw = rows.length > 1 ? 360 : 440, bh = Math.round(bw * 1.5), top0 = 300
  if (rows[0]) {
    coverRound(c, imgs[0], rows[0], M, top0, bw, bh, 30, accent, true)
    c.fillStyle = accent; c.beginPath(); c.arc(M + 44, top0 + 44, 28, 0, Math.PI * 2); c.fill(); c.fillStyle = '#05060b'; c.font = F(800, 32); c.textAlign = 'center'; c.fillText('1', M + 44, top0 + 56); c.textAlign = 'left'
    put(c, rows[0].title, M, top0 + bh + 52, { wt: 780, px: 38, max: bw })
    put(c, hrs(w.top[0].secs), M, top0 + bh + 92, { wt: 650, px: 32, max: bw, col: lighten(accent, 0.35) })
  }
  const rx = M + bw + 44, rw = W - M - rx, topS = w.top[0]?.secs || 1
  rows.slice(1).forEach((g, j) => {
    const i = j + 1, y = top0 + j * 158, ch = 150, cw = 100
    c.fillStyle = 'rgba(244,246,251,0.5)'; c.font = F(800, 34); c.textAlign = 'center'; c.fillText(String(i + 1), rx + 18, y + 86); c.textAlign = 'left'
    coverRound(c, imgs[i], g, rx + 50, y, cw, ch, 18, accent)
    const tx = rx + 50 + cw + 22, mx = W - M - tx
    put(c, g.title, tx, y + 50, { wt: 740, px: 32, min: 20, max: mx })
    put(c, hrs(w.top[i].secs), tx, y + 90, { wt: 650, px: 26, min: 18, max: mx, col: lighten(accent, 0.3) })
    c.fillStyle = 'rgba(255,255,255,0.16)'; round(c, tx, y + 112, mx, 8, 4); c.fill(); c.fillStyle = accent; round(c, tx, y + 112, Math.max(10, mx * (w.top[i].secs / topS)), 8, 4); c.fill()
  })
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(M, 986, W - M * 2, 2)
  put(c, k.big + ' ' + k.unit + ' · ' + k.sub, M, 1040, { wt: 600, px: 30, min: 20, max: W - M * 2 - 180, col: 'rgba(244,246,251,0.9)' })
  put(c, 'Obsydyn', W - M, 1040, { wt: 650, px: 26, max: 160, col: 'rgba(244,246,251,0.65)', align: 'right' })
  return cv.toDataURL('image/png')
}

/** 4) Trophy shelf 1080 x 1440: the tiers as medals on a glass shelf, the rarest trophies below. */
export async function renderShelf(w: Wrap, accent: string): Promise<string> {
  const k = kit(w, accent), W = 1080, H = 1440, M = 80
  const { cv, c } = await canvas(W, H)
  const im = k.lead ? await art(k.lead, false) : null
  wash(c, im, W, H, k, 0.38)
  const sh = c.createLinearGradient(0, 0, 0, H); sh.addColorStop(0, 'rgba(5,6,11,0.5)'); sh.addColorStop(1, 'rgba(5,6,11,0.9)'); c.fillStyle = sh; c.fillRect(0, 0, W, H)
  mark(c, k, M, 100, 'left', 28)
  put(c, tf('Trophies'), M, 190, { wt: 650, px: 40, max: 600, col: 'rgba(244,246,251,0.8)' })
  let bp = 280; c.font = F(800, bp); while (bp > 140 && c.measureText(String(w.tro.n)).width > W - M * 2) { bp -= 10; c.font = F(800, bp) }
  const ng = c.createLinearGradient(0, 220, 0, 220 + bp); ng.addColorStop(0, '#fff'); ng.addColorStop(1, lighten(accent, 0.5)); c.fillStyle = ng; c.fillText(String(w.tro.n), M - 8, 215 + bp * 0.78)
  // the shelf: four medals with their counts on a glass board
  const tiers = (['platinum', 'gold', 'silver', 'bronze'] as const).filter(t => w.tro.tiers[t] > 0), sy = 560
  const sw = (W - M * 2) / Math.max(1, tiers.length)
  tiers.forEach((t, i) => { const cx = M + sw * (i + 0.5); medal(c, t, cx, sy + 40, 62); put(c, String(w.tro.tiers[t]), cx, sy + 168, { wt: 800, px: 56, max: sw - 20, align: 'center' }); put(c, tr(t === 'platinum' ? 'Platinum' : t === 'gold' ? 'Gold' : t === 'silver' ? 'Silver' : 'Bronze'), cx, sy + 208, { wt: 500, px: 26, max: sw - 20, col: 'rgba(244,246,251,0.75)', align: 'center' }) })
  glass(c, M - 20, sy + 112 + 130, W - M * 2 + 40, 12, 6, 0.2)
  // the rarest trophies
  const rare = w.tro.rare.slice(0, 4), icons = await Promise.all(rare.map(r => (r.icon ? once(r.icon) : Promise.resolve(null))))
  put(c, tf('Your rarest trophies'), M, 900, { wt: 700, px: 38, max: W - M * 2 })
  rare.forEach((r, i) => {
    const y = 940 + i * 108, g = byId(r.game)
    glass(c, M, y, W - M * 2, 92, 30, 0.06)
    const cx = M + 56
    if (icons[i]) { c.save(); c.beginPath(); c.arc(cx, y + 46, 32, 0, Math.PI * 2); c.clip(); c.drawImage(icons[i]!, cx - 32, y + 14, 64, 64); c.restore(); c.strokeStyle = (TIER[r.tier] ?? TIER.bronze)[0]; c.lineWidth = 3; c.beginPath(); c.arc(cx, y + 46, 32, 0, Math.PI * 2); c.stroke() } else medal(c, r.tier, cx, y + 46, 32)
    put(c, r.name, M + 112, y + 40, { wt: 720, px: 31, max: 440 })
    put(c, g?.title ?? '', M + 112, y + 74, { wt: 500, px: 23, max: 440, col: 'rgba(244,246,251,0.7)' })
    if (r.pct !== null) put(c, tf('Only {0}% of players have it.', fmt(r.pct < 10 ? Math.round(r.pct * 10) / 10 : Math.round(r.pct), r.pct < 10 ? 1 : 0)), W - M - 28, y + 56, { wt: 650, px: 25, min: 17, max: 360, col: lighten(accent, 0.4), align: 'right' })
  })
  put(c, 'Obsydyn', W - M, 1390, { wt: 650, px: 26, max: 160, col: 'rgba(244,246,251,0.6)', align: 'right' })
  return cv.toDataURL('image/png')
}

export type PicKey = 'poster' | 'wide' | 'square' | 'shelf'
export type Pics = Partial<Record<PicKey, string>>
/** File name part of each picture ("Obsydyn Wrapped 2026 Poster"). */
export const PIC_KIND: Record<PicKey, string> = { poster: 'Poster', wide: 'Wide', square: 'Top five', shelf: 'Trophy shelf' }
export const PIC_SIZE: Record<PicKey, [number, number]> = { poster: [1080, 1920], wide: [1920, 1080], square: [1080, 1080], shelf: [1080, 1440] }
export async function renderAll(w: Wrap, accent: string): Promise<Pics> {
  const out: Pics = {}
  out.poster = await renderPoster(w, accent)
  out.wide = await renderYearCard(w, accent)
  if (w.top.length) out.square = await renderTopFive(w, accent)
  if (w.tro.n > 0) out.shelf = await renderShelf(w, accent)
  return out
}
