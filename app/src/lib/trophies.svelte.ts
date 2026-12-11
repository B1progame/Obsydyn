// Trophies and play stats. Achievements come from Steam (read on this PC), Xbox (signed in, or OpenXBL) and
// RetroAchievements (emulated games); each one
// gets a trophy tier from how rare it is among all players, the way consoles grade them.
import { api, type GameTrophies, type Trophy } from './api'
import type { Game } from './types'
import { app, byId, gs, pid, pv, setG, gbool } from './state.svelte'

export type Tier = 'platinum' | 'gold' | 'silver' | 'bronze'
export const TIERS: Tier[] = ['platinum', 'gold', 'silver', 'bronze']
export const TIER_NAME: Record<Tier, string> = { platinum: 'Platinum', gold: 'Gold', silver: 'Silver', bronze: 'Bronze' }
const POINTS: Record<Tier, number> = { platinum: 300, gold: 90, silver: 30, bronze: 15 }

export const tro = $state({
  list: null as GameTrophies[] | null,
  loading: false,
  /** percent of players per achievement, by game id */
  rarity: {} as Record<string, Record<string, number>>,
  /** play sessions: game, seconds, ended at */
  sessions: [] as [string, number, number][],
  /** the game open in the trophy room */
  open: '' as string,
})

let loadedFor = -1
/** Reads achievements once, and again when the library changes. */
export async function loadTrophies(force = false) {
  if (tro.loading || (tro.list && !force && loadedFor === app.games.length)) return
  tro.loading = true
  loadedFor = app.games.length
  try {
    const ids = app.games.filter(g => g.source === 'steam').map(g => g.id)
    const steam = (await api.trophies(app.lang, ids)).filter(g => g.list.length)
    for (const g of steam) { try { const c = JSON.parse(gs('rar:' + g.appid, 'null')); if (c) tro.rarity[g.game] = c.p } catch {} }
    tro.list = [...steam, ...other()]
    loadRarity()
    loadOther(force)
  } catch { tro.list = [] }
  tro.loading = false
}

// rarity from Steam, a few games at a time, kept for a week
async function loadRarity() {
  if (app.offline || !tro.list) return
  const old = (g: GameTrophies) => { try { const c = JSON.parse(gs('rar:' + g.appid, 'null')); return !c || Date.now() - c.t > 7 * 86400000 } catch { return true } }
  const todo = tro.list.filter(g => (g.source ?? 'steam') === 'steam' && old(g))
  const next = async () => {
    const g = todo.shift(); if (!g) return
    try { const p = await api.trophyRarity(g.appid); if (Object.keys(p).length) { tro.rarity[g.game] = p; setG('rar:' + g.appid, JSON.stringify({ t: Date.now(), p })) } } catch {}
    await next()
  }
  await Promise.all([next(), next(), next()])
}

// ---- Xbox and RetroAchievements: fetched at most every 6 hours, kept between starts ----
const norm = (t: string) => t.toLowerCase().replace(/\(.*?\)|[^a-z0-9]/g, '')
/** A service's game that is also in the library takes the library game's id, so its art shows. */
function match(list: GameTrophies[]): GameTrophies[] {
  const by = new Map(app.games.map(g => [norm(g.title), g.id]))
  return list.map(g => {
    const id = by.get(norm(g.title ?? ''))
    if (g.rarity) tro.rarity[id ?? g.game] = g.rarity
    return id ? { ...g, game: id } : g
  })
}
const cached = (k: string): GameTrophies[] => { try { return JSON.parse(gs('trocache:' + k, 'null'))?.list ?? [] } catch { return [] } }
const other = () => match([...cached('xbox'), ...cached('retro')])
export const trophyAccounts = $state({ xbox: '', retro: '' })
async function loadOther(force: boolean) {
  if (app.offline) return
  const due = (k: string) => { try { return force || Date.now() - (JSON.parse(gs('trocache:' + k, 'null'))?.t ?? 0) > 6 * 3600000 } catch { return true } }
  const jobs: Promise<void>[] = []
  const key = gs('xbl_key')
  // Obsydyn's own Xbox sign-in first, an OpenXBL key otherwise
  const signedIn = due('xbox') && !!(await api.xboxAccount().catch(() => null))
  if ((signedIn || key) && due('xbox')) jobs.push((signedIn ? api.trophiesXboxLive() : api.trophiesXbox(key)).then(list => { setG('trocache:xbox', JSON.stringify({ t: Date.now(), list })); trophyAccounts.xbox = `${list.length} games` }).catch(e => { trophyAccounts.xbox = String(e) }))
  const [u, k] = [gs('ra_user'), gs('ra_key')]
  if (u && k && due('retro')) jobs.push(api.trophiesRetro(u, k).then(list => { setG('trocache:retro', JSON.stringify({ t: Date.now(), list })); trophyAccounts.retro = `${list.length} games` }).catch(e => { trophyAccounts.retro = String(e) }))
  if (!jobs.length) return
  await Promise.all(jobs)
  tro.list = [...(tro.list ?? []).filter(g => (g.source ?? 'steam') === 'steam'), ...other()]
}

