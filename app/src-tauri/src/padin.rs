//! Controller input straight from the HID reports, as a source of its own.
//!
//! The web view's Gamepad API is not always fed a PlayStation controller: over Bluetooth the pad starts
//! in a short report and switches to the long one (0x31) as soon as a feature report is read or an
//! output report is written, and the engine's own reader does not follow every such switch. The reader
//! thread in `pad.rs` has the reports anyway (motion, light bar), so it hands them to this module, which
//! turns them into buttons, sticks and triggers in the web's "standard" layout and sends them to the
//! interface as `pad-state` events. The interface merges them with `navigator.getGamepads()` in one place
//! (`padsrc.svelte.ts`). Nothing is sent while Obsydyn's window is not the one in front.
use crate::remap::XState;
use serde::Serialize;
use std::time::{Duration, Instant};

/// The raw parts of one input report that matter: sticks (lx, ly, rx, ry), triggers and three button bytes.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Input { pub sticks: [u8; 4], pub lt: u8, pub rt: u8, pub b0: u8, pub b1: u8, pub b2: u8 }

/// The input report of a DualSense (`ds5`, Edge too) or DualShock 4 in any of the shapes they send:
/// DualSense USB 0x01 (64 bytes) and Bluetooth 0x31 (78), the short Bluetooth 0x01 both families fall back
/// to (10 bytes, same layout as the DualShock 4's), DualShock 4 USB 0x01 and Bluetooth 0x11. The shape is
/// told by the report id and length, not by the bus, so a wrong guess about the bus cannot hide a pad.
pub fn parse(ds5: bool, r: &[u8]) -> Option<Input> {
    let id = *r.first()?;
    // layout A (DualSense full): sticks, triggers, counter, then buttons. Layout B (DualShock 4 and the short report): sticks, buttons, triggers.
    let a = |base: usize| (r.len() >= base + 10).then(|| Input { sticks: [r[base], r[base + 1], r[base + 2], r[base + 3]], lt: r[base + 4], rt: r[base + 5], b0: r[base + 7], b1: r[base + 8], b2: r[base + 9] });
    let b = |base: usize| (r.len() >= base + 9).then(|| Input { sticks: [r[base], r[base + 1], r[base + 2], r[base + 3]], b0: r[base + 4], b1: r[base + 5], b2: r[base + 6], lt: r[base + 7], rt: r[base + 8] });
    match (ds5, id) {
        (true, 0x31) => a(2),
        // USB is exactly 64 bytes. Any other length is the short Bluetooth report, which Windows pads with zeros up to the
        // length of the long one (78): it must be read as the short layout, not the USB one.
        (true, 0x01) if r.len() == 64 => a(1),
        (true, 0x01) => b(1),
        (false, 0x11) => b(3),
        (false, 0x01) => b(1),
        _ => None,
    }
}

const TRIGGER_ON: u8 = 30;

