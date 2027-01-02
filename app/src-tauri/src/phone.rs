//! A phone as a controller. Obsydyn serves one small page on the home network; scanning the QR code
//! opens it with a pairing key nobody else knows. The phone picks who is playing (the interface checks
//! a PIN), then sends its buttons and sticks over a WebSocket. With the ViGEmBus driver on Windows each
//! phone becomes a real Xbox controller that Obsydyn and every game see; without it the phone still
//! moves through Obsydyn's menus.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

const PAGE: &str = include_str!("phone.html");
const PORT: u16 = 47800;

#[derive(Clone, Serialize)]
pub struct PhoneInfo {
    pub url: String,
    pub qr: String,
    /// a phone becomes a real controller (ViGEmBus is installed; Linux: /dev/uinput is open to us); otherwise it
    /// only moves through menus
    pub pad: bool,
    /// letters typed on the phone reach other programs (Linux needs wtype or xdotool for that)
    pub types: bool,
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
    /// which phone is the remote (touchpad, keyboard, keys outside the menus), see `Remote`
    remote: Mutex<Remote>,
    /// wrong-key tries per address, see `Rate`
    bad: Mutex<HashMap<IpAddr, Rate>>,
}

/// A small bucket: `burst` tries at once, then `per_sec` more each second.
#[derive(Default)]
struct Rate(Option<(Instant, f32)>);

impl Rate {
    fn left(&self, now: Instant, per_sec: f32, burst: f32) -> f32 {
        self.0.map_or(burst, |(at, n)| (n + now.saturating_duration_since(at).as_secs_f32() * per_sec).min(burst))
    }
    fn take(&mut self, now: Instant, per_sec: f32, burst: f32) -> bool {
        let n = self.left(now, per_sec, burst);
        if n < 1.0 { return false }
        self.0 = Some((now, n - 1.0));
        true
    }
}

/// Wrong keys from one address: 20 at once, then one every 3 seconds.
const BAD_PER_SEC: f32 = 1.0 / 3.0;
const BAD_BURST: f32 = 20.0;

/// Only the home network (and this PC) is answered, whatever key is sent.
fn home_peer(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => a.is_private() || a.is_loopback() || a.is_link_local(),
        IpAddr::V6(a) => match a.to_ipv4_mapped() {
            Some(v4) => home_peer(IpAddr::V4(v4)),
            None => a.is_loopback() || (a.segments()[0] & 0xfe00) == 0xfc00 || (a.segments()[0] & 0xffc0) == 0xfe80,
        },
    }
}

/// A browser names the page that opens the socket: only the page this server handed out may.
fn origin_ok(origin: Option<&str>, host: Option<&str>) -> bool {
    origin.map_or(true, |o| host.is_some_and(|h| o.strip_prefix("http://") == Some(h)))
}

#[derive(Clone, Serialize, Deserialize)]
pub struct PhoneGame { pub id: String, pub title: String }

/// The games the playing profile can start right now, as the interface shows them. Only the remote phone sees them.
static GAMES: Mutex<Vec<PhoneGame>> = Mutex::new(Vec::new());

#[tauri::command(async)]
pub fn phone_games(list: Vec<PhoneGame>) {
    if let Ok(mut g) = GAMES.lock() {
        *g = list.into_iter().take(5000).map(|x| PhoneGame { id: x.id, title: clean_text(&x.title, 100, false) }).collect();
    }
}

/// What one search shows: every word of the query is in the title; at most 60, and whether there are more.
fn find_games(all: &[PhoneGame], q: &str) -> (Vec<PhoneGame>, bool) {
    let words: Vec<String> = q.to_lowercase().split_whitespace().map(String::from).collect();
    let mut hits = all.iter().filter(|g| { let t = g.title.to_lowercase(); words.iter().all(|w| t.contains(w.as_str())) });
    let list: Vec<PhoneGame> = hits.by_ref().take(60).cloned().collect();
    (list, hits.next().is_some())
}

/// Who may use the remote: only phones of the profile that is playing on the PC right now (the one
/// the interface says is active), and only one phone of it. The newest phone of that profile takes over;
/// when the active profile changes the remote moves with it (to that profile's newest phone that asked
/// for it) or to nobody. Guests and other profiles never get it. Gamepads (the `pad` messages, for split
/// screen) have nothing to do with this and can be any number. A profile is its stable id, not its place
/// in the list.
#[derive(Default)]
struct Remote {
    /// the profile playing on the PC: (id, name); none while "Who is playing?" is up
    active: Option<(i64, String)>,
    holder: Option<(u32, i64)>,
    /// phones that asked for the remote, oldest first: (connection, profile)
    askers: Vec<(u32, i64)>,
}

