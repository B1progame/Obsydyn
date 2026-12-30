//! Start and boot: resume after sleep, bringing Obsydyn (or a running game) to the front, handheld
//! detection and the system battery, Wake on LAN, and the support log zip.
//!
//! Everything that can be decided without the system is a plain function with a test; the parts that
//! talk to Windows or Linux are thin and marked as untested where they have not run on that system.

use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};

use super::{err, Shared};

static APP: OnceLock<AppHandle> = OnceLock::new();

// ------------------------------------------------------------------ start flags

#[derive(serde::Serialize)]
pub struct StartFlags {
    /// started by the system's start entry (`--boot`, or `--autostart` of the family accounts)
    pub boot: bool,
}

pub fn flags_from(args: &[String]) -> StartFlags {
    StartFlags { boot: args.iter().any(|a| a == "--boot" || a == "--autostart") }
}

#[tauri::command(async)]
pub fn start_flags() -> StartFlags {
    let mut f = flags_from(&std::env::args().collect::<Vec<_>>());
    f.boot |= BOOT_ASKED.load(std::sync::atomic::Ordering::SeqCst);
    f
}

/// A later start entry passed `--boot` to the copy that was already running.
static BOOT_ASKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[derive(Debug, PartialEq)]
pub enum Second { Raise, Boot, Ignore }

/// What a second launch asks of the running window. A quiet start entry must not push it forward.
pub fn second_wants(args: &[String]) -> Second {
    if args.iter().any(|a| a == "--boot") { Second::Boot }
    else if args.iter().any(|a| a == "--autostart") { Second::Ignore }
    else { Second::Raise }
}

pub fn second_launch(app: &AppHandle, args: &[String]) {
    let want = second_wants(args);
    if want == Second::Boot {
        BOOT_ASKED.store(true, std::sync::atomic::Ordering::SeqCst);
        let _ = app.emit("start-event", "boot");
    }
    if want != Second::Ignore { if let Some(w) = app.get_webview_window("main") { let _ = bring_to_front(w); } }
}

// ------------------------------------------------------------------ resume after sleep

/// Starts the listener for the system waking up. It emits `start-event` with "resume".
pub fn install(app: AppHandle) {
    let _ = APP.set(app);
    #[cfg(windows)]
    std::thread::spawn(win::power_loop);
    #[cfg(not(windows))]
    std::thread::spawn(linux_resume_loop);
}

fn emit_resume() {
    use std::sync::atomic::{AtomicU64, Ordering};
    static LAST: AtomicU64 = AtomicU64::new(0);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    // Windows sends two messages for one wake
    if now.saturating_sub(LAST.swap(now, Ordering::SeqCst)) < 5 { return }
    if let Some(app) = APP.get() {
        // lock here, so a PIN is asked even if the interface is slow to wake or misses the event
        if let Ok(a) = app.state::<std::sync::Mutex<crate::App>>().lock() { crate::familyx::lock_at_start(&a); }
        let _ = app.emit("start-event", "resume");
    }
}

/// `dbus-monitor` prints one line for the signal and the next line holds its argument:
/// "boolean true" going to sleep, "boolean false" coming back.
#[cfg_attr(windows, allow(dead_code))]
pub fn resumed_after(prev_was_signal: bool, line: &str) -> bool {
    prev_was_signal && line.trim() == "boolean false"
}

#[cfg(not(windows))]
fn linux_resume_loop() {
    use std::io::{BufRead, BufReader};
    use std::process::Stdio;
    loop {
        let mut c = obsydyn_core::host::command("dbus-monitor");
        // it ends with Obsydyn: left alone it keeps the Flatpak's sandbox alive, and the old copy never goes away
        #[cfg(target_os = "linux")]
        {
            use std::os::unix::process::CommandExt;
            // SAFETY: prctl is async-signal-safe and touches only the new process
            unsafe { c.pre_exec(|| { libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM); Ok(()) }); }
        }
        let child = c
            .args(["--system", "type='signal',interface='org.freedesktop.login1.Manager',member='PrepareForSleep'"])
            .stdout(Stdio::piped()).stderr(Stdio::null()).stdin(Stdio::null()).spawn();
        let Ok(mut child) = child else { return };
        if let Some(out) = child.stdout.take() {
            let mut sig = false;
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                if resumed_after(sig, &line) { emit_resume() }
                sig = line.contains("member=PrepareForSleep");
            }
        }
        let _ = child.wait();
        std::thread::sleep(std::time::Duration::from_secs(30));
    }
}

