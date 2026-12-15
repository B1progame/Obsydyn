// The shareable card of Obsydyn Wrapped, drawn on a canvas (1080 x 1350): what is shown on the last card
// is this picture, and "Save picture" writes these same pixels as a PNG.
import { artUrl } from './art'
import { byId } from './state.svelte'
import { tr, tf, locale } from './lang.svelte'
import { hrs } from './stats.svelte'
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
/** A game's picture that the canvas may export: the real art when the server allows it, else the drawn art. */
async function art(g: Game, wide: boolean): Promise<HTMLImageElement | null> {
  const real = [wide ? g.img?.hero : '', g.img?.tile, g.img?.hero].filter(Boolean) as string[]
  for (const u of real) { const i = await load(u); if (i) return i }
  return load(artUrl(g.scene, g.palette, g.seed, wide ? 'full' : 'tile'), false)
}
function cover(c: CanvasRenderingContext2D, im: HTMLImageElement, x: number, y: number, w: number, h: number, fx = 0.5, fy = 0.5) {
  const s = Math.max(w / im.naturalWidth, h / im.naturalHeight), dw = im.naturalWidth * s, dh = im.naturalHeight * s
  c.drawImage(im, x - (dw - w) * fx, y - (dh - h) * fy, dw, dh)
}
function round(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath()
}
function fit(c: CanvasRenderingContext2D, text: string, max: number) {
  if (c.measureText(text).width <= max) return text
  let t = text
  while (t.length > 1 && c.measureText(t + '…').width > max) t = t.slice(0, -1)
  return t.trimEnd() + '…'
}
const F = (w: number, px: number) => `${w} ${px}px "Inter Variable", "Segoe UI Variable", system-ui, sans-serif`

