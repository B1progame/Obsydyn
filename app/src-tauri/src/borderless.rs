//! Borderless fullscreen for what Obsydyn starts. Two safe ways, nothing is injected into a game and
//! none of its memory is read:
//! 1. an engine's own documented options, where the engine is plainly recognised (see `launch_args`);
//! 2. the window from outside: title bar and frame go and it covers its screen. A window that is made
//!    again, or gets its frame back after a change of resolution, is done again a few times, never more.
//! A game in exclusive fullscreen cannot be changed from outside: it is left alone and the person is told.
//! Linux desktop mode: KWin or the X11 window manager is asked to make that one window fullscreen without a frame
//! (linuxdesk.rs); game mode (gamescope) does it by itself. Exclusive fullscreen does not exist there.
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// Options that say how a game opens: where one is given already, nothing is added.
const SCREEN_ARGS: [&str; 10] = ["-screen-fullscreen", "-popupwindow", "-windowed", "-window", "-fullscreen", "-window-mode", "-screen-width", "-screen-height", "-borderless", "-sw"];

/// The documented options of a recognised engine (Unity, Unreal), unless the game is already told how to open.
pub fn launch_args(engine: Option<&str>, given: &[String]) -> Vec<String> {
    if given.iter().flat_map(|a| a.split_whitespace()).any(|a| SCREEN_ARGS.iter().any(|s| a.split('=').next().unwrap_or(a).eq_ignore_ascii_case(s))) { return vec![] }
    match engine {
        Some("Unity") => ["-popupwindow", "-screen-fullscreen", "0"].iter().map(|s| s.to_string()).collect(),
        Some("Unreal Engine") => vec!["-windowed".into()],
        _ => vec![],
    }
}

/// How often one game's windows are changed at most: a game that insists on its own way wins.
const TRIES: u8 = 6;

#[derive(Clone, Copy, Debug, Default)]
pub struct Seen { pub caption: bool, pub tool: bool, pub dialog: bool, pub helper: bool, pub minimized: bool, pub w: i32, pub h: i32, pub covers: bool, pub done_before: bool }

/// Whether this window of the game's gets its frame taken off now. `titleless`: the game was asked to
/// open without a frame, so a large window that does not fill the screen is stretched too.
pub fn wants(s: Seen, titleless: bool, changes: u8) -> bool {
    if s.tool || s.dialog || s.helper || s.minimized || s.w < 400 || s.h < 300 || changes >= TRIES { return false }
    // without a title bar it is a splash screen, unless we did it before or asked the game for it
    s.caption || (!s.covers && (s.done_before || (titleless && s.w >= 640 && s.h >= 360)))
}

static WATCHING: Mutex<Vec<(String, Arc<AtomicBool>)>> = Mutex::new(Vec::new());

/// The game ended: its watcher stops.
pub fn stop(game: &str) {
    WATCHING.lock().unwrap_or_else(|e| e.into_inner()).retain(|(g, flag)| { if g == game { flag.store(true, Ordering::Relaxed) } g != game });
}

