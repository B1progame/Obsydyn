//! The background recorder: `obsydyn-app --record` runs without a window (handled in `main.rs` before Tauri and
//! any web view start), looks about once a minute for games of the person's library that run, from any launcher,
//! and writes their plays into the same `plays` table the app uses. So statistics, Wrapped and family times
//! see them at once.
//!
//! Rules it keeps:
//! * One writer. While Obsydyn is open (it holds `app.lock`) the recorder only waits; it lets go of its sessions
//!   without closing them, and the app continues them (`Tracker::adopt`). When Obsydyn closes, the recorder
//!   continues the app's open sessions the same way. A session whose heartbeat is older than 150 s is closed.
//! * One recorder per user (`recorder.lock`, which also holds its process id).
//! * It never changes the database layout (`Store::open_light`), never touches family limits, PINs or
//!   settings, and writes only plays, the play time of the day (so a daily limit counts it) and (rarely, through a short-lived `--record-scan` child) new games.
//! * Nothing is recorded unless the setting `recorder` is `on`; when it is not, the recorder removes its own
//!   start entry and ends.

use obsydyn_core::model::{GameId, ProfileId, ProfileKind};
use obsydyn_core::playtrack::Tracker;
use obsydyn_core::run::Scanner;
use obsydyn_core::store::{unix_now, Store};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{File, OpenOptions, TryLockError};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

/// The identifier of the real app. Test builds (another identifier) tell the recorder theirs, so they never touch the
/// real data: the app sets it from Tauri's own identifier at start, the recorder takes `--app-id <id>`, then the
/// `OBSYDYN_APP_ID` variable.
const DEFAULT_ID: &str = "dev.obsydyn.app";
static ID: OnceLock<String> = OnceLock::new();

pub fn set_app_id(id: &str) { if !id.trim().is_empty() { let _ = ID.set(id.trim().to_string()); } }
pub fn app_id() -> String { ID.get().cloned().or_else(|| std::env::var("OBSYDYN_APP_ID").ok().filter(|v| !v.trim().is_empty())).unwrap_or_else(|| DEFAULT_ID.into()) }
/// The arguments that carry a non-default identifier to the recorder (none for the real app).
pub fn id_args() -> Vec<String> { let id = app_id(); if id == DEFAULT_ID { Vec::new() } else { vec!["--app-id".into(), id] } }
/// Reads `--app-id <id>` from the command line (main, before the recorder starts).
pub fn adopt_args(args: &[String]) { if let Some(i) = args.iter().position(|a| a == "--app-id") { if let Some(v) = args.get(i + 1) { set_app_id(v) } } }
fn id_suffix() -> String { id_args().iter().map(|a| format!(" {a}")).collect() }
/// Looks while nothing runs, while a game runs, and while Obsydyn is open (seconds).
const IDLE: u64 = 60;
const BUSY: u64 = 20;
const RESTING: u64 = 15;
/// The list of games is refreshed this rarely (seconds).
const RESCAN: i64 = 6 * 3600;
/// The start entry of this build: a test build has an entry of its own, never the real one.
fn run_name() -> String { let id = app_id(); if id == DEFAULT_ID { "Obsydyn Recorder".into() } else { format!("Obsydyn Recorder ({id})") } }
fn unit_name() -> String { let id = app_id(); if id == DEFAULT_ID { "obsydyn-recorder.service".into() } else { format!("obsydyn-recorder-{id}.service") } }

/// The folder of Obsydyn's data, as Tauri names it, found without Tauri.
pub fn data_dir() -> Option<PathBuf> {
    #[cfg(windows)]
    let base = std::env::var_os("APPDATA").map(PathBuf::from)?;
    #[cfg(not(windows))]
    let base = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()).map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share")))?;
    Some(base.join(app_id()))
}

// ---------------------------------------------------------------- locks

fn lock_file(dir: &Path, name: &str) -> Option<File> {
    OpenOptions::new().read(true).write(true).create(true).truncate(false).open(dir.join(name)).ok()
}

/// Takes a lock for good. Others only look at a lock for an instant (`app_open`, `running_pid`), and that instant
/// must not count as "taken": without a second try both the app and the recorder would write.
fn take(f: &File) -> bool {
    for i in 0..6 {
        if i > 0 { std::thread::sleep(Duration::from_millis(40)); }
        if f.try_lock().is_ok() { return true }
    }
    false
}

