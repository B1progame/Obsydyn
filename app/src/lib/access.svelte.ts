// Accessibility: colour-vision palettes, a spoken announcer for screen readers, and names and roles
// for everything the controller can focus. Obsydyn moves real DOM focus (nav.ts focusEl), so a screen
// reader (Narrator, Orca) reads the focused item; this makes sure each item has a name and a role.
import { pairs } from './Opt'

export const COLOR_MODES = pairs([
  ['off', 'Standard'], ['protanopia', 'Protanopia (red weak)'], ['deuteranopia', 'Deuteranopia (green weak)'], ['tritanopia', 'Tritanopia (blue weak)'],
])

let live: HTMLElement | null = null
/** Says something to a screen reader without moving focus. */
export function announce(text: string) {
  if (!live) return
  live.textContent = ''
  // a changed text is what makes the reader speak again
  setTimeout(() => { if (live) live.textContent = text }, 30)
}

/** The spoken name of a focusable item: its label, title, picture text or its own text. */
export function nameOf(el: HTMLElement): string {
  const a = el.getAttribute('aria-label') || el.getAttribute('title')
  if (a) return a
  const img = el.querySelector('img[alt]:not([alt=""])')?.getAttribute('alt')
  const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
  return t || img || ''
}

const NAMED = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA'])
function fix(root: ParentNode) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-f]')) {
    if (!NAMED.has(el.tagName) && !el.getAttribute('role')) { el.setAttribute('role', 'button'); if (el.tabIndex < 0) el.tabIndex = -1 }
    if (!el.getAttribute('aria-label') && !el.textContent?.trim() && !el.getAttribute('aria-labelledby')) {
      const n = nameOf(el)
      if (n) el.setAttribute('aria-label', n)
    }
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-ov]')) {
    if (!el.getAttribute('role')) el.setAttribute('role', 'dialog')
    if (el.getAttribute('role') === 'dialog') {
      el.setAttribute('aria-modal', 'true')
      if (!el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) {
        const h = el.querySelector<HTMLElement>('h1, h2, .title, .h1, .h2, .eyebrow, .lg-title')?.textContent?.trim()
        el.setAttribute('aria-label', h || 'Dialog')
      }
    }
  }
}

let started = false
export function initAccess() {
  if (started || typeof document === 'undefined') return
  started = true
  live = document.createElement('div')
  live.id = 'sr-live'
  live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite'); live.setAttribute('aria-atomic', 'true')
  live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap'
  document.body.appendChild(live)
  let queued = false
  const run = () => { queued = false; fix(document) }
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run) } }).observe(document.body, { childList: true, subtree: true })
  run()
  // when the window itself has no focus (a game in front, the phone remote), the focus change is spoken here
  window.addEventListener('obs-focus', e => { if (!document.hasFocus()) announce(nameOf((e as CustomEvent<HTMLElement>).detail)) })
}
