//! The control center bar over a running game.
//!
//! A short press of the PS (Guide) button while a game runs turns Obsydyn's own window into a see-through,
//! topmost layer over the still running game; only the bar is drawn in it (gamebar.svelte.ts). PS or Circle
//! puts the window back as it was and gives the game the focus again. Nothing is injected into or hooked into a
//! game, no process is suspended, no game memory is touched: only window calls of the desktop.
//!
//! Windows: a true exclusive fullscreen game cannot be covered, so Obsydyn comes to the front as before.
//! Linux: an X11 or Wayland desktop gets an "above, fullscreen, focused" window (Wayland may refuse, then the
//! window is put back); gamescope gets the overlay atoms Steam uses, only while Steam's own interface is not there.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// The interface needs the pad (a game is starting, a question is on screen).
static KEEP: AtomicBool = AtomicBool::new(false);
/// A game runs and the person wants the bar on a PS press.
static WANTED: AtomicBool = AtomicBool::new(false);
/// The bar is over the game now.
static OPEN: AtomicBool = AtomicBool::new(false);
static APP: OnceLock<AppHandle> = OnceLock::new();

/// Whether the reader in pad.rs must hold on to the controller even though a game runs.
pub fn keep_pad() -> bool { KEEP.load(Ordering::Relaxed) || WANTED.load(Ordering::Relaxed) || open() }
pub fn wanted() -> bool { WANTED.load(Ordering::Relaxed) }
pub fn open() -> bool { OPEN.load(Ordering::Relaxed) }

/// Whether a PS press that starts now may open the bar. With the bar open, or Obsydyn's own window in front,
/// the interface reads the button itself (nav.ts).
pub fn may_toggle(front: bool) -> bool { wanted() && !open() && !front && !just_closed() && !crate::pad::kbm_active() }

/// The press that closed the bar (read by the interface) must not open it again when a slower reader sees it.
fn just_closed() -> bool { CLOSED.lock().ok().and_then(|c| *c).is_some_and(|t| t.elapsed() < Duration::from_millis(200)) }
static CLOSED: std::sync::Mutex<Option<Instant>> = std::sync::Mutex::new(None);

/// Steam's own controller driver shows one pad a second time, as an Xbox pad: both readers see the same press,
/// and the second one would shut the bar the first one opened.
fn twice(last: &mut Option<Instant>, now: Instant) -> bool {
    if last.is_some_and(|l| now.duration_since(l) < Duration::from_millis(400)) { return true }
    *last = Some(now);
    false
}

pub fn toggle() {
    static LAST: std::sync::Mutex<Option<Instant>> = std::sync::Mutex::new(None);
    if twice(&mut LAST.lock().unwrap_or_else(|e| e.into_inner()), Instant::now()) { return }
    if let Some(app) = APP.get() { let _ = app.emit("obs-bar", ()); }
}

/// A short press of the PS button on its own: it counts when it is let go. A long hold (switching the pad off,
/// Steam's and Windows' own menus) or a combination with another button does not.
#[derive(Default)]
pub struct PsTap { since: Option<Instant>, good: bool }

pub const LONG: Duration = Duration::from_millis(700);

impl PsTap {
    pub fn step(&mut self, now: Instant, ps: bool, others: bool, may: bool) -> bool {
        match (ps, self.since) {
            (true, None) => { self.since = Some(now); self.good = may && !others; false }
            (true, Some(_)) => { if others { self.good = false } false }
            (false, Some(t)) => { self.since = None; self.good && !others && now.duration_since(t) < LONG }
            (false, None) => false,
        }
    }
}

/// What the interface asks for: `keep` the controller being read, and offer the `bar` on a PS press.
#[tauri::command(async)]
pub fn game_bar_watch(app: AppHandle, keep: bool, bar: bool) {
    if APP.set(app).is_ok() {
        // Xbox pads' Guide button on Linux (PlayStation pads are read in pad.rs, Windows' XInput in homekey.rs)
        #[cfg(target_os = "linux")]
        crate::gamebar_linux::watch_guide(may_toggle_unfocused, toggle);
    }
    KEEP.store(keep, Ordering::Relaxed);
    WANTED.store(bar, Ordering::Relaxed);
}

