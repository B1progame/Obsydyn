//! One window: our own title bar and pages ("ui", the only webview that may call the shell) and the
//! server's website ("site", a second webview with no capability and no command).

use crate::{rules, system};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::webview::{DownloadEvent, NewWindowResponse, WebviewBuilder};
use tauri::window::{Color, WindowBuilder};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, Url, Webview, WebviewUrl, Window, WindowEvent};

pub const NAME: &str = "Obsydyn Lite";
const BAR: f64 = 44.0;
const DARK: Color = Color(7, 8, 13, 255);

#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Settings {
    pub origin: String,
    /// x, y, width, height in screen pixels
    pub place: Option<(i32, i32, u32, u32)>,
    pub maximized: bool,
    pub tray: bool,
    pub tray_told: bool,
    pub dnd: bool,
    pub shortcut: bool,
    /// the language chosen on the website; empty: the system's
    pub lang: String,
}
impl Default for Settings {
    fn default() -> Self { Settings { origin: String::new(), place: None, maximized: false, tray: true, tray_told: false, dnd: false, shortcut: false, lang: String::new() } }
}

pub struct State {
    pub settings: Mutex<Settings>,
    file: PathBuf,
    /// "welcome", "offline" or "site"
    page: Mutex<String>,
    pub muted: AtomicBool,
    /// a sign-in mail was pasted: its Firebase step may load once
    mail: AtomicBool,
    pub update: Mutex<Option<system::Update>>,
    /// the shell's own question standing in "ui": its id and where the answer goes (None: it is shown)
    pub ask: Mutex<Option<(String, std::sync::mpsc::Sender<Option<bool>>)>>,
    /// the window's own menu is open
    pub menu: AtomicBool,
}

/// Only in a development build: a test server on this computer, a hidden window and its own data folder.
pub fn dev(name: &str) -> Option<String> { cfg!(debug_assertions).then(|| std::env::var(name).ok()).flatten() }
fn testing() -> bool { dev("OBSYDYN_LITE_DEV").is_some() }

pub fn say(de: &'static str, en: &'static str) -> &'static str {
    let chosen = lock(&CHOSEN).clone();
    let lang = if chosen.is_empty() { system::system_language() } else { chosen.as_str() };
    match lang { "de" => de, "en" => en, other => texts().get(other).and_then(|t| t.get(en)).and_then(|t| t.as_str()).unwrap_or(en) }
}

static CHOSEN: Mutex<String> = Mutex::new(String::new());

/// The same file the welcome page and the Linux shell read; what stands after "export default" is plain JSON.
fn texts() -> &'static serde_json::Value {
    static TEXTS: std::sync::OnceLock<serde_json::Value> = std::sync::OnceLock::new();
    TEXTS.get_or_init(|| {
        let file = include_str!("../../web/texts.mjs");
        let json = file.split_once("export default ").map_or("", |(_, j)| j.trim().trim_end_matches(';'));
        serde_json::from_str(json).unwrap_or_default()
    })
}

/// What was chosen on the website, read from its page now and then: kept, and the menu follows.
pub fn follow_language(app: &AppHandle, lang: &str) {
    if lang.is_empty() || (lang != "de" && lang != "en" && texts().get(lang).is_none()) || *lock(&CHOSEN) == lang { return }
    *lock(&CHOSEN) = lang.to_string();
    state(app).change(|s| s.lang = lang.to_string());
    new_tray_menu(app);
    if let Some(ui) = app.get_webview("ui") { let _ = ui.eval(format!("window.speak && window.speak({})", serde_json::json!(lang))); }
}

impl State {
    pub fn change(&self, f: impl FnOnce(&mut Settings)) {
        let mut s = lock(&self.settings);
        f(&mut s);
        let _ = std::fs::write(&self.file, serde_json::to_vec_pretty(&*s).unwrap_or_default());
    }
    pub fn get(&self) -> Settings { lock(&self.settings).clone() }
}
pub fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }
pub fn state(app: &AppHandle) -> tauri::State<'_, State> { app.state::<State>() }

fn browser_args() -> String {
    // wry's own defaults, then: a page in the tray keeps ringing and is not slowed down
    let mut a = String::from("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows");
    if let Some(port) = dev("OBSYDYN_LITE_CDP") { a += &format!(" --remote-debugging-port={port} --use-fake-device-for-media-stream"); }
    a
}

fn window(app: &AppHandle) -> Option<Window> { app.get_window("main") }
fn site(app: &AppHandle) -> Option<Webview> { app.get_webview("site") }

