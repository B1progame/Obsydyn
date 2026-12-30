// Start and boot: starting a game when the PC starts, coming back after sleep, the card when a game
// ends, handheld layout and touch, and the Quick Resume actions.
import { api } from './api'
import { raw, tf } from './lang.svelte'
import { app, gbool, gs, setG, openOv, closeOv, hasOv, byId, playGame, toast, pollNow, rescan, loadPlay } from './state.svelte'
import { appeared } from './drives'
import { goHome, focusEl, focusFirst, move } from './nav'
import type { Game } from './types'

export const st = $state({
  /** the "Starting X" card: the game and the seconds left */
  boot: null as null | { id: string; left: number },
  /** the short card after a game closed */
  ended: null as null | { title: string; mins: number; id?: string },
  /** the model name of a known handheld, or '' */
  model: '',
  battery: null as null | { pct: number; charging: boolean },
})

/** Handheld layout: on, off, or (default) on when this PC is a known handheld. */
export const handheld = () => { const m = gs('handheld', 'auto'); return m === 'on' || (m === 'auto' && !!st.model) }

// ---- start this game when the PC starts ----
export const bootGameId = () => gs('boot_game', '')
export async function setBootGame(g: Game, on: boolean) {
  await setG('boot_game', on ? g.id : '')
  // Obsydyn's own start entry must pass --boot, or it cannot tell a start with the PC from a normal one
  if (on && gbool('autostart') && app.native) api.setAutostart(true).catch(() => {})
  toast(on ? 'This game starts when the PC starts' : 'Nothing starts by itself any more')
  if (on && (await api.gameMode().catch(() => null))?.on) toast('Game Mode does not start apps by itself. Start Obsydyn from your Steam library.', 7000)
  else if (on && !gbool('autostart')) toast('Turn on "Start with the system" in Settings, Startup, so Obsydyn opens at boot', 7000)
}

let bootTimer: ReturnType<typeof setInterval> | undefined
// the start with the PC happens once; while the picker is up (a PIN) it waits for the sign-in
let bootWaiting = false, bootDone = false
export function bootAfterPick() {
  if (!bootWaiting) return
  bootWaiting = false
  maybeBootGame().catch(() => {})
}
export async function maybeBootGame() {
  if (!app.native || bootDone) return
  const flags = await api.startFlags().catch(() => ({ boot: false }))
  const id = bootGameId()
  const g = id ? byId(id) : undefined
  if (!flags.boot || !g || !g.installed || app.running.length) return
  if (hasOv('who')) { bootWaiting = true; return }
  if (hasOv('guide')) return
  bootDone = true
  startBootCard(g)
}
/** Also used by the preview to show the card. */
export function startBootCard(g: Game) {
  st.boot = { id: g.id, left: 5 }
  openOv('bootgame')
  clearInterval(bootTimer)
  bootTimer = setInterval(() => { if (!st.boot) return clearInterval(bootTimer); if (--st.boot.left <= 0) bootNow() }, 1000)
}
export function bootStay() { clearInterval(bootTimer); st.boot = null; closeOv('bootgame') }
export function bootNow() {
  const g = st.boot ? byId(st.boot.id) : undefined
  bootStay()
  if (g) playGame(g)
}

// ---- Quick Resume ----
/** One press: a game that still runs comes to the front, anything else starts. */
export async function resumeGame(g: Game) {
  if (app.running.some(r => r.game === g.id)) {
    const ok = app.native ? await api.focusGame(g.id).catch(() => false) : true
    toast(ok ? 'Back to ' + g.title : g.title + ' is running. Switch to its window.')
    return
  }
  playGame(g)
}

// ---- when a game closed ----
let endTimer: ReturnType<typeof setTimeout> | undefined
export function gameEnded(title: string, secs: number, id?: string) {
  st.ended = { title, mins: Math.max(1, Math.round(secs / 60)), id }
  clearTimeout(endTimer)
  endTimer = setTimeout(() => (st.ended = null), 7000)
  comeBack()
}
/** The game is gone, whatever way it went: Obsydyn is on the screen again. A launcher that closes a moment later can
 *  take the screen once more, so it is looked at a second time. */
export function comeBack() {
  if (!app.native || !gbool('return_front', true)) return
  api.bringToFront().catch(() => {})
  setTimeout(() => { if (!app.running.length && document.hidden) api.bringToFront().catch(() => {}) }, 1500)
}
export const endedText = () => (st.ended ? tf('Game ended, played {0} min', st.ended.mins) : '')

// ---- sleep ----
/** After sleep the picker asks who is playing, like at a start. A profile with a PIN has to enter it again: the
 *  core locks it. A running game is only interrupted for a PIN. */
