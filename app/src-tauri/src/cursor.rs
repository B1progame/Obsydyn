//! The phone as a touchpad and as a remote that works outside Obsydyn's own menus.
//!
//! Windows: real operating system input (`SendInput`): relative mouse moves, clicks, wheel, arrow keys
//! and typed text. They reach whatever has the focus: Obsydyn's interface, the web view windows of
//! web apps, games and the desktop, and the system cursor is the visible cursor.
//! Linux: the same through one virtual mouse and keyboard on /dev/uinput (`linuxpad.rs`), where the seated
//! user has access to it (Steam's device rules give it). A key code means whatever the desktop's layout says,
//! so only keys that are the same everywhere are pressed; characters need wtype or xdotool.
//! Without access or without such a program (or when Windows refuses the input, e.g. for an elevated
//! window): a small overlay with a drawn arrow is injected into Obsydyn's web view (the web app window if one
//! is open, otherwise the main interface). It finds the element under the arrow and sends it the events. That
//! covers web apps and Obsydyn only.

use serde_json::Value;
use std::sync::Mutex;
use std::time::Instant;
use tauri::{AppHandle, Manager};

const OVERLAY: &str = include_str!("cursor_overlay.js");

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum Mode { #[default] Selector, Cursor }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Btn { Left, Right, Middle }

/// What a phone can say about its touchpad. Every number is checked and limited on the way in.
#[derive(Debug, PartialEq)]
pub enum Msg {
    /// finger movement in phone pixels since the last message, over `dt` milliseconds
    Move { dx: f32, dy: f32, dt: f32 },
    Click(Btn),
    Button(Btn, bool),
    /// two fingers: movement in phone pixels
    Scroll { dx: f32, dy: f32 },
    /// delete `bs` characters before the cursor, then type `s`
    Type { bs: usize, s: String },
    Mode(Mode),
}

fn num(v: &Value, lim: f32) -> Option<f32> {
    let f = v.as_f64()? as f32;
    f.is_finite().then(|| f.clamp(-lim, lim))
}

fn btn(v: &Value) -> Btn { match v.as_str() { Some("r") => Btn::Right, Some("m") => Btn::Middle, _ => Btn::Left } }

/// One message from a phone, or nothing when it is not one of the touchpad's.
pub fn parse(m: &Value) -> Option<Msg> {
    Some(match m["t"].as_str()? {
        "mv" => Msg::Move { dx: num(&m["dx"], 2000.0)?, dy: num(&m["dy"], 2000.0)?, dt: num(&m["dt"], 1000.0).unwrap_or(16.0) },
        "click" => Msg::Click(btn(&m["b"])),
        "btn" => Msg::Button(btn(&m["b"]), m["d"].as_bool()?),
        "scroll" => Msg::Scroll { dx: num(&m["dx"], 4000.0)?, dy: num(&m["dy"], 4000.0)? },
        "type" => {
            let s: String = m["s"].as_str().unwrap_or("").chars().filter(|c| !c.is_control() || *c == '\n').take(400).collect();
            let bs = (m["bs"].as_u64().unwrap_or(0) as usize).min(400);
            if s.is_empty() && bs == 0 { return None }
            Msg::Type { bs, s }
        }
        "mode" => Msg::Mode(if m["m"].as_str() == Some("cursor") { Mode::Cursor } else { Mode::Selector }),
        _ => return None,
    })
}

/// Pointer acceleration: slow strokes move the pointer a little more than the finger for precision,
/// fast strokes cover the screen. The speed is smoothed over a few messages so the gain never jumps,
/// and the part of a move below one pixel is carried to the next one so nothing is lost.
#[derive(Default)]
pub struct Accel { speed: f32, cx: f32, cy: f32 }

/// How many pixels the pointer moves per pixel of finger at this speed (pixels per millisecond).
pub fn gain(speed: f32) -> f32 {
    let s = ((speed - 0.12) / (2.4 - 0.12)).clamp(0.0, 1.0);
    1.15 + 2.6 * s * s * (3.0 - 2.0 * s)
}

impl Accel {
    pub fn step(&mut self, dx: f32, dy: f32, dt: f32) -> (i32, i32) {
        let dt = dt.clamp(4.0, 64.0);
        let v = dx.hypot(dy) / dt;
        self.speed += (v - self.speed) * 0.45;
        if dx == 0.0 && dy == 0.0 { return (0, 0) }
        let g = gain(self.speed.max(v * 0.5));
        self.cx += dx * g;
        self.cy += dy * g;
        let (ix, iy) = (self.cx.trunc(), self.cy.trunc());
        self.cx -= ix;
        self.cy -= iy;
        (ix as i32, iy as i32)
    }
    /// A pause between strokes starts the next one slow again.
    pub fn rest(&mut self) { self.speed = 0.0 }
}

/// Two-finger scrolling: phone pixels to wheel units (120 is one notch), the remainder carried over.
#[derive(Default)]
pub struct ScrollAcc { cx: f32, cy: f32 }
const WHEEL_PER_PX: f32 = 3.2;

impl ScrollAcc {
    /// (horizontal, vertical) wheel units. Fingers up scroll down, as on a phone.
    pub fn step(&mut self, dx: f32, dy: f32) -> (i32, i32) {
        self.cx += -dx * WHEEL_PER_PX;
        self.cy += dy * WHEEL_PER_PX;
        let (ix, iy) = (self.cx.trunc(), self.cy.trunc());
        self.cx -= ix;
        self.cy -= iy;
        (ix as i32, iy as i32)
    }
}

/// The keys a phone's remote can press, as (virtual key code, extended key).
pub fn vk(k: &str) -> Option<(u16, bool)> {
    Some(match k {
        "up" => (0x26, true), "down" => (0x28, true), "left" => (0x25, true), "right" => (0x27, true),
        "a" | "enter" => (0x0D, false), "b" | "escape" => (0x1B, false), "backspace" => (0x08, false), "tab" => (0x09, false),
        _ => return None,
    })
}

/// A phone's pad state turned into key presses, for when there is no virtual controller and Obsydyn's
/// own menus do not have the focus: new button presses are keys, and the D-pad or left stick held in
/// one direction repeats like a held arrow key.
#[derive(Default)]
pub struct PadKeys { prev: i64, dir: &'static str, next: u64 }

impl PadKeys {
    pub fn feed(&mut self, b: i64, lx: i64, ly: i64, now_ms: u64) -> Vec<&'static str> {
        let mut out = vec![];
        if b & 4096 != 0 && self.prev & 4096 == 0 { out.push("a") }
        if b & 8192 != 0 && self.prev & 8192 == 0 { out.push("b") }
        self.prev = b;
        let d = if b & 1 != 0 || ly > 20000 { "up" } else if b & 2 != 0 || ly < -20000 { "down" } else if b & 4 != 0 || lx < -20000 { "left" } else if b & 8 != 0 || lx > 20000 { "right" } else { "" };
        if !d.is_empty() && (d != self.dir || now_ms > self.next) {
            out.push(d);
            self.next = now_ms + if d != self.dir { 380 } else { 140 };
        }
        self.dir = d;
        out
    }
}

fn since_start() -> u64 {
    static T0: std::sync::OnceLock<Instant> = std::sync::OnceLock::new();
    T0.get_or_init(Instant::now).elapsed().as_millis() as u64
}

// ---------------- where input goes ----------------

fn main_focused(app: &AppHandle) -> bool { app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false) }

