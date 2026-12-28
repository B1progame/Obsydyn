//! The optional online account: linking this profile to an account on the website, friends, who is online and
//! end-to-end encrypted 1:1 chat (crates/obsydyn-online speaks to the server, online/APP-CONTRACT.md).
//!
//! Off unless used: without a linked account nothing here contacts any server. Every command acts for the
//! signed-in profile only, each profile has its own link, and a child or guest profile needs a parent's PIN to
//! link, to ask or accept friends and to switch the chat. The connection lives only as long as the main window.

use crate::familyx;
use crate::onlinestore::OsStore;
use crate::App;
use obsydyn_core::policy::{can_launch, LaunchDecision};
use obsydyn_core::{GameId, ProfileId};
use obsydyn_online::remote::CommandGuard;
use obsydyn_online::{AccountState, ChatMessage, Client, Error, Event, Group, InfoError, LinkStatus, PendingLink, SecretStore, Server, User};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::RecvTimeoutError;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

// ---- where and who ----

/// No address is built in: the environment variable (developers), else the one typed in Settings, Accounts
/// (`online_server`, written only by `online_server_set`). https, or http for this PC only.
fn pick_server(env: Option<String>, setting: Option<String>) -> Option<Server> {
    let parse = |s: &str| Server::parse(s.trim()).ok();
    env.as_deref().and_then(parse).or_else(|| setting.as_deref().and_then(parse))
}

pub(crate) fn server(a: &App) -> Option<Server> {
    pick_server(std::env::var("OBSYDYN_ONLINE_URL").ok(), a.store.get_setting(None, "online_server").ok().flatten())
}

/// What the family rules allow this profile.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Rules {
    pub profile: i64,
    /// A child or a guest: a parent decides.
    pub restricted: bool,
    /// Online may be used (adults always; others after a parent's PIN).
    pub approved: bool,
    pub chat: bool,
    /// Somebody who could approve has a PIN.
    pub parent_pin: bool,
}

fn profile_setting(a: &App, profile: i64, key: &str) -> Option<String> { a.store.get_setting(Some(&ProfileId(profile)), key).ok().flatten() }

pub fn rules(a: &App, profile: i64) -> Rules {
    // unreadable accounts count as restricted
    let restricted = a.store.accounts().map(|x| !x.is_adult(profile)).unwrap_or(true);
    let approved = !restricted || profile_setting(a, profile, "online_ok").as_deref() == Some("1");
    let chat = approved && (!restricted || profile_setting(a, profile, "online_chat").as_deref() != Some("0"));
    Rules { profile, restricted, approved, chat, parent_pin: familyx::has_approver(a, profile) }
}

/// A parent's yes for a restricted profile. Without a parent PIN there is nobody to say yes: refused.
fn parent_yes(a: &App, r: Rules, pin: Option<&str>) -> Result<(), String> {
    if !r.restricted { return Ok(()) }
    if !r.parent_pin { return Err("nopin".into()) }
    if familyx::parent_ok(a, Some(r.profile), pin, false) { Ok(()) } else { Err("parent".into()) }
}

fn actor(a: &App) -> Result<i64, String> { familyx::actor(a).ok_or_else(|| "notlinked".into()) }

/// This installation's random id: entries of another installation (or of an earlier database) are never picked up.
pub(crate) fn install_id(a: &App) -> Result<String, String> {
    if let Some(id) = a.store.get_setting(None, "online_install").ok().flatten().filter(|s| !s.is_empty()) { return Ok(id) }
    let mut b = [0u8; 12];
    getrandom::getrandom(&mut b).map_err(|_| "store".to_string())?;
    let id: String = b.iter().map(|x| format!("{x:02x}")).collect();
    a.store.set_setting(None, "online_install", &id).map_err(|_| "store".to_string())?;
    Ok(id)
}

/// The one gate for everything that talks to the server: a configured server, a stored link of this very
/// profile, and the family rules. `None` means: no request at all.
pub fn ready(server: Option<Server>, store: Arc<dyn SecretStore>, r: Rules) -> Result<Option<Client>, String> {
    let Some(server) = server else { return Ok(None) };
    if !r.approved { return Ok(None) }
    Client::open(server, store).map_err(|_| "store".into())
}

// ---- state ----

/// What the live connection knows, for one profile.
#[derive(Default)]
struct Data {
    profile: i64,
    /// "", "approved", "waiting", "declined", "blocked"
    account: &'static str,
    me: Option<User>,
    connected: bool,
    online: HashSet<String>,
    friends: Vec<User>,
    groups: Vec<Group>,
    incoming: Vec<User>,
    outgoing: Vec<User>,
    unread: HashMap<String, u32>,
    latency_ms: Option<u64>,
    short_check: String,
    blocked: HashSet<String>,
    /// chat or group id -> until (Unix ms, 0 = until switched on again)
    mutes: HashMap<String, i64>,
    /// says "I am writing" over the live connection
    say: Option<obsydyn_online::Sayer>,
}

struct Live { profile: i64, stop: Arc<AtomicBool> }

/// A linked profile's client, kept while the program runs (so the store is not asked again and again).
#[derive(Default)]
pub struct Hub {
    client: Mutex<Option<(i64, Option<Client>)>>,
    pending: Mutex<Option<(i64, PendingLink)>>,
    live: Mutex<Option<Live>>,
    data: Mutex<Data>,
}

pub type Online = Arc<Hub>;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

/// `marked`: this profile has linked before. Without the mark the secure store is not even opened.
pub(crate) struct Who { rules: Rules, server: Option<Server>, install: String, marked: bool }

/// Read under the app's lock, which is released before anything slow happens.
fn who(app: &AppHandle) -> Result<Who, String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    let profile = actor(&a)?;
    let server = server(&a);
    let install = if server.is_some() { install_id(&a)? } else { String::new() };
    let marked = profile_setting(&a, profile, "online_linked").as_deref() == Some("1");
    Ok(Who { rules: rules(&a, profile), server, install, marked })
}

fn store_of(w: &Who) -> Arc<OsStore> { Arc::new(OsStore::new(&w.install, w.rules.profile)) }

/// The linked client of this profile, or `None`. Never a network request.
fn client_of(app: &AppHandle, hub: &Hub, w: &Who) -> Result<Option<Client>, String> {
    let c = cached_client(hub, w)?;
    if let Some(c) = &c { c.keep_trust(Arc::new(AppTrust(app.clone(), w.rules.profile))); }
    Ok(c)
}

/// The known devices per person (crate trust.rs), a setting of the profile that only the core writes.
struct AppTrust(AppHandle, i64);
impl obsydyn_online::TrustStore for AppTrust {
    fn load(&self) -> Option<String> { internal_setting(&self.0, self.1, "online_trust") }
    fn save(&self, book: &str) { set_internal_setting(&self.0, self.1, "online_trust", book) }
}

fn cached_client(hub: &Hub, w: &Who) -> Result<Option<Client>, String> {
    if w.server.is_none() || !w.rules.approved || !w.marked { return Ok(None) }
    let mut slot = lock(&hub.client);
    if let Some((p, c)) = slot.as_ref() { if *p == w.rules.profile { return Ok(c.clone()) } }
    let c = ready(w.server.clone(), store_of(w), w.rules)?;
    *slot = Some((w.rules.profile, c.clone()));
    Ok(c)
}

pub(crate) fn linked(app: &AppHandle) -> Result<(Who, Client), String> {
    let w = who(app)?;
    let c = client_of(app, &app.state::<Online>(), &w)?.ok_or("notlinked")?;
    Ok((w, c))
}

fn chatting(app: &AppHandle) -> Result<(Who, Client), String> {
    let (w, c) = linked(app)?;
    if !w.rules.chat { return Err("chatoff".into()) }
    Ok((w, c))
}

/// The profile whose chat may be used right now, without touching the network (stored media of the chat).
pub(crate) fn chat_profile(app: &AppHandle) -> Result<i64, String> {
    let w = who(app)?;
    if !w.rules.chat { return Err("chatoff".into()) }
    Ok(w.rules.profile)
}

/// The linked client of a profile whose chat is allowed.
pub(crate) fn chat_client(app: &AppHandle) -> Result<(i64, Client), String> {
    chatting(app).map(|(w, c)| (w.rules.profile, c))
}

/// A setting only the core writes, per profile (the parents' lock as last heard).
pub(crate) fn internal_setting(app: &AppHandle, profile: i64, key: &str) -> Option<String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().ok()?;
    a.store.get_setting(Some(&obsydyn_core::ProfileId(profile)), key).ok().flatten()
}

pub(crate) fn set_internal_setting(app: &AppHandle, profile: i64, key: &str, value: &str) {
    let st = app.state::<Mutex<App>>();
    if let Ok(a) = st.lock() { let _ = a.store.set_setting(Some(&obsydyn_core::ProfileId(profile)), key, value); };
}

pub(crate) fn chat_is_group(app: &AppHandle, profile: i64, conv: &str) -> bool {
    let mut group = false;
    update(&app.state::<Online>(), profile, |d| group = d.groups.iter().any(|g| g.id == conv));
    group
}

/// A child or guest profile.
pub(crate) fn is_child(app: &AppHandle, profile: i64) -> bool {
    app.state::<Mutex<App>>().lock().map(|a| rules(&a, profile).restricted).unwrap_or(true)
}

