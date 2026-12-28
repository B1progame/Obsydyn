//! obsydynd-lite: an opt-in local HTTP API for a phone app, Stream Deck or Home Assistant.
//! Off by default. It listens on 127.0.0.1 only, unless the person turns on the home network (LAN),
//! and every request needs the token shown in Settings (`Authorization: Bearer <token>` or `?token=`).
//!
//!   GET  /games        installed games: id, title, source
//!   GET  /current      the game being played, or null
//!   POST /start/<id>   start a game (Obsydyn's own launch flow, with the same profile checks)
//!   POST /open         bring Obsydyn to the front
//!   POST /play/<game>?minutes=20   time for a game (id or name), then start it; refused while the console is locked
//!   POST /stop         end the running time and close the game
//!   GET  /kid          lock, running time and open codes
//!   POST /wake         send Wake-on-LAN to the saved PC (for a second Obsydyn that stays on)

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

struct Running { stop: Arc<AtomicBool>, info: ApiInfo, thread: std::thread::JoinHandle<()> }

static RUNNING: Mutex<Option<Running>> = Mutex::new(None);
static CURRENT: Mutex<Option<(String, String)>> = Mutex::new(None);

/// The interface tells which game is being played (none when it closed).
pub fn set_current(game: Option<(String, String)>) {
    *CURRENT.lock().unwrap_or_else(|e| e.into_inner()) = game;
}

pub fn info() -> Option<ApiInfo> {
    RUNNING.lock().unwrap_or_else(|e| e.into_inner()).as_ref().map(|r| r.info.clone())
}

