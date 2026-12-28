// One navigation model for keyboard, mouse and gamepad: move focus between [data-f] elements.
import { barFresh } from './gamebar.svelte'
import { app, closeOv, openOv, topOv, hasOv, pv, pbool } from './state.svelte'
import { rowsOf } from './navrows'
import { holdStep } from './holdpress'
import { help } from './help.svelte'
import { players, watchJoin } from './players.svelte'
import { indexMap, pressedMapped } from './remap'
import { watchSwitch } from './switcher.svelte'
import { remapState } from './padfx.svelte'
import { TABS } from './tabs'
import { padType } from './padkeys.svelte'
import { sfx } from './sfx'
import { api } from './api'
import { getPads, nativeFresh, padWake, startPadSource } from './padsrc.svelte'
import { notePads } from './hints.svelte'

type Dir = 'left' | 'right' | 'up' | 'down'
export const backHandlers: Record<string, () => void> = {}
let heldOut = false
export const tabHandlers: Record<string, (d: number) => void> = {}
let lastPointer = { x: -1, y: -1 }

function scope(): ParentNode {
  const ovs = [...document.querySelectorAll<HTMLElement>('[data-ov]')]
  return ovs.length ? ovs[ovs.length - 1] : document
}
const visible = (el: HTMLElement) => {
  if (el.closest('[inert]')) return false
  // what a closed "Details" holds is not on the screen, whatever its rectangle says
  if (el.closest('details:not([open])') && el.tagName !== 'SUMMARY') return false
  const r = el.getBoundingClientRect()
  return r.width > 2 && r.height > 2 && getComputedStyle(el).visibility !== 'hidden'
}
// a disabled button cannot take the selection: counting it would leave the controller with nothing selected
const items = () => [...scope().querySelectorAll<HTMLElement>('[data-f]')].filter(e => visible(e) && !e.matches(':disabled'))

const kscale = () => { const st = document.querySelector('.stage') as HTMLElement | null; return st ? st.getBoundingClientRect().width / 1920 || 1 : 1 }

/** The list this element scrolls in: marked `.scroll`, or a panel that in fact scrolls at this screen and text size. */
function scroller(el: HTMLElement): HTMLElement | null {
  for (let e: HTMLElement | null = el.parentElement; e && e !== document.body; e = e.parentElement) {
    if (e.classList.contains('scroll')) return e
    if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return e
  }
  return null
}

/** A sideways strip (`.scroll-x`, the Library filters) follows the focus too, with room for the glow and its faded ends. */
function revealX(el: HTMLElement) {
  const sc = el.closest<HTMLElement>('.scroll-x')
  if (!sc) return
  const er = el.getBoundingClientRect(), sr = sc.getBoundingClientRect(), k = kscale(), m = 64 * k
  if (er.left < sr.left + m) sc.scrollTo({ left: sc.scrollLeft + (er.left - sr.left - m) / k, behavior: 'smooth' })
  else if (er.right > sr.right - m) sc.scrollTo({ left: sc.scrollLeft + (er.right - sr.right + m) / k, behavior: 'smooth' })
}

/** Scroll only the nearest scroll container, never the page or the scaled stage. */
function reveal(el: HTMLElement) {
  const sc = scroller(el)
  if (!sc) return
  const er = el.getBoundingClientRect(), sr = sc.getBoundingClientRect(), k = kscale(), m = 90 * k
  // a list that runs under the floating top bar (the game page) keeps its items clear of the bar and its fade
  const bar = document.querySelector<HTMLElement>('[data-top]')?.getBoundingClientRect().bottom ?? 0
  const mt = Math.max(m, bar > sr.top ? bar - sr.top + 70 * k : 0)
  // the first rows go all the way up (their heading shows) and the last rows all the way down (room below them)
  const y = sc.scrollTop + (er.top - sr.top) / k, from_end = sc.scrollHeight - (y + er.height / k)
  if (y < 260 && sc.scrollTop > 0) { sc.scrollTo({ top: 0, behavior: 'smooth' }); return }
  if (from_end < 260 && sc.scrollTop < sc.scrollHeight - sc.clientHeight - 2 && er.bottom > sr.bottom - m * 1.6) { sc.scrollTo({ top: sc.scrollHeight, behavior: 'smooth' }); return }
  if (er.top < sr.top + mt) sc.scrollTo({ top: sc.scrollTop + (er.top - sr.top - mt) / k, behavior: 'smooth' })
  else if (er.bottom > sr.bottom - m) sc.scrollTo({ top: sc.scrollTop + (er.bottom - sr.bottom + m) / k, behavior: 'smooth' })
}

