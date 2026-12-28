(() => {
  // An on-screen keyboard for the controller inside a page of Obsydyn's browser: A on a text field opens it. It types into
  // the page's own field and keeps nothing. Left stick or d-pad moves, A types, X deletes, Y space, B closes, Start is Enter.
  if (window.top !== window || window.__obsOsk || window.__obsMode === 'game') return
  const TEXT = /^(text|search|email|url|tel|password|number|)$/
  const deep = e => { while (e && e.shadowRoot && e.shadowRoot.activeElement) e = e.shadowRoot.activeElement; return e }
  const field = e => !!e && !e.disabled && !e.readOnly && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && TEXT.test(e.type || '')) || e.isContentEditable)
  const ABC = ['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm'], SYM = ['1234567890', '@#$%&*()-_', '!?.,:;"\'/+', '=<>[]{}~^|']
  const MORE = { de: 'äöüß', fr: 'éèàçùê', es: 'ñáéíóú', it: 'àèéìòù', pt: 'ãõçáéê', pl: 'ąćęłńóśźż', nl: 'éëïó', tr: 'çğışöü' }
  const CSS = `:host{all:initial;--ac:${window.__obsAccent || '#ffffff'}}
    .kb{position:fixed;left:50%;bottom:28px;transform:translate(-50%,130%);opacity:0;transition:transform .32s cubic-bezier(.2,.8,.2,1),opacity .2s;display:flex;flex-direction:column;gap:8px;align-items:center;
      padding:16px 20px;border-radius:32px;color:#f2f4fa;font:600 22px/1 system-ui,'Segoe UI',sans-serif;background:rgba(16,18,30,.86);backdrop-filter:blur(28px) saturate(1.4);border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 70px rgba(0,0,0,.5)}
    .kb.on{transform:translate(-50%,0);opacity:1}
    .r{display:flex;gap:7px}
    button{all:unset;box-sizing:border-box;cursor:pointer;min-width:56px;height:54px;padding:0 14px;border-radius:18px;display:grid;place-items:center;background:rgba(255,255,255,.08)}
    button.w{min-width:84px;font-size:16px}button.s{min-width:220px}button.on{background:rgba(255,255,255,.3)}
    .say{display:flex;align-items:center;justify-content:center;gap:26px;min-width:560px;height:150px;cursor:pointer}.say i{width:22px;height:22px;border-radius:50%;background:var(--ac);transition:transform .12s}.say span{max-width:560px;line-height:1.35}
    button.at{background:#fff;color:#0a0c14;transform:scale(1.08)}button.go{background:var(--ac);color:#0a0c14}button.go.at{box-shadow:0 0 0 3px #fff}
    @media (prefers-reduced-motion:reduce){.kb{transition:none}}`
  // speech: the app listens and hands back the text (web.rs). The page never gets the sound; a password is never spoken.
  const SAY = window.__obsSay, wopen = window.open.bind(window), engine2 = !!(window.chrome && window.chrome.webview)
  const say = w => { const u = 'https://say.obsydyn.invalid/' + w; if (engine2) wopen(u); else location.href = u }
  let talk = '', bar = null, asked = false
  const canSay = () => !!SAY && location.protocol === 'https:' && !!to && to.type !== 'password'
  const speak = () => { if (!canSay() || talk) return; asked = true; say('listen') }
  const note = (t, text, level) => {
    talk = t
    if (!bar || !bar.isConnected) { bar = document.createElement('div'); bar.className = 'say'; const d = document.createElement('i'), s = document.createElement('span'); bar.append(d, s); bar.onmousedown = e => e.preventDefault(); bar.onclick = () => { if (talk === 'listen') say('stop'); else if (talk !== 'write') quiet() }; box.replaceChildren(bar); rows = [] }
    bar.lastChild.textContent = text; bar.firstChild.style.transform = 'scale(' + (1 + (level || 0) * 1.6) + ')'
  }
  const quiet = () => { asked = false; talk = ''; bar = null; if (on) draw() }
  const heard = (what, v) => {
    if (!on || !SAY || !asked) return
    if (what === 'level') note('listen', SAY.listening, v)
    else if (what === 'writing') note('write', SAY.writing)
    else if (what === 'setup') note('note', SAY.setup)
    else if (what === 'error') note('note', (SAY.errors || {})[v] || String(v))
    else if (what === 'text') {
      if (!talk) return
      let t = String(v || ''); if (!t) return note('note', SAY.none)
      if (to && to.tagName === 'INPUT') t = t.replace(/[.!?]+$/, '')
      const old = to ? (to.isContentEditable ? to.textContent : to.value) || '' : ''
      quiet(); put(old && !/\s$/.test(old) ? ' ' + t : t)
    }
  }
  let host = null, box = null, to = null, on = false, sym = false, up = false, rows = [], r = 1, c = 0
  const icon = d => { const n = 'http://www.w3.org/2000/svg', s = document.createElementNS(n, 'svg'), p = document.createElementNS(n, 'path'); for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) s.setAttribute(k, v); p.setAttribute('d', d); s.appendChild(p); return s }
  // the page's own field takes the text the way a typed key would, so the site's scripts notice it
  const put = t => {
    if (!to || !to.isConnected) return close()
    if (deep(document.activeElement) !== to) to.focus({ preventScroll: true })
    if (document.execCommand(t === null ? 'delete' : 'insertText', false, t ?? undefined)) return
    if (to.isContentEditable) return
    const set = Object.getOwnPropertyDescriptor(to.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').set
    set.call(to, t === null ? to.value.slice(0, -1) : to.value + t)
    to.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, data: t, inputType: t === null ? 'deleteContentBackward' : 'insertText' }))
  }
  const enter = () => {
    const e = to; close()
    if (!e) return
    const key = t => { const k = new KeyboardEvent(t, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true }); return e.dispatchEvent(k) }
    const go = key('keydown') && key('keypress'); key('keyup')
    if (go && e.form && e.tagName === 'INPUT') { try { e.form.requestSubmit() } catch (x) {} }
  }
  const draw = () => {
    box.replaceChildren(); rows = []
    const line = ks => { const d = document.createElement('div'); d.className = 'r'; const l = ks.map(([show, cls, fn]) => { const b = document.createElement('button'); b.className = cls; b.append(show); b.onmousedown = e => e.preventDefault(); b.onclick = fn; d.append(b); return b }); rows.push(l); box.append(d) }
    const ch = x => (up && !sym && x !== 'ß' ? x.toUpperCase() : x)
    const letter = x => [ch(x), '', () => { put(ch(x)); if (up) { up = false; draw() } }]
    for (const t of sym ? SYM : ABC) line([...t].map(letter))
    line([[icon('M12 19V6M6 11l6-6 6 6'), 'w' + (up ? ' on' : ''), () => { up = !up; draw() }], [sym ? 'ABC' : '123 #+', 'w', () => { sym = !sym; draw() }],
      ...[...(MORE[(navigator.language || '').slice(0, 2)] || '')].map(letter),
      ...(canSay() ? [[icon('M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4'), 'w', speak]] : []),
      [' ', 's', () => put(' ')], [icon('M20 6H9l-6 6 6 6h11zM12 10l4 4M16 10l-4 4'), 'w', () => put(null)], ['OK', 'w go', enter]])
    mark()
  }
  const mark = () => { r = Math.max(0, Math.min(rows.length - 1, r)); c = Math.max(0, Math.min(rows[r].length - 1, c)); rows.forEach((l, i) => l.forEach((b, j) => b.classList.toggle('at', i === r && j === c))) }
  const step = d => {
    if (d === 'left' || d === 'right') { const n = rows[r].length; c = (c + (d === 'left' ? -1 : 1) + n) % n; return mark() }
    // straight up or down on the screen, not by the number of the key
    const a = rows[r][c].getBoundingClientRect(), x = a.left + a.width / 2
    r = (r + (d === 'up' ? -1 : 1) + rows.length) % rows.length
    let best = 0, far = 1e9
    rows[r].forEach((b, i) => { const q = b.getBoundingClientRect(), g = x < q.left ? q.left - x : x > q.right ? x - q.right : 0; if (g < far) { far = g; best = i } })
    c = best; mark()
  }
  function open(e) {
    e = deep(e)
    if (!field(e)) return false
    to = e; try { e.focus({ preventScroll: true }) } catch (x) {}
    if (!host) { host = document.createElement('obsydyn-keys'); host.style.cssText = 'all:initial;position:fixed;inset:auto 0 0 0;height:0;z-index:2147483646;overflow:visible;background:none;border:0;padding:0'; const sh = host.attachShadow({ mode: 'closed' }); try { const s = new CSSStyleSheet(); s.replaceSync(CSS); sh.adoptedStyleSheets = [s] } catch (x) { const s = document.createElement('style'); s.textContent = CSS; sh.append(s) } box = document.createElement('div'); box.className = 'kb'; sh.append(box) }
    if (!host.isConnected) document.documentElement.appendChild(host)
    try { host.setAttribute('popover', 'manual'); if (!host.matches(':popover-open')) host.showPopover() } catch (x) {}
    sym = up = false; r = 1; c = 0; draw(); on = true
    requestAnimationFrame(() => box.classList.add('on'))
    const f = e.getBoundingClientRect(); if (f.bottom > innerHeight - 380) e.scrollIntoView({ block: 'center', behavior: 'smooth' })
    return true
  }
  let shut = 0
  function close() { if (talk === 'listen' || talk === 'write') say('cancel'); asked = false; talk = ''; bar = null; shut = performance.now(); on = false; to = null; if (box) box.classList.remove('on'); setTimeout(() => { if (!on) try { host.hidePopover() } catch (x) {} }, 300) }
  // a real key means a real keyboard is there
  addEventListener('keydown', e => { if (on && e.isTrusted) close() }, true)
  // the pad while it is open (web_nav.js asks every frame): `tick` tells a new press from a held one
  const pad = (b, dir, tick) => {
    if (talk) {
      const a = tick('a', b(0), false), x = tick('kb', b(1), false)
      if (x) { if (talk !== 'note') say('cancel'); quiet() } else if (a) { if (talk === 'listen') say('stop'); else if (talk === 'note') quiet() }
      return
    }
    for (const d of ['up', 'down', 'left', 'right']) if (tick('k' + d, dir === d, true)) step(d)
    if (!on) return
    if (tick('a', b(0), false)) rows[r][c].click()
    if (tick('kx', b(2), true)) put(null)
    if (tick('ky', b(3), false)) put(' ')
    if (tick('kl', b(4), false)) { up = !up; draw() }
    if (tick('kb', b(1), false)) return close()
    if (tick('ks', b(9), false)) enter()
  }
  window.__obsOsk = { open, close, pad, heard, on: () => on || performance.now() - shut < 120, field: e => field(deep(e)) }
})()
