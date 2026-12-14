export interface Release { version: string; prerelease: boolean; notes: string; page: string; download: string | null; size: number }
export interface NewsItem { title: string; body: string; url: string; author: string; feed: string; date: number }
export interface ConfigFile { path: string; name: string; place: string; size: number; backed_up: boolean }
export type ButtonInfo = { chosen: string; style: string; pad: string; action: string; sentence: string; detail: string; patch: { applied: boolean; listed: string | null; allowed: boolean; reason: string; warning: string }; mod_hint: { name: string; url: string } | null }
export type ButtonRow = { id: string; title: string; store: string; group: 'auto' | 'self' | 'steam' | 'none'; method: string; reason: string; hint: string; engine: string | null; steam_app: string | null; mod_hint: { name: string; url: string } | null; helper?: string | null }
export type HelperGlyph = { set: string; id: string; label: string }
export type HelperCard = { layout: string; layout_name: string; pad: string; pad_name: string; known: boolean; needed: boolean; remapped: boolean; says: string; rows: { game: HelperGlyph; pad: HelperGlyph | null }[] }
export interface Shot { path: string; thumb: string; title: string; ts: number }
export interface Suggestion { title: string; exe: string }
export interface StoreItem { id: string; title: string; sub: string; store: string; img: string; small?: string; hero: string; url: string; price: string; was: string; tag: string; cents?: number; off?: number; linux?: boolean; pad?: boolean; score?: number }
export interface AppUpdate { id: string; name: string; version: string; available: string }
export interface StoreSection { name: string; items: StoreItem[] }
export interface StoreDetails { about: string; genres: string[]; developers: string[]; released: string; metacritic: number | null; shots: string[]; trailer: string | null; controller: string; platforms: string[]; price: string; was: string; soon?: boolean; cents?: number; off?: number; modes?: string[]; thumbs?: string[]; movie_thumb?: string | null; achievements?: number; age?: string; dlc?: number; reqs?: string }
/** A store item with what the lists and filters add: user rating in percent, players now, release date (Unix seconds). */
export interface Rich extends StoreItem { rating?: number; pop?: number; release?: number }
export interface Offer { store: string; logo: string; cur: string; note: string; price: string; was: string; off: number; cents: number; url: string }
export interface Compare { game: string; steam_app: string; offers: Offer[]; lowest: string; lowest_cents: number; lowest_when: number; shots: string[] }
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
import type { Bootstrap, CoreGame, LaunchResult, Profile, RunInfo } from './types'
import { storeMock } from './storemock'

export const native = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

type Mock = {
  profiles: Profile[]
  next: number
  settings: Record<string, Record<string, string>>
  plays: { p: number; g: string; s: number; a?: number }[]
}

const BUTTON_ROWS = [
  { id: 'recomp:zelda64', title: 'Zelda 64: Recompiled', store: 'recomp', group: 'auto', method: "Writes the button style into the game's own settings file before it starts.", reason: '', hint: '', engine: null, steam_app: null, mod_hint: null, helper: 'n64' },
  { id: 'recomp:rl:mkw-recomp', title: 'MKW Recomp', store: 'recomp', group: 'auto', method: "Writes the button style into the game's own settings file before it starts.", reason: '', hint: '', engine: null, steam_app: null, mod_hint: null, helper: 'switch' },
  { id: 'app:retroarch', title: 'RetroArch', store: 'app', group: 'auto', method: "Writes the button style into the game's own settings file before it starts.", reason: '', hint: '', engine: null, steam_app: null, mod_hint: null },
  { id: 'steam:367520', title: 'Hollow Knight', store: 'steam', group: 'self', method: '', reason: 'It shows PlayStation and Nintendo buttons when it sees such a controller.', hint: '', engine: 'Unity', steam_app: '367520', mod_hint: null },
  { id: 'steam:1145360', title: 'Hades', store: 'steam', group: 'self', method: '', reason: 'It shows Xbox, PlayStation or Nintendo buttons by the controller in use.', hint: '', engine: null, steam_app: '1145360', mod_hint: null },
  { id: 'steam:1245620', title: 'Elden Ring', store: 'steam', group: 'steam', method: '', reason: "Not in Obsydyn's database yet. Steam Input gives games that support it your controller's buttons.", hint: '', engine: null, steam_app: '1245620', mod_hint: null },
  { id: 'steam:582010', title: 'Monster Hunter: World', store: 'steam', group: 'none', method: '', reason: "Only the game's own option changes this.", hint: 'Open Interface, then Gamepad Button Icon Selection, and pick Type 2 for PlayStation (Type 1 and 3 are Xbox).', engine: null, steam_app: '582010', mod_hint: null },
  { id: 'steam:1551360', title: 'Forza Horizon 5', store: 'steam', group: 'none', method: '', reason: 'The game only knows Xbox buttons.', hint: '', engine: null, steam_app: '1551360', mod_hint: { name: 'PlayStation prompts for Forza Horizon 5 (Nexus Mods)', url: 'https://www.nexusmods.com/forzahorizon5/mods/99' } },
  { id: 'steam:945360', title: 'Among Us', store: 'steam', group: 'none', method: '', reason: 'The game only knows Xbox buttons.', hint: '', engine: 'Unity', steam_app: '945360', mod_hint: null },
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

async function core<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (native) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<T>(cmd, args)
  }
  return mock<T>(cmd, args ?? {})
}

