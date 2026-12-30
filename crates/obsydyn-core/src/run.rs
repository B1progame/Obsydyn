//! Starting a game and watching it. Quit is polite first, force is separate.

use crate::follow::{gave_up, Role, Target};
use crate::Result;
use std::path::{Path, PathBuf};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use std::process::{Child, ExitStatus, Stdio};
#[cfg(windows)]
use std::process::Command;
use std::time::{Duration, Instant};

/// Steam running, for a Steam game started directly from its folder (`…/steamapps/common/<game>`):
/// when it isn't, Steam starts in the background and this waits until it is up (at most ~40 s).
pub fn ensure_steam(game_dir: &Path) {
    let exe = game_dir.ancestors().nth(3).map(|r| r.join(if cfg!(windows) { "steam.exe" } else { "steam.sh" }));
    if let Some(exe) = exe.filter(|e| e.is_file()) { ensure_steam_at(&exe) }
}

/// The same, with Steam's own program.
pub fn ensure_steam_at(exe: &Path) {
    // from the Flatpak only the host's own list shows its Steam
    let running = || crate::host::program_running(&[if cfg!(windows) { "steam.exe" } else { "steam" }]);
    if running() { return }
    // a Flatpak Steam's own script must not be run outside its Flatpak
    let mut start = if norm(exe).contains("/.var/app/com.valvesoftware.Steam/") {
        let mut c = crate::host::command("flatpak");
        c.args(["run", "com.valvesoftware.Steam"]);
        c
    } else { crate::host::command(exe) };
    if start.arg("-silent").spawn().is_err() { return }
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(40) && !running() { std::thread::sleep(Duration::from_millis(700)) }
    // signed in and ready takes a little longer than the process appearing
    std::thread::sleep(Duration::from_secs(6));
}

/// See `RunHandle::gone_early`.
const GONE_AFTER: Duration = Duration::from_secs(if cfg!(test) { 1 } else { 6 });

/// A runner that ends with an error this soon did not start the game.
const FAILED_AT_ONCE: Duration = Duration::from_secs(20);

/// Proton also ends without an error when Windows refuses the program. Later than this the game may be one that
/// runs from another folder, and its play must not be dropped.
const NEVER_THERE: Duration = Duration::from_secs(60);

/// How long the real game has to run before its start is learned.
const LEARN_AFTER: Duration = if cfg!(test) { Duration::from_secs(2) } else { Duration::from_secs(40) };

/// After this long without the game quitting, the UI offers Force close.
pub const FORCE_AFTER: Duration = Duration::from_secs(10);
/// How long a start is waited for (see follow.rs): a game whose own program has not been seen by then
/// did not start (no "Playing", no play time).
pub use crate::follow::{START_GRACE, STORE_GRACE};

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct LaunchSpec {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: Vec<(String, String)>,
    /// Started through a store link or helper that exits at once: the game is whatever runs from
    /// this folder, so play time, quit and crash checks follow the real game.
    pub watch: Option<PathBuf>,
    /// Watch which program from the game's folder really runs, so the next start can go straight
    /// to it (see `RunHandle::learned`).
    pub learn: bool,
}

/// How a game really runs, seen while it ran: its program and options.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Learned {
    pub program: PathBuf,
    pub args: Vec<String>,
}

/// The words of a program name: split at signs, digits and capitals ("DivineKnockoutEAC" → divine, knockout, eac).
fn words(name: &str) -> Vec<String> {
    let c: Vec<char> = name.chars().collect();
    let mut out = vec![String::new()];
    for (i, &ch) in c.iter().enumerate() {
        if !ch.is_alphanumeric() { out.push(String::new()); continue }
        let prev = if i > 0 { c[i - 1] } else { ch };
        let turn = (ch.is_uppercase() && (prev.is_lowercase() || (prev.is_uppercase() && c.get(i + 1).is_some_and(|n| n.is_lowercase()))))
            || (prev.is_alphanumeric() && ch.is_numeric() != prev.is_numeric());
        if turn { out.push(String::new()) }
        out.last_mut().unwrap().extend(ch.to_lowercase());
    }
    out.retain(|w| !w.is_empty());
    out
}

/// Programs that run beside a game but are not the game. Whole words, so that SteamWorld, Crash
/// Bandicoot or Peacemaker are games.
pub(crate) fn helper(name: &str) -> bool {
    const WORDS: [&str; 20] = ["launcher", "helper", "eac", "battleye", "anticheat", "setup", "redist", "prereq", "prereqs", "update", "updater", "unins", "uninstall", "uninstaller", "install", "installer", "report", "reporter", "dxsetup", "dowser"];
    // names written as one word
    const INSIDE: [&str; 13] = ["crashhandler", "crashreport", "crashpad", "crashsender", "webhelper", "easyanticheat", "anticheat", "battleye", "cefprocess", "dxsetup", "protocolselector", "vcredist", "redistributable"];
    const ENDS: [&str; 5] = ["launcher", "helper", "setup", "updater", "installer"];
    let w = words(name);
    let all = w.concat();
    w.iter().any(|x| WORDS.contains(&x.as_str()) || ENDS.iter().any(|e| x.ends_with(e)))
        || INSIDE.iter().any(|x| all.contains(x))
        || ["steam", "steamservice", "steamerrorreporter", "steamcmd", "crash", "beservice"].contains(&all.as_str())
}

/// Options that look like a sign-in or session: never kept.
fn secret(arg: &str) -> bool {
    let a = arg.to_lowercase();
    ["auth", "token", "password", "passwd", "ticket", "session", "secret", "epicusername", "epicuserid"].iter().any(|w| a.contains(w))
}

pub struct RunHandle {
    /// None: the game was already running when it was found (`follow`)
    child: Option<Child>,
    started: Instant,
    quit_asked: Option<Instant>,
    /// the game's folder, for games a store starts (see LaunchSpec::watch)
    watch: Option<PathBuf>,
    /// the folder of a game run through Proton or Wine: only Quit and Force close look there, the run itself
    /// ends with the program that was started
    folder: Option<PathBuf>,
    sys: Option<System>,
    /// when the game's own process was last seen
    seen: Option<Instant>,
    pids: Vec<u32>,
    /// the program files in the watched folder (read once)
    names: Option<Vec<String>>,
    /// the started program, when learning (see LaunchSpec::learn)
    learn: Option<PathBuf>,
    /// other programs from the folder: since when each runs, and its options
    others: Vec<(PathBuf, Vec<String>, Instant)>,
    /// a program named like a launcher ran from the game's folder
    launcher_seen: bool,
    /// what was started has ended (a launcher handing over does that)
    handed_over: bool,
    /// what tells the game's processes apart from the store's and its wrappers
    target: Option<Target>,
    /// a game's folder was to be followed (stays true after Force close)
    watched: bool,
    /// when the start was last seen to be still going on
    preparing: Option<Instant>,
    /// when the host's programs were last asked for (Flatpak)
    looked: Option<Instant>,
    forced: bool,
    /// umu, Proton or Wine ended with an error before the game was seen
    runner_failed: bool,
    /// started through one of them
    runner: bool,
}

