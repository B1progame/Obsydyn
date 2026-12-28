//! Windows: notifications, permissions for the server's page, tray helpers, updates. Nothing of a message
//! or a call is written to a log.

use crate::shell::{dev, lock, say, state, NAME};
use crate::rules;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use tauri::Manager;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Webview};
use windows::core::{IInspectable, Interface, HSTRING, PWSTR};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows_sys::Win32::System::Registry::{RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_SZ};
use windows_sys::Win32::System::Threading::{CreateEventW, GetCurrentThreadId, SetEvent, WaitForSingleObject, INFINITE};

const ID: &str = "dev.obsydyn.lite";
const RUN: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const REPO: &str = "B1progame/Obsydyn";

fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }

pub fn system_language() -> &'static str {
    let id = unsafe { windows_sys::Win32::Globalization::GetUserDefaultUILanguage() };
    match id & 0x3ff { 0x07 => "de", 0x0a => "es", 0x0c => "fr", 0x10 => "it", 0x13 => "nl", 0x15 => "pl",
        0x16 => if id == 0x0416 { "pt-BR" } else { "pt" }, 0x1f => "tr", _ => "en" }
}

/// One running instance: a second start only asks the first to come to the front.
pub struct First(HANDLE);
unsafe impl Send for First {}
pub fn single_instance(tag: &str) -> Option<First> {
    let tag: String = tag.chars().filter(char::is_ascii_alphanumeric).collect();
    let name = wide(&format!("Local\\{ID}.show.{tag}"));
    unsafe {
        let event = CreateEventW(std::ptr::null(), 0, 0, name.as_ptr());
        if GetLastError() == ERROR_ALREADY_EXISTS { SetEvent(event); return None }
        Some(First(event))
    }
}
impl First {
    pub fn listen(self, app: AppHandle) {
        std::thread::spawn(move || {
            let first = self;
            while unsafe { WaitForSingleObject(first.0, INFINITE) } == 0 { crate::shell::open(&app); }
        });
    }
}

/// The normal browser, for http and https only.
pub fn in_browser(url: &str) {
    if !rules::web_link(url) { return }
    // a test build only notes it
    if let Some(file) = dev("OBSYDYN_LITE_OPENED") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) { let _ = writeln!(f, "{url}"); }
        return
    }
    unsafe { windows_sys::Win32::UI::Shell::ShellExecuteW(std::ptr::null_mut(), wide("open").as_ptr(), wide(url).as_ptr(), std::ptr::null(), std::ptr::null(), 1); }
}

pub fn save_as(destination: &mut PathBuf) -> bool {
    let name = destination.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    match rfd::FileDialog::new().set_file_name(name).save_file() {
        Some(path) => { *destination = path; true }
        None => false,
    }
}

/// Name and icon of our notifications.
fn register(app: &AppHandle) {
    let set = |name: &str, value: &str| {
        let value = wide(value);
        unsafe {
            RegSetKeyValueW(HKEY_CURRENT_USER, wide(&format!("Software\\Classes\\AppUserModelId\\{ID}")).as_ptr(), wide(name).as_ptr(),
                REG_SZ, value.as_ptr().cast(), (value.len() * 2) as u32);
        }
    };
    set("DisplayName", NAME);
    let Ok(dir) = app.path().app_config_dir() else { return };
    let icon = dir.join("notify.png");
    if std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&icon, include_bytes!("../../web/logo.png"))).is_ok() {
        set("IconUri", &icon.to_string_lossy());
    }
}

fn xml(title: &str, body: &str) -> String {
    let esc = |s: &str| s.chars().filter(|c| !c.is_control()).take(200).collect::<String>()
        .replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    format!(r#"<toast launch="open"><visual><binding template="ToastGeneric"><text>{}</text><text>{}</text></binding></visual></toast>"#, esc(title), esc(body))
}

/// A notification; a click brings the window up. Do not disturb means none.
pub fn toast(app: &AppHandle, title: &str, body: &str) {
    if let Some(file) = dev("OBSYDYN_LITE_TOASTS") {
        use std::io::Write;
        if !state(app).get().dnd { if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) { let _ = writeln!(f, "{title} | {body}"); } }
        return
    }
    if state(app).get().dnd { return }
    register(app);
    let show = || -> windows::core::Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(xml(title, body)))?;
        let note = ToastNotification::CreateToastNotification(&doc)?;
        let app = app.clone();
        note.Activated(&TypedEventHandler::<ToastNotification, IInspectable>::new(move |_, _| { crate::shell::open(&app); Ok(()) }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(ID))?.Show(&note)?;
        // kept alive, or the click would reach nobody
        static LAST: Mutex<Vec<ToastNotification>> = Mutex::new(Vec::new());
        let mut last = lock(&LAST);
        last.push(note);
        if last.len() > 8 { last.remove(0); }
        Ok(())
    };
    let _ = show();
}

