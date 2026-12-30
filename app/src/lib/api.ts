export interface Release { version: string; prerelease: boolean; notes: string; page: string; download: string | null; size: number; versions?: string[] }
export interface NewsItem { title: string; body: string; url: string; author: string; feed: string; date: number }
export interface ConfigFile { path: string; name: string; place: string; size: number; backed_up: boolean }
export type ProtonStatus = { linux: boolean; umu: string | null; protons: { name: string; path: string }[]; mangohud: boolean; gamemode: boolean; ge_auto: boolean; install_hint: string }
export type ProtonCfg = { managed: boolean; proton: string; dxvk: boolean; fsr: boolean; mangohud: boolean; gamemode: boolean; env: string; args: string; game_id: string; store: string; winetricks: string; lang_env: boolean; installer: string; gog_id: string; dll: string; sync: string; wayland: boolean; hdr: boolean; laa: boolean; log: boolean }
export type InstallerInfo = { path: string; kind: string; title: string }
export type ProtonFound = { title: string; store: string; umu_id: string; by: string }
export type ProtonCand = { exe: string; name: string; why: string; score: number }
export type LangInfo = { chosen: string; obsydyn: string; effective: string | null; method: string; sentence: string; detail: string; languages: { code: string; name: string }[]; steam_app: string | null; refused: string | null; restorable: boolean; source: string }
export type WithItem = { path: string; args: string; after: number; close: boolean; on: boolean; name: string; missing: boolean; launch_option: string | null; heroic_value?: string | null }
export type WithInfo = { items: WithItem[]; anticheat: boolean; steam_linux: boolean; bakkes?: { way: 'steam' | 'heroic' | 'legendary' | 'epic'; on: boolean; found: boolean } | null }
export type WithProblem = { kind: 'missing' | 'notprogram' | 'noprefix' | 'admin' | 'failed'; name: string }
export type NameInfo = { kind: 'emulator' | 'config' | 'account' | 'none'; who: string; name: string | null; sentence: string; game_on: boolean; profile_on: boolean; restorable: boolean; steam_edit: boolean }
export type SteamLangInfo = { emu: boolean; manifest: boolean; current: string | null; backup: boolean; running: boolean; available: { api: string; label: string }[] }
export type SteamLangResult = { status: 'done' | 'needs_close' | 'fallback' | 'error'; message: string }
export type ButtonInfo = { chosen: string; style: string; pad: string; action: string; sentence: string; detail: string; patch: { applied: boolean; listed: string | null; allowed: boolean; reason: string; warning: string }; mod_hint: { name: string; url: string } | null; state?: ButtonState; state_text?: string; detected?: string[] }
export type ButtonState = 'set' | 'ps' | 'steam' | 'likely' | 'hint' | 'helper'
export type ButtonRow = { id: string; title: string; store: string; group: 'auto' | 'self' | 'steam' | 'none'; method: string; reason: string; hint: string; engine: string | null; steam_app: string | null; mod_hint: { name: string; url: string } | null; helper?: string | null; state: ButtonState; state_text: string; detect?: { engine: string | null; libs: string[] } | null; steam_support?: string; basis?: string }
export type HelperGlyph = { set: string; id: string; label: string }
export type HelperCard = { layout: string; layout_name: string; pad: string; pad_name: string; known: boolean; needed: boolean; remapped: boolean; says: string; rows: { game: HelperGlyph; pad: HelperGlyph | null }[] }
export interface WorkshopItem { id: string; title: string; size: number; updated: number; pending: boolean }
export interface WorkshopInfo { available: boolean; items: WorkshopItem[]; pending: boolean; size_on_disk: number; last_updated: number }
export interface StartOption { index: number; label: string; detail: string; kind: string }
export interface Shot { path: string; thumb: string; title: string; ts: number }
export interface Suggestion { title: string; exe: string }
export interface Candidate { exe: string; title: string; score: number; why: string }
export interface StartLog { at: number; program: string; args: string[]; env: string[]; ok: boolean; message: string; via: string }
export interface StartInfo { launcher: string; log: StartLog | null; hooks: string; cache: string; /** the last lines umu, Proton or Wine printed, and what they mean */ run?: string; why?: string }
export interface StoreItem { id: string; title: string; sub: string; store: string; img: string; small?: string; hero: string; url: string; price: string; was: string; tag: string; cents?: number; off?: number; linux?: boolean; pad?: boolean; score?: number }
export interface AppUpdate { id: string; name: string; version: string; available: string }
export interface StoreSection { name: string; items: StoreItem[] }
export interface StoreDetails { about: string; genres: string[]; developers: string[]; released: string; metacritic: number | null; shots: string[]; trailer: string | null; controller: string; platforms: string[]; price: string; was: string; soon?: boolean; cents?: number; off?: number; modes?: string[]; thumbs?: string[]; movie_thumb?: string | null; achievements?: number; age?: string; dlc?: number; reqs?: string }
/** A store item with what the lists and filters add: user rating in percent, players now, release date (Unix seconds). */
export interface Rich extends StoreItem { rating?: number; pop?: number; release?: number }
export interface Offer { store: string; logo: string; cur: string; note: string; price: string; was: string; off: number; cents: number; url: string }
export interface Compare { game: string; steam_app: string; offers: Offer[]; lowest: string; lowest_cents: number; lowest_when: number; shots: string[]; /** the offer the Buy button opens (index into offers) */ buy?: number | null }
export interface Reviews { label: string; percent: number; total: number }
export interface WishNow { id: string; cents: number; was: number; off: number; text: string; soon: boolean; alert: '' | 'cheaper' | 'free' | 'released' }
export interface WikiSite { name: string; base: string; icon: string | null }
export interface WikiPage { title: string; html: string; url: string }
/** Every picture SteamGridDB has for a game: [full picture, small preview]. */
export interface ArtChoices { tile: [string, string][]; hero: [string, string][]; logo: [string, string][]; icon: [string, string][] }
/** Browser preview: Fandom answers browsers directly (origin=*), so the wiki works there too. */
const fandom = (base: string, q: string) => fetch(`${base}/api.php?${q}&format=json&origin=*`).then(r => r.json())
export interface FreeGame { id: string; title: string; sub: string; store: string; img: string; url: string; when: string }
// Backend access. Inside Tauri it calls the Rust core. In a plain browser it uses a small
// in-memory copy of the same commands, so the whole UI can be developed and tested without the native shell.
import { mockInfo, mockOverview, mockBackup, mockRestore, mockDelete, mockPrune, mockCloudInfo, mockSetDir, mockFacts, mockSync } from './savescenery'
import type { Bootstrap, CoreGame, LaunchResult, Profile, RunInfo } from './types'
import { storeMock } from './storemock'
import { W3A_CMDS, w3aMock, type ModsView, type ModFound, type PerfHistory, type LanState, type LanPeer, type LanServer, type HandLevel } from './w3atypes'

export const native = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

type Mock = {
  profiles: Profile[]
  next: number
  settings: Record<string, Record<string, string>>
  plays: { p: number; g: string; s: number; a?: number }[]
}

const BUTTON_ROWS = [
  { id: 'recomp:zelda64', title: 'Zelda 64: Recompiled', store: 'recomp', group: 'auto', method: "Writes the button style into the game's own settings file before it starts.", reason: '', hint: '', engine: null, steam_app: null, mod_hint: null, state: 'set', state_text: '', helper: 'n64' },
  { id: 'recomp:rl:mkw-recomp', title: 'MKW Recomp', store: 'recomp', group: 'auto', method: "Writes the button style into the game's own settings file before it starts.", reason: '', hint: '', engine: null, steam_app: null, mod_hint: null, state: 'set', state_text: '', helper: 'switch' },
  { id: 'app:retroarch', title: 'RetroArch', store: 'app', group: 'auto', method: "Writes the button style into the game's own settings file before it starts.", reason: '', hint: '', engine: null, steam_app: null, mod_hint: null, state: 'set', state_text: '' },
  { id: 'steam:367520', title: 'Hollow Knight', store: 'steam', group: 'self', method: '', reason: 'It shows PlayStation and Nintendo buttons when it sees such a controller.', hint: '', engine: 'Unity', steam_app: '367520', mod_hint: null, state: 'ps', state_text: '' },
  { id: 'steam:1145360', title: 'Hades', store: 'steam', group: 'self', method: '', reason: 'It shows Xbox, PlayStation or Nintendo buttons by the controller in use.', hint: '', engine: null, steam_app: '1145360', mod_hint: null, state: 'ps', state_text: '' },
  { id: 'steam:1245620', title: 'Elden Ring', store: 'steam', group: 'steam', method: '', reason: "Not in Obsydyn's database yet. Steam Input gives games that support it your controller's buttons.", hint: '', engine: null, steam_app: '1245620', mod_hint: null, state: 'steam', state_text: '' },
  { id: 'steam:582010', title: 'Monster Hunter: World', store: 'steam', group: 'none', method: '', reason: "Only the game's own option changes this.", hint: 'Open Interface, then Gamepad Button Icon Selection, and pick Type 2 for PlayStation (Type 1 and 3 are Xbox).', engine: null, steam_app: '582010', mod_hint: null, state: 'helper', state_text: '' },
  { id: 'steam:1551360', title: 'Forza Horizon 5', store: 'steam', group: 'none', method: '', reason: 'The game only knows Xbox buttons.', hint: '', engine: null, steam_app: '1551360', mod_hint: { name: 'PlayStation prompts for Forza Horizon 5 (Nexus Mods)', url: 'https://www.nexusmods.com/forzahorizon5/mods/99' } },
  { id: 'steam:945360', title: 'Among Us', store: 'steam', group: 'none', method: '', reason: 'The game only knows Xbox buttons.', hint: '', engine: 'Unity', steam_app: '945360', mod_hint: null, state: 'helper', state_text: '' },
] as const

const KEY = 'obsydyn.mock.v1'
function load(): Mock {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return JSON.parse(raw)
  } catch {}
  return { profiles: [], next: 1, settings: {}, plays: [] }
}
let M: Mock = load()
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(M)) } catch {} }
export function resetMock() { M = { profiles: [], next: 1, settings: {}, plays: [] }; persist() }

const demoRuns = new Map<string, { p: number; t0: number; quitAsked: number | null }>()

export interface CalibInfo { display: { id: string; name: string; hdr: boolean; methods: string[]; saturation: boolean; foreign: boolean } | null; record: { name: string; method: string } | null }

async function core<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (native) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<T>(cmd, args)
  }
  return mock<T>(cmd, args ?? {})
}

/** Settings, Extras: one tool Obsydyn uses (see toolsetup.rs). The words for people are in toolsui.ts. */
export type Tool = { id: string; state: 'ready' | 'missing' | 'update'; source: '' | 'system' | 'own' | 'umu' | 'flatpak' | 'game'; version: string; latest: string; size: number; size_approx: boolean; installable: boolean; removable: boolean; blocker: '' | 'python3' | 'system' | 'flatpak'; admin: boolean }
export type ToolPlanItem = { id: string; version: string; size: number; admin: boolean }
export type ToolJob = { active: boolean; id: string; phase: '' | 'download' | 'verify' | 'unpack' | 'place'; fraction: number; left: string[]; done: string[]; /** tools that could not be fetched, each with its reason */ failed?: [string, string][]; error: string; cancelled: boolean }
export type SgdbGame = { id: number; name: string; year: number | null; thumb: string | null }
export type TricksStatus = { kind: 'umu' | 'steam' | 'wine' | 'none'; ready: boolean; why: '' | 'not_linux' | 'no_prefix' | 'no_protontricks' | 'umu_missing' | 'no_tools' | 'no_winetricks' | 'game_running' | 'no_prefix_launcher' | 'launcher'; prefix: string; prefix_exists: boolean; installed: string[]; steam: boolean; steam_open: boolean; game_running: boolean; protontricks: '' | 'native' | 'flatpak'; flatpak: boolean; who: '' | 'obsydyn' | 'steam' | 'steamshortcut' | 'heroic' | 'lutris' | 'bottles'; hidden: boolean; launcher: '' | 'heroic' | 'lutris' | 'bottles'; launcher_why: string; launcher_flatpak: boolean }
export type TricksJob = { active: boolean; game: string; what: '' | 'components' | 'install'; verbs: string[]; line: string; tail: string[]; ok: boolean; cancelled: boolean; done: string[]; missing: string[]; error: string }
/** Per-game look (reshade.rs): ReShade on Windows, vkBasalt on Linux. */
export type LookValues = { preset: string; on: boolean; sharpness: number; saturation: number; contrast: number; vibrance: number; grain: number; vignette: number; bloom: number; mono: number; scan: number }
export type LookStatus = { platform: 'windows' | 'linux'; folder: string; exe: string; bits: number; apis: string[]; how: string; dll: string; dlls: string[]; blocker: string; anticheat: string; installed: boolean; installed_dll: string; version: string; backup: boolean; other_dll: boolean; shaders: boolean; vkbasalt: boolean; look: LookValues; presets: LookValues[] }
const LOOK_PRESETS: LookValues[] = [
  { preset: 'natural', on: true, sharpness: 20, saturation: 5, contrast: 5, vibrance: 20, grain: 0, vignette: 0, bloom: 0, mono: 0, scan: 0 },
  { preset: 'vivid', on: true, sharpness: 30, saturation: 25, contrast: 10, vibrance: 50, grain: 0, vignette: 10, bloom: 10, mono: 0, scan: 0 },
  { preset: 'cinematic', on: true, sharpness: 10, saturation: -10, contrast: 20, vibrance: 0, grain: 25, vignette: 40, bloom: 20, mono: 0, scan: 0 },
  { preset: 'sharp', on: true, sharpness: 70, saturation: 0, contrast: 8, vibrance: 10, grain: 0, vignette: 0, bloom: 0, mono: 0, scan: 0 },
  { preset: 'retro_crt', on: true, sharpness: 0, saturation: 15, contrast: 15, vibrance: 0, grain: 10, vignette: 45, bloom: 25, mono: 0, scan: 60 },
  { preset: 'bw', on: true, sharpness: 15, saturation: 0, contrast: 15, vibrance: 0, grain: 10, vignette: 20, bloom: 0, mono: 100, scan: 0 },
  { preset: 'off', on: false, sharpness: 0, saturation: 0, contrast: 0, vibrance: 0, grain: 0, vignette: 0, bloom: 0, mono: 0, scan: 0 },
]
const mockLookState = { look: LOOK_PRESETS[6], installed: false, shaders: false }
function mockLookStatus(): LookStatus {
  const linux = typeof location !== 'undefined' && /plat=linux/.test(location.search)
  const anti = typeof location !== 'undefined' && /anticheat=1/.test(location.search)
  const s = mockLookState
  return { platform: linux ? 'linux' : 'windows', folder: 'C:/Games/Sample', exe: 'C:/Games/Sample/Game.exe', bits: 64, apis: ['DirectX 11'], how: 'imports', dll: 'dxgi.dll', dlls: ['dxgi.dll'], blocker: anti ? 'This game has anti-cheat (EasyAntiCheat). Obsydyn leaves it alone, because a changed dll next to it can get an account banned.' : '', anticheat: anti ? 'EasyAntiCheat' : '', installed: !linux && s.installed, installed_dll: 'dxgi.dll', version: '6.9.0', backup: false, other_dll: false, shaders: s.shaders, vkbasalt: linux, look: s.look, presets: LOOK_PRESETS }
}
const mockTricksListeners = new Set<(j: TricksJob) => void>()
const mockToolListeners = new Set<(j: ToolJob) => void>()
const mockTricksHave: string[] = ['vcrun2015', 'corefonts']
let mockTricksJob: TricksJob = { active: false, game: '', what: '', verbs: [], line: '', tail: [], ok: false, cancelled: false, done: [], missing: [], error: '' }
function mockTricksRun(game: string, verbs: string[]) {
  const push = (p: Partial<TricksJob>) => { mockTricksJob = { ...mockTricksJob, ...p }; mockTricksListeners.forEach(f => f(mockTricksJob)) }
  push({ active: true, game, what: 'components', verbs, line: 'Using winetricks 20260101 with GE-Proton10-3', tail: [], ok: false, done: [], missing: [], error: '' })
  verbs.forEach((v, i) => setTimeout(() => push({ line: 'Executing w_do_call ' + v, tail: [...mockTricksJob.tail, 'Executing w_do_call ' + v] }), 500 * (i + 1)))
  setTimeout(() => { for (const v of verbs) if (!mockTricksHave.includes(v)) mockTricksHave.push(v); push({ active: false, ok: true, done: verbs, missing: [] }) }, 500 * (verbs.length + 1))
}
const mockTools: Tool[] = [
  { id: 'umu', state: 'missing', source: '', version: '', latest: '1.4.4', size: 430080, size_approx: false, installable: true, removable: false, blocker: '', admin: false },
  { id: 'ge-proton', state: 'missing', source: '', version: '', latest: 'GE-Proton11-19', size: 599002993, size_approx: false, installable: true, removable: false, blocker: '', admin: false },
  { id: 'mangohud', state: 'ready', source: 'system', version: '', latest: '', size: 0, size_approx: false, installable: false, removable: false, blocker: 'system', admin: false },
  { id: 'gamescope', state: 'ready', source: 'system', version: '', latest: '', size: 0, size_approx: false, installable: false, removable: false, blocker: 'system', admin: false },
  { id: 'gamemode', state: 'missing', source: '', version: '', latest: '', size: 0, size_approx: false, installable: false, removable: false, blocker: 'system', admin: false },
  { id: 'winetricks', state: 'ready', source: 'umu', version: '', latest: '', size: 0, size_approx: false, installable: false, removable: false, blocker: 'system', admin: false },
  { id: 'protontricks', state: 'missing', source: '', version: '', latest: '', size: 20000000, size_approx: true, installable: false, removable: false, blocker: '', admin: false },
  { id: 'recorder', state: 'missing', source: '', version: '', latest: '', size: 0, size_approx: false, installable: false, removable: false, blocker: 'system', admin: false },
  { id: 'whisper', state: 'missing', source: '', version: '', latest: '1.9.5', size: 68636053, size_approx: false, installable: true, removable: false, blocker: '', admin: false },
  { id: 'whisper-small', state: 'missing', source: '', version: '', latest: '1.9.5', size: 199013915, size_approx: false, installable: true, removable: false, blocker: '', admin: false },
  { id: 'ytdlp', state: 'ready', source: 'own', version: '2026.12.01', latest: '2026.12.12', size: 36000000, size_approx: false, installable: true, removable: true, blocker: '', admin: false },
  { id: 'vkbasalt', state: 'ready', source: 'system', version: '', latest: '', size: 0, size_approx: false, installable: false, removable: false, blocker: 'system', admin: false },
  { id: 'vigembus', state: 'update', source: 'system', version: '1.21.442.0', latest: 'v1.22.0', size: 6278576, size_approx: false, installable: true, removable: true, blocker: '', admin: true },
  { id: 'hidhide', state: 'missing', source: '', version: '', latest: 'v1.5.230.0', size: 3000000, size_approx: false, installable: true, removable: false, blocker: '', admin: true },
  { id: 'reshade', state: 'ready', source: 'game', version: '', latest: '', size: 0, size_approx: false, installable: false, removable: false, blocker: '', admin: false },
]
let mockDictateStop: ((text: string) => void) | undefined
const mockWin = ['vigembus', 'hidhide', 'reshade', 'ytdlp', 'whisper', 'whisper-small']
const mockLin = ['umu', 'ge-proton', 'mangohud', 'gamescope', 'gamemode', 'winetricks', 'protontricks', 'recorder', 'vkbasalt', 'reshade', 'ytdlp', 'whisper', 'whisper-small']
const mockToolsHere = () => mockTools.filter(t => ((typeof location !== 'undefined' && /plat=linux/.test(location.search)) ? mockLin : mockWin).includes(t.id)).map(t => ({ ...t }))
function mockToolsInstall(ids: string[]) {
  const emit = (j: Partial<ToolJob>) => mockToolListeners.forEach(f => f({ active: true, id: '', phase: '', fraction: 0, left: [], done: [], error: '', cancelled: false, ...j }))
  let n = 0
  const queue = [...ids]
  const run = () => {
    const id = queue.shift()
    if (!id) { emit({ active: false }); return }
    n = 0
    const t = setInterval(() => {
      n += 0.1
      if (n >= 1) { clearInterval(t); const m = mockTools.find(x => x.id === id); if (m) { m.state = 'ready'; m.source = 'own'; m.version = m.latest; m.removable = true } emit({ id, phase: 'place', fraction: 1, left: [...queue] }); setTimeout(run, 200); return }
      emit({ id, phase: n < 0.75 ? 'download' : n < 0.85 ? 'verify' : 'unpack', fraction: n < 0.75 ? n / 0.75 : (n % 0.1) * 10, left: [...queue] })
    }, 250)
  }
  run()
}

