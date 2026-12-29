import { nightGain } from './night.svelte'
// Interface sounds: a quiet tick when focus moves, a soft chime on select, falling note on back. Fixed pitches, never random.
import { dndHolds } from './dnd.svelte'
import { pv } from './state.svelte'

type Kind = 'move' | 'select' | 'back' | 'open' | 'error'
let ctx: AudioContext | null = null
let lastMove = 0

type Pack = { wave: OscillatorType; gain: number; over?: number; notes: Record<Kind, [number, number, number][]> }
// [frequency Hz, start offset s, length s]. `over`: a quieter partial at that multiple, for bell and wood tones.
const SOUNDS: Record<string, Pack> = {
  soft: { wave: 'sine', gain: 1, notes: {
    move: [[1175, 0, 0.07]], select: [[784, 0, 0.12], [1175, 0.07, 0.2]], back: [[587, 0, 0.1], [440, 0.07, 0.16]],
    open: [[523, 0, 0.12], [784, 0.07, 0.14], [1047, 0.14, 0.24]], error: [[330, 0, 0.14], [294, 0.1, 0.2]],
  } },
  crisp: { wave: 'triangle', gain: 1, notes: {
    move: [[1760, 0, 0.035]], select: [[1319, 0, 0.06], [1760, 0.04, 0.1]], back: [[880, 0, 0.05], [660, 0.04, 0.08]],
    open: [[880, 0, 0.06], [1319, 0.05, 0.12]], error: [[392, 0, 0.08], [330, 0.07, 0.12]],
  } },
  // a small glass bell: long, clear tails
  glass: { wave: 'sine', gain: 0.8, over: 2.76, notes: {
    move: [[2093, 0, 0.12]], select: [[1568, 0, 0.3], [2349, 0.08, 0.4]], back: [[1397, 0, 0.2], [1047, 0.08, 0.3]],
    open: [[1047, 0, 0.3], [1568, 0.08, 0.35], [2093, 0.16, 0.5]], error: [[523, 0, 0.25], [494, 0.12, 0.3]],
  } },
  // soft wooden marimba taps
  wood: { wave: 'sine', gain: 1.2, over: 3.9, notes: {
    move: [[880, 0, 0.05]], select: [[659, 0, 0.09], [988, 0.06, 0.12]], back: [[523, 0, 0.08], [392, 0.06, 0.12]],
    open: [[392, 0, 0.09], [523, 0.06, 0.1], [784, 0.12, 0.16]], error: [[262, 0, 0.12], [247, 0.09, 0.16]],
  } },
  // warm and low, like a pad
  warm: { wave: 'sine', gain: 1.1, over: 2, notes: {
    move: [[659, 0, 0.09]], select: [[440, 0, 0.18], [659, 0.08, 0.26]], back: [[392, 0, 0.14], [294, 0.08, 0.22]],
    open: [[294, 0, 0.18], [440, 0.09, 0.2], [587, 0.18, 0.32]], error: [[220, 0, 0.2], [196, 0.12, 0.26]],
  } },
  // a quiet 8-bit console
  retro: { wave: 'square', gain: 0.35, notes: {
    move: [[1319, 0, 0.03]], select: [[988, 0, 0.05], [1319, 0.05, 0.08]], back: [[659, 0, 0.05], [494, 0.05, 0.08]],
    open: [[523, 0, 0.05], [659, 0.05, 0.05], [784, 0.1, 0.1]], error: [[196, 0, 0.08], [165, 0.08, 0.12]],
  } },
}

/** The packs in the order Settings offers them. */
export const SOUND_PACKS: [string, string][] = [['soft', 'Soft'], ['crisp', 'Crisp'], ['glass', 'Glass'], ['wood', 'Wood'], ['warm', 'Warm'], ['retro', 'Retro'], ['off', 'Off']]

let rest: ReturnType<typeof setTimeout> | undefined
export function sfx(kind: Kind) {
  if (dndHolds()) return
  const pack = pv('sound_pack', 'soft')
  const set = SOUNDS[pack]
  if (!set) return
  const level = parseFloat(pv('vol_ui', '0.6')) * parseFloat(pv('vol_main', '0.8')) * nightGain()
  if (level <= 0.01) return
  const now = performance.now()
  if (kind === 'move') { if (now - lastMove < 45) return; lastMove = now }
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    // asleep again after a while without a sound
    clearTimeout(rest); rest = setTimeout(() => ctx?.suspend().catch(() => {}), 20000)
    const c = ctx, t0 = c.currentTime
    const peak = (kind === 'move' ? 0.07 : 0.16) * level * set.gain
    const tone = (hz: number, at: number, len: number, vol: number, wave: OscillatorType) => {
      const o = c.createOscillator(), g = c.createGain()
      o.type = wave; o.frequency.value = hz
      g.gain.setValueAtTime(0, t0 + at); g.gain.linearRampToValueAtTime(vol, t0 + at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len)
      o.connect(g); g.connect(c.destination); o.start(t0 + at); o.stop(t0 + at + len + 0.02)
    }
    for (const [hz, at, len] of set.notes[kind]) {
      tone(hz, at, len, peak, set.wave)
      if (set.over) tone(hz * set.over, at, len * 0.45, peak * 0.22, 'sine')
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
