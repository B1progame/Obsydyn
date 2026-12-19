// Words and numbers of Obsydyn Wrapped in the app's language: the right plural of a unit (one hour, two hours, and for
// Polish also the "few" form), numbers with the language's separators, hours as "1,5 Std." and so on.
import { tr, locale } from './lang.svelte'

export type Kind = 'hour' | 'minute' | 'day' | 'trophy' | 'game' | 'session' | 'launcher'
const MANY: Record<Kind, string> = { hour: 'hours', minute: 'minutes', day: 'days', trophy: 'trophies', game: 'games', session: 'sessions', launcher: 'launchers' }

/** Which plural form a language uses for a whole number: one, few, many or other. */
export function pluralOf(n: number, lang: string): string {
  try { return new Intl.PluralRules(lang).select(Math.abs(n)) } catch { return n === 1 ? 'one' : 'other' }
}

/** "hour" or "hours" (or Polish "godziny") for a number. */
export function unit(kind: Kind, n: number): string {
  const c = pluralOf(n, locale())
  if (c === 'one') return tr(kind)
  if (c === 'few' || c === 'two') { const k = MANY[kind] + ' (few)'; const t = tr(k); return t === k ? tr(MANY[kind]) : t }
  return tr(MANY[kind])
}
/** A sentence with the noun in it, by plural form: one, other, and (Polish) few. The number itself is shown apart. */
export function tn(n: number, one: string, other: string, few?: string): string {
  const c = pluralOf(n, locale())
  return tr(c === 'one' ? one : (c === 'few' || c === 'two') && few ? few : other)
}
/** "3 hours". */
export const count = (n: number, kind: Kind) => `${fmt(n)} ${unit(kind, n)}`

const nf = new Map<string, Intl.NumberFormat>()
/** A number in the language's own way: 1.234 or 1,234, and one decimal at most. */
export function fmt(n: number, digits = 0): string {
  const key = locale() + digits
  let f = nf.get(key)
  if (!f) { try { f = new Intl.NumberFormat(locale(), { maximumFractionDigits: digits, minimumFractionDigits: 0 }) } catch { f = new Intl.NumberFormat('en', { maximumFractionDigits: digits }) } nf.set(key, f) }
  return f.format(n)
}

/** Seconds as a short length: "45 min", "2,5 h", "120 h"; never "0 min" for real play. */
export function hrs(s: number): string {
  if (s < 90) return '1 ' + tr('min')
  if (s < 3600) return Math.round(s / 60) + ' ' + tr('min')
  const h = s / 3600
  return fmt(h >= 100 ? Math.round(h) : Math.round(h * 10) / 10, h >= 100 ? 0 : 1) + ' ' + tr('h')
}

/** The big number of a length and its unit word: 379 hours, or 42 minutes when it is under two hours. */
export function bigTime(secs: number): { n: number; kind: 'hour' | 'minute' } {
  return secs >= 7200 ? { n: Math.round(secs / 3600), kind: 'hour' } : { n: Math.max(1, Math.round(secs / 60)), kind: 'minute' }
}

/** A clock time in the language's way: 21:05 or 9:05 PM. */
export const clock = (t: number) => new Date(t * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
/** An hour of the clock for the axis: 22:00 or 10 PM. */
export const hourLabel = (h: number) => new Date(2024, 0, 1, ((h % 24) + 24) % 24).toLocaleTimeString(locale(), { hour: 'numeric' })

/** "A, B and C" in the language's way. */
export function listOf(items: string[]): string {
  try { return new Intl.ListFormat(locale(), { style: 'long', type: 'conjunction' }).format(items) } catch { return items.join(', ') }
}
/** A name cut at a word for the places that only list it: long titles end in an ellipsis. */
export const cutName = (s: string, n = 26) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, '') + '…')
