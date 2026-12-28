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
export type CGame = { id: string; source: string; title?: string }
export type CTrophy = { earned: number | null; name: string; icon: string; tier: Tier; pct: number | null }
export type CTro = { game: string; list: CTrophy[] }

export type Part = 'morning' | 'afternoon' | 'evening' | 'night'
export const PARTS: { key: Part; label: string; hours: string; from: number; to: number }[] = [
  { key: 'morning', label: 'Morning', hours: '5 am to noon', from: 5, to: 12 },
  { key: 'afternoon', label: 'Afternoon', hours: 'noon to 5 pm', from: 12, to: 17 },
  { key: 'evening', label: 'Evening', hours: '5 pm to 10 pm', from: 17, to: 22 },
  { key: 'night', label: 'Night', hours: '10 pm to 5 am', from: 22, to: 29 },
]
export type CardId = 'intro' | 'hours' | 'firsts' | 'month' | 'rhythm' | 'week' | 'longest' | 'streak' | 'comeback' | 'library' | 'human' | 'stores' | 'taste' | 'age' | 'forgotten' | 'favs' | 'idle' | 'tmonth' | 'trhythm' | 'tfirst' | 'tgames' | 'close' | 'done' | 'rank' | 'top' | 'trophies' | 'shelf' | 'launchers' | 'genres' | 'compare' | 'style' | 'final' | 'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'm1' | 'm2' | 'r1' | 'r2' | 'r3'

