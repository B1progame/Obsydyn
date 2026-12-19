//! Performance and system: a profile per game (applied when it starts, undone when it ends), live
//! frame rate, power plan, HDR, keeping the PC awake while downloads run.
//!
//! Honest limits:
//! - A game's real frame rate needs the graphics system's present events (ETW), which Windows only gives
//!   to administrators and the "Performance Log Users" group. Obsydyn therefore reads PresentMon's
//!   console program when the person has installed it, and shows system load otherwise.
//! - Linux: MangoHud draws and limits the frame rate. Windows has no safe frame limiter outside the driver.
//! - Fan curves, TDP registers and MSRs are never touched. Only power-profiles-daemon (Linux) and
//!   Windows power plans are switched, both through their own tools.
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

// ------------------------------------------------------------ the profile

#[derive(Deserialize, Serialize, Default, Clone, Debug, PartialEq)]
pub struct Profile {
    /// "" = like all games, "on", "off": the frame rate overlay (MangoHud on Linux, Obsydyn's own on Windows)
    #[serde(default)] pub hud: String,
    /// Linux only (MangoHud fps_limit); 0 = no limit
    #[serde(default)] pub cap: u32,
    /// refresh rate to switch the screen to while the game runs; 0 = leave it
    #[serde(default)] pub hz: u32,
    /// "", "performance", "balanced", "saver"
    #[serde(default)] pub power: String,
}

pub fn parse_profile(json: &str) -> Profile { serde_json::from_str(json).unwrap_or_default() }

/// Whether the overlay is on for this game: its own choice, else the global default.
pub fn hud_on(p: &Profile, global_default: bool) -> bool {
    match p.hud.as_str() { "on" => true, "off" => false, _ => global_default }
}

/// MangoHud's environment: shown, limited, or only limited (no_display).
pub fn mango_env(show: bool, cap: u32) -> Vec<(String, String)> {
    if !show && cap == 0 { return vec![] }
    let mut cfg = Vec::new();
    if cap > 0 { cfg.push(format!("fps_limit={cap}")) }
    if !show { cfg.push("no_display".into()) }
    let mut v = vec![("MANGOHUD".to_string(), "1".to_string())];
    if !cfg.is_empty() { v.push(("MANGOHUD_CONFIG".into(), cfg.join(","))) }
    v
}

pub fn on_path(name: &str) -> bool {
    // the games start on the host: inside the Flatpak the sandbox's own PATH shows nothing of it
    if cfg!(not(windows)) && crate::proton::on_path(name).is_some() { return true }
    std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|d| d.join(name).is_file() || d.join(format!("{name}.exe")).is_file()))
}

fn mangohud_installed() -> bool {
    cfg!(not(windows)) && (on_path("mangohud") || std::path::Path::new("/usr/lib/mangohud").exists() || std::path::Path::new("/usr/lib64/mangohud").exists())
}

// ------------------------------------------------------------ commands run quietly

fn quiet(program: &str, args: &[&str]) -> Option<String> {
    let mut c: Command = if cfg!(windows) { Command::new(program) } else { obsydyn_core::host::command(program) };
    c.args(args).stdin(Stdio::null());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let o = c.output().ok()?;
    o.status.success().then(|| String::from_utf8_lossy(&o.stdout).into_owned())
}

// ------------------------------------------------------------ power

const WIN_PLANS: [(&str, &str); 3] = [("performance", "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c"), ("balanced", "381b4222-f694-41f0-9685-ff5bb260df2e"), ("saver", "a1841308-3541-4fab-bc81-f71556f20b4a")];

/// "Power Scheme GUID: 381b4222-... (Balanced)" gives the GUID, in any language.
pub fn parse_guid(out: &str) -> Option<String> {
    out.split_whitespace().find(|w| w.len() == 36 && w.matches('-').count() == 4 && w.chars().all(|c| c.is_ascii_hexdigit() || c == '-')).map(|w| w.to_lowercase())
}

