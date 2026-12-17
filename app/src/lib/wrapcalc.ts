// The numbers of Obsydyn Wrapped, worked out as plain functions: no app state, no translations, so they can be
// tested alone (app/tools/wrapcalc.test.mjs, also under other time zones). wrapdata.svelte.ts feeds them with what
// Obsydyn knows and adds the words.
//
// What counts as "this year": only dated plays (start and end). A launcher's own total has no dates, so it is
// never added to the year; it stands in (and the card says so) only when the log has nothing for the year at all.
// A play is cut at every local hour, so a session over midnight or over New Year is split where the clock splits it.
// No hour of the clock can hold more than an hour of play (two games logged at once do not make 2 hours in one),
// so no day can show more than 24 hours.
import type { Totals } from './wrapbase'

export type Tier = 'platinum' | 'gold' | 'silver' | 'bronze'
export type Ses = { g: string; start: number; end: number; secs: number }
export type CGame = { id: string; source: string }
export type CTrophy = { earned: number | null; name: string; icon: string; tier: Tier; pct: number | null }
export type CTro = { game: string; list: CTrophy[] }

export type Part = 'morning' | 'afternoon' | 'evening' | 'night'
export const PARTS: { key: Part; label: string; hours: string; from: number; to: number }[] = [
  { key: 'morning', label: 'Morning', hours: '5 am to noon', from: 5, to: 12 },
  { key: 'afternoon', label: 'Afternoon', hours: 'noon to 5 pm', from: 12, to: 17 },
  { key: 'evening', label: 'Evening', hours: '5 pm to 10 pm', from: 17, to: 22 },
  { key: 'night', label: 'Night', hours: '10 pm to 5 am', from: 22, to: 29 },
]
export type CardId = 'intro' | 'hours' | 'firsts' | 'month' | 'rhythm' | 'week' | 'longest' | 'streak' | 'library' | 'trophies' | 'launchers' | 'genres' | 'top' | 'style' | 'final'

export type WTop = { id: string; secs: number; sessions: number }
export type WTrophy = { game: string; name: string; icon: string; tier: Tier; pct: number | null; at: number }
export type WLauncher = { src: string; secs: number; games: number; sessions: number; lead: string; share: number }
export type WGenre = { name: string; secs: number; share: number; lead: string }
export type Wrap = {
  year: number
  name: string
  /** Obsydyn saved dated plays in this year */
  dated: boolean
  secs: number
  sessions: number
  days: number
  /** launcher hours (no dates): the big number only when `dated` is false; what they added in this year when the totals at the year's start were saved, else their whole total */
  allTime: number
  /** all the launchers' hours over the years: only ever shown as "in total" */
  lifetime: number
  basis: 'dated' | 'year' | 'all'
  /** the launcher hours only count since / until this time (Unix seconds; 0: the whole year) */
  since: number
  until: number
  top: WTop[]
  /** the top list is all-time launcher hours, not this year's */
  topAllTime: boolean
  /** games with at least five minutes in the year */
  played: number
  months: number[]
  bestMonth: number
  monthsWithPlay: number
  /** the game that led each month (empty text: no play) */
  monthLead: string[]
  longest: { game: string; secs: number; at: number; end: number } | null
  /** the one day with the most play */
  bestDayOfYear: { at: number; secs: number } | null
  /** the year's first real play */
  first: { game: string; at: number } | null
  parts: { key: Part; secs: number }[]
  bestPart: number
  /** play seconds by hour of the clock, 0 to 23 */
  hourOfDay: number[]
  /** the game that was played most in the best part of the day */
  partLead: string
  weekdays: number[]
  bestDay: number
  weekendShare: number
  /** library: added in this year (first seen by Obsydyn) */
  newGames: string[]
  /** first played in this year, with no earlier hours behind them */
  started: string[]
  finished: string[]
  tro: { n: number; tiers: Record<Tier, number>; rarest: WTrophy | null; bestDay: { at: number; n: number } | null; lead: string }
  streak: { best: number; from: number; to: number; lead: string }
  /** play seconds for each day of the year, January 1 first */
  grid: number[]
  gridStart: number
  launchers: WLauncher[]
  genres: WGenre[]
  /** the year before, only when it has real dated play */
  prev: { year: number; secs: number; sessions: number; days: number; months: number } | null
  style: { id: string; title: string; icon: string; why: string } | null
  sessionCount: number
  cards: CardId[]
}

