// Own shelves of the active profile: order, colour or picture, which ones show on Home. The games of a
// collection stay where they were (playing.svelte.ts), rules stay in libmeta.svelte.ts.
import { app, pv, setP, openOv, toast, favs } from './state.svelte'
import { collections, type Collections } from './playing.svelte'
import { rules, saveRules, inRule, hidden } from './libmeta.svelte'
import { tr, tf, raw } from './lang.svelte'
import { parseMeta, keysOf, ordered, moved, renamed, removed, putGames, onHome, freeName, visibleGames, nameOf, COLORS, type ShelfMeta, type Look } from './shelfcalc'
import type { Game } from './types'

/** How the shelf overlay opens: on one shelf, or with games waiting to be put on one. */
export const shelfUi = $state({ open: '' as string, adding: [] as string[] })
export function openShelves(open = '', adding: string[] = []) { shelfUi.open = open; shelfUi.adding = adding; openOv('shelves') }

export const meta = (): ShelfMeta => parseMeta(pv('shelves', ''))
const save = (m: ShelfMeta) => setP('shelves', JSON.stringify(m))
const saveCols = (c: Collections) => setP('collections', JSON.stringify(c))

export const shelfKeys = () => ordered(keysOf(collections(), rules()), meta())
export const lookOfShelf = (key: string): Required<Pick<Look, 'color'>> & Look => {
  const l = meta().look[key] ?? {}
  return { ...l, color: l.color ?? COLORS[Math.max(0, shelfKeys().indexOf(key)) % COLORS.length] }
}

export function shelfGames(key: string): Game[] {
  const hid = hidden()
  if (key.startsWith('r:')) {
    const r = rules().find(x => x.name === nameOf(key)), f = new Set(favs())
    return r ? app.games.filter(g => !hid.has(g.id) && inRule(g, r, f)) : []
  }
  return visibleGames(collections()[nameOf(key)] ?? [], app.games, hid)
}

export async function createShelf(name: string): Promise<string> {
  const c = collections()
  const n = freeName(name, Object.keys(c))
  if (!n) { toast(tr('A shelf needs a name of its own')); return '' }
  await saveCols({ ...c, [n]: [] })
  return 'c:' + n
}
export async function renameShelf(key: string, name: string): Promise<string> {
  const r = renamed(meta(), collections(), rules(), key, name)
  if (!r) { toast(tr('A shelf needs a name of its own')); return key }
  await saveCols(r.cols); await saveRules(r.rules); await save(r.meta)
  return r.key
}
export async function removeShelf(key: string) {
  const r = removed(meta(), collections(), rules(), key)
  await saveCols(r.cols); await saveRules(r.rules); await save(r.meta)
  toast(tf('{0} removed', raw(nameOf(key))))
}
export const moveShelf = (key: string, d: -1 | 1) => save(moved(keysOf(collections(), rules()), meta(), key, d))
export const showOnHome = (key: string, on: boolean) => save(onHome(meta(), key, on))
export function setShelfLook(key: string, look: Look) {
  const m = meta()
  return save({ ...m, look: { ...m.look, [key]: look } })
}
export const setOnShelf = (key: string, ids: string[], on: boolean) => saveCols(putGames(collections(), nameOf(key), ids, on))