static APP_LOCK: OnceLock<File> = OnceLock::new();


/// Whether a recorder runs that stays after Obsydyn closes.
pub fn stays(store: &Store) -> bool {
    store.get_setting(None, "recorder").ok().flatten().as_deref() == Some("on") && data_dir().is_some_and(|d| running_pid(&d).is_some())
}

/// While Obsydyn stays without a window nothing in it counts play time, so the recorder takes over.
pub fn release_app_lock() { if let Some(f) = APP_LOCK.get() { let _ = f.unlock(); } }

/// Obsydyn (the window) says it is open: the recorder then waits. Held until the program ends; the system
/// releases it by itself after a crash.
pub fn hold_app_lock() {
    let Some(dir) = data_dir() else { return };
    let _ = std::fs::create_dir_all(&dir);
    if let Some(f) = lock_file(&dir, "app.lock") {
        // a second window of the app fails here, which is fine: the first one holds it
        if take(&f) { let _ = APP_LOCK.set(f); }
    }
}

/// Whether the app (the window) is open.
fn app_open(dir: &Path) -> bool {
    let Some(f) = lock_file(dir, "app.lock") else { return false };
    match f.try_lock_shared() {
        Ok(()) => { let _ = f.unlock(); false }
        Err(TryLockError::WouldBlock) => true,
        Err(_) => false,
    }
}

/// The process id of the recorder that runs now, if one does.
pub fn running_pid(dir: &Path) -> Option<u32> {
    let f = lock_file(dir, "recorder.lock")?;
    match f.try_lock() {
        Ok(()) => { let _ = f.unlock(); None }
        // the process id is in its own file: a locked file cannot be read by others on Windows
        Err(TryLockError::WouldBlock) => std::fs::read_to_string(dir.join("recorder.pid")).ok()?.trim().parse().ok(),
        Err(_) => None,
    }
}

/// Ends the recorder (turning it off, an update that must replace the program). Only a process whose program
/// is Obsydyn itself is ended.
pub fn stop_running() {
    // Linux: the service is stopped on the host (the process ids of another sandbox are not ours to kill)
    #[cfg(not(windows))]
    {
        let _ = obsydyn_core::host::command("systemctl").args(["--user", "stop", &unit_name()]).status();
        if obsydyn_core::host::in_flatpak() { return }
    }
    let Some(dir) = data_dir() else { return };
    let Some(pid) = running_pid(&dir) else { return };
    if let Ok(mut sys) = sysinfo::System::new() {
        sys.refresh_processes_specifics(sysinfo::ProcessesToUpdate::Some(&[sysinfo::Pid::from_u32(pid)]), true, sysinfo::ProcessRefreshKind::nothing());
        if let Some(p) = sys.process(sysinfo::Pid::from_u32(pid)) {
            if p.name().to_string_lossy().to_lowercase().contains("obsydyn") { p.kill(); }
        }
    }
}

// ---------------------------------------------------------------- who is recorded for

/// Which profile the recorder writes for. `profiles`: (id, is a guest); `choice`: the setting "Record for" ("last",
/// empty, or a profile id); `last`: the profile signed in last in Obsydyn.
/// A chosen profile that still exists wins. Otherwise the one signed in last, unless it is a guest (a guest is
/// temporary and may be gone): then the first full profile. So with several people on one PC, the recorder follows
/// whoever used Obsydyn last, until someone is chosen in the setting.
pub fn pick_profile(profiles: &[(i64, bool)], choice: &str, last: Option<i64>) -> Option<i64> {
    let ok = |id: i64| profiles.iter().find(|(p, g)| *p == id && !*g).map(|(p, _)| *p);
    if let Ok(id) = choice.trim().parse::<i64>() { if let Some(p) = ok(id) { return Some(p) } }
    if let Some(p) = last.and_then(ok) { return Some(p) }
    profiles.iter().find(|(_, g)| !*g).map(|(p, _)| *p)
}

// ---------------------------------------------------------------- status the app shows

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct Status {
    pub pid: u32,
    /// when the recorder last looked (Unix time)
    pub looked: i64,
    /// "recording", "waiting" (Obsydyn is open) or "preparing" (the database is not ready)
    pub state: String,
    /// titles of the games being recorded now
    pub playing: Vec<String>,
    pub profile: i64,
}

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
struct Found { scanned_at: i64, new: Vec<(String, i64)> }