#[derive(Debug, PartialEq, Eq, Clone)]
enum Status {
    On,
    /// joined as a guest: gamepad only
    Guest,
    /// nobody is playing on the PC yet
    Nobody,
    /// another profile is playing; its name
    Other(String),
    /// this profile's remote is on another phone
    Lost,
}

impl Remote {
    /// A phone shows its remote page: it is registered, and it takes the remote if its profile is the active one.
    fn ask(&mut self, conn: u32, account: Option<i64>) {
        let Some(acc) = account else { return };
        self.askers.retain(|(c, _)| *c != conn);
        self.askers.push((conn, acc));
        if self.active.as_ref().is_some_and(|(id, _)| *id == acc) { self.holder = Some((conn, acc)) }
    }
    fn status(&self, conn: u32, account: Option<i64>) -> Status {
        if self.is(conn) { return Status::On }
        let Some(acc) = account else { return Status::Guest };
        match &self.active {
            None => Status::Nobody,
            Some((id, _)) if *id == acc => Status::Lost,
            Some((_, name)) => Status::Other(name.clone()),
        }
    }
    /// The interface's active profile changed. The holder loses the remote unless it is of the new
    /// active profile; that profile's newest phone that asked gets it.
    fn set_active(&mut self, active: Option<(i64, String)>) {
        self.active = active;
        let id = self.active.as_ref().map(|(i, _)| *i);
        if self.holder.is_some_and(|(_, a)| Some(a) != id) { self.holder = None }
        if self.holder.is_none() {
            if let Some(id) = id { self.holder = self.askers.iter().rev().find(|(_, a)| *a == id).copied() }
        }
    }
    fn is(&self, conn: u32) -> bool { self.holder.is_some_and(|(c, _)| c == conn) }
    fn release(&mut self, conn: u32) {
        self.askers.retain(|(c, _)| *c != conn);
        if self.is(conn) { self.holder = None }
    }
}

static SERVER: OnceLock<Arc<Server>> = OnceLock::new();

/// The text field that Obsydyn shows on the TV right now (the on-screen keyboard): a counter that goes up
/// on every change, and its title and text. Only the phone that holds the remote is shown it, so only the
/// active profile's phone can type into it. Fields for secrets are never put here.
static FIELD: Mutex<(u64, Option<(String, String)>)> = Mutex::new((0, None));

/// Clean text from a phone: no control characters (new lines only where allowed), a length limit.
fn clean_text(s: &str, max: usize, lines: bool) -> String { s.chars().filter(|c| !c.is_control() || (lines && *c == '\n')).take(max).collect() }

/// The interface shows or closes a text field (open with its title and the text so far).
#[tauri::command(async)]
pub fn phone_field(open: bool, title: String, value: String) {
    if let Ok(mut f) = FIELD.lock() {
        let next = open.then(|| (clean_text(&title, 80, false), clean_text(&value, 400, false)));
        if f.1 != next { f.0 += 1; f.1 = next }
    }
}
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

pub fn qr_svg(text: &str) -> String {
    qrcode::QrCode::new(text.as_bytes()).map(|c| c.render::<qrcode::render::svg::Color>().min_dimensions(320, 320).quiet_zone(true).dark_color(qrcode::render::svg::Color("#0a0c14")).light_color(qrcode::render::svg::Color("#ffffff")).build()).unwrap_or_default()
}

/// Same drawing, but with error correction level H (about 30 % may be hidden): for codes that carry an icon in the middle.
/// The icon covers at most a quarter of the width, which is well inside what level H can repair.
pub fn qr_svg_h(text: &str) -> String {
    qrcode::QrCode::with_error_correction_level(text.as_bytes(), qrcode::EcLevel::H).map(|c| c.render::<qrcode::render::svg::Color>().min_dimensions(320, 320).quiet_zone(true).dark_color(qrcode::render::svg::Color("#0a0c14")).light_color(qrcode::render::svg::Color("#ffffff")).build()).unwrap_or_default()
}

#[cfg(windows)]
fn driver() -> bool { vigem_client::Client::connect().is_ok() }
#[cfg(target_os = "linux")]
fn driver() -> bool { crate::linuxpad::uinput_ok() }
#[cfg(not(any(windows, target_os = "linux")))]
fn driver() -> bool { false }