/** Roles and links only, never private data: who is an adult, a child or a guest, whose child is whose, who is PC admin. */
export type AcctView = { id: number; role: 'adult' | 'child' | 'guest'; admin: boolean; parents: number[]; has_pin: boolean; /** the signed-in profile manages this child */ mine: boolean }
export type AccountsView = { admin: number | null; actor: number | null; list: AcctView[] }
export type ParentAsk = { needs: boolean; names: string[] }
export type PinResult = { ok: boolean; /** seconds to wait before the next try */ locked: number; left: number }
export type FamilyStatus = { used: number; limit: number | null; /** every weekday's limit in seconds (Monday first), null = none */ week: (number | null)[]; /** today, Monday = 0 */ weekday: number; bonus: number; bed_left: number | null; bed_ok: boolean; mode: string; has_parent_pin: boolean }
/** All apps: a program of this PC with its time in front (seconds, the signed-in profile's own). */
export type PcAppView = { id: string; name: string; hidden: boolean; today: number; week: number }
export type AppRow = { app: string; secs: number }
/** Time in programs: seven days (the last is today), the programs of each day and of the week, the average per weekday (Monday first). */
export type AppsSummary = { today: number; weekday: number; days: number[]; by_day: AppRow[][]; week: AppRow[]; weekday_avg: number[] }
export type AppsTime = { profile: number; summary: AppsSummary; names: Record<string, string> }
export type FamilyReport = { days: [string, number, number][]; top: [string, number][]; hits: [string, number][]; total: number }
/** The parents' overview of a child (parentrep.rs): 30 days, 8 weeks, this and last week and month, games, programs, limits. */
export type FamTot = { games: number; apps: number; days: number; best: [string, number]; sessions: number; longest: number }
export type FamItem = { id: string; title: string; week: number; month: number; before: number }
export type FamOverview = {
  profile: number
  days: { date: string; wd: number; secs: number; apps: number; limit: number | null }[]
  weeks: { from: string; secs: number; apps: number }[]
  week: FamTot; prev_week: FamTot; month: FamTot; prev_month: FamTot
  games: FamItem[]; apps: FamItem[]
  hits_week: [string, number][]; hits_month: [string, number][]
  limit_days_month: number; limit_days_week: number; limits: (number | null)[]
}
export type Sitting = { id: number; game: string; title: string; started: number; end: number; secs: number; open: boolean; shots: { path: string; thumb: string; ts: number }[]; shot_count: number }
export type ComparePerson = { id: number; name: string; secs: number; week: number; trophies: number; games: number }
export type HomeCompare = { me: number; me_ok: boolean; people: ComparePerson[]; shared: { game: string; title: string; by: [number, number][] }[]; waiting: string[]; trophy_total: number }
export type HkController = { id: string; admin: boolean }
/** Apple Home: status is off, starting, running or error; error is a code (port_denied, port_busy, port_failed, mdns, accept, data_dir, keys) */
export type HkState = { enabled: boolean; consent: boolean; status: 'off' | 'starting' | 'running' | 'error'; error: string; detail: string; name: string; port: number; paired: boolean; controllers: HkController[]; selected: string[]; auto_new: boolean; launcher: boolean; report_running: boolean; off_closes: boolean; exposed: number; limit: number; truncated: boolean; reach: 'none' | 'connected' | 'pairing' | 'wrong_code' | 'paired' | 'signed_in'; firewall: string[] }
export type HkPairing = { code: string; uri: string; qr: string; setup_id: string }
// browser preview: a pretend bridge that remembers what is changed
const HKQR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" shape-rendering="crispEdges"><rect width="29" height="29" fill="#fff"/><path fill="#000" d="M2 2h7v7H2zM20 2h7v7h-7zM2 20h7v7H2zM4 4h3v3H4zM22 4h3v3h-3zM4 22h3v3H4zM11 2h2v2h-2zM14 4h3v2h-3zM11 7h2v2h-2zM16 8h2v3h-2zM2 11h2v2H2zM6 11h3v2H6zM11 11h4v2h-4zM17 12h3v2h-3zM22 11h5v2h-5zM3 15h4v2H3zM9 14h2v4H9zM13 15h3v3h-3zM18 16h2v2h-2zM22 15h2v4h-2zM25 16h2v2h-2zM11 20h3v2h-3zM16 20h2v5h-2zM20 21h3v2h-3zM24 20h3v3h-3zM12 24h2v3h-2zM20 25h5v2h-5z"/></svg>'
const PAPI: LocalApi = { mode: 'off', port: 47810, token: 'preview-token', url: '', guarded: false, young: false }
const HKSTATE: HkState = { enabled: false, consent: false, status: 'off', error: '', detail: '', name: 'Obsydyn', port: 0, paired: false, controllers: [], selected: [], auto_new: false, launcher: true, report_running: true, off_closes: false, exposed: 0, limit: 149, truncated: false, reach: 'none', firewall: [] }
const hkView = (): HkState => {
  const on = HKSTATE.enabled
  return { ...HKSTATE, status: on ? 'running' : 'off', port: on ? 51826 : 0, exposed: on ? Math.min(HKSTATE.limit, HKSTATE.selected.length + (HKSTATE.launcher ? 1 : 0)) : 0, paired: HKSTATE.controllers.length > 0, controllers: HKSTATE.controllers.map(c => ({ ...c })), selected: [...HKSTATE.selected] }
}
export interface LocalApi { mode: 'off' | 'local' | 'lan'; port: number; token: string; url: string; guarded: boolean; young: boolean }

/** What the PC setup step needs to know about the operating system. */
export type RecorderInfo = { on: boolean; record_for: string; profile: string; running: boolean; state: string; looked: number; playing: string[]; today: [string, number][]; found: [string, number][]; asked: boolean }
export type SysInfo = { os: 'windows' | 'linux'; distro: string; me: string; users: string[]; autologin: string | null; session: string | null; sessions: [string, string][]; console_users: string[]; login?: string }
export type Mode = { w: number; h: number; hz: number }
export type DisplayInfo = { current: Mode | null; modes: Mode[]; output: string }
export interface Screen { key: string; name: string; w: number; h: number }
export type AudioInfo = { volume: number | null; muted: boolean; outputs: [string, string, boolean][] }
/** Wi-Fi: signal is 0 to 100 */
export type WifiNet = { ssid: string; signal: number; secure: boolean; connected: boolean; known: boolean }
export type NetInfo = { wifi_present: boolean; wifi_on: boolean; ssid: string | null; signal: number | null; wired: { present: boolean; connected: boolean; name: string }; networks: WifiNet[] }
export type BtKind = 'controller' | 'headset' | 'speaker' | 'keyboard' | 'mouse' | 'phone' | 'computer' | 'other'
export type BtDevice = { id: string; name: string; kind: BtKind; paired: boolean; connected: boolean; rssi: number | null }
export type BtInfo = { present: boolean; on: boolean; devices: BtDevice[] }
/** supported: this system can do voice search. state: ready, no_mic, mic_denied, unsupported */
export type VoiceInfo = { supported: boolean; state: string; detail: string }
export type Heard = { text: string; confidence: 'high' | 'medium' | 'low' | 'rejected'; matches: { index: number; score: number }[]; start?: boolean }
// browser preview: a small home with a few networks and devices
const NETM: NetInfo = { wifi_present: true, wifi_on: true, ssid: 'Home 5G', signal: 82, wired: { present: true, connected: false, name: '' }, networks: [
  { ssid: 'Home 5G', signal: 82, secure: true, connected: true, known: true }, { ssid: 'Home 2.4', signal: 66, secure: true, connected: false, known: true },
  { ssid: 'Neighbours', signal: 54, secure: true, connected: false, known: false }, { ssid: 'Cafe Guest', signal: 38, secure: false, connected: false, known: false }, { ssid: 'FRITZ!Box 7590 KL', signal: 21, secure: true, connected: false, known: false } ] }
const BTM: BtInfo = { present: true, on: true, devices: [
  { id: 'a1', name: 'DualSense Wireless Controller', kind: 'controller', paired: true, connected: true, rssi: -48 }, { id: 'a2', name: 'Pulse 3D Wireless Headset', kind: 'headset', paired: true, connected: false, rssi: null },
  { id: 'a3', name: 'MX Keys Keyboard', kind: 'keyboard', paired: true, connected: false, rssi: null }, { id: 'a4', name: 'Xbox Wireless Controller', kind: 'controller', paired: false, connected: false, rssi: -61 },
  { id: 'a5', name: 'JBL Flip 6', kind: 'speaker', paired: false, connected: false, rssi: -72 } ] }
/** One line of Check this PC. status: ok, warn (found but cannot start), off (not installed), info */
export type Check = { id: string; group: string; name: string; status: 'ok' | 'warn' | 'off' | 'info'; detail: string; how: string; games: number; install: string | null }
// browser preview: what the check could say on a Bazzite PC with the usual launchers
const FL = '/var/lib/flatpak/exports/bin/'
const APP_HOW = 'Opens the app (flatpak or AppImage)'
const CHECKS: Check[] = ([
  ['tool:xdg-open', 'System', 'Link opener (xdg-open)', 'ok', '/usr/bin/xdg-open', '', 0, null],
  ['tool:flatpak', 'System', 'Flatpak', 'ok', '/usr/bin/flatpak', '', 0, null],
  ['tool:gamescope', 'System', 'gamescope', 'ok', '/usr/bin/gamescope', '', 0, null],
  ['steam', 'Games', 'Steam', 'ok', '24 games found, all can start', 'Starts through Steam', 24, null],
  ['heroic', 'Games', 'Heroic (Epic, GOG, Amazon)', 'ok', '6 games found, all can start', 'Starts through Heroic, with its Wine or Proton', 6, null],
  ['recomp', 'Games', 'PC ports and recomps', 'warn', '1 of 2 cannot start: Starship (/home/player/Games/Starship/Starship is missing)', "Starts the port's own program", 2, null],
  ['app:heroic', 'Apps', 'Heroic Games Launcher', 'ok', FL + 'com.heroicgameslauncher.hgl', APP_HOW, 1, null],
  ['app:modrinth', 'Apps', 'Modrinth App', 'ok', FL + 'com.modrinth.ModrinthApp', APP_HOW, 1, null],
  ['app:curseforge', 'Apps', 'CurseForge', 'off', 'Not installed, or not where Obsydyn looks.', APP_HOW, 0, 'https://www.curseforge.com/download/app'],
  ['app:lunar', 'Apps', 'Lunar Client', 'ok', '/home/player/Applications/Lunar Client-3.3.6.AppImage', APP_HOW, 1, null],
  ['app:prism', 'Apps', 'Prism Launcher', 'off', 'Not installed, or not where Obsydyn looks.', APP_HOW, 0, 'https://prismlauncher.org/download/'],
  ['app:mcpelauncher', 'Apps', 'Minecraft Bedrock', 'ok', FL + 'io.mrarm.mcpelauncher', APP_HOW, 1, null],
  ['emulators', 'Emulation', 'Emulators', 'ok', 'RetroArch, Dolphin, PCSX2', '', 0, null],
] as [string, string, string, Check['status'], string, string, number, string | null][]).map(([id, group, name, status, detail, how, games, install]) => ({ id, group, name, status, detail, how, games, install }))
const DISP: DisplayInfo ={ output: 'HDMI-A-1', current: { w: 1920, h: 1080, hz: 60 }, modes: [[3840, 2160, 60], [3840, 2160, 30], [2560, 1440, 144], [2560, 1440, 120], [2560, 1440, 60], [1920, 1080, 144], [1920, 1080, 120], [1920, 1080, 60], [1280, 720, 60]].map(([w, h, hz]) => ({ w, h, hz })) }
const AUD: AudioInfo = { volume: 0.4, muted: false, outputs: [['47', 'TV (HDMI)', true], ['52', 'Headphones', false]] }
// browser preview: a pretend Bazzite or Windows PC, depending on the browser's own system
const winUA = typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent)
const SYS_BASE: SysInfo = winUA
  ? { os: 'windows', distro: 'Windows 11 Pro', me: 'Player', users: ['Player'], autologin: null, session: null, sessions: [], console_users: [] }
  : { os: 'linux', distro: 'Bazzite 41', me: 'player', users: ['player'], autologin: 'player', session: 'plasma', sessions: [['obsydyn', 'Obsydyn'], ['plasma', 'Plasma (Wayland)'], ['gamescope-session-steam', 'Steam Big Picture']], console_users: [], login: 'sddm' }
const MREC = { on: false, asked: false }
// the preview can pretend other PCs: localStorage obsydyn.mock.sys holds the fields to change, as JSON
const SYS: SysInfo = (() => { try { return { ...SYS_BASE, ...JSON.parse(localStorage.getItem('obsydyn.mock.sys') || '{}') } } catch { return SYS_BASE } })()

/** Time codes, the lock and waking the PC (kidtime.rs). */
export type KtView = { locked: boolean; here?: boolean; parent: boolean; session: null | { game: string | null; title: string; secs: number; left: number | null; how: string }; codes: { id: string; minutes: number; game: string | null; title: string; expires: number }[]; games: [string, string][]; target: boolean }
export type KtMade = { ok: boolean; locked: number; left: number; code: string; error: string }
export type KtRedeemed = { ok: boolean; locked: number; left: number; minutes: number; game: string | null }
export type CecInfo = { supported: boolean; tool: string; devices: { id: string; name: string }[] }
export type WakeNic = { name: string; mac: string; desc: string; wifi: boolean; magic: boolean | null }
export type WakeInfo = { windows: boolean; nics: WakeNic[]; bt_armed: string[]; bt_programmable: string[]; target: string }