export function focusEl(el: HTMLElement | null | undefined) {
  if (!el) return
  el.focus({ preventScroll: true })
  reveal(el)
  revealX(el)
  // also tell listeners when the window itself has no focus, so focus-driven layouts still follow
  window.dispatchEvent(new CustomEvent('obs-focus', { detail: el }))
}

export function focusFirst(sel?: string) {
  const l = items()
  focusEl((sel && l.find(e => e.matches(sel))) || l.find(e => e.hasAttribute('data-default')) || l.find(e => !e.closest('[data-top]')) || l[0])
}

function current(): HTMLElement | null {
  const a = document.activeElement as HTMLElement | null
  return a && a.hasAttribute('data-f') && visible(a) && scope().contains(a) ? a : null
}

// ---- row based movement ----
// Items are grouped into visual rows (per column). Left and right walk along a row, up and down jump to the
// neighbouring row and land on its [data-entry] item if it has one, otherwise on the item closest in x.
type It = { el: HTMLElement; r: DOMRect; cx: number; cy: number; col: string }
const colOf = (el: HTMLElement) => el.closest<HTMLElement>('[data-col]')?.dataset.col ?? ''

/** Home and End: the first or last item of the row that has focus. */
function edge(end: boolean) {
  const cur = current()
  if (!cur) return
  const list = items().map(el => { const r = el.getBoundingClientRect(); return { el, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, col: colOf(el) } })
  const me = list.find(i => i.el === cur)
  if (!me) return
  const row = rowsOf(list.filter(i => i.col === me.col)).find(r => r.its.includes(me))
  const t = row && row.its[end ? row.its.length - 1 : 0]
  if (t && t.el !== cur) focusEl(t.el)
}

export function move(dir: Dir) {
  const els = items()
  if (!els.length) return
  const cur = current()
  if (!cur) { focusFirst(); return }
  if ((dir === 'left' || dir === 'right') && cur.hasAttribute('data-adj')) {
    cur.dispatchEvent(new CustomEvent('adjust', { detail: dir === 'right' ? 1 : -1 }))
    return
  }
  const upTo = dir === 'up' ? cur.getAttribute('data-up') : null
  if (upTo) { const t = els.find(e => e.matches(upTo)); if (t) { focusEl(t); return } }
  let all: It[] = els.map(el => { const r = el.getBoundingClientRect(); return { el, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, col: colOf(el) } })
  // What a page has scrolled up under the floating top bar is not beside the bar: without this, Left and
  // Right along the bar jumped into the page and its last buttons could not be reached.
  const under = document.querySelector<HTMLElement>('[data-top]')?.getBoundingClientRect().bottom
  if (under && scope() === document) {
    const own = scroller(cur)
    all = all.filter(i => i.el === cur || i.el.closest('[data-top]') || i.r.top >= under - 4 || (!!own && own.contains(i.el)) || !scroller(i.el))
  }
  const me = all.find(i => i.el === cur)!
  // a list that scrolls has things floating over it (the top bar, Home's game row). While it is still
  // scrolling, its rows pass right under them and would be taken for the same row. So up and down stay
  // inside the list, and only leave it when nothing is left above or below in it.
  const box = dir === 'up' || dir === 'down' ? scroller(cur) : null
  // outside a list, only what is on the screen counts: rows a list scrolled out of view are not "above"
  const onScreen = (i: It) => i.r.top >= -2 && i.r.bottom <= window.innerHeight + 2
  const inBox = (i: It) => (box ? box.contains(i.el) : onScreen(i))
  const page = dir === 'up' || dir === 'down' ? all.filter(i => inBox(i) || i === me) : all
  const same = page.filter(i => i.col === me.col)
  const rows = rowsOf(same)
  const ri = rows.findIndex(r => r.its.includes(me))
  const row = rows[ri]

  if (dir === 'left' || dir === 'right') {
    const i = row.its.indexOf(me) + (dir === 'right' ? 1 : -1)
    if (i >= 0 && i < row.its.length) { focusEl(row.its[i].el); return }
    // leave the column: nearest item by height in the other column
    const side = all.filter(o => o.col !== me.col && (dir === 'right' ? o.cx > me.cx : o.cx < me.cx))
    if (!side.length) return
    const near = side.reduce((b, o) => (Math.abs(o.cy - me.cy) < Math.abs(b.cy - me.cy) ? o : b))
    // a column with its own way in (the open tab of a rail) is entered there, so coming back changes nothing
    focusEl((side.find(o => o.col && o.col === near.col && o.el.hasAttribute('data-entry')) ?? near).el)
    return
  }
  const target = rows[ri + (dir === 'down' ? 1 : -1)]
  if (!target) {
    // nothing further in this column: hop to the closest item above or below in another column
    // (the top bar counts again here: it is what lies above the page)
    const beyond = all.filter(o => (o.col !== me.col || !inBox(o)) && (inBox(o) || onScreen(o)) && (dir === 'down' ? o.cy > me.r.bottom - 4 : o.cy < me.r.top + 4))
    // the last row of a list that is to be stayed in (the right side of Settings): Down ends here
    if (dir === 'down' && cur.closest('[data-stay]')) return
    if (beyond.length) focusEl(beyond.reduce((b, o) => (Math.abs(o.cy - me.cy) + Math.abs(o.cx - me.cx) * 0.4 < Math.abs(b.cy - me.cy) + Math.abs(b.cx - me.cx) * 0.4 ? o : b)).el)
    return
  }
  const entry = target.its.find(i => i.el.hasAttribute('data-entry'))
  focusEl((entry ?? target.its.reduce((b, o) => (Math.abs(o.cx - me.cx) < Math.abs(b.cx - me.cx) ? o : b))).el)
}

