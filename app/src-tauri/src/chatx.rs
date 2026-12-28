//! The friends chat beyond plain text: stickers, effects, delete, reactions, and files that go from device to
//! device (app/src/lib/chat). Everything sealed or opened with this device's key happens here; the page only
//! ever sees what is inside a message, and the per-file keys that travel there. Files kept on this PC are
//! stored as they are sent: encrypted with those keys, which are not stored next to them.

use obsydyn_online::trust::Mark;
use crate::onlinex::{self, Message};
use obsydyn_online::{rich, Client, Error};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager};

/// Files kept per profile, at most.
pub(crate) const LIMIT: u64 = 2 << 30;
/// One stored segment: 1 MiB of file plus a tag for each of its 32 chunks.
const MAX_ENTRY: usize = (1 << 20) + 4096;
const READ: u64 = 4 << 20;
const MAX_PICK: u64 = 210 << 20;

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

/// What the parents locked on the server, asked at most twice a minute; for chat, files, calls and parties.
/// Only an answer counts: a server without the feature means not locked, while no answer (network, trouble)
/// keeps what this profile was last told, also after a restart, and asks again next time.
pub(crate) fn parents_lock(client: &Client, profile: i64) -> bool {
    static SEEN: Mutex<Option<HashMap<i64, (Instant, bool)>>> = Mutex::new(None);
    let last = lock(&SEEN).get_or_insert_default().get(&profile).copied();
    if let Some((at, locked)) = last {
        if at.elapsed() < Duration::from_secs(30) { return locked }
    }
    let before = last.map(|l| l.1).or_else(|| stored_lock(profile));
    let (locked, told) = lock_answer(client.lock_state().map(|l| l.managed && l.locked), before);
    if told {
        lock(&SEEN).get_or_insert_default().insert(profile, (Instant::now(), locked));
        if before != Some(locked) || last.is_none() { store_lock(profile, locked); }
    }
    locked
}

/// The app's database, for the yes/no and when it was said. The key cannot be set from the page (familyx::is_internal).
static DATABASE: OnceLock<AppHandle> = OnceLock::new();
const LOCK_KEY: &str = "online_managed_live_lock";

pub(crate) fn remember_locks(app: AppHandle) { let _ = DATABASE.set(app); }

fn stored_lock(profile: i64) -> Option<bool> {
    onlinex::internal_setting(DATABASE.get()?, profile, LOCK_KEY).and_then(|v| read_lock(&v))
}

fn store_lock(profile: i64, locked: bool) {
    let Some(app) = DATABASE.get() else { return };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
    onlinex::set_internal_setting(app, profile, LOCK_KEY, &write_lock(locked, now));
}

fn write_lock(locked: bool, at: u64) -> String { format!("{} {at}", locked as u8) }
fn read_lock(v: &str) -> Option<bool> {
    match v.split_once(' ')?.0 { "1" => Some(true), "0" => Some(false), _ => None }
}

/// (locked, whether this came from the server and may be remembered)
fn lock_answer(fresh: Result<bool, Error>, last: Option<bool>) -> (bool, bool) {
    match fresh {
        Ok(locked) => (locked, true),
        Err(Error::Api { status: 404, .. }) => (false, true),
        Err(_) => (last.unwrap_or(false), false),
    }
}

/// Chat allowed for this profile and nothing locked.
fn gate(app: &AppHandle) -> Result<(i64, Client), String> {
    let (profile, client) = onlinex::chat_client(app)?;
    if parents_lock(&client, profile) { return Err("locked".into()) }
    Ok((profile, client))
}

// ---- sending ----

/// `payload` is what the website's `wire()` builds (text, st, fx, media, del, re, nc). It is checked like a
/// foreign one and built again here, so nothing else can ride along.
#[tauri::command(async)]
pub fn chat_send(app: AppHandle, user: String, payload: Value) -> Result<Message, String> {
    let (profile, c) = gate(&app)?;
    let group = onlinex::chat_is_group(&app, profile, &user);
    let (id, at, text, extras) = send_on(&c, &user, group, &payload)?;
    Ok(onlinex::sent_message(&c, user, id, at, text, extras))
}