export type WTop = { id: string; secs: number; sessions: number }
export type WTrophy = { game: string; name: string; icon: string; tier: Tier; pct: number | null; at: number }
export type WLauncher = { src: string; secs: number; games: number; sessions: number; lead: string; share: number }
export type WGenre = { name: string; secs: number; share: number; lead: string }
export type WComeback = { game: string; gapDays: number; lastAt: number; backAt: number; secs: number }
export type WDiscovery = { game: string; at: number; secs: number }
export type WRow = { game: string; a: number; b: number }
export type Human = { id: 'film' | 'flight' | 'workweek' | 'workmonth' | 'workyear'; n: number }
export type Wrap = {
  year: number
  /** the review of all the time so far (year is 0): no dated numbers except the longest session */
  all: boolean
  name: string
  /** Obsydyn saved dated plays in this year */
  dated: boolean
  secs: number
  sessions: number
  days: number
  /** launcher hours (no dates): the big number only when `dated` is false; what they added in this year when the totals at the year's start were saved, else their whole total */
  allTime: number
  /** this year and all time, side by side on the hours card (not set for the all-time review) */
  yearSecs?: number
  allSecs?: number
  yearSince?: number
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
  tro: { n: number; tiers: Record<Tier, number>; rarest: WTrophy | null; /** the rarest few, rarest first */ rare: WTrophy[]; bestDay: { at: number; n: number } | null; lead: string }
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
  /** a game that came back after a long break */
  comeback: WComeback | null
  /** the newest game that took hold */
  discovery: WDiscovery | null
  /** the hour of the clock with the most play, or -1 */
  peakHour: number
  human: Human | null
  /** when Obsydyn first noted a play (Unix seconds; 0: never) */
  recordedSince: number
  /** too little recorded play in the year to tell it: totals and trophies carry the show */
  thin: boolean
  /** trophies of the year by month, weekday (Monday first) and hour of the clock */
  troMonths: number[]
  troWeekdays: number[]
  troHours: number[]
  troFirst: WTrophy | null
  troLast: WTrophy | null
  /** games with trophies in the year: a = trophies this year, b = all the game has */
  troGames: WRow[]
  /** games that are nearly complete: a = earned, b = all (all years) */
  close: WRow[]
  /** the library by store: a = games, b = hours so far (launchers' totals) */
  stores: { src: string; games: number; secs: number }[]
  /** genres by hours so far (all years) */
  taste: WGenre[]
  age: { oldest: { game: string; year: number }; newest: { game: string; year: number } } | null
  /** a game played a lot once and not touched for the longest time (a: last played, b: hours so far) */
  forgotten: WRow | null
  favs: string[]
  /** games with no recorded time: a = count, ids = a few of them */
  idle: { n: number; ids: string[] }
  /** the top games as something to picture: a = hours so far */
  humanTop: { game: string; secs: number; h: Human }[]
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
  /** this year per game (playtime.ts yearPlay) and since when it is known (0: all of it) */
  yearPlay?: Record<string, number>
  yearSince?: number
  trophies: CTro[]
  /** when Obsydyn first saw each game */
  seen: Record<string, number>
  genreOf: (id: string) => string
  name: string
  /** release year of a game (0: unknown) */
  yearOf?: (id: string) => number
  /** when a launcher says the game was last played (Unix seconds; 0: unknown) */
  lastPlayedOf?: (id: string) => number
  favs?: string[]
  /** the person's own say on an entry: yes it is a game, no it is not (empty: the rules decide) */
  gameFlag?: (id: string) => 'yes' | 'no' | ''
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

// ---- what is a game: launchers, stores, mod managers and streaming apps are not ----
const norm = (t: string) => t.toLowerCase().replace(/[™®©]/g, '').replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim()
/** Names of programs that start or manage games, or stream them; matched on the whole name or at its end. */
const TOOL_ANY = /\b(wallpaper engine|ckan|cloud gaming|modrinth|curseforge|prism launcher|multimc|atlauncher|tlauncher|polymc|playnite|geforce now|steam link|steamlink|overwolf|wemod|cheat engine|reshade)\b/
const TOOL_WHOLE = /^(xbox( app)?|microsoft store|discord|obs( studio)?|steam|steam client|epic games( launcher| store)?|gog galaxy|ea app|ubisoft connect|uplay|battle ?net|rockstar games launcher|heroic( games launcher)?|lutris|moonlight|parsec|sunshine|nvidia app|geforce experience|amd software|msi afterburner|bottles|protontricks|vortex|mod organizer( 2)?|nexus mods|special k|obsydyn|steamcmd|minecraft launcher|launcher)( (launcher|app|client|manager))?$/
const LAUNCHER_END = /(^| )(launcher|mod manager|game manager|client)$/
/** The tools that only start Minecraft: their time is Minecraft's where the library has a Minecraft entry. */
const MC_TOOL_RE = /(^|\b)(modrinth( app)?|curseforge|prism launcher|multimc|atlauncher|tlauncher|polymc|minecraft launcher|lunar client|badlion client)($|\b)/
/** Emulator front-ends are the way those games are played, so they stay. */
const PLAYS_RE = /(retroarch|dolphin|ppsspp|yuzu|ryujinx|cemu|rpcs3|pcsx2|duckstation|citra|mgba|snes9x|xemu|xenia|melonds|desmume|flycast|vita3k|shadps4|mame|scummvm|openttd|openra)/

/** Whether a library entry counts as a game: the person's own say first, then the rules on source and name. */
export function isGame(g: CGame, flag: 'yes' | 'no' | '' = ''): boolean {
  if (flag === 'yes') return true
  if (flag === 'no') return false
  if (g.source.startsWith('minecraft') || g.source === 'emulator' || g.source === 'recomp') return true
  const n = norm(g.title ?? '')
  const id = g.id.toLowerCase()
  if (PLAYS_RE.test(n) || PLAYS_RE.test(id)) return true
  if (n && (TOOL_ANY.test(n) || TOOL_WHOLE.test(n) || LAUNCHER_END.test(n))) return false
  if (/(^|:)(ckan|modrinth|curseforge|prism|playnite|discord|obs)\b/.test(id)) return false
  if (g.source === 'app') return false
  if (g.source === 'xbox' && /(cloud gaming|xbox app|game pass)/.test(n)) return false
  return true
}
/** The library's games for counting: no launchers or tools, and a game that two sources list only once (the
 *  entry with the most time stands for it). The library itself still shows every entry. */
export function countedGames<T extends CGame>(games: T[], secs: (id: string) => number = () => 0): T[] {
  const best = new Map<string, T>()
  for (const g of games) {
    if (!isGame(g)) continue
    const k = norm(g.title ?? '').replace(/[^\p{L}\p{N}]/gu, '') || g.id
    const have = best.get(k)
    if (!have || secs(g.id) > secs(have.id)) best.set(k, g)
  }
  const keep = new Set([...best.values()].map(g => g.id))
  return games.filter(g => keep.has(g.id))
}
export const isMinecraftTool = (g: CGame) => MC_TOOL_RE.test(norm(g.title ?? '')) || /(^|:)(modrinth|curseforge|prism)\b/.test(g.id.toLowerCase())

/** A game that was dropped for a long time and then played again: the longest break (at least 90 days) that ends in the year. */
export function findComeback(log: Ses[], year: number, ids: Set<string>): WComeback | null {
  const t0 = jan1(year), t1 = jan1(year + 1)
  const by = new Map<string, Ses[]>()
  for (const s of log) if (ids.has(s.g)) { const l = by.get(s.g) ?? []; l.push(s); by.set(s.g, l) }
  let best: WComeback | null = null
  for (const [g, list] of by) {
    list.sort((a, b) => a.start - b.start)
    let before = 0
    for (let i = 0; i < list.length; i++) {
      const s = list[i]
      if (i > 0 && s.start >= t0 && s.start < t1) {
        const gap = (s.start - list[i - 1].end) / DAY
        if (gap >= 90 && before >= 2 * 3600) {
          let after = 0
          for (let j = i; j < list.length; j++) if (list[j].start < t1) after += list[j].secs
          if (after >= 3600 && (!best || gap > best.gapDays)) best = { game: g, gapDays: Math.floor(gap), lastAt: list[i - 1].end, backAt: s.start, secs: after }
        }
      }
      before += s.secs
    }
  }
  return best
}

/** The hours as something a person can picture: the largest yardstick that fits three times or more (and at most a hundred). */
export function humanOf(secs: number): Human | null {
  const h = secs / 3600
  const ruler: [Human['id'], number][] = [['workyear', 1800], ['workmonth', 160], ['workweek', 40], ['flight', 9], ['film', 2]]
  for (const [id, per] of ruler) {
    const n = h / per
    if (n >= 3 && n <= 100) return { id, n: n >= 10 ? Math.round(n) : Math.round(n * 10) / 10 }
  }
  return null
}

export const NEED_SECS = 5 * 3600
export type Readiness = { state: 'ready' | 'few' | 'none'; have: number; need: number; sessions: number }
/**
 * Whether a year's review can be told. It can when there is anything honest to say: five hours of recorded play, or the
 * launchers' hours so far (for the year being looked back on), or a handful of dated trophies. The info page is only for
 * a year with almost nothing in it. Never anything made up to fill a gap.
 */
export function readiness(w: Wrap | null, year: number, now: Date, anyData: boolean, open = false): Readiness {
  const have = w ? (w.dated ? w.secs : w.basis === 'year' ? w.allTime : w.secs) : 0
  const sessions = w?.sessions ?? 0
  if (!w) return { state: 'none', have: 0, need: NEED_SECS, sessions }
  if (w.all) return { state: w.allTime >= 60 || w.tro.n > 0 ? 'ready' : 'none', have: w.allTime, need: 60, sessions }
  const current = open || year === now.getFullYear() || (now.getMonth() === 0 && year === now.getFullYear() - 1)
  const ok = (w.dated && w.secs >= NEED_SECS) || (w.basis === 'year' && w.allTime >= 3600) || (current && w.basis === 'all' && w.allTime >= 3600) || w.tro.n >= 5
  if (ok) return { state: 'ready', have, need: NEED_SECS, sessions }
  return { state: anyData || have > 0 ? 'few' : 'none', have, need: NEED_SECS, sessions }
}

/** Trophies earned between two times (Unix seconds): the tiers, the rarest ones, the best day, the finished games. */
function trophyScan(list: CTro[], known: Map<string, CGame>, skip: Set<string>, t0: number, t1: number) {
  const tiers: Record<Tier, number> = { platinum: 0, gold: 0, silver: 0, bronze: 0 }
  let n = 0
  const rare: WTrophy[] = []
  const finished: string[] = []
  const day = new Map<number, number>(), perGame = new Map<string, number>()
  const months = Array(12).fill(0), weekdays = Array(7).fill(0), hours = Array(24).fill(0)
  let first: WTrophy | null = null, last: WTrophy | null = null
  const games: WRow[] = []
  for (const g of list) {
    let mine = 0
    if (skip.has(g.game)) continue
    const earned = g.list.filter(t => t.earned)
    if (g.list.length > 0 && earned.length === g.list.length) { const le = Math.max(...earned.map(t => t.earned!)); if (le >= t0 && le < t1) { if (known.has(g.game)) finished.push(g.game); tiers.platinum++ } }
    for (const t of g.list) {
      if (!t.earned || t.earned < t0 || t.earned >= t1) continue
      n++; mine++; tiers[t.tier]++
      { const dd = new Date(t.earned * 1000); months[dd.getMonth()]++; weekdays[(dd.getDay() + 6) % 7]++; hours[dd.getHours()]++ }
      if (t.name) { const w0: WTrophy = { game: g.game, name: t.name, icon: t.icon, tier: t.tier, pct: t.pct, at: t.earned }; if (!first || t.earned < first.at) first = w0; if (!last || t.earned > last.at) last = w0 }
      const d = new Date(t.earned * 1000), k = d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate()
      day.set(k, (day.get(k) ?? 0) + 1); perGame.set(g.game, (perGame.get(g.game) ?? 0) + 1)
      if (t.pct !== null && t.name) rare.push({ game: g.game, name: t.name, icon: t.icon, tier: t.tier, pct: t.pct, at: t.earned })
    }
    if (mine) games.push({ game: g.game, a: mine, b: g.list.length })
  }
  rare.sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101))
  // a game shows once on the shelf
  const shelf: WTrophy[] = []
  for (const r of rare) { if (shelf.length >= 4) break; if (!shelf.some(s => s.game === r.game) || shelf.length < 1) shelf.push(r) }
  for (const r of rare) { if (shelf.length >= 4) break; if (!shelf.includes(r)) shelf.push(r) }
  shelf.sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101))
  let best: { at: number; n: number } | null = null
  for (const [k, c] of day) if (!best || c > best.n || (c === best.n && k < best.at)) best = { at: k, n: c }
  if (best) { const k = best.at; best = { at: new Date(Math.floor(k / 10000), Math.floor((k % 10000) / 100), k % 100).getTime() / 1000, n: best.n } }
  const lead = [...perGame.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
  return { tiers, n, rarest: rare[0] ?? null, rare: shelf, finished, best: best && best.n >= 3 ? best : null, lead, months, weekdays, hours, first, last, games: games.sort((a, b) => b.a - a.a) }
}

