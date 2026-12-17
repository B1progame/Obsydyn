// The shareable card of Obsydyn Wrapped, drawn on a canvas (1080 x 1350): what is shown on the last card
// is this picture, and "Save picture" writes these same pixels as a PNG. It looks like the story on screen:
// the first game's art full-bleed under a dark gradient, a colour wash from the art, one huge number, and
// glass rows for the top games. Every text is measured: it shrinks a little, then ends in an ellipsis, so
// nothing runs into the next line or off the card, with 0 to 5 games, long names and German words.
import { artUrl } from './art'
import { api } from './api'
import { byId } from './state.svelte'
import { tr, tf, locale } from './lang.svelte'
import { hrs } from './wrapfmt'
import type { Wrap } from './wrapdata.svelte'
import type { Game } from './types'

export const CARD_W = 1080, CARD_H = 1350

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

export async function renderCard(w: Wrap, accent: string): Promise<string> {
  try { await Promise.all([document.fonts.load(F(800, 40)), document.fonts.load(F(500, 40)), document.fonts.load(F(650, 40))]) } catch { /* the system font draws instead */ }
  const cv = document.createElement('canvas'); cv.width = CARD_W; cv.height = CARD_H
  const c = cv.getContext('2d')!
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high'
  const games = w.top.map(t => byId(t.id)).filter(Boolean) as Game[]
  const lead = games[0]
  const W = CARD_W, H = CARD_H, M = 84

  // ---- the art: a blurred wash of its colour, the picture full-bleed, then the dark gradient the text sits on ----
  c.fillStyle = '#07080f'; c.fillRect(0, 0, W, H)
  const bg = lead ? await art(lead, false) : null
  if (bg) {
    c.save(); c.filter = 'blur(60px) saturate(1.5) brightness(0.6)'; cover(c, bg, -160, -160, W + 320, H + 320); c.restore()
    c.save(); c.filter = 'saturate(1.08) contrast(1.04)'; cover(c, bg, 0, 0, W, H, 0.5, 1); c.restore()
  }
  const glow = c.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, 1000)
  glow.addColorStop(0, alpha(accent, '55')); glow.addColorStop(1, alpha(accent, '00'))
  c.fillStyle = glow; c.fillRect(0, 0, W, H)
  const shade = c.createLinearGradient(0, 0, 0, H)
  shade.addColorStop(0, 'rgba(6,7,12,0.7)'); shade.addColorStop(0.18, 'rgba(6,7,12,0.3)'); shade.addColorStop(0.42, 'rgba(6,7,12,0.58)')
  shade.addColorStop(0.62, 'rgba(6,7,12,0.9)'); shade.addColorStop(1, 'rgba(6,7,12,0.97)')
  c.fillStyle = shade; c.fillRect(0, 0, W, H)
  const side = c.createLinearGradient(0, 0, W, 0)
  side.addColorStop(0, 'rgba(6,7,12,0.45)'); side.addColorStop(0.7, 'rgba(6,7,12,0)')
  c.fillStyle = side; c.fillRect(0, 0, W, H)

  c.textBaseline = 'alphabetic'; c.textAlign = 'left'

  // ---- the fixed bottom: footer, then the numbers above it; the game list gets what is left ----
  const stats: [string, string][] = []
  if (w.dated) {
    if (w.bestMonth >= 0 && w.monthsWithPlay >= 2) stats.push([new Date(w.year, w.bestMonth, 1).toLocaleDateString(locale(), { month: 'long' }), tr('Top month')])
    if (w.streak.best >= 2) stats.push([tf('{0} days', w.streak.best), tr('Longest streak')])
    if (w.sessions) stats.push([String(w.sessions), tr('Sessions')])
  }
  if (w.tro.n) stats.push([String(w.tro.n), tr('Trophies')])
  const cols = stats.slice(0, 4)
  const footTop = H - 84 - 64                     // the style chip and the mark sit between footTop and H - 84
  const labelY = footTop - 44, valueY = labelY - 42
  const statsTop = cols.length ? valueY - 46 : footTop
  const rule = statsTop - 22                        // hairline above the numbers
  
  const shift = 0

  // ---- header ----
  c.fillStyle = accent; c.beginPath(); c.arc(M + 8, 100, 8, 0, Math.PI * 2); c.fill()
  c.fillStyle = 'rgba(244,246,251,0.9)'; c.font = F(650, 30)
  const yearTxt = String(w.year), yw = c.measureText(yearTxt).width
  c.fillText(fit(c, tr('Obsydyn Wrapped'), W - M * 2 - yw - 70), M + 30, 111)
  c.textAlign = 'right'; c.fillText(yearTxt, W - M, 111); c.textAlign = 'left'
  c.fillStyle = '#f4f6fb'
  c.fillText(fitFont(c, w.name || tr('Your year'), 800, 64, 36, W - M * 2), M, 200)

  // ---- the big number ----
  const big = w.dated ? w.secs : w.allTime
  const hours = big >= 7200
  const val = hours ? String(Math.round(big / 3600)) : String(Math.max(1, Math.round(big / 60)))
  const unitTxt = hours ? tr('hours') : tr('minutes')
  c.font = F(650, 56); const uw = c.measureText(unitTxt).width
  let bigPx = w.top.length ? 268 : 330
  c.font = F(800, bigPx)
  while (bigPx > 120 && c.measureText(val).width + 22 + uw > W - M * 2) { bigPx -= 8; c.font = F(800, bigPx) }
  const by = 478 + shift
  const vw = c.measureText(val).width
  const numGlow = c.createRadialGradient(M + vw / 2, by - bigPx * 0.35, 0, M + vw / 2, by - bigPx * 0.35, bigPx * 1.2)
  numGlow.addColorStop(0, alpha(accent, '3a')); numGlow.addColorStop(1, alpha(accent, '00'))
  c.fillStyle = numGlow; c.fillRect(0, 0, W, H)
  const ng = c.createLinearGradient(0, by - bigPx * 0.72, 0, by)
  ng.addColorStop(0, '#ffffff'); ng.addColorStop(1, lighten(accent, 0.55))
  c.save(); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 44; c.shadowOffsetY = 10
  c.fillStyle = ng; c.fillText(val, M - 8, by)
  c.restore()
  c.font = F(650, 56); c.fillStyle = accent
  c.fillText(unitTxt, M + vw + 14, by)
  c.fillStyle = 'rgba(244,246,251,0.86)'
  const sub = w.basis === 'dated' ? tr('played this year') : w.basis === 'all' ? tr('played in total, as your launchers counted')
    : w.since ? tf('played since {0}, as your launchers counted', new Date(w.since * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'long' })) : tr('played this year, as your launchers counted')
  c.fillText(fitFont(c, sub, 500, 32, 22, W - M * 2), M, by + 54)

  // ---- the podium: the winner in the middle and in front, the next two beside it, a little lower and smaller ----
  const rows = w.top.slice(0, 3).filter(r => byId(r.id))
  const imgs = await Promise.all(rows.map(r => art(byId(r.id)!, false)))
  const slots = rows.length === 1 ? [{ cx: W / 2, w: 190 }] : rows.length === 2 ? [{ cx: W / 2 - 80, w: 190 }, { cx: W / 2 + 190, w: 145 }] : [{ cx: W / 2, w: 190 }, { cx: W / 2 - 235, w: 145 }, { cx: W / 2 + 235, w: 145 }]
  rows.forEach((r, i) => {
    const g = byId(r.id)!, sl = slots[i], ch = Math.round(sl.w * 1.5), x = Math.round(sl.cx - sl.w / 2), y = i === 0 ? 552 : 552 + Math.round((190 - sl.w) * 1.5) + 8
    c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 40; c.shadowOffsetY = 18
    c.fillStyle = '#0a0c14'; round(c, x, y, sl.w, ch, 22); c.fill(); c.restore()
    c.save(); round(c, x, y, sl.w, ch, 22); c.clip()
    const im = imgs[i]; if (im) cover(c, im, x, y, sl.w, ch, 0.5, 0.2); else { c.fillStyle = g.palette[1]; c.fillRect(x, y, sl.w, ch) }
    c.restore()
    c.strokeStyle = i === 0 ? accent : 'rgba(255,255,255,0.3)'; c.lineWidth = i === 0 ? 3 : 1.5; round(c, x, y, sl.w, ch, 22); c.stroke()
    c.textAlign = 'center'
    c.fillStyle = '#f4f6fb'; c.fillText(fitFont(c, g.title, 700, i === 0 ? 28 : 24, 18, sl.w + 70), sl.cx, y + ch + 36)
    c.fillStyle = accent; c.fillText(fitFont(c, hrs(r.secs), 650, i === 0 ? 26 : 22, 16, sl.w + 70), sl.cx, y + ch + (i === 0 ? 68 : 62))
    c.textAlign = 'left'
  })

  // ---- the year as lights: one for every day, lit by how long you played ----
  if (w.dated && w.grid.length) {
    const off = (new Date(w.year, 0, 1).getDay() + 6) % 7, cols = Math.floor((w.grid.length - 1 + off) / 7) + 1
    const P = Math.floor((W - M * 2) / cols), cell = Math.max(6, P - 3), ly = 938
    const used = w.grid.filter(v => v >= 60).sort((p, q) => p - q), q = (p: number) => used[Math.min(used.length - 1, Math.floor(used.length * p))] ?? 0
    const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)], A = [0.08, 0.32, 0.54, 0.78, 1]
    w.grid.forEach((v, i) => {
      const lv = v < 60 ? 0 : v <= q1 ? 1 : v <= q2 ? 2 : v <= q3 ? 3 : 4
      c.fillStyle = lv ? accent : '#ffffff'; c.globalAlpha = A[lv]
      round(c, M + Math.floor((i + off) / 7) * P, ly + ((i + off) % 7) * P, cell, cell, Math.round(cell * 0.3)); c.fill()
    })
    c.globalAlpha = 1
  }

  // ---- the numbers underneath ----
  if (cols.length) {
    const cw = (W - M * 2) / cols.length
    cols.forEach(([v, l], i) => {
      const x = M + i * cw, mw = cw - 22
      c.fillStyle = '#f4f6fb'; c.fillText(fitFont(c, v, 800, 46, 28, mw), x, valueY)
      c.fillStyle = 'rgba(244,246,251,0.8)'; c.fillText(fitFont(c, l, 500, 26, 20, mw), x, labelY)
    })
  }

  // ---- style chip and mark ----
  c.font = F(650, 28); const markW = c.measureText('Obsydyn').width
  if (w.style) {
    const maxChip = W - M * 2 - markW - 48
    c.font = F(650, 30)
    const t = fitFont(c, w.style.title, 650, 30, 22, maxChip - 60), tw = c.measureText(t).width + 60
    c.fillStyle = alpha(accent, '33'); round(c, M, footTop, tw, 64, 32); c.fill()
    c.strokeStyle = alpha(accent, 'aa'); c.lineWidth = 2; round(c, M + 1, footTop + 1, tw - 2, 62, 31); c.stroke()
    c.fillStyle = '#f4f6fb'; c.fillText(t, M + 30, footTop + 42)
  }
  c.textAlign = 'right'; c.fillStyle = 'rgba(244,246,251,0.8)'; c.font = F(650, 28)
  c.fillText('Obsydyn', W - M, footTop + 42); c.textAlign = 'left'
  c.fillStyle = accent; c.beginPath(); c.arc(W - M - markW - 22, footTop + 32, 7, 0, Math.PI * 2); c.fill()
  return cv.toDataURL('image/png')
}
