// Couch co-op helper, the part without a screen: which controller belongs to which player, and how
// that is remembered per game. Games number controllers themselves; this is Obsydyn's own note of it.

export type CouchSeat = { key: string; player: number; id: number | null; name: string }
export const MAX_PLAYERS = 4
export const couchKey = (gameId: string) => 'couch:' + gameId

/** A name for each connected pad that survives reconnecting: its model, and which one of that model it is. */
export function padKeys(pads: { id: string; index: number }[]): Map<number, string> {
  const seen: Record<string, number> = {}
  const out = new Map<number, string>()
  for (const p of [...pads].sort((a, b) => a.index - b.index)) {
    const n = (seen[p.id] = (seen[p.id] ?? 0) + 1)
    out.set(p.index, `${p.id.slice(0, 180)}#${n}`)
  }
  return out
}

export function parseCouch(text: string): CouchSeat[] {
  try {
    const v = JSON.parse(text)
    if (!Array.isArray(v)) return []
    let out: CouchSeat[] = []
    for (const s of v.slice(0, 16)) {
      if (!s || typeof s.key !== 'string' || !Number.isInteger(s.player) || s.player < 1 || s.player > MAX_PLAYERS) continue
      out = assign(out, { key: s.key.slice(0, 200), player: s.player, id: Number.isInteger(s.id) ? s.id : null, name: typeof s.name === 'string' ? s.name.slice(0, 60) : '' })
    }
    return out
  } catch { return [] }
}

/** Puts a pad on a player. A pad has one player and a player one pad; player 0 takes the pad out. */
export function assign(list: CouchSeat[], s: CouchSeat): CouchSeat[] {
  const rest = list.filter(x => x.key !== s.key && x.player !== s.player)
  return (s.player > 0 ? [...rest, s] : rest).sort((a, b) => a.player - b.player)
}

/** The saved note applied to the pads that are here now: player 1's pad, and the others in order. */
export function toPlayers(saved: CouchSeat[], pads: { id: string; index: number }[]) {
  const byKey = new Map([...padKeys(pads)].map(([i, k]) => [k, i]))
  let owner = -1
  const seats: { pad: number; id: number | null; name: string; guest: boolean }[] = []
  for (const s of [...saved].sort((a, b) => a.player - b.player)) {
    const pad = byKey.get(s.key)
    if (pad === undefined) continue
    if (s.player === 1) owner = pad
    else seats.push({ pad, id: s.id, name: s.name, guest: s.id === null })
  }
  return { owner, seats }
}
