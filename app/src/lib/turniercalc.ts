// Sofa tournament, pure. Only the players, the mode and the entered results are stored; the plan,
// the table and the places are worked out from them, so a restart or a corrected result cannot
// leave a half-updated plan behind.

export type Mode = 'ko' | 'rr'
export interface Player { name: string; profile: number | null }
/** A result remembers who played it: after an earlier correction puts other people in a match, it no longer counts. */
export type Result = [a: number, b: number, w: number]
export interface Tourney { v: 1; mode: Mode; players: Player[]; game: string; res: Record<string, Result> }
/** a/b: index into players, null while still open. bye: a moves on without playing. w: winner index, DRAW or null. */
export interface Match { id: string; round: number; a: number | null; b: number | null; bye: boolean; w: number | null }

export const DRAW = -1
export const MIN = 2, MAX = 8

/** The order is drawn once at the start, so byes and pairings are chance and not the order of typing names. */
export function shuffle<T>(list: T[], rnd: () => number = Math.random): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]] }
  return out
}

export function create(mode: Mode, players: Player[], game = '', rnd: () => number = Math.random): Tourney {
  if (players.length < MIN || players.length > MAX) throw new Error('2 to 8 players')
  return { v: 1, mode, players: shuffle(players, rnd), game, res: {} }
}

/** Seeds in bracket order, so two byes never meet: 8 gives 1,8,4,5,2,7,3,6. */
function seeds(size: number): number[] {
  let s = [1]
  while (s.length < size) { const n = s.length * 2; s = s.flatMap(x => [x, n + 1 - x]) }
  return s
}

function won(t: Tourney, id: string, a: number | null, b: number | null): number | null {
  const r = t.res[id]
  return r && r[0] === a && r[1] === b && (r[2] === a || r[2] === b || (t.mode === 'rr' && r[2] === DRAW)) ? r[2] : null
}

function knockout(t: Tourney): Match[] {
  const n = t.players.length
  const size = 2 ** Math.ceil(Math.log2(n))
  const out: Match[] = []
  const order = seeds(size).map(s => (s <= n ? s - 1 : null))
  let prev: Match[] = []
  for (let i = 0; i < size; i += 2) {
    const [x, y] = [order[i], order[i + 1]]
    const a = x ?? y, b = x === null || y === null ? null : y
    const id = `1.${i / 2}`
    const bye = b === null
    prev.push({ id, round: 1, a, b, bye, w: bye ? a : won(t, id, a, b) })
  }
  out.push(...prev)
  for (let round = 2; prev.length > 1; round++) {
    const next: Match[] = []
    for (let i = 0; i < prev.length; i += 2) {
      const id = `${round}.${i / 2}`, a = prev[i].w, b = prev[i + 1].w
      next.push({ id, round, a, b, bye: false, w: a === null || b === null ? null : won(t, id, a, b) })
    }
    out.push(...next)
    prev = next
  }
  return out
}

/** Circle method: everyone meets once. With an odd number, one person sits out each round (a bye). */
function everyone(t: Tourney): Match[] {
  const ring: (number | null)[] = t.players.map((_, i) => i)
  if (ring.length % 2) ring.push(null)
  const n = ring.length, out: Match[] = []
  for (let round = 1; round < n; round++) {
    let k = 0
    for (let i = 0; i < n / 2; i++) {
      const x = ring[i], y = ring[n - 1 - i]
      if (x === null || y === null) continue
      const id = `${round}.${k++}`
      out.push({ id, round, a: x, b: y, bye: false, w: won(t, id, x, y) })
    }
    ring.splice(1, 0, ring.pop()!)
  }
  return out
}

