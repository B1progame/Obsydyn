//! "Programs with this game": programs the person added by hand start before or after a game and close
//! with it (BakkesMod, a trainer, ...). Saved as `withgame:<game>`; only this file writes that key, so no
//! shared profile, chat message or page setting can put an entry there.
//!
//! - Paths and arguments are passed as they are, never through a shell. Nothing is started as admin.
//! - Only the started process and its children are closed: asked first, ended after a wait.
//! - Linux: a Windows program runs in the game's own Proton/Wine prefix (taken from the game's start).
//!   A game Steam starts is out of reach, so a launch option to copy into Steam is offered instead.

use crate::{err, App, Shared};
use obsydyn_core::run::LaunchSpec;
use obsydyn_core::{GameId, Source};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::Manager;

const KEY: &str = "withgame:";
/// How long a program gets to close by itself.
const CLOSE_WAIT: Duration = Duration::from_secs(8);

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Extra {
    pub path: String,
    #[serde(default)]
    pub args: String,
    /// 0: before the game. Else: this many seconds after the game has started.
    #[serde(default)]
    pub after: u32,
    #[serde(default = "yes")]
    pub close: bool,
    #[serde(default = "yes")]
    pub on: bool,
}
fn yes() -> bool { true }

pub fn parse(json: &str) -> Vec<Extra> { serde_json::from_str(json).unwrap_or_default() }

pub fn load(a: &App, game: &str) -> Vec<Extra> {
    a.store.get_setting(None, &format!("{KEY}{game}")).ok().flatten().map(|j| parse(&j)).unwrap_or_default()
}

/// The words of an argument line. Double or single quotes keep spaces together. No shell is involved.
pub fn split_args(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut word = String::new();
    let (mut quote, mut any) = (None::<char>, false);
    for c in line.chars() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => word.push(c),
            None if c == '"' || c == '\'' => { quote = Some(c); any = true }
            None if c.is_whitespace() => { if any || !word.is_empty() { out.push(std::mem::take(&mut word)) } any = false }
            None => word.push(c),
        }
    }
    if any || !word.is_empty() { out.push(word) }
    out
}

fn ext_of(p: &Path) -> String { p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default() }
pub fn is_windows_exe(p: &Path) -> bool { ext_of(p) == "exe" }

#[cfg(unix)]
fn executable(p: &Path) -> bool { use std::os::unix::fs::PermissionsExt; std::fs::metadata(p).map(|m| m.permissions().mode() & 0o111 != 0).unwrap_or(false) }
#[cfg(not(unix))]
fn executable(_: &Path) -> bool { false }

/// Whether a file is a program that runs without a shell: an .exe, or on Linux an executable file.
pub fn is_program(p: &Path) -> bool {
    if ["bat", "cmd", "lnk", "url", "ps1", "vbs", "msi", "desktop"].contains(&ext_of(p).as_str()) { return false }
    if cfg!(windows) { is_windows_exe(p) } else { is_windows_exe(p) || executable(p) }
}

// ---- how one program starts ----

fn stem(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default() }
fn in_prefix(game: &LaunchSpec) -> bool { game.env.iter().any(|(k, _)| k == "WINEPREFIX" || k == "STEAM_COMPAT_DATA_PATH") }

/// The start of one program beside `game`. `linux`: a Windows program has to go into the game's prefix,
/// with the same Proton or Wine and settings; None when the game's start has no prefix Obsydyn knows.
pub fn plan(game: &LaunchSpec, path: &Path, args: &[String], before: bool, linux: bool) -> Option<LaunchSpec> {
    let cwd = path.parent().map(|p| p.to_path_buf());
    if !(linux && is_windows_exe(path)) {
        return Some(LaunchSpec { program: path.to_path_buf(), args: args.to_vec(), cwd, ..Default::default() });
    }
    if !in_prefix(game) { return None }
    // `runinprefix` joins a game that is running; `run` also sets the prefix up before the first game
    let verb = if before { "run" } else { "runinprefix" };
    let mut env: Vec<(String, String)> = game.env.iter().filter(|(k, _)| k != "PROTON_VERB" && !k.starts_with("MANGOHUD")).cloned().collect();
    let mut words = vec![path.to_string_lossy().to_string()];
    match stem(&game.program).as_str() {
        "umu-run" => env.push(("PROTON_VERB".into(), verb.into())),
        "proton" => words.insert(0, verb.into()),
        "wine" => {}
        _ => return None,
    }
    words.extend_from_slice(args);
    Some(LaunchSpec { program: game.program.clone(), args: words, cwd, env, watch: None, learn: false })
}