/// The profile names `powerprofilesctl list` shows: "* balanced:" or "  performance:".
pub fn parse_ppd_list(out: &str) -> Vec<String> {
    out.lines().filter_map(|l| {
        let t = l.trim().trim_start_matches('*').trim();
        let n = t.strip_suffix(':')?;
        matches!(n, "performance" | "balanced" | "power-saver").then(|| n.to_string())
    }).collect()
}

fn ppd_name(p: &str) -> &str { if p == "saver" { "power-saver" } else { p } }
fn ppd_back(p: &str) -> &str { if p == "power-saver" { "saver" } else { p } }

/// The power profiles this PC can switch between ("performance", "balanced", "saver"), fewer than two: none.
pub fn power_options() -> Vec<String> {
    let v: Vec<String> = if cfg!(windows) {
        let list = quiet("powercfg", &["/list"]).unwrap_or_default().to_lowercase();
        WIN_PLANS.iter().filter(|(_, g)| list.contains(g)).map(|(n, _)| n.to_string()).collect()
    } else {
        quiet("powerprofilesctl", &["list"]).map(|o| parse_ppd_list(&o).iter().map(|n| ppd_back(n).to_string()).collect()).unwrap_or_default()
    };
    if v.len() < 2 { vec![] } else { v }
}

/// The active profile: a name for the three known ones, else the plan's GUID (Windows).
fn power_now() -> Option<String> {
    if cfg!(windows) {
        let g = parse_guid(&quiet("powercfg", &["/getactivescheme"])?)?;
        Some(WIN_PLANS.iter().find(|(_, x)| *x == g).map(|(n, _)| n.to_string()).unwrap_or(g))
    } else {
        Some(ppd_back(quiet("powerprofilesctl", &["get"])?.trim()).to_string())
    }
}

fn power_set(p: &str) -> bool {
    if cfg!(windows) {
        let g = WIN_PLANS.iter().find(|(n, _)| *n == p).map(|(_, g)| *g).unwrap_or(p);
        if g.len() != 36 { return false }
        quiet("powercfg", &["/setactive", g]).is_some()
    } else {
        quiet("powerprofilesctl", &["set", ppd_name(p)]).is_some()
    }
}

// ------------------------------------------------------------ apply on start, undo on end

#[derive(Default, Serialize, Deserialize)]
struct Undo { users: Vec<String>, mode: Option<(u32, u32, u32)>, power: Option<String> }

fn undo() -> &'static Mutex<Undo> { static U: OnceLock<Mutex<Undo>> = OnceLock::new(); U.get_or_init(|| Mutex::new(Undo::default())) }
fn undo_file() -> PathBuf { std::env::temp_dir().join("obsydyn-perf-undo.json") }
fn save_undo(u: &Undo) { if u.users.is_empty() { let _ = std::fs::remove_file(undo_file()); } else if let Ok(t) = serde_json::to_string(u) { let _ = std::fs::write(undo_file(), t); } }

fn put_back(u: &Undo) {
    if let Some((w, h, hz)) = u.mode { let _ = crate::sysctl::set_mode(&crate::sysctl::Mode { w, h, hz }, false); }
    if let Some(p) = &u.power { power_set(p); }
}

/// Changes the screen refresh rate and power profile for a starting game; remembers what to put back.
/// Returns what was done, for the start log.
pub fn apply(game: &str, p: &Profile) -> Vec<String> {
    let mut done = Vec::new();
    let mut u = undo().lock().unwrap_or_else(|e| e.into_inner());
    if p.hz > 0 {
        let d = crate::sysctl::display();
        if let Some(c) = d.current.clone().filter(|c| c.hz != p.hz) {
            let want = crate::sysctl::Mode { w: c.w, h: c.h, hz: p.hz };
            if d.modes.contains(&want) && crate::sysctl::set_mode(&want, false).is_ok() {
                if u.mode.is_none() { u.mode = Some((c.w, c.h, c.hz)) }
                done.push(format!("screen {} Hz", p.hz));
            }
        }
    }
    if !p.power.is_empty() && power_options().contains(&p.power) {
        if let Some(cur) = power_now().filter(|c| *c != p.power) {
            if power_set(&p.power) {
                if u.power.is_none() { u.power = Some(cur) }
                done.push(format!("power {}", p.power));
            }
        }
    }
    if !done.is_empty() || u.mode.is_some() || u.power.is_some() { if !u.users.contains(&game.to_string()) { u.users.push(game.to_string()) } }
    save_undo(&u);
    done
}

