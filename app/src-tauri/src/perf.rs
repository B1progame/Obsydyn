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
    /// system volume in percent while the game runs; 0 = leave it
    #[serde(default)] pub vol: u32,
    /// playback device while the game runs; "" = leave it
    #[serde(default)] pub out: String,
    /// "on": HDR while the game runs (Windows); "" = leave it
    #[serde(default)] pub hdr: String,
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
struct Undo { users: Vec<String>, mode: Option<(u32, u32, u32)>, power: Option<String>, #[serde(default)] vols: Vec<VolUndo>, #[serde(default)] out: Option<String>, #[serde(default)] out_set: String,
    /// what was set, to leave alone what the person changed since
    #[serde(default)] mode_set: u32, #[serde(default)] power_set: String,
    /// the screens whose HDR was turned on, each on its own
    #[serde(default)] hdr: Vec<String>,
    /// after Obsydyn was closed during a game: what to watch before putting things back (the recorder does it)
    #[serde(default)] watch_pids: Vec<u32>, #[serde(default)] watch_dirs: Vec<PathBuf>, #[serde(default)] watch_since: u64 }

/// One device whose volume a game changed: what it was, and what was set (to see whether someone changed it since).
#[derive(Serialize, Deserialize, Clone)]
struct VolUndo { dev: String, old: f32, muted: bool, set: f32 }

/// The PC's sound, so that the tests can use a pretend one.
trait Sound {
    fn default_out(&self) -> Option<String>;
    fn set_out(&mut self, id: &str) -> bool;
    fn volume(&self, dev: &str) -> Option<(f32, bool)>;
    fn set_volume(&mut self, dev: &str, v: f32, mute: bool) -> bool;
}
struct PcSound;
impl Sound for PcSound {
    fn default_out(&self) -> Option<String> { crate::sysctl::audio().outputs.into_iter().find(|o| o.2).map(|o| o.0) }
    fn set_out(&mut self, id: &str) -> bool { crate::sysctl::set_output(id).is_ok() }
    fn volume(&self, dev: &str) -> Option<(f32, bool)> { crate::sysctl::volume_of(dev) }
    fn set_volume(&mut self, dev: &str, v: f32, mute: bool) -> bool { crate::sysctl::set_volume_of(dev, v, mute).is_ok() }
}

fn sound_apply(u: &mut Undo, p: &Profile, s: &mut dyn Sound) -> Vec<String> {
    let mut done = Vec::new();
    if !p.out.is_empty() {
        if let Some(cur) = s.default_out().filter(|c| *c != p.out) {
            if s.set_out(&p.out) {
                if u.out.is_none() { u.out = Some(cur) }
                u.out_set = p.out.clone();
                done.push("sound output".into());
            }
        }
    }
    if p.vol > 0 {
        // the game's own device is gone: its volume must not land on another one
        if let Some(dev) = s.default_out().filter(|d| p.out.is_empty() || *d == p.out) {
            if let Some((old, muted)) = s.volume(&dev) {
                let set = p.vol.min(100) as f32 / 100.0;
                if s.set_volume(&dev, set, false) {
                    match u.vols.iter_mut().find(|v| v.dev == dev) { Some(v) => v.set = set, None => u.vols.push(VolUndo { dev, old, muted, set }) }
                    done.push(format!("volume {} %", p.vol.min(100)));
                }
            }
        }
    }
    done
}

/// Puts the sound back, except what the person changed themself while the game ran.
fn sound_back(u: &Undo, s: &mut dyn Sound) {
    for v in &u.vols {
        if s.volume(&v.dev).is_some_and(|(now, muted)| !muted && (now - v.set).abs() < 0.006) { s.set_volume(&v.dev, v.old, v.muted); }
    }
    if let Some(o) = &u.out {
        if s.default_out().is_some_and(|d| d == u.out_set) { s.set_out(o); }
    }
}

impl Undo { fn pending(&self) -> bool { self.mode.is_some() || self.power.is_some() || !self.vols.is_empty() || self.out.is_some() || !self.hdr.is_empty() } }

/// The HDR screens, so that the tests can use pretend ones: (screen, HDR on).
trait Screens {
    fn list(&self) -> Vec<(String, bool)>;
    fn set(&mut self, screen: &str, on: bool) -> bool;
}
struct PcScreens;
impl Screens for PcScreens {
    fn list(&self) -> Vec<(String, bool)> {
        #[cfg(windows)] { hdr_imp::each() }
        #[cfg(target_os = "linux")] { crate::linuxdesk::hdr_each() }
        #[cfg(not(any(windows, target_os = "linux")))] { vec![] }
    }
    fn set(&mut self, screen: &str, on: bool) -> bool {
        #[cfg(windows)] { hdr_imp::set_one(screen, on) }
        #[cfg(target_os = "linux")] { crate::linuxdesk::hdr_set(screen, on) }
        #[cfg(not(any(windows, target_os = "linux")))] { let _ = (screen, on); false }
    }
}

/// Turns HDR on where it is off and remembers exactly those screens. True when any was turned on.
fn hdr_apply(u: &mut Undo, s: &mut dyn Screens) -> bool {
    let mut any = false;
    for (id, on) in s.list() {
        if !on && s.set(&id, true) {
            if !u.hdr.contains(&id) { u.hdr.push(id) }
            any = true;
        }
    }
    any
}

/// The screen remembered under this name. Windows numbers the graphics card anew after a restart, so the
/// screen's own number ("card:screen") counts when it names only one.
fn screen_now<'a>(list: &'a [(String, bool)], want: &str) -> Option<&'a (String, bool)> {
    if let Some(x) = list.iter().find(|x| x.0 == want) { return Some(x) }
    let own = |id: &str| id.rsplit(':').next().map(String::from);
    let mut same = list.iter().filter(|x| own(&x.0) == own(want));
    same.next().filter(|_| same.next().is_none())
}

