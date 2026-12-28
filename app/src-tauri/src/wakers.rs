//! Which controllers, keyboards and mice may wake this PC. Windows: the wake lists come from powrprof (the
//! same names powercfg takes), each paired with its hardware id and matched to a device and its USB or
//! Bluetooth parents through the device tree; nothing is matched by name alone. Linux: /proc and /sys.
//! A wake option changes only after a press on the page, for that one device, with the administrator
//! prompt, and Obsydyn remembers how it was so it can be undone. Nothing else is touched.

use super::{err, Shared};
use serde::{Deserialize, Serialize};

const K_CHOSEN: &str = "wake:chosen";
const K_CHANGED: &str = "wake:changed";

#[derive(Clone, Default, Debug)]
pub struct Node {
    pub id: String,
    pub parent: String,
    /// the hardware id powrprof speaks of
    pub hw: String,
    /// Windows' own friendly name or the product name the device reports, may be empty
    pub name: String,
    pub present: bool,
}

/// An entry of a wake list: the name powercfg takes and the hardware id behind it.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Entry {
    pub name: String,
    pub hw: String,
}

#[derive(Default, Debug)]
pub struct Scan {
    pub prog: Vec<Entry>,
    pub armed: Vec<Entry>,
    /// the input devices themselves, with their group: "controller", "keyboard" or "mouse"
    pub inputs: Vec<(String, &'static str)>,
    /// every device of their chains
    pub nodes: Vec<Node>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Dev {
    pub id: String,
    pub group: String,
    pub name: String,
    /// controllers: "ps", "xbox", "switch" or "pad"; else the group
    pub kind: String,
    /// "usb", "bluetooth", "adapter" or "builtin"
    pub conn: String,
    pub present: bool,
    /// "armed", "off", "cannot", "bios" or "unknown"
    pub state: String,
    /// vendor and product, "054c:0ce6" (empty: not known)
    pub vp: String,
    /// its input devices, to tell which one sent a press
    pub hids: Vec<String>,
    /// wake entries that may be armed, the preferred one first
    pub programmable: Vec<String>,
    pub armed: Vec<String>,
    /// Obsydyn changed it and can put it back
    pub changed: bool,
}

/// A wake option as it was before Obsydyn changed it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Before {
    pub name: String,
    pub armed: bool,
}

/// A name powercfg can be given as one argument.
pub fn safe_name(n: &str) -> bool { !n.is_empty() && !n.contains('"') && !n.ends_with('\\') && !n.chars().any(char::is_control) }

fn up(id: &str) -> String { id.to_ascii_uppercase() }

/// Hubs, the USB controller and the board are never armed for an input device.
fn shared_hardware(n: &Node) -> bool {
    let id = up(&n.id);
    ["PCI\\", "ROOT\\", "ACPI\\", "HTREE", "BTH\\"].iter().any(|p| id.starts_with(p)) || id.contains("ROOT_HUB") || n.name.to_lowercase().contains("hub")
}

/// The device itself and its parents, up to the first piece of shared hardware.
pub fn chain<'a>(nodes: &'a [Node], id: &str) -> Vec<&'a Node> {
    let mut out: Vec<&Node> = Vec::new();
    let mut at = up(id);
    while out.len() < 8 {
        let Some(n) = nodes.iter().find(|n| up(&n.id) == at) else { break };
        // a laptop's own keyboard is itself an ACPI device, so the first one always counts
        if !out.is_empty() && shared_hardware(n) { break }
        out.push(n);
        at = up(&n.parent);
    }
    out
}

/// A virtual device (a phone as a controller, a driver's software keyboard) hangs below "ROOT\".
fn virtual_device(nodes: &[Node], c: &[&Node]) -> bool {
    c.iter().any(|n| up(&n.id).starts_with("ROOT\\") || up(&n.parent).starts_with("ROOT\\")
        || nodes.iter().any(|p| up(&p.id) == up(&n.parent) && up(&p.parent).starts_with("ROOT\\")))
}

fn connection(c: &[&Node]) -> &'static str {
    let ids: Vec<String> = c.iter().map(|n| up(&n.id)).collect();
    if ids.iter().any(|i| i.starts_with("BTH") || i.contains("{00001124") || i.contains("{00001812")) { "bluetooth" }
    else if ids.iter().any(|i| i.contains("VID_045E") && ["PID_02E6", "PID_02FE", "PID_02F9", "PID_091E"].iter().any(|p| i.contains(p))) { "adapter" }
    else if ids.iter().any(|i| i.starts_with("USB\\")) { "usb" }
    else { "builtin" }
}