// ------------------------------------------------------------------ bringing windows forward

#[tauri::command(async)]
pub fn bring_to_front(window: tauri::WebviewWindow) -> Result<(), String> {
    let _ = window.unminimize();
    let _ = window.show();
    #[cfg(windows)]
    if let Ok(h) = window.hwnd() { win::raise(h.0 as isize) }
    let r = window.set_focus().map_err(err);
    // KDE under Wayland: a minimized window cannot come back by itself, the window manager has to do it
    #[cfg(target_os = "linux")]
    crate::linuxdesk::own_window(true, false);
    r
}

/// Whether Obsydyn may push itself forward after sleep: never over another program that fills a screen.
pub fn may_raise(ours: bool, shell: bool, fills_screen: bool) -> bool { ours || shell || !fills_screen }

/// After sleep. Linux has no reliable way to ask what is in front, so there it only keeps a focus it already has.
#[tauri::command(async)]
pub fn resume_front(window: tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    let ok = win::front_allows_raise();
    #[cfg(not(windows))]
    let ok = window.is_focused().unwrap_or(false);
    if ok { bring_to_front(window) } else { Ok(()) }
}

/// Brings a running game's window forward. Ok(false): no window of it was found.
#[tauri::command(async)]
pub fn focus_game(app: Shared, game: String) -> Result<bool, String> {
    let (pid, pids, dir) = {
        let a = app.lock().map_err(err)?;
        let Some(r) = a.runs.get(&game) else { return Ok(false) };
        // the store's link helper, then the game's own processes (an anti-cheat game may hide its path)
        (r.handle.id(), [vec![r.handle.id()], r.handle.game_pids().to_vec()].concat(), r.dir.clone())
    };
    #[cfg(windows)]
    { let _ = pid; Ok(win::focus_windows(&pids, dir.as_deref())) }
    #[cfg(not(windows))]
    {
        let _ = pids;
        #[cfg(target_os = "linux")]
        if let Some(done) = crate::linuxdesk::focus_game(dir.as_deref()) { return Ok(done) }
        // best effort on X11 / XWayland; inside gamescope the game already has the screen
        let ok = |cmd: &str, args: &[&str]| obsydyn_core::host::command(cmd).args(args).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().map(|s| s.success()).unwrap_or(false);
        let p = pid.to_string();
        Ok(ok("xdotool", &["search", "--pid", &p, "windowactivate"]))
    }
}

