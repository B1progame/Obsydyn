//! LAN party: other Obsydyn PCs on the same network, the games you have in common, a game's own server
//! program started from its folder, and an invite to join. Local network only: nothing goes through the internet.
//!
//! Off until the person turns it on. While on, this PC announces itself on the network (mDNS `_obsydyn._tcp`)
//! and answers one small question from private network addresses only: its name and the titles of its
//! installed games. Nothing else is shared, and no game is touched.
use mdns_sd::{ServiceDaemon, ServiceEvent, ServiceInfo};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const TYPE: &str = "_obsydyn._tcp.local.";
const MAX_GAMES: usize = 3000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Hosting { pub game: String, pub note: String, pub port: u16 }

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Invite { pub from: String, pub game: String, pub note: String, pub addr: String, pub port: u16, pub at: i64 }

#[derive(Serialize, Clone, Debug, Default)]
pub struct Peer { pub name: String, pub addr: String, pub port: u16, pub games: usize, pub common: Vec<String>, pub hosting: Option<Hosting> }

#[derive(Serialize, Deserialize, Default)]
struct Reply { name: String, #[serde(default)] games: Vec<String>, #[serde(default)] host: Option<Hosting> }

#[derive(Deserialize)]
struct Ask { op: String, #[serde(default)] from: String, #[serde(default)] game: String, #[serde(default)] note: String, #[serde(default)] port: u16 }

struct Live { daemon: ServiceDaemon, fullname: String, port: u16, stop: Arc<AtomicBool> }

static LIVE: Mutex<Option<Live>> = Mutex::new(None);
static GAMES: Mutex<Vec<String>> = Mutex::new(Vec::new());
static HOST: Mutex<Option<Hosting>> = Mutex::new(None);
static INVITES: Mutex<Vec<Invite>> = Mutex::new(Vec::new());
static HANDLE: std::sync::OnceLock<tauri::AppHandle> = std::sync::OnceLock::new();

// ---------------------------------------------------------------- pure parts

/// A title as comparable text: letters and digits only, lower case. "The Witcher 3: Wild Hunt" = "the witcher 3 wild hunt".
pub fn norm(t: &str) -> String { t.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

/// The games in both lists, with this PC's spelling, in this PC's order.
pub fn common(mine: &[String], theirs: &[String]) -> Vec<String> {
    let set: std::collections::HashSet<String> = theirs.iter().map(|t| norm(t)).filter(|t| !t.is_empty()).collect();
    let mut seen = std::collections::HashSet::new();
    mine.iter().filter(|t| { let n = norm(t); !n.is_empty() && set.contains(&n) && seen.insert(n) }).cloned().collect()
}

/// Whether an address belongs to the home network: private, link-local or this PC. Only these may ask.
pub fn is_lan(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => a.is_private() || a.is_loopback() || a.is_link_local(),
        IpAddr::V6(a) => a.is_loopback() || (a.segments()[0] & 0xffc0) == 0xfe80 || (a.segments()[0] & 0xfe00) == 0xfc00,
    }
}

/// Program names that look like a game's own server: "Server", "Dedicated", "srcds", "start_server".
pub fn looks_like_server(file: &str) -> bool {
    let n = file.to_lowercase();
    let ext = n.rsplit('.').next().unwrap_or("");
    if !["exe", "bat", "cmd", "sh", "x86_64"].contains(&ext) && n.contains('.') { return false }
    if ["unins", "crash", "launcher", "setup", "install", "redist", "vc_redist", "easyanticheat", "battleye"].iter().any(|w| n.contains(w)) { return false }
    ["server", "dedicated", "srcds"].iter().any(|w| n.contains(w))
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ServerProg { pub path: String, pub name: String }

/// Server programs in a game's folder (two levels deep), the most plainly named first.
pub fn find_servers(folder: &std::path::Path) -> Vec<ServerProg> {
    fn look(dir: &std::path::Path, depth: usize, out: &mut Vec<ServerProg>) {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            if p.is_dir() { if depth > 0 && !crate::filepatch::anticheat_names(&name) { look(&p, depth - 1, out) } }
            else if looks_like_server(&name) && !crate::filepatch::anticheat_names(&name) { out.push(ServerProg { path: p.to_string_lossy().to_string(), name }) }
        }
    }
    let mut v = Vec::new();
    look(folder, 2, &mut v);
    v.sort_by_key(|s| (s.path.matches(['/', '\\']).count(), s.name.to_lowercase()));
    v.truncate(8);
    v
}

fn device() -> String { std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).ok().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| "This PC".into()).chars().take(40).collect() }

