//! Linux: F1 to F12 on keyboards the kernel takes for an Apple one (`hid_apple`; many compact mechanical keyboards
//! carry Apple's number, at least in their Mac position). There these keys are brightness, volume and media unless
//! `fnmode` is 2. Changing that needs root: one step through pkexec, only when the person asks for it.
use serde::Serialize;

#[derive(Serialize, Default, Debug, PartialEq, Clone)]
pub struct Status {
    /// keyboards the Apple driver looks after
    pub keyboards: Vec<String>,
    /// the kernel's `fnmode`; none: the driver is not loaded
    pub mode: Option<u8>,
    /// Obsydyn's own setting is in place and stays after a restart
    pub kept: bool,
    /// F1 to F12 come out as media keys now
    pub media: bool,
    /// worth telling unasked: not a keyboard made by Apple, where people expect the media keys
    pub tell: bool,
}

/// Names the kernel itself gives F keys first in mode 3 ("automatic"), as in hid-apple.c.
const F_FIRST: [&str; 9] = ["sonix usb device", "keychron", "aone", "ganss", "hailuck", "jamesdonkey", "a3r", "hfd.cn", "wkb603"];

pub fn read(text: &str) -> Status {
    let mut s = Status::default();
    for l in text.lines() {
        if let Some(m) = l.strip_prefix("mode ") { s.mode = m.trim().parse().ok() }
        else if let Some(k) = l.strip_prefix("kb ") { let k = k.trim().to_string(); if !k.is_empty() && !s.keyboards.contains(&k) { s.keyboards.push(k) } }
        else if l == "kept" { s.kept = true }
    }
    let swapped: Vec<&String> = s.keyboards.iter().filter(|k| match s.mode {
        Some(1) => true,
        Some(3) => !F_FIRST.iter().any(|n| k.to_lowercase().starts_with(n)),
        _ => false,
    }).collect();
    s.media = !swapped.is_empty();
    s.tell = swapped.iter().any(|k| !k.to_lowercase().starts_with("apple"));
    s
}

const LOOK: &str = "P=/sys/module/hid_apple/parameters/fnmode; [ -r $P ] && echo \"mode $(cat $P)\"; for d in /sys/bus/hid/drivers/apple/*:*; do [ -r \"$d/uevent\" ] && echo \"kb $(sed -n 's/^HID_NAME=//p' \"$d/uevent\")\"; done; [ -f /etc/modprobe.d/obsydyn-fkeys.conf ] && echo kept; exit 0";

/// The root step. It holds now, when the driver is loaded later (modprobe.d) and when it came up before the
/// system's own disk did (tmpfiles.d). Off: Obsydyn's two files go, the kernel's own choice is back.
pub fn script(on: bool) -> String {
    let p = "/sys/module/hid_apple/parameters/fnmode";
    if on {
        format!("set -e\nmkdir -p /etc/modprobe.d /etc/tmpfiles.d\nprintf 'options hid_apple fnmode=2\\n' > /etc/modprobe.d/obsydyn-fkeys.conf\nprintf 'w {p} - - - - 2\\n' > /etc/tmpfiles.d/obsydyn-fkeys.conf\nif [ -w {p} ]; then echo 2 > {p}; fi\n")
    } else {
        format!("rm -f /etc/modprobe.d/obsydyn-fkeys.conf /etc/tmpfiles.d/obsydyn-fkeys.conf\nif [ -w {p} ]; then echo 3 > {p}; fi\nexit 0\n")
    }
}

#[tauri::command(async)]
pub fn fkeys_status() -> Status {
    if !cfg!(target_os = "linux") { return Status::default() }
    obsydyn_core::host::command("sh").args(["-c", LOOK]).output().map(|o| read(&String::from_utf8_lossy(&o.stdout))).unwrap_or_default()
}

#[tauri::command(async)]
pub fn fkeys_set(on: bool) -> Result<Status, String> {
    #[cfg(target_os = "linux")]
    { crate::setup::as_root(&script(on))?; Ok(fkeys_status()) }
    #[cfg(not(target_os = "linux"))]
    { let _ = on; Err("Linux only".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_keyboard_with_apples_number_is_told_apart() {
        let s = read("mode 3\nkb Compx Gaming Keyboard\nkb Compx Gaming Keyboard\n");
        assert_eq!((s.keyboards.len(), s.media, s.tell, s.kept), (1, true, true, false));
        let s = read("mode 2\nkb Compx Gaming Keyboard\nkept\n");
        assert_eq!((s.media, s.tell, s.kept), (false, false, true));
        let s = read("mode 3\nkb Apple Inc. Magic Keyboard\n");
        assert_eq!((s.media, s.tell), (true, false), "Apple's own is not nagged about");
        assert!(!read("mode 3\nkb Keychron K2\n").media, "the kernel knows this one");
        assert_eq!(read(""), Status::default());
    }

    #[test]
    fn the_root_step_only_touches_its_own_two_files() {
        for on in [true, false] {
            let s = script(on);
            assert_eq!(s.matches("/etc/modprobe.d/").count() + s.matches("/etc/tmpfiles.d/").count(), 2);
            assert!(!s.contains("rm -r"));
        }
    }
}