/** What the PC setup step needs to know about the operating system. */
export type SysInfo = { os: 'windows' | 'linux'; distro: string; me: string; users: string[]; autologin: string | null; session: string | null; sessions: [string, string][]; console_users: string[] }
export type Mode = { w: number; h: number; hz: number }
export type DisplayInfo = { current: Mode | null; modes: Mode[]; output: string }
export type AudioInfo = { volume: number | null; muted: boolean; outputs: [string, string, boolean][] }
/** Wi-Fi: signal is 0 to 100 */
export type WifiNet = { ssid: string; signal: number; secure: boolean; connected: boolean; known: boolean }
export type NetInfo = { wifi_present: boolean; wifi_on: boolean; ssid: string | null; signal: number | null; wired: { present: boolean; connected: boolean; name: string }; networks: WifiNet[] }
export type BtKind = 'controller' | 'headset' | 'speaker' | 'keyboard' | 'mouse' | 'phone' | 'computer' | 'other'
export type BtDevice = { id: string; name: string; kind: BtKind; paired: boolean; connected: boolean; rssi: number | null }
export type BtInfo = { present: boolean; on: boolean; devices: BtDevice[] }
/** supported: this system can do voice search. state: ready, no_mic, mic_denied, unsupported */
export type VoiceInfo = { supported: boolean; state: string; detail: string }
export type Heard = { text: string; confidence: 'high' | 'medium' | 'low' | 'rejected'; matches: { index: number; score: number }[] }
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
const SYS: SysInfo = winUA
  ? { os: 'windows', distro: 'Windows 11 Pro', me: 'Player', users: ['Player'], autologin: null, session: null, sessions: [], console_users: [] }
  : { os: 'linux', distro: 'Bazzite 41', me: 'player', users: ['player'], autologin: 'player', session: 'plasma', sessions: [['obsydyn', 'Obsydyn'], ['plasma', 'Plasma (Wayland)'], ['gamescope-session-steam', 'Steam Big Picture']], console_users: [] }