fn write_json<T: Serialize>(dir: &Path, name: &str, v: &T) {
    let Ok(text) = serde_json::to_string(v) else { return };
    let tmp = dir.join(format!("{name}.tmp"));
    if std::fs::write(&tmp, text).is_ok() { let _ = std::fs::rename(&tmp, dir.join(name)); }
}

fn read_json<T: for<'a> Deserialize<'a> + Default>(dir: &Path, name: &str) -> T {
    std::fs::read_to_string(dir.join(name)).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

// ---------------------------------------------------------------- one look

/// What the settings say.
#[derive(Debug, PartialEq)]
pub enum Plan { Off, Record(i64) }

pub fn plan(store: &Store) -> obsydyn_core::Result<Plan> {
    if store.get_setting(None, "recorder")?.as_deref() != Some("on") { return Ok(Plan::Off) }
    let profiles: Vec<(i64, bool)> = store.list_profiles()?.into_iter().filter_map(|p| p.id.map(|i| (i.0, matches!(p.kind, ProfileKind::Guest { .. })))).collect();
    let choice = store.get_setting(None, "recorder_for")?.unwrap_or_default();
    let last = store.get_setting(None, "last_profile")?.and_then(|v| v.parse::<i64>().ok());
    Ok(pick_profile(&profiles, &choice, last).map(Plan::Record).unwrap_or(Plan::Off))
}

/// The folders of the installed games of the library (a game never opened in Obsydyn is in the list once a
/// scan found it), and every game's id and title for what a folder cannot tell.
fn library_of(store: &Store) -> (Vec<(String, PathBuf)>, Vec<(String, String)>) {
    let games = store.list_games().unwrap_or_default();
    (crate::playwatch::watch_folders(&games), games.into_iter().map(|g| (g.id.0, g.title)).collect())
}

struct Rec {
    tracker: Tracker,
    scanner: Scanner,
    folders: Vec<(String, PathBuf)>,
    games: Vec<(String, String)>,
    watcher: crate::playwatch::Watcher,
    folders_at: i64,
    /// when the launchers' totals were last noted
    noted_at: i64,
    merged_at: i64,
    /// the sessions were adopted since the app last closed
    adopted: bool,
    /// the last look that saw a game running (0: none since Obsydyn was closed)
    counted_at: i64,
    scan: Option<std::process::Child>,
    first: i64,
}

impl Rec {
    fn new() -> Rec {
        Rec { tracker: Tracker::recorder(), counted_at: 0, scanner: Scanner::default(), watcher: Default::default(), folders: Vec::new(), games: Vec::new(), folders_at: 0, noted_at: 0, merged_at: 0, adopted: false, scan: None, first: unix_now() }
    }

    /// One look with what runs (`found`: game and the start of its oldest program). Pure of processes, so tests can
    /// give a fake list.
    fn look(&mut self, store: &Store, now: i64, profile: i64, found: &HashMap<String, i64>) -> obsydyn_core::Result<()> {
        if !self.adopted { self.tracker.adopt(store, now)?; self.adopted = true; }
        let set: HashSet<String> = found.keys().cloned().collect();
        self.tracker.tick_at(store, now, &ProfileId(profile), &set, &HashSet::new(), found)?;
        self.count_day(store, now)
    }

    /// The daily limit reads the play time of the day, which only the app's own clock filled: games played while
    /// Obsydyn is closed count here. Each game counts for whoever its play belongs to, like in the app.
    fn count_day(&mut self, store: &Store, now: i64) -> obsydyn_core::Result<()> {
        let playing = self.tracker.active_games();
        // after a pause (standby) the time in between is not play time
        let dt = if self.counted_at > 0 { (now - self.counted_at).clamp(0, 150) } else { 0 };
        self.counted_at = if playing.is_empty() { 0 } else { now };
        if playing.is_empty() || dt == 0 { return Ok(()) }
        let day = (now + crate::familyx::tz_offset()).div_euclid(86_400);
        for (_, who, game, _, _) in store.open_plays(now - 300)? {
            if playing.iter().any(|g| *g == game) { store.add_daily(&ProfileId(who), day, dt as u64)?; }
        }
        Ok(())
    }

    fn resting(&mut self) {
        // the app continues the open sessions; this one lets go without closing anything
        self.tracker.release();
        self.adopted = false;
        self.counted_at = 0;
    }
}

/// Starts the short-lived child that looks for new games, when it is time.
fn maybe_scan(rec: &mut Rec, dir: &Path, now: i64) {
    if let Some(c) = rec.scan.as_mut() {
        match c.try_wait() { Ok(Some(_)) | Err(_) => rec.scan = None, Ok(None) => {} }
    }
    if rec.scan.is_some() || !rec.tracker.active_games().is_empty() { return }
    let f: Found = read_json(dir, "recorder-games.json");
    if now - f.scanned_at < RESCAN || now - rec.first < 180 { return }
    let Ok(exe) = std::env::current_exe() else { return };
    let mut cmd = std::process::Command::new(exe);
    cmd.arg("--record-scan").args(id_args()).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
    rec.scan = cmd.spawn().ok();
    // a failed start must not be tried again every minute
    if rec.scan.is_none() { write_json(dir, "recorder-games.json", &Found { scanned_at: now, ..f }); }
}

/// `obsydyn-app --record`.
pub fn record_main() -> i32 {
    let Some(dir) = data_dir() else { return 0 };
    if !dir.is_dir() { return 0 }
    let Some(lock) = lock_file(&dir, "recorder.lock") else { return 0 };
    if !take(&lock) { return 0 }
    let _ = std::fs::write(dir.join("recorder.pid"), std::process::id().to_string());
    let db = dir.join("obsydyn.db");
    let mut rec = Rec::new();
    // the time in programs (All apps) is its own clock, kept apart from the games' play time
    { let (d, db) = (dir.clone(), db.clone()); std::thread::spawn(move || apps_clock(&d, &db)); }
    loop {
        let now = unix_now();
        let mut status = Status { pid: std::process::id(), looked: now, state: "preparing".into(), ..Default::default() };
        let mut pause = IDLE;
        // Obsydyn was closed while a game ran: sound and HDR go back once that game is over
        if !app_open(&dir) { crate::perf::restore_when_over(); }
        if app_open(&dir) {
            rec.resting();
            status.state = "waiting".into();
            pause = RESTING;
        } else if let Ok(Some(store)) = Store::open_light(&db) {
            match plan(&store) {
                Ok(Plan::Off) => {
                    // turned off: the recorder removes its own start entry and ends
                    rec.tracker.release();
                    let _ = set_entry(false);
                    let _ = std::fs::remove_file(dir.join("recorder.json"));
                    let _ = std::fs::remove_file(dir.join("recorder.pid"));
                    return 0;
                }
                Ok(Plan::Record(profile)) => {
                    if now - rec.folders_at >= 60 || rec.games.is_empty() { (rec.folders, rec.games) = library_of(&store); rec.folders_at = now; }
                    // once a day the launchers' totals are noted, so a year's start is known without the window open
                    if now - rec.noted_at >= 86_400 && rec.tracker.active_games().is_empty() { let _ = crate::playimport::snapshot(&store); rec.noted_at = now; }
                    let mut found = rec.scanner.running_starts(&rec.folders);
                    rec.watcher.look(&rec.folders, &rec.games, &mut found);
                    if rec.look(&store, now, profile, &found).is_ok() {
                        status.state = "recording".into();
                        status.profile = profile;
                        status.playing = rec.tracker.active_games().iter().map(|id| store.get_game(&GameId(id.clone())).ok().flatten().map(|g| g.title).unwrap_or_else(|| id.clone())).collect();
                        if !status.playing.is_empty() { pause = BUSY }
                    }
                    // sessions that nobody continues are closed
                    let _ = store.close_stale_plays(now - 3600);
                    if rec.tracker.active_games().is_empty() && now - rec.merged_at > 3600 { let _ = store.merge_close_plays(120); rec.merged_at = now }
                }
                Err(_) => {}
            }
        }
        write_json(&dir, "recorder.json", &status);
        maybe_scan(&mut rec, &dir, now);
        std::thread::sleep(Duration::from_secs(pause));
    }
}

/// The time in programs while Obsydyn is closed: the program in front gets the seconds, as the app does while it is open.
/// It rests while the app holds its lock (the app counts then), so nothing is counted twice, and it only writes to
/// the table of program times, never to the plays of games.
fn apps_clock(dir: &Path, db: &Path) {
    let mut clock = crate::appsx::Clock::new();
    let (mut last_prune, mut last_write) = (0i64, std::time::Instant::now());
    loop {
        std::thread::sleep(Duration::from_secs(2));
        let open = app_open(dir);
        if !open { clock.look() } else { clock.rest() }
        if (open || last_write.elapsed() >= Duration::from_secs(30)) && !clock.pending().is_empty() {
            last_write = std::time::Instant::now();
            if let Ok(Some(store)) = Store::open_light(db) {
                if let Ok(Plan::Record(p)) = plan(&store) { crate::appsx::write_time(&store, &ProfileId(p), clock.pending(), &mut last_prune); } else { clock.pending().clear() }
            }
        }
    }
}

/// `obsydyn-app --record-scan`: looks for installed games once and adds the ones the library does not know yet.
pub fn scan_main() -> i32 {
    let Some(dir) = data_dir() else { return 0 };
    let Ok(Some(store)) = Store::open_light(&dir.join("obsydyn.db")) else { return 0 };
    if app_open(&dir) { return 0 }
    let _ = crate::sources::ADDON_DIR.set(dir.join("sources"));
    let extra = store.get_setting(None, "scan_roots").ok().flatten().unwrap_or_default();
    let found = crate::sources::scan_all(&extra);
    let have = store.list_games().unwrap_or_default();
    let key = |t: &str| t.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let mut new: Vec<(String, i64)> = Vec::new();
    let now = unix_now();
    for g in found {
        if have.iter().any(|o| o.id == g.id || key(&o.title) == key(&g.title)) { continue }
        if store.upsert_game(&g).is_ok() { new.push((g.title.clone(), now)) }
    }
    let mut old: Found = read_json(&dir, "recorder-games.json");
    old.new.retain(|(_, at)| now - at < 7 * 86_400);
    old.new.extend(new);
    old.scanned_at = now;
    write_json(&dir, "recorder-games.json", &old);
    0
}

// ---------------------------------------------------------------- the start entry

/// The command that starts the recorder, as the system should run it.
#[cfg(not(windows))]
fn exec_line() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    if obsydyn_core::host::in_flatpak() {
        let name = exe.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "obsydyn-app".into());
        return Some(format!("/usr/bin/flatpak run --command={name} {} --record", std::env::var("FLATPAK_ID").unwrap_or_else(|_| app_id())))
    }
    let p = std::env::var("APPIMAGE").ok().map(PathBuf::from).unwrap_or(exe).display().to_string();
    Some(if p.contains(' ') { format!("\"{p}\" --record{}", id_suffix()) } else { format!("{p} --record{}", id_suffix()) })
}