/// Turns HDR off again on the screens that were turned on, unless someone did that already.
fn hdr_back(u: &Undo, s: &mut dyn Screens) {
    let list = s.list();
    for want in &u.hdr {
        if let Some((id, true)) = screen_now(&list, want) { s.set(id, false); }
    }
}

fn undo() -> &'static Mutex<Undo> { static U: OnceLock<Mutex<Undo>> = OnceLock::new(); U.get_or_init(|| Mutex::new(Undo::default())) }
fn undo_file() -> PathBuf { std::env::temp_dir().join("obsydyn-perf-undo.json") }
fn save_undo(u: &Undo) { if u.users.is_empty() { let _ = std::fs::remove_file(undo_file()); } else if let Ok(t) = serde_json::to_string(u) { let _ = std::fs::write(undo_file(), t); } }

fn put_back(u: &Undo) {
    if let Some((w, h, hz)) = u.mode {
        if unchanged(u.mode_set, crate::sysctl::display().current.map(|c| c.hz)) { let _ = crate::sysctl::set_mode(&crate::sysctl::Mode { w, h, hz }, false); }
    }
    if let Some(p) = &u.power {
        if unchanged_name(&u.power_set, power_now()) { power_set(p); }
    }
    sound_back(u, &mut PcSound);
    hdr_back(u, &mut PcScreens);
}

/// Whether the value is still the one that was set for the game (nothing noted: assume it is).
fn unchanged(set: u32, now: Option<u32>) -> bool { set == 0 || now.is_none_or(|n| n == set) }
fn unchanged_name(set: &str, now: Option<String>) -> bool { set.is_empty() || now.is_none_or(|n| n == set) }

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
                u.mode_set = p.hz;
                done.push(format!("screen {} Hz", p.hz));
            }
        }
    }
    if !p.power.is_empty() && power_options().contains(&p.power) {
        if let Some(cur) = power_now().filter(|c| *c != p.power) {
            if power_set(&p.power) {
                if u.power.is_none() { u.power = Some(cur) }
                u.power_set = p.power.clone();
                done.push(format!("power {}", p.power));
            }
        }
    }
    done.extend(sound_apply(&mut u, p, &mut PcSound));
    if p.hdr == "on" && hdr_apply(&mut u, &mut PcScreens) { done.push("HDR on".into()) }
    if !done.is_empty() || u.pending() { if !u.users.contains(&game.to_string()) { u.users.push(game.to_string()) } }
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
        *u = Undo::default();
    }
    save_undo(&u);
}

