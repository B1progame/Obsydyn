// "Hold instead of press": what one frame of a held confirm button should do.

export type Held = { t: number; n: number; el?: unknown }

/**
 * `hold` is how long the button has to stay down (ms), `el` what is focused now. Fires once per press.
 * When the focus moved under a held button, the wait starts again, so it never confirms something
 * the person has not watched filling.
 */
export function holdStep(h: Held, now: number, hold: number, el: unknown): 'wait' | 'fire' | 'restart' {
  if (!hold || h.n !== 0) return 'wait'
  if (h.el !== el) { h.el = el; h.t = now; return 'restart' }
  if (now - h.t < hold) return 'wait'
  h.n = 1
  return 'fire'
}