fn layout(app: &AppHandle) {
    let Some(w) = window(app) else { return };
    let (Ok(size), Ok(scale)) = (w.inner_size(), w.scale_factor()) else { return };
    let size = size.to_logical::<f64>(scale);
    if let Some(ui) = app.get_webview("ui") {
        let _ = ui.set_position(LogicalPosition::new(0.0, 0.0));
        let _ = ui.set_size(size);
    }
    if let Some(s) = site(app) {
        let _ = s.set_position(LogicalPosition::new(0.0, BAR));
        let _ = s.set_size(LogicalSize::new(size.width, (size.height - BAR).max(1.0)));
    }
}

/// The site is visible only when it has loaded and the window is: a hidden page knows it is hidden and
/// sends its notifications.
fn refresh(app: &AppHandle) {
    let Some(w) = window(app) else { return };
    let seen = w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false);
    let loaded = *lock(&state(app).page) == "site" && lock(&state(app).ask).is_none() && !state(app).menu.load(Ordering::SeqCst);
    if let Some(s) = site(app) { let _ = if loaded && (seen || testing() && dev("OBSYDYN_LITE_TRAY").is_none()) { s.show() } else { s.hide() }; }
}

fn show_page(app: &AppHandle, page: &str) {
    *lock(&state(app).page) = if page == "link" { "welcome".into() } else { page.into() };
    if page == "link" { if let Some(s) = site(app) { let _ = s.hide(); } } else { refresh(app); }
    if let Some(ui) = app.get_webview("ui") {
        let _ = ui.eval(format!("window.show && window.show({})", serde_json::to_string(page).unwrap_or_default()));
    }
}