/** Library entries that are not games: their trophies and hours stay out. */
const skipOf = (inp: CalcIn, known: Map<string, CGame>) => new Set(inp.games.filter(g => !known.has(g.id)).map(g => g.id))

/** The log with the things that are not games taken out, and Minecraft's launchers counted as Minecraft. */
function playable(inp: CalcIn) {
  const flag = inp.gameFlag ?? (() => '' as const)
  const games = inp.games.filter(g => isGame(g, flag(g.id)))
  const known = new Map(games.map(g => [g.id, g]))
  const mc = games.find(g => g.source === 'minecraft_java') ?? games.find(g => g.source.startsWith('minecraft'))
  const tools = new Set(inp.games.filter(g => !known.has(g.id)).map(g => g.id))
  const mcTools = new Set(inp.games.filter(g => !known.has(g.id) && isMinecraftTool(g) && flag(g.id) !== 'no').map(g => g.id))
  const log = (inp.log.map(clean).filter(Boolean) as Ses[]).map(s => (mc && mcTools.has(s.g) ? { ...s, g: mc.id } : s)).filter(s => !tools.has(s.g))
  return { known, log, games }
}

/** Hours per game over all the years: the larger of the launcher's total and what the log holds. */
function lifeTotals(inp: CalcIn, known: Map<string, CGame>, log: Ses[]) {
  const dated = new Map<string, number>()
  for (const s of log) dated.set(s.g, (dated.get(s.g) ?? 0) + s.secs)
  const per = new Map<string, number>()
  for (const id of known.keys()) { const v = Math.max(inp.secs[id] ?? 0, dated.get(id) ?? 0); if (v >= 60) per.set(id, v) }
  return per
}