/// A path in its full form (no short 8.3 names, no `\\?\` prefix), as running programs report theirs.
fn full(p: &Path) -> PathBuf {
    match p.canonicalize() {
        Ok(c) => { let s = c.to_string_lossy().to_string(); PathBuf::from(s.strip_prefix(r"\\?\").unwrap_or(&s)) }
        Err(_) => p.to_path_buf(),
    }
}

/// Processes whose program lives in `dir` (case-insensitive on Windows).
fn pids_in(sys: &mut System, dir: &Path) -> Vec<u32> {
    pids_in_named(sys, dir, &[])
}

/// `names`: the program files in the game's folder (lower case). A game protected by anti-cheat (Easy
/// Anti-Cheat, BattlEye) refuses to show its program path, so a process whose path can't be read counts
/// when its name is one of the folder's programs.
fn pids_in_named(sys: &mut System, dir: &Path, names: &[String]) -> Vec<u32> {
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet).with_cmd(UpdateKind::OnlyIfNotSet));
    let wants: Vec<String> = [norm(dir), norm(&full(dir))].into_iter().map(|w| format!("{}/", w.trim_end_matches('/'))).collect();
    sys.processes().iter().filter(|(_, pr)| match pr.exe() {
        Some(e) if !e.as_os_str().is_empty() => inside(e, &wants),
        _ => { let n = pr.name().to_string_lossy().to_lowercase(); !n.is_empty() && names.iter().any(|x| *x == n) }
    }).map(|(pid, _)| pid.as_u32()).collect()
}

/// The program files in a game's folder, a few levels deep, lower case. Generic helper names are left out.
pub fn programs_in(dir: &Path) -> Vec<String> {
    fn walk(d: &Path, depth: u32, out: &mut Vec<String>) {
        let Ok(rd) = std::fs::read_dir(d) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() { if depth < 4 { walk(&p, depth + 1, out) } continue }
            let n = e.file_name().to_string_lossy().to_lowercase();
            if !n.ends_with(".exe") || out.len() > 400 { continue }
            const GENERIC: [&str; 8] = ["launcher.exe", "setup.exe", "unins000.exe", "uninstall.exe", "crashreporter.exe", "unitycrashhandler64.exe", "vc_redist.x64.exe", "dxsetup.exe"];
            if GENERIC.contains(&n.as_str()) || n.starts_with("easyanticheat") || n.starts_with("beservice") { continue }
            if !out.contains(&n) { out.push(n) }
        }
    }
    let mut out = Vec::new();
    walk(dir, 0, &mut out);
    out
}

/// One running program, as much of it as is needed to tell which game it belongs to.
#[derive(Debug, Clone, Default)]
pub struct Proc {
    pub pid: u32,
    /// when the program started (Unix time, 0 unknown)
    pub start: i64,
    pub exe: Option<PathBuf>,
    /// the command line (only read for Wine/Proton programs)
    pub cmd: Vec<String>,
    /// the whole command line as one text, for a list from the host (`ps`), where no program path is known on its own
    pub line: Option<String>,
}

/// A game's folder in the forms a program can show it in.
pub(crate) struct Want { pub(crate) id: String, pub(crate) native: Vec<String>, pub(crate) wine: Vec<String> }

pub(crate) fn wants_of(folders: &[(String, PathBuf)]) -> Vec<Want> {
    folders.iter().map(|(id, d)| {
        let native: Vec<String> = [norm(d), norm(&full(d))].into_iter().map(|w| format!("{}/", w.trim_end_matches('/'))).collect();
        // Wine shows a game as a Windows path: Z:\home\... for a Linux folder, C:\... for one inside the prefix
        let mut wine: Vec<String> = Vec::new();
        for n in &native {
            let l = n.to_lowercase();
            wine.push(l.clone());
            if let Some(i) = l.find("/drive_c/") { wine.push(format!("c:/{}", &l[i + 9..])) }
            // Proton maps S: to the Steam library that holds the game
            if let Some(i) = l.find("/steamapps/common/") { wine.push(format!("s:{}", &l[i + 10..])); wine.push(format!("s:{}", &l[i..])) }
            // newer Protons (UMU-Proton 11) show a game outside Steam under X:, which is one of the folders above it
            for (i, _) in l.match_indices('/').skip(1).filter(|(i, _)| i + 1 < l.len()) { wine.push(format!("x:{}", &l[i..])) }
        }
        wine.sort(); wine.dedup();
        Want { id: id.clone(), native, wine }
    }).collect()
}

/// Whether a program is Wine's own (Proton runs the game's name as the command line of a wine preloader).
pub(crate) fn is_wine(exe: &Path) -> bool {
    let n = exe.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    n.contains("wine") || n.contains("proton") || n.contains("preloader")
}

/// A Windows path as Wine reports it, made comparable: `Z:\home\me\game.exe` becomes `/home/me/game.exe`,
/// `C:\Games\x.exe` becomes `c:/games/x.exe`. Anything else is not a Windows path.
pub(crate) fn wine_path(arg: &str) -> Option<String> {
    let b = arg.as_bytes();
    if b.len() < 4 || !b[0].is_ascii_alphabetic() || b[1] != b':' || (b[2] != b'\\' && b[2] != b'/') { return None }
    let rest = arg[2..].replace('\\', "/").to_lowercase();
    Some(if b[0].eq_ignore_ascii_case(&b'z') { rest } else { format!("{}:{}", (b[0] as char).to_ascii_lowercase(), rest) })
}

/// The games one program belongs to: it runs from a game's folder (not a launcher, helper or crash reporter),
/// or it is a Wine/Proton program whose Windows path lies in a game's folder.
pub(crate) fn belongs_to(p: &Proc, wants: &[Want]) -> Vec<String> {
    let mut out = Vec::new();
    let Some(exe) = p.exe.as_deref() else { return p.line.as_deref().map(|l| belongs_by_line(l, wants)).unwrap_or(out) };
    if is_wine(exe) {
        for a in p.cmd.iter().take(3) {
            let Some(w) = wine_path(a) else { continue };
            let stem = Path::new(&a.replace('\\', "/")).file_stem().unwrap_or_default().to_string_lossy().to_string();
            if helper(&stem) { continue }
            for want in wants { if !out.contains(&want.id) && want.wine.iter().any(|f| w.starts_with(f)) { out.push(want.id.clone()) } }
        }
        return out;
    }
    if helper(&exe.file_stem().unwrap_or_default().to_string_lossy()) { return out }
    for want in wants { if inside(exe, &want.native) { out.push(want.id.clone()) } }
    out
}

