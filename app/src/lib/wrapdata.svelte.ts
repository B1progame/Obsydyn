// Obsydyn Wrapped: a year in review, worked out from what Obsydyn really has.
// Dated numbers come from the play log (stats.svelte.ts: every play Obsydyn saw, with start and end) and from
// trophy dates. A launcher's own hour total has no dates, so it is only used (and says so) when the log has nothing
// for the year. Nothing here is guessed: a card with no data behind it is left out.
import { app, byId, openOv, profile } from './state.svelte'
import { tro, loadTrophies, loadSessions, full, tierOf, rarityOf, lastEarned, type Tier } from './trophies.svelte'
import { stats, loadLog, eachHour, hrs, type Ses } from './stats.svelte'
import { seenAt } from './libmeta.svelte'
import { tr, tf } from './lang.svelte'
import { native } from './api'
import type { Game } from './types'

export type Part = 'morning' | 'afternoon' | 'evening' | 'night'
export const PARTS: { key: Part; label: string; hours: string; from: number; to: number }[] = [
  { key: 'morning', label: 'Morning', hours: '5 am to noon', from: 5, to: 12 },
  { key: 'afternoon', label: 'Afternoon', hours: 'noon to 5 pm', from: 12, to: 17 },
  { key: 'evening', label: 'Evening', hours: '5 pm to 10 pm', from: 17, to: 22 },
  { key: 'night', label: 'Night', hours: '10 pm to 5 am', from: 22, to: 29 },
]
export type CardId = 'intro' | 'hours' | 'top' | 'month' | 'rhythm' | 'longest' | 'library' | 'trophies' | 'streak' | 'style' | 'final'

export type WTop = { id: string; secs: number; sessions: number }
export type WTrophy = { game: string; name: string; icon: string; tier: Tier; pct: number | null; at: number }
export type Wrap = {
  year: number
  name: string
  /** Obsydyn saved dated plays in this year */
  dated: boolean
  secs: number
  sessions: number
  days: number
  /** launcher totals (no dates): only shown when `dated` is false */
  allTime: number
  top: WTop[]
  /** the top list is all-time launcher hours, not this year's */
  topAllTime: boolean
  months: number[]
  bestMonth: number
  monthsWithPlay: number
  longest: { game: string; secs: number; at: number } | null
  parts: { key: Part; secs: number }[]
  bestPart: number
  weekdays: number[]
  bestDay: number
  weekendShare: number
  newGames: string[]
  finished: string[]
  tro: { n: number; tiers: Record<Tier, number>; rarest: WTrophy | null }
  streak: { best: number; from: number; to: number }
  /** play seconds for each day of the year, January 1 first */
  grid: number[]
  gridStart: number
  style: { id: string; title: string; icon: string; why: string } | null
  sessionCount: number
  cards: CardId[]
}

export const wrapped = $state({ year: 0 })

/** Days from January 1 of `base` to the local date y-m-d. */
const ymd = (base: number, y: number, m: number, d: number) => Math.round((Date.UTC(y, m, d) - Date.UTC(base, 0, 1)) / 86400000)

/** Every year with something to show: a dated play or a dated trophy. */
export function wrappedYears(): number[] {
  const ys = new Set<number>()
  for (const s of stats.log) { if (s.secs >= 60) ys.add(new Date(s.start * 1000).getFullYear()) }
  for (const g of tro.list ?? []) for (const t of g.list) if (t.earned) ys.add(new Date(t.earned * 1000).getFullYear())
  return [...ys].filter(y => y > 2000 && y <= new Date().getFullYear()).sort((a, b) => b - a)
}

/** The year Home offers: from 1 December to the end of January; a development flag opens it any time. */
export function wrappedSeason(now = new Date()): number | null {
  if (devFlag()) return now.getFullYear()
  const m = now.getMonth()
  return m === 11 ? now.getFullYear() : m === 0 ? now.getFullYear() - 1 : null
}
export function devFlag() {
  if (native) return false
  try { return !!import.meta.env.DEV && localStorage.getItem('obsydyn.dev.wrapped') === '1' } catch { return false }
}

export async function loadWrappedData() {
  await Promise.all([loadLog(), loadTrophies(), loadSessions()].map(p => Promise.resolve(p).catch(() => {})))
}

export function openWrapped(year: number) {
  wrapped.year = year
  openOv('wrapped')
}

const num = (n: number) => Math.round(n)

