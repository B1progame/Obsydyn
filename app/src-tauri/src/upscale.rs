//! Upscaling: what this PC can use, and what Obsydyn switches on when a game starts.
//! - DLSS (NVIDIA RTX): the game's own option. On Linux Obsydyn turns on what Proton needs for it
//!   (NVAPI) and the newest DLSS version for games it starts itself; on Windows DLSS is chosen in the
//!   game, and the NVIDIA app can push every game to the newest DLSS model.
//! - FSR (any graphics card): on Linux Proton's fullscreen FSR for games Obsydyn starts itself.
//! - Lossless Scaling (Windows, bought on Steam): a profile for the game, started with it, closed after it
//!   (see upscale/scaling.rs; lsfg-vk on Linux).
use serde::Serialize;
use std::path::PathBuf;

pub mod scaling;

#[derive(Serialize, Default, Clone)]
pub struct Caps { pub gpu: String, pub dlss: bool, pub fsr: bool, pub lossless: bool, pub nvidia_app: bool }

/// The NVIDIA graphics card's name, from the driver's own tool.
fn nvidia() -> Option<String> {
    #[cfg(windows)]
    let exe = PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| "C:/Windows".into())).join("System32").join("nvidia-smi.exe");
    #[cfg(not(windows))]
    let exe = PathBuf::from("nvidia-smi");
    let mut c = obsydyn_core::host::command(exe);
    c.args(["--query-gpu=name", "--format=csv,noheader"]);
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let o = c.output().ok().filter(|o| o.status.success())?;
    Some(String::from_utf8_lossy(&o.stdout).lines().next()?.trim().to_string()).filter(|n| !n.is_empty())
}

/// Lossless Scaling's program, in any Steam library.
pub fn lossless() -> Option<PathBuf> {
    crate::sources::steam_libraries().into_iter().map(|l| l.join("common/Lossless Scaling/LosslessScaling.exe")).find(|p| p.is_file())
}

#[cfg(windows)]
fn nvidia_app() -> Option<PathBuf> {
    let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| "C:/Program Files".into());
    [r"NVIDIA Corporation\NVIDIA app\CEF\NVIDIA app.exe", r"NVIDIA Corporation\NVIDIA App\CEF\NVIDIA App.exe"].iter().map(|p| PathBuf::from(&pf).join(p)).find(|p| p.is_file())
}

pub fn caps() -> Caps {
    let gpu = nvidia().unwrap_or_default();
    // DLSS needs an RTX card (the tensor cores)
    let dlss = gpu.to_uppercase().contains("RTX");
    #[cfg(windows)]
    { Caps { dlss, fsr: false, lossless: lossless().is_some(), nvidia_app: nvidia_app().is_some(), gpu } }
    #[cfg(not(windows))]
    { Caps { dlss, fsr: true, lossless: scaling::lsfg_vk(), nvidia_app: false, gpu } }
}

/// What a game Obsydyn starts itself gets for the chosen upscaler (Linux, through Proton).
pub fn env_for(choice: &str) -> Vec<(String, String)> {
    let kv = |k: &str, v: &str| (k.to_string(), v.to_string());
    if cfg!(windows) { return vec![] }
    match choice {
        "dlss" => vec![kv("PROTON_ENABLE_NVAPI", "1"), kv("DXVK_ENABLE_NVAPI", "1"), kv("PROTON_DLSS_UPGRADE", "1")],
        "fsr" => vec![kv("WINE_FULLSCREEN_FSR", "1"), kv("PROTON_FSR4_UPGRADE", "1")],
        _ => vec![],
    }
}

/// Lossless Scaling processes: their ids and when they started (seconds).
fn lossless_running() -> Vec<(u32, u64)> {
    let Ok(mut s) = sysinfo::System::new() else { return Vec::new() };
    s.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    s.processes().values().filter(|p| p.name().to_string_lossy().eq_ignore_ascii_case("LosslessScaling.exe")).map(|p| (p.pid().as_u32(), p.start_time())).collect()
}

/// The games that use it now, and when Obsydyn started it (None: it was the person's own, or is not running).
#[derive(Default)]
struct Session { games: std::collections::BTreeSet<String>, started: Option<u64> }
static SESSION: std::sync::Mutex<Option<Session>> = std::sync::Mutex::new(None);
fn session<T>(f: impl FnOnce(&mut Session) -> T) -> T { f(SESSION.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(Session::default)) }

/// Takes Obsydyn's profiles out of Lossless Scaling's settings again.
pub fn restore_lossless() -> Result<(), String> {
    if !lossless_running().is_empty() { return Err("Close Lossless Scaling first, then try again.".into()) }
    let file = scaling::settings_file().ok_or("Lossless Scaling has no settings file yet.")?;
    scaling::remove_ours(&file).map_err(|e| e.to_string())
}

/// The game no longer wants it: our profile for it stops scaling by itself.
pub fn lossless_off(title: &str) {
    let Some(file) = scaling::settings_file() else { return };
    if std::fs::read_to_string(&file).is_ok_and(|x| scaling::has_auto(&x, title)) && lossless_running().is_empty() { scaling::stop_auto(&file, title) }
}