/** Family, browser preview: PINs and extra time are kept in memory only. */
const MPIN: Record<number, string> = {}
const MFAM = { bonus: 0, bedOk: false }
const MSES: Sitting[] = []
const MCMP = { on: false }
/** Browser preview of time codes: localStorage obsydyn.mock.kt = 'locked' starts locked, 'demo' pretends a parent PIN exists. */
const MKT = { locked: typeof localStorage !== 'undefined' && localStorage.getItem('obsydyn.mock.kt') === 'locked', demo: typeof localStorage !== 'undefined' && ['locked', 'demo'].includes(localStorage.getItem('obsydyn.mock.kt') ?? ''), last: '', codes: [] as KtView['codes'], session: null as KtView['session'] }
// browser preview of "Which game is this?", the web picture search and the folder dialog
const demoPic = (c1: string, c2: string, t: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="200" height="300" fill="url(#g)"/><text x="100" y="160" fill="#fff" fill-opacity=".85" font-family="sans-serif" font-size="22" font-weight="700" text-anchor="middle">${t}</text></svg>`)}`
// the browser preview's SteamGridDB: it only knows a few names, like the real one does not know "Fabric 1.21.4"
const sgdbPics = (name: string): ArtChoices => {
  const mk = (n: number, a: string, b: string, l: string): [string, string][] => Array.from({ length: n }, (_, i) => { const u = demoPic(a, b, l + ' ' + (i + 1)); return [u, u] })
  return { tile: mk(8, '#2f5d2a', '#7bc043', name), hero: mk(3, '#1d3a5f', '#4aa3e0', name), logo: mk(4, '#2a2a3d', '#9a9ac8', name), icon: [] }
}
const sgdbMock = (title: string, key: string): Promise<ArtChoices> =>
  !key.trim() ? Promise.reject('no key') : /^(minecraft|sample game|hades)$/i.test(title.trim()) ? Promise.resolve(sgdbPics(title.trim())) : Promise.reject('not found on SteamGridDB')
const identMock = (q: string): IdentHit[] => /indi|lego|indy/i.test(q)
  ? [{ title: 'LEGO Indiana Jones 2: The Adventure Continues', year: 2009, steam: 32450, gog: 1432943043, sgdb: 5522, thumb: demoPic('#6b4a1d', '#d9a441', 'LEGO Indy 2'), from: 'list' },
     { title: 'LEGO Indiana Jones: The Original Adventures', year: 2008, steam: 32330, gog: null, sgdb: null, thumb: demoPic('#3b4a22', '#a8b44a', 'LEGO Indy'), from: 'Steam' },
     { title: 'Indiana Jones and the Great Circle', year: 2024, steam: 2677660, gog: null, sgdb: null, thumb: demoPic('#2a2f3d', '#8a6a3a', 'Great Circle'), from: 'Steam' }]
  : q.trim().length > 1 ? [{ title: q.trim(), year: 2020, steam: 1, gog: null, sgdb: null, thumb: demoPic('#233a5a', '#5aa0e0', q.trim().slice(0, 14)), from: 'Steam' }] : []
const webMock = (q: string): WebPic[] => ['#7c3aed', '#0ea5a4', '#e11d48', '#f59e0b', '#2563eb', '#16a34a'].map((c, i) => ({ url: demoPic(c, '#0b1020', `${q.trim().slice(0, 10) || 'Picture'} ${i + 1}`), thumb: demoPic(c, '#0b1020', `${q.trim().slice(0, 10) || 'Picture'} ${i + 1}`), title: `${q.trim() || 'Picture'} ${i + 1}`, from: i % 2 ? 'Wikimedia Commons' : 'Openverse' }))
const FOLDER_DEMO: FolderReport[] = [{ root: 'D:\\Games', left_out: 14, truncated: false, shared: false, units: [
  { key: 'a1b2c3d4e5f6', title: 'Classic Pack', dir: 'D:\\Games\\Classic Pack', exe: 'D:\\Games\\Classic Pack\\Alpha.exe', sure: false, why: 'several programs look equally like the game', others: [{ exe: 'D:\\Games\\Classic Pack\\Beta.exe', score: 52, why: 'it sits in the top folder, it is a large program', main: true, size: 10000000 }, { exe: 'D:\\Games\\Classic Pack\\tools\\Editor.exe', score: 4, why: 'it looks like a tool or launcher', main: false, size: 900000 }] },
  { key: 'f6e5d4c3b2a1', title: 'Mystery', dir: 'D:\\Games\\Mystery', exe: 'D:\\Games\\Mystery\\Launcher.exe', sure: false, why: 'only a launcher or tool, or a very small program', others: [] },
  { key: '0a0a0a0a0a0a', title: 'Celeste', dir: 'D:\\Games\\Celeste', exe: 'D:\\Games\\Celeste\\Celeste.exe', sure: true, why: 'its name is the folder\'s name', others: [] }] }]

/** All apps, browser preview: [id, name, seconds today, seconds this week, has a drawn icon]. */
const MOCK_APPS: [string, string, number, number, boolean][] = [
  ['code.exe', 'Visual Studio Code', 9840, 41200, true], ['pkg:claude', 'Claude', 6120, 28300, false], ['chrome.exe', 'Google Chrome', 4260, 22100, true],
  ['discord.exe', 'Discord', 2700, 11800, true], ['blender.exe', 'Blender', 1500, 9400, true], ['spotify.exe', 'Spotify', 900, 7300, true],
  ['obs64.exe', 'OBS Studio', 0, 5200, true], ['pkg:microsoft.windowsnotepad', 'Notepad', 300, 1900, false], ['brave.exe', 'Brave', 0, 1200, true],
  ['davinci.exe', 'DaVinci Resolve', 0, 0, true], ['steam.exe', 'Steam', 0, 600, true], ['7zfm.exe', '7-Zip File Manager', 0, 0, false],
  ['slack.exe', 'Slack', 0, 0, true], ['gimp.exe', 'GIMP', 0, 0, false], ['vlc.exe', 'VLC media player', 0, 800, true], ['paint.exe', 'Paint', 0, 0, false],
]
const MOCK_ME = () => (parseInt((M.settings['0'] ?? {}).last_profile ?? '') || M.profiles[0]?.id) ?? 0
function mockAppIcon(id: string): string {
  let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const hue = h % 360
  const a = '<circle cx="32" cy="32" r="13" fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="3.5"/>'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% 58%)"/><stop offset="1" stop-color="hsl(${(hue + 40) % 360} 60% 38%)"/></linearGradient></defs><rect x="4" y="4" width="56" height="56" rx="14" fill="url(#g)"/>${[a, '<path d="M22 40 L32 20 L42 40 Z" fill="#fff" fill-opacity=".9"/>', '<rect x="20" y="20" width="24" height="24" rx="6" fill="none" stroke="#fff" stroke-opacity=".9" stroke-width="4"/>', '<path d="M20 44 V28 M32 44 V20 M44 44 V34" stroke="#fff" stroke-opacity=".9" stroke-width="5" stroke-linecap="round"/>'][h % 4]}</svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}
function mockAppsTime(profile: number): AppsTime {
  const kid = (M.settings[String(profile)] ?? {}).child === 'true'
  const wd = (new Date().getDay() + 6) % 7
  const scale = kid ? 0.35 : 1
  const day = Math.floor(Date.now() / 86400000)
  const per = [1.1, 0.7, 1.3, 0.9, 1.0, 0.45, 0.6]
  const apps = MOCK_APPS.filter(p => p[3] > 0)
  const by_day: AppRow[][] = []
  const days: number[] = []
  for (let i = 0; i < 7; i++) {
    const w = (wd - 6 + i + 14) % 7
    const k = per[w] * scale * (i === 6 ? 1 : 0.9)
    const rows = apps.map((p, j) => ({ app: p[0], secs: Math.round((p[3] / 7) * k * (j % 3 === i % 3 ? 1.5 : 0.7)) })).filter(r => r.secs > 60).sort((x, y) => y.secs - x.secs).slice(0, 12)
    by_day.push(rows); days.push(rows.reduce((t, r) => t + r.secs, 0))
  }
  const sum: Record<string, number> = {}
  for (const r of by_day.flat()) sum[r.app] = (sum[r.app] ?? 0) + r.secs
  const week = Object.entries(sum).map(([app, secs]) => ({ app, secs })).sort((x, y) => y.secs - x.secs)
  const names: Record<string, string> = {}
  for (const p of MOCK_APPS) names[p[0]] = p[1]
  const weekday_avg = per.map(x => Math.round(x * scale * 22000))
  return { profile, summary: { today: day, weekday: wd, days, by_day, week, weekday_avg }, names }
}

const wake = (id: string, group: 'controller' | 'keyboard' | 'mouse', name: string, kind: string, conn: string, state: 'armed' | 'off' | 'cannot' | 'bios', vp: string, present = true) =>
  ({ id, group, name, kind, conn, present, state, vp, hids: group === 'keyboard' ? ['HID\\KB\\1'] : [], programmable: state === 'cannot' || state === 'bios' ? [] : [name], armed: state === 'armed' ? [name] : [], changed: false })
const WAKE = [wake('p1', 'controller', 'DualSense Wireless Controller', 'ps', 'bluetooth', 'cannot', '054c:0ce6'), wake('x1', 'controller', 'Xbox controller', 'xbox', 'adapter', 'off', '045e:0b12', false),
  wake('k1', 'keyboard', 'Keychron K2', 'keyboard', 'usb', 'armed', '05ac:0250'), wake('m1', 'mouse', 'Mouse', 'mouse', 'usb', 'armed', '22d4:1503')]
let WAKE_CHOSEN: string[] = []
const MOCK_DRIVE = { used: false, last: 0 }
export type BackupState = { dir: string; last: number; backups: string[]; drive: boolean; present: boolean; free: number | null; unfinished: number }
export type BackupDrive = { id: string; root: string; name: string; free: number; total: number; removable: boolean }
export type BackupPreview = { files: number; bytes: number; saves: number; profiles: string[] }
function mock<T>(cmd: string, a: Record<string, any>): T {
  if (W3A_CMDS.has(cmd)) return w3aMock(cmd, a) as T
  const sk = (p: number | null | undefined) => String(p ?? 0)
  switch (cmd) {
    case 'api_set': PAPI.mode = a.mode; PAPI.url = a.mode === 'lan' ? 'http://192.168.1.20:47810' : ''; return { ...PAPI } as T
    case 'homekit_state': return hkView() as T
    case 'homekit_set_enabled': if (a.on && !a.consent && !HKSTATE.consent) throw 'consent'; if (a.on) HKSTATE.consent = true; HKSTATE.enabled = !!a.on; return hkView() as T
    case 'homekit_set': { const k = String(a.key); if (k === 'name') HKSTATE.name = String(a.value).trim().slice(0, 64) || 'Obsydyn'; else if (k === 'auto_new' || k === 'launcher' || k === 'report_running' || k === 'off_closes') HKSTATE[k] = a.value === 'true'; else throw 'unknown setting'; return hkView() as T }
    case 'homekit_set_games': HKSTATE.selected = [...new Set<string>(a.ids)]; return hkView() as T
    case 'homekit_pairing': return { code: '123-45-678', uri: 'X-HM://0023ISYHKOBSY', qr: HKQR, setup_id: 'OBSY' } as T
    case 'homekit_unpair': HKSTATE.controllers = a.id ? HKSTATE.controllers.filter(c => c.id !== a.id) : []; return hkView() as T
    case 'homekit_regenerate': HKSTATE.controllers = []; return hkView() as T
    case 'bootstrap':
      return { profiles: M.profiles, games: [...yearGames(), ...heroicGames()], settings: { ...yearSettings(), ...(M.settings['0'] ?? {}) }, platform: 'linux' } as T
    case 'scan': return [...yearGames(), ...heroicGames()] as T
    case 'add_profile': {
      const p: Profile = { id: M.next++, name: a.name, kind: a.guest ? { kind: 'guest', temporary: true } : { kind: 'full' }, pin: null }
      M.profiles.push(p); persist(); return p as T
    }
    case 'delete_ask':
      return { refused: M.profiles.length <= 1 ? 'last' : '', names: [], secs: 0, games: 0, linked: false, saves: [] } as T
    case 'delete_profile':
      M.profiles = M.profiles.filter(p => p.id !== a.id); delete M.settings[sk(a.id)]
      M.plays = M.plays.filter(x => x.p !== a.id); persist(); return { ok: true, locked: 0, left: 5 } as T
    case 'saves_left': return [] as T
    case 'saves_left_remove': return undefined as T
    case 'keep_guest': {
      const p = M.profiles.find(p => p.id === a.id); if (p) p.kind = { kind: 'guest', temporary: false }
      persist(); return undefined as T
    }
    case 'purge_guests': {
      const doomed = M.profiles.filter(p => p.kind.kind === 'guest' && (p.kind as any).temporary)
      doomed.forEach(p => { M.plays = M.plays.filter(x => x.p !== p.id) })
      M.profiles = M.profiles.filter(p => !doomed.includes(p)); persist(); return doomed.length as T
    }
    case 'account_data': {
      const full = M.profiles.filter(p => p.kind.kind === 'full')
      const own = M.settings['0']?.['accounts_owner'] ?? ''
      return { mine: own === 'none' ? false : String(own || full[0]?.id) === String(a.profile), own: [], others: [] } as T
    }
    case 'account_owner_set': (M.settings['0'] ??= {})['accounts_owner'] = a.on ? String(a.profile) : 'none'; persist(); return undefined as T
    case 'ingame_profiles': {
      const full = M.profiles.filter(p => p.kind.kind === 'full')
      const me = M.profiles.find(p => p.id === a.profile)
      const chosen = M.settings[String(a.profile)]?.['igp:' + a.id] ?? ''
      const found = /steam:/.test(String(a.id)) ? [] : [full[0]?.name ?? 'Player', 'Captain'].map((name, i) => ({ name, place: 'C:/Users/Player/Saved Games/Hades/Profile' + (i + 1) }))
      return { reason: '', profiles: found.map(p => ({ ...p, mine: chosen ? p.place === chosen : p.name === me?.name, auto: !chosen && p.name === me?.name })) } as T
    }
    case 'ingame_pick': { const s = (M.settings[String(a.profile)] ??= {}); s['igp:' + a.id] = String(a.place); s['pname:' + a.id] = a.place ? String(a.name) : ''; persist(); return undefined as T }
    case 'players_info': {
      const id = String(a.id), st = M.settings['0'] ?? {}
      const bad = /online|fortnite|valorant/.test(id) ? 'online' : /anticheat|eac|1245620/.test(id) ? 'anticheat' : 'ok'
      const reason = bad === 'online' ? 'This game is played online. Its saves live with the game\'s servers, so Obsydyn leaves it alone.' : bad === 'anticheat' ? 'This game has anti-cheat. Obsydyn stays away from it, so every player keeps the one shared game.' : ''
      const full = M.profiles.filter(p => p.kind.kind === 'full')
      // demo: Hades stands for a game with its own settings file, every other mock game is a Steam game
      const steam = id.startsWith('steam:') && id !== 'steam:1145360'
      const own = st['savedir:' + id]
      const where = /playroom/.test(id) ? 'C:/Recomp Library/playroomnative/Output' : 'C:/Users/Player/Saved Games/Hades'
      return { verdict: { kind: bad, reason }, enabled: st['ownsave:' + id] !== 'off', folder: own || where, own_folder: !!own,
        needs_owner: st['saveowner_done:' + id] !== 'true' && full.length > 1, suggested_owner: full[0]?.id ?? null, saves_of: st['saveowner_done:' + id] === 'true' ? (Number(st['saveowner:' + id]) || full[0]?.id) ?? null : null, name_kind: steam ? 'account' : 'config', name_who: steam ? 'Steam' : 'Astro Port', name_sentence: steam ? 'This game shows your Steam name.' : 'Obsydyn sets your profile name in the game\'s settings file before it starts.',
        steam, lang_method: steam ? 'steam' : 'config-key', languages: steam ? [] : [{ code: 'en', name: 'English' }, { code: 'de', name: 'Deutsch' }, { code: 'fr', name: 'Français' }, { code: 'es', name: 'Español' }],
        players: full.map((p, i) => { const ps = M.settings[sk(p.id)] ?? {}; return { id: p.id, name: p.name, default_name: ps['pname'] || p.name, lang: ps['glang:' + id] ?? '', effective: ps['glang:' + id] || 'en', nick: ps['pname:' + id] ?? '', backups: i === 0 ? 3 : i === 1 ? 1 : 0, has_saves: i < 2, owns_live: i === 0 } }) } as T
    }
    case 'sn_detect': case 'sn_files': case 'sn_keys': case 'sn_confirm': case 'sn_clear': case 'sn_reset': {
      const id = String(a.id), kv = (M.settings['0'] ??= {})
      const hades = id === 'steam:1145360', recomp = /playroom/.test(id), steam = id.startsWith('steam:') && !hades
      const cand = (what: 'lang' | 'name', file: string, key: string, current: string, sure: 'sure' | 'likely' | 'guess', section = ''): SnCand => ({ what, how: 'file', file: 'C:/Users/Player/Saved Games/Hades/' + file, section, key, sep: '=', current, sure, engine: '', note: '', auto: false })
      if (cmd === 'sn_files') return [{ path: 'C:/Users/Player/Saved Games/Hades/Settings.ini', name: 'Settings.ini', place: 'Settings folder' }, { path: 'C:/Games/Hades/config.json', name: 'config.json', place: 'Game folder' }, { path: 'C:/Users/Player/Documents/My Games/Hades/Profile.cfg', name: 'Profile.cfg', place: 'Settings folder' }] as T
      if (cmd === 'sn_keys') return (a.what === 'lang' ? [cand('lang', 'Settings.ini', 'GameLanguage', 'English', 'sure', 'General'), cand('lang', 'Settings.ini', 'VoiceLanguage', 'English', 'guess', 'General'), cand('lang', 'Settings.ini', 'TextSpeed', '2', 'guess', 'General')] : [cand('name', 'Settings.ini', 'PlayerName', 'Player', 'likely', 'Profile'), cand('name', 'Settings.ini', 'Resolution', '1920x1080', 'guess', 'Display')]) as T
      if (cmd === 'sn_confirm') { kv['sn:' + id + ':' + a.cand.what] = JSON.stringify(a.cand); persist(); return undefined as T }
      if (cmd === 'sn_clear') { kv['sn:' + id + ':' + a.what] = 'off'; persist(); return undefined as T }
      if (cmd === 'sn_reset') { delete kv['sn:' + id + ':' + a.what]; persist(); return undefined as T }
      const mk = (what: 'lang' | 'name', found: SnCand[], none = false): SnSection => {
        const st = kv['sn:' + id + ':' + what]
        if (st && st !== 'off' && st !== 'none') return { state: 'rule', sentence: '', rule: JSON.parse(st), found }
        return { state: found.length && st !== 'off' ? 'found' : 'none', sentence: found.length ? '' : 'The settings files of this game have no ' + (what === 'lang' ? 'language' : 'name') + ' key. It probably keeps it inside its save files, asks in the game, or gets it from its server.', rule: null, found: st === 'off' || none ? [] : found }
      }
      const bad = /online|fortnite|valorant/.test(id) ? 'This game is played online. Its saves live with the game\'s servers, so Obsydyn leaves it alone.' : /anticheat|eac|1245620/.test(id) ? 'This game has anti-cheat. Obsydyn stays away from it, so every player keeps the one shared game.' : ''
      if (bad) { const s: SnSection = { state: 'skipped', sentence: bad, rule: null, found: [] }; return { engine: '', steam: false, lang: s, name: s } as T }
      return { engine: hades ? 'unity' : recomp ? 'recomp' : steam ? 'unreal' : '', steam,
        lang: mk('lang', hades ? [cand('lang', 'Settings.ini', 'GameLanguage', 'English', 'sure', 'General')] : steam ? [{ ...cand('lang', 'GameUserSettings.ini', 'Culture', 'en', 'sure', 'Internationalization'), file: 'C:/Users/Player/AppData/Local/Game/Saved/Config/Windows/GameUserSettings.ini' }] : []),
        name: steam ? { state: 'account', sentence: 'This game shows your Steam name. It comes from your account and cannot be set per game.', rule: null, found: [] } : mk('name', hades ? [cand('name', 'Settings.ini', 'PlayerName', 'Player', 'likely', 'Profile'), cand('name', 'Profile.cfg', 'Name', 'Player', 'guess', 'Display')] : []) } as T
    }
    case 'players_adopt': Object.assign((M.settings['0'] ??= {}), { ['saveowner_done:' + a.game]: 'true', ['saveowner:' + a.game]: String(a.profile) }); persist(); return undefined as T
    case 'players_later': return undefined as T
    case 'players_restore': return undefined as T
    case 'settings_get': return { ...(M.settings[sk(a.profile)] ?? {}) } as T
    case 'settings_set':
      (M.settings[sk(a.profile)] ??= {})[a.key] = a.value; persist(); return undefined as T
    case 'family_set': {
      const key = a.key === 'family_manager' ? 'pc_admin' : a.key
      ;(M.settings[sk(a.profile)] ??= {})[key] = a.value; persist(); return { ok: true, locked: 0, left: 5 } as T
    }
    case 'accounts_get': {
      const adults = M.profiles.filter(p => p.kind.kind === 'full' && (M.settings[sk(p.id)] ?? {}).child !== 'true')
      const want = parseInt((M.settings['0'] ?? {}).pc_admin ?? '')
      const admin = adults.find(p => p.id === want) ?? adults.find(p => p.pin) ?? adults[0]
      const me = (parseInt((M.settings['0'] ?? {}).last_profile ?? '') || M.profiles[0]?.id) ?? -1
      const ids = (id: number) => ((M.settings[sk(id)] ?? {}).parents ?? '').split(',').map(x => parseInt(x)).filter(x => adults.some(p => p.id === x))
      return { admin: admin?.id ?? null, actor: me ?? null, list: M.profiles.map(p => {
        const child = p.kind.kind === 'full' && (M.settings[sk(p.id)] ?? {}).child === 'true'
        const parents = child ? ids(p.id!) : []
        return { id: p.id, role: p.kind.kind === 'guest' ? 'guest' : child ? 'child' : 'adult', admin: p.id === admin?.id, parents, has_pin: !!p.pin, mine: child && (parents.includes(me) || (!parents.length && me === admin?.id)) }
      }) } as T
    }
    case 'profile_sign_in': {
      const ok = !MPIN[a.profile] || MPIN[a.profile] === a.pin
      if (ok) (M.settings['0'] ??= {}).last_profile = String(a.profile); persist()
      return { ok, locked: 0, left: 4 } as T
    }
    case 'parent_ask': { const names = M.profiles.filter(p => p.pin).map(p => p.name); return { needs: names.length > 0, names } as T }
    case 'pin_check': return { ok: !MPIN[a.profile] || MPIN[a.profile] === a.pin, locked: 0, left: 4 } as T
    case 'parent_check': { const m = Object.values(MPIN)[0]; return { ok: !m || m === a.pin, locked: 0, left: 4 } as T }
    case 'pin_set': {
      const p = M.profiles.find(x => x.id === a.profile)
      if (a.pin) MPIN[a.profile] = a.pin; else delete MPIN[a.profile]
      if (p) p.pin = a.pin ? 'set' : null
      return { ok: true, locked: 0, left: 5 } as T
    }
    case 'family_status': {
      const st = M.settings[sk(a.profile)] ?? {}
      const wd = (new Date().getDay() + 6) % 7
      const flat = parseInt(st.limit ?? '') * 60 || null
      const week = Array.from({ length: 7 }, (_, d) => st.limit_wd === 'true' ? (st['limit_d' + d] && st['limit_d' + d] !== 'off' ? parseInt(st['limit_d' + d]) * 60 : null) : flat)
      const bt = (st.bedtime_wd === 'true' ? st['bed_d' + wd] : st.bedtime) ?? ''
      const bm = /^\d\d:\d\d$/.test(bt) ? parseInt(bt.slice(0, 2)) * 60 + parseInt(bt.slice(3)) : null
      const nowm = new Date().getHours() * 60 + new Date().getMinutes()
      const bed_left = bm === null ? null : ((bm - nowm + 1440) % 1440) || 1440
      return { used: 3000, limit: week[wd], week, weekday: wd, bonus: MFAM.bonus, bed_left, bed_ok: MFAM.bedOk, mode: 'quit', has_parent_pin: Object.keys(MPIN).length > 0 } as T
    }
    case 'apps_list': return MOCK_APPS.map(p => ({ id: p[0], name: p[1], hidden: ((M.settings[sk(MOCK_ME())] ?? {}).apps_hidden ?? '').split('\n').includes(p[0]), today: p[2], week: p[3] })) as T
    case 'apps_icon': return (MOCK_APPS.find(p => p[0] === a.id)?.[4] ? mockAppIcon(String(a.id)) : null) as T
    case 'apps_launch': return { ok: true, status: 'started', message: '' } as T
    case 'apps_hide': {
      const st = (M.settings[sk(MOCK_ME())] ??= {})
      const l = (st.apps_hidden ?? '').split('\n').filter(x => x && x !== a.id)
      if (a.hidden) l.push(a.id)
      st.apps_hidden = l.join('\n'); persist(); return undefined as T
    }
    case 'apps_time': return mockAppsTime(a.profile ?? MOCK_ME()) as T
    case 'apps_time_clear': return undefined as T
    case 'desktop_caps': return { borderless: true, screentime: true } as T
    case 'kt_state': return { locked: MKT.locked, parent: Object.keys(MPIN).length > 0 || MKT.demo, session: MKT.session, codes: MKT.codes, games: a.games ? [['steam:620', 'Portal 2'], ['steam:1245620', 'Elden Ring'], ['epic:celeste', 'Celeste']] : [], target: false } as T
    case 'kt_create': { const code = String(100000 + Math.floor(Math.random() * 899999)); MKT.last = code; MKT.codes.push({ id: code, minutes: a.minutes, game: a.game, title: a.game ? 'Portal 2' : '', expires: Math.floor(Date.now() / 1000) + (a.ttl_min || 1440) * 60 }); return { ok: true, locked: 0, left: 0, code, error: '' } as T }
    case 'kt_revoke': MKT.codes = MKT.codes.filter(c => c.id !== a.id); return { ok: true, locked: 0, left: 0, code: '', error: '' } as T
    case 'kt_redeem': { const c = MKT.codes.find(x => x.id === String(a.code).replace(/\D/g, '')); if (!c) return { ok: false, locked: 0, left: 4, minutes: 0, game: null } as T; MKT.codes = MKT.codes.filter(x => x !== c); MKT.locked = false; MKT.session = { game: c.game, title: c.title, secs: c.minutes * 60, left: null, how: 'code' }; return { ok: true, locked: 0, left: 5, minutes: c.minutes, game: c.game } as T }
    case 'kt_unlock': MKT.locked = false; MKT.session = null; return { ok: true, locked: 0, left: 0, code: '', error: '' } as T
    case 'kt_lock': MKT.locked = true; return { ok: true, locked: 0, left: 0, code: '', error: '' } as T
    case 'wakers_list': return structuredClone({ windows: true, chosen: WAKE_CHOSEN, list: WAKE }) as T
    case 'wakers_choose': WAKE_CHOSEN = a.ids; return undefined as T
    case 'waker_set': { const d = WAKE.find(d => d.id === a.id)!; d.changed = !a.undo; d.state = d.state === 'armed' ? 'off' : 'armed'; d.armed = d.state === 'armed' ? [d.name] : []; return undefined as T }
    case 'waker_press': return new Promise(r => setTimeout(() => r('HID\\KB\\1'), 2500)) as T
    case 'waker_last': return 'Wake History Count - 1' as T
    case 'cec_info': return (/cec=1/.test(location.search) ? { supported: true, tool: 'cec-ctl', devices: [{ id: '/dev/cec0', name: 'Living room TV' }] } : { supported: false, tool: '', devices: [] }) as T
    case 'cec_test': case 'say': return undefined as T
    case 'kt_wake_info': return { windows: true, nics: [{ name: 'Ethernet', mac: '3c:7c:3f:12:ab:90', desc: 'Realtek PCIe 2.5GbE Family Controller', wifi: false, magic: true }, { name: 'Wi-Fi', mac: '8c:b8:7e:44:10:2e', desc: 'Intel Wi-Fi 6E AX211', wifi: true, magic: false }], bt_armed: [], bt_programmable: ['Intel(R) Wireless Bluetooth(R)'], target: '' } as T
    case 'kt_wake_target': return true as T
    case 'kt_wake_send': case 'kt_open_devmgr': return undefined as T
    case 'family_extra': MFAM.bonus += a.minutes * 60; return { ok: !Object.values(MPIN)[0] || Object.values(MPIN)[0] === a.pin, locked: 0, left: 4 } as T
    case 'family_report': {
      const d = new Date(); const days: [string, number, number][] = []
      for (let i = 6; i >= 0; i--) { const x = new Date(d.getTime() - i * 86400000); days.push([x.toISOString().slice(0, 10), (x.getDay() + 6) % 7, [5400, 7200, 3600, 0, 9000, 12600, 4200][6 - i]]) }
      return { days, top: [['Minecraft', 21000], ['Rocket League', 9000], ['Hades', 3600]], hits: [['limit', 2], ['refused_bedtime', 1]], total: days.reduce((n, x) => n + x[2], 0) } as T
    }
    case 'family_overview': {
      const today = new Date(); today.setHours(12, 0, 0, 0)
      const base = [5400, 7200, 3600, 0, 9000, 12600, 4200]
      const days = Array.from({ length: 30 }, (_, i) => {
        const d = new Date(today.getTime() - (29 - i) * 86400000), wd = (d.getDay() + 6) % 7
        const secs = i === 28 ? 0 : Math.round(base[(i * 3 + wd) % 7] * (0.6 + ((i * 7) % 10) / 12) / 60) * 60
        return { date: d.toISOString().slice(0, 10), wd, secs, apps: Math.round((secs * 0.4 + 1200) / 60) * 60, limit: wd >= 5 ? 10800 : 5400 }
      })
      const ws = (today.getDay() + 6) % 7
      const sum = (a: number, b: number, k: 'secs' | 'apps') => days.slice(a, b).reduce((n, x) => n + x[k], 0)
      const weeks = Array.from({ length: 8 }, (_, k) => ({ from: new Date(today.getTime() - ((7 - k) * 7 + ws) * 86400000).toISOString().slice(0, 10), secs: k === 7 ? sum(30 - ws - 1, 30, 'secs') : [16200, 23400, 19800, 30600, 25200, 21600, 27000][k] ?? 20000, apps: k === 7 ? sum(30 - ws - 1, 30, 'apps') : 9000 + k * 700 }))
      const tot = (a: number, b: number): FamTot => { const sl = days.slice(a, b); const best = sl.reduce((m, x) => x.secs > m.secs ? x : m, sl[0]); return { games: sum(a, b, 'secs'), apps: sum(a, b, 'apps'), days: sl.filter(x => x.secs > 0).length, best: [best.date, best.secs], sessions: sl.filter(x => x.secs > 0).length + 3, longest: 9000 } }
      const wk = tot(30 - ws - 1, 30)
      return {
        profile: a.profile, days, weeks, week: wk, prev_week: { ...wk, games: Math.round(wk.games * 0.8) + 3600, apps: Math.round(wk.apps * 1.1) }, month: tot(0, 30), prev_month: { ...tot(0, 30), games: tot(0, 30).games - 18000, apps: tot(0, 30).apps + 5400 },
        games: [{ id: 'g1', title: 'Minecraft', week: 21000, month: 61000, before: 38000 }, { id: 'g2', title: 'Rocket League', week: 9000, month: 29000, before: 31000 }, { id: 'g3', title: 'Hades', week: 3600, month: 14400, before: 7200 }, { id: 'g4', title: 'Celeste', week: 0, month: 5400, before: 9000 }],
        apps: [{ id: 'chrome.exe', title: 'Chrome', week: 11000, month: 40000, before: 36000 }, { id: 'discord.exe', title: 'Discord', week: 6000, month: 21000, before: 17000 }, { id: 'code.exe', title: 'Code', week: 1200, month: 8000, before: 2000 }],
        hits_week: [['limit', 2], ['refused_bedtime', 1]], hits_month: [['limit', 7], ['bedtime', 2], ['refused_bedtime', 3]], limit_days_month: 7, limit_days_week: 2, limits: [5400, 5400, 5400, 5400, 5400, 10800, 10800],
      } as T
    }
    case 'family_bed_skip': { const ok = !Object.values(MPIN)[0] || Object.values(MPIN)[0] === a.pin; if (ok) MFAM.bedOk = !!a.on; return { ok, locked: 0, left: 4 } as T }
    case 'sessions_list': {
      const now = Math.floor(Date.now() / 1000)
      const pic = (c1: string, c2: string, i: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="320" height="180" fill="url(#g)"/><circle cx="${60 + i * 50}" cy="${70 + (i % 2) * 30}" r="${22 + i * 4}" fill="rgba(255,255,255,0.18)"/><rect x="0" y="130" width="320" height="50" fill="rgba(0,0,0,0.22)"/></svg>`)}`
      const mk = (id: number, game: string, title: string, ago: number, mins: number, shots: number, c: [string, string]): Sitting => ({ id, game, title, started: now - ago, end: now - ago + mins * 60, secs: mins * 60, open: false, shot_count: shots, shots: Array.from({ length: Math.min(shots, 4) }, (_, i) => ({ path: `mock/${id}-${i}.png`, thumb: pic(c[0], c[1], i), ts: (now - ago + 300 + i * 600) * 1000 })) })
      if (!MSES.length) MSES.push(
        mk(1, 'g1', 'Minecraft', 3600 * 3, 95, 4, ['#2f5d2a', '#7bc043']), mk(2, 'g2', 'Rocket League', 3600 * 22, 48, 2, ['#1d3a5f', '#4aa3e0']),
        mk(3, 'g1', 'Minecraft', 3600 * 27, 130, 3, ['#3a5d34', '#a2cf6e']), mk(4, 'g3', 'Hades', 3600 * 51, 62, 0, ['#5a1d2a', '#e0644a']),
        mk(5, 'g2', 'Rocket League', 3600 * 75, 35, 1, ['#1d3a5f', '#7ac0f0']), mk(6, 'g1', 'Minecraft', 3600 * 99, 20, 0, ['#2f5d2a', '#7bc043']))
      return MSES.slice() as T
    }
    case 'session_delete': { const n = MSES.length; for (const i of a.ids as number[]) { const k = MSES.findIndex(x => x.id === i); if (k >= 0) MSES.splice(k, 1) } return (n - MSES.length) as T }
    case 'compare_get': return {
      me: a.me ?? 1, me_ok: MCMP.on,
      people: MCMP.on ? [{ id: 1, name: 'Ada', secs: 190000, week: 14400, trophies: 14, games: 5 }, { id: 3, name: 'Cy', secs: 112000, week: 21000, trophies: 9, games: 4 }] : [],
      shared: MCMP.on ? [{ game: 'g1', title: 'Minecraft', by: [[98000, 6], [61000, 4]] }, { game: 'g2', title: 'Rocket League', by: [[42000, 4], [39000, 3]] }, { game: 'g3', title: 'Hades', by: [[9000, 2], [12000, 2]] }] : [],
      waiting: MCMP.on ? ['Di'] : ['Cy', 'Di'], trophy_total: 10,
    } as T
    case 'compare_set': MCMP.on = !!a.on; return undefined as T
    case 'age_ratings': return { 'steam:730': [18, 'PEGI 18'], 'steam:620': [12, 'PEGI 12'], 'steam:440': [16, 'USK 16'] } as T
    case 'age_fill': return 0 as T
    case 'age_allow': return { ok: true, locked: 0, left: 5 } as T
    case 'play_times': {
      const out: Record<string, number> = {}
      M.plays.filter(x => x.p === a.profile).forEach(x => { out[x.g] = (out[x.g] ?? 0) + x.s })
      return out as T
    }
    case 'top_row': {
      const seen: string[] = []
      for (let i = M.plays.length - 1; i >= 0; i--) {
        const x = M.plays[i]
        if (x.p === a.profile && !seen.includes(x.g)) seen.push(x.g)
      }
      return seen as T
    }
    case 'player_switch_plan': {
      const run = [...demoRuns.entries()].map(([g, r]) => ({ game: g, title: g, profile: r.p }))
      const others = run.some(r => r.profile !== a.profile)
      return { pin: !!MPIN[a.profile], running: run, blocked: others && (M.settings['0'] ?? {}).allow_switch !== 'true' } as T
    }
    case 'pad_templates': return MOCK_TEMPLATES as T
    case 'pad_template_apply': {
      const t = MOCK_TEMPLATES.find(x => x.id === a.template); if (!t) throw new Error('Unknown layout')
      const st = (M.settings[sk(a.profile)] ??= {})
      const id = t.layout === '{}'
      st[a.game ? 'remap:' + a.game : 'remap'] = id ? (a.game ? '{}' : '') : t.layout
      st[a.game ? 'rumble:' + a.game : 'rumble'] = t.rumble == null ? '' : String(t.rumble)
      persist(); return undefined as T
    }
    case 'pad_default_apply': {
      const id = (M.settings['0'] ?? {}).pad_default, st = (M.settings[sk(a.profile)] ??= {})
      const t = MOCK_TEMPLATES.find(x => x.id === id)
      if (!t || st.remap) return false as T
      st.remap = t.layout === '{}' ? '' : t.layout; persist(); return true as T
    }
    case 'pad_default_set': (M.settings['0'] ??= {}).pad_default = a.template; persist(); return undefined as T
    case 'player_color_set': (M.settings['0'] ??= {})['pcolor:' + a.profile] = a.color; persist(); return undefined as T
    case 'player_continue': {
      const rows: ContinueItem[] = []
      for (let i = M.plays.length - 1; i >= 0; i--) {
        const x = M.plays[i]
        if (x.p !== a.profile) continue
        const r = rows.find(y => y.game === x.g)
        if (r) { r.total_secs += x.s; continue }
        if (x.s >= 30 && rows.length < (a.max ?? 8)) rows.push({ game: x.g, last_at: x.a ?? 0, last_secs: x.s, total_secs: x.s })
      }
      const st = M.settings[sk(a.profile)] ?? {}, lim = parseInt(st.limit ?? '') * 60 || null
      return { items: rows, left_today: lim == null ? null : Math.max(0, lim - 3000) } as T
    }
    case 'poll_runs': return pollDemo() as T
    case 'quit_game': { const r = demoRuns.get(a.game); if (r) r.quitAsked = Date.now(); return undefined as T }
    case 'force_quit': demoRuns.set(a.game, { ...(demoRuns.get(a.game) ?? { p: 0, t0: Date.now(), quitAsked: null }), quitAsked: 1 }); return undefined as T
    case 'store_search': return storeMock(cmd, a) as T
    case 'store_feed': case 'store_details': case 'store_deals': case 'store_free_more': case 'store_compare': case 'store_reviews': case 'store_genre': case 'store_wish_check': case 'store_ig': case 'store_gamepass': case 'free_games': return storeMock(cmd, a) as T
    case 'sgdb_choices': return sgdbMock(String(a.title), String(a.key)) as T
    case 'sgdb_choices_id': return sgdbPics(String(a.id)) as T
    case 'sgdb_games': return [{ id: 1, name: 'Minecraft', year: 2011, thumb: demoPic('#3b6b2a', '#8bc34a', 'Minecraft') }, { id: 2, name: 'Minecraft Dungeons', year: 2020, thumb: demoPic('#4a2a6b', '#b36bd9', 'Dungeons') }, { id: 3, name: 'Minecraft Legends', year: 2023, thumb: demoPic('#6b4a1d', '#d9a441', 'Legends') }] as T
    case 'wiki_find': return { name: a.title + ' Wiki', base: 'https://' + String(a.title).toLowerCase().replace(/[^a-z0-9]+/g, '').replace(/td\d+$/, '') + '.fandom.com', icon: null } as T
    case 'wiki_search': return fandom(a.base, 'action=opensearch&limit=12&namespace=0&search=' + encodeURIComponent(a.q)).then(v => v[1]) as T
    case 'wiki_page': return (async () => {
      const t = a.title ?? (await fandom(a.base, 'action=opensearch&limit=1&namespace=0&search=' + encodeURIComponent(a.game)))[1][0] ?? 'Main Page'
      const v = await fandom(a.base, 'action=parse&prop=text|displaytitle&redirects=1&disableeditsection=1&page=' + encodeURIComponent(t))
      if (v.error) throw v.error.info
      return { title: v.parse.title, html: v.parse.text['*'], url: a.base + '/wiki/' + encodeURIComponent(v.parse.title.replace(/ /g, '_')) }
    })() as T
    case 'suggestions': return [] as T
    case 'game_icon': return null as T
    case 'steam_play': return [] as T
    case 'imported_play': return [] as T
    case 'steam_workshop': return { available: true, pending: true, size_on_disk: 238007924, last_updated: Math.floor(Date.now() / 1000) - 3600, items: [
      { id: '1548831935', title: 'Better Roads and Bridges', size: 9034994, updated: Math.floor(Date.now() / 1000) - 86400 * 3, pending: true },
      { id: '812125426', title: 'Realistic Lighting Overhaul', size: 126514639, updated: Math.floor(Date.now() / 1000) - 86400 * 40, pending: false },
      { id: '502750307', title: '', size: 1120498, updated: 1679485086, pending: false }] } as T
    case 'steam_workshop_open': return undefined as T
    case 'steam_start_options': return [
      { index: 0, label: 'Play', detail: 'game.exe', kind: 'default' },
      { index: 1, label: 'Play without anti-cheat (mods, offline)', detail: 'game_noeac.exe -offline', kind: 'option1' },
      { index: 2, label: 'Play with DirectX 11', detail: 'game.exe -dx11', kind: 'option2' },
      { index: 3, label: 'Level editor', detail: 'editor.exe', kind: 'none' }] as T
    case 'steam_trailer': return (typeof location !== 'undefined' && location.search.includes('trailer') ? 'https://cdn.akamai.steamstatic.com/steam/apps/256972298/movie480.mp4' : null) as T
    case 'yt_dlp_status': return null as T
    case 'yt_dlp_install': return 'tools/yt-dlp' as T
    case 'tools_list': case 'tools_check': return mockToolsHere() as T
    case 'tools_plan': return mockTools.filter(t => (a.ids as string[]).includes(t.id) && t.installable).map(t => ({ id: t.id, version: t.latest, size: t.size, admin: t.admin })) as T
    case 'tools_install': mockToolsInstall(a.ids as string[]); return undefined as T
    case 'tools_cancel': case 'tools_decline': return undefined as T
    case 'tool_icon': return null as T
    case 'dictate_state': return { supported: true, mic: true, ready: mockToolsHere().some(t => t.id.startsWith('whisper') && t.state === 'ready'), size: 68636053, size_better: 199013915 } as T
    case 'dictate_listen': return new Promise(done => { const end = setTimeout(() => done('Hello from the mock.' as T), 4000); mockDictateStop = text => { clearTimeout(end); done(text as T) } }) as T
    case 'dictate_stop': mockDictateStop?.('Stopped by a press.'); return undefined as T
    case 'dictate_cancel': mockDictateStop?.(''); return undefined as T
    case 'dictate_level': return { level: Math.abs(Math.sin(Date.now() / 140)), writing: false } as T
    case 'tools_job': return { active: false, id: '', phase: '', fraction: 0, left: [], done: [], error: '', cancelled: false } as T
    case 'tools_remove': { const m = mockTools.find(x => x.id === a.id); if (m) { m.state = 'missing'; m.source = ''; m.version = ''; m.removable = false } return undefined as T }
    case 'youtube_trailer': return null as T
    case 'web_art': return null as T
    case 'game_configs': return [] as T
    case 'launch_info': return '' as T
    case 'find_game_exe': return [{ exe: String(a.path).replace(/[\\/]$/, '') + '/Game.exe', title: 'Sample Game', score: 88, why: 'its name matches the folder, it is a large program' }, { exe: String(a.path).replace(/[\\/]$/, '') + '/bin/Game-Win64-Shipping.exe', title: 'Sample Game', score: 61, why: 'it is a large program' }] as T
    case 'reshade_status': return mockLookStatus() as T
    case 'reshade_save': mockLookState.look = a.look as LookValues; return mockLookStatus() as T
    case 'reshade_install': mockLookState.installed = true; return mockLookStatus() as T
    case 'reshade_uninstall': mockLookState.installed = false; mockLookState.shaders = false; return mockLookStatus() as T
    case 'reshade_shaders': mockLookState.shaders = true; return mockLookStatus() as T
    case 'start_log': return { launcher: 'native', log: { at: Math.floor(Date.now() / 1000) - 600, program: 'C:/Games/Sample/Game.exe', args: ['-windowed'], env: ['DXVK_HUD'], ok: true, message: 'Started', via: 'start command' }, hooks: '', cache: '' } as T
    case 'save_start_report': return 'reports/start-report.txt' as T
    case 'soundtrack_list': return [] as T
    case 'button_info': return { chosen: 'auto', style: 'playstation', pad: 'playstation', action: /hollow/i.test(a.id) ? 'auto' : 'none', sentence: /hollow/i.test(a.id) ? 'This game picks its buttons itself.' : 'This game only knows Xbox buttons.', detail: '', patch: { applied: false, listed: null, allowed: false, reason: 'Obsydyn does not know that this game is free of anti-cheat.', warning: 'This changes the game\'s files. Online play could get you banned; store updates may undo it.' }, mod_hint: null } as T
    case 'buttons_overview': return BUTTON_ROWS as T
    case 'button_helper': if (!/hollow/i.test(String(a.id))) return { layout: 'xbox', layout_name: 'Xbox', pad: 'playstation', pad_name: 'PlayStation', known: true, needed: true, remapped: false, says: '', rows: [['a', 'A', 'cross', 'Cross'], ['b', 'B', 'circle', 'Circle'], ['x', 'X', 'square', 'Square'], ['y', 'Y', 'triangle', 'Triangle']].map(([id, l, pid, pl]) => ({ game: { set: 'xbox', id, label: l }, pad: { set: 'ps', id: pid, label: pl } })) } as T; return { layout: 'switch', layout_name: 'Nintendo Switch', pad: 'playstation', pad_name: 'PlayStation', known: true, needed: true, remapped: false, says: '', rows: [['a', 'A', 'ns', 'circle', 'Circle'], ['b', 'B', 'ns', 'cross', 'Cross'], ['x', 'X', 'ns', 'triangle', 'Triangle'], ['y', 'Y', 'ns', 'square', 'Square'], ['l', 'L', 'ns', 'l1', 'L1'], ['r', 'R', 'ns', 'r1', 'R1'], ['zl', 'ZL', 'ns', 'l2', 'L2'], ['zr', 'ZR', 'ns', 'r2', 'R2'], ['minus', '-', 'ns', 'create', 'Create'], ['plus', '+', 'ns', 'options', 'Options']].map(([id, l, ps, pid, pl]) => ({ game: { set: 'ns', id, label: l }, pad: { set: 'ps', id: pid, label: pl } })) } as T
    case 'button_helper_pop': return false as T
    case 'prompt_overlay_config': case 'prompt_overlay_test': return null as T
    case 'prompt_overlay_status': return { state: 'off', message: '', found: 0, ms: 0 } as T
    case 'proton_status': return { linux: true, umu: '/usr/bin/umu-run', protons: [{ name: 'GE-Proton10-3', path: '/home/player/.steam/root/compatibilitytools.d/GE-Proton10-3' }, { name: 'Proton - Experimental', path: '/x/Proton - Experimental' }], mangohud: true, gamemode: true, ge_auto: true, install_hint: 'Install it with: sudo pacman -S umu-launcher.' } as T
    case 'proton_probe': return /setup/i.test(String(a.path)) ? { path: String(a.path), kind: 'gog', title: 'Sample Game' } as T : null as T
    case 'proton_lookup': return { title: 'Sample Game', store: 'gog', umu_id: 'umu-61500', by: 'title' } as T
    case 'proton_add': return { id: 'native:custom:samplegame-1', prefix: '/home/player/.local/share/obsydyn/prefixes/native_custom_samplegame-1' } as T
    case 'tricks_status': {
      const id = String(a.id), steam = /^steam:/.test(id)
      const base = { kind: steam ? 'steam' : 'umu', ready: true, why: '', prefix: '/home/player/.local/share/obsydyn/prefixes/x', prefix_exists: true, installed: mockTricksHave.slice(), steam, steam_open: steam, game_running: false, protontricks: steam ? 'flatpak' : '', flatpak: true, who: steam ? 'steam' : 'obsydyn', hidden: false, launcher: '', launcher_why: '', launcher_flatpak: false }
      if (/^(emu|app|mcj|mcb|recomp|xbox):/.test(id)) return { ...base, kind: 'none', ready: false, hidden: true } as T
      if (/^(epic|gog):/.test(id)) return { ...base, kind: 'none', ready: false, why: 'launcher', who: 'heroic', launcher: 'heroic', launcher_why: 'no_settings' } as T
      if (/^lutris:/.test(id)) return { ...base, who: 'lutris' } as T
      return base as T
    }
    case 'tricks_open_launcher': return undefined as T
    case 'tricks_start': mockTricksRun(String(a.id), a.verbs as string[]); return undefined as T
    case 'tricks_job': return mockTricksJob as T
    case 'tricks_cancel': case 'tricks_tool': case 'tricks_run_exe': case 'tricks_open_log': return undefined as T
    case 'tricks_pt_status': return { protontricks: '', flatpak: true, busy: false } as T
    case 'tricks_pt_install': return undefined as T
    case 'proton_reset_prefix': return '/home/player/.local/share/obsydyn/prefixes/x.old-20261216-101500' as T
    case 'proton_run_installer': case 'proton_winetricks': case 'proton_open_prefix': case 'proton_finish': case 'lang_open_steam': case 'lang_restore': return undefined as T
    case 'proton_candidates': return { candidates: [{ exe: '/p/drive_c/GOG Games/Sample/sample.exe', name: 'sample.exe', why: 'GOG says this starts the game', score: 100 }, { exe: '/p/drive_c/GOG Games/Sample/editor.exe', name: 'editor.exe', why: 'a program in the installed folder', score: 14 }], gog_id: '1207658883' } as T
    case 'playername_info': return { kind: 'emulator', who: 'RetroArch', name: 'Player', sentence: 'Obsydyn sets your profile name in RetroArch before it starts.', game_on: true, profile_on: true, restorable: false, steam_edit: false } as T
    case 'playername_open_steam': case 'playername_restore': return undefined as T
    case 'withgame_info': return { anticheat: true, steam_linux: false, bakkes: { way: 'epic', on: true, found: true }, items: [{ path: 'C:\\Tools\\BakkesMod.exe', args: '', after: 10, close: true, on: true, name: 'BakkesMod.exe', missing: false, launch_option: null }, { path: 'C:\\Tools\\RLBotGUI.exe', args: '', after: 0, close: true, on: false, name: 'RLBotGUI.exe', missing: false, launch_option: null }] } as T
    case 'withgame_save': case 'bakkes_set': return undefined as T
    case 'proton_prefix': return { path: '/home/player/.local/share/obsydyn/prefixes/x', exists: true } as T
    case 'lang_info': return { chosen: '', obsydyn: 'de', effective: 'de', method: 'config-key', sentence: 'Obsydyn sets this language in the game\'s settings file before it starts.', detail: '', languages: [{ code: 'en', name: 'English' }, { code: 'de', name: 'Deutsch' }, { code: 'fr', name: 'Français' }], steam_app: null, refused: null, restorable: false, source: '' } as T
    case 'steam_lang_info': return { emu: false, manifest: true, current: 'english', backup: false, running: true, available: [{ api: 'english', label: 'English' }, { api: 'german', label: 'Deutsch' }, { api: 'french', label: 'Français' }] } as T
    case 'steam_lang_set': case 'steam_lang_reset': return { status: a.confirmed ? 'done' : 'needs_close', message: a.confirmed ? 'Steam downloads the voice and text files of this language itself if they are not installed yet.' : 'Steam will close briefly to switch the language.' } as T
    case 'lang_steam': return ['English', 'French', 'German', 'Spanish - Spain'] as T
    case 'buttons_restore_all': return { restored: 2, failed: [] } as T
    case 'button_patch_apply': case 'button_patch_restore': return undefined as T
    case 'telemetry_ready': return false as T
    case 'steam_news': return [] as T
    case 'disk_space': return [0, 0] as T
    case 'app_version': return '0.0.0-preview' as T
    case 'version_info': return ['', ''] as T
    case 'check_update': return null as T
    case 'guard_notice': return null as T
    case 'update_legacy': return null as T
    case 'backup_state': return { dir: MOCK_DRIVE.used ? 'E:\\Obsydyn Backup' : 'D:\\Backup', last: MOCK_DRIVE.last, backups: ['Obsydyn-backup-20261201180000', 'Obsydyn-backup-20261115090000'], drive: MOCK_DRIVE.used, present: true, free: 41e9, unfinished: MOCK_DRIVE.used ? 1 : 0 } as T
    case 'backup_drives': return [{ id: 'AB12CD34', root: 'E:\\', name: 'USB stick', free: 41e9, total: 64e9, removable: true }] as T
    case 'backup_use_drive': MOCK_DRIVE.used = true; return undefined as T
    case 'backup_remember': MOCK_DRIVE.used = false; return undefined as T
    case 'backup_now': MOCK_DRIVE.last = Math.floor(Date.now() / 1000); return undefined as T
    case 'backup_plug': return (MOCK_DRIVE.used || (typeof location !== 'undefined' && /drive=1/.test(location.search)) ? { present: true, name: 'USB stick', auto: M.settings['0']?.backup_plug ?? '', last: MOCK_DRIVE.last } : null) as T
    case 'backup_preview': return { files: 14, bytes: 48e6, saves: 12, profiles: ['Player', 'Mia'] } as T
    case 'pick_path': return null as T
    case 'profile_lock': return false as T
    case 'resume_front': return null as T
    case 'game_mode': return { on: false, can_add: false } as T
    case 'drive_list': return [{ path: 'C:\\Users\\Player', name: 'Player', kind: 'home' }, { path: 'C:\\', name: 'C:', kind: 'drive' }, { path: 'D:\\', name: 'D:', kind: 'drive' }] as T
    case 'browse': return { path: String(a.path), parent: String(a.path).length > 3 ? 'D:\\' : null, entries: [{ name: 'Games', path: 'D:\\Games', dir: true }, ...(a.files ? [{ name: 'Game.exe', path: 'D:\\Game.exe', dir: false }] : [])] } as T
    case 'pics_open': return { url: 'http://192.168.0.20:47800/pics?t=preview', qr: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21"><rect width="21" height="21" fill="#fff"/><path fill="#000" d="M1 1h7v7H1zM13 1h7v7h-7zM1 13h7v7H1zM10 10h3v3h-3zM15 15h4v4h-4zM10 2h1v5h-1z"/></svg>', minutes: 10 } as T
    case 'pics_list': return ['00000000000000a1.jpg', '00000000000000a2.jpg', '00000000000000a3.jpg'] as T
    case 'pics_image': return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"><rect width="1600" height="900" fill="#${String(a.name).slice(-6, -4) === 'a1' ? '27445c' : String(a.name).slice(-6, -4) === 'a2' ? '4a3560' : '2f5140'}"/><circle cx="1100" cy="330" r="170" fill="#e9d8a6"/></svg>`)}` as T
    case 'pics_close': case 'pics_delete': return undefined as T
    case 'pics_add_files': return 0 as T
    case 'calib_info': return { display: { id: 'mock', name: 'Living room TV', hdr: false, methods: ['profile', 'ramp'], saturation: true, foreign: false }, record: null } as T
    case 'calib_apply': case 'calib_keep': case 'calib_remove': case 'calib_suspend': case 'calib_resume': return undefined as T
    case 'app_updates': return [{ id: 'Modrinth.ModrinthApp', name: 'Modrinth App', version: '0.24.1', available: '0.25.0' }, { id: 'Valve.Steam', name: 'Steam', version: '2.10.91', available: '2.10.92' }, { id: '7zip.7zip', name: '7-Zip', version: '26.03', available: '26.06' }] as T
    case 'app_update': return undefined as T
    case 'telemetry_tick': return false as T
    case 'list_screenshots': return JSON.parse(localStorage.getItem('obsydyn.mock.shots') || '[]') as T
    case 'screenshot_image': return a.path as T
    case 'screen_now': return JSON.parse(localStorage.getItem('obsydyn.mock.screen') || '{"key":"name:Preview:1920x1080","name":"Preview screen","w":1920,"h":1080}') as T
    case 'night_pc_info': return { brightness: 0.7 } as T
    case 'night_pc': case 'phone_prices': case 'phone_round': case 'stream_start': return undefined as T
    case 'list_clips': return [] as T
    case 'clip_status': return { kind: 'gsr', installed: false, running: false, hint: 'flatpak install flathub com.dec05eba.gpu_screen_recorder', page: 'https://flathub.org/apps/com.dec05eba.gpu_screen_recorder' } as T
    case 'clip_start': case 'clip_stop': return undefined as T
    case 'clip_save': return '' as T
    case 'share_capture': return { url: 'http://192.168.1.20:47800/share/preview', qr: SAMPLE_QR, name: 'Preview.png', secs: 600 } as T
    case 'add_game': throw new Error('Adding games needs the Obsydyn app')
    case 'remove_game': return undefined as T
    case 'open_url': window.open(String(a.url), '_blank', 'noopener'); return undefined as T
    // the phone controller needs the app's own server: the preview shows the screen with a sample code
    case 'phone_start': return { url: 'http://192.168.1.20:47800/?k=preview', qr: SAMPLE_QR, pad: false } as T
    case 'phone_profiles': case 'phone_set_active': case 'phone_reply': case 'phone_kick': return undefined as T
    case 'phone_seats': return [] as T
    case 'system_info': return structuredClone(SYS) as T
    case 'recorder_info': return { on: MREC.on, record_for: 'last', profile: 'Player', running: MREC.on, state: MREC.on ? 'recording' : '', looked: Math.floor(Date.now() / 1000) - 40, playing: MREC.on ? ['Hollow Knight'] : [], today: MREC.on ? [['Hollow Knight', 5400], ['Fortnite', 1800]] : [], found: MREC.on ? [['Balatro', Math.floor(Date.now() / 1000) - 7200]] : [], asked: MREC.asked } as T
    case 'recorder_set': MREC.on = !!a.on; MREC.asked = true; return undefined as T
    case 'create_os_user': if (!SYS.users.includes(a.name)) SYS.users.push(a.name); return undefined as T
    case 'setup_pc':
      if (SYS.os === 'linux' && SYS.login && SYS.login !== 'sddm' && SYS.login !== 'plasmalogin' && (a.autologin || a.mode !== 'desktop')) throw 'login:' + SYS.login
      if (a.mode === 'off') { SYS.console_users = []; if (SYS.autologin && SYS.console_users.includes(SYS.autologin)) SYS.autologin = null; return undefined as T }
      SYS.console_users = [a.user]; if (a.autologin) { SYS.autologin = a.user; SYS.session = a.mode === 'console' ? 'obsydyn' : a.mode === 'steam' ? 'gamescope-session-steam' : (a.session ?? 'plasma') }
      return undefined as T
    case 'open_os': return undefined as T
    case 'steam_find': return null as T
    case 'user_region': return null as T
    case 'usd_rate': return 0.92 as T
    case 'ident_guess': return { status: 'skipped', title: '', steam: null, why: '', cands: [] } as T
    case 'ident_info': return null as T
    case 'ident_apply': case 'ident_reset': return (cmd === 'ident_reset' ? 'legoindy2' : undefined) as T
    case 'ident_search': return identMock(String(a.query ?? '')) as T
    case 'sgdb_art_id': return { tile: null, hero: null, logo: null } as T
    case 'web_images': return webMock(String(a.query ?? '')) as T
    case 'art_fetch_any': return String(a.url) as T
    case 'folder_report': return structuredClone(FOLDER_DEMO) as T
    case 'folder_decide': return '' as T
    case 'local_art': return [] as T
    // the preview's Heroic: ?heroic=none (not on this PC) or ?heroic=empty (never signed in)
    case 'heroic_state': {
      const q = typeof location !== 'undefined' ? location.search : ''
      const games = heroicGames()
      if (/heroic=none/.test(q)) return { found: false, dir: '', installed: 0, owned: 0, bytes: 0 } as T
      const here = /heroic=empty/.test(q) ? 0 : games.filter(g => g.installed).length
      return { found: true, dir: 'C:/Users/Player/AppData/Roaming/heroic', installed: here, owned: /heroic=empty/.test(q) ? 0 : games.length - here, bytes: here * 34e9 } as T
    }
    case 'heroic_install': return undefined as T
    case 'analyze': return structuredClone(CHECKS) as T
    case 'sgdb_art': return { tile: null, hero: null, logo: null } as T
    case 'display_info': return structuredClone(DISP) as T
    case 'set_display_mode': DISP.current = { w: a.w, h: a.h, hz: a.hz }; return undefined as T
    case 'audio_info': return structuredClone(AUD) as T
    case 'set_volume': AUD.volume = a.v; return undefined as T
    case 'set_audio_output': AUD.outputs = AUD.outputs.map(o => [o[0], o[1], o[0] === a.id]); return undefined as T
    case 'net_info': return structuredClone(NETM) as T
    case 'net_connect': { if (a.ssid === 'Neighbours' && a.password !== 'letmein1') throw new Error('Could not connect. Check the password.'); NETM.networks.forEach(n => { n.connected = n.ssid === a.ssid; if (n.connected) n.known = true }); NETM.ssid = a.ssid; return undefined as T }
    case 'net_forget': NETM.networks.forEach(n => { if (n.ssid === a.ssid) { n.known = false; n.connected = false } }); NETM.ssid = NETM.networks.find(n => n.connected)?.ssid ?? null; return undefined as T
    case 'net_disconnect': NETM.networks.forEach(n => (n.connected = false)); NETM.ssid = null; return undefined as T
    case 'net_wifi_power': NETM.wifi_on = !!a.on; return undefined as T
    case 'bt_info': return structuredClone(BTM) as T
    case 'bt_power': BTM.on = !!a.on; return undefined as T
    case 'bt_pair': { const d = BTM.devices.find(x => x.id === a.id); if (d) { d.paired = true; d.connected = true } return undefined as T }
    case 'bt_connect': { const d = BTM.devices.find(x => x.id === a.id); if (d) d.connected = true; return undefined as T }
    case 'bt_disconnect': { const d = BTM.devices.find(x => x.id === a.id); if (d) d.connected = false; return undefined as T }
    case 'bt_forget': { const d = BTM.devices.find(x => x.id === a.id); if (d) { d.paired = false; d.connected = false } return undefined as T }
    case 'voice_info': return { supported: true, state: 'ready', detail: '' } as T
    // the preview "hears" whatever window.__say holds (or the first title), then "yes" for the confirmation
    case 'voice_listen': return new Promise(done => setTimeout(() => {
      if (a.words?.length) return done({ text: 'yes', confidence: 'high', matches: [] })
      const said = (window as any).__say ?? String(a.titles?.[0] ?? '')
      const i = (a.titles as string[]).findIndex(t => t.toLowerCase() === said.toLowerCase())
      done({ text: said, confidence: said ? 'high' : 'rejected', matches: i >= 0 ? [{ index: i, score: 1 }] : [] })
    }, (window as any).__voiceMs ?? 2600)) as T
    case 'voice_cancel': return undefined as T
    case 'voice_match': return { text: a.text ?? '', confidence: 'high', matches: [] } as T
    case 'voice_level': return Math.max(0, 0.32 + 0.3 * Math.sin(Date.now() / 90) * Math.random() + 0.18 * Math.random()) as T
    case 'start_flags': return { boot: false } as T
    case 'bring_to_front': case 'wol_send': return undefined as T
    case 'focus_game': return true as T
    case 'handheld_info': return { model: localStorage.getItem('obsydyn.mock.handheld') || null, battery: localStorage.getItem('obsydyn.mock.handheld') ? { pct: 64, charging: false } : null } as T
    case 'sys_battery': return null as T
    case 'save_support_log': return 'obsydyn-support-demo.zip' as T
    case 'set_fullscreen': case 'set_autostart': case 'set_home_key': case 'set_esc_hold': case 'power': return undefined as T
  }
  throw new Error('unknown mock command ' + cmd)
}

/** `obsydyn.mock.year` = 1 also gives the preview a real library: six well known Steam games with their real art (used by Obsydyn Wrapped). */
export const YEAR_GAMES: [string, string][] = [['367520', 'Hollow Knight'], ['1245620', 'Elden Ring'], ['1091500', 'Cyberpunk 2077'], ['1551360', 'Forza Horizon 5'], ['1145360', 'Hades'], ['413150', 'Stardew Valley']]
export const yearMock = () => { if (native) return false; try { return localStorage.getItem('obsydyn.mock.year') === '1' } catch { return false } }
const yearGames = (): CoreGame[] => yearMock() ? YEAR_GAMES.map(([id, title]) => ({ id: 'steam:' + id, title, source: 'steam', exe: null, args: [], native_id: id, owner: null, share: 'always_allow', installed: true })) : []
/** The preview's Heroic library (?heroic=1): installed and owned games of each store. */
const heroicGames = (): CoreGame[] => !native && typeof location !== 'undefined' && /[?&]heroic=/.test(location.search) && !/heroic=(none|empty)/.test(location.search)
  // ?heroic=2000: a large library, two installed games in ten
  ? /heroic=\d{2,}/.test(location.search)
    ? Array.from({ length: Math.min(5000, Number(/heroic=(\d+)/.exec(location.search)![1])) }, (_, i): CoreGame => ({ id: 'epic:g' + i, title: 'Game ' + String(i + 1).padStart(4, '0'), source: 'epic', exe: null, args: [], native_id: 'heroic:legendary:g' + i, owner: null, share: 'always_allow', installed: i % 10 < 2 }))
    : ([['epic', 'legendary', 'Min', 'Hades', true], ['epic', 'legendary', 'Ctl', 'Control', false], ['gog', 'gog', '9', 'Cyberpunk 2077', true], ['gog', 'gog', '10', 'The Witcher 3', false], ['native', 'nile', 'amzn1', 'Quake', false], ['native', 'sideload', 'x1', 'Celeste Classic', true]] as const)
    .map(([source, runner, id, title, installed]) => ({ id: source + ':' + id, title, source, exe: null, args: [], native_id: `heroic:${runner}:${id}`, owner: null, share: 'always_allow' as const, installed }))
  : []
/** The two games added last count as new in the year. */
const yearSettings = (): Record<string, string> => {
  if (!yearMock()) return {}
  const seen: Record<string, number> = {}
  YEAR_GAMES.forEach(([id], i) => { seen['steam:' + id] = i >= 4 ? Math.floor(Date.now() / 1000) - 86400 * (35 + (i - 4) * 70) : 0 })
  return { seen: JSON.stringify(seen) }
}

/** Realistic demo plays for screenshots and tests: only when localStorage `obsydyn.mock.stats` lists game ids. Fixed seed, 120 days. */
function demoPlays(): [string, number, number, number][] {
  if (native) return []
  let ids: string[] = []
  try { ids = JSON.parse(localStorage.getItem('obsydyn.mock.stats') || '[]') } catch {}
  if (!ids.length && yearMock()) ids = YEAR_GAMES.map(([id]) => 'steam:' + id)
  if (!ids.length) return []
  let seed = 7
  const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296 }
  const out: [string, number, number, number][] = []
  const day0 = new Date(); day0.setHours(0, 0, 0, 0)
  // `obsydyn.mock.year` = 1: a whole year, with a few long sessions and some late nights (for Obsydyn Wrapped)
  const year = localStorage.getItem('obsydyn.mock.year') === '1'
  for (let d = (year ? 364 : 119); d >= 0; d--) {
    const wd = new Date(day0.getTime() - d * 86400000).getDay()
    if (rnd() < (wd === 0 || wd === 6 ? 0.2 : 0.42)) continue
    let t = day0.getTime() / 1000 - d * 86400 + ((wd === 0 || wd === 6) ? 11 + rnd() * 8 : 18 + rnd() * 3) * 3600
    for (let n = rnd() < 0.3 ? 2 : 1; n > 0; n--) {
      const g = ids[Math.floor(Math.pow(rnd(), 1.7) * ids.length)]
      const secs = Math.round((25 + rnd() * rnd() * 200 + (year && rnd() < 0.03 ? 240 : 0)) * 60)
      out.push([g, Math.round(t), Math.round(t) + secs, secs])
      t += secs + 900
    }
  }
  return out
}

function pollDemo(): [RunInfo[], string[]] {
  const ended: string[] = []
  const now = Date.now()
  for (const [g, r] of demoRuns) {
    // a demo game closes 1.2 seconds after it was asked to quit, or at once when forced
    if (r.quitAsked !== null && (r.quitAsked === 1 || now - r.quitAsked > 1200)) {
      M.plays.push({ p: r.p, g, s: Math.max(60, Math.round((now - r.t0) / 1000) * 60), a: Math.round(now / 1000) })
      demoRuns.delete(g); ended.push(g)
    }
  }
  persist()
  const info = [...demoRuns].map(([g, r]) => ({ game: g, profile: r.p, elapsed_secs: Math.round((now - r.t0) / 1000), force_offered: r.quitAsked !== null && r.quitAsked !== 1 && now - r.quitAsked > 10000 }))
  return [info, ended]
}

export type Trophy = { id: string; name: string; desc: string; hidden: boolean; icon: string; icon_gray: string; earned: number | null; tier?: 'platinum' | 'gold' | 'silver' | 'bronze' }
export type SteamAccount = { steamid: string; account: string; persona: string; remembered: boolean; most_recent: boolean }
export type XboxCode = { user_code: string; url: string; device_code: string; interval: number; expires: number }
export type GameTrophies = { game: string; appid: string; list: Trophy[]; source?: string; title?: string; image?: string; rarity?: Record<string, number> }
export type Friend = { id: string; name: string; avatar: string; state: string; game: string; gameid: string }
export type Price = { appid: string; cents: number; was: number; off: number; text: string }
export type Reading = { cpu: number | null; cpu_temp: number | null; gpu: number | null; gpu_temp: number | null; gpu_name: string; mem_used: number; mem_total: number }
export type UpscaleCaps = { gpu: string; dlss: boolean; fsr: boolean; lossless: boolean; nvidia_app: boolean }
/** A PlayStation controller read straight from its HID reports (see padsrc.svelte.ts). Buttons are bits in the standard layout. */
export type PadNative = { kind: 'ds5' | 'ds4'; name: string; vendor: number; product: number; bt: boolean; connected: boolean; buttons: number; axes: [number, number, number, number]; lt: number; rt: number }
export type PadBlockers = { steam: boolean; ds4windows: boolean; hidhide: boolean; other: string[] }
export type PadMotion = { accel: [number, number, number]; gyro: [number, number, number] }
export type PadBattery = { id: string; name: string; pct: number | null; charging: boolean; wired: boolean }
export type PadBatteryWarn = { id: string; name: string; pct: number; level: number }
export type SwitchPlan = { pin: boolean; running: { game: string; title: string; profile: number }[]; blocked: boolean }
export type PadTemplate = { id: string; name: string; note: string; layout: string; rumble: number | null }
export type ContinueItem = { game: string; last_at: number; last_secs: number; total_secs: number }
export type ContinueRow = { items: ContinueItem[]; left_today: number | null }
const MOCK_TEMPLATES: PadTemplate[] = [
  { id: 'default', name: 'Standard', note: 'Every button does what it says.', layout: '{}', rumble: null },
  { id: 'nintendo', name: 'Nintendo', note: 'A and B, X and Y swap places.', layout: '{"a":"b","b":"a","x":"y","y":"x"}', rumble: null },
  { id: 'left_handed', name: 'Left-handed', note: 'The face buttons and the D-pad swap, so does left and right on top.', layout: '{"a":"down","b":"right","x":"left","y":"up","down":"a","right":"b","left":"x","up":"y","lb":"rb","rb":"lb","lt":"rt","rt":"lt"}', rumble: null },
  { id: 'easy_reach', name: 'Easy reach', note: 'Shoulder buttons and triggers swap, with gentle vibration.', layout: '{"lb":"lt","lt":"lb","rb":"rt","rt":"rb"}', rumble: 50 },
]
export type RemapStatus = { vigem: boolean; hidhide: boolean; active: boolean; hidden: boolean; source: string; why: string }
export type PadConfig = { rumble: boolean; light: [number, number, number] | null; leds: number; mute: boolean; click: boolean; mouse: boolean; fullBt?: boolean }
export type PadBt = { bt: boolean; enhanced: boolean; full: boolean; known: boolean; ours?: boolean; locked?: boolean }
export type PadTouch = { kind: 'ds5' | 'ds4'; points: ([number, number] | null)[] }
export type AppStep = { phase: 'start' | 'download' | 'install' | 'check' | 'admin'; got: number; total: number }
/** One download in the install queue. state: queued, active, paused, done, failed, canceled. store: steam, epic, gog, amazon. */
export type DlJob = { id: string; game: string; title: string; store: string; app: string; dir: string; state: 'queued' | 'active' | 'paused' | 'done' | 'failed' | 'canceled'; got: number; total: number; pct: number; speed: number; eta: number | null; note: string; added: number; auto_paused: boolean; external: boolean; dlcs: boolean }
export type DlTool = { bin: string | null; signed_in: boolean; ready: boolean; via: string }
export type DlTools = { heroic: string | null; epic: DlTool; gog: DlTool; amazon: DlTool; steam_running: boolean; steam: boolean }
export type DlDrive = { name: string; path: string; games_dir: string; free: number; total: number }
export type HeroicState = { found: boolean; dir: string; installed: number; owned: number; bytes: number }
export type DlOwned = { store: string; id: string; title: string; installed: boolean }
export type DlRequest = { store: string; app: string; title: string; game?: string; dir?: string; need?: number; dlcs?: boolean }
export type DlConfig = { pause_playing: boolean; pause_metered: boolean; parallel: number; gentle: boolean; keep_awake: boolean }
export type ClipStatus = { kind: 'game-bar' | 'gsr'; installed: boolean; running: boolean; hint: string; page: string }
export type ShareInfo = { url: string; qr: string; name: string; secs: number }
export type PhoneInfo = { url: string; qr: string; pad: boolean; types: boolean }
export type PhoneSeat = { id: number; name: string; color: string; device: string }
// a QR-like pattern for the preview only (the app draws the real code)
const SAMPLE_QR = (() => { let r = 7, c = ''; for (let y = 0; y < 29; y++) for (let x = 0; x < 29; x++) { r = (r * 1103515245 + 12345) & 0x7fffffff; const f = (x < 7 && y < 7) || (x > 21 && y < 7) || (x < 7 && y > 21); const on = f ? (x % 6 === 0 || y % 6 === 0 || (x > 21 ? x - 22 : x) % 6 === 0 || (y > 21 ? y - 22 : y) % 6 === 0 || ((x % 22) > 1 && (x % 22) < 5 && (y % 22) > 1 && (y % 22) < 5)) : r % 3 === 0; if (on) c += `<rect x="${x + 2}" y="${y + 2}" width="1" height="1"/>` } return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33"><rect width="33" height="33" fill="#fff"/><g fill="#0a0c14">${c}</g></svg>` })()
export type TrophyPop = { name: string; desc: string; icon: string; tier: string; game: string }

// in the browser preview: made-up achievements for a few games, so the trophy room has something to show
function demoTrophies(ids: string[]): GameTrophies[] {
  const words = ['First Steps', 'Getting Warm', 'No Looking Back', 'Sharpshooter', 'Collector', 'Night Owl', 'Untouchable', 'Speed Demon', 'Explorer', 'Perfectionist', 'Team Player', 'Lucky Break', 'Old Hand', 'Marathon', 'Secret Keeper', 'Champion']
  return ids.slice(0, 7).map((g, gi) => {
    const n = 10 + ((gi * 7) % 9), got = gi === 1 ? n : Math.round(n * [0.6, 1, 0.3, 0.8, 0.1, 0.45, 0][gi])
    // for the year preview: a few rare ones, so the rarest card has something to say
    const rarity = yearMock() ? { A2: [6.2, 1.8, 24, 3.1, 12, 2.4, 48][gi], A5: 14, A7: 31 } as Record<string, number> : undefined
    return { game: g, appid: g.replace('steam:', ''), ...(rarity ? { rarity } : {}), list: Array.from({ length: n }, (_, i) => ({ id: 'A' + i, name: words[(i + gi * 3) % words.length], desc: 'Do the thing that earns ' + words[(i + gi * 3) % words.length].toLowerCase() + '.', hidden: i === n - 1, icon: '', icon_gray: '', earned: i < got ? Math.round(Date.now() / 1000 - (gi * 9 + i) * 86400 * 1.7) : null })) }
  })
}

// ---- public API ----
/** A filter list for the ad blocker: when it was last downloaded (seconds since 1970), or never. */
export type AdList = { id: string; name: string; about: string; updated: number | null; bytes: number }
export type PerfProfile = { hud: '' | 'on' | 'off'; cap: number; hz: number; power: '' | 'performance' | 'balanced' | 'saver'; vol?: number; out?: string; hdr?: '' | 'on' }
export type LiveFps = { fps: number | null; ms: number | null; game: string; source: string; note: string }
export type PerfInfo = { fps_tool: 'mangohud' | 'presentmon' | ''; fps_tool_ready: boolean; can_cap: boolean; power_options: string[]; power_now: string | null; hdr: { supported: boolean; enabled: boolean } | null; vrr: string; live: LiveFps; gamescope: boolean }
export type DriveInfo = { name: string; mount: string; free: number; total: number; label?: string }
export type StoragePart = { kind: 'program' | 'worlds' | 'mods' | 'instances' | 'saves' | 'workshop' | 'cache' | 'data'; label: string; path: string; bytes: number | null; files: number; partial: boolean; drive: string; shared_with: string[]; counted: boolean }
export type GameSize = { id: string; title: string; source: string; folder: string; bytes: number | null; how: 'move' | 'steam' | 'launcher'; drive: string; parts: StoragePart[]; partial: boolean; counting: boolean }
export type StorageOverview = { drives: DriveInfo[]; games: GameSize[]; scanning: boolean; done: number; total: number; at: number }
const gp = (kind: StoragePart['kind'], label: string, gb: number, path: string, o: Partial<StoragePart> = {}): StoragePart => ({ kind, label, path, bytes: Math.round(gb * 1e9), files: 1200, partial: false, drive: path.slice(0, 3), shared_with: [], counted: true, ...o })
const MOCK_PARTS_MC = [gp('data', 'Game files and launcher data', 3.4, 'C:\\Users\\Player\\AppData\\Roaming\\.minecraft'), gp('worlds', 'Skyblock', 1.2, 'C:\\Users\\Player\\AppData\\Roaming\\.minecraft\\saves\\Skyblock'), gp('worlds', 'Creative', 0.6, 'C:\\Users\\Player\\AppData\\Roaming\\.minecraft\\saves\\Creative'), gp('mods', 'Mods', 0.4, 'C:\\Users\\Player\\AppData\\Roaming\\.minecraft\\mods'), gp('program', 'Program', 0.004, 'C:\\Program Files (x86)\\Minecraft Launcher')]
const MOCK_PARTS_MR = [gp('program', 'Program', 0.06, 'C:\\Users\\Player\\AppData\\Local\\Modrinth App'), gp('data', 'Launcher data', 2.1, 'C:\\Users\\Player\\AppData\\Roaming\\ModrinthApp'), gp('instances', 'Fabulously Optimized', 4.2, 'C:\\Users\\Player\\AppData\\Roaming\\ModrinthApp\\profiles\\Fabulously Optimized'), gp('instances', 'Server mods 1.21', 8.9, 'C:\\Users\\Player\\AppData\\Roaming\\ModrinthApp\\profiles\\Server mods', { partial: true })]
const MOCK_PARTS_KSP = [gp('program', 'Program', 3.1, 'D:\\Steam\\steamapps\\common\\Kerbal Space Program'), gp('workshop', 'Workshop content', 5.2, 'D:\\Steam\\steamapps\\workshop\\content\\220200'), gp('cache', 'Shader cache', 0.3, 'D:\\Steam\\steamapps\\shadercache\\220200')]
const sumParts = (p: StoragePart[]) => p.reduce((a, x) => a + (x.bytes ?? 0), 0)
const MOCK_STORAGE: StorageOverview = {
  drives: [{ name: 'Games', mount: 'D:\\', free: 310e9, total: 1e12 }, { name: 'System', mount: 'C:\\', free: 90e9, total: 500e9 }], scanning: false, done: 0, total: 0, at: Math.floor(Date.now() / 1000) - 600,
  games: [
    { id: 'modrinth', title: 'Modrinth App', source: 'app', folder: 'C:/Users/Player/AppData/Local/Modrinth App', bytes: sumParts(MOCK_PARTS_MR), how: 'launcher', drive: 'C:\\', parts: MOCK_PARTS_MR, partial: true, counting: false },
    { id: 'ksp', title: 'Kerbal Space Program', source: 'steam', folder: 'D:/Steam/steamapps/common/Kerbal Space Program', bytes: sumParts(MOCK_PARTS_KSP), how: 'steam', drive: 'D:\\', parts: MOCK_PARTS_KSP, partial: false, counting: false },
    { id: 'mc', title: 'Minecraft Launcher', source: 'minecraftjava', folder: 'C:/Program Files (x86)/Minecraft Launcher', bytes: sumParts(MOCK_PARTS_MC), how: 'launcher', drive: 'C:\\', parts: MOCK_PARTS_MC, partial: false, counting: false },
    { id: 'b', title: 'Added game', source: 'native', folder: 'C:/Games/b', bytes: 12e9, how: 'move', drive: 'C:\\', parts: [gp('program', 'Program', 12, 'C:\\Games\\b')], partial: false, counting: false },
  ],
}
export type SaveBackup = { path: string; at_ms: number }
export type BackupInfo = { path: string; at_ms: number; bytes: number; files: number }
export type CloudRow = { on: boolean; plan: 'same' | 'upload' | 'download' | 'conflict' | 'nothing' | 'busy' | 'none'; cloud_device: string; cloud_at: number; cloud_files: number; cloud_bytes: number; has_previous: boolean }
/** One game's saves (savex.rs): the folder, how big, every backup, and the state of the person's own cloud folder. */
export type SaveInfo = { game: string; folder: string | null; verdict: string; live_files: number; live_bytes: number; live_ms: number; backups: BackupInfo[]; backup_bytes: number; cloud: CloudRow }
export type CloudInfo = { dir: string; provider: string; device: string; ok: boolean }
/** What a game's save files say from names, sizes and dates only (nothing is opened). */
export type SaveFacts = { files: number; bytes: number; newest_ms: number; oldest_ms: number; backups: number }
export type PlayerRow = { id: number; name: string; lang: string; effective: string | null; nick: string; default_name: string; backups: number; has_saves: boolean; owns_live: boolean }
export type PlayersInfo = {
  verdict: { kind: 'ok' | 'online' | 'anticheat' | 'crack'; reason: string }; enabled: boolean; folder: string | null; own_folder: boolean
  needs_owner: boolean; suggested_owner: number | null; saves_of: number | null; name_kind: string; name_who: string; name_sentence: string; steam: boolean
  lang_method: string; languages: { code: string; name: string }[]; players: PlayerRow[]
}
/** One finding of the language/name detector: where a game keeps its language or player name. */
export type InGameProfile = { name: string; place: string; mine: boolean; auto: boolean }
/** Whose the platform accounts are, and when this player and the others played (game, from, to). */
export type AccountData = { mine: boolean; own: [string, number, number][]; others: [string, number, number][] }
export type SnCand = { what: 'lang' | 'name'; how: 'file' | 'registry' | 'arg' | 'binary' | 'info'; file: string; section: string; key: string; sep: string; current: string; sure: 'sure' | 'likely' | 'guess'; engine: string; note: string; auto: boolean }
export type SnSection = { state: 'skipped' | 'account' | 'handled' | 'rule' | 'found' | 'none'; sentence: string; rule: SnCand | null; found: SnCand[] }
export type SnDetect = { engine: string; steam: boolean; lang: SnSection; name: SnSection }
export type SnFile = { path: string; name: string; place: string }
export type Rollback = { version: string; source: 'kept' | 'github'; file: string | null; url: string | null }
export type Preset = { id: string; name: string; icon: string; audio: string; audioName: string; w: number; h: number; hz: number }
export type IdentCand = { title: string; steam: number | null; gog: number | null; score: number; why: string }
export type IdentRec = { by: string; title: string; steam: number | null; gog: number | null; sgdb: number | null; orig: string; at: number; cands: IdentCand[] }
export type IdentGuess = { status: string; title: string; steam: number | null; why: string; cands: IdentCand[] }
export type IdentHit = { title: string; year: number | null; steam: number | null; gog: number | null; sgdb: number | null; thumb: string; from: string }
export type WebPic = { url: string; thumb: string; title: string; from: string }
export type FolderProgram = { exe: string; score: number; why: string; main: boolean; size: number }
export type FolderUnit = { key: string; title: string; dir: string; exe: string; sure: boolean; why: string; others: FolderProgram[] }
export type Place = { path: string; name: string; kind: 'home' | 'drive' | 'system' }
export type Folder = { path: string; parent: string | null; entries: { name: string; path: string; dir: boolean }[] }
export type FolderReport = { root: string; units: FolderUnit[]; left_out: number; truncated: boolean; deep?: boolean; shared: boolean }
export const api = {
  bootstrap: () => core<Bootstrap>('bootstrap'),
  scan: () => core<CoreGame[]>('scan'),
  addProfile: (name: string, guest: boolean, pin?: string) => core<Profile>('add_profile', { name, guest, pin: pin ?? null }),
  deleteProfile: (id: number, pin?: string, saves?: boolean) => core<PinResult>('delete_profile', { id, pin, saves }),
  savesLeft: () => core<{ profile: number; name: string; games: string[]; bytes: number }[]>('saves_left'),
  savesLeftRemove: (profile: number, pin?: string) => core<void>('saves_left_remove', { profile, pin }),
  backupState: () => core<BackupState>('backup_state'),
  backupNow: (scheduled = false) => core<void>('backup_now', { scheduled }),
  backupDrives: () => core<BackupDrive[]>('backup_drives'),
  backupUseDrive: (id: string) => core<void>('backup_use_drive', { id }),
  backupRemember: () => core<void>('backup_remember'),
  backupPlug: () => core<{ present: boolean; name: string; auto: string; last: number } | null>('backup_plug'),
  backupPreview: (name: string) => core<BackupPreview>('backup_preview', { name }),
  backupRestore: (name: string, pin: string | null, newPin?: string) => core<void>('backup_restore', { name, pin, newPin }),
  backupNotice: () => (native ? core<string | null>('backup_notice') : Promise.resolve(null)),
  sunshineFound: () => (native ? core<boolean>('sunshine_found') : Promise.resolve(false)),
  streamState: () => (native ? core<{ sunshine: boolean; running: boolean; moonlight: boolean }>('stream_state') : Promise.resolve({ sunshine: true, running: /[?&]streaming=1/.test(location.search), moonlight: false })),
  streamStart: (which: 'sunshine' | 'moonlight') => core<void>('stream_start', { which }),
  guestEnd: (id: number) => core<void>('guest_end', { id }),
  bootTimes: () => (native ? core<{ game: string; secs: number[] }[]>('boot_times') : Promise.resolve([{ game: 'steam:1145350', secs: [31, 29, 64] }])),
  deleteAsk: (id: number) => core<{ refused: string; names: string[]; secs: number; games: number; linked: boolean; saves: string[] }>('delete_ask', { id }),
  keepGuest: (id: number) => core<void>('keep_guest', { id }),
  purgeGuests: () => core<number>('purge_guests'),
  settingsGet: (profile: number | null) => core<Record<string, string>>('settings_get', { profile }),
  settingsSet: (profile: number | null, key: string, value: string) => core<void>('settings_set', { profile, key, value }),
  async playTimes(profile: number) {
    const real = native ? await core<Record<string, number>>('play_times', { profile }) : {}
    return { ...real, ...(mock<Record<string, number>>('play_times', { profile })) }
  },
  trophies: (lang: string, ids: string[]) => (native ? core<GameTrophies[]>('trophies', { lang }) : Promise.resolve(demoTrophies(ids))),
  xboxReady: (clientId: string) => (native ? core<boolean>('xbox_ready', { clientId }) : Promise.resolve(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(clientId.trim()))),
  xboxStart: (clientId: string) => (native ? core<XboxCode>('xbox_signin_start', { clientId }) : Promise.resolve<XboxCode>({ user_code: 'ABCD1234', url: 'https://www.microsoft.com/link', device_code: 'demo', interval: 5, expires: 900 })),
  xboxPoll: (clientId: string, deviceCode: string) => (native ? core<string | null>('xbox_signin_poll', { clientId, deviceCode }) : Promise.resolve<string | null>(null)),
  xboxAccount: () => (native ? core<string | null>('xbox_account') : Promise.resolve<string | null>(null)),
  xboxSignout: () => (native ? core<void>('xbox_signout') : Promise.resolve()),
  trophiesXboxLive: () => (native ? core<GameTrophies[]>('trophies_xbox_live') : Promise.reject('Only in the Obsydyn app')),
  trophiesXbox: (key: string) => (native ? core<GameTrophies[]>('trophies_xbox', { key }) : Promise.reject('Only in the Obsydyn app')),
  trophiesRetro: (user: string, key: string) => (native ? core<GameTrophies[]>('trophies_retro', { user, key }) : Promise.reject('Only in the Obsydyn app')),
  trophiesLocal: (lang: string, key: string, skip: string[], rpcs3: string[]) => (native ? core<GameTrophies[]>('trophies_local', { lang, key, skip, rpcs3 }) : Promise.resolve([] as GameTrophies[])),
  trophiesOnline: (lang: string, games: [string, string, string][]) => (native ? core<GameTrophies[]>('trophies_online', { lang, games }) : Promise.resolve([] as GameTrophies[])),
  trophiesRecomp: (games: [string, string, string][]) => (native ? core<GameTrophies[]>('trophies_recomp', { games }) : Promise.resolve([] as GameTrophies[])),
  gogSignin: () => (native ? core<void>('gog_signin') : Promise.reject('Only in the Obsydyn app')),
  gogAccount: () => (native ? core<string | null>('gog_account') : Promise.resolve<string | null>(null)),
  gogSignout: () => (native ? core<void>('gog_signout') : Promise.resolve()),
  gogGalaxy: () => (native ? core<boolean>('gog_galaxy') : Promise.resolve(false)),
  heroicState: () => core<HeroicState>('heroic_state'),
  heroicInstall: (game: string) => core<void>('heroic_install', { game }),
  trophiesGog: (games: [string, string, string][]) => (native ? core<GameTrophies[]>('trophies_gog', { games }) : Promise.reject('Only in the Obsydyn app')),
  onGog: async (cb: (name: string | null, error: string) => void) => {
    if (!(window as any).__TAURI_INTERNALS__) return () => {}
    const { listen } = await import('@tauri-apps/api/event')
    const a = await listen<string>('gog-signed-in', e => cb(e.payload, '')), b = await listen<string>('gog-signin-failed', e => cb(null, e.payload))
    return () => { a(); b() }
  },
  steamAccounts: () => (native ? core<SteamAccount[]>('steam_accounts') : Promise.resolve([] as SteamAccount[])),
  steamOpen: () => (native ? core<void>('steam_open') : Promise.resolve()),
  onSteamSwitch: async (cb: (p: { name: string; pct: number; step: string }) => void) => {
    if (!(window as any).__TAURI_INTERNALS__) return () => {}
    const { listen } = await import('@tauri-apps/api/event')
    return await listen<{ name: string; pct: number; step: string }>('steam-switch', e => cb(e.payload))
  },
  epicSignin: () => (native ? core<void>('epic_signin') : Promise.reject('Only in the Obsydyn app')),
  epicAccount: () => (native ? core<string | null>('epic_account') : Promise.resolve<string | null>(null)),
  epicSignout: () => (native ? core<void>('epic_signout') : Promise.resolve()),
  trophiesEpic: (games: [string, string][], locale: string) => (native ? core<GameTrophies[]>('trophies_epic', { games, locale }) : Promise.reject('Only in the Obsydyn app')),
  onEpic: async (cb: (name: string | null, error: string) => void) => {
    if (!(window as any).__TAURI_INTERNALS__) return () => {}
    const { listen } = await import('@tauri-apps/api/event')
    const a = await listen<string>('epic-signed-in', e => cb(e.payload, '')), b = await listen<string>('epic-signin-failed', e => cb(null, e.payload))
    return () => { a(); b() }
  },
  trophiesSteamGame: (appid: string, lang: string) => (native ? core<Trophy[]>('trophies_steam_game', { appid, lang }) : Promise.resolve([] as Trophy[])),
  trophyPop: (pop: TrophyPop) => (native ? core<void>('trophy_pop', { pop }) : Promise.resolve(console.info('trophy', pop))),
  steamWorkshop: (appid: string) => core<WorkshopInfo>('steam_workshop', { appid }),
  steamWorkshopOpen: (kind: 'browse' | 'item', id: string) => core<void>('steam_workshop_open', { kind, id }),
  steamStartOptions: (appid: string, lang: string) => core<StartOption[]>('steam_start_options', { appid, lang }),
  steamCouch: (appids: string[]) => (native ? core<string[]>('steam_couch', { appids }) : Promise.resolve([] as string[])),
  steamMe: () => (native ? core<string | null>('steam_me') : Promise.resolve(null)),
  steamFriends: (key: string, me: string) => (native ? core<Friend[]>('steam_friends', { key, me }) : Promise.resolve([
    { id: '1', name: 'Mara', avatar: '', state: 'playing', game: 'Hades II', gameid: '1145350' }, { id: '2', name: 'Jonas', avatar: '', state: 'online', game: '', gameid: '' },
    { id: '3', name: 'Lea', avatar: '', state: 'away', game: '', gameid: '' }, { id: '4', name: 'Tobi', avatar: '', state: 'offline', game: '', gameid: '' }] as Friend[])),
  steamPrices: (appids: string[], cc: string) => (native ? core<Price[]>('steam_prices', { appids, cc }) : Promise.resolve([] as Price[])),
  sensors: () => (native ? core<Reading>('sensors') : Promise.resolve({ cpu: 23 + Math.random() * 8, cpu_temp: null, gpu: 61 + Math.random() * 10, gpu_temp: 64, gpu_name: 'Preview GPU', mem_used: 11.2e9, mem_total: 32e9 } as Reading)),
  renameProfile: (id: number, name: string) => (native ? core<void>('rename_profile', { id, name }) : Promise.resolve()),
  relocateCheck: (exe: string) => (native ? core<[string, string]>('relocate_check', { exe }) : Promise.resolve<[string, string]>([exe.replace(/[\/][^\/]*$/, ''), '~/Games/Obsydyn'])),
  relocateGame: (exe: string, mv: boolean) => (native ? core<string>('relocate_game', { exe, mv }) : Promise.resolve(exe)),
  captureMoment: (game: string, trophy: string) => core<string>('capture_moment', { game, trophy }),
  momentImage: (path: string) => core<string>('moment_image', { path }),
  shareCapture: (path: string) => core<ShareInfo>('share_capture', { path }),
  /** Saves the Obsydyn Wrapped card (PNG data URL) in Pictures/Obsydyn: the file. In the browser preview it is downloaded. */
  saveWrapped: async (year: number, png: string, kind = '') => {
    if (native) return core<string>('save_wrapped', { year, png, kind })
    const name = `Obsydyn Wrapped ${year === 0 ? 'All time' : year}${kind ? ' ' + kind : ''}.png`
    const a = document.createElement('a'); a.href = png; a.download = name; a.click()
    return `Pictures/Obsydyn/${name}`
  },
  /** A game picture as a data URL a canvas may export ('' when it cannot be had). Native: the Rust side fetches it (https, known art hosts only); the browser preview asks the server directly. */
  /** A sharper version of a background or logo that is too small, '' when it is fine as it is. */
  artSharp: async (url: string): Promise<string> => (native && url.startsWith('https://') ? core<string>('art_sharp', { url }).catch(() => '') : ''),
  /** The background for an area of w x h screen pixels, or null when the picture is good as it is. */
  artFit: async (src: string, w: number, h: number, x: number, y: number): Promise<Blob | null> => {
    if (!native || !/^(https:|data:image\/)/.test(src)) return null
    try { const b = new Uint8Array(await core<ArrayBuffer>('art_fit', { src, w, h, x, y })); return b.length ? new Blob([b], { type: 'image/jpeg' }) : null } catch { return null }
  },
  artData: async (url: string): Promise<string> => {
    try {
      if (native) return await core<string>('art_data', { url })
      const b = await (await fetch(url, { mode: 'cors' })).blob()
      return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b) })
    } catch { return '' }
  },
  listClips: () => core<[string, string, number, number][]>('list_clips'),
  clipStatus: () => core<ClipStatus>('clip_status'),
  clipStart: () => core<void>('clip_start'),
  clipStop: () => core<void>('clip_stop'),
  clipSave: () => core<string>('clip_save'),
  recordThat: () => (native ? core<void>('record_that') : Promise.reject('Only in the Obsydyn app on Windows')),
  trophyRarity: (appid: string) => (native ? core<Record<string, number>>('trophy_rarity', { appid }) : Promise.resolve({} as Record<string, number>)),
  async playSessions(profile: number) {
    const real = native ? await core<[string, number, number][]>('play_sessions', { profile }) : []
    return [...real, ...M.plays.filter(x => x.p === profile).map(x => [x.g, x.s, x.a ?? 0] as [string, number, number])]
  },
  /** Every saved play: [game, start, end, seconds], oldest first (Unix seconds). */
  async playLog(profile: number) {
    const real = native ? await core<[string, number, number, number][]>('play_log', { profile }) : []
    return [...real, ...demoPlays(), ...M.plays.filter(x => x.p === profile && (x.a ?? 0) > 0).map(x => [x.g, (x.a ?? 0) - x.s, x.a ?? 0, x.s] as [string, number, number, number])]
  },
  /** Looks for games running outside Obsydyn's start (called every few seconds while Obsydyn is open). */
  trackExternal: (profile: number) => (native ? core<string[]>('track_external', { profile }) : Promise.resolve([] as string[])),
  padGameInput: (game: string) => (native ? core<import('./padrule').GameInput>('pad_game_input', { game }) : Promise.resolve({ xinput_only: /motorstorm/i.test(game), ps3recomp: false, protected: false, steam: false })),
  async topRow(profile: number) {
    const real = native ? await core<string[]>('top_row', { profile }) : []
    return [...mock<string[]>('top_row', { profile }), ...real]
  },
  async pollRuns(): Promise<[RunInfo[], string[]]> {
    const [d, de] = pollDemo()
    if (!native) return [d, de]
    const [r, re] = await core<[RunInfo[], string[]]>('poll_runs')
    return [[...r, ...d], [...re, ...de]]
  },
  async quitGame(game: string) {
    if (game.startsWith('demo:')) mock('quit_game', { game })
    else await core<void>('quit_game', { game })
  },
  async forceQuit(game: string) {
    if (game.startsWith('demo:')) mock('force_quit', { game })
    else await core<void>('force_quit', { game })
  },
  setFullscreen: (on: boolean) => core<void>('set_fullscreen', { on }),
  freeGames: () => core<FreeGame[]>('free_games'),
  suggestions: () => core<Suggestion[]>('suggestions'),
  takeScreenshot: (title: string) => core<string>('take_screenshot', { title }),
  listScreenshots: () => core<Shot[]>('list_screenshots'),
  screenNow: () => core<Screen | null>('screen_now'),
  nightPc: (volume: number | null, brightness: number | null) => core<void>('night_pc', { volume, brightness }),
  nightPcInfo: () => core<{ brightness: number | null }>('night_pc_info'),
  phoneRound: (profile: number | null, title: string, at: number) => core<void>('phone_round', { profile, title, at }),
  phonePrices: (profile: number | null, list: { title: string; price: string }[]) => core<void>('phone_prices', { profile, list }),
  screenshotImage: (path: string) => core<string>('screenshot_image', { path }),
  deleteScreenshot: (path: string) => core<void>('delete_screenshot', { path }),
  openScreenshots: (path?: string) => core<void>('open_screenshots', { path: path ?? null }),
  gameConfigs: (id: string) => core<ConfigFile[]>('game_configs', { id }),
  readConfig: (path: string) => core<string>('read_config', { path }),
  writeConfig: (path: string, text: string) => core<void>('write_config', { path, text }),
  restoreConfig: (path: string) => core<void>('restore_config', { path }),
  openGameFolder: (id: string) => core<void>('open_game_folder', { id }),
  steamAddOffered: (id: string) => (native ? core<boolean>('steam_add_offered', { id }) : Promise.resolve(false)),
  steamAdd: (id: string) => core<void>('steam_add', { id }),
  appVersion: () => core<string>('app_version'),
  versionInfo: () => core<[string, string]>('version_info'),
  toDesktop: () => core<void>('to_desktop'),
  checkUpdate: (beta: boolean) => core<Release | null>('check_update', { beta }),
  installUpdate: (url: string) => core<void>('install_update', { url }),
  updateDownload: (url: string) => core<[string, number]>('update_download', { url }),
  updateApply: (file: string) => core<void>('update_apply', { file }),
  appUpdates: () => core<AppUpdate[]>('app_updates'),
  appReinstall: (id: string) => core<void>('app_reinstall', { id }),
  appUpdate: (id: string) => core<void>('app_update', { id }),
  /** Refused (with why) when the family's time rules close the browser. */
  webAllowed: () => core<void>('web_allowed'),
  onTimeUp: async (cb: (e: { what: 'warn' | 'up'; why: string; left: number; web: boolean }) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); const a = await listen<{ why: string; left: number }>('timeup-warn', e => cb({ what: 'warn', web: false, ...e.payload })); const b = await listen<{ why: string; web: boolean }>('timeup', e => cb({ what: 'up', left: 0, ...e.payload })); return () => { a(); b() } },
  webOpen: (url: string, title: string, mode: string, accent = '#ffffff', profile = 0, esc = 'Hold Esc to close', block = '', say = '') => (native ? core<void>('web_open', { url, title, mode, accent, profile, esc, block, say }) : Promise.resolve(void window.open(url, '_blank'))),
  adsLists: () => (native ? core<AdList[]>('ads_lists') : Promise.resolve<AdList[]>([
    { id: 'easylist', name: 'EasyList', about: 'Banners, pop-ups and ad frames on most websites', updated: Math.floor(Date.now() / 1000) - 86400 * 2, bytes: 1 },
    { id: 'ubo', name: 'uBlock filters', about: 'Extra ad rules from uBlock Origin, tuned for streaming and video sites', updated: Math.floor(Date.now() / 1000) - 86400 * 2, bytes: 1 },
    { id: 'easyprivacy', name: 'EasyPrivacy', about: 'Trackers and analytics', updated: null, bytes: 0 },
  ])),
  adsUpdate: () => (native ? core<number>('ads_update') : new Promise<number>(r => setTimeout(() => r(3), 900))),
  webClose: () => (native ? core<boolean>('web_close') : Promise.resolve(false)),
  pickPath: (folder: boolean, title: string) => core<string | null>('pick_path', { folder, title }),
  updateLegacy: () => core<string | null>('update_legacy'),
  updateRemoveLegacy: () => core<void>('update_remove_legacy'),
  steamNews: (appid: string, count: number) => core<NewsItem[]>('steam_news', { appid, count }),
  minecraftLatest: () => core<NewsItem>('minecraft_latest'),
  diskSpace: () => core<[number, number]>('disk_space'),
  telemetryPreview: () => core<string>('telemetry_preview'),
  telemetryTick: () => core<boolean>('telemetry_tick'),
  telemetryReady: () => core<boolean>('telemetry_ready'),
  /** Family. PINs are checked in the app and never leave it: the interface only learns "set". */
  pinCheck: (profile: number, pin: string) => core<PinResult>('pin_check', { profile, pin }),
  pinForgot: (profile: number) => core<PinResult>('pin_forgot', { profile }),
  parentCheck: (pin: string, profile?: number | null) => core<PinResult>('parent_check', { pin, profile: profile ?? null }),
  /** Signs a profile in (its PIN is checked in the app); the only way to become the signed-in profile. */
  profileSignIn: (profile: number, pin?: string, parent?: string) => core<PinResult>('profile_sign_in', { profile, pin: pin ?? null, parent: parent ?? null }),
  profileLock: () => core<boolean>('profile_lock'),
  resumeFront: () => core<void>('resume_front'),
  gameMode: () => core<{ on: boolean; can_add: boolean }>('game_mode'),
  steamAddSelf: () => core<void>('steam_add_self'),
  driveList: () => core<Place[]>('drive_list'),
  browse: (path: string, files: boolean, hidden: boolean) => core<Folder>('browse', { path, files, hidden }),
  /** What switching to this player needs: a PIN, and whether a running game has to be closed first. */
  playerSwitchPlan: (profile: number) => core<SwitchPlan>('player_switch_plan', { profile }),
  padTemplates: () => core<PadTemplate[]>('pad_templates'),
  /** Puts a ready-made layout on the player's profile, or on one of their games. */
  padTemplateApply: (profile: number, template: string, game?: string | null) => core<void>('pad_template_apply', { profile, template, game: game ?? null }),
  padDefaultApply: (profile: number) => core<boolean>('pad_default_apply', { profile }),
  padDefaultSet: (template: string) => core<void>('pad_default_set', { template }),
  playerColorSet: (profile: number, color: string) => core<void>('player_color_set', { profile, color }),
  playerContinue: (profile: number, max = 8) => core<ContinueRow>('player_continue', { profile, max }),
  accountsGet: () => core<AccountsView>('accounts_get'),
  parentAsk: (profile?: number | null) => core<ParentAsk>('parent_ask', { profile: profile ?? null }),
  pinSet: (profile: number, pin: string, current?: string) => core<PinResult>('pin_set', { profile, pin, current: current ?? null }),
  familySet: (profile: number | null, key: string, value: string, pin?: string) => core<PinResult>('family_set', { profile, key, value, pin: pin ?? null }),
  familyStatus: (profile: number) => core<FamilyStatus>('family_status', { profile }),
  appsList: (refresh = false) => core<PcAppView[]>('apps_list', { refresh }),
  appsIcon: (id: string) => core<string | null>('apps_icon', { id }),
  appsLaunch: (id: string, pin?: string) => core<{ ok: boolean; status: string; message: string }>('apps_launch', { id, pin: pin ?? null }),
  appsHide: (id: string, hidden: boolean) => core<void>('apps_hide', { id, hidden }),
  appsTime: (profile?: number) => core<AppsTime>('apps_time', { profile: profile ?? null }),
  appsTimeClear: () => core<void>('apps_time_clear'),
  desktopCaps: () => core<{ borderless: boolean; screentime: boolean }>('desktop_caps'),
  ktState: (games = false) => core<KtView>('kt_state', { games }),
  ktCreate: (minutes: number, game: string | null, ttlMin: number, pin?: string) => core<KtMade>('kt_create', { minutes, game, ttlMin, pin }),
  ktRevoke: (id: string, pin?: string) => core<KtMade>('kt_revoke', { id, pin }),
  ktRedeem: (code: string) => core<KtRedeemed>('kt_redeem', { code }),
  ktUnlock: (pin?: string, keepLock = false) => core<KtMade>('kt_unlock', { pin, keepLock }),
  ktLock: (pin?: string) => core<KtMade>('kt_lock', { pin }),
  cecInfo: () => core<CecInfo>('cec_info'),
  wakersList: () => core<{ windows: boolean; list: import('./wakershape').WakeDev[]; chosen: string[] }>('wakers_list'),
  wakersChoose: (ids: string[]) => core<void>('wakers_choose', { ids }),
  wakerSet: (id: string, group: string, on: boolean, undo: boolean) => core<void>('waker_set', { id, group, on, undo }),
  /** The device that sent the next key or mouse button (never which key). */
  wakerPress: () => core<string | null>('waker_press'),
  wakerLast: () => core<string>('waker_last'),
  cecTest: (on: boolean) => core<number>('cec_test', { on }),
  /** The system voice, for web views without their own; an empty text stops it. */
  say: (text: string, lang: string) => core<void>('say', { text, lang }),
  wakeInfo: () => core<WakeInfo>('kt_wake_info'),
  wakeTarget: (mac: string) => core<boolean>('kt_wake_target', { mac }),
  wakeSend: (mac?: string) => core<void>('kt_wake_send', { mac }),
  openDevMgr: () => core<void>('kt_open_devmgr'),
  onKid: async (cb: (what: 'state' | 'warn', left: number) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); const a = await listen('kt-state', () => cb('state', 0)); const b = await listen<number>('kt-warn', e => cb('warn', e.payload)); return () => { a(); b() } },
  familyExtra: (profile: number, minutes: number, pin: string) => core<PinResult>('family_extra', { profile, minutes, pin }),
  familyReport: (profile: number) => core<FamilyReport>('family_report', { profile }),
  familyOverview: (profile: number) => core<FamOverview>('family_overview', { profile }),
  familyBedSkip: (profile: number, on: boolean, pin: string) => core<PinResult>('family_bed_skip', { profile, on, pin }),
  sessionsList: (profile: number, limit = 60) => core<Sitting[]>('sessions_list', { profile, limit }),
  sessionDelete: (profile: number, ids: number[], pictures: boolean) => core<number>('session_delete', { profile, ids, pictures }),
  compareGet: () => core<HomeCompare>('compare_get'),
  compareSet: (on: boolean) => core<void>('compare_set', { on }),
  ageRatings: () => core<Record<string, [number | null, string]>>('age_ratings'),
  ageFill: (ids: string[]) => core<number>('age_fill', { ids }),
  ageAllow: (game: string, allow: boolean, pin?: string) => core<PinResult>('age_allow', { game, allow, pin: pin ?? null }),
  launchInfo: (id: string) => core<string>('launch_info', { id }),
  findGameExe: (path: string) => core<Candidate[]>('find_game_exe', { path }),
  startLog: (id: string) => core<StartInfo>('start_log', { id }),
  lookStatus: (id: string) => core<LookStatus>('reshade_status', { id }),
  lookSave: (id: string, look: LookValues) => core<LookStatus>('reshade_save', { id, look }),
  lookInstall: (id: string, dll: string | null, replaceOther: boolean) => core<LookStatus>('reshade_install', { id, dll, replaceOther }),
  lookUninstall: (id: string) => core<LookStatus>('reshade_uninstall', { id }),
  lookShaders: (id: string) => core<LookStatus>('reshade_shaders', { id }),
  saveStartReport: (id: string, text: string) => core<string>('save_start_report', { id, text }),
  soundtrackList: (folder: string, title: string) => core<string[]>('soundtrack_list', { folder, title }),
  soundtrackRead: (folder: string, path: string) => core<string>('soundtrack_read', { folder, path }),
  buttonsOverview: (refresh: boolean) => core<ButtonRow[]>('buttons_overview', { refresh }),
  promptOverlayConfig: (cfg: { active: boolean; forced: boolean; target: string; mode: string; family: string }) => core<void>('prompt_overlay_config', { cfg }),
  promptOverlayStatus: () => core<{ state: string; message: string; found: number; ms: number }>('prompt_overlay_status'),
  promptOverlayTest: (target: string, title: string, hint: string) => core<void>('prompt_overlay_test', { target, title, hint }),
  protonStatus: () => core<ProtonStatus>('proton_status'),
  protonProbe: (path: string) => core<InstallerInfo | null>('proton_probe', { path }),
  protonLookup: (title: string, gogId: string | null) => core<ProtonFound | null>('proton_lookup', { title, gogId }),
  protonAdd: (title: string, exe: string, installer: boolean, gameId: string | null, store: string | null, gogId: string | null) => core<{ id: string; prefix: string }>('proton_add', { title, exe, installer, gameId, store, gogId }),
  protonRunInstaller: (id: string) => core<void>('proton_run_installer', { id }),
  protonCandidates: (id: string) => core<{ candidates: ProtonCand[]; gog_id: string | null }>('proton_candidates', { id }),
  protonFinish: (id: string, exe: string, gameId: string | null, store: string | null) => core<void>('proton_finish', { id, exe, gameId, store }),
  protonPrefix: (id: string) => core<{ path: string; exists: boolean }>('proton_prefix', { id }),
  protonOpenPrefix: (id: string) => core<void>('proton_open_prefix', { id }),
  protonResetPrefix: (id: string) => core<string>('proton_reset_prefix', { id }),
  protonWinetricks: (id: string) => core<void>('proton_winetricks', { id }),
  tricksStatus: (id: string) => core<TricksStatus>('tricks_status', { id }),
  tricksStart: (id: string, verbs: string[]) => core<void>('tricks_start', { id, verbs }),
  tricksJob: () => core<TricksJob>('tricks_job'),
  tricksCancel: () => core<void>('tricks_cancel'),
  tricksTool: (id: string, tool: 'winecfg' | 'regedit') => core<void>('tricks_tool', { id, tool }),
  tricksRunExe: (id: string, path: string) => core<void>('tricks_run_exe', { id, path }),
  tricksOpenLauncher: (launcher: string, flatpak: boolean) => core<void>('tricks_open_launcher', { launcher, flatpak }),
  tricksOpenLog: (id: string) => core<void>('tricks_open_log', { id }),
  tricksPtStatus: () => core<{ protontricks: '' | 'native' | 'flatpak'; flatpak: boolean; busy: boolean }>('tricks_pt_status'),
  tricksPtInstall: () => core<void>('tricks_pt_install'),
  onTricks: async (cb: (j: TricksJob) => void) => {
    if (!native) { mockTricksListeners.add(cb); return () => { mockTricksListeners.delete(cb) } }
    const { listen } = await import('@tauri-apps/api/event')
    return listen<TricksJob>('obs-tricks', e => cb(e.payload))
  },
  playerNameInfo: (id: string, profile: number) => core<NameInfo>('playername_info', { id, profile }),
  playerNameOpenSteam: () => core<void>('playername_open_steam'),
  playerNameRestore: (id: string) => core<void>('playername_restore', { id }),
  withGameInfo: (id: string) => core<WithInfo>('withgame_info', { id }),
  bakkesSet: (id: string, on: boolean, path: string | null, pin: string | null) => core<void>('bakkes_set', { id, on, path, pin }),
  withGameSave: (id: string, items: { path: string; args: string; after: number; close: boolean; on: boolean }[], pin: string | null) => core<void>('withgame_save', { id, items, pin }),
  onWithGameProblem: async (cb: (p: WithProblem) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<WithProblem>('withgame-problem', e => cb(e.payload)) },
  langInfo: (id: string) => core<LangInfo>('lang_info', { id }),
  langSteam: (appid: string) => core<string[]>('lang_steam', { appid }),
  langOpenSteam: (appid: string) => core<void>('lang_open_steam', { appid }),
  steamLangInfo: (id: string) => core<SteamLangInfo>('steam_lang_info', { id }),
  steamLangSet: (id: string, lang: string, confirmed: boolean) => core<SteamLangResult>('steam_lang_set', { id, lang, confirmed }),
  steamLangReset: (id: string, confirmed: boolean) => core<SteamLangResult>('steam_lang_reset', { id, confirmed }),
  langRestore: (id: string) => core<void>('lang_restore', { id }),
  buttonsRestoreAll: () => core<{ restored: number; failed: string[] }>('buttons_restore_all'),
  buttonHelper: (id: string, remap: string | null) => core<HelperCard | null>('button_helper', { id, remap }),
  buttonHelperPop: (id: string, remap: string | null, force: boolean, heading: string) => core<boolean>('button_helper_pop', { id, remap, force, heading }),
  buttonInfo: (id: string) => core<ButtonInfo>('button_info', { id }),
  buttonPatchApply: (id: string, source: string | null, target: string | null, confirmed: boolean) => core<void>('button_patch_apply', { id, source, target, confirmed }),
  buttonPatchRestore: (id: string) => core<void>('button_patch_restore', { id }),
  steamTrailer: (appid: string) => core<string | null>('steam_trailer', { appid }),
  ytDlpStatus: () => core<string | null>('yt_dlp_status'),
  ytDlpInstall: () => core<string>('yt_dlp_install'),
  toolsList: () => core<Tool[]>('tools_list'),
  toolsCheck: () => core<Tool[]>('tools_check'),
  toolsPlan: (ids: string[]) => core<ToolPlanItem[]>('tools_plan', { ids }),
  toolsInstall: (ids: string[]) => core<void>('tools_install', { ids }),
  toolsCancel: () => core<void>('tools_cancel'),
  toolsJob: () => core<ToolJob>('tools_job'),
  toolsDecline: () => core<void>('tools_decline'),
  toolsRemove: (id: string) => core<void>('tools_remove', { id }),
  toolIcon: (id: string) => core<string | null>('tool_icon', { id }),
  onTools: async (cb: (j: ToolJob) => void) => {
    if (!native) { mockToolListeners.add(cb); return () => { mockToolListeners.delete(cb) } }
    const { listen } = await import('@tauri-apps/api/event')
    return listen<ToolJob>('obs-tools', e => cb(e.payload))
  },
  webArt: (title: string) => core<string | null>('web_art', { title }),
  youtubeTrailer: (title: string) => core<string | null>('youtube_trailer', { title }),
  steamPlay: () => core<[string, number, number][]>('steam_play'),
  playHistory: (profile: number) => native ? core<[number, Record<string, [number, number][]>]>('play_history', { profile }) : Promise.resolve([0, {}] as [number, Record<string, [number, number][]>]),
  importedPlay: (profile: number) => native ? core<[string, number, number, string][]>('imported_play', { profile }) : Promise.resolve(mock<[string, number, number, string][]>('imported_play', { profile })),
  gameIcon: (id: string) => core<string | null>('game_icon', { id }),
  addGame: (title: string, exe: string, args: string) => core<string>('add_game', { title, exe, args }),
  removeGame: (id: string) => core<void>('remove_game', { id }),
  storeFeed: (cc: string) => core<StoreSection[]>('store_feed', { cc }),
  storeSearch: (term: string, cc: string) => core<StoreItem[]>('store_search', { term, cc }),
  storeDetails: (appid: string, cc: string) => core<StoreDetails>('store_details', { appid, cc }),
  storeDeals: (stores: string, term: string, sort: string, upper: number, n: number) => core<Rich[]>('store_deals', { stores, term, sort, upper, n }),
  storeFreeMore: () => core<FreeGame[]>('store_free_more'),
  storeCompare: (appid: string, title: string, cc: string) => core<Compare>('store_compare', { appid, title, cc }),
  storeReviews: (appid: string) => core<Reviews | null>('store_reviews', { appid }),
  storeGenre: (genre: string, cc: string) => core<Rich[]>('store_genre', { genre, cc }),
  storeIg: (title: string) => core<Offer | null>('store_ig', { title }),
  storeGamepass: () => core<string[]>('store_gamepass'),
  storeWishCheck: (items: { id: string; cents: number; soon: boolean }[], cc: string) => core<WishNow[]>('store_wish_check', { items, cc }),
  sgdbChoices: (key: string, title: string, steam: string | null) => core<ArtChoices>('sgdb_choices', { key, title, steam }),
  sgdbChoicesId: (key: string, id: number) => core<ArtChoices>('sgdb_choices_id', { key, id }),
  sgdbGames: (key: string, term: string) => core<SgdbGame[]>('sgdb_games', { key, term }),
  wikiFind: (title: string) => core<WikiSite | null>('wiki_find', { title }),
  wikiPage: (base: string, title: string | null, game: string) => core<WikiPage>('wiki_page', { base, title, game }),
  wikiSearch: (base: string, q: string) => core<string[]>('wiki_search', { base, q }),
  openUrl: (url: string) => core<void>('open_url', { url }),
  phoneStart: () => core<PhoneInfo>('phone_start'),
  calibInfo: () => core<CalibInfo>('calib_info'),
  calibApply: (display: string, method: string, name: string, values: unknown, icc: string | null) => core<void>('calib_apply', { display, method, name, values, icc }),
  calibKeep: (display: string) => core<void>('calib_keep', { display }),
  calibSuspend: (display: string) => core<void>('calib_suspend', { display }),
  calibResume: (display: string) => core<void>('calib_resume', { display }),
  calibRemove: (display: string) => core<void>('calib_remove', { display }),
  picsOpen: (profile: number) => core<{ url: string; qr: string; minutes: number }>('pics_open', { profile }),
  picsClose: () => core<void>('pics_close'),
  picsList: (profile: number) => core<string[]>('pics_list', { profile }),
  picsImage: (profile: number, name: string, small = false) => core<string>('pics_image', { profile, name, small }),
  picsDelete: (profile: number, name: string) => core<void>('pics_delete', { profile, name }),
  picsAddFiles: (profile: number, paths: string[]) => core<number>('pics_add_files', { profile, paths }),
  /** The local API (obsydynd-lite): off, local or lan. Only in the app. */
  apiGet: (pin?: string) => (native ? core<LocalApi>('api_get', { pin: pin ?? null }) : Promise.resolve<LocalApi>({ ...PAPI })),
  apiSet: (mode: string, pin?: string) => core<LocalApi>('api_set', { mode, pin: pin ?? null }),
  /** Home Assistant configuration for this PC; the token stays a placeholder. */
  apiHaConfig: () => (native ? core<string>('api_ha_config') : Promise.resolve('# Obsydyn for Home Assistant (preview)\nrest_command:\n  obsydyn_stop:\n    url: "http://192.168.1.20:47810/stop"\n    method: POST\n')),
  /** Apple Home (a HomeKit bridge): state, on/off with consent, one choice, the chosen games, the setup code, unpair, new keys. */
  homekitState: () => core<HkState>('homekit_state'),
  homekitSetEnabled: (on: boolean, consent: boolean) => core<HkState>('homekit_set_enabled', { on, consent }),
  homekitSet: (key: string, value: string) => core<HkState>('homekit_set', { key, value }),
  homekitSetGames: (ids: string[]) => core<HkState>('homekit_set_games', { ids }),
  homekitPairing: () => core<HkPairing>('homekit_pairing'),
  homekitUnpair: (id: string | null) => core<HkState>('homekit_unpair', { id }),
  homekitRegenerate: () => core<HkState>('homekit_regenerate'),
  apiNewToken: (pin?: string) => core<LocalApi>('api_new_token', { pin: pin ?? null }),
  apiCurrent: (id: string | null, title: string | null) => (native ? core<void>('api_current', { id, title }) : Promise.resolve()),
  /** "Cloud saved", "Not synced yet", or null when it cannot be told. */
  perfInfo: () => (native ? core<PerfInfo>('perf_info') : Promise.resolve<PerfInfo>({ fps_tool: 'mangohud', fps_tool_ready: false, can_cap: true, power_options: ['performance', 'balanced', 'saver'], power_now: 'balanced', hdr: { supported: true, enabled: false }, vrr: 'Set where the session starts', live: { fps: null, ms: null, game: '', source: '', note: '' }, gamescope: false })),
  perfSetHdr: (on: boolean) => core<void>('perf_set_hdr', { on }),
  perfOverlay: (on: boolean) => core<void>('perf_overlay', { on }),
  perfOpenVrr: () => core<void>('perf_open_vrr'),
  presetApply: (p: { audio: string | null; w: number; h: number; hz: number }) => core<string>('preset_apply', { p }),
  storageOverview: () => (native ? core<StorageOverview>('storage_overview') : Promise.resolve<StorageOverview>(MOCK_STORAGE)),
  storageScan: (force: boolean) => (native ? core<void>('storage_scan', { force }) : Promise.resolve()),
  storageCancel: () => (native ? core<void>('storage_cancel') : Promise.resolve()),
  storageOpen: (id: string, path: string) => core<void>('storage_open', { id, path }),
  /** One calm sentence about where a capture went, when it is not the normal Pictures folder; null otherwise. */
  captureSavedNote: (path: string) => (native ? core<{ message: string; folder: string } | null>('capture_saved_note', { path }) : Promise.resolve(null)),
  storageMove: (id: string, destRoot: string) => core<string>('storage_move', { id, destRoot }),
  savesFolder: (game: string) => (native ? core<string | null>('saves_folder', { game }) : Promise.resolve(/playroom/.test(game) ? 'C:/Recomp Library/playroomnative/Output' : game === 'steam:1145360' ? 'C:/Users/Player/Saved Games/Hades' : null)),
  playersInfo: (id: string) => core<PlayersInfo>('players_info', { id }),
  inGameProfiles: (id: string, profile: number) => core<{ profiles: InGameProfile[]; reason: string }>('ingame_profiles', { id, profile }),
  inGamePick: (id: string, profile: number, place: string, name: string) => core<void>('ingame_pick', { id, profile, place, name }),
  accountData: (profile: number) => core<AccountData>('account_data', { profile }),
  accountOwnerSet: (profile: number, on: boolean) => core<void>('account_owner_set', { profile, on }),
  snDetect: (id: string) => core<SnDetect>('sn_detect', { id }),
  snFiles: (id: string) => core<SnFile[]>('sn_files', { id }),
  snKeys: (id: string, what: 'lang' | 'name', file: string) => core<SnCand[]>('sn_keys', { id, what, file }),
  snConfirm: (id: string, cand: SnCand) => core<void>('sn_confirm', { id, cand }),
  snClear: (id: string, what: 'lang' | 'name') => core<void>('sn_clear', { id, what }),
  snReset: (id: string, what: 'lang' | 'name') => core<void>('sn_reset', { id, what }),
  playersAdopt: (game: string, profile: number) => core<void>('players_adopt', { game, profile }),
  playersLater: (game: string) => core<void>('players_later', { game }),
  /** Saves that could not be synced with the person's cloud folder (said once a session by the app). */
  onCloudNote: async (cb: (n: { kind: 'folder' | 'incomplete' | 'failed' | 'conflict'; name: string }) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<{ kind: 'folder' | 'incomplete' | 'failed' | 'conflict'; name: string }>('cloud-note', e => cb(e.payload)) },
  /** The app gave unclaimed saves to the player signed in, on the way into a game. */
  onSavesClaimed: async (cb: (name: string) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<string>('saves-claimed', e => cb(e.payload)) },
  playersRestore: (game: string, profile: number, backup: string) => core<void>('players_restore', { game, profile, backup }),
  savesList: (game: string, profile: number) => (native ? core<SaveBackup[]>('saves_list', { game, profile }) : Promise.resolve<SaveBackup[]>([{ path: 'mock/b2', at_ms: Date.now() - 3_600_000 }, { path: 'mock/b1', at_ms: Date.now() - 90_000_000 }])),
  savesBackup: (game: string, profile: number, live: string) => core<void>('saves_backup', { game, profile, live }),
  savesRestore: (game: string, profile: number, backup: string, live: string) => core<void>('saves_restore', { game, profile, backup, live }),
  savexInfo: (game: string, profile: number) => (native ? core<SaveInfo | null>('savex_info', { game, profile }) : Promise.resolve(mockInfo(game))),
  savexOverview: (games: string[], profile: number) => (native ? core<SaveInfo[]>('savex_overview', { games, profile }) : Promise.resolve(mockOverview(games))),
  savexBackup: (game: string, profile: number, live: string) => (native ? core<void>('savex_backup', { game, profile, live }) : (mockBackup(game), Promise.resolve())),
  savexRestore: (game: string, profile: number, backup: string, live: string) => (native ? core<void>('savex_restore', { game, profile, backup, live }) : (mockRestore(game), Promise.resolve())),
  savexDelete: (game: string, profile: number, backup: string) => (native ? core<void>('savex_delete', { game, profile, backup }) : (mockDelete(game, backup), Promise.resolve())),
  savexPrune: (game: string, profile: number, keep: number) => (native ? core<number>('savex_prune', { game, profile, keep }) : Promise.resolve(mockPrune(game, keep))),
  savexFacts: (games: string[], profile: number) => (native ? core<[string, SaveFacts][]>('savex_facts', { games, profile }) : Promise.resolve(mockFacts(games))),
  cloudsaveInfo: () => (native ? core<CloudInfo>('cloudsave_info') : Promise.resolve(mockCloudInfo())),
  cloudsaveSetDir: (dir: string) => (native ? core<CloudInfo>('cloudsave_set_dir', { dir }) : Promise.resolve(mockSetDir(dir))),
  cloudsaveSync: (game: string, profile: number, choice: 'mine' | 'cloud' | null) => (native ? core<string>('cloudsave_sync', { game, profile, choice }) : Promise.resolve(mockSync(game, choice))),
  cloudsavePrevious: (game: string, profile: number) => core<void>('cloudsave_previous', { game, profile }),
  checkUpdateChannel: (channel: string) => core<Release | null>('check_update_channel', { channel }),
  updateNotesSince: (from: string) => core<string>('update_notes_since', { from }),
  guardNotice: () => core<{ kind: string; version: string; other: string } | null>('guard_notice'),
  updateRollbackInfo: () => core<Rollback | null>('update_rollback_info'),
  updateRollback: (r: Rollback) => core<void>('update_rollback', { version: r.version, source: r.source, file: r.file, url: r.url }),
  cloudStatus: (game: string) => (native ? core<string | null>('cloud_status', { game }) : Promise.resolve(null)),
  qrFor: (text: string) => (native ? core<string>('qr_for', { text }) : Promise.resolve(HKQR)),
  onApiStart: async (cb: (id: string) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<string>('api-start', e => cb(e.payload)) },
  phoneProfiles: (list: { name: string; color: string; pin: boolean; style?: string }[]) => core<void>('phone_profiles', { list }),
  phoneActive: (id: number | null, name: string) => core<void>('phone_set_active', { id, name }),
  phoneReply: (id: number, answer: { ok: boolean; id?: number | null; name?: string; color?: string; why?: string }) => core<void>('phone_reply', { id, answer }),
  phoneSeats: () => core<PhoneSeat[]>('phone_seats'),
  phoneKick: (id: number) => core<void>('phone_kick', { id }),
  onPhone: async <T>(event: 'phone-join' | 'phone-seats' | 'phone-key' | 'phone-text' | 'phone-pad' | 'phone-field' | 'phone-voice' | 'phone-play', cb: (p: T) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<T>(event, e => cb(e.payload)) },
  power: (what: string) => core<void>('power', { what }),
  setHomeKey: (on: boolean) => core<void>('set_home_key', { on }),
  setEscHold: (on: boolean) => core<void>('set_esc_hold', { on }),
  onProgress: async (cb: (p: { task: string; done: number; total: number; label: string }) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<{ task: string; done: number; total: number; label: string }>('obs-progress', e => cb(e.payload)) },
  onUpdProgress: async (cb: (p: number) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<number>('obs-upd', e => cb(e.payload)) },
  onAppUpd: async (cb: (id: string, s: AppStep) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<[string, AppStep]>('obs-appupd', e => cb(e.payload[0], e.payload[1])) },
  // the install queue; the browser preview has its own made-up data (dl.svelte.ts)
  dlList: () => core<DlJob[]>('dl_list'),
  dlTools: () => core<DlTools>('dl_tools'),
  dlDrives: () => core<[DlDrive[], DlDrive[]]>('dl_drives'),
  dlOwned: () => core<DlOwned[]>('dl_owned'),
  dlInstall: (r: DlRequest) => core<void>('dl_install', { r }),
  dlPause: (id: string) => core<void>('dl_pause', { id }),
  dlResume: (id: string) => core<void>('dl_resume', { id }),
  dlCancel: (id: string) => core<void>('dl_cancel', { id }),
  dlTop: (id: string) => core<void>('dl_top', { id }),
  dlClear: () => core<void>('dl_clear'),
  dlConfig: (cfg: DlConfig) => core<void>('dl_config', { cfg }),
  dlPlaying: (on: boolean) => core<void>('dl_playing', { on }),
  dlSteamPage: () => core<void>('dl_steam_page'),
  dlUninstall: (store: string, app: string) => core<void>('dl_uninstall', { store, app }),
  onDl: async (cb: (jobs: DlJob[]) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<DlJob[]>('obs-dl', e => cb(e.payload)) },
  /** Rumble straight to the controller (PlayStation directly, Xbox through XInput); false when none answered. */
  upscaleCaps: () => (native ? core<UpscaleCaps>('upscale_caps') : Promise.resolve<UpscaleCaps>({ gpu: 'Preview GPU (RTX)', dlss: true, fsr: true, lossless: false, nvidia_app: false })),
  openNvidiaApp: () => core<void>('open_nvidia_app'),
  losslessRestore: () => core<void>('lossless_restore'),
  onLosslessHint: async (cb: (title: string) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<string>('lossless-hint', e => cb(e.payload)) },
  onFullscreenHint: async (cb: (title: string) => void) => { if (!native) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<string>('fullscreen-hint', e => cb(e.payload)) },
  padRumble: (strong: number, weak: number, ms: number) => (native ? core<boolean>('pad_rumble', { strong, weak, ms }) : Promise.resolve(false)),
  /** What the settings ask of the controller: vibration, light bar, player lights, mute button, trigger click, touchpad mouse. */
  /** The running game's trigger effect ("off", "soft", "weapon", "bow"), rumble strength in percent and keyboard-and-mouse switch. */
  padGameFx: (trig: string, rumble: number, kbm: boolean) => (native ? core<void>('pad_game_fx', { trig, rumble, kbm }) : Promise.resolve()),
  /** Gyro aiming: mode "off", "mouse" or "stick"; hold is a remap button name or "". */
  padGyro: (mode: string, hold: string, sens: number, invertX: boolean, invertY: boolean) => (native ? core<void>('pad_gyro', { mode, hold, sens, invertX, invertY }) : Promise.resolve()),
  /** Asks where to save a layout file; null when cancelled. */
  layoutExport: (layout: string, game: string, controller: string, name: string) => (native ? core<string | null>('layout_export', { layout, game, controller, name }) : Promise.resolve<string | null>(null)),
  /** Asks for a layout file, checked; null when cancelled, rejects with the reason when the file is bad. */
  layoutImport: () => (native ? core<{ layout: string; game: string; controller: string } | null>('layout_import') : Promise.resolve<{ layout: string; game: string; controller: string } | null>(null)),
  /** The TV's text field, for the phone that holds the remote (never for secrets). */
  phoneField: (open: boolean, title: string, value: string) => (native ? core<void>('phone_field', { open, title, value }) : Promise.resolve()),
  phoneGames: (list: { id: string; title: string }[]) => (native ? core<void>('phone_games', { list }) : Promise.resolve()),
  voiceMatch: (text: string, titles: string[]) => core<Heard>('voice_match', { text, titles }),
  padConfig: (c: PadConfig) => (native ? core<void>('pad_config', { ...c }) : Promise.resolve()),
  padBatteries: () => (native ? core<PadBattery[]>('pad_batteries') : Promise.resolve<PadBattery[]>([{ id: 'xi:0', name: 'Xbox controller 1', pct: 15, charging: false, wired: false }, { id: 'hid', name: 'DualSense', pct: 82, charging: true, wired: false }])),
  /** Starts, changes or stops the virtual remapped controller for games (Windows: ViGEmBus, Linux: uinput). */
  remapApply: (layout: string | null, hide: boolean, bridge = false) => (native ? core<RemapStatus>('remap_apply', { layout, hide, bridge }) : Promise.resolve<RemapStatus>({ vigem: true, hidhide: false, active: false, hidden: false, source: '', why: '' })),
  remapStatus: () => (native ? core<RemapStatus>('remap_status') : Promise.resolve<RemapStatus>({ vigem: true, hidhide: false, active: false, hidden: false, source: '', why: '' })),
  onPadEvent: async <T>(event: 'pad-battery' | 'pad-battery-warn' | 'pad-mute' | 'obs-bar' | 'obs-bar-gone', cb: (p: T) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<T>(event, e => cb(e.payload)) },
  onPadState: async (cb: (m: PadNative) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<PadNative>('pad-state', e => cb(e.payload)) },
  padGameState: (running: boolean) => (native ? core<void>('pad_game_state', { running }) : Promise.resolve()),
  padBtStatus: () => (native ? core<PadBt>('pad_bt_status') : Promise.resolve({ bt: false, enhanced: false, full: false, known: false } as PadBt)),
  padSteamStep: (game: string, choice: string) => (native ? core<string>('pad_steam_step', { game, choice }) : Promise.resolve('go')),
  padSteamClose: () => (native ? core<boolean>('pad_steam_close') : Promise.resolve(true)),
  padBtReset: () => (native ? core<string>('pad_bt_reset') : Promise.reject('Only in the app')),
  // whether Obsydyn's window is the one in front (padin.rs)
  inFront: () => (native ? core<boolean>('in_front') : Promise.resolve(true)),
  // the bar over a running game (gamebar.rs)
  gameBarWatch: (keep: boolean, bar: boolean) => (native ? core<void>('game_bar_watch', { keep, bar }) : Promise.resolve()),
  gameBarFocus: () => (native ? core<void>('game_bar_focus') : Promise.resolve()),
  gameBarOpen: () => (native ? core<'open' | 'exclusive' | 'no'>('game_bar_open') : Promise.resolve('open' as const)),
  gameBarClose: (toGame: boolean) => (native ? core<void>('game_bar_close', { toGame }) : Promise.resolve()),
  padBlockers: () => (native ? core<PadBlockers>('pad_blockers') : Promise.resolve({ steam: false, ds4windows: false, hidhide: false, other: [] } as PadBlockers)),
  onPadMotion: async (cb: (m: PadMotion) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<PadMotion>('pad-motion', e => cb(e.payload)) },
  onPadTouch: async (cb: (t: PadTouch) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<PadTouch>('pad-touch', e => cb(e.payload)) },
  onButtonsChecked: async (cb: () => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen('buttons-checked', cb) },
  onHome: async (cb: () => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen('obs-home', cb) },
  startFlags: () => core<{ boot: boolean }>('start_flags'),
  bringToFront: () => core<void>('bring_to_front'),
  focusGame: (game: string) => core<boolean>('focus_game', { game }),
  modsState: (game: string) => core<ModsView>('mods_state', { game }),
  modsAdd: (game: string, source: string) => core<ModsView>('mods_add', { game, source }),
  modsSet: (game: string, id: string, on: boolean) => core<ModsView>('mods_set', { game, id, on }),
  modsRemove: (game: string, id: string) => core<ModsView>('mods_remove', { game, id }),
  modsProfile: (game: string, name: string, what: 'save' | 'apply' | 'delete') => core<ModsView>('mods_profile', { game, name, what }),
  modsSearch: (query: string) => core<ModFound[]>('mods_search', { query }),
  perfHistory: (game: string) => core<PerfHistory>('perf_history', { game }),
  perfHistoryClear: (game: string) => core<void>('perf_history_clear', { game }),
  lanState: () => core<LanState>('lan_state'),
  lanSet: (on: boolean, titles: string[]) => core<LanState>('lan_set', { on, titles }),
  lanScan: (titles: string[]) => core<LanPeer[]>('lan_scan', { titles }),
  lanHost: (game: string, note: string, port: number) => core<LanState>('lan_host', { game, note, port }),
  lanInvite: (addr: string, port: number, game: string, note: string, hostPort: number) => core<void>('lan_invite', { addr, port, game, note, hostPort }),
  lanInviteClear: () => core<LanState>('lan_invite_clear'),
  lanServers: (game: string) => core<LanServer[]>('lan_servers', { game }),
  lanServerStart: (game: string, path: string) => core<void>('lan_server_start', { game, path }),
  handheldLevels: (model: string) => core<HandLevel[]>('handheld_levels', { model }),
  handheldInfo: () => core<{ model: string | null; battery: { pct: number; charging: boolean } | null }>('handheld_info'),
  sysBattery: () => core<{ pct: number; charging: boolean } | null>('sys_battery'),
  wolSend: (mac: string) => core<void>('wol_send', { mac }),
  saveSupportLog: (notes: string) => core<string>('save_support_log', { notes }),
  onStartEvent: async (cb: (what: string) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<string>('start-event', e => cb(e.payload)) },
  setAutostart: (on: boolean) => core<void>('set_autostart', { on }),
  recorderInfo: () => core<RecorderInfo>('recorder_info'),
  recorderSet: (on: boolean) => core<void>('recorder_set', { on }),
  systemInfo: () => core<SysInfo>('system_info'),
  createOsUser: (name: string) => core<void>('create_os_user', { name }),
  /** mode: console, desktop, steam or off. Asks for administrator rights through the system. */
  fkeysStatus: () => ((window as any).__TAURI_INTERNALS__ ? core<FKeys>('fkeys_status') : Promise.resolve<FKeys>({ keyboards: ['Gaming Keyboard'], mode: 3, kept: false, media: true, tell: true })),
  fkeysSet: (on: boolean) => core<FKeys>('fkeys_set', { on }),
  setupPc: (user: string | null, mode: string, autologin: boolean, session: string | null) => core<void>('setup_pc', { user, mode, autologin, session }),
  sgdbArt: (key: string, title: string, steam: string | null) => core<{ tile: string | null; hero: string | null; logo: string | null }>('sgdb_art', { key, title, steam }),
  /** Check this PC: every game source and launcher app, and whether its games can start */
  analyze: () => core<Check[]>('analyze'),
  /** Steam app id of a game with exactly this name (for artwork without a SteamGridDB key) */
  /** [game id, [cover, background, logo]] that launchers on this PC already know (RecompLauncher) */
  localArt: () => core<[string, [string | null, string | null, string | null]][]>('local_art'),
  userRegion: () => core<string | null>('user_region'),
  usdRate: (currency: string) => core<number>('usd_rate', { currency }),
  steamFind: (title: string, developer = '') => core<string | null>('steam_find', { title, developer }),
  /** Which game is this? Looks at one game by itself (app data only; `online` lets it fetch the game list and Steam's name). */
  identGuess: (game: string, online: boolean) => core<IdentGuess>('ident_guess', { game, online }),
  identInfo: (game: string) => core<IdentRec | null>('ident_info', { game }),
  identApply: (game: string, title: string, steam: number | null, gog: number | null, sgdb: number | null) => core<void>('ident_apply', { game, title, steam, gog, sgdb }),
  identReset: (game: string) => core<string>('ident_reset', { game }),
  identSearch: (query: string, key: string, online: boolean) => core<IdentHit[]>('ident_search', { query, key, online }),
  sgdbArtId: (key: string, id: number) => core<{ tile: string | null; hero: string | null; logo: string | null }>('sgdb_art_id', { key, id }),
  /** free pictures for some words (Openverse, Wikimedia Commons) */
  webImages: (query: string) => core<WebPic[]>('web_images', { query }),
  /** a picture behind a link, as a data URL (public https addresses only) */
  artFetchAny: (url: string) => core<string>('art_fetch_any', { url }),
  /** what the last scan of the added folders found, and what it was not sure about */
  folderReport: () => core<FolderReport[]>('folder_report'),
  /** exe empty: "not a game"; otherwise that program is added as the game */
  folderDecide: (key: string, title: string, exe: string) => core<string>('folder_decide', { key, title, exe }),
  displayInfo: () => core<DisplayInfo>('display_info'),
  /** keep = false lasts until the next restart; keep = true saves it */
  setDisplayMode: (m: Mode, keep: boolean) => core<void>('set_display_mode', { ...m, keep }),
  audioInfo: () => core<AudioInfo>('audio_info'),
  setVolume: (v: number) => core<void>('set_volume', { v }),
  setAudioOutput: (id: string) => core<void>('set_audio_output', { id }),
  /** Wi-Fi inside Obsydyn. scan = look again (a few seconds). An error that is exactly "system" means: use the system's own page. */
  netInfo: (scan = false) => core<NetInfo>('net_info', { scan }),
  /** The password goes straight to the system. It is not kept. */
  netConnect: (ssid: string, password: string | null) => core<void>('net_connect', { ssid, password }),
  netForget: (ssid: string) => core<void>('net_forget', { ssid }),
  netDisconnect: () => core<void>('net_disconnect'),
  netWifiPower: (on: boolean) => core<void>('net_wifi_power', { on }),
  btInfo: (scanSecs = 0) => core<BtInfo>('bt_info', { scanSecs }),
  btPower: (on: boolean) => core<void>('bt_power', { on }),
  btPair: (id: string) => core<void>('bt_pair', { id }),
  btConnect: (id: string) => core<void>('bt_connect', { id }),
  btDisconnect: (id: string) => core<void>('bt_disconnect', { id }),
  btForget: (id: string) => core<void>('bt_forget', { id }),
  voiceInfo: () => core<VoiceInfo>('voice_info'),
  // speech typing (dictate.rs): the download itself goes through the tools ('whisper', 'whisper-small')
  dictateState: () => core<{ supported: boolean; ready: boolean; mic: boolean; size: number; size_better: number }>('dictate_state'),
  dictateListen: (lang: string) => core<string>('dictate_listen', { lang }),
  dictateStop: () => core<void>('dictate_stop'),
  dictateCancel: () => core<void>('dictate_cancel'),
  dictateLevel: () => core<{ level: number; writing: boolean }>('dictate_level'),
  /** Listens once for a game title (titles), for any words (free), or only for the given words (the "yes") */
  voiceListen: (titles: string[], words: string[] = [], free = false) => core<Heard>('voice_listen', { titles, words, free }),
  voiceCancel: () => core<void>('voice_cancel'),
  /** 0 to 1: how loud the microphone is right now */
  voiceLevel: () => core<number>('voice_level'),
  openOs: (what: 'accounts' | 'login' | 'netplwiz' | 'sound' | 'display' | 'hdr' | 'network' | 'bluetooth' | 'microphone') => core<void>('open_os', { what }),

  /** Demo games are simulated here. Real games go to the Rust core, which applies sharing and switch rules. */
  async launch(game: string, profile: number, approved: boolean, pin?: string): Promise<LaunchResult> {
    if (game.startsWith('demo:')) {
      const other = [...demoRuns].some(([k, r]) => k !== game && r.p !== profile)
      if (other) return { ok: false, status: 'switch_blocked', message: 'Close the running game before another profile starts one.' }
      demoRuns.set(game, { p: profile, t0: Date.now(), quitAsked: null })
      return { ok: true, status: 'started', message: 'Started' }
    }
    // browser preview: localStorage obsydyn.mock.saveowner = '1' lets the next start ask whose the saves are, once
    if (!native && localStorage.getItem('obsydyn.mock.saveowner') === '1') { localStorage.removeItem('obsydyn.mock.saveowner'); return { ok: false, status: 'save_owner', message: '' } }
    return core<LaunchResult>('launch', { game, profile, approved, pin: pin ?? null })
  },
}
/** F1 to F12 on Linux keyboards the kernel takes for an Apple one (fkeys.rs). */
export type FKeys = { keyboards: string[]; mode: number | null; kept: boolean; media: boolean; tell: boolean }
