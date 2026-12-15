//! Obsydyn's own browser for streaming sites, web apps and web games: one fullscreen window, no
//! browser frame, with a small bar of its own (back, forward, reload, address, close) that slides in
//! at the top. The bar lives inside the page's own window but has no way into Obsydyn: it closes the
//! browser by going to an address that the browser itself stops and turns into "close".
//! Every window the browser opens (the first one and the pop-ups a site asks for) gets the same bar,
//! the same hold-Esc-to-close, and the same ad blocking.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "web";
const CLOSE_HOST: &str = "obsydyn.invalid";
static POPUPS: AtomicUsize = AtomicUsize::new(0);

/// What every window of the browser is set up with.
#[derive(Clone)]
struct Ctx { mode: String, title: String, accent: String, esc: String, engine: Option<Arc<adblock::Engine>>, youtube: bool, tv: bool }

/// The bar, written into every page the browser opens (main frame only). `mode` is "media" (B goes
/// back, View closes) or "game" (the controller belongs to the game: hold View to close).
fn bar_script(mode: &str, title: &str, accent: &str) -> String {
    let title = serde_json::to_string(title).unwrap_or_else(|_| "\"\"".into());
    let mode = serde_json::to_string(mode).unwrap_or_else(|_| "\"media\"".into());
    // only a colour like #a5b4fc reaches the page
    let ac = if accent.len() == 7 && accent.starts_with('#') && accent[1..].chars().all(|c| c.is_ascii_hexdigit()) { accent } else { "#ffffff" };
    format!("window.__obsMode={mode};window.__obsTitle={title};window.__obsAccent=\"{ac}\";\n{}", BAR_JS)
}

/// Controller navigation inside the page: the pad becomes a TV remote on YouTube's TV view, and
/// moves focus between links and buttons everywhere else. Main frame only; web games keep the pad.
fn nav_script(tv: bool, accent: &str) -> String {
    let ac = if accent.len() == 7 && accent.starts_with('#') && accent[1..].chars().all(|c| c.is_ascii_hexdigit()) { accent } else { "#ffffff" };
    format!("window.__obsTv={tv};window.__obsAccent=\"{ac}\";\n{}", NAV_JS)
}

/// Holding Escape for 3 seconds closes the browser. Runs in every frame (a key pressed inside an
/// iframe or video player never reaches the top page); frames pass it up, the top page shows the ring.
fn esc_script(text: &str, accent: &str) -> String {
    let text = serde_json::to_string(text).unwrap_or_else(|_| "\"Hold Esc to close\"".into());
    let ac = if accent.len() == 7 && accent.starts_with('#') && accent[1..].chars().all(|c| c.is_ascii_hexdigit()) { accent } else { "#ffffff" };
    format!("window.__obsEscText={text};window.__obsAccent=\"{ac}\";\n{}", ESC_JS)
}

const TV_AGENT: &str = "Mozilla/5.0 (SMART-TV; LINUX; Tizen 6.5) AppleWebKit/537.36 (KHTML, like Gecko) 85.0.4183.93/6.5 TV Safari/537.36";

type Builder<'a> = WebviewWindowBuilder<'a, tauri::Wry, AppHandle>;

/// The parts every window shares: the bar, hold Esc, ad blocking, and what happens to links and
/// pop-ups. A pop-up a site asks for (a sign-in, a payment) becomes a window set up the same way.
fn setup<'a>(app: &AppHandle, label: &str, b: Builder<'a>, ctx: &Ctx) -> Builder<'a> {
    let (h, h2, c2) = (app.clone(), app.clone(), ctx.clone());
    let (l1, l2) = (label.to_string(), label.to_string());
    let mut b = b
        .initialization_script(bar_script(&ctx.mode, &ctx.title, &ctx.accent))
        .initialization_script(nav_script(ctx.tv, &ctx.accent))
        .initialization_script_for_all_frames(esc_script(&ctx.esc, &ctx.accent))
        .on_navigation(move |url| {
            if url.host_str() == Some(CLOSE_HOST) {
                let (h, l) = (h.clone(), l1.clone());
                std::thread::spawn(move || close_one(&h, &l));
                return false;
            }
            url.scheme() == "https" || url.scheme() == "http" || url.scheme() == "about" || url.scheme() == "blob" || url.scheme() == "data"
        })
        .on_new_window(move |url, features| {
            // sign-in pop-ups need their own window; everything else opens in this one
            let s = url.as_str().to_lowercase();
            if ["accounts.", "login", "signin", "auth", "oauth"].iter().any(|k| s.contains(k)) {
                let name = format!("web-{}", POPUPS.fetch_add(1, Ordering::Relaxed));
                let pb = WebviewWindowBuilder::new(&h2, &name, WebviewUrl::External("about:blank".parse().unwrap()))
                    .window_features(features)
                    .title(url.as_str())
                    .focused(true);
                match setup(&h2, &name, pb, &c2).build() {
                    Ok(w) => {
                        if let Some(e) = &c2.engine { crate::ads::attach(&w, e.clone()); }
                        return tauri::webview::NewWindowResponse::Create { window: w };
                    }
                    Err(_) => return tauri::webview::NewWindowResponse::Allow,
                }
            }
            if let Some(w) = h2.get_webview_window(&l2) { let _ = w.navigate(url); }
            tauri::webview::NewWindowResponse::Deny
        });
    if ctx.youtube { b = b.initialization_script_for_all_frames(crate::ads::YOUTUBE_JS); }
    if let Some(e) = ctx.engine.clone() {
        b = b.on_page_load(move |w, payload| {
            // element hiding for the address, at the start of the page and again once it has loaded
            let js = crate::ads::cosmetic_script(&e, payload.url().as_str());
            if !js.is_empty() { let _ = w.eval(js); }
        });
    }
    b
}