/// Friends and groups again, after something here changed them.
pub(crate) fn reload_now(app: &AppHandle, client: &Client, profile: i64) {
    let hub: Online = app.state::<Online>().inner().clone();
    let _ = reload(app, &hub, client, profile);
    changed(app);
}

/// "I am writing to this friend." The page asks only while its own switch is on.
#[tauri::command]
pub fn online_typing(app: AppHandle, user: String) {
    let hub = app.state::<Online>();
    let d = lock(&hub.data);
    if d.friends.iter().any(|f| f.id == user) && !d.blocked.contains(&user) {
        if let Some(say) = &d.say { say.typing(&user) }
    }
}

/// A message just sent from here, in the shape the page knows.
pub(crate) fn sent_message(c: &Client, conv: String, id: String, at: i64, text: String, extras: obsydyn_online::rich::Extras) -> Message {
    let dev = None;
    let text = if extras.nc || extras.is_control() { String::new() } else { text };
    Message { id, from: c.user_id().to_string(), conv, mine: true, at, text: Some(text), extras, dev, status: Some("sent"), rx: None, gone: false }
}

pub(crate) fn code(e: Error) -> String {
    match e {
        Error::Unauthorized => "signedout".into(),
        Error::NotApproved => "waiting".into(),
        Error::Blocked => "blocked".into(),
        Error::RateLimited => "rate".into(),
        Error::Network(_) => "network".into(),
        Error::Store(_) => "store".into(),
        Error::NotFriend => "notfriend".into(),
        Error::BadMessage => "message".into(),
        Error::Api { code, .. } => code,
        _ => "server".into(),
    }
}

fn changed(app: &AppHandle) { let _ = app.emit("online", ()); }

// ---- the live connection ----

pub fn stop(app: &AppHandle) {
    crate::chatx::forget_offers();
    let Some(hub) = app.try_state::<Online>() else { return };
    if let Some(l) = lock(&hub.live).take() { l.stop.store(true, Ordering::SeqCst); }
    *lock(&hub.data) = Data::default();
}

/// Starts (or keeps) the connection of the signed-in profile; ends the one of another profile.
fn start(app: &AppHandle) -> Result<(), String> {
    let hub: Online = app.state::<Online>().inner().clone();
    let w = who(app)?;
    let client = if crate::gate::main_alive(app) { client_of(&app, &hub, &w)? } else { None };
    let Some(client) = client else { stop(app); return Ok(()) };
    let mut live = lock(&hub.live);
    if let Some(l) = live.as_ref() { if l.profile == w.rules.profile && !l.stop.load(Ordering::SeqCst) { return Ok(()) } }
    if let Some(l) = live.take() { l.stop.store(true, Ordering::SeqCst); }
    // another profile (or a new connection): what was picked before is gone
    crate::chatx::forget_offers();
    let flag = Arc::new(AtomicBool::new(false));
    *live = Some(Live { profile: w.rules.profile, stop: flag.clone() });
    *lock(&hub.data) = Data { profile: w.rules.profile, short_check: client.short_check().unwrap_or_default(), ..Default::default() };
    let (app, hub2, profile) = (app.clone(), hub.clone(), w.rules.profile);
    std::thread::Builder::new().name("online".into()).spawn(move || run(app, hub2, client, profile, flag)).map_err(|e| e.to_string())?;
    Ok(())
}

/// Still wanted? The window is there, the same profile is signed in and the family rules still allow it.
fn keep(app: &AppHandle, profile: i64, flag: &AtomicBool) -> bool {
    if flag.load(Ordering::SeqCst) || !crate::gate::main_alive(app) { return false }
    let st = app.state::<Mutex<App>>();
    let now = match st.try_lock() {
        Ok(a) => familyx::actor(&a) == Some(profile) && rules(&a, profile).approved,
        // busy: ask again on the next round
        Err(_) => true,
    };
    now
}

/// Changes the data only while it still belongs to this profile.
fn update(hub: &Hub, profile: i64, f: impl FnOnce(&mut Data)) {
    let mut d = lock(&hub.data);
    if d.profile == profile { f(&mut d) }
}

fn read_marks(a: &App, profile: i64) -> BTreeMap<String, i64> { profile_setting(a, profile, "online_read").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }

pub(crate) fn chat_allowed(app: &AppHandle, profile: i64) -> bool {
    let st = app.state::<Mutex<App>>();
    let ok = st.lock().map(|a| rules(&a, profile).chat).unwrap_or(false);
    ok
}

/// Friends, requests and which chats have something new.
fn reload(app: &AppHandle, hub: &Hub, client: &Client, profile: i64) -> Result<(), Error> {
    let f = client.friends()?;
    let chat = chat_allowed(app, profile);
    let groups = if chat { client.groups()? } else { Vec::new() };
    let latest = if chat { client.inbox()? } else { Vec::new() };
    let mutes = client.mutes().map(|m| m.into_iter().map(|m| (m.conv, m.until)).collect()).unwrap_or_default();
    let marks = app.state::<Mutex<App>>().lock().map(|a| read_marks(&a, profile)).unwrap_or_default();
    update(hub, profile, |d| {
        d.blocked = f.friends.iter().filter(|f| f.blocked).map(|f| f.user.id.clone()).collect();
        d.mutes = mutes;
        d.friends = f.friends.into_iter().map(|f| f.user).collect();
        d.incoming = f.incoming;
        d.outgoing = f.outgoing;
        d.groups = groups;
        d.unread.retain(|id, _| d.friends.iter().any(|f| &f.id == id) || d.groups.iter().any(|g| &g.id == id));
        for m in latest {
            if !m.mine && !m.extras.is_control() && m.at > marks.get(&m.conv).copied().unwrap_or(0) { d.unread.entry(m.conv).or_insert(1); }
        }
    });
    changed(app);
    Ok(())
}

fn pause(app: &AppHandle, profile: i64, flag: &AtomicBool, time: Duration) -> bool {
    let end = Instant::now() + time;
    while Instant::now() < end {
        if !keep(app, profile, flag) { return false }
        std::thread::sleep(Duration::from_millis(500));
    }
    true
}

/// The account's state. `Some(true)`: go on and connect, `Some(false)`: try again later, `None`: give up.
fn account(app: &AppHandle, hub: &Hub, client: &Client, profile: i64) -> Option<bool> {
    let (name, me, go) = match client.me() {
        Ok(me) => match me.state {
            AccountState::Approved => ("approved", Some(me.user), Some(true)),
            AccountState::Waiting => ("waiting", Some(me.user), Some(false)),
            AccountState::Declined => ("declined", Some(me.user), Some(false)),
        },
        Err(Error::NotApproved) => ("waiting", None, Some(false)),
        Err(Error::Blocked) => ("blocked", None, None),
        Err(Error::Unauthorized) => { signed_out(app, hub, profile); return None }
        Err(_) => return Some(false),
    };
    update(hub, profile, |d| { d.account = name; if me.is_some() { d.me = me } });
    changed(app);
    go
}

/// The server dropped this device: the stored link is already gone.
fn signed_out(app: &AppHandle, hub: &Hub, profile: i64) {
    // really removed from the account (not only a sign-in that ran out): what was brought over goes too
    let install = app.state::<Mutex<App>>().lock().ok().and_then(|a| a.store.get_setting(None, "online_install").ok().flatten());
    if install.is_some_and(|i| !obsydyn_online::has_device_key(&OsStore::new(&i, profile))) { crate::chatx::wipe(app, profile) }
    *lock(&hub.client) = None;
    update(hub, profile, |d| *d = Data { profile, account: "signedout", ..Default::default() });
    changed(app);
}

