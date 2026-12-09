// Interface sounds: a quiet tick when focus moves, a soft chime on select, falling note on back. Fixed pitches, never random.
import { pv } from './state.svelte'

type Kind = 'move' | 'select' | 'back' | 'open' | 'error'
let ctx: AudioContext | null = null
let lastMove = 0

const SOUNDS: Record<string, Record<Kind, [number, number, number][]>> = {
  // [frequency Hz, start offset s, length s]
  soft: {
    move: [[1175, 0, 0.07]], select: [[784, 0, 0.12], [1175, 0.07, 0.2]], back: [[587, 0, 0.1], [440, 0.07, 0.16]],
    open: [[523, 0, 0.12], [784, 0.07, 0.14], [1047, 0.14, 0.24]], error: [[330, 0, 0.14], [294, 0.1, 0.2]],
  },
  crisp: {
    move: [[1760, 0, 0.035]], select: [[1319, 0, 0.06], [1760, 0.04, 0.1]], back: [[880, 0, 0.05], [660, 0.04, 0.08]],
    open: [[880, 0, 0.06], [1319, 0.05, 0.12]], error: [[392, 0, 0.08], [330, 0.07, 0.12]],
  },
}

export function sfx(kind: Kind) {
  const pack = pv('sound_pack', 'soft')
  const set = SOUNDS[pack]
  if (!set) return
  const level = parseFloat(pv('vol_ui', '0.6')) * parseFloat(pv('vol_main', '0.8'))
  if (level <= 0.01) return
  const now = performance.now()
  if (kind === 'move') { if (now - lastMove < 45) return; lastMove = now }
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    const c = ctx, t0 = c.currentTime
    const peak = (kind === 'move' ? 0.07 : 0.16) * level
    for (const [hz, at, len] of set[kind]) {
      const o = c.createOscillator(), g = c.createGain()
      o.type = pack === 'crisp' ? 'triangle' : 'sine'; o.frequency.value = hz
      g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(peak, t0 + at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len)
      o.connect(g); g.connect(c.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.02)
    }
  } catch { /* audio not available */ }
}

/** Wire focus, click and keyboard feedback once. Call after the app has mounted. */
export function initSfx() {
  const isF = (e: Event) => (e.target as HTMLElement | null)?.closest?.('[data-f]') as HTMLElement | null
  let ready = false
  const arm = () => (ready = true)
  window.addEventListener('keydown', arm, { once: true, capture: true })
  window.addEventListener('pointerdown', arm, { once: true, capture: true })
  document.addEventListener('focusin', e => { if (ready && isF(e) && !(e.target as HTMLElement).matches('input,textarea')) sfx('move') }, true)
  document.addEventListener('click', e => { const el = isF(e); if (ready && el) sfx(el.classList.contains('danger') ? 'error' : 'select') }, true)
}