/// umu's usual verb waits until the prefix is free, so a game started after a program in that prefix
/// would wait for the program to close. `run` does not wait.
pub fn let_game_join(game: &mut LaunchSpec) {
    if stem(&game.program) == "umu-run" { game.env.retain(|(k, _)| k != "PROTON_VERB"); game.env.push(("PROTON_VERB".into(), "run".into())) }
}

fn quoted(s: &str) -> String { format!("'{}'", s.replace('\'', r"'\''")) }

/// A program and its arguments as Proton's PROTON_REMOTE_DEBUG_CMD wants them.
fn remote_words(path: &Path, args: &[String]) -> String {
    std::iter::once(quoted(&path.to_string_lossy())).chain(args.iter().map(|a| quoted(a))).collect::<Vec<_>>().join(" ")
}

/// The line a person pastes into Steam's launch options: Proton itself then starts the program in the
/// game's own prefix (PROTON_REMOTE_DEBUG_CMD), together with the game.
pub fn steam_option(path: &Path, args: &[String]) -> String {
    let words = remote_words(path, args);
    let folder = path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
    format!("PRESSURE_VESSEL_FILESYSTEMS_RW={} PROTON_REMOTE_DEBUG_CMD={} %command%", quoted(&folder), quoted(&words))
}

// ---- running programs ----

#[derive(Serialize, Clone)]
struct Problem { kind: &'static str, name: String }

struct Started { child: std::process::Child, marker: String, close: bool, family: HashMap<u32, u64> }

#[derive(Default)]
struct Session {
    base: LaunchSpec,
    /// still to start, after the game has started
    waiting: Vec<Extra>,
    up: Option<Instant>,
    started: Vec<Started>,
    ticks: u32,
    app: Option<tauri::AppHandle>,
}

fn sessions() -> &'static Mutex<HashMap<String, Session>> {
    static S: OnceLock<Mutex<HashMap<String, Session>>> = OnceLock::new();
    S.get_or_init(Default::default)
}

/// Starts one program. Err: what kind of problem.
fn start_one(base: &LaunchSpec, e: &Extra, before: bool) -> Result<Started, &'static str> {
    let path = Path::new(&e.path);
    if !path.is_file() { return Err("missing") }
    if !is_program(path) { return Err("notprogram") }
    let spec = plan(base, path, &split_args(&e.args), before, !cfg!(windows)).ok_or("noprefix")?;
    static N: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    let marker = format!("{}-{}", std::process::id(), N.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    let mut env = spec.env.clone();
    env.push(("OBSYDYN_WITH".into(), marker.clone()));
    // started from a Flatpak it needs to be told the screen, like the game itself
    for (k, v) in obsydyn_core::host::screen_env() { if !env.iter().any(|(e, _)| *e == k) { env.push((k, v)) } }
    let mut cmd = obsydyn_core::host::command_in(&spec.program, &spec.args, spec.cwd.as_deref(), &env);
    cmd.stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    match cmd.spawn() {
        Ok(child) => Ok(Started { child, marker, close: e.close, family: HashMap::new() }),
        // ERROR_ELEVATION_REQUIRED: Obsydyn never starts anything as administrator
        Err(x) if cfg!(windows) && x.raw_os_error() == Some(740) => Err("admin"),
        Err(_) => Err("failed"),
    }
}

