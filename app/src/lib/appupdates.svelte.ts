// Updates for the other apps on this PC (winget on Windows, Flatpak on Linux): listed in Settings,
// Updates, and kept current by themselves when the person chose so.
import { api, type AppUpdate, type AppStep } from './api'
import { app, gs, setG, toast } from './state.svelte'

export const appUpd = $state({
  list: null as AppUpdate[] | null,
  /** apps updating right now; several at once, so their downloads run side by side */
  busy: [] as string[],
  queued: [] as string[],
  /** how far each one is: its step, and the bytes while downloading */
  step: {} as Record<string, AppStep>,
  /** why an app was not updated, shown on its row until it is tried again */
  failed: {} as Record<string, string>,
  /** apps whose new version needs the old one removed first: their row offers Reinstall */
  reinstall: {} as Record<string, boolean>,
  checking: false, err: '',
})
const mb = (b: number) => (b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(0.1, b / 1e6).toFixed(b >= 1e8 ? 0 : 1) + ' MB')
/** What an app being updated is doing now. */
export function updStep(id = appUpd.busy[0]) {
  const s = appUpd.step[id]
  if (s?.phase === 'download') return s.total > 1000 ? `${Math.round((s.got / s.total) * 100)}%` : 'Downloading…'
  return s?.phase === 'admin' ? 'Needs permission' : s?.phase === 'install' ? 'Installing…' : s?.phase === 'check' ? 'Checking…' : 'Starting…'
}
/** The row's line under the name while it updates: the size downloaded, or what happens now. */
export function updDetail(id: string) {
  const s = appUpd.step[id]
  if (s?.phase === 'download') return s.total > 1000 ? `Downloading ${mb(s.got)} of ${mb(s.total)}` : s.got ? `Downloading, ${mb(s.got)} so far` : 'Downloading…'
  if (s?.phase === 'admin') return 'This update is for all accounts on this PC. Windows asks for permission, so check your screen.'
  return s?.phase === 'install' ? 'Installing. Some installers take a few minutes.' : s?.phase === 'check' ? 'Checking the new version' : 'Starting'
}
/** The bar: filled while the size is known, moving otherwise. */
export function updBar(id: string): number | null {
  const s = appUpd.step[id]
  return s?.phase === 'download' && s.total > 1000 ? Math.min(1, s.got / s.total) : null
}
let listening = false
function listen() {
  if (listening) return
  listening = true
  api.onAppUpd((id, s) => { appUpd.step[id] = s })
}

// apps for playing: launchers, stores, mod managers, emulators and chat
const GAMEY = /modrinth|steam|epic|gog|heroic|prism|curseforge|overwolf|lunar|feather|ea\.|electronicarts|ubisoft|battle\.?net|blizzard|riot|discord|itch|playnite|retroarch|dolphin|pcsx2|rpcs3|ryujinx|cemu|xenia|ppsspp|duckstation|melonds|lutris|bottles|minecraft|rockstar|amazon\.games|parsec|moonlight|sunshine|nvidia\.(geforceexperience|app)|amd\.(adrenalin|software)|gameinput|xbox/i
const TOOLS = /cuda|nsight|toolkit|sdk|physx|driver/i
export const forGames = (a: AppUpdate) => !TOOLS.test(a.name) && (GAMEY.test(a.id) || GAMEY.test(a.name))
/** 'off', 'games' (apps for playing) or 'all' */
export const appMode = () => gs('appupd_mode', 'games')

export async function checkApps() {
  if (!app.native || appUpd.checking) return
  appUpd.checking = true; appUpd.err = ''
  try { const skip = skipped(); appUpd.list = (await api.appUpdates()).filter(a => !skip.includes(a.id)) } catch (e) { appUpd.err = String(e); appUpd.list = [] }
  appUpd.checking = false
}

// apps that update themselves (winget may not touch them): left off the list from then on
const skipped = (): string[] => { try { return JSON.parse(gs('appupd_skip', '[]')) } catch { return [] } }
const tried = (): Record<string, string> => { try { return JSON.parse(gs('appupd_tried', '{}')) } catch { return {} } }

// apps that ran into another update's file: tried again once nothing else updates
const clash = new Set<string>()
const idle = () => new Promise<void>(r => { const t = setInterval(() => { if (!appUpd.busy.length) { clearInterval(t); r() } }, 500) })

async function run(a: AppUpdate, fresh = false) {
  listen()
  appUpd.busy = [...appUpd.busy, a.id]
  delete appUpd.failed[a.id]
  let ok = false
  const drop = () => { appUpd.list = (appUpd.list ?? []).filter(x => x.id !== a.id) }
  try { await (fresh ? api.appReinstall(a.id) : api.appUpdate(a.id)); ok = true; drop(); delete appUpd.reinstall[a.id] }
  catch (e) {
    const [kind, text] = String(e).includes('|') ? String(e).split('|', 2) : ['', String(e)]
    if (kind === 'SELF') { await setG('appupd_skip', JSON.stringify([...skipped(), a.id])); drop(); toast(`${a.name} updates itself, so it is off the list`) }
    else if (kind === 'NONE') drop()
    else { appUpd.failed[a.id] = text; if (kind === 'REINSTALL') appUpd.reinstall[a.id] = true; if (kind === 'RETRY') clash.add(a.id) }
  }
  // tried once for this version: the daily run leaves it alone until a newer one is out, so an
  // app whose version Windows can't read is not installed again every day
  await setG('appupd_tried', JSON.stringify({ ...tried(), [a.id]: a.available }))
  appUpd.busy = appUpd.busy.filter(x => x !== a.id)
  delete appUpd.step[a.id]
  return ok
}

