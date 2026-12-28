//! "All apps" (beta 28): the programs on this PC, starting them, hiding them, and how long each had the window in
//! front. The time is measured only from the program that has focus on this PC (its file name, never its window
//! title or content), only while someone uses the PC, and stays in the local database. A profile sees its own time;
//! the parents of a child see the child's (`appusage::may_view`), nobody else.

use super::{err, App, LaunchResult, Shared};
use crate::familyx;
use obsydyn_adapters::allapps::{self, PcApp};
use obsydyn_core::{appusage, Game, ProfileId, Source};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const HIDDEN: &str = "apps_hidden";
const CACHE_SECS: u64 = 180;

static LIST: Mutex<Option<(Instant, Vec<PcApp>)>> = Mutex::new(None);

/// The programs of this PC, scanned at most every few minutes unless `refresh`.
fn programs(refresh: bool) -> Vec<PcApp> {
    if let Ok(g) = LIST.lock() {
        if let Some((at, l)) = g.as_ref() { if !refresh && at.elapsed() < Duration::from_secs(CACHE_SECS) { return l.clone() } }
    }
    let l = allapps::scan();
    if let Ok(mut g) = LIST.lock() { *g = Some((Instant::now(), l.clone())) }
    l
}

fn pretty(key: &str) -> String {
    let k = key.strip_prefix("pkg:").unwrap_or(key);
    let k = k.strip_suffix(".exe").unwrap_or(k);
    let s: String = k.replace(['_', '-', '.'], " ");
    let mut c = s.chars();
    c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default()
}

/// Readable names of the programs of this PC by key (the cached scan), for reports.
pub(crate) fn names() -> HashMap<String, String> { programs(false).into_iter().map(|p| (p.key, p.name)).collect() }
pub(crate) fn name_in(names: &HashMap<String, String>, key: &str) -> String { names.get(key).cloned().unwrap_or_else(|| pretty(key)) }

fn hidden_of(a: &App, pid: &ProfileId) -> Vec<String> {
    a.store.get_setting(Some(pid), HIDDEN).ok().flatten().unwrap_or_default().lines().map(str::to_string).filter(|s| !s.is_empty()).collect()
}

fn me(a: &App) -> Result<ProfileId, String> { familyx::actor(a).map(ProfileId).ok_or_else(|| "No profile".to_string()) }

#[derive(Serialize)]
pub struct AppView { id: String, name: String, hidden: bool, /// seconds in front today and over the last seven days (this profile's own)
    today: u64, week: u64 }

/// Every program with its name, whether this profile hid it, and its time.
#[tauri::command(async)]
pub fn apps_list(app: Shared, refresh: Option<bool>) -> Result<Vec<AppView>, String> {
    let list = programs(refresh.unwrap_or(false));
    let a = app.lock().map_err(err)?;
    let pid = me(&a)?;
    let hidden = hidden_of(&a, &pid);
    let t = familyx::now();
    let rows = a.store.app_time_between(&pid, t.day - 6, t.day).unwrap_or_default();
    let (mut today, mut week): (HashMap<String, u64>, HashMap<String, u64>) = Default::default();
    for (d, k, s) in rows { *week.entry(k.clone()).or_default() += s; if d == t.day { *today.entry(k).or_default() += s } }
    Ok(list.into_iter().map(|p| AppView { hidden: hidden.contains(&p.key), today: today.get(&p.key).copied().unwrap_or(0), week: week.get(&p.key).copied().unwrap_or(0), id: p.key, name: p.name }).collect())
}

static PICS: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

/// A program's own icon as a picture: from its file or, for a packaged app, from the shell (Windows); from the icon
/// theme by the desktop entry's `Icon=` (Linux). Remembered, so each icon is read once. None: the interface draws a tile.
#[tauri::command(async)]
pub fn apps_icon(id: String) -> Result<Option<String>, String> {
    if let Some(Some(hit)) = PICS.lock().ok().and_then(|g| g.as_ref().map(|m| m.get(&id).cloned())) { return Ok(hit) }
    let list = programs(false);
    let pic = list.iter().find(|p| p.key == id).and_then(icon_of);
    if let Ok(mut g) = PICS.lock() { g.get_or_insert_with(HashMap::new).insert(id, pic.clone()); }
    Ok(pic)
}

