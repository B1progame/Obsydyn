// Wallpapers that come from the project's folder on GitHub (src-tauri/src/wallnet.rs): plain pictures and live landscapes.
// Looked for every two hours while no game runs. A chosen one is kept as `gh:<id>` in the setting `wall`.
import { native } from './api'
import { app, pv, toast } from './state.svelte'
import { locale, tf } from './lang.svelte'
import { due, lookedAt } from './wallnetrule'

export type NetWall = { id: string; live: boolean; name: string; names: Record<string, string> }
type Looked = { new: number; all: number; newer_app: number; left?: number }

async function call<T>(cmd: string, args: Record<string, unknown>, mock: () => T | Promise<T>): Promise<T> {
  if (!native) return mock()
  return (await import('@tauri-apps/api/core')).invoke<T>(cmd, args)
}
// in the browser: whatever the page put there for a test
const mock = () => ((globalThis as any).__walls ?? { list: [], code: '', image: '' }) as { list: NetWall[]; code: string; image: string }
export const wallApi = {
  list: () => call<NetWall[]>('wallnet_list', {}, () => mock().list),
  look: () => call<Looked>('wallnet_look', {}, () => ({ new: 0, all: mock().list.length, newer_app: 0 })),
  image: (id: string, small: boolean) => call<string>('wallnet_image', { id, small }, () => mock().image),
  code: (id: string) => call<string>('wallnet_code', { id }, () => mock().code),
}

export const walls = $state({ list: [] as NetWall[], looking: false })
export const isNet = (wall: string) => wall.startsWith('gh:')
/** Which downloaded landscape to show: the chosen one, or a newer version of a built-in scene (same name on GitHub). */
export const netFor = (wall: string, scene: string) => (isNet(wall) ? wall.slice(3) : walls.list.some(w => w.id === 'live/' + scene) ? 'live/' + scene : '')
export const netName = (w: NetWall) => { const l = locale(); return w.names[l] ?? w.names[l.split('-')[0]] ?? w.name }

const KEY = 'obs-walls-at'
export async function look(asked = false) {
  if (walls.looking) return
  walls.looking = true
  try {
    const r = await wallApi.look()
    localStorage.setItem(KEY, String(lookedAt(Date.now(), r.left ?? 0)))
    walls.list = await wallApi.list()
    if (r.new) toast(r.new === 1 ? 'One new wallpaper is here' : tf('{0} new wallpapers are here', r.new))
    else if (asked) toast(r.newer_app ? 'There are more, for a newer version of Obsydyn' : 'No new wallpapers')
  } catch (e) { if (asked) toast(String(e), 5000) }
  walls.looking = false
}
/** Call once: shows what is here, and looks for more from time to time. */
export function initWalls() {
  wallApi.list().then(l => (walls.list = l)).catch(() => {})
  if (!native) return
  const maybe = () => { if (pv('wall_net', 'true') === 'true' && !app.running.length && navigator.onLine && due(localStorage.getItem(KEY), Date.now())) look() }
  setTimeout(maybe, 45000)
  setInterval(maybe, 1800000)
}