#[derive(Serialize, Clone)]
pub struct Message { id: String, conv: String, /// the writer's user id (groups show the name)
    from: String, mine: bool, at: i64, text: Option<String>,
    /// sticker, effects, media, delete, reaction (checked in the crate)
    #[serde(flatten)] extras: obsydyn_online::rich::Extras,
    /// the sending device, only for a message with media
    #[serde(skip_serializing_if = "Option::is_none")] dev: Option<String>,
    /// one's own only: "sent" or "delivered"
    #[serde(skip_serializing_if = "Option::is_none")] status: Option<&'static str>,
    /// only for one brought over from another device: reactions by person, and "taken back"
    #[serde(skip_serializing_if = "Option::is_none")] rx: Option<Value>,
    #[serde(skip_serializing_if = "std::ops::Not::not")] gone: bool }
impl From<ChatMessage> for Message {
    fn from(m: ChatMessage) -> Self {
        let dev = m.extras.media.is_some().then_some(m.from_device);
        Message { id: m.id, conv: m.conv, from: m.from, mine: m.mine, at: m.at, text: m.text, extras: m.extras, dev, status: None, rx: None, gone: false }
    }
}

impl Message {
    /// A message in the website's form, as kept after a transfer (crate history.rs).
    pub(crate) fn kept(conv: &str, m: &Value) -> Option<Message> {
        let get = |k: &str| m.get(k).and_then(Value::as_str);
        let words = get("text")?;
        // the reader of what a message carries takes the names it has on the wire
        let mut wire = m.clone();
        if let (Some(o), Some(s)) = (wire.as_object_mut(), get("sticker")) { o.insert("st".into(), json!(s)); }
        Some(Message {
            id: get("id")?.into(), conv: conv.into(), from: get("from")?.into(), mine: m.get("mine") == Some(&Value::Bool(true)),
            at: m.get("at")?.as_i64()?, text: Some(words.into()), extras: obsydyn_online::rich::read(&wire, words), dev: get("dev").map(Into::into),
            status: get("status").map(|s| if s == "delivered" { "delivered" } else { "sent" }), rx: m.get("rx").cloned(),
            gone: m.get("gone") == Some(&Value::Bool(true)),
        })
    }
}

#[derive(Serialize, Clone)]
struct Incoming { profile: i64, name: String, message: Message, /// muted: show it in the chat, say nothing
    quiet: bool }

fn run(app: AppHandle, hub: Online, client: Client, profile: i64, flag: Arc<AtomicBool>) {
    let mut seen: HashSet<String> = HashSet::new();
    'outer: while keep(&app, profile, &flag) {
        match account(&app, &hub, &client, profile) {
            None => break,
            Some(false) => { if !pause(&app, profile, &flag, Duration::from_secs(30)) { break } continue }
            Some(true) => {}
        }
        let Ok(connection) = client.connect() else { if !pause(&app, profile, &flag, Duration::from_secs(30)) { break } continue };
        update(&hub, profile, |d| d.say = Some(connection.sayer()));
        let _ = reload(&app, &hub, &client, profile);
        republish_trophies(&app, &client, profile);
        let mut pc = PcShare::default();
        loop {
            if !keep(&app, profile, &flag) { break 'outer }
            pc.tick(&app, &client, profile);
            let event = match connection.events().recv_timeout(Duration::from_millis(500)) {
                Ok(e) => e,
                Err(RecvTimeoutError::Timeout) => continue,
                Err(RecvTimeoutError::Disconnected) => break,
            };
            match event {
                Event::Hello { online } => { update(&hub, profile, |d| { d.connected = true; d.online = online.into_iter().collect() }); let _ = reload(&app, &hub, &client, profile); }
                Event::Presence { user, online } => { update(&hub, profile, |d| { if online { d.online.insert(user); } else { d.online.remove(&user); } }); changed(&app); }
                Event::Message(envelope) => {
                    if !chat_allowed(&app, profile) || !seen.insert(envelope.msg_id.clone()) { continue }
                    if seen.len() > 500 { seen.clear(); }
                    let Ok(m) = client.decrypt(&envelope) else { continue };
                    if !m.mine { let _ = client.ack(std::slice::from_ref(&m.id)); }
                    if m.extras.is_control() { crate::handx::heard(&app, &client, profile, &m) }
                    let (mut name, mut quiet) = (None, false);
                    update(&hub, profile, |d| {
                        quiet = muted(&d.mutes, &m.conv, now_ms());
                        name = d.friends.iter().find(|f| f.id == m.conv).map(|f| f.display_name.clone()).or_else(|| d.groups.iter().find(|g| g.id == m.conv).map(|g| g.name.clone()));
                        if name.is_some() && !m.mine && !m.extras.is_control() { *d.unread.entry(m.conv.clone()).or_insert(0) += 1; }
                    });
                    if let Some(name) = name { let _ = app.emit("online-message", Incoming { profile, name, message: m.into(), quiet }); changed(&app); }
                }
                Event::HistoryChanged => { let _ = app.emit("online-history", json!({ "profile": profile })); }
                Event::FriendsChanged => { let _ = reload(&app, &hub, &client, profile); republish_trophies(&app, &client, profile); }
                Event::MutesChanged => { let _ = reload(&app, &hub, &client, profile); }
                Event::PcCommand { from_device, blob } => { remote_start(&app, &client, profile, &from_device, &blob); pc.again() }
                Event::GroupsChanged => { let _ = reload(&app, &hub, &client, profile); }
                Event::DevicesChanged => { let _ = client.me(); }
                Event::Typing { from } => { if chat_allowed(&app, profile) { let _ = app.emit("online-typing", json!({ "profile": profile, "from": from })); } }
                Event::Delivered { conv, ids } => { let _ = app.emit("online-delivered", json!({ "profile": profile, "conv": conv, "ids": ids })); }
                Event::Plans { from, invite } => { if chat_allowed(&app, profile) { let _ = app.emit("online-plans", json!({ "profile": profile, "from": from, "invite": invite })); } }
                Event::PlanRemind { id } => { if chat_allowed(&app, profile) { let _ = app.emit("online-plans", json!({ "profile": profile, "remind": id })); } }
                Event::CallSignal { raw, .. } | Event::Party { raw } => crate::callx::incoming(&app, &client, profile, &raw),
                Event::P2p { from, from_device, blob } => crate::chatx::incoming(&app, &client, profile, &from, &from_device, &blob),
                Event::Latency(t) => update(&hub, profile, |d| d.latency_ms = Some(t.as_millis() as u64)),
                Event::Disconnected { .. } => { update(&hub, profile, |d| { d.connected = false; d.online.clear() }); changed(&app); }
                Event::SignedOut => { signed_out(&app, &hub, profile); break 'outer }
                Event::NotApproved => break,
            }
        }
        drop(connection);
        if !pause(&app, profile, &flag, Duration::from_secs(10)) { break }
    }
    update(&hub, profile, |d| { d.connected = false; d.online.clear() });
    // only clear the slot if it is still this thread's
    let mut live = lock(&hub.live);
    if live.as_ref().is_some_and(|l| Arc::ptr_eq(&l.stop, &flag)) { *live = None }
    drop(live);
    changed(&app);
}

// ---- commands ----

#[derive(Serialize)]
pub struct Person { id: String, username: String, name: String, online: bool, unread: u32, blocked: bool, muted: Option<i64> }

#[derive(Serialize)]
pub struct Member { id: String, username: String, name: String }

#[derive(Serialize)]
pub struct Room { id: String, owner: String, name: String, members: Vec<Member>, unread: u32, muted: Option<i64> }

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct View {
    groups: Vec<Room>,
    /// the website's address: a dare's address at the end of a message is only taken from there
    web: String,
    available: bool, linked: bool, restricted: bool, approved: bool, chat: bool, parent_pin: bool,
    account: String, connected: bool, latency_ms: Option<u64>, short_check: String, profile: i64,
    me: Option<Person>, friends: Vec<Person>, incoming: Vec<Person>, outgoing: Vec<Person>, unread: u32,
    pc_show: bool, pc_start: bool, trophies: bool,
}

fn person(u: &User, d: &Data) -> Person {
    Person { id: u.id.clone(), username: u.username.clone(), name: u.display_name.clone(), online: d.online.contains(&u.id), unread: d.unread.get(&u.id).copied().unwrap_or(0), blocked: d.blocked.contains(&u.id), muted: muted_until(&d.mutes, &u.id, now_ms()) }
}

/// Everything the interface shows. Local only: no request leaves the PC.
#[tauri::command(async)]
pub fn online_state(app: AppHandle) -> Result<View, String> {
    let w = who(&app)?;
    let r = w.rules;
    let web = w.server.as_ref().map(|s| s.origin()).unwrap_or_default();
    let mut v = View { available: w.server.is_some(), restricted: r.restricted, approved: r.approved, chat: r.chat, parent_pin: r.parent_pin, profile: r.profile, web, ..Default::default() };
    if let Ok(a) = app.state::<Mutex<App>>().lock() {
        let s = sharing(&a, r.profile);
        (v.pc_show, v.pc_start, v.trophies) = (s.show, s.start, s.trophies);
    }
    let hub = app.state::<Online>();
    // a child without approval: say that a link waits for a parent, without reading further
    v.linked = if r.approved { client_of(&app, &hub, &w)?.is_some() } else { w.server.is_some() && w.marked };
    let d = lock(&hub.data);
    if d.profile == r.profile {
        v.account = d.account.into();
        if v.linked {
            v.connected = d.connected;
            v.latency_ms = d.latency_ms;
            v.short_check = d.short_check.clone();
            v.me = d.me.as_ref().map(|u| person(u, &d));
            v.friends = d.friends.iter().map(|u| person(u, &d)).collect();
            v.friends.sort_by(|a, b| b.online.cmp(&a.online).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
            v.groups = d.groups.iter().map(|g| Room {
                owner: g.owner.clone(),
                id: g.id.clone(),
                name: g.name.clone(),
                members: g.members.iter().map(|m| Member { id: m.user.id.clone(), username: m.user.username.clone(), name: m.user.display_name.clone() }).collect(),
                unread: if r.chat { d.unread.get(&g.id).copied().unwrap_or(0) } else { 0 },
                muted: muted_until(&d.mutes, &g.id, now_ms()),
            }).collect();
            v.incoming = d.incoming.iter().map(|u| person(u, &d)).collect();
            v.outgoing = d.outgoing.iter().map(|u| person(u, &d)).collect();
            if r.chat { v.unread = d.unread.values().sum(); } else { for f in &mut v.friends { f.unread = 0 } }
        }
    }
    Ok(v)
}

/// Connects when this profile is linked (and ends another profile's connection). Does nothing otherwise.
#[tauri::command(async)]
pub fn online_connect(app: AppHandle) -> Result<(), String> { start(&app) }

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer { user_code: String, short_check: String, verify_url: String, qr: String, expires_in: u64, interval: u64 }

pub(crate) fn pc_name() -> String { ["COMPUTERNAME", "HOSTNAME"].iter().find_map(|k| std::env::var(k).ok().filter(|v| !v.is_empty())).unwrap_or_else(|| "PC".into()) }

#[tauri::command(async)]
pub fn online_link_start(app: AppHandle, pin: Option<String>) -> Result<Offer, String> {
    let w = who(&app)?;
    let server = w.server.clone().ok_or("unavailable")?;
    {
        let st = app.state::<Mutex<App>>();
        let a = st.lock().map_err(|e| e.to_string())?;
        parent_yes(&a, w.rules, pin.as_deref())?;
    }
    let store = store_of(&w);
    store.check().map_err(|_| "store")?;
    let link = PendingLink::start(server, &format!("Obsydyn auf {}", pc_name()), store).map_err(code)?;
    let qr = qrcode::QrCode::new(link.verify_url_complete.as_bytes())
        .map(|c| c.render::<qrcode::render::svg::Color>().min_dimensions(320, 320).quiet_zone(true).build())
        .map_err(|_| "server")?;
    let offer = Offer { user_code: link.user_code.clone(), short_check: link.short_check.clone(), verify_url: link.verify_url.clone(), qr, expires_in: link.expires_in().as_secs(), interval: link.interval.as_secs() };
    *lock(&app.state::<Online>().pending) = Some((w.rules.profile, link));
    Ok(offer)
}

/// "pending", "linked", "declined", "expired" or "none".
#[tauri::command(async)]
pub fn online_link_poll(app: AppHandle) -> Result<String, String> {
    let w = who(&app)?;
    let hub: Online = app.state::<Online>().inner().clone();
    let status = {
        let mut slot = lock(&hub.pending);
        match slot.as_mut() {
            Some((p, link)) if *p == w.rules.profile => link.poll().map_err(code)?,
            // another profile signed in: its code is dead
            _ => { *slot = None; return Ok("none".into()) }
        }
    };
    let answer = match status {
        LinkStatus::Pending => return Ok("pending".into()),
        LinkStatus::Declined => "declined",
        LinkStatus::Expired => "expired",
        LinkStatus::Linked(client) => {
            {
                let st = app.state::<Mutex<App>>();
                let a = st.lock().map_err(|e| e.to_string())?;
                // the parent's PIN was checked when this code was made
                let id = ProfileId(w.rules.profile);
                if w.rules.restricted { a.store.set_setting(Some(&id), "online_ok", "1").map_err(|e| e.to_string())?; }
                a.store.set_setting(Some(&id), "online_linked", "1").map_err(|e| e.to_string())?;
            }
            *lock(&hub.client) = Some((w.rules.profile, Some(*client)));
            "linked"
        }
    };
    *lock(&hub.pending) = None;
    if answer == "linked" { start(&app)?; }
    changed(&app);
    Ok(answer.into())
}

#[tauri::command(async)]
pub fn online_link_cancel(app: AppHandle) { *lock(&app.state::<Online>().pending) = None; }

/// A parent allows a link that exists already (the profile became a child's after it was linked).
#[tauri::command(async)]
pub fn online_approve(app: AppHandle, pin: String) -> Result<(), String> {
    let w = who(&app)?;
    {
        let st = app.state::<Mutex<App>>();
        let a = st.lock().map_err(|e| e.to_string())?;
        parent_yes(&a, w.rules, Some(&pin))?;
        a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_ok", "1").map_err(|e| e.to_string())?;
    }
    *lock(&app.state::<Online>().client) = None;
    start(&app)?;
    changed(&app);
    Ok(())
}

/// Chat on or off for a child or guest profile; either way a parent decides.
#[tauri::command(async)]
pub fn online_chat_allow(app: AppHandle, on: bool, pin: Option<String>) -> Result<(), String> {
    let w = who(&app)?;
    if !w.rules.restricted { return Ok(()) }
    {
        let st = app.state::<Mutex<App>>();
        let a = st.lock().map_err(|e| e.to_string())?;
        parent_yes(&a, w.rules, pin.as_deref())?;
        a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_chat", if on { "1" } else { "0" }).map_err(|e| e.to_string())?;
    }
    changed(&app);
    Ok(())
}

/// Removes the link of the signed-in profile. The local part is gone even when the server cannot be reached;
/// then the answer is "local", so the person can remove the device on the website.
#[tauri::command(async)]
pub fn online_unlink(app: AppHandle) -> Result<String, String> {
    let w = who(&app)?;
    stop(&app);
    crate::chatx::wipe(&app, w.rules.profile);
    let hub = app.state::<Online>();
    *lock(&hub.pending) = None;
    *lock(&hub.client) = None;
    if w.server.is_none() { return Ok("ok".into()) }
    let store = store_of(&w);
    let reached = match Client::open(w.server.clone().ok_or("unavailable")?, store.clone()) {
        Ok(Some(c)) => c.unlink().is_ok(),
        _ => true,
    };
    store.forget();
    {
        let st = app.state::<Mutex<App>>();
        let a = st.lock().map_err(|e| e.to_string())?;
        forget_link(&a.store, w.rules.profile);
        // signed out on purpose: Lite's account is not offered by itself again
        let _ = a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_lite_later", "*");
    }
    changed(&app);
    Ok(if reached { "ok" } else { "local" }.into())
}

// ---- the server address ----

#[derive(Serialize)]
pub struct Address { url: String, name: String, /// changing it needs a parent's PIN
    restricted: bool }

/// The typed address and the name that server gave. Local only.
#[tauri::command(async)]
pub fn online_server_get(app: AppHandle) -> Result<Address, String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    let get = |k: &str| a.store.get_setting(None, k).ok().flatten().unwrap_or_default();
    Ok(Address { url: get("online_server"), name: get("online_server_name"), restricted: rules(&a, actor(&a)?).restricted })
}

/// "address" (not a usable address), "network", "notobsydyn", "appold" or "serverold".
fn check_address(address: &str) -> Result<(Server, String), String> {
    let server = Server::parse(address.trim()).map_err(|_| "address".to_string())?;
    let info = obsydyn_online::server_info(&server).map_err(|e| match e {
        InfoError::Unreachable => "network",
        InfoError::NotObsydyn => "notobsydyn",
        InfoError::AppTooOld => "appold",
        InfoError::ServerTooOld => "serverold",
    }.to_string())?;
    Ok((server, info.name))
}

/// Looks at a typed address without saving it: its name is shown before anything is connected.
#[tauri::command(async)]
pub fn online_server_check(address: String) -> Result<Found, String> {
    let (server, name) = check_address(&address)?;
    Ok(Found { url: server.origin(), name })
}

#[derive(Serialize)]
pub struct Found { url: String, name: String }

/// Saves (or with an empty address removes) the server. A change first signs every profile out and unlinks
/// it from the old server. A child or guest profile needs a parent's PIN. Returns the server's name.
#[tauri::command(async)]
pub fn online_server_set(app: AppHandle, address: String, pin: Option<String>) -> Result<String, String> {
    let state = app.state::<Mutex<App>>();
    {
        let a = state.lock().map_err(|e| e.to_string())?;
        let r = rules(&a, actor(&a)?);
        parent_yes(&a, r, pin.as_deref())?;
    }
    // the check talks to the new server only, and without the app lock
    let new = if address.trim().is_empty() { None } else { Some(check_address(&address)?) };
    let (old, install, linked) = {
        let a = state.lock().map_err(|e| e.to_string())?;
        let old = server(&a);
        let linked: Vec<i64> = a.store.list_profiles().map_err(|e| e.to_string())?.into_iter().filter_map(|p| p.id.map(|i| i.0)).filter(|i| profile_setting(&a, *i, "online_linked").as_deref() == Some("1")).collect();
        (old, a.store.get_setting(None, "online_install").ok().flatten().unwrap_or_default(), linked)
    };
    let url = new.as_ref().map(|(s, _)| s.origin()).unwrap_or_default();
    let name = new.map(|(_, n)| n).unwrap_or_default();
    if old.as_ref().map(|s| s.origin()).unwrap_or_default() != url {
        stop(&app);
        let hub = app.state::<Online>();
        *lock(&hub.pending) = None;
        *lock(&hub.client) = None;
        for profile in linked {
            if !install.is_empty() {
                let store = Arc::new(OsStore::new(&install, profile));
                if let Some(server) = old.clone() { if let Ok(Some(c)) = Client::open(server, store.clone()) { let _ = c.unlink(); } }
                store.forget();
            }
            crate::chatx::wipe(&app, profile);
            let a = state.lock().map_err(|e| e.to_string())?;
            forget_link(&a.store, profile);
        }
    }
    {
        let a = state.lock().map_err(|e| e.to_string())?;
        a.store.set_setting(None, "online_server", &url).map_err(|e| e.to_string())?;
        a.store.set_setting(None, "online_server_name", &name).map_err(|e| e.to_string())?;
    }
    changed(&app);
    Ok(name)
}

/// A deleted profile takes its link with it. Only reaches the server when that profile was linked.
pub fn forget_profile(app: &AppHandle, a: &App, profile: i64) {
    crate::chatx::wipe(app, profile);
    let Some(install) = a.store.get_setting(None, "online_install").ok().flatten().filter(|s| !s.is_empty()) else { return };
    if let Some(hub) = app.try_state::<Online>() {
        let mine = lock(&hub.live).as_ref().is_some_and(|l| l.profile == profile);
        if mine { stop(app) }
        *lock(&hub.client) = None;
    }
    let server = server(a);
    std::thread::spawn(move || {
        let store = Arc::new(OsStore::new(&install, profile));
        if let Some(server) = server { if let Ok(Some(c)) = Client::open(server, store.clone()) { let _ = c.unlink(); } }
        store.forget();
    });
}

/// Asks the server again for account, friends and requests (the friends page).
#[tauri::command(async)]
pub fn online_refresh(app: AppHandle) -> Result<(), String> {
    let (w, c) = linked(&app)?;
    start(&app)?;
    let hub: Online = app.state::<Online>().inner().clone();
    if account(&app, &hub, &c, w.rules.profile) == Some(true) { reload(&app, &hub, &c, w.rules.profile).map_err(code)?; }
    Ok(())
}

fn parent_for(app: &AppHandle, r: Rules, pin: Option<&str>) -> Result<(), String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    parent_yes(&a, r, pin)
}

/// "accepted" or "pending".
#[tauri::command(async)]
pub fn online_request(app: AppHandle, username: String, pin: Option<String>) -> Result<String, String> {
    let (w, c) = linked(&app)?;
    parent_for(&app, w.rules, pin.as_deref())?;
    let r = c.send_friend_request(&username).map_err(code)?;
    let hub: Online = app.state::<Online>().inner().clone();
    let _ = reload(&app, &hub, &c, w.rules.profile);
    Ok(if r == obsydyn_online::RequestResult::Accepted { "accepted" } else { "pending" }.into())
}

#[tauri::command(async)]
pub fn online_respond(app: AppHandle, user: String, accept: bool, pin: Option<String>) -> Result<(), String> {
    let (w, c) = linked(&app)?;
    // saying no needs nobody's permission
    if accept { parent_for(&app, w.rules, pin.as_deref())?; }
    c.respond_to_request(&user, accept).map_err(code)?;
    let hub: Online = app.state::<Online>().inner().clone();
    let _ = reload(&app, &hub, &c, w.rules.profile);
    Ok(())
}

#[tauri::command(async)]
pub fn online_remove(app: AppHandle, user: String) -> Result<(), String> {
    let (w, c) = linked(&app)?;
    c.remove_friend(&user).map_err(code)?;
    let hub: Online = app.state::<Online>().inner().clone();
    let _ = reload(&app, &hub, &c, w.rules.profile);
    Ok(())
}

#[tauri::command(async)]
pub fn online_history(app: AppHandle, user: String, before: Option<i64>) -> Result<Vec<Message>, String> {
    let (w, c) = chatting(&app)?;
    if before.is_some() {
        return Ok(c.history(&user, before).map_err(code)?.into_iter().map(Message::from).collect());
    }
    let (list, delivered) = c.history_marked(&user).map_err(code)?;
    let _ = c.ack(&list.iter().filter(|m| !m.mine).map(|m| m.id.clone()).collect::<Vec<_>>());
    let mut out = crate::handx::brought(&app, &c, w.rules.profile, &user, &list);
    out.extend(list.into_iter().map(|m| {
        let status = m.mine.then(|| if delivered.contains(&m.id) { "delivered" } else { "sent" });
        let mut out = Message::from(m);
        out.status = status;
        out
    }));
    Ok(out)
}

#[tauri::command(async)]
pub fn online_send(app: AppHandle, user: String, text: String) -> Result<Message, String> {
    let (w, c) = chatting(&app)?;
    let mut group = false;
    update(&app.state::<Online>(), w.rules.profile, |d| group = d.groups.iter().any(|g| g.id == user));
    let sent = if group { c.send_group_text(&user, &text) } else { c.send_text(&user, &text) }.map_err(code)?;
    Ok(Message { id: sent.msg_id, from: c.user_id().to_string(), conv: user, mine: true, at: sent.at, text: Some(text), extras: Default::default(), dev: None, status: Some("sent"), rx: None, gone: false })
}

/// This chat was read up to the message of that time.
#[tauri::command(async)]
pub fn online_read(app: AppHandle, user: String, upto: i64) -> Result<(), String> {
    let (w, _) = chatting(&app)?;
    {
        let st = app.state::<Mutex<App>>();
        let a = st.lock().map_err(|e| e.to_string())?;
        let mut marks = read_marks(&a, w.rules.profile);
        let mark = marks.entry(user.clone()).or_insert(0);
        if upto > *mark {
            *mark = upto;
            let text = serde_json::to_string(&marks).map_err(|e| e.to_string())?;
            a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_read", &text).map_err(|e| e.to_string())?;
        }
    }
    let mut had = false;
    update(&app.state::<Online>(), w.rules.profile, |d| had = d.unread.remove(&user).is_some());
    if had { changed(&app); }
    Ok(())
}

#[tauri::command(async)]
pub fn online_safety(app: AppHandle, user: String) -> Result<String, String> {
    let (_, c) = chatting(&app)?;
    c.safety_number(&user).map_err(code)
}

/// The website's address for calls ("call"), group chats ("groups") or the account page.
fn web_page(origin: &str, page: &str, user: Option<&str>) -> Option<String> {
    let id = user.filter(|u| !u.is_empty() && u.len() <= 64 && u.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'));
    Some(match page {
        "call" => format!("{origin}/#/chats/{}", id?),
        "groups" => format!("{origin}/#/chats"),
        "home" => format!("{origin}/#/home"),
        // a dare's game; `user` is its course here
        "flow" | "orbit" | "pendel" | "jet" => match user {
            None => format!("{origin}/#/play/{page}"),
            Some(seed) if !seed.is_empty() && seed.len() <= 10 && seed.bytes().all(|b| b.is_ascii_digit()) => format!("{origin}/#/play/{page}-{seed}"),
            _ => return None,
        },
        _ => return None,
    })
}

#[tauri::command(async)]
pub fn online_open(app: AppHandle, page: String, user: Option<String>) -> Result<(), String> {
    let (w, _) = linked(&app)?;
    let origin = w.server.ok_or("unavailable")?.origin();
    let url = web_page(&origin, &page, user.as_deref()).ok_or("server")?;
    crate::free::open_url(&url)
}

// ---- My PC and trophies: off until switched on here, sealed before they leave ----

fn now_ms() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0) }