/// A program known only by its command line (from the host's `ps`): a Windows path is a Wine or Proton program,
/// anything else starts with the program's own path, which may hold spaces.
fn belongs_by_line(line: &str, wants: &[Want]) -> Vec<String> {
    let mut out = Vec::new();
    let mut line = line.trim();
    // Wine's loader before it has renamed itself: the Windows path comes after it
    let first = line.split_whitespace().next().unwrap_or("");
    if first.rsplit('/').next().unwrap_or("").starts_with("wine") {
        if let Some(i) = line.as_bytes().windows(3).position(|w| w[0].is_ascii_alphabetic() && w[1] == b':' && w[2] == b'\\').filter(|i| *i > 0 && line.as_bytes()[i - 1] == b' ') { line = &line[i..] }
    }
    if let Some(w) = wine_path(line) {
        let end = line.to_ascii_lowercase().find(".exe").map(|i| i + 4).unwrap_or(line.len());
        let stem = Path::new(&line[..end].replace('\\', "/")).file_stem().unwrap_or_default().to_string_lossy().to_string();
        if helper(&stem) { return out }
        for want in wants { if want.wine.iter().any(|f| w.starts_with(f.as_str())) { out.push(want.id.clone()) } }
        return out;
    }
    let n = if cfg!(windows) { line.replace('\\', "/").to_lowercase() } else { line.to_string() };
    for want in wants {
        for f in &want.native {
            if let Some(rest) = n.strip_prefix(f.as_str()) {
                let prog = rest.split(" -").next().unwrap_or(rest);
                let stem = Path::new(prog).file_stem().unwrap_or_default().to_string_lossy().to_string();
                if !helper(&stem) { out.push(want.id.clone()); }
                break;
            }
        }
    }
    out
}

/// The host's programs from `ps -eo pid=,etimes=,args= -ww` (pid, seconds running, command line); `now` is Unix time.
pub fn parse_ps(text: &str, now: i64) -> Vec<Proc> {
    text.lines().filter_map(|l| {
        let (pid, rest) = l.trim_start().split_once(char::is_whitespace)?;
        let (et, args) = rest.trim_start().split_once(char::is_whitespace)?;
        Some(Proc { pid: pid.parse().ok()?, start: now - et.parse::<i64>().ok()?.max(0), exe: None, cmd: Vec::new(), line: Some(args.trim().to_string()) })
    }).collect()
}

/// The host's program list. Inside a Flatpak the sandbox sees only its own programs, so one `ps` runs on the
/// host (flatpak-spawn --host, no shell); `LC_ALL=C` keeps the numbers plain.
///
/// Each call costs two processes, so callers share one answer: a list younger than `max_age` is handed out again.
pub fn host_ps(max_age: Duration) -> Option<String> {
    static LAST: std::sync::Mutex<Option<(Instant, String)>> = std::sync::Mutex::new(None);
    // held while asking: whoever comes meanwhile waits for this list instead of starting a second one
    let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, text)) = last.as_ref().filter(|(at, _)| at.elapsed() < max_age) { return Some(text.clone()) }
    let asked = Instant::now();
    let out = crate::host::command_in("ps", ["-eo", "pid=,etimes=,args=", "-ww"], None, &[("LC_ALL".to_string(), "C".to_string())]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    if !out.status.success() { return None }
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    *last = Some((asked, text.clone()));
    Some(text)
}

/// How old a shared list may be for the once-a-second questions.
pub const PS_AGE: Duration = Duration::from_millis(1500);

/// Which games run, from a list of programs. Pure: the same list and folders always give the same answer.
/// The value is when the oldest program of the game started (0 unknown).
pub fn match_games(procs: &[Proc], folders: &[(String, PathBuf)]) -> std::collections::HashMap<String, i64> {
    let wants = wants_of(folders);
    let mut out: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
    for p in procs {
        for id in belongs_to(p, &wants) {
            let e = out.entry(id).or_insert(p.start);
            if p.start > 0 && (*e == 0 || p.start < *e) { *e = p.start }
        }
    }
    out
}

/// Looks for games that run, started from Obsydyn or not. A program already looked at (same id and start
/// time) is not looked at again: only new ones cost a path lookup.
#[derive(Default)]
pub struct Scanner {
    sys: Option<System>,
    cache: std::collections::HashMap<(u32, u64), Vec<String>>,
    wants: Vec<Want>,
    folders_key: Vec<(String, PathBuf)>,
}

impl Scanner {
    /// The ids of the games (id, folder) that have a program running right now.
    pub fn running(&mut self, folders: &[(String, PathBuf)]) -> std::collections::HashSet<String> {
        self.running_starts(folders).into_keys().collect()
    }

    /// The same, with when each game's oldest program started.
    pub fn running_starts(&mut self, folders: &[(String, PathBuf)]) -> std::collections::HashMap<String, i64> {
        let mut out: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
        if folders.is_empty() { return out }
        if crate::host::in_flatpak() {
            if self.folders_key != folders { self.wants = wants_of(folders); self.folders_key = folders.to_vec(); }
            let now = crate::store::unix_now();
            let procs = host_ps(PS_AGE).map(|t| parse_ps(&t, now)).unwrap_or_default();
            for p in &procs { for id in belongs_to(p, &self.wants) { let e = out.entry(id).or_insert(p.start); if p.start > 0 && (*e == 0 || p.start < *e) { *e = p.start } } }
            return out;
        }
        if self.sys.is_none() { self.sys = System::new().ok() }
        let Some(sys) = self.sys.as_mut() else { return out };
        if self.folders_key != folders { self.cache.clear(); self.wants = wants_of(folders); self.folders_key = folders.to_vec(); }
        // command lines matter for Wine only, and Wine runs on Linux only
        let kind = ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet);
        let kind = if cfg!(windows) { kind } else { kind.with_cmd(UpdateKind::OnlyIfNotSet) };
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        let mut live: std::collections::HashSet<(u32, u64)> = std::collections::HashSet::new();
        for (pid, pr) in sys.processes() {
            let key = (pid.as_u32(), pr.start_time());
            live.insert(key);
            let ids = match self.cache.get(&key) {
                Some(v) => v.clone(),
                None => {
                    let cmd = if pr.exe().map(is_wine).unwrap_or(false) { pr.cmd().iter().map(|a| a.to_string_lossy().to_string()).collect() } else { Vec::new() };
                    let p = Proc { pid: key.0, start: pr.start_time() as i64, exe: pr.exe().map(|e| e.to_path_buf()), cmd, line: None };
                    let v = belongs_to(&p, &self.wants);
                    // a program whose path could not be read yet is looked at again next time
                    if p.exe.is_some() { self.cache.insert(key, v.clone()); }
                    v
                }
            };
            for id in ids {
                let e = out.entry(id).or_insert(pr.start_time() as i64);
                let st = pr.start_time() as i64;
                if st > 0 && (*e == 0 || st < *e) { *e = st }
            }
        }
        self.cache.retain(|k, _| live.contains(k));
        out
    }
}

/// A path to compare: forward slashes, lowercase on Windows.
pub(crate) fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    if cfg!(windows) { s.to_lowercase() } else { s }
}

/// Whether a program lives in one of `wants` (folders as given by `norm`, ending in `/`). A short
/// 8.3 path (with `~`) is compared in its full form too, both ways round.
fn inside(exe: &Path, wants: &[String]) -> bool {
    let e = norm(exe);
    wants.iter().any(|w| e.starts_with(w)) || (e.contains('~') && { let f = norm(&full(exe)); wants.iter().any(|w| f.starts_with(w)) })
}

/// Whether two programs are the same file, short or full spelling.
fn same(a: &Path, b: &Path) -> bool {
    norm(a) == norm(b) || norm(&full(a)) == norm(&full(b))
}