/// A game ended: when it was the last one with changes, everything goes back.
pub fn restore(game: &str) {
    monitor_stop_for(game);
    if undo().lock().unwrap_or_else(|e| e.into_inner()).users.iter().all(|g| g == game) { if let Some(h) = HANDLE.get() { overlay_hide(h) } }
    let mut u = undo().lock().unwrap_or_else(|e| e.into_inner());
    u.users.retain(|g| g != game);
    if u.users.is_empty() {
        put_back(&u);
        u.mode = None;
        u.power = None;
    }
    save_undo(&u);
}

/// After a crash of Obsydyn itself: whatever a game changed and nobody put back.
pub fn recover() {
    if let Some(u) = std::fs::read_to_string(undo_file()).ok().and_then(|t| serde_json::from_str::<Undo>(&t).ok()) { put_back(&u) }
    let _ = std::fs::remove_file(undo_file());
}

// ------------------------------------------------------------ keep the PC awake

static AWAKE: AtomicBool = AtomicBool::new(false);
#[cfg(not(windows))]
static INHIBIT: Mutex<Option<Child>> = Mutex::new(None);

/// Called every second while downloads run (or not). A sleeping PC cannot download: this only stops
/// the PC from going to sleep by itself while the queue works.
pub fn keep_awake(on: bool) {
    AWAKE.store(on, Ordering::Relaxed);
    #[cfg(windows)]
    {
        static T: OnceLock<()> = OnceLock::new();
        T.get_or_init(|| { std::thread::spawn(|| {
            use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
            let mut last = false;
            loop {
                let w = AWAKE.load(Ordering::Relaxed);
                if w != last { last = w; unsafe { SetThreadExecutionState(if w { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS }); } }
                std::thread::sleep(Duration::from_secs(1));
            }
        }); });
    }
    #[cfg(not(windows))]
    {
        let mut g = INHIBIT.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(c) = g.as_mut() { if !on || c.try_wait().ok().flatten().is_some() { let _ = c.kill(); let _ = c.wait(); *g = None } }
        // a lease of two minutes, renewed while it is wanted: if Obsydyn dies, the block ends by itself
        if on && g.is_none() {
            *g = obsydyn_core::host::command("systemd-inhibit").args(["--what=sleep:idle", "--who=Obsydyn", "--why=Downloads are running", "--mode=block", "sleep", "120"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok();
        }
    }
}

// ------------------------------------------------------------ live frame rate (PresentMon, Windows)

#[derive(Serialize, Default, Clone)]
pub struct Live { pub fps: Option<f32>, pub ms: Option<f32>, pub game: String, pub source: String, pub note: String }

fn live() -> &'static Mutex<Live> { static L: OnceLock<Mutex<Live>> = OnceLock::new(); L.get_or_init(|| Mutex::new(Live::default())) }
static MON: Mutex<Option<(String, Child)>> = Mutex::new(None);

/// PresentMon's console program, when the person installed it.
pub fn find_presentmon() -> Option<PathBuf> {
    if !cfg!(windows) { return None }
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    for k in ["LOCALAPPDATA", "APPDATA"] { if let Some(d) = std::env::var_os(k) { dirs.push(PathBuf::from(&d).join("Obsydyn")); dirs.push(PathBuf::from(&d).join("PresentMon")); } }
    for k in ["ProgramFiles", "ProgramFiles(x86)"] { if let Some(d) = std::env::var_os(k) { let d = PathBuf::from(d); dirs.push(d.join("PresentMon")); dirs.push(d.join("Intel").join("PresentMon")); dirs.push(d.join("Intel").join("PresentMon").join("PresentMonApplication")); } }
    for d in dirs {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().to_lowercase();
            if n.starts_with("presentmon") && n.ends_with(".exe") && !n.contains("service") && !n.contains("capture") && e.path().is_file() { return Some(e.path()) }
        }
    }
    None
}

/// The frame time in ms from one PresentMon CSV line, given the header's column names.
pub fn frame_ms(cols: &[String], line: &str) -> Option<f32> {
    let i = cols.iter().position(|c| c.eq_ignore_ascii_case("msBetweenPresents") || c.eq_ignore_ascii_case("FrameTime"))?;
    line.split(',').nth(i)?.trim().parse::<f32>().ok().filter(|m| *m > 0.0)
}

fn is_header(line: &str) -> bool { line.contains("Application") && (line.to_lowercase().contains("msbetweenpresents") || line.contains("FrameTime")) }

/// Frames in the last second, from a list of frame end times (seconds, ascending).
pub fn fps_of(times: &VecDeque<Instant>, now: Instant) -> f32 { times.iter().filter(|t| now.duration_since(**t) <= Duration::from_secs(1)).count() as f32 }

fn monitor_stop_for(game: &str) {
    let mut m = MON.lock().unwrap_or_else(|e| e.into_inner());
    if m.as_ref().is_some_and(|(g, _)| g == game) { if let Some((_, mut c)) = m.take() { let _ = c.kill(); let _ = c.wait(); } *live().lock().unwrap_or_else(|e| e.into_inner()) = Live::default(); }
}

/// Starts reading the game's frame rate through PresentMon. Returns why it did not, when it did not.
pub fn monitor_start(game: &str, exe_name: &str) -> Result<(), String> {
    let Some(pm) = find_presentmon() else { return Err("PresentMon is not installed".into()) };
    monitor_stop_for(game);
    let mut c = Command::new(pm);
    c.args(["--process_name", exe_name, "--output_stdout", "--stop_existing_session", "--terminate_on_proc_exit"]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let mut child = c.spawn().map_err(|e| e.to_string())?;
    let out = child.stdout.take();
    let err = child.stderr.take();
    *MON.lock().unwrap_or_else(|e| e.into_inner()) = Some((game.to_string(), child));
    *live().lock().unwrap_or_else(|e| e.into_inner()) = Live { game: game.into(), source: "PresentMon".into(), note: "Waiting for the first frames".into(), ..Default::default() };
    let g = game.to_string();
    std::thread::spawn(move || {
        use std::io::{BufRead, BufReader};
        let mut cols: Vec<String> = vec![];
        let mut times: VecDeque<Instant> = VecDeque::new();
        let mut recent: VecDeque<f32> = VecDeque::new();
        let mut any = false;
        for line in BufReader::new(out.unwrap()).lines().map_while(Result::ok) {
            if is_header(&line) { cols = line.split(',').map(|s| s.trim().to_string()).collect(); continue }
            let Some(ms) = frame_ms(&cols, &line) else { continue };
            any = true;
            let now = Instant::now();
            times.push_back(now);
            while times.front().is_some_and(|t| now.duration_since(*t) > Duration::from_secs(2)) { times.pop_front(); }
            recent.push_back(ms);
            if recent.len() > 60 { recent.pop_front(); }
            let avg = recent.iter().sum::<f32>() / recent.len() as f32;
            let mut l = live().lock().unwrap_or_else(|e| e.into_inner());
            if l.game == g { l.fps = Some(fps_of(&times, now)); l.ms = Some(avg); l.note.clear(); }
        }
        let mut l = live().lock().unwrap_or_else(|e| e.into_inner());
        if l.game == g && !any {
            let why = err.map(|e| { let mut s = String::new(); let _ = std::io::Read::read_to_string(&mut BufReader::new(e), &mut s); s }).unwrap_or_default();
            l.fps = None;
            l.note = if why.to_lowercase().contains("access") || why.to_lowercase().contains("administrator") || why.to_lowercase().contains("privilege") { "PresentMon needs permission to read frames: add your Windows user to the Performance Log Users group".into() } else { "PresentMon saw no frames".into() };
        }
    });
    Ok(())
}

// ------------------------------------------------------------ overlay window (Windows)

const OV: &str = "perfov";

fn overlay_on(h: &tauri::AppHandle) -> bool { use tauri::Manager; h.get_webview_window(OV).is_some() }

pub fn overlay_show(h: &tauri::AppHandle) -> Result<(), String> {
    use tauri::{Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};
    if overlay_on(h) { return Ok(()) }
    let w = WebviewWindowBuilder::new(h, OV, WebviewUrl::App("perfov.html".into()))
        .title("Obsydyn numbers").inner_size(260.0, 118.0).decorations(false).transparent(true).shadow(false).resizable(false)
        .skip_taskbar(true).always_on_top(true).focused(false).visible(false).build().map_err(|e| e.to_string())?;
    if let Some(m) = h.get_webview_window("main").and_then(|m| m.current_monitor().ok().flatten()).or_else(|| h.primary_monitor().ok().flatten()) {
        let s = m.scale_factor();
        let _ = w.set_position(PhysicalPosition::new(m.position().x + (24.0 * s) as i32, m.position().y + (24.0 * s) as i32));
    }
    let _ = w.set_ignore_cursor_events(true);
    let _ = w.show();
    let h = h.clone();
    std::thread::spawn(move || {
        while let Some(w) = h.get_webview_window(OV) {
            let r = crate::sensors::read();
            let l = live().lock().unwrap_or_else(|e| e.into_inner()).clone();
            let js = serde_json::json!({ "fps": l.fps, "ms": l.ms, "cpu": r.cpu, "gpu": r.gpu, "mem": r.mem_used as f64 / 1e9, "note": l.note });
            let _ = w.eval(format!("window.__set&&window.__set({js})"));
            std::thread::sleep(Duration::from_millis(1000));
        }
    });
    Ok(())
}

static HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();
pub fn set_handle(h: &tauri::AppHandle) { let _ = HANDLE.set(h.clone()); }

pub fn overlay_hide(h: &tauri::AppHandle) { use tauri::Manager; if let Some(w) = h.get_webview_window(OV) { let _ = w.close(); } }

// ------------------------------------------------------------ HDR (Windows advanced color)

#[derive(Serialize, Default, Clone)]
pub struct Hdr { pub supported: bool, pub enabled: bool }

#[cfg(windows)]
mod hdr_imp {
    use super::Hdr;
    use windows_sys::Win32::Devices::Display::{DisplayConfigGetDeviceInfo, DisplayConfigSetDeviceInfo, GetDisplayConfigBufferSizes, QueryDisplayConfig, DISPLAYCONFIG_DEVICE_INFO_HEADER, DISPLAYCONFIG_MODE_INFO, DISPLAYCONFIG_PATH_INFO, QDC_ONLY_ACTIVE_PATHS};
    use windows_sys::Win32::Foundation::LUID;

    #[repr(C)] struct GetInfo { header: DISPLAYCONFIG_DEVICE_INFO_HEADER, value: u32, color_encoding: u32, bits: u32 }
    #[repr(C)] struct SetState { header: DISPLAYCONFIG_DEVICE_INFO_HEADER, enable: u32 }
    const GET_ADVANCED_COLOR_INFO: i32 = 9;
    const SET_ADVANCED_COLOR_STATE: i32 = 10;

    fn targets() -> Vec<(LUID, u32)> {
        let (mut np, mut nm) = (0u32, 0u32);
        unsafe {
            if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut np, &mut nm) != 0 { return vec![] }
            let mut paths: Vec<DISPLAYCONFIG_PATH_INFO> = vec![std::mem::zeroed(); np as usize];
            let mut modes: Vec<DISPLAYCONFIG_MODE_INFO> = vec![std::mem::zeroed(); nm as usize];
            if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut np, paths.as_mut_ptr(), &mut nm, modes.as_mut_ptr(), std::ptr::null_mut()) != 0 { return vec![] }
            paths.iter().take(np as usize).map(|p| (p.targetInfo.adapterId, p.targetInfo.id)).collect()
        }
    }
    fn header(t: &(LUID, u32), ty: i32, size: usize) -> DISPLAYCONFIG_DEVICE_INFO_HEADER {
        DISPLAYCONFIG_DEVICE_INFO_HEADER { r#type: ty, size: size as u32, adapterId: t.0, id: t.1 }
    }
    fn get(t: &(LUID, u32)) -> Option<Hdr> {
        let mut i = GetInfo { header: header(t, GET_ADVANCED_COLOR_INFO, std::mem::size_of::<GetInfo>()), value: 0, color_encoding: 0, bits: 0 };
        if unsafe { DisplayConfigGetDeviceInfo(&mut i.header) } != 0 { return None }
        Some(Hdr { supported: i.value & 1 != 0, enabled: i.value & 2 != 0 })
    }
    pub fn read() -> Option<Hdr> { targets().iter().filter_map(get).find(|h| h.supported) }
    pub fn set(on: bool) -> Result<(), String> {
        let mut any = false;
        for t in targets() {
            if !get(&t).is_some_and(|h| h.supported) { continue }
            let s = SetState { header: header(&t, SET_ADVANCED_COLOR_STATE, std::mem::size_of::<SetState>()), enable: on as u32 };
            let r = unsafe { DisplayConfigSetDeviceInfo(&s.header) };
            if r != 0 { return Err(format!("Windows refused to change HDR ({r})")) }
            any = true;
        }
        if any { Ok(()) } else { Err("No screen here supports HDR".into()) }
    }
}
#[cfg(windows)]
pub fn hdr_read() -> Option<Hdr> { hdr_imp::read() }
#[cfg(not(windows))]
pub fn hdr_read() -> Option<Hdr> { None }

// ------------------------------------------------------------ commands

#[derive(Serialize)]
pub struct PerfInfo {
    /// "mangohud" (Linux), "presentmon" (Windows), "": what shows the real frame rate
    pub fps_tool: String,
    pub fps_tool_ready: bool,
    pub can_cap: bool,
    pub power_options: Vec<String>,
    pub power_now: Option<String>,
    pub hdr: Option<Hdr>,
    pub vrr: String,
    pub live: Live,
    pub gamescope: bool,
}

#[tauri::command]
pub async fn perf_info() -> PerfInfo {
    tauri::async_runtime::spawn_blocking(|| {
        let linux = cfg!(not(windows));
        let opts = power_options();
        PerfInfo {
            fps_tool: if linux { "mangohud" } else { "presentmon" }.into(),
            fps_tool_ready: if linux { mangohud_installed() } else { find_presentmon().is_some() },
            can_cap: linux,
            power_now: if opts.is_empty() { None } else { power_now() },
            power_options: opts,
            hdr: hdr_read(),
            vrr: if linux { "Set where the session starts: gamescope --adaptive-sync (Bazzite game mode: Settings, Display)".into() } else { "Windows has no documented switch for variable refresh rate: it is in Windows settings, Display, Graphics".into() },
            live: live().lock().unwrap_or_else(|e| e.into_inner()).clone(),
            gamescope: std::env::var("GAMESCOPE_WAYLAND_DISPLAY").is_ok(),
        }
    }).await.unwrap_or_else(|_| PerfInfo { fps_tool: String::new(), fps_tool_ready: false, can_cap: false, power_options: vec![], power_now: None, hdr: None, vrr: String::new(), live: Live::default(), gamescope: false })
}

#[tauri::command]
pub async fn perf_set_hdr(on: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || { #[cfg(windows)] { hdr_imp::set(on) } #[cfg(not(windows))] { let _ = on; Err("HDR is set by the session on Linux".to_string()) } }).await.map_err(|e| e.to_string())?
}

/// Windows: the overlay with the game's numbers; the person turns it on or off in the Control Center.
#[tauri::command(async)]
pub fn perf_overlay(h: tauri::AppHandle, on: bool) -> Result<(), String> {
    if on { overlay_show(&h) } else { overlay_hide(&h); Ok(()) }
}

/// Opens the Windows page where variable refresh rate lives.
#[tauri::command(async)]
pub fn perf_open_vrr() -> Result<(), String> {
    if cfg!(windows) { quiet("cmd", &["/c", "start", "", "ms-settings:display-advancedgraphics"]).map(|_| ()).ok_or_else(|| "Could not open Windows settings".into()) } else { Err("Not on Linux".into()) }
}

/// One display and sound preset: the audio output (Linux: PipeWire id), and the screen mode.
#[derive(Deserialize)]
pub struct PresetIn { pub audio: Option<String>, pub w: u32, pub h: u32, pub hz: u32 }

#[tauri::command]
pub async fn preset_apply(p: PresetIn) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut said = Vec::new();
        if p.w > 0 {
            match crate::sysctl::set_mode(&crate::sysctl::Mode { w: p.w, h: p.h, hz: p.hz }, true) { Ok(()) => said.push("screen set".to_string()), Err(e) => said.push(format!("screen not changed: {e}")) }
        }
        if let Some(a) = p.audio.filter(|a| !a.is_empty()) {
            match crate::sysctl::set_output(&a) { Ok(()) => said.push("sound output set".into()), Err(e) => said.push(format!("sound not changed: {e}")) }
        }
        Ok(said.join(", "))
    }).await.map_err(|e| e.to_string())?
}

