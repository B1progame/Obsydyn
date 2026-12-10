import { api, native } from './api'
import { demoGames } from './demo'
import type { CoreGame, Game, Profile, RunInfo, Scene, TabId } from './types'

export type Toast = { id: number; text: string; kind?: string }

export const app = $state({
  ready: false,
  lang: 'en' as 'en' | 'de',
  platform: 'windows' as 'windows' | 'linux',
  native,
  profiles: [] as Profile[],
  games: [] as Game[],
  g: {} as Record<string, string>,        // global settings
  ps: {} as Record<string, string>,       // settings of the active profile
  prof: 0,                                // index into profiles
  tab: 'home' as TabId,
  sel: '' as string,                      // selected game id on Home
  ov: [] as string[],                     // open overlays, last is on top
  toasts: [] as Toast[],
  notes: [] as { text: string; at: number }[],
  notesSeen: 0,
  running: [] as RunInfo[],
  launching: null as Game | null,
  optionsFor: null as Game | null,
  detailFor: null as Game | null,
  launcherFor: null as Game | null,
  /** step the guide opens at, e.g. 'pc' from Settings */
  guideAt: '',
  recent: [] as string[],                 // game ids, newest first, for the active profile
  secs: {} as Record<string, number>,     // seconds per game for the active profile
  settingsCat: 'look',
  findText: '',
  input: 'kbd' as 'kbd' | 'pad' | 'mouse',
  offline: false,
  dl: 62,
  cc: { edit: false },
  warn: null as null | { minutes: number },
  crash: null as null | { id: string; title: string },
  padOff: false,
  padTest: false,
  fps: 0,
  today: 0,
  signin: '' as string,
  intro: '' as '' | 'calm' | 'fast',
  upd: 'idle' as string,
  storeSel: null as import('./catalog').Card | null,
})

export const profile = () => app.profiles[app.prof]
export const pid = () => profile()?.id ?? 0
export const gs = (k: string, d = '') => app.g[k] ?? d
export const pv = (k: string, d = '') => app.ps[k] ?? d
export const gbool = (k: string, d = false) => (app.g[k] === undefined ? d : app.g[k] === 'true')
export const pbool = (k: string, d = false) => (app.ps[k] === undefined ? d : app.ps[k] === 'true')

export async function setG(k: string, v: string) {
  app.g[k] = v
  await api.settingsSet(null, k, v)
}
export async function setP(k: string, v: string) {
  app.ps[k] = v
  await api.settingsSet(pid(), k, v)
}

let tid = 0
export function toast(text: string, ms = 3600, kind = '') {
  const id = ++tid
  // one message per topic: a newer "Resolution ..." replaces the older one, and at most two stay on screen
  const topic = text.split(/[ d]/)[0]
  app.toasts = app.toasts.filter(t => t.text.split(/[ d]/)[0] !== topic).slice(-1)
  app.toasts.push({ id, text, kind })
  app.notes.unshift({ text, at: Date.now() }); if (app.notes.length > 40) app.notes.pop()
  setTimeout(() => { app.toasts = app.toasts.filter(t => t.id !== id) }, ms)
}

