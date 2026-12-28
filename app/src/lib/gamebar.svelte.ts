// The control center over a running game (gamebar.rs). A short PS press turns the window into a see-through
// layer above the game in which only the bar is drawn; PS or Circle puts it away and the game has the focus
// again. Anything else opened from the bar (Home, Settings, a game help page) brings Obsydyn itself.
import { tick, untrack } from 'svelte'
import { api } from './api'
import { getPads, nativeOver } from './padsrc.svelte'
import { app, closeOv, openOv, gs, setG, toast } from './state.svelte'
import { tr } from './lang.svelte'

export const gamebar = $state({ on: false, home: false })

/** Overlays that must not be stepped around by the bar. */
const LOCKS = ['startup', 'who', 'kidlock', 'kidcode', 'parentpin', 'padfull']

let base = new Set<string>()
let starting: unknown = null
let busy = false
let since = 0
let started = false

const mark = (on: boolean) => { if (on) document.documentElement.dataset.bar = ''; else delete document.documentElement.dataset.bar }
function off() { gamebar.on = false; gamebar.home = false; mark(false) }

/** The bar has only just opened: a press now is the one that opened it, seen again by a second reader (Steam
 * shows a PlayStation pad once more as an Xbox pad). */
export const barFresh = () => gamebar.on && (busy || Date.now() - since < 350)

/** The PS button was pressed in the game. */
export async function toggleBar() {
  if (barFresh()) return
  if (gamebar.on) { closeOv('control'); return }
  if (busy || !app.running.length || app.intro || app.ov.some(o => LOCKS.includes(o))) return
  busy = true
  base = new Set(app.ov)
  starting = app.launching
  gamebar.home = false
  gamebar.on = true; mark(true)
  openOv('control'); app.input = 'pad'
  await tick()
  // whatever the system does, a second later the bar can be put away again
  const r = await Promise.race([api.gameBarOpen().catch(() => 'no' as const), new Promise<'open'>(d => setTimeout(() => d('open'), 1500))])
  // a game that owns the whole screen: Obsydyn came to the front instead, the control center stays
  if (r !== 'open') { off(); if (r !== 'exclusive') closeOv('control') }
  since = Date.now(); busy = false
  settle()
}

/** Puts the window back once the bar is shut, or something else of Obsydyn's was opened from it. */
function settle() {
  if (!gamebar.on || busy) return
  const other = app.ov.some(o => o !== 'control' && !base.has(o)) || (!!app.launching && app.launching !== starting)
  const over = !app.running.length
  if (other || over || !app.ov.includes('control')) leaveBar(!(other || over || gamebar.home))
}

/** Waits until the press that closed the bar is let go. Windows tells only the window in front about most controllers: once
 * the game has the screen, Obsydyn would keep that button as held and stumble over it the next time the bar opens. */
async function letGo() {
  const until = performance.now() + 700
  while (performance.now() < until && getPads().some(p => p.buttons.some(b => b.pressed))) await new Promise(d => setTimeout(d, 10))
}
let leaving = false

/** Takes the bar away, back to the game or to Obsydyn's own window. */
export async function leaveBar(toGame: boolean) {
  if (!gamebar.on || leaving) return
  if (toGame) {
    leaving = true
    await letGo()
    leaving = false
    if (!gamebar.on) return
    // something else of Obsydyn's was opened meanwhile, or the game ended
    if (!app.running.length || app.ov.some(o => !base.has(o))) return settle()
  }
  if (!toGame) closeOv('control')
  await Promise.race([api.gameBarClose(toGame).catch(() => {}), new Promise(d => setTimeout(d, 1500))])
  if (toGame) nativeOver()
  off()
}

/** Windows opens its own Game Bar on the Xbox button too: said once, on the home screen, never changed by Obsydyn. */
function windowsBarHint() {
  if (app.platform !== 'windows' || app.intro || app.running.length || gs('ps_game', 'bar') === 'old' || gs('gamebar_hint', '') === '1') return
  if (!getPads().some(p => /xinput|xbox|045e/i.test(p.id))) return
  setG('gamebar_hint', '1')
  toast(tr('The Xbox button can also open the Windows Game Bar. To stop that, open Windows Settings, Gaming, Game Bar and turn off "Allow your controller to open Game Bar".'), 12000)
}

export function initGameBar() {
  if (started || typeof window === 'undefined') return
  started = true
  api.onPadEvent('obs-bar', () => { toggleBar() })
  window.addEventListener('gamepadconnected', () => setTimeout(windowsBarHint, 8000))
  setTimeout(windowsBarHint, 12000)
  // the app put the layer away by itself, because another window has the focus
  api.onPadEvent('obs-bar-gone', () => { if (gamebar.on) { nativeOver(); off(); closeOv('control') } })
  // another window was brought up over the bar: it does not stay on top of it
  window.addEventListener('blur', () => setTimeout(() => { if (gamebar.on && !busy && Date.now() - since > 600 && !document.hasFocus()) { closeOv('control') } }, 250))
  $effect.root(() => {
    // what the reader of the controller is needed for while a game runs
    $effect(() => {
      const keep = !!app.launching || app.ov.length > 0
      const bar = app.running.length > 0 && gs('ps_game', 'bar') !== 'old'
      api.gameBarWatch(keep, bar).catch(() => {})
    })
    $effect(() => {
      if (!gamebar.on) return
      app.ov.length; app.launching; app.running.length
      untrack(settle)
    })
  })
}
