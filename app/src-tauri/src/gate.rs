//! Who may draw on the screen. Obsydyn's windows over other programs (the button prompts, the numbers overlay, the
//! trophy pop-up) belong to a game that Obsydyn started and to nothing else, and only while Obsydyn's own window
//! exists. With the window closed only the background recorder (`--record`, recorder.rs) works, and it shows nothing.

use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};


/// Whether Obsydyn's window is there. Everything that draws over other programs asks first.
pub fn main_alive(app: &AppHandle) -> bool { app.get_webview_window("main").is_some() }

/// Lets the mouse through a window that lies over a game. Call it after `show()`: on Linux a window that was never
/// shown has no surface yet, and asking for this then ends the whole program (tao unwraps it).
pub fn click_through(w: &tauri::WebviewWindow) { let _ = w.set_ignore_cursor_events(true); }

/// Closes every other window (the main window went away): the overlays, the sign-in windows (Epic, GOG) and the
/// streaming and web windows with their pop-ups. Any of them left open would keep the program alive.
pub fn close_overlays(app: &AppHandle) {
    for (l, w) in app.webview_windows() {
        if l == "main" { continue }
        // the overlays are destroyed outright; a web page must not be able to refuse to close either
        let _ = w.destroy();
    }
}

/// The programs of the games Obsydyn started: their process ids and the folders their programs run from.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Scope { pub pids: Vec<u32>, pub dirs: Vec<PathBuf> }

impl Scope {
    pub fn is_empty(&self) -> bool { self.pids.is_empty() && self.dirs.is_empty() }
    /// Whether a process (its id and, when known, its program) is one of these games.
    pub fn owns(&self, pid: u32, exe: Option<&std::path::Path>) -> bool {
        self.pids.contains(&pid) || exe.is_some_and(|e| { let e = norm(e); self.dirs.iter().any(|d| e.starts_with(&format!("{}/", norm(d).trim_end_matches('/')))) })
    }
}

/// Lower case with forward slashes, so `C:\Games\X` and `c:/games/x` are the same place.
fn norm(p: &std::path::Path) -> String { p.to_string_lossy().replace('\\', "/").to_lowercase() }

static LAST: Mutex<Option<Scope>> = Mutex::new(None);

/// The games Obsydyn started that run now (not the programs of "All apps"). While the app is busy the last answer holds.
pub fn scope(app: &AppHandle) -> Scope {
    let st = app.state::<Mutex<crate::App>>();
    let now = match st.try_lock() {
        Ok(a) => {
            let mut s = Scope::default();
            for (id, r) in a.runs.iter() {
                if id.starts_with("app:") { continue }
                s.pids.push(r.handle.id());
                s.pids.extend_from_slice(r.handle.game_pids());
                if let Some(d) = &r.dir { if d.components().count() >= 3 { s.dirs.push(d.clone()) } }
            }
            s
        }
        Err(_) => return LAST.lock().ok().and_then(|l| l.clone()).unwrap_or_default(),
    };
    if let Ok(mut l) = LAST.lock() { *l = Some(now.clone()) }
    now
}

#[cfg(windows)]
pub fn exe_of(pid: u32) -> Option<PathBuf> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if p.is_null() { return None }
        let mut buf = [0u16; 1024];
        let mut n = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut n);
        CloseHandle(p);
        (ok != 0).then(|| PathBuf::from(String::from_utf16_lossy(&buf[..n as usize])))
    }
}

/// The window in front, when it belongs to a game of Obsydyn: (window, left, top, width, height). Never Explorer,
/// the desktop or another program.
#[cfg(windows)]
pub fn front_game_window(app: &AppHandle) -> Option<(isize, i32, i32, i32, i32)> {
    use windows_sys::Win32::Foundation::RECT;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindowVisible};
    if !main_alive(app) { return None }
    let sc = scope(app);
    if sc.is_empty() { return None }
    unsafe {
        let w = GetForegroundWindow();
        if w.is_null() || IsIconic(w) != 0 || IsWindowVisible(w) == 0 { return None }
        let mut pid = 0u32;
        GetWindowThreadProcessId(w, &mut pid);
        if pid == 0 || pid == std::process::id() { return None }
        let exe = exe_of(pid);
        if exe.as_ref().and_then(|e| e.file_name()).is_some_and(|n| n.to_string_lossy().eq_ignore_ascii_case("explorer.exe")) { return None }
        if !sc.owns(pid, exe.as_deref()) { return None }
        let mut r: RECT = std::mem::zeroed();
        if GetWindowRect(w, &mut r) == 0 { return None }
        Some((w as isize, r.left, r.top, r.right - r.left, r.bottom - r.top))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    #[test]
    fn a_program_belongs_to_a_game_by_id_or_by_folder_and_nothing_else() {
        let s = Scope { pids: vec![10, 11], dirs: vec![PathBuf::from("C:/Games/Epic/Fortnite")] };
        assert!(s.owns(10, None));
        assert!(s.owns(99, Some(Path::new("C:/Games/Epic/Fortnite/Bin/Client.exe"))));
        assert!(!s.owns(99, Some(Path::new("C:/Windows/explorer.exe"))));
        assert!(!s.owns(99, Some(Path::new("C:/Games/Epic/Other/x.exe"))));
        assert!(!s.owns(99, None));
        assert!(Scope::default().is_empty());
    }
}