/// After a crash of Obsydyn itself: whatever a game changed and nobody put back.
pub fn recover() {
    if let Some(u) = std::fs::read_to_string(undo_file()).ok().and_then(|t| serde_json::from_str::<Undo>(&t).ok()) { put_back(&u) }
    let _ = std::fs::remove_file(undo_file());
}

// ------------------------------------------------------------ Obsydyn closes while a game runs

/// Longest a closed Obsydyn's changes wait for their game.
const WATCH_MAX: u64 = 12 * 3600;

fn now_secs() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Whether a watched game still runs: one of its programs, or any program out of its folder.
fn still_runs(pids: &[u32], dirs: &[PathBuf], running: &[(u32, Option<PathBuf>)]) -> bool {
    let low = |p: &std::path::Path| p.to_string_lossy().replace('\\', "/").to_lowercase();
    let dirs: Vec<String> = dirs.iter().map(|d| low(d).trim_end_matches('/').to_string() + "/").collect();
    running.iter().any(|(pid, exe)| pids.contains(pid) || exe.as_ref().is_some_and(|e| { let e = low(e); dirs.iter().any(|d| e.starts_with(d)) }))
}

fn processes() -> Vec<(u32, Option<PathBuf>)> {
    let Ok(mut s) = sysinfo::System::new() else { return vec![] };
    s.refresh_processes_specifics(sysinfo::ProcessesToUpdate::All, true, sysinfo::ProcessRefreshKind::nothing().with_exe(sysinfo::UpdateKind::Always));
    s.processes().iter().map(|(p, x)| (p.as_u32(), x.exe().map(|e| e.to_path_buf()))).collect()
}

/// Obsydyn is ending. With a game still running and a recorder that stays, the old state comes back when the
/// game ends; otherwise it comes back now. Nothing stays changed for good.
pub fn at_exit(recorder_stays: bool, pids: Vec<u32>, dirs: Vec<PathBuf>) {
    let mut u = undo().lock().unwrap_or_else(|e| e.into_inner());
    if !u.pending() { return }
    if recorder_stays && still_runs(&pids, &dirs, &processes()) {
        u.watch_pids = pids;
        u.watch_dirs = dirs;
        u.watch_since = now_secs();
        save_undo(&u);
    } else {
        put_back(&u);
        *u = Undo::default();
        save_undo(&u);
    }
}

