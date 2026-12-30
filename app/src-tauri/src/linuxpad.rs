//! Linux: Obsydyn's own translated controller, the counterpart of the ViGEmBus feeder in `remap.rs`, plus the
//! other things made through /dev/uinput: a phone's pad, and the mouse and keyboard of `cursor.rs`.
//!
//! A virtual Xbox 360 pad is made and fed from the PlayStation pad's own reports (hidraw, read only) or from an
//! Xbox or other standard pad's event node (read, and grabbed while the game plays). The real pad is kept from the game two ways: its evdev node is grabbed (the kernel lets go by
//! itself when Obsydyn ends, however it ends), and the started game is told to ignore it (SDL's and Proton's
//! own variables). Nothing is installed, no rule is written, no root is asked for. Everything that decides
//! something is a plain function, tested on every system; only the device calls are Linux's.
use crate::remap::XState;

// ------------------------------------------------------------------ kernel numbers (linux/input.h, uinput.h)

/// `_IOC` as asm-generic/ioctl.h has it (x86-64 and arm64).
const fn ioc(dir: u32, ty: u8, nr: u8, size: usize) -> u32 { (dir << 30) | ((size as u32) << 16) | ((ty as u32) << 8) | nr as u32 }
const fn iow(nr: u8, size: usize) -> u32 { ioc(1, b'U', nr, size) }

pub const UI_DEV_CREATE: u32 = ioc(0, b'U', 1, 0);
pub const UI_DEV_DESTROY: u32 = ioc(0, b'U', 2, 0);
pub const UI_DEV_SETUP: u32 = iow(3, std::mem::size_of::<UinputSetup>());
pub const UI_ABS_SETUP: u32 = iow(4, std::mem::size_of::<UinputAbsSetup>());
pub const UI_SET_EVBIT: u32 = iow(100, 4);
pub const UI_SET_KEYBIT: u32 = iow(101, 4);
pub const UI_SET_ABSBIT: u32 = iow(103, 4);
pub const UI_SET_FFBIT: u32 = iow(107, 4);
pub const UI_BEGIN_FF_UPLOAD: u32 = ioc(3, b'U', 200, std::mem::size_of::<FfUpload>());
pub const UI_END_FF_UPLOAD: u32 = iow(201, std::mem::size_of::<FfUpload>());
pub const UI_BEGIN_FF_ERASE: u32 = ioc(3, b'U', 202, std::mem::size_of::<FfErase>());
pub const UI_END_FF_ERASE: u32 = iow(203, std::mem::size_of::<FfErase>());
pub const EVIOCGRAB: u32 = ioc(1, b'E', 0x90, 4);
pub const UI_SET_RELBIT: u32 = iow(102, 4);
pub const EVIOCSFF: u32 = ioc(1, b'E', 0x80, std::mem::size_of::<FfEffect>());
/// Which keys are down now, as a bit field of `KEY_BYTES`.
pub const KEY_BYTES: usize = 96;
pub const EVIOCGKEY: u32 = ioc(2, b'E', 0x18, KEY_BYTES);
pub const fn eviocgabs(axis: u16) -> u32 { ioc(2, b'E', 0x40 + axis as u8, std::mem::size_of::<AbsInfo>()) }

#[repr(C)]
#[derive(Clone, Copy)]
pub struct InputId { pub bustype: u16, pub vendor: u16, pub product: u16, pub version: u16 }
#[repr(C)]
#[derive(Clone, Copy)]
pub struct UinputSetup { pub id: InputId, pub name: [u8; 80], pub ff_effects_max: u32 }
#[repr(C)]
#[derive(Clone, Copy)]
pub struct AbsInfo { pub value: i32, pub minimum: i32, pub maximum: i32, pub fuzz: i32, pub flat: i32, pub resolution: i32 }
#[repr(C)]
#[derive(Clone, Copy)]
pub struct UinputAbsSetup { pub code: u16, pub absinfo: AbsInfo }
/// `struct ff_effect`: the union holds a pointer in one of its members, so it is 8 byte aligned and 32 long.
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct FfEffect { pub kind: u16, pub id: i16, pub direction: u16, pub trigger: [u16; 2], pub replay_length: u16, pub replay_delay: u16, pub u: [u64; 4] }
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct FfUpload { pub request_id: u32, pub retval: i32, pub effect: FfEffect, pub old: FfEffect }
#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct FfErase { pub request_id: u32, pub retval: i32, pub effect_id: u32 }

impl FfEffect {
    /// (strong, weak) of a rumble effect: the union's first two u16.
    pub fn rumble(&self) -> (u16, u16) { (self.u[0] as u16, (self.u[0] >> 16) as u16) }
}

pub const EV_SYN: u16 = 0;
pub const EV_KEY: u16 = 1;
pub const EV_ABS: u16 = 3;
pub const EV_FF: u16 = 0x15;
pub const EV_UINPUT: u16 = 0x0101;
pub const UI_FF_UPLOAD: u16 = 1;
pub const UI_FF_ERASE: u16 = 2;
pub const FF_RUMBLE: u16 = 0x50;

pub const BTN_SOUTH: u16 = 0x130;
/// Listed on the virtual pad but never pressed: the PS button is Obsydyn's. Without it SDL, which numbers
/// buttons in the order of their codes, would read every button after it one off.
pub const BTN_MODE: u16 = 0x13c;
/// XInput's bit and the code the xpad driver sends for the same button (its X is BTN_X, 0x133).
pub const BUTTONS: [(u16, u16); 10] = [
    (0x1000, 0x130), (0x2000, 0x131), (0x4000, 0x133), (0x8000, 0x134), (0x0100, 0x136), (0x0200, 0x137),
    (0x0020, 0x13a), (0x0010, 0x13b), (0x0040, 0x13d), (0x0080, 0x13e),
];
pub const ABS_X: u16 = 0;
pub const ABS_Y: u16 = 1;
pub const ABS_Z: u16 = 2;
pub const ABS_RX: u16 = 3;
pub const ABS_RY: u16 = 4;
pub const ABS_RZ: u16 = 5;
pub const ABS_HAT0X: u16 = 16;
pub const ABS_HAT0Y: u16 = 17;
/// Axis, lowest, highest, fuzz, flat: what xpad sets for a wired Xbox 360 pad.
pub const AXES: [(u16, i32, i32, i32, i32); 8] = [
    (ABS_X, -32768, 32767, 16, 128), (ABS_Y, -32768, 32767, 16, 128), (ABS_RX, -32768, 32767, 16, 128), (ABS_RY, -32768, 32767, 16, 128),
    (ABS_Z, 0, 255, 0, 0), (ABS_RZ, 0, 255, 0, 0), (ABS_HAT0X, -1, 1, 0, 0), (ABS_HAT0Y, -1, 1, 0, 0),
];
pub const NAME: &str = "Microsoft X-Box 360 pad";
pub const ID: InputId = InputId { bustype: 3, vendor: 0x045e, product: 0x028e, version: 0x0114 };

pub fn setup() -> UinputSetup {
    let mut name = [0u8; 80];
    name[..NAME.len()].copy_from_slice(NAME.as_bytes());
    UinputSetup { id: ID, name, ff_effects_max: 16 }
}

// ------------------------------------------------------------------ state -> events

/// (type, code, value) of everything that differs from `prev`, ended by a SYN report. Empty: nothing changed.
/// The Guide button is not in `XState`, so it can never be sent.
pub fn events(prev: &XState, new: &XState) -> Vec<(u16, u16, i32)> {
    let mut out = vec![];
    for (bit, code) in BUTTONS {
        if (prev.buttons ^ new.buttons) & bit != 0 { out.push((EV_KEY, code, (new.buttons & bit != 0) as i32)) }
    }
    // evdev's Y grows downwards, XInput's upwards (xpad turns it over the same way)
    let axes = |s: &XState| {
        let b = |bit: u16| (s.buttons & bit != 0) as i32;
        [(ABS_X, s.lx as i32), (ABS_Y, (-(s.ly as i32)).min(32767)), (ABS_RX, s.rx as i32), (ABS_RY, (-(s.ry as i32)).min(32767)),
         (ABS_Z, s.lt as i32), (ABS_RZ, s.rt as i32), (ABS_HAT0X, b(0x0008) - b(0x0004)), (ABS_HAT0Y, b(0x0002) - b(0x0001))]
    };
    for (o, n) in axes(prev).iter().zip(axes(new)) { if o.1 != n.1 { out.push((EV_ABS, n.0, n.1)) } }
    if !out.is_empty() { out.push((EV_SYN, 0, 0)) }
    out
}