/// "054c:0ce6" out of any id of the chain (USB writes VID_054C, Bluetooth VID&0002054C).
pub fn vendor_product(c: &[&Node]) -> String {
    let after = |id: &str, marks: &[&str]| marks.iter().find_map(|m| {
        let rest = &id[id.find(m)? + m.len()..];
        let hex: String = rest.chars().take_while(char::is_ascii_hexdigit).collect();
        (hex.len() >= 4).then(|| hex[hex.len() - 4..].to_ascii_lowercase())
    });
    c.iter().flat_map(|n| [up(&n.id), up(&n.hw)]).find_map(|i| Some(format!("{}:{}", after(&i, &["VID_", "VID&"])?, after(&i, &["PID_", "PID&"])?))).unwrap_or_default()
}

fn pad_kind(vp: &str, name: &str) -> &'static str {
    let n = name.to_lowercase();
    if vp.starts_with("054c") || n.contains("dualsense") || n.contains("dualshock") { "ps" }
    else if vp.starts_with("045e") || n.contains("xbox") { "xbox" }
    else if vp.starts_with("057e") || n.contains("pro controller") { "switch" }
    else { "pad" }
}

/// The wake entries of this device in one list. Err: an entry's hardware id belongs to two connected
/// devices (two of the same model), so it cannot be said which one is meant.
fn hits(c: &[&Node], list: &[Entry], nodes: &[Node]) -> Result<Vec<String>, ()> {
    let mut out = Vec::new();
    for n in c {
        for e in list.iter().filter(|e| !e.hw.is_empty() && e.hw.eq_ignore_ascii_case(&n.hw)) {
            if nodes.iter().filter(|x| x.present && x.hw.eq_ignore_ascii_case(&e.hw)).count() > 1 { return Err(()) }
            if !out.contains(&e.name) { out.push(e.name.clone()) }
        }
    }
    Ok(out)
}

/// One entry for each physical device and group.
pub fn devices(s: &Scan, changed: &[Before]) -> Vec<Dev> {
    let mut out: Vec<(Dev, bool)> = Vec::new();
    for (input, group) in &s.inputs {
        let c = chain(&s.nodes, input);
        if c.is_empty() || virtual_device(&s.nodes, &c) { continue }
        let present = c[0].present;
        // keyboards and mice that are not there would only be clutter; a controller is often switched off
        if !present && *group != "controller" { continue }
        let conn = connection(&c);
        let whole = c.iter().find(|n| { let i = up(&n.id); if conn == "bluetooth" { i.starts_with("BTHENUM\\DEV_") || i.starts_with("BTHLE\\DEV_") } else { i.starts_with("USB\\") && !i.contains("&MI_") } }).copied().unwrap_or(c[0]);
        let (prog, armed) = (hits(&c, &s.prog, &s.nodes), hits(&c, &s.armed, &s.nodes));
        let unknown = prog.is_err() || armed.is_err();
        let (prog, armed) = (prog.unwrap_or_default(), armed.unwrap_or_default());
        let i = match out.iter().position(|(d, _)| d.id == whole.id && d.group == *group) {
            Some(i) => i,
            None => {
                let vp = vendor_product(&c);
                let kind = if *group == "controller" { pad_kind(&vp, &whole.name) } else { group };
                let low = whole.name.to_lowercase();
                let generic = low.is_empty() || ["(", "usb-", "usb ", "hid", "composite", "verbund", "eingabeger", "input device"].iter().any(|g| low.starts_with(g));
                let name = if !generic { whole.name.clone() } else {
                    match kind { "ps" => "PlayStation controller", "xbox" => "Xbox controller", "switch" => "Switch Pro controller", "keyboard" => "Keyboard", "mouse" => "Mouse", _ => "Controller" }.to_string()
                };
                out.push((Dev { id: whole.id.clone(), group: group.to_string(), name, kind: kind.into(), conn: conn.into(), present: false, state: String::new(), vp, hids: vec![], programmable: vec![], armed: vec![], changed: false }, false));
                out.len() - 1
            }
        };
        let (d, u) = &mut out[i];
        d.present |= present;
        *u |= unknown;
        d.hids.push(up(input));
        for n in prog { if safe_name(&n) && !d.programmable.contains(&n) { d.programmable.push(n) } }
        for n in armed { if !d.armed.contains(&n) { d.armed.push(n) } }
    }
    let mut list: Vec<Dev> = out.into_iter().map(|(mut d, unknown)| {
        d.state = if !d.armed.is_empty() { "armed" } else if unknown { "unknown" } else if !d.programmable.is_empty() { "off" } else if d.conn == "builtin" { "bios" } else { "cannot" }.into();
        d.changed = changed.iter().any(|b| d.programmable.contains(&b.name) || d.armed.contains(&b.name));
        d
    }).collect();
    // an old, unplugged copy of a controller (another USB port) is not shown beside the same one
    let here: Vec<(String, String)> = list.iter().map(|d| (d.name.clone(), d.conn.clone())).collect();
    let mut seen: Vec<(String, String)> = Vec::new();
    list.sort_by(|a, b| b.present.cmp(&a.present).then_with(|| b.changed.cmp(&a.changed)));
    list.retain(|d| {
        let k = (d.name.clone(), d.conn.clone());
        let keep = d.present || d.changed || (!seen.contains(&k) && here.contains(&k));
        seen.push(k);
        keep
    });
    let order = |g: &str| match g { "controller" => 0, "keyboard" => 1, _ => 2 };
    list.sort_by(|a, b| order(&a.group).cmp(&order(&b.group)).then_with(|| b.present.cmp(&a.present)).then_with(|| a.name.cmp(&b.name)));
    list
}

