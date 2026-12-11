//! Fullscreen windowed (borderless) for what Obsydyn starts: once a program from the game's or app's
//! folder shows its main window, the title bar and frame go and the window covers its screen. Splash
//! screens (windows without a title bar) and windows that already fill the screen are left alone.
//! Windows only; on Linux gamescope already does this.

use std::path::PathBuf;

#[cfg(windows)]
pub fn watch(dir: PathBuf) {
    std::thread::spawn(move || {
        let mut done: Vec<isize> = Vec::new();
        let until = std::time::Instant::now() + std::time::Duration::from_secs(40);
        // launchers often show a splash first and their real window later: keep looking a while
        while std::time::Instant::now() < until {
            std::thread::sleep(std::time::Duration::from_millis(700));
            for h in imp::windows_from(&dir) {
                if done.contains(&h) { continue }
                done.push(h);
                imp::make_borderless(h);
            }
        }
    });
}

#[cfg(not(windows))]
pub fn watch(_dir: PathBuf) {}

#[cfg(windows)]
mod imp {
    use std::path::Path;
    use windows_sys::Win32::Foundation::{CloseHandle, BOOL, HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;

    struct Ctx<'a> { dir: &'a Path, out: Vec<isize> }

    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        let ctx = &mut *(l as *mut Ctx);
        if IsWindowVisible(h) == 0 || !GetWindow(h, GW_OWNER).is_null() { return 1 }
        let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
        // only real main windows: with a title bar, not tool windows
        if style & WS_CAPTION != WS_CAPTION || ex & WS_EX_TOOLWINDOW != 0 { return 1 }
        let mut r: RECT = std::mem::zeroed();
        GetWindowRect(h, &mut r);
        if r.right - r.left < 400 || r.bottom - r.top < 300 { return 1 }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, &mut pid);
        if let Some(exe) = exe_of(pid) { if exe.starts_with(ctx.dir) { ctx.out.push(h as isize) } }
        1
    }

    fn exe_of(pid: u32) -> Option<std::path::PathBuf> {
        unsafe {
            let p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if p.is_null() { return None }
            let mut buf = [0u16; 1024];
            let mut n = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(p, 0, buf.as_mut_ptr(), &mut n);
            CloseHandle(p);
            (ok != 0).then(|| std::path::PathBuf::from(String::from_utf16_lossy(&buf[..n as usize])))
        }
    }

    pub fn windows_from(dir: &Path) -> Vec<isize> {
        let mut ctx = Ctx { dir, out: Vec::new() };
        unsafe { EnumWindows(Some(each), &mut ctx as *mut Ctx as LPARAM) };
        ctx.out
    }

    pub fn make_borderless(h: isize) {
        unsafe {
            let h = h as HWND;
            let mon = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
            let mut mi: MONITORINFO = std::mem::zeroed();
            mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
            if GetMonitorInfoW(mon, &mut mi) == 0 { return }
            let m = mi.rcMonitor;
            let style = GetWindowLongPtrW(h, GWL_STYLE) as u32;
            let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
            let new = (style & !(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU)) | WS_POPUP;
            let new_ex = ex & !(WS_EX_DLGMODALFRAME | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE | WS_EX_WINDOWEDGE);
            if style & WS_MAXIMIZE != 0 { ShowWindow(h, SW_RESTORE); }
            SetWindowLongPtrW(h, GWL_STYLE, new as isize);
            SetWindowLongPtrW(h, GWL_EXSTYLE, new_ex as isize);
            SetWindowPos(h, HWND_TOP, m.left, m.top, m.right - m.left, m.bottom - m.top, SWP_FRAMECHANGED | SWP_SHOWWINDOW | SWP_NOOWNERZORDER);
            SetForegroundWindow(h);
        }
    }
}
