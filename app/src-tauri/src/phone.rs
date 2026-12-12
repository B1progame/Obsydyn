//! A phone as a controller. Obsydyn serves one small page on the home network; scanning the QR code
//! opens it with a pairing key nobody else knows. The phone picks who is playing (the interface checks
//! a PIN), then sends its buttons and sticks over a WebSocket. With the ViGEmBus driver on Windows each
//! phone becomes a real Xbox controller that Obsydyn and every game see; without it the phone still
//! moves through Obsydyn's menus.

use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const PAGE: &str = include_str!("phone.html");
const PORT: u16 = 47800;

#[derive(Clone, Serialize)]
pub struct PhoneInfo {
    pub url: String,
    pub qr: String,
    /// a phone becomes a real controller (ViGEmBus is installed); otherwise it only moves through menus
    pub pad: bool,
}

#[derive(Clone, Serialize)]
pub struct PhoneSeat { pub id: u32, pub name: String, pub color: String, pub device: String }

struct Server {
    key: String,
    url: String,
    /// what the phone shows on "who is playing": set by the interface
    profiles: Mutex<Value>,
    /// a reply waiting on a join: connection id -> where to send it
    waiting: Mutex<HashMap<u32, Sender<Value>>>,
    seats: Mutex<HashMap<u32, PhoneSeat>>,
    kick: Mutex<Vec<u32>>,
}

static SERVER: OnceLock<Arc<Server>> = OnceLock::new();
static NEXT: AtomicU32 = AtomicU32::new(1);

fn random_key() -> String {
    let mut b = [0u8; 16];
    let _ = getrandom::getrandom(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// This PC's address on the home network: the one a packet to the internet would leave from (nothing is sent).
fn lan_ip() -> String {
    UdpSocket::bind("0.0.0.0:0").and_then(|s| { s.connect("8.8.8.8:80")?; s.local_addr() }).map(|a| a.ip().to_string()).unwrap_or_else(|_| "127.0.0.1".into())
}

fn qr_svg(text: &str) -> String {
    qrcode::QrCode::new(text.as_bytes()).map(|c| c.render::<qrcode::render::svg::Color>().min_dimensions(320, 320).quiet_zone(true).dark_color(qrcode::render::svg::Color("#0a0c14")).light_color(qrcode::render::svg::Color("#ffffff")).build()).unwrap_or_default()
}

#[cfg(windows)]
fn driver() -> bool { vigem_client::Client::connect().is_ok() }
#[cfg(not(windows))]
fn driver() -> bool { false }

/// Starts the server (once) and says how to reach it.
pub fn start(app: AppHandle) -> Result<PhoneInfo, String> {
    if let Some(s) = SERVER.get() { return Ok(PhoneInfo { url: s.url.clone(), qr: qr_svg(&s.url), pad: driver() }) }
    let listener = (PORT..PORT + 20).find_map(|p| TcpListener::bind(("0.0.0.0", p)).ok()).ok_or("No free network port for the phone page")?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let key = random_key();
    let url = format!("http://{}:{port}/?k={key}", lan_ip());
    let s = Arc::new(Server { key, url: url.clone(), profiles: Mutex::new(json!([])), waiting: Default::default(), seats: Default::default(), kick: Default::default() });
    let _ = SERVER.set(s.clone());
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (s, app) = (s.clone(), app.clone());
            std::thread::spawn(move || { let _ = serve(stream, &s, &app); });
        }
    });
    Ok(PhoneInfo { url: url.clone(), qr: qr_svg(&url), pad: driver() })
}

pub fn set_profiles(list: Value) { if let Some(s) = SERVER.get() { *s.profiles.lock().unwrap() = list } }

/// The interface's answer to a join: ok, or why not (a wrong PIN).
pub fn reply(id: u32, answer: Value) { if let Some(tx) = SERVER.get().and_then(|s| s.waiting.lock().unwrap().remove(&id)) { let _ = tx.send(answer); } }

pub fn seats() -> Vec<PhoneSeat> { SERVER.get().map(|s| s.seats.lock().unwrap().values().cloned().collect()).unwrap_or_default() }

pub fn kick(id: u32) { if let Some(s) = SERVER.get() { s.kick.lock().unwrap().push(id) } }

fn key_ok(s: &Server, path: &str) -> bool { path.split(['?', '&']).any(|p| p.strip_prefix("k=").is_some_and(|k| k == s.key)) }

