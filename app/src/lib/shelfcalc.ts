// The rules behind own shelves, without the app around them so they can be tested.
// A shelf is a collection ('c:' + name, games put in by hand) or an automatic one ('r:' + name, a rule).

export type Look = { color?: string; game?: string }
export type ShelfMeta = { order: string[]; look: Record<string, Look>; home: string[] }
export type Cols = Record<string, string[]>
type Named = { name: string }

/** Calm colours a shelf can take. */
export const COLORS = ['#5b8cff', '#3fbfa8', '#7fb069', '#d9a441', '#d9735f', '#c86b98', '#9b7fd1', '#8a93a6']
export const NAME_MAX = 40

export function parseMeta(s: string): ShelfMeta {
  let m: Partial<ShelfMeta> = {}
  try { m = JSON.parse(s) ?? {} } catch {}
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
  return { order: list(m.order), home: list(m.home), look: m.look && typeof m.look === 'object' ? m.look : {} }
}

export const keysOf = (cols: Cols, rules: Named[]) => [...Object.keys(cols).map(n => 'c:' + n), ...rules.map(r => 'r:' + r.name)]
export const nameOf = (key: string) => key.slice(2)

/** The person's order first; shelves never moved come after it, in the order they were made. */
export function ordered(keys: string[], meta: ShelfMeta): string[] {
  const there = new Set(keys)
  const first = meta.order.filter((k, i) => there.has(k) && meta.order.indexOf(k) === i)
  return [...first, ...keys.filter(k => !first.includes(k))]
}

export function moved(keys: string[], meta: ShelfMeta, key: string, d: -1 | 1): ShelfMeta {
  const l = ordered(keys, meta), at = l.indexOf(key), to = at + d
  if (at < 0 || to < 0 || to >= l.length) return meta
  ;[l[at], l[to]] = [l[to], l[at]]
  return { ...meta, order: l }
}

/** A name that can be used for a new or renamed shelf of this kind, or null (empty or taken). */
export function freeName(name: string, taken: string[], own = ''): string | null {
  const n = name.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX)
  if (!n || n === '__proto__') return null
  return taken.some(t => t !== own && t.toLowerCase() === n.toLowerCase()) ? null : n
}

export function renamed<R extends Named>(meta: ShelfMeta, cols: Cols, rules: R[], key: string, name: string): { key: string; meta: ShelfMeta; cols: Cols; rules: R[] } | null {
  const rule = key.startsWith('r:'), old = nameOf(key)
  const n = freeName(name, rule ? rules.map(r => r.name) : Object.keys(cols), old)
  if (n === null) return null
  const next = (rule ? 'r:' : 'c:') + n
  const swap = (k: string) => (k === key ? next : k)
  const look = { ...meta.look }
  if (next !== key && look[key]) { look[next] = look[key]; delete look[key] }
  return {
    key: next,
    meta: { order: meta.order.map(swap), home: meta.home.map(swap), look },
    cols: rule ? cols : Object.fromEntries(Object.entries(cols).map(([k, v]) => [k === old ? n : k, v])),
    rules: rule ? rules.map(r => (r.name === old ? { ...r, name: n } : r)) : rules,
  }
}

/** The shelf goes; the games in it stay in the library. */
export function removed<R extends Named>(meta: ShelfMeta, cols: Cols, rules: R[], key: string): { meta: ShelfMeta; cols: Cols; rules: R[] } {
  const look = { ...meta.look }
  delete look[key]
  const c = { ...cols }
  if (key.startsWith('c:')) delete c[nameOf(key)]
  return {
    meta: { order: meta.order.filter(k => k !== key), home: meta.home.filter(k => k !== key), look },
    cols: c,
    rules: key.startsWith('r:') ? rules.filter(r => r.name !== nameOf(key)) : rules,
  }
}

export function putGames(cols: Cols, name: string, ids: string[], on: boolean): Cols {
  const l = new Set(cols[name] ?? [])
  for (const id of ids) on ? l.add(id) : l.delete(id)
  return { ...cols, [name]: [...l] }
}

export const onHome = (meta: ShelfMeta, key: string, on: boolean): ShelfMeta => ({ ...meta, home: [...meta.home.filter(k => k !== key), ...(on ? [key] : [])] })

/** Of the ids on a shelf, the games this profile may see: `games` is the list already filtered by age. */
export function visibleGames<G extends { id: string }>(ids: string[], games: G[], hidden: Set<string>): G[] {
  const by = new Map(games.map(g => [g.id, g]))
  return ids.map(id => by.get(id)).filter((g): g is G => !!g && !hidden.has(g.id))
}
