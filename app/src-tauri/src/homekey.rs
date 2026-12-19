//! Home key takeover. On Windows a low-level keyboard hook turns the Windows key into
//! "open Obsydyn". On Linux the compositor owns that key, so the controller Guide button
//! (handled in the interface) is the Home button there.
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use tauri::{AppHandle, Emitter, Manager};

static ENABLED: AtomicBool = AtomicBool::new(false);
/// Obsydyn is minimized so the desktop can be used; the Guide button brings it back.
static DESKTOP: AtomicBool = AtomicBool::new(false);
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::SeqCst);
}

pub fn install(app: AppHandle) {
    let _ = APP.set(app);
    #[cfg(windows)]
    std::thread::spawn(win::run_hook);
    #[cfg(windows)]
    std::thread::spawn(pad::watch_guide);
}

/// Desktop mode: Obsydyn steps aside (minimized). It comes back with the controller's Guide
/// button, the Windows key (when Home key takeover is on), or its taskbar icon.
pub fn to_desktop(w: &tauri::WebviewWindow) -> tauri::Result<()> {
    DESKTOP.store(true, Ordering::SeqCst);
    w.minimize()
}

/// Obsydyn is minimized so the desktop can be used.
pub(crate) fn on_desktop() -> bool { DESKTOP.load(Ordering::SeqCst) }

pub(crate) fn fire() {
    DESKTOP.store(false, Ordering::SeqCst);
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

/// The Guide button, read from XInput directly: a minimized window gets no controller input.
/// XInputGetStateEx (ordinal 100 of xinput1_4.dll) is the only XInput call that reports Guide.
#[cfg(windows)]
mod pad {
    use super::*;
    use windows_sys::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};

    #[repr(C)]
    #[derive(Default)]
    struct State { packet: u32, buttons: u16, lt: u8, rt: u8, lx: i16, ly: i16, rx: i16, ry: i16 }
    type GetStateEx = unsafe extern "system" fn(u32, *mut State) -> u32;
    const GUIDE: u16 = 0x0400;

    pub fn watch_guide() {
        let name: Vec<u16> = "xinput1_4.dll".encode_utf16().chain([0]).collect();
        let f: GetStateEx = unsafe {
            let lib = LoadLibraryW(name.as_ptr());
            if lib.is_null() { return }
            match GetProcAddress(lib, 100usize as *const u8) { Some(f) => std::mem::transmute(f), None => return }
        };
        let mut was = [false; 4];
        loop {
            let watching = DESKTOP.load(Ordering::SeqCst);
            std::thread::sleep(std::time::Duration::from_millis(if watching { 50 } else { 400 }));
            for i in 0..4u32 {
                let mut st = State::default();
                let down = unsafe { f(i, &mut st) } == 0 && st.buttons & GUIDE != 0;
                if down && !was[i as usize] && DESKTOP.load(Ordering::SeqCst) && !crate::pad::kbm_active() { fire() }
                was[i as usize] = down;
            }
        }
    }
}
