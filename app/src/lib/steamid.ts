// The one answer to "which Steam page is this game?", for news, pictures, trailers and store facts. A Steam
// game has its own id. Any other game is matched by the back end only when the page carries the same name
// (and the same maker, when one is typed in); the answer is kept per game.

import { api } from './api'
import { gs, setG } from './state.svelte'
import type { Game } from './types'

const asked = new Map<string, Promise<string | null>>()

/** The developer typed in for the game (fetched values came from a Steam match and prove nothing). */
function developer(id: string): string {
  try { return String(JSON.parse(gs('meta:' + id, '{}')).developer ?? '') } catch { return '' }
}

/** Null when Steam has no page for this game, or when the look failed (that one is asked again next time). */
export function steamIdOf(g: Game, title = g.title): Promise<string | null> {
  if (g.source === 'steam') return Promise.resolve(g.native_id ? String(g.native_id) : null)
  const dev = developer(g.id)
  const key = 'steamid:' + g.id
  const about = title + '|' + dev
  // stored as "about|id"; no id is a clean "not on Steam", remembered for a week ("about|-time")
  const kept = gs(key, '')
  if (kept.startsWith(about + '|')) {
    const v = kept.slice(about.length + 1)
    if (!v.startsWith('-')) return Promise.resolve(v)
    if (Date.now() - Number(v.slice(1)) < 7 * 864e5) return Promise.resolve(null)
  }
  const k = g.id + '|' + about
  let p = asked.get(k)
  if (!p) {
    p = api.steamFind(title, dev).then(
      id => { setG(key, about + '|' + (id ?? '-' + Date.now())); return id },
      () => null,
    ).finally(() => asked.delete(k))
    asked.set(k, p)
  }
  return p
}