pub(crate) fn send_on(c: &Client, conv: &str, group: bool, payload: &Value) -> Result<(String, i64, String, rich::Extras), String> {
    let text = payload.get("text").and_then(Value::as_str).ok_or("message")?.to_string();
    let extras = rich::outgoing(payload, &text).ok_or("message")?;
    let sent = c.send_rich(conv, group, &text, &extras).map_err(onlinex::code)?;
    Ok((sent.msg_id, sent.at, text, extras))
}

/// Who has a device that was not there before (the line in the chat, and the question before sending).
#[tauri::command(async)]
pub fn chat_trust(app: AppHandle) -> Result<Value, String> {
    let (_, c) = onlinex::chat_client(&app)?;
    let people: serde_json::Map<String, Value> = c.trust_view().into_iter()
        .map(|(id, k)| (id, serde_json::json!({ "fresh": k.fresh.len(), "checked": k.checked, "held": k.held })))
        .collect();
    Ok(serde_json::json!({ "people": people, "own": c.own_new_devices() }))
}

/// `what`: "seen", "compared" or "send" (although it changed).
#[tauri::command(async)]
pub fn chat_trust_mark(app: AppHandle, user: String, what: String) -> Result<(), String> {
    let (_, c) = onlinex::chat_client(&app)?;
    let what = match what.as_str() { "seen" => Mark::Seen, "compared" => Mark::Compared, "send" => Mark::SendAnyway, _ => return Err("message".into()) };
    c.trust_mark(&user, what);
    Ok(())
}

/// Deleting works also when chat is locked away by the parents' night: it only takes something back.
#[tauri::command(async)]
pub fn chat_delete(app: AppHandle, id: String, all: bool) -> Result<(), String> {
    let (profile, c) = onlinex::chat_client(&app)?;
    let done = c.delete_message(&id, all).map_err(onlinex::code);
    // one brought over from another device: the server has no copy of it for this PC
    if crate::handx::forget(&app, &c, profile, &id, all) { Ok(()) } else { done }
}

// ---- direct connections ----

#[derive(Serialize)]
pub struct Peer { user: String, device: String }
#[derive(Serialize)]
pub struct Peers { me: Peer, others: Vec<Peer> }

#[tauri::command(async)]
pub fn chat_peers(app: AppHandle, conv: String) -> Result<Peers, String> {
    let (_, c) = gate(&app)?;
    Ok(peers_on(&c, &conv))
}

pub(crate) fn peers_on(c: &Client, conv: &str) -> Peers {
    let me = Peer { user: c.user_id().to_string(), device: c.device_id().to_string() };
    Peers { me, others: c.peers(conv).into_iter().map(|(user, device)| Peer { user, device }).collect() }
}

/// Only the four signals of the file transfer, with their own fields and sizes; anything else is `None`.
fn clean(s: &Value) -> Option<Value> {
    let word = |k: &str, max: usize| s.get(k).and_then(Value::as_str).filter(|v| !v.is_empty() && v.len() <= max && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'));
    let sdp = || s.get("sdp").and_then(Value::as_str).filter(|v| !v.is_empty() && v.len() < 24_000);
    Some(match s.get("k")?.as_str()? {
        "offer" => json!({ "k": "offer", "f": word("f", 32)?, "sid": word("sid", 64)?, "sdp": sdp()? }),
        "answer" => json!({ "k": "answer", "sid": word("sid", 64)?, "sdp": sdp()? }),
        "no" => json!({ "k": "no", "sid": word("sid", 64)? }),
        "have" => {
            let ids: Vec<&str> = s.get("f")?.as_array()?.iter().filter_map(Value::as_str).filter(|v| (16..=32).contains(&v.len())).take(50).collect();
            json!({ "k": "have", "f": ids })
        }
        _ => return None,
    })
}

#[tauri::command(async)]
pub fn chat_signal(app: AppHandle, conv: String, device: String, signal: Value) -> Result<bool, String> {
    let (_, c) = gate(&app)?;
    signal_on(&c, &conv, &device, &signal)
}

pub(crate) fn signal_on(c: &Client, conv: &str, device: &str, signal: &Value) -> Result<bool, String> {
    c.send_signal(conv, device, clean(signal).ok_or("message")?).map_err(onlinex::code)
}

#[derive(Serialize, Clone)]
struct Signalled { profile: i64, from: String, device: String, conv: String, signal: Value }

/// A signal from another device arrived on the live connection (onlinex's loop).
pub(crate) fn incoming(app: &AppHandle, client: &Client, profile: i64, from: &str, device: &str, blob: &str) {
    if onlinex::chat_profile(app) != Ok(profile) || parents_lock(client, profile) { return }
    if let Some((conv, signal)) = signalled(client, from, device, blob) {
        let _ = app.emit("online-p2p", Signalled { profile, from: from.into(), device: device.into(), conv, signal });
    }
}

pub(crate) fn signalled(client: &Client, from: &str, device: &str, blob: &str) -> Option<(String, Value)> {
    let (conv, s) = client.open_signal(from, device, blob)?;
    Some((conv, clean(&s)?))
}

#[tauri::command(async)]
pub fn chat_stun(app: AppHandle) -> Result<Vec<String>, String> {
    let (_, c) = gate(&app)?;
    Ok(c.stun().unwrap_or_default())
}

// ---- files kept on this PC ----

pub(crate) fn root(app: &AppHandle, profile: i64) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("chatmedia").join(format!("p{profile}")))
}

