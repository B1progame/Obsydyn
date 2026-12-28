//! Who is on the other end of the local pipe between Obsydyn Lite and Obsydyn (Windows). Included by both
//! (Lite takes this file in by path), so the two cannot disagree about the pipe's name.

use windows_sys::Win32::Foundation::{CloseHandle, LocalFree, HANDLE};
use windows_sys::Win32::Security::Authorization::ConvertSidToStringSidW;
use windows_sys::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcess, OpenProcessToken, PROCESS_QUERY_LIMITED_INFORMATION};

fn sid_of(process: HANDLE) -> Option<String> {
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(process, TOKEN_QUERY, &mut token) == 0 { return None }
        // u64 keeps the buffer aligned for TOKEN_USER
        let mut buf = [0u64; 32];
        let mut len = 0u32;
        let ok = GetTokenInformation(token, TokenUser, buf.as_mut_ptr().cast(), std::mem::size_of_val(&buf) as u32, &mut len);
        CloseHandle(token);
        if ok == 0 { return None }
        let user = &*(buf.as_ptr().cast::<TOKEN_USER>());
        let mut text: *mut u16 = std::ptr::null_mut();
        if ConvertSidToStringSidW(user.User.Sid, &mut text) == 0 { return None }
        let n = (0..).take_while(|&i| *text.add(i) != 0).count();
        let sid = String::from_utf16_lossy(std::slice::from_raw_parts(text, n));
        LocalFree(text.cast());
        Some(sid)
    }
}

/// The signed-in Windows user's id.
pub fn my_sid() -> Option<String> { sid_of(unsafe { GetCurrentProcess() }) }

/// Does this process run as the same Windows user? Anything that cannot be asked counts as no.
pub fn same_user(pid: u32) -> bool {
    let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
    if process.is_null() { return false }
    let theirs = sid_of(process);
    unsafe { CloseHandle(process) };
    theirs.is_some() && theirs == my_sid()
}

/// One pipe per Windows user.
pub fn pipe_name() -> Option<String> { my_sid().map(|sid| format!(r"\\.\pipe\obsydyn-lite-{sid}")) }
