//! Starting a game and watching it. Quit is polite first, force is separate.

use crate::Result;
use std::path::PathBuf;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::time::{Duration, Instant};

/// After this long without the game quitting, the UI offers Force close.
pub const FORCE_AFTER: Duration = Duration::from_secs(10);

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct LaunchSpec {
    pub program: PathBuf,
    pub args: Vec<String>,
    pub cwd: Option<PathBuf>,
    pub env: Vec<(String, String)>,
}

pub struct RunHandle {
    child: Child,
    started: Instant,
    quit_asked: Option<Instant>,
}

pub fn start(spec: &LaunchSpec) -> Result<RunHandle> {
    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    if let Some(cwd) = &spec.cwd {
        cmd.current_dir(cwd);
    }
    for (k, v) in &spec.env {
        cmd.env(k, v);
    }
    Ok(RunHandle { child: cmd.spawn()?, started: Instant::now(), quit_asked: None })
}

impl RunHandle {
    pub fn id(&self) -> u32 {
        self.child.id()
    }

    pub fn elapsed(&self) -> Duration {
        self.started.elapsed()
    }

    pub fn try_wait(&mut self) -> Option<ExitStatus> {
        self.child.try_wait().ok().flatten()
    }

    /// Asks the game to close so it can save. Does not kill anything.
    pub fn request_quit(&mut self) -> Result<()> {
        self.quit_asked.get_or_insert_with(Instant::now);
        let pid = self.child.id().to_string();
        #[cfg(windows)]
        let mut c = {
            let mut c = Command::new("taskkill");
            c.args(["/PID", &pid]);
            c
        };
        #[cfg(not(windows))]
        let mut c = {
            let mut c = Command::new("kill");
            c.args(["-TERM", &pid]);
            c
        };
        c.stdout(Stdio::null()).stderr(Stdio::null()).status()?;
        Ok(())
    }

    /// True once a quit was requested and the game still runs after FORCE_AFTER.
    pub fn force_offered(&self) -> bool {
        self.quit_asked.map(|t| t.elapsed() >= FORCE_AFTER).unwrap_or(false)
    }

    pub fn force_kill(&mut self) -> Result<()> {
        self.child.kill()?;
        let _ = self.child.wait();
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
    fn a_missing_program_is_an_error_not_a_panic() {
        let spec = LaunchSpec { program: "definitely-not-a-real-program-xyz".into(), ..Default::default() };
        assert!(start(&spec).is_err());
    }
}
