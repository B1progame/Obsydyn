//! Button remapping that games can feel.
//!
//! Inside Obsydyn's own screens the remap is applied in the interface (`nav.ts`). For games on Windows
//! it needs a virtual controller: Obsydyn reads the real pad (XInput, or a DualSense over HID), turns
//! the buttons around according to the layout, and feeds the result to a virtual Xbox 360 pad made with
//! the ViGEmBus driver. When HidHide is installed the real pad can be hidden from games so that only the
//! remapped one is seen. Obsydyn never installs a driver; without ViGEmBus nothing is started and the
//! interface says so.
//!
//! On Linux the same commands run Obsydyn's own virtual pad through /dev/uinput (`linuxpad.rs`).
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

/// Keeps the bar's presses out of the game. The press that closes the bar is still held for a moment
/// afterwards: the virtual pad rests until every button has been let go once.
#[derive(Default)]
pub struct Rest(bool);
impl Rest {
    /// True: the game sees nothing of this pad now.
    pub fn now(&mut self, open: bool, s: &XState) -> bool {
        if open { self.0 = true } else if self.0 && s.buttons == 0 && s.lt < TRIGGER_ON && s.rt < TRIGGER_ON { self.0 = false }
        self.0
    }
}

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
fn marker() -> std::path::PathBuf { MARKER.get().cloned().unwrap_or_else(old_marker) }
/// Where versions before beta 28 kept it: a cleaned temp folder could leave a pad hidden. Read once more.
#[cfg(windows)]
fn old_marker() -> std::path::PathBuf { std::env::temp_dir().join("obsydyn-hidhide.json") }
static MARKER: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
/// The app's data folder, told at start (and by the uninstaller's call).
pub fn keep_marker_in(dir: std::path::PathBuf) { let _ = std::fs::create_dir_all(&dir); let _ = MARKER.set(dir.join("hidden-pads.json")); }

/// Sony pads are told by their vendor id in the device's path (USB `VID_054C`, Bluetooth `VID&0002054c`).
pub fn is_sony_path(p: &str) -> bool { let p = p.to_ascii_lowercase(); p.contains("vid_054c") || p.contains("vid&0002054c") }

/// Hides the pads (`only_sony`: the PlayStation ones; an Xbox pad next to them stays as it is) and lets this
/// program go on seeing them. All or nothing: one failed step and everything is shown again, because a pad
/// that is half hidden next to a virtual one would be two pads. `run` is HidHide's command line tool.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn hide_with(run: &dyn Fn(&[&str]) -> Option<String>, exe: &str, only_sony: bool, marker: &std::path::Path) -> Vec<String> {
    let Some(list) = run(&["--dev-gaming"]) else { return vec![] };
    // what the person had hidden already is theirs: it stays hidden afterwards
    let theirs = run(&["--dev-list"]).unwrap_or_default().to_ascii_lowercase();
    let (there, devs): (Vec<String>, Vec<String>) = gaming_devices(&list).into_iter().filter(|d| !only_sony || is_sony_path(d)).partition(|d| theirs.contains(&d.to_ascii_lowercase()));
    let cloak_was_on = run(&["--cloak-state"]).map(|s| s.to_ascii_lowercase().contains("true") || s.contains("--cloak-on")).unwrap_or(true);
    // a pad that joins later is added to what is remembered; the cloak's first state stays
    let before = std::fs::read_to_string(marker).ok();
    let old: Value = before.as_deref().and_then(|t| serde_json::from_str(t).ok()).unwrap_or(Value::Null);
    let mut all: Vec<String> = old["devs"].as_array().into_iter().flatten().filter_map(|d| d.as_str().map(String::from)).collect();
    // hidden already, but not by this run: as good as hidden by it, and it is not shown again afterwards
    let there: Vec<String> = there.into_iter().filter(|d| !all.contains(d)).collect();
    if devs.is_empty() && there.is_empty() { return vec![] }
    all.extend(devs.iter().filter(|d| !all.contains(d)).cloned().collect::<Vec<_>>());
    let cloak_was_on = old["cloak_was_on"].as_bool().unwrap_or(cloak_was_on);
    if std::fs::write(marker, serde_json::json!({ "devs": all, "cloak_was_on": cloak_was_on }).to_string()).is_err() { return vec![] }
    let done = run(&["--app-reg", exe]).is_some() && devs.iter().all(|d| run(&["--dev-hide", d]).is_some()) && run(&["--cloak-on"]).is_some();
    if !done {
        match before {
            // the pads already behind a virtual one stay hidden
            Some(text) => { for d in &devs { let _ = run(&["--dev-unhide", d]); } let _ = std::fs::write(marker, text); }
            None => unhide_with(run, marker),
        }
        return vec![]
    }
    devs.into_iter().chain(there).collect()
}