// ---- overlays ----
const returns: (HTMLElement | null)[] = []
export function openOv(name: string) {
  if (app.ov.includes(name)) return
  returns.push(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  app.ov.push(name)
}
export function closeOv(name: string) {
  const i = app.ov.indexOf(name)
  if (i < 0) return
  app.ov.splice(i, 1)
  const ret = returns.splice(i, 1)[0]
  setTimeout(() => { if (ret && ret.isConnected) ret.focus({ preventScroll: true }) }, 30)
}
export const hasOv = (n: string) => app.ov.includes(n)
export const topOv = () => app.ov[app.ov.length - 1]

// ---- games ----
const SCENES: Scene[] = ['peaks', 'forest', 'city', 'space', 'ocean', 'dunes', 'aurora']
const PALS: [string, string, string, string][] = [
  ['#07101a', '#1e3a5f', '#60a5fa', '#e0f2fe'], ['#0a0f06', '#35511a', '#a3e635', '#fef9c3'], ['#120804', '#5a1d0a', '#fb923c', '#fde68a'],
  ['#080616', '#2b1b66', '#8b5cf6', '#f0abfc'], ['#02101a', '#0a3d52', '#2dd4bf', '#ccfbf1'], ['#150a05', '#6b3410', '#f59e0b', '#fde68a'],
]
function hash(s: string) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
const SRC_LABEL: Record<string, string> = {
  xbox: 'Xbox', app: 'App',
  steam: 'Steam', epic: 'Epic Games', gog: 'GOG', minecraft_java: 'Minecraft Java', minecraft_bedrock: 'Minecraft Bedrock',
  recomp: 'PC port', emulator: 'Emulator', lutris: 'Lutris', native: 'Native',
}
export const srcLabel = (s: string) => SRC_LABEL[s] ?? s

export function decorate(c: CoreGame): Game {
  const h = hash(c.id)
  const launcher = c.native_id === 'app:modrinth' || c.native_id === 'app:lunar'
  const page = launcher ? 'launcher' : c.source === 'recomp' ? 'recomp' : c.source === 'emulator' ? 'emulator' : c.source.startsWith('minecraft') ? 'minecraft' : 'standard'
  // Steam's own library artwork needs no account; SteamGridDB fills in the rest (enrichArt)
  const st = c.source === 'steam' && c.native_id ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${c.native_id}/` : ''
  const cached = (() => { try { return JSON.parse(gs('art:' + c.id, '')) } catch { return null } })()
  const img = { ...(st ? { tile: st + 'library_600x900_2x.jpg', hero: st + 'library_hero.jpg', logo: st + 'logo.png' } : {}), ...(cached ?? {}) }
  return {
    ...c,
    sub: srcLabel(c.source),
    palette: PALS[h % PALS.length],
    scene: c.source.startsWith('minecraft') ? 'blocks' : SCENES[(h >> 3) % SCENES.length],
    seed: h % 9973,
    page,
    img,
    secs: 0,
    lastPlayed: '',
    guestFriendly: null,
    coop: false,
  }
}

export const byId = (id: string) => app.games.find(g => g.id === id)

export async function loadGames(real: CoreGame[]) {
  const list = real.map(decorate)
  if (gbool('demo')) list.push(...demoGames())
  app.games = list
  await loadPlay()
}

export async function loadPlay() {
  if (!profile()) { app.secs = {}; app.recent = []; return }
  app.secs = await api.playTimes(pid())
  app.recent = await api.topRow(pid())
  for (const g of app.games) {
    if (g.id.startsWith('demo:')) continue
    g.secs = 0
  }
  if (!app.sel || !byId(app.sel)) app.sel = app.recent[0] ?? app.games[0]?.id ?? ''
}

/** Seconds the active profile played a game, including the demo's starting values. */
export function playSecs(g: Game) {
  return (app.secs[g.id] ?? 0) + (g.id.startsWith('demo:') ? g.secs : 0)
}

/** Top row: latest played first, then the rest, limited by the profile's setting. */
export function topRow(): Game[] {
  const limit = Math.max(1, Math.min(20, parseInt(pv('top_row_limit', '9')) || 9))
  const hidden: string[] = JSON.parse(pv('no_strip', '[]'))
  const seen = new Set<string>()
  const out: Game[] = []
  const push = (g?: Game) => { if (g && g.installed && !seen.has(g.id) && !hidden.includes(g.id)) { seen.add(g.id); out.push(g) } }
  app.recent.forEach(id => push(byId(id)))
  app.games.forEach(push)
  return out.slice(0, limit)
}

export function lastPlayedText(g: Game) {
  const i = app.recent.indexOf(g.id)
  if (i === 0 && (app.secs[g.id] ?? 0) > 0) return 'Just now'
  if (g.lastPlayed) return g.lastPlayed
  return (app.secs[g.id] ?? 0) > 0 ? 'Recently' : ''
}

// ---- boot ----
export async function boot() {
  const b = await api.bootstrap()
  app.g = b.settings
  app.platform = b.platform
  app.lang = gs('lang', 'en') as 'en' | 'de'
  app.profiles = b.profiles
  if (b.profiles.length) {
    const want = parseInt(gs('last_profile', '-1'))
    const i = b.profiles.findIndex(p => p.id === want)
    app.prof = i >= 0 ? i : 0
    app.ps = await api.settingsGet(pid())
  }
  await loadGames(b.games)
  app.ready = true
  // find new and removed games in the background, then fetch artwork
  if ((window as any).__TAURI_INTERNALS__ && gbool('scan_start', true)) setTimeout(() => rescan().then(() => enrichArt()).catch(() => {}), 400)
  else enrichArt()
}

/** Artwork for real games that have none yet, cached per game. Without a key: Steam's covers for
 * games that are also sold on Steam (found by exact name). With the person's SteamGridDB key: that first. */
export async function enrichArt(force = false) {
  const key = gs('sgdb_key', '')
  let n = 0
  const own = new Set<string>()
  // artwork launchers on this PC already have (RecompLauncher's catalog): no lookup, no key. It is
  // made for that exact port, so it wins over a name search, which can find another game
  // ("Racing 8 DX Recomp" is Mario Kart 8 Deluxe, but SteamGridDB matched a different racing game).
  try {
    for (const [id, [tile, hero, logo]] of await api.localArt()) {
      const g = byId(id)
      const keep = Object.fromEntries(Object.entries({ tile, hero, logo }).filter(([, v]) => v)) as NonNullable<Game['img']>
      if (!g || !keep.tile) continue
      own.add(id)
      const json = JSON.stringify(keep)
      if (gs('art:' + id, '') === json) continue
      await setG('art:' + id, json); g.img = keep; n++
    }
  } catch {}
  for (const g of app.games) {
    if (g.id.startsWith('demo:') || own.has(g.id) || (g.source === 'steam' && !key)) continue
    if (!force && gs('art:' + g.id, '')) continue
    let keep: NonNullable<Game['img']> = {}
    if (key) {
      try {
        const a = await api.sgdbArt(key, g.title, g.source === 'steam' ? g.native_id : null)
        keep = Object.fromEntries(Object.entries(a).filter(([, v]) => v))
      } catch (e) { if (String(e).includes('not accepted')) { toast('The SteamGridDB key was not accepted'); return n } }
    }
    if (!keep.tile && g.source !== 'steam') {
      try {
        const id = await api.steamFind(g.title)
        if (id) { const st = `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/`; keep = { tile: st + 'library_600x900_2x.jpg', hero: st + 'library_hero.jpg', logo: st + 'logo.png', ...keep } }
      } catch {}
    }
    await setG('art:' + g.id, JSON.stringify(keep))
    if (Object.keys(keep).length) { g.img = { ...g.img, ...keep }; n++ }
  }
  return n
}

export async function chooseProfile(i: number) {
  app.prof = i
  app.ps = await api.settingsGet(pid())
  await setG('last_profile', String(pid()))
  await loadPlay()
  app.tab = 'home'
  const first = topRow()[0]
  app.sel = first?.id ?? ''
}

export async function addProfile(name: string, guest: boolean) {
  const p = await api.addProfile(name, guest)
  app.profiles.push(p)
  return app.profiles.length - 1
}

export async function rescan() {
  const real = await api.scan()
  await loadGames(real)
  return real.length
}

// ---- launching ----
/** Open a game's page, or the custom launcher UI for launcher apps like Modrinth and Lunar Client. */
export function openGame(g: Game | null | undefined) {
  if (!g) { app.detailFor = null; return }
  if (g.page === 'launcher') { app.launcherFor = g; openOv('mclauncher'); return }
  app.detailFor = g
}

export async function playGame(g: Game, approved = false) {
  if (g.page === 'launcher') { openGame(g); return }
  if (!g.installed) { toast('This game was not found on disk.'); return }
  app.launching = g
  openOv('launch')
  const started = Date.now()
  const r = await api.launch(g.id, pid(), approved)
  const wait = Math.max(0, 1600 - (Date.now() - started))
  setTimeout(async () => {
    closeOv('launch'); app.launching = null
    if (r.ok) {
      await pollNow()
      if (g.id.startsWith('demo:')) openOv('ingame')
    } else if (r.status === 'need_approval') {
      app.detailFor = g; openOv('approve')
    } else toast(r.message)
  }, wait)
}

const startedAt = new Map<string, number>()
const quitAsked = new Set<string>()
export const markQuit = (id: string) => quitAsked.add(id)
export async function pollNow() {
  const [run, ended] = await api.pollRuns()
  for (const r of run) if (!startedAt.has(r.game)) startedAt.set(r.game, Date.now())
  app.running = run
  if (ended.length) {
    await loadPlay()
    for (const id of ended) {
      if (id.startsWith('demo:')) closeOv('ingame')
      const g = byId(id)
      const short = Date.now() - (startedAt.get(id) ?? 0) < 15000 && !quitAsked.has(id)
      startedAt.delete(id); quitAsked.delete(id)
      if (g && short && !id.startsWith('demo:')) { app.crash = { id, title: g.title }; openOv('crash') }
      else if (g) toast(`${g.title} closed. Play time saved.`)
    }
  }
}

// ---- captures (per profile) ----
export type Capture = { id: string; kind: 'shot' | 'clip'; game: string; title: string; scene: Scene; seed: number; pal: [string, string, string, string]; ts: number }
export const captures = (): Capture[] => { try { return JSON.parse(pv('caps', '[]')) } catch { return [] } }
export async function capture(kind: 'shot' | 'clip' = 'shot') {
  const run = app.running[0]
  const g = (run && byId(run.game)) || byId(app.sel) || app.games[0]
  if (!g) { toast('Nothing to capture yet.'); return }
  const list = captures()
  list.unshift({ id: String(Date.now()), kind, game: g.id, title: g.title, scene: g.scene, seed: g.seed + list.length * 3, pal: g.palette, ts: Date.now() })
  await setP('caps', JSON.stringify(list.slice(0, 60)))
  toast(kind === 'shot' ? 'Screenshot saved' : 'Last 30 seconds saved', 3200, 'cap')
}