export const matches = (t: Tourney): Match[] => (t.mode === 'ko' ? knockout(t) : everyone(t))
/** Who sits out in a round of "everyone against everyone", or null. */
export function sitsOut(t: Tourney, round: number): number | null {
  if (t.mode !== 'rr' || t.players.length % 2 === 0) return null
  const busy = new Set(everyone(t).filter(m => m.round === round).flatMap(m => [m.a, m.b]))
  return t.players.findIndex((_, i) => !busy.has(i))
}
export const playable = (m: Match) => !m.bye && m.a !== null && m.b !== null
export const nextMatch = (t: Tourney): Match | undefined => matches(t).find(m => playable(m) && m.w === null)
export const finished = (t: Tourney) => !nextMatch(t)

/** Enters or clears (w = null) a result. */
export function setResult(t: Tourney, id: string, w: number | null): Tourney {
  const m = matches(t).find(x => x.id === id)
  if (!m || !playable(m)) return t
  if (w !== null && !(w === m.a || w === m.b || (w === DRAW && t.mode === 'rr'))) return t
  const res = { ...t.res }
  if (w === null) delete res[id]
  else res[id] = [m.a!, m.b!, w]
  return { ...t, res }
}

export interface Row { player: number; played: number; wins: number; draws: number; losses: number; points: number; place: number }

/** The table. A win is 3 points, a draw 1.
 *  Level on points, in this order: the points the level players took from each other, then more wins.
 *  Whoever is still level shares the place: no drawing of lots and never the order of the names. */
export function table(t: Tourney): Row[] {
  const rows: Row[] = t.players.map((_, player) => ({ player, played: 0, wins: 0, draws: 0, losses: 0, points: 0, place: 0 }))
  const done = matches(t).filter(m => playable(m) && m.w !== null)
  for (const m of done) for (const p of [m.a!, m.b!]) {
    const r = rows[p]
    r.played++
    if (m.w === DRAW) { r.draws++; r.points += 1 }
    else if (m.w === p) { r.wins++; r.points += 3 }
    else r.losses++
  }
  const among = (p: number, group: Set<number>) => done.reduce((s, m) =>
    group.has(m.a!) && group.has(m.b!) && (m.a === p || m.b === p) ? s + (m.w === DRAW ? 1 : m.w === p ? 3 : 0) : s, 0)
  const key = new Map<number, [number, number, number]>()
  for (const r of rows) {
    const group = new Set(rows.filter(o => o.points === r.points).map(o => o.player))
    key.set(r.player, [r.points, among(r.player, group), r.wins])
  }
  const cmp = (x: Row, y: Row) => { const a = key.get(x.player)!, b = key.get(y.player)!; return b[0] - a[0] || b[1] - a[1] || b[2] - a[2] }
  rows.sort((a, b) => cmp(a, b) || a.player - b.player)
  rows.forEach((r, i) => (r.place = i && !cmp(rows[i - 1], r) ? rows[i - 1].place : i + 1))
  return rows
}

/** Final places. Knockout: whoever went out in the same round shares a place. */
export function places(t: Tourney): { player: number; place: number }[] {
  if (t.mode === 'rr') return table(t).map(r => ({ player: r.player, place: r.place }))
  const all = matches(t)
  const last = Math.max(...all.map(m => m.round))
  return t.players.map((_, player) => {
    const lost = all.find(m => playable(m) && m.w !== null && m.w !== player && (m.a === player || m.b === player))
    return { player, place: lost ? 2 ** (last - lost.round) + 1 : 1 }
  }).sort((a, b) => a.place - b.place || a.player - b.player)
}

/** A stored tournament, or null when the text is not one. */
export function parse(raw: string): Tourney | null {
  try {
    const t = JSON.parse(raw)
    if (t?.v !== 1 || (t.mode !== 'ko' && t.mode !== 'rr') || !Array.isArray(t.players) || t.players.length < MIN || t.players.length > MAX) return null
    if (!t.players.every((p: Player) => typeof p?.name === 'string')) return null
    return { v: 1, mode: t.mode, players: t.players, game: typeof t.game === 'string' ? t.game : '', res: t.res && typeof t.res === 'object' ? t.res : {} }
  } catch { return null }
}