#[cfg(windows)]
mod win {
    use std::path::{Path, PathBuf};
    use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP, VK_MENU};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    pub fn front_allows_raise() -> bool {
        use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        unsafe {
            let h = GetForegroundWindow();
            if h.is_null() { return true }
            let mut pid = 0u32;
            GetWindowThreadProcessId(h, &mut pid);
            let mut cls = [0u16; 64];
            let n = GetClassNameW(h, cls.as_mut_ptr(), cls.len() as i32).max(0) as usize;
            let shell = matches!(String::from_utf16_lossy(&cls[..n]).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd");
            let mut r: RECT = std::mem::zeroed();
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            let fills = GetWindowRect(h, &mut r) != 0 && GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut mi) != 0
                && r.left <= mi.rcMonitor.left && r.top <= mi.rcMonitor.top && r.right >= mi.rcMonitor.right && r.bottom >= mi.rcMonitor.bottom;
            super::may_raise(pid == std::process::id(), shell, fills)
        }
    }

    pub fn raise(h: isize) {
        unsafe {
            let h = h as HWND;
            if IsIconic(h) != 0 { ShowWindow(h, SW_RESTORE); }
            // Windows only lets the foreground program give the front away; a tap on Alt counts as input
            keybd_event(VK_MENU as u8, 0, 0, 0);
            keybd_event(VK_MENU as u8, 0, KEYEVENTF_KEYUP, 0);
            SetForegroundWindow(h);
        }
    }

    struct Ctx<'a> { pids: &'a [u32], dir: Option<&'a Path>, best: Option<(i64, isize)> }

    fn exe_of(pid: u32) -> Option<PathBuf> {
        unsafe {
            let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if p.is_null() { return None }
            let mut buf = [0u16; 1024];
            let mut n = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut n);
            CloseHandle(p);
            (ok != 0).then(|| PathBuf::from(String::from_utf16_lossy(&buf[..n as usize])))
        }
    }

    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        let ctx = &mut *(l as *mut Ctx);
        if IsWindowVisible(h) == 0 || !GetWindow(h, GW_OWNER).is_null() { return 1 }
        if GetWindowLongPtrW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW != 0 { return 1 }
        let mut r: RECT = std::mem::zeroed();
        GetWindowRect(h, &mut r);
        let area = (r.right - r.left) as i64 * (r.bottom - r.top) as i64;
        // a minimized window reports a tiny rectangle: still a candidate, but a weak one
        let area = if IsIconic(h) != 0 { 1 } else { area };
        if area < 1 || (area > 1 && (r.right - r.left < 300 || r.bottom - r.top < 200)) { return 1 }
        // never a File Explorer window: not by its class, not by its program
        let mut cls = [0u16; 64];
        let n = GetClassNameW(h, cls.as_mut_ptr(), cls.len() as i32).max(0) as usize;
        let cls = String::from_utf16_lossy(&cls[..n]);
        if cls == "CabinetWClass" || cls == "ExploreWClass" { return 1 }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        if exe_of(pid).and_then(|e| e.file_name().map(|n| n.to_string_lossy().eq_ignore_ascii_case("explorer.exe"))).unwrap_or(false) { return 1 }
        let mine = ctx.pids.contains(&pid) || ctx.dir.map(|d| exe_of(pid).map(|e| e.starts_with(d)).unwrap_or(false)).unwrap_or(false);
        if mine && ctx.best.map(|b| area > b.0).unwrap_or(true) { ctx.best = Some((area, h as isize)) }
        1
    }

    pub fn focus_windows(pids: &[u32], dir: Option<&Path>) -> bool {
        let mut ctx = Ctx { pids, dir, best: None };
        unsafe { EnumWindows(Some(each), &mut ctx as *mut Ctx as LPARAM) };
        let Some((_, h)) = ctx.best else { return false };
        raise(h);
        // Windows may only let it blink in the taskbar: then this was not it, and it is tried again
        std::thread::sleep(std::time::Duration::from_millis(150));
        let pid = |h: HWND| { let mut p = 0u32; unsafe { GetWindowThreadProcessId(h, &mut p) }; p };
        pid(unsafe { GetForegroundWindow() }) == pid(h as HWND)
    }

    unsafe extern "system" fn proc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        if m == WM_POWERBROADCAST && (w == PBT_APMRESUMEAUTOMATIC as usize || w == PBT_APMRESUMESUSPEND as usize) { super::emit_resume() }
        DefWindowProcW(h, m, w, l)
    }

    /// A hidden window whose only job is to receive the power messages.
    pub fn power_loop() {
        unsafe {
            let class: Vec<u16> = "ObsydynPower\0".encode_utf16().collect();
            let mut wc: WNDCLASSW = std::mem::zeroed();
            wc.lpfnWndProc = Some(proc);
            wc.hInstance = GetModuleHandleW(std::ptr::null());
            wc.lpszClassName = class.as_ptr();
            if RegisterClassW(&wc) == 0 { return }
            let h = CreateWindowExW(0, class.as_ptr(), class.as_ptr(), 0, 0, 0, 0, 0, std::ptr::null_mut(), std::ptr::null_mut(), wc.hInstance, std::ptr::null());
            if h.is_null() { return }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }
}

// ------------------------------------------------------------------ handheld and battery

