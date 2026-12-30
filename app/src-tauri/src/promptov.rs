//! The live button prompt overlay: Obsydyn looks at the picture of the running game (screen capture
//! of its window, like OBS), finds button prompts (promptdet.rs) and draws the right symbol for the
//! controller in your hands on top, in its own transparent window that takes no clicks.
//! Nothing is injected into the game, nothing is hooked, no game memory or file is read or changed.
//!
//! The interface sends the settings (`prompt_overlay_config`) whenever they or the running game
//! change; this file keeps no settings of its own.

use crate::promptdet::{self, Evidence, Family, Mode, Target, Tracker};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "prompts";

#[derive(Clone, Deserialize, Default, Debug)]
pub struct Cfg {
    /// the switch is on and a game started by Obsydyn is running
    pub active: bool,
    /// "auto" (the controller in your hands), "xbox", "playstation" or "nintendo"
    pub target: String,
    /// "label" or "position"
    pub mode: String,
    /// what grey or white badges are: "auto" (Xbox), "xbox" or "nintendo"
    pub family: String,
    /// the switch of this very game is on: draw even when Steam lists no controller support for it
    #[serde(default)]
    pub forced: bool,
}

#[derive(Clone, Serialize, Default)]
pub struct Status {
    /// off, waiting, running, exclusive, unsupported, error
    pub state: String,
    pub message: String,
    pub found: usize,
    /// average time to look at one picture, in milliseconds
    pub ms: f32,
}

static CFG: Mutex<Option<Cfg>> = Mutex::new(None);
static STATUS: Mutex<Option<Status>> = Mutex::new(None);
static STARTED: AtomicBool = AtomicBool::new(false);
static TEST_UNTIL: Mutex<Option<Instant>> = Mutex::new(None);

fn set_status(state: &str, message: &str, found: usize, ms: f32) {
    if let Ok(mut s) = STATUS.lock() { *s = Some(Status { state: state.into(), message: message.into(), found, ms }) }
}

#[tauri::command(async)]
pub fn prompt_overlay_config(app: AppHandle, cfg: Cfg) -> Result<(), String> {
    *CFG.lock().map_err(|e| e.to_string())? = Some(cfg);
    if !STARTED.swap(true, Ordering::SeqCst) {
        std::thread::spawn(move || run(app));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn prompt_overlay_status() -> Status {
    STATUS.lock().ok().and_then(|s| s.clone()).unwrap_or_else(|| Status { state: "off".into(), ..Default::default() })
}

/// A short preview on this screen: the symbols of the chosen controller, drawn by the overlay window.
#[tauri::command(async)]
pub fn prompt_overlay_test(app: AppHandle, target: String, title: String, hint: String) -> Result<(), String> {
    let t = Target::parse(&target).unwrap_or_else(held_target);
    let w = window(&app)?;
    let mon = app.get_webview_window("main").and_then(|m| m.current_monitor().ok().flatten()).or_else(|| app.primary_monitor().ok().flatten()).ok_or("no screen")?;
    let _ = w.set_position(PhysicalPosition::new(mon.position().x, mon.position().y));
    let _ = w.set_size(PhysicalSize::new(mon.size().width, mon.size().height));
    *TEST_UNTIL.lock().map_err(|e| e.to_string())? = Some(Instant::now() + Duration::from_millis(6000));
    let sym = |r| promptdet::symbol(r, t);
    use promptdet::Role::*;
    let list = [South, East, West, North, Menu, View].map(sym);
    let data = serde_json::json!({ "symbols": list, "title": title, "hint": hint });
    let _ = w.show();
    crate::gate::click_through(&w);
    keep_on_top(&w);
    let _ = w.eval(&format!("window.__test({data})"));
    // the loop hides the window again after the preview
    if !STARTED.swap(true, Ordering::SeqCst) {
        let h = app.clone();
        std::thread::spawn(move || run(h));
    }
    Ok(())
}

fn held_target() -> Target {
    use std::sync::Mutex as M;
    static CACHE: M<Option<(Instant, Target)>> = M::new(None);
    let mut c = CACHE.lock().unwrap();
    if let Some((t, v)) = *c { if t.elapsed() < Duration::from_secs(3) { return v } }
    let v = Target::parse(crate::buttons::detect().key()).unwrap_or(Target::Xbox);
    *c = Some((Instant::now(), v));
    v
}

fn window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(w) = app.get_webview_window(LABEL) { return Ok(w) }
    if !crate::gate::main_alive(app) { return Err("Obsydyn is closed".into()) }
    let w = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("prompts.html".into()))
        .title("Obsydyn prompts")
        .inner_size(800.0, 450.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    crate::gate::click_through(&w);
    make_passive(&w);
    Ok(w)
}

/// No activation, no taskbar button, no mouse: the game keeps the focus.
#[cfg(windows)]
fn make_passive(w: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    if let Ok(h) = w.hwnd() {
        unsafe {
            let h = h.0 as isize as *mut core::ffi::c_void;
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex | (WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT | WS_EX_LAYERED) as isize);
        }
    }
}
#[cfg(not(windows))]
fn make_passive(_w: &tauri::WebviewWindow) {}

