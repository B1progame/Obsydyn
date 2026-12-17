// The yearly baseline behind Obsydyn Wrapped. A launcher (Steam and others) keeps one lifetime total per game and no
// dates. So at the start of each year Obsydyn saves those totals ("wrap_base:<year>", per profile, with the time they
// were saved); a year's launcher hours are then the totals at its end minus the totals at its start. Pure maths, no
// app state, so it can be tested alone (app/tools/wrapbase.test.mjs).

export type Base = { at: number; secs: Record<string, number> }
export type Totals = {
  /** play seconds per game inside the year */
  secs: Record<string, number>
  /** Unix seconds: the first saved totals came after the first days of the year, so only the time since then is counted (0: from the start) */
  since: number
  /** Unix seconds: the totals closing a past year were saved well into the next year (0: at its start) */
  until: number
}

/** Totals saved up to this many days into a year still count as "the start of the year". */
export const GRACE_DAYS = 7
/** A late baseline needs at least this many days behind it before it says anything; before that the all-time numbers are the better answer. */
export const MIN_DAYS = 14
const DAY = 86400

export const baseKey = (year: number) => `wrap_base:${year}`
const jan1 = (year: number) => new Date(year, 0, 1).getTime() / 1000
const yearOf = (t: number) => new Date(t * 1000).getFullYear()

/** The saved totals of `year`, or null when there are none or they are not trustworthy (not valid, or saved on a clock that was in another year). */
export function parseBase(raw: string | undefined | null, year: number): Base | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw)
    const at = Number(o?.at)
    if (!Number.isFinite(at) || at <= 0 || yearOf(at) !== year || !o.secs || typeof o.secs !== 'object') return null
    const secs: Record<string, number> = {}
    for (const [id, v] of Object.entries(o.secs as Record<string, unknown>)) { const n = Number(v); if (Number.isFinite(n) && n > 0) secs[id] = Math.round(n) }
    return { at: Math.round(at), secs }
  } catch { return null }
}

/** The totals to save now: every game with time, whole seconds. */
export function makeBase(current: Record<string, number>, now: number): Base {
  const secs: Record<string, number> = {}
  for (const [id, v] of Object.entries(current)) if (Number.isFinite(v) && v > 0) secs[id] = Math.round(v)
  return { at: Math.round(now), secs }
}

/** The totals may be saved only once they include the launchers' hours, and belong to the profile that is active now. */
export const baseReady = (mergedFor: number, active: number) => active > 0 && mergedFor === active

/** Whether the totals of the year `now` is in still have to be saved. */
export const needsBase = (raw: string | undefined | null, now: number) => parseBase(raw, yearOf(now)) === null

/**
 * What the launchers added to their totals during `year`, per game, or null when that cannot be said (no saved totals
 * for the start, none for the end of a past year, a clock that went backwards, or a late start with too little time behind it).
 * A game missing at the start counts from zero (it was added later); a total that went down counts as nothing.
 */
export function yearlyTotals(year: number, now: number, current: Record<string, number>, baseOf: (year: number) => Base | null): Totals | null {
  const cy = yearOf(now)
  if (year > cy) return null
  const start = baseOf(year)
  if (!start) return null
  const end: Base | null = year === cy ? { at: now, secs: current } : baseOf(year + 1)
  if (!end || end.at <= start.at) return null
  const late = start.at >= jan1(year) + GRACE_DAYS * DAY
  if (late && end.at - start.at < MIN_DAYS * DAY) return null
  const secs: Record<string, number> = {}
  for (const [id, v] of Object.entries(end.secs)) {
    const d = (Number.isFinite(v) ? v : 0) - (start.secs[id] ?? 0)
    if (d > 0) secs[id] = d
  }
  const lateEnd = year < cy && end.at >= jan1(year + 1) + GRACE_DAYS * DAY
  return { secs, since: late ? start.at : 0, until: lateEnd ? end.at : 0 }
}