/// The recorder's part, only while Obsydyn is closed: puts things back once the watched game is gone.
pub fn restore_when_over() {
    let Some(u) = std::fs::read_to_string(undo_file()).ok().and_then(|t| serde_json::from_str::<Undo>(&t).ok()) else { return };
    if u.watch_since == 0 { return }
    if now_secs().saturating_sub(u.watch_since) < WATCH_MAX && still_runs(&u.watch_pids, &u.watch_dirs, &processes()) { return }
    put_back(&u);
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

/// The frame rate PresentMon reads for this game right now, when it does.
pub fn live_fps(game: &str) -> Option<f32> {
    let l = live().lock().unwrap_or_else(|e| e.into_inner());
    if l.game == game { l.fps } else { None }
}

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
    if overlay_on(h) || !crate::gate::main_alive(h) { return Ok(()) }
    let w = WebviewWindowBuilder::new(h, OV, WebviewUrl::App("perfov.html".into()))
        .title("Obsydyn numbers").inner_size(260.0, 118.0).decorations(false).transparent(true).shadow(false).resizable(false)
        .skip_taskbar(true).always_on_top(true).focused(false).visible(false).build().map_err(|e| e.to_string())?;
    if let Some(m) = h.get_webview_window("main").and_then(|m| m.current_monitor().ok().flatten()).or_else(|| h.primary_monitor().ok().flatten()) {
        let s = m.scale_factor();
        let _ = w.set_position(PhysicalPosition::new(m.position().x + (24.0 * s) as i32, m.position().y + (24.0 * s) as i32));
    }
    // never shown on Linux (MangoHud does it there), and only a shown window can take this there
    #[cfg(windows)]
    crate::gate::click_through(&w);
    // shown only while the window in front is the running game's own; hidden over every other program
    let h = h.clone();
    std::thread::spawn(move || {
        let mut shown = false;
        while let Some(w) = h.get_webview_window(OV) {
            if !crate::gate::main_alive(&h) { let _ = w.close(); break }
            #[cfg(windows)]
            let front = crate::gate::front_game_window(&h);
            #[cfg(not(windows))]
            let front: Option<(isize, i32, i32, i32, i32)> = None;
            match front {
                Some((_, x, y, _, _)) => {
                    let s = w.scale_factor().unwrap_or(1.0);
                    let _ = w.set_position(PhysicalPosition::new(x + (24.0 * s) as i32, y + (24.0 * s) as i32));
                    if !shown { let _ = w.show(); shown = true }
                }
                None => if shown { let _ = w.hide(); shown = false },
            }
            if shown {
                let r = crate::sensors::read();
                let l = live().lock().unwrap_or_else(|e| e.into_inner()).clone();
                let js = serde_json::json!({ "fps": l.fps, "ms": l.ms, "cpu": r.cpu, "gpu": r.gpu, "mem": r.mem_used as f64 / 1e9, "note": l.note });
                let _ = w.eval(format!("window.__set&&window.__set({js})"));
            }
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
    fn name(t: &(LUID, u32)) -> String { format!("{}.{}:{}", t.0.HighPart, t.0.LowPart, t.1) }
    /// Every screen that can do HDR, and whether it is on.
    pub fn each() -> Vec<(String, bool)> { targets().iter().filter_map(|t| get(t).filter(|h| h.supported).map(|h| (name(t), h.enabled))).collect() }
    pub fn set_one(screen: &str, on: bool) -> bool {
        targets().iter().filter(|t| name(t) == screen).any(|t| {
            let s = SetState { header: header(t, SET_ADVANCED_COLOR_STATE, std::mem::size_of::<SetState>()), enable: on as u32 };
            (unsafe { DisplayConfigSetDeviceInfo(&s.header) }) == 0
        })
    }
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
/// KDE says it through kscreen-doctor; game mode and other desktops give no answer.
#[cfg(target_os = "linux")]
pub fn hdr_read() -> Option<Hdr> {
    let all = crate::linuxdesk::hdr_each();
    (!all.is_empty()).then(|| Hdr { supported: true, enabled: all.iter().all(|s| s.1) })
}
#[cfg(not(any(windows, target_os = "linux")))]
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
    tauri::async_runtime::spawn_blocking(move || { #[cfg(windows)] { hdr_imp::set(on) } #[cfg(target_os = "linux")] { let all = crate::linuxdesk::hdr_each(); if !all.is_empty() && all.iter().all(|s| crate::linuxdesk::hdr_set(&s.0, on)) { Ok(()) } else { Err("HDR is set by the session on Linux".to_string()) } } #[cfg(not(any(windows, target_os = "linux")))] { let _ = on; Err("HDR is set by the session on Linux".to_string()) } }).await.map_err(|e| e.to_string())?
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

    #[derive(Default)]
    struct Fake { def: String, devs: std::collections::BTreeMap<String, (f32, bool)> }
    impl Sound for Fake {
        fn default_out(&self) -> Option<String> { Some(self.def.clone()) }
        fn set_out(&mut self, id: &str) -> bool { let ok = self.devs.contains_key(id); if ok { self.def = id.into() } ok }
        fn volume(&self, d: &str) -> Option<(f32, bool)> { self.devs.get(d).copied() }
        fn set_volume(&mut self, d: &str, v: f32, m: bool) -> bool { self.devs.get_mut(d).map(|x| *x = (v, m)).is_some() }
    }
    fn pc() -> Fake { Fake { def: "box".into(), devs: [("box".to_string(), (0.3, false)), ("head".to_string(), (0.5, true))].into() } }
    fn prof(out: &str, vol: u32) -> Profile { Profile { out: out.into(), vol, ..Default::default() } }

    struct Tvs(Vec<(String, bool)>);
    impl Screens for Tvs {
        fn list(&self) -> Vec<(String, bool)> { self.0.clone() }
        fn set(&mut self, screen: &str, on: bool) -> bool { self.0.iter_mut().find(|x| x.0 == screen).map(|x| x.1 = on).is_some() }
    }

    #[test]
    fn hdr_screens_go_back_each_on_its_own() {
        let mut s = Tvs(vec![("0.1:5".into(), true), ("0.1:6".into(), false)]);
        let mut u = Undo::default();
        assert!(hdr_apply(&mut u, &mut s));
        assert!(s.0.iter().all(|x| x.1) && u.hdr == ["0.1:6"]);
        hdr_back(&u, &mut s);
        assert_eq!(s.0, [("0.1:5".to_string(), true), ("0.1:6".to_string(), false)], "the one that was on stays on");
        // switched off by hand during the game: stays off; after a restart the card has a new number
        let mut s = Tvs(vec![("0.9:6".into(), false)]);
        hdr_back(&u, &mut s);
        assert!(!s.0[0].1);
        s.0[0].1 = true;
        hdr_back(&u, &mut s);
        assert!(!s.0[0].1);
    }

    #[test]
    fn hdr_screen_and_power_changes_of_the_person_are_kept() {
        assert!(unchanged(0, Some(60)) && unchanged(144, Some(144)) && unchanged(144, None));
        assert!(!unchanged(144, Some(120)));
        assert!(unchanged_name("", Some("saver".into())) && !unchanged_name("performance", Some("balanced".into())));
    }

    #[test]
    fn sound_waits_for_the_game_that_still_runs() {
        let running = [(10, Some(PathBuf::from("C:\\Games\\Hades\\bin\\hades.exe"))), (11, None)];
        assert!(still_runs(&[11], &[], &running));
        assert!(still_runs(&[], &[PathBuf::from("c:/games/hades/")], &running));
        assert!(!still_runs(&[99], &[PathBuf::from("C:\\Games\\Had")], &running));
        assert!(!still_runs(&[], &[], &running));
    }

    #[test]
    fn sound_goes_back_after_one_and_two_games() {
        let (mut s, mut u) = (pc(), Undo::default());
        sound_apply(&mut u, &prof("head", 80), &mut s);
        assert_eq!((s.def.as_str(), s.devs["head"]), ("head", (0.8, false)));
        sound_apply(&mut u, &prof("box", 60), &mut s);
        sound_apply(&mut u, &prof("", 40), &mut s);
        // as after a crash: the file is all that is left
        let u: Undo = serde_json::from_str(&serde_json::to_string(&u).unwrap()).unwrap();
        sound_back(&u, &mut s);
        assert_eq!(s.def, "box");
        assert_eq!(s.devs["box"], (0.3, false));
        assert_eq!(s.devs["head"], (0.5, true));
    }
    #[test]
    fn sound_keeps_what_the_person_changed_and_survives_a_vanished_device() {
        let (mut s, mut u) = (pc(), Undo::default());
        sound_apply(&mut u, &prof("head", 80), &mut s);
        s.devs.get_mut("head").unwrap().0 = 0.2;
        s.def = "box".into();
        sound_back(&u, &mut s);
        assert_eq!((s.def.as_str(), s.devs["head"].0, s.devs["box"].0), ("box", 0.2, 0.3));
        let (mut s, mut u) = (pc(), Undo::default());
        sound_apply(&mut u, &prof("head", 80), &mut s);
        s.devs.remove("head");
        s.def = "box".into();
        sound_back(&u, &mut s);
        assert_eq!(s.devs["box"], (0.3, false));
        // gone before the start: the loud volume does not go to the speakers
        let mut u = Undo::default();
        assert!(sound_apply(&mut u, &prof("head", 100), &mut s).is_empty());
        assert_eq!(s.devs["box"], (0.3, false));
    }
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