/** The parts of a review that come from what the person owns and has earned over all the years, not from one year's log. */
function extras(inp: CalcIn, known: Map<string, CGame>, log: Ses[], ts: ReturnType<typeof trophyScan>) {
  const per = lifeTotals(inp, known, log)
  const ranked = [...per.entries()].sort((a, b) => b[1] - a[1])
  const total = ranked.reduce((n, [, v]) => n + v, 0)
  const sm = new Map<string, { games: number; secs: number }>()
  for (const g of known.values()) { const k = launcherOf(g.source); const r = sm.get(k) ?? { games: 0, secs: 0 }; r.games++; r.secs += per.get(g.id) ?? 0; sm.set(k, r) }
  const stores = [...sm.entries()].map(([src, v]) => ({ src, ...v })).sort((a, b) => b.games - a.games || b.secs - a.secs)
  const gm = new Map<string, { secs: number; lead: string; leadSecs: number }>()
  let gsum = 0
  for (const [id, v] of ranked) {
    const list = splitGenres(inp.genreOf(id) || '')
    if (!list.length) continue
    gsum += v
    for (const n of list) { const rec = gm.get(n) ?? { secs: 0, lead: '', leadSecs: 0 }; rec.secs += v; if (v > rec.leadSecs) { rec.leadSecs = v; rec.lead = id } gm.set(n, rec) }
  }
  const taste: WGenre[] = gsum / Math.max(1, total) >= 0.5 && gm.size >= 2
    ? [...gm.entries()].map(([name, v]) => ({ name, secs: v.secs, share: Math.min(1, v.secs / gsum), lead: v.lead })).sort((a, b) => b.secs - a.secs).slice(0, 3) : []
  let age: Wrap['age'] = null
  if (inp.yearOf) {
    const ys = [...known.keys()].map(id => ({ game: id, year: inp.yearOf!(id) })).filter(x => x.year >= 1970 && x.year <= new Date().getFullYear() + 1)
    if (ys.length >= 3) {
      const oldest = ys.reduce((a, b) => (b.year < a.year ? b : a)), newest = ys.reduce((a, b) => (b.year > a.year ? b : a))
      if (oldest.year < newest.year) age = { oldest, newest }
    }
  }
  let forgotten: WRow | null = null
  if (inp.lastPlayedOf) for (const [id, v] of ranked) {
    const at = inp.lastPlayedOf(id)
    if (at > 0 && v >= 10 * 3600 && (!forgotten || at < forgotten.a)) forgotten = { game: id, a: at, b: v }
  }
  // only a gap of more than a year is worth a scene
  if (forgotten && inp.now - forgotten.a < 365 * DAY) forgotten = null
  const favs = (inp.favs ?? []).filter(id => known.has(id))
  const logged = new Set(inp.log.map(s => s.g))
  const idleIds = [...known.values()].filter(g => !per.has(g.id) && !logged.has(g.id)).map(g => g.id)
  const close: WRow[] = []
  for (const g of inp.trophies) {
    if (!known.has(g.game) || g.list.length < 5) continue
    const got = g.list.filter(t => t.earned).length
    if (got < g.list.length && got / g.list.length >= 0.6) close.push({ game: g.game, a: got, b: g.list.length })
  }
  close.sort((x, y) => y.a / y.b - x.a / x.b || y.b - x.b)
  const humanTop = ranked.slice(0, 3).map(([game, secs]) => ({ game, secs, h: humanOf(secs) })).filter(x => x.h) as Wrap['humanTop']
  return { stores, taste, age, forgotten, favs, idle: { n: idleIds.length, ids: idleIds.slice(0, 6) }, close: close.slice(0, 3), humanTop, recordedSince: log.reduce((m, s) => (m === 0 || s.start < m ? s.start : m), 0) }
}

