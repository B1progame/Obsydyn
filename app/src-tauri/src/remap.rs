//! Button remapping that games can feel.
//!
//! Inside Obsydyn's own screens the remap is applied in the interface (`nav.ts`). For games on Windows
//! it needs a virtual controller: Obsydyn reads the real pad (XInput, or a DualSense over HID), turns
//! the buttons around according to the layout, and feeds the result to a virtual Xbox 360 pad made with
//! the ViGEmBus driver. When HidHide is installed the real pad can be hidden from games so that only the
//! remapped one is seen. Obsydyn never installs a driver; without ViGEmBus nothing is started and the
//! interface says so.
use serde::Serialize;
use serde_json::Value;
use std::sync::Mutex;
#[cfg(windows)]
use std::sync::{atomic::{AtomicBool, AtomicU8, Ordering}, Arc};
#[cfg(windows)]
use std::time::{Duration, Instant};

/// The sixteen buttons that can be moved, in the order of the web's standard gamepad layout (so the
/// interface can use the same numbers): face buttons, shoulders, triggers, view, menu, sticks, D-pad.
pub const NAMES: [&str; 16] = ["a", "b", "x", "y", "lb", "rb", "lt", "rt", "select", "start", "l3", "r3", "up", "down", "left", "right"];
/// XInput's bit for each of them; the triggers are not buttons there.
const BITS: [u16; 16] = [0x1000, 0x2000, 0x4000, 0x8000, 0x0100, 0x0200, 0, 0, 0x0020, 0x0010, 0x0040, 0x0080, 0x0001, 0x0002, 0x0004, 0x0008];
const TRIGGER_ON: u8 = 30;

/// A controller's state in XInput's terms.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct XState { pub buttons: u16, pub lt: u8, pub rt: u8, pub lx: i16, pub ly: i16, pub rx: i16, pub ry: i16 }

/// What each button does: `to[i]` is the button that button `i` acts as.
#[derive(Clone, PartialEq, Debug)]
pub struct Layout { to: [u8; 16] }

impl Layout {
    pub fn identity() -> Layout { Layout { to: std::array::from_fn(|i| i as u8) } }
    pub fn is_identity(&self) -> bool { *self == Layout::identity() }
    /// From the saved text, `{"a":"b","b":"a"}`. Unknown names and bad text are ignored.
    pub fn parse(text: &str) -> Layout {
        let mut l = Layout::identity();
        let Ok(Value::Object(m)) = serde_json::from_str::<Value>(text) else { return l };
        for (k, v) in m {
            let (Some(from), Some(to)) = (NAMES.iter().position(|n| *n == k), v.as_str().and_then(|v| NAMES.iter().position(|n| *n == v))) else { continue };
            l.to[from] = to as u8;
        }
        l
    }
    pub fn target(&self, from: usize) -> usize { self.to[from] as usize }
}

pub fn pressed(s: &XState, i: usize) -> bool {
    match i { 6 => s.lt > TRIGGER_ON, 7 => s.rt > TRIGGER_ON, _ => s.buttons & BITS[i] != 0 }
}

/// The state a game should see. Several buttons can act as the same one; a button that is moved away
/// is no longer pressed itself. A trigger that stays a trigger keeps its analog value.
pub fn apply(l: &Layout, s: &XState) -> XState {
    let mut o = XState { lx: s.lx, ly: s.ly, rx: s.rx, ry: s.ry, ..XState::default() };
    if l.to[6] == 6 { o.lt = s.lt }
    if l.to[7] == 7 { o.rt = s.rt }
    for i in 0..16 {
        if !pressed(s, i) { continue }
        match l.target(i) {
            6 => { if i != 6 { o.lt = 255 } }
            7 => { if i != 7 { o.rt = 255 } }
            t => o.buttons |= BITS[t],
        }
    }
    o
}