export async function renderCard(w: Wrap, accent: string): Promise<string> {
  try { await Promise.all([document.fonts.load(F(800, 40)), document.fonts.load(F(500, 40)), document.fonts.load(F(650, 40))]) } catch { /* the system font draws instead */ }
  const cv = document.createElement('canvas'); cv.width = CARD_W; cv.height = CARD_H
  const c = cv.getContext('2d')!
  const games = w.top.map(t => byId(t.id)).filter(Boolean) as Game[]
  const lead = games[0]

  // background: the first game's art, blurred and darkened, then the accent as a soft light
  c.fillStyle = '#07080f'; c.fillRect(0, 0, CARD_W, CARD_H)
  const bg = lead ? await art(lead, true) : null
  if (bg) { c.save(); c.filter = 'blur(46px) saturate(1.25) brightness(0.55)'; cover(c, bg, -120, -120, CARD_W + 240, CARD_H + 240); c.restore() }
  const glow = c.createRadialGradient(CARD_W * 0.15, 0, 0, CARD_W * 0.15, 0, 1100)
  glow.addColorStop(0, accent + '66'); glow.addColorStop(1, accent + '00')
  c.fillStyle = glow; c.fillRect(0, 0, CARD_W, CARD_H)
  const shade = c.createLinearGradient(0, 0, 0, CARD_H)
  shade.addColorStop(0, 'rgba(6,7,12,0.35)'); shade.addColorStop(0.45, 'rgba(6,7,12,0.55)'); shade.addColorStop(1, 'rgba(6,7,12,0.9)')
  c.fillStyle = shade; c.fillRect(0, 0, CARD_W, CARD_H)

  c.textBaseline = 'alphabetic'
  const M = 84
  // header
  c.fillStyle = 'rgba(244,246,251,0.78)'; c.font = F(650, 30)
  c.fillText(tr('Obsydyn Wrapped'), M, 112)
  c.textAlign = 'right'; c.fillText(String(w.year), CARD_W - M, 112); c.textAlign = 'left'
  c.fillStyle = '#f4f6fb'; c.font = F(800, 60)
  c.fillText(fit(c, w.name || tr('Your year'), CARD_W - M * 2), M, 196)

  // the big number
  const big = w.dated ? w.secs : w.allTime
  const hours = big >= 7200
  const val = hours ? String(Math.round(big / 3600)) : String(Math.max(1, Math.round(big / 60)))
  const unit = hours ? tr('hours') : tr('minutes')
  c.font = F(650, 56); const uw = c.measureText(unit).width
  let bigPx = 250
  c.font = F(800, bigPx)
  while (bigPx > 120 && c.measureText(val).width + 14 + uw > CARD_W - M * 2 + 8) { bigPx -= 10; c.font = F(800, bigPx) }
  c.fillStyle = '#ffffff'
  c.save(); c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 40; c.shadowOffsetY = 10
  c.fillText(val, M - 8, 470)
  c.restore()
  const vw = c.measureText(val).width
  c.font = F(650, 56); c.fillStyle = accent
  c.fillText(unit, M + vw + 14, 470)
  c.fillStyle = 'rgba(244,246,251,0.8)'; c.font = F(500, 32)
  c.fillText(fit(c, w.dated ? tr('played this year') : tr('played in total, as your launchers counted'), CARD_W - M * 2), M, 520)

  // the numbers underneath are decided first, so the game list knows how much room it has
  const stats: [string, string][] = []
  if (w.dated) {
    if (w.bestMonth >= 0 && w.monthsWithPlay >= 2) stats.push([new Date(w.year, w.bestMonth, 1).toLocaleDateString(locale(), { month: 'long' }), tr('Top month')])
    if (w.streak.best >= 2) stats.push([tf('{0} days', w.streak.best), tr('Longest streak')])
    if (w.sessions) stats.push([String(w.sessions), tr('Sessions')])
  }
  if (w.tro.n) stats.push([String(w.tro.n), tr('Trophies')])
  const cols = stats.slice(0, 4)
  const sy = CARD_H - 200                       // baseline of the stat values
  const statsTop = cols.length ? sy - 46 : CARD_H - 150
  const GAP_ABOVE_STATS = 28

  // top games: the list gets the room between the big number and the stats and shrinks to fit it, never over it
  const rows = w.top.slice(0, 5).filter(r => byId(r.id))
  const maxS = Math.max(1, ...rows.map(r => r.secs))
  const y0 = 574, room = statsTop - GAP_ABOVE_STATS - y0
  const need = rows.reduce((n, _, i) => n + (i === 0 ? 100 + 22 : 76 + 16), 0) - (rows.length ? 16 : 0)
  const k = need > room && need > 0 ? Math.max(0.6, room / need) : 1
  let y = y0
  const imgs = await Promise.all(rows.map(r => { const g = byId(r.id); return g ? art(g, false) : Promise.resolve(null) }))
  rows.forEach((r, i) => {
    const g = byId(r.id); if (!g) return
    const big1 = i === 0, sz = Math.round((big1 ? 100 : 76) * k), x = M
    c.save(); round(c, x, y, sz, sz, 20 * k); c.clip()
    const im = imgs[i]; if (im) cover(c, im, x, y, sz, sz, 0.5, 0.2); else { c.fillStyle = g.palette[1]; c.fillRect(x, y, sz, sz) }
    c.restore()
    c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = 2; round(c, x, y, sz, sz, 20 * k); c.stroke()
    const tx = x + sz + 28
    const bw = 220, bx = CARD_W - M - bw, by = y + sz / 2 - 4
    c.fillStyle = '#f4f6fb'; c.font = F(big1 ? 800 : 650, Math.round((big1 ? 40 : 30) * k))
    c.fillText(fit(c, g.title, bx - tx - 28), tx, y + Math.round((big1 ? 44 : 33) * k))
    c.fillStyle = 'rgba(244,246,251,0.78)'; c.font = F(500, Math.round((big1 ? 28 : 25) * k))
    c.fillText(fit(c, hrs(r.secs), bx - tx - 28), tx, y + Math.round((big1 ? 82 : 64) * k))
    // bar: thin, rounded, the accent for the first and a quiet white for the rest
    c.fillStyle = 'rgba(255,255,255,0.12)'; round(c, bx, by, bw, 8, 4); c.fill()
    c.fillStyle = i === 0 ? accent : 'rgba(255,255,255,0.55)'; round(c, bx, by, Math.max(8, bw * (r.secs / maxS)), 8, 4); c.fill()
    y += sz + Math.round((big1 ? 22 : 16) * k)
  })

  const cw = (CARD_W - M * 2) / Math.max(1, cols.length)
  cols.forEach(([v, l], i) => {
    const x = M + i * cw
    c.fillStyle = '#f4f6fb'; c.font = F(800, 46); c.fillText(fit(c, v, cw - 20), x, sy)
    c.fillStyle = 'rgba(244,246,251,0.78)'; c.font = F(500, 26); c.fillText(fit(c, l, cw - 20), x, sy + 40)
  })

  // style chip and mark
  if (w.style) {
    c.font = F(650, 30)
    c.font = F(650, 28); const markW = c.measureText('Obsydyn').width; c.font = F(650, 30)
    const t = fit(c, w.style.title, CARD_W - M * 2 - markW - 56 - 40), tw = c.measureText(t).width + 56
    c.fillStyle = accent + '33'; round(c, M, CARD_H - 128, tw, 64, 32); c.fill()
    c.strokeStyle = accent + 'aa'; c.lineWidth = 2; round(c, M, CARD_H - 128, tw, 64, 32); c.stroke()
    c.fillStyle = '#f4f6fb'; c.fillText(t, M + 28, CARD_H - 86)
  }
  c.textAlign = 'right'; c.fillStyle = 'rgba(244,246,251,0.72)'; c.font = F(650, 28)
  c.fillText('Obsydyn', CARD_W - M, CARD_H - 86); c.textAlign = 'left'
  return cv.toDataURL('image/png')
}
