// Obsydyn Wrapped for the person's own website: the same sums as in the app (wrapcalc.ts), cut down to one small record
// per year. It travels inside the sealed "My PC" picture, so only the person's own devices can read it. Pure functions,
// no app state (tested by app/tools/wrapshare.test.mjs). Rust (wrapx.rs) checks every record again before sending.
import type { CalcIn, Wrap } from './wrapcalc'

export type SharedTop = { id: string; name: string; secs: number }
export type SharedWrap = {
  y: number
  /** dated: recorded plays of the year; year: what the launchers added in the year; all: launcher totals of all time */
  kind: 'dated' | 'year' | 'all'
  /** Unix milliseconds: counted only since then (0: the whole year) */
  since: number
  secs: number
  sessions: number
  days: number
  /** minutes per month, per weekday (Monday first), per part of the day (morning, afternoon, evening, night); only dated */
  months?: number[]
  weekdays?: number[]
  parts?: number[]
  peak: number
  top: SharedTop[]
  /** a small picture of the top game, as a data address */
  cover?: string
  longest?: { id: string; name: string; secs: number; at: number }
  ach: { n: number; rare?: { id: string; game: string; name: string; pct: number | null } }
  /** the year before, when it has real recorded play */
  prev?: { y: number; secs: number }
}

export const MAX_YEARS = 5

/** The input of the sums with the hidden, private and locked entries taken out completely: no time, no name, no trophy. */
export function without(inp: CalcIn, skip: Set<string>): CalcIn {
  const keep = (id: string) => !skip.has(id)
  const only = (o: Record<string, number>) => Object.fromEntries(Object.entries(o).filter(([id]) => keep(id)))
  return {
    ...inp,
    games: inp.games.filter(g => keep(g.id)),
    log: inp.log.filter(s => keep(s.g)),
    secs: only(inp.secs),
    yearTotals: () => { const t = inp.yearTotals(); return t && { ...t, secs: only(t.secs) } },
    trophies: inp.trophies.filter(g => keep(g.game)),
    favs: inp.favs?.filter(keep),
  }
}

const cut = (s: string, n: number) => [...s.replace(/\p{Cc}/gu, '')].slice(0, n).join('')
const mins = (a: number[]) => a.map(v => Math.round(v / 60))

/** One year's record, or null when there is nothing to tell. `title` gives a game's name. */
export function toRecord(w: Wrap, title: (id: string) => string): SharedWrap | null {
  const secs = Math.round(w.dated ? w.secs : w.allTime)
  if (w.all || (secs < 60 && !w.tro.n)) return null
  const name = (id: string) => cut(title(id), 80)
  const r: SharedWrap = {
    y: w.year, kind: w.dated ? 'dated' : w.basis === 'year' ? 'year' : 'all', since: Math.round(w.since * 1000), secs,
    sessions: w.dated ? w.sessions : 0, days: w.dated ? w.days : 0, peak: w.dated ? w.peakHour : -1,
    top: w.top.slice(0, 5).map(t => ({ id: t.id, name: name(t.id), secs: Math.round(t.secs) })).filter(t => t.name),
    ach: { n: w.tro.n },
  }
  if (w.dated) {
    r.months = mins(w.months); r.weekdays = mins(w.weekdays); r.parts = mins(w.parts.map(p => p.secs))
    if (w.longest && w.longest.secs >= 600) r.longest = { id: w.longest.game, name: name(w.longest.game), secs: Math.round(w.longest.secs), at: Math.round(w.longest.at * 1000) }
  }
  const rare = w.tro.rarest
  if (rare?.name) r.ach.rare = { id: rare.game, game: name(rare.game), name: cut(rare.name, 80), pct: rare.pct }
  if (w.prev) r.prev = { y: w.prev.year, secs: Math.round(w.prev.secs) }
  return r
}
