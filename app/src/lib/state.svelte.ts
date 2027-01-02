import { mayOpen } from './lockov'
import { searchNames } from './artname'
import { shownSecs, yearPlay, knownSince } from './playtime'
import { systemRegion } from './money'
import { tr, tf, raw, locale, systemLang, setLanguage } from './lang.svelte'
import { api, type Shot, native, yearMock } from './api'
import { isHeroic } from './types'
import type { CoreGame, Game, Profile, RunInfo, Scene, TabId } from './types'
import { dndHolds } from './dnd.svelte'
import { padNote, padSummary } from './padprofile'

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
  /** Settings asked to remove this profile id: the Who screen opens straight at the question */
  removeAsk: null as number | null,
  /** a profile whose first PIN is to be chosen now (asked from the parents of a child) */
  setPinFor: null as number | null,
  restoreFailed: '',
  /** the signed-in profile was removed: the Who screen stays until someone is picked */
  mustPick: false,
  /** the profile shown at the start has a PIN that was not entered yet: no data of it, no way past the picker */
  pinPending: false,
  tab: 'home' as TabId,
  sel: '' as string,                      // selected game id on Home
  covered: false,                         // a game's picture lies over the whole wallpaper
  ov: [] as string[],                     // open overlays, last is on top
  toasts: [] as Toast[],
  notes: [] as { text: string; at: number }[],
  notesSeen: 0,
  running: [] as RunInfo[],
  /** games seen running that Obsydyn did not start (RecompLauncher, a shortcut) */
  external: [] as string[],
  launching: null as Game | null,
  /** the game whose first-run question (whose saves are these) is open, and whether to start it after the answer */
  saveOwnerFor: null as Game | null,
  saveOwnerPlay: false,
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
  secs: {} as Record<string, number>,     // shown seconds per game: Obsydyn's count or the launcher's, the larger
  own: {} as Record<string, number>,      // only what Obsydyn counted (trophies)
  imported: {} as Record<string, { secs: number; from: string }>, // what a launcher says, also when smaller
  from: {} as Record<string, string>,
  year: {} as Record<string, number>,     // seconds per game in this calendar year
  yearSince: 0,                             // this year is only known since then (Unix seconds; 0: all of it)     // launcher a game's imported time comes from, when it is the larger
  /** the profile whose `secs` already include the launchers' totals (0: not yet, or Steam could not be read) */
  secsMergedFor: 0,
  settingsCat: 'look',
  findText: '',
  input: 'kbd' as 'kbd' | 'pad' | 'mouse',
  offline: false,
  cc: { edit: false },
  warn: null as null | { minutes: number },
  crash: null as null | { id: string; title: string; notStarted?: boolean; store?: string; direct?: boolean },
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
  if (app.ov.includes(name) || !mayOpen(name, app.ov, app.pinPending || app.mustPick)) return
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
export const storeCc = () => (systemRegion() || navigator.language.split('-')[1] || (({ de: 'de', fr: 'fr', es: 'es', it: 'it', pt: 'br', 'pt-BR': 'br', pl: 'pl', nl: 'nl', tr: 'tr' } as Record<string, string>)[app.lang] ?? 'us')).toLowerCase()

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
    // Steam writes "appid_<n>" while it does not know a name: show the game's folder instead
    title: /^appid_\d+$/.test(c.title) ? (c.exe?.split(/[\\/]/).filter(Boolean).pop()?.replace(/_/g, ' ') ?? c.title) : c.title,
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

