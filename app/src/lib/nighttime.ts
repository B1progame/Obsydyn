/** Is this minute of the day between the two full hours? The span may run over midnight. */
export function inNight(from: number, to: number, minute: number) {
  const a = from * 60, b = to * 60
  return a === b ? false : a < b ? minute >= a && minute < b : minute >= a || minute < b
}
/** Which evening a night belongs to: the early hours still count to the day before. */
export function nightId(from: number, to: number, minute: number, now: Date): string {
  const d = new Date(now)
  if (from > to && minute < to * 60) d.setDate(d.getDate() - 1)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}
