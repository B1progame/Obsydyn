// The screensaver, pure: when it may start and where things are at a given moment (burn-in protection).

export const SAVER_STYLES = ['crystal', 'aurora', 'landscapes', 'space', 'games', 'pictures', 'mine', 'mix'] as const
export type SaverStyle = (typeof SAVER_STYLES)[number]
export const SAVER_MINUTES = [0, 3, 5, 10, 20]

/** 5 minutes unless chosen. Somebody who had the picture frame on keeps its time. */
export function saverMinutes(saver: string | undefined, frame: string | undefined): number {
  if (saver !== undefined) { const n = Number(saver); return Number.isFinite(n) && n >= 0 ? n : 5 }
  return Number(frame) > 0 ? Number(frame) : 5
}
export const saverStyle = (style: string | undefined, frame: string | undefined): SaverStyle =>
  (SAVER_STYLES as readonly string[]).includes(style ?? '') ? style as SaverStyle : Number(frame) > 0 ? 'pictures' : 'crystal'

/** Pages that are only there to be read; over anything else (a question, a setup, a player) the saver waits. */
export const CALM_PAGES = ['settings', 'trophies', 'stats', 'history', 'news', 'help', 'friends', 'storefind', 'shelves', 'system', 'who']

export interface SaverNow {
  ready: boolean; intro: boolean; launching: boolean; running: boolean; hidden: boolean; focused: boolean
  media: boolean; call: boolean; party: boolean; downloading: boolean; overlays: string[]
}
export const saverBlocked = (s: SaverNow) =>
  !s.ready || s.intro || s.launching || s.running || s.hidden || !s.focused || s.media || s.call || s.party || s.downloading ||
  s.overlays.some(o => !CALM_PAGES.includes(o))

/** Whether a running saver has to make room: only for what began after it did ("Try it" works during a download). */
export function saverEnds(before: SaverNow, s: SaverNow) {
  const busy = ['intro', 'launching', 'running', 'hidden', 'media', 'call', 'party', 'downloading'] as const
  return busy.some(k => s[k] && !before[k]) || (before.focused && !s.focused)
}

/** 0..1..0 at an even speed, so every place is lit for the same time. */
export const sweep = (t: number, period: number) => { const p = (((t / period) % 2) + 2) % 2; return p <= 1 ? p : 2 - p }
export const wander = (t: number, px = 89, py = 53) => ({ x: sweep(t, px), y: sweep(t + py / 3, py) })

/** The clock and title: a new place every minute, faded out while it moves. Corners in turn, never twice in a row. */
export const CLOCK_SLOTS: [number, number][] = [[0, 0], [1, 1], [0.5, 0], [0, 1], [1, 0], [0.5, 1]]
export function clockPlace(t: number) {
  const slot = Math.floor(t / 60) % CLOCK_SLOTS.length, p = t % 60
  const [x, y] = CLOCK_SLOTS[slot]
  // and a slow creep inside the minute, so not even these seconds rest on the same pixels
  return { x, y, dx: (p - 30) * 0.8, dy: Math.sin(p / 9) * 14, opacity: Math.max(0, Math.min(1, p / 2, (60 - p) / 2)) }
}

/** After 30 minutes it gets darker, over two minutes. */
export const saverDim = (t: number) => t <= 1800 ? 1 : Math.max(0.45, 1 - ((t - 1800) / 120) * 0.55)

/** Reduced motion: still pictures that change every 20 seconds behind a slow fade. */
export function stillStep(t: number) {
  const p = t % 20
  return { t: t - p, opacity: Math.max(0, Math.min(1, p / 2, (20 - p) / 2)) }
}

/** Keys and clicks while the saver runs: the first press only ends it, and it closes when the press is over.
 *  `gone` fades it out, `leave` closes it, `later` runs after the current event. */
export function saverPress(gone: () => void, leave: () => void, later: (f: () => void) => void) {
  let down = false
  return {
    down: () => down,
    // a key made by a script (the phone remote) may come without a release
    keydown: (e: { isTrusted: boolean }) => { down = true; gone(); if (!e.isTrusted) later(leave) },
    keyup: () => { if (down) leave() },
  }
}