/// A DualSense input report as an XInput state (the layout the Linux driver documents). USB reports
/// start with 0x01, Bluetooth ones with 0x31 and carry one more byte before the data.
#[cfg_attr(not(test), allow(dead_code))]
pub fn ds5_state(bt: bool, r: &[u8]) -> Option<XState> {
    let (id, base) = if bt { (0x31, 2) } else { (0x01, 1) };
    if r.len() < base + 10 || r[0] != id { return None }
    let axis = |v: u8| ((v as i32 - 128) * 257).clamp(-32767, 32767) as i16;
    let (b0, b1) = (r[base + 7], r[base + 8]);
    let mut b = 0u16;
    let mut set = |on: bool, bit: u16| if on { b |= bit };
    set(b0 & 0x20 != 0, 0x1000); // cross
    set(b0 & 0x40 != 0, 0x2000); // circle
    set(b0 & 0x10 != 0, 0x4000); // square
    set(b0 & 0x80 != 0, 0x8000); // triangle
    set(b1 & 0x01 != 0, 0x0100); // L1
    set(b1 & 0x02 != 0, 0x0200); // R1
    set(b1 & 0x10 != 0, 0x0020); // create
    set(b1 & 0x20 != 0, 0x0010); // options
    set(b1 & 0x40 != 0, 0x0040); // L3
    set(b1 & 0x80 != 0, 0x0080); // R3
    // the D-pad is a clock position: 0 up, 1 up right, 2 right, ... 7 up left, 8 nothing
    let hat = b0 & 0x0F;
    set(matches!(hat, 7 | 0 | 1), 0x0001);
    set(matches!(hat, 3 | 4 | 5), 0x0002);
    set(matches!(hat, 5 | 6 | 7), 0x0004);
    set(matches!(hat, 1 | 2 | 3), 0x0008);
    Some(XState { buttons: b, lx: axis(r[base]), ly: axis(r[base + 1]).saturating_neg(), rx: axis(r[base + 2]), ry: axis(r[base + 3]).saturating_neg(), lt: r[base + 4], rt: r[base + 5] })
}

// ------------------------------------------------------------------ HidHide

/// Where the HidHide command line tool is, when HidHide is installed.
pub fn hidhide_cli() -> Option<std::path::PathBuf> {
    if !cfg!(windows) { return None }
    ["ProgramFiles", "ProgramW6432"].iter().filter_map(|v| std::env::var_os(v)).map(|p| std::path::Path::new(&p).join("Nefarius Software Solutions").join("HidHide").join("x64").join("HidHideCLI.exe")).find(|p| p.is_file())
}

#[cfg_attr(not(windows), allow(dead_code))]
/// Every device instance path in HidHide's `--dev-gaming` answer (a list of groups holding devices).
pub fn gaming_devices(json: &str) -> Vec<String> {
    fn walk(v: &Value, out: &mut Vec<String>) {
        match v {
            Value::Object(m) => {
                if let Some(p) = m.get("deviceInstancePath").and_then(|p| p.as_str()) {
                    if m.get("gamingDevice").and_then(|g| g.as_bool()).unwrap_or(true) && !out.iter().any(|o| o == p) { out.push(p.to_string()) }
                }
                for x in m.values() { walk(x, out) }
            }
            Value::Array(a) => for x in a { walk(x, out) },
            _ => {}
        }
    }
    let mut out = vec![];
    if let Ok(v) = serde_json::from_str::<Value>(json) { walk(&v, &mut out) }
    out
}

#[cfg(windows)]
fn hidhide(args: &[&str]) -> Option<String> {
    use std::os::windows::process::CommandExt;
    let cli = hidhide_cli()?;
    let o = std::process::Command::new(cli).args(args).creation_flags(0x0800_0000).output().ok()?;
    o.status.success().then(|| String::from_utf8_lossy(&o.stdout).to_string())
}

/// What was hidden, remembered in a file so a crash does not leave the pad hidden for good.
#[cfg(windows)]
fn marker() -> std::path::PathBuf { std::env::temp_dir().join("obsydyn-hidhide.json") }

