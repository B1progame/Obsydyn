//! Parents' lock for an account (server: online/worker/src/manage.ts). The app on the PC creates a secret, the
//! account says yes itself, and from then on only that secret locks and unlocks. The secret stays in the secure
//! store of the operating system; the caller checks the parent PIN before using it.

use crate::http::Http;
use crate::{Client, Error, Result, SecretStore, Server};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

/// Kept apart from the two entries of a link: unlinking the PC does not end the management.
pub const SECRET_ENTRY: &str = "obsydyn-online.manage";

#[derive(Serialize, Deserialize)]
struct Kept {
    server: String,
    secret: String,
}

/// What the account itself is told (`GET /api/manage`).
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct AccountLock {
    pub managed: bool,
    pub locked: bool,
    /// Unix milliseconds, 0 = when a parent opens it.
    pub opens_at: i64,
    /// "parents", "bedtime" or "".
    pub by: String,
    pub calls: bool,
    pub friends: bool,
    pub groups: bool,
    pub info_seen: u32,
}

impl Client {
    pub fn lock_state(&self) -> Result<AccountLock> {
        self.fetch("GET", "/api/manage")
    }

    pub fn info_seen(&self, version: u32) -> Result<()> {
        self.send("POST", "/api/info/seen", Some(&json!({ "version": version })))
    }
}

/// One secret per server: linking the app to another server must not lose the way back to the old account.
/// A single one is stored as before, so an older version still reads it.
fn kept(store: &dyn SecretStore) -> Result<Vec<Kept>> {
    let Some(raw) = store.get(SECRET_ENTRY)?.map(Zeroizing::new) else { return Ok(Vec::new()) };
    Ok(serde_json::from_slice::<Vec<Kept>>(&raw).ok().or_else(|| serde_json::from_slice::<Kept>(&raw).ok().map(|k| vec![k])).unwrap_or_default())
}

fn keep(store: &dyn SecretStore, all: &[Kept]) -> Result<()> {
    if all.is_empty() {
        store.delete(SECRET_ENTRY)?;
        return Ok(());
    }
    let raw = if all.len() == 1 { serde_json::to_vec(&all[0]) } else { serde_json::to_vec(all) };
    store.set(SECRET_ENTRY, &Zeroizing::new(raw.map_err(|_| Error::Protocol)?))?;
    Ok(())
}

/// Is there a secret for this profile (management asked for or running)?
pub fn has_secret(store: &dyn SecretStore) -> Result<bool> {
    Ok(!kept(store)?.is_empty())
}

/// Asks the server to manage the account that `client` is signed in to. The account still has to say yes on the
/// website. The secret is written first, so that a yes can never meet a lost secret.
pub fn offer(client: &Client, server: &Server, store: &dyn SecretStore, pc: &str) -> Result<()> {
    // a secret in use is never replaced: that would leave an account nobody can open
    let mut all = kept(store)?;
    if all.iter().any(|k| k.server == server.origin()) {
        match parent_get(server, store) {
            Ok(_) => return Err(Error::Api { status: 409, code: "managed".into() }),
            Err(Error::NotLinked) => {}
            Err(Error::Api { code, .. }) if code == "not_managed" => {}
            Err(e) => return Err(e),
        }
    }
    let mut raw = Zeroizing::new([0u8; 32]);
    getrandom::getrandom(raw.as_mut()).map_err(|_| Error::Crypto)?;
    let secret = Zeroizing::new(URL_SAFE_NO_PAD.encode(raw.as_ref()));
    all.retain(|k| k.server != server.origin());
    all.push(Kept { server: server.origin(), secret: secret.to_string() });
    keep(store, &all)?;
    let hash: String = Sha256::digest(secret.as_bytes()).iter().map(|b| format!("{b:02x}")).collect();
    client.send("POST", "/api/manage/offer", Some(&json!({ "secretHash": hash, "pc": pc })))
}

fn parent(server: &Server, store: &dyn SecretStore, method: &str, body: Option<&Value>) -> Result<Value> {
    let k = kept(store)?.into_iter().find(|k| k.server == server.origin()).ok_or(Error::NotLinked)?;
    let secret = Zeroizing::new(k.secret);
    Http::new(server.clone()).call_with(method, "/api/app/manage", ("x-manage-secret", &secret), body)
}

/// The parents' view: lock state, finer switches, schedule and the reports sent to them.
/// `Error::Api { code: "not_managed", .. }` until the account has said yes (or after the owner removed it).
pub fn parent_get(server: &Server, store: &dyn SecretStore) -> Result<Value> {
    parent(server, store, "GET", None)
}

pub fn parent_set(server: &Server, store: &dyn SecretStore, change: &Value) -> Result<Value> {
    parent(server, store, "PUT", Some(change))
}

/// Ends the management and drops the secret.
pub fn parent_remove(server: &Server, store: &dyn SecretStore) -> Result<()> {
    match parent(server, store, "DELETE", None) {
        Ok(_) => {}
        Err(Error::Api { code, .. }) if code == "not_managed" => {}
        Err(e) => return Err(e),
    }
    let mut all = kept(store)?;
    all.retain(|k| k.server != server.origin());
    keep(store, &all)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::client::Session;
    use crate::crypto::KeyPair;
    use crate::store::MemoryStore;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::sync::Arc;

    /// A server that says yes to everything and reports `managed`.
    fn fake() -> Server {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for s in l.incoming().flatten() {
                let mut r = BufReader::new(s);
                let (mut line, mut len) = (String::new(), 0);
                while r.read_line(&mut line).unwrap_or(0) > 2 {
                    if let Some(v) = line.to_ascii_lowercase().strip_prefix("content-length:") { len = v.trim().parse().unwrap(); }
                    line.clear();
                }
                let _ = r.read_exact(&mut vec![0; len]);
                let _ = r.get_mut().write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\nconnection: close\r\ncontent-length: 2\r\n\r\n{}");
            }
        });
        Server::parse(&format!("http://127.0.0.1:{port}")).unwrap()
    }

    #[test]
    fn a_new_server_keeps_the_old_accounts_secret() {
        let store: Arc<MemoryStore> = Arc::new(MemoryStore::default());
        let (old, new) = (fake(), fake());
        let client = |s: &Server| {
            let session = Session { server: s.origin(), token: "t".into(), device_id: "d".into(), user_id: "u".into() };
            Client::new(Http::new(s.clone()), store.clone(), KeyPair::generate().unwrap(), session)
        };
        offer(&client(&old), &old, store.as_ref(), "PC").unwrap();
        offer(&client(&new), &new, store.as_ref(), "PC").unwrap();
        parent_get(&old, store.as_ref()).expect("the parents can still open the old account");
        parent_get(&new, store.as_ref()).expect("and the new one");
        // taking one back leaves the other
        parent_remove(&new, store.as_ref()).unwrap();
        assert!(matches!(parent_get(&new, store.as_ref()), Err(Error::NotLinked)));
        parent_get(&old, store.as_ref()).expect("still kept");
        parent_remove(&old, store.as_ref()).unwrap();
        assert!(!has_secret(store.as_ref()).unwrap());
    }
}
