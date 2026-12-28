// Picture frame, pure: when it may start, whose screenshots it may show, and the order of pictures.

/** 0 minutes is off. Anything that is going on keeps the frame away. */
export const frameDue = (now: number, lastActive: number, minutes: number, busy: boolean) =>
  minutes > 0 && !busy && now - lastActive >= minutes * 60_000

export interface Viewer { id: number; adult: boolean; alone: boolean; claimOld: boolean }

/** Screenshots lie in one folder for the whole PC, so each new one is noted with who took it.
 *  A noted picture is only its taker's. One without a note (older, or taken by something else) is shown
 *  only when there is just one profile, or to an adult who switched that on. Guests and children never. */
export function mayShow(path: string, owners: Record<string, number>, me: Viewer): boolean {
  const o = owners[path]
  if (o !== undefined) return o === me.id
  return me.alone || (me.adult && me.claimOld)
}

export function parseOwners(raw: string): Record<string, number> {
  try {
    const o = JSON.parse(raw)
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
  } catch { return {} }
}

/** Own pictures and game art take turns, each shuffled, the shorter list going round again. */
export function playlist<T>(own: T[], art: T[], rnd: () => number = Math.random, max = 120): T[] {
  const mix = (l: T[]) => l.map(x => [rnd(), x] as const).sort((a, b) => a[0] - b[0]).map(x => x[1])
  const a = mix(own).slice(0, max), b = mix(art).slice(0, max)
  if (!a.length || !b.length) return a.length ? a : b
  const out: T[] = []
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < max; i++) out.push(a[i % a.length], b[i % b.length])
  return out
}