/// Camera, microphone and notifications for the saved server only (everything else is refused), its
/// notifications shown as ours, and "did the page load".
pub fn guard(site: &Webview, app: AppHandle, loaded: fn(&AppHandle, bool)) -> tauri::Result<()> {
    site.with_webview(move |pw| unsafe {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use webview2_com::{take_pwstr, NavigationCompletedEventHandler, NotificationReceivedEventHandler, PermissionRequestedEventHandler};
        let Ok(view) = pw.controller().CoreWebView2() else { return };
        let dev_build = dev("OBSYDYN_LITE_DEV").is_some();
        let mut token = 0;

        let a = app.clone();
        let asked = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
            args.PermissionKind(&mut kind)?;
            let mut uri = PWSTR::null();
            args.Uri(&mut uri)?;
            let ours = rules::same_server(&take_pwstr(uri), &state(&a).get().origin, dev_build);
            let wanted = [COREWEBVIEW2_PERMISSION_KIND_MICROPHONE, COREWEBVIEW2_PERMISSION_KIND_CAMERA, COREWEBVIEW2_PERMISSION_KIND_NOTIFICATIONS, COREWEBVIEW2_PERMISSION_KIND_CLIPBOARD_READ].contains(&kind);
            args.SetState(if ours && wanted { COREWEBVIEW2_PERMISSION_STATE_ALLOW } else { COREWEBVIEW2_PERMISSION_STATE_DENY })
        }));
        let _ = view.add_PermissionRequested(&asked, &mut token);

        let a = app.clone();
        let done = NavigationCompletedEventHandler::create(Box::new(move |view, args| {
            let (Some(view), Some(args)) = (view, args) else { return Ok(()) };
            let mut ok = windows::core::BOOL::default();
            args.IsSuccess(&mut ok)?;
            let mut why = COREWEBVIEW2_WEB_ERROR_STATUS::default();
            args.WebErrorStatus(&mut why)?;
            let mut at = PWSTR::null();
            view.Source(&mut at)?;
            // a refused link is not "no connection", and the empty start page is not the site
            if why == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED || take_pwstr(at) == "about:blank" { return Ok(()) }
            loaded(&a, ok.as_bool());
            Ok(())
        }));
        let _ = view.add_NavigationCompleted(&done, &mut token);

        if let Ok(view24) = view.cast::<ICoreWebView2_24>() {
            let a = app.clone();
            let note = NotificationReceivedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let n = args.Notification()?;
                let (mut title, mut body) = (PWSTR::null(), PWSTR::null());
                n.Title(&mut title)?;
                n.Body(&mut body)?;
                args.SetHandled(true)?;
                n.ReportShown()?;
                toast(&a, &take_pwstr(title), &take_pwstr(body));
                Ok(())
            }));
            let _ = view24.add_NotificationReceived(&note, &mut token);
        }
    })
}

/// A red dot with the number of unread messages, drawn here: digits of 3x5 squares.
fn badge(n: u32) -> Vec<u8> {
    const DIGITS: [u16; 10] = [0b111_101_101_101_111, 0b010_110_010_010_111, 0b111_001_111_100_111, 0b111_001_111_001_111, 0b101_101_111_001_001,
        0b111_100_111_001_111, 0b111_100_111_101_111, 0b111_001_001_001_001, 0b111_101_111_101_111, 0b111_101_111_001_111];
    // more than 9: a plus sign
    const PLUS: u16 = 0b000_010_111_010_000;
    let glyph = if n > 9 { PLUS } else { DIGITS[n as usize] };
    let mut rgba = vec![0u8; 32 * 32 * 4];
    for y in 0..32i32 {
        for x in 0..32i32 {
            let d = (((x * 2 - 31).pow(2) + (y * 2 - 31).pow(2)) as f32).sqrt() / 2.0;
            let edge = (16.0 - d).clamp(0.0, 1.0);
            let (col, row) = ((x - 9).div_euclid(5), (y - 4).div_euclid(5));
            let ink = (0..3).contains(&col) && (0..5).contains(&row) && glyph >> (14 - (row * 3 + col)) & 1 == 1;
            let c = if ink { [255, 255, 255] } else { [214, 48, 84] };
            let i = ((y * 32 + x) * 4) as usize;
            rgba[i..i + 4].copy_from_slice(&[c[0], c[1], c[2], (edge * 255.0) as u8]);
        }
    }
    rgba
}

