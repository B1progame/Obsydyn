//! Obsydyn's own browser for streaming sites, web apps and web games: one fullscreen window, no
//! browser frame, with a small bar of its own (back, forward, reload, address, close) that slides in
//! at the top. The bar lives inside the page's own window but has no way into Obsydyn: it closes the
//! browser by going to an address that the browser itself stops and turns into "close".

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "web";
const CLOSE_HOST: &str = "obsydyn.invalid";

/// The bar, written into every page the browser opens (main frame only). `mode` is "media" (B goes
/// back, View closes) or "game" (the controller belongs to the game: hold View to close).
fn bar_script(mode: &str, title: &str, accent: &str) -> String {
    let title = serde_json::to_string(title).unwrap_or_else(|_| "\"\"".into());
    let mode = serde_json::to_string(mode).unwrap_or_else(|_| "\"media\"".into());
    // only a colour like #a5b4fc reaches the page
    let ac = if accent.len() == 7 && accent.starts_with('#') && accent[1..].chars().all(|c| c.is_ascii_hexdigit()) { accent } else { "#ffffff" };
    format!("window.__obsMode={mode};window.__obsTitle={title};window.__obsAccent=\"{ac}\";\n{}", BAR_JS)
}

/// Holding Escape for 3 seconds closes the browser. Runs in every frame (a key pressed inside an
/// iframe or video player never reaches the top page); frames pass it up, the top page shows the ring.
fn esc_script(text: &str) -> String {
    let text = serde_json::to_string(text).unwrap_or_else(|_| "\"Hold Esc to close\"".into());
    format!("window.__obsEscText={text};\n{}", ESC_JS)
}

const TV_AGENT: &str = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36";

/// `profile` keeps each profile's sign-ins apart: every profile has its own cookies and storage.
pub fn open(app: &AppHandle, url: &str, title: &str, mode: &str, accent: &str, profile: i64, esc_text: &str) -> Result<(), String> {
    let u: tauri::Url = url.parse().map_err(|_| "Not a web address".to_string())?;
    if u.scheme() != "https" && u.scheme() != "http" { return Err("Only web addresses open here".into()) }
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.close(); }
    let full = app.get_webview_window("main").and_then(|m| m.is_fullscreen().ok()).unwrap_or(true);
    let h = app.clone();
    let h2 = app.clone();
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("web").join(format!("p{}", profile.max(0)));
    let _ = std::fs::create_dir_all(&data);
    // YouTube's TV view sends every browser that is not a TV to youtube.com: it gets a smart TV's
    // name (a Chromium-based one, like the engine here), so it stays on the controller-friendly view
    let tv = u.host_str().map(|h| h.ends_with("youtube.com")).unwrap_or(false) && u.path().starts_with("/tv");
    let mut b = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(u));
    if tv { b = b.user_agent(TV_AGENT) }
    let w = b
        .data_directory(data)
        .title(title)
        .fullscreen(full)
        .maximized(!full)
        .decorations(!full)
        .focused(true)
        .initialization_script(bar_script(mode, title, accent))
        .initialization_script_for_all_frames(esc_script(esc_text))
        .on_navigation(move |url| {
            if url.host_str() == Some(CLOSE_HOST) {
                let h = h.clone();
                std::thread::spawn(move || close(&h));
                return false;
            }
            url.scheme() == "https" || url.scheme() == "http" || url.scheme() == "about" || url.scheme() == "blob" || url.scheme() == "data"
        })
        .on_new_window(move |url, _| {
            // sign-in pop-ups need their own window; everything else opens in this one
            let s = url.as_str().to_lowercase();
            if ["accounts.", "login", "signin", "auth", "oauth"].iter().any(|k| s.contains(k)) { return tauri::webview::NewWindowResponse::Allow }
            if let Some(w) = h2.get_webview_window(LABEL) { let _ = w.navigate(url); }
            tauri::webview::NewWindowResponse::Deny
        })
        .build()
        .map_err(|e| e.to_string())?;
    let _ = w.set_focus();
    Ok(())
}

pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.close(); }
    if let Some(m) = app.get_webview_window("main") { let _ = m.set_focus(); }
}

pub fn is_open(app: &AppHandle) -> bool { app.get_webview_window(LABEL).is_some() }