pub(crate) fn mine(app: &AppHandle) -> Result<PathBuf, String> { root(app, onlinex::chat_profile(app)?) }

/// `f:<id>` is a file's record, `s:<id>:<n>` one of its segments (the website's store.ts). No other names.
pub(crate) fn file_of(key: &str) -> Option<String> {
    let id_ok = |id: &str| (16..=32).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    let mut parts = key.split(':');
    let name = match (parts.next()?, parts.next()?, parts.next()) {
        ("f", id, None) if id_ok(id) => format!("f.{id}"),
        ("s", id, Some(n)) if id_ok(id) && !n.is_empty() && n.len() <= 4 && n.bytes().all(|b| b.is_ascii_digit()) => format!("s.{id}.{n}"),
        _ => return None,
    };
    parts.next().is_none().then_some(name)
}

pub(crate) fn key_of(name: &str) -> String { name.replace('.', ":") }

pub(crate) fn names(dir: &Path) -> impl Iterator<Item = (String, u64)> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| Some((e.file_name().into_string().ok()?, e.metadata().ok()?.len())))
}

pub(crate) fn put(dir: &Path, key: &str, data: &[u8], limit: u64) -> Result<(), String> {
    let name = file_of(key).ok_or("message")?;
    if data.len() > MAX_ENTRY { return Err("message".into()) }
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let used: u64 = names(dir).filter(|(n, _)| *n != name).map(|(_, len)| len).sum();
    if used + data.len() as u64 > limit { return Err("full".into()) }
    std::fs::write(dir.join(name), data).map_err(|_| "full".to_string())
}

/// An empty answer means: not here.
#[tauri::command(async)]
pub fn chat_store_get(app: AppHandle, key: String) -> Result<Response, String> {
    let name = file_of(&key).ok_or("message")?;
    Ok(Response::new(std::fs::read(mine(&app)?.join(name)).unwrap_or_default()))
}

/// The bytes are the request body, the name is the `key` header.
#[tauri::command(async)]
pub fn chat_store_put(app: AppHandle, request: Request) -> Result<(), String> {
    let key = request.headers().get("key").and_then(|v| v.to_str().ok()).ok_or("message")?;
    let InvokeBody::Raw(data) = request.body() else { return Err("message".into()) };
    put(&mine(&app)?, key, data, LIMIT)
}

#[tauri::command(async)]
pub fn chat_store_del(app: AppHandle, key: String) -> Result<(), String> {
    let name = file_of(&key).ok_or("message")?;
    let _ = std::fs::remove_file(mine(&app)?.join(name));
    Ok(())
}

#[tauri::command(async)]
pub fn chat_store_keys(app: AppHandle, prefix: String) -> Result<Vec<String>, String> {
    Ok(names(&mine(&app)?).map(|(n, _)| key_of(&n)).filter(|k| k.starts_with(&prefix)).collect())
}

/// Everything goes. Also allowed with chat switched off: removing is never held back.
#[tauri::command(async)]
pub fn chat_store_clear(app: AppHandle) -> Result<(), String> {
    let profile = onlinex::linked_profile(&app)?;
    wipe(&app, profile);
    Ok(())
}