/// Starts the server (once) and says how to reach it.
pub fn start(app: AppHandle) -> Result<PhoneInfo, String> {
    if let Some(s) = SERVER.get() { return Ok(PhoneInfo { url: s.url.clone(), qr: qr_svg(&s.url), pad: driver(), types: crate::cursor::types_text() }) }
    let listener = (PORT..PORT + 20).find_map(|p| TcpListener::bind(("0.0.0.0", p)).ok()).ok_or("No free network port for the phone page")?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let key = random_key();
    let url = format!("http://{}:{port}/?k={key}", lan_ip());
    let s = Arc::new(Server { key, url: url.clone(), profiles: Mutex::new(json!([])), waiting: Default::default(), seats: Default::default(), kick: Default::default(), remote: Default::default(), bad: Default::default() });
    let _ = SERVER.set(s.clone());
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (s, app) = (s.clone(), app.clone());
            std::thread::spawn(move || { let _ = serve(stream, &s, &app); });
        }
    });
    Ok(PhoneInfo { url: url.clone(), qr: qr_svg(&url), pad: driver(), types: crate::cursor::types_text() })
}

pub fn set_profiles(list: Value) { if let Some(s) = SERVER.get() { *s.profiles.lock().unwrap_or_else(|e| e.into_inner()) = list } }

/// The interface's answer to a join: ok, or why not (a wrong PIN).
pub fn reply(id: u32, answer: Value) { if let Some(tx) = SERVER.get().and_then(|s| s.waiting.lock().unwrap_or_else(|e| e.into_inner()).remove(&id)) { let _ = tx.send(answer); } }

/// The profile that is playing on the PC now (its stable id and name), or none on "Who is playing?".
pub fn set_active(id: Option<i64>, name: String) { if let Some(s) = SERVER.get() { s.remote.lock().unwrap_or_else(|e| e.into_inner()).set_active(id.map(|i| (i, name))) } }

pub fn seats() -> Vec<PhoneSeat> { SERVER.get().map(|s| s.seats.lock().unwrap_or_else(|e| e.into_inner()).values().cloned().collect()).unwrap_or_default() }

pub fn kick(id: u32) { if let Some(s) = SERVER.get() { s.kick.lock().unwrap_or_else(|e| e.into_inner()).push(id) } }

fn key_ok(s: &Server, path: &str) -> bool { path.split(['?', '&']).any(|p| p.strip_prefix("k=").is_some_and(|k| k == s.key)) }

