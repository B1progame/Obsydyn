// The app's language. English is written in the pages themselves; every other language is one file in
// src/lang with the English text as the key. The build wraps all visible text in tr() and tf()
// (tools/translate.js), so a page needs nothing special. Text without a translation stays English.
import found from 'virtual:languages'
import { sound } from './langrules.js'
import { pickLanguage } from './langpick'

/** How much of each file is done, and whether a native speaker still has to look at it. */
export const LANG_INFO: Record<string, { name: string; percent: number; machine: boolean }> = Object.fromEntries(found.map(l => [l.id, l]))
export const LANGS: [string, string][] = [['en', 'English'], ...found.map(l => [l.id, l.name] as [string, string])]
const files = import.meta.glob<Record<string, string>>('../lang/*.json', { import: 'default' })

type Pattern = { re: RegExp; out: string }
let cur = $state.raw<{ id: string; dict: Record<string, string> | null; patterns: Pattern[] }>({ id: 'en', dict: null, patterns: [] })
const seen = new Map<string, string>()

export async function setLanguage(id: string) {
  const load = files[`../lang/${id}.json`]
  const all = load ? await load().catch(() => null) : null
  // an empty text or one with other placeholders than the English is left out: English shows instead
  const dict = all ? Object.fromEntries(Object.entries(all).filter(([k, v]) => sound(k, v))) : null
  // texts with parts in them, "{0} games found": recognised when they arrive already put together
  const patterns = Object.entries(dict ?? {})
    .filter(([k]) => /\{\d\}/.test(k) && k.replace(/\{\d\}|[^A-Za-z]/g, '').length >= 4)
    .sort((a, b) => b[0].length - a[0].length)
    .map(([k, out]) => ({ re: new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '(.*?)') + '$'), out }))
  seen.clear()
  cur = { id: dict ? id : 'en', dict, patterns }
  document.documentElement.lang = cur.id
}

/** A text in the app's language. Anything that is not a known text comes back as it is. */
export function tr<T>(v: T): T {
  const { dict, patterns } = cur
  if (!dict || typeof v !== 'string') return v
  const hit = dict[v]
  if (hit !== undefined) return hit as T
  if (v.length < 4 || v.length > 400 || !/[a-z]{2}/.test(v)) return v
  let out = seen.get(v)
  if (out === undefined) {
    out = v
    for (const p of patterns) {
      const m = p.re.exec(v)
      if (m) { out = p.out.replace(/\{(\d)\}/g, (_, i) => tr(m[+i + 1] ?? '')); break }
    }
    if (seen.size > 3000) seen.clear()
    seen.set(v, out)
  }
  return out as T
}

/** A text with parts: tf('Playing for {0} min', 12). */
/** A name that must never be translated (an account, a person): `tr` and `tf` pass it through as it is. */
export const raw = (s: string): string => (s === null || s === undefined ? s : (new String(s) as unknown as string))

/** The list for Settings, with how much of each language is translated. */
export const LANG_CHOICES: [string, string][] = LANGS.map(([id, name]) => [id, raw(`${name} · ${LANG_INFO[id]?.percent ?? 100}%`)])

export function tf(key: string, ...parts: unknown[]): string {
  const text = cur.dict?.[key] ?? key
  return text.replace(/\{(\d)\}/g, (_, i) => { const p = parts[+i]; return p === null || p === undefined ? '' : String(tr(p)) }).replace(/([^.])\.\.(\s|$)/g, '$1.$2')
}

/** For dates and times: the app's language, with the region of this PC when it speaks that language. */
export const locale = () => (typeof navigator !== 'undefined' && navigator.language.startsWith(cur.id) ? navigator.language : cur.id === 'en' ? 'en-GB' : cur.id)
/** What a fresh install starts with: the PC's own language when Obsydyn speaks it. */
export const systemLang = () => pickLanguage(navigator.language || 'en', LANGS.map(x => x[0]))