/// One `struct input_event` of a 64-bit system; the kernel stamps the time itself.
pub fn event_bytes(e: (u16, u16, i32)) -> [u8; 24] {
    let mut b = [0u8; 24];
    b[16..18].copy_from_slice(&e.0.to_le_bytes());
    b[18..20].copy_from_slice(&e.1.to_le_bytes());
    b[20..24].copy_from_slice(&e.2.to_le_bytes());
    b
}

// ------------------------------------------------------------------ the phone's mouse and keyboard

pub const DESK_NAME: &str = "Obsydyn phone mouse and keyboard";
pub const EV_REL: u16 = 2;
pub const REL_X: u16 = 0;
pub const REL_Y: u16 = 1;
pub const REL_HWHEEL: u16 = 6;
pub const REL_WHEEL: u16 = 8;
pub const REL_WHEEL_HI_RES: u16 = 11;
pub const REL_HWHEEL_HI_RES: u16 = 12;
pub const RELS: [u16; 6] = [REL_X, REL_Y, REL_HWHEEL, REL_WHEEL, REL_WHEEL_HI_RES, REL_HWHEEL_HI_RES];
pub const BTN_LEFT: u16 = 0x110;
pub const BTN_RIGHT: u16 = 0x111;
pub const BTN_MIDDLE: u16 = 0x112;
/// Every key the desk device has: the mouse buttons, then Escape, Backspace, Tab, Enter, Space and the arrows.
pub const DESK_KEYS: [u16; 12] = [BTN_LEFT, BTN_RIGHT, BTN_MIDDLE, 1, 14, 15, 28, 57, 103, 105, 106, 108];

/// The kernel key behind a name of the phone's remote (as `cursor::vk` has it for Windows).
pub fn key_code(name: &str) -> Option<u16> {
    Some(match name { "up" => 103, "down" => 108, "left" => 105, "right" => 106, "a" | "enter" => 28, "b" | "escape" => 1, "backspace" => 14, "tab" => 15, _ => return None })
}

fn closed(mut v: Vec<(u16, u16, i32)>) -> Vec<(u16, u16, i32)> {
    if !v.is_empty() { v.push((EV_SYN, 0, 0)) }
    v
}

pub fn move_events(dx: i32, dy: i32) -> Vec<(u16, u16, i32)> {
    closed([(REL_X, dx), (REL_Y, dy)].iter().filter(|a| a.1 != 0).map(|a| (EV_REL, a.0, a.1)).collect())
}

pub fn button_events(code: u16, down: bool) -> Vec<(u16, u16, i32)> { closed(vec![(EV_KEY, code, down as i32)]) }

/// A key pressed and let go.
pub fn tap_events(code: u16) -> Vec<(u16, u16, i32)> { [button_events(code, true), button_events(code, false)].concat() }

/// The wheel in Windows' units (120 is a notch, plus is up and right). The fine value goes out as it is; the
/// whole notches, for programs that only know those, are counted up beside it.
#[derive(Default)]
pub struct Wheel { x: i32, y: i32 }

impl Wheel {
    pub fn events(&mut self, x: i32, y: i32) -> Vec<(u16, u16, i32)> {
        let mut v = vec![];
        for (fine, coarse, d, acc) in [(REL_WHEEL_HI_RES, REL_WHEEL, y, &mut self.y), (REL_HWHEEL_HI_RES, REL_HWHEEL, x, &mut self.x)] {
            if d == 0 { continue }
            v.push((EV_REL, fine, d));
            *acc += d;
            if *acc / 120 != 0 { v.push((EV_REL, coarse, *acc / 120)); *acc %= 120; }
        }
        closed(v)
    }
}

/// The program that types characters in the desktop's own layout, when one is there: wtype on Wayland (only
/// where the desktop takes a virtual keyboard), xdotool in an X11 session (on Wayland it would reach old
/// X programs only). ydotool is not used: it presses the keys of a US keyboard, whatever the layout is.
pub fn typer_for(wtype: bool, xdotool: bool, wayland: bool, x11: bool) -> Option<&'static str> {
    if wayland && wtype { Some("wtype") } else if x11 && !wayland && xdotool { Some("xdotool") } else { None }
}

/// The runs of the typing program for "delete `bs` characters, then type `s`": arguments only, no shell.
pub fn type_runs(tool: &str, bs: usize, s: &str) -> Vec<Vec<String>> {
    let v = |a: &[&str]| a.iter().map(|x| x.to_string()).collect::<Vec<_>>();
    let wtype = tool == "wtype";
    let mut runs = vec![];
    if bs > 0 {
        runs.push(if wtype { (0..bs).flat_map(|_| v(&["-k", "BackSpace"])).collect() }
            else { v(&["key", "--clearmodifiers"]).into_iter().chain(vec!["BackSpace".to_string(); bs]).collect() });
    }
    for (i, line) in s.split('\n').enumerate() {
        if i > 0 { runs.push(if wtype { v(&["-k", "Return"]) } else { v(&["key", "--clearmodifiers", "Return"]) }) }
        // after "--" everything is text, also what starts with a dash
        if !line.is_empty() { runs.push(if wtype { v(&["--", line]) } else { v(&["type", "--clearmodifiers", "--", line]) }) }
    }
    runs
}

/// Whether the desktop moves the pointer with a PlayStation touchpad by itself: the pad has its own event node
/// (no gamepad buttons, but BTN_TOUCH) and no rule tells libinput to leave it (`udev`: the node's udev data).
pub fn system_touchpad(vendor: &str, keys: &str, udev: &str) -> bool {
    u16::from_str_radix(vendor.trim(), 16) == Ok(SONY) && has_key(keys, 0x14a) && !has_key(keys, BTN_SOUTH) && !udev.lines().any(|l| l == "E:LIBINPUT_IGNORE_DEVICE=1")
}

// ------------------------------------------------------------------ Xbox and other standard pads

pub const ABS_GAS: u16 = 9;
pub const ABS_BRAKE: u16 = 10;

/// Made by a program through uinput (Obsydyn's own pads, Steam Input's and every other such one). Bluetooth
/// pads are "virtual" too, but under uhid.
pub fn uinput_made(syspath: &str) -> bool { syspath.contains("/devices/virtual/input/") }

/// Which axes a standard pad's right stick and analog triggers are, and how it names its face buttons.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct PadMap { pub rx: u16, pub ry: u16, pub triggers: Option<(u16, u16)>, pub nintendo: bool }

/// From sysfs: an Xbox pad or one that reports like it (not Sony's, those are read over hidraw; not Valve's).
pub fn standard_pad(vendor: &str, keys: &str, abs: &str) -> Option<PadMap> {
    let v = u16::from_str_radix(vendor.trim(), 16).ok()?;
    if v == SONY || v == 0x28de || !has_key(keys, BTN_SOUTH) || !has_key(abs, ABS_X) || !has_key(abs, ABS_Y) { return None }
    // simple USB pads count their buttons through BTN_C and BTN_Z in any order: no telling which is which
    if v != 0x045e && v != 0x057e && (has_key(keys, 0x132) || has_key(keys, 0x135)) { return None }
    if !(has_key(abs, ABS_HAT0X) || has_key(keys, 0x220) || has_key(keys, 0x2c0)) { return None }
    let both = |a: u16, b: u16| has_key(abs, a) && has_key(abs, b);
    let (rx, ry, triggers) = if both(ABS_RX, ABS_RY) { (ABS_RX, ABS_RY, both(ABS_Z, ABS_RZ).then_some((ABS_Z, ABS_RZ))) }
        else if both(ABS_Z, ABS_RZ) { (ABS_Z, ABS_RZ, both(ABS_BRAKE, ABS_GAS).then_some((ABS_BRAKE, ABS_GAS))) }
        else { return None };
    Some(PadMap { rx, ry, triggers, nintendo: v == 0x057e })
}

/// A standard pad's events turned into XInput's terms. The Guide button has no place in them.
pub struct Reader { map: PadMap, range: [(i32, i32); 18], pub state: XState }