#[cfg(windows)]
fn hide_real_pads() -> Vec<String> {
    let Some(list) = hidhide(&["--dev-gaming"]) else { return vec![] };
    let devs = gaming_devices(&list);
    if devs.is_empty() { return vec![] }
    let cloak_was_on = hidhide(&["--cloak-state"]).map(|s| s.to_ascii_lowercase().contains("true")).unwrap_or(true);
    let _ = std::fs::write(marker(), serde_json::json!({ "devs": devs, "cloak_was_on": cloak_was_on }).to_string());
    if let Ok(exe) = std::env::current_exe() { let _ = hidhide(&["--app-reg", &exe.to_string_lossy()]); }
    for d in &devs { let _ = hidhide(&["--dev-hide", d]); }
    let _ = hidhide(&["--cloak-on"]);
    devs
}

#[cfg(windows)]
fn unhide_real_pads() {
    let Ok(text) = std::fs::read_to_string(marker()) else { return };
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    for d in v["devs"].as_array().into_iter().flatten().filter_map(|d| d.as_str()) { let _ = hidhide(&["--dev-unhide", d]); }
    if v["cloak_was_on"].as_bool() == Some(false) { let _ = hidhide(&["--cloak-off"]); }
    let _ = std::fs::remove_file(marker());
}

/// At start: a pad hidden by a run that never ended comes back.
pub fn recover() {
    #[cfg(windows)]
    unhide_real_pads();
}

// ------------------------------------------------------------------ the feeder

#[derive(Serialize, Clone, Default, Debug)]
pub struct Status {
    /// the ViGEmBus driver is installed
    pub vigem: bool,
    /// HidHide is installed
    pub hidhide: bool,
    /// a remapped virtual controller is running now
    pub active: bool,
    /// the real controller is hidden from games
    pub hidden: bool,
    /// where the real pad is read from: "xinput", "dualsense" or "" while none was found
    pub source: String,
    /// why it is not running, in words for the person
    pub why: String,
}

/// The latest state of a DualSense read over HID by `pad.rs`.
static HID: Mutex<Option<(std::time::Instant, XState)>> = Mutex::new(None);
pub fn set_hid(s: XState) { if let Ok(mut g) = HID.lock() { *g = Some((std::time::Instant::now(), s)) } }

#[cfg(windows)]
struct Feeder { stop: Arc<AtomicBool>, layout: Arc<Mutex<Layout>>, hide: bool, status: Arc<Mutex<Status>>, join: Option<std::thread::JoinHandle<()>> }
#[cfg(windows)]
static FEED: Mutex<Option<Feeder>> = Mutex::new(None);

/// A virtual controller is running for a game.
pub fn feeding() -> bool {
    #[cfg(windows)]
    { FEED.lock().map(|g| g.is_some()).unwrap_or(false) }
    #[cfg(not(windows))]
    { false }
}

pub fn driver_found() -> bool {
    #[cfg(windows)]
    { vigem_client::Client::connect().is_ok() }
    #[cfg(not(windows))]
    { false }
}

pub fn status() -> Status {
    let mut s = Status { vigem: driver_found(), hidhide: hidhide_cli().is_some(), ..Status::default() };
    #[cfg(windows)]
    if let Some(f) = FEED.lock().ok().and_then(|g| g.as_ref().map(|f| f.status.lock().map(|s| s.clone()).unwrap_or_default())) {
        s.active = f.active; s.hidden = f.hidden; s.source = f.source; if !f.why.is_empty() { s.why = f.why }
    }
    if !s.active && s.why.is_empty() {
        s.why = if !cfg!(windows) { "Games can only be remapped on Windows. Obsydyn's own screens follow your layout everywhere.".into() }
            else if !s.vigem { "ViGEmBus is not installed, so games see your controller unchanged.".into() } else { String::new() };
    }
    s
}