/// A key from the phone's remote, when it should not go to Obsydyn's own interface. True when it was sent.
/// Obsydyn's interface takes its keys itself (it also knows what each one means there); the web app
/// windows, games and the desktop get real key presses (Windows) or events in the page (elsewhere).
pub fn route_key(app: &AppHandle, k: &str) -> bool {
    // typing keys go to whatever has the focus; the arrows, A and B are the interface's own while it is in front
    let typing = matches!(k, "enter" | "backspace" | "tab" | "escape");
    if vk(k).is_none() || (!typing && main_focused(app)) { return false }
    if os::key(k) { return true }
    if typing || app.get_webview_window("web").is_some() { page(app, &format!("key({})", js_str(k))); return true }
    false
}

/// A pad state from a phone without a virtual controller, when Obsydyn's interface does not have the focus.
pub fn route_pad(app: &AppHandle, keys: &mut PadKeys, st: &[i64; 7]) -> bool {
    if main_focused(app) || crate::pad::kbm_active() { return false }
    if !os::everywhere() && app.get_webview_window("web").is_none() { return false }
    for k in keys.feed(st[0], st[1], st[2], since_start()) { route_key(app, k); }
    true
}

fn js_str(s: &str) -> String { serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into()) }

fn btn_js(b: Btn) -> &'static str { match b { Btn::Left => "'l'", Btn::Right => "'r'", Btn::Middle => "'m'" } }

