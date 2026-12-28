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
/// The microphone key of the keyboard in a page asks through this address: `/listen`, `/stop`, `/cancel`.
const SAY_HOST: &str = "say.obsydyn.invalid";
static POPUPS: AtomicUsize = AtomicUsize::new(0);

/// What every window of the browser is set up with.
#[derive(Clone)]
struct Ctx { mode: String, title: String, accent: String, esc: String, say: String, engine: Option<Arc<adblock::Engine>>, youtube: bool, tv: bool }

/// The bar, written into every page the browser opens (main frame only). `mode` is "media" (B goes
/// back, View closes) or "game" (the controller belongs to the game: hold View to close).
fn bar_script(mode: &str, title: &str, accent: &str) -> String {
    let title = serde_json::to_string(title).unwrap_or_else(|_| "\"\"".into());
    let mode = serde_json::to_string(mode).unwrap_or_else(|_| "\"media\"".into());
    // only a colour like #a5b4fc reaches the page
    let ac = if accent.len() == 7 && accent.starts_with('#') && accent[1..].chars().all(|c| c.is_ascii_hexdigit()) { accent } else { "#ffffff" };
    format!("window.__obsMode={mode};window.__obsTitle={title};window.__obsAccent=\"{ac}\";\n{}", BAR_JS)
}