/// Adds or removes the entry that starts the recorder with the session. Windows: its own value in the Run key of
/// the current user. Linux: a systemd user service (it starts with the user's first session, also in Steam
/// Gaming Mode, whose gamescope session does not run desktop autostart entries) and, for desktops that start
/// services late, nothing else: one mechanism, so nothing can start it twice.
pub fn set_entry(on: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let mut cmd = std::process::Command::new("reg");
        if on { cmd.args(["add", RUN, "/v", &run_name(), "/t", "REG_SZ", "/d"]).arg(format!("\"{}\" --record{}", exe.display(), id_suffix())).arg("/f"); }
        else { cmd.args(["delete", RUN, "/v", &run_name(), "/f"]); }
        let st = cmd.creation_flags(0x0800_0000).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().map_err(|e| e.to_string())?;
        // removing what is not there is fine
        if on && !st.success() { return Err("The start entry could not be written".into()) }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let home = PathBuf::from(std::env::var("HOME").map_err(|e| e.to_string())?);
        let dir = home.join(".config/systemd/user");
        let unit = dir.join(unit_name());
        let wants = dir.join("default.target.wants");
        let link = wants.join(unit_name());
        if on {
            let line = exec_line().ok_or("cannot find Obsydyn")?;
            // after a removal or a move the service is skipped quietly, not failed at every sign-in
            let (unit_cond, svc_cond) = if obsydyn_core::host::in_flatpak() { (String::new(), format!("ExecCondition=/usr/bin/flatpak info {}\n", std::env::var("FLATPAK_ID").unwrap_or_else(|_| app_id()))) }
                else { let p = std::env::var("APPIMAGE").ok().map(PathBuf::from).or_else(|| std::env::current_exe().ok()).map(|p| p.display().to_string()).unwrap_or_default(); (format!("ConditionPathExists={p}\n"), String::new()) };
            std::fs::create_dir_all(&wants).map_err(|e| e.to_string())?;
            std::fs::write(&unit, format!("[Unit]\nDescription=Obsydyn game recorder (records which games are played)\n{unit_cond}\n[Service]\n{svc_cond}ExecStart={line}\nRestart=no\nNice=10\n\n[Install]\nWantedBy=default.target\n")).map_err(|e| e.to_string())?;
            let _ = std::fs::remove_file(&link);
            std::os::unix::fs::symlink(&unit, &link).map_err(|e| e.to_string())?;
        } else {
            let _ = std::fs::remove_file(&link);
            let _ = std::fs::remove_file(&unit);
        }
        let _ = obsydyn_core::host::command("systemctl").args(["--user", "daemon-reload"]).status();
        Ok(())
    }
}

