//! The live connection: one thread, a WebSocket, typed events, reconnect with backoff.

use crate::client::{valid_id, Inner};
use crate::crypto;
use crate::{Envelope, Error, Result};
use serde_json::Value;
use std::collections::HashSet;
use std::io::ErrorKind;
use std::net::{Shutdown, TcpStream, ToSocketAddrs};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tungstenite::client::IntoClientRequest;
use tungstenite::protocol::WebSocketConfig;
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Connector, HandshakeError, Message};
use zeroize::Zeroizing;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    /// Connected; these friends are online now.
    Hello { online: Vec<String> },
    Presence { user: String, online: bool },
    /// Still encrypted: pass it to [`crate::Client::decrypt`]. Also arrives for your own sent
    /// messages (from any device, this one included): drop duplicates by `msg_id`.
    Message(Envelope),
    /// Load the friend list again.
    /// Something about a history transfer between the own devices: look again.
    HistoryChanged,
    FriendsChanged,
    /// Load the group list again.
    GroupsChanged,
    /// Own devices changed: call `me()` again.
    DevicesChanged,
    /// "Start on my PC", still sealed: open it with [`crate::Client::open_command`] and check it with
    /// [`crate::remote::CommandGuard`].
    PcCommand { from_device: String, blob: String },
    /// Muted chats changed: call `mutes()` again.
    MutesChanged,
    /// A friend is writing to you. Passed through, never stored.
    Typing { from: String },
    /// These messages of yours have reached the other side.
    Delivered { conv: String, ids: Vec<String> },
    /// Game nights changed; `invite` names the chat of a new one.
    Plans { from: String, invite: Option<String> },
    /// A game night starts soon.
    PlanRemind { id: String },
    /// A call is coming in. Calls happen on the website.
    /// Set-up of a direct connection for a file, still sealed (see `Client::open_signal`).
    P2p { from: String, from_device: String, blob: String },
    CallSignal { from: String, call_id: String, raw: Value },
    /// A party changed, or a sealed signal from one of its members (see `Client::open_call`).
    Party { raw: Value },
    Latency(Duration),
    Disconnected { retry_in: Duration },
    /// No reconnect any more: the token is gone (and wiped).
    SignedOut,
    /// No reconnect any more: account or device not approved.
    NotApproved,
}

#[derive(Clone, Copy)]
struct Timing {
    min_retry: Duration,
    max_retry: Duration,
    ping: Duration,
    pong_wait: Duration,
}

const TIMING: Timing = Timing {
    min_retry: Duration::from_secs(1),
    max_retry: Duration::from_secs(60),
    ping: Duration::from_secs(25),
    pong_wait: Duration::from_secs(15),
};

#[derive(Default)]
struct State {
    stop: bool,
    socket: Option<TcpStream>,
    latency: Option<Duration>,
    online: HashSet<String>,
    /// friends to be told that this account is writing to them
    say: Vec<String>,
}

#[derive(Default)]
struct Shared {
    state: Mutex<State>,
    wake: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn stopped(&self) -> bool {
        self.lock().stop
    }
    /// False when told to stop.
    fn sleep(&self, time: Duration) -> bool {
        let state = self.wake.wait_timeout_while(self.lock(), time, |s| !s.stop);
        !state.unwrap_or_else(|e| e.into_inner()).0.stop
    }
}

/// Says "I am writing" over the live connection; can be kept apart from the [`Connection`] itself.
#[derive(Clone)]
pub struct Sayer(Arc<Shared>);

impl Sayer {
    pub fn typing(&self, friend_id: &str) {
        let mut s = self.0.lock();
        if valid_id(friend_id) && s.socket.is_some() && s.say.len() < 8 {
            s.say.push(friend_id.to_string());
        }
    }
}

/// Stays connected until dropped.
pub struct Connection {
    events: Receiver<Event>,
    shared: Arc<Shared>,
    thread: Option<JoinHandle<()>>,
}

impl Connection {
    pub fn events(&self) -> &Receiver<Event> {
        &self.events
    }
    pub fn sayer(&self) -> Sayer {
        Sayer(self.shared.clone())
    }
    /// Round trip of the last ping.
    pub fn latency(&self) -> Option<Duration> {
        self.shared.lock().latency
    }
    /// Friends that are online; empty while disconnected.
    pub fn online(&self) -> Vec<String> {
        self.shared.lock().online.iter().cloned().collect()
    }
}