export type CalcIn = {
  year: number
  /** Unix seconds */
  now: number
  log: Ses[]
  games: CGame[]
  /** the launchers' lifetime totals per game (no dates) */
  secs: Record<string, number>
  /** what the launchers added to their totals in this year (wrapbase.ts yearlyTotals), or null when that cannot be said */
  yearTotals: () => Totals | null
  trophies: CTro[]
  /** when Obsydyn first saw each game */
  seen: Record<string, number>
  genreOf: (id: string) => string
  name: string
}

const DAY = 86400
const jan1 = (y: number) => new Date(y, 0, 1).getTime() / 1000
/** Days from January 1 of `base` to the local date y-m-d. */
const ymd = (base: number, y: number, m: number, d: number) => Math.round((Date.UTC(y, m, d) - Date.UTC(base, 0, 1)) / 86400000)

/** A saved play made safe to count: a real window, no longer than a few days, and never more play than window. */
export function clean(s: Ses): Ses | null {
  const end = Number(s.end), secs0 = Number(s.secs)
  if (!Number.isFinite(end) || !Number.isFinite(secs0) || end <= 0 || secs0 < 1) return null
  let start = Number(s.start)
  if (!Number.isFinite(start) || start <= 0 || start >= end) start = end - secs0
  const dur = end - start
  if (dur < 1 || dur > 14 * DAY) return null
  return { g: s.g, start, end, secs: Math.min(secs0, dur) }
}

/** Cuts [start, end) at every local clock hour: calls back with (the hour's start, seconds inside it). Safe over time zone shifts. */
export function eachHour(start: number, end: number, cb: (hourStart: number, secs: number) => void) {
  let t = start
  for (let i = 0; i < 24 * 15 + 4 && t < end; i++) {
    const off = -new Date(t * 1000).getTimezoneOffset() * 60
    const hs = Math.floor((t + off) / 3600) * 3600 - off
    const next = Math.min(end, Math.max(hs + 3600, t + 1))
    cb(hs, next - t)
    t = next
  }
}

type PerGame = { secs: number; sessions: number; months: number[]; parts: number[]; days: Map<number, number>; first: number }

type Scan = {
  secs: number; sessions: number; days: number
  months: number[]; weekdays: number[]; parts: number[]; hourOfDay: number[]; grid: number[]
  per: Map<string, PerGame>
  longest: Wrap['longest']; first: Wrap['first']
}

/** Everything one year of the log says. */
function scan(year: number, log: Ses[]): Scan {
  const t0 = jan1(year), t1 = jan1(year + 1)
  const nDays = ymd(year, year + 1, 0, 1)
  const mine = log.filter(s => s.end > t0 && s.start < t1)
  // an hour of the clock holds at most an hour of play, however many games were logged in it
  const hourSum = new Map<number, number>()
  for (const s of mine) {
    const f = s.secs / (s.end - s.start)
    eachHour(s.start, s.end, (h, sec) => { if (h >= t0 && h < t1) hourSum.set(h, (hourSum.get(h) ?? 0) + sec * f) })
  }
  const r: Scan = { secs: 0, sessions: 0, days: 0, months: Array(12).fill(0), weekdays: Array(7).fill(0), parts: PARTS.map(() => 0), hourOfDay: Array(24).fill(0), grid: Array(nDays).fill(0), per: new Map(), longest: null, first: null }
  for (const s of mine) {
    const f = s.secs / (s.end - s.start)
    let got = 0
    const rec = r.per.get(s.g) ?? { secs: 0, sessions: 0, months: Array(12).fill(0), parts: PARTS.map(() => 0), days: new Map<number, number>(), first: 0 }
    eachHour(s.start, s.end, (h, sec) => {
      if (h < t0 || h >= t1) return
      const tot = hourSum.get(h) ?? 0
      const v = sec * f * (tot > 3600 ? 3600 / tot : 1)
      const d = new Date(h * 1000)
      const di = ymd(year, d.getFullYear(), d.getMonth(), d.getDate())
      if (di < 0 || di >= nDays) return
      got += v
      r.months[d.getMonth()] += v; rec.months[d.getMonth()] += v
      r.weekdays[(d.getDay() + 6) % 7] += v
      r.hourOfDay[d.getHours()] += v
      let hr = d.getHours(); if (hr < 5) hr += 24
      const pi = PARTS.findIndex(p => hr >= p.from && hr < p.to); if (pi >= 0) { r.parts[pi] += v; rec.parts[pi] += v }
      r.grid[di] += v
      rec.days.set(di, (rec.days.get(di) ?? 0) + v)
    })
    if (got <= 0) continue
    r.secs += got; rec.secs += got
    if (s.start >= t0 && s.start < t1) {
      r.sessions++; rec.sessions++
      if (s.secs < DAY && (!r.longest || s.secs > r.longest.secs)) r.longest = { game: s.g, secs: s.secs, at: s.start, end: s.end }
      if (s.secs >= 300 && (!r.first || s.start < r.first.at)) r.first = { game: s.g, at: s.start }
    }
    r.per.set(s.g, rec)
  }
  r.days = r.grid.filter(v => v >= 60).length
  return r
}