/// Only a colour like #a5b4fc reaches the page.
fn colour(a: &str) -> &str { if a.len() == 7 && a.starts_with('#') && a[1..].chars().all(|c| c.is_ascii_hexdigit()) { a } else { "#ffffff" } }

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
        .initialization_script(PAD_JS)
        .initialization_script(format!("window.__obsMode={:?};window.__obsAccent={:?};window.__obsSay={};\n{OSK_JS}", if ctx.mode == "game" { "game" } else { "media" }, colour(&ctx.accent), say_texts(&ctx.say)))
        .initialization_script(bar_script(&ctx.mode, &ctx.title, &ctx.accent))
        .initialization_script(nav_script(ctx.tv, &ctx.accent))
        .initialization_script_for_all_frames(esc_script(&ctx.esc, &ctx.accent))
        .on_navigation(move |url| {
            if url.host_str() == Some(CLOSE_HOST) {
                let (h, l) = (h.clone(), l1.clone());
                std::thread::spawn(move || close_one(&h, &l));
                return false;
            }
            if url.host_str() == Some(SAY_HOST) { say(&h, &l1, url.path()); return false }
            url.scheme() == "https" || url.scheme() == "http" || url.scheme() == "about" || url.scheme() == "blob" || url.scheme() == "data"
        })
        .on_new_window(move |url, features| {
            if url.host_str() == Some(SAY_HOST) { say(&h2, &l2, url.path()); return tauri::webview::NewWindowResponse::Deny }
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
                        keep_logins(&w);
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

/// The engine's own password store, which asks before it keeps anything. It lies encrypted for this Windows account in the
/// profile's own folder; Obsydyn never sees a password. (On Linux the engine has none: sign-ins stay through cookies.)
fn keep_logins(w: &tauri::WebviewWindow) {
    #[cfg(windows)]
    let _ = w.with_webview(|pw| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use windows::core::Interface;
        let Ok(s) = pw.controller().CoreWebView2().and_then(|c| c.Settings()).and_then(|s| s.cast::<ICoreWebView2Settings4>()) else { return };
        let _ = s.SetIsPasswordAutosaveEnabled(true);
        let _ = s.SetIsGeneralAutofillEnabled(true);
    });
    #[cfg(not(windows))]
    let _ = w;
}

/// Deletes a removed profile's web sign-ins. Best effort: a page of that profile is closed first.
pub fn forget_profile(app: &AppHandle, profile: i64) {
    close_all(app);
    let Ok(data) = app.path().app_local_data_dir() else { return };
    let dir = data.join("web").join(format!("p{}", profile.max(0)));
    // the web view lets go of its files a moment after it closed
    std::thread::spawn(move || for _ in 0..20 {
        if !dir.exists() || std::fs::remove_dir_all(&dir).is_ok() { break }
        std::thread::sleep(std::time::Duration::from_millis(500));
    });
}

/// `profile` keeps each profile's sign-ins apart: every profile has its own cookies and storage.
/// `block` lists the blockers that are on ("easylist,ubo,easyprivacy,youtube"); empty is off.
pub fn open(app: &AppHandle, url: &str, title: &str, mode: &str, accent: &str, profile: i64, esc_text: &str, block: &str, say: &str) -> Result<(), String> {
    let u: tauri::Url = url.parse().map_err(|_| "Not a web address".to_string())?;
    if u.scheme() != "https" && u.scheme() != "http" { return Err("Only web addresses open here".into()) }
    if let Ok(mut l) = LANG.lock() { *l = serde_json::from_str::<serde_json::Value>(say).ok().and_then(|v| Some(v["lang"].as_str()?.to_string())).unwrap_or_default() }
    close_all(app);
    // the page before it needs a moment to go: its name is taken until then
    for _ in 0..40 { if app.get_webview_window(LABEL).is_none() { break } std::thread::sleep(std::time::Duration::from_millis(50)); }
    let full = app.get_webview_window("main").and_then(|m| m.is_fullscreen().ok()).unwrap_or(true);
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("web").join(format!("p{}", profile.max(0)));
    let _ = std::fs::create_dir_all(&data);
    // YouTube's TV view sends every browser that is not a TV to youtube.com: it gets a smart TV's
    // name (a Chromium-based one, like the engine here), so it stays on the controller-friendly view
    let tv = is_tv_url(&u);
    let ids: Vec<String> = block.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect();
    let ctx = Ctx {
        mode: mode.into(), title: title.into(), accent: accent.into(), esc: esc_text.into(), say: say.into(),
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
    keep_logins(&w);
    if let Some(e) = &ctx.engine { crate::ads::attach(&w, e.clone()); }
    // an ordinary site is made for a desk: on a big screen seen from the couch it is drawn larger
    if !tv && mode != "game" && full {
        let high = app.get_webview_window("main").and_then(|m| Some(m.inner_size().ok()?.height as f64 / m.scale_factor().ok()?)).unwrap_or(1080.0);
        let _ = w.set_zoom(couch_zoom(high));
    }
    let _ = w.set_focus();
    Ok(())
}

/// How much larger, for a screen this many points high: as on a Full HD screen, never smaller than the site itself.
fn couch_zoom(high: f64) -> f64 { (high / 1080.0).clamp(1.0, 2.0) }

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

/// The browser window the person is looking at, if it is the one in front.
pub fn in_front(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    app.webview_windows().into_iter().find(|(l, w)| is_web(l) && crate::gamebar::focused(w)).map(|(_, w)| w)
}

/// The texts for the microphone key, as an object; nothing when speech typing cannot work here, and then the key is not shown.
fn say_texts(say: &str) -> String {
    match serde_json::from_str::<serde_json::Value>(say) { Ok(v) if v.is_object() && crate::dictate::engine_file().is_some() => v.to_string(), _ => "null".into() }
}

/// When A or Y of the PlayStation pad went down last (milliseconds of the system clock).
static FACE_AT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
fn now_ms() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

/// Whether a person really presses A, Y or the mouse at this moment. A page can pretend anything inside itself, so the
/// microphone never starts on the page's word alone.
fn really_pressed() -> bool {
    if now_ms().saturating_sub(FACE_AT.load(Ordering::Relaxed)) < 700 { return true }
    #[cfg(windows)]
    unsafe {
        use windows_sys::Win32::UI::Input::{KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON}, XboxController::{XInputGetState, XINPUT_STATE}};
        if GetAsyncKeyState(VK_LBUTTON as i32) < 0 { return true }
        (0..4).any(|i| { let mut s: XINPUT_STATE = std::mem::zeroed(); XInputGetState(i, &mut s) == 0 && s.Gamepad.wButtons & 0x9000 != 0 })
    }
    #[cfg(target_os = "linux")]
    { crate::gamebar_linux::face_pressed_lately() }
    #[cfg(not(any(windows, target_os = "linux")))]
    { false }
}

/// Speech for a text field of a page: only for the page in front, over https, and while the person presses the key. The page
/// gets the finished text and never the sound, and nothing at all once it has moved on to another site.
fn say(app: &AppHandle, label: &str, path: &str) {
    static OURS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    match path {
        "/stop" if OURS.load(Ordering::SeqCst) => crate::dictate::stop(),
        "/cancel" if OURS.load(Ordering::SeqCst) => crate::dictate::cancel(),
        "/listen" => {
            if !really_pressed() || !in_front(app).is_some_and(|w| w.label() == label) || OURS.swap(true, Ordering::SeqCst) { return }
            let (app, label) = (app.clone(), label.to_string());
            std::thread::spawn(move || {
                let site = |w: &tauri::WebviewWindow| w.url().ok().filter(|u| u.scheme() == "https").and_then(|u| u.host_str().map(String::from));
                if let Some((w, from)) = app.get_webview_window(&label).and_then(|w| { let s = site(&w)?; Some((w, s)) }) {
                    let tell = |what: &str, v: serde_json::Value| if site(&w).as_deref() == Some(&from) { let _ = w.eval(format!("window.__obsOsk&&window.__obsOsk.heard({what:?},{v})")); };
                    if !crate::dictate::ready(&app) { tell("setup", "".into()) } else {
                        tell("level", 0.into());
                        let lang = LANG.lock().map(|l| l.clone()).unwrap_or_default();
                        let done = std::sync::atomic::AtomicBool::new(false);
                        let said = std::thread::scope(|s| {
                            s.spawn(|| while !done.load(Ordering::SeqCst) {
                                std::thread::sleep(std::time::Duration::from_millis(100));
                                // gone to another site or closed: nobody is waiting for the words
                                if site(&w).as_deref() != Some(&from) { crate::dictate::cancel(); break }
                                let l = crate::dictate::dictate_level();
                                if l.writing { tell("writing", "".into()) } else { tell("level", l.level.into()) }
                            });
                            let r = crate::dictate::listen(&app, &lang);
                            done.store(true, Ordering::SeqCst);
                            r
                        });
                        match said { Ok(t) => tell("text", t.into()), Err(e) => tell("error", e.into()) }
                    }
                }
                OURS.store(false, Ordering::SeqCst);
            });
        }
        _ => {}
    }
}
/// The language Obsydyn speaks, for the speech in pages.
static LANG: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

/// The PlayStation pad's state for whoever is in front: a page of the browser, or Obsydyn's own screens.
/// The one that is left behind is told that everything was let go.
pub fn feed(app: &AppHandle, s: crate::padin::PadState) {
    if s.buttons & 0b1001 != 0 { FACE_AT.store(now_ms(), Ordering::Relaxed) }
    static TO_PAGE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    let page = in_front(app);
    if TO_PAGE.swap(page.is_some(), Ordering::Relaxed) != page.is_some() || !s.connected {
        let rest = crate::padin::PadState { buttons: 0, axes: [0.0; 4], lt: 0.0, rt: 0.0, ..s.clone() };
        for (l, w) in app.webview_windows() { if is_web(&l) { hand_in(&w, &rest) } }
        let _ = tauri::Emitter::emit(app, "pad-state", &rest);
        if !s.connected { return }
    }
    match page { Some(w) => hand_in(&w, &s), None => { let _ = tauri::Emitter::emit(app, "pad-state", s); } }
}
fn hand_in(w: &tauri::WebviewWindow, s: &crate::padin::PadState) {
    if let Ok(j) = serde_json::to_string(s) { let _ = w.eval(format!("window.__obsPadFeed&&window.__obsPadFeed({j})")); }
}

pub fn is_open(app: &AppHandle) -> bool { app.webview_windows().keys().any(|l| is_web(l)) }

const OSK_JS: &str = include_str!("web_osk.js");
const PAD_JS: &str = include_str!("web_pad.js");
const BAR_JS: &str = include_str!("web_bar.js");
const ESC_JS: &str = include_str!("web_esc.js");
const NAV_JS: &str = include_str!("web_nav.js");

#[cfg(test)]
mod tests {
    #[test]
    fn only_a_proper_object_reaches_the_page_as_speech_texts() {
        assert_eq!(super::say_texts("alert(1)"), "null");
        assert_eq!(super::say_texts("\"x\""), "null");
        if crate::dictate::engine_file().is_some() { assert_eq!(super::say_texts("{\"speak\":\"a\\\"b\"}"), "{\"speak\":\"a\\\"b\"}"); }
    }

    #[test]
    fn a_site_is_drawn_larger_on_a_big_screen_only() {
        assert_eq!((super::couch_zoom(1080.0), super::couch_zoom(800.0), super::couch_zoom(2160.0), super::couch_zoom(5000.0)), (1.0, 1.0, 2.0, 2.0));
    }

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
