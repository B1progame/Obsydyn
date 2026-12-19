// The install queue: games being installed through Steam, Epic, GOG and Amazon, and the updates
// for Obsydyn's other apps, in one list. The work happens in Rust (dl.rs); this keeps the list,
// tells the person when something is done, and has made-up data for the browser preview.
import { api, type DlJob, type DlTools, type DlDrive, type DlOwned, type DlConfig } from './api'
import { app, gs, gbool, setG, toast, rescan } from './state.svelte'
import { appUpd, updBar, updStep } from './appupdates.svelte'
import { tr, tf } from './lang.svelte'

export const dl = $state({
  jobs: [] as DlJob[],
  tools: null as DlTools | null,
  drives: [] as DlDrive[],
  steamLibs: [] as DlDrive[],
  owned: [] as DlOwned[],
  ready: false,
})

/** One row of the Downloads page: a game in the queue, or an app being updated. */
export type Row = { id: string; title: string; store: string; kind: 'game' | 'app'; state: DlJob['state']; pct: number | null; got: number; total: number; speed: number; eta: number | null; note: string; dir: string; external: boolean; job?: DlJob }

export const STORE_NAME: Record<string, string> = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', amazon: 'Amazon Games', app: 'App update' }

const MB = 1_000_000
export const size = (b: number) => (b >= 1e9 ? (b / 1e9).toFixed(b >= 1e10 ? 0 : 1) + ' GB' : b >= 1e6 ? Math.round(b / MB) + ' MB' : b > 0 ? Math.max(1, Math.round(b / 1e3)) + ' KB' : '0 MB')
export const speedText = (b: number) => (b >= 1e6 ? (b / 1e6).toFixed(b >= 1e7 ? 0 : 1) + ' MB/s' : b >= 1e3 ? Math.round(b / 1e3) + ' KB/s' : '')
export function etaText(s: number | null) {
  if (s === null || s === undefined || !Number.isFinite(s) || s < 0) return ''
  if (s < 60) return s < 5 ? 'a few seconds' : s + ' s'
  const m = Math.round(s / 60)
  if (m < 60) return m + ' min'
  const h = Math.floor(m / 60)
  return h + ' h ' + String(m % 60).padStart(2, '0') + ' min'
}

/** The line under a game's name: size, speed and time left while it runs, or why it waits. */
export function detail(r: Row): string {
  if (r.state === 'done') return tr('Installed')
  if (r.state === 'canceled') return tr('Cancelled')
  if (r.state === 'failed') return tr(r.note || 'Did not finish')
  if (r.state === 'paused') return tr(r.note || (r.total ? tf('Paused at {0}%', Math.round((r.pct ?? 0) * 100)) : 'Paused'))
  if (r.state === 'queued') return tr(r.note || 'Waiting')
  const parts: string[] = []
  if (r.total > 0) parts.push(tf('{0} of {1}', size(r.got), size(r.total)))
  else if (r.pct !== null) parts.push(Math.round(r.pct * 100) + '%')
  if (r.speed > 0) parts.push(speedText(r.speed))
  const left = r.eta ? etaText(r.eta) : ''
  if (left) parts.push(tf('{0} left', left))
  return parts.join('  ·  ') || tr('Starting…')
}

const fromJob = (j: DlJob): Row => ({ id: j.id, title: j.title, store: j.store, kind: 'game', state: j.state, pct: j.total > 0 ? Math.min(1, j.got / j.total) : j.pct > 0 ? j.pct : j.state === 'active' ? null : 0, got: j.got, total: j.total, speed: j.speed, eta: j.eta, note: j.note, dir: j.dir, external: j.external, job: j })

/** Games first, then the apps that are updating, so everything that downloads is in one place. */
export function rows(): Row[] {
  const out: Row[] = dl.jobs.map(fromJob)
  for (const id of appUpd.busy) {
    const s = appUpd.step[id]
    out.push({ id: 'app:' + id, title: appUpd.list?.find(i => i.id === id)?.name ?? id, store: 'app', kind: 'app', state: 'active', pct: updBar(id), got: s?.phase === 'download' ? s.got : 0, total: s?.phase === 'download' ? s.total : 0, speed: 0, eta: null, note: updStep(id), dir: '', external: false })
  }
  for (const id of appUpd.queued) out.push({ id: 'app:' + id, title: appUpd.list?.find(i => i.id === id)?.name ?? id, store: 'app', kind: 'app', state: 'queued', pct: 0, got: 0, total: 0, speed: 0, eta: null, note: 'Waiting', dir: '', external: false })
  const order = { active: 0, paused: 1, queued: 2, failed: 3, done: 4, canceled: 5 } as const
  return out.sort((a, b) => order[a.state] - order[b.state])
}