/// A PlayStation pad somebody else hid (or a run whose marker is gone): this program is allowed to see it,
/// or its own pages would not notice the controller at all. What is hidden stays hidden for the others.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn see_hidden(run: &dyn Fn(&[&str]) -> Option<String>, exe: &str) -> bool {
    if !run(&["--dev-list"]).unwrap_or_default().lines().any(is_sony_path) { return false }
    let known = run(&["--app-list"]).unwrap_or_default().to_ascii_lowercase().contains(&exe.to_ascii_lowercase());
    !known && run(&["--app-reg", exe]).is_some()
}

/// Shows again what the marker names. The marker stays while a step failed, so it is tried again.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn unhide_with(run: &dyn Fn(&[&str]) -> Option<String>, marker: &std::path::Path) {
    let Ok(text) = std::fs::read_to_string(marker) else { return };
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    let mut ok = true;
    for d in v["devs"].as_array().into_iter().flatten().filter_map(|d| d.as_str()) { ok &= run(&["--dev-unhide", d]).is_some(); }
    if v["cloak_was_on"].as_bool() == Some(false) { ok &= run(&["--cloak-off"]).is_some(); }
    if ok { let _ = std::fs::remove_file(marker); }
}

#[cfg(windows)]
fn hide_real_pads(only_sony: bool) -> Vec<String> {
    let Ok(exe) = std::env::current_exe() else { return vec![] };
    hide_with(&|a| hidhide(a), &exe.to_string_lossy(), only_sony, &marker())
}

#[cfg(windows)]
fn unhide_real_pads() { unhide_with(&|a| hidhide(a), &marker()) }

/// Unhides however the feeder's thread ends.
#[cfg(windows)]
struct Unhide;
#[cfg(windows)]
impl Drop for Unhide { fn drop(&mut self) { unhide_real_pads() } }

