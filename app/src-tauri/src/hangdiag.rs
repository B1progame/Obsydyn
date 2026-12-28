//! Finds out why the window stops answering. A watchdog posts a small job to the main thread every two
//! seconds; when the main thread does not answer for five seconds, `logs/hang.log` in Obsydyn's own data
//! folder gets one entry: the start phase, the lock the shared state is held by, and the commands that were
//! started last. The same job writes the heartbeat file the guard process (guard.rs) watches.
//! Nothing here holds a lock for long, and nothing about the person or the games is written.

use std::sync::atomic::{AtomicBool, AtomicI64, AtomicIsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::AppHandle;

/// The main thread did not answer for this long (milliseconds) before an entry is written.
pub const STALL_MS: i64 = 5000;
const LOG_MAX: u64 = 64 * 1024;
const RECENT: usize = 24;

static PHASE: Mutex<&'static str> = Mutex::new("not started");
static LOCK: Mutex<Option<(&'static str, Instant)>> = Mutex::new(None);
static RECENT_CMDS: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());
static LAST_PONG_MS: AtomicI64 = AtomicI64::new(0);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

/// What the start is doing now ("store open"): a stalled start names the step it stopped in.
pub fn phase(p: &'static str) { *lock(&PHASE) = p }

/// A command arrived from the interface.
pub fn note_command(name: &str) {
    let mut r = lock(&RECENT_CMDS);
    r.push((name.to_string(), Instant::now()));
    let extra = r.len().saturating_sub(RECENT);
    if extra > 0 { r.drain(..extra); }
}

/// The shared state of the app, locked with a name: a hang entry says who held it. Used like `Mutex::lock`.
pub(crate) struct Held<'a> { guard: std::sync::MutexGuard<'a, crate::App> }
impl<'a> std::ops::Deref for Held<'a> { type Target = crate::App; fn deref(&self) -> &crate::App { &self.guard } }
impl<'a> std::ops::DerefMut for Held<'a> { fn deref_mut(&mut self) -> &mut crate::App { &mut self.guard } }
impl Drop for Held<'_> { fn drop(&mut self) { *lock(&LOCK) = None } }

pub(crate) fn lock_app<'a>(m: &'a Mutex<crate::App>, label: &'static str) -> Result<Held<'a>, String> {
    let guard = m.lock().map_err(|e| e.to_string())?;
    *lock(&LOCK) = Some((label, Instant::now()));
    Ok(Held { guard })
}

fn now_ms() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

/// "2026-12-19 14:03:07" (UTC) from Unix seconds.
pub fn utc_text(secs: i64) -> String {
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + if m <= 2 { 1 } else { 0 };
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02}:{:02}", rem / 3600, rem % 3600 / 60, rem % 60)
}

/// One entry of hang.log. `lock`: the label of the holder and for how long; `cmds`: command and how long ago.
pub fn format_entry(at_secs: i64, version: &str, stalled_ms: i64, phase: &str, lock: Option<(&str, u64)>, cmds: &[(String, u64)]) -> String {
    let mut s = format!("[{} UTC] v{version}: the window did not answer for {:.1} s\n", utc_text(at_secs), stalled_ms as f64 / 1000.0);
    s += &format!("  phase: {phase}\n");
    match lock { Some((l, ms)) => s += &format!("  app lock: held by {l} for {:.1} s\n", ms as f64 / 1000.0), None => s += "  app lock: free\n" }
    if cmds.is_empty() { s += "  commands: none yet\n" } else {
        s += "  last commands (newest last):\n";
        for (c, ago) in cmds { s += &format!("    {c} ({:.1} s ago)\n", *ago as f64 / 1000.0) }
    }
    s
}

pub fn log_dir() -> Option<std::path::PathBuf> { Some(crate::recorder::data_dir()?.join("logs")) }

/// Appends to hang.log; a log over 64 KB becomes hang.old.log first.
pub fn append(dir: &std::path::Path, text: &str) {
    let _ = std::fs::create_dir_all(dir);
    let file = dir.join("hang.log");
    if std::fs::metadata(&file).map(|m| m.len() > LOG_MAX).unwrap_or(false) { let _ = std::fs::rename(&file, dir.join("hang.old.log")); }
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&file) { let _ = f.write_all(text.as_bytes()); }
}

/// The heartbeat file: Unix milliseconds of the last time the main thread answered.
pub fn heartbeat_path() -> Option<std::path::PathBuf> { Some(crate::guard::folder()?.join("heartbeat")) }

// ------------------------------------------------------------ the process always ends

/// After the window is gone the process has this long to end by itself.
pub const CLOSE_MS: i64 = 20_000;
static CLOSING_SINCE: AtomicI64 = AtomicI64::new(0);
static HEADLESS: AtomicBool = AtomicBool::new(false);
static MAIN_WINDOW: AtomicIsize = AtomicIsize::new(0);

/// The main window's handle: whether it still exists can be asked even while the event loop is stuck.
pub fn set_main_window(hwnd: isize) { MAIN_WINDOW.store(hwnd, Ordering::SeqCst) }
/// The main window is gone or the program is ending: the clock runs from the first such call.
pub fn closing() { let _ = CLOSING_SINCE.compare_exchange(0, now_ms(), Ordering::SeqCst, Ordering::SeqCst); }
/// Obsydyn stays without a window on purpose (a virtual controller of a running game): no limit while it does.
pub fn set_headless(on: bool) {
    HEADLESS.store(on, Ordering::SeqCst);
    if !on { CLOSING_SINCE.store(now_ms(), Ordering::SeqCst) }
}