#[cfg(windows)]
fn xinput_state(i: u32) -> Option<XState> {
    use windows_sys::Win32::UI::Input::XboxController::{XInputGetState, XINPUT_STATE};
    let mut s: XINPUT_STATE = unsafe { std::mem::zeroed() };
    if unsafe { XInputGetState(i, &mut s) } != 0 { return None }
    let g = s.Gamepad;
    Some(XState { buttons: g.wButtons, lt: g.bLeftTrigger, rt: g.bRightTrigger, lx: g.sThumbLX, ly: g.sThumbLY, rx: g.sThumbRX, ry: g.sThumbRY })
}

#[cfg(windows)]
fn xinput_rumble(i: u32, large: u8, small: u8) {
    use windows_sys::Win32::UI::Input::XboxController::{XInputSetState, XINPUT_VIBRATION};
    let mut v = XINPUT_VIBRATION { wLeftMotorSpeed: crate::pad::scale_rumble(large) as u16 * 257, wRightMotorSpeed: crate::pad::scale_rumble(small) as u16 * 257 };
    unsafe { XInputSetState(i, &mut v) };
}

#[cfg(windows)]
fn run(stop: Arc<AtomicBool>, layout: Arc<Mutex<Layout>>, hide: bool, status: Arc<Mutex<Status>>) {
    let fail = |why: &str| { if let Ok(mut s) = status.lock() { s.active = false; s.why = why.into() } };
    let Ok(client) = vigem_client::Client::connect() else { return fail("ViGEmBus is not installed, so games see your controller unchanged.") };
    // hide the real pads first, so the virtual one made next is not among them
    let hidden = if hide { hide_real_pads() } else { vec![] };
    let mut t = vigem_client::Xbox360Wired::new(client, vigem_client::TargetId::XBOX360_WIRED);
    if t.plugin().is_err() || t.wait_ready().is_err() { unhide_real_pads(); return fail("The virtual controller could not be started.") }
    let own = t.get_user_index().ok();
    let large = Arc::new(AtomicU8::new(0));
    let small = Arc::new(AtomicU8::new(0));
    if let Ok(n) = t.request_notification() {
        let (l, s) = (large.clone(), small.clone());
        n.spawn_thread(move |_, d| { l.store(d.large_motor, Ordering::Relaxed); s.store(d.small_motor, Ordering::Relaxed); });
    }
    if let Ok(mut s) = status.lock() { s.active = true; s.hidden = !hidden.is_empty(); s.why.clear() }
    let mut src: Option<u32> = None;
    let mut last_scan = Instant::now() - Duration::from_secs(5);
    let mut sent_rumble = (0u8, 0u8);
    let mut hid_rumble = false;
    while !stop.load(Ordering::Relaxed) {
        // the real pad: the first XInput slot that is not ours, else a DualSense read over HID
        if src.is_none() && last_scan.elapsed() > Duration::from_secs(1) {
            last_scan = Instant::now();
            src = (0..4).find(|i| Some(*i) != own && xinput_state(*i).is_some());
        }
        let mut real = src.and_then(|i| { let s = xinput_state(i); if s.is_none() { src = None } s });
        let mut kind = "xinput";
        if real.is_none() {
            real = HID.lock().ok().and_then(|g| g.filter(|(at, _)| at.elapsed() < Duration::from_millis(150)).map(|(_, s)| s));
            kind = "dualsense";
        }
        if let Ok(mut s) = status.lock() { s.source = if real.is_some() { kind.into() } else { String::new() } }
        if let Some(s) = real {
            let mut o = apply(&layout.lock().map(|l| l.clone()).unwrap_or_else(|_| Layout::identity()), &s);
            crate::gyro::add_to(&mut o);
            let g = vigem_client::XGamepad { buttons: vigem_client::XButtons { raw: o.buttons }, thumb_lx: o.lx, thumb_ly: o.ly, thumb_rx: o.rx, thumb_ry: o.ry, left_trigger: o.lt, right_trigger: o.rt };
            let _ = t.update(&g);
        }
        // what the game asks the (virtual) pad to do goes on to the real one
        let want = (large.load(Ordering::Relaxed), small.load(Ordering::Relaxed));
        if want != sent_rumble && crate::pad::rumble_allowed() {
            sent_rumble = want;
            match (kind, src) {
                ("xinput", Some(i)) => xinput_rumble(i, want.0, want.1),
                _ => { crate::pad::set_motors(want.0 as f32 / 255.0, want.1 as f32 / 255.0); hid_rumble = want != (0, 0); }
            }
        }
        std::thread::sleep(Duration::from_millis(3));
    }
    if hid_rumble { crate::pad::set_motors(0.0, 0.0); }
    if let Some(i) = src { xinput_rumble(i, 0, 0) }
    let _ = t.unplug();
    drop(t);
    if !hidden.is_empty() { unhide_real_pads() }
    if let Ok(mut s) = status.lock() { *s = Status::default() }
}

