// Library helpers: Backlog and Finished marks, metadata the person typed (kept apart from what a scan finds),
// notes, hidden games, and the rules behind automatic collections.
import { api } from './api'
import { steamIdOf } from './steamid'
import { app, byId, gs, pv, setG, setP, playSecs, toast } from './state.svelte'
import type { Game } from './types'

const json = <T>(s: string, d: T): T => { try { return JSON.parse(s) ?? d } catch { return d } }

// ---- Backlog and Finished ----
export type Status = '' | 'backlog' | 'finished'
export const statusOf = (id: string): Status => { const s = pv('status:' + id); return s === 'backlog' || s === 'finished' ? s : pv('done:' + id) === 'true' ? 'finished' : '' }
export async function setStatus(id: string, s: Status) {
  await setP('status:' + id, s)
  // the older "Completed" switch stays in step: it feeds the numbers under Home, Your play
  await setP('done:' + id, s === 'finished' ? 'true' : 'false')
}
const HOUR = 3600
/** A hint, never applied alone: a lot of play and then nothing for a while may be finished; a game never started is backlog. */
export function suggestion(g: Game): { status: Status; why: string } | null {
  if (statusOf(g.id) || !g.installed) return null
  const secs = playSecs(g)
  if (secs === 0) return { status: 'backlog', why: 'You have not played it yet' }
  if (secs >= 10 * HOUR && !app.recent.slice(0, 6).includes(g.id)) return { status: 'finished', why: 'You played it for a long time and have moved on' }
  return null
}

// ---- when a game first showed up ----
/** Games already there when this was first used are not "new": only later arrivals get a date. */
export async function stampSeen() {
  if (!app.games.length) return
  const m = json<Record<string, number>>(gs('seen', ''), {})
  const first = gs('seen', '') === ''
  let changed = false
  for (const g of app.games) if (!(g.id in m)) { m[g.id] = first ? 0 : Math.floor(Date.now() / 1000); changed = true }
  if (changed || first) await setG('seen', JSON.stringify(m))
}
// asked once per game by rules and Wrapped: the list is parsed once, not once per game
let seenRaw = '', seenMap: Record<string, number> = {}
export function seenAt(id: string) {
  const raw = gs('seen', '')
  if (raw !== seenRaw) { seenRaw = raw; seenMap = json<Record<string, number>>(raw, {}) }
  return seenMap[id] ?? 0
}

// ---- hidden games ----
export const hidden = () => new Set(json<string[]>(pv('hidden', '[]'), []))
export async function setHidden(ids: string[], on: boolean) {
  const h = hidden()
  for (const id of ids) on ? h.add(id) : h.delete(id)
  await setP('hidden', JSON.stringify([...h]))
}

// ---- notes ----
export const notesOf = (id: string) => json<string[]>(pv('notes:' + id, '[]'), []).filter(Boolean)
export async function setNotes(id: string, l: string[]) { await setP('notes:' + id, JSON.stringify(l)) }

// ---- metadata: what the person typed or fetched, apart from anything a scan writes ----
export type Meta = { genre: string; year: string; developer: string; description: string }
const NO: Meta = { genre: '', year: '', developer: '', description: '' }
export const metaOver = (id: string): Partial<Meta> => json(gs('meta:' + id, '{}'), {})
export const metaFetched = (id: string): Partial<Meta> => json(gs('metaf:' + id, '{}'), {})
/** Typed values win over fetched ones. */
export const metaOf = (id: string): Meta => ({ ...NO, ...metaFetched(id), ...Object.fromEntries(Object.entries(metaOver(id)).filter(([, v]) => v)) })
export async function setMeta(id: string, k: keyof Meta, v: string) {
  const o = metaOver(id)
  if (v.trim()) o[k] = v.trim(); else delete o[k]
  await setG('meta:' + id, Object.keys(o).length ? JSON.stringify(o) : '')
}
/** Steam's store page, for a Steam game or one Steam can find by name. Fills the fetched values only. */
export async function fetchMeta(g: Game): Promise<boolean> {
  if (app.offline) { toast('You are offline'); return false }
  try {
    const appid = await steamIdOf(g)
    if (!appid) { toast('Steam does not know this game'); return false }
    const d = await api.storeDetails(String(appid), 'us')
    const year = d.released.match(/(19|20)\d\d/)?.[0] ?? ''
    await setG('metaf:' + g.id, JSON.stringify({ genre: d.genres.join(', '), year, developer: d.developers.join(', '), description: d.about.replace(/<[^>]+>/g, '').slice(0, 400) }))
    return true
  } catch (e) { toast(String(e)); return false }
}