/// Keeps how an option was before Obsydyn first changed it, and forgets it once it is that way again.
pub fn remember(changed: &mut Vec<Before>, name: &str, was: bool, now: bool) {
    match changed.iter().position(|b| b.name == name) {
        Some(i) => if changed[i].armed == now { changed.remove(i); },
        None => if was != now { changed.push(Before { name: name.into(), armed: was }) },
    }
}

/// Books one powercfg run. `run` is an error when nothing was started (a declined administrator prompt), and
/// false when powercfg ran but Windows did not confirm in time: it may still happen, so the old state is kept.
pub fn booked(changed: &mut Vec<Before>, name: &str, was: bool, to: bool, run: Result<bool, String>) -> Result<(), String> {
    if run? {
        remember(changed, name, was, to);
        return Ok(());
    }
    if !changed.iter().any(|b| b.name == name) { remember(changed, name, was, to) }
    Err("Windows did not change it.".into())
}

/// A device of /proc/bus/input/devices.
#[derive(Debug, PartialEq)]
pub struct Proc { pub name: String, pub sysfs: String, pub bus: String, pub vp: String, pub group: &'static str }

pub fn parse_proc(text: &str) -> Vec<Proc> {
    text.split("\n\n").filter_map(|block| {
        let line = |start: &str| block.lines().find_map(|l| l.strip_prefix(start)).unwrap_or("").trim();
        let ids = line("I: ");
        let id = |k: &str| ids.split_whitespace().find_map(|p| p.strip_prefix(k)).unwrap_or("").to_ascii_lowercase();
        let handlers: Vec<&str> = line("H: Handlers=").split_whitespace().collect();
        let group = if handlers.iter().any(|h| h.starts_with("js")) { "controller" }
            else if handlers.iter().any(|h| h.starts_with("mouse")) { "mouse" }
            // a full keyboard reports key repeat; power buttons and headsets do not
            else if handlers.contains(&"kbd") && block.lines().any(|l| l.trim() == "B: EV=120013") { "keyboard" }
            else { return None };
        let sysfs = line("S: Sysfs=");
        if sysfs.is_empty() || sysfs.starts_with("/devices/virtual") { return None }
        Some(Proc { name: line("N: Name=").trim_matches('"').into(), sysfs: sysfs.into(), bus: id("Bus="), vp: format!("{}:{}", id("Vendor="), id("Product=")), group })
    }).collect()
}

// ------------------------------------------------------------ Windows

#[cfg(windows)]
mod win {
    use super::{Entry, Node, Scan};
    use std::ffi::c_void;

    #[repr(C)]
    struct Key { a: u32, b: u16, c: u16, d: [u8; 8], pid: u32 }

    #[link(name = "cfgmgr32")]
    extern "system" {
        fn CM_Get_Device_ID_List_SizeW(len: *mut u32, filter: *const u16, flags: u32) -> u32;
        fn CM_Get_Device_ID_ListW(filter: *const u16, buf: *mut u16, len: u32, flags: u32) -> u32;
        fn CM_Locate_DevNodeW(node: *mut u32, id: *const u16, flags: u32) -> u32;
        fn CM_Get_Parent(parent: *mut u32, node: u32, flags: u32) -> u32;
        fn CM_Get_Device_IDW(node: u32, buf: *mut u16, len: u32, flags: u32) -> u32;
        fn CM_Get_DevNode_Registry_PropertyW(node: u32, prop: u32, kind: *mut u32, buf: *mut c_void, len: *mut u32, flags: u32) -> u32;
        fn CM_Get_DevNode_PropertyW(node: u32, key: *const Key, kind: *mut u32, buf: *mut u8, len: *mut u32, flags: u32) -> u32;
    }
    #[link(name = "powrprof")]
    extern "system" {
        fn DevicePowerOpen(flags: u32) -> u8;
        fn DevicePowerClose() -> u8;
        fn DevicePowerEnumDevices(index: u32, interpret: u32, query: u32, buf: *mut u8, len: *mut u32) -> u8;
    }

    fn text(b: &[u16]) -> String { String::from_utf16_lossy(&b[..b.iter().position(|&c| c == 0).unwrap_or(b.len())]) }

