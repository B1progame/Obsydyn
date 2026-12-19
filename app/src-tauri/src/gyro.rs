//! Gyro aiming: a PlayStation controller's motion sensor as a mouse or as the right stick.
//!
//! The motion comes from the controller's input report (`pad.rs` reads it over HID, DualSense and
//! DualShock 4). As a mouse it moves the pointer with `cursor.rs`' operating system input, only where the
//! touchpad mouse is allowed too (see `cursor::pad_mouse_wanted`). As a stick it is added to the right
//! stick of the virtual controller that the remap feeder (`remap.rs`) makes, so it only works while that
//! runs (Windows with ViGEmBus). A button can be set that has to be held for the gyro to act.
//!
//! The axis signs are the same for every controller but have not been checked on real hardware: each
//! direction can be inverted in the settings. Switch Pro controllers are not read: they need a
//! handshake before they send motion and Windows games and Steam usually hold that connection.
use crate::pad::Motion;
use crate::remap::{pressed, XState, NAMES};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Mode { Off, Mouse, Stick }

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Cfg {
    pub mode: Mode,
    /// index into `remap::NAMES` of the button that has to be held; None: always on
    pub hold: Option<usize>,
    /// 0.25 to 4, 1 is the default
    pub sens: f32,
    pub inv_x: bool,
    pub inv_y: bool,
}

impl Cfg { const OFF: Cfg = Cfg { mode: Mode::Off, hold: None, sens: 1.0, inv_x: false, inv_y: false }; }

static CFG: Mutex<Cfg> = Mutex::new(Cfg::OFF);
static STICK_WANTED: AtomicBool = AtomicBool::new(false);
static STICK: Mutex<Option<(Instant, (i16, i16))>> = Mutex::new(None);

pub fn cfg() -> Cfg { CFG.lock().map(|c| *c).unwrap_or(Cfg::OFF) }

/// The settings: mode "off", "mouse" or "stick"; `hold` a button name from the remap list ("" for none).
pub fn set_cfg(mode: &str, hold: &str, sens: f32, inv_x: bool, inv_y: bool) {
    let mode = match mode { "mouse" => Mode::Mouse, "stick" => Mode::Stick, _ => Mode::Off };
    let c = Cfg { mode, hold: NAMES.iter().position(|n| *n == hold), sens: if sens.is_finite() { sens.clamp(0.25, 4.0) } else { 1.0 }, inv_x, inv_y };
    if let Ok(mut g) = CFG.lock() { *g = c }
    STICK_WANTED.store(mode == Mode::Stick, Ordering::Relaxed);
    if mode != Mode::Stick { set_stick((0, 0)) }
}

#[tauri::command(async)]
pub fn pad_gyro(mode: String, hold: String, sens: f32, invert_x: bool, invert_y: bool) { set_cfg(&mode, &hold, sens, invert_x, invert_y) }

/// The gyro is meant to steer the virtual controller: the remap feeder starts even without a layout.
pub fn stick_wanted() -> bool { STICK_WANTED.load(Ordering::Relaxed) }

fn set_stick(v: (i16, i16)) { if let Ok(mut g) = STICK.lock() { *g = Some((Instant::now(), v)) } }

/// The gyro's stick push, zero when the controller has not reported for a moment.
fn stick() -> (i16, i16) {
    STICK.lock().ok().and_then(|g| g.filter(|(at, _)| at.elapsed() < Duration::from_millis(120)).map(|(_, v)| v)).unwrap_or((0, 0))
}

/// Adds the gyro to the right stick of a state on its way to the virtual controller.
pub fn add_to(s: &mut XState) {
    if !stick_wanted() { return }
    let (x, y) = stick();
    s.rx = (s.rx as i32 + x as i32).clamp(-32767, 32767) as i16;
    s.ry = (s.ry as i32 + y as i32).clamp(-32767, 32767) as i16;
}

/// Degrees per second that are noise (a controller lying still reads a little).
const NOISE: f32 = 1.2;
/// Mouse pixels per degree of turn at sensitivity 1.
const PX_PER_DEG: f32 = 9.0;
/// Degrees per second that push the stick all the way at sensitivity 1.
const STICK_FULL: f32 = 80.0;

#[derive(Default)]
pub struct Aim { cx: f32, cy: f32 }

#[derive(Default, PartialEq, Debug)]
pub struct Step { pub mouse: (i32, i32), pub stick: (i16, i16) }

