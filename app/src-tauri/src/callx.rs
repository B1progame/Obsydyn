//! Calls and parties: the page runs the website's own call code; every request and every seal goes through
//! here. Same family rules as the chat; hanging up and leaving stay possible under a lock.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use obsydyn_online::{Client, Error};
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager};

use crate::{chatx, onlinex};

/// Requests that only end something.
fn ends(path: &str, body: Option<&Value>) -> bool {
    let bye = || body.and_then(|b| b.pointer("/copies/0/blob")).and_then(Value::as_str)
        .and_then(|s| serde_json::from_str::<Value>(s).ok())
        .and_then(|m| serde_json::from_str::<Value>(m.get("seal")?.as_str()?).ok())
        .is_some_and(|p| p.get("k").and_then(Value::as_str) == Some("bye"));
    path == "/api/ice/used" || (path.starts_with("/api/party/") && path.ends_with("/leave")) || (path == "/api/signal" && bye())
}

pub(crate) fn request_on(client: &Client, profile: i64, method: &str, path: &str, body: Option<Value>) -> Result<Value, String> {
    if !ends(path, body.as_ref()) && chatx::parents_lock(client, profile) {
        return Err("locked".into());
    }
    client.call_request(method, path, body).map_err(|e| match e {
        Error::Api { status, code } => format!("{status}:{code}"),
        e => onlinex::code(e),
    })
}

#[tauri::command(async)]
pub fn call_api(app: AppHandle, method: String, path: String, body: Option<Value>) -> Result<Value, String> {
    // a profile without chat has no client here at all, so nothing to end either
    let (profile, c) = onlinex::chat_client(&app)?;
    request_on(&c, profile, &method, &path, body)
}

/// Who this PC is in a call, and whom it can ring. Fails when calls are not allowed (any more): the page then
/// hangs up and closes the microphone.
#[tauri::command(async)]
pub fn call_me(app: AppHandle) -> Result<Value, String> {
    let (profile, c) = onlinex::chat_client(&app)?;
    me_on(&c, profile)
}

pub(crate) fn me_on(client: &Client, profile: i64) -> Result<Value, String> {
    if chatx::parents_lock(client, profile) { return Err("locked".into()) }
    client.call_identity().map_err(onlinex::code)
}

/// Chat is on for the profile at this PC and the parents have not locked calls.
pub(crate) fn call_allowed(app: &AppHandle) -> Result<(), String> {
    let (profile, c) = onlinex::chat_client(app)?;
    if chatx::parents_lock(&c, profile) { return Err("locked".into()) }
    Ok(())
}

/// A call or party is running: before the app goes, the page is asked to say goodbye.
static ACTIVE: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn call_state(active: bool) { ACTIVE.store(active, Ordering::SeqCst); }

pub(crate) fn busy() -> bool { ACTIVE.load(Ordering::SeqCst) }

/// Waits for the goodbye at most 1.5 seconds, then goes on anyway. Call it off the main thread.
pub(crate) fn goodbye(app: &AppHandle) {
    if !busy() { return }
    let _ = app.emit("call-goodbye", ());
    let from = Instant::now();
    while busy() && from.elapsed() < Duration::from_millis(1500) { std::thread::sleep(Duration::from_millis(50)); }
    ACTIVE.store(false, Ordering::SeqCst);
}

#[derive(Serialize, Clone)]
struct Pushed { profile: i64, push: Value }

pub(crate) fn incoming(app: &AppHandle, client: &Client, profile: i64, raw: &Value) {
    if !onlinex::chat_allowed(app, profile) || chatx::parents_lock(client, profile) { return }
    if let Some(push) = client.open_call(raw) {
        let _ = app.emit("online-call", Pushed { profile, push });
    }
}

/// Camera and microphone for Obsydyn's own page only, without the webview's question. The built-in browser and
/// web apps are other webviews and are not touched.
pub(crate) fn allow_media(window: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::*;
        use webview2_com::{take_pwstr, PermissionRequestedEventHandler};
        // the development server counts only in a development build
        let dev = cfg!(debug_assertions).then(|| window.app_handle().config().build.dev_url.as_ref().map(|u| u.to_string())).flatten();
        let _ = window.with_webview(move |pw| unsafe {
            let Ok(view) = pw.controller().CoreWebView2() else { return };
            let handler = PermissionRequestedEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                args.PermissionKind(&mut kind)?;
                let mut uri = windows::core::PWSTR::null();
                args.Uri(&mut uri)?;
                let media = kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE || kind == COREWEBVIEW2_PERMISSION_KIND_CAMERA;
                if media && own_page(&take_pwstr(uri), dev.as_deref()) {
                    args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                }
                Ok(())
            }));
            let mut token = 0;
            let _ = view.add_PermissionRequested(&handler, &mut token);
        });
    }
    #[cfg(not(windows))]
    let _ = window;
}

/// Obsydyn's own page: what a release serves, or the development server in a development build.
#[cfg(windows)]
fn own_page(uri: &str, dev: Option<&str>) -> bool {
    let starts = |origin: &str| uri.strip_prefix(origin).is_some_and(|r| r.is_empty() || r.starts_with('/'));
    starts("http://tauri.localhost") || starts("https://tauri.localhost") || dev.is_some_and(|d| starts(d.trim_end_matches('/')))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_endings_pass_a_lock() {
        let signal = |k: &str| json!({ "copies": [{ "blob": json!({ "seal": json!({ "k": k }).to_string() }).to_string() }] });
        assert!(ends("/api/signal", Some(&signal("bye"))));
        assert!(!ends("/api/signal", Some(&signal("invite"))));
        assert!(ends("/api/party/x/leave", None));
        assert!(!ends("/api/party/x/join", None));
        assert!(!ends("/api/party", None));
    }

    #[cfg(windows)]
    #[test]
    fn media_only_for_the_own_page() {
        assert!(own_page("http://tauri.localhost/", None));
        assert!(!own_page("http://tauri.localhost.evil.example/", None));
        assert!(!own_page("https://example.org/", None));
        assert!(own_page("http://localhost:5173/x", Some("http://localhost:5173/")));
    }
}