/// Whether the start entry exists.
pub fn entry_exists() -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("reg").args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", &run_name()]).creation_flags(0x0800_0000).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
    }
    #[cfg(not(windows))]
    { std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config/systemd/user").join(unit_name()).is_file()).unwrap_or(false) }
}

/// Starts the recorder now when it is not running (after turning it on, and after an update replaced the program).
pub fn start_now() {
    let Some(dir) = data_dir() else { return };
    if running_pid(&dir).is_some() { return }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        if let Ok(exe) = std::env::current_exe() { let _ = std::process::Command::new(exe).arg("--record").args(id_args()).creation_flags(0x0800_0000 | 0x0000_0008).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn(); }
    }
    #[cfg(not(windows))]
    { let _ = obsydyn_core::host::command("systemctl").args(["--user", "start", &unit_name()]).status(); }
}

/// At the start of the app: when the recorder is on, the start entry points to this very file again (the program
/// may have moved or been replaced) and the recorder runs.
pub fn ensure(store: &Store) {
    if store.get_setting(None, "recorder").ok().flatten().as_deref() != Some("on") { return }
    std::thread::spawn(|| {
        let _ = set_entry(true);
        start_now();
    });
}

// ---------------------------------------------------------------- what the settings page shows

#[derive(Serialize, Default)]
pub struct Info {
    pub on: bool,
    /// "last" or a profile id
    pub record_for: String,
    /// the profile it records for now
    pub profile: String,
    /// whether a recorder process runs
    pub running: bool,
    pub state: String,
    pub looked: i64,
    pub playing: Vec<String>,
    /// today, from the recorder: (title, seconds)
    pub today: Vec<(String, i64)>,
    /// games the recorder found installed that the library did not have, last week: (title, when)
    pub found: Vec<(String, i64)>,
    pub asked: bool,
}