impl Input {
    fn hat(&self) -> u8 { self.b0 & 0x0F }
    /// The buttons in the web's standard layout as bits: 0 cross, 1 circle, 2 square, 3 triangle, 4 L1, 5 R1,
    /// 6 L2, 7 R2, 8 create, 9 options, 10 L3, 11 R3, 12 up, 13 down, 14 left, 15 right, 16 PS, 17 touchpad.
    pub fn standard_bits(&self) -> u32 {
        let (b0, b1, b2, hat) = (self.b0, self.b1, self.b2, self.hat());
        let on = [
            b0 & 0x20 != 0, b0 & 0x40 != 0, b0 & 0x10 != 0, b0 & 0x80 != 0,
            b1 & 0x01 != 0, b1 & 0x02 != 0, self.lt > TRIGGER_ON || b1 & 0x04 != 0, self.rt > TRIGGER_ON || b1 & 0x08 != 0,
            b1 & 0x10 != 0, b1 & 0x20 != 0, b1 & 0x40 != 0, b1 & 0x80 != 0,
            // the D-pad is a clock position: 0 up, 1 up right, 2 right, ... 7 up left, 8 nothing
            matches!(hat, 7 | 0 | 1), matches!(hat, 3 | 4 | 5), matches!(hat, 5 | 6 | 7), matches!(hat, 1 | 2 | 3),
            b2 & 0x01 != 0, b2 & 0x02 != 0,
        ];
        on.iter().enumerate().fold(0u32, |a, (i, &p)| if p { a | 1 << i } else { a })
    }
    /// One stick or trigger axis, -1 to 1 (down is plus, like the web has it).
    fn axis(v: u8) -> f32 { ((v as f32 - 128.0) / 127.0).clamp(-1.0, 1.0) }
    pub fn axes(&self) -> [f32; 4] { self.sticks.map(Input::axis) }
    /// The same report in XInput's terms, for the remap feeder.
    pub fn xstate(&self) -> XState {
        use crate::remap::NAMES;
        let bits = self.standard_bits();
        let mut buttons = 0u16;
        for i in 0..NAMES.len() {
            if bits & (1 << i) != 0 && i != 6 && i != 7 { buttons |= XI[i] }
        }
        let ax = |v: u8| ((v as i32 - 128) * 257).clamp(-32767, 32767) as i16;
        XState { buttons, lt: self.lt, rt: self.rt, lx: ax(self.sticks[0]), ly: ax(self.sticks[1]).saturating_neg(), rx: ax(self.sticks[2]), ry: ax(self.sticks[3]).saturating_neg() }
    }
}

/// XInput's bit for each of the first sixteen standard buttons (the triggers are not buttons there).
const XI: [u16; 16] = [0x1000, 0x2000, 0x4000, 0x8000, 0x0100, 0x0200, 0, 0, 0x0020, 0x0010, 0x0040, 0x0080, 0x0001, 0x0002, 0x0004, 0x0008];

/// What the interface gets (`pad-state`).
#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct PadState {
    /// "ds5" or "ds4"
    pub kind: &'static str,
    pub name: &'static str,
    pub vendor: u16,
    pub product: u16,
    pub bt: bool,
    pub connected: bool,
    /// standard buttons as bits, see `Input::standard_bits`
    pub buttons: u32,
    /// left x, left y, right x, right y
    pub axes: [f32; 4],
    pub lt: f32,
    pub rt: f32,
}

impl PadState {
    pub fn of(ds5: bool, pid: u16, bt: bool, i: &Input) -> PadState {
        PadState {
            kind: if ds5 { "ds5" } else { "ds4" },
            name: match (ds5, pid) { (true, 0x0DF2) => "DualSense Edge Wireless Controller", (true, _) => "DualSense Wireless Controller", _ => "Wireless Controller" },
            vendor: 0x054C, product: pid, bt, connected: true,
            buttons: i.standard_bits(), axes: i.axes(), lt: i.lt as f32 / 255.0, rt: i.rt as f32 / 255.0,
        }
    }
    /// The state sent when the pad is gone: connected false, nothing pressed.
    pub fn gone(of: &PadState) -> PadState { PadState { connected: false, buttons: 0, axes: [0.0; 4], lt: 0.0, rt: 0.0, ..of.clone() } }
}

/// Decides what is worth sending: every button change at once, sticks and triggers at most every 8 ms and only
/// when they moved, a full state once a second and whenever the window comes to the front (nothing is sent
/// meanwhile), and a "gone" when the pad stops reporting.
pub struct Publisher { last: Option<PadState>, latest: Option<PadState>, sent_at: Instant, heard_at: Instant, was_front: bool }

const MIN_GAP: Duration = Duration::from_millis(16);
const HEARTBEAT: Duration = Duration::from_secs(1);
/// A pad that reports 250 times a second has gone when nothing came for this long.
pub const SILENT: Duration = Duration::from_millis(1500);