fn quiet(v: f32) -> f32 { if v.abs() < NOISE { 0.0 } else { v - v.signum() * NOISE } }

impl Aim {
    /// What the motion over `dt` seconds does. Yaw (turning left and right) is the horizontal axis, pitch
    /// (tilting up and down) the vertical one.
    pub fn step(&mut self, cfg: &Cfg, m: &Motion, held: &XState, dt: f32) -> Step {
        let on = cfg.mode != Mode::Off && cfg.hold.is_none_or(|i| pressed(held, i));
        if !on { *self = Aim::default(); return Step::default() }
        let dt = dt.clamp(0.0, 0.05);
        let x = quiet(-m.gyro[1]) * if cfg.inv_x { -1.0 } else { 1.0 };
        let y = quiet(-m.gyro[0]) * if cfg.inv_y { -1.0 } else { 1.0 };
        match cfg.mode {
            Mode::Mouse => {
                self.cx += x * dt * PX_PER_DEG * cfg.sens;
                self.cy += y * dt * PX_PER_DEG * cfg.sens;
                let (ix, iy) = (self.cx.trunc(), self.cy.trunc());
                self.cx -= ix;
                self.cy -= iy;
                Step { mouse: (ix as i32, iy as i32), ..Step::default() }
            }
            _ => {
                let full = STICK_FULL / cfg.sens;
                let ax = |v: f32| ((v / full).clamp(-1.0, 1.0) * 32767.0) as i16;
                // XInput's up is plus, the mouse's is minus
                Step { stick: (ax(x), ax(-y)), ..Step::default() }
            }
        }
    }
}

/// Publishes a stick step for the feeder (zero when the gyro is off or its button is not held).
pub fn publish(s: &Step) { if stick_wanted() { set_stick(s.stick) } }

/// A DualShock 4 input report as an XInput state: sticks, face buttons, shoulders and triggers.
/// USB reports start with 0x01, Bluetooth ones with 0x11 and carry two more bytes before the data.
#[cfg_attr(not(test), allow(dead_code))]
pub fn ds4_state(bt: bool, r: &[u8]) -> Option<XState> {
    let (id, base) = if bt { (0x11, 3) } else { (0x01, 1) };
    if r.len() < base + 9 || r[0] != id { return None }
    let axis = |v: u8| ((v as i32 - 128) * 257).clamp(-32767, 32767) as i16;
    let (b0, b1) = (r[base + 4], r[base + 5]);
    let mut b = 0u16;
    let mut set = |on: bool, bit: u16| if on { b |= bit };
    set(b0 & 0x20 != 0, 0x1000);
    set(b0 & 0x40 != 0, 0x2000);
    set(b0 & 0x10 != 0, 0x4000);
    set(b0 & 0x80 != 0, 0x8000);
    set(b1 & 0x01 != 0, 0x0100);
    set(b1 & 0x02 != 0, 0x0200);
    set(b1 & 0x10 != 0, 0x0020);
    set(b1 & 0x20 != 0, 0x0010);
    set(b1 & 0x40 != 0, 0x0040);
    set(b1 & 0x80 != 0, 0x0080);
    let hat = b0 & 0x0F;
    set(matches!(hat, 7 | 0 | 1), 0x0001);
    set(matches!(hat, 3 | 4 | 5), 0x0002);
    set(matches!(hat, 5 | 6 | 7), 0x0004);
    set(matches!(hat, 1 | 2 | 3), 0x0008);
    Some(XState { buttons: b, lx: axis(r[base]), ly: axis(r[base + 1]).saturating_neg(), rx: axis(r[base + 2]), ry: axis(r[base + 3]).saturating_neg(), lt: r[base + 7], rt: r[base + 8] })
}

#[cfg(test)]
mod tests {
    use super::*;
    static LOCK: Mutex<()> = Mutex::new(());

    fn turn(yaw: f32, pitch: f32) -> Motion { Motion { accel: [0.0; 3], gyro: [pitch, yaw, 0.0] } }
    fn cfg(mode: Mode) -> Cfg { Cfg { mode, ..Cfg::OFF } }

    #[test]
    fn a_still_controller_does_nothing() {
        let mut a = Aim::default();
        for _ in 0..100 { assert_eq!(a.step(&cfg(Mode::Mouse), &turn(0.8, -0.5), &XState::default(), 0.008), Step::default()) }
    }

