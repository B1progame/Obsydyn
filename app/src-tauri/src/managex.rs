//! Parents lock and unlock a child profile's online account, behind the parent PIN. The management secret lives in
//! the secure store (obsydyn-online::manage) and never reaches the web view.

use crate::{familyx, onlinex, App, Shared};
use obsydyn_core::family;
use obsydyn_core::ProfileId;
use obsydyn_online::manage as remote;
use obsydyn_online::{Client, Error};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

/// Set once management was asked for, so that the secure store is only opened then.
const MARK: &str = "online_managed";
/// "1": the bedtime of the profile locks online too.
const BED: &str = "online_managed_bed";
/// The time zone name the interface gave with the bedtime, and the schedule the server has from this PC.
const TZ: &str = "online_managed_tz";
const SENT: &str = "online_managed_sent";

fn setting(a: &App, profile: i64, key: &str) -> Option<String> { a.store.get_setting(Some(&ProfileId(profile)), key).ok().flatten() }
fn keep(app: &AppHandle, profile: i64, key: &str, value: &str) -> Result<(), String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    a.store.set_setting(Some(&ProfileId(profile)), key, value).map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct Child { profile: i64, name: String, linked: bool, asked: bool }

/// The profiles a parent can manage (children and guests). Nothing secret, no request.
#[tauri::command(async)]
pub fn manage_children(app: Shared) -> Result<Vec<Child>, String> {
    let a = app.lock().map_err(|e| e.to_string())?;
    let list = a.store.list_profiles().map_err(|e| e.to_string())?;
    Ok(list.into_iter().filter_map(|p| {
        let id = p.id.as_ref()?.0;
        let linked = setting(&a, id, "online_linked").as_deref() == Some("1");
        let asked = setting(&a, id, MARK).as_deref() == Some("1");
        (onlinex::rules(&a, id).restricted && (linked || asked)).then_some(Child { profile: id, name: p.name, linked, asked })
    }).collect())
}

struct Target { server: obsydyn_online::Server, store: std::sync::Arc<crate::onlinestore::OsStore>, asked: bool, bed_on: bool, settings: BTreeMap<String, String> }

/// The parent's PIN, checked here: nothing below this runs without it.
fn parent(app: &AppHandle, child: i64, pin: &str) -> Result<Target, String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    let r = onlinex::rules(&a, child);
    // an adult's account is never taken over from their PC
    if !r.restricted { return Err("adult".into()) }
    if !r.parent_pin { return Err("nopin".into()) }
    if !familyx::parent_ok(&a, Some(child), Some(pin), false) { return Err("parent".into()) }
    let server = onlinex::server(&a).ok_or("unavailable")?;
    let store = std::sync::Arc::new(crate::onlinestore::OsStore::new(&onlinex::install_id(&a)?, child));
    Ok(Target {
        server,
        store,
        asked: setting(&a, child, MARK).as_deref() == Some("1"),
        bed_on: setting(&a, child, BED).as_deref() == Some("1"),
        settings: a.store.all_settings(Some(&ProfileId(child))).unwrap_or_default(),
    })
}

/// The bedtimes of the profile as the server takes them, or null when none is set.
pub fn schedule(s: &BTreeMap<String, String>, tz: &str) -> Value {
    let bed: Vec<Option<i32>> = (0..7).map(|d| familyx::bed_for(s, d)).collect();
    if bed.iter().all(Option::is_none) { return Value::Null }
    let wake = family::parse_hhmm(s.get("wake").map(String::as_str).unwrap_or("")).unwrap_or(family::WAKE_DEFAULT);
    json!({ "tz": tz, "wake": wake, "bed": bed })
}

#[derive(Serialize)]
pub struct View {
    /// "unlinked", "ask", "waiting" (the account has not said yes) or "managed"
    state: &'static str,
    server: Option<Value>,
    bedtime: bool,
    has_bedtime: bool,
    /// The profile is signed in to another account than the managed one (its user name).
    other: Option<String>,
}

