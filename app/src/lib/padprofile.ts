// What a player's controller profile holds (their own layout for everything, layouts for single games, the
// vibration strength) and how it is announced when they sign in. Pure, so it can be tested.

const filled = (v: string | undefined): boolean => {
  if (!v) return false
  try { const o = JSON.parse(v); return !!o && typeof o === 'object' && Object.keys(o).length > 0 } catch { return false }
}

export type PadSummary = { layout: boolean; games: number; rumble: boolean }

/** From a player's settings: do they have their own layout, for how many games, and their own vibration. */
export function padSummary(ps: Record<string, string>): PadSummary {
  let games = 0
  for (const k of Object.keys(ps)) if (k.startsWith('remap:') && filled(ps[k])) games++
  const r = ps.rumble
  return { layout: filled(ps.remap), games, rumble: !!r && r !== '100' }
}
export const hasPadProfile = (s: PadSummary) => s.layout || s.games > 0 || s.rumble

/** The one calm line shown after signing in: null when the player has nothing of their own. */
export function padNote(s: PadSummary, name: string, tf: (k: string, ...a: (string | number)[]) => string): string | null {
  if (!hasPadProfile(s)) return null
  if (s.layout || s.games > 0) return tf('{0}: own button layout loaded', name)
  return tf('{0}: own vibration strength loaded', name)
}
