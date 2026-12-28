// PIN questions: one overlay that asks, the app checks (hashed, with a lock after wrong tries).
import { api, type PinResult } from './api'
import { app, openOv, closeOv, toast, pid } from './state.svelte'
import { tr, tf } from './lang.svelte'

export const pinAsk = $state({ title: '', note: '', check: null as null | ((pin: string) => Promise<PinResult>), done: null as null | ((pin: string | null) => void) })

/** Extra time: the game to start again once time was added. */
export const extra = $state({ retry: null as import('./types').Game | null, again: null as null | (() => void) })

/** Is there a parent PIN at all? Without one nothing is asked. */
export const needsParent = () => app.profiles.some(p => p.kind.kind === 'full' && !!p.pin)

/** Asks for a PIN, checked by `check`. Resolves with the PIN, or null when cancelled. */
export function askPin(title: string, check: (pin: string) => Promise<PinResult>): Promise<string | null> {
  return new Promise(resolve => {
    pinAsk.title = title; pinAsk.note = ''; pinAsk.check = check
    pinAsk.done = v => { pinAsk.check = null; pinAsk.done = null; closeOv('parentpin'); resolve(v) }
    openOv('parentpin')
  })
}
/** The PIN of a parent of this child (no profile: of the PC admin or a parent), or '' when nobody who counts has a PIN.
 * The card names whose PIN it takes, so with two parents either one answers. */
export async function askParent(title = 'Parent PIN', profile: number | null = null): Promise<string | null> {
  let ask = { needs: needsParent(), names: [] as string[] }
  try { ask = await api.parentAsk(profile) } catch {}
  if (!ask.needs) return ''
  const pin = askPin(tr(title), p => api.parentCheck(p, profile))
  pinAsk.note = ask.names.length ? tf('PIN of {0}', ask.names.join(', ')) : ''
  return pin
}
/** The PIN of one profile. */
export const askOwn = (profile: number, title = 'Enter the PIN'): Promise<string | null> => askPin(title, p => api.pinCheck(profile, p))

/** "Try again in 40 seconds" for a locked PIN. */
export function lockText(r: PinResult) {
  if (r.locked <= 0) return ''
  return r.locked >= 90 ? tr('Too many tries. Try again in {0} minutes.').replace('{0}', String(Math.ceil(r.locked / 60))) : tr('Too many tries. Try again in {0} seconds.').replace('{0}', String(r.locked))
}

/** Changes a family setting (time limit, bedtime, age, child) of a profile: with a parent PIN set up, it asks first. */
export async function famSet(profile: number | null, key: string, value: string): Promise<boolean> {
  const pin = await askParent('Parent PIN', profile)
  if (pin === null) return false
  const r = await api.familySet(profile, key, value, pin || undefined)
  if (!r.ok) { toast(lockText(r) || 'Wrong PIN'); return false }
  if (profile === null) app.g[key] = value
  else if (profile === pid()) app.ps[key] = value
  return true
}