/** All the numbers for one year of the active profile, or null when there is nothing at all to say. */
export function buildWrapped(year: number): Wrap | null {
  const t0 = new Date(year, 0, 1).getTime() / 1000, t1 = new Date(year + 1, 0, 1).getTime() / 1000
  const nDays = ymd(year, year + 1, 0, 1)
  const months = Array(12).fill(0) as number[]
  const parts = PARTS.map(p => ({ key: p.key, secs: 0 }))
  const weekdays = Array(7).fill(0) as number[]
  const grid = Array(nDays).fill(0) as number[]
  const per = new Map<string, { secs: number; sessions: number }>()
  let secs = 0, sessions = 0
  let longest: Wrap['longest'] = null
  for (const s of stats.log as Ses[]) {
    if (s.end <= t0 || s.start >= t1 || s.secs < 1) continue
    let mine = 0
    eachHour(s, (h, sec) => {
      if (h < t0 || h >= t1) return
      const d = new Date(h * 1000)
      mine += sec
      months[d.getMonth()] += sec
      weekdays[(d.getDay() + 6) % 7] += sec
      let hr = d.getHours(); if (hr < 5) hr += 24
      const pi = PARTS.findIndex(p => hr >= p.from && hr < p.to); if (pi >= 0) parts[pi].secs += sec
      const di = ymd(year, d.getFullYear(), d.getMonth(), d.getDate()); if (di >= 0 && di < nDays) grid[di] += sec
    })
    if (mine <= 0) continue
    secs += mine
    const rec = per.get(s.g) ?? { secs: 0, sessions: 0 }
    rec.secs += mine
    if (s.start >= t0) { sessions++; rec.sessions++ }
    per.set(s.g, rec)
    if (s.start >= t0 && (!longest || s.secs > longest.secs)) longest = { game: s.g, secs: s.secs, at: s.start }
  }
  const dated = secs >= 60
  const days = grid.filter(v => v >= 60).length

  // launcher totals: no dates, so they only stand in when the log has nothing for this year
  const launcher = Object.entries(app.secs).filter(([id, v]) => v > 0 && byId(id)).sort((a, b) => b[1] - a[1])
  const allTime = launcher.reduce((n, [, v]) => n + v, 0)
  const top: WTop[] = dated
    ? [...per.entries()].filter(([id]) => byId(id)).sort((a, b) => b[1].secs - a[1].secs).slice(0, 5).map(([id, v]) => ({ id, secs: v.secs, sessions: v.sessions }))
    : launcher.slice(0, 5).map(([id, v]) => ({ id, secs: v, sessions: 0 }))

  // the trophies earned in this year
  const tiers: Record<Tier, number> = { platinum: 0, gold: 0, silver: 0, bronze: 0 }
  let trN = 0, rarest: WTrophy | null = null
  const finished: string[] = []
  for (const g of tro.list ?? []) {
    if (full(g)) { const le = lastEarned(g); if (le >= t0 && le < t1) { finished.push(g.game); tiers.platinum++ } }
    for (const t of g.list) {
      if (!t.earned || t.earned < t0 || t.earned >= t1) continue
      trN++
      const tier = tierOf(g.game, t)
      tiers[tier]++
      const pct = rarityOf(g.game, t)
      if (pct !== null && (!rarest || pct < (rarest.pct ?? 101))) rarest = { game: g.game, name: t.name, icon: t.icon, tier, pct, at: t.earned }
    }
  }
  const newGames = app.games.filter(g => { const a = seenAt(g.id); return a >= t0 && a < t1 }).map(g => g.id)

  // the longest run of days with play
  let best = 0, bFrom = 0, bTo = -1, run = 0
  for (let i = 0; i < nDays; i++) {
    if (grid[i] >= 60) { run++; if (run > best) { best = run; bTo = i; bFrom = i - run + 1 } } else run = 0
  }
  const at = (i: number) => new Date(year, 0, 1 + i).getTime() / 1000

  const monthsWithPlay = months.filter(v => v >= 60).length
  const bestMonth = months.some(v => v >= 60) ? months.indexOf(Math.max(...months)) : -1
  const bestPart = parts.some(p => p.secs >= 60) ? parts.indexOf(parts.reduce((b, p) => (p.secs > b.secs ? p : b))) : -1
  const bestDay = weekdays.some(v => v >= 60) ? weekdays.indexOf(Math.max(...weekdays)) : -1
  const weekendShare = secs ? (weekdays[5] + weekdays[6]) / secs : 0

  const w: Wrap = {
    year, name: profile()?.name ?? '', dated, secs, sessions, days, allTime, top, topAllTime: !dated, months, bestMonth, monthsWithPlay,
    longest, parts, bestPart, weekdays, bestDay, weekendShare, newGames, finished,
    tro: { n: trN, tiers, rarest },
    streak: best >= 1 ? { best, from: at(bFrom), to: at(bTo) } : { best: 0, from: 0, to: 0 },
    grid, gridStart: t0, style: null, sessionCount: stats.log.length, cards: [],
  }
  w.style = personality(w)
  w.cards = cardsOf(w)
  // nothing but the introduction: nothing to review
  return w.cards.length > 2 ? w : null
}

/** Which cards have real data behind them. */
function cardsOf(w: Wrap): CardId[] {
  const c: CardId[] = ['intro']
  if (w.dated || w.allTime > 0) c.push('hours')
  if (w.top.length) c.push('top')
  if (w.dated && w.monthsWithPlay >= 2) c.push('month')
  if (w.dated && w.sessions >= 5 && w.bestPart >= 0) c.push('rhythm')
  if (w.dated && w.longest && w.longest.secs >= 600) c.push('longest')
  if (w.newGames.length || w.finished.length) c.push('library')
  if (w.tro.n > 0) c.push('trophies')
  if (w.dated && w.days >= 5) c.push('streak')
  if (w.style) c.push('style')
  c.push('final')
  return c
}

