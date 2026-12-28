// The marks of the trim view. Pure.
export const STEP = 0.5
/** The shortest part that can be kept, in seconds (the app refuses less). */
export const MIN = 0.5

/** Moves one mark by `d` seconds without leaving the clip or crossing the other mark. */
export function nudge(which: 'from' | 'to', d: number, from: number, to: number, length: number) {
  return which === 'from' ? Math.max(0, Math.min(from + d, to - MIN)) : Math.min(length, Math.max(to + d, from + MIN))
}

/** 0:07.5 */
export function clock(secs: number) {
  const t = Math.round(Math.max(0, secs) * 10)
  return `${Math.floor(t / 600)}:${String(Math.floor(t / 10) % 60).padStart(2, '0')}.${t % 10}`
}