pub fn type_call(bs: usize, s: &str) -> String { format!("type({bs},{})", js_str(s)) }

static INJECTED: Mutex<Option<(String, Instant)>> = Mutex::new(None);

/// Runs one call of the overlay in the web app window (or the main window). The overlay is put into the
/// page when the window changes or after a pause (the page may have been replaced since).
fn page(app: &AppHandle, call: &str) {
    let label = if app.get_webview_window("web").is_some() { "web" } else { "main" };
    let Some(w) = app.get_webview_window(label) else { return };
    let mut last = INJECTED.lock().unwrap();
    let fresh = matches!(&*last, Some((l, at)) if l == label && at.elapsed().as_secs() < 3);
    *last = Some((label.to_string(), Instant::now()));
    drop(last);
    let guard = if fresh { String::new() } else { format!("{OVERLAY}\n") };
    let _ = w.eval(format!("{guard}window.__obsCur&&window.__obsCur.{call}"));
}

/// One connected phone's touchpad.
#[derive(Default)]
pub struct Session {
    pub mode: Mode,
    accel: Accel,
    scroll: ScrollAcc,
    held: Option<Btn>,
    last_move: Option<Instant>,
}

impl Session {
    pub fn handle(&mut self, app: &AppHandle, m: Msg) {
        match m {
            Msg::Mode(mode) => self.mode = mode,
            Msg::Move { dx, dy, dt } => {
                if self.last_move.is_some_and(|t| t.elapsed().as_millis() > 220) { self.accel.rest() }
                self.last_move = Some(Instant::now());
                let (x, y) = self.accel.step(dx, dy, dt);
                if (x != 0 || y != 0) && !os::mouse_move(x, y) { page(app, &format!("mv({x},{y})")) }
            }
            Msg::Click(b) => {
                self.accel.rest();
                if !(os::button(b, true) && os::button(b, false)) { page(app, &format!("click({})", btn_js(b))) }
            }
            Msg::Button(b, down) => {
                self.held = down.then_some(b);
                if !os::button(b, down) { page(app, &format!("btn({},{down})", btn_js(b))) }
            }
            Msg::Scroll { dx, dy } => {
                let (x, y) = self.scroll.step(dx, dy);
                if (x != 0 || y != 0) && !os::wheel(x, y) { page(app, &format!("scroll({},{})", -dx.round(), -dy.round())) }
            }
            Msg::Type { bs, s } => { if !os::type_text(bs, &s) { page(app, &type_call(bs, &s)) } }
        }
    }

    /// A move that is already in pixels (the gyro): no pointer acceleration.
    pub fn raw_move(&mut self, app: &AppHandle, x: i32, y: i32) {
        if !os::mouse_move(x, y) { page(app, &format!("mv({x},{y})")) }
    }

    /// The remote moved to another phone: let go of a held button.
    pub fn release(&mut self) { if let Some(b) = self.held.take() { os::button(b, false); } }

    /// Typed on the phone in the remote's text box (not the touchpad's keyboard): true when it went to
    /// the focused window instead of Obsydyn's own interface.
    pub fn route_text(&mut self, app: &AppHandle, text: &str) -> bool {
        if self.mode == Mode::Selector && main_focused(app) { return false }
        self.handle(app, Msg::Type { bs: 0, s: text.chars().filter(|c| !c.is_control() || *c == '\n').take(400).collect() });
        true
    }
}

impl Drop for Session {
    fn drop(&mut self) { if let Some(b) = self.held.take() { os::button(b, false); } }
}

// ---------------- the controller's touchpad as a mouse ----------------

/// Whether the controller (its touchpad or gyro) should move the pointer now. With real system input that is
/// whenever Obsydyn's own screens are not the ones in front (the desktop, web apps, other windows: the
/// pad moves the real pointer); without it only in a web app window, where the overlay arrow is drawn.
pub fn pad_mouse_wanted(app: &AppHandle) -> bool {
    if !crate::gate::main_alive(app) { return false }
    let web = app.get_webview_window("web").is_some();
    web || (os::everywhere() && !main_focused(app))
}

