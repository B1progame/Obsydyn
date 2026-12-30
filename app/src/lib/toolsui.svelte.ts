// Settings, Extras: the tools Obsydyn uses (umu-launcher, GE-Proton, yt-dlp, and what only the system can give),
// what is missing, and the question before anything is downloaded. The work is done in toolsetup.rs.
import { api, type Tool, type ToolJob, type ToolPlanItem } from './api'
import { openOv, closeOv, toast } from './state.svelte'
import { tr, tf } from './lang.svelte'

const idle: ToolJob = { active: false, id: '', phase: '', fraction: 0, left: [], done: [], error: '', cancelled: false }

export const tl = $state<{ tools: Tool[]; job: ToolJob; checked: boolean; sheet: null | { mode: 'ask' | 'plan'; ids: string[]; items: ToolPlanItem[] | null; fail: string; after: (() => void) | null } }>({ tools: [], job: { ...idle }, checked: false, sheet: null })

/** Words for people. `steps`: what to do when only the system can provide it. */
export const TEXT: Record<string, { name: string; what: string; steps?: string }> = {
  umu: { name: 'umu-launcher', what: 'Starts Windows games, each in its own Windows folder.', steps: 'umu-launcher needs Python 3, which this system does not have. Install python3 first.' },
  'ge-proton': { name: 'GE-Proton', what: 'A Proton build with extra fixes for games. Optional: umu fetches its own as well.' },
  ytdlp: { name: 'yt-dlp', what: 'Finds game trailers on YouTube for the moving background.' },
  mangohud: { name: 'MangoHud', what: 'Shows the frame rate and temperatures over a game.', steps: 'Part of Bazzite. Elsewhere, install the mangohud package from your distribution.' },
  gamescope: { name: 'gamescope', what: 'A game window with scaling and frame limits, used by console mode.', steps: 'Part of Bazzite. Elsewhere, install the gamescope package from your distribution.' },
  gamemode: { name: 'GameMode', what: 'Keeps the processor at full speed while a game runs.', steps: 'Part of Bazzite. Elsewhere, install the gamemode package from your distribution.' },
  winetricks: { name: 'winetricks', what: 'Adds Windows parts such as vcrun2022 to a game. umu-launcher brings its own, so nothing has to be installed for it.', steps: 'Comes with umu-launcher. For plain Wine without it, install the winetricks package from your distribution.' },
  protontricks: { name: 'protontricks', what: 'Adds Windows parts to Steam games, in Steam\'s own Windows folders.', steps: 'Install the protontricks package from your distribution, or the Flatpak: flatpak install flathub com.github.Matoking.protontricks' },
  recorder: { name: 'GPU Screen Recorder', what: 'Saves the last seconds of play as a clip.', steps: 'Install it from Flathub: flatpak install flathub com.dec05eba.gpu_screen_recorder' },
  vkbasalt: { name: 'vkBasalt', what: 'Gives Linux games the look you set for them, such as sharper colours.', steps: 'Part of Bazzite. Elsewhere, install the vkBasalt package from your distribution.' },
  vigembus: { name: 'ViGEmBus', what: 'Lets Obsydyn make a virtual controller, for a phone as a pad, button remapping and gyro.' },
  whisper: { name: 'Whisper', what: 'Writes down what you say on the on-screen keyboard. It works on this PC only.' },
  'whisper-small': { name: 'Whisper Small', what: 'A better speech model for Whisper: it understands more and takes a little longer.' },
  hidhide: { name: 'HidHide', what: 'Hides your real controller from games, so they only see the remapped one.' },
  reshade: { name: 'ReShade', what: 'Gives a game the look you set for it. Obsydyn fetches it for that game when you turn a look on, so nothing is installed here.' },
}

export const ORDER = ['vigembus', 'hidhide', 'umu', 'ge-proton', 'ytdlp', 'mangohud', 'gamescope', 'gamemode', 'vkbasalt', 'winetricks', 'protontricks', 'recorder', 'reshade', 'whisper', 'whisper-small']

