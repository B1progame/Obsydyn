use crate::{Error, Result, Server};
use serde::de::DeserializeOwned;
use serde_json::Value;
use std::io::Read;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::Duration;
use zeroize::Zeroizing;

/// 100 history entries of at most 16 KB each fit with room to spare.
const MAX_RESPONSE: u64 = 4 * 1024 * 1024;

/// Bytes of request/response bodies and WebSocket payloads (not counting headers or TLS).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Traffic {
    pub sent: u64,
    pub received: u64,
}

#[derive(Default)]
pub(crate) struct Counter {
    sent: AtomicU64,
    received: AtomicU64,
}

impl Counter {
    pub fn add_sent(&self, n: usize) {
        self.sent.fetch_add(n as u64, Ordering::Relaxed);
    }
    pub fn add_received(&self, n: usize) {
        self.received.fetch_add(n as u64, Ordering::Relaxed);
    }
    pub fn snapshot(&self) -> Traffic {
        Traffic { sent: self.sent.load(Ordering::Relaxed), received: self.received.load(Ordering::Relaxed) }
    }
}

pub(crate) struct Http {
    pub server: Server,
    agent: ureq::Agent,
    pub counter: Arc<Counter>,
}

impl Http {
    pub fn new(server: Server) -> Http {
        // No redirects: the token must never follow one to another place.
        let agent = ureq::AgentBuilder::new()
            .redirects(0)
            .timeout_connect(Duration::from_secs(10))
            .timeout(Duration::from_secs(20))
            .user_agent("Obsydyn")
            .build();
        Http { server, agent, counter: Arc::default() }
    }

    /// `path` starts with `/api/`; any ids in it must already be checked.
    pub fn call<T: DeserializeOwned>(&self, method: &str, path: &str, token: Option<&str>, body: Option<&Value>) -> Result<T> {
        let bearer = token.map(|t| Zeroizing::new(format!("Bearer {t}")));
        self.request(method, path, bearer.as_ref().map(|b| ("authorization", b.as_str())), body)
    }

    /// With one secret header of another name (the parents' management secret).
    pub fn call_with<T: DeserializeOwned>(&self, method: &str, path: &str, header: (&str, &str), body: Option<&Value>) -> Result<T> {
        self.request(method, path, Some(header), body)
    }

    /// A body of bytes instead of JSON; the answer is JSON as always.
    pub fn upload<T: DeserializeOwned>(&self, method: &str, path: &str, token: &str, bytes: &[u8]) -> Result<T> {
        let bearer = Zeroizing::new(format!("Bearer {token}"));
        let req = self.agent.request(method, &format!("{}{path}", self.server.origin())).set("authorization", &bearer).set("content-type", "application/octet-stream");
        self.counter.add_sent(bytes.len());
        self.answer(req.send_bytes(bytes))
    }

    fn request<T: DeserializeOwned>(&self, method: &str, path: &str, header: Option<(&str, &str)>, body: Option<&Value>) -> Result<T> {
        let mut req = self.agent.request(method, &format!("{}{path}", self.server.origin()));
        if let Some((name, value)) = header {
            req = req.set(name, value);
        }
        let sent = match body {
            Some(b) => {
                let text = b.to_string();
                self.counter.add_sent(text.len());
                req.set("content-type", "application/json").send_string(&text)
            }
            None => req.call(),
        };
        self.answer(sent)
    }

    #[allow(clippy::result_large_err)]
    fn answer<T: DeserializeOwned>(&self, sent: std::result::Result<ureq::Response, ureq::Error>) -> Result<T> {
        let (status, response) = match sent {
            Ok(r) => (r.status(), r),
            Err(ureq::Error::Status(s, r)) => (s, r),
            // ureq's transport errors name the address, never a header.
            Err(ureq::Error::Transport(t)) => return Err(Error::Network(t.kind().to_string())),
        };
        let mut data = Vec::new();
        response
            .into_reader()
            .take(MAX_RESPONSE + 1)
            .read_to_end(&mut data)
            .map_err(|e| Error::Network(e.kind().to_string()))?;
        self.counter.add_received(data.len());
        if data.len() as u64 > MAX_RESPONSE {
            return Err(Error::Protocol);
        }
        if !(200..300).contains(&status) {
            return Err(error_for(status, &data));
        }
        serde_json::from_slice(&data).map_err(|_| Error::Protocol)
    }
}

fn error_for(status: u16, data: &[u8]) -> Error {
    let code: String = serde_json::from_slice::<Value>(data)
        .ok()
        .and_then(|v| v.get("error").and_then(Value::as_str).map(|s| s.chars().take(40).collect()))
        .unwrap_or_else(|| "unknown".into());
    match (status, code.as_str()) {
        (401, _) => Error::Unauthorized,
        (403, "waiting") => Error::NotApproved,
        (403, "blocked") => Error::Blocked,
        (429, _) => Error::RateLimited,
        _ => Error::Api { status, code },
    }
}