const BAR_JS: &str = r##"
(() => {
  if (window.top !== window || window.__obsBar) return
  window.__obsBar = true
  const CLOSE = 'https://obsydyn.invalid/close'
  const close = () => { location.href = CLOSE }
  const back = () => { if (history.length > 1) history.back(); else close() }
  const ic = {
    back: '<path d="M15 5l-7 7 7 7"/>', fwd: '<path d="M9 5l7 7-7 7"/>',
    rl: '<path d="M19 12a7 7 0 1 1-2.05-4.95M19 5v4h-4"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  }
  const svg = n => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ic[n]}</svg>`
  function mount() {
    if (!document.documentElement) return setTimeout(mount, 30)
    const host = document.createElement('obsydyn-bar')
    host.style.cssText = 'all:initial;position:fixed;inset:0 0 auto 0;height:0;z-index:2147483647'
    const sh = host.attachShadow({ mode: 'closed' })
    sh.innerHTML = `<style>
      :host { all: initial; --ac: ${window.__obsAccent || '#ffffff'}; }
      .hot { position: fixed; top: 0; left: 0; right: 0; height: 8px; }
      .bar { position: fixed; top: 14px; left: 50%; transform: translate(-50%, -140%); transition: transform .35s cubic-bezier(.2,.8,.2,1), opacity .35s; opacity: 0;
        display: flex; align-items: center; gap: 6px; padding: 7px; border-radius: 26px; font: 600 15px/1 system-ui, 'Segoe UI', sans-serif; color: #f2f4fa;
        background: rgba(16, 18, 30, .78); backdrop-filter: blur(24px) saturate(1.4); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 18px 50px rgba(0,0,0,.45); }
      .bar.on { transform: translate(-50%, 0); opacity: 1; }
      button { all: unset; cursor: pointer; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 20px; color: inherit; }
      button:hover, button:focus-visible { background: rgba(255,255,255,.14); }
      .u { min-width: 260px; max-width: 520px; height: 40px; padding: 0 16px; border-radius: 20px; background: rgba(255,255,255,.07); display: flex; align-items: center; gap: 10px; overflow: hidden; }
      .u b { font-weight: 700; white-space: nowrap; } .u span { opacity: .6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      input { all: unset; flex: 1; min-width: 0; font: inherit; color: inherit; }
      .x { width: auto; padding: 0 16px 0 12px; gap: 6px; display: flex; background: var(--ac); color: #0a0c14; }
      .x:hover { filter: brightness(.92); }
      .cur { position: fixed; z-index: 2147483647; left: 0; top: 0; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 50%; border: 3px solid var(--ac); background: rgba(255,255,255,.25); box-shadow: 0 0 0 2px rgba(0,0,0,.5), 0 6px 18px rgba(0,0,0,.4); pointer-events: none; transition: opacity .3s, transform .1s; opacity: 0; }
      .cur.on { opacity: 1; } .cur.down { transform: scale(.8); }
      .hint { position: fixed; top: 0; left: 50%; transform: translateX(-50%); width: 64px; height: 4px; border-radius: 0 0 4px 4px; background: rgba(255,255,255,.35); transition: opacity .3s; }
      .bar.on ~ .hint { opacity: 0; }
    </style>
    <div class="hot"></div>
    <div class="bar">
      <button class="bk" title="Back">${svg('back')}</button>
      <button class="fw" title="Forward">${svg('fwd')}</button>
      <button class="rl" title="Reload">${svg('rl')}</button>
      <div class="u"><b></b><span></span></div>
      <button class="x" title="Close">${svg('x')}Close</button>
    </div>
    <div class="hint"></div>`
    document.documentElement.appendChild(host)
    const $ = s => sh.querySelector(s)
    const bar = $('.bar'), u = $('.u')
    let hideT = 0
    const show = (ms = 2600) => { bar.classList.add('on'); clearTimeout(hideT); if (ms) hideT = setTimeout(() => { if (!bar.matches(':hover') && !sh.activeElement) bar.classList.remove('on') }, ms) }
    const toggle = () => bar.classList.contains('on') ? bar.classList.remove('on') : show(0)
    const paint = () => { $('.u b').textContent = window.__obsTitle || location.hostname.replace(/^www\./, ''); $('.u span').textContent = location.hostname.replace(/^www\./, '') }
    paint()
    $('.hot').addEventListener('mouseenter', () => show())
    bar.addEventListener('mouseleave', () => show(1200))
    $('.bk').onclick = back
    $('.fw').onclick = () => history.forward()
    $('.rl').onclick = () => location.reload()
    $('.x').onclick = close
    u.onclick = () => {
      if (u.querySelector('input')) return
      u.innerHTML = '<input spellcheck="false">'
      const i = u.querySelector('input'); i.value = location.href; i.focus(); i.select(); show(0)
      i.onkeydown = e => {
        e.stopPropagation()
        if (e.key === 'Enter') { let v = i.value.trim(); if (!/^https?:\/\//i.test(v)) v = /\s/.test(v) || !v.includes('.') ? 'https://duckduckgo.com/?q=' + encodeURIComponent(v) : 'https://' + v; location.href = v }
        if (e.key === 'Escape') { u.innerHTML = '<b></b><span></span>'; paint(); show(1200) }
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
    // game's, so only holding View closes. Start shows the bar in both.
    const game = window.__obsMode === 'game'
    let was = {}, viewAt = 0
    let px = innerWidth / 2, py = innerHeight / 2, curOn = false, curT = 0, lastEl = null
    const cur = document.createElement('div'); cur.className = 'cur'; sh.appendChild(cur)
    const curShow = () => { cur.style.left = px + 'px'; cur.style.top = py + 'px'; if (!curOn) { curOn = true; cur.classList.add('on') } clearTimeout(curT); curT = setTimeout(() => { curOn = false; cur.classList.remove('on') }, 4000) }
    const at = () => { host.style.pointerEvents = 'none'; const e = document.elementFromPoint(px, py); host.style.pointerEvents = ''; return e }
    const fire = (el, type, Ctor) => el.dispatchEvent(new (Ctor || MouseEvent)(type, { bubbles: true, cancelable: true, composed: true, clientX: px, clientY: py, view: window, button: 0, pointerType: 'mouse', isPrimary: true }))
    const hover = () => { const el = at(); if (el && el !== lastEl) { if (lastEl) fire(lastEl, 'mouseout'); fire(el, 'pointerover', PointerEvent); fire(el, 'mouseover'); lastEl = el } if (el) fire(el, 'mousemove') }
    const clickAt = () => {
      const el = at(); if (!el) return
      fire(el, 'pointerdown', PointerEvent); fire(el, 'mousedown'); fire(el, 'pointerup', PointerEvent); fire(el, 'mouseup')
      if (el.focus) el.focus({ preventScroll: true })
      el.click()
    }
    const scrollAt = (dx, dy) => { let el = at(); while (el && el !== document.body) { const cs = getComputedStyle(el); if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) { el.scrollBy(dx, dy); return } el = el.parentElement } scrollBy(dx, dy) }
    const poll = () => {
      requestAnimationFrame(poll)
      const p = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(x => x && x.connected)
      if (!p) return
      const b = i => !!(p.buttons[i] && p.buttons[i].pressed)
      const edge = i => b(i) && !was[i]
      if (edge(16)) close()
      if (edge(9) && !game) toggle()
      if (!game && edge(1) && !document.fullscreenElement) back()
      if (!game && edge(8)) close()
      // left stick moves a pointer, A clicks where it points, right stick scrolls (not in web games)
      if (!game) {
        const ax = p.axes[0] || 0, ay = p.axes[1] || 0, dz = 0.18
        const m = v => Math.abs(v) < dz ? 0 : Math.sign(v) * Math.pow((Math.abs(v) - dz) / (1 - dz), 1.6)
        if (m(ax) || m(ay)) { px = Math.max(0, Math.min(innerWidth - 1, px + m(ax) * 22)); py = Math.max(0, Math.min(innerHeight - 1, py + m(ay) * 22)); curShow() ; hover() }
        const sy = m(p.axes[3] || 0), sx = m(p.axes[2] || 0)
        if (sy || sx) scrollAt(sx * 28, sy * 28)
        if (edge(0) && curOn) { cur.classList.add('down'); clickAt() } else if (!b(0)) cur.classList.remove('down')
      }
      if (game) { if (b(8)) { if (!viewAt) { viewAt = performance.now(); show(0) } else if (performance.now() - viewAt > 1000) close() } else if (viewAt) { viewAt = 0; show(800) } }
      for (let i = 0; i < 17; i++) was[i] = b(i)
    }
    requestAnimationFrame(poll)
    addEventListener('popstate', paint)
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount); else mount()
})()
"##;

const ESC_JS: &str = r##"
(() => {
  if (window.__obsEsc) return
  window.__obsEsc = true
  const HOLD = 3000
  const isTop = window.top === window
  const send = k => { try { window.top.postMessage({ __obsEsc: k }, '*') } catch (e) {} }
  if (!isTop) {
    // frames: only report Escape going down and up
    let held = false
    const up = () => { if (held) { held = false; send('up') } }
    addEventListener('keydown', e => { if (e.key === 'Escape') { held = true; send('down') } }, true)
    addEventListener('keyup', e => { if (e.key === 'Escape') up() }, true)
    addEventListener('blur', up)
    return
  }
  let host = null, ring = null, label = null, start = 0, last = 0, raf = 0
  const C = 2 * Math.PI * 15
  function build() {
    if (host || !document.documentElement) return !!host
    host = document.createElement('obsydyn-esc')
    host.style.cssText = 'all:initial;position:fixed;left:50%;bottom:36px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;display:none'
    const sh = host.attachShadow({ mode: 'closed' })
    sh.innerHTML = `<style>
      .p { display: flex; align-items: center; gap: 12px; padding: 9px 20px 9px 10px; border-radius: 28px; font: 600 15px/1 system-ui, 'Segoe UI', sans-serif; color: #f2f4fa; white-space: nowrap;
        background: rgba(16, 18, 30, .82); backdrop-filter: blur(24px) saturate(1.4); -webkit-backdrop-filter: blur(24px); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 18px 50px rgba(0,0,0,.45); }
      svg { width: 36px; height: 36px; transform: rotate(-90deg); }
      circle { fill: none; stroke-width: 3; }
      .t { stroke: rgba(255,255,255,.18); }
      .f { stroke: ${window.__obsAccent || '#ffffff'}; stroke-linecap: round; stroke-dasharray: ${C}; stroke-dashoffset: ${C}; }
    </style><div class="p"><svg viewBox="0 0 36 36"><circle class="t" cx="18" cy="18" r="15"/><circle class="f" cx="18" cy="18" r="15"/></svg><span></span></div>`
    ring = sh.querySelector('.f'); label = sh.querySelector('span')
    label.textContent = window.__obsEscText || 'Hold Esc to close'
    document.documentElement.appendChild(host)
    return true
  }
  const stop = () => { start = 0; cancelAnimationFrame(raf); if (host) host.style.display = 'none' }
  const tick = () => {
    if (!start) return
    const now = performance.now()
    // a missed key release must not leave the countdown running: repeats stop arriving
    if (now - last > 1500) return stop()
    const f = Math.min(1, (now - start) / HOLD)
    // the ring only appears after a moment, so a normal tap never flashes it
    if (now - start > 400 && build()) { host.style.display = 'block'; ring.style.strokeDashoffset = String(C * (1 - f)) }
    if (f >= 1) { stop(); location.href = 'https://obsydyn.invalid/close'; return }
    raf = requestAnimationFrame(tick)
  }
  const down = () => { last = performance.now(); if (!start) { start = last; raf = requestAnimationFrame(tick) } }
  addEventListener('keydown', e => { if (e.key === 'Escape') down() }, true)
  addEventListener('keyup', e => { if (e.key === 'Escape') stop() }, true)
  addEventListener('blur', stop)
  addEventListener('message', e => {
    const d = e.data
    if (!d || typeof d !== 'object' || e.source === window) return
    if (d.__obsEsc === 'down') down(); else if (d.__obsEsc === 'up') stop()
  })
})()
"##;

#[cfg(test)]
mod tests {
    #[test]
    fn the_bar_knows_its_mode_and_title_safely() {
        let s = super::bar_script("game", "A \"quoted\" </script> name", "#a5b4fc\";alert(1)//");
        assert!(s.contains("__obsAccent=\"#ffffff\""));
        assert!(super::esc_script("Hold \"Esc\"").starts_with("window.__obsEscText=\"Hold \\\"Esc\\\"\";"));
        assert!(s.starts_with("window.__obsMode=\"game\";window.__obsTitle=\"A \\\"quoted\\\" </script> name\";"));
    }
}
