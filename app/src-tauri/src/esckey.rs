//! Hold Esc for 3 seconds to open the control center over a running game, like the Guide button.
//! Windows only: Obsydyn is not in front during a game, so a background thread asks Windows
//! whether Esc is down (GetAsyncKeyState, every 50 ms) while a game runs. Nothing is hooked or
//! injected, and Esc is never swallowed, so a short press still reaches the game.
//! On Linux a desktop app cannot read the keyboard while another window has focus without extra
//! permissions (the input group), so Bazzite uses the controller Guide button only.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// How long Esc must stay down.
pub const HOLD: Duration = Duration::from_secs(3);

static ENABLED: AtomicBool = AtomicBool::new(true);
static GAME_RUNNING: AtomicBool = AtomicBool::new(false);

pub fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::SeqCst);
}

/// Told by the run list (about once a second): is a game started by Obsydyn running?
pub fn set_game_running(on: bool) {
    GAME_RUNNING.store(on, Ordering::SeqCst);
}

/// The hold timing, apart from the operating system: feed it the key state and the time.
#[derive(Default)]
pub struct Hold {
    since: Option<Duration>,
    fired: bool,
}

impl Hold {
    /// True once, when the key has been down without a break for HOLD. It re-arms after a release.
    pub fn step(&mut self, down: bool, now: Duration) -> bool {
        if !down {
            self.since = None;
            self.fired = false;
            return false;
        }
        let since = *self.since.get_or_insert(now);
        if !self.fired && now.saturating_sub(since) >= HOLD {
            self.fired = true;
            return true;
        }
        false
    }
}

pub fn install() {
    #[cfg(windows)]
    std::thread::spawn(win::run);
}

#[cfg(windows)]
mod win {
    use super::*;
    use std::time::Instant;
    use windows_sys::Win32::System::Threading::GetCurrentProcessId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_ESCAPE};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

    /// Obsydyn's own window is in front: its interface handles Esc itself.
    fn ours_in_front() -> bool {
        unsafe {
            let w = GetForegroundWindow();
            if w.is_null() { return false }
            let mut pid = 0u32;
            GetWindowThreadProcessId(w, &mut pid);
            pid == GetCurrentProcessId()
        }
    }

    pub fn run() {
        let t0 = Instant::now();
        let mut hold = Hold::default();
        loop {
            if !(ENABLED.load(Ordering::SeqCst) && GAME_RUNNING.load(Ordering::SeqCst)) {
                hold.step(false, t0.elapsed());
                std::thread::sleep(Duration::from_millis(300));
                continue;
            }
            std::thread::sleep(Duration::from_millis(50));
            let down = unsafe { GetAsyncKeyState(VK_ESCAPE as i32) } < 0 && !ours_in_front();
            if hold.step(down, t0.elapsed()) {
                crate::homekey::fire();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const fn ms(n: u64) -> Duration { Duration::from_millis(n) }

    #[test]
    fn short_press_does_nothing() {
        let mut h = Hold::default();
        assert!(!h.step(true, ms(0)));
        assert!(!h.step(true, ms(2900)));
        assert!(!h.step(false, ms(2950)));
    }

    #[test]
    fn fires_once_at_three_seconds() {
        let mut h = Hold::default();
        assert!(!h.step(true, ms(1000)));
        assert!(!h.step(true, ms(3999)));
        assert!(h.step(true, ms(4000)));
        assert!(!h.step(true, ms(4050)));
        assert!(!h.step(true, ms(9000)));
    }

    #[test]
    fn a_break_restarts_the_count() {
        let mut h = Hold::default();
        h.step(true, ms(0));
        h.step(true, ms(2500));
        assert!(!h.step(false, ms(2550)));
        assert!(!h.step(true, ms(2600)));
        assert!(!h.step(true, ms(5500)));
        assert!(h.step(true, ms(5600)));
    }

    #[test]
    fn rearms_after_release() {
        let mut h = Hold::default();
        h.step(true, ms(0));
        assert!(h.step(true, ms(3000)));
        h.step(false, ms(3100));
        h.step(true, ms(3200));
        assert!(h.step(true, ms(6200)));
    }
}
