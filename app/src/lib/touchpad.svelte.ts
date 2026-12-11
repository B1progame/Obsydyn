// The PlayStation touchpad: where the fingers are (read by the app, the web view can't), and swipes
// that move the selection like the d-pad.
import { api } from './api'
import { app } from './state.svelte'

export const tp = $state({ kind: '' as '' | 'ds5' | 'ds4', points: [null, null] as ([number, number] | null)[] })

let started = false
/** Starts listening once; `move` steps the selection. */
export function initTouchpad(move: (d: 'left' | 'right' | 'up' | 'down') => void) {
  if (started) return
  started = true
  let from: [number, number] | null = null
  api.onPadTouch(t => {
    tp.kind = t.kind
    tp.points = t.points
    const p = t.points[0]
    if (!p) { from = null; return }
    if (!from || app.padTest) { from = p; return }
    // a swipe of a fifth of the pad across, or a third down, is one step; keep sliding for more
    const dx = p[0] - from[0], dy = p[1] - from[1]
    if (Math.abs(dx) > 0.2 && Math.abs(dx) > Math.abs(dy)) { move(dx > 0 ? 'right' : 'left'); from = p; app.input = 'pad' }
    else if (Math.abs(dy) > 0.33) { move(dy > 0 ? 'down' : 'up'); from = p; app.input = 'pad' }
  })
}
