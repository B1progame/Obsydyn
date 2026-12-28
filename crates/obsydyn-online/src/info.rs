//! `GET /api/server-info`: is the typed address an Obsydyn Online site this app can talk to?
//! (online/APP-CONTRACT.md, part 3). No sign-in, no redirects.

use crate::http::Http;
use crate::{Error, Server};
use serde_json::Value;

/// The contract versions this app speaks.
const APP_MIN: u64 = 1;
const APP_MAX: u64 = 1;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerInfo {
    /// Chosen by the owner, at most 60 characters. Plain text only.
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InfoError {
    /// Nothing answered.
    Unreachable,
    /// Something answered, but it is not Obsydyn Online.
    NotObsydyn,
    AppTooOld,
    ServerTooOld,
}

pub fn server_info(server: &Server) -> Result<ServerInfo, InfoError> {
    match Http::new(server.clone()).call::<Value>("GET", "/api/server-info", None, None) {
        Ok(v) => read(&v),
        Err(Error::Network(_)) => Err(InfoError::Unreachable),
        Err(_) => Err(InfoError::NotObsydyn),
    }
}

fn read(v: &Value) -> Result<ServerInfo, InfoError> {
    if v.get("product").and_then(Value::as_str) != Some("obsydyn-online") { return Err(InfoError::NotObsydyn) }
    let (Some(max), Some(min)) = (v.get("protocol").and_then(Value::as_u64), v.get("minProtocol").and_then(Value::as_u64)) else { return Err(InfoError::NotObsydyn) };
    if APP_MAX < min { return Err(InfoError::AppTooOld) }
    if APP_MIN > max { return Err(InfoError::ServerTooOld) }
    let name: String = v.get("name").and_then(Value::as_str).unwrap_or("").chars().filter(|c| !c.is_control()).take(60).collect();
    let name = name.trim();
    Ok(ServerInfo { name: if name.is_empty() { "Obsydyn Online".into() } else { name.into() } })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_matching_obsydyn_site_is_accepted() {
        let v = |min, max| json!({ "product": "obsydyn-online", "protocol": max, "minProtocol": min, "name": " Family\u{7} " });
        assert_eq!(read(&v(1, 1)), Ok(ServerInfo { name: "Family".into() }));
        assert_eq!(read(&v(1, 9)).map(|i| i.name), Ok("Family".into()));
        assert_eq!(read(&v(2, 3)), Err(InfoError::AppTooOld));
        assert_eq!(read(&v(0, 0)), Err(InfoError::ServerTooOld));
        assert_eq!(read(&json!({ "product": "something" })), Err(InfoError::NotObsydyn));
        assert_eq!(read(&json!({ "product": "obsydyn-online" })), Err(InfoError::NotObsydyn));
    }
}

#[cfg(test)]
mod wire_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::{Duration, Instant};

    fn serve(answer: Vec<u8>, stall: u64) -> (Server, Arc<AtomicUsize>) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let server = Server::parse(&format!("http://127.0.0.1:{}", l.local_addr().unwrap().port())).unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let n = hits.clone();
        std::thread::spawn(move || for c in l.incoming() {
            let Ok(mut c) = c else { break };
            n.fetch_add(1, Ordering::SeqCst);
            let _ = c.read(&mut [0u8; 4096]);
            std::thread::sleep(Duration::from_secs(stall));
            let _ = c.write_all(&answer);
        });
        (server, hits)
    }
    fn http(status: &str, extra: &str, body: &str) -> Vec<u8> {
        format!("HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n{extra}\r\n{body}", body.len()).into_bytes()
    }

    #[test]
    fn a_redirect_is_not_followed() {
        let (target, hits) = serve(http("200 OK", "", r#"{"product":"obsydyn-online","protocol":1,"minProtocol":1}"#), 0);
        let (first, _) = serve(http("302 Found", &format!("location: {}/api/server-info\r\n", target.origin()), ""), 0);
        assert_eq!(server_info(&first), Err(InfoError::NotObsydyn));
        assert_eq!(hits.load(Ordering::SeqCst), 0);
    }

    #[test]
    fn huge_wrong_and_missing_answers() {
        let huge = format!(r#"{{"product":"obsydyn-online","protocol":1,"minProtocol":1,"name":"{}"}}"#, "x".repeat(5 * 1024 * 1024));
        for body in [huge.as_str(), "<html>hi</html>", r#"{"product":"other","protocol":1,"minProtocol":1}"#, ""] {
            assert_eq!(server_info(&serve(http("200 OK", "", body), 0).0), Err(InfoError::NotObsydyn));
        }
        let long = format!(r#"{{"product":"obsydyn-online","protocol":1,"minProtocol":1,"name":"{}"}}"#, "n".repeat(10_000));
        assert_eq!(server_info(&serve(http("200 OK", "", &long), 0).0).unwrap().name.len(), 60);
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        assert_eq!(server_info(&Server::parse(&format!("http://127.0.0.1:{port}")).unwrap()), Err(InfoError::Unreachable));
    }

    #[test]
    fn a_silent_server_is_given_up_on() {
        let start = Instant::now();
        assert_eq!(server_info(&serve(Vec::new(), 40).0), Err(InfoError::Unreachable));
        assert!(start.elapsed() < Duration::from_secs(30), "{:?}", start.elapsed());
    }
}
