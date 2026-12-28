// Puts messages into the open chat: the website's rules (web/media/payload.ts) for reactions and "delete for
// everyone", so that both show the same. A delete or a reaction never becomes a line of its own.
import { admit, applyDelete, applyReaction, type Reaction } from './web/media/payload'
import type { MediaItem } from './web/media/types'
import type { Msg } from './web/msgs'
import type { Message } from '../online.svelte'

/** One message into the list, in order. Returns the media that now has to leave this PC. */
export function take(list: Message[], m: Message): MediaItem[] {
  // the website's helpers work on the same objects; only `text: null` (cannot be decrypted) differs
  const rich = list as unknown as Msg[]
  if (m.del) return applyDelete(rich, { from: m.from ?? '', mine: m.mine, at: m.at }, m.del)
  if (m.re) { applyReaction(rich, m.from ?? '', m.re as { id: string; r: Reaction | '' }); return [] }
  if (!admit(rich, m as unknown as Msg) || list.some(x => x.id === m.id)) return []
  list.push(m)
  list.sort((a, b) => a.at - b.at)
  return []
}

/** "Mira, Jonas" per reaction, in the order the reactions are offered. */
export function reactions(m: Message, name: (user: string) => string, order: readonly string[]) {
  const all = Object.entries(m.rx ?? {})
  return order.flatMap(r => { const who = all.filter(([, x]) => x === r).map(([u]) => name(u)); return who.length ? [{ r, who }] : [] })
}
