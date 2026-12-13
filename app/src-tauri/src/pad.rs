//! What the app's web view can't do with a controller: the PlayStation touchpad (where the fingers
//! are) and rumble that really arrives. PlayStation controllers (DualSense, DualSense Edge,
//! DualShock 4) are read and written directly over USB or Bluetooth; Xbox controllers rumble through
//! Windows' XInput. Reading is shared, so Steam and games keep working with the controller.
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const SONY: u16 = 0x054C;
const DS5: [u16; 2] = [0x0CE6, 0x0DF2];
const DS4: [u16; 2] = [0x05C4, 0x09CC];

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { Ds5, Ds4 }

/// One finger on the touchpad, from 0 to 1 across and down.
pub type Point = Option<(f32, f32)>;

#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct Touch { pub kind: &'static str, pub points: [Point; 2] }

/// The fingers in an input report, or None when the report holds no touch data. Over Bluetooth
/// report 1 is the short one without the touchpad (Windows pads it to full length).
fn touch_of(kind: Kind, bt: bool, r: &[u8]) -> Option<[Point; 2]> {
    let at = match (kind, r.first()?) {
        (Kind::Ds5, 0x01) if !bt && r.len() >= 64 => 33,
        (Kind::Ds5, 0x31) if r.len() >= 64 => 34,
        (Kind::Ds4, 0x01) if !bt && r.len() >= 43 => 35,
        (Kind::Ds4, 0x11) if r.len() >= 45 => 37,
        _ => return None,
    };
    let (w, h) = if kind == Kind::Ds5 { (1920.0, 1080.0) } else { (1920.0, 943.0) };
    let one = |b: &[u8]| -> Point {
        if b[0] & 0x80 != 0 { return None }
        let x = b[1] as u16 | ((b[2] & 0x0F) as u16) << 8;
        let y = (b[2] >> 4) as u16 | (b[3] as u16) << 4;
        Some(((x as f32 / w).clamp(0.0, 1.0), (y as f32 / h).clamp(0.0, 1.0)))
    };
    Some([one(&r[at..at + 4]), one(&r[at + 4..at + 8])])
}

/// How the controller is held and turned: gravity in g along its three axes (tilt) and the turn
/// speed in degrees per second. The six values sit just before the touchpad in the same report.
#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
pub struct Motion { pub accel: [f32; 3], pub gyro: [f32; 3] }

fn motion_of(kind: Kind, bt: bool, r: &[u8]) -> Option<Motion> {
    let at = match (kind, r.first()?) {
        (Kind::Ds5, 0x01) if !bt && r.len() >= 64 => 16,
        (Kind::Ds5, 0x31) if r.len() >= 64 => 17,
        (Kind::Ds4, 0x01) if !bt && r.len() >= 43 => 13,
        (Kind::Ds4, 0x11) if r.len() >= 45 => 15,
        _ => return None,
    };
    let v = |i: usize| i16::from_le_bytes([r[at + i * 2], r[at + i * 2 + 1]]) as f32;
    // 8192 steps per g; the gyro's 2000 degrees per second span the 16 bits
    Some(Motion { gyro: [v(0) / 16.4, v(1) / 16.4, v(2) / 16.4], accel: [v(3) / 8192.0, v(4) / 8192.0, v(5) / 8192.0] })
}

/// The CRC32 a Bluetooth output report ends with, over 0xA2 and the report.
fn crc32(data: &[u8]) -> u32 {
    let mut c = !0u32;
    for &b in std::iter::once(&0xA2u8).chain(data) {
        c ^= b as u32;
        for _ in 0..8 { c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 } }
    }
    !c
}

/// What one output report changes. Only the parts that are set are touched (each has its own "valid"
/// flag in the report), so a rumble pulse never resets the light bar.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Out {
    /// strong (left) and weak (right) motor, 0 to 255
    pub rumble: Option<(u8, u8)>,
    pub light: Option<[u8; 3]>,
    /// the five player lights as bits
    pub leds: Option<u8>,
    pub mute_led: Option<bool>,
    /// the adaptive triggers: a soft click (true) or no effect (false)
    pub trig: Option<bool>,
    /// give the lights back to the controller
    pub release: bool,
}