let playSeq = 0
export async function loadPlay() {
  const seq = ++playSeq
  app.secsMergedFor = 0
  if (!profile() || app.pinPending) { app.secs = {}; app.own = {}; app.from = {}; app.year = {}; app.yearSince = 0; app.imported = {}; app.recent = []; return }
  const who = pid()
  const secs: Record<string, number> = await api.playTimes(who)
  app.recent = await api.topRow(who)
  for (const g of app.games) g.secs = 0
  // "last played" from a launcher belongs to the player it was loaded for
  for (const g of app.games) if (lastAt[g.id]) { g.lastPlayed = ''; delete lastAt[g.id] }
  // Launchers count their own games too (also play from before Obsydyn). The backend hands them only to the
  // player the accounts on this PC belong to. Built apart and assigned once, so no half totals are ever seen.
  const own = { ...secs }, from: Record<string, string> = {}, imported: Record<string, { secs: number; from: string }> = {}
  let merged = false
  try {
    for (const [id, s, last, launcher] of await api.importedPlay(who)) {
      if (s > 0) imported[id] = { secs: s, from: launcher }
      if (s > (secs[id] ?? 0)) { secs[id] = s; from[id] = launcher }
      const g = byId(id)
      if (g && last && !g.lastPlayed) g.lastPlayed = since(last)
      if (last) lastAt[id] = last
    }
    merged = true
  } catch {}
  // this year: Obsydyn's dated plays and what the launchers' noted totals grew by
  let year: Record<string, number> = {}, yearSince = 0
  try {
    const rows = await api.playLog(who)
    const log = rows.map(([g, start, end, secs]) => ({ g, start: start || end - secs, end, secs })).filter(s => s.end > 0)
    const [noted, history] = await api.playHistory(who).catch(() => [0, {}] as const)
    const y = new Date().getFullYear()
    year = yearPlay(log, history, y)
    yearSince = knownSince(log, noted, y)
  } catch {}
  // another profile was chosen, or a newer load started (after an Epic sign-in): an older one must not overwrite it
  if (who !== pid() || seq !== playSeq) return
  app.secs = secs
  app.own = own
  app.from = from
  app.year = year
  app.yearSince = yearSince
  app.imported = imported
  if (merged) {
    app.secsMergedFor = who
    // the launchers' totals are complete now: the year's baseline for Wrapped can be saved (wrapbase.ts)
    import('./wrapdata.svelte').then(m => m.watchWrapBaseline())
  }
  // Home ('') and the Library stay selected, also when games arrive late; only a game that is gone falls back to Home
  if (app.sel && app.sel !== '__lib' && !byId(app.sel)?.installed) app.sel = ''
}

/** Seconds the active profile played a game. */
export function playSecs(g: Game) {
  return totalSecs(g.id)
}

/** Hours the person entered by hand for play from before Obsydyn (a launcher that keeps no time).
 * In the total only: dated figures (months, Wrapped's hours of the year) and trophies never take them in. */
export function priorSecs(g: Game) {
  return Math.max(0, parseInt(app.ps['prior:' + g.id] ?? '0') || 0)
}

/** The one total of a game: the launcher's number, or Obsydyn's own count plus the hours entered by hand,
 * whichever is larger (a launcher also counts what was started through Obsydyn, so they are never added). */
export function totalSecs(id: string) {
  const prior = Math.max(0, parseInt(app.ps['prior:' + id] ?? '0') || 0)
  return shownSecs(app.secs[id] ?? 0, app.own[id] ?? 0, prior)
}

export const playTotal = playSecs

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
  // calendar days, not blocks of 24 hours: last night at 21:00 is yesterday this morning (rounded for the clock change)
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0)
  const days = Math.round((midnight(Date.now()) - midnight(unix * 1000)) / 86_400_000)
  if (days < 1) return 'Today'
  if (days < 2) return 'Yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`
  return new Date(unix * 1000).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

