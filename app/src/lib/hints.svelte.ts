// Which symbols the button hints show: those of the controller used LAST. Every hint is drawn by
// PadBtn.svelte; a sentence carries its buttons as [a], [b], [x], [y], [lb], [rb], [menu], [view], [guide].
import { isPsPad } from './padrule'

export type Family = 'xbox' | 'ps' | 'any'
export type Btn = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'menu' | 'view' | 'guide'

export const hintPad = $state({ family: 'xbox' as Family })

export const familyOf = (id: string): Family => (isPsPad(id) ? 'ps' : /045e|xbox|xinput/i.test(id) ? 'xbox' : 'any')

const last = new Map<number, number>()
let pressed = false

/** Called once a frame with the pads there are: a new press makes that pad's symbols the ones shown. */
export function notePads(pads: readonly (Gamepad | null)[]) {
  for (const p of pads) {
    if (!p) continue
    let now = 0
    p.buttons.forEach((b, i) => { if (b.pressed) now |= 1 << i })
    for (let i = 0; i < 2; i++) if (Math.abs(p.axes[i] ?? 0) > 0.6) now |= 1 << (24 + i * 2 + ((p.axes[i] ?? 0) > 0 ? 1 : 0))
    const before = last.get(p.index)
    if (now & ~(before ?? 0)) { pressed = true; hintPad.family = familyOf(p.id) } else if (before === undefined && !pressed) hintPad.family = familyOf(p.id)
    last.set(p.index, now)
  }
}

/** The key that does the same on a keyboard, where there is one. */
export const KEY_OF: Partial<Record<Btn, string>> = { a: 'Enter', b: 'Esc', x: 'Del', y: 'O', lb: 'Q', rb: 'E', guide: 'C' }

const PS_ID: Record<Btn, string> = { a: 'cross', b: 'circle', x: 'square', y: 'triangle', lb: 'l1', rb: 'r1', menu: 'options', view: 'create', guide: 'guide' }
const NAMES: Record<Btn, [string, string]> = { a: ['A', 'Cross'], b: ['B', 'Circle'], x: ['X', 'Square'], y: ['Y', 'Triangle'], lb: ['LB', 'L1'], rb: ['RB', 'R1'], menu: ['Menu', 'Options'], view: ['View', 'Create'], guide: ['Guide', 'PS'] }

/** The drawing for a button: set and id of public/glyphs.js. */
export const glyphOf = (family: Family, k: Btn) => ({ set: family, id: family === 'ps' ? PS_ID[k] : k })
/** The button's name, for screen readers. */
export const nameOf = (family: Family, k: Btn) => NAMES[k][family === 'ps' ? 1 : 0]