/// The game's own folder when `args` hand a Windows program to a runner (umu-run, proton, wine). None for a
/// folder that holds more than one game: the home folder, one right in it (Downloads), a drive's top.
fn runner_folder(program: &Path, args: &[String], home: Option<&Path>) -> Option<PathBuf> {
    let mut runner = program.file_name()?.to_string_lossy().to_lowercase();
    // gamemoderun stands in front of umu-run
    if runner == "gamemoderun" { runner = Path::new(args.first()?).file_name()?.to_string_lossy().to_lowercase() }
    if runner != "umu-run" && runner != "proton" && !runner.starts_with("wine") { return None }
    let dir = args.iter().map(Path::new).find(|a| a.has_root() && a.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe")))?.parent()?;
    let depth = |p: &Path| p.components().filter(|c| matches!(c, std::path::Component::Normal(_))).count();
    let homes = home.map(|h| vec![h.to_path_buf(), full(h)]).unwrap_or_default();
    let own = match homes.iter().find_map(|h| dir.strip_prefix(h).ok()) { Some(rest) => depth(rest) >= 2, None => depth(dir) >= 4 };
    own.then(|| dir.to_path_buf())
}

pub fn start(spec: &LaunchSpec) -> Result<RunHandle> { handle(spec, true, None) }

/// Like `start`; what the program prints goes into `log` (a new file each time), so a failed start can be explained.
pub fn start_logged(spec: &LaunchSpec, log: &Path) -> Result<RunHandle> { handle(spec, true, Some(log)) }

/// Whether this start goes through umu-run, Proton or Wine.
pub fn through_runner(spec: &LaunchSpec) -> bool {
    let is = |p: &Path| p.file_name().is_some_and(|n| { let n = n.to_string_lossy().to_lowercase(); n == "umu-run" || n == "proton" || n.starts_with("wine") });
    is(&spec.program) || spec.args.first().is_some_and(|a| is(Path::new(a)))
}

/// A game that already runs without having been started here, by its folder (`spec.watch`); `ago`: seconds since it
/// began. None when none of its programs can be seen.
pub fn follow(spec: &LaunchSpec, ago: u64) -> Option<RunHandle> {
    spec.watch.as_ref().filter(|d| d.is_dir())?;
    let mut h = handle(&LaunchSpec { learn: false, ..spec.clone() }, false, None).ok()?;
    h.look(true);
    if h.pids.is_empty() { return None }
    h.seen = Some(Instant::now());
    h.started = Instant::now().checked_sub(Duration::from_secs(ago)).unwrap_or(h.started);
    Some(h)
}

fn handle(spec: &LaunchSpec, begin: bool, log: Option<&Path>) -> Result<RunHandle> {
    // outside a Flatpak nothing is added: the program inherits this one's screen
    let mut env = spec.env.clone();
    if begin { for (k, v) in crate::host::screen_env() { if !env.iter().any(|(e, _)| *e == k) { env.push((k, v)) } } }
    let mut cmd = crate::host::command_in(&spec.program, &spec.args, spec.cwd.as_deref(), &env);
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    if let Some(f) = log.filter(|_| begin).and_then(|l| std::fs::File::create(l).ok()) {
        if let Ok(two) = f.try_clone() { cmd.stdout(two).stderr(f); }
    }
    // learning follows the game's folder too, so a launcher handing over to the game keeps it running
    let watch = spec.watch.clone().or_else(|| spec.learn.then(|| spec.program.parent().map(|p| p.to_path_buf())).flatten()).filter(|d| d.is_dir());
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let folder = if watch.is_none() { runner_folder(&spec.program, &spec.args, home.as_deref()) } else { None };
    let followed = watch.as_ref().or(folder.as_ref());
    let target = followed.map(|d| Target::new(&spec.program, &spec.args, &spec.env, d));
    let sys = followed.filter(|_| !crate::host::in_flatpak()).and_then(|_| System::new().ok());
    let watched = watch.is_some();
    let learn = spec.learn.then(|| spec.program.clone());
    Ok(RunHandle { child: if begin { Some(cmd.spawn()?) } else { None }, started: Instant::now(), quit_asked: None, watch, folder, sys, seen: None, pids: Vec::new(), names: None, launcher_seen: spec.program.file_stem().map(|s| s.to_string_lossy().to_lowercase().contains("launcher")).unwrap_or(false), learn, others: Vec::new(), handed_over: false, target, watched, preparing: None, looked: None, forced: false, runner_failed: false, runner: through_runner(spec) })
}

impl RunHandle {
    pub fn id(&self) -> u32 {
        self.child.as_ref().map(|c| c.id()).or_else(|| self.pids.first().copied()).unwrap_or(0)
    }

    /// The game's own processes from its folder, as last seen (store-started games).
    pub fn game_pids(&self) -> &[u32] {
        &self.pids
    }

    pub fn elapsed(&self) -> Duration {
        self.started.elapsed()
    }

    /// Counts the play from now: for a game that showed up after its start had been given up on.
    pub fn restart_clock(&mut self) {
        self.started = Instant::now();
    }

    /// Looks for the game's processes. `fresh`: ask now, also where asking is costly.
    fn look(&mut self, fresh: bool) {
        let Some(dir) = self.watch.clone().or_else(|| self.folder.clone()) else { return };
        let Some(target) = self.target.as_ref() else { return };
        if target.steam.as_deref().is_some_and(|id| self.seen.is_none() && crate::follow::steam_downloading(&dir, id)) { self.preparing = Some(Instant::now()) }
        if cfg!(windows) {
            let Some(sys) = self.sys.as_mut() else { return };
            if self.names.is_none() { self.names = Some(programs_in(&dir)) }
            self.pids = pids_in_named(sys, &dir, self.names.as_deref().unwrap_or(&[]));
            self.pids.retain(|p| *p != std::process::id());
            return;
        }
        let mut found = Vec::new();
        let mut preparing = false;
        let mut sort = |p: &Proc, launcher: &mut bool| {
            if p.pid == std::process::id() { return }
            let environ = || std::fs::read(format!("/proc/{}/environ", p.pid)).ok().and_then(|b| crate::follow::env_app_id(&b));
            match target.role(p, environ) {
                Role::Game => found.push(p.pid),
                Role::Preparing => {
                    preparing = true;
                    if p.exe.as_deref().is_some_and(|e| e.to_string_lossy().to_lowercase().contains("launcher")) { *launcher = true }
                }
                Role::Other => {}
            }
        };
        if crate::host::in_flatpak() {
            // a game that was seen is asked about less often: its end is noticed within a few seconds
            let wait = Duration::from_millis(if self.seen.is_some() { 3500 } else { 2000 });
            if !fresh && self.looked.is_some_and(|t| t.elapsed() < wait) { return }
            self.looked = Some(Instant::now());
            // no list from the host: nothing is known, so nothing is signalled and nothing ends
            let Some(text) = host_ps(if fresh { Duration::ZERO } else { PS_AGE }) else { if fresh { self.pids.clear() } return };
            // the environment of a host program can't be read from here
            for p in parse_ps(&text, crate::store::unix_now()) { sort(&p, &mut self.launcher_seen) }
        } else {
            let Some(sys) = self.sys.as_mut() else { return };
            sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::Always).with_cmd(UpdateKind::Always));
            for (pid, pr) in sys.processes() {
                // Linux lists a program's threads too
                if pr.thread_kind().is_some() { continue }
                let p = Proc { pid: pid.as_u32(), start: pr.start_time() as i64, exe: pr.exe().map(|e| e.to_path_buf()), cmd: pr.cmd().iter().map(|a| a.to_string_lossy().into_owned()).collect(), line: None };
                sort(&p, &mut self.launcher_seen);
            }
        }
        self.pids = found;
        if preparing { self.preparing = Some(Instant::now()) }
    }

    /// Some once the game has ended. For a store-started game that is when its own process is gone
    /// (or never came within the grace time), not when the store's link helper exits.
    pub fn try_wait(&mut self) -> Option<ExitStatus> {
        let exited = match self.child.as_mut() { Some(c) => c.try_wait().ok().flatten(), None => Some(finished()) };
        if let Some(st) = exited.as_ref() {
            // umu, Proton or Wine ended with an error and the game was never there: it did not start
            // without a folder to look in (a game right in Downloads) only an end right away says so
            let took = self.started.elapsed();
            let failed = if st.success() { self.runner && self.folder.is_some() && took < NEVER_THERE } else { self.folder.is_some() || (self.runner && took < FAILED_AT_ONCE) };
            if failed && !self.handed_over && self.watch.is_none() && self.seen.is_none() && self.quit_asked.is_none() { self.runner_failed = true }
            self.handed_over = true;
        }
        if self.forced { return Some(exited.unwrap_or_else(finished)) }
        if self.watch.is_none() {
            // a game behind umu, Proton or Wine: looked for until it is seen once, so a long first download is told from a game
            if exited.is_none() && self.folder.is_some() && self.seen.is_none() {
                self.look(false);
                if !self.pids.is_empty() { self.seen = Some(Instant::now()) }
            }
            return exited;
        }
        self.look(false);
        // a link's opener can be the store's client itself, which stays: its end says nothing about the game
        let exited = exited.or_else(|| self.target.as_ref().is_some_and(|t| t.link).then(finished));
        if let Some(started) = self.learn.clone() {
            let mut now: Vec<(PathBuf, Vec<String>)> = Vec::new();
            for pid in &self.pids {
                let Some(p) = self.sys.as_ref().and_then(|s| s.process(Pid::from_u32(*pid))) else { continue };
                // Wine's own loader is not the game's program
                let Some(exe) = p.exe().filter(|e| !is_wine(e)) else { continue };
                if exe.file_stem().map(|s| s.to_string_lossy().to_lowercase().contains("launcher")).unwrap_or(false) { self.launcher_seen = true }
                if same(exe, &started) || helper(&exe.file_stem().unwrap_or_default().to_string_lossy()) { continue }
                let args: Vec<String> = p.cmd().iter().skip(1).map(|a| a.to_string_lossy().to_string()).collect();
                now.push((exe.to_path_buf(), args));
            }
            self.others.retain(|(e, _, _)| now.iter().any(|(n, _)| n == e));
            for (e, a) in now { if !self.others.iter().any(|(o, _, _)| o == &e) { self.others.push((e, a, Instant::now())) } }
        }
        if !self.pids.is_empty() {
            self.seen = Some(Instant::now());
            return None;
        }
        match (exited, self.seen) {
            (None, _) => None,
            (Some(st), Some(_)) => Some(st),
            (Some(st), None) => gave_up(self.started.elapsed(), self.preparing.map(|t| t.elapsed()), self.target.as_ref().is_some_and(|t| t.store), self.quit_asked.is_some()).then_some(st),
        }
    }

    /// What we started ended in a crash. A game that asks for Steam closes itself instead (Valve's own example
    /// with code 1), so only a crash can be told apart from that: a plain non-zero code says nothing.
    pub fn crashed(&mut self) -> bool {
        self.child.as_mut().and_then(|c| c.try_wait().ok().flatten()).is_some_and(is_crash)
    }

    /// The game program behind what was started, once it has run for 40 seconds: another program from
    /// the game's folder (not a launcher or helper), with its options unless they look like a sign-in.
    /// `need_launcher`: only when a launcher was seen (a Steam game: others keep starting through Steam).
    pub fn learned(&self, need_launcher: bool) -> Option<Learned> {
        if !self.handed_over || (need_launcher && !self.launcher_seen) { return None }
        let (p, a, _) = self.others.iter().filter(|(_, _, t)| t.elapsed() >= LEARN_AFTER).min_by_key(|(_, _, t)| *t)?;
        if a.iter().any(|x| secret(x)) { return Some(Learned { program: p.clone(), args: Vec::new() }) }
        Some(Learned { program: p.clone(), args: a.clone() })
    }

    /// True when what ended was a store-started game whose own program was never seen: it did not start.
    pub fn never_started(&self) -> bool {
        (self.watched && self.seen.is_none()) || self.runner_failed
    }

    /// Its store may still open it later (a start that was given up on). Not so for a program started directly.
    pub fn may_come_late(&self) -> bool { self.watch.is_some() }

    /// True while a store-started game hasn't shown its own process yet.
    pub fn starting(&self) -> bool {
        self.seen.is_none() && (self.watch.is_some() || (self.folder.is_some() && !self.handed_over && self.started.elapsed() < crate::follow::PREPARE_MAX))
    }

    /// What was started is ours to signal: not a store's link opener or client, and still running.
    fn own_child(&mut self) -> bool {
        !self.target.as_ref().is_some_and(|t| t.link) && self.child.as_mut().is_some_and(|c| matches!(c.try_wait(), Ok(None)))
    }

    /// What was started has ended and no program from the game's folder ever ran (a few seconds are
    /// given for one to appear). For a program started directly, that is the end of it.
    pub fn gone_early(&self) -> bool {
        self.handed_over && self.seen.is_none() && self.started.elapsed() >= GONE_AFTER
    }

    /// What was started has ended (the game itself may still run from its folder).
    pub fn handed_over(&self) -> bool {
        self.handed_over
    }

    pub fn quit_was_asked(&self) -> bool {
        self.quit_asked.is_some()
    }

    /// Asks the game to close so it can save. Does not kill anything. Only the game's processes, looked
    /// up again right now, are signalled; without any, only a program Obsydyn started itself.
    pub fn request_quit(&mut self) -> Result<()> {
        self.quit_asked.get_or_insert_with(Instant::now);
        self.look(true);
        if !self.pids.is_empty() {
            for pid in self.pids.clone() { signal(pid, false, false)? }
        } else if self.own_child() {
            // flatpak-spawn passes the request on to the host program
            signal(self.id(), false, true)?;
        }
        Ok(())
    }

    /// True once a quit was requested and the game still runs after FORCE_AFTER.
    pub fn force_offered(&self) -> bool {
        self.quit_asked.map(|t| t.elapsed() >= FORCE_AFTER).unwrap_or(false)
    }

    pub fn force_kill(&mut self) -> Result<()> {
        self.look(true);
        for pid in self.pids.clone() {
            if crate::host::in_flatpak() { signal(pid, true, false)? }
            else if let Some(p) = self.sys.as_ref().and_then(|s| s.process(Pid::from_u32(pid))) { p.kill(); }
        }
        if self.own_child() {
            // a kill is not passed on by flatpak-spawn: ask the host program to end first
            if crate::host::in_flatpak() { signal(self.id(), false, true)?; std::thread::sleep(Duration::from_millis(300)) }
            if let Some(c) = self.child.as_mut() { let _ = c.kill(); let _ = c.wait(); }
        }
        // the game's own processes are gone: don't wait for them again
        self.watch = None;
        self.forced = true;
        Ok(())
    }
}