const argmax = (a: number[]) => a.reduce((b, v, i) => (v > a[b] ? i : b), 0)

/** The launcher a source belongs to (the two Minecraft editions are one). */
export const launcherOf = (source: string) => (source.startsWith('minecraft') ? 'minecraft' : source || 'app')

/** The genres of a game's metadata text: "Action, RPG" gives two. */
export function splitGenres(text: string): string[] {
  return [...new Set(text.split(/[,;/|]/).map(x => x.trim()).filter(x => x.length >= 3 && x.length <= 28))]
}

/** All the numbers for one year, or null when there is nothing at all to say. `style` is added by the caller (it needs words). */
export function calcWrapped(inp: CalcIn): Wrap | null {
  const { year, now } = inp
  const t0 = jan1(year), t1 = jan1(year + 1)
  const nDays = ymd(year, year + 1, 0, 1)
  const log = inp.log.map(clean).filter(Boolean) as Ses[]
  const known = new Map(inp.games.map(g => [g.id, g]))
  const sc = scan(year, log)
  const dated = sc.secs >= 60

  // launcher totals have no dates: they only stand in when the log has nothing for this year
  const yt = dated ? null : inp.yearTotals()
  const launcher = Object.entries(yt ? yt.secs : inp.secs).filter(([id, v]) => v > 0 && known.has(id)).sort((a, b) => b[1] - a[1])
  const allTime = launcher.reduce((n, [, v]) => n + v, 0)
  const lifetime = Object.entries(inp.secs).filter(([id, v]) => v > 0 && known.has(id)).reduce((n, [, v]) => n + v, 0)
  const ranked = [...sc.per.entries()].filter(([id, v]) => known.has(id) && v.secs >= 60).sort((a, b) => b[1].secs - a[1].secs)
  const top: WTop[] = dated
    ? ranked.slice(0, 5).map(([id, v]) => ({ id, secs: v.secs, sessions: v.sessions }))
    : launcher.slice(0, 5).map(([id, v]) => ({ id, secs: v, sessions: 0 }))
  const played = dated ? ranked.filter(([, v]) => v.secs >= 300).length : 0

  // trophies of this year
  const tiers: Record<Tier, number> = { platinum: 0, gold: 0, silver: 0, bronze: 0 }
  let trN = 0, rarest: WTrophy | null = null
  const finished: string[] = []
  const troDay = new Map<number, number>(), troGame = new Map<string, number>()
  for (const g of inp.trophies) {
    const earned = g.list.filter(t => t.earned)
    if (g.list.length > 0 && earned.length === g.list.length) { const le = Math.max(...earned.map(t => t.earned!)); if (le >= t0 && le < t1) { finished.push(g.game); tiers.platinum++ } }
    for (const t of g.list) {
      if (!t.earned || t.earned < t0 || t.earned >= t1) continue
      trN++; tiers[t.tier]++
      const d = new Date(t.earned * 1000), k = d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate()
      troDay.set(k, (troDay.get(k) ?? 0) + 1); troGame.set(g.game, (troGame.get(g.game) ?? 0) + 1)
      if (t.pct !== null && (!rarest || t.pct < (rarest.pct ?? 101))) rarest = { game: g.game, name: t.name, icon: t.icon, tier: t.tier, pct: t.pct, at: t.earned }
    }
  }
  let troBest: { at: number; n: number } | null = null
  for (const [k, n] of troDay) if (!troBest || n > troBest.n || (n === troBest.n && k < troBest.at)) troBest = { at: k, n }
  if (troBest) { const k = troBest.at; troBest = { at: new Date(Math.floor(k / 10000), Math.floor((k % 10000) / 100), k % 100).getTime() / 1000, n: troBest.n } }
  const troLead = [...troGame.entries()].filter(([id]) => known.has(id)).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''

  // library: added to Obsydyn in the year; first played in the year
  const newGames = inp.games.filter(g => { const a = inp.seen[g.id] ?? 0; return a >= t0 && a < t1 }).map(g => g.id)
  const firstEver = new Map<string, number>()
  for (const s of log) { const f = firstEver.get(s.g); if (f === undefined || s.start < f) firstEver.set(s.g, s.start) }
  const logBefore = log.some(s => s.start < t0)
  const started = ranked.filter(([id, v]) => {
    const fe = firstEver.get(id) ?? 0
    if (fe < t0 || fe >= t1 || v.secs < 600) return false
    // hours the launcher knows from before this year say it was not new
    if ((inp.secs[id] ?? 0) > v.secs + 900) return false
    return logBefore || newGames.includes(id)
  }).map(([id]) => id)

  // streak: the longest run of days with play
  let best = 0, bFrom = 0, bTo = -1, run = 0
  for (let i = 0; i < nDays; i++) { if (sc.grid[i] >= 60) { run++; if (run > best) { best = run; bTo = i; bFrom = i - run + 1 } } else run = 0 }
  const dayAt = (i: number) => new Date(year, 0, 1 + i).getTime() / 1000
  let streakLead = ''
  if (best) {
    let bv = 0
    for (const [id, v] of ranked) { let s = 0; for (let i = bFrom; i <= bTo; i++) s += v.days.get(i) ?? 0; if (s > bv) { bv = s; streakLead = id } }
  }

  const monthsWithPlay = sc.months.filter(v => v >= 60).length
  const bestMonth = sc.months.some(v => v >= 60) ? argmax(sc.months) : -1
  const monthLead = sc.months.map((v, m) => {
    if (v < 60) return ''
    let id = '', bv = 0
    for (const [g, rec] of ranked) if (rec.months[m] > bv) { bv = rec.months[m]; id = g }
    return id
  })
  const bestPart = sc.parts.some(v => v >= 60) ? argmax(sc.parts) : -1
  let partLead = ''
  if (bestPart >= 0) { let bv = 0; for (const [id, v] of ranked) if (v.parts[bestPart] > bv) { bv = v.parts[bestPart]; partLead = id } }
  const bestDay = sc.weekdays.some(v => v >= 60) ? argmax(sc.weekdays) : -1
  const weekendShare = sc.secs ? Math.min(1, (sc.weekdays[5] + sc.weekdays[6]) / sc.secs) : 0
  let bdi = -1
  sc.grid.forEach((v, i) => { if (v >= 1800 && (bdi < 0 || v > sc.grid[bdi])) bdi = i })

  // launchers
  const by = new Map<string, { secs: number; games: number; sessions: number; lead: string; leadSecs: number }>()
  for (const [id, v] of ranked) {
    const g = known.get(id)!, key = launcherOf(g.source)
    const rec = by.get(key) ?? { secs: 0, games: 0, sessions: 0, lead: '', leadSecs: 0 }
    rec.secs += v.secs; rec.games++; rec.sessions += v.sessions
    if (v.secs > rec.leadSecs) { rec.leadSecs = v.secs; rec.lead = id }
    by.set(key, rec)
  }
  const lsum = [...by.values()].reduce((n, v) => n + v.secs, 0)
  const launchers: WLauncher[] = [...by.entries()].map(([src, v]) => ({ src, secs: v.secs, games: v.games, sessions: v.sessions, lead: v.lead, share: lsum ? Math.min(1, v.secs / lsum) : 0 })).sort((a, b) => b.secs - a.secs)

  // genres, weighted by play time
  const gm = new Map<string, { secs: number; lead: string; leadSecs: number }>()
  let gsum = 0
  for (const [id, v] of ranked) {
    const list = splitGenres(inp.genreOf(id) || '')
    if (!list.length) continue
    gsum += v.secs
    for (const n of list) { const rec = gm.get(n) ?? { secs: 0, lead: '', leadSecs: 0 }; rec.secs += v.secs; if (v.secs > rec.leadSecs) { rec.leadSecs = v.secs; rec.lead = id } gm.set(n, rec) }
  }
  const genres: WGenre[] = [...gm.entries()].map(([name, v]) => ({ name, secs: v.secs, share: gsum ? Math.min(1, v.secs / gsum) : 0, lead: v.lead })).sort((a, b) => b.secs - a.secs).slice(0, 3)
  // a genre only says something when most of the year's play is covered by games whose genre is known
  const genreKnown = sc.secs ? gsum / sc.secs : 0

  // the year before
  let prev: Wrap['prev'] = null
  if (dated) {
    const p = scan(year - 1, log)
    const pm = p.months.filter(v => v >= 60).length
    // a year before only says something when Obsydyn was there for a good part of it
    if (p.secs >= 5 * 3600 && p.sessions >= 10 && pm >= 3) prev = { year: year - 1, secs: p.secs, sessions: p.sessions, days: p.days, months: pm }
  }

  const w: Wrap = {
    year, name: inp.name, dated, secs: sc.secs, sessions: sc.sessions, days: sc.days, allTime, lifetime,
    basis: dated ? 'dated' : yt ? 'year' : 'all', since: yt?.since ?? 0, until: yt?.until ?? 0, top, topAllTime: !dated && !yt, played,
    months: sc.months, bestMonth, monthsWithPlay, monthLead,
    longest: sc.longest, bestDayOfYear: bdi >= 0 ? { at: dayAt(bdi), secs: Math.min(DAY, sc.grid[bdi]) } : null, first: sc.first,
    parts: PARTS.map((p, i) => ({ key: p.key, secs: sc.parts[i] })), bestPart, hourOfDay: sc.hourOfDay, partLead,
    weekdays: sc.weekdays, bestDay, weekendShare, newGames, started, finished,
    tro: { n: trN, tiers, rarest, bestDay: troBest && troBest.n >= 3 ? troBest : null, lead: troLead },
    streak: best >= 1 ? { best, from: dayAt(bFrom), to: dayAt(bTo), lead: streakLead } : { best: 0, from: 0, to: 0, lead: '' },
    grid: sc.grid, gridStart: t0,
    launchers: launchers.filter(l => l.secs >= 600), genres: genreKnown >= 0.5 && gm.size >= 2 ? genres : [],
    prev, style: null, sessionCount: log.length, cards: [],
  }
  return w
}

/** Which cards have real data behind them, in the order of the show. */
export function cardsOf(w: Wrap): CardId[] {
  const c: CardId[] = ['intro']
  if ((w.dated && w.secs >= 300) || (!w.dated && w.allTime >= 60)) c.push('hours')
  if (w.dated && w.first && w.sessions >= 5) c.push('firsts')
  if (w.dated && w.monthsWithPlay >= 2) c.push('month')
  if (w.dated && w.sessions >= 5 && w.bestPart >= 0) c.push('rhythm')
  if (w.dated && w.sessions >= 8 && w.days >= 10 && w.bestDay >= 0) c.push('week')
  if (w.dated && w.longest && w.longest.secs >= 600) c.push('longest')
  if (w.dated && w.streak.best >= 2 && w.days >= 5) c.push('streak')
  if (w.newGames.length || w.started.length) c.push('library')
  if (w.tro.n > 0) c.push('trophies')
  if (w.dated && w.launchers.length >= 2) c.push('launchers')
  if (w.dated && w.genres.length >= 2) c.push('genres')
  if (w.top.length) c.push('top')
  if (w.style) c.push('style')
  c.push('final')
  return c
}
