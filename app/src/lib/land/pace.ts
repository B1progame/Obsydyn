// How finely and how often a live landscape is drawn. 2 is the best quality, 0 the lightest, -1 the drawn wallpaper instead.
type Quality = 0 | 1 | 2

/** Fewer pixels on weaker cards; more than 1440 lines are never drawn, nobody sees them behind the interface. */
export const lines = (q: Quality) => [720, 1080, 1440][q]
/** What to do after a picture took `ms`: keep going, take the next smaller step, or (-1) go back to the drawn wallpaper. */
export function judge(q: Quality, ms: number): Quality | -1 { if (ms > 120) return -1; return ms <= [22, 14, 12][q] ? q : ((q - 1) as Quality | -1) }
/** Every how many ticks of the calm clock a picture is drawn: 40 a second if that is cheap, otherwise 20. Linux has to be cheaper still. */
export const pace = (ms: number, linux = false) => (ms <= (linux ? 3 : 6) ? 1 : 2)

/** One slow moment must not cost the landscape for ever: what was measured counts for three days, then the best is tried again. */
export const KEEP = 3 * 86400000
export function recall(saved: string | null, now: number, best: Quality): Quality | -1 {
  const [q, at] = (saved ?? '').split('|').map(Number)
  return saved && [-1, 0, 1, 2].includes(q) && now - at >= 0 && now - at < KEEP ? (Math.min(q, best) as Quality | -1) : best
}
// Linux draws through more layers: it begins at the lightest step and goes up one only when that proved cheap.
const current = (saved: string | null, now: number) => { const age = now - Number((saved ?? '').split('|')[1]); return !!saved && age >= 0 && age < KEEP }
export const begin = (saved: string | null, now: number, linux: boolean): Quality | -1 => (!linux ? recall(saved, now, 2) : current(saved, now) ? recall(saved, now, 1) : 0)
/** What to remember after a first, careful Linux start that took `ms` at quality `q`; null: nothing to add. */
export const proven = (saved: string | null, now: number, linux: boolean, q: Quality, ms: number): Quality | null => (linux && q === 0 && !current(saved, now) ? (ms <= 6 ? 1 : 0) : null)
/** The scenes are built for 16:9. A wider screen sees the same width and less height, so the edge of a meadow never shows. */
export const view = (fov: number, aspect: number) => (aspect <= 16 / 9 ? fov : (Math.atan((Math.tan((fov * Math.PI) / 360) * 16) / 9 / aspect) * 360) / Math.PI)
