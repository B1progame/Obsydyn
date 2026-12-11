//! Records what just happened in the game: on Windows, Game Bar's "Record that" (Win+Alt+G), which
//! saves the last moments when background recording is on in Windows' settings.
#[cfg(windows)]
pub fn record_that() -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LWIN, VK_MENU};
    let key = |vk: u16, up: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } } };
    let g = b'G' as u16;
    let seq = [key(VK_LWIN, false), key(VK_MENU, false), key(g, false), key(g, true), key(VK_MENU, true), key(VK_LWIN, true)];
    let n = unsafe { SendInput(seq.len() as u32, seq.as_ptr(), std::mem::size_of::<INPUT>() as i32) };
    if n as usize == seq.len() { Ok(()) } else { Err("Windows did not take the key press".into()) }
}
#[cfg(not(windows))]
pub fn record_that() -> Result<(), String> {
    Err("Recording what just happened works on Windows for now".into())
}
