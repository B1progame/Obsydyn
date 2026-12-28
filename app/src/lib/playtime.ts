/** The one total of a game, in seconds: `counted` (the launcher's number or Obsydyn's own, the larger), or
 * Obsydyn's own count plus the hours typed in by hand, whichever is larger. A launcher also counts what was
 * started through Obsydyn, so the two are never added. */
export const shownSecs = (counted: number, own: number, prior: number) => Math.max(counted, own + Math.max(0, prior || 0))

/** A total as it is shown: whole hours without "0 minutes" behind them. `duration` is the app's own wording. */
export const hoursText = (secs: number, duration: (s: number) => string) => {
  const t = duration(secs)
  return secs >= 3600 && Math.floor((secs % 3600) / 60) === 0 ? t.replace(/\s+0\s+\S+$/, '') : t
}

/** A dated total per game as the launchers said it: [Unix time, seconds], oldest first. */
export type History = Record<string, [number, number][]>
type Played = { g: string; start: number; end: number; secs: number }

/** Local midnight of 1 January. */
const newYear = (year: number) => new Date(year, 0, 1).getTime() / 1000

/** Obsydyn's own seconds per game that fall into `year`. A play across New Year's midnight is split by where it lay. */
export function ownInYear(log: Played[], year: number) {
  const a = newYear(year), b = newYear(year + 1), out: Record<string, number> = {}
  for (const s of log) {
    const span = s.end - s.start
    const share = span > 0 ? Math.max(0, Math.min(s.end, b) - Math.max(s.start, a)) / span : s.end >= a && s.end < b ? 1 : 0
    if (share > 0) out[s.g] = (out[s.g] ?? 0) + s.secs * share
  }
  return out
}

/** What the launchers' totals grew by in `year`: from the last figure noted before it (or the first one ever),
 * to the last one noted within it. */
export function grownInYear(history: History, year: number) {
  const a = newYear(year), b = newYear(year + 1), out: Record<string, number> = {}
  for (const [g, list] of Object.entries(history)) {
    const before = list.filter(x => x[0] < a).pop() ?? list.find(x => x[0] < b)
    const last = list.filter(x => x[0] < b).pop()
    if (before && last && last[1] > before[1]) out[g] = last[1] - before[1]
  }
  return out
}

/** Play time of `year` per game: Obsydyn's dated plays or the launcher's growth, whichever is larger, never both. */
export function yearPlay(log: Played[], history: History, year: number) {
  const out: Record<string, number> = grownInYear(history, year)
  for (const [g, s] of Object.entries(ownInYear(log, year))) out[g] = Math.max(out[g] ?? 0, s)
  for (const g in out) out[g] = Math.round(out[g])
  return out
}

/** Since when `year` is known (Unix seconds), or 0 when it was from its first week on (or nothing is known). */
export function knownSince(log: Played[], noted: number, year: number) {
  const a = newYear(year)
  const first = Math.min(noted || Infinity, ...log.map(s => s.start).filter(t => t > 0))
  return Number.isFinite(first) && first > a + 7 * 86400 ? first : 0
}
