// The quick player switch: hold both shoulder buttons for a moment. Pure parts, so they can be tested.

/** How long both shoulder buttons are held before the switch opens. */
export const HOLD_MS = 900

export type Combo = { since: number | null; fired: boolean }
export const newCombo = (): Combo => ({ since: null, fired: false })

/**
 * One frame. `down` is whether both buttons are held now; returns true on the frame the hold is long
 * enough, once per hold (the buttons have to be let go before it can fire again).
 */
export function comboStep(c: Combo, down: boolean, t: number, hold = HOLD_MS): boolean {
  if (!down) { c.since = null; c.fired = false; return false }
  if (c.since === null) c.since = t
  if (!c.fired && t - c.since >= hold) { c.fired = true; return true }
  return false
}
/** How far the hold has come, 0 to 1 (for the ring that fills while the buttons are held). */
export const comboProgress = (c: Combo, t: number, hold = HOLD_MS) => (c.since === null || c.fired ? 0 : Math.min(1, (t - c.since) / hold))

/** The player after `cur` (or before, with dir -1), skipping the ones in `skip`. Wraps around. -1: nobody else. */
export function nextPlayer(count: number, cur: number, dir: 1 | -1 = 1, skip: (i: number) => boolean = () => false): number {
  for (let n = 1; n < count; n++) {
    const i = (((cur + dir * n) % count) + count) % count
    if (!skip(i)) return i
  }
  return -1
}