fn report(app: Option<&tauri::AppHandle>, kind: &'static str, e: &Extra) {
    let name = Path::new(&e.path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    eprintln!("program with the game not started ({kind}): {name}");
    if let Some(h) = app { use tauri::Emitter; let _ = h.emit("withgame-problem", Problem { kind, name }); }
}

/// A Windows program that only Steam's own launch option can reach: nothing to start and nothing to report.
fn left_to_steam(game: &str, base: &LaunchSpec, e: &Extra) -> bool {
    !cfg!(windows) && is_windows_exe(Path::new(&e.path)) && (game.starts_with("steam:") || base.args.iter().any(|a| a.starts_with("heroic://"))) && !in_prefix(base)
}

/// Just before the game starts: what runs first is started, the rest waits for the game.
pub fn before_start(a: &App, app: Option<&tauri::AppHandle>, game: &str, spec: &mut LaunchSpec) {
    ended(game);
    let list: Vec<Extra> = load(a, game).into_iter().filter(|e| e.on).collect();
    if list.is_empty() { return }
    let mut s = Session { app: app.cloned(), ..Default::default() };
    let (before, after): (Vec<Extra>, Vec<Extra>) = list.into_iter().partition(|e| e.after == 0);
    let mut joined = false;
    for e in &before {
        if left_to_steam(game, spec, e) { continue }
        match start_one(spec, e, true) {
            Ok(p) => { joined |= !cfg!(windows) && is_windows_exe(Path::new(&e.path)); s.started.push(p) }
            Err(k) => report(app, k, e),
        }
    }
    s.base = spec.clone();
    s.waiting = after.into_iter().filter(|e| !left_to_steam(game, spec, e)).collect();
    if joined { let_game_join(spec) }
    if let Ok(mut m) = sessions().lock() { m.insert(game.to_string(), s); }
}

/// Called about once a second while the game runs.
pub fn tick(game: &str, starting: bool) {
    let Ok(mut m) = sessions().lock() else { return };
    let Some(s) = m.get_mut(game) else { return };
    s.ticks = s.ticks.wrapping_add(1);
    // the children are noted while the program lives, so they are still known once it has handed over
    if cfg!(windows) && s.ticks % 3 == 1 && s.started.iter().any(|p| p.close) { note_families(&mut s.started) }
    if starting { return }
    let up = *s.up.get_or_insert_with(Instant::now);
    let secs = up.elapsed().as_secs();
    let (due, rest): (Vec<Extra>, Vec<Extra>) = std::mem::take(&mut s.waiting).into_iter().partition(|e| u64::from(e.after) <= secs);
    s.waiting = rest;
    for e in &due {
        match start_one(&s.base, e, false) {
            Ok(p) => s.started.push(p),
            Err(k) => report(s.app.as_ref(), k, e),
        }
    }
}

/// The game has ended (or did not start): what should close with it is closed, on a thread of its own.
pub fn ended(game: &str) {
    let Some(s) = sessions().lock().ok().and_then(|mut m| m.remove(game)) else { return };
    let close: Vec<Started> = s.started.into_iter().filter(|p| p.close).collect();
    if !close.is_empty() { std::thread::spawn(move || close_all(close, CLOSE_WAIT)); }
}

// ---- closing ----

fn processes() -> Option<sysinfo::System> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, UpdateKind};
    let mut s = sysinfo::System::new().ok()?;
    let mut k = ProcessRefreshKind::nothing();
    if cfg!(not(windows)) { k = k.with_environ(UpdateKind::Always) }
    s.refresh_processes_specifics(ProcessesToUpdate::All, true, k);
    Some(s)
}

/// Wine's own services inherit the first program's environment but belong to the whole prefix.
fn shared_by_prefix(name: &str) -> bool {
    let n = name.to_lowercase();
    ["wineserver", "services.exe", "winedevice", "plugplay", "explorer.exe", "rpcss", "svchost", "tabtip", "conhost", "wineboot"].iter().any(|w| n.starts_with(w))
}

/// Adds the process Obsydyn started, its children and (Linux) everything that carries its mark.
fn note_families(started: &mut [Started]) {
    let Some(sys) = processes() else { return };
    for p in started {
        let root = p.child.id();
        if let Some(r) = sys.process(sysinfo::Pid::from_u32(root)) { if p.child.try_wait().ok().flatten().is_none() { p.family.insert(root, r.start_time()); } }
        if cfg!(not(windows)) {
            let mark = std::ffi::OsString::from(format!("OBSYDYN_WITH={}", p.marker));
            for (pid, x) in sys.processes() {
                if x.thread_kind().is_none() && x.environ().contains(&mark) && !shared_by_prefix(&x.name().to_string_lossy()) { p.family.insert(pid.as_u32(), x.start_time()); }
            }
        }
        loop {
            let mut grew = false;
            for (pid, x) in sys.processes() {
                if p.family.contains_key(&pid.as_u32()) || x.thread_kind().is_some() || shared_by_prefix(&x.name().to_string_lossy()) && cfg!(not(windows)) { continue }
                let Some(parent) = x.parent() else { continue };
                // a child is never older than its parent: an old process with a reused number is left alone
                if p.family.get(&parent.as_u32()).is_some_and(|t| x.start_time() >= *t) { p.family.insert(pid.as_u32(), x.start_time()); grew = true }
            }
            if !grew { break }
        }
    }
}