impl Publisher {
    pub fn new(now: Instant) -> Publisher { Publisher { last: None, latest: None, sent_at: now, heard_at: now, was_front: false } }

    pub fn report(&mut self, now: Instant, front: bool, st: PadState) -> Option<PadState> {
        self.heard_at = now;
        // kept even when it is not sent: a resting short-report pad does not repeat it
        self.latest = Some(st.clone());
        if !front { self.was_front = false; return None }
        let force = !self.was_front;
        self.was_front = true;
        let send = match &self.last {
            None => true,
            Some(l) => {
                let moved = l.axes.iter().zip(&st.axes).any(|(a, b)| (a - b).abs() >= 0.04) || (l.lt - st.lt).abs() >= 0.04 || (l.rt - st.rt).abs() >= 0.04;
                force || !l.connected || l.buttons != st.buttons || (moved && now.duration_since(self.sent_at) >= MIN_GAP) || now.duration_since(self.sent_at) >= HEARTBEAT
            }
        };
        if send { self.last = Some(st.clone()); self.sent_at = now; Some(st) } else { None }
    }

    /// Called when the reader has nothing: `Some(gone)` once when the pad has been silent too long.
    /// A Bluetooth pad in the short report sends nothing while nothing changes, so for it silence means
    /// nothing (`idle_is_normal`): its end is a read error, and the last state is repeated once a second
    /// while the window is in front, so the interface does not take the pad for gone.
    pub fn quiet(&mut self, now: Instant, idle_is_normal: bool, front: bool) -> Option<PadState> {
        if idle_is_normal {
            // the window (or the bar over a game) has just come to the front: the pad is known at once, not only at its next press
            if front && !self.was_front {
                if let Some(l) = self.last.as_ref().filter(|l| l.connected) { let l = PadState { buttons: 0, ..self.latest.as_ref().unwrap_or(l).clone() }; self.was_front = true; self.sent_at = now; self.heard_at = now; self.last = Some(l.clone()); return Some(l) }
            }
            // the last move came too soon after the one before (a stick springing back): it is sent now
            if self.was_front && now.duration_since(self.sent_at) >= MIN_GAP {
                if let (Some(l), Some(n)) = (&self.last, &self.latest) {
                    if l.connected && (l.axes != n.axes || l.lt != n.lt || l.rt != n.rt) {
                        let s = PadState { buttons: l.buttons, ..n.clone() };
                        self.sent_at = now;
                        self.last = Some(s.clone());
                        return Some(s);
                    }
                }
            }
            return match &self.last {
                Some(l) if l.connected && self.was_front && now.duration_since(self.sent_at) >= HEARTBEAT => { self.sent_at = now; self.heard_at = now; Some(l.clone()) }
                _ => None,
            };
        }
        match &self.last {
            Some(l) if l.connected && now.duration_since(self.heard_at) >= SILENT => { let g = PadState::gone(l); self.last = Some(g.clone()); Some(g) }
            _ => None,
        }
    }

    /// The connection ended (read error or the pad could not be opened).
    pub fn lost(&mut self) -> Option<PadState> {
        match &self.last {
            Some(l) if l.connected => { let g = PadState::gone(l); self.last = Some(g.clone()); Some(g) }
            _ => None,
        }
    }
}

/// Whether Obsydyn's window is the one in front (asked at most every 100 ms by the reader).
pub fn window_in_front(app: &tauri::AppHandle) -> bool {
    use tauri::Manager;
    app.get_webview_window("main").is_some_and(|w| crate::gamebar::focused(&w) && !w.is_minimized().unwrap_or(false))
}

/// The interface asks this while the page itself has no focus.
#[tauri::command(async)]
pub fn in_front(app: tauri::AppHandle) -> bool { window_in_front(&app) }

// ------------------------------------------------------------------ what could be holding the pad