/// Starts, changes or stops the virtual controller. `layout` is the saved JSON of the layout that
/// applies (None or a layout that changes nothing stops it).
/// `bridge`: the virtual controller runs even for a layout that changes nothing (a Bluetooth pad that games cannot read).
pub fn apply_layout(layout: Option<String>, hide: bool, bridge: bool) -> Status {
    // a game played with keyboard and mouse never gets a virtual controller; the gyro as a stick needs one even without a layout
    let l = layout.as_deref().map(Layout::parse).filter(|l| !crate::pad::kbm_active() && (!l.is_identity() || crate::gyro::stick_wanted() || bridge));
    #[cfg(windows)]
    {
        let mut g = FEED.lock().unwrap();
        let same = g.as_ref().is_some_and(|f| f.hide == hide);
        match l {
            Some(l) if same => { if let Some(f) = g.as_ref() { *f.layout.lock().unwrap() = l; } }
            Some(l) => {
                if let Some(mut old) = g.take() { old.stop.store(true, Ordering::Relaxed); if let Some(j) = old.join.take() { let _ = j.join(); } }
                if driver_found() {
                    let (stop, lay, st) = (Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(l)), Arc::new(Mutex::new(Status::default())));
                    let (s2, l2, st2) = (stop.clone(), lay.clone(), st.clone());
                    let join = std::thread::spawn(move || run(s2, l2, hide, st2));
                    *g = Some(Feeder { stop, layout: lay, hide, status: st, join: Some(join) });
                }
            }
            None => { if let Some(mut old) = g.take() { old.stop.store(true, Ordering::Relaxed); if let Some(j) = old.join.take() { let _ = j.join(); } } }
        }
    }
    #[cfg(not(windows))]
    let _ = (l, hide, bridge);
    std::thread::sleep(std::time::Duration::from_millis(if cfg!(windows) { 250 } else { 0 }));
    status()
}

#[tauri::command(async)]
pub fn remap_status() -> Status { status() }