/// The handheld a machine is, from its DMI / BIOS names. None: an ordinary PC.
pub fn handheld_match(vendor: &str, product: &str, version: &str) -> Option<&'static str> {
    let all = format!("{vendor} {product} {version}").to_lowercase();
    let p = product.trim().to_lowercase();
    if p == "jupiter" || p == "galileo" || all.contains("steam deck") { return Some("Steam Deck") }
    if all.contains("rog ally") { return Some("ROG Ally") }
    // Lenovo lists the Legion Go by machine type: 83E1 (Go), 83L3 / 83N6 / 83Q2 / 83Q3 (Go S)
    if all.contains("legion go") || (vendor.to_lowercase().contains("lenovo") && ["83e1", "83l3", "83n6", "83q2", "83q3"].contains(&p.as_str())) { return Some("Legion Go") }
    None
}

#[derive(serde::Serialize, Clone, PartialEq, Debug)]
pub struct SysBattery { pub pct: u8, pub charging: bool }

/// One `/sys/class/power_supply` entry as the PC's own battery (not a controller, mouse or mains plug).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn sys_battery_entry(kind: &str, scope: &str, capacity: &str, status: &str) -> Option<SysBattery> {
    if kind.trim() != "Battery" || scope.trim() == "Device" { return None }
    let pct = capacity.trim().parse::<u8>().ok().filter(|p| *p <= 100)?;
    Some(SysBattery { pct, charging: matches!(status.trim(), "Charging" | "Full") })
}

#[cfg(not(windows))]
fn battery_now() -> Option<SysBattery> {
    let rd = |d: &Path, f: &str| std::fs::read_to_string(d.join(f)).unwrap_or_default();
    for e in std::fs::read_dir("/sys/class/power_supply").ok()?.flatten() {
        let d = e.path();
        if let Some(b) = sys_battery_entry(&rd(&d, "type"), &rd(&d, "scope"), &rd(&d, "capacity"), &rd(&d, "status")) { return Some(b) }
    }
    None
}

#[cfg(windows)]
fn battery_now() -> Option<SysBattery> {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    let mut s: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut s) } == 0 || s.BatteryFlag == 128 || s.BatteryLifePercent > 100 { return None }
    Some(SysBattery { pct: s.BatteryLifePercent, charging: s.ACLineStatus == 1 })
}

#[derive(serde::Serialize)]
pub struct Handheld { pub model: Option<String>, pub battery: Option<SysBattery> }

fn dmi() -> (String, String, String) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let q = |name: &str| {
            let out = std::process::Command::new("reg").args(["query", r"HKLM\HARDWARE\DESCRIPTION\System\BIOS", "/v", name]).creation_flags(0x0800_0000).output().ok()?;
            let s = String::from_utf8_lossy(&out.stdout).into_owned();
            s.lines().find(|l| l.contains("REG_SZ")).and_then(|l| l.split("REG_SZ").nth(1)).map(|v| v.trim().to_string())
        };
        (q("SystemManufacturer").unwrap_or_default(), q("SystemProductName").unwrap_or_default(), q("SystemVersion").unwrap_or_default())
    }
    #[cfg(not(windows))]
    {
        let rd = |f: &str| std::fs::read_to_string(format!("/sys/class/dmi/id/{f}")).unwrap_or_default().trim().to_string();
        (rd("sys_vendor"), rd("product_name"), rd("product_version"))
    }
}

#[tauri::command(async)]
pub fn handheld_info() -> Handheld {
    let (v, p, ver) = dmi();
    Handheld { model: handheld_match(&v, &p, &ver).map(String::from), battery: battery_now() }
}

#[tauri::command(async)]
pub fn sys_battery() -> Option<SysBattery> { battery_now() }

// ------------------------------------------------------------------ Wake on LAN

/// "AA:BB:CC:DD:EE:FF", with dashes or none, as six bytes.
pub fn parse_mac(s: &str) -> Option<[u8; 6]> {
    let hex: String = s.chars().filter(|c| !matches!(c, ':' | '-' | '.' | ' ')).collect();
    if hex.len() != 12 || !hex.chars().all(|c| c.is_ascii_hexdigit()) { return None }
    let mut m = [0u8; 6];
    for i in 0..6 { m[i] = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).ok()? }
    Some(m)
}

