// A player's own colour: the one tinting their card on "Who is playing", the controller light and the phone.
// The colour is also the interface accent of that player (settings `accent` "custom" and `accent_hex`).
import { gs } from './state.svelte'
import { HEX } from './theme'

/** Calm colours to pick from. The first is the default blue. */
export const PLAYER_COLORS = ['#7aa2ff', '#6fd3ff', '#5eead4', '#8fe3a8', '#b6f06a', '#f5d36b', '#ffb454', '#ff9e6d', '#ff8fa8', '#ff6b8f', '#c8a2ff', '#b69cff']

/** The colour a player chose, or '' (everything then follows the theme). Public: the card of another player shows it too. */
export const playerColor = (id: number | null | undefined): string => {
  const v = id == null ? '' : gs('pcolor:' + id, '')
  return HEX.test(v) ? v : ''
}
/** A colour for a player who chose none: spread by their place in the list. */
export const fallbackColor = (i: number) => PLAYER_COLORS[(i * 5) % PLAYER_COLORS.length]