fn serve(mut stream: TcpStream, s: &Arc<Server>, app: &AppHandle) -> Result<(), String> {
    stream.set_read_timeout(Some(Duration::from_secs(10))).ok();
    let peer = stream.peer_addr().map_err(|e| e.to_string())?.ip();
    if !home_peer(peer) { return Err("not from the home network".into()) }
    let mut head = [0u8; 2048];
    let n = stream.peek(&mut head).map_err(|e| e.to_string())?;
    let req = String::from_utf8_lossy(&head[..n]).to_string();
    let path = req.split_whitespace().nth(1).unwrap_or("/").to_string();
    // too many wrong keys from this address: nothing is answered for a while (captures have their own token)
    if !path.starts_with("/share/") && !path.starts_with("/pics") {
        let mut bad = s.bad.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        if bad.len() > 512 { bad.retain(|_, r| r.left(now, BAD_PER_SEC, BAD_BURST) < BAD_BURST) }
        if key_ok(s, &path) { if bad.get(&peer).is_some_and(|r| r.left(now, BAD_PER_SEC, BAD_BURST) < 1.0) { return Err("too many tries".into()) } }
        else if !bad.entry(peer).or_default().take(now, BAD_PER_SEC, BAD_BURST) { return Err("too many tries".into()) }
    }
    // the own-pictures page has its own one-time token (and may only add)
    if path.starts_with("/pics") {
        if !crate::pics::knows(&path) {
            let mut bad = s.bad.lock().unwrap_or_else(|e| e.into_inner());
            if !bad.entry(peer).or_default().take(Instant::now(), BAD_PER_SEC, BAD_BURST) { return Err("too many tries".into()) }
        }
        stream.set_read_timeout(Some(Duration::from_secs(20))).ok();
        crate::pics::serve(&mut stream);
        return Ok(());
    }
    if !req.to_ascii_lowercase().contains("upgrade: websocket") {
        let mut sink = vec![0u8; n];
        let _ = stream.read(&mut sink);
        if let Some(tok) = path.strip_prefix("/share/") { crate::share::serve(&mut stream, tok.split(['?', '#']).next().unwrap_or("")); return Ok(()) }
        // a clip cut for this phone: the token alone is not enough, the pairing key is asked too
        if let Some(tok) = path.strip_prefix("/clip/") {
            let tok = tok.split(['?', '#']).next().unwrap_or("");
            if key_ok(s, &path) && crate::clipedit::offered(tok) { crate::share::serve_bound(&mut stream, tok); return Ok(()) }
        }
        let (code, kind, body) = if path.starts_with("/?") && key_ok(s, &path) { ("200 OK", "text/html; charset=utf-8", PAGE.to_string()) }
            else { ("403 Forbidden", "text/plain", "Scan the QR code on the TV again.".to_string()) };
        let _ = write!(stream, "HTTP/1.1 {code}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}", body.len());
        return Ok(());
    }
    if !path.starts_with("/ws") || !key_ok(s, &path) { return Err("wrong key".into()) }
    use tungstenite::handshake::server::{ErrorResponse, Request, Response};
    let check = |req: &Request, res: Response| {
        let h = |n: &str| req.headers().get(n).and_then(|v| v.to_str().ok());
        if origin_ok(h("origin"), h("host")) { return Ok(res) }
        let mut no = ErrorResponse::new(None);
        *no.status_mut() = tungstenite::http::StatusCode::FORBIDDEN;
        Err(no)
    };
    let mut ws = tungstenite::accept_hdr(stream, check).map_err(|e| e.to_string())?;
    ws.get_mut().set_read_timeout(Some(Duration::from_millis(250))).ok();
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let send = |ws: &mut tungstenite::WebSocket<TcpStream>, v: Value| ws.send(tungstenite::Message::Text(v.to_string()));
    send(&mut ws, json!({ "t": "hello", "profiles": *s.profiles.lock().unwrap_or_else(|e| e.into_inner()), "pad": driver() })).map_err(|e| e.to_string())?;
    stream_nodelay(&ws);
    let mut pad = Pad::default();
    let mut touchpad = crate::cursor::Session::default();
    let mut padkeys = crate::cursor::PadKeys::default();
    let mut wrong = 0;
    let mut joined = false;
    let mut account: Option<i64> = None;
    let mut asked = false;
    let mut last: Option<Status> = None;
    let mut field_seen: (u64, bool) = (0, false);
    let mut file_seen = String::new();
    let mut round_seen = 0u64;
    let (mut searches, mut starts) = (Rate::default(), Rate::default());
    let mut answer: Option<std::sync::mpsc::Receiver<Value>> = None;
    loop {
        if s.kick.lock().unwrap_or_else(|e| e.into_inner()).contains(&id) { let _ = send(&mut ws, json!({ "t": "bye" })); break }
        if let Some(rx) = &answer {
            if let Ok(a) = rx.try_recv() {
                answer = None;
                if a["ok"].as_bool() == Some(true) {
                    joined = true;
                    account = a["id"].as_i64();
                    let seat = PhoneSeat { id, name: a["name"].as_str().unwrap_or("Guest").into(), color: a["color"].as_str().unwrap_or("#7aa2ff").into(), device: a["device"].as_str().unwrap_or("Phone").into() };
                    let player = { let mut seats = s.seats.lock().unwrap_or_else(|e| e.into_inner()); seats.insert(id, seat.clone()); player_number(seats.keys().copied(), id) };
                    pad.plug();
                    let _ = app.emit("phone-seats", seats());
                    let _ = send(&mut ws, json!({ "t": "joined", "name": seat.name, "color": seat.color, "pad": pad.real(), "player": player, "kc": crate::kidtime::is_parent(app, account) }));
                    let _ = send(&mut ws, crate::phoneprices::message(account));
                } else {
                    wrong += 1;
                    let _ = send(&mut ws, json!({ "t": "denied", "why": a["why"] }));
                    if wrong >= 5 { break }
                }
            }
        }
        // the remote moved (another phone, another profile playing): tell this phone, and let go of anything held
        if asked {
            let st = s.remote.lock().unwrap_or_else(|e| e.into_inner()).status(id, account);
            if last.as_ref() != Some(&st) {
                if last == Some(Status::On) { touchpad.release() }
                let (state, name) = match &st { Status::On => ("on", String::new()), Status::Guest => ("guest", String::new()), Status::Nobody => ("nobody", String::new()), Status::Other(n) => ("other", n.clone()), Status::Lost => ("lost", String::new()) };
                let _ = send(&mut ws, json!({ "t": "remote", "state": state, "name": name }));
                last = Some(st);
            }
        }
        // a clip the TV offers to this profile's phone
        if joined { if let Some(m) = crate::clipedit::phone_message(account, &mut file_seen) { let _ = send(&mut ws, m); } }
        // a game round that starts soon
        if joined { if let Some(m) = crate::phoneprices::round_message(account, &mut round_seen, obsydyn_core::store::unix_now() as i64 * 1000) { let _ = send(&mut ws, m); } }
        // the TV's text field, for the phone that holds the remote
        if joined {
            let rem = s.remote.lock().unwrap_or_else(|e| e.into_inner()).is(id);
            let ver = FIELD.lock().map(|f| f.0).unwrap_or(0);
            if (ver, rem) != field_seen {
                field_seen = (ver, rem);
                let f = if rem { FIELD.lock().ok().and_then(|f| f.1.clone()) } else { None };
                let _ = send(&mut ws, match f { Some((title, value)) => json!({ "t": "field", "open": true, "title": title, "value": value }), None => json!({ "t": "field", "open": false }) });
            }
        }
        // with Obsydyn closed the phone moves no pointer and types nothing on the desktop
        let is_remote = || crate::gate::main_alive(app) && s.remote.lock().unwrap_or_else(|e| e.into_inner()).is(id);
        match ws.read() {
            Ok(tungstenite::Message::Text(t)) => {
                let Ok(m) = serde_json::from_str::<Value>(&t) else { continue };
                match m["t"].as_str().unwrap_or("") {
                    "join" if !joined && answer.is_none() => {
                        let (tx, rx) = channel();
                        s.waiting.lock().unwrap_or_else(|e| e.into_inner()).insert(id, tx);
                        answer = Some(rx);
                        let _ = app.emit("phone-join", json!({ "id": id, "profile": m["profile"], "pin": m["pin"], "device": m["device"] }));
                    }
                    "pad" if joined => {
                        let v: Vec<i64> = m["s"].as_array().map(|a| a.iter().map(|x| x.as_i64().unwrap_or(0)).collect()).unwrap_or_default();
                        if v.len() == 7 {
                            let st = [v[0] as u16 as i64, v[1], v[2], v[3], v[4], v[5], v[6]];
                            // a gamepad only ever feeds the virtual pad or Obsydyn's menus; only the remote phone may press keys elsewhere
                            if !pad.update(&st) && !(is_remote() && crate::cursor::route_pad(app, &mut padkeys, &st)) { let _ = app.emit("phone-pad", (id, st)); }
                        }
                    }
                    // time codes, the lock and waking the PC: only the family manager's phone (joined with the PIN)
                    "kc_report" if joined && crate::kidtime::is_parent(app, account) => { let r = crate::parentrep::phone_report(app, account); let _ = send(&mut ws, r); }
                    "kc_state" | "kc_new" | "kc_revoke" | "kc_unlock" | "kc_lock" | "kc_end" | "kc_wake" if joined => { let r = crate::kidtime::phone(app, account, &m); let _ = send(&mut ws, r); }
                    "remote" if joined => { s.remote.lock().unwrap_or_else(|e| e.into_inner()).ask(id, account); asked = true; }
                    "key" if joined && is_remote() => { let k = m["k"].as_str().unwrap_or(""); if !crate::cursor::route_key(app, k) { let _ = app.emit("phone-key", k); } }
                    "text" if joined && is_remote() => { let v = m["v"].as_str().unwrap_or(""); if !touchpad.route_text(app, v) { let _ = app.emit("phone-text", v); } }
                    // typing into the TV's text field, and its Enter
                    "ftext" | "fsubmit" if joined && is_remote() && FIELD.lock().map(|f| f.1.is_some()).unwrap_or(false) => {
                        let v = clean_text(m["v"].as_str().unwrap_or(""), 400, false);
                        let _ = app.emit("phone-field", json!({ "v": v, "submit": m["t"] == "fsubmit" }));
                    }
                    // the games list and starting one, for the remote phone only; the interface starts it the usual way
                    "games" if joined && is_remote() && searches.take(Instant::now(), 8.0, 16.0) => {
                        let q = clean_text(m["q"].as_str().unwrap_or(""), 60, false);
                        let (list, more) = find_games(&GAMES.lock().unwrap_or_else(|e| e.into_inner()), &q);
                        let _ = send(&mut ws, json!({ "t": "games", "q": q, "list": list, "more": more }));
                    }
                    "play" if joined && is_remote() && starts.take(Instant::now(), 0.5, 1.0) => {
                        let want = m["id"].as_str().unwrap_or("");
                        let hit = GAMES.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|g| g.id == want).cloned();
                        if let Some(g) = hit {
                            let _ = app.emit("phone-play", &g.id);
                            let _ = send(&mut ws, json!({ "t": "playing", "title": g.title }));
                        }
                    }
                    // a spoken search from the phone's browser (its own speech recognition): Find and Voice take the text
                    "voice" if joined && is_remote() => {
                        let v = clean_text(m["text"].as_str().unwrap_or(""), 200, false);
                        let v = v.trim();
                        if !v.is_empty() { let _ = app.emit("phone-voice", v); }
                    }
                    // the touchpad: moves, clicks, scrolling, typing (see cursor.rs)
                    "mv" | "click" | "btn" | "scroll" | "type" | "mode" if joined && is_remote() => { if let Some(c) = crate::cursor::parse(&m) { touchpad.handle(app, c) } }
                    _ => {}
                }
            }
            Ok(tungstenite::Message::Close(_)) => break,
            Ok(_) => {}
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {}
            Err(_) => break,
        }
    }
    s.waiting.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
    s.remote.lock().unwrap_or_else(|e| e.into_inner()).release(id);
    s.kick.lock().unwrap_or_else(|e| e.into_inner()).retain(|k| *k != id);
    if s.seats.lock().unwrap_or_else(|e| e.into_inner()).remove(&id).is_some() { let _ = app.emit("phone-seats", seats()); }
    Ok(())
}