fn show_unread(app: &AppHandle, n: u32) {
    if let Some(w) = app.get_window("main") {
        let _ = w.set_overlay_icon((n > 0).then(|| tauri::image::Image::new_owned(badge(n), 32, 32)));
    }
    if let Some(tray) = app.tray_by_id("tray") { let _ = tray.set_tooltip(Some(if n > 0 { format!("{NAME} ({n})") } else { NAME.into() })); }
    // a test build only notes it
    if let Some(file) = dev("OBSYDYN_LITE_UNREAD") {
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) { let _ = writeln!(f, "{n}"); }
    }
}

/// Reads two things from the page (it cannot call us): is a call running, and how much is unread.
/// Do not disturb also keeps the page from ringing, but never silences a call one is in.
pub fn watch_quiet(app: AppHandle) {
    std::thread::spawn(move || {
        static QUIET: AtomicBool = AtomicBool::new(false);
        static UNREAD: AtomicU32 = AtomicU32::new(0);
        loop {
            std::thread::sleep(Duration::from_millis(700));
            let dnd = state(&app).get().dnd;
            let Some(site) = tauri::Manager::get_webview(&app, "site") else {
                if UNREAD.swap(0, Ordering::SeqCst) != 0 { show_unread(&app, 0); }
                continue;
            };
            let a = app.clone();
            let _ = site.with_webview(move |pw| unsafe {
                use webview2_com::ExecuteScriptCompletedHandler;
                use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_8;
                let Ok(view) = pw.controller().CoreWebView2() else { return };
                let Ok(view8) = view.cast::<ICoreWebView2_8>() else { return };
                let done = ExecuteScriptCompletedHandler::create(Box::new(move |_, result| {
                    let (live, unread, lang): (bool, u32, String) = serde_json::from_str(&result).unwrap_or_default();
                    crate::shell::follow_language(&a, &lang);
                    if UNREAD.swap(unread, Ordering::SeqCst) != unread { show_unread(&a, unread); }
                    let quiet = dnd && !live;
                    // only touched while do not disturb is or was on
                    if !dnd && !QUIET.load(Ordering::SeqCst) { return Ok(()) }
                    QUIET.store(quiet, Ordering::SeqCst);
                    view8.SetIsMuted(quiet)
                }));
                let _ = view.ExecuteScript(&HSTRING::from("[!!window.__lite?.live(), window.__lite?.unread?.() ?? 0, window.__lite?.lang?.() ?? \"\"]"), &done);
            });
        }
    });
}

/// F10 on the server's page opens the shell's menu; the page itself never sees the key and can ask for nothing.
pub fn menu_key(site: &tauri::Webview, app: AppHandle) {
    #[cfg(windows)]
    let _ = site.with_webview(move |pw| unsafe {
        use webview2_com::AcceleratorKeyPressedEventHandler;
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let (mut key, mut kind) = (0u32, COREWEBVIEW2_KEY_EVENT_KIND(0));
            args.VirtualKey(&mut key)?;
            args.KeyEventKind(&mut kind)?;
            if key == 0x79 && (kind == COREWEBVIEW2_KEY_EVENT_KIND_KEY_DOWN || kind == COREWEBVIEW2_KEY_EVENT_KIND_SYSTEM_KEY_DOWN) {
                args.SetHandled(true)?;
                crate::shell::open_menu(&app);
            }
            Ok(())
        }));
        let mut token = 0i64;
        let _ = pw.controller().add_AcceleratorKeyPressed(&handler, &mut token);
    });
}

/// Ctrl+Alt+M anywhere. Only this one combination is registered with Windows; no other key is seen.
pub fn shortcut(app: &AppHandle, on: bool) {
    static THREAD: AtomicU32 = AtomicU32::new(0);
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, PostThreadMessageW, MSG, WM_HOTKEY, WM_QUIT};
    let old = THREAD.swap(0, Ordering::SeqCst);
    if old != 0 { unsafe { PostThreadMessageW(old, WM_QUIT, 0, 0); } }
    if !on { return }
    let app = app.clone();
    std::thread::spawn(move || unsafe {
        if RegisterHotKey(std::ptr::null_mut(), 1, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, u32::from(b'M')) == 0 { return }
        THREAD.store(GetCurrentThreadId(), Ordering::SeqCst);
        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            if msg.message == WM_HOTKEY {
                let now = !state(&app).muted.load(Ordering::SeqCst);
                crate::shell::set_muted(&app, now);
            }
        }
    });
}

pub fn autostart() -> bool {
    unsafe { RegGetValueW(HKEY_CURRENT_USER, wide(RUN).as_ptr(), wide(NAME).as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut()) == 0 }
}
pub fn set_autostart(on: bool) {
    let (key, name) = (wide(RUN), wide(NAME));
    if !on { unsafe { RegDeleteKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr()); } return }
    let Ok(exe) = std::env::current_exe() else { return };
    let value = wide(&format!("\"{}\" --tray", exe.display()));
    unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, key.as_ptr(), name.as_ptr(), REG_SZ, value.as_ptr().cast(), (value.len() * 2) as u32); }
}

