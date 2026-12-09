//! Home key takeover. On Windows a low-level keyboard hook turns the Windows key into
//! "open Obsydyn". On Linux the compositor owns that key, so the controller Guide button
//! (handled in the interface) is the Home button there.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};

static ENABLED: AtomicBool = AtomicBool::new(false);
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::SeqCst);
}

pub fn install(app: AppHandle) {
    let _ = APP.set(app);
    #[cfg(windows)]
    std::thread::spawn(win::run_hook);
}

fn fire() {
    if let Some(app) = APP.get() {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
        let _ = app.emit("obs-home", ());
    }
}

#[cfg(windows)]
mod win {
    use super::*;
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    unsafe extern "system" fn proc(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        if code >= 0 && ENABLED.load(Ordering::SeqCst) {
            let k = &*(lp as *const KBDLLHOOKSTRUCT);
            let win = k.vkCode == 0x5B || k.vkCode == 0x5C;
            // Injected events are ours or another tool's: leave them alone.
            if win && k.flags & 0x10 == 0 {
                if wp as u32 == WM_KEYUP || wp as u32 == WM_SYSKEYUP {
                    fire();
                }
                return 1; // swallow, so the Start menu does not open
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, wp, lp)
    }

    pub fn run_hook() {
        unsafe {
            let h = SetWindowsHookExW(WH_KEYBOARD_LL, Some(proc), std::ptr::null_mut(), 0);
            if h.is_null() {
                return;
            }
            let mut msg: MSG = std::mem::zeroed();
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
            UnhookWindowsHookEx(h);
        }
    }
}