fn muted_until(mutes: &HashMap<String, i64>, conv: &str, now: i64) -> Option<i64> { mutes.get(conv).copied().filter(|&u| u == 0 || u > now) }
fn muted(mutes: &HashMap<String, i64>, conv: &str, now: i64) -> bool { muted_until(mutes, conv, now).is_some() }

/// What this profile shares. A restricted profile needs the family's yes for the account first.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
struct Sharing { show: bool, start: bool, trophies: bool }

fn sharing(a: &App, profile: i64) -> Sharing {
    if !rules(a, profile).approved { return Sharing::default() }
    let on = |key: &str| profile_setting(a, profile, key).as_deref() == Some("1");
    let show = on("online_pc_show");
    Sharing { show, start: show && on("online_pc_start"), trophies: on("online_trophies") }
}

/// Switching something on needs a parent's PIN for a child or guest; switching off never does.
fn set_sharing(a: &App, r: Rules, want: Sharing, pin: Option<&str>) -> Result<(), String> {
    let now = sharing(a, r.profile);
    if (want.show && !now.show) || (want.start && !now.start) || (want.trophies && !now.trophies) { parent_yes(a, r, pin)?; }
    let pid = ProfileId(r.profile);
    for (key, on) in [("online_pc_show", want.show), ("online_pc_start", want.show && want.start), ("online_trophies", want.trophies)] {
        a.store.set_setting(Some(&pid), key, if on { "1" } else { "0" }).map_err(|_| "store".to_string())?;
    }
    Ok(())
}