#[derive(Clone)]
pub struct Update { pub version: String, url: String, sha256: String }

/// The newest release that carries a Lite installer with a published checksum. The same route as the full
/// Obsydyn: GitHub releases, checked against GitHub's sha256. No key of its own.
fn newest(list: &serde_json::Value, current: &str) -> Option<Update> {
    let mut best: Option<Update> = None;
    for r in list.as_array()? {
        let version = r["tag_name"].as_str().unwrap_or_default().trim_start_matches('v').to_string();
        let pre = r["prerelease"].as_bool().unwrap_or(false);
        if r["draft"].as_bool().unwrap_or(false) || version.contains("nightly") || (pre && !current.contains('-')) { continue }
        if !rules::newer(&version, best.as_ref().map_or(current, |b| &b.version)) { continue }
        let found = r["assets"].as_array().into_iter().flatten().find(|a| {
            a["name"].as_str().is_some_and(|n| n.starts_with("Obsydyn-Lite_") && n.ends_with("_x64-installer.exe"))
        });
        let Some(a) = found else { continue };
        let (Some(url), Some(sha)) = (a["browser_download_url"].as_str(), a["digest"].as_str().and_then(|d| d.strip_prefix("sha256:"))) else { continue };
        best = Some(Update { version, url: url.into(), sha256: sha.to_lowercase() });
    }
    best
}

pub fn look_for_update(app: AppHandle) {
    std::thread::spawn(move || {
        let list: Option<serde_json::Value> = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases?per_page=30"))
            .set("User-Agent", "Obsydyn-updater").timeout(Duration::from_secs(15)).call().ok().and_then(|r| r.into_json().ok());
        let Some(found) = list.and_then(|l| newest(&l, &app.package_info().version.to_string())) else { return };
        toast(&app, NAME, &format!("{} {}", say("Neue Version, zu finden im Menü:", "New version, see the menu:"), found.version));
        *lock(&state(&app).update) = Some(found);
        crate::shell::new_tray_menu(&app);
    });
}

pub fn install_update(app: &AppHandle) -> Result<(), String> {
    let u = lock(&state(app).update).clone().ok_or("none")?;
    if !u.url.starts_with(&format!("https://github.com/{REPO}/releases/download/")) { return Err("source".into()) }
    let mut bytes = Vec::new();
    let r = ureq::get(&u.url).timeout(Duration::from_secs(600)).call().map_err(|e| e.to_string())?;
    std::io::Read::read_to_end(&mut std::io::Read::take(r.into_reader(), 100 * 1024 * 1024), &mut bytes).map_err(|e| e.to_string())?;
    let got: String = Sha256::digest(&bytes).iter().map(|b| format!("{b:02x}")).collect();
    if got != u.sha256 { return Err("checksum".into()) }
    let file = std::env::temp_dir().join(format!("Obsydyn-Lite_{}_x64-installer.exe", u.version.replace(['/', '\\'], "")));
    std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
    std::process::Command::new(file).spawn().map_err(|e| e.to_string())?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_unread_dot_is_a_picture_of_the_right_size() {
        for n in [1, 9, 10, 999] { assert_eq!(badge(n).len(), 32 * 32 * 4); }
        assert_ne!(badge(1), badge(2));
        assert_eq!(badge(10), badge(999));
    }

    #[test]
    fn a_notification_stays_text() {
        let x = xml("</text><a b=\"1\">", "x\u{7}y");
        assert!(!x.contains("<a ") && x.contains("xy"));
        XmlDocument::new().unwrap().LoadXml(&HSTRING::from(x)).unwrap();
    }

    #[test]
    fn an_update_needs_a_lite_installer_and_a_checksum() {
        let asset = |n: &str, d: &str| serde_json::json!({ "name": n, "digest": d, "browser_download_url": "u" });
        let list = serde_json::json!([
            { "tag_name": "v0.2.0-beta.29", "prerelease": true, "assets": [asset("Obsydyn_0.2.0-beta.29_x64-setup.exe", "sha256:aa")] },
            { "tag_name": "v0.2.0-beta.28", "prerelease": true, "assets": [asset("Obsydyn-Lite_0.2.0-beta.28_x64-installer.exe", "sha256:AB")] }
        ]);
        let u = newest(&list, "0.2.0-beta.27.3").unwrap();
        assert_eq!((u.version.as_str(), u.sha256.as_str()), ("0.2.0-beta.28", "ab"));
        assert!(newest(&list, "0.2.0-beta.28").is_none());
        assert!(newest(&list, "0.1.0").is_none(), "a release version takes no betas");
    }
}