/** Downloads that are not over, for badges. */
export const openCount = () => dl.jobs.filter(j => j.state === 'active' || j.state === 'queued' || j.state === 'paused').length + appUpd.busy.length + appUpd.queued.length
export const jobFor = (store: string, app: string) => dl.jobs.find(j => j.id === store + ':' + app && (j.state === 'active' || j.state === 'queued' || j.state === 'paused'))
/** The most recent entry for this game, finished or not. */
export const lastFor = (store: string, app: string) => dl.jobs.find(j => j.id === store + ':' + app)
export const totalSpeed = () => dl.jobs.filter(j => j.state === 'active').reduce((a, j) => a + j.speed, 0)

// ---- settings ----
export const cfg = (): DlConfig => ({ pause_playing: gbool('dl_pause_play', true), pause_metered: gbool('dl_pause_metered', false), parallel: Math.max(1, Math.min(3, parseInt(gs('dl_parallel', '1')) || 1)), gentle: gbool('dl_gentle', false), keep_awake: gbool('dl_keep_awake', true) })
export const pushCfg = () => { if (app.native) api.dlConfig(cfg()).catch(() => {}) }

// ---- updates from Rust, and the news when something finishes ----
let last: Record<string, DlJob['state']> = {}
function take(jobs: DlJob[]) {
  for (const j of jobs) {
    const was = last[j.id]
    if (was && was !== j.state) {
      if (j.state === 'done') { toast(`${j.title} is installed`, 6000); rescan().catch(() => {}) }
      else if (j.state === 'failed') toast(`${j.title} did not install: ${j.note || 'it stopped'}`, 8000)
    }
    last[j.id] = j.state
  }
  dl.jobs = jobs
}

let started = false
export async function initDownloads() {
  if (started) return
  started = true
  if (!app.native) { demo(); return }
  await api.onDl(take)
  pushCfg()
  try { const j = await api.dlList(); last = Object.fromEntries(j.map(x => [x.id, x.state])); dl.jobs = j } catch { /* the app is starting */ }
  dl.ready = true
  loadTools().catch(() => {})
  // a running game holds downloads while the setting says so
  let was = false
  setInterval(() => { const on = app.running.length > 0; if (on !== was) { was = on; api.dlPlaying(on).catch(() => {}) } }, 2000)
}

export async function loadTools() {
  if (!app.native) return
  const [t, d, o] = await Promise.all([api.dlTools(), api.dlDrives(), api.dlOwned()])
  dl.tools = t; dl.drives = d[0]; dl.steamLibs = d[1]; dl.owned = o
}

/** Where games are put: the drive the person chose last, or the first one. */
export const chosenDir = () => { const d = gs('dl_dir', ''); return d && dl.drives.some(x => x.games_dir === d) ? d : dl.drives[0]?.games_dir ?? '' }
export const setDir = (d: string) => setG('dl_dir', d)

export type Want = { store: string; app: string; title: string; game?: string; need?: number }
/** Puts a game in the queue. Says why when it cannot. */
export async function install(w: Want): Promise<boolean> {
  if (!app.native) { demoInstall(w); return true }
  try {
    if (!dl.drives.length) await loadTools()
    await api.dlInstall({ ...w, dir: w.store === 'steam' ? '' : chosenDir(), dlcs: gbool('dl_dlc', false) })
    toast(w.store === 'steam' ? `${w.title}: Steam is installing it, you can follow it here` : `${w.title} is in the download queue`)
    return true
  } catch (e) { toast(String(e), 7000); return false }
}