/// Watches the windows of the programs under `dir` until the game ends. `apps`: an app, whose launcher
/// window is itself what was started. `exclusive` is called at the end if the game ran in exclusive
/// fullscreen, which cannot be changed from outside.
pub fn watch(game: &str, dir: PathBuf, apps: bool, titleless: bool, exclusive: impl FnOnce() + Send + 'static) {
    // never a folder that holds other programs (a store link's explorer.exe, a drive)
    let windows = std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into());
    if dir.parent().is_none() || under(&dir, Path::new(&windows)) { return }
    stop(game);
    let ended = Arc::new(AtomicBool::new(false));
    WATCHING.lock().unwrap_or_else(|e| e.into_inner()).push((game.to_string(), ended.clone()));
    #[cfg(windows)]
    std::thread::spawn(move || {
        let start = std::time::Instant::now();
        let (mut done, mut changes, mut full) = (Vec::<isize>::new(), 0u8, false);
        while !ended.load(Ordering::Relaxed) && start.elapsed().as_secs() < 12 * 3600 {
            // close watch while the game starts, a slow look afterwards
            std::thread::sleep(std::time::Duration::from_millis(if start.elapsed().as_secs() < 150 { 700 } else { 3000 }));
            if imp::exclusive(&dir) { full = true; continue }
            for (h, mut seen) in imp::windows_from(&dir, apps) {
                seen.done_before = done.contains(&h);
                if !wants(seen, titleless, changes) { continue }
                changes += 1;
                imp::make_borderless(h, !seen.done_before);
                if !seen.done_before { done.push(h) }
            }
        }
        if full { exclusive() }
    });
    #[cfg(target_os = "linux")]
    {
        let _ = exclusive;
        if !crate::linuxdesk::can_borderless() { return }
        std::thread::spawn(move || {
            let start = std::time::Instant::now();
            let (mut done, mut changes) = (Vec::<String>::new(), 0u8);
            while !ended.load(Ordering::Relaxed) && start.elapsed().as_secs() < 12 * 3600 && changes < TRIES {
                std::thread::sleep(std::time::Duration::from_millis(if start.elapsed().as_secs() < 150 { 1500 } else { 5000 }));
                let pids: Vec<u32> = crate::linuxdesk::game_pids(&dir).into_iter().filter(|(_, n)| apps || !crate::upscale::scaling::helper_program(n)).map(|(p, _)| p).collect();
                let mut now = Vec::new();
                for w in crate::linuxdesk::windows_of(&pids) {
                    let seen = Seen { caption: w.frame, tool: false, dialog: w.dialog, helper: false, minimized: w.minimized, w: w.w, h: w.h, covers: w.full, done_before: done.contains(&w.id) };
                    // already fullscreen: nothing to ask for, also with a frame remembered underneath
                    if w.full || !wants(seen, titleless, changes) { continue }
                    changes += 1;
                    now.push((w.id.clone(), !seen.done_before));
                    if !seen.done_before { done.push(w.id) }
                }
                crate::linuxdesk::make_full(&now);
            }
        });
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    { let _ = (apps, titleless, exclusive, ended); }
}

/// Whether the game's own picture is the window in front.
pub fn front(dir: &Path) -> bool {
    #[cfg(windows)]
    { imp::front(dir) }
    #[cfg(not(windows))]
    { let _ = dir; false }
}

/// Windows paths differ in case: compare them without it.
fn under(path: &Path, dir: &Path) -> bool {
    let low = |p: &Path| PathBuf::from(p.to_string_lossy().replace('/', "\\").to_lowercase().replace('\\', "/"));
    low(path).starts_with(low(dir))
}

