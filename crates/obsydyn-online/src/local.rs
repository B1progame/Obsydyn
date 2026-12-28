//! Asking Obsydyn Lite on this PC who is signed in there, and asking it to confirm this program's own link
//! code. One line of JSON each way over a local channel of the same user. No token, cookie or key ever
//! travels: Lite only presses "connect" for a code the person can compare.

use crate::Server;
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Read, Write};
use std::time::Duration;

/// The answer with its picture is the longest thing Lite sends.
const MAX_ANSWER: u64 = 400_000;

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LocalError {
    /// Lite is not running, too old, or cannot be reached from here (another sandbox).
    Unreachable,
    /// Lite runs but nobody is signed in there.
    Nobody,
    /// Lite's own word: "refused", "expired", "rate", "busy", "server", "changed", "ticket", "failed".
    Said(String),
}

#[derive(Clone, Debug, Deserialize)]
pub struct LiteAccount {
    pub id: String,
    pub username: String,
    pub name: String,
    /// `data:image/webp;base64,...` or nothing.
    #[serde(default)]
    pub picture: Option<String>,
}

#[derive(Clone, Debug)]
pub struct LiteOffer {
    /// Origin of the server Lite uses.
    pub server: String,
    /// Good for one `approve`, for one minute.
    pub ticket: String,
    pub account: LiteAccount,
}

/// Where Lite listens. Developers (debug builds) may point somewhere else with `OBSYDYN_LITE_PIPE`.
pub fn endpoints() -> Vec<String> {
    if cfg!(debug_assertions) {
        if let Ok(p) = std::env::var("OBSYDYN_LITE_PIPE") {
            return vec![p];
        }
    }
    #[cfg(windows)]
    return crate::winuser::pipe_name().into_iter().collect();
    #[cfg(not(windows))]
    match std::env::var("XDG_RUNTIME_DIR") {
        // the second is where the Flatpak of Lite can write and the host can read
        Ok(dir) if !dir.is_empty() => vec![format!("{dir}/obsydyn-lite/handoff.sock"), format!("{dir}/app/dev.obsydyn.lite/handoff.sock")],
        _ => Vec::new(),
    }
}

#[cfg(windows)]
fn exchange(path: &str, line: &str, wait: Duration) -> Option<String> {
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::System::Pipes::GetNamedPipeServerProcessId;
    // whoever serves the pipe may learn who we are, never act as us
    const SECURITY_IDENTIFICATION: u32 = 0x0001_0000;
    let (path, line) = (path.to_string(), line.to_string());
    let (done, answer) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let run = || -> Option<String> {
            let pipe = std::fs::OpenOptions::new().read(true).write(true).security_qos_flags(SECURITY_IDENTIFICATION).open(&path).ok()?;
            let mut pid = 0u32;
            // another Windows user could have taken the name first
            if unsafe { GetNamedPipeServerProcessId(pipe.as_raw_handle().cast(), &mut pid) } == 0 || !crate::winuser::same_user(pid) {
                return None;
            }
            talk(pipe, &line)
        };
        let _ = done.send(run());
    });
    answer.recv_timeout(wait).ok().flatten()
}

#[cfg(unix)]
fn exchange(path: &str, line: &str, wait: Duration) -> Option<String> {
    let socket = std::os::unix::net::UnixStream::connect(path).ok()?;
    socket.set_read_timeout(Some(wait)).ok()?;
    socket.set_write_timeout(Some(Duration::from_secs(5))).ok()?;
    talk(socket, line)
}

fn talk(mut pipe: impl Read + Write, line: &str) -> Option<String> {
    pipe.write_all(line.as_bytes()).ok()?;
    pipe.write_all(b"\n").ok()?;
    let mut answer = String::new();
    BufReader::new(pipe.take(MAX_ANSWER)).read_line(&mut answer).ok()?;
    (!answer.is_empty()).then_some(answer)
}

fn ask(request: Value, wait: Duration) -> Result<Value, LocalError> {
    let line = request.to_string();
    let answer = endpoints().iter().find_map(|p| exchange(p, &line, wait)).ok_or(LocalError::Unreachable)?;
    read_answer(&answer)
}