/// Killed by a signal, or (Windows) ended with an unhandled exception's code, 0xC0000000 and up. A program's
/// own `return -1` (0xFFFFFFFF) is not one of them.
fn is_crash(st: ExitStatus) -> bool {
    #[cfg(windows)]
    return st.code().is_some_and(|c| (0xC000_0000..0xD000_0000).contains(&(c as u32)));
    #[cfg(not(windows))]
    {
        use std::os::unix::process::ExitStatusExt;
        st.signal().is_some()
    }
}

/// The status of a run that is over although no program of ours says so.
fn finished() -> ExitStatus {
    #[cfg(windows)]
    use std::os::windows::process::ExitStatusExt;
    #[cfg(not(windows))]
    use std::os::unix::process::ExitStatusExt;
    ExitStatus::from_raw(0)
}

/// Sends a polite or a forced end to one process. `local`: a process of our own side (in a Flatpak the
/// game's processes live on the host, the program we started in the sandbox).
fn signal(pid: u32, force: bool, local: bool) -> Result<()> {
    let pid = pid.to_string();
    #[cfg(windows)]
    let mut c = {
        let _ = local;
        let mut c = Command::new("taskkill");
        if force { c.arg("/F"); }
        c.args(["/PID", &pid]);
        c
    };
    #[cfg(not(windows))]
    let mut c = {
        let mut c = if local { std::process::Command::new("kill") } else { crate::host::command("kill") };
        c.args([if force { "-KILL" } else { "-TERM" }, &pid]);
        c
    };
    c.stdout(Stdio::null()).stderr(Stdio::null()).status()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn quitting_a_game_run_through_proton_looks_only_in_its_own_folder() {
        let home = Some(Path::new("/home/player"));
        let of = |runner: &str, exe: &str| runner_folder(Path::new(runner), &["waitforexitandrun".into(), exe.into()], home).map(|p| p.to_string_lossy().into_owned());
        assert_eq!(of("/usr/bin/umu-run", "/home/player/Games/Storm/storm.exe").as_deref(), Some("/home/player/Games/Storm"));
        assert_eq!(of("/x/proton", "/run/media/player/SD/Storm/Storm.EXE").as_deref(), Some("/run/media/player/SD/Storm"));
        assert_eq!(of("/usr/bin/umu-run", "/home/player/Downloads/storm.exe"), None);
        assert_eq!(of("/usr/bin/umu-run", "/home/player/storm.exe"), None);
        assert_eq!(of("/usr/bin/wine", "/run/media/player/storm.exe"), None);
        assert_eq!(of("/usr/bin/lutris", "/home/player/Games/Storm/storm.exe"), None, "not a runner");
        let gm = runner_folder(Path::new("/usr/bin/gamemoderun"), &["/usr/bin/umu-run".into(), "/home/player/Games/Storm/storm.exe".into()], home);
        assert_eq!(gm, Some(PathBuf::from("/home/player/Games/Storm")));
    }

    #[cfg(windows)]
    #[test]
    fn a_launcher_handing_over_teaches_the_real_start() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path();
        let sys32 = std::path::PathBuf::from(std::env::var("SystemRoot").unwrap()).join("System32");
        std::fs::copy(sys32.join("cmd.exe"), d.join("fake-launcher.exe")).unwrap();
        std::fs::copy(sys32.join("PING.EXE"), d.join("game.exe")).unwrap();
        let game = d.join("game.exe");
        let spec = LaunchSpec {
            program: d.join("fake-launcher.exe"),
            args: vec!["/c".into(), "start".into(), "/b".into(), game.to_string_lossy().to_string(), "-n".into(), "30".into(), "127.0.0.1".into()],
            cwd: Some(d.to_path_buf()),
            learn: true,
            ..Default::default()
        };
        let mut h = start(&spec).unwrap();
        let mut got = None;
        for _ in 0..40 {
            assert!(h.try_wait().is_none(), "the game still runs after the launcher left");
            if let Some(l) = h.learned(true) { got = Some(l); break }
            std::thread::sleep(Duration::from_millis(250));
        }
        let l = got.expect("learned the game");
        assert!(l.program.to_string_lossy().to_lowercase().ends_with("game.exe"));
        assert_eq!(l.args, vec!["-n", "30", "127.0.0.1"]);
        h.force_kill().unwrap();
    }

    fn proc(pid: u32, start: i64, exe: &str, cmd: &[&str]) -> Proc {
        Proc { pid, start, exe: Some(exe.into()), cmd: cmd.iter().map(|s| s.to_string()).collect(), line: None }
    }

    #[test]
    fn an_epic_game_is_found_by_its_program_and_not_by_the_launcher_or_other_programs() {
        let folders = vec![("epic:fort".to_string(), PathBuf::from("C:/Games/Epic/Fortnite")), ("epic:rl".to_string(), PathBuf::from("C:/Games/Epic/RocketLeague"))];
        let procs = vec![
            proc(1, 100, "C:/Windows/explorer.exe", &[]),
            proc(2, 200, "C:/Program Files/Epic Games/Launcher/Portal/Binaries/Win64/EpicGamesLauncher.exe", &[]),
            proc(3, 300, "C:/Games/Epic/Fortnite/FortniteGame/Binaries/Win64/FortniteClient-Win64-Shipping.exe", &[]),
            proc(4, 250, "C:/Games/Epic/Fortnite/Engine/Binaries/Win64/CrashReportClient.exe", &[]),
            proc(5, 320, "C:/Games/Epic/Fortnite/FortniteLauncher.exe", &[]),
            proc(6, 400, "C:/Games/Epic/RocketLeagueOld/RocketLeague.exe", &[]),
        ];
        let found = match_games(&procs, &folders);
        assert_eq!(found.len(), 1, "{found:?}");
        assert_eq!(found["epic:fort"], 300);
    }

    #[test]
    fn a_proton_game_is_found_by_the_windows_path_in_its_command_line() {
        let folders = vec![
            ("steam:1".to_string(), PathBuf::from("/home/me/.local/share/Steam/steamapps/common/Hollow Knight")),
            ("lutris:2".to_string(), PathBuf::from("/home/me/Games/x/pfx/drive_c/Program Files/Cool Game")),
        ];
        let procs = vec![
            proc(10, 500, "/home/me/.local/share/Steam/steamapps/common/Proton 9/files/bin/wine64-preloader", &["Z:\\home\\me\\.local\\share\\Steam\\steamapps\\common\\Hollow Knight\\hollow_knight.exe"]),
            proc(11, 510, "/home/me/.local/share/Steam/steamapps/common/Proton 9/files/bin/wine64-preloader", &["C:\\windows\\system32\\services.exe"]),
            proc(12, 520, "/usr/bin/wine64-preloader", &["C:\\Program Files\\Cool Game\\CoolGame.exe"]),
            proc(13, 530, "/usr/bin/wine64-preloader", &["C:\\Program Files\\Cool Game\\UnityCrashHandler64.exe"]),
        ];
        let found = match_games(&procs, &folders);
        assert_eq!(found.get("steam:1"), Some(&500), "{found:?}");
        assert_eq!(found.get("lutris:2"), Some(&520), "{found:?}");
        assert_eq!(found.len(), 2, "{found:?}");
    }

    #[test]
    fn an_xbox_game_and_the_oldest_program_of_a_game_give_the_start() {
        let folders = vec![("xbox:forza".to_string(), PathBuf::from("C:/XboxGames/Forza/Content"))];
        let procs = vec![
            proc(1, 900, "C:/XboxGames/Forza/Content/ForzaHorizon5.exe", &[]),
            proc(2, 880, "C:/XboxGames/Forza/Content/gamelaunchhelper.exe", &[]),
            proc(3, 950, "C:/XboxGames/Forza/Content/Worker.exe", &[]),
        ];
        let found = match_games(&procs, &folders);
        assert_eq!(found["xbox:forza"], 900);
    }

    /// A sample of what `ps -eo pid=,etimes=,args= -ww` prints on a Bazzite host while a Proton game, a Heroic (Wine)
    /// game and a native game run.
    const PS: &str = "    1     5000 /usr/lib/systemd/systemd --system
 2210     4000 /usr/bin/plasmashell
 3301      900 /home/me/.local/share/Steam/ubuntu12_32/reaper SteamLaunch AppId=367520 -- /home/me/.local/share/Steam/steamapps/common/SteamLinuxRuntime_sniper/_v2-entry-point --verb=waitforexitandrun -- /home/me/.local/share/Steam/compatibilitytools.d/GE-Proton9-20/proton waitforexitandrun /home/me/.local/share/Steam/steamapps/common/Hollow Knight/hollow_knight.exe
 3350      898 Z:\\home\\me\\.local\\share\\Steam\\steamapps\\common\\Hollow Knight\\hollow_knight.exe
 3351      898 C:\\windows\\system32\\services.exe
 3360      897 Z:\\home\\me\\.local\\share\\Steam\\steamapps\\common\\Hollow Knight\\UnityCrashHandler64.exe
 4100      300 Z:\\home\\me\\Games\\Heroic\\Fortnite\\FortniteGame\\Binaries\\Win64\\FortniteClient-Win64-Shipping.exe -epicapp=Fortnite
 5200       60 /home/me/Games/Celeste/Celeste.bin.x86_64 --windowed
 5300       10 /usr/bin/ps -eo pid=,etimes=,args= -ww
