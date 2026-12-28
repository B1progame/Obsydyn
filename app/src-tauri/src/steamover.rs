//! The PS button belongs to the bar while a game runs, but Steam reads the controller too and opens its own
//! overlay in a Steam game, mostly right after the bar went away and the game is in front again. Steam writes
//! "Showing overlay" and "Hiding overlay" into `logs/gameoverlay_renderer.txt` at that moment: the file is only
//! read, and an overlay that came up with this press gets its own key (Esc), which it keeps from the game. An
//! overlay the person opened before stays, and without a new line nothing is ever sent. Windows only: on Linux
//! the bar lies over a game in gamescope alone, where Steam's interface is not there (gamebar_linux.rs).

/// What the log says last in this text about the overlay: open, shut or nothing.
pub fn state(text: &str) -> Option<bool> {
    text.lines().rev().find_map(|l| if l.contains(" - Showing overlay") { Some(true) } else if l.contains(" - Hiding overlay") { Some(false) } else { None })
}

/// What was written after `from`. A new game starts the file again: then all of it is new.
pub fn since(all: &[u8], from: u64) -> String {
    let from = if from as usize > all.len() { 0 } else { from as usize };
    String::from_utf8_lossy(&all[from..]).into_owned()
}

#[cfg(windows)]
pub fn shut(game: isize) {
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::time::{Duration, Instant};
    use windows_sys::Win32::UI::WindowsAndMessaging::{IsWindow, PostMessageW, WM_KEYDOWN, WM_KEYUP};
    static RUN: AtomicU32 = AtomicU32::new(0);
    if game == 0 { return }
    let Some(file) = crate::sources::steam_roots().into_iter().map(|r| r.join("logs/gameoverlay_renderer.txt")).find(|p| p.is_file()) else { return };
    let from = std::fs::metadata(&file).map(|m| m.len()).unwrap_or(0);
    let me = RUN.fetch_add(1, Ordering::Relaxed) + 1;
    std::thread::spawn(move || {
        let (t, mut sent) = (Instant::now(), 0);
        let mut wait = Instant::now();
        while t.elapsed() < Duration::from_millis(1800) && RUN.load(Ordering::Relaxed) == me {
            std::thread::sleep(Duration::from_millis(20));
            if std::fs::metadata(&file).is_ok_and(|m| m.len() == from) || Instant::now() < wait { continue }
            let Ok(all) = std::fs::read(&file) else { continue };
            match state(&since(&all, from)) {
                Some(true) if sent < 2 => {
                    let h = game as windows_sys::Win32::Foundation::HWND;
                    unsafe {
                        if IsWindow(h) == 0 { return }
                        PostMessageW(h, WM_KEYDOWN, 0x1B, 0x0001_0001);
                        std::thread::sleep(Duration::from_millis(40));
                        PostMessageW(h, WM_KEYUP, 0x1B, 0xC001_0001u32 as i32 as isize);
                    }
                    sent += 1;
                    // time to write that it went, so a second Esc never reaches the game
                    wait = Instant::now() + Duration::from_millis(500);
                }
                Some(true) => return,
                Some(false) if sent > 0 => return,
                _ => {}
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOG: &str = "Sun Dec 27 19:36:28 2026 UTC - Asking Steam to start the overlay ui, renderer type 8\nSun Dec 27 19:37:18 2026 UTC - Showing overlay and saving cursor show count: 0\nSun Dec 27 19:38:11 2026 UTC - Hiding overlay and restoring cursor show count: 0\n";

    #[test]
    fn the_last_line_about_the_overlay_counts() {
        assert_eq!(state(LOG), Some(false));
        assert_eq!(state(&format!("{LOG}x - Showing overlay and saving\nx - ESC press detected, requesting overlay disable\n")), Some(true));
        assert_eq!(state("Sun - Asking Steam to start the overlay ui"), None);
    }

    #[test]
    fn only_what_is_new_counts_and_a_new_file_is_all_new() {
        assert_eq!(since(LOG.as_bytes(), LOG.len() as u64), "");
        assert_eq!(state(&since(format!("{LOG}x - Showing overlay\n").as_bytes(), LOG.len() as u64)), Some(true));
        assert_eq!(since(b"new", 5000), "new");
    }
}