/** All the numbers for one year, or null when there is nothing at all to say. `style` is added by the caller (it needs words). */
export function calcWrapped(inp: CalcIn): Wrap | null {
  if (inp.year === 0) return calcAllTime(inp)
  const { year, now } = inp
  const t0 = jan1(year), t1 = jan1(year + 1)
  const nDays = ymd(year, year + 1, 0, 1)
  const { known, log } = playable(inp)
  const sc = scan(year, log)
  const dated = sc.secs >= 1800
  const thin = !dated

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
  const ts = trophyScan(inp.trophies, known, skipOf(inp, known), t0, t1)
  const { tiers, finished } = ts
  const trN = ts.n, rarest = ts.rarest, troBest = ts.best, troLead = ts.lead

  // library: added to Obsydyn in the year; first played in the year
  const newGames = [...known.values()].filter(g => { const a = inp.seen[g.id] ?? 0; return a >= t0 && a < t1 }).map(g => g.id)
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
    yearSecs: [...known.keys()].reduce((n, id) => n + Math.max(sc.per.get(id)?.secs ?? 0, inp.yearPlay?.[id] ?? 0), 0),
    allSecs: [...lifeTotals(inp, known, log).values()].reduce((n, v) => n + v, 0),
    yearSince: inp.yearSince ?? 0,
    year, all: false, name: inp.name, dated, secs: sc.secs, sessions: sc.sessions, days: sc.days, allTime, lifetime,
    basis: dated ? 'dated' : yt ? 'year' : 'all', since: yt?.since ?? 0, until: yt?.until ?? 0, top, topAllTime: !dated && !yt, played,
    months: sc.months, bestMonth, monthsWithPlay, monthLead,
    longest: sc.longest, bestDayOfYear: bdi >= 0 ? { at: dayAt(bdi), secs: Math.min(DAY, sc.grid[bdi]) } : null, first: sc.first,
    parts: PARTS.map((p, i) => ({ key: p.key, secs: sc.parts[i] })), bestPart, hourOfDay: sc.hourOfDay, partLead,
    weekdays: sc.weekdays, bestDay, weekendShare, newGames, started, finished,
    tro: { n: trN, tiers, rarest, rare: ts.rare, bestDay: troBest, lead: troLead },
    streak: best >= 1 ? { best, from: dayAt(bFrom), to: dayAt(bTo), lead: streakLead } : { best: 0, from: 0, to: 0, lead: '' },
    grid: sc.grid, gridStart: t0,
    launchers: launchers.filter(l => l.secs >= 600), genres: genreKnown >= 0.5 && gm.size >= 2 ? genres : [],
    prev, style: null, sessionCount: log.length, comeback: null, discovery: null, peakHour: sc.hourOfDay.some(v => v >= 60) ? argmax(sc.hourOfDay) : -1, human: null, thin,
    troMonths: ts.months, troWeekdays: ts.weekdays, troHours: ts.hours, troFirst: ts.first, troLast: ts.last, troGames: ts.games.slice(0, 6),
    ...extras(inp, known, log, ts), cards: [],
  }
  w.human = humanOf(dated ? w.secs : w.allTime)
  if (dated) {
    w.comeback = findComeback(log, year, new Set(ranked.map(([id]) => id)))
    // the newest game that took hold: first played in this year, at least half an hour of it, the latest start
    let nd: WDiscovery | null = null
    for (const id of started) { const v = sc.per.get(id); const at = firstEver.get(id) ?? 0; if (v && v.secs >= 1800 && (!nd || at > nd.at)) nd = { game: id, at, secs: v.secs } }
    w.discovery = nd
  }
  return w
}