// ------------------------------------------------------------ tests

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn profile_reads_and_ignores_junk() {
        assert_eq!(parse_profile("{\"cap\":60,\"hud\":\"on\"}").cap, 60);
        assert_eq!(parse_profile("junk"), Profile::default());
        assert!(hud_on(&Profile { hud: "on".into(), ..Default::default() }, false));
        assert!(!hud_on(&Profile { hud: "off".into(), ..Default::default() }, true));
        assert!(hud_on(&Profile::default(), true));
    }

    #[test]
    fn mangohud_environment() {
        assert!(mango_env(false, 0).is_empty());
        assert_eq!(mango_env(true, 0), vec![("MANGOHUD".to_string(), "1".to_string())]);
        let e = mango_env(false, 60);
        assert!(e.contains(&("MANGOHUD_CONFIG".to_string(), "fps_limit=60,no_display".to_string())));
    }

    #[test]
    fn power_tools_output_is_read() {
        assert_eq!(parse_guid("Power Scheme GUID: 381B4222-F694-41F0-9685-FF5BB260DF2E  (Balanced)").as_deref(), Some("381b4222-f694-41f0-9685-ff5bb260df2e"));
        assert_eq!(parse_guid("nothing"), None);
        let ppd = "  performance:\n    Driver: platform_profile\n\n* balanced:\n    Driver: platform_profile\n\n  power-saver:\n    Driver: platform_profile\n";
        assert_eq!(parse_ppd_list(ppd), vec!["performance", "balanced", "power-saver"]);
    }

    #[test]
    fn presentmon_lines_give_frame_times() {
        let h = "Application,ProcessID,SwapChainAddress,Runtime,SyncInterval,PresentFlags,Dropped,TimeInSeconds,msBetweenPresents,msInPresentAPI";
        assert!(is_header(h));
        let cols: Vec<String> = h.split(',').map(String::from).collect();
        assert_eq!(frame_ms(&cols, "game.exe,10,0x1,DXGI,1,0,0,1.5,16.667,0.2"), Some(16.667));
        assert_eq!(frame_ms(&cols, "game.exe,10,0x1,DXGI,1,0,0,1.5,abc,0.2"), None);
        let now = Instant::now();
        let t: VecDeque<Instant> = (0..5).map(|_| now).collect();
        assert_eq!(fps_of(&t, now), 5.0);
    }
}
