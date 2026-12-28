//! Calls and parties: the website's signalling, with the sealing done here. The page hands over what it wants
//! to say in the clear and gets the answers in the clear; keys stay on this side.

use std::collections::HashMap;
use std::sync::Mutex;

use serde_json::{json, Map, Value};
use zeroize::Zeroizing;

use crate::client::Client;
use crate::{crypto, Error, Result};

/// The largest plain signal (a session description) that is sealed.
const MAX_SIGNAL: usize = 48 * 1024;

/// Public keys of party members who are not friends, as the server's party list named them: (party, user) -> key.
static MEMBERS: Mutex<Option<HashMap<(String, String), (String, String)>>> = Mutex::new(None);

fn id_ok(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/// The only requests the page may make through this door.
fn allowed(method: &str, path: &str) -> bool {
    match (method, path) {
        ("GET", "/api/ice" | "/api/ice?relay=1" | "/api/party") => true,
        ("POST", "/api/ice/used" | "/api/signal" | "/api/party") => true,
        ("POST", p) => p.strip_prefix("/api/party/").and_then(|r| r.split_once('/'))
            .is_some_and(|(id, what)| id_ok(id) && matches!(what, "join" | "leave" | "invite" | "signal")),
        _ => false,
    }
}

/// What the page wants said, and whom it thinks it is for: `{"seal": payload, "pub": hint}` as a string.
fn marker(v: Option<&Value>) -> Result<(Zeroizing<Vec<u8>>, String)> {
    let m: Value = v.and_then(Value::as_str).filter(|s| s.len() <= MAX_SIGNAL)
        .and_then(|s| serde_json::from_str(s).ok()).ok_or(Error::Protocol)?;
    // the exact text the website would have sealed
    let plain = m.get("seal").and_then(Value::as_str).filter(|s| s.starts_with('{')).ok_or(Error::Protocol)?;
    let hint = m.get("pub").and_then(Value::as_str).unwrap_or_default().to_string();
    Ok((Zeroizing::new(plain.as_bytes().to_vec()), hint))
}

impl Client {
    /// One of the call and party requests. Signals arrive in the clear and leave sealed for their device.
    pub fn call_request(&self, method: &str, path: &str, body: Option<Value>) -> Result<Value> {
        if !allowed(method, path) {
            return Err(Error::Protocol);
        }
        let body = match (path, body) {
            ("/api/signal", Some(b)) => Some(self.sealed_call(b)?),
            (p, Some(b)) if p.starts_with("/api/party/") && p.ends_with("/signal") => {
                let party = p.split('/').nth(3).unwrap_or_default();
                let to = b.get("to").and_then(Value::as_str).filter(|s| id_ok(s)).ok_or(Error::Protocol)?;
                let (plain, hint) = marker(b.get("blob"))?;
                let public = self.member_key(party, to, &hint)?;
                Some(json!({ "to": to, "blob": crypto::seal(&plain, self.key(), &public)? }))
            }
            (_, b) => b,
        };
        self.request(method, path, body.as_ref())
    }

    fn sealed_call(&self, b: Value) -> Result<Value> {
        let to = b.get("to").and_then(Value::as_str).filter(|s| id_ok(s)).ok_or(Error::Protocol)?;
        let call = b.get("callId").and_then(Value::as_str).filter(|s| id_ok(s)).ok_or(Error::Protocol)?;
        let mut devices = self.friend_device_list(to);
        if devices.is_empty() {
            self.refresh()?;
            devices = self.friend_device_list(to);
        }
        let mut copies = Vec::new();
        for c in b.get("copies").and_then(Value::as_array).ok_or(Error::Protocol)?.iter().take(32) {
            let Some(d) = c.get("device").and_then(Value::as_str).and_then(|id| devices.iter().find(|d| d.id == id)) else { continue };
            let (plain, _) = marker(c.get("blob"))?;
            copies.push(json!({ "device": d.id, "blob": crypto::seal(&plain, self.key(), &d.public_key)? }));
        }
        if copies.is_empty() {
            return Err(Error::Protocol);
        }
        let mut out = Map::from_iter([("to".to_string(), to.into()), ("callId".to_string(), call.into()), ("copies".to_string(), copies.into())]);
        if let Some(ring) = b.get("ring").and_then(Value::as_str).filter(|r| matches!(*r, "start" | "end")) {
            out.insert("ring".into(), ring.into());
        }
        Ok(out.into())
    }

    /// The key to seal a party signal with: the hint only counts when a friend's device or the server's own
    /// party list has it for that person.
    fn member_key(&self, party: &str, user: &str, hint: &str) -> Result<String> {
        if self.friend_device_list(user).iter().any(|d| d.public_key == hint) {
            return Ok(hint.to_string());
        }
        let cached = || MEMBERS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_default()
            .get(&(party.to_string(), user.to_string())).map(|m| m.1.clone());
        if cached().as_deref() != Some(hint) {
            self.load_members()?;
        }
        cached().filter(|k| k == hint).ok_or(Error::Protocol)
    }

    fn load_members(&self) -> Result<()> {
        let list = self.request("GET", "/api/party", None)?;
        let mut seen = MEMBERS.lock().unwrap_or_else(|e| e.into_inner());
        let seen = seen.get_or_insert_default();
        seen.clear();
        for p in list.get("parties").and_then(Value::as_array).into_iter().flatten() {
            let Some(party) = p.get("id").and_then(Value::as_str) else { continue };
            for m in p.get("members").and_then(Value::as_array).into_iter().flatten() {
                let t = |k: &str| m.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string);
                if let (Some(user), Some(device), Some(key)) = (t("id"), t("deviceId"), t("pub")) {
                    seen.insert((party.to_string(), user), (device, key));
                }
            }
        }
        Ok(())
    }

    /// Who this PC is in a call, and whom it can ring: names and device ids, never a key.
    pub fn call_identity(&self) -> Result<Value> {
        let me = self.me()?;
        let friends: Vec<Value> = self.friends()?.friends.iter().filter(|f| !f.blocked).map(|f| json!({
            "id": f.user.id, "username": f.user.username, "displayName": f.user.display_name,
            "devices": f.devices.iter().map(|d| json!({ "id": d.id })).collect::<Vec<_>>(),
        })).collect();
        Ok(json!({ "user": { "id": me.user.id, "username": me.user.username, "displayName": me.user.display_name }, "device": self.device_id(), "friends": friends }))
    }

    /// A push about a call or a party, with its blob opened. `None` when it cannot be opened.
    pub fn open_call(&self, push: &Value) -> Option<Value> {
        let text = |k: &str| push.get(k).and_then(Value::as_str).filter(|s| id_ok(s));
        let kind = push.get("type")?.as_str()?;
        if kind == "party" {
            let mut out = json!({ "type": "party" });
            if let (Some(invite), Some(from)) = (text("invite"), text("from")) {
                out["invite"] = invite.into();
                out["from"] = from.into();
            }
            return Some(out);
        }
        let (from, device) = (text("from")?, text("fromDevice")?);
        let friend = || self.friend_device_list(from).into_iter().find(|d| d.id == device).map(|d| d.public_key);
        let (public, id_name, id) = match kind {
            "signal" => {
                let key = friend().or_else(|| { self.refresh().ok()?; friend() })?;
                (key, "callId", text("callId")?)
            }
            "party-signal" => {
                let party = text("partyId")?;
                let member = || MEMBERS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_default()
                    .get(&(party.to_string(), from.to_string())).filter(|m| m.0 == device).map(|m| m.1.clone());
                let key = friend().or_else(member).or_else(|| { self.load_members().ok()?; member() })?;
                (key, "partyId", party)
            }
            _ => return None,
        };
        let plain = Zeroizing::new(crypto::open(push.get("blob")?.as_str()?, self.key(), &public).ok()?);
        let plain = std::str::from_utf8(&plain).ok()?;
        // only signals for this device get this far (live.rs)
        Some(json!({ "type": kind, "from": from, "fromDevice": device, "toDevice": self.device_id(), id_name: id, "blob": plain }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_call_and_party_requests_pass() {
        for (m, p) in [("GET", "/api/ice"), ("POST", "/api/signal"), ("POST", "/api/party/ab-1/join"), ("POST", "/api/party/ab/signal")] {
            assert!(allowed(m, p), "{m} {p}");
        }
        for (m, p) in [("GET", "/api/me"), ("DELETE", "/api/party"), ("POST", "/api/party/../me/join"), ("POST", "/api/party/a/b/join"), ("GET", "/api/signal")] {
            assert!(!allowed(m, p), "{m} {p}");
        }
    }

    #[test]
    fn the_marker_hands_over_exactly_what_the_page_said() {
        let said = r#"{"k":"invite","video":false}"#;
        let m = Value::String(json!({ "seal": said, "pub": "dev" }).to_string());
        let (plain, hint) = marker(Some(&m)).unwrap();
        assert_eq!((plain.as_slice(), hint.as_str()), (said.as_bytes(), "dev"));
        assert!(marker(Some(&Value::String("already sealed".into()))).is_err());
    }
}
