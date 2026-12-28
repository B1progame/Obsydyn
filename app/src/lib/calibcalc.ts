// The colour calibration's maths, pure: the same curves as src-tauri/src/calib.rs, the steps and the limits.
export interface Values { black: number; white: number; gamma: number[]; balance: number[]; sat: number }
export const identity = (): Values => ({ black: 0, white: 1, gamma: [1, 1, 1], balance: [1, 1, 1], sat: 1 })
const clamp = (v: number, lo: number, hi: number, d: number) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d
export const clampValues = (v: Values): Values => ({
  black: clamp(v.black, -0.04, 0.06, 0), white: clamp(v.white, 0.85, 1, 1),
  gamma: v.gamma.map(g => clamp(g, 0.7, 1.4, 1)), balance: v.balance.map(g => clamp(g, 0.85, 1, 1)), sat: clamp(v.sat, 0.8, 1.2, 1),
})
export function curve(v: Values, ch: number, x: number) {
  const c = clampValues(v)
  const top = c.white * c.balance[ch]
  let y = Math.min(1, Math.max(0, x)) ** c.gamma[ch]
  y = c.black >= 0 ? c.black + (1 - c.black) * y : Math.max(0, (y + c.black) / (1 + c.black))
  return Math.min(1, Math.max(0, y * top))
}
/** An 8-bit colour as the calibrated screen would show it (saturation first, in linear light). */
export function corrected(v: Values, rgb: number[]): string {
  const c = clampValues(v)
  const lin = rgb.map(x => (x / 255) ** 2.2)
  const l = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]
  const out = lin.map((x, i) => Math.round(curve(c, i, Math.min(1, Math.max(0, l + (x - l) * c.sat)) ** (1 / 2.2)) * 255))
  return `rgb(${out.join(',')})`
}

export const TARGETS = [1.8, 2.2, 2.4]
/** The grey that looks as bright as black and white stripes (half the light) tells the screen's gamma. */
export const measuredGamma = (level: number) => Math.log(0.5) / Math.log(clamp(level, 130, 230, 186) / 255)
export const correction = (level: number, target: number) => clamp(target / measuredGamma(level), 0.7, 1.4, 1)

/** Warmer takes blue (and a little green) away, cooler takes red; one channel always stays at full. */
export function shift(balance: number[], warm: number): number[] {
  const d = warm > 0 ? [1, 1 - 0.008 * warm, 1 - 0.02 * warm] : [1 + 0.02 * warm, 1 + 0.006 * warm, 1]
  const b = balance.map((x, i) => x * d[i])
  const top = Math.max(...b)
  return b.map(x => clamp(x / top, 0.85, 1, 1))
}

export type Step = 'intro' | 'edges' | 'black' | 'white' | 'gamma' | 'balance' | 'ramp' | 'saturation' | 'size' | 'motion' | 'end'
/** With no way to change the screen (or with HDR on) only the pictures that need no change remain. */
export const steps = (canApply: boolean, saturation: boolean, hdr: boolean): Step[] =>
  hdr ? ['intro', 'edges', 'size', 'motion'] :
  ['intro', 'edges', 'black', 'white', ...(canApply ? ['gamma', 'balance'] as Step[] : []), 'ramp', ...(saturation ? ['saturation'] as Step[] : []), 'size', 'motion', 'end']