#[tauri::command]
pub async fn remap_apply(layout: Option<String>, hide: bool, bridge: Option<bool>) -> Status {
    tauri::async_runtime::spawn_blocking(move || apply_layout(layout, hide, bridge.unwrap_or(false))).await.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn st(buttons: u16) -> XState { XState { buttons, ..XState::default() } }

    #[test]
    fn identity_changes_nothing() {
        let s = XState { buttons: 0x1000 | 0x0100 | 0x0001, lt: 200, rt: 10, lx: 5, ly: -7, rx: 100, ry: -100 };
        assert_eq!(apply(&Layout::identity(), &s), XState { rt: 10, ..s });
        assert!(Layout::parse("").is_identity());
        assert!(Layout::parse("not json").is_identity());
        assert!(Layout::parse(r#"{"a":"nonsense","zz":"a"}"#).is_identity());
    }

    #[test]
    fn swaps_a_and_b() {
        let l = Layout::parse(r#"{"a":"b","b":"a"}"#);
        assert!(!l.is_identity());
        assert_eq!(apply(&l, &st(0x1000)).buttons, 0x2000);
        assert_eq!(apply(&l, &st(0x2000)).buttons, 0x1000);
        assert_eq!(apply(&l, &st(0x1000 | 0x4000)).buttons, 0x2000 | 0x4000);
    }

    #[test]
    fn a_moved_button_is_gone_from_its_old_place_and_two_can_share_one() {
        let l = Layout::parse(r#"{"x":"a"}"#);
        assert_eq!(apply(&l, &st(0x4000)).buttons, 0x1000);
        assert_eq!(apply(&l, &st(0x4000 | 0x1000)).buttons, 0x1000);
    }

    #[test]
    fn triggers_and_buttons_trade_places() {
        let l = Layout::parse(r#"{"lb":"lt","lt":"lb"}"#);
        let o = apply(&l, &XState { buttons: 0x0100, ..XState::default() });
        assert_eq!((o.lt, o.buttons), (255, 0));
        let o = apply(&l, &XState { lt: 180, ..XState::default() });
        assert_eq!((o.lt, o.buttons), (0, 0x0100));
        // below the press point a trigger is not a press
        assert_eq!(apply(&l, &XState { lt: 10, ..XState::default() }).buttons, 0);
        // a trigger that is not moved keeps its analog value
        assert_eq!(apply(&Layout::parse(r#"{"a":"b"}"#), &XState { rt: 77, ..XState::default() }).rt, 77);
    }

    #[test]
    fn the_dpad_and_sticks() {
        let l = Layout::parse(r#"{"up":"down","down":"up"}"#);
        let o = apply(&l, &XState { buttons: 0x0001, lx: 1234, ..XState::default() });
        assert_eq!((o.buttons, o.lx), (0x0002, 1234));
    }

    #[test]
    fn reads_a_dualsense_report() {
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        r[1] = 255; r[2] = 0; r[3] = 128; r[4] = 128; r[5] = 90; r[6] = 0;
        r[8] = 0x20 | 0x02; // cross, D-pad right
        r[9] = 0x01 | 0x20; // L1, options
        let s = ds5_state(false, &r).unwrap();
        assert_eq!(s.buttons, 0x1000 | 0x0008 | 0x0100 | 0x0010);
        assert_eq!((s.lx, s.ly, s.rx, s.lt), (32639, 32767, 0, 90));
        // the neutral D-pad value is 8
        r[8] = 0x08;
        assert_eq!(ds5_state(false, &r).unwrap().buttons & 0x000F, 0);
        // up and right together at "1"
        r[8] = 0x01;
        assert_eq!(ds5_state(false, &r).unwrap().buttons & 0x000F, 0x0009);
        // Bluetooth: one more byte in front
        let mut b = vec![0u8; 78];
        b[0] = 0x31;
        b[9] = 0x48;
        assert_eq!(ds5_state(true, &b).unwrap().buttons, 0x2000);
        assert!(ds5_state(true, &r).is_none());
        assert!(ds5_state(false, &[1, 2]).is_none());
    }

    #[test]
    fn finds_gaming_devices_in_hidhides_answer() {
        let j = r#"[{"friendlyName":"Wireless Controller","devices":[{"present":true,"gamingDevice":true,"deviceInstancePath":"HID\\VID_054C&PID_0CE6\\7&1&0000","usage":"GamePad"},{"gamingDevice":false,"deviceInstancePath":"HID\\VID_1&PID_2\\x"}]},{"friendlyName":"X","devices":[{"deviceInstancePath":"HID\\VID_054C&PID_0CE6\\7&1&0000"}]}]"#;
        assert_eq!(gaming_devices(j), vec!["HID\\VID_054C&PID_0CE6\\7&1&0000".to_string()]);
        assert!(gaming_devices("nope").is_empty());
    }
}
