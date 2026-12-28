//! What the app's web view can't do with a controller: the PlayStation touchpad (where the fingers
//! are) and rumble that really arrives. PlayStation controllers (DualSense, DualSense Edge,
//! DualShock 4) are read and written directly over USB or Bluetooth; Xbox controllers rumble through
//! Windows' XInput. Reading is shared, so Steam and games keep working with the controller.
use crate::padmode::{OURS, allowed, Ctx, Op, FRONT, FULL_BT, GAME_UP};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const SONY: u16 = 0x054C;
const DS5: [u16; 2] = [0x0CE6, 0x0DF2];
const DS4: [u16; 2] = [0x05C4, 0x09CC];

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Kind { Ds5, Ds4 }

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
    /// a named adaptive trigger effect for a game (both triggers), see `TrigFx`
    pub trigfx: Option<TrigFx>,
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

/// The adaptive trigger presets a game can be given. Encodings follow the ones dualsensectl documents:
/// feedback 0x21 (a steady resistance from a position on), weapon 0x25 (a wall with a break), bow 0x22
/// (resistance that builds, then lets go). Not checked on real hardware.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TrigFx { #[default] Off, Soft, Weapon, Bow }

impl TrigFx {
    pub fn parse(s: &str) -> TrigFx { match s { "soft" => TrigFx::Soft, "weapon" => TrigFx::Weapon, "bow" => TrigFx::Bow, _ => TrigFx::Off } }
    pub fn bytes(self) -> [u8; 11] {
        let zones = |a: u16, b: u16| -> (u8, u8) { let z = (1u16 << a) | (1 << b); ((z & 0xFF) as u8, (z >> 8) as u8) };
        match self {
            TrigFx::Off => TRIG_OFF,
            // light, even resistance from the middle of the travel to the end (position 3, strength 2 of 8)
            TrigFx::Soft => {
                let (mut active, mut strength) = (0u16, 0u32);
                for i in 3..10 { active |= 1 << i; strength |= (1u32) << (3 * i) }
                let s = strength.to_le_bytes();
                [0x21, (active & 0xFF) as u8, (active >> 8) as u8, s[0], s[1], s[2], s[3], 0, 0, 0, 0]
            }
            // a wall from zone 2 to zone 5 with a strong break
            TrigFx::Weapon => { let (lo, hi) = zones(2, 5); [0x25, lo, hi, 5, 0, 0, 0, 0, 0, 0, 0] }
            // resistance from zone 1 to 6, strength 5 of 8, a snap of 3 of 8
            TrigFx::Bow => { let (lo, hi) = zones(1, 6); let ss = (4u16 & 7) | ((2u16 & 7) << 3); [0x22, lo, hi, (ss & 0xFF) as u8, (ss >> 8) as u8, 0, 0, 0, 0, 0, 0] }
        }
    }
}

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
            if let Some(fx) = o.trigfx {
                b[c] |= 0x0C;
                let e = fx.bytes();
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
pub(crate) fn rumble_report(kind: Kind, bt: bool, seq: u8, strong: u8, weak: u8) -> Vec<u8> {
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

struct Conn { dev: Dev, out: Outbox, kind: Kind, pid: u16, bt: bool, seq: u8, look: Look, fx: TrigFx, enhanced: bool, featured: bool, addr: String }

/// Something for the pad's writer thread to do.
enum Job { Report(Vec<u8>), Feature(u8), Flush(std::sync::mpsc::Sender<()>) }

/// Everything that is sent TO the pad goes through here, on a thread of its own with its own handle. Over Bluetooth
/// Windows can keep a write for a second (the library waits that long) and a feature read for ever (it waits without
/// a limit); with those on the reader thread the one source of the pad's input stops and the pad is dead for the app.
/// Now the reader only puts a job in a queue (full queue: the job is dropped, the pad is not worth waiting for).
struct Outbox { tx: std::sync::mpsc::SyncSender<Job> }

impl Outbox {
    /// `make` runs on the new thread and returns what does one job (it may open the device there).
    fn spawn<S: FnMut(Job) + 'static>(make: impl FnOnce() -> S + Send + 'static) -> Outbox {
        let (tx, rx) = std::sync::mpsc::sync_channel::<Job>(64);
        let _ = std::thread::Builder::new().name("pad-writer".into()).spawn(move || {
            let mut sink = make();
            while let Ok(j) = rx.recv() {
                match j { Job::Flush(t) => { let _ = t.send(()); } j => sink(j) }
            }
        });
        Outbox { tx }
    }
    fn send(&self, j: Job) -> bool { self.tx.try_send(j).is_ok() }
    /// Waits (at most `wait`) until everything queued so far has been handled.
    fn flush(&self, wait: Duration) {
        let (t, r) = std::sync::mpsc::channel();
        if self.tx.try_send(Job::Flush(t)).is_ok() { let _ = r.recv_timeout(wait); }
    }
}
static PAD: Mutex<Option<Conn>> = Mutex::new(None);
/// The device the main reader last opened: `watch_more` leaves it alone.
static PRIMARY: Mutex<String> = Mutex::new(String::new());

/// The PlayStation pads beside the main one.
fn further(all: Vec<String>, primary: &str) -> Vec<String> {
    let mut out: Vec<String> = all.into_iter().filter(|p| p != primary).collect();
    out.sort();
    out.dedup();
    out
}

#[cfg(windows)]
type Extra = (hidapi::HidDevice, bool);
#[cfg(not(windows))]
type Extra = (std::fs::File, bool);

/// Every PlayStation pad's device path.
#[cfg(windows)]
fn sony_paths(api: &hidapi::HidApi) -> Vec<String> {
    api.device_list().filter(|d| d.vendor_id() == SONY && (DS5.contains(&d.product_id()) || DS4.contains(&d.product_id())) && d.usage_page() == 1 && d.usage() == 5)
        .map(|d| d.path().to_string_lossy().into_owned()).collect()
}

/// Read-only handles of the further pads, by path; already open ones stay.
#[cfg(windows)]
fn open_further(open: &mut std::collections::HashMap<String, Extra>) {
    // tests use the simulated controller alone
    if std::env::var_os("OBSYDYN_TEST_PAD").is_some() { return }
    let Ok(api) = hidapi::HidApi::new() else { return };
    let want = further(sony_paths(&api), &PRIMARY.lock().map(|p| p.clone()).unwrap_or_default());
    open.retain(|p, _| want.contains(p));
    for p in want {
        if open.contains_key(&p) { continue }
        let Some(d) = api.device_list().find(|d| d.path().to_string_lossy() == p.as_str()) else { continue };
        let ds5 = DS5.contains(&d.product_id());
        if let Ok(dev) = d.open_device(&api) { open.insert(p, (dev, ds5)); }
    }
}

#[cfg(not(windows))]
fn open_further(open: &mut std::collections::HashMap<String, Extra>) {
    use std::os::unix::fs::OpenOptionsExt;
    let mut kinds = std::collections::HashMap::new();
    for e in std::fs::read_dir("/sys/class/hidraw").into_iter().flatten().flatten() {
        let Ok(ev) = std::fs::read_to_string(e.path().join("device/uevent")) else { continue };
        let Some(id) = ev.lines().find_map(|l| l.strip_prefix("HID_ID=")) else { continue };
        let p: Vec<u32> = id.split(':').filter_map(|x| u32::from_str_radix(x, 16).ok()).collect();
        if p.len() != 3 || p[1] != SONY as u32 { continue }
        let ds5 = DS5.contains(&(p[2] as u16));
        if !ds5 && !DS4.contains(&(p[2] as u16)) { continue }
        kinds.insert(std::path::Path::new("/dev").join(e.file_name()).to_string_lossy().into_owned(), ds5);
    }
    let want = further(kinds.keys().cloned().collect(), &PRIMARY.lock().map(|p| p.clone()).unwrap_or_default());
    open.retain(|p, _| want.contains(p));
    for p in want {
        if open.contains_key(&p) { continue }
        if let Ok(dev) = std::fs::OpenOptions::new().read(true).custom_flags(0o4000).open(&p) { let ds5 = kinds[&p]; open.insert(p, (dev, ds5)); }
    }
}

/// One waiting report, without waiting. None: nothing there.
fn read_further(dev: &mut Extra, buf: &mut [u8]) -> Option<usize> {
    #[cfg(windows)]
    { dev.0.read_timeout(buf, 0).ok().filter(|n| *n > 0) }
    #[cfg(not(windows))]
    { use std::io::Read; dev.0.read(buf).ok().filter(|n| *n > 0) }
}

/// A second PlayStation pad's PS button opens the bar too (and brings Obsydyn back from the desktop).
/// These pads are only read, never written to, and only while the button has something to do.
fn watch_more() {
    let mut open: std::collections::HashMap<String, Extra> = Default::default();
    let mut state: std::collections::HashMap<String, (bool, crate::gamebar::PsTap)> = Default::default();
    let mut scanned: Option<Instant> = None;
    let mut buf = [0u8; 128];
    loop {
        if !crate::gamebar::wanted() && !crate::homekey::on_desktop() { open.clear(); scanned = None; std::thread::sleep(Duration::from_secs(2)); continue }
        if scanned.is_none_or(|t| t.elapsed() >= Duration::from_secs(3)) { open_further(&mut open); scanned = Some(Instant::now()); state.retain(|p, _| open.contains_key(p)) }
        for (path, dev) in open.iter_mut() {
            for _ in 0..64 {
                let Some(n) = read_further(dev, &mut buf) else { break };
                let Some(i) = crate::padin::parse(dev.1, &buf[..n]) else { continue };
                let (was, tap) = state.entry(path.clone()).or_default();
                let ps = i.b2 & 0x01 != 0;
                if ps && !*was && crate::homekey::on_desktop() && !kbm_active() && !crate::gamebar::wanted() { crate::homekey::fire() }
                *was = ps;
                let others = i.standard_bits() & !(1 << 16) != 0;
                if tap.step(Instant::now(), ps, others, crate::gamebar::may_toggle(FRONT.load(Ordering::Relaxed))) { crate::gamebar::toggle() }
            }
        }
        std::thread::sleep(Duration::from_millis(if open.is_empty() { 1000 } else { 8 }));
    }
}

#[cfg(windows)]
fn open() -> Option<Conn> {
    let api = hidapi::HidApi::new().ok()?;
    // tests: only the simulated controller of this product id
    let only = std::env::var("OBSYDYN_TEST_PAD").ok().and_then(|v| u16::from_str_radix(&v, 16).ok());
    let d = api.device_list().find(|d| only.is_none_or(|p| p == d.product_id()) && d.vendor_id() == SONY && (DS5.contains(&d.product_id()) || DS4.contains(&d.product_id())) && d.usage_page() == 1 && d.usage() == 5)?;
    let kind = if DS5.contains(&d.product_id()) { Kind::Ds5 } else { Kind::Ds4 };
    let bt = matches!(d.bus_type(), hidapi::BusType::Bluetooth);
    let dev = d.open_device(&api).ok()?;
    if let Ok(mut p) = PRIMARY.lock() { *p = d.path().to_string_lossy().into_owned() }
    // writes and the feature read get a handle of their own, so they can never hold up the reads
    let path = d.path().to_owned();
    let out = Outbox::spawn(move || {
        let w = hidapi::HidApi::new().ok().and_then(|a| a.open_path(&path).ok());
        move |j: Job| {
            let Some(w) = &w else { return };
            match j {
                Job::Report(r) => { let _ = w.write(&r); }
                Job::Feature(id) => { let mut f = [0u8; 64]; f[0] = id; let _ = w.get_feature_report(&mut f); }
                Job::Flush(_) => {}
            }
        }
    });
    // Nothing is read or written here: over Bluetooth a feature report (0x05, DualShock 4: 0x02) or an output report
    // switches the pad from the short report to the enhanced one for good (see padmode.rs).
    let addr = d.serial_number().and_then(crate::padmode::addr_digits).unwrap_or_default();
    Some(Conn { dev, out, kind, pid: d.product_id(), bt, seq: 0, look: Look::default(), fx: TrigFx::Off, enhanced: false, featured: false, addr })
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
        let addr = ev.lines().find_map(|l| l.strip_prefix("HID_UNIQ=")).and_then(crate::padmode::addr_digits).unwrap_or_default();
        if let Ok(dev) = std::fs::OpenOptions::new().read(true).write(true).custom_flags(0o4000).open(&path) {
            let w = dev.try_clone().ok();
            let out = Outbox::spawn(move || { move |j: Job| { if let (Job::Report(r), Some(mut w)) = (j, w.as_ref()) { use std::io::Write; let _ = w.write_all(&r); } } });
            if let Ok(mut p) = PRIMARY.lock() { *p = path.to_string_lossy().into_owned() }
            return Some(Conn { dev, out, kind, pid: p[2] as u16, bt: p[0] == 5, seq: 0, look: Look::default(), fx: TrigFx::Off, enhanced: false, featured: false, addr }) }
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

/// Hands a report to the writer thread. Never waits for the pad.
fn write(c: &mut Conn, report: &[u8]) -> bool {
    if c.bt { OURS.store(true, Ordering::Relaxed) }
    c.out.send(Job::Report(report.to_vec()))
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

static GAME_TRIG: Mutex<TrigFx> = Mutex::new(TrigFx::Off);
/// rumble strength for the running game in percent (100 leaves it alone)
static RUMBLE_PCT: std::sync::atomic::AtomicU16 = std::sync::atomic::AtomicU16::new(100);
static KBM_GAME: AtomicBool = AtomicBool::new(false);
/// The settings changed: the pad thread sends them (a command never writes to the pad itself, over Bluetooth a write can block for seconds).
static DIRTY: AtomicBool = AtomicBool::new(false);

/// The running game uses keyboard and mouse: Obsydyn's pad shortcuts, the pad as keys outside Obsydyn and
/// the remap feeder stay off (the touchpad mouse and the gyro mouse may still be used).
pub fn kbm_active() -> bool { KBM_GAME.load(Ordering::Relaxed) }

/// A rumble value (0 to 255) with the running game's strength applied.
pub fn scale_rumble(v: u8) -> u8 { ((v as u32 * RUMBLE_PCT.load(Ordering::Relaxed) as u32) / 100).min(255) as u8 }

/// The game that is starting or running: its trigger effect ("off", "soft", "weapon", "bow"), its rumble
/// strength in percent (0 to 150, 100 changes nothing) and whether it is played with keyboard and mouse.
/// All off when no game runs. Only DualSense controllers take the trigger effect.
#[tauri::command(async)]
pub fn pad_game_fx(trig: String, rumble: u16, kbm: bool) {
    KBM_GAME.store(kbm, Ordering::Relaxed);
    RUMBLE_PCT.store(rumble.min(150), Ordering::Relaxed);
    if let Ok(mut f) = GAME_TRIG.lock() { *f = TrigFx::parse(&trig) }
    DIRTY.store(true, Ordering::Relaxed);
}

/// Whether Obsydyn may rumble the controller (the Vibration setting).
pub fn rumble_allowed() -> bool { RUMBLE_OK.load(Ordering::Relaxed) }

fn ctx_of(c: &Conn) -> Ctx {
    Ctx { bt: c.bt, enhanced: c.enhanced, full: FULL_BT.load(Ordering::Relaxed), game: GAME_UP.load(Ordering::Relaxed), front: FRONT.load(Ordering::Relaxed) }
}

/// The single feature read that switches a Bluetooth pad to the enhanced report: only when the person asked for full features.
fn switch_to_enhanced(c: &mut Conn) {
    c.featured = true;
    OURS.store(true, Ordering::Relaxed);
    // on the writer thread: the Windows call has no time limit
    c.out.send(Job::Feature(if c.kind == Kind::Ds5 { 0x05 } else { 0x02 }));
}

/// Neutral state for rumble and trigger effects, for a pad that is in the enhanced report already (or on USB).
/// Used when a game starts, when the window goes to the background and when Obsydyn ends. A pad in the short
/// report has been sent nothing, so nothing is sent.
fn stop_effects(c: &mut Conn) {
    if c.bt && !c.enhanced { return }
    c.seq = c.seq.wrapping_add(1);
    let r = rumble_report(c.kind, c.bt, c.seq, 0, 0);
    write(c, &r);
    if c.kind == Kind::Ds5 && (c.fx != TrigFx::Off || c.look.click) {
        c.seq = c.seq.wrapping_add(1);
        let r = output_report(c.kind, c.bt, c.seq, &Out { trig: Some(false), trigfx: Some(TrigFx::Off), ..Out::default() });
        write(c, &r);
    }
    c.fx = TrigFx::Off;
    c.look.click = false;
}

/// A game starts or ends. At the start everything Obsydyn did to the pad's motors and triggers is undone (Bluetooth
/// pads in the enhanced report only; a pad in the short report was never written to) and nothing more is
/// written while the game runs; at the end the settings come back.
pub fn game_state(running: bool) {
    let was = GAME_UP.swap(running, Ordering::Relaxed);
    if was == running { return }
    if let Ok(mut g) = PAD.lock() {
        if let Some(c) = g.as_mut() { if running { if c.bt { stop_effects(c) } } else { c.look = Look::default(); c.fx = TrigFx::Off; sync_look(c) } }
    }
}

/// The reader lets go of the pad (before it is disconnected for the repair).
pub fn release_for_reset() {
    if let Ok(mut h) = HOLD.lock() { *h = Some(Instant::now() + Duration::from_millis(1500)) }
    if let Ok(mut g) = PAD.lock() { *g = None }
    crate::padmode::set_seen(None);
    OURS.store(false, Ordering::Relaxed);
}
static HOLD: Mutex<Option<Instant>> = Mutex::new(None);
fn reset_holds() -> bool { HOLD.lock().is_ok_and(|h| h.is_some_and(|t| Instant::now() < t)) }

/// Obsydyn ends: rumble and trigger effects off, the pad released, the virtual controller gone and hidden pads visible again.
pub fn shutdown() {
    FRONT.store(false, Ordering::Relaxed);
    // never waits for long: a controller write that hangs must not keep the program from ending
    for _ in 0..50 {
        if let Ok(mut g) = PAD.try_lock() { if let Some(c) = g.as_mut() { stop_effects(c); c.out.flush(Duration::from_millis(400)) } *g = None; break }
        std::thread::sleep(Duration::from_millis(20));
    }
    crate::padmode::set_seen(None);
    crate::remap::apply_layout(None, false, false);
}

/// How often the pad's state was passed to the interface, for bar.log.
pub static TOLD: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// For bar.log: whether the pad is held, and how it reports.
pub fn brief() -> String {
    // the reader holds the lock most of the time, a few milliseconds each
    let mut g = PAD.try_lock();
    for _ in 0..40 { if g.is_ok() { break } std::thread::sleep(Duration::from_millis(1)); g = PAD.try_lock(); }
    match g.as_deref() {
        Ok(Some(c)) => format!("pad {:04x} {} {}", c.pid, if c.bt { "bt" } else { "usb" }, if c.enhanced { "long" } else { "short" }),
        Ok(None) => "no pad".into(),
        Err(_) => "pad busy".into(),
    }
}

fn needs_handle() -> bool { crate::remap::feeding() || crate::gyro::cfg().mode != crate::gyro::Mode::Off }

/// Brings the controller to what `LOOK` says, sending only what changed. Over Bluetooth nothing is
/// sent unless `padmode::allowed` says so.
fn sync_look(c: &mut Conn) {
    let ctx = ctx_of(c);
    if c.bt && !c.featured && !c.enhanced && allowed(Op::Feature, &ctx) { switch_to_enhanced(c) }
    if !allowed(Op::Look, &ctx) { return }
    let now = LOOK.lock().map(|l| *l).unwrap_or_default();
    let muted = crate::mic::muted().unwrap_or(false);
    for o in reports_for(&c.look, &now, muted) {
        c.seq = c.seq.wrapping_add(1);
        let r = output_report(c.kind, c.bt, c.seq, &o);
        write(c, &r);
    }
    c.look = now;
    let fx = GAME_TRIG.lock().map(|f| *f).unwrap_or_default();
    if fx != c.fx && c.kind == Kind::Ds5 {
        c.seq = c.seq.wrapping_add(1);
        let r = output_report(c.kind, c.bt, c.seq, &Out { trigfx: Some(fx), ..Out::default() });
        write(c, &r);
    }
    c.fx = fx;
}

/// The person's settings for the controller: vibration, light bar colour, player lights, the mute
/// button, the trigger click and the touchpad as a mouse.
#[tauri::command(async)]
pub fn pad_config(rumble: bool, light: Option<[u8; 3]>, leds: u8, mute: bool, click: bool, mouse: bool, full_bt: Option<bool>) {
    FULL_BT.store(full_bt.unwrap_or(false), Ordering::Relaxed);
    RUMBLE_OK.store(rumble, Ordering::Relaxed);
    MOUSE_ON.store(mouse, Ordering::Relaxed);
    MUTE_ON.store(mute, Ordering::Relaxed);
    if let Ok(mut l) = LOOK.lock() { *l = Look { light, leds: leds.min(5), mute, click, mouse } }
    DIRTY.store(true, Ordering::Relaxed);
}

/// Watches for a PlayStation controller and tells the app where the fingers are on its touchpad
/// (`pad-touch`), at most 60 times a second and only when that changes. Also reads its battery, runs
/// the mute button and the touchpad mouse when the settings ask for them.
pub fn start(app: AppHandle) {
    { use tauri::Manager; if let Ok(d) = app.path().app_data_dir() { crate::remap::keep_marker_in(d) } }
    crate::remap::recover();
    // a crash of the main thread must not leave the real pad hidden from games
    let prev = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |i| { if std::thread::current().name() == Some("main") { crate::remap::recover() } prev(i) }));
    crate::battery::start(app.clone());
    std::thread::spawn(watch_more);
    std::thread::spawn(move || {
        let mut buf = [0u8; 128];
        let mut last: Option<Touch> = None;
        let mut sent = Instant::now();
        let mut moved = Instant::now();
        let mut batt = Instant::now() - Duration::from_secs(10);
        let t0 = Instant::now();
        let mut prev_btns = Btns::default();
        let mut ps_was = false;
        let mut tap = crate::gamebar::PsTap::default();
        let mut heard = Instant::now() - Duration::from_secs(60);
        let mut mouse = crate::cursor::PadMouse::default();
        let mut session = crate::cursor::Session::default();
        let mut aim = crate::gyro::Aim::default();
        let mut gyro_at = Instant::now();
        // buttons, sticks and triggers for the interface (see padin.rs): sent whichever way the pad's reports come
        let mut publisher = crate::padin::Publisher::new(Instant::now());
        let mut front = (false, Instant::now() - Duration::from_secs(1));
        // a Bluetooth pad in the short report sends nothing while nothing changes
        let mut idle_is_normal = false;
        // nothing has come over this handle yet
        let mut mute = true;
        // looked at again after 3, 6, 12, 24 and then every 48 seconds: a pad nobody touches is just as silent
        let mut mute_tries = 0u32;
        loop {
            // while a game runs the pad is let go, unless the gyro or the remapper needs its reports, a question
            // of Obsydyn's is on screen or the PS button is to open the bar over the game (then it is only read)
            if GAME_UP.load(Ordering::Relaxed) && !needs_handle() && !crate::gamebar::keep_pad() {
                if let Ok(mut g) = PAD.lock() { if g.take().is_some() { if let Some(s) = publisher.lost() { crate::web::feed(&app, s); } } }
                std::thread::sleep(Duration::from_millis(500));
                continue;
            }
            if PAD.lock().map(|p| p.is_none()).unwrap_or(true) {
                // just disconnected for the repair: not opened again before it is gone
                if reset_holds() { std::thread::sleep(Duration::from_millis(100)); continue }
                match open() {
                    Some(c) => { heard = Instant::now(); mute = true; install(c) }
                    None => {
                        crate::padmode::set_seen(None); crate::battery::set_hid("", None); if let Some(g) = publisher.lost() { crate::web::feed(&app, g); }
                        // looked for again within a second while somebody waits for it or it was there a moment ago
                        let soon = crate::gamebar::keep_pad() || heard.elapsed() < Duration::from_secs(30);
                        std::thread::sleep(Duration::from_millis(if soon { 600 } else { 3000 })); continue
                    }
                }
            }
            // only read, never written to: a game runs and nothing of Obsydyn's translates the pad
            let watch = GAME_UP.load(Ordering::Relaxed) && !needs_handle();
            // whether Obsydyn's window is in front: asked here, not under the pad's lock (the call waits for the main thread)
            let front_changed = if front.1.elapsed() >= Duration::from_millis(100) {
                let f = crate::padin::window_in_front(&app) || crate::web::in_front(&app).is_some();
                let ch = f != front.0;
                if ch { FRONT.store(f, Ordering::Relaxed) }
                front = (f, Instant::now());
                ch
            } else { false };
            let got = {
                let mut g = PAD.lock().unwrap();
                let Some(c) = g.as_mut() else { continue };
                // behind another window Obsydyn writes nothing and leaves no rumble or trigger effect running
                if front_changed && c.bt && !watch { if front.0 { sync_look(c) } else { stop_effects(c) } }
                if !watch && DIRTY.swap(false, Ordering::Relaxed) { sync_look(c) }
                match read(c, &mut buf) {
                    // a pad that reports all the time and went quiet: the handle is dead (Steam closing can do that), opened anew
                    Ok(0) if (c.enhanced || !c.bt) && heard.elapsed() >= Duration::from_secs(2) => { *g = None; if let Some(s) = publisher.lost() { crate::web::feed(&app, s); } None }
                    // opened while the pad was still coming back (the repair at a game's start): over Bluetooth such a handle
                    // stays silent for good and looks like a pad nobody touches. Opened again until the first report came.
                    Ok(0) if c.bt && mute && heard.elapsed() >= Duration::from_secs(3 << mute_tries.min(4)) => { mute_tries += 1; *g = None; None }
                    Ok(0) => None,
                    Ok(n) => {
                        heard = Instant::now(); mute = false; mute_tries = 0;
                        let r = &buf[..n];
                        // the report shape tells whether the pad is in the enhanced mode (it was before, or the person turned it on)
                        let enh = crate::padmode::is_enhanced_report(r);
                        idle_is_normal = c.bt && !enh;
                        if enh != c.enhanced { c.enhanced = enh; crate::padmode::set_seen(Some((c.bt, enh, c.addr.clone()))); if enh && !watch { sync_look(c) } }
                        // the motion only 30 times a second: enough to draw, and no flood of events
                        if moved.elapsed() >= Duration::from_millis(33) {
                            if let Some(m) = motion_of(c.kind, c.bt, r) { let _ = app.emit("pad-motion", m); moved = Instant::now(); }
                        }
                        if batt.elapsed() >= Duration::from_secs(2) {
                            if let Some(l) = level_of(c.kind, c.bt, r) { crate::battery::set_hid(if c.kind == Kind::Ds5 { "DualSense" } else { "DualShock 4" }, Some(l)); batt = Instant::now(); }
                        }
                        let inp = crate::padin::parse(c.kind == Kind::Ds5, r);
                        // the report's shape is read from its id and length, so the short Bluetooth report counts too
                        let xs = inp.map(|i| i.xstate());
                        if let Some(s) = xs { crate::remap::set_hid(s) }
                        if let Some(i) = &inp {
                            if let Some(s) = publisher.report(Instant::now(), front.0 || crate::gamebar::open(), crate::padin::PadState::of(c.kind == Kind::Ds5, c.pid, c.bt, i)) { TOLD.fetch_add(1, Ordering::Relaxed); crate::web::feed(&app, s); }
                            // the PS button brings Obsydyn back from the desktop (XInput only sees Xbox pads' Guide)
                            let ps = i.b2 & 0x01 != 0;
                            if ps && !ps_was && crate::homekey::on_desktop() && !kbm_active() && !crate::gamebar::wanted() { crate::homekey::fire() }
                            ps_was = ps;
                            // while a game runs: a short press opens the bar over it
                            let others = i.standard_bits() & !(1 << 16) != 0;
                            if tap.step(Instant::now(), ps, others, crate::gamebar::may_toggle(front.0)) { crate::gamebar::toggle() }
                        }
                        // gyro aiming: the turn since the last report, as mouse movement or a stick push
                        let dt = gyro_at.elapsed().as_secs_f32();
                        gyro_at = Instant::now();
                        let gy = match motion_of(c.kind, c.bt, r) {
                            Some(m) => aim.step(&crate::gyro::cfg(), &m, &xs.unwrap_or_default(), dt),
                            None => crate::gyro::Step::default(),
                        };
                        let (w, h) = if c.kind == Kind::Ds5 { (1920.0, 1080.0) } else { (1920.0, 943.0) };
                        Some((touch_of(c.kind, c.bt, r).map(|p| Touch { kind: if c.kind == Kind::Ds5 { "ds5" } else { "ds4" }, points: p }), buttons_of(c.kind, c.bt, r), h / w, gy))
                    }
                    Err(_) => { *g = None; if let Some(s) = publisher.lost() { crate::web::feed(&app, s); } None }
                }
            };
            match got {
                Some((touch, btns, aspect, gy)) => {
                    crate::gyro::publish(&gy);
                    if gy.mouse != (0, 0) && crate::cursor::pad_mouse_wanted(&app) { session.raw_move(&app, gy.mouse.0, gy.mouse.1) }
                    // the mute button: the microphone of this PC, and the light on the button shows it
                    if let Some(b) = btns {
                        if b.mute && !prev_btns.mute && !watch && MUTE_ON.load(Ordering::Relaxed) {
                            if let Some(m) = crate::mic::toggle() {
                                let _ = app.emit("pad-mute", m);
                                if let Ok(mut g) = PAD.lock() { if let Some(c) = g.as_mut() { if allowed(Op::Look, &ctx_of(c)) { c.seq = c.seq.wrapping_add(1); let r = output_report(c.kind, c.bt, c.seq, &Out { mute_led: Some(m), ..Out::default() }); write(c, &r); } } }
                            }
                        }
                        prev_btns = b;
                    }
                    // the touchpad as a mouse (when Obsydyn's own screens are not the ones in front)
                    if let Some(t) = &touch {
                        if !watch && MOUSE_ON.load(Ordering::Relaxed) && !crate::cursor::system_has_touchpad() && crate::cursor::pad_mouse_wanted(&app) {
                            for m in mouse.step(&t.points, btns.is_some_and(|b| b.touch), aspect, t0.elapsed().as_millis() as u64) { session.handle(&app, m); }
                        } else { mouse.reset(); session.release(); }
                    }
                    let Some(t) = touch else { continue };
                    let lifted = t.points.iter().all(|p| p.is_none());
                    // also once a second when nothing changes, so a window opened later (the controller test) learns the kind of pad without a touch
                    if (last.as_ref() != Some(&t) && (lifted || sent.elapsed() >= Duration::from_millis(16))) || sent.elapsed() >= Duration::from_secs(1) {
                        let _ = app.emit("pad-touch", &t);
                        sent = Instant::now();
                        last = Some(t);
                    }
                }
                None => { if let Some(s) = publisher.quiet(Instant::now(), idle_is_normal, front.0 || crate::gamebar::open()) { crate::web::feed(&app, s); } std::thread::sleep(Duration::from_millis(4)) }
            }
        }
    });
}

// ------------------------------------------------------------------ rumble

fn install(mut c: Conn) {
    crate::padmode::set_seen(Some((c.bt, c.enhanced, c.addr.clone())));
    sync_look(&mut c);
    if let Ok(mut g) = PAD.lock() { *g = Some(c) }
}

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
    let (s, w) = (scale_rumble((strong.clamp(0.0, 1.0) * 255.0) as u8), scale_rumble((weak.clamp(0.0, 1.0) * 255.0) as u8));
    if let Ok(mut g) = PAD.lock() {
        if let Some(c) = g.as_mut() {
            // a Bluetooth pad in the short report is never written to (it would switch to the enhanced one)
            if allowed(Op::Rumble, &ctx_of(c)) || (s == 0 && w == 0 && c.bt && c.enhanced) {
                c.seq = c.seq.wrapping_add(1);
                let r = rumble_report(c.kind, c.bt, c.seq, s, w);
                if write(c, &r) { return true }
            }
        }
    }
    #[cfg(windows)]
    { xinput(s as u16 * 257, w as u16 * 257) }
    #[cfg(not(windows))]
    { false }
}

