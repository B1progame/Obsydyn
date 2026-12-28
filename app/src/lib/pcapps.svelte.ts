// All apps: the programs of this PC and their pictures. The list comes from the app (Start menu, packaged apps);
// pictures are asked one by one, a few at a time, so a long list never blocks the window.
import { api, type PcAppView } from './api'
import { tr, tf, raw } from './lang.svelte'
import { toast, openOv, pid } from './state.svelte'
import { askParent, extra } from './parent.svelte'

export const apps = $state({ list: [] as PcAppView[], loaded: false, busy: false, failed: false })
const pics = $state<Record<string, string | null>>({})
const asked = new Set<string>()
const queue: string[] = []
let running = 0

async function pump() {
  while (running < 3 && queue.length) {
    const id = queue.shift()!
    running++
    api.appsIcon(id).then(u => { pics[id] = u }).catch(() => { pics[id] = null }).finally(() => { running--; pump() })
  }
}

/** A program's picture: undefined while it is still asked, null when it has none (the interface draws one). */
export function iconOf(id: string): string | null | undefined {
  if (!asked.has(id)) { asked.add(id); queue.push(id); pump() }
  return pics[id]
}

export async function loadApps(refresh = false) {
  if (apps.busy) return
  apps.busy = true
  try { apps.list = await api.appsList(refresh); apps.loaded = true; apps.failed = false } catch { apps.failed = true } finally { apps.busy = false }
}

/** Starts a program. A child's start can be refused by the family rules: then the same questions as for a game.
 * Returns '' when it started, else why not. */
export async function launchApp(id: string, name = '', pin?: string): Promise<string> {
  const r = await api.appsLaunch(id, pin)
  if (r.ok) { if (name) toast(tf('Opening {0}', raw(name)), 2600); return '' }
  toast(tr(r.message), 5000, 'family')
  if (r.status === 'limit') {
    extra.again = () => { launchApp(id, name).catch(e => toast(tr(String(e)), 4200)) }
    openOv('extra')
  } else if (r.status.startsWith('kid_')) (await import('./kidstate.svelte')).ktRefresh()
  else if (pin === undefined) {
    const p = await askParent('Parent PIN', pid())
    if (p) return launchApp(id, name, p)
  }
  return r.message
}

export async function setHidden(id: string, hidden: boolean) {
  await api.appsHide(id, hidden)
  apps.list = apps.list.map(a => (a.id === id ? { ...a, hidden } : a))
}

/** "2 h 44 min", "12 min", "under 1 min", "" for nothing. */
export function span(secs: number): string {
  if (secs <= 0) return ''
  const m = Math.round(secs / 60)
  if (m < 1) return tr('under 1 min')
  if (m < 60) return tf('{0} min', m)
  const h = Math.floor(m / 60), r = m % 60
  return r ? tf('{0} h {1} min', h, r) : tf('{0} h', h)
}

/** Short form for chart labels: "2.5 h", "40 min". */
export function shortSpan(secs: number): string {
  const m = Math.round(secs / 60)
  if (m < 1) return ''
  if (m < 60) return tf('{0} min', m)
  return tf('{0} h', (Math.round((m / 60) * 10) / 10).toString())
}

/** A colour from a name, so a program without a picture still has its own calm tile. */
export function tint(name: string): string {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const hue = h % 360
  return `linear-gradient(145deg, hsl(${hue} 42% 46%), hsl(${(hue + 38) % 360} 46% 30%))`
}