// ---- the pop-up while playing: a Steam game's achievements read every 20 s, new ones shown ----
let watching = ''
export async function watchTrophies(g: Game) {
  if (g.source !== 'steam' || !g.native_id || !gbool('trophy_pop', true) || watching === g.id) return
  watching = g.id
  const appid = g.native_id ?? ''
  const got = new Set((await api.trophiesSteamGame(appid, app.lang).catch(() => [] as Trophy[])).filter(t => t.earned !== null).map(t => t.id))
  const queue: Trophy[] = []
  let showing = false
  const show = async () => {
    if (showing) return
    showing = true
    while (queue.length) {
      const t = queue.shift()!
      await api.trophyPop({ name: t.name, desc: t.desc, icon: t.icon, tier: t.id === '__platinum' ? 'platinum' : tierOf(g.id, t), game: g.title }).catch(() => {})
      await new Promise(r => setTimeout(r, 7000))
    }
    showing = false
  }
  const tick = async () => {
    if (!app.running.some(r => r.game === g.id)) { watching = ''; loadTrophies(true); return }
    const now = await api.trophiesSteamGame(appid, app.lang).catch(() => [] as Trophy[])
    for (const t of now) if (t.earned !== null && !got.has(t.id)) { got.add(t.id); queue.push(t) }
    // every achievement of the game: the platinum comes last
    if (now.length && now.every(t => t.earned !== null) && !got.has('__platinum')) { got.add('__platinum'); queue.push({ id: '__platinum', name: 'Platinum', desc: 'Every trophy of ' + g.title, hidden: false, icon: '', icon_gray: '', earned: 0 }) }
    if (queue.length) show()
    setTimeout(tick, 20000)
  }
  setTimeout(tick, 20000)
}

export async function loadSessions() {
  try { tro.sessions = await api.playSessions(pid()) } catch {}
}

export const rarityOf = (game: string, t: Trophy) => tro.rarity[game]?.[t.id] ?? null
export function tierOf(game: string, t: Trophy): Tier {
  const p = rarityOf(game, t)
  return p === null ? 'bronze' : p <= 10 ? 'gold' : p <= 35 ? 'silver' : 'bronze'
}
export const done = (g: GameTrophies) => g.list.filter(t => t.earned !== null).length
export const full = (g: GameTrophies) => g.list.length > 0 && done(g) === g.list.length
export const lastEarned = (g: GameTrophies) => Math.max(0, ...g.list.map(t => t.earned ?? 0))
export const titleOf = (g: GameTrophies) => byId(g.game)?.title ?? (g.title || 'Steam game ' + g.appid)

/** Earned trophies per tier, platinum being a game with every achievement. */
export function counts(list: GameTrophies[] | null): Record<Tier, number> {
  const c: Record<Tier, number> = { platinum: 0, gold: 0, silver: 0, bronze: 0 }
  for (const g of list ?? []) {
    if (full(g)) c.platinum++
    for (const t of g.list) if (t.earned !== null) c[tierOf(g.game, t)]++
  }
  return c
}

/** A trophy level from points: each level needs a little more than the one before. */
export function level(c: Record<Tier, number>) {
  const pts = TIERS.reduce((n, t) => n + c[t] * POINTS[t], 0)
  let lv = 1, need = 60, left = pts
  while (left >= need) { left -= need; lv++; need = Math.round(60 + lv * 25) }
  return { lv, pct: left / need, pts }
}

export function recentTrophies(n: number) {
  const all: { g: GameTrophies; t: Trophy }[] = []
  for (const g of tro.list ?? []) for (const t of g.list) if (t.earned) all.push({ g, t })
  return all.sort((a, b) => (b.t.earned ?? 0) - (a.t.earned ?? 0)).slice(0, n)
}

/** Games marked as completed by the person, plus every game with all its achievements. */
export function completed(): string[] {
  const marked = app.games.filter(g => pv('done:' + g.id) === 'true').map(g => g.id)
  const all = (tro.list ?? []).filter(full).map(g => g.game)
  return [...new Set([...marked, ...all])]
}