fn icon_of(p: &PcApp) -> Option<String> {
    if let Some(e) = &p.exe { if let Some(u) = crate::icon::exe_icon(e) { return Some(u) } }
    if let Some(a) = &p.aumid { return crate::icon::exe_icon(std::path::Path::new(&format!("shell:AppsFolder\\{a}"))) }
    theme_icon(p.icon_name.as_deref()?)
}

#[cfg(not(windows))]
fn theme_icon(name: &str) -> Option<String> {
    use base64::Engine;
    let path = std::path::Path::new(name);
    let mut best: Option<(u32, std::path::PathBuf)> = if path.is_absolute() && path.is_file() { Some((0, path.to_path_buf())) } else { None };
    if best.is_none() {
        let home = std::env::var_os("HOME").map(std::path::PathBuf::from);
        let mut roots: Vec<std::path::PathBuf> = Vec::new();
        if let Some(h) = &home { roots.push(h.join(".local/share/flatpak/exports/share/icons/hicolor")); roots.push(h.join(".local/share/icons/hicolor")) }
        for r in ["/var/lib/flatpak/exports/share/icons/hicolor", "/usr/share/icons/hicolor", "/run/host/usr/share/icons/hicolor"] { roots.push(r.into()) }
        for root in &roots {
            let Ok(dirs) = std::fs::read_dir(root) else { continue };
            for d in dirs.flatten() {
                let size = if d.file_name() == "scalable" { 4096 } else { d.file_name().to_string_lossy().split('x').next().and_then(|n| n.parse().ok()).unwrap_or(0) };
                for ext in ["png", "svg"] {
                    let f = d.path().join("apps").join(format!("{name}.{ext}"));
                    if f.is_file() && best.as_ref().is_none_or(|(s, _)| size > *s) { best = Some((size, f)) }
                }
            }
        }
        if best.is_none() { let f = std::path::PathBuf::from(format!("/usr/share/pixmaps/{name}.png")); if f.is_file() { best = Some((0, f)) } }
    }
    let (_, f) = best?;
    if std::fs::metadata(&f).ok()?.len() > 600_000 { return None }
    let bytes = std::fs::read(&f).ok()?;
    let mime = if f.extension().is_some_and(|e| e == "svg") { "image/svg+xml" } else { "image/png" };
    Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[cfg(windows)]
fn theme_icon(_name: &str) -> Option<String> { None }

/// Programs a child or guest started from here: their time in front counts for the daily limit.
fn counted_key(pid: i64) -> String { format!("kt:apps:{pid}") }

/// Is a program this child started the one in front? (Windows; elsewhere the window in front is not known.)
pub(crate) fn child_in_front(a: &App, pid: i64) -> bool {
    let Some((front, idle)) = focus() else { return false };
    idle < appusage::IDLE_SECS && a.store.get_setting(None, &counted_key(pid)).ok().flatten().unwrap_or_default().lines().any(|x| x == front)
}

/// The rules of a game start, for a program. Adults: none. A child or guest: lock, time code, age limit (a
/// program has no rating), bedtime and daily limit, unless a parent's PIN is given. None: allowed.
fn gate(a: &App, pid: i64, key: &str, name: &str, pin: Option<&str>) -> Option<LaunchResult> {
    if !familyx::is_young(a, pid) { return None }
    let id = ProfileId(pid);
    let as_game = Game::new(Source::App, key, name);
    let mut r = familyx::gate(a, &as_game, &id, false, pin)?;
    if r.status.starts_with("age") {
        if familyx::parent_ok(a, Some(pid), pin, false) { return None }
        r.message = "A parent has to allow this program.".into();
    }
    Some(r)
}

fn remember_launch(a: &App, pid: i64, key: &str) {
    if !familyx::is_young(a, pid) { return }
    let k = counted_key(pid);
    let mut list: Vec<String> = a.store.get_setting(None, &k).ok().flatten().unwrap_or_default().lines().map(str::to_string).collect();
    if !list.iter().any(|x| x == key) { list.push(key.to_string()); let _ = a.store.set_setting(None, &k, &list.join("\n")); }
}

/// Adds the time of those programs to the day's play time. Not while a game runs: that is counted already.
fn count_for_limit(a: &App, pid: i64, pending: &Pending) {
    if !a.runs.is_empty() || !familyx::is_young(a, pid) { return }
    let list = a.store.get_setting(None, &counted_key(pid)).ok().flatten().unwrap_or_default();
    for ((day, key), secs) in pending { if list.lines().any(|x| x == key) { let _ = a.store.add_daily(&ProfileId(pid), *day, *secs); } }
}

/// Starts a program of the list (never an arbitrary path from the interface).
#[tauri::command(async)]
pub fn apps_launch(app: Shared, id: String, pin: Option<String>) -> Result<LaunchResult, String> {
    let list = programs(false);
    let p = list.iter().find(|p| p.key == id).ok_or("That program is not in the list")?;
    {
        let a = app.lock().map_err(err)?;
        let pid = familyx::actor(&a).ok_or("No profile")?;
        if let Some(r) = gate(&a, pid, &p.key, &p.name, pin.as_deref()) { return Ok(r) }
        remember_launch(&a, pid, &p.key);
        if familyx::is_young(&a, pid) { crate::timeup::started(pid) }
    }
    launch(p)?;
    Ok(LaunchResult { ok: true, status: "started", message: String::new() })
}

#[cfg(windows)]
fn launch(p: &PcApp) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const DETACHED: u32 = 0x0000_0008 | 0x0000_0200 | 0x0800_0000;
    if let Some(id) = &p.aumid {
        std::process::Command::new("rundll32.exe").arg("url.dll,FileProtocolHandler").arg(format!("shell:AppsFolder\\{id}")).creation_flags(0x0800_0000).spawn().map_err(err)?;
        return Ok(());
    }
    let exe = p.exe.as_ref().ok_or("This program has no file to start")?;
    let mut c = std::process::Command::new(exe);
    c.args(&p.args).creation_flags(DETACHED);
    if let Some(d) = exe.parent() { c.current_dir(d); }
    c.spawn().map(|_| ()).map_err(|e| if e.raw_os_error() == Some(740) { "This program needs to run as administrator, start it from Windows".to_string() } else { e.to_string() })
}