/**
 * The review of all the time so far. A launcher's total has no dates, so only totals are told (hours, top games, stores,
 * genres, trophies); of the dated log only the longest session is used. Per game the larger of the launcher's total and
 * what the log holds for it counts, so a game the log saw more of than its launcher is not shortchanged.
 */
export function calcAllTime(inp: CalcIn): Wrap | null {
  const { known, log } = playable(inp)
  const dated = new Map<string, number>()
  let longest: Wrap['longest'] = null
  for (const s of log) {
    dated.set(s.g, (dated.get(s.g) ?? 0) + s.secs)
    if (s.secs < DAY && (!longest || s.secs > longest.secs)) longest = { game: s.g, secs: s.secs, at: s.start, end: s.end }
  }
  const per = new Map<string, number>()
  for (const id of known.keys()) { const v = Math.max(inp.secs[id] ?? 0, dated.get(id) ?? 0); if (v >= 60) per.set(id, v) }
  const ranked = [...per.entries()].sort((a, b) => b[1] - a[1])
  const total = ranked.reduce((n, [, v]) => n + v, 0)
  const by = new Map<string, { secs: number; games: number; lead: string; leadSecs: number }>()
  for (const [id, v] of ranked) {
    const key = launcherOf(known.get(id)!.source)
    const rec = by.get(key) ?? { secs: 0, games: 0, lead: '', leadSecs: 0 }
    rec.secs += v; rec.games++
    if (v > rec.leadSecs) { rec.leadSecs = v; rec.lead = id }
    by.set(key, rec)
  }
  const launchers: WLauncher[] = [...by.entries()].map(([src, v]) => ({ src, secs: v.secs, games: v.games, sessions: 0, lead: v.lead, share: total ? Math.min(1, v.secs / total) : 0 })).sort((a, b) => b.secs - a.secs)
  const gm = new Map<string, { secs: number; lead: string; leadSecs: number }>()
  let gsum = 0
  for (const [id, v] of ranked) {
    const list = splitGenres(inp.genreOf(id) || '')
    if (!list.length) continue
    gsum += v
    for (const n of list) { const rec = gm.get(n) ?? { secs: 0, lead: '', leadSecs: 0 }; rec.secs += v; if (v > rec.leadSecs) { rec.leadSecs = v; rec.lead = id } gm.set(n, rec) }
  }
  const genres: WGenre[] = [...gm.entries()].map(([name, v]) => ({ name, secs: v.secs, share: gsum ? Math.min(1, v.secs / gsum) : 0, lead: v.lead })).sort((a, b) => b.secs - a.secs).slice(0, 3)
  const ts = trophyScan(inp.trophies, known, skipOf(inp, known), 0, Infinity)
  if (total < 60 && !ts.n) return null
  const w: Wrap = {
    year: 0, all: true, name: inp.name, dated: false, secs: 0, sessions: 0, days: 0, allTime: total, lifetime: total, basis: 'all', since: 0, until: 0,
    top: ranked.slice(0, 5).map(([id, v]) => ({ id, secs: v, sessions: 0 })), topAllTime: true, played: ranked.filter(([, v]) => v >= 300).length,
    months: Array(12).fill(0), bestMonth: -1, monthsWithPlay: 0, monthLead: Array(12).fill(''), longest, bestDayOfYear: null, first: null,
    parts: PARTS.map(p => ({ key: p.key, secs: 0 })), bestPart: -1, hourOfDay: Array(24).fill(0), partLead: '', weekdays: Array(7).fill(0), bestDay: -1, weekendShare: 0,
    newGames: [], started: [], finished: ts.finished, tro: { n: ts.n, tiers: ts.tiers, rarest: ts.rarest, rare: ts.rare, bestDay: ts.best, lead: ts.lead },
    streak: { best: 0, from: 0, to: 0, lead: '' }, grid: [], gridStart: 0,
    launchers: launchers.filter(l => l.secs >= 600), genres: gsum / Math.max(1, total) >= 0.5 && gm.size >= 2 ? genres : [],
    prev: null, style: null, sessionCount: log.length, comeback: null, discovery: null, peakHour: -1, human: humanOf(total), thin: false,
    troMonths: ts.months, troWeekdays: ts.weekdays, troHours: ts.hours, troFirst: ts.first, troLast: ts.last, troGames: ts.games.slice(0, 6),
    ...extras(inp, known, log, ts), cards: [],
  }
  return w
}

