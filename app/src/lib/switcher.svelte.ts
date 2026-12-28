// Switching player with the controller: hold both shoulder buttons, pick the player, enter the PIN with
// the D-pad. A game that is still running is closed cleanly first (asked in SwitchClose.svelte). Who may
// sign in, and with which PIN, is decided by the app (profile_sign_in), not here.
import { app, openOv, closeOv, hasOv, pid, pollNow } from './state.svelte'
import { api } from './api'
import { comboStep, comboProgress, newCombo, nextPlayer } from './switchcombo'
import type { TabId } from './types'

export const sw = $state({
  /** the hold ring: 0 to 1 */
  progress: 0,
  /** the player the "Who is playing" card puts the focus on, -1: the one that is signed in */
  focus: -1,
  /** the games that have to be closed before the switch, and how far that is */
  closing: null as null | { games: { game: string; title: string }[]; stage: 'ask' | 'closing' | 'stuck'; name: string },
})

const combo = newCombo()
let tabAt: TabId = app.tab
let pending: ((ok: boolean) => void) | null = null
let timer: ReturnType<typeof setInterval> | null = null

/** Called every frame with the state of the two shoulder buttons (nav.ts). */
export function watchSwitch(lb: boolean, rb: boolean, t: number) {
  // the first press of a hold steps a tab; the tab from before is put back when the switch opens
  if (!lb && !rb) tabAt = app.tab
  const el = document.activeElement
  const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
  const off = app.intro || app.padTest || typing || app.profiles.length < 2 || hasOv('who') || hasOv('switchclose') || hasOv('approve')
  if (off) { comboStep(combo, false, t); sw.progress = 0; return }
  if (comboStep(combo, lb && rb, t)) { app.tab = tabAt; quickSwitch() }
  sw.progress = comboProgress(combo, t)
}

/** Opens "Who is playing" with the focus on the next player. */
export function quickSwitch() {
  const n = nextPlayer(app.profiles.length, app.prof, 1)
  if (n < 0) return
  sw.focus = n
  sw.progress = 0
  openOv('who')
}

/** Before switching to this player: true when it can go on, false when the person decided to stay. */
export async function askSwitch(id: number | null | undefined): Promise<boolean> {
  if (id == null || id === pid() && !app.running.length) return true
  const plan = await api.playerSwitchPlan(id).catch(() => null)
  if (!plan?.blocked) return true
  sw.closing = { games: plan.running.map(r => ({ game: r.game, title: r.title })), stage: 'ask', name: app.profiles.find(p => p.id === id)?.name ?? '' }
  openOv('switchclose')
  return new Promise<boolean>(res => { pending = res })
}

function finish(ok: boolean) {
  if (timer) { clearInterval(timer); timer = null }
  sw.closing = null
  closeOv('switchclose')
  const p = pending; pending = null
  p?.(ok)
}
export const stay = () => finish(false)

/** Asks every running game to quit (the game gets to save), waits until they are gone, then lets the switch go on. */
export function closeGames() {
  const c = sw.closing
  if (!c) return
  c.stage = 'closing'
  for (const g of c.games) api.quitGame(g.game).catch(() => {})
  const t0 = Date.now()
  timer = setInterval(async () => {
    await pollNow().catch(() => {})
    if (!app.running.length) finish(true)
    else if (Date.now() - t0 > 25000 && sw.closing) sw.closing.stage = 'stuck'
  }, 700)
}
/** The game did not close by itself: end it. */
export function forceClose() {
  const c = sw.closing
  if (!c) return
  c.stage = 'closing'
  for (const g of c.games) api.forceQuit(g.game).catch(() => {})
}
