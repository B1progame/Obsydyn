// Every controller the app can use, from every source, in ONE list.
//
// Two sources feed it: the web view's Gamepad API (`navigator.getGamepads()`: Xbox pads, most others, and
// PlayStation pads when the engine reads them) and the native reader (`pad-state` events from padin.rs:
// DualSense, DualSense Edge and DualShock 4 straight from their HID reports). The engine's reader goes deaf
// to a PlayStation pad over Bluetooth once the pad has switched to its long report, which Obsydyn's own
// reader causes by lighting the bar, so navigation, the controller test, the remap screen and the rest must
// not depend on the first source alone. Everything that wants a controller asks `getPads()`.
//
// One physical pad counts once: a native PlayStation pad is merged with the web view's PlayStation pad
// when there is one (a button counts when either source has it), and replaces it when that one is not
// in the standard layout (its buttons would be in the wrong places).
import { api, type PadNative, type PadBlockers } from './api'

const BUTTONS = 18
/** A native pad that has not reported for this long is gone (the reader also says so itself). */
const STALE = 3500
/** Index of a native pad no web pad belongs to (the web's own go from 0 to 3). */
export const NATIVE_INDEX = 100

export const isPsId = (id: string) => /054c|dualsense|dualshock|wireless controller|playstation/i.test(id)

type Src = 'web' | 'hid' | 'both'
export type MergedPad = Gamepad & { src: Src }

/** What the controller test shows: which way the input comes in. */
export const padsrc = $state({
  /** a PlayStation pad is being read directly */
  native: false,
  name: '',
  bt: false,
  /** the web view lists at least one pad */
  web: false,
  /** the last time each way delivered a press or a moved stick (performance.now(), 0: never) */
  lastNative: 0,
  lastWeb: 0,
  /** counts up when a native pad appears or goes, for things that wait for a change */
  rev: 0,
})

type Nat = { s: PadNative; at: number }
let nat: Nat | null = null
let version = 0
let started = false

/** Called when the native pad changes while nothing was seen for a while: nav.ts wakes its loop. */
export const padWake: { fn: (() => void) | null } = { fn: null }

const idle = (): PadNative['axes'] => [0, 0, 0, 0]
// over a running game (the bar) the window counts as in front before the desktop says so
const front = () => typeof document === 'undefined' || document.documentElement?.dataset.bar !== undefined || document.hasFocus()

function buttonOf(v: number, pressed: boolean): GamepadButton { return { pressed, touched: pressed, value: v } }

/** A native pad as a Gamepad in the standard layout. */
function fromNative(n: PadNative, now: number, index: number): MergedPad {
  const live = front()
  const buttons: GamepadButton[] = []
  for (let i = 0; i < BUTTONS; i++) {
    const on = live && (n.buttons & (1 << i)) !== 0
    buttons.push(buttonOf(i === 6 ? (live ? n.lt : 0) : i === 7 ? (live ? n.rt : 0) : on ? 1 : 0, on))
  }
  const a = live ? n.axes : idle()
  return { index, id: `${n.name} (STANDARD GAMEPAD Vendor: ${n.vendor.toString(16).padStart(4, '0')} Product: ${n.product.toString(16).padStart(4, '0')})`, connected: true, mapping: 'standard', timestamp: now, buttons, axes: [...a], hapticActuators: [], src: 'hid' } as unknown as MergedPad
}

/** The same physical pad seen by both sources: a press counts when either has it, a stick by the one that moved more. */
function both(web: Gamepad, n: PadNative, now: number): MergedPad {
  const nb = fromNative(n, now, web.index)
  const buttons: GamepadButton[] = []
  for (let i = 0; i < Math.max(BUTTONS, web.buttons.length); i++) {
    const w = web.buttons[i], x = nb.buttons[i]
    if (!x) { buttons.push(w); continue }
    if (!w) { buttons.push(x); continue }
    buttons.push(buttonOf(Math.max(w.value, x.value), w.pressed || x.pressed))
  }
  const axes = [0, 1, 2, 3].map(i => { const w = web.axes[i] ?? 0, x = nb.axes[i] ?? 0; return Math.abs(x) > Math.abs(w) ? x : w })
  const rest = web.axes.slice(4)
  return { index: web.index, id: web.id, connected: true, mapping: 'standard', timestamp: now, buttons, axes: [...axes, ...rest], hapticActuators: (web as any).hapticActuators ?? [], vibrationActuator: (web as any).vibrationActuator, src: 'both' } as unknown as MergedPad
}

/**
 * The merge itself, with its inputs given (so it can be tested): the web view's connected pads, the native
 * pad (or none), and the time. A native pad is used while it is connected and fresh.
 */
