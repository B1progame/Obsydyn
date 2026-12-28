// Whose achievements are these? Platform accounts (Steam, Xbox, ...) belong to one player at most, so an
// unlock counts for a player by WHEN it happened: during their own play of that game.
import type { AccountData, GameTrophies } from './api'

/** Services stamp an unlock a little before or after Obsydyn's own clock of the play. */
const SLACK = 600

const during = (spans: [string, number, number][], game: string, at: number) =>
  spans.some(([g, from, to]) => g === game && at >= from - SLACK && at <= to + SLACK)

/** Whether an unlock counts for the player: the account's owner gets everything nobody else played,
 * every other player only what was unlocked while they played. */
export function counts(d: AccountData, game: string, at: number) {
  if (d.mine) return during(d.own, game, at) || !during(d.others, game, at)
  return during(d.own, game, at)
}

/** The list as this player sees it: unlocks of others show as not earned. */
export function forPlayer(g: GameTrophies, d: AccountData | null): GameTrophies {
  if (!d) return g
  let changed = false
  const list = g.list.map(t => {
    if (t.earned === null || counts(d, g.game, t.earned)) return t
    changed = true
    return { ...t, earned: null }
  })
  return changed ? { ...g, list } : g
}
