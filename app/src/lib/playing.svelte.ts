// While a game runs: its own volume, the bedtime of a child's profile, and notices shown over the game.
import { api } from './api'
import { app, byId, gs, pid, pv, setG, setP, toast } from './state.svelte'
import type { Game } from './types'
import { keep, release, type Kept } from './volmem'

/** A notice over the running game, in the same small card as a trophy. */
export const notice = (name: string, desc = '') => api.trophyPop({ name, desc, icon: '', tier: 'notice', game: '' }).catch(() => {})

// ---- volume per game: the volume when the game closed is used next time; the old one comes back after ----
const kept: Kept[] = []
export async function volumeStart(g: Game) {
  if (!app.native || !gs('game_volume', 'true').startsWith('t')) return
  try {
    const a = await api.audioInfo()
    keep(kept, g.id, a.volume, app.running.map(r => r.game))
    const v = parseFloat(gs('vol:' + g.id, ''))
    if (!isNaN(v) && a.volume !== null && Math.abs(v - a.volume) > 0.01) await api.setVolume(v)
  } catch {}
}
export async function volumeEnd(id: string) {
  if (!app.native || !gs('game_volume', 'true').startsWith('t')) return
  try {
    const a = await api.audioInfo()
    const { own, back } = release(kept, id)
    // with a newer game still running the volume is that game's: it is not saved for this one
    if (own && a.volume !== null) await setG('vol:' + id, a.volume.toFixed(2))
    if (back !== null) await api.setVolume(back)
  } catch {}
}

// ---- bedtime and today's time: the app counts and decides (it knows the clock and what was played); this shows it ----
/** Today's numbers for the active profile, from the app. Minutes to bedtime are zero or less once it has started. */
export const fam = $state({ used: 0, limit: null as number | null, week: [] as (number | null)[], weekday: 0, bonus: 0, bedLeft: null as number | null, bedOk: false, mode: 'quit' })
export async function refreshFam() {
  try {
    const s = await api.familyStatus(pid())
    fam.used = s.used; fam.limit = s.limit; fam.week = s.week ?? []; fam.weekday = s.weekday ?? 0; fam.bonus = s.bonus; fam.bedLeft = s.bed_left; fam.bedOk = s.bed_ok; fam.mode = s.mode
    app.today = s.used
  } catch {}
}
/** Minutes until bedtime (zero or less once it has started), or null without one. */
export const toBedtime = () => fam.bedLeft
let told = ''
/** Called every 5 s while a game runs, after refreshFam. A calm card over the game 10 minutes and 1 minute before, then as the time limit says. */
export function bedtimeTick() {
  const left = fam.bedLeft
  const run = app.running[0]
  if (left === null || !run || fam.bedOk) return
  const stage = left > 10 ? 99 : left > 1 ? 10 : left > 0 ? 1 : 0
  if (stage === 99) return
  const key = pid() + ':' + new Date().toDateString() + ':' + stage
  if (told === key) return
  told = key
  if (stage === 10) { notice('Bedtime in 10 minutes', 'A good moment to find a save point'); toast('Bedtime in 10 minutes. A good moment to find a save point.', 8000, 'family') }
  else if (stage === 1) { notice('Bedtime in 1 minute', 'Save your game now'); toast('Bedtime in 1 minute. Save your game now.', 8000, 'family') }
  else {
    if (fam.mode === 'warn') { notice('It is bedtime', 'Good night'); return }
    notice('It is bedtime', 'The game closes now. Good night.')
    toast('It is bedtime. Closing the game.', 6000, 'family')
    setTimeout(() => { if (app.running[0]) api.quitGame(app.running[0].game) }, 20000)
  }
}
/** Starting a game after bedtime needs the parent PIN, like going over the daily time. */
export const pastBedtime = () => fam.bedLeft !== null && fam.bedLeft <= 0 && !fam.bedOk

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
