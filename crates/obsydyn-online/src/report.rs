//! Play time reports for parents (server: online/worker/src/parent.ts, contract: online/APP-CONTRACT.md part 1).
//! The PC shows a code, a parent types it in on the website, and from then on every report is sealed on this PC
//! for each approved device of every parent. The server cannot read them. The key and the token stay in the
//! secure store of the operating system; the caller checks the parent PIN first.

use crate::crypto::{from_b64url, seal, short_check, KeyPair};
use crate::http::Http;
use crate::{Error, Result, SecretStore, Server};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

pub const REPORT_ENTRY: &str = "obsydyn-online.reports";
/// No I and O, no 0 and 1: 32 signs, so every random byte gives one without a preference.
const SIGNS: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

#[derive(Serialize, Deserialize)]
struct Kept { server: String, key: String, token: String, linked: bool }

fn hex(data: &[u8]) -> String { Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect() }
fn random<const N: usize>() -> Result<Zeroizing<[u8; N]>> {
    let mut raw = Zeroizing::new([0u8; N]);
    getrandom::getrandom(raw.as_mut()).map_err(|_| Error::Crypto)?;
    Ok(raw)
}

/// What the PC shows while it waits for a parent. `check` is the number the website shows too.
#[derive(Clone, Debug, Serialize)]
pub struct Offer { pub code: String, pub check: String, #[serde(rename = "secs")] pub expires_in: u64, #[serde(skip)] pub code_hash: String }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Linking { Waiting, Linked, Expired }

fn load(store: &dyn SecretStore, server: &Server) -> Result<Option<Kept>> {
    let Some(raw) = store.get(REPORT_ENTRY)?.map(Zeroizing::new) else { return Ok(None) };
    Ok(serde_json::from_slice::<Kept>(&raw).ok().filter(|k| k.server == server.origin()))
}
fn save(store: &dyn SecretStore, k: &Kept) -> Result<()> {
    Ok(store.set(REPORT_ENTRY, &Zeroizing::new(serde_json::to_vec(k).map_err(|_| Error::Protocol)?))?)
}

/// Starts a link. A link that works is never replaced: end it first.
pub fn offer(server: &Server, store: &dyn SecretStore) -> Result<Offer> {
    if load(store, server)?.is_some_and(|k| k.linked) { return Err(Error::Api { status: 409, code: "linked".into() }) }
    let pair = KeyPair::generate()?;
    let token = Zeroizing::new(URL_SAFE_NO_PAD.encode(random::<32>()?.as_ref()));
    let code: String = random::<8>()?.iter().map(|b| SIGNS[(b & 31) as usize] as char).collect();
    let code_hash = hex(code.as_bytes());
    save(store, &Kept { server: server.origin(), key: URL_SAFE_NO_PAD.encode(pair.private_bytes().as_ref()), token: token.to_string(), linked: false })?;
    let r: Value = Http::new(server.clone()).call("POST", "/api/app/link/offer", None, Some(&json!({ "codeHash": code_hash, "tokenHash": hex(token.as_bytes()), "appPub": pair.public_b64() })))?;
    Ok(Offer { code: format!("{}-{}", &code[..4], &code[4..]), check: short_check(&pair.public_b64())?, expires_in: r["expiresInSec"].as_u64().unwrap_or(600), code_hash })
}

/// Has a parent typed the code in? Remembers the link once it stands.
pub fn linking(server: &Server, store: &dyn SecretStore, code_hash: &str) -> Result<Linking> {
    let r: Value = Http::new(server.clone()).call("GET", &format!("/api/app/link/status?codeHash={code_hash}"), None, None)?;
    Ok(match r["state"].as_str() {
        Some("linked") => {
            let mut k = load(store, server)?.ok_or(Error::NotLinked)?;
            k.linked = true;
            save(store, &k)?;
            Linking::Linked
        }
        Some("waiting") => Linking::Waiting,
        _ => Linking::Expired,
    })
}

/// Forgets the link on this PC. The parents remove the child and its reports on the website.
pub fn forget(store: &dyn SecretStore) -> Result<()> { Ok(store.delete(REPORT_ENTRY)?) }

#[derive(Deserialize)]
struct Device { id: String, #[serde(rename = "pub")] public: String }
#[derive(Deserialize)]
struct Keys { #[serde(rename = "parentDevices")] devices: Vec<Device>, version: String }

/// A link that stands, ready to send.
pub struct Sender { http: Http, pair: KeyPair, token: Zeroizing<String>, keys: Keys }

impl Sender {
    /// None: not linked. `Error::Unauthorized`: a parent removed this child, so the link is over.
    pub fn open(server: &Server, store: &dyn SecretStore) -> Result<Option<Sender>> {
        let Some(k) = load(store, server)?.filter(|k| k.linked) else { return Ok(None) };
        let raw: [u8; 32] = Zeroizing::new(from_b64url(&k.key)?).as_slice().try_into().map_err(|_| Error::Crypto)?;
        let (http, token) = (Http::new(server.clone()), Zeroizing::new(k.token));
        let keys = http.call("GET", "/api/app/keys", Some(&token), None)?;
        Ok(Some(Sender { http, pair: KeyPair::from_private(raw), token, keys }))
    }
    /// Changes when a parent or one of their devices comes or goes: then the last weeks are sent again.
    pub fn version(&self) -> &str { &self.keys.version }
    /// Nobody could read a report yet.
    pub fn nobody(&self) -> bool { self.keys.devices.is_empty() }
    pub fn check(&self) -> Result<String> { short_check(&self.pair.public_b64()) }

