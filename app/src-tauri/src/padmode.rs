//! What Obsydyn may read from and write to a PlayStation controller, and the repair for a pad that was
//! switched by mistake.
//!
//! Over Bluetooth a DualSense or DualShock 4 starts with the short input report 0x01. It switches to the
//! enhanced report (0x31 / 0x11) as soon as a feature report (0x05 / 0x02) is read or an output report is
//! written, and software cannot switch it back; only a new connection does. A game that reads the pad
//! through DirectInput or plain HID then gets no input (SDL documents the same trap behind
//! SDL_HINT_JOYSTICK_ENHANCED_REPORTS and leaves enhanced reports off by default for that reason).
//! So over Bluetooth Obsydyn stays in the short report unless the person turns on "Full controller
//! features over Bluetooth", or the pad already was in the enhanced report when Obsydyn found it.
//! The decision is one pure function, `allowed`, with tests.
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Op {
    /// reading a feature report (0x05, 0x02 and any other): switches a Bluetooth pad
    Feature,
    /// light bar, player lights, mute light, trigger effects: output reports
    Look,
    /// rumble: an output report
    Rumble,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub struct Ctx {
    pub bt: bool,
    /// the pad's own reports are the enhanced ones (it was switched before, or by us)
    pub enhanced: bool,
    /// the setting "Full controller features over Bluetooth"
    pub full: bool,
    /// a game is starting or running
    pub game: bool,
    /// Obsydyn's window is the one in front
    pub front: bool,
}

/// Whether `op` may be done to the pad right now.
pub fn allowed(op: Op, c: &Ctx) -> bool {
    // USB has one report shape: nothing to protect
    if !c.bt { return true }
    let may = c.full || c.enhanced;
    match op {
        Op::Feature => c.full && !c.game,
        Op::Look => may && !c.game && c.front,
        // the person's opt-in includes the game's rumble passing through the remapper; a pad that was
        // enhanced before we came gets nothing written while a game runs
        Op::Rumble => if c.game { c.full } else { may },
    }
}

/// Whether the pad shows the enhanced input report (id and length tell it).
pub fn is_enhanced_report(r: &[u8]) -> bool {
    matches!(r.first(), Some(0x31) if r.len() >= 60) || matches!(r.first(), Some(0x11) if r.len() >= 60)
}

// ------------------------------------------------------------------ shared state

pub static FULL_BT: AtomicBool = AtomicBool::new(false);
pub static GAME_UP: AtomicBool = AtomicBool::new(false);
pub static FRONT: AtomicBool = AtomicBool::new(false);
/// Obsydyn itself wrote to (or read features from) a Bluetooth pad, which leaves it in full mode.
pub static OURS: AtomicBool = AtomicBool::new(false);
static SEEN: Mutex<Seen> = Mutex::new(Seen { bt: false, enhanced: false, addr: String::new() });

#[derive(Default)]
struct Seen { bt: bool, enhanced: bool, addr: String }

/// The pad the reader has open now (`None`: no pad).
pub fn set_seen(pad: Option<(bool, bool, String)>) {
    if let Ok(mut s) = SEEN.lock() {
        match pad { Some((bt, enhanced, addr)) => { s.bt = bt; s.enhanced = enhanced; s.addr = addr } None => *s = Seen::default() }
    }
}

#[derive(Serialize, Default, Clone, PartialEq, Debug)]
pub struct BtStatus {
    /// a PlayStation controller is connected over Bluetooth
    pub bt: bool,
    /// it sends the enhanced report: games that use plain HID may not see it
    pub enhanced: bool,
    /// the setting is on
    pub full: bool,
    /// its address is known, so Obsydyn can disconnect it
    pub known: bool,
    /// Obsydyn itself put it into full mode
    pub ours: bool,
    /// Linux: a controller is there, but may not be opened
    pub locked: bool,
}

#[tauri::command(async)]
pub fn pad_bt_status() -> BtStatus {
    let s = SEEN.lock().map(|s| (s.bt, s.enhanced, !s.addr.is_empty())).unwrap_or_default();
    #[cfg(target_os = "linux")]
    let locked = crate::linuxpad::locked();
    #[cfg(not(target_os = "linux"))]
    let locked = false;
    BtStatus { locked, bt: s.0, enhanced: s.0 && s.1, full: FULL_BT.load(Ordering::Relaxed), known: s.2, ours: OURS.load(Ordering::Relaxed) }
}

/// A game starts or ends (any way it started, also one Obsydyn only noticed).
#[tauri::command(async)]
pub fn pad_game_state(running: bool) { if !running { crate::steampad::release() } crate::pad::game_state(running) }

// ------------------------------------------------------------------ the address

/// A Bluetooth address from a HID serial number ("88034c0e5a12", "88:03:4C:0E:5A:12") as 12 hex digits.
pub fn addr_digits(s: &str) -> Option<String> {
    let d: String = s.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    (d.len() == 12 && s.chars().all(|c| c.is_ascii_hexdigit() || c == ':' || c == '-')).then(|| d.to_ascii_lowercase())
}

pub fn addr_colons(d: &str) -> String { d.as_bytes().chunks(2).map(|p| String::from_utf8_lossy(p).to_ascii_uppercase()).collect::<Vec<_>>().join(":") }

// ------------------------------------------------------------------ the repair

/// Disconnects the Bluetooth pad (never unpairs it). The person then presses the PS button and the pad
/// comes back in the short report.
#[tauri::command(async)]
pub fn pad_bt_reset() -> Result<String, String> {
    let digits = SEEN.lock().map(|s| s.addr.clone()).unwrap_or_default();
    let hold = || "If that did not work, hold the PS button for 10 seconds until the light goes out, then press it once.".to_string();
    if digits.is_empty() { return Err(hold()) }
    // let go of the pad first, and stay away from it until it is back
    crate::pad::release_for_reset();
    disconnect(&digits).map(|_| "Controller disconnected. Press the PS button to connect it again.".to_string()).map_err(|_| hold())
}

#[cfg(windows)]
fn disconnect(digits: &str) -> Result<(), ()> {
    use windows_sys::Win32::Devices::Bluetooth::{BluetoothFindFirstRadio, BluetoothFindNextRadio, BluetoothFindRadioClose, BLUETOOTH_FIND_RADIO_PARAMS};
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::IO::DeviceIoControl;
    // IOCTL_BTH_DISCONNECT_DEVICE: CTL_CODE(FILE_DEVICE_BLUETOOTH 0x41, 3, METHOD_BUFFERED, FILE_ANY_ACCESS)
    const IOCTL_BTH_DISCONNECT_DEVICE: u32 = 0x0041_000C;
    let addr = u64::from_str_radix(digits, 16).map_err(|_| ())?;
    let mut done = false;
    unsafe {
        let p = BLUETOOTH_FIND_RADIO_PARAMS { dwSize: std::mem::size_of::<BLUETOOTH_FIND_RADIO_PARAMS>() as u32 };
        let mut radio: HANDLE = std::ptr::null_mut();
        let find = BluetoothFindFirstRadio(&p, &mut radio);
        if find.is_null() { return Err(()) }
        loop {
            let mut ret = 0u32;
            if DeviceIoControl(radio, IOCTL_BTH_DISCONNECT_DEVICE, &addr as *const u64 as *const _, 8, std::ptr::null_mut(), 0, &mut ret, std::ptr::null_mut()) != 0 { done = true }
            CloseHandle(radio);
            if done || BluetoothFindNextRadio(find, &mut radio) == 0 { break }
        }
        BluetoothFindRadioClose(find);
    }
    if done { Ok(()) } else { Err(()) }
}

#[cfg(not(windows))]
fn disconnect(digits: &str) -> Result<(), ()> { crate::btctl::disconnect(&addr_colons(digits)).map_err(|_| ()) }

#[cfg(test)]
mod tests {
    use super::*;

    fn ctx(bt: bool, enhanced: bool, full: bool, game: bool, front: bool) -> Ctx { Ctx { bt, enhanced, full, game, front } }
    const ALL: [Op; 3] = [Op::Feature, Op::Look, Op::Rumble];

    #[test]
    fn bluetooth_in_the_short_report_gets_nothing_by_default() {
        for front in [false, true] {
            for game in [false, true] {
                for op in ALL { assert!(!allowed(op, &ctx(true, false, false, game, front)), "{op:?} front {front} game {game}") }
            }
        }
    }

    #[test]
    fn usb_keeps_everything() {
        for game in [false, true] { for op in ALL { assert!(allowed(op, &ctx(false, false, false, game, false))) } }
    }

    #[test]
    fn the_setting_unlocks_the_features_but_not_while_a_game_starts() {
        assert!(allowed(Op::Feature, &ctx(true, false, true, false, true)));
        assert!(allowed(Op::Look, &ctx(true, false, true, false, true)));
        assert!(allowed(Op::Rumble, &ctx(true, false, true, false, false)));
        // a game: no feature read, no light, but the game's rumble may pass through the remapper
        assert!(!allowed(Op::Feature, &ctx(true, false, true, true, true)));
        assert!(!allowed(Op::Look, &ctx(true, false, true, true, true)));
        assert!(allowed(Op::Rumble, &ctx(true, false, true, true, false)));
        // behind another window nothing is lit
        assert!(!allowed(Op::Look, &ctx(true, false, true, false, false)));
    }

    #[test]
    fn a_pad_that_was_already_enhanced_may_be_used_but_never_during_a_game() {
        assert!(!allowed(Op::Feature, &ctx(true, true, false, false, true)), "no reason to read features");
        assert!(allowed(Op::Look, &ctx(true, true, false, false, true)));
        assert!(allowed(Op::Rumble, &ctx(true, true, false, false, true)));
        for op in ALL { assert!(!allowed(op, &ctx(true, true, false, true, true)), "{op:?} during a game") }
    }

    #[test]
    fn tells_the_enhanced_reports() {
        assert!(is_enhanced_report(&[0x31; 78]));
        assert!(is_enhanced_report(&[0x11; 78]));
        assert!(!is_enhanced_report(&[0x01; 78]));
        assert!(!is_enhanced_report(&[0x01; 10]));
        assert!(!is_enhanced_report(&[]));
    }

    #[test]
    fn reads_addresses() {
        assert_eq!(addr_digits("88034C0E5A12").as_deref(), Some("88034c0e5a12"));
        assert_eq!(addr_digits("88:03:4c:0e:5a:12").as_deref(), Some("88034c0e5a12"));
        assert_eq!(addr_digits("0000"), None);
        assert_eq!(addr_digits("not an address"), None);
        assert_eq!(addr_colons("88034c0e5a12"), "88:03:4C:0E:5A:12");
    }
}