pub fn open(app: &AppHandle) {
    let Some(w) = window(app) else { return };
    if !testing() {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    refresh(app);
}

fn remember_place(app: &AppHandle) {
    let Some(w) = window(app) else { return };
    if w.is_minimized().unwrap_or(false) { return }
    let max = w.is_maximized().unwrap_or(false);
    let (Ok(p), Ok(s)) = (w.outer_position(), w.inner_size()) else { return };
    state(app).change(|c| {
        c.maximized = max;
        if !max { c.place = Some((p.x, p.y, s.width, s.height)); }
    });
}

fn create_site(app: &AppHandle, url: Url) -> tauri::Result<()> {
    if let Some(s) = site(app) { return s.navigate(url) }
    let Some(w) = window(app) else { return Ok(()) };
    let (a, b, c) = (app.clone(), app.clone(), app.clone());
    let mut builder = WebviewBuilder::new("site", WebviewUrl::External("about:blank".parse().expect("fixed")))
        .background_color(DARK)
        .additional_browser_args(&browser_args())
        .initialization_script(include_str!("init.js"))
        .on_navigation(move |u| {
            let st = state(&a);
            let text = u.as_str();
            if text == "about:blank" || rules::same_server(text, &st.get().origin, testing()) { return true }
            if st.mail.load(Ordering::SeqCst) && rules::mail_step(text) { st.mail.store(false, Ordering::SeqCst); return true }
            system::in_browser(text);
            false
        })
        .on_new_window(move |u, _| {
            let _ = &b;
            system::in_browser(u.as_str());
            NewWindowResponse::Deny
        })
        .on_download(move |_, event| match event {
            // never saved without the person choosing where
            DownloadEvent::Requested { destination, .. } => !testing() && system::save_as(destination),
            _ => { let _ = &c; true }
        });
    // the same folder as "ui": one browser process for both
    if let Some(d) = dev("OBSYDYN_LITE_DATA") { builder = builder.data_directory(PathBuf::from(d).join("webview")); }
    let size = w.inner_size()?.to_logical::<f64>(w.scale_factor()?);
    let s = w.add_child(builder, LogicalPosition::new(0.0, BAR), LogicalSize::new(size.width, (size.height - BAR).max(1.0)))?;
    s.hide()?;
    system::menu_key(&s, app.clone());
    let app2 = app.clone();
    system::guard(&s, app2, |app, ok| show_page(app, if ok { "site" } else { "offline" }))?;
    s.navigate(url)
}

fn only_ui(w: &Webview) -> Result<(), String> { if w.label() == "ui" { Ok(()) } else { Err("not allowed".into()) } }

#[tauri::command(async)]
fn state_now(webview: Webview, app: AppHandle) -> Result<serde_json::Value, String> {
    only_ui(&webview)?;
    let st = state(&app);
    Ok(serde_json::json!({ "origin": st.get().origin, "dev": testing(), "page": lock(&st.page).clone(), "lang": st.get().lang }))
}

/// A server answers "I am Obsydyn Online" before it is remembered.
#[tauri::command(async)]
fn connect(webview: Webview, app: AppHandle, origin: String, url: String) -> Result<(), String> {
    only_ui(&webview)?;
    if !rules::same_server(&url, &origin, testing()) { return Err("invalid".into()) }
    let info: serde_json::Value = ureq::builder().redirects(0).timeout(Duration::from_secs(12)).build()
        .get(&format!("{origin}/api/server-info")).call().map_err(|_| "nothere")?.into_json().map_err(|_| "nothere")?;
    if info["product"] != "obsydyn-online" { return Err("nothere".into()) }
    state(&app).change(|s| s.origin = origin);
    create_site(&app, Url::parse(&url).map_err(|_| "invalid")?).map_err(|_| "nothere".into())
}

#[tauri::command(async)]
fn open_link(webview: Webview, app: AppHandle, url: String, mail: bool) -> Result<(), String> {
    only_ui(&webview)?;
    let st = state(&app);
    let ok = if mail { rules::mail_step(&url) } else { rules::same_server(&url, &st.get().origin, testing()) };
    if !ok { return Err("other".into()) }
    st.mail.store(mail, Ordering::SeqCst);
    create_site(&app, Url::parse(&url).map_err(|_| "invalid")?).map_err(|_| "nothere".into())
}

#[tauri::command(async)]
fn retry(webview: Webview, app: AppHandle) -> Result<(), String> {
    only_ui(&webview)?;
    let origin = state(&app).get().origin;
    create_site(&app, Url::parse(&origin).map_err(|_| "invalid")?).map_err(|_| "nothere".into())
}

fn forget(app: &AppHandle) {
    state(app).change(|s| s.origin.clear());
    if let Some(s) = site(app) { let _ = s.close(); }
    show_page(app, "welcome");
    open(app);
}

#[tauri::command(async)]
fn change_server(webview: Webview, app: AppHandle) -> Result<(), String> { only_ui(&webview)?; forget(&app); Ok(()) }

#[tauri::command(async)]
fn window_do(webview: Webview, what: String) -> Result<(), String> {
    only_ui(&webview)?;
    let w = webview.window();
    match what.as_str() {
        "min" => w.minimize(),
        "max" => if w.is_maximized().unwrap_or(false) { w.unmaximize() } else { w.maximize() },
        _ => w.close(),
    }.map_err(|e| e.to_string())
}

/// One line of the menu. The tray and the window's own menu are made from the same list.
#[derive(serde::Serialize)]
struct Entry { id: &'static str, text: String, check: Option<bool> }

fn entries(app: &AppHandle) -> Vec<Entry> {
    let st = state(app);
    let s = st.get();
    let item = |id: &'static str, text: &str| Entry { id, text: text.into(), check: None };
    let check = |id: &'static str, text: &str, on: bool| Entry { id, text: text.into(), check: Some(on) };
    let line = || item("-", "");
    let mut m = vec![
        item("open", say("Öffnen", "Open")),
        check("mute", say("Mikrofon stumm", "Mute microphone"), st.muted.load(Ordering::SeqCst)),
        check("dnd", say("Nicht stören", "Do not disturb"), s.dnd),
        line(),
    ];
    if !s.origin.is_empty() {
        m.push(item("link", say("Link öffnen", "Open a link")));
        m.push(item("server", say("Server wechseln", "Change server")));
    }
    m.push(check("tray", say("Beim Schließen im Infobereich bleiben", "Keep in the tray when closed"), s.tray));
    m.push(check("autostart", say("Mit Windows starten", "Start with Windows"), system::autostart()));
    m.push(check("shortcut", say("Stumm mit Strg+Alt+M", "Mute with Ctrl+Alt+M"), s.shortcut));
    let update = lock(&st.update).clone();
    if let Some(u) = update { m.push(item("update", &format!("{} {}", say("Aktualisieren auf", "Update to"), u.version))); }
    m.push(line());
    m.push(item("quit", say("Beenden", "Quit")));
    m
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let m = Menu::new(app)?;
    for e in entries(app) {
        match e.check {
            Some(on) => m.append(&CheckMenuItem::with_id(app, e.id, &e.text, true, on, None::<&str>)?)?,
            None if e.id == "-" => m.append(&PredefinedMenuItem::separator(app)?)?,
            None => m.append(&MenuItem::with_id(app, e.id, &e.text, true, None::<&str>)?)?,
        }
    }
    Ok(m)
}

/// The window's own menu is drawn by "ui"; the server's page is hidden while it is open.
#[tauri::command(async)]
fn show_menu(webview: Webview, app: AppHandle) -> Result<Vec<serde_json::Value>, String> {
    only_ui(&webview)?;
    state(&app).menu.store(true, Ordering::SeqCst);
    if let Some(s) = site(&app) { let _ = s.hide(); }
    let _ = webview.set_focus();
    entries(&app).iter().map(|e| serde_json::to_value(e).map_err(|e| e.to_string())).collect()
}

/// A choice in that menu; an empty id only closes it.
#[tauri::command(async)]
fn menu_do(webview: Webview, app: AppHandle, id: String) -> Result<(), String> {
    only_ui(&webview)?;
    state(&app).menu.store(false, Ordering::SeqCst);
    if !id.is_empty() { chosen(&app, &id); }
    refresh(&app);
    if *lock(&state(&app).page) == "site" { if let Some(s) = site(&app) { let _ = s.set_focus(); } }
    Ok(())
}

/// F10 pressed on the server's page: "ui" opens its menu.
pub fn open_menu(app: &AppHandle) {
    if let Some(ui) = app.get_webview("ui") { let _ = ui.eval("window.openMenu && window.openMenu()"); }
}

/// The answer of the shell's own question. Only "ui" may give it, never the server's page.
#[tauri::command(async)]
fn answer_ask(webview: Webview, app: AppHandle, id: String, yes: Option<bool>) -> Result<(), String> {
    only_ui(&webview)?;
    if let Some((asked, tx)) = lock(&state(&app).ask).as_ref() { if *asked == id { let _ = tx.send(yes); } }
    Ok(())
}

/// Asks inside the window, so a controller can answer: the server's page is hidden while it stands.
/// None: the question could not be shown here (the caller then uses the system's box).
pub fn ask(app: &AppHandle, id: String, title: &str, lines: &[&str], no: &str, yes: &str, within: Duration) -> Option<bool> {
    let ui = app.get_webview("ui")?;
    let (tx, rx) = std::sync::mpsc::channel();
    *lock(&state(app).ask) = Some((id.clone(), tx));
    state(app).menu.store(false, Ordering::SeqCst);
    open(app);
    if let Some(s) = site(app) { let _ = s.hide(); }
    let _ = ui.set_focus();
    if let Some(w) = window(app) { if !testing() { let _ = w.set_always_on_top(true); } }
    let q = serde_json::json!({ "id": id, "title": title, "lines": lines, "no": no, "yes": yes });
    let _ = ui.eval(format!("window.ask && window.ask({q})"));
    let answer = match rx.recv_timeout(Duration::from_secs(3)) {
        Ok(first) => Some(match first { Some(a) => a, None => rx.recv_timeout(within).ok().flatten().unwrap_or(false) }),
        Err(_) => None,
    };
    *lock(&state(app).ask) = None;
    let _ = ui.eval("window.askDone && window.askDone()");
    if let Some(w) = window(app) { let _ = w.set_always_on_top(false); }
    refresh(app);
    if let Some(s) = site(app) { let _ = s.set_focus(); }
    answer
}

/// The check marks are rebuilt after every change.
pub fn new_tray_menu(app: &AppHandle) {
    if let (Some(tray), Ok(m)) = (app.tray_by_id("tray"), menu(app)) { let _ = tray.set_menu(Some(m)); }
}

pub fn set_muted(app: &AppHandle, on: bool) {
    state(app).muted.store(on, Ordering::SeqCst);
    if let Some(s) = site(app) { let _ = s.eval(format!("window.__lite && window.__lite.mute({on})")); }
    new_tray_menu(app);
}

fn chosen(app: &AppHandle, id: &str) {
    let st = state(app);
    let s = st.get();
    match id {
        "open" => open(app),
        "mute" => return set_muted(app, !st.muted.load(Ordering::SeqCst)),
        "dnd" => st.change(|c| c.dnd = !s.dnd),
        "tray" => st.change(|c| c.tray = !s.tray),
        "shortcut" => { st.change(|c| c.shortcut = !s.shortcut); system::shortcut(app, !s.shortcut); }
        "autostart" => system::set_autostart(!system::autostart()),
        "link" => { open(app); show_page(app, "link"); }
        "server" => forget(app),
        "update" => {
            let app = app.clone();
            std::thread::spawn(move || if system::install_update(&app).is_err() { system::toast(&app, NAME, say("Das Update ließ sich nicht laden.", "The update could not be downloaded.")) });
        }
        "quit" => { remember_place(app); app.exit(0) }
        _ => {}
    }
    new_tray_menu(app);
}

fn closing(app: &AppHandle) {
    remember_place(app);
    let st = state(app);
    let s = st.get();
    if !s.tray { return app.exit(0) }
    if let Some(w) = window(app) { let _ = w.hide(); }
    refresh(app);
    if !s.tray_told {
        system::toast(app, NAME, say("Läuft im Infobereich weiter, damit Anrufe klingeln. Das kannst du im Menü abschalten.", "Keeps running in the tray so calls can ring. You can switch that off in the menu."));
        st.change(|c| c.tray_told = true);
    }
}

pub fn run() {
    let Some(first) = system::single_instance(dev("OBSYDYN_LITE_DATA").as_deref().unwrap_or("")) else { return };
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![state_now, connect, open_link, retry, change_server, window_do, show_menu, menu_do, answer_ask])
        .on_menu_event(|app, event| chosen(app, event.id().as_ref()))
        .on_window_event(|w, event| match event {
            WindowEvent::CloseRequested { api, .. } => { api.prevent_close(); closing(w.app_handle()) }
            WindowEvent::Resized(_) => { layout(w.app_handle()); refresh(w.app_handle()) }
            _ => {}
        })
        .setup(move |app| {
            let handle = app.handle().clone();
            let dir = dev("OBSYDYN_LITE_DATA").map(PathBuf::from).map_or_else(|| app.path().app_config_dir(), Ok)?;
            std::fs::create_dir_all(&dir)?;
            let file = dir.join("settings.json");
            let settings: Settings = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            app.manage(State { page: Mutex::new(if settings.origin.is_empty() { "welcome" } else { "site" }.into()), settings: Mutex::new(settings.clone()), file,
                muted: AtomicBool::new(false), mail: AtomicBool::new(false), update: Mutex::new(None), ask: Mutex::new(None), menu: AtomicBool::new(false) });

            let w = WindowBuilder::new(app, "main").title(NAME).decorations(false).shadow(true).background_color(DARK)
                .inner_size(1100.0, 760.0).min_inner_size(480.0, 420.0).visible(false).build()?;
            if let Some((x, y, width, height)) = settings.place {
                // only back to a place that still exists: a screen may be gone
                let there = w.available_monitors()?.iter().any(|m| {
                    let (p, s) = (m.position(), m.size());
                    x + 40 >= p.x && x + 40 < p.x + s.width as i32 && y >= p.y - 10 && y + 20 < p.y + s.height as i32
                });
                if there { w.set_position(PhysicalPosition::new(x, y))?; w.set_size(PhysicalSize::new(width, height))?; }
            }
            if settings.maximized { w.maximize()?; }
            let mut ui = WebviewBuilder::new("ui", WebviewUrl::App("index.html".into())).background_color(DARK).additional_browser_args(&browser_args());
            if let Some(d) = dev("OBSYDYN_LITE_DATA") { ui = ui.data_directory(PathBuf::from(d).join("webview")); }
            w.add_child(ui, LogicalPosition::new(0.0, 0.0), w.inner_size()?.to_logical::<f64>(w.scale_factor()?))?;

            let mut tray = tauri::tray::TrayIconBuilder::with_id("tray").tooltip(NAME).menu(&menu(&handle)?).show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let tauri::tray::TrayIconEvent::Click { button: tauri::tray::MouseButton::Left, button_state: tauri::tray::MouseButtonState::Up, .. } = event { open(tray.app_handle()) }
                });
            if let Some(icon) = app.default_window_icon() { tray = tray.icon(icon.clone()); }
            tray.build(app)?;

            *lock(&CHOSEN) = settings.lang.clone();
            new_tray_menu(&handle);
            first.listen(handle.clone());
            crate::handoff::start(&handle);
            if settings.shortcut { system::shortcut(&handle, true); }
            if !testing() && !std::env::args().any(|a| a == "--tray") { w.show()?; }
            if !settings.origin.is_empty() {
                let url = Url::parse(&settings.origin)?;
                let h = handle.clone();
                std::thread::spawn(move || { let _ = create_site(&h, url); });
            }
            system::watch_quiet(handle.clone());
            if !testing() { system::look_for_update(handle.clone()); }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Obsydyn Lite could not start");
}
