// Obsydyn Wrapped: a year in review, worked out from what Obsydyn really has.
// Dated numbers come from the play log (stats.svelte.ts: every play Obsydyn saw, from every launcher, with start and end)
// and from trophy dates. A launcher's own hour total has no dates, so it is only used (and says so) when the log has
// nothing for the year. Nothing here is guessed: a card with no data behind it is left out. The sums themselves are in
// wrapcalc.ts (pure, tested); this file hands them what the app knows and adds the words.
import { app, byId, favs, openOv, pid, profile, pv, setP } from './state.svelte'
import { baseKey, baseReady, makeBase, needsBase, parseBase, yearlyTotals } from './wrapbase'
import { tro, loadTrophies, loadSessions, tierOf, rarityOf } from './trophies.svelte'
import { stats, loadLog } from './stats.svelte'
import { seenAt, metaOf } from './libmeta.svelte'
import { tr, tf as tf0, raw } from './lang.svelte'
/** exact lookup, marked as translated so the page's second tr() round cannot pattern-match it half-translated */
const tf = (key: string, ...parts: unknown[]): string => raw(tf0(key, ...parts))
import { hrs, fmt, count } from './wrapfmt'
import { native, api } from './api'
import { calcWrapped, cardsOf, readiness, PARTS, NEED_SECS, type CalcIn, type Wrap, type Readiness } from './wrapcalc'
import type { Game } from './types'

export { PARTS, NEED_SECS }
export type { Part, CardId, WTop, WTrophy, WLauncher, WGenre, Wrap, Human } from './wrapcalc'
export { otherMonths } from './wrapcalc'

export const wrapped = $state({ year: 0 })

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
  try { return !!(import.meta.env.DEV || import.meta.env.MODE === 'qa') && localStorage.getItem('obsydyn.dev.wrapped') === '1' } catch { return false }
}

/** Totals whose growth says something about a year. A launcher read only since the import came would look
 * like a year's worth of play at once, so for those only Obsydyn's own count goes in. */
function datable() {
  const known = ['Steam', 'Modrinth App', 'Prism Launcher', 'Heroic', 'Lutris', 'GOG Galaxy']
  return Object.fromEntries(Object.entries(app.secs).map(([id, s]) => [id, !app.from[id] || known.includes(app.from[id]) ? s : app.own[id] ?? 0]))
}

/**
 * Saves the launchers' totals for the current year when there are none yet (called after the play times load, and
 * again every hour while Obsydyn runs, so a year that begins while it is open gets its baseline too). Older years' totals
 * are never deleted: last year's Wrapped needs this year's first ones as its end.
 */
export async function ensureWrapBaseline() {
  try {
    if (!profile() || !app.games.length) return
    // totals without the launchers' hours would make the whole lifetime count as this year's play: wait for the next try
    if (!baseReady(app.secsMergedFor, pid())) return
    const now = Date.now() / 1000
    const y = new Date(now * 1000).getFullYear()
    if (!needsBase(pv(baseKey(y)), now)) return
    await setP(baseKey(y), JSON.stringify(makeBase(datable(), now)))
  } catch { /* tried again at the next start or hour */ }
}
let baseTimer = 0
/** Starts the hourly check once. */
export function watchWrapBaseline() {
  void ensureWrapBaseline()
  if (!baseTimer) baseTimer = window.setInterval(() => void ensureWrapBaseline(), 3600_000)
}

export async function loadWrappedData() {
  await Promise.all([loadLog(), loadTrophies(), loadSessions()].map(p => Promise.resolve(p).catch(() => {})))
}

export function openWrapped(year: number) {
  wrapped.year = year
  openOv('wrapped')
  // the website's copy is brought up to date when Wrapped is opened here
  void import('./wrapshare.svelte').then(m => m.publishWrapped(true)).catch(() => {})
}

/** What the app knows, in the plain shape the sums take. */
export function gather(year: number): CalcIn {
  const now = Date.now() / 1000
  const seen: Record<string, number> = {}
  for (const g of app.games) { const a = seenAt(g.id); if (a) seen[g.id] = a }
  return {
    year, now,
    log: stats.log,
    games: app.games.map(g => ({ id: g.id, source: g.source, title: g.title })),
    // the person's own say: setting `wrapgame:<id>` to yes or no overrides the rule on what is a game
    gameFlag: id => { const v = pv('wrapgame:' + id, ''); return v === 'yes' || v === 'no' ? v : '' },
    secs: app.secs,
    // the running year's figures come with the play times; an older year has only what was dated then
    yearPlay: year === new Date().getFullYear() ? app.year : undefined,
    yearSince: year === new Date().getFullYear() ? app.yearSince : 0,
    yearTotals: () => yearlyTotals(year, now, datable(), y => parseBase(pv(baseKey(y)), y)),
    trophies: (tro.list ?? []).map(g => ({ game: g.game, list: g.list.map(t => ({ earned: t.earned, name: t.name, icon: t.icon, tier: tierOf(g.game, t), pct: rarityOf(g.game, t) })) })),
    seen,
    genreOf: id => metaOf(id).genre,
    yearOf: id => parseInt(metaOf(id).year, 10) || 0,
    lastPlayedOf: id => { const g = byId(id); if (!g || !/^\d{4}-\d\d-\d\d/.test(g.lastPlayed)) return 0; const t = new Date(g.lastPlayed).getTime(); return Number.isFinite(t) ? t / 1000 : 0 },
    favs: favs(),
    name: profile()?.name ?? '',
  }
}

function calc(year: number): Wrap | null {
  let inp = gather(year)
  // the browser preview's test sets (the build used for screenshots) can swap what the sums are given
  if (qa.patch) inp = qa.patch(inp)
  return calcWrapped(inp)
}

