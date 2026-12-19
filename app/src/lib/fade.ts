// Soft edges for scrolling areas: content fades out at the top and bottom, but only on the edge
// where more of it is hidden. Any element with the class `scroll` or `fade` gets it by itself
// (see app.css, `[data-fade]`); call initScrollFade() once and nothing else is needed per page.
// Opt out with the class `nofade`.
const SEL = '.scroll, .fade'
const SIZE = 44
// the empty room app.css adds below the last element of a fading area, so it can scroll clear of the fade
const ROOM = 72
const seen = new WeakSet<Element>()
const live = new Set<HTMLElement>()
let started = false

function measure(el: HTMLElement) {
  const room = el.hasAttribute('data-fade') ? ROOM : 0
  const over = el.scrollHeight - room - el.clientHeight > 2
  if (!over) { el.removeAttribute('data-fade'); el.style.removeProperty('--ft'); el.style.removeProperty('--fb'); return }
  const top = el.scrollTop, bottom = Math.max(0, el.scrollHeight - room - el.clientHeight - top)
  // the gradient grows from nothing over the first pixels scrolled, so it never pops in
  el.style.setProperty('--ft', Math.min(SIZE, Math.max(0, top - 2) * 1.5) + 'px')
  el.style.setProperty('--fb', Math.min(SIZE, Math.max(0, bottom - 2) * 1.5) + 'px')
  el.setAttribute('data-fade', '')
}

function track(el: HTMLElement) {
  if (seen.has(el)) return
  seen.add(el); live.add(el)
  el.addEventListener('scroll', () => measure(el), { passive: true })
  new ResizeObserver(() => measure(el)).observe(el)
  measure(el)
}

/** Call once after the app has mounted. */
export function initScrollFade() {
  if (started || typeof document === 'undefined') return
  started = true
  const scan = () => {
    document.querySelectorAll<HTMLElement>(SEL).forEach(e => { if (!e.classList.contains('nofade')) track(e) })
    for (const el of live) { if (!el.isConnected) live.delete(el); else measure(el) }
  }
  let raf = 0
  // new pages, new rows and loaded images change how much there is to scroll
  new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; scan() }) }).observe(document.body, { childList: true, subtree: true })
  document.addEventListener('load', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; scan() }) }, true)
  scan()
}