/** The list in Settings, Extras, by what the tools are for. */
export const GROUPS: { key: string; ids: string[] }[] = [
  { key: 'For Windows games', ids: ['umu', 'ge-proton', 'winetricks', 'protontricks'] },
  { key: 'Controllers', ids: ['vigembus', 'hidhide'] },
  { key: 'While you play', ids: ['mangohud', 'gamescope', 'gamemode', 'vkbasalt', 'reshade', 'recorder'] },
  { key: 'Trailers and typing', ids: ['ytdlp', 'whisper', 'whisper-small'] },
]

/** The drivers whose installer Windows asks permission for. */
export const isDriver = (id: string) => id === 'vigembus' || id === 'hidhide'

/** 430 KB, 36 MB, 1.2 GB */
export function bytes(n: number): string {
  if (n >= 1e9) return (n / 1e9).toFixed(1) + ' GB'
  if (n >= 1e6) return Math.round(n / 1e6) + ' MB'
  return Math.max(1, Math.round(n / 1e3)) + ' KB'
}
export const sizeOf = (t: Tool) => (t.size ? (t.size_approx ? '~' : '') + bytes(t.size) : '')

export const tool = (id: string) => tl.tools.find(t => t.id === id)
/** Missing or out of date, and Obsydyn can fetch it. Speech typing is a choice of its own, never part of "everything". */
export const fetchable = () => tl.tools.filter(t => t.installable && !t.id.startsWith('whisper') && (t.state === 'missing' || t.state === 'update'))

export const phaseText = (p: ToolJob['phase']) => tr(p === 'verify' ? 'Checking' : p === 'unpack' ? 'Unpacking' : p === 'place' ? 'Finishing' : 'Downloading')

let started = false
export async function loadTools(check = true) {
  if (!started) {
    started = true
    api.onTools(j => {
      const was = tl.job.active
      tl.job = j
      if (was && !j.active) {
        if (j.error) toast(tr(j.error), 6000)
        else if (j.cancelled) toast(tr('Download cancelled'))
        else if (j.done.some(isDriver)) toast(tr('The installer is open. Finish it there, then come back here.'), 7000)
        else if (j.done.length) toast(tf('Ready: {0}', j.done.map(i => TEXT[i]?.name ?? i).join(', ')))
        loadTools(false)
        if (!j.error && !j.cancelled) { const s = tl.sheet; if (s && j.done.length) { const after = s.after; tl.sheet = null; closeOv('tools'); after?.() } }
      }
    }).catch(() => {})
    api.toolsJob().then(j => (tl.job = j)).catch(() => {})
  }
  try { tl.tools = await api.toolsList() } catch { /* the list stays as it was */ }
  if (check) { try { tl.tools = await api.toolsCheck(); tl.checked = true } catch { /* offline: the list stays local */ } }
}

/** The question before the download. `after` runs once everything asked for is in place (a game start goes on). */
export async function askTools(ids: string[], mode: 'ask' | 'plan', after: (() => void) | null = null) {
  tl.sheet = { mode, ids, items: null, fail: '', after }
  openOv('tools')
  try { const items = await api.toolsPlan(ids); if (tl.sheet) { tl.sheet.items = items; if (!items.length) tl.sheet.fail = TEXT[ids[0]]?.steps ?? 'Nothing can be downloaded here.' } } catch (e) { if (tl.sheet) tl.sheet.fail = String(e) }
}

export async function startTools(ids: string[]) {
  try { await api.toolsInstall(ids); tl.job = { ...idle, active: true, left: ids } } catch (e) { toast(tr(String(e)), 6000) }
}

export function closeSheet(declined: boolean) {
  const s = tl.sheet
  tl.sheet = null
  closeOv('tools')
  if (declined && s?.mode === 'ask') { api.toolsDecline().catch(() => {}); toast(tr('Windows games need umu-launcher. You can download it later in Settings, Extras.'), 5000) }
}

export const jobLine = (j: ToolJob) => tf('{0}: {1}', TEXT[j.id]?.name ?? j.id, phaseText(j.phase)) + (j.phase === 'download' || j.phase === 'unpack' ? ' ' + Math.round(j.fraction * 100) + '%' : '')

if (import.meta.env.DEV && typeof window !== 'undefined') (window as any).__tools = { askTools, tl }
