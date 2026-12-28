// Rules of the wish list price alert: what is said, to whom, and what is remembered. No network here.
export type NoteKind = 'cheaper' | 'free' | 'released' | 'target'
export interface WishNote { id: string; title: string; price: string; kind: NoteKind; at: number }

export const WATCH_EVERY = 6 * 3600_000
const KEEP_DAYS = 30, KEEP = 10

/** A profile marked as a child, or one with an age limit. */
export const isChild = (child: string, age: string) => child === 'true' || (!!age && age !== 'all')

/** One line per game (the wished price wins), and nothing that urges a child to buy. */
export function speakable<T extends { kind: NoteKind; w: { id: string } }>(events: T[], child: boolean): T[] {
  const hit = new Set(events.filter(e => e.kind === 'target').map(e => e.w.id))
  return events.filter(e => !(e.kind === 'cheaper' && hit.has(e.w.id)) && !(child && (e.kind === 'target' || e.kind === 'cheaper')))
}

/** Newest first. The same drop is not kept twice, and old lines leave. */
export function addNotes(log: WishNote[], fresh: WishNote[], now: number): WishNote[] {
  const key = (n: WishNote) => `${n.id}|${n.kind}|${n.price}`
  const seen = new Set<string>()
  return [...fresh, ...log].filter(n => now - n.at < KEEP_DAYS * 86400_000 && !seen.has(key(n)) && !!seen.add(key(n))).slice(0, KEEP)
}

export function readLog(raw: string): WishNote[] {
  try { const l = JSON.parse(raw); return Array.isArray(l) ? l.filter(n => n && typeof n.title === 'string') : [] } catch { return [] }
}

/** The background look while Obsydyn stays open: only when switched on, and at a calm pace. */
export const watchDue = (on: boolean, last: number, now: number) => on && now - last >= WATCH_EVERY