    /// A registry property as text; a list gives its first part, or all of them joined with "|".
    fn prop(node: u32, which: u32) -> String {
        let mut buf = [0u16; 1024];
        let mut len = 2048u32;
        if unsafe { CM_Get_DevNode_Registry_PropertyW(node, which, std::ptr::null_mut(), buf.as_mut_ptr().cast(), &mut len, 0) } != 0 { return String::new() }
        let n = (len as usize / 2).min(buf.len());
        buf[..n].split(|&c| c == 0).filter(|p| !p.is_empty()).map(String::from_utf16_lossy).collect::<Vec<_>>().join("|")
    }

    /// The product name a USB or Bluetooth device reports about itself.
    fn reported(node: u32) -> String {
        let key = Key { a: 0x540b947e, b: 0x8b40, c: 0x45bc, d: [0xa8, 0xa2, 0x6a, 0x0b, 0x89, 0x4c, 0xbd, 0xa2], pid: 4 };
        let (mut buf, mut len, mut kind) = ([0u8; 512], 512u32, 0u32);
        if unsafe { CM_Get_DevNode_PropertyW(node, &key, &mut kind, buf.as_mut_ptr(), &mut len, 0) } != 0 { return String::new() }
        let wide: Vec<u16> = buf[..(len as usize).min(512)].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        text(&wide)
    }

    fn device_id(node: u32) -> String {
        let mut buf = [0u16; 512];
        if unsafe { CM_Get_Device_IDW(node, buf.as_mut_ptr(), 512, 0) } != 0 { return String::new() }
        text(&buf)
    }

    /// One wake list of powrprof, each name beside its hardware id (same filter, same position).
    pub fn list(filter: u32) -> Vec<Entry> {
        const HARDWARE_ID: u32 = 0x8000_0000;
        let at = |i: u32, how: u32| {
            let mut buf = vec![0u16; 1024];
            let mut len = 2048u32;
            (unsafe { DevicePowerEnumDevices(i, how, 0, buf.as_mut_ptr().cast(), &mut len) } != 0).then(|| text(&buf))
        };
        (0..600).map_while(|i| Some(Entry { name: at(i, filter)?, hw: at(i, filter | HARDWARE_ID).unwrap_or_default() })).collect()
    }
    pub const PROGRAMMABLE: u32 = 0x0400_0000;
    pub const ARMED: u32 = 0x0800_0000;

    pub fn with_power<T>(f: impl FnOnce() -> T) -> T {
        unsafe { DevicePowerOpen(0) };
        let out = f();
        unsafe { DevicePowerClose() };
        out
    }

    pub fn scan() -> Result<Scan, String> {
        let mut s = Scan::default();
        (s.prog, s.armed) = with_power(|| (list(PROGRAMMABLE), list(ARMED)));
        let mut len = 0u32;
        if unsafe { CM_Get_Device_ID_List_SizeW(&mut len, std::ptr::null(), 0) } != 0 { return Err("Windows did not answer.".into()) }
        let mut ids = vec![0u16; len as usize];
        if unsafe { CM_Get_Device_ID_ListW(std::ptr::null(), ids.as_mut_ptr(), len, 0) } != 0 { return Err("Windows did not answer.".into()) }
        for id in ids.split(|&c| c == 0).filter(|p| !p.is_empty()) {
            let wide: Vec<u16> = id.iter().copied().chain([0]).collect();
            let mut node = 0u32;
            // connected first; then one Windows only remembers
            let present = unsafe { CM_Locate_DevNodeW(&mut node, wide.as_ptr(), 0) } == 0;
            if !present && unsafe { CM_Locate_DevNodeW(&mut node, wide.as_ptr(), 1) } != 0 { continue }
            let class = prop(node, 8);
            let group = match class.as_str() {
                "Keyboard" => "keyboard",
                "Mouse" => "mouse",
                "XboxComposite" | "XnaComposite" => "controller",
                "HIDClass" if prop(node, 2).split('|').any(|h| h == "HID_DEVICE_SYSTEM_GAME") => "controller",
                _ => continue,
            };
            s.inputs.push((String::from_utf16_lossy(id), group));
            let (mut at, mut here) = (node, present);
            for _ in 0..8 {
                let full = device_id(at);
                if s.nodes.iter().any(|n| n.id.eq_ignore_ascii_case(&full)) { break }
                let mut parent = 0u32;
                let has = unsafe { CM_Get_Parent(&mut parent, at, 0) } == 0;
                let friendly = prop(at, 13);
                let name = if friendly.is_empty() { reported(at) } else { friendly };
                let desc = prop(at, 1);
                // a hub is recognised by its description even when it reports no name
                let name = if name.is_empty() && desc.to_lowercase().contains("hub") { desc } else { name };
                s.nodes.push(Node { id: full, parent: if has { device_id(parent) } else { String::new() }, hw: prop(at, 2).split('|').next().unwrap_or_default().to_string(), name, present: here });
                if !has { break }
                at = parent;
                here = present || unsafe { CM_Locate_DevNodeW(&mut node, device_id(at).encode_utf16().chain([0]).collect::<Vec<_>>().as_ptr(), 0) } == 0;
            }
        }
        Ok(s)
    }

