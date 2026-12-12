// One short sentence a day on the Home screen. Written for Obsydyn, so nobody is quoted.
import { tr } from './lang.svelte'
export const SENTENCES = [
  'Small steps still win the game.',
  'You have beaten every bad day so far.',
  'Take your time. The best worlds are explored slowly.',
  'Every expert once pressed the wrong button.',
  'Rest is part of the run.',
  'Today is a good day to try the hard level.',
  'Progress is progress, even one save point at a time.',
  'Be proud of how far you have come.',
  'A lost round is a lesson with a restart button.',
  'Do one thing today your future self will thank you for.',
  'Courage is pressing Start again.',
  'You do not need to be perfect to begin.',
  'Good things grow quietly.',
  'Play for the joy of it.',
  'The next try may be the one.',
  'Kindness is always in season.',
  'Breathe. Then go on.',
  'You are stronger than the boss fight in front of you.',
  'Finish something small today.',
  'Curiosity opens every locked door sooner or later.',
  'Your pace is the right pace.',
  'Great stories have hard chapters.',
  'Make room for a little wonder today.',
  'Practice looks boring until it looks like talent.',
  'Friends make every level better.',
  'Let today be lighter than yesterday.',
  'Nobody starts at level one hundred.',
  'What you repeat, you become.',
  'Leave the day better than you found it.',
  'It is fine to pause. The story waits for you.',
  'The path shows itself while you walk.',
  'Believe in the long game.',
  'Try once more, a little differently.',
  'Your best moments are still unplayed.',
  'A calm mind has the best aim.',
  'Start before you feel ready.',
]
// More sentences arrive from Obsydyn's own sentence list on the web, once a day. Every one that ever
// arrived is kept on this PC, so the collection grows and works offline too. Each entry holds the
// sentence in English and in the languages it has been written in.
export const FEED = 'https://raw.githubusercontent.com/B1progame/Obsydyn/master/feed/sentences.json'
type Entry = Record<string, string> & { en: string }
const KEY = 'obs_sentences', AT = 'obs_sentences_at'

function kept(): Entry[] {
  try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter(e => e && typeof e.en === 'string') : [] } catch { return [] }
}
let extra: Entry[] = typeof localStorage === 'undefined' ? [] : kept()

/** Fetches new sentences when the last look is a day old. Quietly does nothing offline. */
export async function refreshSentences(force = false) {
  const last = Number(localStorage.getItem(AT) || 0)
  if (!force && Date.now() - last < 86400000) return 0
  try {
    const r = await fetch(FEED, { cache: 'no-store' })
    if (!r.ok) return 0
    const j = await r.json()
    const got: Entry[] = (Array.isArray(j?.sentences) ? j.sentences : []).filter((e: any) => e && typeof e.en === 'string' && e.en.length < 200)
    const have = new Map(extra.map(e => [e.en, e]))
    let added = 0
    for (const e of got) {
      const clean: Entry = { en: e.en }
      for (const [k, v] of Object.entries(e)) if (/^[a-z]{2}$/.test(k) && typeof v === 'string' && v.length < 240) clean[k] = v
      if (!have.has(e.en) && !SENTENCES.includes(e.en)) added++
      have.set(e.en, clean)
    }
    extra = [...have.values()]
    localStorage.setItem(KEY, JSON.stringify(extra))
    localStorage.setItem(AT, String(Date.now()))
    return added
  } catch { return 0 }
}

/** How many sentences this PC knows. */
export const sentenceCount = () => SENTENCES.length + extra.filter(e => !SENTENCES.includes(e.en)).length

let turn = 0
/** The sentence for today, or another one at every start of the app, in the app's language. */
export function sentence(mode: string, now = new Date(), lang = 'en') {
  const all: Entry[] = [...SENTENCES.map(en => extra.find(e => e.en === en) ?? { en }), ...extra.filter(e => !SENTENCES.includes(e.en))]
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 86400000)
  if (mode === 'start' && !turn) turn = 1 + Math.floor(Math.random() * all.length)
  // a step of 7 walks through all of them before one repeats, unless the count is a multiple of 7
  const step = all.length % 7 ? 7 : 5
  const e = mode === 'start' ? all[(turn - 1) % all.length] : all[(day * step) % all.length]
  // the built-in ones are also in the app's language files, so tr() finds them there
  return e[lang] ?? tr(e.en)
}