/// The games this profile may see in its own library (never one its owner does not share).
pub(crate) fn own_library(a: &App, profile: i64) -> Vec<obsydyn_core::Game> {
    let pid = ProfileId(profile);
    let mut games = a.store.list_games().unwrap_or_default();
    games.retain(|g| {
        let owner = g.owner.as_ref().map(|o| o == &pid).unwrap_or(true);
        g.installed && g.id.0.len() <= 200 && !g.id.0.chars().any(char::is_control) && !matches!(can_launch(g.share, owner, false), LaunchDecision::Denied(_))
    });
    games.truncate(400);
    games
}

fn short(text: &str, max: usize) -> String { text.chars().filter(|c| !c.is_control()).take(max).collect() }

/// The picture of this PC for the person's own devices. No paths, no file names.
fn pc_picture(a: &App, profile: i64, name: &str, downloads: &[(String, f32, &str)], drives: &[(String, u64, u64)]) -> Value {
    let times = a.store.play_times(&ProfileId(profile)).unwrap_or_default();
    let mut last = std::collections::BTreeMap::new();
    for (game, _, at) in a.store.play_sessions(&ProfileId(profile)).unwrap_or_default() {
        if at > 0 { let seen = last.entry(game).or_insert(0); *seen = at.max(*seen); }
    }
    let games: Vec<Value> = own_library(a, profile).iter().map(|g| {
        let mut entry = json!({ "id": g.id.0, "title": short(&g.title, 80), "min": times.get(&g.id.0).map(|s| s / 60).unwrap_or(0) });
        if let Some(at) = last.get(&g.id.0) { entry["last"] = json!(at.saturating_mul(1000)); }
        entry
    }).collect();
    let running = a.runs.iter().find(|(_, r)| r.profile.0 == profile).and_then(|(id, _)| a.store.get_game(&GameId(id.clone())).ok().flatten()).map(|g| short(&g.title, 80));
    let mut picture = json!({
        "t": "pc", "v": 1, "name": short(name, 40), "allowStart": sharing(a, profile).start, "running": running, "games": games,
        "downloads": downloads.iter().take(10).map(|(t, pct, state)| json!({ "title": short(t, 80), "pct": pct.clamp(0.0, 100.0), "state": state })).collect::<Vec<_>>(),
        "drives": drives.iter().take(8).map(|(n, free, total)| json!({ "name": short(n, 20), "free": free, "total": total })).collect::<Vec<_>>(),
    });
    crate::wrapx::attach(a, profile, &mut picture);
    picture
}