// ---- rules for automatic collections ----
export type Field = 'played_h' | 'last_days' | 'first_days' | 'status' | 'source' | 'year' | 'genre' | 'fav'
export type Op = 'gt' | 'lt' | 'is' | 'not'
export type Cond = { field: Field; op: Op; value: string }
export type Rule = { name: string; any: boolean; conds: Cond[] }
export const FIELDS: [Field, string][] = [['played_h', 'Hours played'], ['last_days', 'Days since last played'], ['first_days', 'Days since it arrived'], ['status', 'Mark'], ['source', 'Comes from'], ['year', 'Release year'], ['genre', 'Genre'], ['fav', 'Favorite']]
export const OPS: Record<Op, string> = { gt: 'is more than', lt: 'is less than', is: 'is', not: 'is not' }
const NUMERIC: Field[] = ['played_h', 'last_days', 'first_days', 'year']
export const opsFor = (f: Field): Op[] => (NUMERIC.includes(f) ? ['lt', 'gt', 'is'] : ['is', 'not'])
const GENRES = ['Action', 'Adventure', 'RPG', 'Strategy', 'Simulation', 'Sports', 'Racing', 'Puzzle', 'Indie', 'Shooter', 'Platformer']
const SOURCES = ['steam', 'epic', 'gog', 'minecraft_java', 'minecraft_bedrock', 'recomp', 'emulator', 'xbox', 'app', 'native', 'lutris', 'ubisoft']
export function valuesFor(f: Field): string[] {
  switch (f) {
    case 'played_h': return ['0', '1', '2', '5', '10', '20', '50', '100']
    case 'last_days': return ['7', '14', '30', '90', '180', '365']
    case 'first_days': return ['1', '7', '14', '30', '90']
    case 'status': return ['backlog', 'finished', 'none']
    case 'source': return SOURCES
    case 'year': return Array.from({ length: 28 }, (_, i) => String(1999 + i))
    case 'genre': return GENRES
    case 'fav': return ['yes', 'no']
  }
}
export const defaultCond = (f: Field = 'played_h'): Cond => ({ field: f, op: opsFor(f)[0], value: valuesFor(f)[f === 'year' ? 21 : 0] })

const num = (op: Op, a: number, b: number) => (op === 'gt' ? a > b : op === 'lt' ? a < b : a === b)
export function matches(g: Game, c: Cond, favs: Set<string>): boolean {
  const now = Date.now() / 1000
  switch (c.field) {
    case 'played_h': return num(c.op, playSecs(g) / HOUR, +c.value)
    case 'last_days': { const at = lastPlayedAt(g.id); return at ? num(c.op, (now - at) / 86400, +c.value) : c.op === 'gt' }
    case 'first_days': { const at = seenAt(g.id); return at ? num(c.op, (now - at) / 86400, +c.value) : false }
    case 'status': { const s = statusOf(g.id) || 'none'; return c.op === 'not' ? s !== c.value : s === c.value }
    case 'source': return c.op === 'not' ? g.source !== c.value : g.source === c.value
    case 'year': { const y = +metaOf(g.id).year; return y ? num(c.op, y, +c.value) : false }
    case 'genre': { const has = metaOf(g.id).genre.toLowerCase().includes(c.value.toLowerCase()); return c.op === 'not' ? !has : has }
    case 'fav': return favs.has(g.id) === (c.value === 'yes') === (c.op !== 'not')
  }
}
/** When the person last played here: the first time Obsydyn saw it in the recent row is not known, so only the row order is used. */
function lastPlayedAt(id: string): number {
  const i = app.recent.indexOf(id)
  const stamped = +gs('played_at:' + id, '0')
  return stamped || (i >= 0 ? Date.now() / 1000 - (i + 1) * 3600 : 0)
}
/** Called when a game closes, so "days since last played" is a real date. */
export function markPlayed(id: string) { void setG('played_at:' + id, String(Math.floor(Date.now() / 1000))) }

export const rules = (): Rule[] => json<Rule[]>(pv('rules', '[]'), [])
export async function saveRules(l: Rule[]) { await setP('rules', JSON.stringify(l)) }
export const inRule = (g: Game, r: Rule, favs: Set<string>) => (r.conds.length ? (r.any ? r.conds.some(c => matches(g, c, favs)) : r.conds.every(c => matches(g, c, favs))) : false)

export const PRESETS: Rule[] = [
  { name: 'Short games', any: false, conds: [{ field: 'played_h', op: 'gt', value: '0' }, { field: 'played_h', op: 'lt', value: '5' }] },
  { name: 'Never played', any: false, conds: [{ field: 'played_h', op: 'is', value: '0' }] },
  { name: 'From 2020', any: false, conds: [{ field: 'year', op: 'is', value: '2020' }] },
  { name: 'Installed this week', any: false, conds: [{ field: 'first_days', op: 'lt', value: '7' }] },
]

/** True while a game's own theme plays on Home; the calm background music waits meanwhile. */
export const gm = $state({ active: false })

export { byId }