function mock<T>(cmd: string, a: Record<string, any>): T {
  const sk = (p: number | null | undefined) => String(p ?? 0)
  switch (cmd) {
    case 'bootstrap':
      return { profiles: M.profiles, games: [], settings: M.settings['0'] ?? {}, platform: 'linux' } as T
    case 'scan': return [] as T
    case 'add_profile': {
      const p: Profile = { id: M.next++, name: a.name, kind: a.guest ? { kind: 'guest', temporary: true } : { kind: 'full' }, pin: null }
      M.profiles.push(p); persist(); return p as T
    }
    case 'delete_profile':
      M.profiles = M.profiles.filter(p => p.id !== a.id); delete M.settings[sk(a.id)]
      M.plays = M.plays.filter(x => x.p !== a.id); persist(); return undefined as T
    case 'keep_guest': {
      const p = M.profiles.find(p => p.id === a.id); if (p) p.kind = { kind: 'guest', temporary: false }
      persist(); return undefined as T
    }
    case 'purge_guests': {
      const doomed = M.profiles.filter(p => p.kind.kind === 'guest' && (p.kind as any).temporary)
      doomed.forEach(p => { M.plays = M.plays.filter(x => x.p !== p.id) })
      M.profiles = M.profiles.filter(p => !doomed.includes(p)); persist(); return doomed.length as T
    }
    case 'settings_get': return { ...(M.settings[sk(a.profile)] ?? {}) } as T
    case 'settings_set':
      (M.settings[sk(a.profile)] ??= {})[a.key] = a.value; persist(); return undefined as T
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
    case 'poll_runs': return pollDemo() as T
    case 'quit_game': { const r = demoRuns.get(a.game); if (r) r.quitAsked = Date.now(); return undefined as T }
    case 'force_quit': demoRuns.set(a.game, { ...(demoRuns.get(a.game) ?? { p: 0, t0: Date.now(), quitAsked: null }), quitAsked: 1 }); return undefined as T
    case 'store_search': return storeMock(cmd, a) as T
    case 'store_feed': case 'store_details': case 'store_deals': case 'store_free_more': case 'store_compare': case 'store_reviews': case 'store_genre': case 'store_wish_check': case 'store_ig': case 'store_gamepass': case 'free_games': return storeMock(cmd, a) as T
    case 'sgdb_choices': return Promise.reject('no key') as T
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
    case 'steam_trailer': return null as T
    case 'yt_dlp_status': return null as T
    case 'yt_dlp_install': return 'tools/yt-dlp' as T
    case 'youtube_trailer': return null as T
    case 'web_art': return null as T
    case 'game_configs': return [] as T
    case 'launch_info': return '' as T
    case 'button_info': return { chosen: 'auto', style: 'playstation', pad: 'playstation', action: /hollow/i.test(a.id) ? 'auto' : 'none', sentence: /hollow/i.test(a.id) ? 'This game picks its buttons itself.' : 'This game only knows Xbox buttons.', detail: '', patch: { applied: false, listed: null, allowed: false, reason: 'Obsydyn does not know that this game is free of anti-cheat.', warning: 'This changes the game\'s files. Online play could get you banned; store updates may undo it.' }, mod_hint: null } as T
    case 'buttons_overview': return BUTTON_ROWS as T
    case 'button_helper': return { layout: 'switch', layout_name: 'Nintendo Switch', pad: 'playstation', pad_name: 'PlayStation', known: true, needed: true, remapped: false, says: '', rows: [['a', 'A', 'ns', 'circle', 'Circle'], ['b', 'B', 'ns', 'cross', 'Cross'], ['x', 'X', 'ns', 'triangle', 'Triangle'], ['y', 'Y', 'ns', 'square', 'Square'], ['l', 'L', 'ns', 'l1', 'L1'], ['r', 'R', 'ns', 'r1', 'R1'], ['zl', 'ZL', 'ns', 'l2', 'L2'], ['zr', 'ZR', 'ns', 'r2', 'R2'], ['minus', '-', 'ns', 'create', 'Create'], ['plus', '+', 'ns', 'options', 'Options']].map(([id, l, ps, pid, pl]) => ({ game: { set: 'ns', id, label: l }, pad: { set: 'ps', id: pid, label: pl } })) } as T
    case 'button_helper_pop': return false as T
    case 'prompt_overlay_config': case 'prompt_overlay_test': return null as T
    case 'prompt_overlay_status': return { state: 'off', message: '', found: 0, ms: 0 } as T
    case 'buttons_restore_all': return { restored: 2, failed: [] } as T
    case 'button_patch_apply': case 'button_patch_restore': return undefined as T
    case 'telemetry_ready': return false as T
    case 'steam_news': return [] as T
    case 'disk_space': return [0, 0] as T
    case 'app_version': return '0.0.0-preview' as T
    case 'check_update': return null as T
    case 'update_legacy': return null as T
    case 'pick_path': return null as T
    case 'app_updates': return [{ id: 'Modrinth.ModrinthApp', name: 'Modrinth App', version: '0.24.1', available: '0.25.0' }, { id: 'Valve.Steam', name: 'Steam', version: '2.10.91', available: '2.10.92' }, { id: '7zip.7zip', name: '7-Zip', version: '26.03', available: '26.06' }] as T
    case 'app_update': return undefined as T
    case 'telemetry_tick': return false as T
    case 'list_screenshots': return [] as T
    case 'add_game': throw new Error('Adding games needs the Obsydyn app')
    case 'remove_game': return undefined as T
    case 'open_url': window.open(String(a.url), '_blank', 'noopener'); return undefined as T
    // the phone controller needs the app's own server: the preview shows the screen with a sample code
    case 'phone_start': return { url: 'http://192.168.1.20:47800/?k=preview', qr: SAMPLE_QR, pad: false } as T
    case 'phone_profiles': case 'phone_set_active': case 'phone_reply': case 'phone_kick': return undefined as T
    case 'phone_seats': return [] as T
    case 'system_info': return structuredClone(SYS) as T
    case 'create_os_user': if (!SYS.users.includes(a.name)) SYS.users.push(a.name); return undefined as T
    case 'setup_pc':
      if (a.mode === 'off') { SYS.console_users = []; if (SYS.autologin && SYS.console_users.includes(SYS.autologin)) SYS.autologin = null; return undefined as T }
      SYS.console_users = [a.user]; if (a.autologin) { SYS.autologin = a.user; SYS.session = a.mode === 'console' ? 'obsydyn' : a.mode === 'steam' ? 'gamescope-session-steam' : (a.session ?? 'plasma') }
      return undefined as T
    case 'open_os': return undefined as T
    case 'steam_find': return null as T
    case 'local_art': return [] as T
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
    case 'voice_level': return Math.max(0, 0.32 + 0.3 * Math.sin(Date.now() / 90) * Math.random() + 0.18 * Math.random()) as T
    case 'set_fullscreen': case 'set_autostart': case 'set_home_key': case 'set_esc_hold': case 'power': return undefined as T
  }
  throw new Error('unknown mock command ' + cmd)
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
export type PadMotion = { accel: [number, number, number]; gyro: [number, number, number] }
export type PadBattery = { id: string; name: string; pct: number | null; charging: boolean; wired: boolean }
export type PadBatteryWarn = { id: string; name: string; pct: number; level: number }
export type RemapStatus = { vigem: boolean; hidhide: boolean; active: boolean; hidden: boolean; source: string; why: string }
export type PadConfig = { rumble: boolean; light: [number, number, number] | null; leds: number; mute: boolean; click: boolean; mouse: boolean }
export type PadTouch = { kind: 'ds5' | 'ds4'; points: ([number, number] | null)[] }
export type AppStep = { phase: 'start' | 'download' | 'install' | 'check' | 'admin'; got: number; total: number }
/** One download in the install queue. state: queued, active, paused, done, failed, canceled. store: steam, epic, gog, amazon. */
export type DlJob = { id: string; game: string; title: string; store: string; app: string; dir: string; state: 'queued' | 'active' | 'paused' | 'done' | 'failed' | 'canceled'; got: number; total: number; pct: number; speed: number; eta: number | null; note: string; added: number; auto_paused: boolean; external: boolean; dlcs: boolean }
export type DlTool = { bin: string | null; signed_in: boolean; ready: boolean; via: string }
export type DlTools = { heroic: string | null; epic: DlTool; gog: DlTool; amazon: DlTool; steam_running: boolean; steam: boolean }
export type DlDrive = { name: string; path: string; games_dir: string; free: number; total: number }
export type DlOwned = { store: string; id: string; title: string; installed: boolean }
export type DlRequest = { store: string; app: string; title: string; game?: string; dir?: string; need?: number; dlcs?: boolean }
export type DlConfig = { pause_playing: boolean; pause_metered: boolean; parallel: number; gentle: boolean }
export type PhoneInfo = { url: string; qr: string; pad: boolean }
export type PhoneSeat = { id: number; name: string; color: string; device: string }
// a QR-like pattern for the preview only (the app draws the real code)
const SAMPLE_QR = (() => { let r = 7, c = ''; for (let y = 0; y < 29; y++) for (let x = 0; x < 29; x++) { r = (r * 1103515245 + 12345) & 0x7fffffff; const f = (x < 7 && y < 7) || (x > 21 && y < 7) || (x < 7 && y > 21); const on = f ? (x % 6 === 0 || y % 6 === 0 || (x > 21 ? x - 22 : x) % 6 === 0 || (y > 21 ? y - 22 : y) % 6 === 0 || ((x % 22) > 1 && (x % 22) < 5 && (y % 22) > 1 && (y % 22) < 5)) : r % 3 === 0; if (on) c += `<rect x="${x + 2}" y="${y + 2}" width="1" height="1"/>` } return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33"><rect width="33" height="33" fill="#fff"/><g fill="#0a0c14">${c}</g></svg>` })()
export type TrophyPop = { name: string; desc: string; icon: string; tier: string; game: string }

// in the browser preview: made-up achievements for a few games, so the trophy room has something to show
function demoTrophies(ids: string[]): GameTrophies[] {
  const words = ['First Steps', 'Getting Warm', 'No Looking Back', 'Sharpshooter', 'Collector', 'Night Owl', 'Untouchable', 'Speed Demon', 'Explorer', 'Perfectionist', 'Team Player', 'Lucky Break', 'Old Hand', 'Marathon', 'Secret Keeper', 'Champion']
  return ids.slice(0, 7).map((g, gi) => {
    const n = 10 + ((gi * 7) % 9), got = gi === 1 ? n : Math.round(n * [0.6, 1, 0.3, 0.8, 0.1, 0.45, 0][gi])
    return { game: g, appid: g.replace('steam:', ''), list: Array.from({ length: n }, (_, i) => ({ id: 'A' + i, name: words[(i + gi * 3) % words.length], desc: 'Do the thing that earns ' + words[(i + gi * 3) % words.length].toLowerCase() + '.', hidden: i === n - 1, icon: '', icon_gray: '', earned: i < got ? Math.round(Date.now() / 1000 - (gi * 9 + i) * 86400 * 1.7) : null })) }
  })
}

// ---- public API ----
/** A filter list for the ad blocker: when it was last downloaded (seconds since 1970), or never. */
export type AdList = { id: string; name: string; about: string; updated: number | null; bytes: number }
export const api = {
  bootstrap: () => core<Bootstrap>('bootstrap'),
  scan: () => core<CoreGame[]>('scan'),
  addProfile: (name: string, guest: boolean) => core<Profile>('add_profile', { name, guest }),
  deleteProfile: (id: number) => core<void>('delete_profile', { id }),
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
  gogSignin: () => (native ? core<void>('gog_signin') : Promise.reject('Only in the Obsydyn app')),
  gogAccount: () => (native ? core<string | null>('gog_account') : Promise.resolve<string | null>(null)),
  gogSignout: () => (native ? core<void>('gog_signout') : Promise.resolve()),
  gogGalaxy: () => (native ? core<boolean>('gog_galaxy') : Promise.resolve(false)),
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
  recordThat: () => (native ? core<void>('record_that') : Promise.reject('Only in the Obsydyn app on Windows')),
  trophyRarity: (appid: string) => (native ? core<Record<string, number>>('trophy_rarity', { appid }) : Promise.resolve({} as Record<string, number>)),
  async playSessions(profile: number) {
    const real = native ? await core<[string, number, number][]>('play_sessions', { profile }) : []
    return [...real, ...M.plays.filter(x => x.p === profile).map(x => [x.g, x.s, x.a ?? 0] as [string, number, number])]
  },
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
  screenshotImage: (path: string) => core<string>('screenshot_image', { path }),
  deleteScreenshot: (path: string) => core<void>('delete_screenshot', { path }),
  openScreenshots: () => core<void>('open_screenshots'),
  gameConfigs: (id: string) => core<ConfigFile[]>('game_configs', { id }),
  readConfig: (path: string) => core<string>('read_config', { path }),
  writeConfig: (path: string, text: string) => core<void>('write_config', { path, text }),
  restoreConfig: (path: string) => core<void>('restore_config', { path }),
  openGameFolder: (id: string) => core<void>('open_game_folder', { id }),
  appVersion: () => core<string>('app_version'),
  toDesktop: () => core<void>('to_desktop'),
  checkUpdate: (beta: boolean) => core<Release | null>('check_update', { beta }),
  installUpdate: (url: string) => core<void>('install_update', { url }),
  updateDownload: (url: string) => core<[string, number]>('update_download', { url }),
  updateApply: (file: string) => core<void>('update_apply', { file }),
  appUpdates: () => core<AppUpdate[]>('app_updates'),
  appReinstall: (id: string) => core<void>('app_reinstall', { id }),
  appUpdate: (id: string) => core<void>('app_update', { id }),
  webOpen: (url: string, title: string, mode: string, accent = '#ffffff', profile = 0, esc = 'Hold Esc to close', block = '') => (native ? core<void>('web_open', { url, title, mode, accent, profile, esc, block }) : Promise.resolve(void window.open(url, '_blank'))),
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
  launchInfo: (id: string) => core<string>('launch_info', { id }),
  buttonsOverview: (refresh: boolean) => core<ButtonRow[]>('buttons_overview', { refresh }),
  promptOverlayConfig: (cfg: { active: boolean; target: string; mode: string; family: string }) => core<void>('prompt_overlay_config', { cfg }),
  promptOverlayStatus: () => core<{ state: string; message: string; found: number; ms: number }>('prompt_overlay_status'),
  promptOverlayTest: (target: string, title: string, hint: string) => core<void>('prompt_overlay_test', { target, title, hint }),
  buttonsRestoreAll: () => core<{ restored: number; failed: string[] }>('buttons_restore_all'),
  buttonHelper: (id: string, remap: string | null) => core<HelperCard | null>('button_helper', { id, remap }),
  buttonHelperPop: (id: string, remap: string | null, force: boolean, heading: string) => core<boolean>('button_helper_pop', { id, remap, force, heading }),
  buttonInfo: (id: string) => core<ButtonInfo>('button_info', { id }),
  buttonPatchApply: (id: string, source: string | null, target: string | null, confirmed: boolean) => core<void>('button_patch_apply', { id, source, target, confirmed }),
  buttonPatchRestore: (id: string) => core<void>('button_patch_restore', { id }),
  steamTrailer: (appid: string) => core<string | null>('steam_trailer', { appid }),
  ytDlpStatus: () => core<string | null>('yt_dlp_status'),
  ytDlpInstall: () => core<string>('yt_dlp_install'),
  webArt: (title: string) => core<string | null>('web_art', { title }),
  youtubeTrailer: (title: string) => core<string | null>('youtube_trailer', { title }),
  steamPlay: () => core<[string, number, number][]>('steam_play'),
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
  wikiFind: (title: string) => core<WikiSite | null>('wiki_find', { title }),
  wikiPage: (base: string, title: string | null, game: string) => core<WikiPage>('wiki_page', { base, title, game }),
  wikiSearch: (base: string, q: string) => core<string[]>('wiki_search', { base, q }),
  openUrl: (url: string) => core<void>('open_url', { url }),
  phoneStart: () => core<PhoneInfo>('phone_start'),
  phoneProfiles: (list: { name: string; color: string; pin: boolean }[]) => core<void>('phone_profiles', { list }),
  phoneActive: (id: number | null, name: string) => core<void>('phone_set_active', { id, name }),
  phoneReply: (id: number, answer: { ok: boolean; id?: number | null; name?: string; color?: string; why?: string }) => core<void>('phone_reply', { id, answer }),
  phoneSeats: () => core<PhoneSeat[]>('phone_seats'),
  phoneKick: (id: number) => core<void>('phone_kick', { id }),
  onPhone: async <T>(event: 'phone-join' | 'phone-seats' | 'phone-key' | 'phone-text' | 'phone-pad', cb: (p: T) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<T>(event, e => cb(e.payload)) },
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
  padRumble: (strong: number, weak: number, ms: number) => (native ? core<boolean>('pad_rumble', { strong, weak, ms }) : Promise.resolve(false)),
  /** What the settings ask of the controller: vibration, light bar, player lights, mute button, trigger click, touchpad mouse. */
  padConfig: (c: PadConfig) => (native ? core<void>('pad_config', { ...c }) : Promise.resolve()),
  padBatteries: () => (native ? core<PadBattery[]>('pad_batteries') : Promise.resolve<PadBattery[]>([{ id: 'xi:0', name: 'Xbox controller 1', pct: 15, charging: false, wired: false }, { id: 'hid', name: 'DualSense', pct: 82, charging: true, wired: false }])),
  /** Starts, changes or stops the virtual remapped controller for games (Windows, ViGEmBus). */
  remapApply: (layout: string | null, hide: boolean) => (native ? core<RemapStatus>('remap_apply', { layout, hide }) : Promise.resolve<RemapStatus>({ vigem: true, hidhide: false, active: false, hidden: false, source: '', why: '' })),
  remapStatus: () => (native ? core<RemapStatus>('remap_status') : Promise.resolve<RemapStatus>({ vigem: true, hidhide: false, active: false, hidden: false, source: '', why: '' })),
  onPadEvent: async <T>(event: 'pad-battery' | 'pad-battery-warn' | 'pad-mute', cb: (p: T) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<T>(event, e => cb(e.payload)) },
  onPadMotion: async (cb: (m: PadMotion) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<PadMotion>('pad-motion', e => cb(e.payload)) },
  onPadTouch: async (cb: (t: PadTouch) => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen<PadTouch>('pad-touch', e => cb(e.payload)) },
  onHome: async (cb: () => void) => { if (!(window as any).__TAURI_INTERNALS__) return () => {}; const { listen } = await import('@tauri-apps/api/event'); return listen('obs-home', cb) },
  setAutostart: (on: boolean) => core<void>('set_autostart', { on }),
  systemInfo: () => core<SysInfo>('system_info'),
  createOsUser: (name: string) => core<void>('create_os_user', { name }),
  /** mode: console, desktop, steam or off. Asks for administrator rights through the system. */
  setupPc: (user: string | null, mode: string, autologin: boolean, session: string | null) => core<void>('setup_pc', { user, mode, autologin, session }),
  sgdbArt: (key: string, title: string, steam: string | null) => core<{ tile: string | null; hero: string | null; logo: string | null }>('sgdb_art', { key, title, steam }),
  /** Check this PC: every game source and launcher app, and whether its games can start */
  analyze: () => core<Check[]>('analyze'),
  /** Steam app id of a game with exactly this name (for artwork without a SteamGridDB key) */
  /** [game id, [cover, background, logo]] that launchers on this PC already know (RecompLauncher) */
  localArt: () => core<[string, [string | null, string | null, string | null]][]>('local_art'),
  steamFind: (title: string) => core<string | null>('steam_find', { title }),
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
  /** Listens once for a game title (titles), for any words (free), or only for the given words (the "yes") */
  voiceListen: (titles: string[], words: string[] = [], free = false) => core<Heard>('voice_listen', { titles, words, free }),
  voiceCancel: () => core<void>('voice_cancel'),
  /** 0 to 1: how loud the microphone is right now */
  voiceLevel: () => core<number>('voice_level'),
  openOs: (what: 'accounts' | 'login' | 'netplwiz' | 'sound' | 'display' | 'hdr' | 'network' | 'bluetooth' | 'microphone') => core<void>('open_os', { what }),

  /** Demo games are simulated here. Real games go to the Rust core, which applies sharing and switch rules. */
  async launch(game: string, profile: number, approved: boolean): Promise<LaunchResult> {
    if (game.startsWith('demo:')) {
      const other = [...demoRuns].some(([k, r]) => k !== game && r.p !== profile)
      if (other) return { ok: false, status: 'switch_blocked', message: 'Close the running game before another profile starts one.' }
      demoRuns.set(game, { p: profile, t0: Date.now(), quitAsked: null })
      return { ok: true, status: 'started', message: 'Started' }
    }
    return core<LaunchResult>('launch', { game, profile, approved })
  },
}
