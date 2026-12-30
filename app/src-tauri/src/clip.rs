//! Records what just happened in the game.
//! Windows: Game Bar's "Record that" (Win+Alt+G), which saves the last moments when background
//! recording is on in Windows' settings; when the key press is refused, Game Bar is opened.
//! Linux: gpu-screen-recorder in replay mode keeps the last 30 seconds and writes them on SIGUSR1.
use serde::Serialize;
use std::path::PathBuf;

/// Where clips from the rolling recorder are saved.
pub fn folder() -> PathBuf {
    if let Some(d) = std::env::var_os("OBSYDYN_CLIPS") { return PathBuf::from(d) }
    std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")).map(PathBuf::from).unwrap_or_default().join("Videos").join("Obsydyn")
}

/// The command line of Obsydyn's own recorder, as a pattern for `pkill -f`: it writes into Obsydyn's clip
/// folder. Also inside the Flatpak of the recorder; the Flatpak wrapper itself does not match.
#[cfg_attr(windows, allow(dead_code))]
fn own_pattern(dir: &str) -> String {
    let dir: String = dir.chars().flat_map(|c| if "\\^$.|?*+()[]{}".contains(c) { vec!['\\', c] } else { vec![c] }).collect();
    format!("^(/[^ ]*/)?gpu-screen-recorder .*-r 30 -o {dir}( |$)")
}

#[derive(Serialize, Default)]
pub struct Status {
    /// "game-bar" or "gsr"
    pub kind: String,
    pub installed: bool,
    /// the replay buffer is running now
    pub running: bool,
    /// how to install the recorder when it is missing
    pub hint: String,
    pub page: String,
}