#[cfg(not(windows))]
fn launch(p: &PcApp) -> Result<(), String> {
    let cmd = p.command.as_ref().ok_or("This program has no command to start")?;
    let mut parts = cmd.split('\u{1f}');
    let prog = parts.next().ok_or("Empty command")?;
    obsydyn_core::host::command_in(prog, parts, None, &[]).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().map(|_| ()).map_err(err)
}

/// Hides a program from this profile's list, or shows it again.
#[tauri::command(async)]
pub fn apps_hide(app: Shared, id: String, hidden: bool) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    let pid = me(&a)?;
    let mut h = hidden_of(&a, &pid);
    h.retain(|x| *x != id);
    if hidden { h.push(id) }
    a.store.set_setting(Some(&pid), HIDDEN, &h.join("\n")).map_err(err)
}

// ---- games are not "programs": their time is play time, counted apart ----

/// Helpers that games bring along but people also use by themselves: their time stays a program's time.
const SHARED_PROGRAMS: [&str; 14] = ["python.exe", "pythonw.exe", "java.exe", "node.exe", "cmd.exe", "powershell.exe", "pwsh.exe", "conhost.exe", "chrome.exe", "msedge.exe", "firefox.exe", "code.exe", "ffmpeg.exe", "notepad.exe"];

/// The program keys (file names, lower case) of the library's games: the program a game starts and the programs
/// in its folders. Launchers and mod managers in the library stay programs.
pub(crate) fn game_keys(games: &[Game]) -> HashSet<String> {
    let mut out = HashSet::new();
    let mut minecraft = false;
    for g in games {
        let t = g.title.to_lowercase();
        // counted as play time through their Java or game program (playwatch.rs)
        minecraft |= g.id.0.starts_with("mcj:") || crate::playwatch::is_launcher(&g.id.0, &g.title);
        if t.starts_with("roblox") { out.insert("robloxplayerbeta.exe".into()); }
        if g.source == Source::App || ["launcher", "ckan", "modrinth", "curseforge", "mod manager"].iter().any(|w| t.contains(w)) { continue }
        minecraft |= t.contains("minecraft");
        if let Some(e) = g.exe.as_ref().filter(|e| e.is_file()) { out.insert(appusage::app_key(&e.to_string_lossy())); }
        for d in crate::game_watch_folders(g) { out.extend(obsydyn_core::run::programs_in(&d)); }
    }
    out.retain(|k| !SHARED_PROGRAMS.contains(&k.as_str()));
    // Minecraft Java runs as javaw.exe from the launcher's own folder
    if minecraft { out.insert("javaw.exe".into()); }
    out
}

