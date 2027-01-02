//! The Linux side of the bar over a game (gamebar.rs): gamescope's overlay atoms and the Guide button of pads
//! that are not PlayStation pads. Plain std and x11rb, no desktop library.
//!
//! gamescope (steamcompmgr.cpp): a window with `STEAM_OVERLAY` = 1 is drawn over the focused game; it gets
//! keyboard and pointer input while `STEAM_INPUT_FOCUS` is not 0. Those are the atoms Steam's own interface
//! uses, so this is only done while that interface is not there.
use std::io::Read;
use std::time::{Duration, Instant};
use x11rb::connection::Connection;
use x11rb::protocol::xproto::{Atom, AtomEnum, ConnectionExt, PropMode, Window};
use x11rb::rust_connection::RustConnection;
use x11rb::wrapper::ConnectionExt as _;

pub fn in_gamescope() -> bool {
    std::env::var_os("GAMESCOPE_WAYLAND_DISPLAY").is_some()
        || std::env::var("XDG_CURRENT_DESKTOP").is_ok_and(|d| d.to_ascii_lowercase().contains("gamescope"))
}

/// Steam's console interface owns the overlay: its command line, its environment or a window of its own says so.
pub fn steam_owns_overlay(steam_cmdlines: &[String], gamepad_ui_env: bool, other_overlay: bool) -> bool {
    other_overlay || gamepad_ui_env || steam_cmdlines.iter().any(|c| ["-gamepadui", "-steamos", "-tenfoot", "-steamdeck"].iter().any(|f| c.contains(f)))
}

fn steam_cmdlines() -> Vec<String> {
    // a Flatpak has its own process list: the host is asked for Steam's command line
    if obsydyn_core::host::in_flatpak() {
        return obsydyn_core::host::command("ps").args(["-C", "steam", "-o", "args="]).output()
            .map(|o| String::from_utf8_lossy(&o.stdout).lines().map(str::to_string).collect()).unwrap_or_default();
    }
    let Ok(dir) = std::fs::read_dir("/proc") else { return vec![] };
    dir.flatten()
        .filter(|e| std::fs::read_to_string(e.path().join("comm")).is_ok_and(|c| c.trim() == "steam"))
        .filter_map(|e| std::fs::read(e.path().join("cmdline")).ok())
        .map(|b| String::from_utf8_lossy(&b).replace('\0', " "))
        .collect()
}

struct X { c: RustConnection, root: Window }

impl X {
    fn new() -> Result<X, String> {
        let (c, screen) = x11rb::connect(None).map_err(|e| e.to_string())?;
        let root = c.setup().roots[screen].root;
        Ok(X { c, root })
    }
    fn atom(&self, name: &str) -> Result<Atom, String> {
        Ok(self.c.intern_atom(false, name.as_bytes()).map_err(|e| e.to_string())?.reply().map_err(|e| e.to_string())?.atom)
    }
    fn card(&self, w: Window, a: Atom) -> Option<u32> {
        self.c.get_property(false, w, a, AtomEnum::CARDINAL, 0, 1).ok()?.reply().ok()?.value32()?.next()
    }
    fn set(&self, w: Window, name: &str, v: u32) -> Result<(), String> {
        let a = self.atom(name)?;
        self.c.change_property32(PropMode::REPLACE, w, a, AtomEnum::CARDINAL, &[v]).map_err(|e| e.to_string())?;
        Ok(())
    }
    /// Every window of the screen, two levels below the root (a frame and the program's window).
    fn windows(&self) -> Vec<Window> {
        let kids = |w: Window| self.c.query_tree(w).ok().and_then(|r| r.reply().ok()).map(|r| r.children).unwrap_or_default();
        let top = kids(self.root);
        let below: Vec<Window> = top.iter().flat_map(|&w| kids(w)).collect();
        top.into_iter().chain(below).collect()
    }
    /// This program's window with the given title.
    fn own(&self, title: &str) -> Vec<Window> {
        let (Ok(pid), Ok(net_name), Ok(utf8)) = (self.atom("_NET_WM_PID"), self.atom("_NET_WM_NAME"), self.atom("UTF8_STRING")) else { return vec![] };
        let me = std::process::id();
        self.windows().into_iter().filter(|&w| {
            self.card(w, pid) == Some(me)
                && self.c.get_property(false, w, net_name, utf8, 0, 64).ok().and_then(|r| r.reply().ok()).is_some_and(|r| r.value == title.as_bytes())
        }).collect()
    }
}