/// Programs that are known to take a PlayStation controller away from other programs, found running or installed.
#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Blockers { pub steam: bool, pub ds4windows: bool, pub hidhide: bool, pub other: Vec<String> }

fn blockers_from(names: &[String], hidhide_installed: bool) -> Blockers {
    let has = |n: &str| names.iter().any(|x| x.eq_ignore_ascii_case(n));
    let other: Vec<String> = ["reWASD.exe", "DSX.exe", "JoyXoff.exe", "x360ce.exe", "DualSenseX.exe"].iter().filter(|n| has(n)).map(|n| n.trim_end_matches(".exe").to_string()).collect();
    Blockers {
        steam: has("steam.exe") || has("steam"),
        ds4windows: has("DS4Windows.exe") || has("DS4Windows"),
        hidhide: hidhide_installed || has("HidHideClient.exe"),
        other,
    }
}

/// What is running that could be holding the controller (the controller test shows a hint only for these).
#[tauri::command(async)]
pub fn pad_blockers() -> Blockers {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let Ok(mut s) = System::new() else { return Blockers::default() };
    s.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    let names: Vec<String> = s.processes().values().map(|p| p.name().to_string_lossy().to_string()).collect();
    blockers_from(&names, crate::remap::hidhide_cli().is_some())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A DualSense over Bluetooth, resting: the 78-byte report 0x31 as this pad really sends it
    /// (dumped from a connected controller).
    fn ds5_bt() -> Vec<u8> {
        let mut r = vec![0u8; 78];
        r[..14].copy_from_slice(&[0x31, 0x31, 0x80, 0x7f, 0x80, 0x80, 0x00, 0x00, 0x01, 0x08, 0x00, 0x00, 0x00, 0x56]);
        r
    }
    /// A DualSense over USB, resting: report 0x01, 64 bytes, sticks in the middle, no hat.
    fn ds5_usb() -> Vec<u8> { let mut r = vec![0u8; 64]; r[0] = 0x01; r[1..5].copy_from_slice(&[0x80; 4]); r[8] = 0x08; r }

    #[test]
    fn a_resting_bluetooth_dualsense_has_nothing_pressed() {
        let i = parse(true, &ds5_bt()).unwrap();
        assert_eq!(i.standard_bits(), 0);
        assert_eq!(i.sticks, [0x80, 0x7f, 0x80, 0x80]);
        assert_eq!(i.axes()[0], 0.0);
        assert!(i.axes()[1].abs() < 0.01);
    }

    #[test]
    fn reads_the_bluetooth_dualsense_report_0x31() {
        let mut r = ds5_bt();
        r[2] = 0x00; // left stick all the way left
        r[6] = 200; // L2 analog
        r[9] = 0x20 | 0x02; // cross + D-pad right
        r[10] = 0x01 | 0x20 | 0x40; // L1, options, L3
        r[11] = 0x03; // PS and touchpad
        let i = parse(true, &r).unwrap();
        let b = i.standard_bits();
        for (bit, name) in [(0, "cross"), (4, "L1"), (6, "L2"), (9, "options"), (10, "L3"), (15, "right"), (16, "PS"), (17, "touchpad")] { assert!(b & 1 << bit != 0, "{name}") }
        for bit in [1, 2, 3, 5, 7, 8, 11, 12, 13, 14] { assert!(b & 1 << bit == 0, "bit {bit}") }
        assert_eq!(i.axes()[0], -1.0);
        assert_eq!(i.lt, 200);
        let x = i.xstate();
        assert_eq!(x.buttons, 0x1000 | 0x0100 | 0x0010 | 0x0040 | 0x0008);
        assert_eq!((x.lt, x.lx), (200, -32767));
    }

    #[test]
    fn reads_the_usb_dualsense_report() {
        let mut r = ds5_usb();
        r[1..5].copy_from_slice(&[0xFF, 0x00, 0x80, 0x80]); // left stick right and up
        r[6] = 255; // R2 fully
        r[8] = 0x80 | 0x08; // triangle, no D-pad
        r[9] = 0x10; // create
        r[10] = 0x04; // mute button only
        let i = parse(true, &r).unwrap();
        let b = i.standard_bits();
        assert!(b & 1 << 3 != 0 && b & 1 << 8 != 0 && b & 1 << 7 != 0, "{b:b}");
        assert_eq!(b & (1 << 16 | 1 << 17), 0, "the mute button is no standard button");
        assert_eq!(i.axes()[0], 1.0);
        assert_eq!(i.axes()[1], -1.0);
    }

    #[test]
    fn reads_the_short_bluetooth_report_of_either_pad() {
        // 0x01, lx ly rx ry, hat+faces, shoulders and sticks, PS/touchpad/counter, L2, R2
        let r = [0x01, 0x80, 0x80, 0xFF, 0x80, 0x40 | 0x01, 0x02 | 0x80, 0x03, 0x00, 0xE0];
        for ds5 in [true, false] {
            let i = parse(ds5, &r).unwrap();
            let b = i.standard_bits();
            for (bit, name) in [(1, "circle"), (5, "R1"), (11, "R3"), (16, "PS"), (17, "touchpad"), (7, "R2")] { assert!(b & 1 << bit != 0, "{ds5} {name}") }
            // hat 1 is up and right
            assert!(b & 1 << 12 != 0 && b & 1 << 15 != 0, "{ds5} hat");
            assert_eq!(i.axes()[2], 1.0);
        }
        // too short for either
        assert!(parse(true, &r[..8]).is_none());
    }

    /// The short Bluetooth report as Windows hands it over: 10 real bytes, zero padded to the 78 of the long report.
    #[test]
    fn the_padded_short_bluetooth_dualsense_report_is_read_as_the_short_one() {
        let mut r = vec![0u8; 78];
        r[..10].copy_from_slice(&[0x01, 0x80, 0x80, 0xFF, 0x80, 0x40 | 0x08, 0x02 | 0x80, 0x01, 0x00, 0xE0]);
        let i = parse(true, &r).unwrap();
        let b = i.standard_bits();
        for (bit, name) in [(1, "circle"), (5, "R1"), (11, "R3"), (16, "PS"), (7, "R2")] { assert!(b & 1 << bit != 0, "{name}") }
        assert_eq!(b & (1 << 12 | 1 << 13 | 1 << 14 | 1 << 15), 0, "hat 8 is nothing");
        assert_eq!((i.lt, i.rt, i.axes()[2]), (0, 0xE0, 1.0));
        assert_eq!(i.xstate(), parse(true, &r[..10]).unwrap().xstate());
        assert_eq!(i.xstate().buttons & 0x0200, 0x0200, "R1");
    }

    /// A pad that is already in the enhanced report: cross, D-pad down-left, PS, options, both sticks moved, as the reader sees it.
    #[test]
    fn the_enhanced_bluetooth_dualsense_report_moves_the_interface() {
        let mut r = ds5_bt();
        r[2] = 0xFF; r[3] = 0x00; r[4] = 0x00; r[5] = 0xFF; // left stick right and up, right stick left and down
        r[9] = 0x20 | 0x05; // cross + hat 5 (down left)
        r[10] = 0x20; // options
        r[11] = 0x01; // PS
        assert!(crate::padmode::is_enhanced_report(&r));
        let i = parse(true, &r).unwrap();
        let b = i.standard_bits();
        for (bit, name) in [(0, "cross"), (13, "down"), (14, "left"), (9, "options"), (16, "PS")] { assert!(b & 1 << bit != 0, "{name}") }
        assert_eq!(b & (1 << 12 | 1 << 15 | 1 << 1 | 1 << 17), 0);
        assert_eq!(i.axes(), [1.0, -1.0, -1.0, 1.0]);
        // the state the interface gets
        let s = PadState::of(true, 0x0CE6, true, &i);
        assert!(s.connected && s.bt && s.buttons == b);
    }

    #[test]
    fn reads_the_dualshock_4_reports() {
        let mut u = vec![0u8; 64];
        u[0] = 0x01;
        u[1] = 255; u[5] = 0x20 | 0x02; u[6] = 0x01 | 0x20; u[8] = 90; u[9] = 7;
        let i = parse(false, &u).unwrap();
        assert_eq!(i.standard_bits(), 1 | 1 << 15 | 1 << 4 | 1 << 9 | 1 << 6);
        assert_eq!((i.lt, i.rt), (90, 7));
        // the same values as the old reader gave
        assert_eq!(i.xstate(), crate::gyro::ds4_state(false, &u).unwrap());
        let mut b = vec![0u8; 78];
        b[0] = 0x11; b[7] = 0x48; b[9] = 0x02;
        let i = parse(false, &b).unwrap();
        assert_eq!(i.standard_bits(), 1 << 1 | 1 << 17);
        assert_eq!(i.xstate(), crate::gyro::ds4_state(true, &b).unwrap());
        // a DualSense report is not a DualShock one and the other way round
        assert!(parse(false, &ds5_bt()).is_none());
        assert!(parse(true, &b).is_none());
        assert!(parse(true, &[]).is_none());
    }

    #[test]
    fn the_dualsense_xstate_matches_the_remap_reader() {
        let mut r = ds5_bt();
        r[2] = 10; r[3] = 250; r[4] = 200; r[5] = 5; r[6] = 77; r[7] = 12; r[9] = 0x10 | 0x80 | 0x05; r[10] = 0x02 | 0x80;
        assert_eq!(parse(true, &r).unwrap().xstate(), crate::remap::ds5_state(true, &r).unwrap());
        let mut u = ds5_usb();
        u[1] = 3; u[2] = 99; u[5] = 17; u[8] = 0x40 | 0x03; u[9] = 0x20 | 0x01;
        assert_eq!(parse(true, &u).unwrap().xstate(), crate::remap::ds5_state(false, &u).unwrap());
    }

    fn st(buttons: u32, x: f32) -> PadState { PadState { kind: "ds5", name: "n", vendor: 0x054C, product: 0x0CE6, bt: true, connected: true, buttons, axes: [x, 0.0, 0.0, 0.0], lt: 0.0, rt: 0.0 } }

    #[test]
    fn publishes_changes_but_not_noise() {
        let t0 = Instant::now();
        let ms = |n: u64| t0 + Duration::from_millis(n);
        let mut p = Publisher::new(t0);
        assert!(p.report(ms(0), true, st(0, 0.0)).is_some(), "the first state");
        assert!(p.report(ms(4), true, st(0, 0.0)).is_none(), "nothing changed");
        assert!(p.report(ms(8), true, st(0, 0.01)).is_none(), "jitter");
        assert!(p.report(ms(9), true, st(1, 0.0)).is_some(), "a button at once");
        assert!(p.report(ms(10), true, st(0, 0.0)).is_some(), "and its release, even within 8 ms");
        assert!(p.report(ms(12), true, st(0, 0.5)).is_none(), "a stick is limited to 60 a second");
        assert!(p.report(ms(30), true, st(0, 0.6)).is_some());
        assert!(p.report(ms(50), true, st(0, 0.62)).is_none(), "a small move is noise");
        assert!(p.report(ms(1100), true, st(0, 0.6)).is_some(), "a heartbeat each second");
    }

    #[test]
    fn sends_nothing_behind_the_window_and_everything_when_it_comes_back() {
        let t0 = Instant::now();
        let ms = |n: u64| t0 + Duration::from_millis(n);
        let mut p = Publisher::new(t0);
        assert!(p.report(ms(0), true, st(0, 0.0)).is_some());
        assert!(p.report(ms(10), false, st(1, 0.0)).is_none(), "a game is in front");
        assert!(p.report(ms(20), false, st(1, 0.0)).is_none());
        let back = p.report(ms(30), true, st(1, 0.0)).unwrap();
        assert_eq!(back.buttons, 1, "the state is known again at once");
        assert!(p.report(ms(38), true, st(1, 0.0)).is_none());
    }

    #[test]
    fn says_so_when_the_pad_goes_away_and_when_it_comes_back() {
        let t0 = Instant::now();
        let mut p = Publisher::new(t0);
        assert!(p.quiet(t0 + Duration::from_secs(5), false, false).is_none(), "never seen: nothing to tell");
        p.report(t0, true, st(4, 0.5));
        assert!(p.quiet(t0 + Duration::from_millis(500), false, false).is_none());
        let g = p.quiet(t0 + Duration::from_secs(2), false, false).unwrap();
        assert!(!g.connected && g.buttons == 0 && g.axes == [0.0; 4]);
        assert!(p.quiet(t0 + Duration::from_secs(3), false, false).is_none(), "said once");
        assert!(p.lost().is_none());
        let back = p.report(t0 + Duration::from_secs(4), true, st(0, 0.0)).unwrap();
        assert!(back.connected, "the pad was plugged in again");
        assert!(p.lost().is_some());
    }

    #[test]
    fn a_stick_that_sprang_back_quickly_does_not_stay_pushed() {
        let t0 = Instant::now();
        let ms = |m| t0 + Duration::from_millis(m);
        let mut p = Publisher::new(t0);
        p.report(t0, true, st(0, 0.0));
        assert_eq!(p.report(ms(40), true, st(0, 1.0)).unwrap().axes[0], 1.0);
        assert!(p.report(ms(45), true, st(0, 0.0)).is_none(), "too soon");
        assert!(p.quiet(ms(50), true, true).is_none());
        assert_eq!(p.quiet(ms(60), true, true).unwrap().axes[0], 0.0, "told a moment later, although nothing more came");
        assert!(p.quiet(ms(80), true, true).is_none());
        // pushed and let go while a game was in front: the bar does not open with a pushed stick
        p.report(ms(100), true, st(0, 1.0));
        p.report(ms(200), false, st(0, 0.0));
        assert_eq!(p.quiet(ms(300), true, true).unwrap().axes[0], 0.0);
    }

    #[test]
    fn a_resting_short_report_pad_is_not_gone_just_quiet() {
        let t0 = Instant::now();
        let mut p = Publisher::new(t0);
        p.report(t0, true, st(0, 0.0));
        assert!(p.quiet(t0 + Duration::from_millis(500), true, false).is_none());
        let beat = p.quiet(t0 + Duration::from_millis(1100), true, false).unwrap();
        assert!(beat.connected, "repeated, not gone");
        assert!(p.quiet(t0 + Duration::from_secs(5), true, false).is_some_and(|s| s.connected));
        // behind another window nothing is repeated
        p.report(t0 + Duration::from_secs(6), false, st(0, 0.0));
        assert!(p.quiet(t0 + Duration::from_secs(9), true, false).is_none());
        // the bar opens over the game: the pad is known at once, with nothing pressed, and then repeated as usual
        let s = p.quiet(t0 + Duration::from_millis(9100), true, true).unwrap();
        assert!(s.connected && s.buttons == 0);
        assert!(p.quiet(t0 + Duration::from_millis(9200), true, true).is_none());
    }

    #[test]
    fn names_the_programs_that_may_hold_the_pad() {
        let n = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(blockers_from(&n(&["explorer.exe"]), false), Blockers::default());
        let b = blockers_from(&n(&["Steam.exe", "DS4Windows.exe", "reWASD.exe"]), true);
        assert!(b.steam && b.ds4windows && b.hidhide);
        assert_eq!(b.other, vec!["reWASD".to_string()]);
    }
}