";

    #[test]
    fn the_hosts_program_list_finds_proton_heroic_and_native_games() {
        let folders = vec![
            ("steam:367520".to_string(), PathBuf::from("/home/me/.local/share/Steam/steamapps/common/Hollow Knight")),
            ("epic:fortnite".to_string(), PathBuf::from("/home/me/Games/Heroic/Fortnite")),
            ("native:celeste".to_string(), PathBuf::from("/home/me/Games/Celeste")),
            ("native:other".to_string(), PathBuf::from("/home/me/Games/Other")),
        ];
        let procs = parse_ps(PS, 100_000);
        assert_eq!(procs.len(), 9);
        let found = match_games(&procs, &folders);
        assert_eq!(found.len(), 3, "{found:?}");
        assert_eq!(found["steam:367520"], 100_000 - 898, "the game's program, not its launcher chain or the crash handler");
        assert_eq!(found["epic:fortnite"], 100_000 - 300);
        assert_eq!(found["native:celeste"], 100_000 - 60);
    }

    #[test]
    fn the_scanner_sees_a_real_program_in_a_folder() {
        let me = std::env::current_exe().unwrap();
        let dir = me.parent().unwrap().to_path_buf();
        let mut sc = Scanner::default();
        let f = vec![("test:self".to_string(), dir)];
        let a = sc.running_starts(&f);
        assert!(a.contains_key("test:self"), "{a:?}");
        // the second look is answered from what is known
        assert!(sc.running(&f).contains("test:self"));
    }

    #[test]
    fn helpers_and_secrets_are_told_apart() {
        for n in ["TmForeverLauncher", "UnityCrashHandler64", "DivineKnockoutEAC", "vc_redist.x64", "steamwebhelper", "kartrecomp-setup"] { assert!(super::helper(n), "{n}") }
        for n in ["gamelaunchhelper", "unins000", "EasyAntiCheat_EOS_Setup", "CrashReportClient", "steam", "TLauncher", "fortnitelauncher"] { assert!(super::helper(n), "{n}") }
        for n in ["TmForever", "Cities", "wonder", "KSP_x64", "SteamWorldDig", "SteamWorld Heist", "CrashBandicoot", "Crash Bandicoot 4", "Peacemaker", "BeachBuggy", "Builder", "hollow_knight"] { assert!(!super::helper(n), "{n}") }
        assert!(super::secret("-AUTH_PASSWORD=abc") && super::secret("--session=1"));
        assert!(!super::secret("--play") && !super::secret("-dx11"));
    }

    use super::*;

    #[test]
    fn programs_and_running_games_in_odd_folders() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("Überfahrt (v1) ゲーム");
        std::fs::create_dir_all(dir.join("bin/win_x64")).unwrap();
        std::fs::create_dir_all(dir.join("a/b/c/d/e/f")).unwrap();
        for f in ["bin/win_x64/Haulers2.exe", "Launcher.exe", "unins000.exe", "base.scs", "a/b/c/d/e/f/toodeep.exe", "empty.exe"] { std::fs::write(dir.join(f), b"").unwrap(); }
        let mut got = programs_in(&dir);
        got.sort();
        assert_eq!(got, vec!["empty.exe".to_string(), "haulers2.exe".to_string()]);
        assert!(programs_in(&dir.join("not there")).is_empty());
        let proc = |pid, exe: PathBuf| Proc { pid, start: 10, exe: Some(exe), ..Default::default() };
        let procs = [proc(1, dir.join("bin/win_x64/Haulers2.exe")), proc(2, t.path().join("Überfahrt (v1) ゲーム 2/other.exe"))];
        let found = match_games(&procs, &[("g".into(), dir.clone()), ("none".into(), t.path().join("Empty"))]);
        assert_eq!(found.into_keys().collect::<Vec<_>>(), vec!["g".to_string()]);
    }
    use std::thread::sleep;

    fn sleeper() -> LaunchSpec {
        #[cfg(windows)]
        let (p, a) = ("ping", vec!["-n", "30", "127.0.0.1"]);
        #[cfg(not(windows))]
        let (p, a) = ("sleep", vec!["30"]);
        LaunchSpec { program: p.into(), args: a.into_iter().map(String::from).collect(), ..Default::default() }
    }

    fn quick() -> LaunchSpec {
        #[cfg(windows)]
        let (p, a) = ("cmd", vec!["/C", "exit", "0"]);
        #[cfg(not(windows))]
        let (p, a) = ("sh", vec!["-c", "exit 0"]);
        LaunchSpec { program: p.into(), args: a.into_iter().map(String::from).collect(), ..Default::default() }
    }

    #[test]
    fn only_a_real_crash_counts_as_one() {
        #[cfg(windows)]
        let st = |code: u32| <ExitStatus as std::os::windows::process::ExitStatusExt>::from_raw(code);
        // a Unix status holds the signal in its low bits and the exit code above them
        #[cfg(not(windows))]
        let st = |raw: i32| <ExitStatus as std::os::unix::process::ExitStatusExt>::from_raw(raw);
        #[cfg(windows)]
        {
            for code in [0xC000_0005, 0xC000_0409, 0xC000_0135] { assert!(is_crash(st(code)), "{code:x}") }
            for code in [0, 1, 3, 0xFFFF_FFFF, 0xE06D_7363] { assert!(!is_crash(st(code)), "{code:x}") }
        }
        #[cfg(not(windows))]
        {
            assert!(is_crash(st(11)));
            assert!(!is_crash(st(0)) && !is_crash(st(1 << 8)));
        }
    }

    #[test]
    fn a_short_process_starts_and_exits() {
        let mut h = start(&quick()).unwrap();
        for _ in 0..100 {
            if h.try_wait().is_some() {
                return;
            }
            sleep(Duration::from_millis(50));
        }
        panic!("process did not exit");
    }

    #[test]
    fn force_kill_ends_a_sleeping_process() {
        let mut h = start(&sleeper()).unwrap();
        assert!(h.try_wait().is_none());
        h.force_kill().unwrap();
        assert!(h.try_wait().is_some());
    }

    #[test]
    fn elapsed_grows_and_force_is_not_offered_early() {
        let mut h = start(&sleeper()).unwrap();
        sleep(Duration::from_millis(120));
        assert!(h.elapsed() >= Duration::from_millis(100));
        assert!(!h.force_offered());
        h.request_quit().unwrap();
        assert!(!h.force_offered()); // asked just now, force comes after 10 seconds
        h.force_kill().unwrap();
    }

    #[test]
    fn a_store_started_game_runs_while_its_process_runs_not_its_helper() {
        // the "helper" exits at once; the "game" is a process running from the watched folder
        let t = tempfile::tempdir().unwrap();
        #[cfg(windows)]
        let (src, name) = (std::path::PathBuf::from(std::env::var("SystemRoot").unwrap()).join("System32/PING.EXE"), "game.exe");
        #[cfg(not(windows))]
        let (src, name) = (std::path::PathBuf::from("/bin/sleep"), "game");
        let exe = t.path().join(name);
        std::fs::copy(&src, &exe).unwrap();
        #[cfg(windows)]
        let args = vec!["-n".to_string(), "30".into(), "127.0.0.1".into()];
        #[cfg(not(windows))]
        let args = vec!["30".to_string()];
        // Linux calls a fresh copy "busy" while a test running alongside is just starting a process
        let spec = LaunchSpec { program: exe, args, ..Default::default() };
        let mut game = (0..40).find_map(|_| start(&spec).map_err(|_| sleep(Duration::from_millis(50))).ok()).expect("the copied program starts");
        let mut h = start(&LaunchSpec { watch: Some(t.path().into()), ..quick() }).unwrap();
        sleep(Duration::from_millis(800));
        assert!(h.try_wait().is_none(), "the helper exited but the game still runs");
        assert!(!h.starting());
        h.force_kill().unwrap();
        sleep(Duration::from_millis(300));
        assert!(game.try_wait().is_some(), "force close ends the game itself");
    }

    #[test]
    fn the_programs_of_a_game_folder_are_found_without_generic_helpers() {
        let t = tempfile::tempdir().unwrap();
        let w = t.path().join("Binaries").join("Win64");
        std::fs::create_dir_all(w.join("EasyAntiCheat")).unwrap();
        for f in ["RocketLeague.exe", "Launcher.exe", "EasyAntiCheat/EasyAntiCheat_EOS_Setup.exe"] { std::fs::write(w.join(f), "").unwrap() }
        std::fs::write(t.path().join("readme.txt"), "").unwrap();
        assert_eq!(programs_in(t.path()), vec!["rocketleague.exe".to_string()]);
    }

    #[test]
    fn a_store_game_counts_as_running_only_once_its_process_is_seen() {
        // the link helper exits at once and no program ever runs from the watched folder
        let t = tempfile::tempdir().unwrap();
        let mut h = start(&LaunchSpec { watch: Some(t.path().into()), ..quick() }).unwrap();
        sleep(Duration::from_millis(600));
        assert!(h.try_wait().is_none(), "still within the start grace: starting, not ended");
        assert!(h.starting(), "no game process seen yet: the screen must not say Playing");
        assert!(h.never_started());
        // asking to close while it never showed up ends it, as never started
        h.request_quit().unwrap();
        assert!(h.try_wait().is_some());
        assert!(h.never_started(), "ended without ever being seen: no play time");
    }

    #[test]
    fn a_missing_program_is_an_error_not_a_panic() {
        let spec = LaunchSpec { program: "definitely-not-a-real-program-xyz".into(), ..Default::default() };
        assert!(start(&spec).is_err());
    }
}