/// Linux desktops move the pointer with a PlayStation touchpad themselves; a second mouse would double it.
pub fn system_has_touchpad() -> bool { os::own_touchpad() }

/// Whether typed characters reach other programs (the phone page's keyboard).
pub fn types_text() -> bool { os::types_text() }

/// A DualSense or DualShock 4 touchpad turned into the same messages a phone's touchpad sends:
/// one finger moves the pointer, a short tap is a click, two fingers scroll, pressing the pad down is
/// the left button held. Positions are 0 to 1 across the pad; `aspect` is its height over its width.
#[derive(Default)]
pub struct PadMouse { prev: [Option<(f32, f32)>; 2], last_ms: u64, down_ms: u64, travel: f32, solo: bool, pressed: bool, clicked: bool }

/// Pixels of finger movement for the whole width of the pad. A phone is about 400 wide; the pad is
/// smaller, so crossing it goes the same way as a long stroke on a phone.
const PAD_PX: f32 = 900.0;

impl PadMouse {
    pub fn reset(&mut self) { *self = PadMouse::default() }

    pub fn step(&mut self, pts: &[Option<(f32, f32)>; 2], click: bool, aspect: f32, now_ms: u64) -> Vec<Msg> {
        let mut out = vec![];
        let dt = now_ms.saturating_sub(self.last_ms).clamp(1, 64) as f32;
        self.last_ms = now_ms;
        if click != self.pressed {
            self.pressed = click;
            if click { self.clicked = true }
            out.push(Msg::Button(Btn::Left, click));
        }
        let now: Vec<(usize, (f32, f32))> = pts.iter().enumerate().filter_map(|(i, p)| p.map(|p| (i, p))).collect();
        let before = self.prev.iter().flatten().count();
        match now.len() {
            2 => {
                if before == 2 {
                    let (dx, dy) = ((now[0].1 .0 - self.prev[0].unwrap().0 + now[1].1 .0 - self.prev[1].unwrap().0) / 2.0, (now[0].1 .1 - self.prev[0].unwrap().1 + now[1].1 .1 - self.prev[1].unwrap().1) / 2.0);
                    if dx != 0.0 || dy != 0.0 { out.push(Msg::Scroll { dx: dx * PAD_PX, dy: dy * PAD_PX * aspect }) }
                }
                self.solo = false;
            }
            1 => {
                let (i, p) = now[0];
                if before == 1 && self.prev[i].is_some() {
                    let q = self.prev[i].unwrap();
                    let (dx, dy) = (p.0 - q.0, p.1 - q.1);
                    self.travel += dx.abs() + dy.abs() * aspect;
                    if dx != 0.0 || dy != 0.0 { out.push(Msg::Move { dx: dx * PAD_PX, dy: dy * PAD_PX * aspect, dt }) }
                } else if before == 0 {
                    self.down_ms = now_ms; self.travel = 0.0; self.solo = true; self.clicked = self.pressed;
                } else { self.solo = false }
            }
            _ => {
                // all fingers up: a short touch that hardly moved is a tap
                if before == 1 && self.solo && now_ms.saturating_sub(self.down_ms) < 250 && self.travel < 0.03 && !self.clicked { out.push(Msg::Click(Btn::Left)) }
                self.solo = false;
            }
        }
        self.prev = *pts;
        out
    }
}

// ---------------- operating system input ----------------

#[cfg(windows)]
mod os {
    use super::{vk, Btn};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;