/// A phone's player number: its place among the phones that are joined, oldest first (1 for the first one).
fn player_number(ids: impl Iterator<Item = u32>, id: u32) -> u32 { ids.filter(|k| *k <= id).count() as u32 }

fn stream_nodelay(ws: &tungstenite::WebSocket<TcpStream>) { let _ = ws.get_ref().set_nodelay(true); }

/// The virtual controller of one phone (Windows: ViGEmBus, Linux: uinput), removed when the phone leaves.
#[derive(Default)]
struct Pad {
    #[cfg(windows)]
    target: Option<vigem_client::Xbox360Wired<vigem_client::Client>>,
    #[cfg(target_os = "linux")]
    target: Option<crate::linuxpad::Virtual>,
}

/// The phone page's seven numbers as a controller's state.
#[cfg(any(target_os = "linux", test))]
fn phone_state(s: &[i64; 7]) -> crate::remap::XState {
    let ax = |v: i64| v.clamp(-32767, 32767) as i16;
    let pull = |v: i64| v.clamp(0, 255) as u8;
    crate::remap::XState { buttons: s[0] as u16, lx: ax(s[1]), ly: ax(s[2]), rx: ax(s[3]), ry: ax(s[4]), lt: pull(s[5]), rt: pull(s[6]) }
}