impl Drop for Connection {
    fn drop(&mut self) {
        {
            let mut s = self.shared.lock();
            s.stop = true;
            if let Some(socket) = &s.socket {
                let _ = socket.shutdown(Shutdown::Both);
            }
        }
        self.shared.wake.notify_all();
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

pub(crate) fn connect(inner: Arc<Inner>) -> Result<Connection> {
    connect_with(inner, TIMING)
}

fn connect_with(inner: Arc<Inner>, timing: Timing) -> Result<Connection> {
    let (tx, events) = mpsc::sync_channel(512);
    let shared = Arc::new(Shared::default());
    let for_thread = shared.clone();
    let thread = std::thread::Builder::new()
        .name("obsydyn-online".into())
        .spawn(move || run(&inner, &for_thread, &tx, timing))
        .map_err(|e| Error::Network(e.kind().to_string()))?;
    Ok(Connection { events, shared, thread: Some(thread) })
}

/// Waits while the app is not reading, but never longer than the connection lives.
fn emit(shared: &Shared, tx: &SyncSender<Event>, mut event: Event) {
    loop {
        match tx.try_send(event) {
            Ok(()) | Err(TrySendError::Disconnected(_)) => return,
            Err(TrySendError::Full(e)) => event = e,
        }
        if !shared.sleep(Duration::from_millis(50)) {
            return;
        }
    }
}

enum End {
    Retry,
    SignedOut,
    NotApproved,
}

fn run(inner: &Inner, shared: &Shared, tx: &SyncSender<Event>, timing: Timing) {
    let mut failures = 0u32;
    while !shared.stopped() {
        let started = Instant::now();
        let end = session(inner, shared, tx, timing);
        {
            let mut s = shared.lock();
            s.socket = None;
            s.latency = None;
            s.online.clear();
            s.say.clear();
        }
        if shared.stopped() {
            break;
        }
        match end {
            End::Retry => {}
            End::SignedOut => {
                inner.wipe_if_current();
                return emit(shared, tx, Event::SignedOut);
            }
            End::NotApproved => return emit(shared, tx, Event::NotApproved),
        }
        // a connection that held for a while starts the backoff over
        failures = if started.elapsed() > Duration::from_secs(60) { 0 } else { failures.saturating_add(1) };
        let full = timing.min_retry.saturating_mul(1 << failures.saturating_sub(1).min(10)).min(timing.max_retry);
        let jitter = crypto::random::<1>().map_or(255, |b| b[0]);
        let retry_in = full / 2 + full / 2 * u32::from(jitter) / 255;
        emit(shared, tx, Event::Disconnected { retry_in });
        if !shared.sleep(retry_in) {
            break;
        }
    }
}

// the same ring provider ureq uses, so there is only one TLS stack
#[allow(deprecated)]
fn tls() -> Option<Connector> {
    let mut roots = rustls::RootCertStore::empty();
    roots.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    let config = rustls::ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
        .with_safe_default_protocol_versions()
        .ok()?
        .with_root_certificates(roots)
        .with_no_client_auth();
    Some(Connector::Rustls(Arc::new(config)))
}

fn session(inner: &Inner, shared: &Shared, tx: &SyncSender<Event>, timing: Timing) -> End {
    let server = &inner.http.server;
    let Ok(addresses) = server.socket_target().to_socket_addrs() else { return End::Retry };
    let Some(stream) = addresses.into_iter().find_map(|a| {
        if shared.stopped() { None } else { TcpStream::connect_timeout(&a, Duration::from_secs(5)).ok() }
    }) else {
        return End::Retry;
    };
    let Ok(control) = stream.try_clone() else { return End::Retry };
    let handshake_limit = Some(Duration::from_secs(10));
    if stream.set_read_timeout(handshake_limit).is_err() || stream.set_write_timeout(handshake_limit).is_err() {
        return End::Retry;
    }
    {
        let mut s = shared.lock();
        if s.stop {
            return End::Retry;
        }
        match control.try_clone() {
            Ok(c) => s.socket = Some(c),
            Err(_) => return End::Retry,
        }
    }
    let Ok(mut request) = server.ws_url().into_client_request() else { return End::Retry };
    let bearer = Zeroizing::new(format!("Bearer {}", inner.session.token));
    let Ok(mut value) = tungstenite::http::HeaderValue::from_str(&bearer) else { return End::SignedOut };
    value.set_sensitive(true);
    request.headers_mut().insert("authorization", value);
    let config = WebSocketConfig { max_message_size: Some(256 << 10), max_frame_size: Some(256 << 10), ..Default::default() };
    let Some(connector) = tls() else { return End::Retry };
    let mut socket = match tungstenite::client_tls_with_config(request, stream, Some(config), Some(connector)) {
        Ok((socket, _)) => socket,
        Err(HandshakeError::Failure(tungstenite::Error::Http(r))) => {
            return match r.status().as_u16() {
                401 => End::SignedOut,
                403 => End::NotApproved,
                _ => End::Retry,
            };
        }
        Err(_) => return End::Retry,
    };
    // on the socket that is read, not on `control`: on Windows a timeout set on the duplicate did not wake the
    // read, which then waited the handshake's 10 s (and so did a "typing" waiting to be sent)
    let inner_stream = match socket.get_ref() {
        MaybeTlsStream::Plain(s) => s,
        MaybeTlsStream::Rustls(s) => &s.sock,
        _ => return End::Retry,
    };
    if inner_stream.set_read_timeout(Some(Duration::from_millis(500))).is_err() {
        return End::Retry;
    }

    let counter = &inner.http.counter;
    let mut next_ping = Instant::now();
    let mut waiting: Option<Instant> = None;
    loop {
        if shared.stopped() {
            let _ = socket.close(None);
            return End::Retry;
        }
        if waiting.is_some_and(|t| t.elapsed() > timing.pong_wait) {
            return End::Retry;
        }
        if waiting.is_none() && Instant::now() >= next_ping {
            if socket.send(Message::Text("ping".into())).is_err() {
                return End::Retry;
            }
            counter.add_sent(4);
            waiting = Some(Instant::now());
            next_ping = Instant::now() + timing.ping;
        }
        let say = std::mem::take(&mut shared.lock().say);
        for to in say {
            let text = serde_json::json!({ "type": "typing", "to": to }).to_string();
            counter.add_sent(text.len());
            if socket.send(Message::Text(text.into())).is_err() {
                return End::Retry;
            }
        }
        let text = match socket.read() {
            Ok(Message::Text(t)) => t,
            Ok(Message::Close(_)) => return End::Retry,
            Ok(_) => continue,
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => continue,
            Err(_) => return End::Retry,
        };
        counter.add_received(text.len());
        if text.as_str() == "pong" {
            if let Some(sent) = waiting.take() {
                let latency = sent.elapsed();
                shared.lock().latency = Some(latency);
                emit(shared, tx, Event::Latency(latency));
            }
        } else if let Some(event) = parse(text.as_str(), &inner.session.device_id) {
            match &event {
                Event::Hello { online } => shared.lock().online = online.iter().cloned().collect(),
                Event::Presence { user, online: true } => {
                    let mut s = shared.lock();
                    if s.online.len() < 256 {
                        s.online.insert(user.clone());
                    }
                }
                Event::Presence { user, online: false } => {
                    shared.lock().online.remove(user);
                }
                _ => {}
            }
            emit(shared, tx, event);
        }
    }
}

/// Unknown or malformed messages are ignored, as are those for another device.
fn parse(text: &str, device_id: &str) -> Option<Event> {
    let v: Value = serde_json::from_str(text).ok()?;
    let id = |name: &str| v.get(name).and_then(Value::as_str).filter(|s| valid_id(s)).map(str::to_string);
    let for_us = || v.get("toDevice").and_then(Value::as_str) == Some(device_id);
    Some(match v.get("type")?.as_str()? {
        "hello" => Event::Hello {
            online: v.get("online")?.as_array()?.iter().filter_map(Value::as_str).filter(|s| valid_id(s)).take(256).map(str::to_string).collect(),
        },
        "presence" => Event::Presence { user: id("user")?, online: v.get("online")?.as_bool()? },
        "msg" if for_us() => Event::Message(serde_json::from_value(v.clone()).ok()?),
        "signal" if for_us() => Event::CallSignal { from: id("from")?, call_id: id("callId")?, raw: v.clone() },
        "party-signal" if for_us() => Event::Party { raw: v.clone() },
        "party" => Event::Party { raw: v.clone() },
        "pc-command" if for_us() => Event::PcCommand { from_device: id("fromDevice")?, blob: v.get("blob")?.as_str().filter(|b| b.len() <= 4096)?.to_string() },
        "p2p" if for_us() => Event::P2p { from: id("from")?, from_device: id("fromDevice")?, blob: v.get("blob")?.as_str().filter(|b| b.len() <= 40 * 1024)?.to_string() },
        "mutes" => Event::MutesChanged,
        "typing" => Event::Typing { from: id("from")? },
        "delivered" => Event::Delivered {
            conv: id("conv")?,
            ids: v.get("ids")?.as_array()?.iter().filter_map(Value::as_str).filter(|s| valid_id(s)).take(200).map(str::to_string).collect(),
        },
        "plans" => Event::Plans { from: id("from")?, invite: id("invite") },
        "plan-remind" => Event::PlanRemind { id: id("id")? },
        "friends" => Event::FriendsChanged,
        "history" => Event::HistoryChanged,
        "groups" => Event::GroupsChanged,
        "devices" => Event::DevicesChanged,
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Client, MemoryStore, SecretStore, Server};
    use std::net::TcpListener;

    #[test]
    fn parses_and_ignores() {
        let p = |t| parse(t, "me");
        assert_eq!(p(r#"{"type":"presence","user":"u1","online":true}"#), Some(Event::Presence { user: "u1".into(), online: true }));
        let msg = r#"{"type":"msg","msgId":"m","from":"a","fromDevice":"d","toDevice":"me","conv":"a","blob":"x","at":5}"#;
        assert!(matches!(p(msg), Some(Event::Message(_))));
        assert_eq!(parse(msg, "other"), None);
        for junk in ["", "[]", "null", "{", r#"{"type":5}"#, r#"{"type":"msg","toDevice":"me"}"#, r#"{"type":"party-roster"}"#, r#"{"type":"hello","online":1}"#] {
            assert_eq!(p(junk), None, "{junk}");
        }
    }

    fn client(address: &str) -> (Client, Arc<MemoryStore>) {
        let store = Arc::new(MemoryStore::default());
        let session = format!(r#"{{"server":"{address}","token":"{}","deviceId":"me","userId":"u"}}"#, "t".repeat(43));
        store.set(crate::store::SESSION, session.as_bytes()).unwrap();
        store.set(crate::store::DEVICE_KEY, &[7; 32]).unwrap();
        (Client::open(Server::parse(address).unwrap(), store.clone()).unwrap().unwrap(), store)
    }

    const FAST: Timing = Timing { min_retry: Duration::from_millis(20), max_retry: Duration::from_millis(100), ping: Duration::from_millis(100), pong_wait: Duration::from_secs(5) };

    fn next(c: &Connection, want: impl Fn(&Event) -> bool) -> Event {
        loop {
            let e = c.events().recv_timeout(Duration::from_secs(20)).expect("event");
            if want(&e) {
                return e;
            }
        }
    }

    #[test]
    fn reconnects_measures_latency_and_stops_on_drop() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let server = std::thread::spawn(move || {
            // first connection is cut right after the greeting, the second one stays
            for round in 0..2 {
                let mut ws = tungstenite::accept(listener.accept().unwrap().0).unwrap();
                ws.send(Message::Text(format!(r#"{{"type":"hello","online":["r{round}"]}}"#))).unwrap();
                if round == 0 {
                    continue;
                }
                while let Ok(m) = ws.read() {
                    if m.to_text().is_ok_and(|t| t == "ping") {
                        let _ = ws.send(Message::Text("pong".into()));
                    }
                }
            }
        });
        let (client, _) = client(&address);
        let c = connect_with(client.inner(), FAST).unwrap();
        next(&c, |e| matches!(e, Event::Disconnected { .. }));
        next(&c, |e| *e == Event::Hello { online: vec!["r1".into()] });
        next(&c, |e| matches!(e, Event::Latency(_)));
        assert!(c.latency().is_some());
        assert_eq!(c.online(), ["r1"]);
        assert!(client.traffic().sent >= 4 && client.traffic().received >= 4);
        let start = Instant::now();
        drop(c);
        assert!(start.elapsed() < Duration::from_secs(2), "drop took {:?}", start.elapsed());
        server.join().unwrap();
    }

    #[test]
    fn a_rejected_token_stops_and_is_wiped() {
        use std::io::{Read, Write};
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let server = std::thread::spawn(move || {
            let mut s = listener.accept().unwrap().0;
            let _ = s.read(&mut [0; 2048]);
            let _ = s.write_all(b"HTTP/1.1 401 Unauthorized\r\ncontent-length: 0\r\nconnection: close\r\n\r\n");
        });
        let (client, store) = client(&address);
        let c = client.connect().unwrap();
        next(&c, |e| *e == Event::SignedOut);
        assert!(store.get(crate::store::SESSION).unwrap().is_none());
        server.join().unwrap();
    }

    /// TLS is set up without a panic even when the other side does not speak it.
    #[test]
    fn tls_against_a_plain_server_just_retries() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = format!("https://127.0.0.1:{}", listener.local_addr().unwrap().port());
        let server = std::thread::spawn(move || drop(listener.accept()));
        let c = client(&address).0.connect().unwrap();
        next(&c, |e| matches!(e, Event::Disconnected { .. }));
        server.join().unwrap();
    }
}