fn local_ip() -> Option<IpAddr> {
    let s = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    s.local_addr().ok().map(|a| a.ip())
}

fn lock<T>(m: &'static Mutex<T>) -> std::sync::MutexGuard<'static, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

// ---------------------------------------------------------------- the answering side

fn answer(mut s: TcpStream) {
    let ok = s.peer_addr().map(|a| is_lan(a.ip())).unwrap_or(false);
    if !ok { return }
    let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = s.set_write_timeout(Some(Duration::from_secs(2)));
    let mut line = String::new();
    if BufReader::new((&s).take(4096)).read_line(&mut line).is_err() { return }
    let Ok(ask) = serde_json::from_str::<Ask>(line.trim()) else { return };
    match ask.op.as_str() {
        "games" => {
            let r = Reply { name: device(), games: lock(&GAMES).iter().take(MAX_GAMES).cloned().collect(), host: lock(&HOST).clone() };
            let _ = writeln!(s, "{}", serde_json::to_string(&r).unwrap_or_default());
        }
        "invite" => {
            let addr = s.peer_addr().map(|a| a.ip().to_string()).unwrap_or_default();
            let inv = Invite { from: ask.from.chars().take(40).collect(), game: ask.game.chars().take(80).collect(), note: ask.note.chars().take(80).collect(), addr, port: ask.port, at: obsydyn_core::store::unix_now() };
            let mut q = lock(&INVITES);
            if !q.iter().any(|i| i.addr == inv.addr && i.game == inv.game) { q.push(inv.clone()); if q.len() > 10 { q.remove(0); } }
            drop(q);
            if let Some(h) = HANDLE.get() { use tauri::Emitter; let _ = h.emit("lan-invite", &inv); }
            let _ = writeln!(s, "{{\"ok\":true}}");
        }
        _ => {}
    }
}

fn serve(l: TcpListener, stop: Arc<AtomicBool>) {
    let _ = l.set_nonblocking(true);
    while !stop.load(Ordering::Relaxed) {
        match l.accept() {
            Ok((s, _)) => { let _ = s.set_nonblocking(false); std::thread::spawn(move || answer(s)); }
            Err(_) => std::thread::sleep(Duration::from_millis(200)),
        }
    }
}

fn start(titles: Vec<String>) -> Result<u16, String> {
    *lock(&GAMES) = titles;
    if let Some(l) = lock(&LIVE).as_ref() { return Ok(l.port) }
    let l = TcpListener::bind(("0.0.0.0", 0)).map_err(|e| e.to_string())?;
    let port = l.local_addr().map_err(|e| e.to_string())?.port();
    let d = ServiceDaemon::new().map_err(|e| e.to_string())?;
    let name = device();
    let instance: String = format!("{}-{port}", name.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').collect::<String>());
    let host = format!("{instance}.local.");
    let info = ServiceInfo::new(TYPE, &instance, &host, "", port, &[("v", "1")][..]).map_err(|e| e.to_string())?.enable_addr_auto();
    let fullname = info.get_fullname().to_string();
    d.register(info).map_err(|e| e.to_string())?;
    let stop = Arc::new(AtomicBool::new(false));
    let s2 = stop.clone();
    std::thread::spawn(move || serve(l, s2));
    *lock(&LIVE) = Some(Live { daemon: d, fullname, port, stop });
    Ok(port)
}

fn stop() {
    *lock(&HOST) = None;
    if let Some(l) = lock(&LIVE).take() {
        l.stop.store(true, Ordering::Relaxed);
        if let Ok(rx) = l.daemon.unregister(&l.fullname) { let _ = rx.recv_timeout(Duration::from_secs(1)); }
        if let Ok(rx) = l.daemon.shutdown() { let _ = rx.recv_timeout(Duration::from_secs(2)); }
    }
}

// ---------------------------------------------------------------- the asking side

fn ask(addr: &str, port: u16, body: &str) -> Result<String, String> {
    let ip: IpAddr = addr.parse().map_err(|_| "Not an address".to_string())?;
    if !is_lan(ip) { return Err("Only PCs on your own network can be asked".into()) }
    let mut s = TcpStream::connect_timeout(&(ip, port).into(), Duration::from_secs(2)).map_err(|_| "That PC did not answer".to_string())?;
    let _ = s.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = s.set_write_timeout(Some(Duration::from_secs(2)));
    writeln!(s, "{body}").map_err(|e| e.to_string())?;
    let mut out = String::new();
    BufReader::new(s.take(1 << 20)).read_line(&mut out).map_err(|e| e.to_string())?;
    Ok(out)
}

fn scan(mine: &[String]) -> Vec<Peer> {
    let Ok(d) = ServiceDaemon::new() else { return vec![] };
    let Ok(rx) = d.browse(TYPE) else { return vec![] };
    let own_port = lock(&LIVE).as_ref().map(|l| l.port);
    let me = local_ip();
    let mut found: Vec<(String, u16)> = Vec::new();
    let end = std::time::Instant::now() + Duration::from_millis(3500);
    while let Some(left) = end.checked_duration_since(std::time::Instant::now()) {
        match rx.recv_timeout(left.min(Duration::from_millis(500))) {
            Ok(ServiceEvent::ServiceResolved(r)) => {
                let port = r.get_port();
                for a in r.get_addresses_v4() {
                    let ip = a.to_string();
                    let own = Some(port) == own_port && me.map(|m| m.to_string() == ip).unwrap_or(false);
                    if !own && is_lan(IpAddr::V4(a)) && !found.iter().any(|f| f.0 == ip && f.1 == port) { found.push((ip, port)); break }
                }
            }
            Ok(_) => {}
            Err(_) => {}
        }
    }
    let _ = d.stop_browse(TYPE);
    if let Ok(rx) = d.shutdown() { let _ = rx.recv_timeout(Duration::from_secs(1)); }
    let mut out = Vec::new();
    for (addr, port) in found {
        let Ok(t) = ask(&addr, port, "{\"op\":\"games\"}") else { continue };
        let Ok(r) = serde_json::from_str::<Reply>(t.trim()) else { continue };
        out.push(Peer { name: r.name.chars().take(40).collect(), common: common(mine, &r.games), games: r.games.len(), hosting: r.host, addr, port });
    }
    out.sort_by(|a, b| b.common.len().cmp(&a.common.len()).then(a.name.cmp(&b.name)));
    out
}

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
pub struct State { pub on: bool, pub name: String, pub ip: String, pub hosting: Option<Hosting>, pub invites: Vec<Invite> }

fn state() -> State {
    State { on: lock(&LIVE).is_some(), name: device(), ip: local_ip().map(|i| i.to_string()).unwrap_or_default(), hosting: lock(&HOST).clone(), invites: lock(&INVITES).clone() }
}

#[tauri::command]
pub async fn lan_state(h: tauri::AppHandle) -> State { let _ = HANDLE.set(h); state() }

/// Turns the announcing on or off. `titles`: the installed games' names, which are all that is shared.
#[tauri::command]
pub async fn lan_set(h: tauri::AppHandle, on: bool, titles: Vec<String>) -> Result<State, String> {
    let _ = HANDLE.set(h);
    tauri::async_runtime::spawn_blocking(move || { if on { start(titles).map(|_| ()) } else { stop(); Ok(()) } }).await.map_err(|e| e.to_string())??;
    Ok(state())
}

/// Looks for other Obsydyn PCs for a few seconds. Needs the announcing to be on.
#[tauri::command]
pub async fn lan_scan(titles: Vec<String>) -> Result<Vec<Peer>, String> {
    if lock(&LIVE).is_none() { return Err("Turn LAN party on first".into()) }
    *lock(&GAMES) = titles.clone();
    tauri::async_runtime::spawn_blocking(move || scan(&titles)).await.map_err(|e| e.to_string())
}

/// Says this PC hosts a game (shown to the others in their list), or stops hosting when `game` is empty.
#[tauri::command]
pub async fn lan_host(game: String, note: String, port: u16) -> Result<State, String> {
    if lock(&LIVE).is_none() { return Err("Turn LAN party on first".into()) }
    *lock(&HOST) = if game.trim().is_empty() { None } else { Some(Hosting { game: game.chars().take(80).collect(), note: note.chars().take(80).collect(), port }) };
    Ok(state())
}

#[tauri::command]
pub async fn lan_invite(addr: String, port: u16, game: String, note: String, host_port: u16) -> Result<(), String> {
    if lock(&LIVE).is_none() { return Err("Turn LAN party on first".into()) }
    let body = serde_json::json!({ "op": "invite", "from": device(), "game": game, "note": note, "port": host_port }).to_string();
    tauri::async_runtime::spawn_blocking(move || ask(&addr, port, &body).map(|_| ())).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn lan_invite_clear() -> State { lock(&INVITES).clear(); state() }

#[tauri::command]
pub async fn lan_servers(st: tauri::State<'_, Mutex<crate::App>>, game: String) -> Result<Vec<ServerProg>, String> {
    let g = { let a = st.lock().map_err(|e| e.to_string())?; a.store.get_game(&obsydyn_core::model::GameId(game)).map_err(|e| e.to_string())?.ok_or("Unknown game")? };
    let Some(f) = crate::game_folder(&g) else { return Ok(vec![]) };
    tauri::async_runtime::spawn_blocking(move || find_servers(&f)).await.map_err(|e| e.to_string())
}

/// Starts one of the server programs found in the game's own folder, from that folder. Nothing is changed in the game.
#[tauri::command]
pub async fn lan_server_start(st: tauri::State<'_, Mutex<crate::App>>, game: String, path: String) -> Result<(), String> {
    let g = { let a = st.lock().map_err(|e| e.to_string())?; a.store.get_game(&obsydyn_core::model::GameId(game)).map_err(|e| e.to_string())?.ok_or("Unknown game")? };
    let folder = crate::game_folder(&g).ok_or("Obsydyn cannot tell which folder this game lives in")?;
    let p = std::path::PathBuf::from(&path);
    let listed = find_servers(&folder).iter().any(|s| std::path::Path::new(&s.path) == p);
    if !listed { return Err("That is not a server program of this game".into()) }
    let cwd = p.parent().map(|x| x.to_path_buf()).unwrap_or(folder);
    let mut c = if cfg!(windows) { std::process::Command::new(&p) } else { obsydyn_core::host::command(&p) };
    c.current_dir(&cwd).stdin(std::process::Stdio::null()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0000_0010); /* a server keeps its own console window */ }
    c.spawn().map(|_| ()).map_err(|e| format!("Could not start it: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(a: &[&str]) -> Vec<String> { a.iter().map(|s| s.to_string()).collect() }

    #[test]
    fn titles_match_across_spelling() {
        assert_eq!(norm("The Witcher 3: Wild Hunt"), "thewitcher3wildhunt");
        let mine = v(&["Portal 2", "Hades", "the witcher 3 wild hunt", "Hades"]);
        let theirs = v(&["HADES", "Portal", "The Witcher 3: Wild Hunt", ""]);
        assert_eq!(common(&mine, &theirs), v(&["Hades", "the witcher 3 wild hunt"]));
        assert!(common(&mine, &[]).is_empty());
        assert!(common(&v(&["", "!!"]), &v(&["", "!!"])).is_empty());
    }

    #[test]
    fn only_the_home_network_may_ask() {
        assert!(is_lan("192.168.1.20".parse().unwrap()));
        assert!(is_lan("10.0.0.5".parse().unwrap()));
        assert!(is_lan("172.16.4.4".parse().unwrap()));
        assert!(is_lan("169.254.3.3".parse().unwrap()));
        assert!(is_lan("127.0.0.1".parse().unwrap()));
        assert!(is_lan("fe80::1".parse().unwrap()));
        assert!(!is_lan("8.8.8.8".parse().unwrap()));
        assert!(!is_lan("93.184.216.34".parse().unwrap()));
        assert!(!is_lan("2606:4700::1111".parse().unwrap()));
        assert!(ask("8.8.8.8", 80, "x").is_err());
    }

    #[test]
    fn server_programs_are_told_apart() {
        for ok in ["server.exe", "Dedicated_Server.bat", "srcds.exe", "start_server.sh", "ValheimServer.x86_64", "MyGame-Server.exe"] { assert!(looks_like_server(ok), "{ok}") }
        for no in ["game.exe", "UnityCrashHandler64.exe", "server.dll", "serverlist.txt", "unins000.exe", "EasyAntiCheat_Server.exe", "server_readme.pdf"] { assert!(!looks_like_server(no), "{no}") }
    }

    #[test]
    fn servers_are_found_in_the_folder_but_not_in_anti_cheat_folders() {
        let d = std::env::temp_dir().join(format!("obsydyn-lan-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("bin")).unwrap();
        std::fs::create_dir_all(d.join("EasyAntiCheat")).unwrap();
        std::fs::write(d.join("game.exe"), "").unwrap();
        std::fs::write(d.join("bin/dedicated_server.exe"), "").unwrap();
        std::fs::write(d.join("start_server.bat"), "").unwrap();
        std::fs::write(d.join("EasyAntiCheat/server.exe"), "").unwrap();
        let f = find_servers(&d);
        assert_eq!(f.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), vec!["start_server.bat", "dedicated_server.exe"], "the plainer place first");
    }

    #[test]
    fn two_pcs_talk_over_the_loopback() {
        // the answering side and the asking side, on this PC: the games list and an invite
        *lock(&GAMES) = v(&["Hades", "Portal 2"]);
        let l = TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = l.local_addr().unwrap().port();
        let stop_flag = Arc::new(AtomicBool::new(false));
        let s2 = stop_flag.clone();
        std::thread::spawn(move || serve(l, s2));
        let r: Reply = serde_json::from_str(ask("127.0.0.1", port, "{\"op\":\"games\"}").unwrap().trim()).unwrap();
        assert_eq!(r.games, v(&["Hades", "Portal 2"]));
        assert_eq!(common(&v(&["portal 2", "Doom"]), &r.games), v(&["portal 2"]));
        let ok = ask("127.0.0.1", port, "{\"op\":\"invite\",\"from\":\"PC\",\"game\":\"Hades\",\"port\":7777}").unwrap();
        assert!(ok.contains("true"));
        assert_eq!(lock(&INVITES).last().map(|i| (i.game.clone(), i.port)), Some(("Hades".to_string(), 7777)));
        // junk gets no answer
        assert!(ask("127.0.0.1", port, "not json").unwrap().is_empty());
        stop_flag.store(true, Ordering::Relaxed);
    }
}