#[tauri::command(async)]
pub fn manage_open(app: AppHandle, child: i64, pin: String, tz: String) -> Result<View, String> {
    let t = parent(&app, child, &pin)?;
    let wanted = schedule(&t.settings, &tz);
    let has_bedtime = !wanted.is_null();
    let view = |state, server, other| View { state, server, bedtime: t.bed_on, has_bedtime, other };
    let linked = t.settings.get("online_linked").map(String::as_str) == Some("1");
    let none = if linked { "ask" } else { "unlinked" };
    if !t.asked { return Ok(view(none, None, None)) }
    match remote::parent_get(&t.server, t.store.as_ref()) {
        Ok(mut v) => {
            // the bedtime changed on this PC since it was sent: send it again
            let sent = v.get("schedule").cloned().unwrap_or(Value::Null);
            let now = if t.bed_on { wanted.clone() } else { Value::Null };
            if sent != now {
                v = remote::parent_set(&t.server, t.store.as_ref(), &json!({ "schedule": now })).map_err(onlinex::code)?;
            }
            keep(&app, child, TZ, &tz)?;
            if t.bed_on { keep(&app, child, SENT, &now.to_string())?; }
            // a new account on the same profile is not covered: the parent has to know
            let other = Client::open(t.server.clone(), t.store.clone()).ok().flatten()
                .and_then(|c| c.me().ok())
                .map(|me| me.user.username)
                .filter(|name| Some(name.as_str()) != v.get("username").and_then(Value::as_str));
            Ok(view("managed", Some(v), other))
        }
        Err(Error::Api { code, .. }) if code == "not_managed" => Ok(view("waiting", None, None)),
        Err(Error::NotLinked) => Ok(view(none, None, None)),
        Err(e) => Err(onlinex::code(e)),
    }
}

/// Asks the signed-in account of the child profile; it confirms on the website.
#[tauri::command(async)]
pub fn manage_ask(app: AppHandle, child: i64, pin: String) -> Result<(), String> {
    let t = parent(&app, child, &pin)?;
    let client = Client::open(t.server.clone(), t.store.clone()).map_err(onlinex::code)?.ok_or("notlinked")?;
    remote::offer(&client, &t.server, t.store.as_ref(), &format!("Obsydyn: {}", onlinex::pc_name())).map_err(onlinex::code)?;
    keep(&app, child, MARK, "1")
}

#[derive(Deserialize)]
pub struct Change {
    locked: Option<bool>,
    /// "open", "today" or "time"
    #[serde(rename = "for")]
    until: Option<String>,
    time: Option<String>,
    calls: Option<bool>,
    friends: Option<bool>,
    groups: Option<bool>,
    bedtime: Option<bool>,
    tz: String,
}

#[tauri::command(async)]
pub fn manage_change(app: AppHandle, child: i64, pin: String, change: Change) -> Result<Value, String> {
    let t = parent(&app, child, &pin)?;
    let mut body = serde_json::Map::new();
    body.insert("tz".into(), json!(change.tz));
    for (key, value) in [("locked", change.locked), ("calls", change.calls), ("friends", change.friends), ("groups", change.groups)] {
        if let Some(v) = value { body.insert(key.into(), json!(v)); }
    }
    if let Some(v) = change.until { body.insert("for".into(), json!(v)); }
    if let Some(v) = change.time { body.insert("time".into(), json!(v)); }
    if let Some(on) = change.bedtime { body.insert("schedule".into(), if on { schedule(&t.settings, &change.tz) } else { Value::Null }); }
    let v = remote::parent_set(&t.server, t.store.as_ref(), &Value::Object(body)).map_err(onlinex::code)?;
    if let Some(on) = change.bedtime {
        keep(&app, child, BED, if on { "1" } else { "" })?;
        keep(&app, child, TZ, &change.tz)?;
        keep(&app, child, SENT, &if on { schedule(&t.settings, &change.tz) } else { Value::Null }.to_string())?;
    }
    Ok(v)
}

#[tauri::command(async)]
pub fn manage_end(app: AppHandle, child: i64, pin: String) -> Result<(), String> {
    let t = parent(&app, child, &pin)?;
    remote::parent_remove(&t.server, t.store.as_ref()).map_err(onlinex::code)?;
    keep(&app, child, MARK, "")?;
    keep(&app, child, BED, "")?;
    keep(&app, child, SENT, "")
}