pub fn info(store: &Store) -> Info {
    let dir = data_dir();
    let on = store.get_setting(None, "recorder").ok().flatten().as_deref() == Some("on");
    let mut i = Info { on, record_for: store.get_setting(None, "recorder_for").ok().flatten().filter(|v| !v.is_empty()).unwrap_or_else(|| "last".into()), asked: store.get_setting(None, "recorder_asked").ok().flatten().is_some(), ..Default::default() };
    if let Ok(Plan::Record(p)) = plan(store) {
        i.profile = store.list_profiles().ok().and_then(|v| v.into_iter().find(|x| x.id.as_ref().map(|i| i.0) == Some(p)).map(|x| x.name)).unwrap_or_default();
    }
    if let Some(dir) = dir {
        i.running = running_pid(&dir).is_some();
        let s: Status = read_json(&dir, "recorder.json");
        i.state = s.state;
        i.looked = s.looked;
        i.playing = s.playing;
        let f: Found = read_json(&dir, "recorder-games.json");
        i.found = f.new;
    }
    // "today": the last 24 hours
    let day_start = unix_now() - 86_400;
    let titles: HashMap<String, String> = store.list_games().unwrap_or_default().into_iter().map(|g| (g.id.0, g.title)).collect();
    i.today = store.plays_via_since("recorder", day_start).unwrap_or_default().into_iter().map(|(g, s)| (titles.get(&g).cloned().unwrap_or(g), s)).collect();
    i
}

