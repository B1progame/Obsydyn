// A game round travels in the encrypted chat as an ordinary sentence. Behind it sits a marker made of
// characters nobody sees (kind and time in minutes, written in two zero-width characters between two
// invisible separators), so the website shows the plain sentence. No imports, so it is tested alone.

export type Tag = { kind: 'r' | 'y' | 'n'; min: number }
const KINDS = 'ryn'
const TAG = /\u2063([\u200b\u200c]{2,40})\u2063$/

export function tagOf(text: string): Tag | null {
  const m = TAG.exec(text)
  if (!m) return null
  const n = parseInt([...m[1]].map(c => (c === '\u200c' ? '1' : '0')).join(''), 2)
  const kind = KINDS[n % 4] as Tag['kind'] | undefined
  return kind ? { kind, min: Math.floor(n / 4) } : null
}
/** The sentence without its marker. */
export const plain = (text: string) => text.replace(TAG, '')
export const tagged = (text: string, kind: Tag['kind'], at: number) =>
  `${text}\u2063${[...(Math.round(at / 60000) * 4 + KINDS.indexOf(kind)).toString(2)].map(b => (b === '1' ? '\u200c' : '\u200b')).join('')}\u2063`

export type Round = { at: number; title: string }
export const LEAD = 5 * 60000
/** Kept: rounds that have not been over for an hour, one per time and game, soonest first. */
export function keep(list: Round[], now: number, add?: Round): Round[] {
  const all = add ? [...list.filter(r => r.at !== add.at || r.title !== add.title), add] : list
  return all.filter(r => r && typeof r.at === 'number' && r.at > now - 3600000).sort((a, b) => a.at - b.at).slice(0, 20)
}
/** The installed game an invitation names: the longest title found in the sentence. */
export function gameIn<T extends { title: string }>(text: string, games: T[]): T | undefined {
  const t = text.toLowerCase()
  return games.filter(g => g.title && t.includes(g.title.toLowerCase())).sort((a, b) => b.title.length - a.title.length)[0]
}
/** Whether one of my own later messages answered this invitation. */
export function answered(messages: { mine: boolean; text: string | null }[], min: number): 'y' | 'n' | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i], t = m.mine && m.text ? tagOf(m.text) : null
    if (t && t.min === min && t.kind !== 'r') return t.kind
  }
  return null
}
