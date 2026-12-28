// The couch: offers sleep after a while without input (never sleeps by itself), and after waking says
// what did not come back. Nothing here changes a power setting of the PC.
import { app, gs, openOv, toast } from './state.svelte'
import { api } from './api'
import { getPads } from './padsrc.svelte'
import { rows } from './dl.svelte'
import { tr, tf } from './lang.svelte'
import { idleDue, wokeUp, wakeProblems } from './couchcalc'

let lastActive = Date.now()
export const stillHere = () => (lastActive = Date.now())
/** When something was last pressed or moved. */
export const idleSince = () => lastActive

const padInUse = () => getPads().some(p => p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.5))
const playing = () => [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some(m => !m.paused && !m.muted && !m.loop)
const busy = () => !app.ready || app.running.length > 0 || app.ov.some(o => o === 'idlesleep' || o === 'guide' || o === 'wrapped') ||
  rows().some(r => r.state === 'active' || r.state === 'queued') || playing() || !document.hasFocus()

async function afterWake(hadPad: boolean, attempt = 0) {
  const net = await api.netInfo(false).catch(() => null)
  const found = wakeProblems({ online: !net || !!net.ssid || net.wired.connected, offlineMode: app.offline, hadPad, pad: getPads().length > 0 })
  if (!found.length) return
  // Wi-Fi and Bluetooth often need a while: look once more before saying anything
  if (!attempt) { setTimeout(() => afterWake(hadPad, 1), 15000); return }
  toast(tf('After waking there is {0}. Open Help in the control center.', found.map(f => tr(f)).join(', ')), 8000)
}

export function initCouch(): () => void {
  let before = Date.now(), hadPad = false
  stillHere()
  const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'obs-focus']
  for (const e of events) window.addEventListener(e, stillHere, { capture: true, passive: true })
  const t = setInterval(() => {
    const now = Date.now()
    if (wokeUp(before, now)) { stillHere(); const had = hadPad; setTimeout(() => afterWake(had), 8000) }
    before = now
    hadPad = getPads().length > 0
    if (padInUse()) lastActive = now
    if (app.running.length) lastActive = now
    if (idleDue(now, lastActive, Number(gs('idle_sleep', '0')), busy())) openOv('idlesleep')
  }, 500)
  return () => { clearInterval(t); for (const e of events) window.removeEventListener(e, stillHere, { capture: true }) }
}