#[cfg(windows)]
mod imp {
    use super::{under, Seen};
    use std::path::{Path, PathBuf};
    use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_RUNNING_D3D_FULL_SCREEN};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    struct Ctx<'a> { dir: &'a Path, apps: bool, out: Vec<(isize, Seen)> }

    /// What a window of a program under `dir` looks like; None for every other window.
    unsafe fn look(h: HWND, dir: &Path, apps: bool) -> Option<Seen> {
        if IsWindowVisible(h) == 0 || !GetWindow(h, GW_OWNER).is_null() { return None }
        let mut r: RECT = std::mem::zeroed();
        GetWindowRect(h, &mut r);
        if r.right - r.left < 400 || r.bottom - r.top < 300 { return None }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        let exe = exe_of(pid)?;
        if !under(&exe, dir) { return None }
        let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
        let mut class = [0u16; 64];
        let n = GetClassNameW(h, class.as_mut_ptr(), class.len() as i32);
        let covers = monitor(h).is_some_and(|m| r.left <= m.left && r.top <= m.top && r.right >= m.right && r.bottom >= m.bottom);
        Some(Seen {
            caption: style & WS_CAPTION == WS_CAPTION,
            tool: ex & WS_EX_TOOLWINDOW != 0,
            dialog: String::from_utf16_lossy(&class[..n.max(0) as usize]) == "#32770",
            helper: !apps && crate::upscale::scaling::helper_program(&exe.file_name().unwrap_or_default().to_string_lossy()),
            minimized: IsIconic(h) != 0,
            w: r.right - r.left,
            h: r.bottom - r.top,
            covers,
            done_before: false,
        })
    }

    unsafe fn monitor(h: HWND) -> Option<RECT> {
        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        (GetMonitorInfoW(MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST), &mut mi) != 0).then_some(mi.rcMonitor)
    }

    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        let ctx = &mut *(l as *mut Ctx);
        if let Some(s) = look(h, ctx.dir, ctx.apps) { ctx.out.push((h as isize, s)) }
        1
    }

    fn exe_of(pid: u32) -> Option<PathBuf> {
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

    pub fn windows_from(dir: &Path, apps: bool) -> Vec<(isize, Seen)> {
        let mut ctx = Ctx { dir, apps, out: Vec::new() };
        unsafe { EnumWindows(Some(each), &mut ctx as *mut Ctx as LPARAM) };
        ctx.out
    }

    pub fn front(dir: &Path) -> bool {
        unsafe { look(GetForegroundWindow(), dir, false).is_some_and(|s| !s.tool && !s.dialog && !s.helper && !s.minimized && s.w >= 640 && s.h >= 360) }
    }

    /// Exclusive fullscreen, and it is this game that has it.
    pub fn exclusive(dir: &Path) -> bool {
        unsafe {
            let mut state = 0;
            if SHQueryUserNotificationState(&mut state) != 0 || state != QUNS_RUNNING_D3D_FULL_SCREEN { return false }
            let mut pid = 0u32;
            GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
            exe_of(pid).is_some_and(|e| under(&e, dir))
        }
    }

    /// `first`: also brought to the front; a redo never takes the focus.
    pub fn make_borderless(h: isize, first: bool) {
        unsafe {
            let h = h as HWND;
            let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
            let new = (style & !(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU)) | WS_POPUP;
            let new_ex = ex & !(WS_EX_DLGMODALFRAME | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE | WS_EX_WINDOWEDGE);
            if style & WS_MAXIMIZE != 0 { ShowWindow(h, SW_RESTORE); }
            let Some(m) = monitor(h) else { return };
            SetWindowLongPtrW(h, GWL_STYLE, new as isize);
            SetWindowLongPtrW(h, GWL_EXSTYLE, new_ex as isize);
            let quiet = if first { 0 } else { SWP_NOACTIVATE | SWP_NOZORDER };
            SetWindowPos(h, HWND_TOP, m.left, m.top, m.right - m.left, m.bottom - m.top, SWP_FRAMECHANGED | SWP_SHOWWINDOW | SWP_NOOWNERZORDER | quiet);
            if first { SetForegroundWindow(h); }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_an_engines_own_options_once() {
        assert_eq!(launch_args(Some("Unity"), &[]), ["-popupwindow", "-screen-fullscreen", "0"]);
        assert_eq!(launch_args(Some("Unreal Engine"), &["-dx11".into()]), ["-windowed"]);
        assert!(launch_args(Some("Unity"), &["-Screen-Fullscreen 1".into()]).is_empty());
        assert!(launch_args(Some("Unreal Engine"), &["-fullscreen".into()]).is_empty());
        assert!(launch_args(Some("Godot"), &[]).is_empty() && launch_args(None, &[]).is_empty());
    }

    #[test]
    fn leaves_splash_helper_and_dialog_windows_and_gives_up() {
        let game = Seen { caption: true, w: 1280, h: 720, ..Default::default() };
        assert!(wants(game, false, 0));
        for s in [Seen { helper: true, ..game }, Seen { dialog: true, ..game }, Seen { tool: true, ..game }, Seen { minimized: true, ..game }, Seen { w: 300, ..game }] { assert!(!wants(s, true, 0)) }
        assert!(!wants(game, false, TRIES));
        let bare = Seen { caption: false, ..game };
        assert!(!wants(bare, false, 0) && wants(bare, true, 0));
        assert!(wants(Seen { done_before: true, ..bare }, false, 1));
        assert!(!wants(Seen { covers: true, done_before: true, ..bare }, true, 1));
    }

    #[test]
    fn folders_match_without_case() {
        assert!(under(Path::new("C:\\Games\\X\\x.exe"), Path::new("c:/games/x")));
        assert!(!under(Path::new("C:\\Games\\XY\\x.exe"), Path::new("C:\\Games\\X")));
    }
}
