// Which installed games take much space and have not been played for long. Pure: no network, no disk.
export const BIG = 5 * 1024 ** 3

export type Size = { bytes: number | null; partial: boolean }
export type Candidate = { id: string; title: string; source: string; bytes: number | null; partial: boolean; last: number | null }

/** The latest play of every game (Unix seconds), from any number of [game, seconds, ended at] lists. */
export function lastPlays(...lists: [string, number, number][][]): Map<string, number> {
  const out = new Map<string, number>()
  for (const l of lists) for (const [id, , at] of l) if (at > 0 && at > (out.get(id) ?? 0)) out.set(id, at)
  return out
}

/**
 * Big games not played for `days`. A game whose size or last play is not known is kept and marked
 * unknown (`null`), never guessed. Largest first; unknown sizes last.
 */
export function candidates(games: { id: string; title: string; source: string }[], sizes: Map<string, Size>, last: Map<string, number>, nowSecs: number, days: number) {
  const all: Candidate[] = games.map(g => ({ id: g.id, title: g.title, source: g.source, bytes: sizes.get(g.id)?.bytes ?? null, partial: !!sizes.get(g.id)?.partial, last: last.get(g.id) ?? null }))
  // a partly read folder is at least this large, so a small figure says nothing
  const big = all.filter(c => c.bytes === null || c.bytes >= BIG || c.partial)
  const order = (a: Candidate, b: Candidate) => (b.bytes ?? -1) - (a.bytes ?? -1) || a.title.localeCompare(b.title)
  return {
    old: big.filter(c => c.last !== null && nowSecs - c.last >= days * 86400).sort(order),
    unknown: big.filter(c => c.last === null).sort(order),
  }
}
