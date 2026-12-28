(() => {
  // Controller navigation inside a page of Obsydyn's browser (main frame only). Two modes:
  //  - TV (window.__obsTv): YouTube's TV view is built for a remote. The pad becomes a remote: the
  //    d-pad and left stick send arrow keys, A Enter, B Escape, the right stick a mouse, X play/pause, LB/RB rewind/fast
  //    forward, Y the search. The TV view's own focus handling does the rest.
  //  - everything else: a small spatial navigation. The d-pad moves focus to the nearest link or
  //    button in that direction, with a visible ring, and A presses it. The left stick still moves the
  //    pointer (L3 switches it), so sites that want the mouse stay usable.
  // Web games keep the controller for themselves. The bar's own poll (web_bar.js) handles the bar,
  // View, Start and the pointer; the two meet through the window.__obs* hooks below.
  if (window.top !== window || window.__obsNav || window.__obsMode === 'game') return
  const tv = !!window.__obsTv
  let ptrOn = !tv, ringOn = false
  window.__obsNav = true
  window.__obsPtr = () => ptrOn

  // ---- keys ------------------------------------------------------------------------------------
  const KEYS = {
    up: ['ArrowUp', 38], down: ['ArrowDown', 40], left: ['ArrowLeft', 37], right: ['ArrowRight', 39],
    enter: ['Enter', 13], esc: ['Escape', 27], play: ['MediaPlayPause', 179], ff: ['MediaFastForward', 417], rw: ['MediaRewind', 412],
  }
  const press = name => {
    const [key, kc] = KEYS[name]
    const t = document.activeElement || document.body || document.documentElement
    const code = key === 'Enter' ? 'Enter' : key === 'Escape' ? 'Escape' : key
    for (const type of ['keydown', 'keyup']) {
      const e = new KeyboardEvent(type, { key, code, keyCode: kc, which: kc, bubbles: true, cancelable: true, composed: true, view: window })
      // the constructor leaves these at 0 in some engines
      if (e.keyCode !== kc) { try { Object.defineProperty(e, 'keyCode', { get: () => kc }); Object.defineProperty(e, 'which', { get: () => kc }) } catch (x) {} }
      t.dispatchEvent(e)
    }
  }

  // ---- spatial navigation (everything but the TV view) ----------------------------------------
  const FOCUSABLE = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[tabindex],[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=switch],[onclick]'
  const visible = (e, r) => {
    if (r.width < 6 || r.height < 6 || e.disabled) return false
    if (r.bottom < -400 || r.top > innerHeight + 400 || r.right < -200 || r.left > innerWidth + 200) return false
    const cs = getComputedStyle(e)
    return cs.visibility !== 'hidden' && cs.display !== 'none' && cs.pointerEvents !== 'none' && +cs.opacity > 0.05
  }
  const cands = () => {
    const out = []
    for (const e of document.querySelectorAll(FOCUSABLE)) {
      if (e.tabIndex < 0 && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA|SUMMARY)$/.test(e.tagName) && !e.hasAttribute('onclick') && !e.getAttribute('role')) continue
      const r = e.getBoundingClientRect()
      if (visible(e, r)) out.push({ e, r })
    }
    // an element inside another candidate is the outer one's business: keep the innermost control only
    return out.filter(a => !out.some(b => b !== a && a.e.contains(b.e) && a.e.tagName !== 'A' && a.e.tagName !== 'BUTTON'))
  }
  const cur = () => {
    const a = document.activeElement
    return a && a !== document.body && a !== document.documentElement ? a : null
  }
  const center = r => [(r.left + r.right) / 2, (r.top + r.bottom) / 2]
  function move(dir) {
    const list = cands()
    if (!list.length) return false
    const from = cur()
    let o
    if (from && from.isConnected) {
      const r = from.getBoundingClientRect()
      o = r.width ? r : null
    }
    if (!o) {
      // nothing focused yet: start with the control nearest to the middle of the view
      const mx = innerWidth / 2, my = innerHeight / 2
      let best = null, bd = 1e12
      for (const c of list) { const [x, y] = center(c.r); const d = (x - mx) ** 2 + (y - my) ** 2; if (d < bd) { bd = d; best = c } }
      return best ? (focus(best.e), true) : false
    }
    const [ox, oy] = center(o)
    let best = null, bs = 1e12
    for (const c of list) {
      if (c.e === from || from && (from.contains(c.e) || c.e.contains(from))) continue
      const [x, y] = center(c.r)
      const dx = x - ox, dy = y - oy
      // must lie in the direction, judged on the nearest edges so wide neighbours count
      const ahead = dir === 'right' ? c.r.left - o.right + 12 : dir === 'left' ? o.left - c.r.right + 12 : dir === 'down' ? c.r.top - o.bottom + 12 : o.top - c.r.bottom + 12
      const main = dir === 'left' || dir === 'right' ? Math.abs(dx) : Math.abs(dy)
      if (ahead < 0 || (dir === 'left' ? dx >= 0 : dir === 'right' ? dx <= 0 : dir === 'up' ? dy >= 0 : dy <= 0)) continue
      const side = dir === 'left' || dir === 'right' ? Math.abs(dy) : Math.abs(dx)
      // overlap on the other axis is what makes a neighbour a neighbour
      const ov = dir === 'left' || dir === 'right' ? Math.min(o.bottom, c.r.bottom) - Math.max(o.top, c.r.top) : Math.min(o.right, c.r.right) - Math.max(o.left, c.r.left)
      const s = main + side * (ov > 0 ? 1.2 : 4)
      if (s < bs) { bs = s; best = c }
    }
    if (best) { focus(best.e); return true }
    // nothing further that way: the page scrolls, and new controls may come into reach
    if (dir === 'down' || dir === 'up') { scrollBy({ top: (dir === 'down' ? 1 : -1) * innerHeight * 0.6, behavior: 'smooth' }); setTimeout(() => paintRing(), 350) }
    return false
  }
  function focus(e) {
    try { e.focus({ preventScroll: true }) } catch (x) {}
    if (document.activeElement !== e) { e.setAttribute('tabindex', e.getAttribute('tabindex') || '-1'); try { e.focus({ preventScroll: true }) } catch (x) {} }
    try { e.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }) } catch (x) {}
    ringOn = true
    paintRing()
  }
  const activate = () => {
    const e = cur()
    if (!e) return
    if (/^(INPUT|TEXTAREA)$/.test(e.tagName) && !/^(button|submit|checkbox|radio|reset|file|image)$/.test(e.type || '') || e.isContentEditable) { if (window.__obsOsk) window.__obsOsk.open(e); return }
    e.click()
  }

  // ---- the focus ring -------------------------------------------------------------------------
  let host = null, box = null, raf = 0
  const ensureRing = () => {
    if (host && host.isConnected) return true
    if (!document.documentElement) return false
    host = document.createElement('obsydyn-focus')
    host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646;display:block'
    const sh = host.attachShadow({ mode: 'closed' })
    box = document.createElement('div')
    const ac = window.__obsAccent || '#ffffff'
    box.style.cssText = `position:fixed;left:0;top:0;width:0;height:0;border-radius:10px;pointer-events:none;box-sizing:border-box;display:none;` +
      `border:3px solid ${ac};box-shadow:0 0 0 2px rgba(0,0,0,.65),0 0 0 6px rgba(255,255,255,.22),0 10px 30px rgba(0,0,0,.35);transition:left .12s,top .12s,width .12s,height .12s`
    sh.appendChild(box)
    document.documentElement.appendChild(host)
    return true
  }
  function paintRing() {
    cancelAnimationFrame(raf)
    if (tv || !ringOn || !ensureRing()) { if (box) box.style.display = 'none'; return }
    const e = cur()
    if (!e) { box.style.display = 'none'; return }
    const r = e.getBoundingClientRect()
    if (!r.width) { box.style.display = 'none'; return }
    const pad = 4
    box.style.display = 'block'
    box.style.left = r.left - pad + 'px'; box.style.top = r.top - pad + 'px'
    box.style.width = r.width + pad * 2 + 'px'; box.style.height = r.height + pad * 2 + 'px'
    // follows the control while the page scrolls or animates
    raf = requestAnimationFrame(() => { if (ringOn) paintRing() })
  }
  const hideRing = () => { ringOn = false; if (box) box.style.display = 'none'; cancelAnimationFrame(raf) }
  addEventListener('mousemove', e => { if (e.isTrusted) hideRing() }, true)
  addEventListener('touchstart', hideRing, true)

  // ---- video helpers for ordinary sites ------------------------------------------------------
  const video = () => {
    let best = null, ba = 0
    for (const v of document.querySelectorAll('video')) { const r = v.getBoundingClientRect(); const a = r.width * r.height; if (a > ba) { ba = a; best = v } }
    return best
  }

  // ---- B -------------------------------------------------------------------------------------
  let lastB = 0, hashAtB = ''
  const topLevel = () => ['', '#', '#/', '#/browse'].includes(location.hash.split('?')[0])
  // returns after doing what B means here; the bar closes the browser by `close` when asked
  window.__obsNavB = close => {
    if (tv) {
      const now = performance.now(), h = location.hash
      // at the home screen a second B (nothing changed after the first) leaves the web app
      if (topLevel() && now - lastB < 1800 && h === hashAtB) { lastB = 0; return close() }
      lastB = now; hashAtB = h
      return press('esc')
    }
    if (document.fullscreenElement) { try { document.exitFullscreen() } catch (x) {} return }
    if (history.length > 1) history.back(); else close()
  }

  // ---- the pad -------------------------------------------------------------------------------
  const was = {}, rep = {}
  const REPEAT_FIRST = 380, REPEAT = 110
  // true on a press, and again while held (the d-pad and stick move on repeat)
  const tick = (k, down, repeat) => {
    const now = performance.now()
    if (!down) { was[k] = false; rep[k] = 0; return false }
    if (!was[k]) { was[k] = true; rep[k] = now + REPEAT_FIRST; return true }
    if (repeat && now >= rep[k]) { rep[k] = now + REPEAT; return true }
    return false
  }
  const dirs = ['up', 'down', 'left', 'right']
  const dirOf = (p, b) => {
    const i = [12, 13, 14, 15].findIndex(n => b(n)), x = p.axes[0] || 0, y = p.axes[1] || 0
    if (i >= 0) return dirs[i]
    return Math.abs(x) < 0.55 && Math.abs(y) < 0.55 ? '' : Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : (y > 0 ? 'down' : 'up')
  }
  function poll() {
    requestAnimationFrame(poll)
    const p = window.__obsPad ? window.__obsPad() : [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(x => x && x.connected)
    if (!p) return
    const b = i => !!(p.buttons[i] && p.buttons[i].pressed)
    // while the bar is open, the d-pad and A belong to it
    const barOn = window.__obsBarOn && window.__obsBarOn()
    if (window.__obsOsk && window.__obsOsk.on()) return window.__obsOsk.pad(b, dirOf(p, b), tick)
    if (barOn) { tick('a', b(0)); for (const [k, i] of [['dup', 12], ['ddown', 13], ['dleft', 14], ['dright', 15]]) tick(k, b(i)); return }
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0
    const stick = ptrOn ? '' : Math.abs(ax) < 0.55 && Math.abs(ay) < 0.55 ? '' : Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : (ay > 0 ? 'down' : 'up')
    const pad = { up: b(12), down: b(13), left: b(14), right: b(15) }
    for (const d of dirs) {
      if (!tick('d' + d, pad[d] || stick === d, true)) continue
      if (tv) { if (window.__obsCurHide) window.__obsCurHide(); press(d) } else move(d)
    }
    if (tick('a', b(0), false)) {
      // with the pointer on screen, the bar's A press clicks where it points
      if (window.__obsCurOn && window.__obsCurOn()) { /* clicked there */ }
      else if (tv) press('enter')
      else activate()
    }
    if (tv) {
      if (tick('x', b(2), false)) press('play')
      if (tick('lb', b(4), true)) press('rw')
      if (tick('rb', b(5), true)) press('ff')
      if (tick('y', b(3), false)) { try { location.hash = '#/search' } catch (x) {} }
    } else {
      const v = video()
      if (v) {
        if (tick('x', b(2), false)) { if (v.paused) v.play().catch(() => {}); else v.pause() }
        if (tick('lb', b(4), true)) v.currentTime = Math.max(0, v.currentTime - 10)
        if (tick('rb', b(5), true)) v.currentTime = v.currentTime + 10
      }
    }
    // L3 switches the stick between pointer and d-pad
    if (tick('l3', b(10), false)) { ptrOn = !ptrOn; if (ptrOn) hideRing() }
  }
  const start = () => {
    // the pad reaches the page only when the page has focus
    try { window.focus() } catch (x) {}
    requestAnimationFrame(poll)
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start()
})()
