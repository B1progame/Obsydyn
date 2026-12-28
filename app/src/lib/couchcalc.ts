// The plain logic behind read aloud, the idle sleep offer and the check after waking (tools/couch.test.mjs).

/** One spoken text out of parts: empty ones dropped, spaces tidied, no longer than the system voice takes. */
export function joinSpeech(parts: (string | null | undefined)[], max = 600): string {
  const out = parts.map(p => (p ?? '').replace(/\s*\n+\s*/g, '. ').replace(/\s+/g, ' ').replace(/([.!?:,])\s*\./g, '$1').trim()).filter(Boolean)
  return out.join('. ').replace(/([.!?:,])\./g, '$1').slice(0, max)
}

/** Whether to offer sleep: switched on, long enough without input, and nothing that must not be interrupted. */
export const idleDue = (now: number, lastActive: number, minutes: number, busy: boolean): boolean =>
  minutes > 0 && !busy && now - lastActive >= minutes * 60_000

/** A timer that was due long ago means the PC slept. A hidden window may be slowed to once a minute, so more than that. */
export const wokeUp = (before: number, now: number): boolean => now - before > 150_000

export type Link = { online: boolean; offlineMode: boolean; hadPad: boolean; pad: boolean }

/** What is missing after waking, as English texts the page translates. */
export function wakeProblems(l: Link): string[] {
  const out: string[] = []
  if (!l.online && !l.offlineMode) out.push('no network connection')
  if (l.hadPad && !l.pad) out.push('no controller')
  return out
}