/// Lossless Scaling for this game, on a thread of its own: its profile, the program, and where the
/// profile cannot scale by itself, its shortcut once the game is in front.
/// `restart_hint`: it runs already, so a profile for this game would only apply after its restart.
pub fn start_lossless(game: String, title: String, dir: PathBuf, program: PathBuf, plan: scaling::Plan, restart_hint: impl FnOnce() + Send + 'static) {
    session(|s| s.games.insert(game.clone()));
    std::thread::spawn(move || {
        let Some(exe) = lossless() else { return };
        let programs = scaling::programs(&dir, &program);
        let file = scaling::settings_file();
        let closed = lossless_running().is_empty();
        if let (true, Some(f)) = (closed, &file) { scaling::save_profile(f, &title, &programs, plan); }
        let xml = file.as_ref().and_then(|f| std::fs::read_to_string(f).ok()).unwrap_or_default();
        let auto = scaling::has_auto(&xml, &title) || scaling::own_profile(&xml, &programs) == Some(true);
        if closed {
            let now = obsydyn_core::store::unix_now() as u64;
            let mut c = std::process::Command::new(&exe);
            if let Some(d) = exe.parent() { c.current_dir(d); }
            if c.spawn().is_ok() { session(|s| s.started = Some(now)) }
            // the game may have ended again in the meantime
            if session(|s| !s.games.contains(&game)) { close_ours(); return }
        }
        if auto { return }
        if !closed { restart_hint() }
        let Some(keys) = scaling::hotkey(&xml) else { return };
        let until = std::time::Instant::now() + std::time::Duration::from_secs(180);
        let mut front = 0;
        while std::time::Instant::now() < until && session(|s| s.games.contains(&game)) {
            std::thread::sleep(std::time::Duration::from_secs(1));
            front = if crate::borderless::front(&dir) { front + 1 } else { 0 };
            // a few seconds in front: the game's picture is there and the frame is off
            if front >= 6 { press(&keys); return }
        }
    });
}

/// The game ended: Lossless Scaling closes too, if Obsydyn started it and no other game uses it.
pub fn ended(game: &str) {
    if session(|s| s.games.remove(game) && s.games.is_empty() && s.started.is_some()) { std::thread::spawn(close_ours); }
}

fn close_ours() {
    let Some(at) = session(|s| if s.games.is_empty() { s.started.take() } else { None }) else { return };
    // only what appeared when we started it: one the person opened later stays
    let ours = || lossless_running().into_iter().filter(|p| p.1 + 2 >= at && p.1 <= at + 30).map(|p| p.0).collect::<Vec<u32>>();
    let ids = ours();
    if ids.is_empty() { return }
    ask_to_close(&ids);
    std::thread::sleep(std::time::Duration::from_secs(4));
    let left = ours();
    let Ok(mut s) = sysinfo::System::new() else { return };
    s.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    for p in s.processes().values().filter(|p| left.contains(&p.pid().as_u32())) { p.kill(); }
}

#[cfg(windows)]
fn ask_to_close(ids: &[u32]) {
    use windows_sys::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE};
    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        let ids = &*(l as *const Vec<u32>);
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        if ids.contains(&pid) { PostMessageW(h, WM_CLOSE, 0, 0); }
        1
    }
    let ids = ids.to_vec();
    unsafe { EnumWindows(Some(each), &ids as *const Vec<u32> as LPARAM) };
}
#[cfg(not(windows))]
fn ask_to_close(_ids: &[u32]) {}

/// Presses a shortcut (modifiers first) as the keyboard would.
#[cfg(windows)]
fn press(keys: &[u16]) {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP};
    let key = |vk: u16, flags: u32| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } };
    let all: Vec<INPUT> = keys.iter().map(|&k| key(k, 0)).chain(keys.iter().rev().map(|&k| key(k, KEYEVENTF_KEYUP))).collect();
    unsafe { SendInput(all.len() as u32, all.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
}
#[cfg(not(windows))]
fn press(_keys: &[u16]) {}

/// Opens the NVIDIA app, where DLSS Override sets the newest DLSS model for every game.
pub fn open_nvidia_app() -> Result<(), String> {
    #[cfg(windows)]
    { let p = nvidia_app().ok_or("The NVIDIA app is not installed. It comes from nvidia.com/apps.")?; std::process::Command::new(p).spawn().map(|_| ()).map_err(|e| e.to_string()) }
    #[cfg(not(windows))]
    { Err("The NVIDIA app is only for Windows".into()) }
}

#[cfg(test)]
mod tests {
    #[test]
    fn sets_proton_for_the_chosen_upscaler() {
        if cfg!(windows) { assert!(super::env_for("dlss").is_empty()); return }
        assert!(super::env_for("dlss").iter().any(|(k, _)| k == "PROTON_ENABLE_NVAPI"));
        assert!(super::env_for("off").is_empty());
    }

    #[test]
    #[ignore = "reads this machine"]
    fn prints_caps() { let c = super::caps(); println!("gpu {} dlss {} fsr {} lossless {} nvidia_app {}", c.gpu, c.dlss, c.fsr, c.lossless, c.nvidia_app); }
}