/** The order cards are dropped in when a year has more than fit: the first is the first to go. */
const DROP: CardId[] = ['m2', 'r3', 'p5', 'idle', 'favs', 'week', 'firsts', 'compare', 'age', 'forgotten', 'shelf', 'tgames', 'trhythm', 'launchers', 'genres', 'human', 'stores', 'taste', 'library', 'rank', 'comeback', 'rhythm', 'tfirst', 'close', 'streak']
export const MAX_CARDS = 40

/** The strongest months besides the best one (at least an hour each), as month numbers. */
export const otherMonths = (w: Wrap) => w.months.map((v, m) => [v, m]).filter(([v, m]) => m !== w.bestMonth && v >= 3600).sort((a, b) => b[0] - a[0]).slice(0, 2).map(x => x[1])

/** Which cards have real data behind them, in the order of the show. Everything that is only known as a total says so on its card. */
export function cardsOf(w: Wrap): CardId[] {
  const c: CardId[] = ['intro']
  const tm = w.troMonths.filter(v => v > 0).length
  if ((w.dated && w.secs >= 300) || (!w.dated && w.allTime >= 60)) c.push('hours')
  if (w.humanTop.length && !w.dated) c.push('human')
  if (w.dated && w.first && w.sessions >= 5) c.push('firsts')
  if (w.dated && w.monthsWithPlay >= 2) c.push('month')
  if (w.dated && w.monthsWithPlay >= 4) { const o = otherMonths(w); if (o.length >= 1) c.push('m1'); if (o.length >= 2) c.push('m2') }
  if (w.dated && w.sessions >= 5 && w.bestPart >= 0) c.push('rhythm')
  if (w.dated && w.sessions >= 8 && w.days >= 10 && w.bestDay >= 0) c.push('week')
  if ((w.dated || w.all) && w.longest && w.longest.secs >= 600) c.push('longest')
  if (w.dated && w.streak.best >= 2 && w.days >= 5) c.push('streak')
  if (w.prev) c.push('compare')
  if (w.comeback) c.push('comeback')
  if (w.newGames.length || w.started.length) c.push('library')
  if (!w.dated && w.stores.length >= 2 && w.stores.filter(x => x.secs >= 600).length >= 2) c.push('stores')
  if (!w.dated && w.taste.length >= 2) c.push('taste')
  if ((w.dated || w.all) && w.launchers.length >= 2) c.push('launchers')
  if ((w.dated || w.all) && w.genres.length >= 2) c.push('genres')
  if (w.top.length) c.push('top')
  // a game gets its own page only when there is more to tell than its hours: plays of its own, or trophies
  w.top.slice(0, 5).forEach((t, i) => { if (t.secs >= 1800 && (t.sessions > 0 || w.troGames.some(x => x.game === t.id))) c.push(('p' + (i + 1)) as CardId) })
  if (w.age) c.push('age')
  if (w.forgotten) c.push('forgotten')
  if (w.favs.length >= 2) c.push('favs')
  if (w.idle.n >= 3 && (w.allTime >= 3600 || w.dated)) c.push('idle')
  if (w.tro.n > 0) c.push('trophies')
  if (!w.all && w.tro.n >= 8 && tm >= 2) c.push('tmonth')
  if (!w.all && w.tro.n >= 10) c.push('trhythm')
  if (!w.all && w.troFirst && w.troLast && w.troFirst.at !== w.troLast.at && w.tro.n >= 4) c.push('tfirst')
  // with plenty of trophies each of the rarest gets a page; with fewer they share one shelf page
  const rareOwn = w.tro.n >= 25 ? w.tro.rare.slice(0, 3).filter(r => r.pct !== null) : []
  if (w.tro.rare.length >= 3 && rareOwn.length < 3) c.push('shelf')
  rareOwn.forEach((_, i) => c.push(('r' + (i + 1)) as CardId))
  if (!w.all && w.troGames.length >= 3) c.push('tgames')
  if (w.close.length) c.push('close')
  if (w.finished.length) c.push('done')
  if (w.style) c.push('style')
  c.push('final')
  for (const d of DROP) { if (c.length <= MAX_CARDS) break; const i = c.indexOf(d); if (i >= 0) c.splice(i, 1) }
  return c
}
