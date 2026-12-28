// Button remapping, the part the interface needs: what a layout looks like, where it is saved and how
// it is applied to a pad that Obsydyn's own screens read. Games are remapped by the app (remap.rs).
import { pv, setP } from './state.svelte'

/** The buttons that can be moved, numbered like the web's standard gamepad. */
export const CTL = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'select', 'start', 'l3', 'r3', 'up', 'down', 'left', 'right'] as const
export type Ctl = (typeof CTL)[number]
/** from -> to: the button that is pressed, and what it does instead */
export type Layout = Partial<Record<Ctl, Ctl>>

const XBOX: Record<Ctl, string> = { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', lt: 'LT', rt: 'RT', select: 'View', start: 'Menu', l3: 'L3', r3: 'R3', up: 'Up', down: 'Down', left: 'Left', right: 'Right' }
const PS: Record<Ctl, string> = { a: 'Cross', b: 'Circle', x: 'Square', y: 'Triangle', lb: 'L1', rb: 'R1', lt: 'L2', rt: 'R2', select: 'Create', start: 'Options', l3: 'L3', r3: 'R3', up: 'Up', down: 'Down', left: 'Left', right: 'Right' }
export const nameOf = (c: Ctl, ps: boolean) => (ps ? PS : XBOX)[c]

/** The Nintendo arrangement: the right-hand buttons swap places. */
export const NINTENDO: Layout = { a: 'b', b: 'a', x: 'y', y: 'x' }

export function parseLayout(text: string): Layout {
  try {
    const v = JSON.parse(text)
    const out: Layout = {}
    if (v && typeof v === 'object') for (const [k, t] of Object.entries(v)) if ((CTL as readonly string[]).includes(k) && typeof t === 'string' && (CTL as readonly string[]).includes(t) && k !== t) out[k as Ctl] = t as Ctl
    return out
  } catch { return {} }
}
export const layoutText = (l: Layout) => JSON.stringify(l)
export const changes = (l: Layout) => (Object.entries(l) as [Ctl, Ctl][]).sort((a, b) => CTL.indexOf(a[0]) - CTL.indexOf(b[0]))

// ---- where it is saved: the profile's settings ----
/** `remap` is the profile's layout for everything; `remap:<game id>` is one game's own layout. */
export const globalKey = 'remap'
export const gameKey = (id: string) => 'remap:' + id
/** A game's own layout exists (even an empty one that says "no changes for this game"). */
export const hasOwn = (id: string) => pv(gameKey(id)) !== ''
export const globalLayout = () => parseLayout(pv(globalKey))
/** The layout that applies for a game: its own, else the profile's. */
export const layoutFor = (id?: string | null) => (id && hasOwn(id) ? parseLayout(pv(gameKey(id))) : globalLayout())
export const saveLayout = (id: string | null, l: Layout) => setP(id ? gameKey(id) : globalKey, Object.keys(l).length || id ? layoutText(l) : '')

// ---- applying it to a pad the interface reads ----
let cacheText = '', cacheMap: number[] = CTL.map((_, i) => i)
/** For each button index of the pad: the button index it acts as in Obsydyn's screens. */
export function indexMap(text: string): number[] {
  if (text === cacheText) return cacheMap
  const l = parseLayout(text)
  cacheText = text
  cacheMap = CTL.map((c, i) => { const t = l[c]; return t ? CTL.indexOf(t) : i })
  return cacheMap
}

/** The pad's pressed buttons as Obsydyn's screens should read them: a flag per button index. */
export function pressedMapped(pad: Gamepad, map: number[]): boolean[] {
  const out: boolean[] = Array(18).fill(false)
  for (let i = 0; i < 18; i++) if (pad.buttons[i]?.pressed) out[i < 16 ? map[i] : i] = true
  return out
}
/** Back to the profile's layout for this game. */
export const removeOwn = (id: string) => setP(gameKey(id), '')

// ---- before a loaded file replaces a layout, the old one is kept so it can be put back ----
export const backupKey = (scope: string) => (scope ? 'remapbak:' + scope : 'remapbak')
/** The stored text as it was, wrapped so that "there was none" can be put back too. */
export const backupText = (stored: string) => JSON.stringify({ was: stored })
export function readBackup(text: string): string | null {
  try { const v = JSON.parse(text); return typeof v?.was === 'string' ? v.was : null } catch { return null }
}
