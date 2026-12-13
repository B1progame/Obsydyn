(() => {
  // Hold Escape for 3 seconds: close the browser. Runs in every frame of every page, from the first
  // moment (so a site's own key handling cannot get in front: this listens in the capture phase on
  // window and on document). Frames report Escape going down and up to the top page, which counts.
  if (window.__obsEsc) return
  window.__obsEsc = true
  const HOLD = 3000
  const isTop = window.top === window
  const isEsc = e => e.key === 'Escape' || e.key === 'Esc' || e.code === 'Escape' || e.keyCode === 27
  const send = k => { try { window.top.postMessage({ __obsEsc: k }, '*') } catch (e) {} }
  const opts = { capture: true, passive: true }
  if (!isTop) {
    // frames: only report Escape going down and up
    let held = false
    const up = () => { if (held) { held = false; send('up') } }
    const dn = e => { if (isEsc(e)) { held = true; send('down') } }
    const ku = e => { if (isEsc(e)) up() }
    for (const t of [window, document]) { t.addEventListener('keydown', dn, opts); t.addEventListener('keyup', ku, opts) }
    addEventListener('blur', up)
    addEventListener('pagehide', up)
    return
  }
  let host = null, ring = null, start = 0, last = 0, raf = 0
  const C = 2 * Math.PI * 15
  const CSS = `
      .p { display: flex; align-items: center; gap: 12px; padding: 9px 20px 9px 10px; border-radius: 28px; font: 600 15px/1 system-ui, 'Segoe UI', sans-serif; color: #f2f4fa; white-space: nowrap;
        background: rgba(16, 18, 30, .82); backdrop-filter: blur(24px) saturate(1.4); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 18px 50px rgba(0,0,0,.45); }
      svg { width: 36px; height: 36px; transform: rotate(-90deg); }
      circle { fill: none; stroke-width: 3; }
      .t { stroke: rgba(255,255,255,.18); }
      .f { stroke: ${window.__obsAccent || '#ffffff'}; stroke-linecap: round; stroke-dasharray: ${C}; stroke-dashoffset: ${C}; }`
  const NS = 'http://www.w3.org/2000/svg'
  function build() {
    if (host) return true
    if (!document.documentElement) return false
    host = document.createElement('obsydyn-esc')
    host.style.cssText = 'all:initial;position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;display:none'
    const sh = host.attachShadow({ mode: 'closed' })
    try { const s = new CSSStyleSheet(); s.replaceSync(CSS); sh.adoptedStyleSheets = [s] } catch (e) { const s = document.createElement('style'); s.textContent = CSS; sh.appendChild(s) }
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 36 36')
    for (const c of ['t', 'f']) { const e = document.createElementNS(NS, 'circle'); e.setAttribute('class', c); e.setAttribute('cx', '18'); e.setAttribute('cy', '18'); e.setAttribute('r', '15'); svg.appendChild(e) }
    ring = svg.querySelector('.f')
    const label = document.createElement('span'); label.textContent = window.__obsEscText || 'Hold Esc to close'
    const p = document.createElement('div'); p.className = 'p'; p.append(svg, label); sh.appendChild(p)
    return true
  }
  // in the top layer, so the ring also shows over a video or game in fullscreen
  const place = () => {
    const parent = document.documentElement
    if (!parent) return
    if (host.parentNode !== parent) parent.appendChild(host)
    try { host.setAttribute('popover', 'manual'); if (host.matches(':popover-open')) host.hidePopover(); host.showPopover() } catch (e) {}
  }
  const stop = () => { start = 0; cancelAnimationFrame(raf); if (host) { host.style.display = 'none'; try { if (host.matches(':popover-open')) host.hidePopover() } catch (e) {} } }
  const tick = () => {
    if (!start) return
    const now = performance.now()
    // a missed key release must not leave the countdown running: repeats stop arriving
    if (now - last > 1500) return stop()
    const f = Math.min(1, (now - start) / HOLD)
    // the ring only appears after a moment, so a normal tap never flashes it
    if (now - start > 400 && build()) {
      if (host.style.display === 'none' || !host.isConnected) { host.style.display = 'block'; place() }
      ring.style.strokeDashoffset = String(C * (1 - f))
    }
    if (f >= 1) { stop(); location.href = 'https://obsydyn.invalid/close'; return }
    raf = requestAnimationFrame(tick)
  }
  const down = () => { last = performance.now(); if (!start) { start = last; raf = requestAnimationFrame(tick) } }
  const dn = e => { if (isEsc(e)) down() }
  const ku = e => { if (isEsc(e)) stop() }
  for (const t of [window, document]) { t.addEventListener('keydown', dn, opts); t.addEventListener('keyup', ku, opts) }
  addEventListener('blur', stop)
  addEventListener('pagehide', stop)
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
  addEventListener('message', e => {
    const d = e.data
    if (!d || typeof d !== 'object' || e.source === window) return
    if (d.__obsEsc === 'down') down(); else if (d.__obsEsc === 'up') stop()
  }, true)
})()