pub(crate) fn wipe(app: &AppHandle, profile: i64) {
    if let Ok(dir) = root(app, profile) { let _ = std::fs::remove_dir_all(dir); }
}

// ---- files to send: picked with the system dialog, or a screenshot or clip of Obsydyn ----

/// Only files offered here can be read by the page, by number; never a path of its choosing. A number belongs to
/// the profile it was offered to; old ones are dropped, and all of them when the profile changes or is unlinked.
static OFFERED: Mutex<Offers> = Mutex::new(Offers { next: 0, list: Vec::new() });
const MAX_OFFERED: usize = 128;

struct Offers { next: usize, list: Vec<(usize, i64, PathBuf)> }

impl Offers {
    fn add(&mut self, profile: i64, p: PathBuf) -> usize {
        // offered again: the same number, and young again
        let token = match self.list.iter().position(|x| x.1 == profile && x.2 == p) {
            Some(i) => self.list.remove(i).0,
            None => { self.next += 1; self.next }
        };
        self.list.push((token, profile, p));
        let over = self.list.len().saturating_sub(MAX_OFFERED);
        self.list.drain(..over);
        token
    }
    fn get(&self, profile: i64, token: usize) -> Option<PathBuf> {
        self.list.iter().find(|x| x.0 == token && x.1 == profile).map(|x| x.2.clone())
    }
}

/// Another profile, or unlinked: nothing picked before can be read any more.
pub(crate) fn forget_offers() { lock(&OFFERED).list.clear(); }

fn mime_of(p: &Path) -> Option<&'static str> {
    Some(match p.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        _ => return None,
    })
}

#[derive(Serialize)]
pub struct Source { token: usize, name: String, mime: &'static str, size: u64, ts: u64, thumb: String }

pub(crate) fn source(profile: i64, p: PathBuf, thumb: String, name: Option<String>) -> Option<Source> {
    let mime = mime_of(&p)?;
    let m = std::fs::metadata(&p).ok().filter(|m| m.is_file() && m.len() > 0 && m.len() <= MAX_PICK)?;
    let ts = m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
    // the name is only shown here; it is never sent
    let name = name.or_else(|| p.file_name().map(|n| n.to_string_lossy().into_owned()))?;
    Some(Source { token: lock(&OFFERED).add(profile, p), name, mime, size: m.len(), ts, thumb })
}

#[tauri::command(async)]
pub fn chat_pick(app: AppHandle) -> Result<Vec<Source>, String> {
    use tauri_plugin_dialog::DialogExt;
    let (profile, _) = gate(&app)?;
    let picked = app.dialog().file().add_filter("Media", &["jpg", "jpeg", "png", "webp", "gif", "mp4", "m4v", "mov", "webm"]).blocking_pick_files().unwrap_or_default();
    Ok(picked.into_iter().filter_map(|f| f.into_path().ok()).filter_map(|p| source(profile, p, String::new(), None)).take(10).collect())
}

/// The newest screenshots and clips.
#[tauri::command(async)]
pub fn chat_gallery(app: AppHandle) -> Result<Vec<Source>, String> {
    let (profile, _) = gate(&app)?;
    let mut all: Vec<(u64, PathBuf, Option<String>)> = crate::shots::index_light().into_iter().map(|(p, title, ts)| (ts, PathBuf::from(p), Some(title))).collect();
    for e in std::fs::read_dir(crate::clip::folder()).into_iter().flatten().flatten() {
        let p = e.path();
        if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("mp4")) || p.to_string_lossy().ends_with(".part.mp4") { continue }
        let ts = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64);
        all.push((ts, p, None));
    }
    all.sort_by(|a, b| b.0.cmp(&a.0));
    Ok(all.into_iter().take(36).filter_map(|(_, p, title)| { let thumb = crate::shots::thumb_data(&p.to_string_lossy()); source(profile, p, thumb, title) }).collect())
}

/// The next piece of an offered file; an empty answer is its end.
#[tauri::command(async)]
pub fn chat_source_read(app: AppHandle, token: usize, offset: u64) -> Result<Response, String> {
    let (profile, _) = gate(&app)?;
    read_offered(profile, token, offset).map(Response::new)
}