fn window_gone() -> bool {
    #[cfg(windows)]
    {
        let w = MAIN_WINDOW.load(Ordering::SeqCst);
        w != 0 && unsafe { windows_sys::Win32::UI::WindowsAndMessaging::IsWindow(w as _) } == 0
    }
    #[cfg(not(windows))]
    false
}

/// Whether the time after closing has run out.
pub fn overdue(since: i64, now: i64, headless: bool) -> bool { !headless && since > 0 && now - since >= CLOSE_MS }

/// Ends the process when it outlived its window. Data is safe: the database commits every write by itself,
/// open play sessions are continued at the next start, and display and power settings are put back then.
fn end_if_overdue() {
    if window_gone() { closing() }
    if !overdue(CLOSING_SINCE.load(Ordering::SeqCst), now_ms(), HEADLESS.load(Ordering::SeqCst)) { return }
    if let Some(d) = log_dir() { append(&d, &format!("[{} UTC] the window was closed but the program did not end: ended now\n", utc_text(now_ms() / 1000))) }
    crate::guard::clean_exit();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || { crate::perf::at_exit(false, Vec::new(), Vec::new()); let _ = tx.send(()); });
    let _ = rx.recv_timeout(Duration::from_secs(5));
    std::process::exit(0);
}

pub fn start(app: AppHandle) {
    LAST_PONG_MS.store(now_ms(), Ordering::SeqCst);
    let beat = heartbeat_path();
    std::thread::Builder::new().name("hang-watch".into()).spawn(move || {
        let mut logged = false;
        loop {
            std::thread::sleep(Duration::from_secs(2));
            end_if_overdue();
            let beat = beat.clone();
            let _ = app.run_on_main_thread(move || {
                let t = now_ms();
                LAST_PONG_MS.store(t, Ordering::SeqCst);
                if let Some(p) = beat { let _ = std::fs::write(p, t.to_string()); }
            });
            std::thread::sleep(Duration::from_millis(500));
            let stalled = now_ms() - LAST_PONG_MS.load(Ordering::SeqCst);
            if stalled >= STALL_MS && !logged {
                logged = true;
                let phase = *lock(&PHASE);
                let held = lock(&LOCK).map(|(l, t)| (l, t.elapsed().as_millis() as u64));
                let cmds: Vec<(String, u64)> = lock(&RECENT_CMDS).iter().map(|(c, t)| (c.clone(), t.elapsed().as_millis() as u64)).collect();
                let text = format_entry(now_ms() / 1000, crate::update::VERSION, stalled, phase, held.as_ref().map(|(l, ms)| (*l, *ms)), &cmds);
                if let Some(d) = log_dir() { append(&d, &text) }
            } else if stalled < STALL_MS && logged {
                logged = false;
                if let Some(d) = log_dir() { append(&d, &format!("[{} UTC] the window answers again\n", utc_text(now_ms() / 1000))) }
            }
        }
    }).ok();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_closed_program_gets_a_limited_time() {
        assert!(!overdue(0, 1_000_000, false), "the window is there");
        assert!(!overdue(1000, 1000 + CLOSE_MS - 1, false));
        assert!(overdue(1000, 1000 + CLOSE_MS, false));
        assert!(!overdue(1000, 1000 + CLOSE_MS * 10, true), "a wanted stay without a window");
    }

    #[test]
    fn utc_text_is_right() {
        assert_eq!(utc_text(0), "1970-01-01 00:00:00");
        assert_eq!(utc_text(1_700_000_000), "2023-11-14 22:13:20");
    }

    #[test]
    fn an_entry_names_phase_lock_and_commands() {
        let e = format_entry(1_700_000_000, "0.2.0-beta.28", 6200, "setup: store open", Some(("kidtime tick", 5400)), &[("scan".into(), 7000), ("poll_runs".into(), 300)]);
        assert!(e.starts_with("[2023-11-14 22:13:20 UTC] v0.2.0-beta.28: the window did not answer for 6.2 s\n"));
        assert!(e.contains("phase: setup: store open"));
        assert!(e.contains("app lock: held by kidtime tick for 5.4 s"));
        assert!(e.contains("scan (7.0 s ago)"));
        assert!(e.find("scan").unwrap() < e.find("poll_runs").unwrap());
        let free = format_entry(0, "1", 5000, "running", None, &[]);
        assert!(free.contains("app lock: free") && free.contains("commands: none yet"));
    }

    #[test]
    fn the_log_rotates_when_it_grows_and_keeps_only_its_own_folder_names() {
        let dir = std::env::temp_dir().join(format!("obsydyn_hang_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        append(&dir, &"x".repeat(70 * 1024));
        append(&dir, "second\n");
        assert!(dir.join("hang.old.log").is_file());
        assert_eq!(std::fs::read_to_string(dir.join("hang.log")).unwrap(), "second\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn recent_commands_are_capped() {
        for i in 0..40 { note_command(&format!("c{i}")) }
        let r = lock(&RECENT_CMDS);
        assert!(r.len() <= RECENT);
        assert_eq!(r.last().unwrap().0, "c39");
    }
}