/// The pids of `family` that are still the same processes.
fn alive(family: &HashSet<(u32, u64)>) -> Vec<u32> {
    let Some(sys) = processes() else { return Vec::new() };
    family.iter().filter(|(pid, t)| sys.process(sysinfo::Pid::from_u32(*pid)).is_some_and(|x| x.start_time() == *t && x.status() != sysinfo::ProcessStatus::Zombie)).map(|x| x.0).collect()
}

fn ask_to_close(pid: u32) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // without /F: the program's windows are asked to close
        let _ = std::process::Command::new("taskkill").args(["/PID", &pid.to_string()]).creation_flags(0x0800_0000).output();
    }
    #[cfg(unix)]
    unsafe { libc::kill(pid as i32, libc::SIGTERM); }
}

fn close_all(mut started: Vec<Started>, wait: Duration) {
    note_families(&mut started);
    let family: HashSet<(u32, u64)> = started.iter().flat_map(|p| p.family.iter().map(|(a, b)| (*a, *b))).collect();
    for pid in alive(&family) { ask_to_close(pid) }
    let t = Instant::now();
    while t.elapsed() < wait {
        for p in &mut started { let _ = p.child.try_wait(); }
        if alive(&family).is_empty() { return }
        std::thread::sleep(Duration::from_millis(400));
    }
    let left = alive(&family);
    if let Some(sys) = processes() { for pid in left { if let Some(x) = sys.process(sysinfo::Pid::from_u32(pid)) { x.kill(); } } }
    for p in &mut started { let _ = p.child.try_wait(); }
}

// ---- the game's options ----

#[derive(Serialize)]
pub struct Item {
    #[serde(flatten)]
    extra: Extra,
    name: String,
    missing: bool,
    /// Linux, a Steam game, a Windows program: the line to paste into Steam
    launch_option: Option<String>,
    /// Linux, a game Heroic starts, a Windows program: the value of PROTON_REMOTE_DEBUG_CMD to set in Heroic
    heroic_value: Option<String>,
}

#[derive(Serialize)]
pub struct Info { items: Vec<Item>, anticheat: bool, steam_linux: bool, bakkes: Option<crate::bakkes::Info> }

fn has_anticheat(g: &obsydyn_core::Game) -> bool {
    let folder = crate::game_folder(g);
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    g.title.to_lowercase().contains("rocket league")
        || crate::buttons::lookup(crate::buttons::db(), &who).is_some_and(|e| e.anticheat == Some(true))
        || folder.as_deref().is_some_and(|f| crate::filepatch::anticheat_found(f).is_some() || obsydyn_adapters::has_anticheat(f))
}

#[tauri::command(async)]
pub fn withgame_info(app: Shared, id: String) -> Result<Info, String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
    let steam_linux = cfg!(not(windows)) && g.source == Source::Steam;
    let heroic_linux = cfg!(not(windows)) && g.native_id.as_deref().is_some_and(|n| n.starts_with("heroic:"));
    let items: Vec<Item> = load(&a, &id).into_iter().map(|extra| {
        let p = PathBuf::from(&extra.path);
        Item {
            name: p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| extra.path.clone()),
            missing: !p.is_file(),
            launch_option: (steam_linux && is_windows_exe(&p)).then(|| steam_option(&p, &split_args(&extra.args))),
            heroic_value: (heroic_linux && is_windows_exe(&p)).then(|| remote_words(&p, &split_args(&extra.args))),
            extra,
        }
    }).collect();
    let bakkes = crate::bakkes::info(&a, &g, items.iter().any(|i| !i.missing && i.name.eq_ignore_ascii_case("BakkesMod.exe")));
    Ok(Info { items, anticheat: has_anticheat(&g), steam_linux, bakkes })
}

/// Whether going from `old` to `new` lets something run that did not before. Taking away never does.
pub fn adds_something(old: &[Extra], new: &[Extra]) -> bool {
    new.iter().any(|n| !old.iter().any(|o| o.path == n.path && o.args == n.args && o.after == n.after && (o.on || !n.on) && (n.close || !o.close)))
}