/// `game_keys` of the whole library, looked up at most every ten minutes (it reads the game folders).
pub(crate) fn games_programs(app: &std::sync::Mutex<App>) -> HashSet<String> {
    static KEPT: Mutex<Option<(Instant, HashSet<String>)>> = Mutex::new(None);
    if let Some((at, k)) = KEPT.lock().unwrap_or_else(|e| e.into_inner()).as_ref() { if at.elapsed() < Duration::from_secs(600) { return k.clone() } }
    // the folders are read without the app's lock held
    let games = app.lock().ok().and_then(|a| a.store.list_games().ok()).unwrap_or_default();
    let keys = game_keys(&games);
    *KEPT.lock().unwrap_or_else(|e| e.into_inner()) = Some((Instant::now(), keys.clone()));
    keys
}

/// The program time without what belongs to games (and without Steam's own web helper).
pub(crate) fn without_games(rows: Vec<(i64, String, u64)>, games: &HashSet<String>) -> Vec<(i64, String, u64)> {
    rows.into_iter().filter(|(_, k, _)| { let k = k.to_lowercase(); !games.contains(&k) && !appusage::ignored(&k) }).collect()
}

#[derive(Serialize)]
pub struct TimeView { profile: i64, summary: appusage::Summary, /// program key to its name
    names: HashMap<String, String> }

/// The time per program of one profile (default: the signed-in one). Another profile's time only for its parents.
#[tauri::command(async)]
pub fn apps_time(app: Shared, profile: Option<i64>) -> Result<TimeView, String> {
    let names: HashMap<String, String> = programs(false).into_iter().map(|p| (p.key, p.name)).collect();
    let games = games_programs(&app);
    let a = app.lock().map_err(err)?;
    let actor = familyx::actor(&a).ok_or("No profile")?;
    let target = profile.unwrap_or(actor);
    let acc = a.store.accounts().map_err(err)?;
    if !appusage::may_view(&acc, actor, target) { return Err("This profile's data is private".into()) }
    let t = familyx::now();
    let rows = without_games(a.store.app_time_between(&ProfileId(target), t.day - 8 * 7, t.day).map_err(err)?, &games);
    let summary = appusage::summarize(&rows, t.day);
    let mut used: HashMap<String, String> = HashMap::new();
    for r in summary.week.iter().chain(summary.by_day.iter().flatten()) { used.insert(r.app.clone(), names.get(&r.app).cloned().unwrap_or_else(|| pretty(&r.app))); }
    Ok(TimeView { profile: target, summary, names: used })
}

/// Forgets the program time of the signed-in profile.
#[tauri::command(async)]
pub fn apps_time_clear(app: Shared) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    let pid = me(&a)?;
    a.store.clear_app_time(&pid).map_err(err)
}

// ---- the clock ----