/// Six 0xFF bytes, then the MAC sixteen times.
pub fn magic_packet(mac: [u8; 6]) -> Vec<u8> {
    let mut p = vec![0xFFu8; 6];
    for _ in 0..16 { p.extend_from_slice(&mac) }
    p
}

#[tauri::command(async)]
pub fn wol_send(mac: String) -> Result<(), String> {
    let m = parse_mac(&mac).ok_or("That is not a MAC address (like AA:BB:CC:DD:EE:FF)")?;
    let sock = std::net::UdpSocket::bind("0.0.0.0:0").map_err(err)?;
    sock.set_broadcast(true).map_err(err)?;
    let pkt = magic_packet(m);
    // port 9 is the usual one, 7 the old one; both cost nothing
    for port in [9u16, 7] { sock.send_to(&pkt, ("255.255.255.255", port)).map_err(err)?; }
    Ok(())
}

// ------------------------------------------------------------------ support log

/// Replaces the account name, home folder and PC name in a text.
pub fn redact(text: &str, names: &[(String, &str)]) -> String {
    let mut out = text.to_string();
    // longest first, so a home folder goes before the user name inside it
    let mut list: Vec<&(String, &str)> = names.iter().filter(|(n, _)| n.len() >= 2).collect();
    list.sort_by_key(|(n, _)| std::cmp::Reverse(n.len()));
    for (n, to) in list {
        for variant in [n.clone(), n.replace('\\', "/"), n.replace('/', "\\"), n.to_lowercase(), n.to_uppercase()] {
            if !variant.is_empty() { out = out.replace(&variant, to) }
        }
    }
    out
}

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for &b in data {
        c ^= b as u32;
        for _ in 0..8 { c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 } }
    }
    !c
}

/// A zip file with stored (uncompressed) entries; the logs are small.
pub fn zip_stored(files: &[(String, Vec<u8>)]) -> Vec<u8> {
    let mut out = Vec::new();
    let mut central = Vec::new();
    for (name, data) in files {
        let off = out.len() as u32;
        let crc = crc32(data);
        let n = name.as_bytes();
        let head = |v: &mut Vec<u8>, central: bool| {
            if central { v.extend_from_slice(&0x0201_4b50u32.to_le_bytes()); v.extend_from_slice(&20u16.to_le_bytes()) } else { v.extend_from_slice(&0x0403_4b50u32.to_le_bytes()) }
            v.extend_from_slice(&20u16.to_le_bytes()); // version needed
            v.extend_from_slice(&0x0800u16.to_le_bytes()); // utf-8 names
            v.extend_from_slice(&0u16.to_le_bytes()); // stored
            v.extend_from_slice(&0u16.to_le_bytes()); // time
            v.extend_from_slice(&0x21u16.to_le_bytes()); // date: 1980-01-01
            v.extend_from_slice(&crc.to_le_bytes());
            v.extend_from_slice(&(data.len() as u32).to_le_bytes());
            v.extend_from_slice(&(data.len() as u32).to_le_bytes());
            v.extend_from_slice(&(n.len() as u16).to_le_bytes());
            v.extend_from_slice(&0u16.to_le_bytes()); // extra
            if central { v.extend_from_slice(&[0u8; 10]); v.extend_from_slice(&off.to_le_bytes()) }
            v.extend_from_slice(n);
        };
        head(&mut out, false);
        out.extend_from_slice(data);
        head(&mut central, true);
    }
    let cd_off = out.len() as u32;
    out.extend_from_slice(&central);
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&[0, 0, 0, 0]);
    out.extend_from_slice(&(files.len() as u16).to_le_bytes());
    out.extend_from_slice(&(files.len() as u16).to_le_bytes());
    out.extend_from_slice(&(central.len() as u32).to_le_bytes());
    out.extend_from_slice(&cd_off.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes());
    out
}