/// A child adds or changes a program only with a parent's PIN.
pub fn may_save(a: &App, old: &[Extra], new: &[Extra], pin: Option<&str>) -> bool {
    if !adds_something(old, new) { return true }
    let Some(me) = crate::familyx::actor(a) else { return false };
    let child = a.store.accounts().map(|acc| acc.is_child(me)).unwrap_or(true);
    !child || crate::familyx::parent_ok(a, Some(me), pin, false)
}

pub fn save(a: &App, id: &str, items: &[Extra], pin: Option<&str>) -> Result<(), String> {
    let old = load(a, id);
    if !may_save(a, &old, items, pin) { return Err("A parent's PIN is needed to add a program.".into()) }
    // only programs that are new in the list are checked: one whose file went away can still be edited
    if items.iter().any(|n| !old.iter().any(|o| o.path == n.path) && !is_program(Path::new(&n.path))) { return Err("This file is not a program Obsydyn can start.".into()) }
    let json = if items.is_empty() { String::new() } else { serde_json::to_string(items).map_err(err)? };
    a.store.set_setting(None, &format!("{KEY}{id}"), &json).map_err(err)
}

#[tauri::command(async)]
pub fn withgame_save(h: tauri::AppHandle, id: String, items: Vec<Extra>, pin: Option<String>) -> Result<(), String> {
    let st = h.state::<Mutex<App>>();
    let a = st.lock().map_err(err)?;
    save(&a, &id, &items, pin.as_deref())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn extra(path: &str) -> Extra { Extra { path: path.into(), args: String::new(), after: 0, close: true, on: true } }
    fn spec(program: &str, env: &[(&str, &str)]) -> LaunchSpec { LaunchSpec { program: program.into(), env: env.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect(), ..Default::default() } }

    #[test]
    fn arguments_are_split_without_a_shell() {
        assert_eq!(split_args(r#"  -a  "two words" x='y z' "" $HOME;rm "#), ["-a", "two words", "x=y z", "", "$HOME;rm"]);
        assert!(split_args("   ").is_empty());
        assert_eq!(split_args(r"C:\a\b -q"), [r"C:\a\b", "-q"]);
    }

    #[test]
    fn a_windows_program_on_linux_joins_the_games_prefix() {
        let p = Path::new("/home/player/tools/Mod.exe");
        let umu = spec("/usr/bin/umu-run", &[("WINEPREFIX", "/p"), ("PROTONPATH", "/proton"), ("MANGOHUD", "1")]);
        let s = plan(&umu, p, &["-x".into()], false, true).unwrap();
        assert_eq!(s.program, umu.program);
        assert_eq!(s.args, ["/home/player/tools/Mod.exe", "-x"]);
        assert!(s.env.contains(&("PROTON_VERB".into(), "runinprefix".into())) && s.env.contains(&("WINEPREFIX".into(), "/p".into())));
        assert!(!s.env.iter().any(|(k, _)| k == "MANGOHUD"));
        assert!(plan(&umu, p, &[], true, true).unwrap().env.contains(&("PROTON_VERB".into(), "run".into())));
        let proton = spec("/p/proton", &[("STEAM_COMPAT_DATA_PATH", "/d")]);
        assert_eq!(plan(&proton, p, &[], false, true).unwrap().args[0], "runinprefix");
        assert_eq!(plan(&spec("wine", &[("WINEPREFIX", "/p")]), p, &[], false, true).unwrap().args, ["/home/player/tools/Mod.exe"]);
        // a store link has no prefix Obsydyn could join
        assert!(plan(&spec("xdg-open", &[]), p, &[], false, true).is_none());
        // a Linux program, and any program on Windows, starts on its own
        assert_eq!(plan(&spec("xdg-open", &[]), Path::new("/usr/bin/tool"), &[], false, true).unwrap().program, Path::new("/usr/bin/tool"));
        assert_eq!(plan(&umu, p, &[], false, false).unwrap().program, p);
        let mut g = umu.clone();
        let_game_join(&mut g);
        assert!(g.env.contains(&("PROTON_VERB".into(), "run".into())));
    }

    #[test]
    fn the_steam_line_is_quoted() {
        let l = steam_option(Path::new("/home/player/My Tools/Mod's.exe"), &["a b".into()]);
        assert!(l.starts_with("PRESSURE_VESSEL_FILESYSTEMS_RW='/home/player/My Tools' PROTON_REMOTE_DEBUG_CMD='") && l.ends_with(" %command%"), "{l}");
        assert!(l.contains("Mod"), "{l}");
    }

    #[test]
    fn only_adding_or_changing_counts_as_adding() {
        let a = extra("a.exe");
        let off = Extra { on: false, ..a.clone() };
        assert!(adds_something(&[], &[a.clone()]));
        assert!(!adds_something(&[a.clone()], &[]));
        assert!(!adds_something(&[a.clone()], &[off.clone()]));
        assert!(adds_something(&[off], &[a.clone()]));
        assert!(adds_something(&[a.clone()], &[Extra { args: "-x".into(), ..a.clone() }]));
        assert!(adds_something(&[a.clone()], &[Extra { close: false, ..a }]));
    }

    #[test]
    fn a_child_adds_only_with_a_parents_pin_and_the_page_cannot_write_the_list() {
        use obsydyn_core::Profile;
        let store = obsydyn_core::store::Store::open_memory().unwrap();
        let parent = store.add_profile(&Profile::full("Player")).unwrap();
        let kid = store.add_profile(&Profile::full("Kid")).unwrap();
        store.set_setting(Some(&kid), "child", "true").unwrap();
        store.set_profile_pin(&parent, "4711").unwrap();
        store.set_setting(None, "last_profile", &kid.0.to_string()).unwrap();
        let a = App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
        let list = [extra("a.exe")];
        for pin in [None, Some("0000"), Some("")] { assert!(!may_save(&a, &[], &list, pin), "{pin:?}") }
        assert!(may_save(&a, &[], &list, Some("4711")));
        assert!(may_save(&a, &list, &[], None), "taking away needs no PIN");
        a.store.set_setting(None, "last_profile", &parent.0.to_string()).unwrap();
        assert!(may_save(&a, &[], &list, None));
        // settings_set refuses the key, so no page, shared text or chat message can put an entry there
        assert!(crate::familyx::is_internal("withgame:steam:252950"));
    }

    #[test]
    fn scripts_and_shortcuts_are_refused() {
        for n in ["a.bat", "a.CMD", "a.lnk", "a.ps1", "a.url", "a.msi"] { assert!(!is_program(Path::new(n)), "{n}") }
        assert!(is_program(Path::new("a.EXE")));
    }

    /// A small fake program of this test binary: it starts a child of its own and both wait.
    #[test]
    fn fake_program() {
        let Ok(role) = std::env::var("OBSYDYN_FAKE") else { return };
        let _child = (role == "parent").then(|| std::process::Command::new(std::env::current_exe().unwrap()).args(["--exact", "withgame::tests::fake_program"]).env("OBSYDYN_FAKE", "child").stdout(std::process::Stdio::null()).spawn().unwrap());
        std::thread::sleep(Duration::from_secs(40));
    }

    #[test]
    fn closing_ends_the_program_and_its_child_and_nothing_else() {
        let run = |role: &str| { let mut c = std::process::Command::new(std::env::current_exe().unwrap()); c.args(["--exact", "withgame::tests::fake_program"]).env("OBSYDYN_FAKE", role).env("OBSYDYN_WITH", format!("test-{role}")).stdout(std::process::Stdio::null()); c.spawn().unwrap() };
        let mut other = run("other");
        let mine = run("parent");
        let mut s = vec![Started { child: mine, marker: "test-parent".into(), close: true, family: HashMap::new() }];
        let t = Instant::now();
        while s[0].family.len() < 2 && t.elapsed() < Duration::from_secs(20) { std::thread::sleep(Duration::from_millis(200)); note_families(&mut s) }
        let family: HashSet<(u32, u64)> = s[0].family.iter().map(|(a, b)| (*a, *b)).collect();
        assert!(family.len() >= 2, "child not seen");
        close_all(s, Duration::from_secs(1));
        std::thread::sleep(Duration::from_millis(500));
        assert!(alive(&family).is_empty());
        assert!(other.try_wait().unwrap().is_none(), "an unrelated program was closed");
        let _ = other.kill();
        let _ = other.wait();
    }
}
