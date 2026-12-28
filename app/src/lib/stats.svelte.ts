// Play statistics: what Obsydyn saved about each play (start, end, length), and the numbers drawn from it.
// A launcher's own total (Steam and others) is kept apart: it has no dates, so it only counts toward totals.

import { api } from './api'
import { app, byId, openOv, pid, totalSecs } from './state.svelte'

/** One value of a chart: its height, the sentence read out for it, and (bars) the label under it or (time) when. */
export type Item = { v: number; tip: string; tick?: string; at?: number }
export type Ses = { g: string; start: number; end: number; secs: number }

export const stats = $state({
  log: [] as Ses[],
  loaded: false,
  /** the game shown on the detail page (empty: the overview) */
  game: '',
  /** the page was opened from a game's page: back leaves it */
  fromGame: false,
})

export async function loadLog() {
  try {
    const raw = await api.playLog(pid())
    stats.log = raw.map(([g, start, end, secs]) => ({ g, start: start || end - secs, end, secs })).filter(s => s.end > 0 && s.secs >= 0)
  } catch { stats.log = [] }
  stats.loaded = true
}

export function openStats(game = '') {
  stats.game = game
  stats.fromGame = !!game
  openOv('stats')
}

// ---- time helpers (local time) ----
export const dayStart = (t: number) => { const d = new Date(t * 1000); d.setHours(0, 0, 0, 0); return d.getTime() / 1000 }
/** Local midnight `n` days from `t0` (DST safe). */
export const addDays = (t0: number, n: number) => { const d = new Date(t0 * 1000); d.setDate(d.getDate() + n); return d.getTime() / 1000 }
/** Monday of the week of `t`. */
export const weekStart = (t: number) => { const d = new Date(dayStart(t) * 1000); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime() / 1000 }

/** Cuts a session at every local hour: calls back with (hour start, seconds inside that hour). */
export function eachHour(s: Ses, cb: (hourStart: number, secs: number) => void) {
  let t = s.start
  for (let i = 0; i < 24 * 40 && t < s.end; i++) {
    const h = new Date(t * 1000); h.setMinutes(0, 0, 0)
    const next = Math.min(s.end, h.getTime() / 1000 + 3600)
    cb(h.getTime() / 1000, next - t)
    t = next
  }
}

export type Bucket = { at: number; secs: number; n: number }

/** Play per day for the `n` days up to and including today, oldest first. */
export function perDay(log: Ses[], n: number, game = ''): Bucket[] {
  const t0 = dayStart(Date.now() / 1000)
  const out: Bucket[] = Array.from({ length: n }, (_, i) => ({ at: addDays(t0, i - (n - 1)), secs: 0, n: 0 }))
  const first = out[0].at
  for (const s of log) {
    if (game && s.g !== game) continue
    if (s.end < first) continue
    eachHour(s, (h, secs) => { const i = out.findIndex((b, k) => h >= b.at && (k === n - 1 || h < out[k + 1].at)); if (i >= 0) out[i].secs += secs })
    const i = out.findIndex((b, k) => s.end > b.at && (k === n - 1 || s.end <= out[k + 1].at))
    if (i >= 0) out[i].n++
  }
  return out
}

/** Play per week (Monday to Sunday) for the `n` weeks up to this one, oldest first. */
export function perWeek(log: Ses[], n: number, game = ''): Bucket[] {
  const w0 = weekStart(Date.now() / 1000)
  const out: Bucket[] = Array.from({ length: n }, (_, i) => ({ at: addDays(w0, (i - (n - 1)) * 7), secs: 0, n: 0 }))
  for (const s of log) {
    if (game && s.g !== game) continue
    eachHour(s, (h, secs) => { for (let k = n - 1; k >= 0; k--) if (h >= out[k].at) { out[k].secs += secs; break } })
    for (let k = n - 1; k >= 0; k--) if (s.end > out[k].at) { out[k].n++; break }
  }
  return out
}

/** Weekday (Monday first) by 2-hour block, in seconds. */
export function heat(log: Ses[], game = ''): number[][] {
  const m = Array.from({ length: 7 }, () => Array(12).fill(0))
  for (const s of log) {
    if (game && s.g !== game) continue
    eachHour(s, (h, secs) => { const d = new Date(h * 1000); m[(d.getDay() + 6) % 7][Math.floor(d.getHours() / 2)] += secs })
  }
  return m
}

export type GameStat = { id: string; total: number; tracked: number; last30: number; sessions: number; avg: number; longest: number; last: number }

/** One game's numbers. `total` is the larger of the launcher's count and what Obsydyn saw. */
export function gameStat(log: Ses[], id: string): GameStat {
  const mine = log.filter(s => s.g === id)
  const tracked = mine.reduce((n, s) => n + s.secs, 0)
  const cut = Date.now() / 1000 - 30 * 86400
  let last30 = 0
  for (const s of mine) eachHour(s, (h, secs) => { if (h >= cut - 3600) last30 += secs })
  const longest = Math.max(0, ...mine.map(s => s.secs))
  return { id, total: Math.max(totalSecs(id), tracked), tracked, last30: Math.min(last30, tracked), sessions: mine.length, avg: mine.length ? tracked / mine.length : 0, longest, last: Math.max(0, ...mine.map(s => s.end)) }
}

/** Every game with any time, most played first. */
export function allStats(log: Ses[]): GameStat[] {
  const ids = new Set<string>([...Object.keys(app.secs), ...Object.keys(app.ps).filter(k => k.startsWith('prior:')).map(k => k.slice(6)), ...log.map(s => s.g)])
  return [...ids].filter(id => byId(id)).map(id => gameStat(log, id)).filter(g => g.total > 0).sort((a, b) => b.total - a.total)
}

/** Cumulative seconds after each session, oldest first, for one game. */
export function cumulative(log: Ses[], game: string): { at: number; secs: number; total: number }[] {
  let sum = 0
  return log.filter(s => s.g === game).sort((a, b) => a.end - b.end).map(s => ({ at: s.end, secs: s.secs, total: (sum += s.secs) }))
}

/** Days in a row with play, up to today (or yesterday when today has none yet). */
export function streakOf(log: Ses[]): number {
  const days = new Set<number>()
  for (const s of log) eachHour(s, h => days.add(dayStart(h)))
  let n = 0, t = dayStart(Date.now() / 1000)
  if (!days.has(t)) t = addDays(t, -1)
  while (days.has(t)) { n++; t = addDays(t, -1) }
  return n
}

/** Whole seconds to a short text: "45 min", "2.5 h", "120 h". */
export function hrs(s: number): string {
  if (s < 30) return '0 min'
  if (s < 3600) return Math.max(1, Math.round(s / 60)) + ' min'
  const h = s / 3600
  return (h >= 100 ? Math.round(h) : Math.round(h * 10) / 10) + ' h'
}

/** A top value rounded up to a tidy axis maximum, with four steps. */
export function niceMax(v: number): { max: number; step: number } {
  if (v <= 0) return { max: 1, step: 1 }
  const raw = v / 4
  const mag = Math.pow(10, Math.floor(Math.log10(raw)))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw
  return { max: step * Math.ceil(v / step), step }
}