pub(crate) fn read_offered(profile: i64, token: usize, offset: u64) -> Result<Vec<u8>, String> {
    let p = lock(&OFFERED).get(profile, token).ok_or("message")?;
    let mut f = std::fs::File::open(p).map_err(|_| "message")?;
    f.seek(SeekFrom::Start(offset.min(MAX_PICK))).map_err(|_| "message")?;
    let mut out = Vec::new();
    f.take(READ).read_to_end(&mut out).map_err(|_| "message")?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_stores_own_names_and_within_the_limit() {
        let id = "A".repeat(22);
        assert_eq!(file_of(&format!("f:{id}")), Some(format!("f.{id}")));
        assert_eq!(key_of(&file_of(&format!("s:{id}:12")).unwrap()), format!("s:{id}:12"));
        for bad in ["", "f:", "f:../x", "f:..\\..\\settings.json.....", &format!("f:{id}:1"), &format!("s:{id}:x"), &format!("s:{id}:1:2"), &format!("x:{id}")] {
            assert_eq!(file_of(bad), None, "{bad}");
        }
        let dir = std::env::temp_dir().join(format!("obsydyn-chatmedia-test-{}", std::process::id()));
        put(&dir, &format!("s:{id}:0"), &[1; 600], 1000).unwrap();
        put(&dir, &format!("s:{id}:0"), &[2; 700], 1000).expect("writing the same entry again does not count twice");
        assert_eq!(put(&dir, &format!("s:{id}:1"), &[3; 400], 1000), Err("full".into()));
        assert_eq!(names(&dir).map(|x| x.1).sum::<u64>(), 700);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn no_answer_keeps_the_lock_and_only_an_answer_is_remembered() {
        let missing = || Error::Api { status: 404, code: "not_found".into() };
        let trouble = || Error::Api { status: 500, code: "server".into() };
        assert_eq!(lock_answer(Ok(true), None), (true, true));
        assert_eq!(lock_answer(Ok(false), Some(true)), (false, true));
        assert_eq!(lock_answer(Err(missing()), Some(true)), (false, true), "a server without the feature");
        for e in [Error::Network("x".into()), trouble(), Error::RateLimited] {
            assert_eq!(lock_answer(Err(e), Some(true)), (true, false));
        }
        assert_eq!(lock_answer(Err(Error::Network("x".into())), None), (false, false));
    }

    #[test]
    fn a_stored_lock_survives_until_the_server_answers() {
        assert_eq!(read_lock(&write_lock(true, 7)), Some(true));
        assert_eq!(read_lock(&write_lock(false, 7)), Some(false));
        assert_eq!(read_lock("nonsense"), None);
        // after a restart: nothing in memory, the stored yes stands while the server cannot be asked
        let after = lock_answer(Err(Error::Network("x".into())), read_lock("1 7"));
        assert_eq!(after, (true, false));
        assert!(crate::familyx::is_internal(LOCK_KEY), "the page must not be able to set it");
    }

    #[test]
    fn an_offered_file_belongs_to_its_profile_and_the_list_stays_small() {
        let mut o = Offers { next: 0, list: Vec::new() };
        let t = o.add(1, "a.png".into());
        assert_eq!(o.get(1, t), Some("a.png".into()));
        assert_eq!(o.get(2, t), None, "another profile's number");
        assert_eq!(o.add(1, "a.png".into()), t);
        for i in 0..MAX_OFFERED { o.add(1, format!("{i}.png").into()); }
        assert_eq!(o.list.len(), MAX_OFFERED);
        assert_eq!(o.get(1, t), None, "the oldest went");
    }

    #[test]
    fn signals_keep_only_their_own_fields() {
        let got = clean(&json!({ "k": "answer", "sid": "abc-1", "sdp": "v=0", "g": "room", "x": 1 })).unwrap();
        assert_eq!(got, json!({ "k": "answer", "sid": "abc-1", "sdp": "v=0" }));
        for bad in [json!({ "k": "offer", "f": "../", "sid": "a", "sdp": "v" }), json!({ "k": "answer", "sid": "a" }), json!({ "k": "eval" }), json!(7)] {
            assert_eq!(clean(&bad), None, "{bad}");
        }
    }
}
