// Updates for the other apps on this PC (winget on Windows, Flatpak on Linux): listed in Settings,
// Updates, and kept current by themselves when the person chose so.
import { api, type AppUpdate } from './api'
import { app, gs, setG, toast } from './state.svelte'

export const appUpd = $state({ list: null as AppUpdate[] | null, busy: '' as string, checking: false, err: '' })

// apps for playing: launchers, stores, mod managers, emulators and chat
const GAMEY = /modrinth|steam|epic|gog|heroic|prism|curseforge|overwolf|lunar|feather|ea\.|electronicarts|ubisoft|battle\.?net|blizzard|riot|discord|itch|playnite|retroarch|dolphin|pcsx2|rpcs3|ryujinx|cemu|xenia|ppsspp|duckstation|melonds|lutris|bottles|minecraft|rockstar|amazon\.games|parsec|moonlight|sunshine|nvidia|amd|gameinput|xbox/i
export const forGames = (a: AppUpdate) => GAMEY.test(a.id) || GAMEY.test(a.name)
/** 'off', 'games' (apps for playing) or 'all' */
export const appMode = () => gs('appupd_mode', 'games')

export async function checkApps() {
  if (!app.native || appUpd.checking) return
  appUpd.checking = true; appUpd.err = ''
  try { appUpd.list = await api.appUpdates() } catch (e) { appUpd.err = String(e); appUpd.list = [] }
  appUpd.checking = false
}

export async function updateApp(a: AppUpdate, quiet = false) {
  if (appUpd.busy) return false
  appUpd.busy = a.id
  let ok = false
  try { await api.appUpdate(a.id); ok = true; appUpd.list = (appUpd.list ?? []).filter(x => x.id !== a.id); if (!quiet) toast(`${a.name} is updated to ${a.available}`) }
  catch (e) { if (!quiet) toast(`${a.name}: ${e}`) }
  appUpd.busy = ''
  return ok
}

export async function updateAll(which: AppUpdate[]) {
  let n = 0
  for (const a of which) { if (app.running.length) break; if (await updateApp(a, true)) n++ }
  if (n) toast(n === 1 ? 'One app updated' : `${n} apps updated`)
  return n
}

/** Once a day after start, with no game running: the chosen apps update quietly. */
export function autoAppUpdates() {
  setTimeout(async () => {
    const m = appMode()
    if (m === 'off' || !app.native || app.running.length || Date.now() - Number(gs('appupd_last', '0')) < 20 * 3600 * 1000) return
    await setG('appupd_last', String(Date.now()))
    await checkApps()
    const todo = (appUpd.list ?? []).filter(a => m === 'all' || forGames(a))
    if (todo.length) await updateAll(todo)
  }, 60000)
}

// ---- the launcher of a game, updated right before the game starts (when the person turned it on) ----
const LAUNCHER: Record<string, RegExp> = {
  steam: /valve\.steam|^steam$/i, epic: /epicgames|epic games/i, gog: /gog/i, heroic: /heroic/i, legendary: /heroic|legendary/i,
  ubisoft: /ubisoft/i, ea: /electronicarts|ea app/i, xbox: /xbox|gaming ?app/i, prism: /prism/i, minecraft: /prism|modrinth|minecraft/i,
  recomplauncher: /recomplauncher/i, emulator: /retroarch|dolphin|pcsx2|rpcs3|ryujinx|cemu|xenia|ppsspp|duckstation/i,
}
let listedAt = 0
/** Updates the launcher a game starts through, if an update waits. At most 3 minutes, never blocks the start on errors. */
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
