use crate::crypto::{self, KeyPair};
use crate::http::Http;
use crate::store::{DEVICE_KEY, LOST, SESSION};
use crate::rich::{self, Extras};
use crate::trust::{self, TrustStore};
use crate::{link, live, *};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex, MutexGuard};
use zeroize::{Zeroize, Zeroizing};

/// Characters per message.
pub const MAX_TEXT: usize = 4000;
/// The server's limit for one encrypted copy.
const MAX_BLOB: usize = 16 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Session {
    pub server: String,
    pub token: String,
    pub device_id: String,
    pub user_id: String,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.token.zeroize();
    }
}

pub(crate) fn valid_id(s: &str) -> bool {
    (1..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub(crate) fn valid_token(s: &str) -> bool {
    s.len() >= 20 && valid_id(s)
}

#[derive(Default)]
struct Directory {
    /// Own devices that are not removed, with their approval.
    own: Vec<(Device, bool)>,
    friends: Vec<Friend>,
    groups: Vec<Group>,
}

pub(crate) struct Inner {
    pub http: Http,
    store: Arc<dyn SecretStore>,
    key: KeyPair,
    pub session: Session,
    directory: Mutex<Directory>,
    trust: Mutex<Trusted>,
}

impl Inner {
    /// The server no longer accepts us: forget the token. The key goes only when this device was really
    /// removed (a removed key is refused for ever); a session that merely ran out keeps it, so that signing in
    /// again is the same device and everything sealed for it stays readable.
    pub(crate) fn wipe_if_current(&self) {
        let current = self.store.get(SESSION).ok().flatten().map(Zeroizing::new);
        let ours = current.and_then(|b| serde_json::from_slice::<Session>(&b).ok()).is_some_and(|s| s.token == self.session.token);
        if ours {
            let _ = self.store.delete(SESSION);
            match device_gone(&self.http, &self.session.device_id) {
                Ok(true) => drop(self.store.delete(DEVICE_KEY)),
                Ok(false) => {}
                Err(_) => drop(self.store.set(LOST, self.session.device_id.as_bytes())),
            }
        }
    }
}

/// Asks, without any sign-in, whether a device was removed from its account.
pub(crate) fn device_gone(http: &Http, device: &str) -> Result<bool> {
    let v: Value = http.call("POST", "/api/auth/device-state", None, Some(&serde_json::json!({ "device": device })))?;
    v.get("gone").and_then(Value::as_bool).ok_or(Error::Protocol)
}

/// A linked account. Cheap to clone; all calls block, so use them off the UI thread.
#[derive(Clone)]
pub struct Client(Arc<Inner>);

/// The book of known devices (trust.rs); without a place to keep it, it lives as long as the client.
#[derive(Default)]
struct Trusted {
    store: Option<Arc<dyn TrustStore>>,
    book: trust::Book,
}

#[derive(Deserialize)]
struct RawDevice {
    id: String,
    #[serde(rename = "pub")]
    public_key: String,
    #[serde(default)]
    label: String,
    #[serde(default)]
    revoked: Value,
    #[serde(default)]
    approved: Value,
}

/// The database answers 0/1, other places true/false.
fn truthy(v: &Value) -> bool {
    v.as_bool().unwrap_or_else(|| v.as_i64().is_some_and(|n| n != 0))
}

impl RawDevice {
    fn device(self) -> Device {
        Device { id: self.id, public_key: self.public_key, label: self.label }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawMe {
    user: User,
    device_id: String,
    devices: Vec<RawDevice>,
    approved: bool,
    status: String,
}

#[derive(Deserialize)]
struct RawFriend {
    #[serde(flatten)]
    user: User,
    #[serde(default)]
    blocked: bool,
    #[serde(default)]
    devices: Vec<RawDevice>,
}

#[derive(Deserialize)]
struct RawFriends {
    friends: Vec<RawFriend>,
    incoming: Vec<User>,
    outgoing: Vec<User>,
}

#[derive(Deserialize)]
struct RawGroup {
    id: String,
    name: String,
    owner: String,
    #[serde(default)]
    members: Vec<RawFriend>,
}

#[derive(Deserialize)]
struct RawGroups {
    groups: Vec<RawGroup>,
}

/// What a group copy holds (online/APP-CONTRACT.md, part 4).

#[derive(Deserialize)]
struct Messages {
    messages: Vec<Envelope>,
}

#[derive(Deserialize)]
struct Latest {
    latest: Vec<Envelope>,
}

#[derive(Deserialize)]
struct Status {
    #[serde(default)]
    status: String,
}

#[derive(Deserialize)]
struct Payload {
    text: Option<String>,
    g: Option<Value>,
    to: Option<Value>,
    #[serde(flatten)]
    rest: serde_json::Map<String, Value>,
}


pub(crate) fn checked(id: &str) -> Result<&str> {
    if valid_id(id) { Ok(id) } else { Err(Error::Protocol) }
}

impl Client {
    #[cfg(test)]
    pub(crate) fn inner(&self) -> Arc<Inner> {
        self.0.clone()
    }

    pub(crate) fn new(http: Http, store: Arc<dyn SecretStore>, key: KeyPair, session: Session) -> Client {
        Client(Arc::new(Inner { http, store, key, session, directory: Mutex::default(), trust: Mutex::default() }))
    }

    /// The linked account for this server, or `None` if there is none. A stored token is only
    /// ever used with the server that issued it.
    pub fn open(server: Server, store: Arc<dyn SecretStore>) -> Result<Option<Client>> {
        let Some(bytes) = store.get(SESSION)?.map(Zeroizing::new) else { return Ok(None) };
        let Ok(session) = serde_json::from_slice::<Session>(&bytes) else { return Ok(None) };
        let Some(key) = link::load_key(&*store)? else { return Ok(None) };
        if session.server != server.origin() || !valid_token(&session.token) {
            return Ok(None);
        }
        Ok(Some(Client::new(Http::new(server), store, key, session)))
    }

    /// Shown while linking and in the device list.
    pub fn short_check(&self) -> Result<String> {
        crypto::short_check(&self.0.key.public_b64())
    }

    pub fn user_id(&self) -> &str {
        &self.0.session.user_id
    }

    pub fn device_id(&self) -> &str {
        &self.0.session.device_id
    }

    /// Bytes used by calls and live connections of this client.
    pub fn traffic(&self) -> Traffic {
        self.0.http.counter.snapshot()
    }

    fn call<T: serde::de::DeserializeOwned>(&self, method: &str, path: &str, body: Option<&Value>) -> Result<T> {
        let result = self.0.http.call(method, path, Some(&self.0.session.token), body);
        if matches!(result, Err(Error::Unauthorized)) {
            self.0.wipe_if_current();
        }
        result
    }

    pub(crate) fn key(&self) -> &KeyPair {
        &self.0.key
    }

    pub(crate) fn own_devices(&self) -> Vec<(Device, bool)> {
        self.directory().own.clone()
    }

    pub(crate) fn friend_device_list(&self, id: &str) -> Vec<Device> {
        self.friend_devices(id).unwrap_or_default()
    }

    pub(crate) fn request(&self, method: &str, path: &str, body: Option<&Value>) -> Result<Value> {
        self.call(method, path, body)
    }

    pub(crate) fn fetch<T: serde::de::DeserializeOwned>(&self, method: &str, path: &str) -> Result<T> {
        self.call(method, path, None)
    }

    pub(crate) fn call_as<T: serde::de::DeserializeOwned>(&self, method: &str, path: &str) -> Result<T> {
        self.call(method, path, None)
    }

    /// Sealed bytes as they are (game pictures).
    pub(crate) fn send_bytes(&self, method: &str, path: &str, bytes: &[u8]) -> Result<()> {
        let result = self.0.http.upload::<Value>(method, path, &self.0.session.token, bytes);
        if matches!(result, Err(Error::Unauthorized)) {
            self.0.wipe_if_current();
        }
        result.map(drop)
    }

    pub(crate) fn send(&self, method: &str, path: &str, body: Option<&Value>) -> Result<()> {
        self.call::<Value>(method, path, body).map(drop)
    }

    fn directory(&self) -> MutexGuard<'_, Directory> {
        self.0.directory.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Own account, approval state and devices. Works even while waiting for approval.
    /// Where the known devices are kept between runs.
    pub fn keep_trust(&self, store: Arc<dyn TrustStore>) {
        self.trusted().store = Some(store);
    }

    fn trusted(&self) -> MutexGuard<'_, Trusted> {
        self.0.trust.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Reads the book, changes the part of this account, writes it back.
    fn with_book<T>(&self, change: impl FnOnce(&mut std::collections::BTreeMap<String, trust::Known>) -> T) -> T {
        let mut t = self.trusted();
        if let Some(raw) = t.store.as_ref().and_then(|s| s.load()) {
            t.book = serde_json::from_str(&raw).unwrap_or_default();
        }
        let before = t.book.get(&self.0.session.user_id).cloned();
        let out = change(t.book.entry(self.0.session.user_id.clone()).or_default());
        if before.as_ref() != t.book.get(&self.0.session.user_id) {
            if let (Some(s), Ok(raw)) = (t.store.as_ref(), serde_json::to_string(&t.book)) {
                s.save(&raw);
            }
        }
        out
    }

    fn notice<'a>(&self, people: impl Iterator<Item = (&'a str, &'a [Device])>) {
        let mine = self.0.key.public_b64();
        self.with_book(|book| {
            for (person, devices) in people {
                let pubs: Vec<String> = devices.iter().map(|d| d.public_key.clone()).collect();
                trust::see(book, person, &pubs, &mine);
            }
        });
    }

    /// Who got a new device, for this account. The own account stands under its own id.
    pub fn trust_view(&self) -> std::collections::BTreeMap<String, trust::Known> {
        self.with_book(|book| book.clone())
    }

    /// The names of own devices that are new to this PC.
    pub fn own_new_devices(&self) -> Vec<String> {
        let fresh = self.trust_view().remove(&self.0.session.user_id).map(|k| k.fresh).unwrap_or_default();
        self.directory().own.iter().filter(|(d, _)| fresh.contains(&d.public_key)).map(|(d, _)| d.label.clone()).collect()
    }

    /// An empty person means the own account.
    pub fn trust_mark(&self, person: &str, what: trust::Mark) {
        let person = if person.is_empty() { self.0.session.user_id.as_str() } else { person };
        self.with_book(|book| trust::mark(book, person, what));
    }

    pub fn me(&self) -> Result<Me> {
        let me: RawMe = self.call("GET", "/api/me", None)?;
        let own: Vec<(Device, bool)> = me
            .devices
            .into_iter()
            .filter(|d| !truthy(&d.revoked))
            .map(|d| {
                let approved = truthy(&d.approved);
                (d.device(), approved)
            })
            .collect();
        let devices = own.iter().map(|(d, _)| d.clone()).collect();
        let approved: Vec<Device> = own.iter().filter(|(_, ok)| *ok).map(|(d, _)| d.clone()).collect();
        self.notice(std::iter::once((me.user.id.as_str(), approved.as_slice())));
        self.directory().own = own;
        let state = match me.status.as_str() {
            "approved" => AccountState::Approved,
            "waiting" => AccountState::Waiting,
            _ => AccountState::Declined,
        };
        Ok(Me { user: me.user, device_id: me.device_id, devices, state, device_approved: me.approved })
    }

    pub fn friends(&self) -> Result<Friends> {
        let raw: RawFriends = self.call("GET", "/api/friends", None)?;
        let friends: Vec<Friend> = raw
            .friends
            .into_iter()
            .map(|f| Friend { user: f.user, blocked: f.blocked, devices: f.devices.into_iter().map(RawDevice::device).collect() })
            .collect();
        self.notice(friends.iter().map(|f| (f.user.id.as_str(), f.devices.as_slice())));
        self.directory().friends = friends.clone();
        Ok(Friends { friends, incoming: raw.incoming, outgoing: raw.outgoing })
    }

    pub fn send_friend_request(&self, username: &str) -> Result<RequestResult> {
        let username = username.trim().to_lowercase();
        let s: Status = self.call("POST", "/api/friends/request", Some(&json!({ "username": username })))?;
        Ok(if s.status == "accepted" { RequestResult::Accepted } else { RequestResult::Pending })
    }

    pub fn respond_to_request(&self, user_id: &str, accept: bool) -> Result<()> {
        let body = json!({ "userId": user_id, "accept": accept });
        self.call::<Status>("POST", "/api/friends/respond", Some(&body)).map(drop)
    }

    pub fn remove_friend(&self, user_id: &str) -> Result<()> {
        self.call::<Value>("DELETE", &format!("/api/friends/{}", checked(user_id)?), None).map(drop)
    }

    /// The group chats of this account. A server without groups answers 404: none.
    pub fn groups(&self) -> Result<Vec<Group>> {
        let raw: RawGroups = match self.call("GET", "/api/groups", None) {
            Err(Error::Api { status: 404, .. }) => RawGroups { groups: Vec::new() },
            other => other?,
        };
        let groups: Vec<Group> = raw
            .groups
            .into_iter()
            .filter(|g| valid_id(&g.id))
            .map(|g| Group {
                id: g.id,
                name: g.name.chars().filter(|c| !c.is_control()).take(40).collect(),
                owner: g.owner,
                members: g.members.into_iter().map(|m| Friend { user: m.user, blocked: m.blocked, devices: m.devices.into_iter().map(RawDevice::device).collect() }).collect(),
            })
            .collect();
        self.notice(groups.iter().flat_map(|g| g.members.iter()).filter(|m| m.user.id != self.0.session.user_id).map(|m| (m.user.id.as_str(), m.devices.as_slice())));
        self.directory().groups = groups.clone();
        Ok(groups)
    }

    pub(crate) fn member_devices(&self, group: &str, user: &str) -> Vec<Device> {
        self.directory().groups.iter().find(|g| g.id == group).map(|g| g.members.iter().filter(|m| m.user.id == user).flat_map(|m| m.devices.clone()).collect()).unwrap_or_default()
    }

    fn group_devices(&self, id: &str) -> Option<Vec<Device>> {
        self.directory().groups.iter().find(|g| g.id == id).map(|g| g.members.iter().flat_map(|m| m.devices.clone()).collect())
    }

    /// Encrypts one copy for every device of every member (own devices included), and sends it.
    pub fn send_group_text(&self, group_id: &str, text: &str) -> Result<Sent> {
        if text.trim().is_empty() {
            return Err(Error::BadMessage);
        }
        self.send_rich(group_id, true, text, &Extras::default())
    }

    pub(crate) fn refresh(&self) -> Result<()> {
        self.me()?;
        self.friends()?;
        self.groups()?;
        Ok(())
    }

    fn friend_devices(&self, id: &str) -> Option<Vec<Device>> {
        self.directory().friends.iter().find(|f| f.user.id == id).map(|f| f.devices.clone())
    }

    /// Encrypts one copy for every device of the friend and of this account, and sends it.
    pub fn send_text(&self, friend_id: &str, text: &str) -> Result<Sent> {
        if text.trim().is_empty() {
            return Err(Error::BadMessage);
        }
        self.send_rich(friend_id, false, text, &Extras::default())
    }

    /// A message with extras (sticker, effects, media, delete, reaction) to a friend or a group. `text` is
    /// what an older app shows. A delete or a reaction wakes nobody's phone.
    pub fn send_rich(&self, conv: &str, group: bool, text: &str, extras: &Extras) -> Result<Sent> {
        checked(conv)?;
        if text.chars().count() > MAX_TEXT || (text.is_empty() && extras.media.is_none() && extras.sticker.is_none() && !extras.is_control()) {
            return Err(Error::BadMessage);
        }
        let plain = Zeroizing::new(serde_json::to_vec(&rich::wire(text, extras, if group { "g" } else { "to" }, conv)).map_err(|_| Error::Protocol)?);
        if plain.len() > rich::MAX_PAYLOAD && (extras.media.is_some() || extras.fx.is_some()) {
            return Err(Error::BadMessage);
        }
        let quiet = if extras.is_control() { "?quiet=1" } else { "" };
        let mut retried = false;
        loop {
            let targets = self.targets(conv, group)?;
            let mut copies = Vec::with_capacity(targets.len());
            for d in &targets {
                let blob = crypto::seal(&plain, &self.0.key, &d.public_key)?;
                if blob.len() > MAX_BLOB {
                    return Err(Error::BadMessage);
                }
                copies.push(json!({ "device": d.id, "blob": blob }));
            }
            let (path, body) = if group {
                (format!("/api/groups/{conv}/messages{quiet}"), json!({ "copies": copies }))
            } else {
                (format!("/api/messages{quiet}"), json!({ "to": conv, "copies": copies }))
            };
            match self.call("POST", &path, Some(&body)) {
                Err(Error::Api { code, .. }) if code == "devices_changed" && !retried => {
                    retried = true;
                    self.refresh()?;
                }
                Err(Error::Api { code, .. }) if code == "not_friends" => return Err(Error::NotFriend),
                other => return other,
            }
        }
    }

    /// Every device a sealed box of this chat or group needs a copy for: exactly the approved ones of everybody
    /// in it. Refused ("held") while somebody's compared safety number has changed and nobody said yes.
    pub(crate) fn targets(&self, conv: &str, group: bool) -> Result<Vec<Device>> {
        checked(conv)?;
        if group {
            if self.group_devices(conv).is_none() {
                self.groups()?;
            }
        } else if self.directory().own.is_empty() || self.friend_devices(conv).is_none() {
            self.refresh()?;
        }
        let targets = if group {
            self.group_devices(conv).ok_or(Error::NotFriend)?
        } else {
            let mut t = self.friend_devices(conv).ok_or(Error::NotFriend)?;
            // the server wants exactly the approved devices
            t.extend(self.directory().own.iter().filter(|(_, ok)| *ok).map(|(d, _)| d.clone()));
            t
        };
        // compared before and changed since: the person decides before anything is sealed
        let owners: Vec<String> = if group {
            self.directory().groups.iter().find(|g| g.id == conv).map(|g| g.members.iter().map(|m| m.user.id.clone()).collect()).unwrap_or_default()
        } else {
            vec![conv.to_string()]
        };
        let me = &self.0.session.user_id;
        if self.with_book(|book| owners.iter().any(|o| o != me && book.get(o).is_some_and(|k| k.held))) {
            return Err(Error::Api { status: 409, code: "held".into() });
        }
        Ok(targets)
    }

    /// Removes a message from the server: this device's copy, or (only its author) every copy.
    pub fn delete_message(&self, msg_id: &str, all: bool) -> Result<()> {
        let all = if all { "&all=1" } else { "" };
        self.call::<Value>("DELETE", &format!("/api/message?id={}{all}", checked(msg_id)?), None).map(drop)
    }

    /// Everybody of a chat or group but this device, as (user, device): who can be asked for a file.
    pub fn peers(&self, conv: &str) -> Vec<(String, String)> {
        let me = self.user_id().to_string();
        let unknown = {
            let dir = self.directory();
            dir.own.is_empty() || !(dir.friends.iter().any(|f| f.user.id == conv) || dir.groups.iter().any(|g| g.id == conv))
        };
        if unknown {
            // offline: what is known has to do
            let _ = self.refresh();
        }
        let dir = self.directory();
        let own = dir.own.iter().filter(|(_, ok)| *ok).map(|(d, _)| (me.clone(), d.id.clone()));
        let of = |f: &Friend| f.devices.iter().map(|d| (f.user.id.clone(), d.id.clone())).collect::<Vec<_>>();
        let others: Vec<(String, String)> = match dir.groups.iter().find(|g| g.id == conv) {
            Some(g) => g.members.iter().filter(|m| m.user.id != me && !m.blocked).flat_map(of).collect(),
            None => dir.friends.iter().filter(|f| f.user.id == conv && !f.blocked).flat_map(of).collect(),
        };
        others.into_iter().chain(own).filter(|(_, d)| *d != self.0.session.device_id).collect()
    }

    /// May files and their connection set-up move between this account and `user` in this chat?
    fn may_reach(&self, conv: &str, user: &str) -> bool {
        let dir = self.directory();
        let group = dir.groups.iter().find(|g| g.id == conv);
        if dir.friends.iter().any(|f| f.user.id == user && f.blocked) {
            return false;
        }
        match group {
            Some(g) => g.members.iter().any(|m| m.user.id == user && !m.blocked),
            None if user == self.user_id() => dir.friends.iter().any(|f| f.user.id == conv && !f.blocked),
            None => user == conv && dir.friends.iter().any(|f| f.user.id == conv),
        }
    }

    /// Seals one connection signal for one device and hands it to `/api/p2p`; false when that device is not
    /// there right now (or may not be asked).
    pub fn send_signal(&self, conv: &str, device: &str, mut signal: Value) -> Result<bool> {
        checked(conv)?;
        let Some((user, _)) = self.peers(conv).into_iter().find(|(_, d)| d == device) else { return Ok(false) };
        if user != self.user_id() && !self.may_reach(conv, &user) {
            return Ok(false);
        }
        let public = {
            let dir = self.directory();
            let mut all = dir.own.iter().map(|(d, _)| d).chain(dir.friends.iter().flat_map(|f| &f.devices)).chain(dir.groups.iter().flat_map(|g| &g.members).flat_map(|m| &m.devices));
            all.find(|d| d.id == device).map(|d| d.public_key.clone())
        };
        let Some(public) = public else { return Ok(false) };
        let group = self.directory().groups.iter().any(|g| g.id == conv);
        signal[if group { "g" } else { "to" }] = conv.into();
        let plain = serde_json::to_vec(&signal).map_err(|_| Error::Protocol)?;
        let blob = crypto::seal(&plain, &self.0.key, &public)?;
        let mut body = json!({ "device": device, "blob": blob });
        if group {
            body["group"] = conv.into();
        }
        let r: Value = self.call("POST", "/api/p2p", Some(&body))?;
        Ok(r.get("delivered").and_then(Value::as_bool) == Some(true))
    }

    /// Opens a signal another device sent: the chat it belongs to and what it says. `None` when it cannot be
    /// opened, was sealed for another chat or comes from somebody who may not.
    pub fn open_signal(&self, from: &str, from_device: &str, blob: &str) -> Option<(String, Value)> {
        let key = || {
            let dir = self.directory();
            let found = if from == self.user_id() {
                dir.own.iter().map(|(d, _)| d).find(|d| d.id == from_device).map(|d| d.public_key.clone())
            } else {
                let members = dir.groups.iter().flat_map(|g| &g.members);
                dir.friends.iter().chain(members).filter(|f| f.user.id == from).flat_map(|f| &f.devices).find(|d| d.id == from_device).map(|d| d.public_key.clone())
            };
            found
        };
        let key = match key() {
            Some(k) => k,
            None => {
                self.refresh().ok()?;
                key()?
            }
        };
        let plain = Zeroizing::new(crypto::open(blob, &self.0.key, &key).ok()?);
        let p: Value = serde_json::from_slice(&plain).ok()?;
        let text = |k: &str| p.get(k).and_then(Value::as_str).filter(|s| valid_id(s)).map(str::to_string);
        let conv = match text("g") {
            Some(g) => g,
            None if from == self.user_id() => text("to")?,
            None if text("to").is_none_or(|to| to == self.user_id()) => from.to_string(),
            None => return None,
        };
        self.may_reach(&conv, from).then_some((conv, p))
    }

    /// The address servers for a direct connection. Relays (`turn:`) are dropped: files never cost relay traffic.
    pub fn stun(&self) -> Result<Vec<String>> {
        let v: Value = self.call("GET", "/api/ice", None)?;
        let urls = |s: &Value| match s.get("urls") {
            Some(Value::String(u)) => vec![u.clone()],
            Some(Value::Array(a)) => a.iter().filter_map(Value::as_str).map(str::to_string).collect(),
            _ => Vec::new(),
        };
        let list = v.get("iceServers").and_then(Value::as_array).cloned().unwrap_or_default();
        Ok(list.iter().flat_map(urls).filter(|u| u.starts_with("stun:")).take(8).collect())
    }

    /// Up to 100 messages of one chat, oldest first; `before` (ms) pages further back.
    pub fn history(&self, friend_id: &str, before: Option<i64>) -> Result<Vec<ChatMessage>> {
        let mut path = format!("/api/messages?conv={}&limit=100", checked(friend_id)?);
        if let Some(b) = before {
            path.push_str(&format!("&before={b}"));
        }
        let mut m: Messages = self.call("GET", &path, None)?;
        m.messages.iter_mut().for_each(|e| e.conv = friend_id.to_string());
        self.decrypt_all(&m.messages)
    }

    /// The last message of each friend and group chat, newest first.
    pub fn inbox(&self) -> Result<Vec<ChatMessage>> {
        let l: Latest = self.call("GET", "/api/inbox", None)?;
        self.friends()?;
        self.groups()?;
        let known: Vec<Envelope> = l.latest.into_iter().filter(|e| self.friend_devices(&e.conv).is_some() || self.group_devices(&e.conv).is_some()).collect();
        self.decrypt_all(&known)
    }

    pub fn clear_conversation(&self, friend_id: &str) -> Result<()> {
        self.call::<Value>("DELETE", &format!("/api/messages?conv={}", checked(friend_id)?), None).map(drop)
    }

    /// Decrypt a message that arrived over the live connection.
    pub fn decrypt(&self, envelope: &Envelope) -> Result<ChatMessage> {
        self.decrypt_all(std::slice::from_ref(envelope))?.pop().ok_or(Error::Protocol)
    }

    /// The sender's key comes from the device list of the claimed sender, never from the message.
    fn sender_key(&self, e: &Envelope) -> Option<String> {
        let dir = self.directory();
        // in a group only its members can have written, whether or not they are friends
        if let Some(g) = dir.groups.iter().find(|g| g.id == e.conv) {
            let member = g.members.iter().filter(|m| m.user.id == e.from).flat_map(|m| &m.devices).find(|d| d.id == e.from_device);
            // someone who left is no longer listed: their earlier messages stay readable while they are a friend
            // (the website does the same; the server refuses new messages from non-members)
            let friend = || dir.friends.iter().filter(|f| f.user.id == e.from).flat_map(|f| &f.devices).find(|d| d.id == e.from_device);
            return member.or_else(friend).map(|d| d.public_key.clone());
        }
        let found = if e.from == self.user_id() {
            dir.own.iter().map(|(d, _)| d).find(|d| d.id == e.from_device)
        } else {
            dir.friends.iter().filter(|f| f.user.id == e.from).flat_map(|f| &f.devices).find(|d| d.id == e.from_device)
        };
        found.map(|d| d.public_key.clone())
    }

    pub(crate) fn decrypt_all(&self, list: &[Envelope]) -> Result<Vec<ChatMessage>> {
        if list.iter().any(|e| self.sender_key(e).is_none()) {
            self.refresh()?;
        }
        let groups: std::collections::HashSet<String> = self.directory().groups.iter().map(|g| g.id.clone()).collect();
        Ok(list
            .iter()
            .map(|e| {
                let group = groups.contains(&e.conv);
                let mine = e.from == self.user_id();
                let opened = self.sender_key(e).and_then(|k| open_text(&e.blob, &self.0.key, &k, e, group, mine, self.user_id()));
                let (text, extras) = match opened {
                    Some((text, extras)) => (Some(if extras.nc || extras.is_control() { String::new() } else { text }), extras),
                    None => (None, Extras::default()),
                };
                ChatMessage {
                    id: e.msg_id.clone(),
                    conv: e.conv.clone(),
                    from: e.from.clone(),
                    mine,
                    at: e.at,
                    text,
                    extras,
                    from_device: e.from_device.clone(),
                }
            })
            .collect())
    }

    /// The number both people compare; equal to the one the website shows.
    pub fn safety_number(&self, friend_id: &str) -> Result<String> {
        self.refresh()?;
        let theirs = self.friend_devices(friend_id).ok_or(Error::NotFriend)?;
        let dir = self.directory();
        // only confirmed devices count, on both sides (the server already lists only those of friends)
        let mine: Vec<&str> = dir.own.iter().filter(|(_, ok)| *ok).map(|(d, _)| d.public_key.as_str()).collect();
        let theirs: Vec<&str> = theirs.iter().map(|d| d.public_key.as_str()).collect();
        Ok(crypto::safety_number(&mine, &theirs))
    }

    /// Open the live connection (presence, incoming messages). Drop it to disconnect.
    pub fn connect(&self) -> Result<Connection> {
        live::connect(self.0.clone())
    }

    /// Sign out and forget the token. The local link is removed even if the server cannot be
    /// reached (the error then says so). The device key is kept, so that linking again reuses
    /// the same entry in the website's device list. Drop any [`Connection`] as well.
    pub fn unlink(self) -> Result<()> {
        let result = self.0.http.call::<Value>("POST", "/api/auth/logout", Some(&self.0.session.token), None);
        self.0.store.delete(SESSION)?;
        result.map(drop)
    }
}

/// `None` if it cannot be opened or was sealed for another chat.
fn open_text(blob: &str, me: &KeyPair, sender: &str, e: &Envelope, group: bool, mine: bool, my_id: &str) -> Option<(String, Extras)> {
    if !group && !mine && e.from != e.conv {
        return None;
    }
    let plain = Zeroizing::new(crypto::open(blob, me, sender).ok()?);
    let p: Payload = serde_json::from_slice(&plain).ok()?;
    let expected = if mine { e.conv.as_str() } else { my_id };
    // a copy belongs to exactly one chat: a group's names that group, a 1:1 one names the other person
    let elsewhere = if group { p.to.is_some() || p.g.as_ref().and_then(|g| g.as_str()) != Some(e.conv.as_str()) } else { p.g.is_some() || p.to.as_ref().is_some_and(|to| to.as_str() != Some(expected)) };
    if elsewhere {
        return None;
    }
    let text = p.text.unwrap_or_default();
    let extras = rich::read(&Value::Object(p.rest), &text);
    Some((text, extras))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_message_cannot_be_moved_to_another_chat() {
        let (a, b) = (KeyPair::generate().unwrap(), KeyPair::generate().unwrap());
        let blob = crypto::seal(br#"{"t":"text","text":"yo","to":"bob"}"#, &a, &b.public_b64()).unwrap();
        let env = |from: &str, conv: &str| Envelope { msg_id: "m".into(), from: from.into(), from_device: "d".into(), conv: conv.into(), blob: blob.clone(), at: 1 };
        let read = |e: &Envelope, me: &str| open_text(&e.blob, &b, &a.public_b64(), e, false, e.from == me, me).map(|x| x.0);
        assert_eq!(read(&env("alice", "alice"), "bob").as_deref(), Some("yo"));
        assert_eq!(read(&env("alice", "carol"), "bob"), None);
        assert_eq!(read(&env("alice", "alice"), "carol"), None);
        let group = crypto::seal(br#"{"t":"text","text":"yo","g":"room"}"#, &a, &b.public_b64()).unwrap();
        assert_eq!(open_text(&group, &b, &a.public_b64(), &env("alice", "alice"), false, false, "bob"), None);
        // in a group the copy names that group, and the sender is a member, not the chat
        assert_eq!(open_text(&group, &b, &a.public_b64(), &env("alice", "room"), true, false, "bob").map(|x| x.0).as_deref(), Some("yo"));
        assert_eq!(open_text(&group, &b, &a.public_b64(), &env("alice", "other"), true, false, "bob"), None);
        assert_eq!(open_text(&blob, &b, &a.public_b64(), &env("alice", "room"), true, false, "bob"), None, "a 1:1 copy moved into a group");
        let junk = crypto::seal(b"not json", &a, &b.public_b64()).unwrap();
        assert_eq!(open_text(&junk, &b, &a.public_b64(), &env("alice", "alice"), false, false, "bob"), None);
    }
}

#[cfg(test)]
mod trust_tests {
    use super::*;

    fn device(key: &KeyPair, id: &str) -> Device {
        Device { id: id.into(), public_key: key.public_b64(), label: id.into() }
    }

    #[test]
    fn a_new_device_of_a_compared_friend_holds_the_message() {
        let key = KeyPair::generate().unwrap();
        let session = Session { server: "http://127.0.0.1:9".into(), token: "t".into(), device_id: "mine".into(), user_id: "me".into() };
        let own = device(&key, "mine");
        let c = Client::new(Http::new(Server::parse("http://127.0.0.1:9").unwrap()), Arc::new(MemoryStore::default()), key, session);
        let anna = User { id: "anna".into(), username: "anna".into(), display_name: "Anna".into(), is_admin: false };
        let (first, second) = (KeyPair::generate().unwrap(), KeyPair::generate().unwrap());
        let mut devices = vec![device(&first, "a1")];
        c.notice(std::iter::once(("anna", devices.as_slice())));
        c.trust_mark("anna", trust::Mark::Compared);
        devices.push(device(&second, "a2"));
        c.notice(std::iter::once(("anna", devices.as_slice())));
        c.directory().own = vec![(own, true)];
        c.directory().friends = vec![Friend { user: anna, devices, blocked: false }];
        let send = || c.send_rich("anna", false, "hi", &Extras::default());
        assert!(matches!(send(), Err(Error::Api { ref code, .. }) if code == "held"));
        c.trust_mark("anna", trust::Mark::SendAnyway);
        assert!(matches!(send(), Err(Error::Network(_))));
    }
}