    /// Runs powercfg as administrator for one device. The name is one quoted argument, no shell reads it.
    pub fn elevated(on: bool, name: &str) -> Result<bool, String> {
        use windows::core::{w, PCWSTR};
        use windows::Win32::UI::Shell::ShellExecuteW;
        use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
        #[link(name = "kernel32")]
        extern "system" { fn GetSystemDirectoryW(buf: *mut u16, len: u32) -> u32; }
        if !super::safe_name(name) { return Err("This device cannot be changed from here.".into()) }
        let wide = |s: String| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
        let args = wide(format!("{} \"{name}\"", if on { "/deviceenablewake" } else { "/devicedisablewake" }));
        // the system folder comes from Windows itself, not from a variable somebody may have changed
        let mut dir = [0u16; 260];
        let n = unsafe { GetSystemDirectoryW(dir.as_mut_ptr(), dir.len() as u32) } as usize;
        if n == 0 || n >= dir.len() { return Err("Not allowed. Nothing was changed.".into()) }
        let exe = wide(format!("{}\\powercfg.exe", String::from_utf16_lossy(&dir[..n])));
        let h = unsafe { ShellExecuteW(None, w!("runas"), PCWSTR(exe.as_ptr()), PCWSTR(args.as_ptr()), PCWSTR::null(), SW_HIDE) };
        if h.0 as usize <= 32 { return Err("Not allowed. Nothing was changed.".into()) }
        // read back what Windows says now
        let done = (0..20).any(|_| { std::thread::sleep(std::time::Duration::from_millis(300)); with_power(|| list(ARMED)).iter().any(|e| e.name == name) == on });
        Ok(done)
    }

    /// What Windows says woke the PC last, in the console's own code page turned into text.
    pub fn last_wake() -> String {
        use std::os::windows::process::CommandExt;
        #[link(name = "kernel32")]
        extern "system" { fn MultiByteToWideChar(page: u32, flags: u32, s: *const u8, n: i32, w: *mut u16, wn: i32) -> i32; }
        let Ok(o) = std::process::Command::new("powercfg.exe").arg("/lastwake").creation_flags(0x0800_0000).stdin(std::process::Stdio::null()).output() else { return String::new() };
        if !o.status.success() || o.stdout.is_empty() { return String::new() }
        let mut w = vec![0u16; o.stdout.len() + 1];
        let n = unsafe { MultiByteToWideChar(1, 0, o.stdout.as_ptr(), o.stdout.len() as i32, w.as_mut_ptr(), w.len() as i32) };
        String::from_utf16_lossy(&w[..n.max(0) as usize]).lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n")
    }

