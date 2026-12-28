// Time codes: what the interface knows about the lock and the running time. The native core decides and
// enforces (kidtime.rs); this only shows it, asks for a code and warns before the time is up.
import { api, type KtView } from './api'
import { app, openOv, closeOv, hasOv, toast, playGame } from './state.svelte'
import { tr, tf } from './lang.svelte'
import { notice } from './playing.svelte'

export const kt = $state({ locked: false, session: null as KtView['session'], at: 0, parent: false, /** what ended the time of the browser or a program */ over: '' })

/** The browser and a child's programs (timeup.rs): the warnings games have, then the time-up screen. */
function timeUp(e: { what: 'warn' | 'up'; why: string; left: number; web: boolean }) {
  if (e.what === 'warn') {
    const bed = e.why === 'bedtime', last = e.left <= 60
    const title = tr(bed ? (last ? 'Bedtime in 1 minute' : 'Bedtime in 10 minutes') : last ? '1 minute left' : '5 minutes left today')
    notice(title, tr('Save your work now'))
    toast(title, 8000, 'family')
    return
  }
  if (e.why === 'locked' || e.why === 'code') { ktRefresh(); return }
  kt.over = e.why
  if (!hasOv('timeup') && !hasOv('kidlock')) openOv('timeup')
  notice(tr('Play time is over'), tr(e.web ? 'The browser was closed' : 'Save your work now'))
}

/** Reads the lock and the time from the core, and shows or hides the lock card. */
export async function ktRefresh() {
  try {
    const v = await api.ktState()
    kt.locked = v.here ?? v.locked; kt.session = v.session; kt.parent = v.parent; kt.at = Date.now()
    if (kt.locked && !hasOv('kidlock')) openOv('kidlock')
    else if (!kt.locked && hasOv('kidlock')) closeOv('kidlock')
  } catch {}
}

/** Seconds left of the running time (counted on from the last answer of the core), or null. */
export function ktLeft(): number | null {
  const s = kt.session
  if (!s || s.left === null) return null
  return Math.max(0, s.left - Math.floor((Date.now() - kt.at) / 1000))
}

export const minutesText = (secs: number) => {
  const m = Math.max(1, Math.round(secs / 60))
  return m >= 60 && m % 60 === 0 ? tf(m === 60 ? '{0} hour' : '{0} hours', m / 60) : m > 60 ? tf('{0} h {1} min', Math.floor(m / 60), m % 60) : tf('{0} minutes', m)
}

function warn(left: number) {
  const text = left <= 60 ? tr('1 minute left. Save your game now.') : tf('{0} minutes left. A good moment to find a save point.', Math.round(left / 60))
  notice(left <= 60 ? tr('1 minute left') : tf('{0} minutes left', Math.round(left / 60)), left <= 60 ? tr('The game closes soon') : tr('Time to find a save point'))
  toast(text, 8000, 'family')
}

let started = false
/** Called once at start. */
export function ktInit() {
  if (started) return
  started = true
  ktRefresh()
  api.onKid((what, left) => { if (what === 'warn') warn(left); else ktRefresh() })
  api.onTimeUp(timeUp)
  // the countdown on screen only needs the core every half minute
  setInterval(() => { if (kt.session || kt.locked) ktRefresh() }, 30000)
}

/** The child types a code (the card calls this). Starts the game right away when the code is for one. */
export async function ktUse(code: string) {
  const r = await api.ktRedeem(code)
  if (r.ok) {
    await ktRefresh()
    toast(tf('{0} of play time. Have fun.', minutesText(r.minutes * 60)), 4200, 'family')
    if (r.game) { const g = app.games.find(x => x.id === r.game); if (g) setTimeout(() => playGame(g), 200) }
  }
  return r
}
