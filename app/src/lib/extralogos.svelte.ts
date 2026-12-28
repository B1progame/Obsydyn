// Settings, Extras: the picture beside each row. First the icon of the program installed on this PC (asked from the
// app, cached there), then the project's own logo bundled in assets/extras-logos (licenses in LICENSES.md there),
// and when there is neither, the drawn icon below.
import { api } from './api'
import reshade from '../assets/extras-logos/reshade.svg'
import hidhide from '../assets/extras-logos/hidhide.svg'
import ytdlp from '../assets/extras-logos/ytdlp.png'

const BUNDLED: Record<string, string> = { reshade, hidhide, ytdlp }

/** The drawn icon of a row, used when no logo is available. */
export const FALLBACK_ICON: Record<string, string> = {
  vigembus: 'pad', hidhide: 'eye', umu: 'play', 'ge-proton': 'gem', ytdlp: 'film', whisper: 'mic', 'whisper-small': 'mic', mangohud: 'gauge', gamescope: 'monitor',
  gamemode: 'bolt', vkbasalt: 'wand', winetricks: 'wrench', protontricks: 'wrench', recorder: 'rec', reshade: 'sliders',
}

export const logos = $state<Record<string, string>>({})
const asked = new Set<string>()

/** Asks for the installed program's icon of each tool once per state; the bundled logo shows until (or instead of) it. */
export function loadLogos(tools: { id: string; state: string }[]) {
  for (const { id, state } of tools) {
    if (BUNDLED[id] && !logos[id]) logos[id] = BUNDLED[id]
    if (asked.has(id + state)) continue
    asked.add(id + state)
    api.toolIcon(id).then(u => { if (u) logos[id] = u }).catch(() => {})
  }
}