// remember what had focus so a page can hand focus back when it closes
let lastKey = ''
const keyOf = (el: HTMLElement) => (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40) + '|' + el.className.split(' ')[0]
export const lastFocusKey = () => { const a = document.activeElement as HTMLElement | null; return a && a.hasAttribute('data-f') ? keyOf(a) : lastKey }
export function focusKey(key: string) {
  const el = items().find(e => keyOf(e) === key)
  if (el) focusEl(el); else focusFirst()
}

export function goBack() {
  sfx('back')
  const top = topOv()
  // a text question lies over everything, also over a page that has its own step back
  if (backHandlers.asktext) { backHandlers.asktext(); return }
  if (top) { (backHandlers[top] ?? (() => closeOv(top)))(); return }
  // a view inside a page (the screenshot viewer) closes before the page
  if (backHandlers._page) { backHandlers._page(); return }
  if (app.detailFor) { app.detailFor = null; return }
  if (app.tab !== 'home') setTab('home')
}

/** Esc: back where there is somewhere to go back to; on the Home screen itself it opens the control center */
function escape() {
  const atHome = !topOv() && !backHandlers._page && !app.detailFor && app.tab === 'home'
  if (atHome) { sfx('back'); toggleControl() } else goBack()
}

export function setTab(id: (typeof TABS)[number]['id']) {
  app.detailFor = null
  app.tab = id
  setTimeout(() => focusFirst(), 60)
}
/** a screen can claim the shoulder buttons while focus is inside it (the Library uses them to switch filters) */
/** `over`: the claim is by something inside an overlay (the chat's sticker and effect pickers) */
export const shoulderHook: { fn?: (d: number) => boolean; over?: boolean } = {}
export function stepTab(d: number) {
  if (app.ov.length && !shoulderHook.over) return
  if (shoulderHook.fn?.(d) || app.ov.length) return
  const i = TABS.findIndex(t => t.id === app.tab)
  const n = Math.max(0, Math.min(TABS.length - 1, i + d))
  if (n !== i) setTab(TABS[n].id)
}

function activate() {
  const c = current() ?? (document.activeElement as HTMLElement)
  if (c && c.hasAttribute('data-f')) { if (app.input !== 'pad' || !padType(c)) c.click() }
}
function options() {
  const c = current()
  if (c) c.dispatchEvent(new CustomEvent('options', { bubbles: true }))
}