/// At start: a pad hidden by a run that never ended comes back.
pub fn recover() {
    #[cfg(windows)]
    {
        unhide_with(&|a| hidhide(a), &old_marker()); unhide_real_pads();
        if let Ok(exe) = std::env::current_exe() { see_hidden(&|a| hidhide(a), &exe.to_string_lossy()); }
    }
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
struct Feeder { stop: Arc<AtomicBool>, layout: Arc<Mutex<Layout>>, hide: bool, bridge: bool, status: Arc<Mutex<Status>>, join: Option<std::thread::JoinHandle<()>> }
#[cfg(windows)]
static FEED: Mutex<Option<Feeder>> = Mutex::new(None);

/// A virtual controller is running for a game.
pub fn feeding() -> bool {
    #[cfg(windows)]
    { FEED.lock().map(|g| g.is_some()).unwrap_or(false) }
    #[cfg(target_os = "linux")]
    { crate::linuxpad::feeding() }
    #[cfg(not(any(windows, target_os = "linux")))]
    { false }
}

pub fn driver_found() -> bool {
    #[cfg(windows)]
    { vigem_client::Client::connect().is_ok() }
    #[cfg(target_os = "linux")]
    { crate::linuxpad::uinput_ok() }
    #[cfg(not(any(windows, target_os = "linux")))]
    { false }
}

pub fn status() -> Status {
    #[cfg(target_os = "linux")]
    return crate::linuxpad::status();
    #[cfg_attr(target_os = "linux", allow(unreachable_code))]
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
fn run(stop: Arc<AtomicBool>, layout: Arc<Mutex<Layout>>, hide: bool, bridge: bool, status: Arc<Mutex<Status>>) {
    let fail = |why: &str| { if let Ok(mut s) = status.lock() { s.active = false; s.why = why.into() } };
    let Ok(client) = vigem_client::Client::connect() else { return fail("ViGEmBus is not installed, so games see your controller unchanged.") };
    // hide the real pads first, so the virtual one made next is not among them
    let hidden = if hide { hide_real_pads(bridge) } else { vec![] };
    let _unhide = (!hidden.is_empty()).then_some(Unhide);
    // a bridge next to a visible real pad would be two pads
    if bridge && hidden.is_empty() { return fail("The real controller could not be hidden, so no virtual controller was made.") }
    // a bridge has a virtual pad for every PlayStation pad there is now, each fed by its own
    let mut pads = if bridge { crate::padfeed::open() } else { vec![] };
    let mut motors: Vec<Motors> = vec![];
    let mut more: Vec<_> = pads.iter().skip(1).filter_map(|_| plug(vigem_client::Client::connect().ok()?, &mut motors)).collect();
    let mut last_new = Instant::now();
    let mut rest: [Rest; 5] = Default::default();
    let mut t = vigem_client::Xbox360Wired::new(client, vigem_client::TargetId::XBOX360_WIRED);
    if t.plugin().is_err() || t.wait_ready().is_err() { return fail("The virtual controller could not be started.") }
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
        // a pad connected after the start: hidden first, then its own virtual one
        if bridge && !pads.is_empty() && Instant::now() >= last_new + Duration::from_secs(1) {
            last_new = Instant::now();
            let new = crate::padfeed::newcomer(&pads) && more.len() < 3;
            let hidden_now = new && !hide_real_pads(true).is_empty();
            // one that cannot be hidden gets no second virtual pad, and HidHide is not asked every second
            if new && !hidden_now { last_new += Duration::from_secs(30) }
            if hidden_now {
                for p in crate::padfeed::open() {
                    if pads.iter().any(|q| q.same(&p)) { continue }
                    let Some(v) = vigem_client::Client::connect().ok().and_then(|c| plug(c, &mut motors)) else { continue };
                    pads.push(p);
                    more.push(v);
                }
            }
        }
        // their rumble: written to a pad on a cable only (the short Bluetooth report is never written to)
        for (i, m) in motors.iter_mut().enumerate() {
            let want = (m.0.load(Ordering::Relaxed), m.1.load(Ordering::Relaxed));
            if want != m.2 && crate::pad::rumble_allowed() { m.2 = want; if let Some(p) = pads.get(i + 1) { p.rumble(want.0, want.1) } }
        }
        // further players: pads two to four, straight through to their own virtual pad
        for ((p, v), rest) in pads.iter_mut().skip(1).zip(more.iter_mut()).zip(rest.iter_mut().skip(1)) {
            if let Some(s) = p.read() { let s = if rest.now(crate::gamebar::open(), &s) { XState::default() } else { s }; let _ = v.update(&gamepad(&apply(&layout.lock().map(|l| l.clone()).unwrap_or_else(|_| Layout::identity()), &s))); }
        }
        if !bridge && src.is_none() && last_scan.elapsed() > Duration::from_secs(1) {
            last_scan = Instant::now();
            src = (0..4).find(|i| Some(*i) != own && xinput_state(*i).is_some());
        }
        let mut real = src.and_then(|i| { let s = xinput_state(i); if s.is_none() { src = None } s });
        let mut kind = "xinput";
        if let Some(p) = pads.first_mut() {
            // its own handle: every report, also while Obsydyn's reader has let the pad go
            real = p.read();
            kind = "dualsense";
        } else if real.is_none() {
            real = HID.lock().ok().and_then(|g| g.filter(|(at, _)| at.elapsed() < Duration::from_millis(150)).map(|(_, s)| s));
            kind = "dualsense";
        }
        if let Ok(mut s) = status.lock() { s.source = if real.is_some() || !pads.is_empty() { kind.into() } else { String::new() } }
        if let Some(s) = real {
            // the bar is over the game: the virtual pad rests
            let resting = rest[0].now(crate::gamebar::open(), &s);
            let s = if resting { XState::default() } else { s };
            let mut o = apply(&layout.lock().map(|l| l.clone()).unwrap_or_else(|_| Layout::identity()), &s);
            if !resting { crate::gyro::add_to(&mut o) }
            let _ = t.update(&gamepad(&o));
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
    drop(more);
    drop(_unhide);
    if let Ok(mut s) = status.lock() { *s = Status::default() }
}

#[cfg(windows)]
fn gamepad(o: &XState) -> vigem_client::XGamepad {
    vigem_client::XGamepad { buttons: vigem_client::XButtons { raw: o.buttons }, thumb_lx: o.lx, thumb_ly: o.ly, thumb_rx: o.rx, thumb_ry: o.ry, left_trigger: o.lt, right_trigger: o.rt }
}

/// What a further player's virtual pad is asked to rumble, and what was passed on.
#[cfg(windows)]
type Motors = (Arc<AtomicU8>, Arc<AtomicU8>, (u8, u8));

#[cfg(windows)]
fn plug(client: vigem_client::Client, motors: &mut Vec<Motors>) -> Option<vigem_client::Xbox360Wired<vigem_client::Client>> {
    let mut t = vigem_client::Xbox360Wired::new(client, vigem_client::TargetId::XBOX360_WIRED);
    if t.plugin().is_err() || t.wait_ready().is_err() { return None }
    let (l, s) = (Arc::new(AtomicU8::new(0)), Arc::new(AtomicU8::new(0)));
    if let Ok(n) = t.request_notification() {
        let (l2, s2) = (l.clone(), s.clone());
        n.spawn_thread(move |_, d| { l2.store(d.large_motor, Ordering::Relaxed); s2.store(d.small_motor, Ordering::Relaxed); });
    }
    motors.push((l, s, (0, 0)));
    Some(t)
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
        // a feeder that gave up is started afresh
        let same = g.as_ref().is_some_and(|f| f.hide == hide && f.bridge == bridge && f.status.lock().map(|s| s.why.is_empty()).unwrap_or(false));
        match l {
            Some(l) if same => { if let Some(f) = g.as_ref() { *f.layout.lock().unwrap() = l; } }
            Some(l) => {
                if let Some(mut old) = g.take() { old.stop.store(true, Ordering::Relaxed); if let Some(j) = old.join.take() { let _ = j.join(); } }
                if driver_found() {
                    let (stop, lay, st) = (Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(l)), Arc::new(Mutex::new(Status::default())));
                    let (s2, l2, st2) = (stop.clone(), lay.clone(), st.clone());
                    let join = std::thread::spawn(move || run(s2, l2, hide, bridge, st2));
                    // hiding takes several calls of HidHide's tool: the answer waits for them
                    for _ in 0..100 {
                        if join.is_finished() || st.lock().map(|s| s.active || !s.why.is_empty()).unwrap_or(true) { break }
                        std::thread::sleep(std::time::Duration::from_millis(50));
                    }
                    *g = Some(Feeder { stop, layout: lay, hide, bridge, status: st, join: Some(join) });
                }
            }
            None => { if let Some(mut old) = g.take() { old.stop.store(true, Ordering::Relaxed); if let Some(j) = old.join.take() { let _ = j.join(); } } }
        }
    }
    // Linux always keeps the real pad from the game: it is let go by itself, however Obsydyn ends
    #[cfg(target_os = "linux")]
    { let _ = (hide, bridge); crate::linuxpad::apply(l); }
    #[cfg(not(any(windows, target_os = "linux")))]
    let _ = (l, hide, bridge);
    // the system takes a moment to show the new controller to programs
    std::thread::sleep(std::time::Duration::from_millis(if cfg!(any(windows, target_os = "linux")) { 250 } else { 0 }));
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
    fn the_press_that_closes_the_bar_never_reaches_the_game() {
        let mut r = Rest::default();
        assert!(!r.now(false, &st(0x1000)));
        assert!(r.now(true, &st(0x2000)));
        assert!(r.now(false, &st(0x2000)), "still held");
        assert!(!r.now(false, &st(0)));
        assert!(!r.now(false, &st(0x2000)), "a new press counts");
    }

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
    fn hiding_is_all_or_nothing_and_leaves_the_xbox_pad_alone() {
        use std::cell::RefCell;
        let t = tempfile::tempdir().unwrap();
        let marker = t.path().join("m.json");
        let list = r#"[{"devices":[{"deviceInstancePath":"HID\\{00001124}_VID&0002054c_PID&0ce6\\a","gamingDevice":true},{"deviceInstancePath":"HID\\VID_045E&PID_0B13\\b","gamingDevice":true}]}]"#;
        let calls = RefCell::new(Vec::<String>::new());
        let tool = |fail: &'static str| { let calls = &calls; move |a: &[&str]| {
            calls.borrow_mut().push(a.join(" "));
            if a[0] == fail { return None }
            Some(match a[0] { "--dev-gaming" => list.to_string(), "--cloak-state" => "--cloak-off".into(), _ => String::new() })
        } };
        let hidden = hide_with(&tool(""), "C:/x/obsydyn-app.exe", true, &marker);
        assert_eq!(hidden.len(), 1, "only the PlayStation pad");
        assert!(calls.borrow().iter().any(|c| c == "--app-reg C:/x/obsydyn-app.exe") && marker.is_file());
        unhide_with(&tool(""), &marker);
        assert!(!marker.is_file() && calls.borrow().iter().any(|c| c == "--cloak-off"));
        for fail in ["--app-reg", "--dev-hide", "--cloak-on"] {
            calls.borrow_mut().clear();
            assert!(hide_with(&tool(fail), "x", true, &marker).is_empty(), "{fail}");
            assert!(calls.borrow().iter().any(|c| c.starts_with("--dev-unhide")), "{fail}: shown again");
        }
        // a second pad joins: both are remembered, and its failure leaves the first one hidden
        let second = list.replace("\\\\a", "\\\\c");
        let both = |fail: &'static str| { let second = second.clone(); move |a: &[&str]| {
            if a[0] == fail { return None }
            Some(match a[0] { "--dev-gaming" => second.clone(), "--cloak-state" => "--cloak-on".into(), _ => String::new() })
        } };
        hide_with(&tool(""), "x", true, &marker);
        assert_eq!(hide_with(&both(""), "x", true, &marker).len(), 1);
        let kept: Value = serde_json::from_str(&std::fs::read_to_string(&marker).unwrap()).unwrap();
        assert_eq!((kept["devs"].as_array().unwrap().len(), kept["cloak_was_on"].as_bool()), (2, Some(false)));
        unhide_with(&tool(""), &marker);
        hide_with(&tool(""), "x", true, &marker);
        assert!(hide_with(&both("--dev-hide"), "x", true, &marker).is_empty() && marker.is_file());
        unhide_with(&tool(""), &marker);
        // showing again failed: it is remembered and tried the next time
        hide_with(&tool(""), "x", true, &marker);
        unhide_with(&tool("--dev-unhide"), &marker);
        assert!(marker.is_file());
    }

    #[test]
    fn a_pad_hidden_by_someone_else_is_used_and_stays_hidden() {
        use std::cell::RefCell;
        let t = tempfile::tempdir().unwrap();
        let marker = t.path().join("m.json");
        let list = r#"[{"devices":[{"deviceInstancePath":"HID\\{00001124}_VID&0002054c_PID&0ce6\\a","gamingDevice":true}]}]"#;
        let calls = RefCell::new(Vec::<String>::new());
        let tool = |a: &[&str]| {
            calls.borrow_mut().push(a.join(" "));
            Some(match a[0] { "--dev-gaming" => list.to_string(), "--cloak-state" => "--cloak-on".into(), "--dev-list" => r#"--dev-hide "HID\{00001124}_VID&0002054C_PID&0CE6\a""#.into(), "--app-list" => r#"--app-reg "C:\x\Known.exe""#.into(), _ => String::new() })
        };
        assert_eq!(hide_with(&tool, "x", true, &marker).len(), 1, "the bridge may run");
        unhide_with(&tool, &marker);
        assert!(!marker.is_file() && !calls.borrow().iter().any(|c| c.starts_with("--dev-unhide") || c == "--cloak-off"));
        assert!(see_hidden(&tool, r"C:\x\obsydyn-app.exe") && !see_hidden(&tool, r"c:\x\known.exe"));
        assert!(!see_hidden(&|a: &[&str]| (a[0] != "--dev-list").then(String::new), "x"), "nothing hidden: nothing to do");
    }

    #[test]
    fn the_short_bluetooth_report_reaches_the_bridge() {
        // as Windows hands it over: id 0x01, padded with zeros to the long report's length
        let mut r = [0u8; 78];
        r[..10].copy_from_slice(&[0x01, 128, 128, 128, 128, 0x28, 0, 0, 0, 0]);
        let s = crate::padin::parse(true, &r).unwrap().xstate();
        assert_eq!((s.buttons, s.lt, s.rt), (0x1000, 0, 0), "cross, and no stuck D-pad");
    }

    #[test]
    fn finds_gaming_devices_in_hidhides_answer() {
        let j = r#"[{"friendlyName":"Wireless Controller","devices":[{"present":true,"gamingDevice":true,"deviceInstancePath":"HID\\VID_054C&PID_0CE6\\7&1&0000","usage":"GamePad"},{"gamingDevice":false,"deviceInstancePath":"HID\\VID_1&PID_2\\x"}]},{"friendlyName":"X","devices":[{"deviceInstancePath":"HID\\VID_054C&PID_0CE6\\7&1&0000"}]}]"#;
        assert_eq!(gaming_devices(j), vec!["HID\\VID_054C&PID_0CE6\\7&1&0000".to_string()]);
        assert!(gaming_devices("nope").is_empty());
    }
}
