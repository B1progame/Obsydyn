//! What the app's web view can't do with a controller: the PlayStation touchpad (where the fingers
//! are) and rumble that really arrives. PlayStation controllers (DualSense, DualSense Edge,
//! DualShock 4) are read and written directly over USB or Bluetooth; Xbox controllers rumble through
//! Windows' XInput. Reading is shared, so Steam and games keep working with the controller.
use serde::Serialize;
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

/// The output report that sets the motors (0 to 255): the strong one is on the left.
fn rumble_report(kind: Kind, bt: bool, seq: u8, strong: u8, weak: u8) -> Vec<u8> {
    let mut b;
    match (kind, bt) {
        (Kind::Ds5, false) => { b = vec![0u8; 48]; b[0] = 0x02; b[1] = 0x03; b[3] = weak; b[4] = strong; b[39] = 0x04; }
        (Kind::Ds5, true) => { b = vec![0u8; 78]; b[0] = 0x31; b[1] = (seq & 0x0F) << 4; b[2] = 0x10; b[3] = 0x03; b[5] = weak; b[6] = strong; b[41] = 0x04; }
        (Kind::Ds4, false) => { b = vec![0u8; 32]; b[0] = 0x05; b[1] = 0x01; b[4] = weak; b[5] = strong; }
        (Kind::Ds4, true) => { b = vec![0u8; 78]; b[0] = 0x11; b[1] = 0xC0; b[3] = 0x01; b[6] = weak; b[7] = strong; }
    }
    if bt { let c = crc32(&b[..74]); b[74..78].copy_from_slice(&c.to_le_bytes()); }
    b
}

// ------------------------------------------------------------------ the connection

#[cfg(windows)]
type Dev = hidapi::HidDevice;
#[cfg(not(windows))]
type Dev = std::fs::File;

struct Conn { dev: Dev, kind: Kind, bt: bool, seq: u8 }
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
    Some(Conn { dev, kind, bt, seq: 0 })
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
        if let Ok(dev) = std::fs::OpenOptions::new().read(true).write(true).custom_flags(0o4000).open(&path) { return Some(Conn { dev, kind, bt: p[0] == 5, seq: 0 }) }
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

/// Watches for a PlayStation controller and tells the app where the fingers are on its touchpad
/// (`pad-touch`), at most 60 times a second and only when that changes.
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let mut buf = [0u8; 128];
        let mut last: Option<Touch> = None;
        let mut sent = Instant::now();
        let mut moved = Instant::now();
        loop {
            if PAD.lock().map(|p| p.is_none()).unwrap_or(true) {
                match open() { Some(c) => { *PAD.lock().unwrap() = Some(c) } None => { std::thread::sleep(Duration::from_secs(3)); continue } }
            }
            let got = {
                let mut g = PAD.lock().unwrap();
                let Some(c) = g.as_mut() else { continue };
                match read(c, &mut buf) {
                    Ok(0) => None,
                    Ok(n) => {
                        // the motion only 30 times a second: enough to draw, and no flood of events
                        if moved.elapsed() >= Duration::from_millis(33) {
                            if let Some(m) = motion_of(c.kind, c.bt, &buf[..n]) { let _ = app.emit("pad-motion", m); moved = Instant::now(); }
                        }
                        touch_of(c.kind, c.bt, &buf[..n]).map(|p| Touch { kind: if c.kind == Kind::Ds5 { "ds5" } else { "ds4" }, points: p })
                    }
                    Err(_) => { *g = None; None }
                }
            };
            match got {
                Some(t) => {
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
}