/// The schedule to send, when the bedtime of this PC is not what the server was last given.
fn due(s: &BTreeMap<String, String>) -> Option<Value> {
    let want = schedule(s, s.get(TZ).map(String::as_str).unwrap_or(""));
    (s.get(SENT).map(String::as_str) != Some(want.to_string().as_str())).then_some(want)
}

type Pending = (i64, Value, obsydyn_online::Server, std::sync::Arc<crate::onlinestore::OsStore>);

/// The managed children whose bedtime changed: what to send and where.
fn pending(a: &App) -> Vec<Pending> {
    let Ok(list) = a.store.list_profiles() else { return Vec::new() };
    list.iter().filter_map(|p| p.id.as_ref()).filter_map(|id| {
        let s = a.store.all_settings(Some(id)).ok()?;
        if s.get(MARK).map(String::as_str) != Some("1") || s.get(BED).map(String::as_str) != Some("1") || !onlinex::rules(a, id.0).restricted { return None }
        let want = due(&s)?;
        let store = std::sync::Arc::new(crate::onlinestore::OsStore::new(&onlinex::install_id(a).ok()?, id.0));
        Some((id.0, want, onlinex::server(a)?, store))
    }).collect()
}

/// A bedtime changed on this PC reaches the online lock soon after, without the management sheet and without a
/// PIN (the parent gave it when the bedtime was set). Offline: tried again every minute.
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let mut wait: BTreeMap<i64, std::time::Instant> = BTreeMap::new();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(10));
            let todo = match app.state::<Mutex<App>>().lock() { Ok(a) => pending(&a), Err(_) => continue };
            for (child, want, server, store) in todo {
                if wait.get(&child).is_some_and(|t| std::time::Instant::now() < *t) { continue }
                wait.insert(child, std::time::Instant::now() + std::time::Duration::from_secs(60));
                // set up by an older version: no time zone kept yet, the server still knows it
                if want["tz"].as_str() == Some("") {
                    let tz = remote::parent_get(&server, store.as_ref()).ok().and_then(|v| v["schedule"]["tz"].as_str().map(String::from));
                    if tz.is_some_and(|tz| keep(&app, child, TZ, &tz).is_ok()) { wait.remove(&child); }
                    continue;
                }
                if remote::parent_set(&server, store.as_ref(), &json!({ "schedule": want })).is_ok() && keep(&app, child, SENT, &want.to_string()).is_ok() { wait.remove(&child); }
            }
        }
    });
}

/// For the signed-in profile's own screen: is its account managed or locked right now?
#[tauri::command(async)]
pub fn manage_mine(app: AppHandle) -> Result<remote::AccountLock, String> {
    onlinex::linked(&app)?.1.lock_state().map_err(onlinex::code)
}

#[tauri::command(async)]
pub fn manage_info_seen(app: AppHandle, version: u32) -> Result<(), String> {
    onlinex::linked(&app)?.1.info_seen(version).map_err(onlinex::code)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(v: &[(&str, &str)]) -> BTreeMap<String, String> { v.iter().map(|(k, x)| (k.to_string(), x.to_string())).collect() }

    #[test]
    fn a_changed_bedtime_is_due_until_it_was_sent() {
        let mut s = map(&[("bedtime", "21:00"), (TZ, "UTC")]);
        let want = due(&s).expect("never sent");
        s.insert(SENT.into(), want.to_string());
        assert_eq!(due(&s), None);
        s.insert("bedtime".into(), "20:00".into());
        assert_eq!(due(&s).unwrap()["bed"][0], 1200);
        s.insert("bedtime".into(), "".into());
        assert_eq!(due(&s), Some(Value::Null), "a removed bedtime is sent too");
    }

    #[test]
    fn bedtimes_become_a_schedule() {
        assert_eq!(schedule(&map(&[]), "Europe/Berlin"), Value::Null);
        let s = schedule(&map(&[("bedtime", "21:00"), ("wake", "07:00")]), "Europe/Berlin");
        assert_eq!(s["wake"], 420);
        assert_eq!(s["bed"], json!([1260, 1260, 1260, 1260, 1260, 1260, 1260]));
        let w = schedule(&map(&[("bedtime_wd", "true"), ("bed_d4", "23:30")]), "UTC");
        assert_eq!(w["bed"], json!([null, null, null, null, 1410, null, null]));
    }
}
