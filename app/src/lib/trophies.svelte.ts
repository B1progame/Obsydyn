// Trophies and play stats, from every place that keeps them, like Playnite's SuccessStory:
// Steam (read on this PC), Steam emulator saves and RPCS3 (files on this PC), Epic and Xbox (signed in),
// RetroAchievements (emulated games). A game none of them knows gets Obsydyn's own trophies for playing
// it. Each one gets a trophy tier from how rare it is among all players, the way consoles grade them.
import { api, type AccountData, type GameTrophies, type Trophy, type SaveFacts } from './api'
import { forPlayer } from './whose'
import type { Game } from './types'
import { app, byId, gs, pid, pv, setG, setP, gbool, pbool, toast } from './state.svelte'
import { tr } from './lang.svelte'
import { countedGames, isGame } from './wrapcalc'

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
  /** what each game's save files say (names, sizes and dates only, nothing is opened), by game id */
  facts: {} as Record<string, SaveFacts>,
})

let loadedFor = -1
// whose unlocks are shown (see whose.ts), read again when another profile is chosen
let spans: AccountData | null = null, spansFor: number | null = null
async function loadSpans() {
  const who = pid()
  if (who == null || who === spansFor) return
  spansFor = who
  const d = await api.accountData(who).catch(() => null)
  if (who !== pid()) return
  spans = d
  if (tro.list) { await loadSessions(); assemble() }
}
// what each source found, put together into tro.list
let steamList: GameTrophies[] = [], localList: GameTrophies[] = [], recompList: GameTrophies[] = [], onlineList: GameTrophies[] = []
function assemble() {
  // a service can list a game with no achievements at all: nothing to show for it
  const real = [...steamList, ...localList, ...recompList, ...other(), ...onlineList].filter(g => g.list.length).map(g => forPlayer(g, spans))
  // one list per game: the first source wins (Steam's own over an emulator save of the same game)
  const seen = new Set<string>(), list = real.filter(g => !seen.has(g.game) && !!seen.add(g.game))
  tro.list = [...list, ...own(new Set(list.filter(g => g.source !== 'online').map(g => g.game)))]
}
/** Reads achievements once, and again when the library changes. */
export async function loadTrophies(force = false) {
  if (force) spansFor = null
  await loadSpans()
  if (tro.loading || (tro.list && !force && loadedFor === app.games.length)) return
  tro.loading = true
  loadedFor = app.games.length
  try {
    const ids = app.games.filter(g => g.source === 'steam').map(g => g.id)
    steamList = match((await api.trophies(app.lang, ids)).filter(g => g.list.length))
    await loadSessions()
    for (const g of steamList) { try { const c = JSON.parse(gs('rar:' + g.appid, 'null')); if (c) tro.rarity[g.game] = c.p } catch {} }
    assemble()
    loadRarity()
    loadOther(force)
    loadLocal()
  } catch { tro.list = [] }
  tro.loading = false
}

// ---- files on this PC: Steam emulator saves and RPCS3, read on every load (they change while playing) ----
async function loadLocal() {
  const rpcs3 = app.games.map(g => g.exe ?? '').filter(e => /rpcs3/i.test(e))
  try {
    localList = match(await api.trophiesLocal(app.lang, gs('steam_key'), steamList.map(g => g.appid), rpcs3))
    assemble()
  } catch {}
  loadRecomp()
}

// recompiled PlayStation games write their earned trophies to a _trophy folder next to the game
async function loadRecomp() {
  const dirs = app.games.filter(g => g.exe && g.source !== 'app' && g.source !== 'steam').map(g => [g.id, g.title, (g.exe ?? '').replace(/[\\/][^\\/]*$/, '')] as [string, string, string])
  try { recompList = match(await api.trophiesRecomp(dirs)); assemble() } catch {}
  loadOnline()
}