/** A play style from simple rules on the person's own numbers; the first rule that fits wins, and it says why. */
function personality(w: Wrap): Wrap['style'] {
  if (!w.dated || w.sessions < 8 || w.secs < 3 * 3600) return null
  const share = (i: number) => (w.secs ? w.parts[i].secs / w.secs : 0)
  const pct = (x: number) => num(x * 100)
  const avg = w.secs / Math.max(1, w.sessions)
  const topShare = w.top[0] && w.secs ? w.top[0].secs / w.secs : 0
  const played = new Set<string>()
  for (const s of stats.log) if (s.end > w.gridStart && s.start < w.gridStart + 366 * 86400 && new Date(s.start * 1000).getFullYear() === w.year) played.add(s.g)
  if (w.finished.length >= 2) return { id: 'completionist', title: tr('Completionist'), icon: 'trophy', why: tf('You finished {0} games this year.', w.finished.length) }
  if (share(3) >= 0.35) return { id: 'owl', title: tr('Night Owl'), icon: 'moon', why: tf('{0}% of your hours came between 10 pm and 5 am.', pct(share(3))) }
  if (share(0) >= 0.4) return { id: 'bird', title: tr('Early Bird'), icon: 'sun', why: tf('{0}% of your hours came between 5 am and noon.', pct(share(0))) }
  if (avg >= 2 * 3600) return { id: 'marathon', title: tr('Marathoner'), icon: 'clock', why: tf('Your average session lasted {0}.', hrs(avg)) }
  if (w.streak.best >= 14) return { id: 'streaker', title: tr('Streaker'), icon: 'bolt', why: tf('You played {0} days in a row.', w.streak.best) }
  if (topShare >= 0.5 && w.top[0].secs >= 20 * 3600) return { id: 'loyal', title: tr('Loyalist'), icon: 'heart', why: tf('{0}% of your year went into one game.', pct(topShare)) }
  if (w.weekendShare >= 0.55) return { id: 'weekend', title: tr('Weekend Warrior'), icon: 'calendar', why: tf('{0}% of your hours were on a Saturday or Sunday.', pct(w.weekendShare)) }
  if (played.size >= 10 || (played.size >= 6 && topShare < 0.3)) return { id: 'explorer', title: tr('Explorer'), icon: 'globe', why: tf('You played {0} different games.', played.size) }
  return { id: 'steady', title: tr('Steady Player'), icon: 'chart', why: tf('You played on {0} days of the year.', w.days) }
}

// ---- the accent colour of a game's art ----
const found = $state<Record<string, string>>({})
const asked = new Set<string>()
/** The game's art colour once it has been read; until then (or when the picture cannot be read) the colour of its drawn art. */
export function accentOf(g: Game | undefined): string {
  if (!g) return '#8aa4ff'
  if (!asked.has(g.id)) { asked.add(g.id); read(g) }
  return found[g.id] ?? g.palette[2]
}
function read(g: Game) {
  const src = g.img?.hero ?? g.img?.tile
  if (!src) return
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onload = () => {
    try {
      const n = 24, cv = document.createElement('canvas'); cv.width = cv.height = n
      const cx = cv.getContext('2d', { willReadFrequently: true })!
      cx.drawImage(img, 0, 0, n, n)
      const d = cx.getImageData(0, 0, n, n).data
      // the hue that carries the most colour (saturation times brightness), averaged over its pixels
      const bins = Array.from({ length: 12 }, () => ({ w: 0, r: 0, g: 0, b: 0 }))
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b)
        const sat = mx ? (mx - mn) / mx : 0, val = mx / 255
        if (sat < 0.25 || val < 0.25) continue
        let h = mx === r ? ((gg - b) / (mx - mn)) % 6 : mx === gg ? (b - r) / (mx - mn) + 2 : (r - gg) / (mx - mn) + 4
        h = (h * 60 + 360) % 360
        const k = bins[Math.floor(h / 30)], wt = sat * val
        k.w += wt; k.r += r * wt; k.g += gg * wt; k.b += b * wt
      }
      const best = bins.reduce((a, b) => (b.w > a.w ? b : a))
      if (best.w < 0.5) return
      found[g.id] = lift([best.r / best.w, best.g / best.w, best.b / best.w])
    } catch { /* a picture the browser will not let us read: the drawn art's colour stays */ }
  }
  img.src = src
}
/** Brightens a colour to a level that reads on dark glass without turning pastel. */
function lift([r, g, b]: number[]): string {
  const mx = Math.max(r, g, b) / 255, mn = Math.min(r, g, b) / 255, l = (mx + mn) / 2
  const k = l < 0.62 ? 0.62 / Math.max(0.05, l) : 1
  const f = (v: number) => Math.min(255, Math.round(v * Math.min(k, 2.4)))
  return `#${[f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('')}`
}

/** Whole hours and minutes of a length in seconds. */
export function hm(secs: number) {
  const m = Math.round(secs / 60)
  return { h: Math.floor(m / 60), m: m % 60 }
}
