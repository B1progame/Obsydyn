//! Starting a game and watching it. Quit is polite first, force is separate.

use crate::Result;
use std::path::{Path, PathBuf};
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use std::process::{Child, Command, ExitStatus, Stdio};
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
}

/// Processes whose program lives in `dir` (case-insensitive on Windows).
fn pids_in(sys: &mut System, dir: &Path) -> Vec<u32> {
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet));
    let norm = |p: &Path| { let s = p.to_string_lossy().replace('\\', "/"); if cfg!(windows) { s.to_lowercase() } else { s } };
    let want = format!("{}/", norm(dir).trim_end_matches('/'));
    sys.processes().iter().filter(|(_, pr)| pr.exe().map(|e| norm(e).starts_with(&want)).unwrap_or(false)).map(|(pid, _)| pid.as_u32()).collect()
}

pub fn start(spec: &LaunchSpec) -> Result<RunHandle> {
    let mut cmd = crate::host::command_in(&spec.program, &spec.args, spec.cwd.as_deref(), &spec.env);
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let watch = spec.watch.clone().filter(|d| d.is_dir());
    let sys = watch.as_ref().and_then(|_| System::new().ok());
    Ok(RunHandle { child: cmd.spawn()?, started: Instant::now(), quit_asked: None, watch, sys, seen: None, pids: Vec::new() })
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
        let (Some(dir), Some(sys)) = (self.watch.clone(), self.sys.as_mut()) else { return exited };
        self.pids = pids_in(sys, &dir);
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
        let mut game = start(&LaunchSpec { program: exe, args, ..Default::default() }).unwrap();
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
