// Do not disturb: held by hand, while a game runs, or on a schedule. The held notices wait in the bell list.
import { app, pbool, pv } from './state.svelte'

const clock = $state({ now: Date.now() })
let started = false
/** Keeps the schedule current; started once by the top bar. */
export function startDndClock() {
  if (started) return
  started = true
  setInterval(() => (clock.now = Date.now()), 20000)
}

const mins = (s: string, d: number) => { const [h, m] = s.split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : d }

/** Is the schedule in force right now? Works across midnight (22:00 to 07:00). */
export function inSchedule(from: string, to: string, at: Date): boolean {
  const f = mins(from, 1320), t = mins(to, 420), n = at.getHours() * 60 + at.getMinutes()
  if (f === t) return false
  return f < t ? n >= f && n < t : n >= f || n < t
}
export const dndScheduled = () => pbool('dnd_sched') && inSchedule(pv('dnd_from', '22:00'), pv('dnd_to', '07:00'), new Date(clock.now))
export const dndWhilePlaying = () => pbool('dnd_game') && app.running.length > 0
export const dndManual = () => pbool('dnd')
/** Any of the three is on: the moon shows. */
export const dndActive = () => dndManual() || dndWhilePlaying() || dndScheduled()

/** Should this notice (toast, pop-up card, interface sound) be held? Trophies are held only by the
 *  manual switch; the family's bedtime and time warnings are never held. */
export function dndHolds(kind = ''): boolean {
  if (kind === 'family') return false
  if (kind === 'ach' || kind === 'trophy') return dndManual()
  return dndActive()
}