pub fn overlay_on(title: &str) -> Result<(), String> {
    let x = X::new()?;
    let own = x.own(title);
    if own.is_empty() { return Err("Obsydyn's window was not found".into()) }
    let overlay = x.atom("STEAM_OVERLAY")?;
    let other = x.windows().into_iter().any(|w| !own.contains(&w) && x.card(w, overlay).is_some_and(|v| v != 0));
    let env = std::env::var("SteamGamepadUI").is_ok_and(|v| v == "1");
    if steam_owns_overlay(&steam_cmdlines(), env, other) { return Err("Steam's interface owns the overlay".into()) }
    for w in own {
        x.set(w, "_NET_WM_WINDOW_OPACITY", u32::MAX)?;
        x.set(w, "STEAM_INPUT_FOCUS", 1)?;
        x.set(w, "STEAM_OVERLAY", 1)?;
    }
    x.c.flush().map_err(|e| e.to_string())
}

/// Removes exactly what `overlay_on` put there: the window is an ordinary one again.
pub fn overlay_off(title: &str) -> Result<(), String> {
    let x = X::new()?;
    for w in x.own(title) {
        for name in ["STEAM_INPUT_FOCUS", "STEAM_OVERLAY"] {
            let a = x.atom(name)?;
            x.c.delete_property(w, a).map_err(|e| e.to_string())?;
        }
    }
    x.c.flush().map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ the Guide button (evdev)

/// BTN_MODE.
pub const GUIDE: u16 = 316;

pub use crate::linuxpad::has_key;

/// Type, code and value of one `struct input_event` of a 64-bit system (16 bytes of time first).
pub fn event(b: &[u8; 24]) -> (u16, u16, i32) {
    (u16::from_le_bytes([b[16], b[17]]), u16::from_le_bytes([b[18], b[19]]), i32::from_le_bytes([b[20], b[21], b[22], b[23]]))
}

/// When A or Y of such a pad went down last: whether a person really presses something (web.rs asks before it listens).
static FACE: std::sync::Mutex<Option<Instant>> = std::sync::Mutex::new(None);
pub fn face_pressed_lately() -> bool { FACE.lock().ok().and_then(|f| *f).is_some_and(|t| t.elapsed() < Duration::from_millis(700)) }

/// Watches every pad with a Guide button (not Sony's: pad.rs reads those) without taking it away from anybody.
/// A short press calls `toggle`, when `may` said so as the press began.
pub fn watch_guide(may: fn() -> bool, toggle: fn()) {
    std::thread::spawn(move || {
        let open = std::sync::Arc::new(std::sync::Mutex::new(std::collections::HashSet::<String>::new()));
        loop {
            for e in std::fs::read_dir("/sys/class/input").into_iter().flatten().flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                if !name.starts_with("event") { continue }
                let dev = e.path().join("device");
                let read = |f: &str| std::fs::read_to_string(dev.join(f)).unwrap_or_default();
                if read("id/vendor").trim() == "054c" || !has_key(&read("capabilities/key"), GUIDE) { continue }
                if !open.lock().map(|mut o| o.insert(name.clone())).unwrap_or(false) { continue }
                let open = open.clone();
                std::thread::spawn(move || {
                    if let Ok(mut f) = std::fs::File::open(format!("/dev/input/{name}")) {
                        let mut b = [0u8; 24];
                        let mut down: Option<(Instant, bool)> = None;
                        while f.read_exact(&mut b).is_ok() {
                            let (kind, code, value) = event(&b);
                            if kind == 1 && value == 1 && matches!(code, 304 | 307 | 308) { if let Ok(mut f) = FACE.lock() { *f = Some(Instant::now()) } }
                            if kind != 1 || code != GUIDE { continue }
                            if value == 1 { down = Some((Instant::now(), may())) }
                            else if value == 0 { if let Some((t, true)) = down.take() { if t.elapsed() < Duration::from_millis(700) { toggle() } } }
                        }
                    }
                    if let Ok(mut o) = open.lock() { o.remove(&name); }
                });
            }
            std::thread::sleep(Duration::from_secs(3));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn steam_console_interface_is_left_alone() {
        let s = |v: &str| vec![v.to_string()];
        assert!(!steam_owns_overlay(&[], false, false));
        assert!(!steam_owns_overlay(&s("/usr/lib/steam -silent"), false, false), "Steam in the background has no overlay window");
        assert!(steam_owns_overlay(&s("steam -gamepadui -steamos3"), false, false));
        assert!(steam_owns_overlay(&[], true, false));
        assert!(steam_owns_overlay(&[], false, true), "somebody else's overlay window");
    }

    #[test]
    fn finds_the_guide_button_in_a_sysfs_bitmap() {
        // an Xbox pad: BTN_SOUTH (304) up to BTN_THUMBR (318)
        let pad = "7cdb000000000000 0 0 0 0";
        assert!(has_key(pad, GUIDE));
        assert!(!has_key("3 0 0 0 0", GUIDE));
        assert!(!has_key("", GUIDE));
    }

    #[test]
    fn reads_an_input_event() {
        let mut b = [0u8; 24];
        b[16] = 1; b[18..20].copy_from_slice(&GUIDE.to_le_bytes()); b[20] = 1;
        assert_eq!(event(&b), (1, GUIDE, 1));
    }

    /// In a real gamescope without Steam (gamescope-try.yml), over another program's fullscreen window.
    #[test]
    #[ignore]
    fn gamescope_draws_the_bar_over_a_game() {
        use x11rb::protocol::xproto::{CreateWindowAux, WindowClass};
        let x = X::new().unwrap();
        let w = x.c.generate_id().unwrap();
        x.c.create_window(x11rb::COPY_FROM_PARENT as u8, w, x.root, 0, 0, 1280, 720, 0, WindowClass::INPUT_OUTPUT, 0, &CreateWindowAux::new().background_pixel(0x2040a0)).unwrap();
        x.set(w, "_NET_WM_PID", std::process::id()).unwrap();
        x.c.change_property8(PropMode::REPLACE, w, x.atom("_NET_WM_NAME").unwrap(), x.atom("UTF8_STRING").unwrap(), b"Obsydyn Try").unwrap();
        x.c.map_window(w).unwrap();
        x.c.flush().unwrap();
        std::thread::sleep(Duration::from_secs(2));
        let mut game = std::process::Command::new("xterm").args(["-fullscreen", "-title", "Game"]).spawn().unwrap();
        std::thread::sleep(Duration::from_secs(4));
        let focused = || x.card(x.root, x.atom("GAMESCOPE_FOCUSED_WINDOW").unwrap()).unwrap_or(0);
        let keys = || x.c.get_input_focus().unwrap().reply().unwrap().focus;
        println!("ours {w}, game in front {}, keys {}", focused(), keys());
        let front = focused();
        assert!(front != 0 && front != w, "the game is in front");
        overlay_on("Obsydyn Try").unwrap();
        std::thread::sleep(Duration::from_secs(2));
        println!("bar open: in front {}, keys {}", focused(), keys());
        assert_eq!(focused(), front, "the game stays the game");
        assert_eq!(keys(), w, "the bar gets the keys");
        overlay_off("Obsydyn Try").unwrap();
        std::thread::sleep(Duration::from_secs(2));
        println!("bar closed: in front {}, keys {}", focused(), keys());
        assert_ne!(keys(), w, "the game gets the keys back");
        let _ = game.kill();
    }
}