export function openFind() { app.findText = ''; openOv('find') }
/** The Home button: with a game running it opens the control center, otherwise it returns to the Home screen. */
export function goHome() {
  // Obsydyn's browser open: the Home button closes it first
  api.webClose().catch(() => {})
  // the lock of a child's time stays: only a code or a parent opens it
  if (hasOv('kidlock')) return
  if (app.ov.some(o => ['startup', 'who', 'padfull'].includes(o)) || app.intro) return
  if (app.running.length) { toggleControl(); return }
  while (app.ov.length) closeOv(app.ov[app.ov.length - 1])
  app.detailFor = null
  setTab('home')
}
export function toggleControl() { hasOv('control') ? closeOv('control') : openOv('control') }

/**
 * While Steam runs, its desktop layout turns the controller into a keyboard and mouse for every window that
 * isn't a Steam game: the D-pad types arrow keys, A types Enter, B types Escape, the right stick moves the
 * mouse, the triggers click. Obsydyn reads the controller itself, so every press would count twice (A opens a
 * panel and the Enter right behind it closes it again). Keys, wheel and mouse that arrive while a controller
 * button or stick is in use, or just after, are those copies and are dropped.
 */
let padUntil = 0
// Steam's key can arrive before the next frame has read the pad, so a button held right now counts too
const padBusy = () => performance.now() < padUntil || getPads().some(p => p.buttons.some((x, i) => i < 18 && x.pressed))
const fromPad = (e: Event) => { if (!e.isTrusted || !padBusy()) return false; e.preventDefault(); e.stopImmediatePropagation(); return true }