/// The profile that is signed in here and linked to the website.
pub(crate) fn linked_profile(app: &AppHandle) -> Result<i64, String> { linked(app).map(|(w, _)| w.rules.profile) }

/// Is "Show my library online" on? The Wrapped follows the same switch.
pub(crate) fn shares_pc(a: &App, profile: i64) -> bool { sharing(a, profile).show }

/// Publishes the picture when it changed, and now and then anyway so the website knows the PC was here.
#[derive(Default)]
struct PcShare { next: Option<Instant>, sent: Option<(String, Instant)> }

impl PcShare {
    fn again(&mut self) { self.next = None; self.sent = None; }

    fn tick(&mut self, app: &AppHandle, client: &Client, profile: i64) {
        if self.next.is_some_and(|t| Instant::now() < t) { return }
        self.next = Some(Instant::now() + Duration::from_secs(20));
        let state = app.state::<Mutex<App>>();
        let Ok(a) = state.try_lock() else { return };
        let pid = ProfileId(profile);
        if !sharing(&a, profile).show {
            // switched off while the server could not be told: tell it now
            if profile_setting(&a, profile, "online_pc_sent").as_deref() == Some("1") {
                drop(a);
                if client.unpublish_pc().is_ok() { if let Ok(a) = state.lock() { let _ = a.store.set_setting(Some(&pid), "online_pc_sent", "0"); } }
            }
            self.sent = None;
            crate::onlinepics::forget(app, profile);
            return;
        }
        let published = profile_setting(&a, profile, "online_pc_sent").as_deref() == Some("1");
        drop(a);
        if published { crate::onlinepics::kick(app, client, profile); }
        let downloads: Vec<(String, f32, &str)> = crate::dl::dl_list(app.clone()).into_iter().filter_map(|j| {
            let state = match j.state { crate::dl::State::Active => "active", crate::dl::State::Queued => "queued", crate::dl::State::Paused => "paused", _ => return None };
            Some((j.title, j.pct, state))
        }).collect();
        let drives: Vec<(String, u64, u64)> = crate::dl::drives().into_iter().map(|d| (d.name, d.free, d.total)).collect();
        let Ok(a) = state.lock() else { return };
        let picture = pc_picture(&a, profile, &pc_name(), &downloads, &drives);
        drop(a);
        // free space moves all the time: compare it in whole gigabytes
        let mut key = picture.clone();
        if let Some(list) = key["drives"].as_array_mut() { for d in list { d["free"] = json!(d["free"].as_u64().unwrap_or(0) / 1_000_000_000) } }
        let key = key.to_string();
        if self.sent.as_ref().is_some_and(|(k, at)| *k == key && at.elapsed() < Duration::from_secs(300)) { return }
        let mut picture = picture;
        picture["at"] = json!(now_ms());
        if client.publish_pc(&picture).is_ok_and(|n| n > 0) {
            self.sent = Some((key, Instant::now()));
            if let Ok(a) = state.lock() { let _ = a.store.set_setting(Some(&pid), "online_pc_sent", "1"); }
        }
    }
}

/// May this library id be started now? The title, or the word the website gets instead.
fn decide(a: &App, profile: i64, game: &str) -> Result<String, &'static str> {
    if !sharing(a, profile).start { return Err("off") }
    let Some(g) = own_library(a, profile).into_iter().find(|g| g.id.0 == game) else { return Err("unknown_game") };
    if !a.runs.is_empty() { return Err("game_running") }
    Ok(g.title)
}

/// What a refusal of the normal launch means for the website.
fn start_status(ok: bool, status: &str) -> &'static str {
    match status {
        _ if ok => "started",
        "need_approval" => "need_approval",
        "blocked" => "blocked",
        "already_running" => "already_running",
        "switch_blocked" => "game_running",
        _ => "error",
    }
}

/// "Start on my PC": opened with an own device's key, checked, and then started exactly like a press on this
/// PC (same family rules, same limits, never with anybody's approval or PIN). The answer goes back sealed.
fn remote_start(app: &AppHandle, client: &Client, profile: i64, from_device: &str, blob: &str) {
    let Ok(plain) = client.open_command(from_device, blob) else { return };
    let state = app.state::<Mutex<App>>();
    let Ok(a) = state.lock() else { return };
    let mut guard: CommandGuard = profile_setting(&a, profile, "online_pc_guard").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    let request = guard.check(&plain, client.device_id(), now_ms());
    if let Ok(s) = serde_json::to_string(&guard) { let _ = a.store.set_setting(Some(&ProfileId(profile)), "online_pc_guard", &s); }
    let request = match request {
        Ok(r) => r,
        Err(why) => {
            drop(a);
            // tell only about the two that an honest click can run into
            let nonce = serde_json::from_slice::<Value>(&plain).ok().and_then(|v| v["nonce"].as_str().map(String::from));
            if let (Some(nonce), "expired" | "rate_limited") = (nonce, why.status()) { let _ = client.send_result(from_device, &nonce, why.status()); }
            return;
        }
    };
    let decided = decide(&a, profile, &request.game_id);
    drop(a);
    let title = match decided {
        Ok(t) => t,
        Err(why) => { let _ = client.send_result(from_device, &request.nonce, why); return }
    };
    let (app, client, from) = (app.clone(), client.clone(), from_device.to_string());
    std::thread::spawn(move || {
        let _ = app.emit("online-started", json!({ "profile": profile, "title": title }));
        let result = tauri::async_runtime::block_on(crate::launch(app.state::<Mutex<App>>(), app.clone(), request.game_id, profile, false, None));
        let status = match result { Ok(r) => start_status(r.ok, r.status), Err(_) => "error" };
        if status != "started" { let _ = app.emit("online-start-refused", json!({ "profile": profile, "title": title })); }
        let _ = client.send_result(&from, &request.nonce, status);
    });
}

/// Only names, short and few: whatever the interface sends, nothing else leaves.
fn clean_trophies(v: &Value) -> Value {
    let number = |k: &str| v[k].as_u64().unwrap_or(0).min(1_000_000);
    let list = |k: &str| v[k].as_array().map(|l| l.iter().take(6).map(|x| json!({ "name": short(x["name"].as_str().unwrap_or(""), 80), "game": short(x["game"].as_str().unwrap_or(""), 80), "at": x["at"].as_i64().unwrap_or(0) })).collect::<Vec<_>>()).unwrap_or_default();
    json!({ "t": "trophies", "v": 1, "earned": number("earned"), "total": number("total"), "games": number("games"), "showcase": list("showcase"), "latest": list("latest") })
}

/// The earned achievements to choose favourites from: names only, newest first, small enough to seal.
fn clean_trophy_list(v: &Value) -> Value {
    let mut size = 0;
    let items: Vec<Value> = v["list"].as_array().map(|l| l.iter().take(400)
        .map(|x| json!({ "name": short(x["name"].as_str().unwrap_or(""), 80), "game": short(x["game"].as_str().unwrap_or(""), 80), "at": x["at"].as_i64().unwrap_or(0) }))
        .take_while(|x| { size += x.to_string().len() + 1; size <= 30_000 })
        .collect()).unwrap_or_default();
    json!({ "t": "mytrophies", "v": 1, "items": items })
}

/// The list follows the same switch as the achievements for friends; off removes what this PC had sent.
fn republish_trophy_list(app: &AppHandle, client: &Client, profile: i64) {
    let state = app.state::<Mutex<App>>();
    let Ok(a) = state.lock() else { return };
    let share = sharing(&a, profile).trophies;
    let data = profile_setting(&a, profile, "online_trophy_list").filter(|s| !s.is_empty());
    drop(a);
    let Some(data) = data else { return };
    if share {
        if let Ok(list) = serde_json::from_str::<Value>(&data) { let _ = client.publish_trophy_list(&list); }
    } else if client.clear_trophy_list().is_ok() {
        if let Ok(a) = state.lock() { let _ = a.store.set_setting(Some(&ProfileId(profile)), "online_trophy_list", ""); }
    }
}

/// Seals the last known list again for the friends of now (a new friend or device gets it, a former one not).
fn republish_trophies(app: &AppHandle, client: &Client, profile: i64) {
    republish_trophy_list(app, client, profile);
    let state = app.state::<Mutex<App>>();
    let Ok(a) = state.lock() else { return };
    let share = sharing(&a, profile).trophies;
    let data = profile_setting(&a, profile, "online_trophy_data").and_then(|s| serde_json::from_str::<Value>(&s).ok());
    drop(a);
    if !share { let _ = client.clear_trophies(); } else if let Some(data) = data { let _ = client.publish_trophies(&data); }
}

