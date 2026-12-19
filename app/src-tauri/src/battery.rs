//! How full the controllers' batteries are.
//!
//! Xbox controllers (and anything else XInput sees) through `XInputGetBatteryInformation`, which only
//! knows four steps; DualSense and DualShock 4 from their input report, read by `pad.rs`; Linux from
//! `/sys/class/power_supply`, where the kernel drivers (hid-playstation, xpadneo, xone) list pads.
//! The list goes to the interface as `pad-battery`; the first time a battery falls to about 20 and
//! again to about 10 percent, `pad-battery-warn` says so once.
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct PadBattery {
    pub id: String,
    pub name: String,
    /// 0 to 100, or none when the pad is wired or does not say
    pub pct: Option<u8>,
    pub charging: bool,
    pub wired: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Warn { pub id: String, pub name: String, pub pct: u8, pub level: u8 }

/// What a PlayStation controller says about itself.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Level { pub pct: u8, pub charging: bool }

/// DualSense: the low nibble of the status byte is the charge in steps of ten percent, the high nibble
/// says charging (1), full (2) or an error (0xA to 0xF). The status byte is 53 bytes into a USB report
/// and 54 into a Bluetooth one (hid-playstation, `dualsense_input_report.status`).
pub fn ds5_level(bt: bool, r: &[u8]) -> Option<Level> {
    let (id, at) = if bt { (0x31, 54) } else { (0x01, 53) };
    if r.first() != Some(&id) || r.len() <= at { return None }
    let (data, state) = (r[at] & 0x0F, r[at] >> 4);
    match state {
        0 => Some(Level { pct: (data as u32 * 10 + 5).min(100) as u8, charging: false }),
        1 => Some(Level { pct: (data as u32 * 10 + 5).min(100) as u8, charging: true }),
        2 => Some(Level { pct: 100, charging: true }),
        _ => None,
    }
}

/// DualShock 4: the low nibble of the first status byte is the charge (0 to 8 on battery, 0 to 10 on
/// the cable, 11 when full); bit 4 says the cable is in. 30 bytes into a USB report, 32 into a
/// Bluetooth one.
pub fn ds4_level(bt: bool, r: &[u8]) -> Option<Level> {
    let (id, at) = if bt { (0x11, 32) } else { (0x01, 30) };
    if r.first() != Some(&id) || r.len() <= at { return None }
    let (data, cable) = ((r[at] & 0x0F) as u32, r[at] & 0x10 != 0);
    if cable {
        match data { 0..=9 => Some(Level { pct: (data * 10 + 5) as u8, charging: true }), 10 | 11 => Some(Level { pct: 100, charging: true }), _ => None }
    } else {
        Some(Level { pct: ((data * 100 / 8).min(100)) as u8, charging: false })
    }
}

/// XInput's four steps as a percentage (empty 5, low 15, medium 50, full 100) with the kind of battery:
/// 0 none, 1 wired, 2 alkaline, 3 rechargeable, 255 unknown.
pub fn xinput_level(kind: u8, level: u8) -> Option<(Option<u8>, bool)> {
    match kind {
        0 => None,
        1 => Some((None, true)),
        _ => Some((Some(match level { 0 => 5, 1 => 15, 2 => 50, _ => 100 }), false)),
    }
}

/// One entry of `/sys/class/power_supply`: a controller's battery, or none (the PC's own battery, a
/// mouse, a mains plug).
#[cfg_attr(windows, allow(dead_code))]
pub fn sysfs_entry(name: &str, kind: &str, scope: &str, capacity: &str, status: &str, model: &str) -> Option<PadBattery> {
    if kind.trim() != "Battery" || scope.trim() != "Device" { return None }
    let pct = capacity.trim().parse::<u8>().ok().filter(|p| *p <= 100)?;
    let lower = format!("{name} {model}").to_ascii_lowercase();
    // devices that are not game controllers (headsets, mice, keyboards) have this scope too
    let pad = ["controller", "gamepad", "dualsense", "dualshock", "xbox", "wireless controller", "joy-con", "pro controller", "playstation", "sony", "xpadneo", "xone", "8bitdo", "ps-"].iter().any(|k| lower.contains(k));
    if !pad || ["mouse", "keyboard", "headset", "headphone"].iter().any(|k| lower.contains(k)) { return None }
    let nice = model.trim();
    Some(PadBattery { id: format!("sys:{name}"), name: if nice.is_empty() { "Controller".into() } else { nice.into() }, pct: Some(pct), charging: matches!(status.trim(), "Charging"), wired: false })
}

#[cfg(not(windows))]
fn sysfs() -> Vec<PadBattery> {
    let Ok(dir) = std::fs::read_dir("/sys/class/power_supply") else { return vec![] };
    let mut out = vec![];
    for e in dir.flatten() {
        let p = e.path();
        let get = |f: &str| std::fs::read_to_string(p.join(f)).unwrap_or_default();
        if let Some(b) = sysfs_entry(&e.file_name().to_string_lossy(), &get("type"), &get("scope"), &get("capacity"), &get("status"), &get("model_name")) { out.push(b) }
    }
    out
}

#[cfg(windows)]
fn xinput() -> Vec<PadBattery> {
    use windows_sys::Win32::UI::Input::XboxController::{XInputGetBatteryInformation, XInputGetState, XINPUT_BATTERY_INFORMATION, XINPUT_STATE};
    let mut out = vec![];
    for i in 0..4u32 {
        let mut s: XINPUT_STATE = unsafe { std::mem::zeroed() };
        if unsafe { XInputGetState(i, &mut s) } != 0 { continue }
        let mut b = XINPUT_BATTERY_INFORMATION { BatteryType: 0, BatteryLevel: 0 };
        if unsafe { XInputGetBatteryInformation(i, 0, &mut b) } != 0 { continue }
        let Some((pct, wired)) = xinput_level(b.BatteryType, b.BatteryLevel) else { continue };
        out.push(PadBattery { id: format!("xi:{i}"), name: format!("Xbox controller {}", i + 1), pct, charging: false, wired });
    }
    out
}

/// The PlayStation controller `pad.rs` is reading, with when it last said so.
static HID: Mutex<Option<(Instant, PadBattery)>> = Mutex::new(None);
pub fn set_hid(name: &str, l: Option<Level>) {
    if let Ok(mut g) = HID.lock() { *g = l.map(|l| (Instant::now(), PadBattery { id: "hid".into(), name: name.into(), pct: Some(l.pct), charging: l.charging, wired: false })) }
}
static LAST: Mutex<Vec<PadBattery>> = Mutex::new(Vec::new());

fn collect() -> Vec<PadBattery> {
    let mut v: Vec<PadBattery> = vec![];
    #[cfg(windows)]
    v.extend(xinput());
    #[cfg(not(windows))]
    v.extend(sysfs());
    // on Linux the kernel already lists a PlayStation controller; the direct reading only fills in where it does not
    if let Some((at, b)) = HID.lock().ok().and_then(|g| g.clone()) {
        if at.elapsed() < Duration::from_secs(20) && !(cfg!(not(windows)) && !v.is_empty()) { v.push(b) }
    }
    v
}

#[tauri::command(async)]
pub fn pad_batteries() -> Vec<PadBattery> { LAST.lock().map(|l| l.clone()).unwrap_or_default() }

/// Remembers per pad which warnings were said, so each comes once: at about 20 percent, and again at
/// about 10. A pad that charges or climbs back above 25 percent may warn again next time.
#[derive(Default)]
pub struct Warner { seen: Vec<(String, bool, bool)> }

impl Warner {
    pub fn check(&mut self, b: &PadBattery) -> Option<Warn> {
        if b.wired { return None }
        let pct = b.pct?;
        let i = self.seen.iter().position(|s| s.0 == b.id).unwrap_or_else(|| { self.seen.push((b.id.clone(), false, false)); self.seen.len() - 1 });
        let (_, w20, w10) = &mut self.seen[i];
        if b.charging || pct > 25 { *w20 = false; *w10 = false; return None }
        let level = if pct <= 10 && !*w10 { *w10 = true; *w20 = true; 10 } else if pct <= 20 && !*w20 && pct > 10 { *w20 = true; 20 } else { return None };
        Some(Warn { id: b.id.clone(), name: b.name.clone(), pct, level })
    }
    pub fn forget_missing(&mut self, now: &[PadBattery]) { self.seen.retain(|s| now.iter().any(|b| b.id == s.0)) }
}

pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let mut warner = Warner::default();
        loop {
            let now = collect();
            if now != *LAST.lock().unwrap() {
                *LAST.lock().unwrap() = now.clone();
                let _ = app.emit("pad-battery", &now);
            }
            for b in &now { if let Some(w) = warner.check(b) { let _ = app.emit("pad-battery-warn", &w); } }
            warner.forget_missing(&now);
            std::thread::sleep(Duration::from_secs(6));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b(id: &str, pct: u8, charging: bool) -> PadBattery { PadBattery { id: id.into(), name: "Pad".into(), pct: Some(pct), charging, wired: false } }

    #[test]
    fn dualsense_status_byte() {
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        r[53] = 0x07;
        assert_eq!(ds5_level(false, &r), Some(Level { pct: 75, charging: false }));
        r[53] = 0x10 | 0x03;
        assert_eq!(ds5_level(false, &r), Some(Level { pct: 35, charging: true }));
        r[53] = 0x20 | 0x0A;
        assert_eq!(ds5_level(false, &r), Some(Level { pct: 100, charging: true }));
        // ten steps is a full battery, never more than 100
        r[53] = 0x0A;
        assert_eq!(ds5_level(false, &r).unwrap().pct, 100);
        // an error state tells nothing
        r[53] = 0xA0;
        assert_eq!(ds5_level(false, &r), None);
        // Bluetooth: the status is one byte later and the report starts with 0x31
        let mut t = vec![0u8; 78];
        t[0] = 0x31;
        t[54] = 0x01;
        assert_eq!(ds5_level(true, &t), Some(Level { pct: 15, charging: false }));
        assert_eq!(ds5_level(true, &r), None);
        assert_eq!(ds5_level(false, &[1; 10]), None);
    }

    #[test]
    fn dualshock4_status_byte() {
        let mut r = vec![0u8; 64];
        r[0] = 0x01;
        r[30] = 0x04;
        assert_eq!(ds4_level(false, &r), Some(Level { pct: 50, charging: false }));
        r[30] = 0x08;
        assert_eq!(ds4_level(false, &r).unwrap().pct, 100);
        r[30] = 0x10 | 0x02;
        assert_eq!(ds4_level(false, &r), Some(Level { pct: 25, charging: true }));
        r[30] = 0x10 | 0x0B;
        assert_eq!(ds4_level(false, &r), Some(Level { pct: 100, charging: true }));
        let mut t = vec![0u8; 78];
        t[0] = 0x11;
        t[32] = 0x02;
        assert_eq!(ds4_level(true, &t).unwrap().pct, 25);
    }

    #[test]
    fn xbox_steps() {
        assert_eq!(xinput_level(0, 0), None);
        assert_eq!(xinput_level(1, 3), Some((None, true)));
        assert_eq!(xinput_level(3, 0), Some((Some(5), false)));
        assert_eq!(xinput_level(2, 1), Some((Some(15), false)));
        assert_eq!(xinput_level(255, 2), Some((Some(50), false)));
        assert_eq!(xinput_level(3, 3), Some((Some(100), false)));
    }

    #[test]
    fn linux_power_supply_entries() {
        let pad = sysfs_entry("ps-controller-battery-e8:47", "Battery\n", "Device\n", "42\n", "Discharging\n", "DualSense Wireless Controller\n").unwrap();
        assert_eq!((pad.pct, pad.charging, pad.name.as_str()), (Some(42), false, "DualSense Wireless Controller"));
        assert!(sysfs_entry("sony_controller_battery_1", "Battery", "Device", "9", "Charging", "").unwrap().charging);
        // the PC's own battery (scope System), a mouse and a mains plug are not controllers
        assert!(sysfs_entry("BAT0", "Battery", "System", "80", "Discharging", "").is_none());
        assert!(sysfs_entry("hidpp_battery_0", "Battery", "Device", "80", "Discharging", "Logitech Mouse").is_none());
        assert!(sysfs_entry("AC", "Mains", "System", "", "", "").is_none());
        assert!(sysfs_entry("ps-controller-battery-1", "Battery", "Device", "abc", "", "").is_none());
    }

    #[test]
    fn warns_once_at_twenty_and_once_at_ten() {
        let mut w = Warner::default();
        assert!(w.check(&b("a", 80, false)).is_none());
        assert!(w.check(&b("a", 21, false)).is_none());
        assert_eq!(w.check(&b("a", 20, false)).map(|x| x.level), Some(20));
        assert!(w.check(&b("a", 19, false)).is_none(), "only once");
        assert!(w.check(&b("a", 11, false)).is_none());
        assert_eq!(w.check(&b("a", 10, false)).map(|x| x.level), Some(10));
        assert!(w.check(&b("a", 5, false)).is_none(), "only once");
        // charging resets, so the next time warns again
        assert!(w.check(&b("a", 40, true)).is_none());
        assert_eq!(w.check(&b("a", 18, false)).map(|x| x.level), Some(20));
    }

    #[test]
    fn a_pad_found_already_low_warns_once_and_wired_never() {
        let mut w = Warner::default();
        assert_eq!(w.check(&b("a", 6, false)).map(|x| x.level), Some(10));
        assert!(w.check(&b("a", 6, false)).is_none());
        assert!(w.check(&b("a", 15, false)).is_none(), "the ten percent warning also counted as the twenty one");
        // the Xbox steps: low (15) warns at twenty, empty (5) at ten
        let mut x = Warner::default();
        assert_eq!(x.check(&b("x", 15, false)).map(|x| x.level), Some(20));
        assert_eq!(x.check(&b("x", 5, false)).map(|x| x.level), Some(10));
        let wired = PadBattery { id: "w".into(), name: "W".into(), pct: None, charging: false, wired: true };
        assert!(Warner::default().check(&wired).is_none());
        // two pads are tracked apart
        let mut t = Warner::default();
        assert!(t.check(&b("one", 15, false)).is_some());
        assert!(t.check(&b("two", 15, false)).is_some());
    }
}