// ---------------------------------------------------------------- commands

#[tauri::command(async)]
pub fn recorder_info(app: tauri::State<'_, std::sync::Mutex<crate::App>>) -> Result<Info, String> {
    let a = app.lock().map_err(|e| e.to_string())?;
    Ok(info(&a.store))
}

/// Turns the recorder on or off. On: the start entry is written and the recorder starts. Off: the recorder ends and
/// its start entry is removed at once.
#[tauri::command(async)]
pub fn recorder_set(app: tauri::State<'_, std::sync::Mutex<crate::App>>, on: bool) -> Result<(), String> {
    {
        let a = app.lock().map_err(|e| e.to_string())?;
        a.store.set_setting(None, "recorder", if on { "on" } else { "off" }).map_err(|e| e.to_string())?;
        a.store.set_setting(None, "recorder_asked", "1").map_err(|e| e.to_string())?;
    }
    if on {
        set_entry(true)?;
        start_now();
    } else {
        stop_running();
        set_entry(false)?;
        // no pid file: an installer must not start it again
        if let Some(d) = data_dir() { let _ = std::fs::remove_file(d.join("recorder.pid")); let _ = std::fs::remove_file(d.join("recorder.json")); }
    }
    Ok(())
}

// ---------------------------------------------------------------- tests

#[cfg(test)]
mod tests {
    use super::*;
    use obsydyn_core::model::{Game, Profile, Source};

    #[test]
    fn the_profile_is_the_chosen_one_else_the_last_signed_in_else_the_first_full_one() {
        let ps = [(1, false), (2, false), (3, true)];
        assert_eq!(pick_profile(&ps, "last", Some(2)), Some(2));
        assert_eq!(pick_profile(&ps, "", Some(2)), Some(2));
        assert_eq!(pick_profile(&ps, "1", Some(2)), Some(1));
        // a chosen profile that is gone, a guest as last user, nobody
        assert_eq!(pick_profile(&ps, "9", Some(2)), Some(2));
        assert_eq!(pick_profile(&ps, "last", Some(3)), Some(1));
        assert_eq!(pick_profile(&ps, "last", None), Some(1));
        assert_eq!(pick_profile(&[(3, true)], "last", Some(3)), None);
    }

    fn store_with(on: &str) -> Store {
        let s = Store::open_memory().unwrap();
        let mut p = Profile::full("A");
        p.id = Some(s.add_profile(&p).unwrap());
        let mut g = Game::new(Source::Epic, "fort", "Fortnite");
        g.exe = Some(PathBuf::from("C:/Games/Epic/Fortnite/Client.exe"));
        s.upsert_game(&g).unwrap();
        if !on.is_empty() { s.set_setting(None, "recorder", on).unwrap(); }
        s
    }

    #[test]
    fn nothing_is_recorded_unless_the_setting_is_on() {
        assert_eq!(plan(&store_with("")).unwrap(), Plan::Off);
        assert_eq!(plan(&store_with("off")).unwrap(), Plan::Off);
        assert!(matches!(plan(&store_with("on")).unwrap(), Plan::Record(_)));
    }

    #[test]
    fn an_epic_game_is_recorded_with_its_real_start_and_is_handed_over_to_the_app_without_doubling() {
        let s = store_with("on");
        let Plan::Record(p) = plan(&s).unwrap() else { panic!() };
        let now = unix_now();
        let mut rec = Rec::new();
        // the fake process list: the game's program was started 5 minutes ago
        let found: HashMap<String, i64> = [("epic:fort".to_string(), now - 300)].into();
        rec.look(&s, now, p, &found).unwrap();
        rec.look(&s, now + 40, p, &found).unwrap();
        // Obsydyn opens: the recorder rests, the session stays open
        rec.resting();
        assert_eq!(s.open_plays(0).unwrap().len(), 1);
        let mut app = Tracker::default();
        assert_eq!(app.adopt(&s, now + 45).unwrap(), 1);
        app.tick(&s, now + 50, &ProfileId(p), &found.keys().cloned().collect(), &HashSet::new()).unwrap();
        app.tick(&s, now + 100, &ProfileId(p), &HashSet::new(), &HashSet::new()).unwrap();
        let log = s.play_log(&ProfileId(p)).unwrap();
        assert_eq!(log.len(), 1, "{log:?}");
        assert_eq!(log[0].0, "epic:fort");
        assert_eq!(log[0].1, now - 300);
        assert!(s.play_time(&ProfileId(p), &GameId("epic:fort".into())).unwrap() >= 340);
        // and it was noticed from outside, by the recorder
        assert_eq!(s.plays_via_since("recorder", 0).unwrap().len(), 1);
    }