    /// Waits for a key or a mouse button and says which device sent it. Of a key press only the header
    /// with the device is read, never which key it was. Listens only while this call runs.
    pub fn press(wait: std::time::Duration) -> Option<String> {
        use windows_sys::Win32::UI::Input::*;
        use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DestroyWindow, PeekMessageW, HWND_MESSAGE, MSG, PM_REMOVE, WM_INPUT};
        const HEAD: u32 = std::mem::size_of::<RAWINPUTHEADER>() as u32;
        const ITEM: u32 = std::mem::size_of::<RAWINPUTDEVICE>() as u32;
        let class: Vec<u16> = "STATIC\0".encode_utf16().collect();
        unsafe {
            let hwnd = CreateWindowExW(0, class.as_ptr(), std::ptr::null(), 0, 0, 0, 0, 0, HWND_MESSAGE, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null());
            if hwnd.is_null() { return None }
            // one registration per device type and process: keep what was there and put it back
            let mut n = 0u32;
            GetRegisteredRawInputDevices(std::ptr::null_mut(), &mut n, ITEM);
            let mut before: Vec<RAWINPUTDEVICE> = vec![std::mem::zeroed(); n as usize];
            if n > 0 { let got = GetRegisteredRawInputDevices(before.as_mut_ptr(), &mut n, ITEM); before.truncate(if got == u32::MAX { 0 } else { got as usize }) }
            let mine = [2u16, 6].map(|usage| RAWINPUTDEVICE { usUsagePage: 1, usUsage: usage, dwFlags: RIDEV_INPUTSINK, hwndTarget: hwnd });
            let mut found = None;
            if RegisterRawInputDevices(mine.as_ptr(), 2, ITEM) != 0 {
                let end = std::time::Instant::now() + wait;
                let mut msg: MSG = std::mem::zeroed();
                while found.is_none() && std::time::Instant::now() < end {
                    if PeekMessageW(&mut msg, hwnd, WM_INPUT, WM_INPUT, PM_REMOVE) == 0 { std::thread::sleep(std::time::Duration::from_millis(15)); continue }
                    let mut head: RAWINPUTHEADER = std::mem::zeroed();
                    let mut size = HEAD;
                    if GetRawInputData(msg.lParam as HRAWINPUT, RID_HEADER, (&mut head as *mut RAWINPUTHEADER).cast(), &mut size, HEAD) == u32::MAX || head.hDevice.is_null() { continue }
                    if head.dwType == RIM_TYPEMOUSE {
                        // moving the mouse is not a choice: only a button counts
                        let mut raw: RAWINPUT = std::mem::zeroed();
                        let mut size = std::mem::size_of::<RAWINPUT>() as u32;
                        if GetRawInputData(msg.lParam as HRAWINPUT, RID_INPUT, (&mut raw as *mut RAWINPUT).cast(), &mut size, HEAD) == u32::MAX { continue }
                        if raw.data.mouse.Anonymous.Anonymous.usButtonFlags & 0x0155 == 0 { continue }
                    }
                    let mut name = [0u16; 512];
                    let mut len = 512u32;
                    if GetRawInputDeviceInfoW(head.hDevice, RIDI_DEVICENAME, name.as_mut_ptr().cast(), &mut len) as i32 > 0 { found = super::instance_of(&text(&name)) }
                }
            }
            let back = [2u16, 6].map(|usage| before.iter().find(|d| d.usUsagePage == 1 && d.usUsage == usage).copied()
                .unwrap_or(RAWINPUTDEVICE { usUsagePage: 1, usUsage: usage, dwFlags: RIDEV_REMOVE, hwndTarget: std::ptr::null_mut() }));
            for d in back { RegisterRawInputDevices(&d, 1, ITEM); }
            DestroyWindow(hwnd);
            found
        }
    }
}

/// "\\?\HID#VID_046D&PID_C52B#7&1&0#{guid}" as the instance id "HID\VID_046D&PID_C52B\7&1&0".
pub fn instance_of(path: &str) -> Option<String> {
    let rest = path.strip_prefix("\\\\?\\")?;
    let end = rest.rfind("#{")?;
    Some(rest[..end].replace('#', "\\").to_ascii_uppercase())
}

#[cfg(windows)]
fn scan() -> Result<Scan, String> { win::scan() }

#[cfg(not(windows))]
fn scan() -> Result<Scan, String> {
    let mut s = Scan::default();
    let text = std::fs::read_to_string("/proc/bus/input/devices").map_err(err)?;
    for (i, p) in parse_proc(&text).into_iter().enumerate() {
        let bt = p.bus == "0005";
        let (vendor, product) = p.vp.split_once(':').unwrap_or_default();
        let id = format!("{}\\VID_{vendor}&PID_{product}\\{i}", if bt { "BTHENUM\\DEV_" } else if p.bus == "0003" { "USB" } else { "ACPI" });
        let hw = format!("linux:{i}");
        // the nearest parent with a wake switch says whether it is armed
        let mut at = std::path::PathBuf::from(format!("/sys{}", p.sysfs));
        for _ in 0..8 {
            let w = std::fs::read_to_string(at.join("power/wakeup")).unwrap_or_default();
            if !w.trim().is_empty() {
                let e = Entry { name: p.name.clone(), hw: hw.clone() };
                if w.trim() == "enabled" { s.armed.push(e.clone()) }
                s.prog.push(e);
                break
            }
            if !at.pop() { break }
        }
        s.inputs.push((id.clone(), p.group));
        s.nodes.push(Node { id, parent: String::new(), hw, name: p.name, present: true });
    }
    Ok(s)
}

// ------------------------------------------------------------ commands

fn read<T: serde::de::DeserializeOwned + Default>(a: &super::App, key: &str) -> T { a.store.get_setting(None, key).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }
fn save<T: Serialize>(a: &super::App, key: &str, v: &T) { let _ = a.store.set_setting(None, key, &serde_json::to_string(v).unwrap_or_default()); }

#[derive(Serialize)]
pub struct Wakers { pub windows: bool, pub list: Vec<Dev>, pub chosen: Vec<String> }

#[tauri::command(async)]
pub fn wakers_list(app: Shared) -> Result<Wakers, String> {
    let s = scan()?;
    let a = app.lock().map_err(err)?;
    let changed: Vec<Before> = read(&a, K_CHANGED);
    Ok(Wakers { windows: cfg!(windows), list: devices(&s, &changed), chosen: read(&a, K_CHOSEN) })
}