async function lockAfterSleep() {
  const pin = await api.profileLock().catch(() => false)
  if (!pin && (gbool('auto_login', false) || app.running.length || !app.profiles.length || hasOv('guide'))) return
  if (pin) app.pinPending = true
  app.mustPick = true
  bootStay()
  for (const o of [...app.ov]) if (o !== 'kidlock') closeOv(o)
  openOv('who')
  loadPlay().catch(() => {})
  setTimeout(() => focusFirst(), 150)
}
async function onResume() {
  await lockAfterSleep()
  // a running game wakes by itself; Obsydyn only steps in when it is the thing on screen
  if (!app.running.length) {
    if (gs('wake', 'resume') === 'home') goHome()
    api.resumeFront().catch(() => {})
  }
  pollNow().catch(() => {})
  readBattery()
  // late: cards and second disks mount a while after waking
  rescanSoon(15000)
}

// ---- new and removed games without a restart ----
let rescanTimer: ReturnType<typeof setTimeout> | undefined
export function rescanSoon(ms: number) {
  if (!app.native || !gbool('scan_start', true)) return
  clearTimeout(rescanTimer)
  rescanTimer = setTimeout(() => { if (!app.running.length) rescan().catch(() => {}) }, ms)
}
let drives: string[] | null = null
/** A drive or SD card that appeared: only looked at while Obsydyn is in front. */
async function lookForDrives() {
  if (!app.native || !document.hasFocus()) return
  const now = (await api.driveList().catch(() => null))?.map(p => p.path)
  if (!now) return
  if (appeared(drives, now)) rescanSoon(4000)
  drives = now
}

async function readBattery() {
  if (!app.native) { const h = await api.handheldInfo().catch(() => null); st.battery = h?.battery ?? null; return }
  st.battery = await api.sysBattery().catch(() => null)
}

// ---- touch: a tap focuses, a swipe scrolls ----
function initTouch(k: () => number) {
  let t: { x: number; y: number; sx: number; sy: number; el: HTMLElement | null; done: number; moved: boolean } | null = null
  const scroller = (el: Element | null, axis: 'x' | 'y') => {
    for (let e = el as HTMLElement | null; e && e !== document.body; e = e.parentElement) {
      const o = getComputedStyle(e)[axis === 'x' ? 'overflowX' : 'overflowY']
      const more = axis === 'x' ? e.scrollWidth > e.clientWidth + 2 : e.scrollHeight > e.clientHeight + 2
      if (more && /auto|scroll|hidden/.test(o)) return e
    }
    return null
  }
  window.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch') return
    app.input = 'mouse'
    const el = (e.target as HTMLElement).closest?.('[data-f]') as HTMLElement | null
    if (el) focusEl(el)
    t = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, el: e.target as HTMLElement, done: 0, moved: false }
  }, true)
  window.addEventListener('pointermove', e => {
    if (!t || e.pointerType !== 'touch') return
    const dx = e.clientX - t.x, dy = e.clientY - t.y
    if (!t.moved && Math.hypot(e.clientX - t.sx, e.clientY - t.sy) < 10) return
    t.moved = true
    t.x = e.clientX; t.y = e.clientY
    const sy = scroller(t.el, 'y'), sx = scroller(t.el, 'x')
    if (Math.abs(dy) >= Math.abs(dx) && sy) sy.scrollTop -= dy / k()
    else if (sx) sx.scrollLeft -= dx / k()
    else if (Math.abs(dx) > Math.abs(dy)) {
      // a row that is not scrollable (Home's tiles): every step of a swipe moves the focus one place
      t.done += dx
      while (Math.abs(t.done) > 90) { move(t.done > 0 ? 'left' : 'right'); t.done -= Math.sign(t.done) * 90 }
    }
  }, true)
  const end = (e: PointerEvent) => {
    if (!t || e.pointerType !== 'touch') return
    const was = t.moved; t = null
    // a swipe is not a tap on whatever lay under the finger
    if (was) { const stop = (c: Event) => { c.stopPropagation(); c.preventDefault() }; window.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => window.removeEventListener('click', stop, true), 80) }
  }
  window.addEventListener('pointerup', end, true)
  window.addEventListener('pointercancel', end, true)
}

let started = false
export function initStart(scale: () => number) {
  if (started) return
  started = true
  api.onCloudNote(n => toast(tf({ folder: 'The cloud folder cannot be reached, so saves are not synced. The saves on this PC were not changed.', incomplete: '{0}: the cloud copy is not complete yet. The saves on this PC were not changed.', failed: '{0}: the saves were not synced with your cloud folder. The saves on this PC were not changed.', conflict: "{0}: this PC and your cloud folder hold different saves. Choose which to keep on the game's page." }[n.kind], raw(n.name)), 12000))
  api.onStartEvent(w => { if (w === 'resume') onResume(); else if (w === 'boot' && app.ready) maybeBootGame().catch(() => {}) })
  lookForDrives()
  setInterval(lookForDrives, 30000)
  api.handheldInfo().then(h => { st.model = h.model ?? ''; st.battery = h.battery }).catch(() => {})
  setInterval(() => { if (handheld() || st.battery) readBattery() }, 60000)
  initTouch(scale)
}