export async function updateApp(a: AppUpdate, quiet = false) {
  if (appUpd.busy.includes(a.id)) return false
  let ok = await run(a, !!appUpd.reinstall[a.id])
  if (!ok && clash.has(a.id)) { clash.delete(a.id); appUpd.queued = [...appUpd.queued, a.id]; await idle(); appUpd.queued = appUpd.queued.filter(x => x !== a.id); ok = await run(a) }
  if (!quiet) toast(ok ? `${a.name} is updated to ${a.available}` : `${a.name}: ${appUpd.failed[a.id]}`)
  return ok
}

// three at a time: the downloads run side by side. Two installers can get in each other's way
// (Windows runs one setup at a time), so what failed is tried once more, one after the other.
const AT_ONCE = 3
let all: Promise<number> | null = null
export async function updateAll(which: AppUpdate[]) {
  // pressed again while updating: the new ones join the queue
  const add = which.filter(a => !appUpd.busy.includes(a.id) && !appUpd.queued.includes(a.id))
  appUpd.queued = [...appUpd.queued, ...add.map(a => a.id)]
  if (all) return all
  all = (async () => {
    const byId = new Map(which.map(a => [a.id, a]))
    for (const a of appUpd.list ?? []) byId.set(a.id, a)
    let n = 0
    const again: AppUpdate[] = []
    const next = async (): Promise<void> => {
      const id = appUpd.queued[0]
      if (!id || app.running.length) return
      appUpd.queued = appUpd.queued.slice(1)
      const a = byId.get(id)
      if (a) { if (await run(a)) n++; else if (appUpd.failed[a.id] && !appUpd.reinstall[a.id]) again.push(a) }
      return next()
    }
    await Promise.all(Array.from({ length: AT_ONCE }, next))
    // one after the other now, so nothing reaches for the same file
    for (const a of again) { if (app.running.length) break; clash.delete(a.id); if (await run(a)) n++ }
    const failed = [...byId.values()].filter(a => appUpd.failed[a.id]).map(a => a.name)
    appUpd.queued = []
    toast([n ? (n === 1 ? 'One app updated' : `${n} apps updated`) : '', failed.length === 1 ? `${failed[0]} was not updated. The reason is on its row in Settings, Updates.` : failed.length ? `${failed.length} apps were not updated. The reason is on their rows in Settings, Updates.` : ''].filter(Boolean).join('. ') || 'Nothing to update', 7000)
    return n
  })()
  try { return await all } finally { all = null }
}

/** Once a day after start, with no game running: the chosen apps update quietly. */
export function autoAppUpdates() {
  setTimeout(async () => {
    const m = appMode()
    if (m === 'off' || !app.native || app.running.length || Date.now() - Number(gs('appupd_last', '0')) < 20 * 3600 * 1000) return
    await setG('appupd_last', String(Date.now()))
    await checkApps()
    const todo = (appUpd.list ?? []).filter(a => (m === 'all' || forGames(a)) && tried()[a.id] !== a.available)
    if (todo.length) await updateAll(todo)
  }, 60000)
}

// ---- the launcher of a game, updated right before the game starts (when the person turned it on) ----
const LAUNCHER: Record<string, RegExp> = {
  steam: /valve\.steam|^steam$/i, epic: /epicgames|epic games/i, gog: /gog/i, heroic: /heroic/i, legendary: /heroic|legendary/i,
  ubisoft: /ubisoft/i, ea: /electronicarts|ea app/i, xbox: /xbox|gaming ?app/i, prism: /prism/i, minecraft: /prism|modrinth|minecraft/i,
  recomplauncher: /recomp.?launcher/i, lutris: /lutris/i, emulator: /retroarch|dolphin|pcsx2|rpcs3|ryujinx|cemu|xenia|ppsspp|duckstation/i,
}
let listedAt = 0
/** Updates the launcher a game starts through, if an update waits. At most 3 minutes, never blocks the start on errors. */
/** Which launcher starts a game: its source alone is not enough (a RecompLauncher port is a "recomp" game). */
export function launcherOf(g: { id: string; source: string; native_id: string | null }): string {
  const n = g.native_id ?? ''
  if (g.id.startsWith('recomp:rl:')) return 'recomplauncher'
  if (n.startsWith('heroic:')) return 'heroic'
  if (n.startsWith('lutris:')) return 'lutris'
  if (g.source === 'minecraft_java') return 'prism'
  if (g.source === 'minecraft_bedrock') return 'minecraft'
  return g.source
}
export async function updateLauncherFor(source: string, title: string) {
  if (!app.native || gs('launcher_upd', 'false') !== 'true') return
  const re = source.startsWith('app') ? new RegExp(title.replace(/[^a-z0-9]+/gi, '.?'), 'i') : LAUNCHER[source.split(':')[0]]
  if (!re) return
  try {
    if (!appUpd.list || Date.now() - listedAt > 3600000) { appUpd.list = await api.appUpdates(); listedAt = Date.now() }
    const a = appUpd.list.find(x => re.test(x.id) || re.test(x.name))
    if (!a) return
    toast(`Updating ${a.name} first`, 4000)
    await Promise.race([updateApp(a, true), new Promise(r => setTimeout(r, 180000))])
  } catch {}
}