/** Whether this year's review can be told now, and if not, why: what the info page says. year 0 is all the time so far. */
export type WrapInfo = Readiness & { year: number; lifetime: number; years: number[]; opens: Date | null }
export function wrapInfo(year: number): WrapInfo {
  const now = new Date()
  const w = calc(year)
  const anyData = !!w && (w.secs > 0 || w.allTime > 0 || w.tro.n > 0)
  const r = readiness(w, year, now, anyData, devFlag())
  const all = year === 0 ? w : calc(0)
  const ys = wrappedYears().filter(y => y !== year && buildWrapped(y))
  return { ...r, year, lifetime: all?.allTime ?? 0, years: ys, opens: null }
}

/** All the numbers for one year of the active profile (year 0: all the time so far), or null when it cannot be told yet. */
export function buildWrapped(year: number): Wrap | null {
  const w = calc(year)
  if (!w) return null
  if (readiness(w, year, new Date(), true, devFlag()).state !== 'ready') return null
  w.style = personality(w)
  w.cards = cardsOf(w)
  // nothing but the introduction and the end: nothing to review
  return w.cards.length > 2 ? w : null
}

/** A play style from simple rules on the person's own numbers; the first rule that fits wins, and it says why. */
function personality(w: Wrap): Wrap['style'] {
  if (w.all) return null
  const pct = (x: number) => fmt(Math.round(x * 100))
  const topShare = w.top[0] ? w.top[0].secs / Math.max(1, w.dated ? w.secs : w.allTime) : 0
  if (w.finished.length >= 2) return { id: 'completionist', title: tf('Completionist'), icon: 'trophy', why: tf('You finished {0} this year.', count(w.finished.length, 'game')) }
  if (!w.dated) {
    // no dated hours: only what the launchers, the library and the trophies say
    if (w.tro.n >= 60) return { id: 'hunter', title: tf('Trophy Hunter'), icon: 'trophy', why: tf('You earned {0} this year.', count(w.tro.n, 'trophy')) }
    if (topShare >= 0.4 && w.top[0].secs >= 20 * 3600) return { id: 'loyal', title: tf('Loyalist'), icon: 'heart', why: tf('{0}% of all your hours went into one game.', pct(topShare)) }
    if (w.played >= 12) return { id: 'explorer', title: tf('Explorer'), icon: 'globe', why: tf('You have played {0}, over all the years.', count(w.played, 'game')) }
    return null
  }
  if (w.sessions < 8 || w.secs < 3 * 3600) return null
  const share = (i: number) => (w.secs ? w.parts[i].secs / w.secs : 0)
  const avg = w.secs / Math.max(1, w.sessions)
  if (share(3) >= 0.35) return { id: 'owl', title: tf('Night Owl'), icon: 'moon', why: tf('{0}% of your hours came between 10 pm and 5 am.', pct(share(3))) }
  if (share(0) >= 0.4) return { id: 'bird', title: tf('Early Bird'), icon: 'sun', why: tf('{0}% of your hours came between 5 am and noon.', pct(share(0))) }
  if (avg >= 2 * 3600) return { id: 'marathon', title: tf('Marathoner'), icon: 'clock', why: tf('Your average session lasted {0}.', hrs(avg)) }
  if (w.streak.best >= 14) return { id: 'streaker', title: tf('Streaker'), icon: 'bolt', why: tf('You played {0} in a row.', count(w.streak.best, 'day')) }
  if (topShare >= 0.5 && w.top[0].secs >= 20 * 3600) return { id: 'loyal', title: tf('Loyalist'), icon: 'heart', why: tf('{0}% of your year went into one game.', pct(topShare)) }
  if (w.weekendShare >= 0.55) return { id: 'weekend', title: tf('Weekend Warrior'), icon: 'calendar', why: tf('{0}% of your hours were on a Saturday or Sunday.', pct(w.weekendShare)) }
  if (w.played >= 10 || (w.played >= 6 && topShare < 0.3)) return { id: 'explorer', title: tf('Explorer'), icon: 'globe', why: tf('You played {0} this year.', count(w.played, 'game')) }
  return { id: 'steady', title: tf('Steady Player'), icon: 'chart', why: tf('You played on {0} of the year.', count(w.days, 'day')) }
}

/** Test hook of the preview builds (never in a release): lets a script swap the sums' input, or reach the app's state. */
export const qa: { patch: ((i: CalcIn) => CalcIn) | null } = { patch: null }
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.MODE === 'qa')) {
  ;(window as unknown as Record<string, unknown>).__wrapQA = { qa, app, stats, tro, wrapped, openWrapped, buildWrapped, wrapInfo, loadWrappedData }
}

// ---- the accent colour of a game's art ----
const found = $state<Record<string, string>>({})
const asked = new Set<string>()
/** The game's art colour once it has been read; until then (or when the picture cannot be read) the colour of its drawn art. */
export function accentOf(g: Game | undefined): string {
  if (!g) return '#8aa4ff'
  if (!asked.has(g.id)) { asked.add(g.id); read(g) }
  return found[g.id] ?? lift(hex(g.palette[2]))
}
function read(g: Game) {
  const src = g.img?.hero ?? g.img?.tile
  if (!src) return
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.onerror = () => { /* the drawn art's colour stays */ }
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
  // a web picture comes through the Rust side (the canvas could not read it otherwise); a server that allows CORS works as it is
  if (/^https:\/\//i.test(src)) api.artData(src).then(d => { img.src = d || src })
  else img.src = src
}
function hex(c: string): number[] { const m = /^#?([0-9a-f]{6})$/i.exec(c.trim()); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : [138, 164, 255] }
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