#[cfg(windows)]
fn keep_on_top(w: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    if let Ok(h) = w.hwnd() {
        unsafe { SetWindowPos(h.0 as isize as *mut core::ffi::c_void, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE) };
    }
}
#[cfg(not(windows))]
fn keep_on_top(_w: &tauri::WebviewWindow) {}

fn hide(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.eval("window.__p([])"); let _ = w.hide(); }
}

fn family_setting(s: &str) -> Option<Family> {
    match s { "xbox" => Some(Family::Xbox), "nintendo" => Some(Family::Nintendo), _ => None }
}

#[derive(Serialize, PartialEq)]
struct Box1 { id: u32, x: f32, y: f32, r: f32, s: &'static str }

/// Whether any controller is there. Without one there is nothing to show buttons for.
#[cfg(windows)]
fn pad_connected() -> bool {
    use windows_sys::Win32::UI::Input::XboxController::{XInputGetState, XINPUT_STATE};
    let mut s: XINPUT_STATE = unsafe { std::mem::zeroed() };
    if (0..4).any(|i| unsafe { XInputGetState(i, &mut s) } == 0) { return true }
    // PlayStation and Switch controllers are not XInput: a HID joystick or gamepad
    hidapi::HidApi::new().is_ok_and(|api| api.device_list().any(|d| d.usage_page() == 1 && (d.usage() == 4 || d.usage() == 5)))
}

/// Whether Steam's own app info lists no controller support for any of the running games.
/// Unknown games (other stores, no entry) are not "none".
#[cfg(windows)]
fn no_pad_support(app: &AppHandle) -> Option<bool> {
    let ids: Vec<Option<u32>> = {
        let st = app.state::<Mutex<crate::App>>();
        let a = st.try_lock().ok()?;
        a.runs.keys().filter(|id| !id.starts_with("app:")).map(|id| {
            let g = a.store.get_game(&obsydyn_core::GameId(id.clone())).ok().flatten()?;
            if g.source.key() != "steam" { return None }
            g.native_id.as_deref()?.parse().ok()
        }).collect()
    };
    let Some(ids) = ids.into_iter().collect::<Option<Vec<u32>>>() else { return Some(false) };
    if ids.is_empty() { return Some(false) }
    let Some(path) = crate::sources::steam_roots().iter().find_map(|r| obsydyn_adapters::steam_meta::appinfo_path(r)) else { return Some(false) };
    let Ok(info) = obsydyn_adapters::steam_meta::read_controller_info(&path, &ids) else { return Some(false) };
    Some(info.len() == ids.len() && info.iter().all(|(_, c)| c.support.is_empty() && !c.input_manifest))
}

#[cfg(not(windows))]
fn run(app: AppHandle) {
    loop {
        std::thread::sleep(Duration::from_millis(500));
        let test = TEST_UNTIL.lock().ok().and_then(|t| *t).map_or(false, |t| t > Instant::now());
        if test { continue }
        let active = CFG.lock().ok().and_then(|c| c.clone()).map_or(false, |c| c.active);
        set_status(if active { "unsupported" } else { "off" }, if active { "Not available on this system yet" } else { "" }, 0, 0.0);
        hide(&app);
    }
}

#[cfg(windows)]
fn run(app: AppHandle) {
    use crate::promptcap::Grabber;
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    let own_pid = std::process::id();
    let mut grabber: Option<(isize, Grabber)> = None;
    // four looks at the same place (about 0.4 s) before anything is drawn, gone the look it is not seen
    let mut tracker = Tracker::new(4, 0);
    let mut evidence = Evidence::default();
    let mut game_pid = 0u32;
    let mut pad: Option<(Instant, bool)> = None;
    let mut unsupported: Option<bool> = None;
    let mut last_dets: Vec<promptdet::Det> = Vec::new();
    let mut frame = (1usize, 1usize);
    let mut rect = (0i32, 0i32, 0u32, 0u32);
    let mut sent = String::new();
    let mut shown = false;
    let mut ms_avg = 0f32;
    let mut tick = 0u64;
    let mut failed_at: Option<(isize, Instant)> = None;
    loop {
        std::thread::sleep(Duration::from_millis(100));
        tick += 1;
        if TEST_UNTIL.lock().ok().and_then(|t| *t).map_or(false, |t| t > Instant::now()) { shown = true; continue }
        let cfg = CFG.lock().ok().and_then(|c| c.clone()).unwrap_or_default();
        let ov = app.get_webview_window(LABEL);
        let ov_hwnd = ov.as_ref().and_then(|w| w.hwnd().ok()).map_or(0, |h| h.0 as isize);
        let off = |grabber: &mut Option<(isize, Grabber)>, tracker: &mut Tracker, shown: &mut bool, sent: &mut String, state: &str, msg: &str| {
            *grabber = None; tracker.clear(); sent.clear();
            if *shown { hide(&app); *shown = false }
            set_status(state, msg, 0, 0.0);
        };
        // Obsydyn's window is gone: nothing is drawn, and nothing is looked at
        if !crate::gate::main_alive(&app) { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "off", ""); std::thread::sleep(Duration::from_millis(900)); continue }
        if !cfg.active { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "off", ""); std::thread::sleep(Duration::from_millis(400)); continue }
        let fg = unsafe { GetForegroundWindow() } as isize;
        // our own overlay in front (it never takes focus, but be safe): keep what we have
        if fg == ov_hwnd && ov_hwnd != 0 { continue }
        if fg == 0 { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "Waiting for the game window"); continue }
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(fg as *mut _, &mut pid) };
        if pid == own_pid { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "Paused while Obsydyn is in front"); continue }
        // only the running game's own window (its process or a program from its folder): never another program, never Explorer
        let exe = crate::gate::exe_of(pid);
        if exe.as_ref().and_then(|e| e.file_name()).is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("explorer.exe")) || !crate::gate::scope(&app).owns(pid, exe.as_deref()) {
            off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "Waiting for the game window"); continue
        }
        let (minimized, visible) = unsafe { (IsIconic(fg as *mut _) != 0, IsWindowVisible(fg as *mut _) != 0) };
        if minimized || !visible { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "Paused while the game is minimised"); continue }
        let mut cls = [0u16; 64];
        let n = unsafe { GetClassNameW(fg as *mut _, cls.as_mut_ptr(), 64) } as usize;
        let cls = String::from_utf16_lossy(&cls[..n]);
        if matches!(cls.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "XamlExplorerHostIslandWindow") {
            off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "Waiting for the game window"); continue
        }
        // exclusive full screen: Windows draws nothing on top of it
        if exclusive_fullscreen() {
            off(&mut grabber, &mut tracker, &mut shown, &mut sent, "exclusive", "Use borderless or windowed mode for the overlay"); continue
        }
        let Some(b) = bounds(fg) else { continue };
        // another game: it has to show its prompts again
        if pid != game_pid { game_pid = pid; evidence.reset(); unsupported = None }
        if pad.map_or(true, |(t, _)| t.elapsed() > Duration::from_secs(2)) { pad = Some((Instant::now(), pad_connected())) }
        if !pad.is_some_and(|p| p.1) { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "Connect a controller to see its buttons"); continue }
        if !cfg.forced {
            if unsupported.is_none() { unsupported = no_pad_support(&app) }
            if unsupported == Some(true) { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "This game has no controller support"); continue }
        }
        if b.2 < 480 || b.3 < 270 { off(&mut grabber, &mut tracker, &mut shown, &mut sent, "waiting", "Waiting for the game window"); continue }
        if grabber.as_ref().map(|g| g.0) != Some(fg) {
            if failed_at.map_or(false, |(h, t)| h == fg && t.elapsed() < Duration::from_secs(10)) { continue }
            tracker.clear(); last_dets.clear(); sent.clear();
            match Grabber::new(fg) {
                Ok(g) => { grabber = Some((fg, g)); failed_at = None }
                Err(m) => { failed_at = Some((fg, Instant::now())); set_status("error", &m, 0, 0.0); continue }
            }
        }
        let t0 = Instant::now();
        let got = grabber.as_mut().unwrap().1.grab();
        let dets = match got {
            Ok(Some(img)) => { frame = (img.w, img.h); last_dets = promptdet::detect(&img); let ms = t0.elapsed().as_secs_f32() * 1000.0; ms_avg = if ms_avg == 0.0 { ms } else { ms_avg * 0.9 + ms * 0.1 }; last_dets.clone() }
            // nothing changed in the window: the prompts are still where they were
            Ok(None) => last_dets.clone(),
            Err(m) => { grabber = None; set_status("error", &m, 0, 0.0); continue }
        };
        let tracks = evidence.filter(tracker.update(&dets));
        let target = Target::parse(&cfg.target).unwrap_or_else(held_target);
        let mode = Mode::parse(&cfg.mode);
        let fb = family_setting(&cfg.family);
        let boxes: Vec<Box1> = tracks.iter().map(|t| {
            let fam = promptdet::family_of(t.det.glyph, t.det.tint, fb);
            let role = promptdet::role_of(t.det.glyph, fam, mode);
            Box1 { id: t.id, x: t.det.cx / frame.0 as f32, y: t.det.cy / frame.1 as f32, r: t.det.r / frame.0 as f32, s: promptdet::symbol(role, target) }
        }).collect();
        set_status("running", "", boxes.len(), ms_avg);
        let Ok(w) = window(&app) else { continue };
        if rect != b {
            let _ = w.set_position(PhysicalPosition::new(b.0, b.1));
            let _ = w.set_size(PhysicalSize::new(b.2, b.3));
            rect = b;
        }
        if boxes.is_empty() && !shown { continue }
        if !shown { let _ = w.show(); crate::gate::click_through(&w); keep_on_top(&w); shown = true }
        if tick % 20 == 0 { keep_on_top(&w) }
        let json = serde_json::to_string(&boxes).unwrap_or_else(|_| "[]".into());
        if json != sent { let _ = w.eval(&format!("window.__p({json})")); sent = json }
    }
}

#[cfg(windows)]
fn bounds(hwnd: isize) -> Option<(i32, i32, u32, u32)> {
    use windows::Win32::Foundation::{HWND, RECT};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    let mut r = RECT::default();
    unsafe { DwmGetWindowAttribute(HWND(hwnd as *mut _), DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as *mut _, std::mem::size_of::<RECT>() as u32).ok()? };
    let (w, h) = (r.right - r.left, r.bottom - r.top);
    (w > 0 && h > 0).then_some((r.left, r.top, w as u32, h as u32))
}

#[cfg(windows)]
fn exclusive_fullscreen() -> bool {
    use windows::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
    unsafe { SHQueryUserNotificationState().map_or(false, |s| s == QUNS_RUNNING_D3D_FULL_SCREEN) }
}