    pub fn send(&self, kind: &str, key: &str, report: &Value) -> Result<()> {
        let text = Zeroizing::new(serde_json::to_vec(report).map_err(|_| Error::Protocol)?);
        let copies = self.keys.devices.iter().map(|d| Ok(json!({ "device": d.id, "blob": seal(&text, &self.pair, &d.public)? }))).collect::<Result<Vec<_>>>()?;
        self.http.call::<Value>("PUT", "/api/app/report", Some(&self.token), Some(&json!({ "kind": kind, "key": key, "copies": copies }))).map(|_| ())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::open;
    use crate::store::MemoryStore;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::sync::{Arc, Mutex};

    type Seen = Arc<Mutex<Vec<(String, String, Value)>>>;
    /// Answers like the website and keeps what was asked: (first line, authorization, body).
    fn fake(parent: &KeyPair) -> (Server, Seen) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let seen: Seen = Default::default();
        let (kept, public) = (seen.clone(), parent.public_b64());
        std::thread::spawn(move || {
            for s in l.incoming().flatten() {
                let mut r = BufReader::new(s);
                let (mut first, mut auth, mut line, mut len) = (String::new(), String::new(), String::new(), 0usize);
                while r.read_line(&mut line).unwrap_or(0) > 2 {
                    if first.is_empty() { first = line.trim().to_string() }
                    let low = line.to_ascii_lowercase();
                    if let Some(v) = low.strip_prefix("content-length:") { len = v.trim().parse().unwrap() }
                    if low.starts_with("authorization:") { auth = line[14..].trim().to_string() }
                    line.clear();
                }
                let mut body = vec![0; len];
                let _ = r.read_exact(&mut body);
                let answer = if first.contains("/link/status") { json!({ "state": "linked" }) }
                    else if first.contains("/keys") { json!({ "parentDevices": [{ "id": "dev1", "pub": public }], "version": "v1" }) }
                    else { json!({ "ok": true, "expiresInSec": 600 }) }.to_string();
                kept.lock().unwrap().push((first, auth, serde_json::from_slice(&body).unwrap_or(Value::Null)));
                let _ = r.get_mut().write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\nconnection: close\r\ncontent-length: {}\r\n\r\n{answer}", answer.len()).as_bytes());
            }
        });
        (Server::parse(&format!("http://127.0.0.1:{port}")).unwrap(), seen)
    }

    #[test]
    fn a_report_reaches_the_parent_and_nobody_else_can_read_it() {
        let parent = KeyPair::generate().unwrap();
        let (server, seen) = fake(&parent);
        let store = MemoryStore::default();
        let o = offer(&server, &store).unwrap();
        assert!(o.code.len() == 9 && o.code_hash == hex(o.code.replace('-', "").as_bytes()));
        assert!(Sender::open(&server, &store).unwrap().is_none(), "nothing is sent before a parent typed the code in");
        assert_eq!(linking(&server, &store, &o.code_hash).unwrap(), Linking::Linked);
        assert!(offer(&server, &store).is_err(), "a link that works is not replaced");
        let s = Sender::open(&server, &store).unwrap().unwrap();
        assert!(s.version() == "v1" && !s.nobody() && s.check().unwrap() == o.check);
        s.send("day", "2027-01-02", &json!({ "v": 1, "day": "2027-01-02" })).unwrap();
        let seen = seen.lock().unwrap();
        let (app_pub, token_hash) = (seen[0].2["appPub"].as_str().unwrap(), seen[0].2["tokenHash"].as_str().unwrap());
        let (first, auth, body) = seen.last().unwrap();
        assert!(first.starts_with("PUT /api/app/report") && hex(auth.strip_prefix("Bearer ").unwrap().as_bytes()) == token_hash);
        let blob = body["copies"][0]["blob"].as_str().unwrap();
        assert_eq!(serde_json::from_slice::<Value>(&open(blob, &parent, app_pub).unwrap()).unwrap()["day"], "2027-01-02");
        assert!(open(blob, &KeyPair::generate().unwrap(), app_pub).is_err());
        assert!(!body.to_string().contains("\"v\""));
        forget(&store).unwrap();
        assert!(Sender::open(&server, &store).unwrap().is_none());
    }

    /// Against the real website code (wrangler dev with a throwaway database), only by hand: the parent's side is
    /// played by the caller, who links the offer in the database within a minute.
    #[test]
    #[ignore]
    fn against_a_running_server() {
        let server = Server::parse(&std::env::var("OBSYDYN_REPORT_SERVER").unwrap()).unwrap();
        let store = MemoryStore::default();
        let o = offer(&server, &store).unwrap();
        println!("parent {}", KeyPair::from_private([7; 32]).public_b64());
        assert_eq!(linking(&server, &store, &o.code_hash).unwrap(), Linking::Waiting);
        for _ in 0..120 {
            if linking(&server, &store, &o.code_hash).unwrap() == Linking::Linked { break }
            std::thread::sleep(std::time::Duration::from_millis(500));
        }
        let s = Sender::open(&server, &store).unwrap().expect("linked");
        assert!(!s.nobody());
        let report = |n: u64| json!({ "v": 1, "day": "2027-01-02", "games": { "seconds": n, "items": [] }, "apps": { "seconds": 0, "items": [] }, "achievements": [] });
        s.send("day", "2027-01-02", &report(60)).unwrap();
        s.send("day", "2027-01-02", &report(900)).unwrap();
        println!("sent, check {}", s.check().unwrap());
    }
}
