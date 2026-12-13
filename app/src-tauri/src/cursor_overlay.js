(() => {
  if (window.__obsCur || window.top !== window) return
  const host = document.createElement('div')
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none'
  const sh = host.attachShadow({ mode: 'closed' })
  sh.innerHTML = '<style>.c{position:fixed;left:0;top:0;width:26px;height:26px;margin:-2px 0 0 -3px;opacity:0;transition:opacity .25s;filter:drop-shadow(0 2px 4px rgba(0,0,0,.55));will-change:transform}.c.on{opacity:1}.c.down{scale:.88}</style><svg class="c" viewBox="0 0 24 24"><path d="M4.5 2.8 19 13.4l-6.3.9 3.5 6.7-2.9 1.4-3.4-6.8-4.4 4.4z" fill="#fff" stroke="#0a0c14" stroke-width="1.5" stroke-linejoin="round"/></svg>'
  const cur = sh.querySelector('.c')
  document.documentElement.appendChild(host)
  let x = innerWidth / 2, y = innerHeight / 2, hideT = 0, over = null, downEl = null, downB = 0, moved = false
  const at = () => { host.style.display = 'none'; const e = document.elementFromPoint(x, y); host.style.display = ''; return e }
  const draw = () => { cur.style.transform = `translate(${x}px,${y}px)`; cur.classList.add('on'); clearTimeout(hideT); hideT = setTimeout(() => cur.classList.remove('on'), 5000) }
  const BTN = { l: 0, m: 1, r: 2 }
  const fire = (el, type, o = {}, C = MouseEvent) => el.dispatchEvent(new C(type, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, view: window, button: 0, pointerType: 'mouse', isPrimary: true, ...o }))
  const hover = () => {
    const el = at(); if (!el) return
    if (el !== over) { if (over) { fire(over, 'pointerout', {}, PointerEvent); fire(over, 'mouseout') } fire(el, 'pointerover', {}, PointerEvent); fire(el, 'mouseover'); over = el }
    fire(el, 'pointermove', { buttons: downB ? 1 << BTN[downB] : 0 }, PointerEvent); fire(el, 'mousemove', { buttons: downB ? 1 << BTN[downB] : 0 })
  }
  const focusable = el => el.closest && el.closest('input,textarea,select,button,a[href],[tabindex],[contenteditable=""],[contenteditable="true"]')
  const api = {
    mv(dx, dy) { x = Math.max(0, Math.min(innerWidth - 1, x + dx)); y = Math.max(0, Math.min(innerHeight - 1, y + dy)); if (downB) moved = true; draw(); hover() },
    btn(b, down) {
      draw(); const o = { button: BTN[b] ?? 0, buttons: 1 << (BTN[b] ?? 0) }
      if (down) {
        const el = at(); if (!el) return
        downEl = el; downB = b; moved = false
        fire(el, 'pointerdown', o, PointerEvent); fire(el, 'mousedown', o)
        const f = focusable(el); if (f && f.focus) f.focus({ preventScroll: true })
        cur.classList.add('down')
      } else {
        cur.classList.remove('down'); const el = at() || downEl; if (!el) { downB = 0; return }
        fire(el, 'pointerup', { ...o, buttons: 0 }, PointerEvent); fire(el, 'mouseup', { ...o, buttons: 0 })
        if (b === 'l' && downEl && (el === downEl || downEl.contains(el) || el.contains(downEl))) el.click()
        else if (b === 'r') fire(el, 'contextmenu', { ...o, buttons: 0 })
        downB = 0; downEl = null
      }
    },
    click(b) { api.btn(b, true); setTimeout(() => api.btn(b, false), 40) },
    scroll(dx, dy) {
      draw(); let el = at()
      while (el && el !== document.body && el !== document.documentElement) {
        const cs = getComputedStyle(el)
        const v = /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight && dy, h = /(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth && dx
        if (v || h) { el.scrollBy(dx, dy); return }
        el = el.parentElement
      }
      scrollBy(dx, dy)
    },
    type(bs, s) {
      const el = document.activeElement; if (!el) return
      if (el.isContentEditable) { for (let i = 0; i < bs; i++) document.execCommand('delete'); if (s) document.execCommand('insertText', false, s); return }
      if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return
      let a = el.selectionStart, b = el.selectionEnd
      if (a == null) { el.value = el.value.slice(0, Math.max(0, el.value.length - bs)) + s }
      else { if (a === b) a = Math.max(0, a - bs); el.setRangeText(s, a, b, 'end') }
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: s ? 'insertText' : 'deleteContentBackward', data: s || null }))
    },
    key(k) {
      const map = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', a: 'Enter', enter: 'Enter', b: 'Escape', escape: 'Escape', backspace: 'Backspace', tab: 'Tab' }
      const key = map[k]; if (!key) return
      const el = document.activeElement || document.body, o = { key, code: key, bubbles: true, cancelable: true, composed: true }
      const go = el.dispatchEvent(new KeyboardEvent('keydown', o))
      if (key === 'Enter' && go) { if (el.form && el.matches('input')) el.form.requestSubmit(); else if (el.click && el !== document.body) el.click() }
      if (key === 'Backspace' && go) api.type(1, '')
      el.dispatchEvent(new KeyboardEvent('keyup', o))
    },
  }
  window.__obsCur = api
})()
