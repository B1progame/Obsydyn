// One calm clock for everything that only drifts: wallpaper, floating specks, light behind the glass.
// Drawn at every refresh of the screen (165 a second on a fast one) they kept the graphics card and a processor
// core busy on a Home where nothing happens. Here they share 40 ticks a second and fall into the same frame.
export const TICK = 25

type Sub = { f: (t: number) => void; every: number; n: number }
const subs = new Set<Sub>()
let timer: ReturnType<typeof setTimeout> | undefined, raf = 0

function tick(t: number) {
  raf = 0
  for (const s of [...subs]) if (++s.n >= s.every) { s.n = 0; s.f(t) }
  next()
}
function next() {
  if (!subs.size || timer !== undefined || raf) return
  timer = setTimeout(() => { timer = undefined; raf = requestAnimationFrame(tick) }, TICK)
}

/** Calls `f` on every tick (or every second, fourth ... one). Returns how to stop it. */
export function slowly(f: (t: number) => void, every = 1): () => void {
  const s = { f, every, n: 0 }
  subs.add(s); next()
  return () => {
    subs.delete(s)
    if (subs.size) return
    clearTimeout(timer); timer = undefined
    if (raf) { cancelAnimationFrame(raf); raf = 0 }
  }
}

/** How many steps of a sixtieth of a second have passed. `left` carries the rest over; a long pause is not caught up. */
export function steps(dt: number, left: number): [number, number] {
  const all = Math.min(dt, 100) * 0.06 + left, n = Math.floor(all + 1e-9)
  return [n, Math.max(0, all - n)]
}

/** A style animation that never ends and takes this long moves so little per frame that 20 a second look the same. */
export const DRIFT = 20000
export const drifts = (duration: unknown, iterations: unknown) => iterations === Infinity && typeof duration === 'number' && duration >= DRIFT

/** Takes the endless slow style animations off the screen's clock and moves them on the calm one. `rest` stops them. */
export function calmDrift(rest: () => boolean): () => void {
  const mine = new Set<Animation>()
  let last = 0, seen = -Infinity
  return slowly(t => {
    const dt = last ? Math.min(t - last, 200) : 0
    last = t
    if (t - seen > 1000) {
      seen = t
      const live = new Set(document.getAnimations())
      for (const a of mine) if (!live.has(a)) mine.delete(a)
      for (const a of live) {
        const e = a.effect?.getTiming()
        if (!mine.has(a) && a.playState === 'running' && e && drifts(e.duration, e.iterations)) { a.pause(); mine.add(a) }
      }
    }
    // taken over first: one that starts while everything rests must not run on the screen's clock either
    if (rest()) return
    for (const a of mine) if (a.currentTime !== null) a.currentTime = Number(a.currentTime) + dt
  }, 2)
}