/// `profile` keeps each profile's sign-ins apart: every profile has its own cookies and storage.
/// `block` lists the blockers that are on ("easylist,ubo,easyprivacy,youtube"); empty is off.
pub fn open(app: &AppHandle, url: &str, title: &str, mode: &str, accent: &str, profile: i64, esc_text: &str, block: &str) -> Result<(), String> {
    let u: tauri::Url = url.parse().map_err(|_| "Not a web address".to_string())?;
    if u.scheme() != "https" && u.scheme() != "http" { return Err("Only web addresses open here".into()) }
    close_all(app);
    let full = app.get_webview_window("main").and_then(|m| m.is_fullscreen().ok()).unwrap_or(true);
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("web").join(format!("p{}", profile.max(0)));
    let _ = std::fs::create_dir_all(&data);
    // YouTube's TV view sends every browser that is not a TV to youtube.com: it gets a smart TV's
    // name (a Chromium-based one, like the engine here), so it stays on the controller-friendly view
    let tv = is_tv_url(&u);
    let ids: Vec<String> = block.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let ctx = Ctx {
        mode: mode.into(), title: title.into(), accent: accent.into(), esc: esc_text.into(),
        engine: crate::ads::engine(app, &ids),
        youtube: ids.iter().any(|i| i == crate::ads::YOUTUBE),
        tv,
    };
    let mut b = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(u));
    if tv { b = b.user_agent(TV_AGENT) }
    let w = setup(app, LABEL, b
        .data_directory(data)
        .title(title)
        .fullscreen(full)
        .maximized(!full)
        .decorations(!full)
        .focused(true), &ctx)
        .build()
        .map_err(|e| e.to_string())?;
    if let Some(e) = &ctx.engine { crate::ads::attach(&w, e.clone()); }
    let _ = w.set_focus();
    Ok(())
}

/// YouTube's TV view (youtube.com/tv): it wants a TV's name and the pad as a remote.
fn is_tv_url(u: &tauri::Url) -> bool {
    u.host_str().map(|h| h == "youtube.com" || h == "www.youtube.com").unwrap_or(false) && (u.path() == "/tv" || u.path().starts_with("/tv/"))
}

fn is_web(label: &str) -> bool { label == LABEL || label.starts_with("web-") }

/// Closes one window of the browser. The first one takes every pop-up with it.
fn close_one(app: &AppHandle, label: &str) {
    if label == LABEL { return close(app) }
    if let Some(w) = app.get_webview_window(label) { let _ = w.close(); }
}

fn close_all(app: &AppHandle) {
    for (l, w) in app.webview_windows() { if is_web(&l) { let _ = w.close(); } }
}

pub fn close(app: &AppHandle) {
    close_all(app);
    if let Some(m) = app.get_webview_window("main") { let _ = m.set_focus(); }
}

pub fn is_open(app: &AppHandle) -> bool { app.webview_windows().keys().any(|l| is_web(l)) }

const BAR_JS: &str = include_str!("web_bar.js");
const ESC_JS: &str = include_str!("web_esc.js");
const NAV_JS: &str = include_str!("web_nav.js");

#[cfg(test)]
mod tests {
    #[test]
    fn the_bar_knows_its_mode_and_title_safely() {
        let s = super::bar_script("game", "A \"quoted\" </script> name", "#a5b4fc\";alert(1)//");
        assert!(s.contains("__obsAccent=\"#ffffff\""));
        assert!(super::esc_script("Hold \"Esc\"", "#a5b4fc").starts_with("window.__obsEscText=\"Hold \\\"Esc\\\"\";window.__obsAccent=\"#a5b4fc\";"));
        assert!(s.starts_with("window.__obsMode=\"game\";window.__obsTitle=\"A \\\"quoted\\\" </script> name\";"));
    }

    #[test]
    fn the_tv_view_is_recognised_only_on_youtube() {
        let u = |s: &str| s.parse::<tauri::Url>().unwrap();
        assert!(super::is_tv_url(&u("https://www.youtube.com/tv")) && super::is_tv_url(&u("https://youtube.com/tv#/search?q=a")));
        assert!(!super::is_tv_url(&u("https://www.youtube.com/watch?v=1")) && !super::is_tv_url(&u("https://evil.example/tv")) && !super::is_tv_url(&u("https://www.youtube.com/tvx")));
        assert!(super::nav_script(true, "#a5b4fc\";x").starts_with("window.__obsTv=true;window.__obsAccent=\"#ffffff\";"));
    }

    #[test]
    fn only_the_browsers_own_windows_count() {
        assert!(super::is_web("web") && super::is_web("web-3"));
        assert!(!super::is_web("main") && !super::is_web("website"));
    }
}