#[tauri::command(async)]
pub fn wakers_choose(app: Shared, ids: Vec<String>) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    save(&a, K_CHOSEN, &ids.into_iter().take(32).collect::<Vec<_>>());
    Ok(())
}

/// Turns the wake option of one device on or off, or back to how it was before Obsydyn (`undo`).
#[tauri::command(async)]
pub fn waker_set(app: Shared, id: String, group: String, on: bool, undo: bool) -> Result<(), String> {
    #[cfg(not(windows))]
    { let _ = (app, id, group, on, undo); Err("On Linux this needs a system rule. Obsydyn only shows the state.".into()) }
    #[cfg(windows)]
    {
        let s = scan()?;
        let mut changed: Vec<Before> = read(&*app.lock().map_err(err)?, K_CHANGED);
        let d = devices(&s, &changed).into_iter().find(|d| d.id == id && d.group == group).ok_or("This device was not found.")?;
        let wanted: Vec<(String, bool)> = if undo {
            changed.iter().filter(|b| d.programmable.contains(&b.name) || d.armed.contains(&b.name)).map(|b| (b.name.clone(), b.armed)).collect()
        } else if on {
            d.programmable.first().map(|n| (n.clone(), true)).into_iter().collect()
        } else {
            d.armed.iter().map(|n| (n.clone(), false)).collect()
        };
        if wanted.is_empty() { return Err("This device cannot be changed from here.".into()) }
        for (name, to) in wanted {
            let was = s.armed.iter().any(|e| e.name == name);
            let done = booked(&mut changed, &name, was, to, if was != to { win::elevated(to, &name) } else { Ok(true) });
            // saved after every step: a declined second prompt must not lose the first
            save(&*app.lock().map_err(err)?, K_CHANGED, &changed);
            done?;
        }
        Ok(())
    }
}

/// Waits up to eight seconds for a key or mouse button and gives the device's instance id.
#[tauri::command(async)]
pub fn waker_press() -> Option<String> {
    #[cfg(windows)]
    { win::press(std::time::Duration::from_secs(8)) }
    #[cfg(not(windows))]
    { None }
}