fn read_answer(line: &str) -> Result<Value, LocalError> {
    let v: Value = serde_json::from_str(line).map_err(|_| LocalError::Unreachable)?;
    if v["ok"] == true {
        return Ok(v);
    }
    match v["error"].as_str() {
        Some("nobody") => Err(LocalError::Nobody),
        Some(word) if word.len() <= 20 && word.bytes().all(|b| b.is_ascii_lowercase()) => Err(LocalError::Said(word.into())),
        _ => Err(LocalError::Unreachable),
    }
}

/// Only what the sheet may show: short clean names, a real server address, a small picture or none.
fn read_offer(v: Value) -> Result<LiteOffer, LocalError> {
    let bad = LocalError::Unreachable;
    let server = v["server"].as_str().and_then(|s| Server::parse(s).ok()).ok_or(bad.clone())?.origin();
    let ticket = v["ticket"].as_str().filter(|t| t.len() <= 64 && !t.is_empty() && t.bytes().all(|b| b.is_ascii_hexdigit())).ok_or(bad.clone())?.to_string();
    let mut account: LiteAccount = serde_json::from_value(v["account"].clone()).map_err(|_| bad.clone())?;
    if !crate::client::valid_id(&account.id) {
        return Err(bad);
    }
    let clean = |s: &str| s.chars().filter(|c| !c.is_control()).take(40).collect::<String>();
    account.username = clean(&account.username);
    account.name = clean(&account.name);
    account.picture = account.picture.filter(|p| {
        p.len() <= 300_000
            && ["data:image/webp;base64,", "data:image/jpeg;base64,", "data:image/png;base64,"].iter().any(|head| {
                p.strip_prefix(head).is_some_and(|d| d.bytes().all(|b| b.is_ascii_alphanumeric() || b"+/=".contains(&b)))
            })
    });
    Ok(LiteOffer { server, ticket, account })
}

/// Who is signed in to Lite. Shows nothing there.
pub fn who() -> Result<LiteOffer, LocalError> {
    read_offer(ask(json!({ "v": 1, "op": "who" }), Duration::from_secs(8))?)
}

/// Lite asks the person and then confirms `code` with the account of `offer`. Blocks while they decide.
pub fn approve(offer: &LiteOffer, code: &str) -> Result<(), LocalError> {
    let request = json!({ "v": 1, "op": "approve", "ticket": offer.ticket, "server": offer.server, "user": offer.account.id, "code": code });
    ask(request, Duration::from_secs(90)).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn offer(server: &str, id: &str, picture: &str) -> Result<LiteOffer, LocalError> {
        read_offer(json!({ "ok": true, "server": server, "ticket": "ab12", "account": { "id": id, "username": "mika", "name": "Mi\u{0}ka", "picture": picture } }))
    }

    #[test]
    fn an_answer_is_cleaned_or_refused() {
        let o = offer("https://hub.example.org/", "u1234567", "data:image/webp;base64,AAAA").unwrap();
        assert_eq!((o.server.as_str(), o.account.name.as_str()), ("https://hub.example.org", "Mika"));
        assert!(o.account.picture.is_some());
        assert!(offer("http://evil.example", "u1234567", "").is_err());
        assert!(offer("https://hub.example.org", "../x", "").is_err());
        assert!(offer("https://hub.example.org", "u1234567", "https://evil.example/a.png").unwrap().account.picture.is_none());
    }

    #[test]
    fn lites_words() {
        assert_eq!(read_answer(r#"{"ok":false,"error":"nobody"}"#), Err(LocalError::Nobody));
        assert_eq!(read_answer(r#"{"ok":false,"error":"refused"}"#), Err(LocalError::Said("refused".into())));
        assert_eq!(read_answer("junk"), Err(LocalError::Unreachable));
        assert_eq!(read_answer(r#"{"ok":false,"error":"<b>"}"#), Err(LocalError::Unreachable));
    }

    #[cfg(windows)]
    #[test]
    fn only_our_own_user_counts() {
        assert!(crate::winuser::same_user(std::process::id()));
        // the system process
        assert!(!crate::winuser::same_user(4));
        assert!(crate::winuser::pipe_name().unwrap().starts_with(r"\\.\pipe\obsydyn-lite-S-1-"));
    }
}