#[cfg(windows)]
pub fn record_that() -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LWIN, VK_MENU};
    let key = |vk: u16, up: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } };
    let g = b'G' as u16;
    let seq = [key(VK_LWIN, false), key(VK_MENU, false), key(g, false), key(g, true), key(VK_MENU, true), key(VK_LWIN, true)];
    let n = unsafe { SendInput(seq.len() as u32, seq.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
    if n as usize == seq.len() { return Ok(()) }
    std::process::Command::new("cmd").args(["/c", "start", "", "ms-gamebar:"]).spawn().map(|_| ()).map_err(|_| "Windows did not take the key press".to_string())
}
#[cfg(not(windows))]
pub fn record_that() -> Result<(), String> { save().map(|_| ()) }

#[cfg(windows)]
pub fn status() -> Status { Status { kind: "game-bar".into(), installed: true, ..Default::default() } }
#[cfg(windows)]
pub fn start() -> Result<(), String> { Ok(()) }
#[cfg(windows)]
pub fn stop() {}
/// Windows saves through Game Bar: see `record_that`.
#[cfg(windows)]
pub fn save() -> Result<String, String> { record_that().map(|_| String::new()) }

#[cfg(not(windows))]
mod linux {
    use super::*;
    use std::process::Child;
    use std::sync::Mutex;

    pub const FLATPAK: &str = "com.dec05eba.gpu_screen_recorder";
    static CHILD: Mutex<Option<Child>> = Mutex::new(None);

    fn flatpak_has() -> bool {
        obsydyn_core::host::command("flatpak").args(["info", FLATPAK]).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
    }
    /// How to start it: the program on the PATH, else the Flatpak.
    fn launcher() -> Option<(String, Vec<String>)> {
        // proton's on_path asks the PC inside a Flatpak, where this program's own PATH says nothing
        if let Some(p) = crate::proton::on_path("gpu-screen-recorder") { Some((p.to_string_lossy().into(), vec![])) }
        else if flatpak_has() { Some(("flatpak".into(), vec!["run".into(), FLATPAK.into()])) }
        else { None }
    }
    fn running() -> bool {
        CHILD.lock().ok().map_or(false, |mut c| c.as_mut().map_or(false, |ch| ch.try_wait().ok().flatten().is_none()))
    }

    pub fn status() -> Status {
        Status {
            kind: "gsr".into(), installed: launcher().is_some(), running: running(),
            hint: format!("flatpak install flathub {FLATPAK}"),
            page: format!("https://flathub.org/apps/{FLATPAK}"),
        }
    }

    pub fn start() -> Result<(), String> {
        if running() { return Ok(()) }
        let (prog, mut args) = launcher().ok_or("gpu-screen-recorder is not installed")?;
        let dir = folder();
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        // on Wayland the screen comes through the portal (asked once, then remembered); X11 grabs the screen directly
        let wayland = std::env::var("XDG_SESSION_TYPE").map(|s| s == "wayland").unwrap_or(false);
        let target = if wayland { "portal" } else { "screen" };
        let rest = ["-w", target, "-f", "60", "-a", "default_output", "-c", "mp4", "-r", "30", "-o"];
        args.extend(rest.iter().map(|s| s.to_string()));
        args.push(dir.to_string_lossy().into());
        if wayland { args.extend(["-restore-portal-session".into(), "yes".into()]) }
        // in the Flatpak the recorder runs on the host: --watch-bus ends it there when Obsydyn is gone
        let mut c = if obsydyn_core::host::in_flatpak() {
            let mut c = std::process::Command::new("flatpak-spawn");
            c.args(["--host", "--watch-bus"]);
            for (k, v) in obsydyn_core::host::screen_env() { c.arg(format!("--env={k}={v}")); }
            c.arg(&prog);
            c
        } else { obsydyn_core::host::command(&prog) };
        let mut child = c.args(&args).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).spawn().map_err(|e| e.to_string())?;
        // a recorder that cannot capture ends at once: then nothing may say it is recording
        for _ in 0..15 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if child.try_wait().ok().flatten().is_some() { return Err("The recorder stopped right away. It could not capture this screen.".into()) }
        }
        *CHILD.lock().map_err(|e| e.to_string())? = Some(child);
        Ok(())
    }

    fn signal(sig: &str) -> bool {
        obsydyn_core::host::command("pkill").args([sig, "-f", "--", &own_pattern(&folder().to_string_lossy())]).status().map(|s| s.success()).unwrap_or(false)
    }

    /// Ends Obsydyn's recorder gently, so a file being written is complete; killed only if it stays.
    pub fn stop() {
        let Some(mut ch) = CHILD.lock().ok().and_then(|mut c| c.take()) else { return };
        signal("-INT");
        for _ in 0..30 {
            if ch.try_wait().ok().flatten().is_some() { return }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        let _ = ch.kill();
        let _ = ch.wait();
    }

    fn newest_since(dir: &std::path::Path, t: std::time::SystemTime) -> Option<PathBuf> {
        std::fs::read_dir(dir).ok()?.flatten().filter_map(|e| { let m = e.metadata().ok()?; let at = m.modified().ok()?; (m.is_file() && at >= t && e.path().extension().map_or(false, |x| x == "mp4")).then(|| (at, e.path())) }).max_by_key(|x| x.0).map(|x| x.1)
    }

    /// Asks the running recorder to write the last 30 seconds; returns the file once it appears.
    pub fn save() -> Result<String, String> {
        if !running() { start()?; return Err("The recorder just started. Play for a bit, then save again: it keeps the last 30 seconds from now on.".into()) }
        let t = std::time::SystemTime::now() - std::time::Duration::from_secs(2);
        if !signal("-USR1") { return Err("Could not signal the recorder".into()) }
        for _ in 0..20 {
            std::thread::sleep(std::time::Duration::from_millis(500));
            if let Some(p) = newest_since(&folder(), t) { return Ok(p.to_string_lossy().into()) }
        }
        Err("The recorder did not write a clip".into())
    }
}
#[cfg(not(windows))]
pub use linux::{save, start, status, stop};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_recorder_of_the_clip_folder_is_signalled() {
        assert_eq!(own_pattern("/home/a.b/Videos/Obsydyn"), r"^(/[^ ]*/)?gpu-screen-recorder .*-r 30 -o /home/a\.b/Videos/Obsydyn( |$)");
        assert!(own_pattern("/x (1)").contains(r"/x \(1\)"));
    }
}