/// What Windows says woke the PC last.
#[tauri::command(async)]
pub fn waker_last() -> String {
    #[cfg(windows)]
    { win::last_wake() }
    #[cfg(not(windows))]
    { String::new() }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn node(id: &str, parent: &str, hw: &str, name: &str) -> Node { Node { id: id.into(), parent: parent.into(), hw: hw.into(), name: name.into(), present: true } }
    fn entry(name: &str, hw: &str) -> Entry { Entry { name: name.into(), hw: hw.into() } }

    fn pc() -> Scan {
        Scan {
            inputs: vec![("HID\\BT_PAD\\1".into(), "controller"), ("HID\\KB&MI_00\\1".into(), "keyboard"), ("HID\\KB&MI_01\\1".into(), "keyboard"), ("ACPI\\PNP0303\\1".into(), "keyboard"), ("HID\\SOFT\\1".into(), "mouse")],
            nodes: vec![
                node("HID\\BT_PAD\\1", "BTHENUM\\{00001124}_VID&0002054c_PID&0ce6\\2", "HID\\pad", ""),
                node("BTHENUM\\{00001124}_VID&0002054c_PID&0ce6\\2", "BTH\\MS_BTHBRB\\3", "BTHENUM\\pad", "Bluetooth-HID-Gerät"),
                node("BTH\\MS_BTHBRB\\3", "USB\\RADIO\\4", "BTH\\x", ""),
                node("HID\\KB&MI_00\\1", "USB\\VID_05AC&PID_0250&MI_00\\1", "HID\\kb&MI_00", ""),
                node("HID\\KB&MI_01\\1", "USB\\VID_05AC&PID_0250&MI_01\\1", "HID\\kb&MI_01", ""),
                node("USB\\VID_05AC&PID_0250&MI_00\\1", "USB\\VID_05AC&PID_0250\\9", "USB\\i0", ""),
                node("USB\\VID_05AC&PID_0250&MI_01\\1", "USB\\VID_05AC&PID_0250\\9", "USB\\i1", ""),
                node("USB\\VID_05AC&PID_0250\\9", "USB\\ROOT_HUB30\\5", "USB\\kb", "Keychron K2"),
                node("ACPI\\PNP0303\\1", "PCI\\x", "ACPI\\PNP0303", ""),
                node("HID\\SOFT\\1", "LBUS\\SOFT\\1", "HID\\soft", ""),
                node("LBUS\\SOFT\\1", "ROOT\\SUPPORT\\0", "LBUS\\soft", ""),
            ],
            ..Default::default()
        }
    }

    #[test]
    fn devices_are_grouped_and_matched_by_hardware_id_in_their_chain() {
        let mut s = pc();
        // the German names as Windows gives them; only the hardware id links them
        s.prog = vec![entry("HID-Tastatur (005)", "HID\\KB&MI_00"), entry("HID-Tastatur (006)", "hid\\kb&mi_01")];
        s.armed = vec![entry("HID-Tastatur (006)", "HID\\KB&MI_01")];
        let d = devices(&s, &[]);
        assert_eq!(d.iter().map(|d| (d.group.as_str(), d.name.as_str(), d.conn.as_str(), d.state.as_str())).collect::<Vec<_>>(), vec![
            ("controller", "PlayStation controller", "bluetooth", "cannot"),
            ("keyboard", "Keyboard", "builtin", "bios"),
            ("keyboard", "Keychron K2", "usb", "armed"),
        ]);
        assert_eq!((d[0].vp.as_str(), d[0].kind.as_str()), ("054c:0ce6", "ps"));
        assert_eq!(d[2].programmable.len(), 2);
        assert_eq!(d[2].hids.len(), 2);
    }

    #[test]
    fn two_of_the_same_model_stay_unknown_and_hubs_are_never_taken() {
        let mut s = pc();
        s.prog = vec![entry("a", "HID\\kb&MI_00"), entry("hub", "USB\\ROOT")];
        s.nodes.push(node("HID\\OTHER\\2", "PCI\\y", "HID\\kb&MI_00", ""));
        let d = devices(&s, &[]);
        assert_eq!(d.iter().find(|d| d.name == "Keychron K2").unwrap().state, "unknown");
    }

    #[test]
    fn only_obsydyns_own_changes_are_remembered_both_ways() {
        let mut m = Vec::new();
        remember(&mut m, "A", true, true);
        assert!(m.is_empty());
        remember(&mut m, "A", false, true);
        remember(&mut m, "A", true, true);
        assert_eq!(m, vec![Before { name: "A".into(), armed: false }]);
        remember(&mut m, "A", true, false);
        assert!(m.is_empty());
        remember(&mut m, "Mouse", true, false);
        assert_eq!(m[0].armed, true);
        assert!(safe_name("HID-konforme Maus (001)") && !safe_name("a\" /x") && !safe_name("a\\"));
    }

    #[test]
    fn an_unconfirmed_change_keeps_the_undo_and_a_declined_one_keeps_nothing() {
        let mut m = Vec::new();
        assert!(booked(&mut m, "A", false, true, Err("Not allowed. Nothing was changed.".into())).is_err());
        assert!(m.is_empty());
        assert!(booked(&mut m, "A", false, true, Ok(false)).is_err());
        assert_eq!(m, vec![Before { name: "A".into(), armed: false }]);
        // an unconfirmed undo must not forget it
        assert!(booked(&mut m, "A", true, false, Ok(false)).is_err());
        assert_eq!(m.len(), 1);
        assert!(booked(&mut m, "A", true, false, Ok(true)).is_ok());
        assert!(m.is_empty());
    }

    #[test]
    fn raw_input_paths_and_linux_devices_are_read() {
        assert_eq!(instance_of("\\\\?\\HID#VID_046D&PID_C52B&MI_00#7&1a&0&0000#{884b96c3-56ef}").as_deref(), Some("HID\\VID_046D&PID_C52B&MI_00\\7&1A&0&0000"));
        let proc = "I: Bus=0005 Vendor=054c Product=0ce6 Version=8100\nN: Name=\"Wireless Controller\"\nS: Sysfs=/devices/pci0/bt/input/input9\nH: Handlers=event9 js0\n\nI: Bus=0019 Vendor=0000 Product=0001 Version=0000\nN: Name=\"Power Button\"\nS: Sysfs=/devices/LNXSYSTM/input/input0\nH: Handlers=kbd event0\nB: EV=3\n\nI: Bus=0011 Vendor=0001 Product=0001 Version=ab54\nN: Name=\"AT Translated Set 2 keyboard\"\nS: Sysfs=/devices/platform/i8042/serio0/input/input3\nH: Handlers=sysrq kbd event3\nB: EV=120013\n";
        let d = parse_proc(proc);
        assert_eq!(d.iter().map(|d| (d.group, d.vp.as_str())).collect::<Vec<_>>(), vec![("controller", "054c:0ce6"), ("keyboard", "0001:0001")]);
    }

    /// Read-only look at this PC: cargo test --lib wakers::tests::this_pc -- --ignored --nocapture
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn this_pc() {
        let t = std::time::Instant::now();
        let s = scan().unwrap();
        for d in devices(&s, &[]) { println!("{} | {} | {} | {} | present {} | prog {:?} | armed {:?}", d.group, d.name, d.conn, d.state, d.present, d.programmable, d.armed) }
        println!("{:?}", t.elapsed());
    }
}
