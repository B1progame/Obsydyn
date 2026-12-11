//! Obsydyn's own browser for streaming sites, web apps and web games: one fullscreen window, no
//! browser frame, with a small bar of its own (back, forward, reload, address, close) that slides in
//! at the top. The bar lives inside the page's own window but has no way into Obsydyn: it closes the
//! browser by going to an address that the browser itself stops and turns into "close".

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "web";
const CLOSE_HOST: &str = "obsydyn.invalid";

/// The bar, written into every page the browser opens (main frame only). `mode` is "media" (B goes
/// back, View closes) or "game" (the controller belongs to the game: hold View to close).
fn bar_script(mode: &str, title: &str) -> String {
    let title = serde_json::to_string(title).unwrap_or_else(|_| "\"\"".into());
    let mode = serde_json::to_string(mode).unwrap_or_else(|_| "\"media\"".into());
    format!("window.__obsMode={mode};window.__obsTitle={title};\n{}", BAR_JS)
}

pub fn open(app: &AppHandle, url: &str, title: &str, mode: &str) -> Result<(), String> {
    let u: tauri::Url = url.parse().map_err(|_| "Not a web address".to_string())?;
    if u.scheme() != "https" && u.scheme() != "http" { return Err("Only web addresses open here".into()) }
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.close(); }
    let full = app.get_webview_window("main").and_then(|m| m.is_fullscreen().ok()).unwrap_or(true);
    let h = app.clone();
    let h2 = app.clone();
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(u))
        .title(title)
        .fullscreen(full)
        .maximized(!full)
        .decorations(!full)
        .focused(true)
        .initialization_script(bar_script(mode, title))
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
      :host { all: initial; }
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
      .x { width: auto; padding: 0 16px 0 12px; gap: 6px; display: flex; background: #fff; color: #0a0c14; }
      .x:hover { background: #e6e9f5; }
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
      if (game) { if (b(8)) { if (!viewAt) { viewAt = performance.now(); show(0) } else if (performance.now() - viewAt > 1000) close() } else if (viewAt) { viewAt = 0; show(800) } }
      for (let i = 0; i < 17; i++) was[i] = b(i)
    }
    requestAnimationFrame(poll)
    addEventListener('popstate', paint)
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount); else mount()
})()
"##;

#[cfg(test)]
mod tests {
    #[test]
    fn the_bar_knows_its_mode_and_title_safely() {
        let s = super::bar_script("game", "A \"quoted\" </script> name");
        assert!(s.starts_with("window.__obsMode=\"game\";window.__obsTitle=\"A \\\"quoted\\\" </script> name\";"));
    }
}