fn serve(mut stream: TcpStream, s: &Arc<Server>, app: &AppHandle) -> Result<(), String> {
    stream.set_read_timeout(Some(Duration::from_secs(10))).ok();
    let mut head = [0u8; 2048];
    let n = stream.peek(&mut head).map_err(|e| e.to_string())?;
    let req = String::from_utf8_lossy(&head[..n]).to_string();
    let path = req.split_whitespace().nth(1).unwrap_or("/").to_string();
    if !req.to_ascii_lowercase().contains("upgrade: websocket") {
        let mut sink = vec![0u8; n];
        let _ = stream.read(&mut sink);
        let (code, kind, body) = if path.starts_with("/?") && key_ok(s, &path) { ("200 OK", "text/html; charset=utf-8", PAGE.to_string()) }
            else { ("403 Forbidden", "text/plain", "Scan the QR code on the TV again.".to_string()) };
        let _ = write!(stream, "HTTP/1.1 {code}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}", body.len());
        return Ok(());
    }
    if !path.starts_with("/ws") || !key_ok(s, &path) { return Err("wrong key".into()) }
    let mut ws = tungstenite::accept(stream).map_err(|e| e.to_string())?;
    ws.get_mut().set_read_timeout(Some(Duration::from_millis(250))).ok();
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let send = |ws: &mut tungstenite::WebSocket<TcpStream>, v: Value| ws.send(tungstenite::Message::Text(v.to_string()));
    send(&mut ws, json!({ "t": "hello", "profiles": *s.profiles.lock().unwrap(), "pad": driver() })).map_err(|e| e.to_string())?;
    let mut pad = Pad::default();
    let mut wrong = 0;
    let mut joined = false;
    let mut answer: Option<std::sync::mpsc::Receiver<Value>> = None;
    loop {
        if s.kick.lock().unwrap().contains(&id) { let _ = send(&mut ws, json!({ "t": "bye" })); break }
        if let Some(rx) = &answer {
            if let Ok(a) = rx.try_recv() {
                answer = None;
                if a["ok"].as_bool() == Some(true) {
                    joined = true;
                    let seat = PhoneSeat { id, name: a["name"].as_str().unwrap_or("Guest").into(), color: a["color"].as_str().unwrap_or("#7aa2ff").into(), device: a["device"].as_str().unwrap_or("Phone").into() };
                    s.seats.lock().unwrap().insert(id, seat.clone());
                    pad.plug();
                    let _ = app.emit("phone-seats", seats());
                    let _ = send(&mut ws, json!({ "t": "joined", "name": seat.name, "color": seat.color, "pad": pad.real() }));
                } else {
                    wrong += 1;
                    let _ = send(&mut ws, json!({ "t": "denied", "why": a["why"] }));
                    if wrong >= 5 { break }
                }
            }
        }
        match ws.read() {
            Ok(tungstenite::Message::Text(t)) => {
                let Ok(m) = serde_json::from_str::<Value>(&t) else { continue };
                match m["t"].as_str().unwrap_or("") {
                    "join" if !joined && answer.is_none() => {
                        let (tx, rx) = channel();
                        s.waiting.lock().unwrap().insert(id, tx);
                        answer = Some(rx);
                        let _ = app.emit("phone-join", json!({ "id": id, "profile": m["profile"], "pin": m["pin"], "device": m["device"] }));
                    }
                    "pad" if joined => {
                        let v: Vec<i64> = m["s"].as_array().map(|a| a.iter().map(|x| x.as_i64().unwrap_or(0)).collect()).unwrap_or_default();
                        if v.len() == 7 {
                            let st = [v[0] as u16 as i64, v[1], v[2], v[3], v[4], v[5], v[6]];
                            if !pad.update(&st) { let _ = app.emit("phone-pad", (id, st)); }
                        }
                    }
                    "key" if joined => { let _ = app.emit("phone-key", m["k"].as_str().unwrap_or("")); }
                    "text" if joined => { let _ = app.emit("phone-text", m["v"].as_str().unwrap_or("")); }
                    _ => {}
                }
            }
            Ok(tungstenite::Message::Close(_)) => break,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
    }
    s.waiting.lock().unwrap().remove(&id);
    s.kick.lock().unwrap().retain(|k| *k != id);
    if s.seats.lock().unwrap().remove(&id).is_some() { let _ = app.emit("phone-seats", seats()); }
    Ok(())
}

/// The virtual controller of one phone (Windows, with ViGEmBus); nothing elsewhere.
#[derive(Default)]
struct Pad {
    #[cfg(windows)]
    target: Option<vigem_client::Xbox360Wired<vigem_client::Client>>,
}

impl Pad {
    #[cfg(windows)]
    fn plug(&mut self) {
        let Ok(c) = vigem_client::Client::connect() else { return };
        let mut t = vigem_client::Xbox360Wired::new(c, vigem_client::TargetId::XBOX360_WIRED);
        if t.plugin().is_ok() && t.wait_ready().is_ok() { self.target = Some(t) }
    }
    #[cfg(not(windows))]
    fn plug(&mut self) {}
    #[cfg(windows)]
    fn real(&self) -> bool { self.target.is_some() }
    #[cfg(not(windows))]
    fn real(&self) -> bool { false }
    /// buttons (XInput bits), left x/y, right x/y (-32767..32767, up is plus), triggers (0..255).
    /// False when there is no virtual controller, so the interface takes the input instead.
    #[cfg(windows)]
    fn update(&mut self, s: &[i64; 7]) -> bool {
        let Some(t) = self.target.as_mut() else { return false };
        let ax = |v: i64| v.clamp(-32767, 32767) as i16;
        let g = vigem_client::XGamepad { buttons: vigem_client::XButtons { raw: s[0] as u16 }, thumb_lx: ax(s[1]), thumb_ly: ax(s[2]), thumb_rx: ax(s[3]), thumb_ry: ax(s[4]), left_trigger: s[5].clamp(0, 255) as u8, right_trigger: s[6].clamp(0, 255) as u8 };
        t.update(&g).is_ok()
    }
    #[cfg(not(windows))]
    fn update(&mut self, _s: &[i64; 7]) -> bool { false }
}

impl Drop for Pad {
    fn drop(&mut self) {
        #[cfg(windows)]
        if let Some(mut t) = self.target.take() { let _ = t.unplug(); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn keys_are_long_and_different() {
        let (a, b) = (random_key(), random_key());
        assert_eq!(a.len(), 32);
        assert_ne!(a, b);
    }
    #[test]
    fn only_the_right_key_opens() {
        let s = Server { key: "abc".into(), url: String::new(), profiles: Mutex::new(json!([])), waiting: Default::default(), seats: Default::default(), kick: Default::default() };
        assert!(key_ok(&s, "/?k=abc"));
        assert!(key_ok(&s, "/ws?x=1&k=abc"));
        assert!(!key_ok(&s, "/?k=abcd"));
        assert!(!key_ok(&s, "/"));
    }
    #[test]
    fn draws_a_qr_code() { assert!(qr_svg("http://192.168.1.2:47800/?k=x").contains("<svg")); }
}