/// Rumbles the controller for a moment. Returns false when no controller could be reached this way.
pub fn rumble(strong: f32, weak: f32, ms: u64) -> bool {
    if !rumble_allowed() { return false }
    if !GAME_UP.load(Ordering::Relaxed) && PAD.lock().map(|p| p.is_none()).unwrap_or(false) { if let Some(c) = open() { install(c) } }
    let ok = motors(strong, weak);
    if ok { std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(ms.min(3000))); motors(0.0, 0.0); }); }
    ok
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_pad_but_the_main_one_is_watched_for_the_ps_button() {
        let all = vec!["b".to_string(), "a".into(), "a".into(), "main".into()];
        assert_eq!(super::further(all, "main"), ["a", "b"]);
    }

    use super::*;

    #[test]
    fn config_does_not_wait_for_the_pad() {
        // a command must come back at once while the pad thread holds the connection (a Bluetooth write can take seconds)
        let g = PAD.lock().unwrap();
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || { pad_config(true, None, 0, false, false, false, None); pad_game_fx("off".into(), 100, false); let _ = tx.send(()); });
        assert!(rx.recv_timeout(Duration::from_secs(2)).is_ok(), "pad_config waited for the pad");
        drop(g);
    }

    #[test]
    fn a_write_that_hangs_does_not_hold_up_the_reader() {
        // the writer thread's device call blocks (a Bluetooth write or the feature read that has no time limit)
        let (done_tx, done_rx) = std::sync::mpsc::channel::<()>();
        let seen = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let s2 = seen.clone();
        let out = Outbox::spawn(move || { move |j: Job| { s2.fetch_add(1, Ordering::Relaxed); if let Job::Feature(_) = j { let _ = done_rx.recv(); } } });
        let t = Instant::now();
        assert!(out.send(Job::Feature(0x05)));
        // the reader keeps going: any number of further jobs return at once, and a full queue drops instead of waiting
        for _ in 0..500 { out.send(Job::Report(vec![0x31; 78])); }
        assert!(t.elapsed() < Duration::from_millis(500), "the sender waited for the blocked device");
        // flush gives up after its time instead of waiting for the blocked call
        let f = Instant::now();
        out.flush(Duration::from_millis(100));
        assert!(f.elapsed() < Duration::from_millis(1000));
        // the device comes back: what was queued is handled, in order, and flush returns when it is done
        drop(done_tx);
        let end = Instant::now() + Duration::from_secs(3);
        while seen.load(Ordering::Relaxed) < 64 && Instant::now() < end { std::thread::sleep(Duration::from_millis(10)) }
        out.flush(Duration::from_secs(2));
        let n = seen.load(Ordering::Relaxed);
        assert!((64..=66).contains(&n), "queue is bounded, got {n}");
    }

    #[test]
    fn a_pad_at_rest_is_sent_nothing_twice() {
        // writes happen only when the look changed: the same look again produces no report at all
        let on = Look { light: Some([1, 2, 3]), leds: 2, mute: true, click: true, mouse: false };
        assert!(reports_for(&on, &on, false).is_empty());
        assert!(reports_for(&on, &on, true).is_empty());
    }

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

    /// An independent CRC32 (table free, reflected 0xEDB88320) over 0xA2 and the data, to check the report builder against.
    fn reference_crc(data: &[u8]) -> u32 {
        let mut v = vec![0xA2u8]; v.extend_from_slice(data);
        let mut c = 0xFFFF_FFFFu32;
        for b in v { c ^= b as u32; for _ in 0..8 { c = (c >> 1) ^ (0xEDB8_8320 & (!(c & 1)).wrapping_add(1)) } }
        !c
    }

    #[test]
    fn bluetooth_reports_have_the_shape_the_linux_driver_sends() {
        // DualSense 0x31: id, sequence in the high nibble, tag 0x10, 74 bytes of data, CRC32 (little endian) of 0xA2 + the first 74
        let o = Out { rumble: Some((200, 100)), light: Some([1, 2, 3]), ..Out::default() };
        for seq in [0u8, 1, 15, 16, 255] {
            let b = output_report(Kind::Ds5, true, seq, &o);
            assert_eq!((b.len(), b[0], b[1] >> 4, b[1] & 0x0F, b[2]), (78, 0x31, seq & 0x0F, 0, 0x10));
            assert_eq!(u32::from_le_bytes(b[74..78].try_into().unwrap()), reference_crc(&b[..74]));
        }
        let b = output_report(Kind::Ds5, true, 2, &o);
        // common part from byte 3: valid flags 0 and 1, right (weak) and left (strong) motor, valid flag 2 at +38, light bar setup at +41, colour at +44
        assert_eq!((b[3], b[4]), (0x03, 0x04));
        assert_eq!((b[3 + 2], b[3 + 3]), (100, 200));
        assert_eq!((b[3 + 38], b[3 + 41], &b[3 + 44..3 + 47]), (0x04 | 0x02, 0x02, &[1u8, 2, 3][..]));
        // DualShock 4 0x11: 0xC0 (HID and CRC flags), flags at 3, weak motor at 6, strong at 7, colour at 8
        let d = output_report(Kind::Ds4, true, 9, &o);
        assert_eq!((d.len(), d[0], d[1], d[3], d[6], d[7], &d[8..11]), (78, 0x11, 0xC0, 0x03, 100, 200, &[1u8, 2, 3][..]));
        assert_eq!(u32::from_le_bytes(d[74..78].try_into().unwrap()), reference_crc(&d[..74]));
        // a colour change alone sets no rumble flags
        let l = output_report(Kind::Ds5, true, 0, &Out { light: Some([9, 9, 9]), ..Out::default() });
        assert_eq!((l[3], l[3 + 2], l[3 + 3]), (0, 0, 0));
    }

    #[test]
    fn builds_trigger_presets() {
        assert_eq!(TrigFx::parse("weapon"), TrigFx::Weapon);
        assert_eq!(TrigFx::parse("nonsense"), TrigFx::Off);
        let w = TrigFx::Weapon.bytes();
        assert_eq!((w[0], w[1], w[2], w[3]), (0x25, (1 << 2) | (1 << 5), 0, 5));
        let b = TrigFx::Bow.bytes();
        assert_eq!((b[0], b[1], b[3]), (0x22, (1 << 1) | (1 << 6), 4 | (2 << 3)));
        let s = TrigFx::Soft.bytes();
        assert_eq!((s[0], s[1], s[2]), (0x21, 0xF8, 0x03));
        assert_eq!(TrigFx::Off.bytes(), TRIG_OFF);
        // both triggers get it, in a USB and a Bluetooth report
        let u = output_report(Kind::Ds5, false, 0, &Out { trigfx: Some(TrigFx::Weapon), ..Out::default() });
        assert_eq!((u[1] & 0x0C, u[1 + 10], u[1 + 21]), (0x0C, 0x25, 0x25));
        let t = output_report(Kind::Ds5, true, 1, &Out { trigfx: Some(TrigFx::Bow), ..Out::default() });
        assert_eq!((t[3 + 10], t[3 + 21]), (0x22, 0x22));
        assert!(crc_ok(&t));
        // a DualShock 4 has no adaptive triggers: nothing of it is written
        assert_eq!(output_report(Kind::Ds4, false, 0, &Out { trigfx: Some(TrigFx::Weapon), ..Out::default() })[1], 0);
    }

    #[test]
    fn rumble_strength_is_scaled_and_limited() {
        RUMBLE_PCT.store(50, Ordering::Relaxed);
        assert_eq!(scale_rumble(200), 100);
        RUMBLE_PCT.store(150, Ordering::Relaxed);
        assert_eq!(scale_rumble(200), 255);
        RUMBLE_PCT.store(100, Ordering::Relaxed);
        assert_eq!(scale_rumble(200), 200);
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