#[tauri::command(async)]
pub fn online_sharing_set(app: AppHandle, show: bool, start: bool, trophies: bool, pin: Option<String>) -> Result<(), String> {
    let w = who(&app)?;
    let state = app.state::<Mutex<App>>();
    let had_trophies = {
        let a = state.lock().map_err(|_| "store".to_string())?;
        let had = sharing(&a, w.rules.profile).trophies;
        set_sharing(&a, w.rules, Sharing { show, start, trophies }, pin.as_deref())?;
        had
    };
    // tell the server at once; what cannot be told now is told when the connection is back
    if let Some(c) = client_of(&app, &app.state::<Online>(), &w)? {
        if !show { crate::onlinepics::forget(&app, w.rules.profile); }
        if !show && c.unpublish_pc().is_ok() { if let Ok(a) = state.lock() { let _ = a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_pc_sent", "0"); } }
        republish_trophies(&app, &c, w.rules.profile);
        // switched off here: the favourites on the profile go too, friends see no achievements at all
        if had_trophies && !trophies { let _ = c.clear_showcase(); }
        stop(&app);
        self::start(&app)?;
    }
    changed(&app);
    Ok(())
}

#[tauri::command(async)]
pub fn online_trophies_publish(app: AppHandle, data: Value) -> Result<(), String> {
    let (w, c) = linked(&app)?;
    let clean = clean_trophies(&data);
    let list = clean_trophy_list(&data);
    let state = app.state::<Mutex<App>>();
    {
        let a = state.lock().map_err(|_| "store".to_string())?;
        if !sharing(&a, w.rules.profile).trophies { return Ok(()) }
        let text = clean.to_string();
        let listed = list.to_string();
        if profile_setting(&a, w.rules.profile, "online_trophy_data").as_deref() == Some(text.as_str())
            && profile_setting(&a, w.rules.profile, "online_trophy_list").as_deref() == Some(listed.as_str()) { return Ok(()) }
        a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_trophy_data", &text).map_err(|_| "store".to_string())?;
        a.store.set_setting(Some(&ProfileId(w.rules.profile)), "online_trophy_list", &listed).map_err(|_| "store".to_string())?;
    }
    // the list is extra: a server that does not know it yet must not stop the sharing with friends
    let _ = c.publish_trophy_list(&list);
    c.publish_trophies(&clean).map_err(code)
}

#[tauri::command(async)]
pub fn online_friend_trophies(app: AppHandle, user: String) -> Result<Option<Value>, String> {
    let (_, c) = linked(&app)?;
    c.friend_trophies(&user).map(|v| v.map(|v| clean_trophies(&v))).map_err(code)
}

#[tauri::command(async)]
pub fn online_mute(app: AppHandle, conv: String, hours: Option<u8>) -> Result<(), String> {
    let (w, c) = linked(&app)?;
    c.set_mute(&conv, hours).map_err(code)?;
    let hub: Online = app.state::<Online>().inner().clone();
    let _ = reload(&app, &hub, &c, w.rules.profile);
    Ok(())
}

#[tauri::command(async)]
pub fn online_block(app: AppHandle, user: String, on: bool) -> Result<(), String> {
    let (w, c) = linked(&app)?;
    c.set_blocked(&user, on).map_err(code)?;
    let hub: Online = app.state::<Online>().inner().clone();
    let _ = reload(&app, &hub, &c, w.rules.profile);
    republish_trophies(&app, &c, w.rules.profile);
    Ok(())
}

/// Signing in with the account Obsydyn Lite on this PC has.
#[path = "litex.rs"]
pub mod lite;

#[cfg(test)]
mod tests {
    use super::*;
    use obsydyn_core::store::Store;
    use obsydyn_core::Profile;
    use obsydyn_online::MemoryStore;
    use std::net::TcpListener;

    fn family() -> (App, i64, i64) {
        let store = Store::open_memory().unwrap();
        let parent = store.add_profile(&Profile::full("Ben")).unwrap();
        let kid = store.add_profile(&Profile::full("Leo")).unwrap();
        store.set_setting(Some(&kid), "child", "true").unwrap();
        (App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 }, parent.0, kid.0)
    }

    fn game(a: &App, id: &str, owner: Option<i64>, share: obsydyn_core::SharePolicy) {
        let g: obsydyn_core::Game = serde_json::from_value(serde_json::json!({ "id": id, "title": format!("Title {id}"), "source": "steam", "exe": "C:/Games/secret/game.exe", "args": [], "native_id": null, "owner": owner, "share": share, "installed": true })).unwrap();
        a.store.upsert_game(&g).unwrap();
    }

    #[test]
    fn the_trophy_list_is_small_and_names_only() {
        let many: Vec<Value> = (0..900).map(|i| serde_json::json!({ "name": format!("{i}{}", "n".repeat(200)), "game": "g".repeat(200), "at": i, "path": "C:/secret" })).collect();
        let list = clean_trophy_list(&serde_json::json!({ "list": many }));
        let text = list.to_string();
        assert_eq!(list["t"], "mytrophies");
        assert!(text.len() < 31_000 && !text.contains("secret"));
        assert!(!list["items"].as_array().unwrap().is_empty());
        assert_eq!(list["items"][0]["name"].as_str().unwrap().chars().count(), 80);
        assert_eq!(clean_trophy_list(&serde_json::json!({}))["items"], serde_json::json!([]));
    }

    #[test]
    fn the_picture_says_when_a_game_was_last_played() {
        let (a, parent, _) = family();
        game(&a, "g1", None, obsydyn_core::SharePolicy::AlwaysAllow);
        game(&a, "g2", None, obsydyn_core::SharePolicy::AlwaysAllow);
        a.store.record_play(&ProfileId(parent), &GameId("g1".into()), 600).unwrap();
        let picture = pc_picture(&a, parent, "PC", &[], &[]);
        let games = picture["games"].as_array().unwrap();
        let of = |id: &str| games.iter().find(|g| g["id"] == id).unwrap().clone();
        assert!(of("g1")["last"].as_u64().unwrap() > 1_700_000_000_000);
        assert_eq!(of("g1")["min"], 10);
        assert!(of("g2").get("last").is_none());
    }

    #[test]
    fn sharing_is_off_and_a_child_needs_the_parent() {
        let (a, parent, kid) = family();
        assert_eq!(sharing(&a, parent), Sharing::default());
        let all = Sharing { show: true, start: true, trophies: true };
        a.store.set_setting(Some(&ProfileId(kid)), "online_ok", "1").unwrap();
        a.store.set_profile_pin(&ProfileId(parent), "4711").unwrap();
        let r = rules(&a, kid);
        for want in [Sharing { show: true, ..Default::default() }, Sharing { trophies: true, ..Default::default() }, all] {
            assert_eq!(set_sharing(&a, r, want, None), Err("parent".into()));
            assert_eq!(set_sharing(&a, r, want, Some("0000")), Err("parent".into()));
        }
        assert_eq!(set_sharing(&a, r, all, Some("4711")), Ok(()));
        assert_eq!(sharing(&a, kid), all);
        // off needs nobody, and starting never stays on without the library
        assert_eq!(set_sharing(&a, r, Sharing { show: false, start: true, trophies: false }, None), Ok(()));
        assert_eq!(sharing(&a, kid), Sharing::default());
    }

    #[test]
    fn a_remote_start_only_takes_a_game_of_the_library() {
        let (a, parent, kid) = family();
        game(&a, "g1", None, obsydyn_core::SharePolicy::AlwaysAllow);
        game(&a, "private", Some(kid), obsydyn_core::SharePolicy::Block);
        assert_eq!(decide(&a, parent, "g1"), Err("off"));
        set_sharing(&a, rules(&a, parent), Sharing { show: true, ..Default::default() }, None).unwrap();
        assert_eq!(decide(&a, parent, "g1"), Err("off"), "the library alone does not allow starting");
        set_sharing(&a, rules(&a, parent), Sharing { show: true, start: true, trophies: false }, None).unwrap();
        assert_eq!(decide(&a, parent, "g1"), Ok("Title g1".into()));
        for bad in ["private", "nope", "C:/Games/secret/game.exe", "g1 --admin"] {
            assert_eq!(decide(&a, parent, bad), Err("unknown_game"), "{bad}");
        }
        let picture = pc_picture(&a, parent, "PC", &[("Big".into(), 140.0, "active")], &[("C:".into(), 1, 2)]).to_string();
        assert!(picture.contains("Title g1") && !picture.contains("private") && !picture.contains("secret") && picture.contains("100.0"), "{picture}");
        // a cover goes up only for what the list above may name
        for id in ["g1", "private"] { a.store.set_setting(None, &format!("look:{id}"), r#"{"tile":"data:image/png;base64,AA=="}"#).unwrap(); }
        let with: Vec<String> = crate::onlinepics::sources(&a, parent).into_iter().map(|s| s.0).collect();
        assert_eq!(with, ["g1"]);
    }

    #[test]
    fn launch_answers_and_trophy_lists_are_narrowed() {
        assert_eq!(start_status(true, "started"), "started");
        for (s, want) in [("need_approval", "need_approval"), ("blocked", "blocked"), ("switch_blocked", "game_running"), ("save_owner", "error"), ("tools_missing", "error")] {
            assert_eq!(start_status(false, s), want);
        }
        let many: Vec<_> = (0..20).map(|_| serde_json::json!({ "name": "n".repeat(300), "game": "g", "path": "C:/x" })).collect();
        let out = clean_trophies(&serde_json::json!({ "earned": 3, "total": 9, "games": 1, "latest": many, "secret": "x" })).to_string();
        assert!(out.len() < 4000 && !out.contains("secret") && !out.contains("path"), "{out}");
        let mutes = HashMap::from([("a".to_string(), 0), ("b".to_string(), 500)]);
        assert!(muted(&mutes, "a", 1000) && !muted(&mutes, "b", 1000) && muted(&mutes, "b", 100) && !muted(&mutes, "c", 0));
    }

    #[test]
    fn a_child_needs_the_parents_pin() {
        let (a, parent, kid) = family();
        let r = rules(&a, kid);
        assert!(r.restricted && !r.approved && !r.chat, "{r:?}");
        // without any PIN there is nobody to ask: refused, not waved through
        assert_eq!(parent_yes(&a, r, None), Err("nopin".into()));
        assert_eq!(parent_yes(&a, r, Some("1234")), Err("nopin".into()));
        a.store.set_profile_pin(&ProfileId(parent), "4711").unwrap();
        let r = rules(&a, kid);
        assert_eq!(parent_yes(&a, r, None), Err("parent".into()));
        assert_eq!(parent_yes(&a, r, Some("0000")), Err("parent".into()));
        assert_eq!(parent_yes(&a, r, Some("4711")), Ok(()));
        // the grown-up needs nobody
        let p = rules(&a, parent);
        assert!(!p.restricted && p.approved && p.chat);
        assert_eq!(parent_yes(&a, p, None), Ok(()));
    }

    #[test]
    fn the_childs_approval_and_chat_switch_count() {
        let (a, _, kid) = family();
        a.store.set_setting(Some(&ProfileId(kid)), "online_ok", "1").unwrap();
        assert!(rules(&a, kid).chat);
        a.store.set_setting(Some(&ProfileId(kid)), "online_chat", "0").unwrap();
        let r = rules(&a, kid);
        assert!(r.approved && !r.chat);
        // the interface cannot write these itself
        for key in ["online_ok", "online_chat", "online_read", "online_install"] { assert!(familyx::is_internal(key), "{key}"); }
    }

    /// Counts connections to a server that nothing should reach.
    fn silent_server() -> (TcpListener, Server) {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        l.set_nonblocking(true).unwrap();
        let s = Server::parse(&format!("http://127.0.0.1:{}", l.local_addr().unwrap().port())).unwrap();
        (l, s)
    }

    #[test]
    fn no_requests_when_not_linked_or_not_allowed() {
        let (a, parent, kid) = family();
        let (listener, server) = silent_server();
        let store: Arc<dyn SecretStore> = Arc::new(MemoryStore::default());
        assert!(ready(Some(server.clone()), store.clone(), rules(&a, parent)).unwrap().is_none(), "not linked");
        // a stored link of a child nobody approved is not used either
        store.set("obsydyn-online.device-key", &[7u8; 32]).unwrap();
        let session = serde_json::json!({ "server": server.origin(), "token": "t".repeat(32), "deviceId": "d1", "userId": "u1" });
        store.set("obsydyn-online.session", session.to_string().as_bytes()).unwrap();
        assert!(ready(Some(server.clone()), store.clone(), rules(&a, kid)).unwrap().is_none(), "child without approval");
        // no configured server: nothing to talk to
        assert!(ready(None, store.clone(), rules(&a, parent)).unwrap().is_none());
        // and merely opening an existing link is local
        assert!(ready(Some(server), store, rules(&a, parent)).unwrap().is_some());
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(listener.accept().err().map(|e| e.kind()), Some(std::io::ErrorKind::WouldBlock), "something connected");
    }

    #[test]
    fn server_address() {
        let s = |env: Option<&str>, set: Option<&str>| pick_server(env.map(Into::into), set.map(Into::into)).map(|s| s.origin());
        assert_eq!(s(None, None), None, "no address is built in");
        assert_eq!(s(None, Some("")), None);
        assert_eq!(s(None, Some("http://localhost:8787")), Some("http://localhost:8787".into()));
        assert_eq!(s(None, Some("https://example.org/")), Some("https://example.org".into()));
        assert_eq!(s(Some("http://localhost:8799"), Some("https://example.org")), Some("http://localhost:8799".into()));
        assert_eq!(s(None, Some("http://example.org")), None, "plain http only for this PC");
        assert_eq!(check_address("example.org").err().as_deref(), Some("address"));
        assert!(familyx::is_internal("online_server") && familyx::is_internal("online_server_name"));
    }

    #[test]
    fn web_pages_take_only_plain_ids() {
        assert_eq!(web_page("https://x.test", "call", Some("u_1-a")).as_deref(), Some("https://x.test/#/chats/u_1-a"));
        assert_eq!(web_page("https://x.test", "call", Some("a/../b")), None);
        assert_eq!(web_page("https://x.test", "call", None), None);
        assert_eq!(web_page("https://x.test", "admin", None), None);
        assert_eq!(web_page("https://x.test", "flow", Some("123")).as_deref(), Some("https://x.test/#/play/flow-123"));
        assert_eq!(web_page("https://x.test", "orbit", None).as_deref(), Some("https://x.test/#/play/orbit"));
        assert_eq!(web_page("https://x.test", "pendel", Some("1/..")), None);
        assert!(web_page("https://x.test", "jet", None).is_some());
    }
}

const LINK_KEYS: &[&str] = &["online_ok", "online_chat", "online_read", "online_linked", "online_pc_show", "online_pc_start", "online_trophies", "online_pc_sent", "online_trophy_data", "online_trophy_list"];

/// Unlinked, or another server: nothing said yes to before counts any more. Linking again asks again before
/// anything is read, shared or can be started from outside.
fn forget_link(store: &obsydyn_core::store::Store, profile: i64) {
    for key in LINK_KEYS { let _ = store.set_setting(Some(&ProfileId(profile)), key, ""); }
}

/// Every profile that may have something in the secure store, by this installation's own id only.
fn forget_every(store: &obsydyn_core::store::Store, mut forget: impl FnMut(&str, i64)) {
    let Some(install) = store.get_setting(None, "online_install").ok().flatten().filter(|s| !s.is_empty()) else { return };
    for p in store.list_profiles().unwrap_or_default() { if let Some(id) = p.id.as_ref() { forget(&install, id.0); } }
}

/// `obsydyn-app --forget-accounts` (the uninstaller, only with "delete app data"): signs out where the server
/// answers within a few seconds and removes Obsydyn's own entries from the secure store either way.
pub fn forget_accounts() {
    let Some(dir) = crate::recorder::data_dir() else { return };
    let db = dir.join("obsydyn.db");
    if !db.is_file() { return }
    let Ok(store) = obsydyn_core::store::Store::open(&db) else { return };
    let server = pick_server(None, store.get_setting(None, "online_server").ok().flatten());
    let mut all = Vec::new();
    forget_every(&store, |install, profile| all.push(Arc::new(OsStore::new(install, profile))));
    let (done, wait) = std::sync::mpsc::channel();
    let secrets = all.clone();
    std::thread::spawn(move || {
        if let Some(server) = server { for s in secrets { if let Ok(Some(c)) = Client::open(server.clone(), s) { let _ = c.unlink(); } } }
        let _ = done.send(());
    });
    let _ = wait.recv_timeout(std::time::Duration::from_secs(8));
    for s in all { s.forget(); }
}

#[cfg(test)]
mod link_tests {
    use super::*;

    #[test]
    fn uninstalling_names_only_this_installations_entries() {
        let dir = std::env::temp_dir().join(format!("obsydyn-forget-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = obsydyn_core::store::Store::open(&dir.join("t.db")).unwrap();
        let mut seen = Vec::new();
        forget_every(&store, |i, p| seen.push((i.to_string(), p)));
        assert!(seen.is_empty(), "never linked: nothing is named");
        store.set_setting(None, "online_install", "abc").unwrap();
        forget_every(&store, |i, p| seen.push((i.to_string(), p)));
        let ids: Vec<_> = store.list_profiles().unwrap().iter().filter_map(|p| p.id.as_ref().map(|i| ("abc".to_string(), i.0))).collect();
        assert_eq!(seen, ids);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn after_unlinking_nothing_is_shared_or_startable() {
        let dir = std::env::temp_dir().join(format!("obsydyn-unlink-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let store = obsydyn_core::store::Store::open(&dir.join("t.db")).unwrap();
        let id = store.list_profiles().unwrap().first().and_then(|p| p.id.as_ref()).map(|i| i.0).unwrap_or(1);
        let keys = ["online_ok", "online_linked", "online_pc_show", "online_pc_start", "online_trophies", "online_pc_sent", "online_trophy_data", "online_trophy_list"];
        for k in keys { store.set_setting(Some(&ProfileId(id)), k, "1").unwrap(); }
        forget_link(&store, id);
        for k in keys { assert!(store.get_setting(Some(&ProfileId(id)), k).unwrap().unwrap_or_default().is_empty(), "{k} stays"); }
        let _ = std::fs::remove_dir_all(dir);
    }
}
