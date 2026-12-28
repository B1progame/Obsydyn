//! Tells the interface the moment a screen is plugged in, unplugged or changes its mode, so the room
//! settings follow at once. The interface's slower look stays as the fallback.

use tauri::{AppHandle, Emitter};

pub const EVENT: &str = "screens-changed";

/// Windows broadcasts display changes to top-level windows only, so this is a real window that is never shown.
#[cfg(windows)]
pub fn start(app: AppHandle) {
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW, MSG, WM_DISPLAYCHANGE, WNDCLASSW, WS_EX_TOOLWINDOW, WS_POPUP};
    static APP: OnceLock<AppHandle> = OnceLock::new();
    if APP.set(app).is_err() { return }
    unsafe extern "system" fn proc(h: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
        if msg == WM_DISPLAYCHANGE { if let Some(a) = APP.get() { let _ = a.emit(EVENT, ()); } }
        DefWindowProcW(h, msg, w, l)
    }
    std::thread::spawn(|| unsafe {
        let name: Vec<u16> = "ObsydynScreenWatch".encode_utf16().chain([0]).collect();
        let instance = GetModuleHandleW(std::ptr::null());
        let mut class: WNDCLASSW = std::mem::zeroed();
        class.lpfnWndProc = Some(proc);
        class.hInstance = instance;
        class.lpszClassName = name.as_ptr();
        RegisterClassW(&class);
        if CreateWindowExW(WS_EX_TOOLWINDOW, name.as_ptr(), name.as_ptr(), WS_POPUP, 0, 0, 0, 0, std::ptr::null_mut(), std::ptr::null_mut(), instance, std::ptr::null()).is_null() { return }
        let mut m: MSG = std::mem::zeroed();
        while GetMessageW(&mut m, std::ptr::null_mut(), 0, 0) > 0 { DispatchMessageW(&m); }
    });
}

/// Linux: the kernel's connector states are cheap to read, so they are looked at every two seconds.
#[cfg(not(windows))]
pub fn start(app: AppHandle) {
    fn state() -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir("/sys/class/drm").into_iter().flatten().flatten().map(|e| {
            let p = e.path();
            format!("{}{}{}", p.display(), std::fs::read_to_string(p.join("status")).unwrap_or_default(), std::fs::read_to_string(p.join("modes")).unwrap_or_default())
        }).collect();
        v.sort();
        v
    }
    std::thread::spawn(move || {
        let mut last = state();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(2));
            let now = state();
            if now != last { last = now; let _ = app.emit(EVENT, ()); }
        }
    });
}
