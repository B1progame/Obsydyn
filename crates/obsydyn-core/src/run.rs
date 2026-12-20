//! Starting a game and watching it. Quit is polite first, force is separate.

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
    let running = || {
        let Ok(mut s) = System::new() else { return true };
        s.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
        s.processes().values().any(|p| p.name().to_string_lossy().eq_ignore_ascii_case(if cfg!(windows) { "steam.exe" } else { "steam" }))
    };
    if running() { return }
    let exe = game_dir.ancestors().nth(3).map(|r| r.join(if cfg!(windows) { "steam.exe" } else { "steam.sh" }));
    let Some(exe) = exe.filter(|e| e.is_file()) else { return };
    if crate::host::command(&exe).arg("-silent").spawn().is_err() { return }
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(40) && !running() { std::thread::sleep(Duration::from_millis(700)) }
    // signed in and ready takes a little longer than the process appearing
    std::thread::sleep(Duration::from_secs(6));
}

/// How long the real game has to run before its start is learned.
const LEARN_AFTER: Duration = if cfg!(test) { Duration::from_secs(2) } else { Duration::from_secs(40) };

/// After this long without the game quitting, the UI offers Force close.
pub const FORCE_AFTER: Duration = Duration::from_secs(10);
/// A store started through its link may first update or sign in: this long, the game counts as starting.
/// When its own program has not been seen by then, the start failed (no "Playing", no play time).
pub const START_GRACE: Duration = Duration::from_secs(60);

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

/// Programs that run beside a game but are not the game.
fn helper(name: &str) -> bool {
    let n = name.to_lowercase();
    ["launcher", "crash", "report", "helper", "easyanticheat", "eac", "battleye", "anticheat", "setup", "redist", "prereq",
     "update", "unins", "install", "steam", "webhelper", "cefprocess", "dxsetup", "dowser", "protocolselector", "build"]
        .iter().any(|w| n.contains(w))
}

/// Options that look like a sign-in or session: never kept.
fn secret(arg: &str) -> bool {
    let a = arg.to_lowercase();
    ["auth", "token", "password", "passwd", "ticket", "session", "secret", "epicusername", "epicuserid"].iter().any(|w| a.contains(w))
}

pub struct RunHandle {
    child: Child,
    started: Instant,
    quit_asked: Option<Instant>,
    /// the game's folder, for games a store starts (see LaunchSpec::watch)
    watch: Option<PathBuf>,
    sys: Option<System>,
    /// when the game's own process was last seen
    seen: Option<Instant>,
    pids: Vec<u32>,
    /// the started program, when learning (see LaunchSpec::learn)
    learn: Option<PathBuf>,
    /// other programs from the folder: since when each runs, and its options
    others: Vec<(PathBuf, Vec<String>, Instant)>,
    /// a program named like a launcher ran from the game's folder
    launcher_seen: bool,
    /// what was started has ended (a launcher handing over does that)
    handed_over: bool,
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
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet).with_cmd(UpdateKind::OnlyIfNotSet));
    let wants: Vec<String> = [norm(dir), norm(&full(dir))].into_iter().map(|w| format!("{}/", w.trim_end_matches('/'))).collect();
    sys.processes().iter().filter(|(_, pr)| pr.exe().map(|e| inside(e, &wants)).unwrap_or(false)).map(|(pid, _)| pid.as_u32()).collect()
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
struct Want { id: String, native: Vec<String>, wine: Vec<String> }

fn wants_of(folders: &[(String, PathBuf)]) -> Vec<Want> {
    folders.iter().map(|(id, d)| {
        let native: Vec<String> = [norm(d), norm(&full(d))].into_iter().map(|w| format!("{}/", w.trim_end_matches('/'))).collect();
        // Wine shows a game as a Windows path: Z:\home\... for a Linux folder, C:\... for one inside the prefix
        let mut wine: Vec<String> = Vec::new();
        for n in &native {
            let l = n.to_lowercase();
            wine.push(l.clone());
            if let Some(i) = l.find("/drive_c/") { wine.push(format!("c:/{}", &l[i + 9..])) }
        }
        wine.sort(); wine.dedup();
        Want { id: id.clone(), native, wine }
    }).collect()
}

/// Whether a program is Wine's own (Proton runs the game's name as the command line of a wine preloader).
fn is_wine(exe: &Path) -> bool {
    let n = exe.file_name().unwrap_or_default().to_string_lossy().to_lowercase();
    n.contains("wine") || n.contains("proton") || n.contains("preloader")
}

/// A Windows path as Wine reports it, made comparable: `Z:\home\me\game.exe` becomes `/home/me/game.exe`,
/// `C:\Games\x.exe` becomes `c:/games/x.exe`. Anything else is not a Windows path.
fn wine_path(arg: &str) -> Option<String> {
    let b = arg.as_bytes();
    if b.len() < 4 || !b[0].is_ascii_alphabetic() || b[1] != b':' || (b[2] != b'\\' && b[2] != b'/') { return None }
    let rest = arg[2..].replace('\\', "/").to_lowercase();
    Some(if b[0].eq_ignore_ascii_case(&b'z') { rest } else { format!("{}:{}", (b[0] as char).to_ascii_lowercase(), rest) })
}