fn tail(p: &Path, max: usize) -> Option<String> {
    let b = std::fs::read(p).ok()?;
    let b = if b.len() > max { &b[b.len() - max..] } else { &b[..] };
    Some(String::from_utf8_lossy(b).into_owned())
}

/// Writes the zip, opens its folder, and returns the file's name (the folder shows the rest).
#[tauri::command(async)]
pub fn save_support_log(h: AppHandle, notes: String) -> Result<String, String> {
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).unwrap_or_default();
    let user = std::env::var("USERNAME").or_else(|_| std::env::var("USER")).unwrap_or_default();
    let pc = std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).unwrap_or_default();
    let names = vec![(home, "<home>"), (user, "<user>"), (pc, "<pc>")];
    let names: Vec<(String, &str)> = names.into_iter().collect();
    let (v, p, ver) = dmi();
    let sys = super::setup::info();
    let info = format!(
        "Obsydyn {}\nOS: {} ({})\nArchitecture: {}\nMachine: {} {} {}\nHandheld: {}\nSystem battery: {}\nSession: {}\n",
        env!("CARGO_PKG_VERSION"), sys.os, sys.distro, std::env::consts::ARCH, v, p, ver,
        handheld_match(&v, &p, &ver).unwrap_or("no"),
        battery_now().map(|b| format!("{}%{}", b.pct, if b.charging { " charging" } else { "" })).unwrap_or_else(|| "none".into()),
        std::env::var("XDG_CURRENT_DESKTOP").unwrap_or_default(),
    );
    let mut files: Vec<(String, Vec<u8>)> = vec![
        ("version-and-system.txt".into(), redact(&info, &names).into_bytes()),
        ("notifications.txt".into(), redact(&notes, &names).into_bytes()),
    ];
    // any log files in the app's data folder (Obsydyn keeps none of its own yet; this picks up what exists)
    if let Ok(dir) = h.path().app_data_dir() {
        for sub in [dir.clone(), dir.join("logs")] {
            for e in std::fs::read_dir(&sub).into_iter().flatten().flatten() {
                let path = e.path();
                let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
                if path.is_file() && (name.ends_with(".log") || name.ends_with(".log.txt")) {
                    if let Some(t) = tail(&path, 400_000) { files.push((format!("logs/{}", redact(&name, &names)), redact(&t, &names).into_bytes())) }
                }
            }
        }
    }
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let name = format!("obsydyn-support-{stamp}.zip");
    let zip = zip_stored(&files);
    // Documents first; when Windows' protection refuses, a folder of Obsydyn's own in the profile
    let mut dirs: Vec<PathBuf> = vec![];
    if let Ok(d) = h.path().document_dir() { dirs.push(d.join("Obsydyn Support")) }
    if let Some(home) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) { dirs.push(PathBuf::from(home).join("Obsydyn").join("Support")) }
    if let Ok(d) = h.path().app_data_dir() { dirs.push(d.join("Support")) }
    let mut last = String::from("no folder to save in");
    let mut saved: Option<PathBuf> = None;
    for d in dirs { match std::fs::create_dir_all(&d).and_then(|_| std::fs::write(d.join(&name), &zip)) { Ok(()) => { saved = Some(d); break } Err(e) => last = e.to_string() } }
    let out_dir = saved.ok_or(last)?;
    #[cfg(windows)]
    { let _ = std::process::Command::new("explorer").arg(format!("/select,{}", out_dir.join(&name).display())).spawn(); }
    #[cfg(not(windows))]
    { let _ = obsydyn_core::host::command("xdg-open").arg(&out_dir).spawn(); }
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_second_launch_raises_takes_the_boot_game_or_stays_quiet() {
        let a = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(second_wants(&a(&["obsydyn"])), Second::Raise);
        assert_eq!(second_wants(&a(&["obsydyn", "--autostart"])), Second::Ignore);
        assert_eq!(second_wants(&a(&["obsydyn", "--autostart", "--boot"])), Second::Boot);
    }

    #[test]
    fn after_sleep_another_fullscreen_program_stays_in_front() {
        assert!(!may_raise(false, false, true));
        assert!(may_raise(true, false, true) && may_raise(false, true, true) && may_raise(false, false, false));
    }

    #[test]
    fn flags() {
        assert!(flags_from(&["x".into(), "--boot".into()]).boot);
        assert!(flags_from(&["x".into(), "--autostart".into()]).boot);
        assert!(!flags_from(&["x".into()]).boot);
    }

    #[test]
    fn resume_signal() {
        assert!(resumed_after(true, "   boolean false"));
        assert!(!resumed_after(true, "   boolean true"));
        assert!(!resumed_after(false, "   boolean false"));
    }

    #[test]
    fn handhelds() {
        assert_eq!(handheld_match("Valve", "Jupiter", "1"), Some("Steam Deck"));
        assert_eq!(handheld_match("Valve", "Galileo", "1"), Some("Steam Deck"));
        assert_eq!(handheld_match("ASUSTeK COMPUTER INC.", "ROG Ally RC71L_RC71L", ""), Some("ROG Ally"));
        assert_eq!(handheld_match("ASUSTeK COMPUTER INC.", "ROG Ally X RC72LA", ""), Some("ROG Ally"));
        assert_eq!(handheld_match("LENOVO", "83E1", "Legion Go 8APU1"), Some("Legion Go"));
        assert_eq!(handheld_match("LENOVO", "83L3", ""), Some("Legion Go"));
        assert_eq!(handheld_match("ASUSTeK COMPUTER INC.", "ROG Strix G16", ""), None);
        assert_eq!(handheld_match("LENOVO", "82K2", "Legion 5"), None);
    }

    #[test]
    fn system_battery() {
        assert_eq!(sys_battery_entry("Battery\n", "System\n", "64\n", "Discharging\n"), Some(SysBattery { pct: 64, charging: false }));
        assert_eq!(sys_battery_entry("Battery", "", "90", "Charging"), Some(SysBattery { pct: 90, charging: true }));
        // a controller or mouse (scope Device), mains, junk
        assert!(sys_battery_entry("Battery", "Device", "50", "Discharging").is_none());
        assert!(sys_battery_entry("Mains", "", "1", "").is_none());
        assert!(sys_battery_entry("Battery", "", "abc", "").is_none());
        assert!(sys_battery_entry("Battery", "", "180", "").is_none());
    }

    #[test]
    fn magic() {
        let m = parse_mac("aa-bb-cc-dd-ee-0f").unwrap();
        assert_eq!(m, [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x0f]);
        assert_eq!(parse_mac("AA:BB:CC:DD:EE:FF"), Some([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]));
        assert!(parse_mac("AA:BB:CC:DD:EE").is_none());
        assert!(parse_mac("GG:BB:CC:DD:EE:FF").is_none());
        let p = magic_packet(m);
        assert_eq!(p.len(), 102);
        assert!(p[..6].iter().all(|b| *b == 0xFF));
        assert_eq!(&p[96..], &m);
    }

    #[test]
    fn redacts_names() {
        let names = vec![(r"C:\Users\Anna Beispiel".to_string(), "<home>"), ("Anna Beispiel".to_string(), "<user>"), ("ANNA-PC".to_string(), "<pc>")];
        let t = redact(r"error in C:\Users\Anna Beispiel\AppData and c:/users/anna beispiel/x on ANNA-PC by anna beispiel", &names);
        assert!(!t.to_lowercase().contains("anna"), "{t}");
        assert!(t.contains("<home>\\AppData"));
        // a one-letter name is not replaced everywhere
        assert_eq!(redact("abc", &[("a".into(), "<user>")]), "abc");
    }

    #[test]
    fn zip_layout() {
        let z = zip_stored(&[("a.txt".into(), b"hello".to_vec()), ("b/c.txt".into(), b"world!".to_vec())]);
        assert_eq!(&z[..4], &[0x50, 0x4b, 3, 4]);
        // end of central directory: two entries
        let e = z.len() - 22;
        assert_eq!(&z[e..e + 4], &[0x50, 0x4b, 5, 6]);
        assert_eq!(u16::from_le_bytes([z[e + 10], z[e + 11]]), 2);
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }
}