    #[test]
    fn turning_moves_the_mouse_and_carries_the_remainder() {
        let mut a = Aim::default();
        let mut x = 0;
        // 50 degrees per second for one second in 8 ms steps: about 48.8 * 9 pixels
        for _ in 0..125 { x += a.step(&cfg(Mode::Mouse), &turn(-50.0, 0.0), &XState::default(), 0.008).mouse.0 }
        assert!((420..=445).contains(&x), "{x}");
        let mut b = Aim::default();
        let t: i32 = (0..125).map(|_| b.step(&Cfg { sens: 2.0, ..cfg(Mode::Mouse) }, &turn(-50.0, 0.0), &XState::default(), 0.008).mouse.0).sum();
        assert!(t > x * 19 / 10, "double the sensitivity, about double the movement: {t} {x}");
        // inverted
        let mut c = Aim::default();
        assert!((0..125).map(|_| c.step(&Cfg { inv_x: true, ..cfg(Mode::Mouse) }, &turn(-50.0, 0.0), &XState::default(), 0.008).mouse.0).sum::<i32>() < -400);
    }

    #[test]
    fn the_hold_button_gates_it() {
        let hold = NAMES.iter().position(|n| *n == "lb");
        let c = Cfg { hold, ..cfg(Mode::Mouse) };
        let mut a = Aim::default();
        assert_eq!(a.step(&c, &turn(-80.0, 0.0), &XState::default(), 0.008), Step::default());
        let held = XState { buttons: 0x0100, ..XState::default() };
        assert_ne!(a.step(&c, &turn(-80.0, 0.0), &held, 0.008).mouse, (0, 0));
        // a trigger can be the button too
        let c = Cfg { hold: NAMES.iter().position(|n| *n == "lt"), ..cfg(Mode::Mouse) };
        assert_eq!(a.step(&c, &turn(-80.0, 0.0), &XState { lt: 10, ..XState::default() }, 0.008), Step::default());
        assert_ne!(a.step(&c, &turn(-80.0, 0.0), &XState { lt: 200, ..XState::default() }, 0.008).mouse, (0, 0));
    }

    #[test]
    fn the_stick_is_proportional_and_limited() {
        let mut a = Aim::default();
        let s = a.step(&cfg(Mode::Stick), &turn(-40.0, 0.0), &XState::default(), 0.008).stick;
        assert!((14000..18000).contains(&(s.0 as i32)) && s.1 == 0, "{s:?}");
        assert_eq!(a.step(&cfg(Mode::Stick), &turn(-900.0, 900.0), &XState::default(), 0.008).stick, (32767, 32767));
        assert_eq!(a.step(&cfg(Mode::Off), &turn(-900.0, 0.0), &XState::default(), 0.008), Step::default());
    }

    #[test]
    fn the_stick_is_added_to_the_right_stick_and_clamped() {
        let _l = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_cfg("stick", "", 1.0, false, false);
        set_stick((30000, -30000));
        let mut s = XState { rx: 10000, ry: -10000, ..XState::default() };
        add_to(&mut s);
        assert_eq!((s.rx, s.ry), (32767, -32767));
        set_cfg("off", "", 1.0, false, false);
        let mut s = XState { rx: 5, ..XState::default() };
        add_to(&mut s);
        assert_eq!(s.rx, 5);
    }

    #[test]
    fn settings_are_checked() {
        let _l = LOCK.lock().unwrap_or_else(|e| e.into_inner());
        set_cfg("mouse", "zz", f32::NAN, true, false);
        let c = super::cfg();
        assert_eq!((c.mode, c.hold, c.sens, c.inv_x), (Mode::Mouse, None, 1.0, true));
        set_cfg("mouse", "rb", 99.0, false, false);
        assert_eq!((super::cfg().hold, super::cfg().sens), (Some(5), 4.0));
        set_cfg("off", "", 1.0, false, false);
    }

    #[test]
    fn reads_a_dualshock_4_report() {
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        r[1] = 255; r[5] = 0x20 | 0x02; r[6] = 0x01 | 0x20; r[8] = 90; r[9] = 7;
        let s = ds4_state(false, &r).unwrap();
        assert_eq!(s.buttons, 0x1000 | 0x0008 | 0x0100 | 0x0010);
        assert_eq!((s.lx, s.lt, s.rt), (32639, 90, 7));
        let mut b = vec![0u8; 78];
        b[0] = 0x11;
        b[7] = 0x48;
        assert_eq!(ds4_state(true, &b).unwrap().buttons, 0x2000);
        assert!(ds4_state(true, &r).is_none());
    }
}
