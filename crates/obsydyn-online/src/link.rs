//! "Show a code here, confirm it on the website."

use crate::crypto::{self, KeyPair};
use crate::http::Http;
use crate::server::safe_link;
use crate::store::{DEVICE_KEY, LOST, SESSION};
use crate::{client, Client, Error, Result, SecretStore, Server};
use serde::Deserialize;
use serde_json::json;
use std::sync::Arc;
use std::time::{Duration, Instant};
use zeroize::Zeroizing;

pub enum LinkStatus {
    Pending,
    Linked(Box<Client>),
    Declined,
    /// Start again with a new code.
    Expired,
}

/// A link waiting for the person to confirm it.
pub struct PendingLink {
    /// To type on the website, e.g. `BCDF-2345`.
    pub user_code: String,
    pub verify_url: String,
    /// Put this one into the QR code.
    pub verify_url_complete: String,
    /// Six digits the website shows too.
    pub short_check: String,
    /// Poll this often.
    pub interval: Duration,
    deadline: Instant,
    device_code: Zeroizing<String>,
    http: Option<Http>,
    store: Arc<dyn SecretStore>,
    key: KeyPair,
    finished: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Started {
    device_code: String,
    user_code: String,
    verify_url: String,
    verify_url_complete: String,
    interval: u64,
    expires_in: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Token {
    status: String,
    #[serde(default)]
    token: String,
    #[serde(default)]
    device_id: String,
    user: Option<crate::User>,
}

pub(crate) fn load_key(store: &dyn SecretStore) -> Result<Option<KeyPair>> {
    let Some(bytes) = store.get(DEVICE_KEY)?.map(Zeroizing::new) else { return Ok(None) };
    Ok(<[u8; 32]>::try_from(bytes.as_slice()).ok().map(KeyPair::from_private))
}

impl PendingLink {
    pub fn expires_in(&self) -> Duration {
        self.deadline.saturating_duration_since(Instant::now())
    }

    /// `label` names this PC on the website ("Obsydyn auf <PC>"), cut to 40 characters.
    pub fn start(server: Server, label: &str, store: Arc<dyn SecretStore>) -> Result<PendingLink> {
        let http = Http::new(server);
        // a session ran out while the server could not be asked: a removed device needs a new key
        if let Some(id) = store.get(LOST)?.and_then(|b| String::from_utf8(b).ok()) {
            match client::device_gone(&http, &id) {
                Ok(false) => store.delete(LOST)?,
                // a server that cannot be asked at all is one from before this: as then, a fresh key
                Ok(true) | Err(Error::Api { status: 404, .. }) => {
                    store.delete(DEVICE_KEY)?;
                    store.delete(LOST)?;
                }
                Err(e) => return Err(e),
            }
        }
        let key = match load_key(&*store)? {
            Some(k) => k,
            None => {
                let k = KeyPair::generate()?;
                store.set(DEVICE_KEY, &k.private_bytes()[..])?;
                k
            }
        };
        let label: String = label.chars().filter(|c| !c.is_control()).take(40).collect();
        let label = if label.trim().is_empty() { "Obsydyn" } else { label.trim() };
        let s: Started = http.call("POST", "/api/app/device/start", None, Some(&json!({ "devicePub": key.public_b64(), "label": label })))?;
        let code_ok = !s.user_code.is_empty() && s.user_code.len() <= 16 && s.user_code.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
        if !code_ok || !safe_link(&s.verify_url) || !safe_link(&s.verify_url_complete) || s.device_code.len() > 128 {
            return Err(Error::Protocol);
        }
        Ok(PendingLink {
            user_code: s.user_code,
            verify_url: s.verify_url,
            verify_url_complete: s.verify_url_complete,
            short_check: crypto::short_check(&key.public_b64())?,
            interval: Duration::from_secs(s.interval.clamp(1, 30)),
            deadline: Instant::now() + Duration::from_secs(s.expires_in.min(3600)),
            device_code: Zeroizing::new(s.device_code),
            http: Some(http),
            store,
            key,
            finished: None,
        })
    }

    /// Ask once. Network trouble is an `Err`; just poll again.
    pub fn poll(&mut self) -> Result<LinkStatus> {
        if let Some(declined) = self.finished {
            return Ok(if declined { LinkStatus::Declined } else { LinkStatus::Expired });
        }
        let Some(http) = self.http.as_ref() else { return Ok(LinkStatus::Expired) };
        if self.expires_in().is_zero() {
            self.finished = Some(false);
            return Ok(LinkStatus::Expired);
        }
        let body = json!({ "deviceCode": self.device_code.as_str() });
        let t: Token = match http.call("POST", "/api/app/device/token", None, Some(&body)) {
            Ok(t) => t,
            Err(Error::Api { code, .. }) if code == "access_denied" => {
                self.finished = Some(true);
                return Ok(LinkStatus::Declined);
            }
            Err(Error::Api { code, .. }) if code == "expired_token" => {
                self.finished = Some(false);
                return Ok(LinkStatus::Expired);
            }
            Err(e) => return Err(e),
        };
        match t.status.as_str() {
            "pending" => Ok(LinkStatus::Pending),
            "ok" => {
                let token = Zeroizing::new(t.token);
                let user = t.user.ok_or(Error::Protocol)?;
                if !client::valid_token(&token) || !client::valid_id(&t.device_id) || !client::valid_id(&user.id) {
                    return Err(Error::Protocol);
                }
                let http = self.http.take().ok_or(Error::Protocol)?;
                let session = client::Session { server: http.server.origin(), token: token.to_string(), device_id: t.device_id, user_id: user.id };
                let saved = Zeroizing::new(serde_json::to_vec(&session).map_err(|_| Error::Protocol)?);
                self.store.set(SESSION, &saved)?;
                Ok(LinkStatus::Linked(Box::new(Client::new(http, self.store.clone(), self.key.clone(), session))))
            }
            _ => Err(Error::Protocol),
        }
    }
}