impl Pad {
    #[cfg(windows)]
    fn plug(&mut self) {
        let Ok(c) = vigem_client::Client::connect() else { return };
        let mut t = vigem_client::Xbox360Wired::new(c, vigem_client::TargetId::XBOX360_WIRED);
        if t.plugin().is_ok() && t.wait_ready().is_ok() { self.target = Some(t) }
    }
    #[cfg(target_os = "linux")]
    fn plug(&mut self) { self.target = crate::linuxpad::Virtual::plain() }
    #[cfg(not(any(windows, target_os = "linux")))]
    fn plug(&mut self) {}
    #[cfg(any(windows, target_os = "linux"))]
    fn real(&self) -> bool { self.target.is_some() }
    #[cfg(not(any(windows, target_os = "linux")))]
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
    #[cfg(target_os = "linux")]
    fn update(&mut self, s: &[i64; 7]) -> bool {
        let Some(t) = self.target.as_mut() else { return false };
        t.update(&phone_state(s));
        true
    }
    #[cfg(not(any(windows, target_os = "linux")))]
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
    fn a_phones_numbers_become_a_controller() {
        let s = phone_state(&[4096, -40000, 32767, 5, -5, 300, -1]);
        assert_eq!(s, crate::remap::XState { buttons: 4096, lx: -32767, ly: 32767, rx: 5, ry: -5, lt: 255, rt: 0 });
    }
    #[test]
    fn keys_are_long_and_different() {
        let (a, b) = (random_key(), random_key());
        assert_eq!(a.len(), 32);
        assert_ne!(a, b);
    }
    #[test]
    fn only_the_right_key_opens() {
        let s = Server { key: "abc".into(), url: String::new(), profiles: Mutex::new(json!([])), waiting: Default::default(), seats: Default::default(), kick: Default::default(), remote: Default::default(), bad: Default::default() };
        assert!(key_ok(&s, "/?k=abc"));
        assert!(key_ok(&s, "/ws?x=1&k=abc"));
        assert!(!key_ok(&s, "/?k=abcd"));
        assert!(!key_ok(&s, "/"));
    }
    fn active(id: i64) -> Option<(i64, String)> { Some((id, format!("P{id}"))) }
    #[test]
    fn guests_never_get_the_remote() {
        let mut r = Remote::default();
        r.set_active(active(1));
        r.ask(1, None);
        assert!(!r.is(1));
        assert_eq!(r.status(1, None), Status::Guest);
    }
    #[test]
    fn the_active_profile_gets_it_and_asking_again_is_fine() {
        let mut r = Remote::default();
        r.set_active(active(7));
        r.ask(1, Some(7));
        r.ask(1, Some(7));
        assert!(r.is(1));
        assert_eq!(r.status(1, Some(7)), Status::On);
    }
    #[test]
    fn a_profile_that_is_not_active_is_refused() {
        let mut r = Remote::default();
        r.set_active(active(7));
        r.ask(2, Some(8));
        assert!(!r.is(2));
        assert_eq!(r.status(2, Some(8)), Status::Other("P7".into()));
        // and it cannot take it over by asking again
        r.ask(2, Some(8));
        assert!(!r.is(2));
    }
    #[test]
    fn the_newest_phone_of_the_active_profile_takes_over_and_can_be_taken_back() {
        let mut r = Remote::default();
        r.set_active(active(7));
        r.ask(1, Some(7));
        r.ask(2, Some(7));
        assert!(r.is(2) && !r.is(1));
        assert_eq!(r.status(1, Some(7)), Status::Lost);
        r.ask(1, Some(7));
        assert!(r.is(1) && !r.is(2));
    }
    #[test]
    fn nobody_active_means_no_remote() {
        let mut r = Remote::default();
        r.ask(1, Some(7));
        assert!(!r.is(1));
        assert_eq!(r.status(1, Some(7)), Status::Nobody);
        r.set_active(active(7));
        assert!(r.is(1), "the phone that was waiting gets it when its profile starts");
        r.set_active(None);
        assert!(!r.is(1));
        assert_eq!(r.status(1, Some(7)), Status::Nobody);
    }
    #[test]
    fn switching_profile_moves_the_remote() {
        let mut r = Remote::default();
        r.set_active(active(7));
        r.ask(1, Some(7));
        r.ask(2, Some(8));
        r.ask(3, Some(8));
        assert!(r.is(1));
        r.set_active(active(8));
        assert!(!r.is(1) && r.is(3), "the newest phone of the new profile");
        assert_eq!(r.status(1, Some(7)), Status::Other("P8".into()));
        assert_eq!(r.status(2, Some(8)), Status::Lost);
        r.set_active(active(7));
        assert!(r.is(1) && !r.is(3));
    }
    #[test]
    fn the_same_profile_switching_to_itself_keeps_its_phone() {
        let mut r = Remote::default();
        r.set_active(active(7));
        r.ask(1, Some(7));
        r.set_active(active(7));
        assert!(r.is(1));
    }
    #[test]
    fn gamepads_do_not_touch_the_remote() {
        // any number of phones can be gamepads: they never ask, so the remote stays where it is
        let mut r = Remote::default();
        r.set_active(active(7));
        r.ask(1, Some(7));
        for id in 2..8 { assert!(!r.is(id)); }
        r.ask(9, None);
        assert!(r.is(1) && !r.is(9));
    }
    #[test]
    fn disconnecting_frees_the_slot() {
        let mut r = Remote::default();
        r.set_active(active(7));
        r.ask(1, Some(7));
        r.release(2);
        assert!(r.is(1), "another phone leaving changes nothing");
        r.release(1);
        assert!(!r.is(1));
        r.set_active(active(7));
        assert!(!r.is(1), "a phone that left does not get it back");
        r.ask(3, Some(7));
        assert!(r.is(3));
    }
    #[test]
    fn phone_text_is_cleaned() {
        assert_eq!(clean_text("a\u{7}b\nc", 10, false), "abc");
        assert_eq!(clean_text("a\nb", 10, true), "a\nb");
        assert_eq!(clean_text(&"x".repeat(900), 400, false).len(), 400);
    }
    #[test]
    fn the_text_field_counter_only_moves_on_a_change() {
        phone_field(true, "Name".into(), "a".into());
        let v1 = FIELD.lock().unwrap_or_else(|e| e.into_inner()).0;
        phone_field(true, "Name".into(), "a".into());
        assert_eq!(FIELD.lock().unwrap_or_else(|e| e.into_inner()).0, v1);
        phone_field(true, "Name".into(), "ab".into());
        assert_eq!(FIELD.lock().unwrap_or_else(|e| e.into_inner()).0, v1 + 1);
        phone_field(false, String::new(), String::new());
        assert!(FIELD.lock().unwrap_or_else(|e| e.into_inner()).1.is_none());
    }
    #[test]
    fn player_numbers_follow_the_order_of_joining() {
        assert_eq!(player_number([3u32, 5, 9].into_iter(), 3), 1);
        assert_eq!(player_number([3u32, 5, 9].into_iter(), 9), 3);
        // a phone that left gives its number back
        assert_eq!(player_number([5u32, 9].into_iter(), 9), 2);
    }
    #[test]
    fn the_page_speaks_the_protocol_the_server_reads() {
        // every message the page sends must be one the server handles, and the page must stay one self-contained file
        for m in ["\"join\"", "t: 'pad'", "t: 'key'", "t: 'mv'", "t: 'click'", "t: 'btn'", "t: 'scroll'", "t: 'type'", "t: 'mode'", "t: 'remote'", "t: 'ftext'", "t: 'fsubmit'", "t: 'voice'", "t: 'games'", "t: 'play'"] {
            let m = m.replace("\"join\"", "t: 'join'");
            assert!(PAGE.contains(&m), "{m}");
        }
        assert!(!PAGE.contains("src=\"http") && !PAGE.contains("href=\"http") && !PAGE.contains("fetch("));
        // the pad state is the seven numbers `pad` expects
        assert!(PAGE.contains("s: [st.b, st.lx, st.ly, st.rx, st.ry, st.lt, st.rt]"));
    }
    #[test]
    fn level_h_code_still_scans_with_the_centre_covered() {
        use qrcode::{Color, EcLevel, QrCode};
        for text in ["https://b1progame.github.io/Obsydyn/setup/google-home/", "http://192.168.1.20:47810/?k=0123456789abcdef"] {
            let code = QrCode::with_error_correction_level(text.as_bytes(), EcLevel::H).unwrap();
            let (n, scale, quiet) = (code.width(), 8usize, 4usize);
            let side = (n + 2 * quiet) * scale;
            let mut img = vec![255u8; side * side];
            for (i, c) in code.to_colors().iter().enumerate() {
                if *c == Color::Dark {
                    let (mx, my) = ((i % n + quiet) * scale, (i / n + quiet) * scale);
                    for y in my..my + scale { for x in mx..mx + scale { img[y * side + x] = 10 } }
                }
            }
            // a white square over the middle: 26 % of the code's width, more than the 22 % the app draws
            let w = n * scale * 26 / 100;
            let (a, b) = ((side - w) / 2, (side + w) / 2);
            for y in a..b { for x in a..b { img[y * side + x] = 255 } }
            let mut p = rqrr::PreparedImage::prepare_from_greyscale(side, side, |x, y| img[y * side + x]);
            let grids = p.detect_grids();
            assert_eq!(grids.len(), 1, "no code found for {text}");
            let (_, got) = grids[0].decode().expect("decode");
            assert_eq!(got, text);
        }
        assert!(qr_svg_h("x").contains("<svg"));
    }
    #[test]
    fn only_the_home_network_is_answered() {
        for ok in ["127.0.0.1", "192.168.1.20", "10.0.0.5", "172.16.4.1", "169.254.1.1", "::1", "fe80::1", "fd00::2", "::ffff:192.168.0.9"] {
            assert!(home_peer(ok.parse().unwrap()), "{ok}");
        }
        for no in ["8.8.8.8", "100.64.0.1", "172.32.0.1", "2001:db8::1", "::ffff:8.8.8.8"] {
            assert!(!home_peer(no.parse().unwrap()), "{no}");
        }
    }
    #[test]
    fn the_socket_only_takes_its_own_page() {
        let host = Some("192.168.1.2:47800");
        assert!(origin_ok(None, host));
        assert!(origin_ok(Some("http://192.168.1.2:47800"), host));
        assert!(!origin_ok(Some("http://evil.example"), host));
        assert!(!origin_ok(Some("null"), host));
        assert!(!origin_ok(Some("http://192.168.1.2:47800"), None));
    }
    #[test]
    fn tries_run_out_and_come_back() {
        let (mut r, t) = (Rate::default(), Instant::now());
        assert!((0..3).all(|_| r.take(t, 1.0, 3.0)));
        assert!(!r.take(t, 1.0, 3.0));
        assert!(r.take(t + Duration::from_secs(1), 1.0, 3.0));
        assert!(!r.take(t + Duration::from_secs(1), 1.0, 3.0));
    }
    #[test]
    fn games_are_found_by_every_word_and_cut_at_sixty() {
        let g = |t: String| PhoneGame { id: t.clone(), title: t };
        let mut all: Vec<PhoneGame> = (0..70).map(|i| g(format!("Game {i}"))).collect();
        all.push(g("Hollow Skies".into()));
        let (list, more) = find_games(&all, "");
        assert!(list.len() == 60 && more);
        let (list, more) = find_games(&all, "SKIES hol");
        assert_eq!(list.iter().map(|x| x.title.as_str()).collect::<Vec<_>>(), ["Hollow Skies"]);
        assert!(!more);
    }
    #[test]
    fn draws_a_qr_code() { assert!(qr_svg("http://192.168.1.2:47800/?k=x").contains("<svg")); }
}
