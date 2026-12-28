// "A game on my PC" in the chat: what to say about a game of mine, and which game of mine a message means.
// Rust checks every field again (rich.rs). Nothing out of a message is ever started: only an entry of this
// library, found by the store's id or the very same name.
export interface PlayGame { n: string; k: 'steam' | 'epic' | 'gog' | ''; i: string; p?: string }
type Entry = { id: string; title: string; installed: boolean }

const STORE_ID = { steam: /^\d{1,10}$/, epic: /^[A-Za-z0-9_-]{1,64}$/, gog: /^\d{1,20}$/ }

/** what may leave about a library entry: ids of other sources can hold file names */
export function gameOf(id: string, title: string): PlayGame {
  const at = id.indexOf(':'), k = id.slice(0, at), i = id.slice(at + 1)
  const n = [...title.trim()].slice(0, 80).join('')
  return (k === 'steam' || k === 'epic' || k === 'gog') && STORE_ID[k].test(i) ? { n, k, i } : { n, k: '', i: '' }
}

export function matchGame<T extends Entry>(games: T[], pg: PlayGame): T | undefined {
  const name = pg.n.toLowerCase()
  const byId = pg.k ? games.find(g => g.id === `${pg.k}:${pg.i}`) : undefined
  const named = games.filter(g => g.title.trim().toLowerCase() === name)
  return byId ?? named.find(g => g.installed) ?? named[0]
}

/** installed games, the most recently played first (`recent`: ids, newest first), then by name */
export function recentFirst<T extends Entry>(games: T[], recent: string[]): T[] {
  const at = (g: T) => { const n = recent.indexOf(g.id); return n < 0 ? recent.length : n }
  return games.filter(g => g.installed).sort((a, b) => at(a) - at(b) || a.title.localeCompare(b.title))
}

export const initials = (name: string) => name.split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map(w => [...w][0]!.toUpperCase()).join('') || '?'