export const pause = (id: string) => (app.native ? api.dlPause(id).catch(e => toast(String(e))) : demoSet(id, 'paused'))
export const resume = (id: string) => (app.native ? api.dlResume(id).catch(e => toast(String(e))) : demoSet(id, 'active'))
export const cancel = (id: string) => (app.native ? api.dlCancel(id).catch(e => toast(String(e))) : demoSet(id, 'canceled'))
export const top = (id: string) => { if (app.native) api.dlTop(id).catch(e => toast(String(e))) }
export const clearDone = () => (app.native ? api.dlClear().catch(e => toast(String(e))) : (dl.jobs = dl.jobs.filter(j => j.state === 'active' || j.state === 'queued' || j.state === 'paused')))

/** The Epic, GOG or Amazon game the person owns with this title, if Heroic lists it. */
export const ownedByTitle = (title: string) => { const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ''); return dl.owned.find(o => n(o.title) === n(title)) }

// ---- made-up data for the browser preview ----
function demoSet(id: string, state: DlJob['state']) { const j = dl.jobs.find(x => x.id === id); if (j) { j.state = state; if (state !== 'active') j.speed = 0 } }
function demoInstall(w: Want) {
  const j: DlJob = { id: w.store + ':' + w.app, game: w.game ?? '', title: w.title, store: w.store, app: w.app, dir: 'D:\\Games', state: 'queued', got: 0, total: 0, pct: 0, speed: 0, eta: null, note: 'Waiting', added: Date.now() / 1000, auto_paused: false, external: w.store === 'steam', dlcs: false }
  dl.jobs = [j, ...dl.jobs.filter(x => x.id !== j.id)]
}
function demo() {
  const mk = (store: string, a: string, title: string, state: DlJob['state'], got: number, total: number, speed: number, eta: number | null, note = '', external = false): DlJob => ({ id: store + ':' + a, game: '', title, store, app: a, dir: store === 'steam' ? 'C:\\Program Files (x86)\\Steam\\steamapps' : 'D:\\Games', state, got, total, pct: total ? got / total : 0, speed, eta, note, added: Date.now() / 1000, auto_paused: false, external, dlcs: false })
  dl.jobs = [
    mk('steam', '1245620', 'ELDEN RING', 'active', 31.4e9, 48.9e9, 38.6e6, 453, '', true),
    mk('epic', 'Sugar', 'Rocket League', 'active', 1.9e9, 4.6e9, 12.2e6, 221),
    mk('gog', '1207658924', 'The Witcher 3: Wild Hunt', 'queued', 0, 0, 0, null, 'Waiting for the one before'),
    mk('epic', 'Heron', 'Hades', 'paused', 3.1e9, 14e9, 0, null, 'Paused at 22%'),
    mk('steam', '620', 'Portal 2', 'done', 12e9, 12e9, 0, 0),
  ]
  dl.drives = [
    { name: 'Windows (C:)', path: 'C:\\', games_dir: 'C:\\Games', free: 212e9, total: 953e9 },
    { name: 'Games (D:)', path: 'D:\\', games_dir: 'D:\\Games', free: 1.4e12, total: 2e12 },
  ]
  dl.steamLibs = [{ name: 'C:\\Program Files (x86)\\Steam\\steamapps', path: 'C:\\Program Files (x86)\\Steam\\steamapps', games_dir: '', free: 212e9, total: 953e9 }]
  dl.tools = { heroic: 'C:\\Users\\me\\AppData\\Roaming\\heroic', epic: { bin: 'legendary.exe', signed_in: true, ready: true, via: 'heroic' }, gog: { bin: 'gogdl.exe', signed_in: true, ready: true, via: 'heroic' }, amazon: { bin: null, signed_in: false, ready: false, via: '' }, steam_running: true, steam: true }
  dl.owned = [
    { store: 'epic', id: 'Heron', title: 'Hades', installed: false }, { store: 'epic', id: 'Kinglet', title: 'Control', installed: false },
    { store: 'gog', id: '1207658924', title: 'The Witcher 3: Wild Hunt', installed: false }, { store: 'gog', id: '1207658930', title: 'Cyberpunk 2077', installed: true },
  ]
  dl.ready = true
  // a little life: the running ones creep forward
  setInterval(() => {
    for (const j of dl.jobs) if (j.state === 'active' && j.total) { j.got = Math.min(j.total, j.got + j.speed); j.pct = j.got / j.total; j.eta = j.speed > 0 ? Math.max(0, Math.round((j.total - j.got) / j.speed)) : null }
  }, 1000)
}
