// What stands in the control center's dock and what waits behind "More". Plain functions, so that
// saved orders from earlier versions can be tested.
// Saved settings: cc_order2 (order of all icons), cc_hidden (icons put away), cc_dock (what is in the dock).

export const CC_IDS = ['home', 'switcher', 'help', 'resume', 'notes', 'friends', 'talk', 'music', 'downloads', 'network', 'sound', 'controller', 'perf', 'presets', 'party', 'ablauf', 'access', 'fix', 'profile', 'power']
/** cannot be hidden */
export const CC_FIXED = ['home', 'sound', 'fix', 'profile', 'power']
/** always in the dock, one step away */
export const CC_ENDS = ['profile', 'power']
/** the everyday icons of a person who never arranged anything */
export const DOCK_DEFAULT = ['home', 'switcher', 'help', 'resume', 'notes', 'friends', 'music', 'sound', 'controller']
/** more than this and the dock grows past 60 % of the screen */
export const DOCK_MAX = 9

const list = (s: string) => s.split(',').filter(Boolean)

/** All icons in the person's order; one the saved order does not know keeps its usual place. */
export function ccOrder(savedOrder: string): string[] {
  const order = list(savedOrder)
  const place = (id: string) => { const i = order.indexOf(id); return i < 0 ? CC_IDS.indexOf(id) : i }
  return [...CC_IDS].sort((a, b) => place(a) - place(b))
}

/** The everyday icons (without the two at the end). Home is always among them. */
export function ccDock(savedDock: string): string[] {
  const saved = list(savedDock).filter(id => CC_IDS.includes(id) && !CC_ENDS.includes(id))
  const ids = saved.length ? saved : DOCK_DEFAULT
  return ['home', ...ids.filter((id, i) => id !== 'home' && ids.indexOf(id) === i)].slice(0, DOCK_MAX)
}

export type Layout = {
  dock: string[]
  more: string[]
  off: string[]
  /** where in the dock the More button stands: in front of Profile and Power when they close the row */
  moreAt: number
}

export function ccLayout(savedOrder: string, savedHidden: string, savedDock: string, playing: boolean): Layout {
  const all = ccOrder(savedOrder), hidden = list(savedHidden), wanted = ccDock(savedDock)
  const away = (id: string) => hidden.includes(id) && !CC_FIXED.includes(id)
  // Game help only shows while a game runs
  const shown = all.filter(id => !away(id) && (id !== 'help' || playing))
  const dock = shown.filter(id => wanted.includes(id) || CC_ENDS.includes(id))
  let moreAt = dock.length
  while (moreAt > 0 && CC_ENDS.includes(dock[moreAt - 1])) moreAt--
  return { dock, more: shown.filter(id => !dock.includes(id)), off: all.filter(away), moreAt }
}

/** The full order after some icons were rearranged among themselves: they keep the places they held together. */
export function ccReorder(all: string[], moved: string[]): string[] {
  let n = 0
  return all.map(id => (moved.includes(id) ? moved[n++] : id))
}
