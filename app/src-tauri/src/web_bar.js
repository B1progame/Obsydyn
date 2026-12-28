(() => {
  // Main frame of every page in every window of the browser. It builds its elements one by one and
  // styles them through the style sheet object: pages with strict security policies (Trusted Types,
  // a style-src without inline) refuse innerHTML and <style> text, which used to leave those sites
  // without a bar.
  if (window.top !== window || window.__obsBar) return
  window.__obsBar = true
  const CLOSE = 'https://obsydyn.invalid/close'
  const close = () => { location.href = CLOSE }
  const back = () => { if (history.length > 1) history.back(); else close() }
  const ic = {
    back: 'M15 5l-7 7 7 7', fwd: 'M9 5l7 7-7 7',
    rl: 'M19 12a7 7 0 1 1-2.05-4.95M19 5v4h-4', x: 'M6 6l12 12M18 6L6 18',
  }
  const NS = 'http://www.w3.org/2000/svg'
  const svg = n => {
    const s = document.createElementNS(NS, 'svg')
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '20', height: '20', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) s.setAttribute(k, v)
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ic[n]); s.appendChild(p)
    return s
  }
  const el = (tag, cls, kids = []) => { const e = document.createElement(tag); if (cls) e.className = cls; for (const k of kids) e.append(k); return e }
  const CSS = `
      :host { all: initial; --ac: ${window.__obsAccent || '#ffffff'}; }
      .hot { position: fixed; top: 0; left: 0; right: 0; height: 8px; }
      .bar { position: fixed; top: 14px; left: 50%; transform: translate(-50%, -140%); transition: transform .35s cubic-bezier(.2,.8,.2,1), opacity .35s; opacity: 0; pointer-events: none;
        display: flex; align-items: center; gap: 6px; padding: 7px; border-radius: 26px; font: 600 15px/1 system-ui, 'Segoe UI', sans-serif; color: #f2f4fa;
        background: rgba(16, 18, 30, .78); backdrop-filter: blur(24px) saturate(1.4); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 18px 50px rgba(0,0,0,.45); }
      .bar.on { transform: translate(-50%, 0); opacity: 1; pointer-events: auto; }
      button { all: unset; cursor: pointer; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 20px; color: inherit; }
      button:hover, button:focus-visible, button.nav { background: rgba(255,255,255,.14); }
      button.nav { box-shadow: 0 0 0 2px #fff; }
      .u { min-width: 260px; max-width: 520px; height: 40px; padding: 0 16px; border-radius: 20px; background: rgba(255,255,255,.07); display: flex; align-items: center; gap: 10px; overflow: hidden; }
      .u b { font-weight: 700; white-space: nowrap; } .u span { opacity: .6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      input { all: unset; flex: 1; min-width: 0; font: inherit; color: inherit; }
      .x { width: auto; padding: 0 16px 0 12px; gap: 6px; display: flex; align-items: center; background: var(--ac); color: #0a0c14; }
      .x:hover { filter: brightness(.92); }
      .x.nav { background: var(--ac); box-shadow: 0 0 0 2px #fff, 0 0 0 5px rgba(255,255,255,.25); }
      .cur { position: fixed; z-index: 2147483647; left: 0; top: 0; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; border: 3px solid var(--ac); background: rgba(255,255,255,.25); box-shadow: 0 0 0 2px rgba(0,0,0,.5), 0 6px 18px rgba(0,0,0,.4); pointer-events: none; transition: opacity .3s, transform .1s; opacity: 0; }
      .cur.on { opacity: 1; } .cur.down { transform: scale(.8); }
      .hint { position: fixed; top: 0; left: 50%; transform: translateX(-50%); width: 64px; height: 4px; border-radius: 0 0 4px 4px; background: rgba(255,255,255,.35); transition: opacity .3s; pointer-events: none; }
      .bar.on ~ .hint { opacity: 0; }`
  function mount() {
    if (!document.documentElement) return setTimeout(mount, 30)
    const host = document.createElement('obsydyn-bar')
    host.style.cssText = 'all:initial;position:fixed;inset:0 0 auto 0;height:0;z-index:2147483647;overflow:visible'
    const sh = host.attachShadow({ mode: 'closed' })
    try { const s = new CSSStyleSheet(); s.replaceSync(CSS); sh.adoptedStyleSheets = [s] } catch (e) { const s = document.createElement('style'); s.textContent = CSS; sh.appendChild(s) }
    const mk = (cls, name, title, kids) => { const b = el('button', cls, kids); b.title = title; b.dataset.n = name; return b }
    const bk = mk('bk', 'bk', 'Back', [svg('back')]), fw = mk('fw', 'fw', 'Forward', [svg('fwd')]), rl = mk('rl', 'rl', 'Reload', [svg('rl')])
    const u = el('div', 'u')
    const xb = mk('x', 'x', 'Close', [svg('x'), document.createTextNode('Close')])
    const bar = el('div', 'bar', [bk, fw, rl, u, xb])
    const hot = el('div', 'hot'), hint = el('div', 'hint')
    sh.append(hot, bar, hint)
    const attach = () => {
      const parent = document.fullscreenElement && !/^(VIDEO|IFRAME|IMG|CANVAS)$/.test(document.fullscreenElement.tagName) ? document.fullscreenElement : document.documentElement
      if (host.parentNode !== parent) parent.appendChild(host)
      // the top layer sits above everything, also above a video or game in fullscreen
      try { host.setAttribute('popover', 'manual'); if (host.matches(':popover-open')) host.hidePopover(); host.showPopover() } catch (e) {}
    }
    attach()
    // a site that rewrites <html> or empties the document must not take the bar with it
    new MutationObserver(() => { if (!host.isConnected) attach() }).observe(document, { childList: true, subtree: false })
    new MutationObserver(() => { if (!host.isConnected) attach() }).observe(document.documentElement, { childList: true })
    setInterval(() => { if (!host.isConnected) attach() }, 1000)
    document.addEventListener('fullscreenchange', attach)
    document.addEventListener('webkitfullscreenchange', attach)
    const $ = s => sh.querySelector(s)
    let hideT = 0, navOn = false, navI = 3
    const btns = [bk, fw, rl, xb]
    const paintNav = () => btns.forEach((b, i) => b.classList.toggle('nav', navOn && i === navI))
    const hide = () => { bar.classList.remove('on'); navOn = false; paintNav() }
    const show = (ms = 2600) => { bar.classList.add('on'); clearTimeout(hideT); if (ms) hideT = setTimeout(() => { if (!bar.matches(':hover') && !sh.activeElement && !navOn) hide() }, ms) }
    const toggle = () => { if (bar.classList.contains('on')) hide(); else { show(0); navOn = true; navI = 3; paintNav() } }
    const paint = () => { const b = document.createElement('b'), s = document.createElement('span'); b.textContent = window.__obsTitle || location.hostname.replace(/^www\./, ''); s.textContent = location.hostname.replace(/^www\./, ''); u.replaceChildren(b, s) }
    paint()
    hot.addEventListener('mouseenter', () => show())
    bar.addEventListener('mouseleave', () => show(1200))
    bk.onclick = back
    fw.onclick = () => history.forward()
    rl.onclick = () => location.reload()
    xb.onclick = close
    u.onclick = () => {
      if (u.querySelector('input')) return
      const i = document.createElement('input'); i.spellcheck = false; i.value = location.href
      u.replaceChildren(i); i.focus(); i.select(); show(0)
      i.onkeydown = e => {
        e.stopPropagation()
        if (e.key === 'Enter') { let v = i.value.trim(); if (!/^https?:\/\//i.test(v)) v = /\s/.test(v) || !v.includes('.') ? 'https://duckduckgo.com/?q=' + encodeURIComponent(v) : 'https://' + v; location.href = v }
        if (e.key === 'Escape') { paint(); show(1200) }
      }
    }
    show(3000)
    // keyboard: Alt+Left back, Alt+Right forward, F5 reload, Ctrl+W or Alt+Home close, Ctrl+L address
    addEventListener('keydown', e => {
      if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); back() }
      else if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); history.forward() }
      else if ((e.ctrlKey && (e.key === 'w' || e.key === 'W')) || (e.altKey && e.key === 'Home')) { e.preventDefault(); close() }
      else if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) { e.preventDefault(); u.click() }
    }, true)
    // controller: media sites get B to go back and View to close; in a web game the controller is the
    // game's, so only holding View closes. Start shows the bar in both. With the bar open, the d-pad
    // moves along its buttons and A presses one (Close is selected first).
    const game = window.__obsMode === 'game'
    let was = {}, viewAt = 0
    let px = innerWidth / 2, py = innerHeight / 2, curOn = false, curT = 0, lastEl = null
    const cur = el('div', 'cur'); sh.appendChild(cur)
    const curShow = () => { cur.style.left = px + 'px'; cur.style.top = py + 'px'; if (!curOn) { curOn = true; cur.classList.add('on') } clearTimeout(curT); curT = setTimeout(() => { curOn = false; cur.classList.remove('on') }, 4000) }
    const at = () => {
      // the bar's own buttons are reachable by the pointer too
      if (bar.classList.contains('on')) { const e = sh.elementFromPoint(px, py); if (e && e.closest && e.closest('button')) return e.closest('button') }
      host.style.pointerEvents = 'none'; const e = document.elementFromPoint(px, py); host.style.pointerEvents = ''; return e
    }
    const fire = (e, type, Ctor) => e.dispatchEvent(new (Ctor || MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, clientX: px, clientY: py, view: window, button: 0, pointerType: 'mouse', isPrimary: true }))
    const hover = () => { const e = at(); if (e && e !== lastEl) { if (lastEl) fire(lastEl, 'mouseout'); fire(e, 'pointerover', PointerEvent); fire(e, 'mouseover'); lastEl = e } if (e) fire(e, 'mousemove') }
    const clickAt = () => {
      const e = at(); if (!e) return
      if (e.tagName === 'BUTTON' && e.getRootNode() === sh) { e.click(); return }
      fire(e, 'pointerdown', PointerEvent); fire(e, 'mousedown'); fire(e, 'pointerup', PointerEvent); fire(e, 'mouseup')
      if (e.focus) e.focus({ preventScroll: true })
      e.click()
      // a text field opens the keyboard: the one clicked, or the one the site put the cursor in
      if (window.__obsOsk && !window.__obsTv) setTimeout(() => window.__obsOsk.open(window.__obsOsk.field(e) ? e : document.activeElement), 60)
    }
    const scrollAt = (dx, dy) => { let e = at(); while (e && e !== document.body) { const cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth)) { e.scrollBy(dx, dy); return } e = e.parentElement } scrollBy(dx, dy) }
    const poll = () => {
      requestAnimationFrame(poll)
      const p = window.__obsPad ? window.__obsPad() : [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(x => x && x.connected)
      if (!p) return
      const b = i => !!(p.buttons[i] && p.buttons[i].pressed)
      const edge = i => b(i) && !was[i]
      if (edge(16)) close()
      // the on-screen keyboard has the pad (web_nav.js)
      if (window.__obsOsk && window.__obsOsk.on()) { for (let i = 0; i < 17; i++) was[i] = b(i); return }
      if (edge(9) && !game) toggle()
      if (edge(9) && game) { if (bar.classList.contains('on')) hide(); else { show(0); navOn = true; navI = 3; paintNav() } }
      if (navOn) {
        if (edge(14)) { navI = Math.max(0, navI - 1); paintNav() }
        if (edge(15)) { navI = Math.min(btns.length - 1, navI + 1); paintNav() }
        if (edge(0)) btns[navI].click()
        if (edge(1)) hide()
      } else {
        if (!game && edge(1)) { if (window.__obsNavB) window.__obsNavB(close); else if (!document.fullscreenElement) back() }
      }
      if (!game && edge(8)) close()
      // left stick moves a pointer, A clicks where it points, right stick scrolls (not in web games)
      if (!game && (!window.__obsPtr || window.__obsPtr())) {
        const ax = p.axes[0] || 0, ay = p.axes[1] || 0, dz = 0.18
        const m = v => Math.abs(v) < dz ? 0 : Math.sign(v) * Math.pow((Math.abs(v) - dz) / (1 - dz), 1.6)
        if (m(ax) || m(ay)) { px = Math.max(0, Math.min(innerWidth - 1, px + m(ax) * 22)); py = Math.max(0, Math.min(innerHeight - 1, py + m(ay) * 22)); curShow(); hover() }
        const sy = m(p.axes[3] || 0), sx = m(p.axes[2] || 0)
        if (sy || sx) scrollAt(sx * 28, sy * 28)
        if (edge(0) && curOn && !navOn) { cur.classList.add('down'); clickAt() } else if (!b(0)) cur.classList.remove('down')
      } else if (!game) {
        // YouTube's TV view: the left stick is the remote, the right one a mouse
        const m = v => Math.abs(v) < 0.18 ? 0 : Math.sign(v) * Math.pow((Math.abs(v) - 0.18) / 0.82, 1.6)
        const x = m(p.axes[2] || 0), y = m(p.axes[3] || 0)
        if (x || y) { px = Math.max(0, Math.min(innerWidth - 1, px + x * 22)); py = Math.max(0, Math.min(innerHeight - 1, py + y * 22)); curShow(); hover() }
        if (edge(0) && curOn && !navOn) { cur.classList.add('down'); clickAt() } else if (!b(0)) cur.classList.remove('down')
      }
      if (game) { if (b(8)) { if (!viewAt) { viewAt = performance.now(); show(0) } else if (performance.now() - viewAt > 1000) close() } else if (viewAt) { viewAt = 0; show(800) } }
      for (let i = 0; i < 17; i++) was[i] = b(i)
    }
    requestAnimationFrame(poll)
    addEventListener('popstate', paint)
    window.__obsBarApi = { toggle, show, close }
    window.__obsBarOn = () => navOn
    window.__obsCurOn = () => curOn
    window.__obsCurHide = () => { clearTimeout(curT); curOn = false; cur.classList.remove('on') }
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount); else mount()
})()