pub fn new_token() -> String {
    let mut b = [0u8; 24];
    let _ = getrandom::getrandom(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// The `_obsydyn._tcp` mDNS advert while the API is on the home network, so tools can find the PC.
static ADVERT: Mutex<Option<(mdns_sd::ServiceDaemon, String)>> = Mutex::new(None);

fn advert_start() {
    advert_stop();
    let Ok(d) = mdns_sd::ServiceDaemon::new() else { return };
    let _ = d.set_ip_check_interval(30);
    let name = "Obsydyn";
    let info = mdns_sd::ServiceInfo::new("_obsydyn._tcp.local.", name, "obsydyn-pc.local.", "", PORT, &[("api", "1"), ("path", "/kid")][..]);
    match info.map(|i| i.enable_addr_auto()) {
        Ok(i) => { let full = i.get_fullname().to_string(); if d.register(i).is_ok() { *ADVERT.lock().unwrap_or_else(|e| e.into_inner()) = Some((d, full)) } else { let _ = d.shutdown(); } }
        Err(_) => { let _ = d.shutdown(); }
    }
}

fn advert_stop() {
    if let Some((d, full)) = ADVERT.lock().unwrap_or_else(|e| e.into_inner()).take() {
        if let Ok(rx) = d.unregister(&full) { let _ = rx.recv_timeout(Duration::from_secs(1)); }
        if let Ok(rx) = d.shutdown() { let _ = rx.recv_timeout(Duration::from_secs(2)); }
    }
}

/// The address this PC uses on the home network (nothing is sent).
pub fn lan_ip() -> Option<String> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    s.local_addr().ok().map(|a| a.ip().to_string())
}

/// Home Assistant configuration for this API. The token is never part of it: it reads `obsydyn_token` from
/// `secrets.yaml`, where the person pastes it.
pub fn ha_config(host: &str, port: u16) -> String {
    format!(r#"# Obsydyn for Home Assistant. Put this in configuration.yaml (or a package file).
# In secrets.yaml add one line: the word Bearer, a space, then the token from Obsydyn (Settings, API token):
#   obsydyn_token_header: Bearer PASTE_YOUR_TOKEN_HERE
# Obsydyn must have "Home network" turned on and the PC must be on.

rest_command:
  obsydyn_play:
    url: "http://{host}:{port}/play?game={{{{ game | urlencode }}}}&minutes={{{{ minutes | default(30) }}}}"
    method: POST
    headers:
      Authorization: !secret obsydyn_token_header
    timeout: 20
  obsydyn_stop:
    url: "http://{host}:{port}/stop"
    method: POST
    headers:
      Authorization: !secret obsydyn_token_header
  obsydyn_wake:
    url: "http://{host}:{port}/wake"
    method: POST
    headers:
      Authorization: !secret obsydyn_token_header

# Scripts. Home Assistant exposes them to Google Home as scenes: "Hey Google, activate Play my game".
# Copy the play script once per game or length; change the name and the game.
script:
  obsydyn_play_30:
    alias: "Play my game for 30 minutes"
    sequence:
      - action: rest_command.obsydyn_play
        data:
          game: "YOUR GAME NAME"
          minutes: 30
  obsydyn_stop:
    alias: "Stop the game"
    sequence:
      - action: rest_command.obsydyn_stop
  obsydyn_wake:
    alias: "Wake the game PC"
    sequence:
      - action: rest_command.obsydyn_wake
"#)
}

pub fn stop() {
    advert_stop();
    let old = RUNNING.lock().unwrap_or_else(|e| e.into_inner()).take();
    if let Some(r) = old {
        r.stop.store(true, Ordering::SeqCst);
        // wake the accept loop so it sees the flag
        let _ = TcpStream::connect(("127.0.0.1", r.info.port));
        // the port is free again only when that thread has dropped its listener
        let t = std::time::Instant::now();
        while !r.thread.is_finished() && t.elapsed() < Duration::from_secs(3) { std::thread::sleep(Duration::from_millis(10)) }
    }
}

/// Binds the port; a short retry covers a listener that is just closing.
fn bind(host: &str) -> Result<TcpListener, String> {
    let mut last = String::new();
    for _ in 0..10 {
        match TcpListener::bind((host, PORT)) { Ok(l) => return Ok(l), Err(e) => last = e.to_string() }
        std::thread::sleep(Duration::from_millis(100));
    }
    Err(format!("Port {PORT} is taken: {last}"))
}

/// Starts (or restarts) the API. `lan`: reachable from the home network, not only this PC.
pub fn start(app: AppHandle, lan: bool, token: String) -> Result<ApiInfo, String> {
    stop();
    let host = if lan { "0.0.0.0" } else { "127.0.0.1" };
    let listener = bind(host)?;
    if lan { advert_start() }
    let info = ApiInfo { mode: if lan { "lan" } else { "local" }.into(), port: PORT, token: token.clone(), url: format!("http://127.0.0.1:{PORT}") };
    let flag = Arc::new(AtomicBool::new(false));
    let stop_flag = flag.clone();
    let thread = std::thread::spawn(move || {
        for s in listener.incoming().flatten() {
            if flag.load(Ordering::SeqCst) { break }
            let (app, token) = (app.clone(), token.clone());
            std::thread::spawn(move || { let _ = serve(s, &app, &token, lan); });
        }
    });
    *RUNNING.lock().unwrap_or_else(|e| e.into_inner()) = Some(Running { stop: stop_flag, info: info.clone(), thread });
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

/// Who may talk to the API: a local-only API answers only to its own host names (DNS tricks from a web page),
/// no web page at all (an Origin header), and everybody needs the token.
fn check_request(lan: bool, headers: &[(String, String)], query: &str, token: &str) -> Result<(), (u16, &'static str)> {
    let h = |k: &str| headers.iter().find(|(n, _)| n == k).map(|(_, v)| v.as_str());
    if !lan {
        let host = h("host").unwrap_or("").rsplit_once(':').map(|x| x.0).unwrap_or(h("host").unwrap_or(""));
        if host != "127.0.0.1" && host != "localhost" && host != "[::1]" { return Err((403, "wrong host")) }
    }
    if h("origin").is_some() { return Err((403, "web pages are not allowed")) }
    let given = h("authorization").and_then(|a| a.strip_prefix("Bearer ")).map(String::from).or_else(|| h("x-obsydyn-token").map(String::from)).or_else(|| query.split('&').find_map(|p| p.strip_prefix("token=")).map(String::from)).unwrap_or_default();
    if token.is_empty() || !same(&given, token) { return Err((401, "token missing or wrong")) }
    Ok(())
}

fn serve(mut s: TcpStream, app: &AppHandle, token: &str, lan: bool) -> Option<()> {
    s.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let (method, path, query, headers) = parse(&mut BufReader::new(s.try_clone().ok()?))?;
    if let Err((code, why)) = check_request(lan, &headers, &query, token) { return Some(reply(&mut s, code, json!({"error": why}))) }
    match (method.as_str(), path.as_str()) {
        ("GET", "/games") => {
            let st = app.state::<Mutex<crate::App>>();
            let games = st.lock().ok()?.store.list_games().ok()?;
            let list: Vec<_> = games.iter().filter(|g| g.installed).map(|g| json!({"id": g.id.0, "title": g.title, "source": g.source.key()})).collect();
            reply(&mut s, 200, json!({"games": list}));
        }
        ("GET", "/current") => {
            let c = CURRENT.lock().unwrap_or_else(|e| e.into_inner()).clone();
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
        // voice and automation (Siri Shortcuts, Home Assistant): time for a game, stop, state, wake a PC
        ("POST", p) if p == "/play" || p.starts_with("/play/") => {
            let q = |k: &str| query.split('&').find_map(|x| x.strip_prefix(&format!("{k}=")[..])).map(crate::kidtime::percent_decode);
            let game = if p.len() > 6 { crate::kidtime::percent_decode(&p[6..]) } else { q("game").unwrap_or_default() };
            let minutes = q("minutes").and_then(|m| m.trim().parse::<u64>().ok()).unwrap_or(30);
            let (code, body) = crate::kidtime::api_play(app, &game, minutes);
            reply(&mut s, code, body);
        }
        ("POST", "/stop") => { let (c, b) = crate::kidtime::api_stop(app); reply(&mut s, c, b); }
        ("GET", "/kid") => { let (c, b) = crate::kidtime::api_state(app); reply(&mut s, c, b); }
        ("POST", "/wake") => { let (c, b) = crate::kidtime::api_wake(app); reply(&mut s, c, b); }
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
    fn only_the_token_opens_the_api_and_web_pages_never() {
        let hd = |v: &[(&str, &str)]| v.iter().map(|(k, x)| (k.to_string(), x.to_string())).collect::<Vec<_>>();
        let ok = hd(&[("host", "127.0.0.1:47810"), ("authorization", "Bearer secret")]);
        assert_eq!(check_request(false, &ok, "", "secret"), Ok(()));
        assert_eq!(check_request(false, &hd(&[("host", "127.0.0.1:47810")]), "token=secret", "secret"), Ok(()));
        assert_eq!(check_request(false, &hd(&[("host", "127.0.0.1:47810"), ("x-obsydyn-token", "secret")]), "", "secret"), Ok(()));
        // no token, a wrong token, an empty token on both sides
        assert_eq!(check_request(false, &hd(&[("host", "localhost")]), "", "secret").unwrap_err().0, 401);
        assert_eq!(check_request(false, &hd(&[("host", "localhost"), ("authorization", "Bearer nope")]), "", "secret").unwrap_err().0, 401);
        assert_eq!(check_request(true, &hd(&[("host", "192.168.1.5:47810")]), "", "").unwrap_err().0, 401);
        // a web page (Origin) and a foreign host name on a local-only API
        assert_eq!(check_request(true, &hd(&[("host", "192.168.1.5:47810"), ("origin", "https://evil.example"), ("authorization", "Bearer secret")]), "", "secret").unwrap_err().0, 403);
        assert_eq!(check_request(false, &hd(&[("host", "evil.example:47810"), ("authorization", "Bearer secret")]), "", "secret").unwrap_err().0, 403);
        // on the home network the host may be the PC's address
        assert_eq!(check_request(true, &hd(&[("host", "192.168.1.5:47810"), ("authorization", "Bearer secret")]), "", "secret"), Ok(()));
    }

    #[test]
    fn the_home_assistant_config_has_no_token_and_the_right_address() {
        let c = ha_config("192.168.1.20", 47810);
        assert!(c.contains("http://192.168.1.20:47810/play?game={{ game | urlencode }}&minutes={{ minutes | default(30) }}"));
        assert!(c.contains("rest_command:") && c.contains("script:") && c.contains("/stop") && c.contains("/wake"));
        assert!(c.contains("!secret obsydyn_token_header") && c.contains("PASTE_YOUR_TOKEN_HERE"));
        assert!(!c.contains(&new_token()[..8]));
    }

    #[test]
    fn requests_are_parsed_and_tokens_compared() {
        let raw = b"POST /start/steam%3A620?token=abc HTTP/1.1\r\nHost: 127.0.0.1:47810\r\nAuthorization: Bearer xyz\r\n\r\n";
        let (m, p, q, h) = parse(&mut BufReader::new(&raw[..])).unwrap();
        assert_eq!((m.as_str(), p.as_str(), q.as_str()), ("POST", "/start/steam%3A620", "token=abc"));
        assert!(h.iter().any(|(k, v)| k == "authorization" && v == "Bearer xyz"));
        assert!(same("abc", "abc") && !same("abc", "abd") && !same("abc", "ab"));
        assert_eq!(new_token().len(), 48);
    }

    #[test]
    fn a_closed_listener_is_gone_before_stop_returns() {
        // the same steps as start and stop, on a free port of this test
        let l = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        let flag = Arc::new(AtomicBool::new(false));
        let f = flag.clone();
        let t = std::thread::spawn(move || { for _ in l.incoming().flatten() { if f.load(Ordering::SeqCst) { break } } });
        flag.store(true, Ordering::SeqCst);
        let _ = TcpStream::connect(("127.0.0.1", port));
        t.join().unwrap();
        TcpListener::bind(("127.0.0.1", port)).expect("the port is free after the thread ended");
    }
}