export function mergePads(web: Gamepad[], native: Nat | null, now: number): MergedPad[] {
  const w = web.map(p => Object.assign(p, { src: 'web' as Src }) as MergedPad)
  if (!native || !native.s.connected || now - native.at > STALE) return w
  const i = w.findIndex(p => isPsId(p.id))
  if (i < 0) return [...w, fromNative(native.s, now, NATIVE_INDEX)]
  const p = w[i]
  const out = [...w]
  // Over Bluetooth the engine reads the pad's other report shape wrongly (nothing, or buttons in the wrong places, stuck
  // ones included), so the native reader alone speaks for it; on a cable both are merged.
  out[i] = p.mapping === 'standard' && !native.s.bt ? both(p, native.s, now) : fromNative(native.s, now, p.index)
  return out
}

/** The native reader reported a moment ago (it repeats itself once a second while Obsydyn is in front). */
export const nativeFresh = () => !!nat && nat.s.connected && nat.at > floor && performance.now() - nat.at < 1500
let floor = 0
/** The game has the screen again: what the reader said until now (and the button being let go) no longer counts. */
export const nativeOver = () => { floor = performance.now() + 200 }

let cache: { at: number; ver: number; list: MergedPad[] } | null = null

/** Every connected controller, whichever way it is read. Cheap to call often (once per animation frame at most does the work). */
export function getPads(): MergedPad[] {
  const now = performance.now()
  if (cache && now - cache.at < 4 && cache.ver === version) return cache.list
  const web = [...(typeof navigator !== 'undefined' ? navigator.getGamepads?.() ?? [] : [])].filter((p): p is Gamepad => !!p && p.connected)
  if (!nat || !nat.s.connected || now - nat.at > STALE) { if (padsrc.native) { padsrc.native = false; padsrc.rev++ } }
  const list = mergePads(web, nat, now)
  const anyWeb = web.length !== 0
  if (anyWeb !== padsrc.web) padsrc.web = anyWeb
  if (web.some(p => p.buttons.some(b => b.pressed) || p.axes.some((v, i) => i < 4 && Math.abs(v) > 0.5))) padsrc.lastWeb = now
  cache = { at: now, ver: version, list }
  return list
}

/** The pad the person is most likely using: one with a button down, else the first. */
export const firstPad = () => { const l = getPads(); return l.find(p => p.buttons.some(b => b.pressed)) ?? l[0] }

/** One native state arrives (also the entry for tests and the mock: `window.__obsPadFeed`). */
export function feedNative(s: PadNative, now = performance.now()) {
  const before = nat
  const wasOn = !!before && before.s.connected
  const act = s.buttons !== 0 || s.axes.some(v => Math.abs(v) > 0.5) || s.lt > 0.3 || s.rt > 0.3
  nat = { s, at: now }
  version++
  if (s.connected !== wasOn || (s.connected && !padsrc.native)) {
    padsrc.native = s.connected; padsrc.name = s.connected ? s.name : ''; padsrc.bt = s.bt; padsrc.rev++
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('obs-pads'))
  }
  if (s.connected && act && front()) { padsrc.lastNative = now; padWake.fn?.() }
}

/** Starts listening to the native reader. Safe to call again. */
export function startPadSource() {
  if (started || typeof window === 'undefined') return
  started = true
  api.onPadState(s => feedNative(s)).catch(() => {})
  // behind another window nothing counts: a button held when the window lost the front must not stay pressed
  window.addEventListener('blur', () => { if (nat) { nat = { s: { ...nat.s, buttons: 0, axes: idle(), lt: 0, rt: 0 }, at: nat.at }; version++ } })
  window.addEventListener('focus', () => { if (nat) nat = { s: nat.s, at: performance.now() }; version++ })
  ;(window as any).__obsPadFeed = (s: Partial<PadNative>) => feedNative({ kind: 'ds5', name: 'DualSense Wireless Controller', vendor: 0x054c, product: 0x0ce6, bt: true, connected: true, buttons: 0, axes: idle(), lt: 0, rt: 0, ...s })
}

/** Programs that may be holding the controller, asked once (for the hint in the controller test). */
let blockers: Promise<PadBlockers> | null = null
export const padBlockers = () => (blockers ??= api.padBlockers().catch(() => ({ steam: false, ds4windows: false, hidhide: false, other: [] })))

/** Which way the pad's input comes in right now, for the one-line note in the controller test. */
export function sourceLabel(now = performance.now()): 'hid' | 'web' | 'both' | 'none' {
  const n = now - padsrc.lastNative < 4000, w = now - padsrc.lastWeb < 4000
  if (n && w) return 'both'
  if (n) return 'hid'
  if (w) return 'web'
  if (padsrc.native && !padsrc.web) return 'hid'
  if (padsrc.web && !padsrc.native) return 'web'
  return 'none'
}
