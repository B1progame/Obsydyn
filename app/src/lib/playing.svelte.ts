// While a game runs: its own volume, the bedtime of a child's profile, and notices shown over the game.
import { api } from './api'
import { app, byId, gs, pv, setG, setP, toast } from './state.svelte'
import type { Game } from './types'

/** A notice over the running game, in the same small card as a trophy. */
export const notice = (name: string, desc = '') => api.trophyPop({ name, desc, icon: '', tier: 'notice', game: '' }).catch(() => {})

// ---- volume per game: the volume when the game closed is used next time; the old one comes back after ----
let before: number | null = null
export async function volumeStart(g: Game) {
  if (!app.native || !gs('game_volume', 'true').startsWith('t')) return
  try {
    const a = await api.audioInfo()
    before = a.volume
    const v = parseFloat(gs('vol:' + g.id, ''))
    if (!isNaN(v) && a.volume !== null && Math.abs(v - a.volume) > 0.01) await api.setVolume(v)
  } catch {}
}
export async function volumeEnd(id: string) {
  if (!app.native || !gs('game_volume', 'true').startsWith('t')) return
  try {
    const a = await api.audioInfo()
    if (a.volume !== null) await setG('vol:' + id, a.volume.toFixed(2))
    if (before !== null && !app.running.length) { await api.setVolume(before); before = null }
  } catch {}
}

// ---- bedtime: a child's profile can have a time when games end for the day ----
/** Minutes until bedtime today (negative once it has passed), or null without one. */
export function toBedtime(): number | null {
  const b = pv('bedtime', 'off')
  if (b === 'off') return null
  const [h, m] = b.split(':').map(Number)
  const now = new Date()
  const mins = h * 60 + m - (now.getHours() * 60 + now.getMinutes())
  // after midnight and before 5 it still counts as past bedtime
  return now.getHours() < 5 ? -1 : mins
}
let told = ''
/** Called every 5 s while a game runs. Gentle notes at 15 and 5 minutes, then as the time limit says. */
export function bedtimeTick() {
  const left = toBedtime()
  const run = app.running[0]
  if (left === null || !run) return
  const key = new Date().toDateString() + ':' + (left > 10 ? 15 : left > 0 ? 5 : 0)
  if (left <= 15 && left > 10 && told !== key) { told = key; notice('Bedtime in 15 minutes', 'A good moment to find a save point'); toast('Bedtime in 15 minutes. A good moment to find a save point.', 8000) }
  else if (left <= 5 && left > 0 && told !== key) { told = key; notice('Bedtime in 5 minutes', 'Save your game now'); app.warn = { minutes: left } }
  else if (left <= 0 && told !== key) {
    told = key
    if (pv('limit_mode', 'quit') === 'warn') { notice('It is bedtime', 'Good night'); return }
    notice('It is bedtime', 'The game closes now. Good night.')
    toast('It is bedtime. Closing the game.', 6000)
    setTimeout(() => { if (app.running[0]) api.quitGame(app.running[0].game) }, 20000)
  }
}
/** Starting a game after bedtime needs the parent PIN, like going over the daily time. */
export const pastBedtime = () => { const l = toBedtime(); return l !== null && l <= 0 }

// ---- collections: the person's own groups of games ----
export type Collections = Record<string, string[]>
export const collections = (): Collections => { try { return JSON.parse(pv('collections', '{}')) } catch { return {} } }

export async function toggleIn(name: string, id: string) {
  const c = collections()
  const l = new Set(c[name] ?? [])
  l.has(id) ? l.delete(id) : l.add(id)
  c[name] = [...l]
  await setP('collections', JSON.stringify(c))
}
export async function addCollection(name: string, id?: string) {
  const n = name.trim().slice(0, 40)
  if (!n) return
  const c = collections()
  c[n] = [...new Set([...(c[n] ?? []), ...(id ? [id] : [])])]
  await setP('collections', JSON.stringify(c))
  toast(id ? `Added to ${n}` : `${n} created`)
}
export async function removeCollection(name: string) {
  const c = collections(); delete c[name]
  await setP('collections', JSON.stringify(c)); toast(`${name} removed`)
}

// ---- Party mode: only games for playing together on one screen ----
export const party = () => gs('party', 'false') === 'true'
export const isCouch = (g: Game) => (pv('couch:' + g.id) || gs('coopsteam:' + g.id)) === 'true' || g.coop
/** Steam says which games have local co-op; asked once per game and kept. */
export async function learnCouch() {
  if (!app.native || app.offline) return
  const todo = app.games.filter(g => g.source === 'steam' && g.native_id && gs('coopsteam:' + g.id) === '').slice(0, 40)
  if (!todo.length) return
  try {
    const r = await api.steamCouch(todo.map(g => g.native_id!))
    for (const g of todo) await setG('coopsteam:' + g.id, r.includes(g.native_id!) ? 'true' : 'false')
  } catch {}
}
export { byId }