    #[test]
    fn a_light_open_never_creates_or_migrates_a_database() {
        let dir = std::env::temp_dir().join(format!("obsydyn-rec-test-{}", std::process::id()));
        // a leftover folder from an earlier run with the same process id would already hold old.db
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // no file: nothing is made
        assert!(Store::open_light(&dir.join("none.db")).unwrap().is_none());
        assert!(!dir.join("none.db").exists());
        // an old layout (no `via` column) is left as it is
        let old = dir.join("old.db");
        { let c = rusqlite::Connection::open(&old).unwrap(); c.execute_batch("CREATE TABLE plays (id INTEGER PRIMARY KEY, profile INTEGER, game TEXT, secs INTEGER);").unwrap(); }
        assert!(Store::open_light(&old).unwrap().is_none());
        // a current one opens, and a second writer works while the first one keeps its connection
        let cur = dir.join("cur.db");
        let app = Store::open(&cur).unwrap();
        let rec = Store::open_light(&cur).unwrap().expect("current layout");
        let row = rec.begin_play_via(&ProfileId(1), &GameId("x".into()), unix_now(), "recorder").unwrap();
        app.touch_play(row, 5).unwrap();
        assert_eq!(app.play_time(&ProfileId(1), &GameId("x".into())).unwrap(), 5);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn locks_say_whether_the_app_is_open_and_whether_a_recorder_runs() {
        let dir = std::env::temp_dir().join(format!("obsydyn-lock-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert!(!app_open(&dir));
        let held = lock_file(&dir, "app.lock").unwrap();
        held.try_lock().unwrap();
        assert!(app_open(&dir));
        drop(held);
        assert!(!app_open(&dir));
        assert!(running_pid(&dir).is_none());
        let rl = lock_file(&dir, "recorder.lock").unwrap();
        rl.try_lock().unwrap();
        // a second recorder cannot take the lock
        assert!(lock_file(&dir, "recorder.lock").unwrap().try_lock().is_err());
        drop(rl);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_short_look_at_a_lock_does_not_keep_the_owner_out() {
        let dir = std::env::temp_dir().join(format!("obsydyn-rec-look-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let look = lock_file(&dir, "app.lock").unwrap();
        look.try_lock_shared().unwrap();
        let t = std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(60)); let _ = look.unlock(); });
        let own = lock_file(&dir, "app.lock").unwrap();
        assert!(take(&own));
        t.join().unwrap();
        assert!(app_open(&dir));
        // a second owner still stays out
        assert!(!take(&lock_file(&dir, "app.lock").unwrap()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn games_played_while_obsydyn_is_closed_count_for_the_daily_limit() {
        let s = store_with("on");
        let Plan::Record(p) = plan(&s).unwrap() else { panic!() };
        let now = unix_now();
        let day = |t: i64| (t + crate::familyx::tz_offset()).div_euclid(86_400);
        let sum = || [day(now), day(now + 9000)].iter().collect::<HashSet<_>>().into_iter().map(|d| s.daily(&ProfileId(p), *d).unwrap().0).sum::<u64>();
        let found: HashMap<String, i64> = [("epic:fort".to_string(), now)].into();
        let mut rec = Rec::new();
        rec.look(&s, now, p, &found).unwrap();
        rec.look(&s, now + 40, p, &found).unwrap();
        rec.look(&s, now + 80, p, &found).unwrap();
        assert_eq!(sum(), 80);
        // while Obsydyn is open its own clock counts, so nothing is counted twice
        rec.resting();
        rec.look(&s, now + 200, p, &found).unwrap();
        assert_eq!(sum(), 80);
        // standby: two hours without a look are not two hours of play
        rec.look(&s, now + 7400, p, &found).unwrap();
        assert!(sum() <= 230, "{}", sum());
    }
}
