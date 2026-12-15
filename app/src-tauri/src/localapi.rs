//! obsydynd-lite: an opt-in local HTTP API for a phone app, Stream Deck or Home Assistant.
//! Off by default. It listens on 127.0.0.1 only, unless the person turns on the home network (LAN),
//! and every request needs the token shown in Settings (`Authorization: Bearer <token>` or `?token=`).
//!
//!   GET  /games        installed games: id, title, source
//!   GET  /current      the game being played, or null
//!   POST /start/<id>   start a game (Obsydyn's own launch flow, with the same profile checks)
//!   POST /open         bring Obsydyn to the front

use serde::Serialize;
use serde_json::json;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const PORT: u16 = 47810;

#[derive(Clone, Serialize)]
pub struct ApiInfo {
    pub mode: String,
    pub port: u16,
    pub token: String,
    pub url: String,
}

struct Running { stop: Arc<AtomicBool>, info: ApiInfo }

static RUNNING: Mutex<Option<Running>> = Mutex::new(None);
static CURRENT: Mutex<Option<(String, String)>> = Mutex::new(None);

/// The interface tells which game is being played (none when it closed).
pub fn set_current(game: Option<(String, String)>) {
    *CURRENT.lock().unwrap() = game;
}

pub fn info() -> Option<ApiInfo> {
    RUNNING.lock().unwrap().as_ref().map(|r| r.info.clone())
}

pub fn new_token() -> String {
    let mut b = [0u8; 24];
    let _ = getrandom::getrandom(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn stop() {
    if let Some(r) = RUNNING.lock().unwrap().take() {
        r.stop.store(true, Ordering::SeqCst);
        // wake the accept loop so it sees the flag
        let _ = TcpStream::connect(("127.0.0.1", r.info.port));
    }
}

/// Starts (or restarts) the API. `lan`: reachable from the home network, not only this PC.
pub fn start(app: AppHandle, lan: bool, token: String) -> Result<ApiInfo, String> {
    stop();
    let host = if lan { "0.0.0.0" } else { "127.0.0.1" };
    let listener = TcpListener::bind((host, PORT)).map_err(|e| format!("Port {PORT} is taken: {e}"))?;
    let info = ApiInfo { mode: if lan { "lan" } else { "local" }.into(), port: PORT, token: token.clone(), url: format!("http://127.0.0.1:{PORT}") };
    let flag = Arc::new(AtomicBool::new(false));
    *RUNNING.lock().unwrap() = Some(Running { stop: flag.clone(), info: info.clone() });
    std::thread::spawn(move || {
        for s in listener.incoming().flatten() {
            if flag.load(Ordering::SeqCst) { break }
            let (app, token) = (app.clone(), token.clone());
            std::thread::spawn(move || { let _ = serve(s, &app, &token, lan); });
        }
    });
    Ok(info)
}

fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

/// (method, path, query, headers) of a request; the body is not used.
fn parse(r: &mut impl BufRead) -> Option<(String, String, String, Vec<(String, String)>)> {
    let mut line = String::new();
    r.take(4096).read_line(&mut line).ok()?;
    let mut p = line.split_whitespace();
    let (m, target) = (p.next()?.to_string(), p.next()?.to_string());
    let mut headers = Vec::new();
    for _ in 0..40 {
        let mut h = String::new();
        r.take(4096).read_line(&mut h).ok()?;
        if h.trim().is_empty() { break }
        if let Some((k, v)) = h.split_once(':') { headers.push((k.trim().to_lowercase(), v.trim().to_string())) }
    }
    let (path, q) = target.split_once('?').map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or((target, String::new()));
    Some((m, path, q, headers))
}

fn reply(s: &mut TcpStream, code: u16, body: serde_json::Value) {
    let text = match code { 200 => "OK", 400 => "Bad Request", 401 => "Unauthorized", 403 => "Forbidden", 404 => "Not Found", 405 => "Method Not Allowed", _ => "Error" };
    let b = body.to_string();
    let _ = write!(s, "HTTP/1.1 {code} {text}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{b}", b.len());
}

fn serve(mut s: TcpStream, app: &AppHandle, token: &str, lan: bool) -> Option<()> {
    s.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let (method, path, query, headers) = parse(&mut BufReader::new(s.try_clone().ok()?))?;
    let h = |k: &str| headers.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
    // a web page on the internet must not reach a local-only API through DNS tricks
    if !lan {
        let host = h("host").unwrap_or("").rsplit_once(':').map(|x| x.0).unwrap_or(h("host").unwrap_or(""));
        if host != "127.0.0.1" && host != "localhost" && host != "[::1]" { return Some(reply(&mut s, 403, json!({"error": "wrong host"}))) }
    }
    if h("origin").is_some() { return Some(reply(&mut s, 403, json!({"error": "web pages are not allowed"}))) }
    let given = h("authorization").and_then(|a| a.strip_prefix("Bearer ")).map(String::from).or_else(|| h("x-obsydyn-token").map(String::from)).or_else(|| query.split('&').find_map(|p| p.strip_prefix("token=")).map(String::from)).unwrap_or_default();
    if !same(&given, token) { return Some(reply(&mut s, 401, json!({"error": "token missing or wrong"}))) }
    match (method.as_str(), path.as_str()) {
        ("GET", "/games") => {
            let st = app.state::<Mutex<crate::App>>();
            let games = st.lock().ok()?.store.list_games().ok()?;
            let list: Vec<_> = games.iter().filter(|g| g.installed).map(|g| json!({"id": g.id.0, "title": g.title, "source": g.source.key()})).collect();
            reply(&mut s, 200, json!({"games": list}));
        }
        ("GET", "/current") => {
            let c = CURRENT.lock().unwrap().clone();
            reply(&mut s, 200, json!({"current": c.map(|(id, title)| json!({"id": id, "title": title}))}));
        }
        ("POST", p) if p.starts_with("/start/") => {
            let id = p["/start/".len()..].replace("%3A", ":").replace("%3a", ":");
            let st = app.state::<Mutex<crate::App>>();
            let known = st.lock().ok()?.store.list_games().ok()?.iter().any(|g| g.id.0 == id);
            if !known { return Some(reply(&mut s, 404, json!({"error": "no such game"}))) }
            let _ = app.emit("api-start", id);
            reply(&mut s, 200, json!({"ok": true}));
        }
        ("POST", "/open") => {
            if let Some(w) = app.get_webview_window("main") { let _ = w.show(); let _ = w.unminimize(); let _ = w.set_focus(); }
            reply(&mut s, 200, json!({"ok": true}));
        }
        ("GET" | "POST", _) => reply(&mut s, 404, json!({"error": "unknown path"})),
        _ => reply(&mut s, 405, json!({"error": "method not allowed"})),
    }
    Some(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requests_are_parsed_and_tokens_compared() {
        let raw = b"POST /start/steam%3A620?token=abc HTTP/1.1\r\nHost: 127.0.0.1:47810\r\nAuthorization: Bearer xyz\r\n\r\n";
        let (m, p, q, h) = parse(&mut BufReader::new(&raw[..])).unwrap();
        assert_eq!((m.as_str(), p.as_str(), q.as_str()), ("POST", "/start/steam%3A620", "token=abc"));
        assert!(h.iter().any(|(k, v)| k == "authorization" && v == "Bearer xyz"));
        assert!(same("abc", "abc") && !same("abc", "abd") && !same("abc", "ab"));
        assert_eq!(new_token().len(), 48);
    }
}