/// Key of the program that has the window in front, and seconds since the last key or mouse move.
#[cfg(windows)]
pub(crate) fn focus() -> Option<(String, u64)> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW};
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId, IsIconic};
    unsafe {
        let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        let idle = if GetLastInputInfo(&mut li) != 0 { (GetTickCount().wrapping_sub(li.dwTime) / 1000) as u64 } else { 0 };
        let w = GetForegroundWindow();
        if w.is_null() || IsIconic(w) != 0 { return None }
        let mut pid = 0u32;
        GetWindowThreadProcessId(w, &mut pid);
        if pid == 0 { return None }
        let h = OpenProcess(0x1000, 0, pid);
        if h.is_null() { return None }
        let mut buf = [0u16; 1024];
        let mut n = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, 0, buf.as_mut_ptr(), &mut n) != 0;
        CloseHandle(h);
        if !ok { return None }
        Some((appusage::app_key(&String::from_utf16_lossy(&buf[..n as usize])), idle))
    }
}

/// Linux: KWin on KDE, gamescope in game mode, the window manager on X11 (linuxdesk.rs). Other Wayland desktops tell
/// no program which window is in front: nothing is measured there, and the page says so.
#[cfg(target_os = "linux")]
pub(crate) fn focus() -> Option<(String, u64)> { crate::linuxdesk::focus() }
#[cfg(not(any(windows, target_os = "linux")))]
pub(crate) fn focus() -> Option<(String, u64)> { None }

#[derive(Serialize)]
pub struct DeskCaps { pub borderless: bool, pub screentime: bool }

/// What this system can do with windows, so the interface only offers that.
#[tauri::command(async)]
pub fn desktop_caps() -> DeskCaps {
    #[cfg(target_os = "linux")]
    { DeskCaps { borderless: crate::linuxdesk::can_borderless(), screentime: crate::linuxdesk::can_see_front() } }
    #[cfg(not(target_os = "linux"))]
    { DeskCaps { borderless: cfg!(windows), screentime: cfg!(windows) } }
}

/// What the clock has seen and not written yet: (day, program) to seconds.
pub(crate) type Pending = HashMap<(i64, String), u64>;

fn flush(h: &AppHandle, pending: &mut Pending, last_prune: &mut i64) {
    if pending.is_empty() { return }
    let st = h.state::<Mutex<App>>();
    let Ok(a) = st.lock() else { return };
    let Some(pid) = familyx::signed(&a).map(ProfileId) else { pending.clear(); return };
    count_for_limit(&a, pid.0, pending);
    write_time(&a.store, &pid, pending, last_prune);
}

/// Writes what the clock saw and prunes old days once a day.
pub(crate) fn write_time(store: &obsydyn_core::store::Store, pid: &ProfileId, pending: &mut Pending, last_prune: &mut i64) {
    for ((day, key), secs) in pending.drain() { let _ = store.add_app_time(pid, day, &key, secs); }
    let today = familyx::now().day;
    if *last_prune != today { *last_prune = today; let _ = store.prune_app_time(today - appusage::KEEP_DAYS); }
}

/// The clock of "All apps": one `look` every couple of seconds adds the seconds to the program in front. It runs in the
/// app while Obsydyn is open and in the background recorder while it is closed, never both (the recorder rests while
/// the app holds its lock), so no second is counted twice. Games are programs like the others here; their play time
/// is a different thing (`plays`), kept apart.
pub(crate) struct Clock { pending: Pending, last: Instant }

impl Clock {
    pub(crate) fn new() -> Clock { Clock { pending: Pending::new(), last: Instant::now() } }

    /// Counts the time since the last look to the program in front, when someone uses the PC.
    pub(crate) fn look(&mut self) {
        let dt = self.last.elapsed().as_secs().min(appusage::MAX_STEP);
        self.last = Instant::now();
        if let Some((key, idle)) = focus() {
            if idle < appusage::IDLE_SECS && !appusage::ignored(&key) && dt > 0 {
                let end = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
                for (day, secs) in appusage::split_days(end, dt, familyx::tz_offset()) { *self.pending.entry((day, key.clone())).or_default() += secs; }
            }
        }
    }

    /// Time passes without counting (the other writer has the clock).
    pub(crate) fn rest(&mut self) { self.last = Instant::now() }

