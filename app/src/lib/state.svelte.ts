import { searchNames } from './artname'
import { tr, locale, systemLang, setLanguage } from './lang.svelte'
import { api, type Shot, native, yearMock } from './api'
import type { CoreGame, Game, Profile, RunInfo, Scene, TabId } from './types'
import { dndHolds } from './dnd.svelte'

export type Toast = { id: number; text: string; kind?: string }

export const app = $state({
  ready: false,
  lang: 'en',
  platform: 'windows' as 'windows' | 'linux',
  native,
  profiles: [] as Profile[],
  games: [] as Game[],
  /** every game, before the active profile's age limit hides some (app.games is what the profile may see) */
  all: [] as Game[],
  /** age rating per game id: [age or null, label] */
  ages: {} as Record<string, [number | null, string]>,
  /** why the Approve card is open */
  approveFor: 'share' as 'share' | 'bedtime',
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
  /** the game whose button helper card is open (ButtonHelper.svelte) */
  helperFor: null as string | null,
  optionsFor: null as Game | null,
  detailFor: null as Game | null,
  /** a longer task's progress, from the app (scan, Check this PC) */
  progress: null as { task: string; done: number; total: number; label: string } | null,
  /** Look picker: which game and which picture */
  pic: null as { g: Game; kind: 'tile' | 'hero' | 'logo' } | null,
  /** the game "Which game is this?" is open for */
  which: null as Game | null,
  /** step the guide opens at, e.g. 'pc' from Settings */
  guideAt: '',
  recent: [] as string[],                 // game ids, newest first, for the active profile
  /** a game picked in the library: it joins the front of Home's row until another is picked */
  pick: '',
  secs: {} as Record<string, number>,     // seconds per game for the active profile
  /** the profile whose `secs` already include the launchers' totals (0: not yet, or Steam could not be read) */
  secsMergedFor: 0,
  settingsCat: 'look',
  findText: '',
  input: 'kbd' as 'kbd' | 'pad' | 'mouse',
  offline: false,
  cc: { edit: false },
  warn: null as null | { minutes: number },
  crash: null as null | { id: string; title: string; notStarted?: boolean; store?: string },
  padOff: false,
  padTest: false,
  fps: 0,
  today: 0,
  signin: '' as string,
  intro: '' as '' | 'calm' | 'fast',
  upd: 'idle' as string,
  /** a newer release found on GitHub */
  updRel: null as import('./api').Release | null,
  /** an update downloaded in the background, ready to install */
  updFile: '',
  updNote: false,
  updFor: '',
  version: '',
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
  text = tr(text)
  // Do not disturb holds it; it waits in the bell list
  if (dndHolds(kind)) { app.notes.unshift({ text, at: Date.now() }); if (app.notes.length > 40) app.notes.pop(); return }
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
  recomp: 'PC port', emulator: 'Emulator', lutris: 'Lutris', native: 'PC', ubisoft: 'Ubisoft',
}
export const srcLabel = (s: string) => SRC_LABEL[s] ?? s

/** A game's pictures the person chose: cover (tile), background (hero), logo. */
/** The person's country for store prices (from the system language, e.g. de-DE -> de). */
export const storeCc = () => (navigator.language.split('-')[1] || (({ de: 'de', fr: 'fr', es: 'es', it: 'it', pt: 'br', pl: 'pl' } as Record<string, string>)[app.lang] ?? 'us')).toLowerCase()

/** A Steam store item opened in the in-app store page. */
export function openStoreItem(c: import('./catalog').Card) { app.storeSel = c; openOv('storeitem') }

export function lookOf(id: string): Partial<Record<'tile' | 'hero' | 'logo', string>> {
  try { return JSON.parse(gs('look:' + id, '{}')) } catch { return {} }
}

/** Sets (or with '' resets to automatic) one of a game's pictures, everywhere at once. */
export async function setLook(g: Game, kind: 'tile' | 'hero' | 'logo', v: string) {
  const l = lookOf(g.id)
  if (v) l[kind] = v; else delete l[kind]
  await setG('look:' + g.id, JSON.stringify(l))
  const fresh = decorate(g).img
  for (const x of app.games) if (x.id === g.id) x.img = fresh
  if (app.detailFor?.id === g.id) app.detailFor.img = fresh
}

/** What "Which game is this?" settled for a game (kept with the settings). */
export function identOf(id: string): import('./api').IdentRec | null {
  try { return JSON.parse(gs('ident:' + id, 'null')) } catch { return null }
}

export function decorate(c: CoreGame): Game {
  const h = hash(c.id)
  const page = c.source === 'recomp' ? 'recomp' : c.source === 'emulator' ? 'emulator' : c.source.startsWith('minecraft') ? 'minecraft' : 'standard'
  // Steam's own library artwork needs no account; SteamGridDB fills in the rest (enrichArt)
  // a game named by hand or by itself uses the pictures of the Steam game it was named after
  const sid = c.source === 'steam' ? c.native_id : (identOf(c.id)?.steam ?? null)
  const st = sid ? (yearMock() ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${sid}/` : `https://cdn.cloudflare.steamstatic.com/steam/apps/${sid}/`) : ''
  const cached = (() => { try { return JSON.parse(gs('art:' + c.id, '')) } catch { return null } })()
  const icon = gs('icon:' + c.id, '')
  // the person's own choice (Game page, Look) wins over everything found automatically
  const img = { ...(st ? { tile: st + (yearMock() ? 'library_600x900.jpg' : 'library_600x900_2x.jpg'), hero: st + 'library_hero.jpg', logo: st + 'logo.png' } : {}), ...(cached ?? {}), ...(icon.startsWith('data:') ? { icon } : {}), ...lookOf(c.id) }
  // 'none': the person took the picture away, so the drawn artwork shows instead
  for (const k of ['tile', 'hero', 'logo'] as const) if ((img as Record<string, string>)[k] === 'none') delete (img as Record<string, string>)[k]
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

/** Is a game hidden from the active profile by its age limit? Unknown ratings follow the parent's setting. */
export function ageHidden(g: Game): boolean {
  const max = parseInt(pv('age', 'all'))
  if (isNaN(max) || gs('age_allow:' + g.id) === 'true') return false
  const age = app.ages[g.id]?.[0] ?? null
  return age === null ? gs('age_unknown', 'hide') !== 'allow' : age > max
}
export function applyAge() { app.games = app.all.filter(g => !ageHidden(g)) }
/** Looks up the ratings of Steam games for a profile that has an age limit (kept on this PC). */
export async function fillAges() {
  if (!native || app.offline || pv('age', 'all') === 'all') return
  try {
    if (await api.ageFill(app.all.filter(g => g.source === 'steam').map(g => g.id))) { app.ages = await api.ageRatings(); applyAge() }
  } catch {}
}

export async function loadGames(real: CoreGame[]) {
  const list = real.map(decorate)
  app.all = list
  applyAge()
  await loadPlay()
  loadShots()
  import('./libmeta.svelte').then(m => m.stampSeen())
}

/** When a game was last played elsewhere (Steam), Unix seconds, to order the top row. */
const lastAt: Record<string, number> = {}

export async function loadPlay() {
  app.secsMergedFor = 0
  if (!profile()) { app.secs = {}; app.recent = []; return }
  const who = pid()
  const secs: Record<string, number> = await api.playTimes(who)
  app.recent = await api.topRow(who)
  for (const g of app.games) g.secs = 0
  // Steam counted its own games too (also play from before Obsydyn): the larger of the two counts.
  // Built apart and assigned once, so the year's baseline never sees the totals without Steam's hours.
  let merged = false
  try {
    for (const [id, s, last] of await api.steamPlay()) {
      if (s > (secs[id] ?? 0)) secs[id] = s
      const g = byId(id)
      if (g && last && !g.lastPlayed) g.lastPlayed = since(last)
      if (last) lastAt[id] = last
    }
    merged = true
  } catch {}
  if (who !== pid()) return // another profile was chosen meanwhile: its own load follows
  app.secs = secs
  if (merged) {
    app.secsMergedFor = who
    // the launchers' totals are complete now: the year's baseline for Wrapped can be saved (wrapbase.ts)
    import('./wrapdata.svelte').then(m => m.watchWrapBaseline())
  }
  if (!app.sel || !byId(app.sel)) app.sel = app.recent[0] ?? app.games[0]?.id ?? ''
}

/** Seconds the active profile played a game. */
export function playSecs(g: Game) {
  return app.secs[g.id] ?? 0
}

/** Hours the person entered by hand for play from before Obsydyn (a launcher that keeps no time, such as Epic on Windows).
 * Never part of `playSecs`: dated figures (months, Wrapped's hours of the year) must not take them in. */
export function priorSecs(g: Game) {
  return Math.max(0, parseInt(app.ps['prior:' + g.id] ?? '0') || 0)
}

/** What a game's page shows as its total: the counted time and the hours entered by hand. */
export function playTotal(g: Game) {
  return playSecs(g) + priorSecs(g)
}

/** Top row: latest played first, then the rest, limited by the profile's setting. */
export function topRow(): Game[] {
  const limit = Math.max(1, Math.min(20, parseInt(pv('top_row_limit', '9')) || 9))
  const hidden: string[] = JSON.parse(pv('no_strip', '[]'))
  const seen = new Set<string>()
  const out: Game[] = []
  let push = (g?: Game) => { if (g && g.installed && !seen.has(g.id) && !hidden.includes(g.id)) { seen.add(g.id); out.push(g) } }
  const partyOn = gs('party', 'false') === 'true'
  const couch = (g: Game) => (pv('couch:' + g.id) || gs('coopsteam:' + g.id)) === 'true' || g.coop
  if (partyOn) { const p = push; push = (g?: Game) => { if (g && couch(g)) p(g) } }
  push(byId(app.pick))
  app.recent.forEach(id => push(byId(id)))
  ;[...app.games].sort((x, y) => (lastAt[y.id] ?? 0) - (lastAt[x.id] ?? 0)).forEach(push)
  return out.slice(0, limit)
}

/** 'Today', 'Yesterday', '5 days ago', '3 weeks ago', or the date, for a Unix time. */
export function since(unix: number) {
  const days = Math.floor((Date.now() / 1000 - unix) / 86400)
  if (days < 1) return 'Today'
  if (days < 2) return 'Yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`
  return new Date(unix * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

export function lastPlayedText(g: Game) {
  const i = app.recent.indexOf(g.id)
  if (i === 0 && (app.secs[g.id] ?? 0) > 0) return 'Just now'
  // a plain date from a launcher (2026-12-02) reads as a date in the app's language
  if (/^\d{4}-\d\d-\d\d/.test(g.lastPlayed)) { const d = new Date(g.lastPlayed); if (!isNaN(+d)) return d.toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) }
  if (g.lastPlayed) return g.lastPlayed
  return (app.secs[g.id] ?? 0) > 0 ? 'Recently' : ''
}

// ---- boot ----
export async function boot() {
  const b = await api.bootstrap()
  app.g = b.settings
  app.platform = b.platform
  // a new install speaks the PC's language; one that was already set up keeps what it had
  const lang = gs('lang') || (gbool('guide_done') ? 'en' : systemLang())
  await setLanguage(lang)
  app.lang = lang
  app.profiles = b.profiles
  app.ages = await api.ageRatings().catch(() => ({}))
  if (b.profiles.length) {
    const want = parseInt(gs('last_profile', '-1'))
    const i = b.profiles.findIndex(p => p.id === want)
    app.prof = i >= 0 ? i : 0
    app.ps = await api.settingsGet(pid())
  }
  await loadGames(b.games)
  app.ready = true
}
/** After the start video: find new and removed games in the background, then fetch artwork. Not
 * during the video, which would stutter while the disk and the database are busy. */
export function startBackground() {
  // people who already use Obsydyn and never answered are asked once, in a small calm card (Yes preselected); nothing is switched on without it
  if (gbool('guide_done') && !gs('recorder_asked') && (window as any).__TAURI_INTERNALS__) setTimeout(() => { if (!gs('recorder_asked') && !hasOv('updnote') && !hasOv('settings')) openOv('recask') }, 9000)
  if ((window as any).__TAURI_INTERNALS__ && gbool('scan_start', true)) setTimeout(() => rescan().then(() => import('./identify.svelte').then(m => m.identAuto())).catch(() => {}).then(() => enrichArt()).catch(() => {}), 1500)
  else setTimeout(() => enrichArt(), 1500)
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
    if (own.has(g.id) || (g.source === 'steam' && !key)) continue
    // games found nowhere before get one more look, on the web, then not again
    const had = gs('art:' + g.id, '')
    if (!force && had && (had !== '{}' || gs('artweb:' + g.id, ''))) continue
    let keep: NonNullable<Game['img']> = {}
    // a Minecraft profile or a version number is searched as the game it belongs to; other titles as they are, then cleaned up
    const names = searchNames(g.title, g.source, g.native_id)
    const clean = names[names.length - 1]
    if (key) {
      for (const name of names) {
        try {
          const a = await api.sgdbArt(key, name, g.source === 'steam' ? g.native_id : null)
          keep = Object.fromEntries(Object.entries(a).filter(([, v]) => v))
        } catch (e) { if (String(e).includes('not accepted')) { toast('The SteamGridDB key was not accepted'); return n } }
        if (keep.tile) break
      }
    }
    if (!keep.tile && g.source !== 'steam') {
      try {
        const id = await api.steamFind(clean)
        if (id) { const st = `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/`; keep = { tile: st + 'library_600x900_2x.jpg', hero: st + 'library_hero.jpg', logo: st + 'logo.png', ...keep } }
      } catch {}
    }
    if (!keep.tile && !app.offline) {
      const url = await api.webArt(clean).catch(() => null)
      await setG('artweb:' + g.id, '1')
      if (url) keep = { tile: url, ...keep }
    }
    await setG('art:' + g.id, JSON.stringify(keep))
    if (Object.keys(keep).length) { g.img = { ...g.img, ...keep }; n++ }
  }
  // no cover anywhere: the program's own icon (asked once per game; '-' when it has none)
  for (const g of app.games) {
    if (g.img?.tile || gs('icon:' + g.id, '')) continue
    const url = await api.gameIcon(g.id).catch(() => null)
    await setG('icon:' + g.id, url ?? '-')
    if (url) { g.img = { ...g.img, icon: url }; n++ }
  }
  return n
}

export async function chooseProfile(i: number) {
  app.prof = i
  app.ps = await api.settingsGet(pid())
  await setG('last_profile', String(pid()))
  applyAge(); fillAges()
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
/** Open a game's page. */
/** Favorites, per profile */
export const favs = (): string[] => { try { return JSON.parse(pv('favs', '[]')) } catch { return [] } }
export const isFav = (id: string) => favs().includes(id)
export function toggleFav(id: string) {
  const l = favs(), on = !l.includes(id)
  setP('favs', JSON.stringify(on ? [id, ...l] : l.filter(x => x !== id)))
  toast(on ? 'Added to favorites' : 'Removed from favorites')
}

/** Shows a game the way Home does: big, behind its own picture, with Play. Games that are not on this PC
 *  open their page instead. */
export function showGame(g: Game | null | undefined) {
  if (!g) return
  if (!g.installed) { openGame(g); return }
  app.pick = g.id
  app.detailFor = null
  app.tab = 'home'
  app.sel = g.id
  setTimeout(() => {
    const el = [...document.querySelectorAll<HTMLElement>('.tiles .tile')].find(e => e.title === g.title)
    if (el) { el.focus({ preventScroll: true }); window.dispatchEvent(new CustomEvent('obs-focus', { detail: el })) }
  }, 90)
}

export function openGame(g: Game | null | undefined) {
  if (!g) { app.detailFor = null; return }
  app.detailFor = g
}

/** `pin`: the PIN a parent just typed. The app checks it again: a time of day, an age or a sharing rule is decided there. */
export async function playGame(g: Game, approved = false, pin?: string) {
  if (!g.installed) { toast('This game was not found on disk.'); return }
  // already running: bring it forward instead of starting a second copy
  if (app.running.some(r => r.game === g.id)) { import('./start.svelte').then(m => m.resumeGame(g)); return }
  app.launching = g
  openOv('launch')
  { const u = await import('./appupdates.svelte'); await u.updateLauncherFor(u.launcherOf(g), g.title) }
  const started = Date.now()
  const r = await api.launch(g.id, pid(), approved, pin)
  // this profile's Steam account is not remembered by Steam: say how to add it, keep the screen open
  if (r.status === 'steam_account') { const m = await import('./steamacc.svelte'); m.steamSw.name = ''; m.steamSw.ask = r.message; return }
  { const m = await import('./steamacc.svelte'); m.steamSwitchReset() }
  const wait = Math.max(0, 1600 - (Date.now() - started))
  setTimeout(async () => {
    closeOv('launch'); app.launching = null
    if (r.ok) { await pollNow(); updateWhilePlaying(g); helperAtStart(g); import('./trophies.svelte').then(m => { m.watchTrophies(g); m.clipAuto() }); import('./playing.svelte').then(m => m.volumeStart(g)) }
    else if (r.status === 'need_approval') {
      app.detailFor = g; app.approveFor = 'share'; openOv('approve')
    } else if (r.status === 'tools_missing') {
      // a Windows game and nothing to start it with: ask once to fetch umu-launcher, then start the game
      const t = await import('./toolsui.svelte')
      t.askTools(['umu'], 'ask', () => playGame(g, approved, pin))
    } else if (r.status === 'bedtime') {
      // the app refused: it is past bedtime, a parent can allow one more game
      toast(r.message, 5000, 'family'); app.detailFor = g; app.approveFor = 'bedtime'; openOv('approve')
    } else if (r.status === 'limit') {
      toast(r.message, 5000, 'family'); app.detailFor = g; import('./parent.svelte').then(m => { m.extra.retry = g; openOv('extra') })
    } else if (r.status.startsWith('kid_')) {
      toast(r.message, 5000, 'family'); import('./kidstate.svelte').then(m => m.ktRefresh())
    } else toast(r.message, 5000, r.status.startsWith('age') ? 'family' : '')
  }, wait)
}

/** The button helper card: for a game whose prompts do not match the controller in the hand, a calm card over
 *  the game a few seconds after it started (not with "Show which buttons to press" off, not in Do Not Disturb). */
async function helperAtStart(g: Game) {
  if (!gbool('buttons_helper', true) || dndHolds()) return
  const { layoutFor, layoutText } = await import('./remap')
  const l = layoutFor(g.id)
  setTimeout(() => { if (app.running.some(r => r.game === g.id)) api.buttonHelperPop(g.id, Object.keys(l).length ? layoutText(l) : null, false, tr('In this game: {0} prompts')).catch(() => {}) }, 4000)
}
/** Shows the card again, on demand: over a running game, else inside Obsydyn. */
export function showHelper(id: string) { app.helperFor = id; openOv('bhelper') }

const startedAt = new Map<string, number>()
const quitAsked = new Set<string>()
export const markQuit = (id: string) => quitAsked.add(id)
let polls = 0
const fronted = new Set<string>()
/** Brings a store-started game's window forward as soon as it has one; if none shows up in about
 *  25 seconds, Obsydyn steps back to the taskbar so the game behind it is on screen. */
async function handOver(id: string) {
  for (let i = 0; i < 16; i++) {
    if (!app.running.some(r => r.game === id)) return
    if (await api.focusGame(id).catch(() => false)) return
    await new Promise(res => setTimeout(res, 1600))
  }
  if (app.running.some(r => r.game === id)) api.toDesktop().catch(() => {})
}
export async function pollNow() {
  const [run, ended] = await api.pollRuns()
  // every few seconds: games that run without Obsydyn having started them are noticed and saved as plays
  if (++polls % 5 === 0 && profile()) api.trackExternal(pid()).catch(() => {})
  for (const r of run) if (!startedAt.has(r.game)) startedAt.set(r.game, Date.now())
  const was = app.running.length
  const prev = app.running
  app.running = run
  // a game its store started (Epic, Steam, Xbox...) opens behind Obsydyn: Windows does not let it take
  // the front from another program. Once its own program is seen, Obsydyn hands the screen over.
  for (const r of run) {
    if (r.starting || fronted.has(r.game)) continue
    fronted.add(r.game)
    if (app.native && prev.some(p => p.game === r.game && p.starting)) handOver(r.game)
  }
  for (const id of [...fronted]) if (!run.some(r => r.game === id)) fronted.delete(id)
  // every game closed: a finished background update installs now; a waiting notice shows now
  if (was && !run.length) {
    if (app.updFile && app.updRel && app.updFor === app.updRel.version) setTimeout(() => { if (!app.running.length) installUpdate() }, 2500)
    else if (app.updNote && !hasOv('updnote')) openOv('updnote')
  }
  if (ended.length) {
    await loadPlay()
    for (const raw of ended) {
      // "!id": a game its store was asked to start but whose program never appeared
      const id = raw.startsWith('!') ? raw.slice(1) : raw
      if (raw !== id) {
        const g = byId(id)
        startedAt.delete(id); quitAsked.delete(id)
        if (g) { app.crash = { id, title: g.title, notStarted: true, store: g.source }; openOv('crash') }
        continue
      }
      import('./playing.svelte').then(m => m.volumeEnd(id))
      import('./libmeta.svelte').then(m => m.markPlayed(id))
      const g = byId(id)
      const short = Date.now() - (startedAt.get(id) ?? 0) < 15000 && !quitAsked.has(id)
      const secs = prev.find(r => r.game === id)?.elapsed_secs ?? (Date.now() - (startedAt.get(id) ?? Date.now())) / 1000
      startedAt.delete(id); quitAsked.delete(id)
      if (g && short) { app.crash = { id, title: g.title }; openOv('crash') }
      else if (g) import('./start.svelte').then(m => m.gameEnded(g.title, secs, g.id))
    }
  }
}

// ---- captures (per profile) ----
/** Real screenshots in Pictures/Obsydyn, newest first. */
export const shots = $state({ list: [] as Shot[] })
/** A file name keeps the game's title with only letters, digits, spaces and dashes. */
const fileTitle = (t: string) => t.replace(/[^\p{L}\p{N} -]/gu, ' ').split(/\s+/).filter(Boolean).join(' ')
export const shotsOf = (g: Game) => shots.list.filter(s => s.title === fileTitle(g.title))
export async function loadShots() { try { shots.list = await api.listScreenshots() } catch { shots.list = [] } }

/** Takes a real screenshot of the main screen, named after the running (or selected) game. */
export async function capture() {
  if (!app.native) { toast('Screenshots need the Obsydyn app.'); return }
  const run = app.running[0]
  const g = (run && byId(run.game)) || byId(app.sel)
  try {
    await api.takeScreenshot(g ? fileTitle(g.title) : 'Screenshot')
    await loadShots()
    toast('Screenshot saved to Pictures/Obsydyn', 3200, 'cap')
  } catch (e) { toast('Screenshot failed: ' + String(e)) }
}

// ---- desktop mode ----
/** Obsydyn steps aside so the desktop can be used; Guide (or the Windows key) brings it back. */
export async function toDesktop() {
  if (!app.native) { toast('Desktop mode works in the Obsydyn app, not in this browser view'); return }
  for (const o of [...app.ov]) closeOv(o)
  toast('Press the Guide button to come back', 2500)
  setTimeout(() => api.toDesktop().catch(e => toast(String(e))), 400)
}

// ---- updates ----
/** Beta updates: on by default for someone already running a beta. */
/** "stable", "beta" or "nightly" (nightly only while developer channels are shown). */
export const updChannel = () => (gbool('upd_dev', false) && gs('upd_channel', '') === 'nightly' ? 'nightly' : betaOn() ? 'beta' : 'stable')
export const betaOn = () => gbool('upd_beta', app.version.includes('-'))
/** Looks for a newer release (pre-releases too with Beta updates on). quiet: no message when current. */
/** The headings of release notes ("**Favorites**"), for the update notice and screen. */
/** The bold headings of release notes as short chips. Only headings that say something and have text under them:
 *  a lone word such as "Safer" or "Also" tells nobody anything. */
export const notesHeads = (n: string, max = 5) => {
  const out: string[] = []
  const lines = n.split(/\r?\n/)
  lines.forEach((l, i) => {
    const m = /^\*\*(.+?)\*\*\s*$/.exec(l)
    if (!m) return
    const h = m[1].trim()
    if (/^(if|note|known)\b/i.test(h) || h.split(/\s+/).length < 2 || /^(also|other|misc\w*|more|fixes|fixed|safer|small(er)? things|and more)\b/i.test(h)) return
    const rest = lines.slice(i + 1).findIndex(x => /^\*\*.+\*\*\s*$/.test(x))
    const body = lines.slice(i + 1, rest < 0 ? undefined : i + 1 + rest).join('').trim()
    if (body && !out.includes(h)) out.push(h)
  })
  return out.slice(0, max)
}
/** '0.2.0-beta.15' as people say it: '0.2 beta 15' */
export const niceVer = (v = '') => v.replace(/^v/, '').replace(/^(\d+\.\d+)\.0(?=-|$)/, '$1').replace(/-beta\.?/, ' beta ')

/** When updates install by themselves: 'ask' (tell me), 'start' (when Obsydyn starts), 'play' (download
 *  while a long enough game runs, install when it closes), 'both'. */
export const updMode = () => gs('upd_mode', 'play')
const failed = (v: string) => Number(gs('upd_fail:' + v, '0'))

export async function checkUpdates(quiet = false, atStart = false) {
  if (!app.native) { if (!quiet) toast('Updates need the Obsydyn app'); return }
  app.upd = 'checking'
  try {
    const r = await api.checkUpdateChannel(updChannel())
    app.updRel = r
    app.upd = r ? 'available' : 'current'
    await setG('upd_last', String(Date.now()))
    if (!r) { if (!quiet) toast('Obsydyn is up to date'); return }
    const m = updMode()
    // fail-safe: a version that failed to install twice is not installed by itself again
    if (atStart && (m === 'start' || m === 'both') && r.download && failed(r.version) < 2 && !app.running.length) { installUpdate(); return }
    // tell once per version, as a card with Install now and Later
    if (gs('upd_told', '') !== r.version) { await setG('upd_told', r.version); app.updNote = true; if (!app.running.length) openOv('updnote') }
    else if (!quiet) toast(`Obsydyn ${r.version} is ready to install`)
  } catch (e) {
    app.upd = 'error'
    if (!quiet) toast(String(e))
  }
}

export async function installUpdate() {
  const r = app.updRel
  if (!r?.download) { if (r?.page) api.openUrl(r.page).catch(() => {}); return }
  if (app.running.length) { toast('Close the running game first'); return }
  app.upd = 'installing'
  await setG('upd_from', app.version)
  await setG('upd_to', r.version)
  await setG('upd_notes', JSON.stringify(notesHeads(r.notes, (r.versions?.length ?? 0) > 1 ? 10 : 5)))
  try {
    if (app.updFile && app.updFor === r.version) await api.updateApply(app.updFile)
    else await api.installUpdate(r.download)
  } catch (e) { app.upd = 'error'; await setG('upd_from', ''); await setG('upd_fail:' + r.version, String(failed(r.version) + 1)); toast(String(e)) }
}

/** After a restart: did the update arrive? If not, it counts as a failed try. */
export async function updateArrived(): Promise<boolean> {
  const from = gs('upd_from', ''), to = gs('upd_to', '')
  if (!from) return false
  await setG('upd_from', '')
  if (app.version === from && to) { await setG('upd_fail:' + to, String(failed(to) + 1)); toast(`The update to ${to} did not install. Obsydyn is still on ${from}.`, 6000); return false }
  // an older Obsydyn saved only the newest version's notes: gather every version since the old one
  try {
    const all = await Promise.race([api.updateNotesSince(from), new Promise<string>((_, no) => setTimeout(() => no(new Error('slow')), 3000))])
    const h = notesHeads(all, 10)
    if (h.length) await setG('upd_notes', JSON.stringify(h))
  } catch {}
  return true
}

/** The typical length of a session of this game, in seconds (the median of past ones), or of any game. */
async function usualSession(gameId: string): Promise<number | null> {
  try {
    const all = (await api.playSessions(pid())).filter(x => x[1] >= 60)
    const own = all.filter(x => x[0] === gameId).map(x => x[1])
    const l = (own.length >= 3 ? own : all.map(x => x[1])).sort((a, b) => a - b)
    return l.length >= 3 ? l[Math.floor(l.length / 2)] : null
  } catch { return null }
}

/** A game starts: when updates may come while playing, and this game usually runs much longer than
 *  the download takes, the update downloads quietly now and installs once the game is closed. */
async function updateWhilePlaying(g: Game) {
  const r = app.updRel, m = updMode()
  if (!r?.download || r.download.endsWith('.flatpak') || (m !== 'play' && m !== 'both') || app.updFor === r.version || failed(r.version) >= 2 || app.offline) return
  const usual = await usualSession(g.id)
  const speed = Number(gs('upd_speed', '0')) || 1_500_000 // bytes per second; a careful guess before the first download
  const needs = (r.size || 80e6) / speed + 45 // the download, plus installing and starting again
  if (usual === null || usual < needs * 2 + 120) return
  app.updFor = r.version
  try {
    const [file, bps] = await api.updateDownload(r.download)
    if (bps > 0) await setG('upd_speed', String(bps))
    app.updFile = file
    // the game closed before the download finished: install now
    if (!app.running.length) installUpdate()
  } catch { app.updFor = ''; app.updFile = '' }
}

/** Once a day, when automatic checks are on. */
export function autoUpdates() {
  const m = updMode()
  // installing at start checks right away, every start
  if (m === 'start' || m === 'both') setTimeout(() => checkUpdates(true, true), 4000)
  const tick = () => { if (gbool('upd_auto', true) && Date.now() - Number(gs('upd_last', '0')) > 20 * 3600 * 1000) checkUpdates(true) }
  // once per start the news is fetched even when the last check was recent, so Settings and the power menu
  // know of a waiting update right away (checkUpdates tells only once per version)
  setTimeout(() => { if (gbool('upd_auto', true) && !app.updRel && app.upd === 'idle') checkUpdates(true); else tick() }, 15000)
  setInterval(tick, 3600 * 1000)
}