    fn send(inputs: &[INPUT]) -> bool {
        if inputs.is_empty() { return true }
        unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32) == inputs.len() as u32 }
    }
    fn mouse(flags: u32, dx: i32, dy: i32, data: i32) -> INPUT {
        INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as _, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
    }
    fn keybd(vk: u16, scan: u16, flags: u32) -> INPUT {
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }
    }
    /// Relative motion: works for the desktop, web views and games that read the mouse's raw movement.
    pub fn mouse_move(dx: i32, dy: i32) -> bool { send(&[mouse(MOUSEEVENTF_MOVE, dx, dy, 0)]) }
    pub fn button(b: Btn, down: bool) -> bool {
        let f = match (b, down) {
            (Btn::Left, true) => MOUSEEVENTF_LEFTDOWN, (Btn::Left, false) => MOUSEEVENTF_LEFTUP,
            (Btn::Right, true) => MOUSEEVENTF_RIGHTDOWN, (Btn::Right, false) => MOUSEEVENTF_RIGHTUP,
            (Btn::Middle, true) => MOUSEEVENTF_MIDDLEDOWN, (Btn::Middle, false) => MOUSEEVENTF_MIDDLEUP,
        };
        send(&[mouse(f, 0, 0, 0)])
    }
    pub fn wheel(x: i32, y: i32) -> bool {
        let mut v = vec![];
        if y != 0 { v.push(mouse(MOUSEEVENTF_WHEEL, 0, 0, y)) }
        if x != 0 { v.push(mouse(MOUSEEVENTF_HWHEEL, 0, 0, x)) }
        send(&v)
    }
    fn press(code: u16, ext: bool) -> [INPUT; 2] {
        let scan = unsafe { MapVirtualKeyW(code as u32, MAPVK_VK_TO_VSC) } as u16;
        let e = if ext { KEYEVENTF_EXTENDEDKEY } else { 0 };
        [keybd(code, scan, e), keybd(code, scan, e | KEYEVENTF_KEYUP)]
    }
    pub fn key(k: &str) -> bool { vk(k).is_some_and(|(c, e)| send(&press(c, e))) }
    pub fn everywhere() -> bool { true }
    pub fn own_touchpad() -> bool { false }
    pub fn types_text() -> bool { true }
    pub fn type_text(bs: usize, s: &str) -> bool {
        let mut v = vec![];
        for _ in 0..bs { v.extend(press(0x08, false)) }
        for c in s.chars() {
            if c == '\n' { v.extend(press(0x0D, false)); continue }
            let mut buf = [0u16; 2];
            for u in c.encode_utf16(&mut buf) { v.push(keybd(0, *u, KEYEVENTF_UNICODE)); v.push(keybd(0, *u, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)) }
        }
        send(&v)
    }
}

#[cfg(target_os = "linux")]
mod os {
    use super::Btn;
    use crate::linuxpad as lp;
    use std::process::{Command, Stdio};

    pub fn mouse_move(dx: i32, dy: i32) -> bool { lp::desk_send(|_| lp::move_events(dx, dy)) }
    pub fn button(b: Btn, down: bool) -> bool {
        let code = match b { Btn::Left => lp::BTN_LEFT, Btn::Right => lp::BTN_RIGHT, Btn::Middle => lp::BTN_MIDDLE };
        lp::desk_send(|_| lp::button_events(code, down))
    }
    pub fn wheel(x: i32, y: i32) -> bool { lp::desk_send(|w| w.events(x, y)) }
    pub fn key(k: &str) -> bool { lp::key_code(k).is_some_and(|c| lp::desk_send(|_| lp::tap_events(c))) }
    pub fn everywhere() -> bool { lp::desk_ok() }
    pub fn own_touchpad() -> bool { lp::desk_ok() && lp::has_system_touchpad() }