    pub(crate) fn pending(&mut self) -> &mut Pending { &mut self.pending }
}

pub fn start(h: AppHandle) {
    std::thread::spawn(move || {
        let mut clock = Clock::new();
        let (mut last_prune, mut last_flush) = (0i64, Instant::now());
        loop {
            std::thread::sleep(Duration::from_secs(2));
            clock.look();
            if last_flush.elapsed() >= Duration::from_secs(10) { last_flush = Instant::now(); flush(&h, clock.pending(), &mut last_prune); }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_games_programs_are_not_program_time() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("Poly Bridge");
        std::fs::create_dir_all(dir.join("bin/win_x64")).unwrap();
        for f in ["bin/win_x64/polybridge.exe", "python.exe"] { std::fs::write(dir.join(f), b"").unwrap(); }
        let mut g = Game::new(Source::Steam, "367450", "Poly Bridge");
        g.exe = Some(dir.clone());
        let mut tool = Game::new(Source::Steam, "2", "ckan-windows");
        tool.exe = Some(dir.clone());
        assert!(game_keys(&[tool]).is_empty(), "a mod manager stays a program");
        let keys = game_keys(&[g]);
        assert!(keys.contains("polybridge.exe") && !keys.contains("python.exe"), "{keys:?}");
        let rows = vec![(1, "polybridge.exe".to_string(), 60), (1, "steamwebhelper.exe".to_string(), 5), (1, "code.exe".to_string(), 7)];
        assert_eq!(without_games(rows, &keys), vec![(1, "code.exe".to_string(), 7)]);
    }

    #[test]
    fn a_child_starts_programs_under_the_rules_of_games_and_an_adult_does_not() {
        let store = obsydyn_core::store::Store::open_memory().unwrap();
        let parent = store.add_profile(&obsydyn_core::Profile::full("Ben")).unwrap();
        let kid = store.add_profile(&obsydyn_core::Profile::full("Leo")).unwrap();
        store.set_profile_pin(&parent, "4321").unwrap();
        store.set_setting(Some(&kid), "child", "true").unwrap();
        for p in [&parent, &kid] { store.set_setting(Some(p), "limit", "1").unwrap(); store.add_daily(p, familyx::now().day, 120).unwrap(); }
        let a = App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
        let start = |p: &ProfileId, pin: Option<&str>| gate(&a, p.0, "paint.exe", "Paint", pin).map(|r| r.status);
        assert_eq!(start(&parent, None), None, "adults as before");
        assert_eq!(start(&kid, None), Some("limit"));
        a.store.add_bonus(&kid, familyx::now().day, 3600).unwrap();
        assert_eq!(start(&kid, None), None, "time added by a parent");
        a.store.set_setting(Some(&kid), "age", "12").unwrap();
        assert_eq!(start(&kid, None), Some("age_unknown"));
        assert_eq!(start(&kid, Some("0000")), Some("age_unknown"));
        assert_eq!(start(&kid, Some("4321")), None, "a parent's PIN");
        // its time in front counts for the day
        remember_launch(&a, kid.0, "paint.exe");
        let before = a.store.daily(&kid, 1).unwrap().0;
        let pending: Pending = [((1, "paint.exe".to_string()), 30), ((1, "other.exe".to_string()), 9)].into();
        count_for_limit(&a, kid.0, &pending);
        assert_eq!(a.store.daily(&kid, 1).unwrap().0, before + 30);
    }

    #[test]
    fn unknown_programs_get_a_readable_name() {
        assert_eq!(pretty("code.exe"), "Code");
        assert_eq!(pretty("pkg:claude"), "Claude");
        assert_eq!(pretty("cherry studio.exe"), "Cherry studio");
        assert_eq!(pretty("org.blender.blender"), "Org blender blender");
        assert_eq!(pretty(""), "");
    }

    /// Read-only look: `cargo test -p obsydyn-app real_icons -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_icons() {
        for k in ["code.exe", "pkg:claude", "chrome.exe", "discord.exe"] { println!("{k}: {:?}", apps_icon(k.to_string()).unwrap().map(|u| u.len())); }
    }
}