/// Whether this window really is the one in front. Windows is asked itself: a window opened behind another
/// program still calls itself focused.
pub fn focused(w: &tauri::WebviewWindow) -> bool {
    #[cfg(windows)]
    { os::in_front(w) }
    #[cfg(not(windows))]
    { w.is_focused().unwrap_or(false) }
}

#[cfg(target_os = "linux")]
fn may_toggle_unfocused() -> bool { may_toggle(APP.get().is_some_and(crate::padin::window_in_front)) }

/// Brings Obsydyn's window to the front (a question the person has to answer with the controller).
#[tauri::command(async)]
pub fn game_bar_focus(app: AppHandle) {
    let Some(w) = app.get_webview_window("main") else { return };
    let _ = crate::startx::bring_to_front(w);
}

/// Puts the bar over the game. "open": it is there. "exclusive": the game owns the whole screen, Obsydyn came
/// to the front in the usual way. "no": not possible here, nothing changed.
#[tauri::command(async)]
pub fn game_bar_open(app: AppHandle) -> String {
    let Some(w) = app.get_webview_window("main") else { return "no".into() };
    if open() { return "open".into() }
    let t = Instant::now();
    let r = os::open(&w);
    note(&app, &format!("open: {r} in {} ms, focus {}, {}", t.elapsed().as_millis(), os::in_front(&w), crate::pad::brief()));
    if r == "open" {
        OPEN.store(true, Ordering::Relaxed);
        crate::pad::TOLD.store(0, Ordering::Relaxed);
        guard(app.clone());
    }
    r.into()
}

/// Takes the bar away: back to the game (`to_game`), or Obsydyn's window stays in front as a normal window.
#[tauri::command(async)]
pub fn game_bar_close(app: AppHandle, to_game: bool) {
    if !OPEN.swap(false, Ordering::Relaxed) { return }
    if let Ok(mut c) = CLOSED.lock() { *c = Some(Instant::now()) }
    if let Some(w) = app.get_webview_window("main") { os::close(&w, to_game) }
    note(&app, &format!("closed, {} controller states passed on, {}", crate::pad::TOLD.load(Ordering::Relaxed), crate::pad::brief()));
}

/// One line in logs/bar.log per opening: what a "the bar does not react" report needs. No presses, no names.
fn note(app: &AppHandle, line: &str) {
    use std::io::Write;
    let Ok(dir) = app.path().app_data_dir().map(|d| d.join("logs")) else { return };
    let _ = std::fs::create_dir_all(&dir);
    let f = dir.join("bar.log");
    if std::fs::metadata(&f).is_ok_and(|m| m.len() > 64 * 1024) { let _ = std::fs::remove_file(&f); }
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    if let Ok(mut o) = std::fs::OpenOptions::new().create(true).append(true).open(&f) { let _ = writeln!(o, "{at} v{} {line}", env!("CARGO_PKG_VERSION")); }
}

/// The layer lies over everything, so it must never be left there: once another window has had the focus for a
/// moment, or the focus never came, it goes by itself, whatever the page is doing. The page is told.
fn guard(app: AppHandle) {
    static RUN: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let me = RUN.fetch_add(1, Ordering::Relaxed) + 1;
    std::thread::spawn(move || {
        let mut away = Away::default();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(150));
            if !open() || RUN.load(Ordering::Relaxed) != me { return }
            let Some(w) = app.get_webview_window("main") else { return };
            if !away.step(Instant::now(), os::in_front(&w)) { continue }
            if OPEN.swap(false, Ordering::Relaxed) {
                os::leave(&w);
                note(&app, "left by itself: another window had the focus");
                let _ = app.emit("obs-bar-gone", ());
            }
            return;
        }
    });
}