/// The five player lights for player 1 to 5, as the Linux driver and dualsensectl set them.
pub fn player_leds(n: u8) -> u8 { [0, 0x04, 0x0A, 0x15, 0x1B, 0x1F][(n as usize).min(5)] }

/// An adaptive trigger effect is 11 bytes: the mode, then its settings. "Weapon" (0x25) puts a thin
/// wall in the travel: a start zone and an end zone as bits of a 16 bit number, and a strength.
/// Mode 0x05 is off.
const TRIG_OFF: [u8; 11] = [0x05, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
fn trig_click() -> [u8; 11] { let zones: u16 = (1 << 4) | (1 << 5); [0x25, (zones & 0xFF) as u8, (zones >> 8) as u8, 1, 0, 0, 0, 0, 0, 0, 0] }

/// The output report for a controller. DualSense: USB report 0x02 (48 bytes), Bluetooth 0x31 (78 bytes
/// with a CRC32 at the end) with the same fields three bytes further in. DualShock 4: USB 0x05, Bluetooth
/// 0x11 with a CRC32.
fn output_report(kind: Kind, bt: bool, seq: u8, o: &Out) -> Vec<u8> {
    let mut b;
    match (kind, bt) {
        (Kind::Ds5, _) => {
            // `c` is where the common part starts: after the report id (USB) or after id, counter and tag (Bluetooth)
            let c = if bt { 3 } else { 1 };
            if bt { b = vec![0u8; 78]; b[0] = 0x31; b[1] = (seq & 0x0F) << 4; b[2] = 0x10 } else { b = vec![0u8; 48]; b[0] = 0x02 }
            if let Some((strong, weak)) = o.rumble { b[c] |= 0x03; b[c + 2] = weak; b[c + 3] = strong; b[c + 38] |= 0x04 }
            if let Some(on) = o.trig {
                b[c] |= 0x0C;
                let e = if on { trig_click() } else { TRIG_OFF };
                b[c + 10..c + 21].copy_from_slice(&e);
                b[c + 21..c + 32].copy_from_slice(&e);
            }
            if let Some(m) = o.mute_led { b[c + 1] |= 0x01; b[c + 8] = m as u8 }
            if let Some(rgb) = o.light { b[c + 1] |= 0x04; b[c + 38] |= 0x02; b[c + 41] = 0x02; b[c + 44..c + 47].copy_from_slice(&rgb) }
            if let Some(l) = o.leds { b[c + 1] |= 0x10; b[c + 43] = l }
            if o.release { b[c + 1] |= 0x08 }
        }
        (Kind::Ds4, false) => {
            b = vec![0u8; 32]; b[0] = 0x05;
            if let Some((strong, weak)) = o.rumble { b[1] |= 0x01; b[4] = weak; b[5] = strong }
            if let Some(rgb) = o.light { b[1] |= 0x02; b[6..9].copy_from_slice(&rgb) }
        }
        (Kind::Ds4, true) => {
            b = vec![0u8; 78]; b[0] = 0x11; b[1] = 0xC0;
            if let Some((strong, weak)) = o.rumble { b[3] |= 0x01; b[6] = weak; b[7] = strong }
            if let Some(rgb) = o.light { b[3] |= 0x02; b[8..11].copy_from_slice(&rgb) }
        }
    }
    if bt { let c = crc32(&b[..74]); b[74..78].copy_from_slice(&c.to_le_bytes()); }
    b
}

/// The output report that sets the motors (0 to 255): the strong one is on the left.
fn rumble_report(kind: Kind, bt: bool, seq: u8, strong: u8, weak: u8) -> Vec<u8> {
    output_report(kind, bt, seq, &Out { rumble: Some((strong, weak)), ..Out::default() })
}

/// What Obsydyn wants from the controller besides rumble: the settings of the person playing.
#[derive(Clone, Copy, Default, Debug, PartialEq, Deserialize)]
pub struct Look {
    /// light bar colour (the profile's colour), or none to leave it to the controller
    pub light: Option<[u8; 3]>,
    /// which player this controller is (1 to 5) for the player lights; 0 leaves them alone
    pub leds: u8,
    /// the mute button toggles the microphone and its light shows it
    pub mute: bool,
    /// a soft click in the triggers
    pub click: bool,
    /// the touchpad moves the mouse pointer
    pub mouse: bool,
}

/// The reports that take a controller from `prev` to `now`. Lights that are turned off are released
/// first (a report of their own), then everything that is on is set.
fn reports_for(prev: &Look, now: &Look, muted: bool) -> Vec<Out> {
    let mut v = vec![];
    let released = (prev.light.is_some() && now.light.is_none()) || (prev.leds > 0 && now.leds == 0) || (prev.mute && !now.mute);
    if released { v.push(Out { release: true, mute_led: (prev.mute && !now.mute).then_some(false), ..Out::default() }) }
    let o = Out {
        light: now.light.filter(|l| released || prev.light != Some(*l)),
        leds: (now.leds > 0 && (released || prev.leds != now.leds)).then(|| player_leds(now.leds)),
        mute_led: (now.mute && (released || !prev.mute)).then_some(muted),
        trig: (prev.click != now.click).then_some(now.click),
        ..Out::default()
    };
    // after a release everything still on is set again
    let o = if released { Out { light: now.light, leds: (now.leds > 0).then(|| player_leds(now.leds)), mute_led: now.mute.then_some(muted), ..o } } else { o };
    if o != Out::default() { v.push(o) }
    v
}

// ------------------------------------------------------------------ the connection

#[cfg(windows)]
type Dev = hidapi::HidDevice;
#[cfg(not(windows))]
type Dev = std::fs::File;

struct Conn { dev: Dev, kind: Kind, bt: bool, seq: u8, look: Look }
static PAD: Mutex<Option<Conn>> = Mutex::new(None);

#[cfg(windows)]
fn open() -> Option<Conn> {
    let api = hidapi::HidApi::new().ok()?;
    let d = api.device_list().find(|d| d.vendor_id() == SONY && (DS5.contains(&d.product_id()) || DS4.contains(&d.product_id())) && d.usage_page() == 1 && d.usage() == 5)?;
    let kind = if DS5.contains(&d.product_id()) { Kind::Ds5 } else { Kind::Ds4 };
    let bt = matches!(d.bus_type(), hidapi::BusType::Bluetooth);
    let dev = d.open_device(&api).ok()?;
    // over Bluetooth the controller sends short reports until this is read once; then full ones with the touchpad
    if bt { let mut f = [0u8; 64]; f[0] = if kind == Kind::Ds5 { 0x05 } else { 0x02 }; let _ = dev.get_feature_report(&mut f); }
    Some(Conn { dev, kind, bt, seq: 0, look: Look::default() })
}

#[cfg(not(windows))]
fn open() -> Option<Conn> {
    use std::os::unix::fs::OpenOptionsExt;
    for e in std::fs::read_dir("/sys/class/hidraw").ok()?.flatten() {
        let Ok(ev) = std::fs::read_to_string(e.path().join("device/uevent")) else { continue };
        // HID_ID=0005:0000054C:00000CE6 : bus (3 USB, 5 Bluetooth), vendor, product
        let Some(id) = ev.lines().find_map(|l| l.strip_prefix("HID_ID=")) else { continue };
        let p: Vec<u32> = id.split(':').filter_map(|x| u32::from_str_radix(x, 16).ok()).collect();
        if p.len() != 3 || p[1] != SONY as u32 { continue }
        let kind = if DS5.contains(&(p[2] as u16)) { Kind::Ds5 } else if DS4.contains(&(p[2] as u16)) { Kind::Ds4 } else { continue };
        let path = std::path::Path::new("/dev").join(e.file_name());
        // not waiting on reads: the loop checks again a few milliseconds later
        if let Ok(dev) = std::fs::OpenOptions::new().read(true).write(true).custom_flags(0o4000).open(&path) { return Some(Conn { dev, kind, bt: p[0] == 5, seq: 0, look: Look::default() }) }
    }
    None
}

fn read(c: &mut Conn, buf: &mut [u8]) -> Result<usize, ()> {
    #[cfg(windows)]
    { c.dev.read_timeout(buf, 8).map_err(|_| ()) }
    #[cfg(not(windows))]
    {
        use std::io::Read;
        match c.dev.read(buf) { Ok(n) => Ok(n), Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => Ok(0), Err(_) => Err(()) }
    }
}

fn write(c: &mut Conn, report: &[u8]) -> bool {
    #[cfg(windows)]
    { c.dev.write(report).is_ok() }
    #[cfg(not(windows))]
    { use std::io::Write; c.dev.write_all(report).is_ok() }
}

/// The buttons the app reads besides the touchpad's fingers.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
struct Btns { touch: bool, mute: bool }

/// The touchpad press and the mute button (DualSense, a bit in the third button byte).
fn buttons_of(kind: Kind, bt: bool, r: &[u8]) -> Option<Btns> {
    let (id, at) = match (kind, bt) { (Kind::Ds5, false) => (0x01, 10), (Kind::Ds5, true) => (0x31, 11), (Kind::Ds4, false) => (0x01, 7), (Kind::Ds4, true) => (0x11, 9) };
    if r.first() != Some(&id) || r.len() <= at { return None }
    Some(Btns { touch: r[at] & 0x02 != 0, mute: kind == Kind::Ds5 && r[at] & 0x04 != 0 })
}

fn level_of(kind: Kind, bt: bool, r: &[u8]) -> Option<crate::battery::Level> {
    if kind == Kind::Ds5 { crate::battery::ds5_level(bt, r) } else { crate::battery::ds4_level(bt, r) }
}

// ------------------------------------------------------------------ what the settings ask for

static RUMBLE_OK: AtomicBool = AtomicBool::new(true);
static MOUSE_ON: AtomicBool = AtomicBool::new(false);
static MUTE_ON: AtomicBool = AtomicBool::new(false);
static LOOK: Mutex<Look> = Mutex::new(Look { light: None, leds: 0, mute: false, click: false, mouse: false });

/// Whether Obsydyn may rumble the controller (the Vibration setting).
pub fn rumble_allowed() -> bool { RUMBLE_OK.load(Ordering::Relaxed) }

/// Brings the controller to what `LOOK` says, sending only what changed.
fn sync_look(c: &mut Conn) {
    let now = LOOK.lock().map(|l| *l).unwrap_or_default();
    let muted = crate::mic::muted().unwrap_or(false);
    for o in reports_for(&c.look, &now, muted) {
        c.seq = c.seq.wrapping_add(1);
        let r = output_report(c.kind, c.bt, c.seq, &o);
        write(c, &r);
    }
    c.look = now;
}

/// The person's settings for the controller: vibration, light bar colour, player lights, the mute
/// button, the trigger click and the touchpad as a mouse.
#[tauri::command]
pub fn pad_config(rumble: bool, light: Option<[u8; 3]>, leds: u8, mute: bool, click: bool, mouse: bool) {
    RUMBLE_OK.store(rumble, Ordering::Relaxed);
    MOUSE_ON.store(mouse, Ordering::Relaxed);
    MUTE_ON.store(mute, Ordering::Relaxed);
    if let Ok(mut l) = LOOK.lock() { *l = Look { light, leds: leds.min(5), mute, click, mouse } }
    if let Ok(mut g) = PAD.lock() { if let Some(c) = g.as_mut() { sync_look(c) } }
}

/// Watches for a PlayStation controller and tells the app where the fingers are on its touchpad
/// (`pad-touch`), at most 60 times a second and only when that changes. Also reads its battery, runs
/// the mute button and the touchpad mouse when the settings ask for them.
pub fn start(app: AppHandle) {
    crate::remap::recover();
    crate::battery::start(app.clone());
    std::thread::spawn(move || {
        let mut buf = [0u8; 128];
        let mut last: Option<Touch> = None;
        let mut sent = Instant::now();
        let mut moved = Instant::now();
        let mut batt = Instant::now() - Duration::from_secs(10);
        let t0 = Instant::now();
        let mut prev_btns = Btns::default();
        let mut mouse = crate::cursor::PadMouse::default();
        let mut session = crate::cursor::Session::default();
        loop {
            if PAD.lock().map(|p| p.is_none()).unwrap_or(true) {
                match open() {
                    Some(mut c) => { sync_look(&mut c); *PAD.lock().unwrap() = Some(c) }
                    None => { crate::battery::set_hid("", None); std::thread::sleep(Duration::from_secs(3)); continue }
                }
            }
            let got = {
                let mut g = PAD.lock().unwrap();
                let Some(c) = g.as_mut() else { continue };
                match read(c, &mut buf) {
                    Ok(0) => None,
                    Ok(n) => {
                        let r = &buf[..n];
                        // the motion only 30 times a second: enough to draw, and no flood of events
                        if moved.elapsed() >= Duration::from_millis(33) {
                            if let Some(m) = motion_of(c.kind, c.bt, r) { let _ = app.emit("pad-motion", m); moved = Instant::now(); }
                        }
                        if batt.elapsed() >= Duration::from_secs(2) {
                            if let Some(l) = level_of(c.kind, c.bt, r) { crate::battery::set_hid(if c.kind == Kind::Ds5 { "DualSense" } else { "DualShock 4" }, Some(l)); batt = Instant::now(); }
                        }
                        if c.kind == Kind::Ds5 { if let Some(s) = crate::remap::ds5_state(c.bt, r) { crate::remap::set_hid(s) } }
                        let (w, h) = if c.kind == Kind::Ds5 { (1920.0, 1080.0) } else { (1920.0, 943.0) };
                        Some((touch_of(c.kind, c.bt, r).map(|p| Touch { kind: if c.kind == Kind::Ds5 { "ds5" } else { "ds4" }, points: p }), buttons_of(c.kind, c.bt, r), h / w))
                    }
                    Err(_) => { *g = None; None }
                }
            };
            match got {
                Some((touch, btns, aspect)) => {
                    // the mute button: the microphone of this PC, and the light on the button shows it
                    if let Some(b) = btns {
                        if b.mute && !prev_btns.mute && MUTE_ON.load(Ordering::Relaxed) {
                            if let Some(m) = crate::mic::toggle() {
                                let _ = app.emit("pad-mute", m);
                                if let Ok(mut g) = PAD.lock() { if let Some(c) = g.as_mut() { c.seq = c.seq.wrapping_add(1); let r = output_report(c.kind, c.bt, c.seq, &Out { mute_led: Some(m), ..Out::default() }); write(c, &r); } }
                            }
                        }
                        prev_btns = b;
                    }
                    // the touchpad as a mouse (when Obsydyn's own screens are not the ones in front)
                    if let Some(t) = &touch {
                        if MOUSE_ON.load(Ordering::Relaxed) && crate::cursor::pad_mouse_wanted(&app) {
                            for m in mouse.step(&t.points, btns.is_some_and(|b| b.touch), aspect, t0.elapsed().as_millis() as u64) { session.handle(&app, m); }
                        } else { mouse.reset(); session.release(); }
                    }
                    let Some(t) = touch else { continue };
                    let lifted = t.points.iter().all(|p| p.is_none());
                    if last.as_ref() != Some(&t) && (lifted || sent.elapsed() >= Duration::from_millis(16)) {
                        let _ = app.emit("pad-touch", &t);
                        sent = Instant::now();
                        last = Some(t);
                    }
                }
                None => std::thread::sleep(Duration::from_millis(4)),
            }
        }
    });
}

// ------------------------------------------------------------------ rumble

#[cfg(windows)]
fn xinput(strong: u16, weak: u16) -> bool {
    use windows_sys::Win32::UI::Input::XboxController::{XInputGetState, XInputSetState, XINPUT_STATE, XINPUT_VIBRATION};
    let mut any = false;
    for i in 0..4 {
        let mut s: XINPUT_STATE = unsafe { std::mem::zeroed() };
        if unsafe { XInputGetState(i, &mut s) } != 0 { continue }
        let mut v = XINPUT_VIBRATION { wLeftMotorSpeed: strong, wRightMotorSpeed: weak };
        any |= unsafe { XInputSetState(i, &mut v) } == 0;
    }
    any
}

/// Sets the motors directly (0 to 1), for the remapper to pass a game's rumble on.
pub fn set_motors(strong: f32, weak: f32) -> bool { motors(strong, weak) }

fn motors(strong: f32, weak: f32) -> bool {
    let (s, w) = ((strong.clamp(0.0, 1.0) * 255.0) as u8, (weak.clamp(0.0, 1.0) * 255.0) as u8);
    if let Ok(mut g) = PAD.lock() {
        if let Some(c) = g.as_mut() {
            c.seq = c.seq.wrapping_add(1);
            let r = rumble_report(c.kind, c.bt, c.seq, s, w);
            if write(c, &r) { return true }
        }
    }
    #[cfg(windows)]
    { xinput((strong.clamp(0.0, 1.0) * 65535.0) as u16, (weak.clamp(0.0, 1.0) * 65535.0) as u16) }
    #[cfg(not(windows))]
    { false }
}

/// Rumbles the controller for a moment. Returns false when no controller could be reached this way.
pub fn rumble(strong: f32, weak: f32, ms: u64) -> bool {
    if !rumble_allowed() { return false }
    if PAD.lock().map(|p| p.is_none()).unwrap_or(false) { if let Some(c) = open() { if let Ok(mut g) = PAD.lock() { *g = Some(c) } } }
    let ok = motors(strong, weak);
    if ok { std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(ms.min(3000))); motors(0.0, 0.0); }); }
    ok
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_touchpad() {
        // DualSense over USB: one finger at the middle, the second lifted
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        let (x, y) = (960u16, 540u16);
        r[33] = 0x05; r[34] = (x & 0xFF) as u8; r[35] = ((x >> 8) as u8 & 0x0F) | (((y & 0x0F) as u8) << 4); r[36] = (y >> 4) as u8;
        r[37] = 0x86;
        let t = touch_of(Kind::Ds5, false, &r).unwrap();
        assert_eq!(t[0], Some((0.5, 0.5)));
        assert_eq!(t[1], None);
        // the short Bluetooth report has no touchpad
        assert!(touch_of(Kind::Ds5, true, &[0u8; 78].map(|_| 1)).is_none());
    }

    #[test]
    #[ignore = "needs a PlayStation controller"]
    fn prints_live_motion_and_touch() {
        let Some(mut c) = super::open() else { println!("no controller"); return };
        let mut buf = [0u8; 128];
        let t = Instant::now();
        let mut n = 0;
        while t.elapsed() < Duration::from_secs(2) {
            if let Ok(k) = super::read(&mut c, &mut buf) {
                if k == 0 { continue }
                n += 1;
                if n % 100 == 1 { println!("bt {} id {:02x} len {k} motion {:?} touch {:?}", c.bt, buf[0], super::motion_of(c.kind, c.bt, &buf[..k]), super::touch_of(c.kind, c.bt, &buf[..k])) }
            }
        }
    }

    #[test]
    fn builds_rumble_reports() {
        let u = rumble_report(Kind::Ds5, false, 0, 200, 100);
        assert_eq!((u.len(), u[0], u[3], u[4]), (48, 0x02, 100, 200));
        let b = rumble_report(Kind::Ds5, true, 3, 200, 100);
        assert_eq!((b.len(), b[0], b[1], b[5], b[6]), (78, 0x31, 0x30, 100, 200));
        assert_eq!(u32::from_le_bytes(b[74..78].try_into().unwrap()), crc32(&b[..74]));
        assert_eq!(rumble_report(Kind::Ds4, false, 0, 9, 1)[..6], [0x05, 0x01, 0, 0, 1, 9]);
        // the standard CRC32 (zlib's), over 0xA2 and the data
        assert_eq!(crc32(b"123456789"), 0x63da9f12);
    }

    fn crc_ok(b: &[u8]) -> bool { u32::from_le_bytes(b[74..78].try_into().unwrap()) == crc32(&b[..74]) }

    #[test]
    fn builds_light_bar_and_player_lights() {
        let o = Out { light: Some([10, 20, 30]), leds: Some(player_leds(2)), ..Out::default() };
        let u = output_report(Kind::Ds5, false, 0, &o);
        assert_eq!(u.len(), 48);
        // common part starts at byte 1: flag1 at 2 (light bar 0x04, player lights 0x10), rumble flag untouched
        assert_eq!((u[0], u[1], u[2]), (0x02, 0x00, 0x04 | 0x10));
        assert_eq!(u[1 + 38] & 0x02, 0x02, "light bar setup flag");
        assert_eq!(u[1 + 41], 0x02);
        assert_eq!(u[1 + 43], 0x0A);
        assert_eq!(&u[1 + 44..1 + 47], &[10, 20, 30]);
        // Bluetooth: the same fields three bytes in, a counter in the second byte and a CRC at the end
        let b = output_report(Kind::Ds5, true, 5, &o);
        assert_eq!((b.len(), b[0], b[1], b[2]), (78, 0x31, 0x50, 0x10));
        assert_eq!(b[3 + 1], 0x04 | 0x10);
        assert_eq!(&b[3 + 44..3 + 47], &[10, 20, 30]);
        assert_eq!(b[3 + 43], 0x0A);
        assert!(crc_ok(&b));
        // DualShock 4: USB 0x05 with the colour at 6, Bluetooth 0x11 with it at 8 and a CRC
        let d = output_report(Kind::Ds4, false, 0, &o);
        assert_eq!((d[0], d[1], &d[6..9]), (0x05, 0x02, &[10u8, 20, 30][..]));
        let d = output_report(Kind::Ds4, true, 0, &o);
        assert_eq!((d[0], d[3], &d[8..11]), (0x11, 0x02, &[10u8, 20, 30][..]));
        assert!(crc_ok(&d));
    }

    #[test]
    fn builds_mute_light_triggers_and_release() {
        let o = Out { mute_led: Some(true), trig: Some(true), ..Out::default() };
        let u = output_report(Kind::Ds5, false, 0, &o);
        assert_eq!(u[2], 0x01);
        assert_eq!(u[1 + 8], 1);
        assert_eq!(u[1] & 0x0C, 0x0C, "both trigger motors are written");
        assert_eq!(u[1 + 10], 0x25);
        assert_eq!(u[1 + 21], 0x25);
        assert_eq!(u[1 + 11], 0x30, "start and end zone 4 and 5");
        let off = output_report(Kind::Ds5, false, 0, &Out { trig: Some(false), ..Out::default() });
        assert_eq!((off[1 + 10], off[1 + 21]), (0x05, 0x05));
        let rel = output_report(Kind::Ds5, true, 1, &Out { release: true, ..Out::default() });
        assert_eq!(rel[3 + 1], 0x08);
        assert!(crc_ok(&rel));
        // a rumble report still has no light flags, and the same bytes as before
        let r = rumble_report(Kind::Ds5, false, 0, 7, 9);
        assert_eq!((r[1], r[2], r[39]), (0x03, 0x00, 0x04));
    }

    #[test]
    fn player_lights_count_up() {
        assert_eq!([0, 1, 2, 3, 4, 5, 9].map(player_leds), [0, 0x04, 0x0A, 0x15, 0x1B, 0x1F, 0x1F]);
    }

    #[test]
    fn sends_only_what_changed() {
        let none = Look::default();
        let on = Look { light: Some([1, 2, 3]), leds: 1, ..Look::default() };
        let v = reports_for(&none, &on, false);
        assert_eq!(v, vec![Out { light: Some([1, 2, 3]), leds: Some(0x04), ..Out::default() }]);
        // nothing changed: nothing is sent
        assert!(reports_for(&on, &on, false).is_empty());
        // a new colour: only the light bar
        let v = reports_for(&on, &Look { light: Some([9, 9, 9]), ..on }, false);
        assert_eq!(v, vec![Out { light: Some([9, 9, 9]), ..Out::default() }]);
        // light turned off: the lights are released, then the player lights are set again
        let v = reports_for(&on, &Look { light: None, ..on }, false);
        assert_eq!(v.len(), 2);
        assert!(v[0].release);
        assert_eq!(v[1].leds, Some(0x04));
        assert_eq!(v[1].light, None);
        // the trigger click and the mute light
        let v = reports_for(&none, &Look { click: true, mute: true, ..none }, true);
        assert_eq!(v, vec![Out { mute_led: Some(true), trig: Some(true), ..Out::default() }]);
        let v = reports_for(&Look { click: true, ..none }, &none, false);
        assert_eq!(v, vec![Out { trig: Some(false), ..Out::default() }]);
    }

    #[test]
    fn reads_the_touchpad_press_and_mute_button() {
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        r[10] = 0x06;
        assert_eq!(buttons_of(Kind::Ds5, false, &r), Some(Btns { touch: true, mute: true }));
        r[10] = 0x00;
        assert_eq!(buttons_of(Kind::Ds5, false, &r), Some(Btns::default()));
        let mut b = vec![0u8; 78];
        b[0] = 0x31;
        b[11] = 0x04;
        assert_eq!(buttons_of(Kind::Ds5, true, &b), Some(Btns { touch: false, mute: true }));
        let mut d = vec![0u8; 64];
        d[0] = 0x01;
        d[7] = 0x06;
        assert_eq!(buttons_of(Kind::Ds4, false, &d), Some(Btns { touch: true, mute: false }), "a DualShock 4 has no mute button");
    }
}