/// The games one program belongs to: it runs from a game's folder (not a launcher, helper or crash reporter),
/// or it is a Wine/Proton program whose Windows path lies in a game's folder.
fn belongs_to(p: &Proc, wants: &[Want]) -> Vec<String> {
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
    let line = line.trim();
    if let Some(w) = wine_path(line) {
        let end = w.find(".exe").map(|i| i + 4).unwrap_or(w.len());
        let stem = Path::new(&w[..end]).file_stem().unwrap_or_default().to_string_lossy().to_string();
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
fn host_ps() -> Option<String> {
    let out = crate::host::command_in("ps", ["-eo", "pid=,etimes=,args=", "-ww"], None, &[("LC_ALL".to_string(), "C".to_string())]).stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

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
            let procs = host_ps().map(|t| parse_ps(&t, now)).unwrap_or_default();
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
fn norm(p: &Path) -> String {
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

pub fn start(spec: &LaunchSpec) -> Result<RunHandle> {
    let mut cmd = crate::host::command_in(&spec.program, &spec.args, spec.cwd.as_deref(), &spec.env);
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    // learning follows the game's folder too, so a launcher handing over to the game keeps it running
    let watch = spec.watch.clone().or_else(|| spec.learn.then(|| spec.program.parent().map(|p| p.to_path_buf())).flatten()).filter(|d| d.is_dir());
    let sys = watch.as_ref().and_then(|_| System::new().ok());
    let learn = spec.learn.then(|| spec.program.clone());
    Ok(RunHandle { child: cmd.spawn()?, started: Instant::now(), quit_asked: None, watch, sys, seen: None, pids: Vec::new(), launcher_seen: spec.program.file_stem().map(|s| s.to_string_lossy().to_lowercase().contains("launcher")).unwrap_or(false), learn, others: Vec::new(), handed_over: false })
}

impl RunHandle {
    pub fn id(&self) -> u32 {
        self.child.id()
    }

    /// The game's own processes from its folder, as last seen (store-started games).
    pub fn game_pids(&self) -> &[u32] {
        &self.pids
    }

    pub fn elapsed(&self) -> Duration {
        self.started.elapsed()
    }

    /// Some once the game has ended. For a store-started game that is when its own process is gone
    /// (or never came within START_GRACE), not when the store's link helper exits.
    pub fn try_wait(&mut self) -> Option<ExitStatus> {
        let exited = self.child.try_wait().ok().flatten();
        if exited.is_some() { self.handed_over = true }
        let (Some(dir), Some(sys)) = (self.watch.clone(), self.sys.as_mut()) else { return exited };
        self.pids = pids_in(sys, &dir);
        if let Some(started) = self.learn.clone() {
            let mut now: Vec<(PathBuf, Vec<String>)> = Vec::new();
            for pid in &self.pids {
                let Some(p) = sys.process(Pid::from_u32(*pid)) else { continue };
                let Some(exe) = p.exe() else { continue };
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
            (Some(st), None) => (self.started.elapsed() >= START_GRACE || self.quit_asked.is_some()).then_some(st),
        }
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
        self.watch.is_some() && self.seen.is_none()
    }

    /// True while a store-started game hasn't shown its own process yet.
    pub fn starting(&self) -> bool {
        self.watch.is_some() && self.seen.is_none()
    }

    fn targets(&self) -> Vec<u32> {
        if self.pids.is_empty() { vec![self.child.id()] } else { self.pids.clone() }
    }

    /// Asks the game to close so it can save. Does not kill anything.
    pub fn request_quit(&mut self) -> Result<()> {
        self.quit_asked.get_or_insert_with(Instant::now);
        for pid in self.targets() {
            let pid = pid.to_string();
            #[cfg(windows)]
            let mut c = {
                let mut c = Command::new("taskkill");
                c.args(["/PID", &pid]);
                c
            };
            #[cfg(not(windows))]
            let mut c = {
                let mut c = crate::host::command("kill");
                c.args(["-TERM", &pid]);
                c
            };
            c.stdout(Stdio::null()).stderr(Stdio::null()).status()?;
        }
        Ok(())
    }

    /// True once a quit was requested and the game still runs after FORCE_AFTER.
    pub fn force_offered(&self) -> bool {
        self.quit_asked.map(|t| t.elapsed() >= FORCE_AFTER).unwrap_or(false)
    }

    pub fn force_kill(&mut self) -> Result<()> {
        if let Some(sys) = self.sys.as_ref() {
            for pid in &self.pids {
                if let Some(p) = sys.process(Pid::from_u32(*pid)) { p.kill(); }
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
        // the game's own processes are gone: don't wait for them again
        self.watch = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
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
        for n in ["TmForever", "Cities", "wonder", "KSP_x64"] { assert!(!super::helper(n), "{n}") }
        assert!(super::secret("-AUTH_PASSWORD=abc") && super::secret("--session=1"));
        assert!(!super::secret("--play") && !super::secret("-dx11"));
    }

    use super::*;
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