/// True once the bar has been without the focus for long enough.
#[derive(Default)]
struct Away { since: Option<Instant> }
impl Away {
    const LONG: std::time::Duration = std::time::Duration::from_millis(1200);
    fn step(&mut self, now: Instant, front: bool) -> bool {
        if front { self.since = None; return false }
        now.duration_since(*self.since.get_or_insert(now)) >= Self::LONG
    }
}

/// Obsydyn's own background, as in tauri.conf.json.
const BACK: tauri::window::Color = tauri::window::Color(7, 8, 13, 255);

/// Lets the desktop show through where the page paints nothing.
fn see_through(w: &tauri::WebviewWindow, on: bool) {
    // the window layer first: it would otherwise paint its own colour behind the page
    let _ = w.set_background_color((!on).then_some(BACK));
    let page: &tauri::Webview = w.as_ref();
    let _ = page.set_background_color(Some(tauri::window::Color(0, 0, 0, 0)));
}

#[cfg(windows)]
mod os {
    use super::see_through;
    use std::sync::Mutex;
    use windows_sys::Win32::Foundation::{HWND, RECT};
    use windows_sys::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED};
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    struct Saved { style: isize, ex: isize, place: WINDOWPLACEMENT, game: isize, iconic: bool }
    static SAVED: Mutex<Option<Saved>> = Mutex::new(None);

    fn hwnd(w: &tauri::WebviewWindow) -> Option<HWND> { w.hwnd().ok().map(|h| h.0 as isize as HWND) }

    fn animate(h: HWND, on: bool) {
        let off: i32 = (!on) as i32;
        unsafe { DwmSetWindowAttribute(h, DWMWA_TRANSITIONS_FORCEDISABLED as u32, &off as *const i32 as *const _, 4) };
    }

    pub fn open(w: &tauri::WebviewWindow) -> &'static str {
        let Some(h) = hwnd(w) else { return "no" };
        unsafe {
            let game = GetForegroundWindow();
            if game == h { return "no" }
            let mut q = 0;
            if SHQueryUserNotificationState(&mut q) == 0 && q == QUNS_RUNNING_D3D_FULL_SCREEN {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
                return "exclusive";
            }
            let style = GetWindowLongPtrW(h, GWL_STYLE);
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
            let mut place: WINDOWPLACEMENT = std::mem::zeroed();
            place.length = std::mem::size_of::<WINDOWPLACEMENT>() as u32;
            GetWindowPlacement(h, &mut place);
            let iconic = IsIconic(h) != 0;
            *SAVED.lock().unwrap_or_else(|e| e.into_inner()) = Some(Saved { style, ex, place, game: game as isize, iconic });

            // nearly invisible until the page has drawn the bar, so the last full picture does not flash up
            SetWindowLongPtrW(h, GWL_EXSTYLE, ex | WS_EX_LAYERED as isize);
            SetLayeredWindowAttributes(h, 0, 1, LWA_ALPHA);
            animate(h, false);
            see_through(w, true);
            if iconic { ShowWindow(h, SW_RESTORE); }

            // cover the screen the game is on
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            GetMonitorInfoW(MonitorFromWindow(if game.is_null() { h } else { game }, MONITOR_DEFAULTTONEAREST), &mut mi);
            let m: RECT = mi.rcMonitor;
            let mut now: RECT = std::mem::zeroed();
            GetWindowRect(h, &mut now);
            let covers = now.left == m.left && now.top == m.top && now.right == m.right && now.bottom == m.bottom;
            if !covers {
                let s = GetWindowLongPtrW(h, GWL_STYLE) & !((WS_CAPTION | WS_THICKFRAME | WS_MAXIMIZE) as isize);
                SetWindowLongPtrW(h, GWL_STYLE, s | WS_POPUP as isize);
            }
            SetWindowPos(h, HWND_TOPMOST, m.left, m.top, m.right - m.left, m.bottom - m.top, SWP_FRAMECHANGED | SWP_SHOWWINDOW);
            // tauri's way to the front also works when another program has the focus; a game can hold on to it
            for _ in 0..6 {
                let _ = w.set_focus();
                std::thread::sleep(std::time::Duration::from_millis(60));
                if GetForegroundWindow() == h { break }
            }
            SetLayeredWindowAttributes(h, 0, 255, LWA_ALPHA);
            SetWindowLongPtrW(h, GWL_EXSTYLE, GetWindowLongPtrW(h, GWL_EXSTYLE) & !(WS_EX_LAYERED as isize));
            crate::steamover::shut(game as isize);
        }
        "open"
    }

    pub fn in_front(w: &tauri::WebviewWindow) -> bool { hwnd(w).is_some_and(|h| unsafe { GetForegroundWindow() } == h) }

    pub fn close(w: &tauri::WebviewWindow, to_game: bool) { put_back(w, to_game, false) }

    /// Another window has the focus: it keeps it, and this one goes behind it.
    pub fn leave(w: &tauri::WebviewWindow) { put_back(w, true, true) }

    fn put_back(w: &tauri::WebviewWindow, to_game: bool, to_front: bool) {
        let Some(s) = SAVED.lock().unwrap_or_else(|e| e.into_inner()).take() else { return };
        let Some(h) = hwnd(w) else { return };
        unsafe {
            let now = GetForegroundWindow();
            let game = if to_front && !now.is_null() && now != h { now } else { s.game as HWND };
            let back = to_game && !game.is_null() && IsWindow(game) != 0;
            let top = if s.ex & WS_EX_TOPMOST as isize != 0 { HWND_TOPMOST } else { HWND_NOTOPMOST };
            if back {
                if IsIconic(game) != 0 { ShowWindow(game, SW_RESTORE); }
                SetForegroundWindow(game);
            }
            SetWindowPos(h, top, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            // behind the game before anything else changes, so no frame of the whole app shows over it
            // (not behind a topmost game: that would make this window topmost again)
            if back && top == HWND_NOTOPMOST && GetWindowLongPtrW(game, GWL_EXSTYLE) & WS_EX_TOPMOST as isize == 0 { SetWindowPos(h, game, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE); }
            SetWindowLongPtrW(h, GWL_STYLE, s.style);
            let mut place = s.place;
            if back { place.showCmd = if s.iconic { SW_SHOWMINNOACTIVE as u32 } else if place.showCmd == SW_SHOWMAXIMIZED as u32 { place.showCmd } else { SW_SHOWNOACTIVATE as u32 }; }
            else if s.iconic { place.showCmd = SW_SHOWNORMAL as u32; }
            SetWindowPlacement(h, &place);
            SetWindowPos(h, std::ptr::null_mut(), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
            // a maximized window is activated by putting it back: the game once more
            if back {
                if !to_front { crate::steamover::shut(game as isize); }
                // the web view can take the focus back while it settles: the game gets it until it has it
                for _ in 0..8 {
                    SetForegroundWindow(game);
                    std::thread::sleep(std::time::Duration::from_millis(40));
                    if GetForegroundWindow() != h { break }
                }
            } else { let _ = w.set_focus(); }
            animate(h, true);
        }
        see_through(w, false);
    }
}

#[cfg(target_os = "linux")]
mod os {
    use super::see_through;
    use std::sync::Mutex;

    struct Saved { fullscreen: bool, overlay: bool }
    static SAVED: Mutex<Option<Saved>> = Mutex::new(None);

    pub fn open(w: &tauri::WebviewWindow) -> &'static str {
        let gamescope = crate::gamebar_linux::in_gamescope();
        let s = Saved { fullscreen: w.is_fullscreen().unwrap_or(false), overlay: gamescope };
        see_through(w, true);
        if gamescope {
            // as gamescope's own overlay: the game keeps running underneath, input comes here
            if !s.fullscreen { let _ = w.set_fullscreen(true); }
            let _ = w.show();
            if let Err(e) = crate::gamebar_linux::overlay_on("Obsydyn") {
                eprintln!("gamescope bar: {e}");
                if !s.fullscreen { let _ = w.set_fullscreen(false); }
                see_through(w, false);
                return "no";
            }
        } else {
            let _ = w.set_always_on_top(true);
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_fullscreen(true);
            let _ = w.set_focus();
            // KDE under Wayland: only the window manager can put a window over a fullscreen game
            crate::linuxdesk::own_window(true, true);
        }
        *SAVED.lock().unwrap_or_else(|e| e.into_inner()) = Some(s);
        // a Wayland compositor may refuse to hand over the focus: then nothing of this stays
        let front = gamescope || (0..20).any(|_| { std::thread::sleep(std::time::Duration::from_millis(40)); w.is_focused().unwrap_or(false) });
        if !front { close(w, true); return "no" }
        "open"
    }

    /// gamescope hands the overlay its input without calling it focused.
    pub fn in_front(w: &tauri::WebviewWindow) -> bool {
        SAVED.lock().unwrap_or_else(|e| e.into_inner()).as_ref().is_some_and(|s| s.overlay) || w.is_focused().unwrap_or(false)
    }

    pub fn leave(w: &tauri::WebviewWindow) { close(w, true) }

    pub fn close(w: &tauri::WebviewWindow, to_game: bool) {
        let Some(s) = SAVED.lock().unwrap_or_else(|e| e.into_inner()).take() else { return };
        if s.overlay { let _ = crate::gamebar_linux::overlay_off("Obsydyn"); }
        else { let _ = w.set_always_on_top(false); crate::linuxdesk::own_window(!to_game, false); }
        if !s.fullscreen { let _ = w.set_fullscreen(false); }
        // stepping back is the only way a client can give the focus to the game again
        if to_game && !s.overlay { let _ = w.minimize(); }
        if !to_game || s.overlay { let _ = w.set_focus(); }
        see_through(w, false);
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod os {
    pub fn open(_w: &tauri::WebviewWindow) -> &'static str { "no" }
    pub fn close(_w: &tauri::WebviewWindow, _to_game: bool) {}
    pub fn in_front(_w: &tauri::WebviewWindow) -> bool { true }
    pub fn leave(_w: &tauri::WebviewWindow) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(t: Instant, ms: u64) -> Instant { t + Duration::from_millis(ms) }

    #[test]
    fn the_layer_goes_only_after_a_while_without_the_focus() {
        let (mut a, t) = (Away::default(), Instant::now());
        assert!(!a.step(t, false));
        assert!(!a.step(at(t, 900), false));
        assert!(!a.step(at(t, 1000), true), "it came after all");
        assert!(!a.step(at(t, 1100), false));
        assert!(!a.step(at(t, 2200), false));
        assert!(a.step(at(t, 2400), false));
    }

    #[test]
    fn one_press_seen_by_two_readers_counts_once() {
        let (mut last, t) = (None, Instant::now());
        assert!(!twice(&mut last, t));
        assert!(twice(&mut last, at(t, 50)));
        assert!(!twice(&mut last, at(t, 700)), "the next press");
    }

    #[test]
    fn a_short_press_counts_when_it_is_let_go() {
        let (mut p, t) = (PsTap::default(), Instant::now());
        assert!(!p.step(t, true, false, true));
        assert!(!p.step(at(t, 100), true, false, true));
        assert!(p.step(at(t, 180), false, false, true));
        assert!(!p.step(at(t, 190), false, false, true), "once");
    }

    #[test]
    fn a_long_hold_a_combination_or_a_press_that_may_not_does_nothing() {
        let t = Instant::now();
        let mut p = PsTap::default();
        p.step(t, true, false, true);
        assert!(!p.step(at(t, 900), false, false, true), "held");
        p.step(t, true, false, true);
        p.step(at(t, 50), true, true, true);
        assert!(!p.step(at(t, 90), false, false, true), "PS + cross");
        p.step(t, true, false, false);
        assert!(!p.step(at(t, 90), false, false, true), "the bar was open when the press began: nav.ts had it");
    }
}
