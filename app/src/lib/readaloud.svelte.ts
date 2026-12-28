// Read aloud: speaks what is selected, and a page's title and description when it opens. The web view's
// own voice where it has one, else the system voice (Linux). Moving on stops the old text at once.
import { app, pbool } from './state.svelte'
import { api } from './api'
import { nameOf } from './access.svelte'
import { tr } from './lang.svelte'
import { joinSpeech } from './couchcalc'

let timer: ReturnType<typeof setTimeout> | undefined
let intro = ''
let last: HTMLElement | null = null
let system = false

const on = () => pbool('read_aloud') && !app.running.length
const synth = () => (typeof speechSynthesis === 'undefined' ? null : speechSynthesis)
const lang = () => document.documentElement.lang || 'en'

export function hush() {
  clearTimeout(timer)
  synth()?.cancel()
  if (system) { system = false; api.say('', lang()).catch(() => {}) }
}

function speak(text: string) {
  if (!text) return
  const s = synth()
  if (s && s.getVoices().length) {
    const u = new SpeechSynthesisUtterance(text)
    u.lang = lang()
    const v = s.getVoices().find(v => v.lang.toLowerCase().startsWith(u.lang.slice(0, 2)) && v.localService)
    if (v) u.voice = v
    s.cancel(); s.speak(u)
  } else { system = true; api.say(text, lang()).catch(() => {}) }
}

/** The focused item as words: its label, and for a switch whether it is on. */
function words(el: HTMLElement | null): string {
  if (!el || el === document.body) return ''
  const own = el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || nameOf(el)
  const state = el.getAttribute('aria-checked')
  return joinSpeech([own, state === null ? '' : tr(state === 'true' ? 'On' : 'Off')])
}

function later(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => { const t = joinSpeech([intro, words(last)]); intro = ''; if (on()) speak(t) }, ms)
}

function moved(el: HTMLElement) {
  if (!on() || el === last) return
  hush(); last = el; later(220)
}

/** Title and description of the page or sheet in front; rows and buttons are spoken when selected. */
function pageText(): string {
  const sheets = [...document.querySelectorAll<HTMLElement>('[data-ov]')]
  const root = sheets.at(-1) ?? document.querySelector<HTMLElement>('section.page')
  if (!root) return ''
  const parts = [...root.querySelectorAll<HTMLElement>('h1, h2, .h1, .h2, .title, .lg-title, .lead, .note, .about, .lg-sub, .facts > span, p')]
    .filter(el => !el.closest('[data-f]') && el.offsetParent !== null)
    .filter((el, i, all) => !all.some(o => o !== el && o.contains(el)))
    .map(el => el.innerText)
  return joinSpeech(parts)
}

/** Call when another page, sheet or game page opened. */
export function pageOpened(): () => void {
  if (!on()) return () => {}
  const t = setTimeout(() => {
    hush(); intro = pageText()
    last = document.activeElement as HTMLElement | null
    later(30)
  }, 450)
  return () => clearTimeout(t)
}

let started = false
export function initReadAloud() {
  if (started || typeof window === 'undefined') return
  started = true
  synth()?.getVoices()
  window.addEventListener('obs-focus', e => moved((e as CustomEvent<HTMLElement>).detail))
  document.addEventListener('focusin', e => { const t = e.target as HTMLElement; if (t.matches?.('[data-f], button, input, select')) moved(t) })
  // a switch or a choice that was just changed says its new state
  window.addEventListener('click', () => { if (on()) { hush(); last = document.activeElement as HTMLElement | null; later(250) } else hush() })
}