export function initNav() {
  startPadSource()
  import('./touchpad.svelte').then(m => m.initTouchpad(move))
  for (const t of ['pointerdown', 'pointerup', 'click', 'contextmenu', 'auxclick'] as const)
    window.addEventListener(t, e => { if ((e as PointerEvent).pointerType !== 'touch') fromPad(e) }, { capture: true })
  document.addEventListener('focusin', e => { const t = e.target as HTMLElement; if (t.hasAttribute?.('data-f')) lastKey = keyOf(t) }, true)
  window.addEventListener('keydown', e => {
    if (fromPad(e)) return
    if (e.ctrlKey || e.metaKey || e.altKey) { if ((e.key === 'k' || e.key === 'K') && (e.ctrlKey || e.metaKey)) { e.preventDefault(); openFind() } return }
    app.input = 'kbd'
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement
    const k = e.key
    if (typing) {
      if (k === 'Escape') { (e.target as HTMLElement).blur(); e.preventDefault(); goBack() }
      else if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); (e.target as HTMLElement).blur(); move(k === 'ArrowDown' ? 'down' : 'up') }
      return
    }
    if (document.body.dataset.noKeys) return
    // Wrapped: one press goes one scene back, holding Back leaves it, and the repeats go no further
    if (!e.repeat) heldOut = false
    else if (k === 'Escape' || k === 'Backspace') {
      if (topOv() === 'wrapped') { heldOut = true; closeOv('wrapped') }
      if (heldOut) { e.preventDefault(); return }
    }
    const map: Record<string, () => void> = {
      ArrowLeft: () => move('left'), ArrowRight: () => move('right'), ArrowUp: () => move('up'), ArrowDown: () => move('down'),
      Home: () => edge(false), End: () => edge(true), Enter: activate, ' ': activate, Escape: escape, Backspace: goBack,
      q: () => stepTab(-1), Q: () => stepTab(-1), e: () => stepTab(1), E: () => stepTab(1), PageUp: () => stepTab(-1), PageDown: () => stepTab(1),
      '/': openFind, c: toggleControl, C: toggleControl, o: options, O: options,
    }
    const fn = map[k]
    if (fn) { e.preventDefault(); fn() }
    else if (k.length === 1 && /\S/.test(k) && !app.ov.length) { openFind(); app.findText = k; e.preventDefault() }
  })
  window.addEventListener('pointermove', e => {
    if (padBusy()) { lastPointer = { x: e.clientX, y: e.clientY }; return }
    if (Math.abs(e.clientX - lastPointer.x) + Math.abs(e.clientY - lastPointer.y) < 3) return
    lastPointer = { x: e.clientX, y: e.clientY }
    app.input = 'mouse'
    const el = (e.target as HTMLElement | null)?.closest?.('[data-f]') as HTMLElement | null
    // rows whose focused item grows (Home's game row) only highlight on hover: focusing there would
    // push the other tiles away under the pointer, and the selection would jump from tile to tile
    if (el?.closest('[data-nohover]')) return
    if (el && el !== document.activeElement && scope().contains(el) && !(document.activeElement instanceof HTMLInputElement)) el.focus({ preventScroll: true })
  })
  // mouse wheel: scrolls a list that can scroll; where nothing scrolls it steps like the D-pad
  // (Home's row down to the game page), one step per notch, not a burst
  let wheelAt = 0
  window.addEventListener('wheel', e => {
    if (fromPad(e) || e.ctrlKey || document.body.dataset.noKeys) return
    const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : 0, dx = dy ? 0 : e.deltaX
    if (!dy && !dx) return
    let inList: HTMLElement | null = null
    for (let el = e.target as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el)
      const tall = dy && /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1
      if (tall && (dy > 0 ? el.scrollTop + el.clientHeight < el.scrollHeight - 1 : el.scrollTop > 0)) return
      if (tall && !inList) inList = el
      if (dx && /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) return
    }
    e.preventDefault()
    // at the end of a list that scrolls, the wheel stops there: stepping the focus would scroll back to
    // wherever the focus was left (often the top). Going up past the top still leaves the list.
    if (inList && dy > 0) return
    const now = performance.now()
    if (now - wheelAt < 220) return
    wheelAt = now
    app.input = 'mouse'
    // at the top of a list: the focus may still sit far below (where it was before the wheel scrolled up);
    // stepping up from there would scroll the list all the way back down. Take the top item instead.
    if (inList && dy < 0) {
      const lr = inList.getBoundingClientRect(), a = document.activeElement as HTMLElement | null
      const ar = a && inList.contains(a) ? a.getBoundingClientRect() : null
      if (!ar || ar.top < lr.top - 2 || ar.bottom > lr.bottom + 2) {
        const top = [...inList.querySelectorAll<HTMLElement>('[data-f]')].filter(visible).find(e => e.getBoundingClientRect().top >= lr.top - 2)
        if (top && top !== a) { top.focus({ preventScroll: true }); return }
      }
    }
    move(dy > 0 ? 'down' : dy < 0 ? 'up' : dx > 0 ? 'right' : 'left')
  }, { passive: false })
  // gamepad
  const held: Record<string, { t: number; n: number; el?: unknown }> = {}
  let stickOn = false, flicked = false, last = performance.now()
  let yHold: { t: number; shown: boolean } | null = null
  // The pad in use is the one whose buttons were pressed last: virtual or extra devices (wheels,
  // Steam Input or DS4Windows copies, pads without the standard layout) never take over by sitting there.
  let active = -1
  // An axis only counts once it has been seen near the middle: a real stick rests there, while a
  // phantom axis (a trigger, a hat, a virtual or broken device) that sits at one end never does.
  // An axis frozen off centre for 6 s is treated as stuck until it comes back to the middle.
  const live: Record<number, boolean[]> = {}
  const stuck: Record<number, { v: number; since: number; dead: boolean }[]> = {}
  const forget = (i: number) => { delete live[i]; delete stuck[i] }
  window.addEventListener('gamepadconnected', e => forget((e as GamepadEvent).gamepad.index))
  window.addEventListener('gamepaddisconnected', e => { const i = (e as GamepadEvent).gamepad.index; forget(i); if (active === i) active = -1 })
  const watchAxes = (p: Gamepad, now: number) => {
    const lv = (live[p.index] ??= []), st = (stuck[p.index] ??= [])
    p.axes.forEach((v, i) => {
      const a = (st[i] ??= { v, since: now, dead: false })
      if (Math.abs(v) < 0.25) { lv[i] = true; a.dead = false }
      if (Math.abs(v - a.v) > 0.004) { a.v = v; a.since = now }
      else if (Math.abs(v) > 0.5 && now - a.since > 6000) a.dead = true
    })
  }
  // the press that opened the "who is playing" card must not also act inside the launcher
  let joinOpened = false
  const pick = () => {
    const now = performance.now()
    // every controller from every source (the web view's and the native reader's), one entry per physical pad
    const l: Gamepad[] = getPads()
    for (const p of l) {
      watchAxes(p, now)
      // the pad in use: the last one with a button pressed or a working stick pushed
      if (p.buttons.some(x => x.pressed) || p.axes.some((_, i) => i < 4 && Math.abs(axis(p, i)) > 0.6)) active = p.index
    }
    // a second controller that presses A or Start on Home is asked who it is (see players.svelte.ts)
    if (watchJoin(l)) joinOpened = true
    // while one is being asked, only that controller is heard; a controller that joined as another player does not steer the launcher
    if (players.joining >= 0) { const j = l.find(p => p.index === players.joining); if (j) return j }
    const mine = l.filter(p => !players.seats.some(s => s.pad === p.index))
    const pool = mine.length ? mine : l
    return pool.find(p => p.index === active) ?? pool.find(p => p.mapping === 'standard') ?? pool[0]
  }
  /** An axis's position, or 0 while it is not a working stick axis or is inside the dead zone. */
  const axis = (pad: Gamepad, i: number) => {
    if (!live[pad.index]?.[i] || stuck[pad.index]?.[i]?.dead) return 0
    const v = pad.axes[i] ?? 0
    return Math.abs(v) < 0.2 ? 0 : v
  }
  // the focused control fills while A is held
  let holding: HTMLElement | null = null
  const holdMark = (ms: number) => {
    holding?.classList.remove('holding'); holding = null
    const el = ms ? (document.activeElement as HTMLElement | null) : null
    if (el && el !== document.body) { el.style.setProperty('--hold', ms + 'ms'); el.classList.add('holding'); holding = el }
  }
  const acts: Record<string, () => void> = {
    left: () => move('left'), right: () => move('right'), up: () => move('up'), down: () => move('down'),
    a: activate, b: goBack, x: () => window.dispatchEvent(new Event('obs-pad-x')), y: options,
    lb: () => stepTab(-1), rb: () => stepTab(1), guide: goHomeOrControl, start: () => openFind(), select: () => openFind(),
  }
  // The selection is never lost for a controller: a page changed from a list, a button that removed itself or a
  // sheet whose opener is gone leaves nothing selected, and A would do nothing. After a moment it is put back.
  let lostAt = 0
  const keepFocus = (t: number) => {
    if (app.input !== 'pad' || current() || (document.activeElement as HTMLElement | null)?.matches?.('input, textarea, select')) { lostAt = 0; return }
    if (!lostAt) lostAt = t
    else if (t - lostAt > 450) { lostAt = 0; focusFirst() }
  }
  // another program is in front (a browser, a game started elsewhere): the web view still hears the controller. The
  // page's own focus is not enough to know, so the window is asked, only while a controller is there.
  let away = false, askedAt = 0
  const askFront = (t: number) => {
    // the page's own word is not enough: started behind another program, the web view still says it has the focus
    if (askedAt && t - askedAt < 300) return
    askedAt = t
    api.inFront().then(f => { away = !f }).catch(() => { away = false })
  }
  window.addEventListener('blur', () => { askedAt = 0; askFront(performance.now()) })
  // a game has the screen: its presses are not Obsydyn's, although the web view still hears the controller behind it.
  // The native reader only speaks while Obsydyn is in front, or its bar lies over the game.
  const inGame = () => (away || (app.running.length > 0 && !document.hasFocus())) && document.documentElement.dataset.bar === undefined && !nativeFresh()
  let wasInGame = false
  let seenAt = 0
  const padSeen = () => { if (performance.now() - seenAt < 2000) return true; return false }
  const loop = (t: number) => {
    const dt = Math.min(64, t - last); last = t
    const pad = pick()
    if (pad) { seenAt = performance.now(); notePads(getPads()) }
    if (pad) askFront(t)
    const playing = !!pad && inGame()
    // coming back from a game (or its bar opens): the web view still shows the buttons as they were when it lost the screen
    const back = wasInGame && !playing
    wasInGame = playing
    if (pad && !playing && !app.padTest && !app.intro && !document.body.dataset.noPad) {
      // the person's own layout for Obsydyn's screens (a running remap for games already did it)
      const lg = pressedMapped(pad, indexMap(remapState.feeding ? '' : pv('remap')))
      const b = (i: number) => lg[i]
      const x = axis(pad, 0), y = axis(pad, 1)
      const mag = Math.hypot(x, y)
      let sd = ''
      if (mag > (stickOn ? 0.35 : 0.62)) { stickOn = true; sd = Math.abs(x) > Math.abs(y) ? (x < 0 ? 'left' : 'right') : (y < 0 ? 'up' : 'down') } else stickOn = false
      const st: Record<string, boolean> = {
        left: b(14) || sd === 'left', right: b(15) || sd === 'right', up: b(12) || sd === 'up', down: b(13) || sd === 'down',
        // the PlayStation touchpad pressed down selects, like A
        a: b(0) || b(17), b: b(1), x: b(2), y: b(3), lb: b(4), rb: b(5), select: b(8), start: b(9), guide: b(16),
      }
      if (Object.values(st).some(Boolean)) app.input = 'pad'
      // both shoulder buttons held: the quick player switch (switcher.svelte.ts)
      watchSwitch(st.lb, st.rb, t)
      // in use: any button, or a stick or trigger off its rest (Steam's mouse is the right stick)
      if (pad.buttons.some((x, i) => i < 18 && x.value > 0.15) || [0, 1, 2, 3].some(i => Math.abs(axis(pad, i)) > 0.2)) padUntil = performance.now() + 250
      // Y held for a moment shows what the buttons do on this screen; a short press is still "options",
      // done when the button is let go (only while the help is turned on in the settings)
      if (pbool('help_hold', true)) {
        if (st.y) {
          if (!yHold) yHold = { t, shown: false }
          else if (!yHold.shown && t - yHold.t > 550) { yHold.shown = true; help.show = true }
        } else if (yHold) { const was = yHold; yHold = null; if (was.shown) help.show = false; else acts.y?.() }
        st.y = false
      } else if (yHold) { yHold = null; help.show = false }
      if (joinOpened || back) { joinOpened = false; for (const k of Object.keys(st)) if (st[k]) held[k] = { t, n: k === 'a' ? 1 : 0 } } // that press is used up, holding it confirms nothing
      for (const k of Object.keys(st)) {
        if (!st[k]) { delete held[k]; if (k === 'a') holdMark(0); continue }
        const h = held[k]
        // "hold instead of press" (per profile): confirm only once A has been held that long
        const hold = k === 'a' ? Number(pv('hold_ms', '0')) || 0 : 0
        if (!h) { held[k] = { t, n: 0, el: document.activeElement }; if (hold) holdMark(hold); else acts[k]?.(); continue }
        const step = hold ? holdStep(h, t, hold, document.activeElement) : 'wait'
        if (step === 'restart') holdMark(hold)
        else if (step === 'fire') { holdMark(0); acts[k]?.() }
        if (k === 'b' && topOv() === 'wrapped' && t - h.t > 500) closeOv('wrapped')
        if (['left', 'right', 'up', 'down'].includes(k) && t - h.t > (h.n === 0 ? 420 : Math.max(70, 150 - h.n * 12))) { h.t = t; h.n++; acts[k]?.() }
      }
      keepFocus(t)
      // a flick of the right stick to the side shakes the snow off
      const rx = axis(pad, 2)
      if (Math.abs(rx) > 0.75 && !flicked) { flicked = true; window.dispatchEvent(new CustomEvent('obs-shake', { detail: Math.sign(rx) })) }
      else if (Math.abs(rx) < 0.3) flicked = false
      // right stick scrolls the list under the focus
      const ry = axis(pad, 3)
      if (Math.abs(ry) > 0.3) {
        // the list under the focus; where that one has nothing to scroll (the category list in Settings),
        // the long list of the same screen, never one of the page lying behind it
        const tall = (e?: HTMLElement | null) => !!e && e.scrollHeight > e.clientHeight + 1
        let sc = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.scroll, .catscroll')
        if (!tall(sc)) sc = [...scope().querySelectorAll<HTMLElement>('.scroll')].find(tall)
        sc?.scrollBy({ top: ry * dt * 1.4 })
        app.input = 'pad'
      }
    } else { holdMark(0); for (const k of Object.keys(held)) delete held[k] }
    // with no controller seen, look five times a second instead of every frame (a first press is still noticed within 200 ms)
    if (pad || padSeen()) requestAnimationFrame(loop)
    else sleeping = setTimeout(() => { sleeping = 0; requestAnimationFrame(loop) }, 200)
  }
  // a press from the native reader wakes a loop that is waiting for a first press at once
  let sleeping = 0
  padWake.fn = () => { if (sleeping) { clearTimeout(sleeping); sleeping = 0; requestAnimationFrame(loop) } }
  requestAnimationFrame(loop)
}

// the press that brings a disconnected pad back (PadFull.svelte) must not open anything over the start
function goHomeOrControl() { if (barFresh() || hasOv('padfull') || (app.launching && !app.running.length)) return; app.running.length ? toggleControl() : hasOv('control') ? closeOv('control') : openOv('control') }
