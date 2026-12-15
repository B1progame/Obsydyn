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
pub const START_GRACE: Duration = Duration::from_secs(180);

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

/// Looks for games that run, started from Obsydyn or not: a program (not a launcher, helper or crash
/// reporter) that lives in a game's folder.
#[derive(Default)]
pub struct Scanner { sys: Option<System> }

impl Scanner {
    /// The ids of the games (id, folder) that have a program running right now.
    pub fn running(&mut self, folders: &[(String, PathBuf)]) -> std::collections::HashSet<String> {
        let mut out = std::collections::HashSet::new();
        if folders.is_empty() { return out }
        if self.sys.is_none() { self.sys = System::new().ok() }
        let Some(sys) = self.sys.as_mut() else { return out };
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet));
        let wants: Vec<(&String, Vec<String>)> = folders.iter().map(|(id, d)| (id, [norm(d), norm(&full(d))].into_iter().map(|w| format!("{}/", w.trim_end_matches('/'))).collect())).collect();
        for pr in sys.processes().values() {
            let Some(exe) = pr.exe() else { continue };
            if helper(&exe.file_stem().unwrap_or_default().to_string_lossy()) { continue }
            for (id, w) in &wants {
                if !out.contains(*id) && inside(exe, w) { out.insert((*id).clone()); }
            }
        }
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
    fn a_missing_program_is_an_error_not_a_panic() {
        let spec = LaunchSpec { program: "definitely-not-a-real-program-xyz".into(), ..Default::default() };
        assert!(start(&spec).is_err());
    }
}
