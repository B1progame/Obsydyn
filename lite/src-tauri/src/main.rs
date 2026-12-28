#![cfg_attr(all(not(debug_assertions), windows), windows_subsystem = "windows")]
#[cfg(windows)]
mod rules;
#[cfg(windows)]
mod system;
#[cfg(windows)]
mod shell;
#[cfg(windows)]
mod handoff;
#[cfg(windows)]
#[path = "../../../crates/obsydyn-online/src/winuser.rs"]
mod winuser;

fn main() {
    #[cfg(windows)]
    shell::run();
    // Linux uses the Chromium shell in lite/electron: WebKitGTK cannot be relied on for calls
    #[cfg(not(windows))]
    eprintln!("On Linux, Obsydyn Lite is the program built from lite/electron.");
}
