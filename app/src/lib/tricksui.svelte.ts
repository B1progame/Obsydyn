// Windows components (Linux): the short list of winetricks verbs worth offering in plain words, and the
// state of the sheet that installs them. Every id below was checked against the winetricks source
// (`w_metadata <id>`); the work is done in tricks.rs.
import { api, type TricksJob, type ProtonCfg } from './api'
import { openOv, closeOv, toast, gs, setG } from './state.svelte'
import { tr, tf } from './lang.svelte'
import type { Game } from './types'

export { PARTS, GROUPS, COMMON_DLLS, validVerb, verbList, dllNames, type Part } from './tricksdata'
import { PARTS } from './tricksdata'

/** What to call a verb in the sheet: its plain name when the list knows it. */
export const partName = (id: string) => tr(PARTS.find(p => p.id === id)?.name ?? id)

// ---- the sheet ----
const idle: TricksJob = { active: false, game: '', what: '', verbs: [], line: '', tail: [], ok: false, cancelled: false, done: [], missing: [], error: '' }
export const tk = $state<{ game: Game | null; job: TricksJob; started: boolean }>({ game: null, job: { ...idle }, started: false })

let wired = false
function wire() {
  if (wired) return
  wired = true
  api.onTricks(j => {
    const was = tk.job.active
    tk.job = j
    if (was && !j.active && j.what === 'install' && j.ok) toast('protontricks is ready')
  }).catch(() => {})
  api.tricksJob().then(j => (tk.job = j)).catch(() => {})
}

/** Opens the "Windows components" sheet for a game. */
export function openComponents(g: Game) { wire(); tk.game = g; openOv('components') }
export function closeComponents() { closeOv('components') }
export function openPtSetup() { wire(); openOv('ptsetup') }
export function closePtSetup() { closeOv('ptsetup') }
export function watchTricks() { wire() }

// ---- a game's Proton settings (saved as `proton:<id>`) ----
export const PROTON_BASE: ProtonCfg = { managed: false, proton: '', dxvk: true, fsr: false, mangohud: false, gamemode: false, env: '', args: '', game_id: '', store: '', winetricks: '', lang_env: false, installer: '', gog_id: '', dll: '', sync: '', wayland: false, hdr: false, laa: false, log: false }
export const protonOf = (id: string): ProtonCfg => { try { return { ...PROTON_BASE, ...JSON.parse(gs('proton:' + id, '{}')) } } catch { return { ...PROTON_BASE } } }
export const saveProton = (id: string, patch: Partial<ProtonCfg>) => setG('proton:' + id, JSON.stringify({ ...protonOf(id), ...patch }))
export function openDlls(g: Game) { tk.game = g; openOv('dlls') }
export function closeDlls() { closeOv('dlls') }

const LAUNCHERS: Record<string, string> = { heroic: 'Heroic', lutris: 'Lutris', bottles: 'Bottles' }
export const launcherName = (l: string) => LAUNCHERS[l] ?? l

/** One honest sentence for a game whose Windows folder is kept by its launcher and cannot be reached safely from here. */
export function launcherText(st: { launcher: string; launcher_why: string }): string {
  const n = launcherName(st.launcher)
  switch (st.launcher_why) {
    case 'no_settings': return tf('{0} has no saved settings for this game yet. Start the game once there, then come back. Until then, {0} has its own game settings.', n)
    case 'no_prefix': return tf('{0} has no Windows folder set for this game. Its own game settings do that.', n)
    case 'valve_proton': return tf('{0} runs this game with Valve\'s Proton, which cannot add Windows components. Choose a GE-Proton in the game\'s settings in {0}.', n)
    case 'no_runner': return tf('The Wine or Proton version {0} uses for this game was not found. Its own game settings show it.', n)
    default: return tf('{0} manages this game\'s Windows layer. Its own game settings are the place for it.', n)
  }
}