    fn run(tool: &str, args: &[String]) -> bool {
        Command::new(tool).args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success())
    }

    /// Asked once. wtype is tried with a run that types nothing: GNOME and KDE refuse its virtual keyboard.
    fn typer() -> Option<&'static str> {
        static TOOL: std::sync::OnceLock<Option<&str>> = std::sync::OnceLock::new();
        *TOOL.get_or_init(|| {
            let has = |n: &str| std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(n).is_file()));
            let set = |k: &str| std::env::var_os(k).is_some_and(|v| !v.is_empty());
            let x11 = std::env::var("XDG_SESSION_TYPE").is_ok_and(|v| v == "x11");
            let wtype = has("wtype") && run("wtype", &["-s".into(), "0".into()]);
            lp::typer_for(wtype, has("xdotool"), set("WAYLAND_DISPLAY"), x11)
        })
    }
    pub fn types_text() -> bool { typer().is_some() }

    /// All or nothing: without a program for the characters, nothing is deleted either (the letters would not
    /// arrive where the deleting happens), and the overlay takes the whole message as before.
    pub fn type_text(bs: usize, s: &str) -> bool {
        let Some(tool) = typer() else { return false };
        for (i, args) in lp::type_runs(tool, bs, s).iter().enumerate() {
            // the first run failed: nothing was typed, the overlay may still take it
            if !run(tool, args) { return i > 0 }
        }
        true
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
mod os {
    use super::Btn;
    pub fn everywhere() -> bool { false }
    pub fn own_touchpad() -> bool { false }
    pub fn types_text() -> bool { false }
    pub fn mouse_move(_: i32, _: i32) -> bool { false }
    pub fn button(_: Btn, _: bool) -> bool { false }
    pub fn wheel(_: i32, _: i32) -> bool { false }
    pub fn key(_: &str) -> bool { false }
    pub fn type_text(_: usize, _: &str) -> bool { false }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parses_the_touchpad_messages() {
        assert_eq!(parse(&json!({"t":"mv","dx":3.5,"dy":-2,"dt":16})), Some(Msg::Move { dx: 3.5, dy: -2.0, dt: 16.0 }));
        assert_eq!(parse(&json!({"t":"click","b":"r"})), Some(Msg::Click(Btn::Right)));
        assert_eq!(parse(&json!({"t":"click"})), Some(Msg::Click(Btn::Left)));
        assert_eq!(parse(&json!({"t":"btn","b":"l","d":true})), Some(Msg::Button(Btn::Left, true)));
        assert_eq!(parse(&json!({"t":"scroll","dx":0,"dy":12})), Some(Msg::Scroll { dx: 0.0, dy: 12.0 }));
        assert_eq!(parse(&json!({"t":"mode","m":"cursor"})), Some(Msg::Mode(Mode::Cursor)));
        assert_eq!(parse(&json!({"t":"mode","m":"x"})), Some(Msg::Mode(Mode::Selector)));
    }

    #[test]
    fn rejects_or_limits_bad_messages() {
        assert_eq!(parse(&json!({"t":"mv","dx":"a","dy":1})), None);
        assert_eq!(parse(&json!({"t":"mv","dy":1})), None);
        assert_eq!(parse(&json!({"t":"btn","b":"l"})), None);
        assert_eq!(parse(&json!({"t":"pad"})), None);
        assert_eq!(parse(&json!({})), None);
        assert_eq!(parse(&json!({"t":"type","s":""})), None);
        // a huge move is limited, control characters are dropped
        assert_eq!(parse(&json!({"t":"mv","dx":1e9,"dy":-1e9})), Some(Msg::Move { dx: 2000.0, dy: -2000.0, dt: 16.0 }));
        assert_eq!(parse(&json!({"t":"type","bs":9999,"s":"a\u{7}b\nc"})), Some(Msg::Type { bs: 400, s: "ab\nc".into() }));
        let long = "x".repeat(1000);
        match parse(&json!({"t":"type","s":long})) { Some(Msg::Type { s, .. }) => assert_eq!(s.len(), 400), o => panic!("{o:?}") }
    }

    #[test]
    fn gain_is_smooth_and_bounded() {
        let mut last = gain(0.0);
        assert!((1.0..1.3).contains(&last));
        for i in 1..=300 {
            let g = gain(i as f32 * 0.01);
            assert!(g >= last - 1e-6, "gain never falls as speed rises");
            assert!(g - last < 0.1, "no jumps");
            last = g;
        }
        assert!((3.5..4.0).contains(&gain(50.0)));
    }

    #[test]
    fn slow_moves_are_precise_and_fast_ones_travel() {
        let mut a = Accel::default();
        // 1 px per 16 ms frame: close to the finger, nothing is lost to rounding
        let total: i32 = (0..100).map(|_| a.step(1.0, 0.0, 16.0).0).sum();
        assert!((110..125).contains(&total), "{total}");
        let mut f = Accel::default();
        let fast: i32 = (0..20).map(|_| f.step(40.0, 0.0, 16.0).0).sum();
        assert!(fast > 20 * 40 * 2, "{fast}");
        assert_eq!(Accel::default().step(0.0, 0.0, 16.0), (0, 0));
    }

    #[test]
    fn small_moves_carry_over() {
        let mut a = Accel::default();
        let (mut x, mut y) = (0, 0);
        for _ in 0..40 { let (dx, dy) = a.step(0.3, -0.3, 16.0); x += dx; y += dy }
        assert!(x > 10 && y < -10 && x == -y, "{x} {y}");
    }

    #[test]
    fn scrolling_follows_the_fingers_and_carries() {
        let mut s = ScrollAcc::default();
        assert_eq!(s.step(0.0, -50.0), (0, -160));
        assert_eq!(s.step(10.0, 0.0), (-32, 0));
        let mut c = ScrollAcc::default();
        let t: i32 = (0..10).map(|_| c.step(0.0, 0.1).1).sum();
        assert_eq!(t, 3);
    }

    #[test]
    fn keys_map_to_virtual_keys() {
        assert_eq!(vk("up"), Some((0x26, true)));
        assert_eq!(vk("a"), Some((0x0D, false)));
        assert_eq!(vk("b"), Some((0x1B, false)));
        assert_eq!(vk("home"), None);
    }

    #[test]
    fn pad_presses_become_keys_and_repeat() {
        let mut p = PadKeys::default();
        assert_eq!(p.feed(4096, 0, 0, 0), vec!["a"]);
        assert!(p.feed(4096, 0, 0, 10).is_empty(), "held button is one press");
        assert_eq!(p.feed(0, 0, 25000, 20), vec!["up"]);
        assert!(p.feed(0, 0, 25000, 300).is_empty(), "waits before repeating");
        assert_eq!(p.feed(0, 0, 25000, 401), vec!["up"]);
        assert_eq!(p.feed(0, 0, 25000, 560), vec!["up"]);
        assert_eq!(p.feed(8, 0, 0, 570), vec!["right"]);
    }

    #[test]
    fn page_calls_quote_text() {
        assert_eq!(type_call(2, "a\"b"), "type(2,\"a\\\"b\")");
    }

    #[test]
    fn the_touchpad_moves_taps_scrolls_and_presses() {
        let mut m = PadMouse::default();
        let one = |x: f32, y: f32| [Some((x, y)), None];
        assert!(m.step(&one(0.5, 0.5), false, 0.5, 0).is_empty());
        // 0.1 of the width to the right is 90 px; down is scaled by the pad's shape
        let v = m.step(&one(0.6, 0.5), false, 0.5, 8);
        assert!(matches!(v[..], [Msg::Move { dx, dy, dt }] if (dx - 90.0).abs() < 0.01 && dy == 0.0 && dt == 8.0), "{v:?}");
        let v = m.step(&one(0.6, 0.6), false, 0.5, 16);
        assert!(matches!(v[..], [Msg::Move { dy, .. }] if (dy - 45.0).abs() < 0.01), "{v:?}");
        // lifting after a long stroke is no tap
        assert!(m.step(&[None, None], false, 0.5, 24).is_empty());
        // a short touch that stays put is a tap
        m.step(&one(0.3, 0.3), false, 0.5, 1000);
        assert_eq!(m.step(&[None, None], false, 0.5, 1100), vec![Msg::Click(Btn::Left)]);
        // a long rest is not
        m.step(&one(0.3, 0.3), false, 0.5, 2000);
        assert!(m.step(&[None, None], false, 0.5, 2600).is_empty());
        // pressing the pad is the left button, held until it is let go, and no extra tap click
        m.step(&one(0.3, 0.3), false, 0.5, 3000);
        assert_eq!(m.step(&one(0.3, 0.3), true, 0.5, 3010), vec![Msg::Button(Btn::Left, true)]);
        assert_eq!(m.step(&one(0.3, 0.3), false, 0.5, 3040), vec![Msg::Button(Btn::Left, false)]);
        assert!(m.step(&[None, None], false, 0.5, 3060).is_empty());
        // two fingers scroll by their average movement
        m.step(&[Some((0.4, 0.4)), Some((0.6, 0.4))], false, 0.5, 4000);
        let v = m.step(&[Some((0.4, 0.5)), Some((0.6, 0.5))], false, 0.5, 4016);
        assert!(matches!(v[..], [Msg::Scroll { dx, dy }] if dx.abs() < 0.01 && (dy - 45.0).abs() < 0.01), "{v:?}");
    }
}