impl Reader {
    pub fn new(map: PadMap) -> Reader { Reader { map, range: [(-32768, 32767); 18], state: XState::default() } }
    pub fn set_range(&mut self, axis: u16, min: i32, max: i32) { if let Some(r) = self.range.get_mut(axis as usize) { *r = (min, max) } }

    pub fn feed(&mut self, kind: u16, code: u16, value: i32) {
        let s = &mut self.state;
        let set = |b: &mut u16, bit: u16, on: bool| if on { *b |= bit } else { *b &= !bit };
        if kind == EV_KEY {
            let down = value != 0;
            // xpad's X (0x133) is the left button; Nintendo's driver calls that code by its place, the top one
            let (north, west) = if self.map.nintendo { (0x8000, 0x4000) } else { (0x4000, 0x8000) };
            let bit = match code {
                0x130 => 0x1000, 0x131 => 0x2000, 0x133 => north, 0x134 => west, 0x136 => 0x0100, 0x137 => 0x0200,
                0x13a => 0x0020, 0x13b => 0x0010, 0x13d => 0x0040, 0x13e => 0x0080,
                0x220 | 0x2c2 => 0x0001, 0x221 | 0x2c3 => 0x0002, 0x222 | 0x2c0 => 0x0004, 0x223 | 0x2c1 => 0x0008,
                0x138 if self.map.triggers.is_none() => { s.lt = if down { 255 } else { 0 }; return }
                0x139 if self.map.triggers.is_none() => { s.rt = if down { 255 } else { 0 }; return }
                _ => return,
            };
            set(&mut s.buttons, bit, down);
        } else if kind == EV_ABS {
            if code == ABS_HAT0X { set(&mut s.buttons, 0x0004, value < 0); set(&mut s.buttons, 0x0008, value > 0); return }
            if code == ABS_HAT0Y { set(&mut s.buttons, 0x0001, value < 0); set(&mut s.buttons, 0x0002, value > 0); return }
            let Some(&(min, max)) = self.range.get(code as usize) else { return };
            if max <= min { return }
            let (at, span) = (value.clamp(min, max) as i64 - min as i64, max as i64 - min as i64);
            let stick = (at * 65534 / span - 32767) as i16;
            let pull = (at * 255 / span) as u8;
            let (lt, rt) = self.map.triggers.map_or((None, None), |t| (Some(t.0), Some(t.1)));
            // evdev's Y grows downwards, XInput's upwards
            if code == ABS_X { s.lx = stick }
            else if code == ABS_Y { s.ly = -stick }
            else if code == self.map.rx { s.rx = stick }
            else if code == self.map.ry { s.ry = -stick }
            else if Some(code) == lt { s.lt = pull }
            else if Some(code) == rt { s.rt = pull }
        }
    }
}

// ------------------------------------------------------------------ which real pads

pub const SONY: u16 = 0x054c;
pub const DS4: [u16; 3] = [0x05c4, 0x09cc, 0x0ba0];
pub const DS5: [u16; 2] = [0x0ce6, 0x0df2];

/// (product, identity) of a PlayStation pad from a hidraw node's `device/uevent`. The identity is the pad's
/// address, which stays through a reconnect and a change between cable and Bluetooth; empty when not told.
pub fn sony_uevent(text: &str) -> Option<(u16, bool, String)> {
    let id = text.lines().find_map(|l| l.strip_prefix("HID_ID="))?;
    let p: Vec<u32> = id.split(':').filter_map(|x| u32::from_str_radix(x.trim(), 16).ok()).collect();
    if p.len() != 3 || p[1] != SONY as u32 || !(DS4.contains(&(p[2] as u16)) || DS5.contains(&(p[2] as u16))) { return None }
    let uniq = text.lines().find_map(|l| l.strip_prefix("HID_UNIQ=")).unwrap_or("").trim().to_ascii_lowercase();
    Some((p[2] as u16, p[0] == 5, uniq))
}

/// Whether a sysfs key bitmap (hexadecimal words, the highest first, 64 bits each) has `code`.
pub fn has_key(bitmap: &str, code: u16) -> bool {
    bitmap.split_whitespace().rev().nth(code as usize / 64)
        .and_then(|w| u64::from_str_radix(w, 16).ok())
        .is_some_and(|w| w & (1 << (code % 64)) != 0)
}

/// An event node that is the buttons-and-sticks part of a PlayStation pad (not its touchpad or motion sensors),
/// from sysfs' `id/vendor`, `id/product` and `capabilities/key`.
pub fn sony_gamepad(vendor: &str, product: &str, keys: &str) -> bool {
    let hex = |t: &str| u16::from_str_radix(t.trim(), 16).unwrap_or(0);
    hex(vendor) == SONY && (DS4.contains(&hex(product)) || DS5.contains(&hex(product))) && has_key(keys, BTN_SOUTH)
}

/// Steam Input's own virtual pad.
pub fn steam_virtual(vendor: &str, product: &str) -> bool { vendor.trim() == "28de" && product.trim() == "11ff" }

// ------------------------------------------------------------------ may it run

pub const NO_UINPUT: &str = "Obsydyn has no access to /dev/uinput, so games see your controller unchanged.";
pub const STEAM_HAS_IT: &str = "Steam already translates your controller here, so Obsydyn does not add a second one.";
pub const NO_PAD: &str = "No controller that Obsydyn can translate was found, so no virtual controller was made.";
pub const NO_READ: &str = "Obsydyn cannot read your controller, so games see it unchanged.";
pub const NOT_STARTED: &str = "The virtual controller could not be started.";

/// Why no virtual pad is made; nothing is changed then. `found`: pads there are to translate, `readable`: those
/// that can be read.
pub fn blocker(uinput: bool, under_steam: bool, steam_pad: bool, found: usize, readable: usize) -> Option<&'static str> {
    if under_steam && steam_pad { return Some(STEAM_HAS_IT) }
    if !uinput { return Some(NO_UINPUT) }
    if found == 0 { return Some(NO_PAD) }
    (readable == 0).then_some(NO_READ)
}

// ------------------------------------------------------------------ what the game is told

const IGNORE: &str = "SDL_GAMECONTROLLER_IGNORE_DEVICES";
const NO_HIDRAW: &str = "PROTON_DISABLE_HIDRAW";

/// Tells the game to leave the real pads (vendor and product each) alone: SDL's own list, which Proton's winebus reads for
/// its hidraw, evdev and SDL sides (ValveSoftware/wine, dlls/winebus.sys), and Proton's hidraw switch. What
/// is in the lists already (the game's own settings in `env`, else `inherited`) stays.
pub fn add_env(env: &mut Vec<(String, String)>, pads: &[(u16, u16)], inherited: &dyn Fn(&str) -> Option<String>) {
    // a real wired Xbox 360 pad has the virtual pad's own numbers: naming them would hide both (it is grabbed)
    let mut ids: Vec<(u16, u16)> = pads.iter().copied().filter(|p| *p != (ID.vendor, ID.product)).collect();
    if ids.is_empty() { return }
    ids.sort_unstable();
    ids.dedup();
    for (key, upper) in [(IGNORE, false), (NO_HIDRAW, true)] {
        let had = env.iter().find(|(k, _)| k == key).map(|(_, v)| v.clone()).or_else(|| inherited(key)).unwrap_or_default();
        // "1" already means every pad
        if upper && had == "1" { continue }
        let mut list: Vec<String> = had.split(',').filter(|s| !s.is_empty()).map(String::from).collect();
        for (v, p) in &ids {
            let one = if upper { format!("0x{v:04X}/0x{p:04X}") } else { format!("0x{v:04x}/0x{p:04x}") };
            if !list.iter().any(|l| l.eq_ignore_ascii_case(&one)) { list.push(one) }
        }
        env.retain(|(k, _)| k != key);
        env.push((key.into(), list.join(",")));
    }
}

/// Before a game starts: the real pads in use are left out, when the translated pad stands.
pub fn launch_env(env: &mut Vec<(String, String)>) {
    #[cfg(target_os = "linux")]
    add_env(env, &device::products(), &|k| std::env::var(k).ok());
    #[cfg(not(target_os = "linux"))]
    let _ = env;
}

#[cfg(target_os = "linux")]
pub use device::{apply, locked, desk_ok, desk_send, feeding, has_system_touchpad, status, uinput_ok, Virtual};

// ------------------------------------------------------------------ the devices