// the real list of a game nothing on this PC lists (names, pictures, rarity from Steam's public data): shown as "not tracked"
async function loadOnline() {
  if (app.offline) return
  const have = new Set([...steamList, ...localList, ...recompList, ...other()].filter(g => g.list.length).map(g => g.game))
  const games = app.games.filter(g => g.source !== 'app' && !have.has(g.id)).map(g => [g.id, g.title, g.source === 'steam' ? (g.native_id ?? '') : ''] as [string, string, string])
  if (!games.length) return
  try { onlineList = match(await api.trophiesOnline(app.lang, games)); assemble() } catch {}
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
// Minecraft goes by other names in the library: Xbox's "Minecraft for Windows" is the Bedrock game,
// Java's own worlds belong to the launcher that starts them
const MC_BEDROCK = new Set(['minecraft', 'minecraftforwindows', 'minecraftforwindows10', 'minecraftwindows10edition', 'minecraftbedrock', 'minecraftbedrockedition'])
function alias(t: string): string | undefined {
  const n = norm(t)
  if (MC_BEDROCK.has(n)) return app.games.find(g => g.source === 'minecraft_bedrock')?.id
  if (n === 'minecraftjavaedition') return app.games.find(g => ['minecraftlauncher', 'minecraft', 'minecraftjavaedition', 'lunarclient'].includes(norm(g.title)))?.id
}
/** The library's GOG game with this GOG product id (Galaxy's own, goggame-*.info, or Heroic's). */
const gogId = (g: Game) => /^(?:gog|heroic:gog):(\d+)$/.exec(g.native_id ?? '')?.[1]
const gogGame = (pid: string) => app.games.find(g => gogId(g) === pid)
function match(list: GameTrophies[]): GameTrophies[] {
  const by = new Map(app.games.map(g => [norm(g.title), g.id]))
  return list.map(g => {
    // a Steam list belongs to the library game with the same Steam app id, else the one with its name
    const id = (g.source === 'steam' ? app.games.find(x => x.source === 'steam' && x.native_id === g.appid)?.id : g.source === 'gog' ? gogGame(g.appid)?.id : undefined) ?? by.get(norm(g.title ?? '')) ?? alias(g.title ?? '')
    if (g.rarity) tro.rarity[id ?? g.game] = g.rarity
    return id ? { ...g, game: id } : g
  })
}
const cached = (k: string): GameTrophies[] => { try { return JSON.parse(gs('trocache:' + k, 'null'))?.list ?? [] } catch { return [] } }
const other = () => match([...cached('epic'), ...cached('gog'), ...cached('xbox'), ...cached('retro')])
export const trophyAccounts = $state({ xbox: '', retro: '', epic: '', gog: '', epicIn: false, epicGames: 0 })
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
  // Epic: the games' namespaces, from the Epic launcher (egl:<namespace>:...) or Heroic (app name)
  const epic = app.games.flatMap(g => { const n = g.native_id ?? ''; return n.startsWith('egl:') ? [[g.id, n.split(':')[1]] as [string, string]] : g.source === 'epic' && n ? [[g.id, 'app:' + (n.split(':').pop() ?? n)] as [string, string]] : [] })
  // Epic: signed in, the earned ones too; not signed in, the public list of each game (shown as not tracked)
  trophyAccounts.epicGames = epic.length
  trophyAccounts.epicIn = !!(await api.epicAccount().catch(() => null))
  if (epic.length && due('epic')) jobs.push(api.trophiesEpic(epic, ({ de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', pt: 'pt-BR', 'pt-BR': 'pt-BR', pl: 'pl-PL', nl: 'nl-NL', tr: 'tr-TR' } as Record<string, string>)[app.lang] ?? 'en-US').then(list => { setG('trocache:epic', JSON.stringify({ t: Date.now(), list })); trophyAccounts.epic = `${list.length} games` }).catch(e => { trophyAccounts.epic = String(e) }))
  // GOG: Galaxy's own file when it is on this PC, GOG's list when signed in
  const gogGames = app.games.flatMap(g => { const p = gogId(g); return p ? [[g.id, p, g.title] as [string, string, string]] : [] })
  if (due('gog') && (await api.gogGalaxy().catch(() => false) || await api.gogAccount().catch(() => null))) jobs.push(api.trophiesGog(gogGames).then(list => { setG('trocache:gog', JSON.stringify({ t: Date.now(), list })); trophyAccounts.gog = `${list.length} games` }).catch(e => { trophyAccounts.gog = String(e) }))
  if (!jobs.length) return
  await Promise.all(jobs)
  assemble()
}

// ---- Obsydyn's own trophies: for every game no store or emulator gives achievements for ----
const OWN: [id: string, name: string, desc: string, rarity: number][] = [
  ['first', 'First steps', 'Start the game for the first time.', 95],
  ['hour', 'Settling in', 'Play for one hour.', 70],
  ['5h', 'Getting good', 'Play for 5 hours.', 45],
  ['20h', 'Dedicated', 'Play for 20 hours.', 25],
  ['50h', 'Devoted', 'Play for 50 hours.', 9],
  ['100h', 'Veteran', 'Play for 100 hours.', 4],
  ['long', 'Long session', 'Play for 2 hours in one go.', 40],
  ['marathon', 'Marathon', 'Play for 4 hours in one go.', 12],
  ['days', 'Regular', 'Play on 7 different days.', 30],
  ['back', 'Welcome back', 'Come back to it after a month away.', 20],
  ['visits5', 'Coming back', 'Play on 5 different occasions.', 55],
  ['visits25', 'Regular visitor', 'Play on 25 different occasions.', 15],
  ['streak', 'Three days running', 'Play on 3 days in a row.', 22],
  ['finished', 'Finished', 'Mark the game as completed.', 30],
  ['saves', 'Progress to keep', 'The game has saves of its own on this PC.', 65],
  ['bigsave', 'A save that grows', 'Its saves reach 10 files or 5 MB.', 25],
  ['backup', 'Safety net', 'Have a backup of its saves.', 20],
  ['journey', 'Long journey', 'Play until its saves are a week old and still changing.', 12],
]
export const OWN_SUFFIX = '#own'
const OWN_RARITY = Object.fromEntries(OWN.map(o => [o[0], o[3]]))
/** The drawn picture of each own trophy: a glyph and a short label (see TrophyArt). */
export const OWN_ART: Record<string, [glyph: string, label: string]> = {
  first: ['play', ''], hour: ['clock', '1h'], '5h': ['clock', '5h'], '20h': ['clock', '20h'], '50h': ['clock', '50h'], '100h': ['clock', '100h'],
  long: ['hourglass', '2h'], marathon: ['bolt', '4h'], days: ['calendar', '7'], back: ['back', ''],
  visits5: ['play', '5'], visits25: ['play', '25'], streak: ['calendar', '3'], finished: ['star', ''], saves: ['cube', ''], bigsave: ['cube', '10'], backup: ['cube', ''], journey: ['calendar', '7d'],
}
/** Minecraft's frame for an advancement, from the tier its type was given (challenge gold, goal silver). */
export const mcFrame = (tier: Tier): 'task' | 'goal' | 'challenge' => (tier === 'gold' ? 'challenge' : tier === 'silver' ? 'goal' : 'task')
const TIME_STEPS = [['hour', 1], ['5h', 5], ['20h', 20], ['50h', 50], ['100h', 100]] as const
/** Where each of a game's own trophies stands: how much there is, and how much it takes (for the game page). */
export function ownProgress(g: Game, live = 0): Record<string, [have: number, need: number]> {
  const ses = tro.sessions.filter(s => s[0] === g.id)
  const total = Math.max((app.own[g.id] ?? 0) + live, ses.reduce((n, s) => n + s[1], 0) + live)
  const days = [...new Set(ses.map(s => Math.floor(s[2] / 86400)))].sort((a, b) => a - b)
  let run = days.length ? 1 : 0, best = run
  for (let i = 1; i < days.length; i++) { run = days[i] === days[i - 1] + 1 ? run + 1 : 1; best = Math.max(best, run) }
  const f = tro.facts[g.id]
  const span = f && f.oldest_ms && f.newest_ms ? (f.newest_ms - f.oldest_ms) / 86400000 : 0
  const out: Record<string, [number, number]> = {
    first: [total > 0 ? 1 : 0, 1], long: [Math.min(2, Math.max(0, ...ses.map(s => s[1] / 3600), live / 3600)), 2], marathon: [Math.min(4, Math.max(0, ...ses.map(s => s[1] / 3600), live / 3600)), 4],
    days: [Math.min(7, days.length), 7], visits5: [Math.min(5, ses.length), 5], visits25: [Math.min(25, ses.length), 25], streak: [Math.min(3, best), 3],
    finished: [pv('done:' + g.id) === 'true' ? 1 : 0, 1], saves: [f ? 1 : 0, 1], bigsave: [f ? Math.min(1, Math.max(f.files / 10, f.bytes / 5_242_880)) : 0, 1], backup: [f && f.backups > 0 ? 1 : 0, 1], journey: [Math.min(7, Math.floor(span)), 7],
  }
  for (const [id, h] of TIME_STEPS) out[id] = [Math.min(h, total / 3600), h]
  return out
}
/** A game's own trophies from its play sessions and save files; `live` adds the session running right now. */
export function ownFor(g: Game, live = 0): Trophy[] {
  const ses = tro.sessions.filter(s => s[0] === g.id).sort((a, b) => a[2] - b[2])
  if (live > 0) ses.push([g.id, live, Math.floor(Date.now() / 1000)])
  const total = Math.max((app.own[g.id] ?? 0) + live, ses.reduce((n, s) => n + s[1], 0))
  if (!ses.length && total <= 0) return []
  const at: Record<string, number | null> = Object.fromEntries(OWN.map(o => [o[0], null]))
  const hit = (id: string, t: number) => { if (at[id] === null) at[id] = t }
  let sum = 0, prev = 0, run = 0, lastDay = -9
  const days = new Set<string>()
  ses.forEach(([, secs, end], n) => {
    const start = end - secs
    hit('first', start > 0 ? start : 0)
    if (prev && start - prev > 30 * 86400) hit('back', end)
    prev = end
    if (secs >= 2 * 3600) hit('long', end)
    if (secs >= 4 * 3600) hit('marathon', end)
    days.add(new Date(end * 1000).toDateString())
    if (days.size >= 7) hit('days', end)
    if (n + 1 >= 5) hit('visits5', end)
    if (n + 1 >= 25) hit('visits25', end)
    const day = Math.floor(end / 86400)
    if (day !== lastDay) { run = day === lastDay + 1 ? run + 1 : 1; lastDay = day }
    if (run >= 3) hit('streak', end)
    sum += secs
    for (const [id, h] of TIME_STEPS) if (sum >= h * 3600) hit(id, end)
  })
  // play time from before Obsydyn counted sessions (Steam's own): earned, the time unknown
  for (const [id, h] of TIME_STEPS) if (total >= h * 3600) hit(id, 0)
  if (total > 0) hit('first', 0)
  // what the game's save files say (names, sizes and dates only): earned, the time is the files' own
  const f = tro.facts[g.id]
  if (f) {
    const when = Math.floor(f.newest_ms / 1000)
    hit('saves', when)
    if (f.files >= 10 || f.bytes >= 5_242_880) hit('bigsave', when)
    if (f.backups > 0) hit('backup', when)
    if (f.oldest_ms && f.newest_ms - f.oldest_ms >= 7 * 86400000) hit('journey', when)
  }
  if (pv('done:' + g.id) === 'true') hit('finished', 0)
  return OWN.map(([id, name, desc]) => ({ id, name: tr(name), desc: tr(desc), hidden: false, icon: '', icon_gray: '', earned: at[id] }))
}
function own(taken: Set<string>): GameTrophies[] {
  if (!gbool('own_trophies', true)) return []
  // launcher apps (Modrinth, Discord, ...) are not games of their own: Minecraft's real list covers Modrinth
  return countedGames(app.games, id => app.own[id] ?? 0).filter(g => !taken.has(g.id)).flatMap(g => {
    const list = ownFor(g)
    if (!list.some(t => t.earned !== null)) return []
    // next to a real (untracked) list the play-time trophies are their own group
    const key = onlineList.some(o => o.game === g.id && o.list.length) ? g.id + OWN_SUFFIX : g.id
    tro.rarity[key] = OWN_RARITY
    return [{ game: key, appid: g.id, list, source: 'obsydyn' }]
  })
}

// ---- the pop-up while playing: a Steam game's achievements read every 20 s, new ones shown ----
let watching = ''
export async function watchTrophies(g: Game) {
  if (!gbool('trophy_pop', true) || watching === g.id) return
  // Steam games: Steam's achievements, read from its files. Any game without achievements of its own
  // (a Steam game without any too): Obsydyn's own. Other sources are not read while playing.
  const src0 = tro.list?.find(x => x.game === g.id)?.source ?? 'obsydyn'
  const src = src0 === 'online' ? 'obsydyn' : src0
  const steamGame = g.source === 'steam' && !!g.native_id
  if (!steamGame && src !== 'obsydyn') return
  watching = g.id
  const appid = g.native_id ?? ''
  const elapsed = () => app.running.find(r => r.game === g.id)?.elapsed_secs ?? 0
  const ownNow = (live: number) => { if (!gbool('own_trophies', true) || !isGame(g)) return []; if (!tro.rarity[g.id]) tro.rarity[g.id] = OWN_RARITY; return ownFor(g, live) }
  let steam = steamGame
  const read = async (live: number) => {
    if (steam) { const l = await api.trophiesSteamGame(appid, app.lang).catch(() => [] as Trophy[]); if (l.length) return forPlayer({ game: g.id, appid, list: l }, spans).list; if (src !== 'obsydyn') return l; steam = false }
    return ownNow(live)
  }
  // what was earned before this session started
  const got = new Set((await read(0)).filter(t => t.earned !== null).map(t => t.id))
  const queue: Trophy[] = []
  let showing = false
  const show = async () => {
    if (showing) return
    showing = true
    while (queue.length) {
      const t = queue.shift()!
      // a picture of the game at this moment, taken before the card appears so the card is not in it
      if (gbool('trophy_shot', true)) { const f = await api.captureMoment(g.title, t.name).catch(() => ''); if (f) await setG(momentKey(g.id, t.id), f) }
      // do not disturb: no card over the game, only a line in the notifications
      if (pbool('dnd')) { app.notes.unshift({ text: `${tr('Trophy')}: ${t.name} · ${g.title}`, at: Date.now() }); continue }
      await api.trophyPop({ name: t.name, desc: t.desc, icon: t.icon, tier: t.id === '__platinum' ? 'platinum' : tierOf(g.id, t), game: g.title }).catch(() => {})
      await new Promise(r => setTimeout(r, 7000))
    }
    showing = false
  }
  const tick = async () => {
    if (!app.running.some(r => r.game === g.id)) { watching = ''; loadTrophies(true); return }
    const now = await read(elapsed())
    for (const t of now) if (t.earned !== null && !got.has(t.id)) { got.add(t.id); queue.push(t) }
    // every achievement of the game: the platinum comes last
    if (steam && now.length && now.every(t => t.earned !== null) && !got.has('__platinum')) { got.add('__platinum'); queue.push({ id: '__platinum', name: 'Platinum', desc: 'Every trophy of ' + g.title, hidden: false, icon: '', icon_gray: '', earned: 0 }) }
    if (queue.length) show()
    setTimeout(tick, 20000)
  }
  setTimeout(tick, 20000)
}

export async function loadSessions() {
  try { tro.sessions = await api.playSessions(pid()) } catch {}
  try { tro.facts = Object.fromEntries(await api.savexFacts(app.games.filter(g => g.source !== 'app').map(g => g.id), pid() ?? 0)) } catch {}
}

export const rarityOf = (game: string, t: Trophy) => tro.rarity[game]?.[t.id] ?? null
export function tierOf(game: string, t: Trophy): Tier {
  if (t.tier) return t.tier
  const p = rarityOf(game, t)
  return p === null ? 'bronze' : p <= 10 ? 'gold' : p <= 35 ? 'silver' : 'bronze'
}
export const done = (g: GameTrophies) => g.list.filter(t => t.earned !== null).length
export const full = (g: GameTrophies) => g.list.length > 0 && done(g) === g.list.length
export const lastEarned = (g: GameTrophies) => Math.max(0, ...g.list.map(t => t.earned ?? 0))
/** Pictures to try for a game that is not in the library, best first: the service's own, then Steam's public art by app id. */
export function imagesOf(g: GameTrophies, tall = false): string[] {
  const st = /^\d+$/.test(g.appid) && (g.source ?? 'steam') === 'steam' ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/` : ''
  return [...(tall && st ? [st + 'library_600x900_2x.jpg'] : []), g.image ?? '', ...(st ? [st + 'header.jpg'] : [])].filter(Boolean)
}
export const titleOf = (g: GameTrophies) => g.game.endsWith(OWN_SUFFIX) ? (byId(g.appid)?.title ?? g.appid) + ' · ' + tr('Obsydyn trophies') : byId(g.game)?.title ?? (g.title || 'Steam game ' + g.appid)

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

// ---- moment cards: the picture of the game when a trophy was earned ----
export const momentKey = (game: string, id: string) => 'moment:' + game + ':' + id
export const momentOf = (game: string, id: string) => gs(momentKey(game, id), '')

// ---- showcase: up to six trophies pinned on the profile ----
export const SHOWCASE_MAX = 6
const pins = (): [string, string][] => { try { const v = JSON.parse(pv('showcase', '[]')); return Array.isArray(v) ? v.filter(x => Array.isArray(x) && x.length === 2) : [] } catch { return [] } }
export const isPinned = (game: string, id: string) => pins().some(p => p[0] === game && p[1] === id)
export function togglePin(game: string, id: string) {
  const all = pins()
  if (isPinned(game, id)) { setP('showcase', JSON.stringify(all.filter(p => !(p[0] === game && p[1] === id)))); return }
  if (all.length >= SHOWCASE_MAX) { toast(tr('Six trophies are pinned. Unpin one first.')); return }
  setP('showcase', JSON.stringify([...all, [game, id]]))
}
/** The pinned trophies that are still there, in the order they were pinned. */
export function showcase(): { g: GameTrophies; t: Trophy }[] {
  return pins().flatMap(([game, id]) => { const g = tro.list?.find(x => x.game === game); const t = g?.list.find(x => x.id === id); return g && t && t.earned !== null ? [{ g, t }] : [] })
}

// ---- the next easiest trophies: not earned yet, ordered by how many players have them ----
export function nextEasiest(n: number, game?: string): { g: GameTrophies; t: Trophy; pct: number }[] {
  const out: { g: GameTrophies; t: Trophy; pct: number }[] = []
  for (const g of tro.list ?? []) {
    if (game && g.game !== game) continue
    if (g.source === 'online') continue
    for (const t of g.list) { const p = rarityOf(g.game, t); if (t.earned === null && !t.hidden && p !== null) out.push({ g, t, pct: p }) }
  }
  return out.sort((a, b) => b.pct - a.pct).slice(0, n)
}

/** Linux: with "Keep recording in games" on, the recorder buffer runs while a game does, and stops after it. */
let clipWatch: ReturnType<typeof setInterval> | undefined
export function clipAuto() {
  if (app.platform !== 'linux' || !gbool('clip_auto', false) || clipWatch) return
  api.clipStart().catch(() => {})
  clipWatch = setInterval(() => { if (!app.running.length) { clearInterval(clipWatch); clipWatch = undefined; api.clipStop().catch(() => {}) } }, 15000)
}