#[cfg(test)]
mod direct_start_tests {
    use super::*;

    /// A program started from its folder that is gone at once: ended after a moment, not after the
    /// long wait a store's link gets.
    /// Proton ends without an error when Windows refuses the program.
    #[cfg(unix)]
    #[test]
    fn a_runner_that_ends_quietly_without_the_game_did_not_start_it() {
        use std::os::unix::fs::PermissionsExt;
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("Games").join("Storm");
        std::fs::create_dir_all(&dir).unwrap();
        let runner = t.path().join("umu-run");
        std::fs::write(&runner, "#!/bin/sh\nexit 0\n").unwrap();
        std::fs::set_permissions(&runner, std::fs::Permissions::from_mode(0o755)).unwrap();
        let spec = LaunchSpec { program: runner, args: vec![dir.join("storm.exe").display().to_string()], ..Default::default() };
        let mut h = start(&spec).unwrap();
        let t0 = Instant::now();
        while h.try_wait().is_none() && t0.elapsed() < Duration::from_secs(15) { std::thread::sleep(Duration::from_millis(100)) }
        assert!(h.never_started());
    }

    #[test]
    fn a_direct_start_that_quits_at_once_is_over() {
        let t = tempfile::tempdir().unwrap();
        let (program, args) = if cfg!(windows) { ("cmd", vec!["/c", "exit", "0"]) } else { ("true", vec![]) };
        let spec = LaunchSpec { program: program.into(), args: args.into_iter().map(String::from).collect(), watch: Some(t.path().into()), ..Default::default() };
        let mut h = start(&spec).unwrap();
        // on a busy PC the program may take a while to be gone
        let t0 = Instant::now();
        while !(h.try_wait().is_none() && h.handed_over() && h.gone_early()) && t0.elapsed() < Duration::from_secs(20) {
            std::thread::sleep(Duration::from_millis(200));
        }
        assert!(h.try_wait().is_none(), "a store start would still be waiting");
        assert!(h.handed_over() && h.gone_early());
        assert!(!h.quit_was_asked());
    }
}