#[cfg(target_os = "linux")]
mod device {
    use super::*;
    use crate::remap::{Layout, Rest, Status};
    use std::collections::HashMap;
    use std::fs::{File, OpenOptions};
    use std::io::{Read, Write};
    use std::os::fd::AsRawFd;
    use std::os::unix::fs::OpenOptionsExt;
    use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex};
    use std::time::{Duration, Instant};

    fn call<T>(f: &File, req: u32, arg: T) -> bool {
        // SAFETY: each request is used with the argument type the kernel headers name for it
        unsafe { libc::ioctl(f.as_raw_fd(), req as _, arg) >= 0 }
    }

    /// Opened close-on-exec (Rust's default): a started game never inherits the pad or a grab.
    fn open_uinput() -> std::io::Result<File> { OpenOptions::new().read(true).write(true).custom_flags(libc::O_NONBLOCK).open("/dev/uinput") }

    pub fn uinput_ok() -> bool { open_uinput().is_ok() }

    /// A controller is there, but this user may not open it (no udev rule for it).
    pub fn locked() -> bool {
        let denied = |path: String, write: bool| OpenOptions::new().read(true).write(write).custom_flags(libc::O_NONBLOCK).open(path).is_err_and(|e| e.kind() == std::io::ErrorKind::PermissionDenied);
        found().iter().any(|f| denied(format!("/dev/{}", f.0), true))
            || std::fs::read_dir("/sys/class/input").into_iter().flatten().flatten().any(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                name.starts_with("event") && has_key(&std::fs::read_to_string(e.path().join("device/capabilities/key")).unwrap_or_default(), BTN_SOUTH) && denied(format!("/dev/input/{name}"), false)
            })
    }

    /// One virtual pad. Closing the file removes it, also when the process dies.
    pub struct Virtual { f: File, sent: XState, effects: HashMap<i16, (u8, u8, u16)>, playing: Option<(i16, Option<Instant>)> }

    impl Virtual {
        pub fn new() -> Option<Virtual> { Virtual::make(true) }

        /// Without rumble: a phone's pad, which has no motor to pass it to (as on Windows).
        pub fn plain() -> Option<Virtual> { Virtual::make(false) }

        fn make(rumble: bool) -> Option<Virtual> {
            let f = open_uinput().ok()?;
            let kinds: &[u16] = if rumble { &[EV_KEY, EV_ABS, EV_FF] } else { &[EV_KEY, EV_ABS] };
            let setup = UinputSetup { ff_effects_max: if rumble { 16 } else { 0 }, ..setup() };
            let ok = kinds.iter().all(|t| call(&f, UI_SET_EVBIT, *t as libc::c_int))
                && BUTTONS.iter().map(|b| b.1).chain([BTN_MODE]).all(|c| call(&f, UI_SET_KEYBIT, c as libc::c_int))
                && AXES.iter().all(|a| call(&f, UI_SET_ABSBIT, a.0 as libc::c_int))
                && (!rumble || call(&f, UI_SET_FFBIT, FF_RUMBLE as libc::c_int))
                && call(&f, UI_DEV_SETUP, &setup as *const UinputSetup)
                && AXES.iter().all(|&(code, minimum, maximum, fuzz, flat)| call(&f, UI_ABS_SETUP, &UinputAbsSetup { code, absinfo: AbsInfo { value: 0, minimum, maximum, fuzz, flat, resolution: 0 } } as *const UinputAbsSetup))
                && call(&f, UI_DEV_CREATE, 0 as libc::c_int);
            ok.then(|| Virtual { f, sent: XState::default(), effects: HashMap::new(), playing: None })
        }

        pub fn update(&mut self, s: &XState) {
            let out: Vec<u8> = events(&self.sent, s).into_iter().flat_map(event_bytes).collect();
            if !out.is_empty() && (&self.f).write_all(&out).is_ok() { self.sent = *s }
        }

        /// Answers the game's rumble requests (an unanswered one would hang the game) and tells what rumbles now.
        pub fn rumble(&mut self) -> (u8, u8) {
            let mut b = [0u8; 24];
            for _ in 0..64 {
                if !matches!((&self.f).read(&mut b), Ok(24)) { break }
                let (kind, code, value) = crate::gamebar_linux::event(&b);
                if kind == EV_UINPUT && code == UI_FF_UPLOAD {
                    let mut u = FfUpload { request_id: value as u32, ..FfUpload::default() };
                    if call(&self.f, UI_BEGIN_FF_UPLOAD, &mut u as *mut FfUpload) {
                        let (strong, weak) = if u.effect.kind == FF_RUMBLE { u.effect.rumble() } else { (0, 0) };
                        self.effects.insert(u.effect.id, ((strong >> 8) as u8, (weak >> 8) as u8, u.effect.replay_length));
                        u.retval = 0;
                        call(&self.f, UI_END_FF_UPLOAD, &u as *const FfUpload);
                    }
                } else if kind == EV_UINPUT && code == UI_FF_ERASE {
                    let mut e = FfErase { request_id: value as u32, ..FfErase::default() };
                    if call(&self.f, UI_BEGIN_FF_ERASE, &mut e as *mut FfErase) {
                        self.effects.remove(&(e.effect_id as i16));
                        e.retval = 0;
                        call(&self.f, UI_END_FF_ERASE, &e as *const FfErase);
                    }
                } else if kind == EV_FF {
                    let id = code as i16;
                    if value > 0 {
                        if let Some(&(_, _, ms)) = self.effects.get(&id) { self.playing = Some((id, (ms > 0).then(|| Instant::now() + Duration::from_millis(ms as u64 * value as u64)))) }
                    } else if self.playing.is_some_and(|p| p.0 == id) { self.playing = None }
                }
            }
            if self.playing.is_some_and(|p| p.1.is_some_and(|t| Instant::now() >= t)) { self.playing = None }
            self.playing.and_then(|p| self.effects.get(&p.0)).map(|e| (e.0, e.1)).unwrap_or_default()
        }
    }

    impl Drop for Virtual { fn drop(&mut self) { call(&self.f, UI_DEV_DESTROY, 0 as libc::c_int); } }

    /// A real pad's reports, on a handle of its own (every reader of a hidraw node gets every report).
    struct Pad { dev: Option<File>, node: String, pid: u16, bt: bool, uniq: String, tried: Instant }

    /// (node, product, Bluetooth, identity) of every PlayStation pad the system has now.
    fn found() -> Vec<(String, u16, bool, String)> {
        let mut out: Vec<_> = std::fs::read_dir("/sys/class/hidraw").into_iter().flatten().flatten().filter_map(|e| {
            let (pid, bt, uniq) = sony_uevent(&std::fs::read_to_string(e.path().join("device/uevent")).ok()?)?;
            let node = e.file_name().to_string_lossy().to_string();
            let uniq = if uniq.is_empty() { node.clone() } else { uniq };
            Some((node, pid, bt, uniq))
        }).collect();
        out.sort();
        out
    }

    /// Read only, unless a pad on a cable also takes its rumble here (nothing is ever written over Bluetooth).
    fn open_node(node: &str, write: bool) -> Option<File> {
        OpenOptions::new().read(true).write(write).custom_flags(libc::O_NONBLOCK).open(format!("/dev/{node}")).ok()
    }

    impl Pad {
        fn open(node: String, pid: u16, bt: bool, uniq: String, first: bool) -> Option<Pad> {
            let dev = open_node(&node, !first && !bt)?;
            Some(Pad { dev: Some(dev), node, pid, bt, uniq, tried: Instant::now() })
        }

        /// The newest state, when a new report came. A pad that went away leaves its virtual pad at rest and is
        /// looked for again by its address (the node's number may change).
        fn read(&mut self, first: bool) -> Option<XState> {
            if self.dev.is_none() {
                if self.tried.elapsed() < Duration::from_secs(1) { return None }
                self.tried = Instant::now();
                let (node, pid, bt, _) = found().into_iter().find(|f| f.3 == self.uniq)?;
                self.dev = open_node(&node, !first && !bt);
                (self.node, self.pid, self.bt) = (node, pid, bt);
            }
            let mut buf = [0u8; 128];
            let mut last = None;
            for _ in 0..32 {
                match self.dev.as_mut()?.read(&mut buf) {
                    Ok(n) if n > 0 => { if let Some(i) = crate::padin::parse(DS5.contains(&self.pid), &buf[..n]) { last = Some(crate::padfeed::state_of(&i)) } }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => break,
                    _ => { self.dev = None; return Some(XState::default()) }
                }
            }
            last
        }

        fn rumble(&self, strong: u8, weak: u8) {
            let kind = if DS5.contains(&self.pid) { crate::pad::Kind::Ds5 } else { crate::pad::Kind::Ds4 };
            if let (false, Some(mut d)) = (self.bt, self.dev.as_ref()) { let _ = d.write_all(&crate::pad::rumble_report(kind, false, 0, crate::pad::scale_rumble(strong), crate::pad::scale_rumble(weak))); }
        }
    }

    /// Grabbed event nodes of the real pads: nothing else gets their events while the file is open.
    #[derive(Default)]
    struct Grabs { held: HashMap<String, File>, failed: bool }

    impl Grabs {
        fn look(&mut self) {
            // a node that is gone (or was, and its number is another device's now) is let go of
            self.held.retain(|_, f| {
                let mut b = [0u8; 24 * 64];
                loop { match f.read(&mut b) { Ok(n) if n > 0 => continue, Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => break true, _ => break false } }
            });
            self.failed = false;
            for e in std::fs::read_dir("/sys/class/input").into_iter().flatten().flatten() {
                let name = e.file_name().to_string_lossy().to_string();
                if !name.starts_with("event") || self.held.contains_key(&name) { continue }
                let read = |f: &str| std::fs::read_to_string(e.path().join("device").join(f)).unwrap_or_default();
                if !sony_gamepad(&read("id/vendor"), &read("id/product"), &read("capabilities/key")) { continue }
                let f = OpenOptions::new().read(true).custom_flags(libc::O_NONBLOCK).open(format!("/dev/input/{name}"));
                match f { Ok(f) if call(&f, EVIOCGRAB, 1 as libc::c_int) => { self.held.insert(name, f); } _ => self.failed = true }
            }
        }
    }

    // -------------------------------------------------------------- Xbox and other standard pads

    struct Found { node: String, ids: (u16, u16), uniq: String, map: PadMap }

    /// Every standard pad the system has now, programs' own pads left out.
    fn found_other() -> Vec<Found> {
        let mut out: Vec<Found> = std::fs::read_dir("/sys/class/input").into_iter().flatten().flatten().filter_map(|e| {
            let node = e.file_name().to_string_lossy().to_string();
            if !node.starts_with("event") || uinput_made(&std::fs::canonicalize(e.path()).ok()?.to_string_lossy()) { return None }
            let read = |f: &str| std::fs::read_to_string(e.path().join("device").join(f)).unwrap_or_default().trim().to_string();
            let map = standard_pad(&read("id/vendor"), &read("capabilities/key"), &read("capabilities/abs"))?;
            let hex = |f: &str| u16::from_str_radix(&read(f), 16).unwrap_or(0);
            let uniq = [read("uniq"), read("phys")].into_iter().find(|s| !s.is_empty()).unwrap_or_else(|| node.clone());
            Some(Found { ids: (hex("id/vendor"), hex("id/product")), node, uniq, map })
        }).collect();
        out.sort_by(|a, b| a.node.cmp(&b.node));
        out
    }

    /// Read and write (rumble goes back through the same node); read only still translates.
    fn open_event(node: &str) -> Option<File> {
        let path = format!("/dev/input/{node}");
        let o = |write: bool| OpenOptions::new().read(true).write(write).custom_flags(libc::O_NONBLOCK).open(&path).ok();
        o(true).or_else(|| o(false))
    }

    /// What is down and where the sticks are right now.
    fn sync(f: &File, r: &mut Reader) {
        for axis in [ABS_X, ABS_Y, ABS_Z, ABS_RX, ABS_RY, ABS_RZ, ABS_GAS, ABS_BRAKE, ABS_HAT0X, ABS_HAT0Y] {
            let mut a = AbsInfo { value: 0, minimum: 0, maximum: 0, fuzz: 0, flat: 0, resolution: 0 };
            if !call(f, eviocgabs(axis), &mut a as *mut AbsInfo) { continue }
            r.set_range(axis, a.minimum, a.maximum);
            r.feed(EV_ABS, axis, a.value);
        }
        let mut keys = [0u8; KEY_BYTES];
        if call(f, EVIOCGKEY, keys.as_mut_ptr()) {
            for code in 0x130..0x2c4u16 { r.feed(EV_KEY, code, (keys[code as usize / 8] >> (code % 8) & 1) as i32) }
        }
    }

    struct Other { f: Option<File>, ids: (u16, u16), uniq: String, reader: Reader, v: Virtual, rest: Rest, grabbed: bool, failed: bool, effect: i16, sent: (u8, u8), guide: Option<(Instant, bool)>, tried: Instant }

    impl Other {
        fn open(n: Found, v: Virtual) -> Option<Other> {
            let f = open_event(&n.node)?;
            let mut reader = Reader::new(n.map);
            sync(&f, &mut reader);
            Some(Other { f: Some(f), ids: n.ids, uniq: n.uniq, reader, v, rest: Rest::default(), grabbed: false, failed: false, effect: -1, sent: (0, 0), guide: None, tried: Instant::now() })
        }

        /// Takes what came in. A pad that went away rests and is looked for again by its identity.
        fn read(&mut self) {
            if self.f.is_none() {
                if self.tried.elapsed() < Duration::from_secs(1) { return }
                self.tried = Instant::now();
                let Some(n) = found_other().into_iter().find(|n| n.uniq == self.uniq && n.ids == self.ids) else { return };
                let Some(f) = open_event(&n.node) else { return };
                sync(&f, &mut self.reader);
                self.f = Some(f);
            }
            let mut b = [0u8; 24];
            for _ in 0..128 {
                let Some(mut f) = self.f.as_ref() else { return };
                match f.read(&mut b) {
                    Ok(24) => {
                        let (kind, code, value) = crate::gamebar_linux::event(&b);
                        if kind == EV_SYN && code == 3 { sync(f, &mut self.reader) }
                        else if kind == EV_KEY && code == BTN_MODE {
                            // grabbed, nobody else hears the Guide button: the bar is opened from here
                            if value == 1 { self.guide = Some((Instant::now(), crate::gamebar::may_toggle(false))) }
                            else if value == 0 { if let Some((t, true)) = self.guide.take() { if t.elapsed() < Duration::from_millis(700) { crate::gamebar::toggle() } } }
                        } else { self.reader.feed(kind, code, value) }
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => return,
                    _ => {
                        (self.f, self.grabbed, self.effect, self.sent) = (None, false, -1, (0, 0));
                        self.reader.state = XState::default();
                        return;
                    }
                }
            }
        }

        /// The real pad is the game's to lose only while the virtual one plays. With the bar open it is let go of,
        /// so that the interface reads it itself; taken again once every button is up, so none stays stuck.
        fn hold(&mut self, resting: bool) {
            let Some(f) = self.f.as_ref() else { return };
            let s = self.reader.state;
            if resting && self.grabbed { call(f, EVIOCGRAB, 0 as libc::c_int); self.grabbed = false }
            else if !resting && !self.grabbed && s.buttons == 0 && s.lt < 30 && s.rt < 30 {
                self.grabbed = call(f, EVIOCGRAB, 1 as libc::c_int);
                self.failed = !self.grabbed;
            }
        }

        fn rumble(&mut self, strong: u8, weak: u8) {
            let Some(f) = self.f.as_ref() else { return };
            let mut w: &File = f;
            if (strong, weak) != (0, 0) {
                let motor = |v: u8| crate::pad::scale_rumble(v) as u64 * 257;
                let mut e = FfEffect { kind: FF_RUMBLE, id: self.effect, u: [motor(strong) | motor(weak) << 16, 0, 0, 0], ..FfEffect::default() };
                if !call(f, EVIOCSFF, &mut e as *mut FfEffect) { return }
                self.effect = e.id;
            }
            if self.effect >= 0 { let _ = w.write_all(&event_bytes((EV_FF, self.effect as u16, ((strong, weak) != (0, 0)) as i32))); }
        }
    }

    // -------------------------------------------------------------- the phone's mouse and keyboard

    static DESK: Mutex<Option<(File, Wheel)>> = Mutex::new(None);

    fn desk_make() -> Option<File> {
        let f = open_uinput().ok()?;
        let mut name = [0u8; 80];
        name[..DESK_NAME.len()].copy_from_slice(DESK_NAME.as_bytes());
        // bus 6 is BUS_VIRTUAL: no real product's numbers
        let setup = UinputSetup { id: InputId { bustype: 6, vendor: 0x4f42, product: 1, version: 1 }, name, ff_effects_max: 0 };
        let ok = [EV_KEY, EV_REL].iter().all(|t| call(&f, UI_SET_EVBIT, *t as libc::c_int))
            && DESK_KEYS.iter().all(|c| call(&f, UI_SET_KEYBIT, *c as libc::c_int))
            && RELS.iter().all(|c| call(&f, UI_SET_RELBIT, *c as libc::c_int))
            && call(&f, UI_DEV_SETUP, &setup as *const UinputSetup)
            && call(&f, UI_DEV_CREATE, 0 as libc::c_int);
        // the desktop takes a moment to pick a new device up; events before that are lost
        if ok { std::thread::sleep(Duration::from_millis(300)) }
        ok.then_some(f)
    }

    /// Sends through the one mouse and keyboard, made on first use and gone with Obsydyn. False: no access.
    pub fn desk_send(events: impl FnOnce(&mut Wheel) -> Vec<(u16, u16, i32)>) -> bool {
        let Ok(mut g) = DESK.lock() else { return false };
        if g.is_none() { *g = desk_make().map(|f| (f, Wheel::default())) }
        let Some((f, wheel)) = g.as_mut() else { return false };
        let out: Vec<u8> = events(wheel).into_iter().flat_map(event_bytes).collect();
        out.is_empty() || (&*f).write_all(&out).is_ok()
    }

    /// Asked on every touch of a touchpad, so the answer is kept a few seconds.
    fn kept(at: &Mutex<Option<(Instant, bool)>>, ask: impl FnOnce() -> bool) -> bool {
        let Ok(mut g) = at.lock() else { return false };
        if let Some((t, v)) = *g { if t.elapsed() < Duration::from_secs(3) { return v } }
        let v = ask();
        *g = Some((Instant::now(), v));
        v
    }

    pub fn desk_ok() -> bool {
        static AT: Mutex<Option<(Instant, bool)>> = Mutex::new(None);
        kept(&AT, uinput_ok)
    }

    pub fn has_system_touchpad() -> bool {
        static AT: Mutex<Option<(Instant, bool)>> = Mutex::new(None);
        kept(&AT, || std::fs::read_dir("/sys/class/input").into_iter().flatten().flatten().any(|e| {
            if !e.file_name().to_string_lossy().starts_with("event") { return false }
            let read = |f: &str| std::fs::read_to_string(e.path().join(f)).unwrap_or_default();
            let udev = std::fs::read_to_string(format!("/run/udev/data/c{}", read("dev").trim())).unwrap_or_default();
            system_touchpad(&read("device/id/vendor"), &read("device/capabilities/key"), &udev)
        }))
    }

    fn under_steam() -> bool { ["SteamGameId", "SteamAppId"].iter().any(|k| std::env::var(k).is_ok_and(|v| !v.is_empty() && v != "0")) }

    fn steam_pad() -> bool {
        std::fs::read_dir("/sys/class/input").into_iter().flatten().flatten().any(|e| {
            let read = |f: &str| std::fs::read_to_string(e.path().join("device").join(f)).unwrap_or_default();
            steam_virtual(&read("id/vendor"), &read("id/product"))
        })
    }

    struct Feeder { stop: Arc<AtomicBool>, layout: Arc<Mutex<Layout>>, status: Arc<Mutex<Status>>, products: Arc<Mutex<Vec<(u16, u16)>>>, join: Option<std::thread::JoinHandle<()>> }
    static FEED: Mutex<Option<Feeder>> = Mutex::new(None);
    /// Why the last start gave up.
    static WHY: Mutex<&str> = Mutex::new("");

    fn end(f: Option<Feeder>) {
        if let Some(mut f) = f { f.stop.store(true, Ordering::Relaxed); if let Some(j) = f.join.take() { let _ = j.join(); } }
    }

    fn say(why: &'static str) { if let Ok(mut w) = WHY.lock() { *w = why } }

    pub fn feeding() -> bool { FEED.lock().map(|g| g.is_some()).unwrap_or(false) }

    /// (vendor, product) of the real pads behind the virtual ones.
    pub(super) fn products() -> Vec<(u16, u16)> {
        FEED.lock().ok().and_then(|g| g.as_ref().and_then(|f| f.products.lock().ok().map(|p| p.clone()))).unwrap_or_default()
    }

    /// (access to /dev/uinput, what `remap::status` shows)
    pub fn status() -> Status {
        let mut s = FEED.lock().ok().and_then(|g| g.as_ref().and_then(|f| f.status.lock().ok().map(|s| s.clone()))).unwrap_or_default();
        // hiding is built in here: no second program is needed for it
        (s.vigem, s.hidhide) = (uinput_ok(), true);
        if !s.active && s.why.is_empty() { s.why = if s.vigem { WHY.lock().map(|w| *w).unwrap_or("").into() } else { NO_UINPUT.into() } }
        s
    }

    /// Starts, changes or stops the virtual pads. No lock is held while anything waits.
    pub fn apply(layout: Option<Layout>) {
        let Some(l) = layout else { let old = FEED.lock().ok().and_then(|mut g| g.take()); say(""); return end(old) };
        // Xbox and standard pads join only for a layout that changes something. A running feeder takes the new
        // layout; it starts afresh when it has ended, or when whether those pads belong to it has changed.
        let mut old = None;
        if let Ok(mut g) = FEED.lock() {
            if let Some(f) = g.as_ref() {
                let was = f.layout.lock().map(|c| c.is_identity()).unwrap_or(false);
                if f.join.as_ref().is_some_and(|j| !j.is_finished()) && (was == l.is_identity() || found_other().is_empty()) {
                    if let Ok(mut cur) = f.layout.lock() { *cur = l }
                    return;
                }
                old = g.take();
            }
        }
        end(old);
        let have = found();
        let other = if l.is_identity() { vec![] } else { found_other() };
        let readable = have.iter().filter(|f| open_node(&f.0, false).is_some()).count() + other.iter().filter(|n| open_event(&n.node).is_some()).count();
        if let Some(why) = blocker(uinput_ok(), under_steam(), steam_pad(), have.len() + other.len(), readable) { return say(why) }
        let (stop, layout, status, products) = (Arc::new(AtomicBool::new(false)), Arc::new(Mutex::new(l)), Arc::new(Mutex::new(Status::default())), Arc::new(Mutex::new(vec![])));
        let (s2, l2, st2, p2) = (stop.clone(), layout.clone(), status.clone(), products.clone());
        let join = std::thread::spawn(move || run(s2, l2, st2, p2));
        for _ in 0..60 {
            if join.is_finished() || status.lock().map(|s| s.active).unwrap_or(true) { break }
            std::thread::sleep(Duration::from_millis(50));
        }
        if !status.lock().map(|s| s.active).unwrap_or(false) {
            stop.store(true, Ordering::Relaxed);
            let _ = join.join();
            return say(NOT_STARTED);
        }
        say("");
        let new = Feeder { stop, layout, status, products, join: Some(join) };
        let old = match FEED.lock() { Ok(mut g) => g.replace(new), Err(_) => Some(new) };
        end(old);
    }

    fn run(stop: Arc<AtomicBool>, layout: Arc<Mutex<Layout>>, status: Arc<Mutex<Status>>, products: Arc<Mutex<Vec<(u16, u16)>>>) {
        let mut pads: Vec<(Pad, Virtual, (u8, u8))> = vec![];
        let mut others: Vec<Other> = vec![];
        let mut rest: [Rest; 4] = Default::default();
        let mut grabs = Grabs::default();
        let mut looked: Option<Instant> = None;
        while !stop.load(Ordering::Relaxed) {
            // every second: a pad that joined gets its own virtual one, and every node of a real pad is grabbed
            if looked.is_none_or(|t| t.elapsed() >= Duration::from_secs(1)) {
                looked = Some(Instant::now());
                for (node, pid, bt, uniq) in found() {
                    if pads.len() + others.len() >= 4 || pads.iter().any(|p| p.0.uniq == uniq) { continue }
                    let Some(p) = Pad::open(node, pid, bt, uniq, pads.is_empty()) else { continue };
                    let Some(v) = Virtual::new() else { break };
                    pads.push((p, v, (0, 0)));
                }
                if layout.lock().map(|l| !l.is_identity()).unwrap_or(false) {
                    for n in found_other() {
                        if pads.len() + others.len() >= 4 || others.iter().any(|o| o.uniq == n.uniq && o.ids == n.ids) { continue }
                        // one that cannot be read gets no virtual pad (else one would come and go every second)
                        if open_event(&n.node).is_none() { continue }
                        let Some(v) = Virtual::new() else { break };
                        if let Some(o) = Other::open(n, v) { others.push(o) }
                    }
                }
                // no virtual pad, no grab: the real one must stay usable
                if !pads.is_empty() { grabs.look() }
                if let Ok(mut p) = products.lock() { *p = pads.iter().map(|p| (SONY, p.0.pid)).chain(others.iter().map(|o| o.ids)).collect() }
                if let Ok(mut s) = status.lock() {
                    s.active = !pads.is_empty() || !others.is_empty();
                    s.hidden = s.active && !grabs.failed && !others.iter().any(|o| o.failed);
                    s.source = if !pads.is_empty() { "dualsense".into() } else if s.active { "xinput".into() } else { String::new() };
                }
                if pads.is_empty() && others.is_empty() { break }
            }
            for (i, (p, v, sent)) in pads.iter_mut().enumerate() {
                if let Some(s) = p.read(i == 0) {
                    // the bar is over the game: the virtual pad rests
                    let resting = rest[i].now(crate::gamebar::open(), &s);
                    let s = if resting { XState::default() } else { s };
                    let mut o = crate::remap::apply(&layout.lock().map(|l| l.clone()).unwrap_or_else(|_| Layout::identity()), &s);
                    if i == 0 && !resting { crate::gyro::add_to(&mut o) }
                    v.update(&o);
                }
                // what the game asks the virtual pad to do goes on to the real one
                let want = v.rumble();
                if want != *sent && crate::pad::rumble_allowed() {
                    *sent = want;
                    if i == 0 { crate::pad::set_motors(want.0 as f32 / 255.0, want.1 as f32 / 255.0); } else { p.rumble(want.0, want.1) }
                }
            }
            for o in others.iter_mut() {
                o.read();
                let s = o.reader.state;
                let resting = o.rest.now(crate::gamebar::open(), &s);
                o.hold(resting);
                let s = if resting { XState::default() } else { s };
                o.v.update(&crate::remap::apply(&layout.lock().map(|l| l.clone()).unwrap_or_else(|_| Layout::identity()), &s));
                let want = o.v.rumble();
                if want != o.sent && crate::pad::rumble_allowed() { o.sent = want; o.rumble(want.0, want.1) }
            }
            std::thread::sleep(Duration::from_millis(3));
        }
        // closing the files lets the grabs and the effects go
        for o in others.iter_mut() { if o.sent != (0, 0) { o.rumble(0, 0) } }
        for (i, (p, _, sent)) in pads.iter().enumerate() {
            if *sent != (0, 0) { if i == 0 { crate::pad::set_motors(0.0, 0.0); } else { p.rumble(0, 0) } }
        }
        if let Ok(mut p) = products.lock() { p.clear() }
    }

    /// On a real Linux machine: `cargo test -p obsydyn-app --lib a_virtual_pad_appears -- --ignored --nocapture`
    #[cfg(test)]
    #[test]
    #[ignore = "needs a real Linux machine with /dev/uinput"]
    fn a_virtual_pad_appears_and_reports_what_it_is_fed() {
        let mut v = Virtual::new().expect("no access to /dev/uinput");
        std::thread::sleep(Duration::from_millis(1000));
        let node = std::fs::read_dir("/sys/class/input").unwrap().flatten().find(|e| {
            let n = e.file_name().to_string_lossy().to_string();
            n.starts_with("event") && std::fs::read_to_string(e.path().join("device/name")).unwrap_or_default().trim() == NAME
        }).expect("the pad is not listed").file_name().to_string_lossy().to_string();
        let mut f = OpenOptions::new().read(true).custom_flags(libc::O_NONBLOCK).open(format!("/dev/input/{node}")).expect("the seated user cannot read it");
        assert!(call(&f, EVIOCGRAB, 1 as libc::c_int), "the grab is refused");
        v.update(&XState { buttons: 0x1000, lt: 255, ..XState::default() });
        std::thread::sleep(Duration::from_millis(100));
        let mut got = vec![];
        let mut b = [0u8; 24];
        while matches!(f.read(&mut b), Ok(24)) { got.push(crate::gamebar_linux::event(&b)) }
        println!("{node}: {got:?}");
        assert!(got.contains(&(EV_KEY, BTN_SOUTH, 1)) && got.contains(&(EV_ABS, ABS_Z, 255)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_and_sizes_are_the_kernels() {
        use std::mem::size_of;
        assert_eq!((size_of::<InputId>(), size_of::<UinputSetup>(), size_of::<AbsInfo>(), size_of::<UinputAbsSetup>()), (8, 92, 24, 28));
        assert_eq!((size_of::<FfEffect>(), size_of::<FfUpload>(), size_of::<FfErase>()), (48, 104, 12));
        assert_eq!(std::mem::offset_of!(FfEffect, u), 16);
        assert_eq!((UI_DEV_CREATE, UI_DEV_DESTROY, UI_DEV_SETUP, UI_ABS_SETUP), (0x5501, 0x5502, 0x405c5503, 0x401c5504));
        assert_eq!((UI_SET_EVBIT, UI_SET_KEYBIT, UI_SET_ABSBIT, UI_SET_FFBIT), (0x40045564, 0x40045565, 0x40045567, 0x4004556b));
        assert_eq!((UI_BEGIN_FF_UPLOAD, UI_END_FF_UPLOAD, UI_BEGIN_FF_ERASE, UI_END_FF_ERASE), (0xc06855c8, 0x406855c9, 0xc00c55ca, 0x400c55cb));
        assert_eq!(EVIOCGRAB, 0x40044590);
        let e = FfEffect { u: [0x8000_ffff, 0, 0, 0], ..FfEffect::default() };
        assert_eq!(e.rumble(), (0xffff, 0x8000));
        assert_eq!(&setup().name[..NAME.len() + 1], b"Microsoft X-Box 360 pad\0");
    }

    #[test]
    fn the_events_are_xpads() {
        let rest = XState::default();
        assert!(events(&rest, &rest).is_empty());
        // X and Y are 0x133 and 0x134, as the xpad driver has them
        let got = events(&rest, &XState { buttons: 0x4000 | 0x8000 | 0x0001 | 0x0008, lt: 9, ly: 32767, ry: -32768, ..rest });
        assert_eq!(got, vec![(1, 0x133, 1), (1, 0x134, 1), (3, ABS_Y, -32767), (3, ABS_RY, 32767), (3, ABS_Z, 9), (3, ABS_HAT0X, 1), (3, ABS_HAT0Y, -1), (0, 0, 0)]);
        // every bit at once: the Guide button is never among them
        let all = events(&rest, &XState { buttons: 0xffff, ..rest });
        assert_eq!(all.iter().filter(|e| e.0 == EV_KEY).count(), 10);
        assert!(!all.iter().any(|e| e.1 == BTN_MODE));
        assert_eq!(event_bytes((1, 0x130, -1))[16..], [1, 0, 0x30, 1, 0xff, 0xff, 0xff, 0xff]);
    }

    #[test]
    fn knows_the_pads() {
        assert_eq!(sony_uevent("DRIVER=playstation\nHID_ID=0005:0000054C:00000CE6\nHID_UNIQ=A0:AB:51:00:11:22\n"), Some((0x0ce6, true, "a0:ab:51:00:11:22".into())));
        assert_eq!(sony_uevent("HID_ID=0003:0000054C:000009CC\n"), Some((0x09cc, false, String::new())));
        assert!(sony_uevent("HID_ID=0003:0000045E:00000B12\n").is_none() && sony_uevent("HID_ID=0003:0000054C:00001337\n").is_none());
        let pad = "7fdb000000000000 0 0 0 0";
        assert!(sony_gamepad("054c\n", "0ce6\n", pad));
        // the touchpad (BTN_LEFT and BTN_TOUCH) and the motion sensors are other nodes
        assert!(!sony_gamepad("054c", "0ce6", "2420 10000 0 0 0 0") && !sony_gamepad("054c", "0ce6", "0") && !sony_gamepad("045e", "028e", pad));
        assert!(steam_virtual("28de\n", "11ff\n") && !steam_virtual("28de", "1205"));
    }

    #[test]
    fn when_it_may_run() {
        assert_eq!(blocker(true, false, false, 1, 1), None);
        assert_eq!(blocker(false, false, false, 1, 1), Some(NO_UINPUT));
        assert_eq!(blocker(true, true, true, 1, 1), Some(STEAM_HAS_IT));
        // Steam without its virtual pad translates nothing
        assert_eq!(blocker(true, true, false, 1, 1), None);
        assert_eq!(blocker(true, false, true, 1, 1), None);
        assert_eq!(blocker(true, false, false, 0, 0), Some(NO_PAD));
        assert_eq!(blocker(true, false, false, 1, 0), Some(NO_READ));
    }

    #[test]
    fn the_desk_device_speaks_the_kernels_language() {
        assert_eq!((UI_SET_RELBIT, EVIOCSFF, EVIOCGKEY, eviocgabs(ABS_RZ)), (0x40045566, 0x40304580, 0x80604518, 0x80184545));
        assert!(DESK_NAME.len() < 80);
        for k in ["up", "down", "left", "right", "a", "b", "backspace", "tab", "enter", "escape"] { assert!(DESK_KEYS.contains(&key_code(k).unwrap()), "{k}") }
        assert_eq!(key_code("home"), None);
        assert_eq!(move_events(3, 0), vec![(2, 0, 3), (0, 0, 0)]);
        assert!(move_events(0, 0).is_empty());
        assert_eq!(tap_events(28), vec![(1, 28, 1), (0, 0, 0), (1, 28, 0), (0, 0, 0)]);
        // fine steps go out as they come; a whole notch once 120 are together, in both directions
        let mut w = Wheel::default();
        assert_eq!(w.events(0, -80), vec![(2, 11, -80), (0, 0, 0)]);
        assert_eq!(w.events(0, -80), vec![(2, 11, -80), (2, 8, -1), (0, 0, 0)]);
        assert_eq!(w.events(240, 0), vec![(2, 12, 240), (2, 6, 2), (0, 0, 0)]);
        assert!(w.events(0, 0).is_empty());
    }

    #[test]
    fn characters_are_typed_only_by_a_program_that_knows_the_layout() {
        assert_eq!(typer_for(true, true, true, false), Some("wtype"));
        assert_eq!(typer_for(false, true, true, false), None);
        assert_eq!(typer_for(false, true, false, true), Some("xdotool"));
        assert_eq!(typer_for(true, false, false, true), None);
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert_eq!(type_runs("wtype", 2, "-a\nb"), vec![s(&["-k", "BackSpace", "-k", "BackSpace"]), s(&["--", "-a"]), s(&["-k", "Return"]), s(&["--", "b"])]);
        assert_eq!(type_runs("xdotool", 1, "x"), vec![s(&["key", "--clearmodifiers", "BackSpace"]), s(&["type", "--clearmodifiers", "--", "x"])]);
    }

    #[test]
    fn knows_the_standard_pads() {
        // xpad: A B X Y, bumpers, back, start, guide, sticks; X Y Z RX RY RZ and the hat
        let (keys, abs) = ("7cdb000000000000 0 0 0 0", "3003f");
        let xbox = standard_pad("045e\n", keys, abs).unwrap();
        assert_eq!(xbox, PadMap { rx: ABS_RX, ry: ABS_RY, triggers: Some((ABS_Z, ABS_RZ)), nintendo: false });
        // Xbox over Bluetooth: right stick on Z/RZ, triggers on brake and gas
        assert_eq!(standard_pad("045e", "7fff000000000000 0 0 0 0", "30627").unwrap(), PadMap { rx: ABS_Z, ry: ABS_RZ, triggers: Some((ABS_BRAKE, ABS_GAS)), nintendo: false });
        assert!(standard_pad("057e", "7fff000000000000 0 0 0 0", "3001b").unwrap().triggers.is_none());
        // not these: PlayStation, Valve, a simple pad with numbered buttons, a touchpad, no d-pad
        assert!(standard_pad("054c", keys, abs).is_none() && standard_pad("28de", keys, abs).is_none());
        assert!(standard_pad("0079", "7fff000000000000 0 0 0 0", abs).is_none());
        assert!(standard_pad("045e", "400 10000 0 0 0 0", "3").is_none() && standard_pad("045e", keys, "3f").is_none());
        assert!(uinput_made("/sys/devices/virtual/input/input40/event20"));
        assert!(!uinput_made("/sys/devices/virtual/misc/uhid/0005:045E:0B13.0004/input/input9/event9"));
    }

    #[test]
    fn a_standard_pads_events_become_xinput() {
        let map = PadMap { rx: ABS_RX, ry: ABS_RY, triggers: Some((ABS_Z, ABS_RZ)), nintendo: false };
        let mut r = Reader::new(map);
        (r.set_range(ABS_Z, 0, 1023), r.set_range(ABS_RZ, 0, 1023));
        for (k, c, v) in [(1, 0x130, 1), (1, 0x133, 1), (1, BTN_MODE, 1), (3, ABS_HAT0Y, -1), (3, ABS_X, -32768), (3, ABS_Y, -32768), (3, ABS_RX, 0), (3, ABS_Z, 1023), (3, ABS_RZ, 0)] { r.feed(k, c, v) }
        assert_eq!(r.state, XState { buttons: 0x1000 | 0x4000 | 0x0001, lt: 255, rt: 0, lx: -32767, ly: 32767, rx: 0, ry: 0 });
        r.feed(1, 0x130, 0);
        r.feed(3, ABS_HAT0Y, 0);
        assert_eq!(r.state.buttons, 0x4000);
        // unsigned sticks have their middle in the middle
        let mut r = Reader::new(map);
        r.set_range(ABS_X, 0, 65535);
        r.feed(3, ABS_X, 32768);
        assert!(r.state.lx.abs() < 2);
        // Nintendo names the top button where Xbox has X, and has no analog triggers
        let mut n = Reader::new(PadMap { triggers: None, nintendo: true, ..map });
        (n.feed(1, 0x133, 1), n.feed(1, 0x138, 1), n.feed(1, 0x222, 1));
        assert_eq!((n.state.buttons, n.state.lt), (0x8000 | 0x0004, 255));
    }

    #[test]
    fn the_system_keeps_its_own_touchpad() {
        let touch = "2420 10000 0 0 0 0";
        assert!(system_touchpad("054c\n", touch, "E:ID_INPUT_TOUCHPAD=1\n"));
        assert!(!system_touchpad("054c", touch, "E:LIBINPUT_IGNORE_DEVICE=1\n"));
        assert!(!system_touchpad("054c", "7fdb000000000000 0 0 0 0", "") && !system_touchpad("045e", touch, ""));
    }

    #[test]
    fn the_game_is_told_to_leave_the_real_pad() {
        let none = |_: &str| None;
        let mut env = vec![];
        add_env(&mut env, &[], &none);
        // the virtual pad's own numbers are never named
        add_env(&mut env, &[(0x045e, 0x028e)], &none);
        assert!(env.is_empty());
        add_env(&mut env, &[(SONY, 0x0ce6), (SONY, 0x0ce6)], &none);
        assert_eq!(env, vec![(IGNORE.to_string(), "0x054c/0x0ce6".to_string()), (NO_HIDRAW.to_string(), "0x054C/0x0CE6".to_string())]);
        // what was there stays, nothing twice; the game's own value wins over the inherited one
        let mut env = vec![(IGNORE.to_string(), "0x1234/0x0001,0x054C/0x0CE6".to_string()), (NO_HIDRAW.to_string(), "1".to_string())];
        add_env(&mut env, &[(SONY, 0x0ce6), (SONY, 0x09cc)], &|_| Some("0xaaaa/0xbbbb".into()));
        assert_eq!(env.iter().find(|e| e.0 == IGNORE).unwrap().1, "0x1234/0x0001,0x054C/0x0CE6,0x054c/0x09cc");
        assert_eq!(env.iter().find(|e| e.0 == NO_HIDRAW).unwrap().1, "1");
        let mut env = vec![];
        add_env(&mut env, &[(SONY, 0x0ce6)], &|k| (k == IGNORE).then(|| "0xaaaa/0xbbbb".into()));
        assert_eq!(env[0].1, "0xaaaa/0xbbbb,0x054c/0x0ce6");
    }
}
