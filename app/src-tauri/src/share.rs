//! Sharing one capture with a phone: Obsydyn serves the file once, through the phone page's server
//! (phone.rs), behind a random one-time address that is shown as a QR code. It only answers devices
//! on the home network, and the address stops working after 10 minutes or after one download.

use serde::Serialize;
use std::io::Write;
use std::net::{IpAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const LIFE: Duration = Duration::from_secs(600);
const KINDS: [(&str, &str); 7] = [("png", "image/png"), ("jpg", "image/jpeg"), ("jpeg", "image/jpeg"), ("gif", "image/gif"), ("mp4", "video/mp4"), ("mkv", "video/x-matroska"), ("webm", "video/webm")];

/// `bound`: only the phone page's own server route hands it out, and only with the pairing key (clipedit.rs)
struct Share { token: String, path: PathBuf, until: Instant, bound: bool }
static SHARES: Mutex<Vec<Share>> = Mutex::new(Vec::new());

#[derive(Serialize)]
pub struct Info {
    pub url: String,
    pub qr: String,
    pub name: String,
    pub secs: u64,
}

/// The folders captures live in: only files inside them can be shared.
pub fn folders() -> Vec<PathBuf> {
    let mut v = crate::shots::folders();
    v.push(crate::clip::folder());
    #[cfg(windows)]
    if let Some(h) = std::env::var_os("USERPROFILE") { v.push(PathBuf::from(h).join("Videos").join("Captures")) }
    v
}

fn mime(p: &Path) -> Option<&'static str> {
    let e = p.extension()?.to_string_lossy().to_ascii_lowercase();
    KINDS.iter().find(|k| k.0 == e).map(|k| k.1)
}

/// Makes a one-time token for a capture. Fails for a file outside the capture folders or of another kind.
pub fn create(path: &str) -> Result<(String, String), String> { make(path, false) }

/// A token that works only together with the phone's pairing key.
pub fn create_bound(path: &str) -> Result<(String, String), String> { make(path, true) }

/// Whether a token can still be used (not downloaded, not expired).
pub fn alive(token: &str) -> bool { SHARES.lock().is_ok_and(|all| all.iter().any(|x| x.token == token && x.until > Instant::now())) }

fn make(path: &str, bound: bool) -> Result<(String, String), String> {
    let p = PathBuf::from(path);
    if mime(&p).is_none() { return Err("Only pictures and clips can be shared".into()) }
    if !folders().iter().any(|d| crate::moments::inside(&p, d)) { return Err("That file is not one of your captures".into()) }
    let mut b = [0u8; 16];
    getrandom::getrandom(&mut b).map_err(|e| e.to_string())?;
    let token: String = b.iter().map(|x| format!("{x:02x}")).collect();
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let mut all = SHARES.lock().map_err(|e| e.to_string())?;
    all.retain(|s| s.until > Instant::now());
    all.push(Share { token: token.clone(), path: p, until: Instant::now() + LIFE, bound });
    Ok((token, name))
}

fn lan(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => a.is_private() || a.is_loopback() || a.is_link_local(),
        IpAddr::V6(a) => a.is_loopback() || (a.segments()[0] & 0xfe00) == 0xfc00 || (a.segments()[0] & 0xffc0) == 0xfe80,
    }
}

fn plain(s: &mut TcpStream, code: &str, text: &str) {
    let _ = write!(s, "HTTP/1.1 {code}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{text}", text.len());
}

/// Answers a request for /share/<token>: the file once, else a short refusal.
pub fn serve(s: &mut TcpStream, token: &str) { answer(s, token, false) }

/// The same for a bound token; the caller has checked the pairing key.
pub fn serve_bound(s: &mut TcpStream, token: &str) { answer(s, token, true) }

fn answer(s: &mut TcpStream, token: &str, bound: bool) {
    if !s.peer_addr().map(|a| lan(a.ip())).unwrap_or(false) { return plain(s, "403 Forbidden", "Only on the home network.") }
    let found = SHARES.lock().ok().and_then(|all| all.iter().find(|x| x.token == token && x.bound == bound && x.until > Instant::now()).map(|x| x.path.clone()));
    let Some(path) = found else { return plain(s, "404 Not Found", "This link has expired. Share the capture again on the TV.") };
    let (Some(kind), Ok(mut f)) = (mime(&path), std::fs::File::open(&path)) else { return plain(s, "404 Not Found", "The file is gone.") };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let name: String = path.file_name().map(|n| n.to_string_lossy().chars().map(|c| if c.is_ascii_alphanumeric() || c == '.' || c == '-' { c } else { '_' }).collect()).unwrap_or_default();
    let head = format!("HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {len}\r\nContent-Disposition: attachment; filename=\"{name}\"\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n");
    // the address is used up only when the whole file went out, so a dropped connection can retry
    if s.write_all(head.as_bytes()).is_ok() && std::io::copy(&mut f, s).is_ok() && s.flush().is_ok() {
        if let Ok(mut all) = SHARES.lock() { all.retain(|x| x.token != token) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_home_network_addresses_pass() {
        assert!(lan("192.168.1.20".parse().unwrap()));
        assert!(lan("10.0.0.4".parse().unwrap()));
        assert!(lan("127.0.0.1".parse().unwrap()));
        assert!(!lan("8.8.8.8".parse().unwrap()));
        assert!(!lan("2001:db8::1".parse().unwrap()));
    }

    #[test]
    fn other_files_and_kinds_are_refused() {
        assert!(create("C:/Windows/notepad.exe").is_err());
        assert!(create("C:/Windows/win.ini").is_err());
    }
}