export function lastPlayedText(g: Game) {
  const i = app.recent.indexOf(g.id)
  if (i === 0 && (app.secs[g.id] ?? 0) > 0) return tr('Just now')
  // a plain date from a launcher (2026-12-02) reads as a date in the app's language
  if (/^\d{4}-\d\d-\d\d/.test(g.lastPlayed)) { const d = new Date(g.lastPlayed); if (!isNaN(+d)) return d.toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) }
  if (g.lastPlayed) return tr(g.lastPlayed)
  return (app.secs[g.id] ?? 0) > 0 ? tr('Recently') : ''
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
    app.pinPending = !!profile()?.pin
    app.ps = await api.settingsGet(pid())
  }
  loadAccountsLater()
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
    // a Heroic library can hold thousands of games: looked up, not searched
    const games = new Map(app.games.map(g => [g.id, g]))
    for (const [id, [tile, hero, logo]] of await api.localArt()) {
      const g = games.get(id)
      const keep = Object.fromEntries(Object.entries({ tile, hero, logo }).filter(([, v]) => v)) as NonNullable<Game['img']>
      if (!g || !keep.tile) continue
      own.add(id)
      const json = JSON.stringify(keep)
      if (gs('art:' + id, '') === json) continue
      await setG('art:' + id, json); g.img = { ...keep, ...lookOf(id) }; n++
    }
  } catch {}
  for (const g of app.games) {
    // owned Heroic games without a picture wait for their install: no web look-up for thousands of them
    if (own.has(g.id) || (g.source === 'steam' && !key) || (!g.installed && isHeroic(g))) continue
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

export async function chooseProfile(i: number, pin?: string): Promise<import('./api').PinResult> {
  // the core signs the profile in (with its PIN) and then lets it read only its own private data
  const id = app.profiles[i]?.id
  // a running call ends first, while this is still the profile that is on it
  if (i !== app.prof) {
    // a delete that still waits belongs to this profile: finish it first (never for longer than a few seconds)
    await Promise.race([(await import('./chat/engine.svelte')).flushDelete(), new Promise(ok => setTimeout(ok, 4000))])
    await (await import('./chat/calls.svelte')).endCallsNow()
  }
  let r: import('./api').PinResult
  try { r = id == null ? { ok: true, locked: 0, left: 5 } : await api.profileSignIn(id, pin, lastParent?.[0] === id ? lastParent[1] : undefined) } catch (e) {
    // the guest, in a home with family rules: a parent says yes
    if (String(e) !== 'parent_pin' && (e as Error)?.message !== 'parent_pin') throw e
    const parent = await (await import('./parent.svelte')).askParent('Parent PIN')
    if (parent === null) return { ok: false, locked: 0, left: 5 }
    r = await api.profileSignIn(id!, pin, parent)
  }
  lastParent = null
  if (!r.ok) return r
  app.prof = i
  app.pinPending = false
  loadAccountsLater()
  // the lock of a run-out time code belongs to a profile: look again for this one
  import('./kidstate.svelte').then(m => m.ktRefresh())
  app.ps = await api.settingsGet(pid())
  applyAge(); fillAges()
  // the player's own controller profile is in force from here on (the settings above hold it): say so, calmly
  const padLine = padNote(padSummary(app.ps), app.profiles[i]?.name ?? '', tf)
  if (padLine && !app.running.length) toast(padLine, 3200)
  await loadPlay()
  // a fresh start and a profile change begin on Home
  app.tab = 'home'
  app.detailFor = null
  app.sel = ''
  return r
}

/** Roles and parent links (accounts.svelte.ts, loaded later: it imports this file). */
export const loadAccountsLater = () => { import('./roles.svelte').then(m => m.loadAccounts()).catch(() => {}) }

/** The parent PIN just given for a new profile: its first sign-in does not ask again. Never stored. */
let lastParent: [number, string] | null = null
/** The new profile's index, or -1 when the parent PIN the app asked for was not given. */
export async function addProfile(name: string, guest: boolean) {
  let p
  try { p = await api.addProfile(name, guest) } catch (e) {
    if (String(e) !== 'parent_pin' && (e as Error)?.message !== 'parent_pin') throw e
    const pin = await (await import('./parent.svelte')).askParent('Parent PIN')
    if (pin === null) return -1
    p = await api.addProfile(name, guest, pin)
    if (guest && p.id != null) lastParent = [p.id, pin]
  }
  app.profiles.push(p)
  loadAccountsLater()
  return app.profiles.length - 1
}

export async function rescan() {
  const real = await api.scan()
  await loadGames(real)
  tellCutShort()
  return real.length
}
let toldCut = false
/** Said once: a folder search that hit its limits, also the one in the background at start. */
async function tellCutShort() {
  if (toldCut || !(await api.folderReport().catch(() => [])).some(r => r.truncated)) return
  toldCut = true
  toast('A folder search stopped early. Games found before stay in your library.', 7000)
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

let savesNotice: Promise<unknown> | null = null
let fullscreenHint: Promise<unknown> | null = null
let losslessHint: Promise<unknown> | null = null
let withNotice: Promise<unknown> | null = null

/** `pin`: the PIN a parent just typed. The app checks it again: a time of day, an age or a sharing rule is decided there. */
export async function playGame(g: Game, approved = false, pin?: string) {
  if (!g.installed) { toast('This game was not found on disk.'); return }
  // already running: bring it forward instead of starting a second copy
  if (app.running.some(r => r.game === g.id)) { import('./start.svelte').then(m => m.resumeGame(g)); return }
  app.launching = g
  openOv('launch')
  // Cancel on the start screen takes the game away: nothing goes on after that
  const cancelled = () => app.launching?.id !== g.id
  { const u = await import('./appupdates.svelte'); await u.updateLauncherFor(u.launcherOf(g), g.title) }
  if (cancelled()) return
  const started = Date.now()
  // the virtual controller stands before the game looks for pads (or the person is asked about the pad first)
  if (!(await (await import('./padfx.svelte')).padBefore(g.id))) { if (!cancelled()) { closeOv('launch'); app.launching = null } return }
  if (cancelled()) return
  // unclaimed saves just went to this player: one calm line, after the start screen
  losslessHint ??= api.onLosslessHint(title => toast(tf('Lossless Scaling was already running: the profile for {0} applies after you restart Lossless Scaling.', raw(title)), 9000))
  fullscreenHint ??= api.onFullscreenHint(title => toast(tf('{0} ran in exclusive fullscreen, which cannot be changed from outside. In its display settings, choose Borderless or Windowed.', raw(title)), 12000))
  savesNotice ??= api.onSavesClaimed(name => toast(tf("The saves already on this PC now belong to {0}. You can change this on the game's page under Players.", raw(name)), 8000))
  await savesNotice.catch(() => {})
  // a program added to this game that could not be started: said plainly, the game starts anyway
  withNotice ??= api.onWithGameProblem(p => toast(tf({ missing: '{0} was not found. The game starts without it.', notprogram: '{0} is not a program Obsydyn can start.', noprefix: '{0} cannot run beside this game: Obsydyn does not know its Proton or Wine folder.', admin: '{0} needs administrator rights. Obsydyn does not start it that way.', failed: '{0} could not be started.' }[p.kind], raw(p.name)), 8000))
  await withNotice.catch(() => {})
  if (cancelled()) return
  const r = await api.launch(g.id, pid(), approved, pin).catch(e => ({ ok: false, status: 'error', message: String(e) }))
  // cancelled while it was starting: it is closed again
  const stop = () => { if (r.ok) { markQuit(g.id); pollNow().then(() => api.quitGame(g.id)).catch(() => {}) } }
  if (cancelled()) { stop(); return }
  // this profile's Steam account is not remembered by Steam: say how to add it, keep the screen open
  if (r.status === 'steam_account') { const m = await import('./steamacc.svelte'); m.steamSw.name = ''; m.steamSw.ask = r.message; return }
  { const m = await import('./steamacc.svelte'); m.steamSwitchReset() }
  const wait = Math.max(0, 1600 - (Date.now() - started))
  setTimeout(async () => {
    if (cancelled()) { stop(); return }
    // seen as running before it stops counting as starting: in between, the controller was set back to Obsydyn's own mode
    if (r.ok) { await pollNow().catch(() => {}); if (cancelled()) { stop(); return } }
    closeOv('launch'); app.launching = null
    // without Steam, or why it goes through Steam after all: said once, and remembered for "it stopped"
    if (r.ok) { if (r.message.startsWith('Started without Steam')) directStarts.add(g.id); else directStarts.delete(g.id); if (r.message !== 'Started') toast(tr(r.message), 6000) }
    if (r.ok) { updateWhilePlaying(g); helperAtStart(g); import('./trophies.svelte').then(m => { m.watchTrophies(g); m.clipAuto() }); import('./playing.svelte').then(m => m.volumeStart(g)) }
    else if (r.status === 'need_approval') {
      app.detailFor = g; app.approveFor = 'share'; openOv('approve')
    } else if (r.status === 'save_owner') {
      app.saveOwnerFor = g; app.saveOwnerPlay = true; openOv('saveowner')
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
/** Games whose last start went without Steam. */
const directStarts = new Set<string>()
/** One start the other way ("Without Steam" / "With Steam"); the game's saved choice stays. */
export async function playOtherWay(g: Game, way: 'with' | 'without') {
  const key = 'steamstart:' + g.id, before = gs(key, '')
  await setG(key, way)
  try { await playGame(g) } finally { await setG(key, before) }
}
const quitAsked = new Set<string>()
export const markQuit = (id: string) => quitAsked.add(id)
let polls = 0
const fronted = new Set<string>()
/** Brings a store-started game's window forward as soon as it has one; if none shows up in about
 *  25 seconds, Obsydyn steps back to the taskbar so the game behind it is on screen. */
/** Many games open a small window first (anti-cheat, a splash). When it closes, the system gives the focus to the window
 *  behind it, Obsydyn, and the game hears no controller. For the first 40 seconds the game gets it again, unless the
 *  person opened something here. */
async function staysThere(id: string) {
  for (let i = 0, again = 0; i < 20 && again < 4; i++) {
    await new Promise(res => setTimeout(res, 2000))
    if (!app.running.some(r => r.game === id) || hasOv('control') || document.documentElement.dataset.bar !== undefined) return
    if (document.hasFocus()) { again++; await api.focusGame(id).catch(() => false) }
  }
}
async function handOver(id: string) {
  for (let i = 0; i < 16; i++) {
    if (!app.running.some(r => r.game === id)) return
    if (await api.focusGame(id).catch(() => false)) return staysThere(id)
    await new Promise(res => setTimeout(res, 1600))
  }
  if (app.running.some(r => r.game === id)) api.toDesktop().catch(() => {})
}
export async function pollNow() {
  const [run, ended] = await api.pollRuns()
  // every few seconds: games that run without Obsydyn having started them are noticed and saved as plays
  // on Linux each look can cost a program list from the host: half as often while nothing was started here
  if (++polls % (/Linux/.test(navigator.userAgent) && !app.running.length && !document.hidden ? 10 : 5) === 0 && profile()) api.trackExternal(pid()).then(x => { if (x.join() !== app.external.join()) app.external = x }).catch(() => {})
  // "stopped right after starting" counts from when the game's own program appeared, not from the click:
  // a store may sign in or update first
  for (const r of run) if (!startedAt.has(r.game) || app.running.some(p => p.game === r.game && p.starting && !r.starting)) startedAt.set(r.game, Date.now())
  const was = app.running.length
  const prev = app.running
  // an empty list again is no change: without this everything that reads it ran again every second
  if (run.length || prev.length) app.running = run
  // a game its store started (Epic, Steam, Xbox...) opens behind Obsydyn: Windows does not let it take
  // the front from another program. Once its own program is seen, Obsydyn hands the screen over.
  for (const r of run) {
    // closed itself so that Steam starts it again: it is brought to the front once more afterwards
    if (r.starting) { fronted.delete(r.game); continue }
    if (fronted.has(r.game)) continue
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
      // "~id": a start without Steam showed that the game needs Steam: start it again the normal way
      if (raw.startsWith('~')) {
        const g = byId(raw.slice(1))
        startedAt.delete(raw.slice(1)); quitAsked.delete(raw.slice(1))
        if (g) { toast(tf('{0} needs Steam. Starting it through Steam.', g.title), 6000); setTimeout(() => playGame(g), 300) }
        continue
      }
      // "!id": a game its store was asked to start but whose program never appeared
      const id = raw.startsWith('!') ? raw.slice(1) : raw
      if (raw !== id) {
        const g = byId(id)
        startedAt.delete(id); quitAsked.delete(id)
        if (g) { app.crash = { id, title: g.title, notStarted: true, store: g.source }; openOv('crash'); import('./start.svelte').then(m => m.comeBack()) }
        continue
      }
      import('./playing.svelte').then(m => m.volumeEnd(id))
      import('./libmeta.svelte').then(m => m.markPlayed(id))
      const g = byId(id)
      const short = Date.now() - (startedAt.get(id) ?? Date.now()) < 15000 && !quitAsked.has(id)
      const secs = prev.find(r => r.game === id)?.elapsed_secs ?? (Date.now() - (startedAt.get(id) ?? Date.now())) / 1000
      startedAt.delete(id); quitAsked.delete(id)
      if (g && short) { app.crash = { id, title: g.title, direct: directStarts.has(id), store: g.source }; openOv('crash'); import('./start.svelte').then(m => m.comeBack()) }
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
    const file = await api.takeScreenshot(g ? fileTitle(g.title) : 'Screenshot')
    // the picture frame shows a screenshot only to whoever took it
    import('./rahmenstate.svelte').then(m => m.noteShot(file))
    await loadShots()
    toast('Screenshot saved to Pictures/Obsydyn', 3200, 'cap')
  } catch (e) { toast('Screenshot failed: ' + String(e)) }
}

// ---- desktop mode ----
/** Obsydyn steps aside so the desktop can be used; Guide (or the Windows key) brings it back. */
export async function toDesktop() {
  if (!app.native) { toast('Desktop mode works in the Obsydyn app, not in this browser view'); return }
  for (const o of [...app.ov]) closeOv(o)
  toast('Press [guide] to come back', 2500)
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
    // by itself: it downloads quietly and installs when Obsydyn is idle on Home, or when it closes
    if (selfOn() && r.download && !r.download.endsWith('.flatpak') && failed(r.version) < 2) { selfUpdate(r); return }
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

/** "Install updates by themselves": on unless turned off, or unless "Ask me" was chosen before this switch existed. */
export const selfOn = () => gbool('upd_self', gs('upd_mode', '') !== 'ask')
/** A background download that failed: tried again after an hour, not every few seconds. */
let dlFailed = { version: '', at: 0 }

let lastInput = Date.now()
let selfBusy = false
if (typeof window !== 'undefined') for (const e of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart']) window.addEventListener(e, () => { lastInput = Date.now() }, { passive: true })
// a controller counts too: a pressed button or a pushed stick
api.onPadState(m => { if (m.buttons !== 0 || m.lt > 0.1 || m.rt > 0.1 || m.axes.some(a => Math.abs(a) > 0.3)) lastInput = Date.now() }).catch(() => {})

async function selfUpdate(r: import('./api').Release) {
  // the Flatpak updates through flatpak: its file would be downloaded for nothing
  if (r.download?.endsWith('.flatpak')) return
  // while a game runs nothing is downloaded; the next look after it tries again
  if (selfBusy || app.updFor === r.version || app.running.length || app.offline || !r.download || failed(r.version) >= 2) return
  if (dlFailed.version === r.version && Date.now() - dlFailed.at < 3_600_000) return
  selfBusy = true
  app.updFor = r.version
  try {
    const [file, bps] = await api.updateDownload(r.download)
    if (bps > 0) await setG('upd_speed', String(bps))
    app.updFile = file
  } catch { app.updFor = ''; app.updFile = ''; dlFailed = { version: r.version, at: Date.now() } }
  selfBusy = false
}

/** Every 15 seconds: a downloaded update installs when nothing is going on (Home, no game, no card open, nobody touching it). */
function selfTick() {
  const r = app.updRel
  if (!selfOn() || !r || app.upd === 'installing') return
  if (!app.updFile) { selfUpdate(r); return }
  if (app.updFor !== r.version || failed(r.version) >= 2) return
  if (app.running.length || app.launching || app.tab !== 'home' || app.ov.length || app.intro || !app.ready) return
  if (Date.now() - lastInput < 60_000) return
  installUpdate(true)
}

export async function installUpdate(auto: unknown = false) {
  const r = app.updRel
  if (!r?.download) { if (r?.page) api.openUrl(r.page).catch(() => {}); return }
  if (app.running.length) { toast('Close the running game first'); return }
  app.upd = 'installing'
  await setG('upd_from', app.version)
  await setG('upd_to', r.version)
  await setG('upd_by', auto === true ? 'self' : '')
  await setG('upd_notes', JSON.stringify(notesHeads(r.notes, (r.versions?.length ?? 0) > 1 ? 10 : 5)))
  try {
    if (app.updFile && app.updFor === r.version) await api.updateApply(app.updFile)
    else await api.installUpdate(r.download)
  } catch (e) { app.upd = 'available'; await setG('upd_from', ''); await setG('upd_fail:' + r.version, String(failed(r.version) + 1)); toast(String(e)) }
}

/** After a restart: did the update arrive? If not, it counts as a failed try. */
export async function updateArrived(): Promise<boolean> {
  const from = gs('upd_from', ''), to = gs('upd_to', '')
  if (!from) return false
  await setG('upd_from', '')
  const self = gs('upd_by', '') === 'self'
  if (self) await setG('upd_by', '')
  if (app.version === from && to) { await setG('upd_fail:' + to, String(failed(to) + 1)); toast(`The update to ${to} did not install. Obsydyn is still on ${from}.`, 6000); return false }
  // an older Obsydyn saved only the newest version's notes: gather every version since the old one
  try {
    const all = await Promise.race([api.updateNotesSince(from), new Promise<string>((_, no) => setTimeout(() => no(new Error('slow')), 3000))])
    const h = notesHeads(all, 10)
    if (h.length) await setG('upd_notes', JSON.stringify(h))
  } catch {}
  // an update that came by itself is told in one calm line, without the update screen
  if (self) { toast(tf('Updated to {0}', app.version), 6000); return false }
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
  // Linux: F1 to F12 that change the volume instead are told once, with the way to turn them around
  if (/Linux/.test(navigator.userAgent) && (window as any).__TAURI_INTERNALS__ && !gbool('fkeys_told')) setTimeout(() => api.fkeysStatus().then(s => {
    if (s.tell && !app.running.length) { setG('fkeys_told', 'true'); toast(tr('F1 to F12 on your keyboard act as volume and media keys. Settings, Controllers, Keyboard turns them into function keys.'), 10000) }
  }).catch(() => {}), 25000)
  const m = updMode()
  // installing at start checks right away, every start
  if (m === 'start' || m === 'both') setTimeout(() => checkUpdates(true, true), 4000)
  const tick = () => { if (gbool('upd_auto', true) && Date.now() - Number(gs('upd_last', '0')) > 20 * 3600 * 1000) checkUpdates(true) }
  // once per start the news is fetched even when the last check was recent, so Settings and the power menu
  // know of a waiting update right away (checkUpdates tells only once per version)
  setTimeout(() => { if (gbool('upd_auto', true) && !app.updRel && app.upd === 'idle') checkUpdates(true); else tick() }, 15000)
  setInterval(tick, 3600 * 1000)
  setInterval(selfTick, 15000)
}
