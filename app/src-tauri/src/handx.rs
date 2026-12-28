//! History from one of this account's devices to another (crate history.rs; the website does the same). This PC
//! asks for it when it is new, hands it over after a yes with the matching code, and keeps what came over in
//! one sealed file beside the chat's files: unlinking and removing the profile take it along.

use crate::onlinex::{self, Message};
use obsydyn_online::history::{too_old, Kept, Notes, View};
use obsydyn_online::{ChatMessage, Client};
use serde_json::json;
use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter};

const SETTING: &str = "online_history";

/// One transfer step at a time, and nothing else writes the file meanwhile.
static WORK: Mutex<()> = Mutex::new(());
fn work() -> MutexGuard<'static, ()> { WORK.lock().unwrap_or_else(|e| e.into_inner()) }

fn file(app: &AppHandle, profile: i64) -> Option<PathBuf> { crate::chatx::root(app, profile).ok().map(|d| d.join("history.kept")) }

fn notes(app: &AppHandle, profile: i64, device: &str) -> Notes {
    let n: Notes = onlinex::internal_setting(app, profile, SETTING).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
    if n.device == device { n } else { Notes { device: device.into(), ..Default::default() } }
}
fn keep(app: &AppHandle, profile: i64, n: &Notes) {
    if let Ok(s) = serde_json::to_string(n) { onlinex::set_internal_setting(app, profile, SETTING, &s) }
}

/// Looks what waits, for this PC and for the others, and does it.
fn run(app: &AppHandle, c: &Client, profile: i64) -> Result<View, String> {
    let _busy = work();
    let path = file(app, profile).ok_or("unavailable")?;
    let mut n = notes(app, profile, c.device_id());
    let tell = |kind: &str, done: usize, total: usize| { let _ = app.emit("online-history-step", json!({ "profile": profile, "kind": kind, "done": done, "total": total })); };
    let view = c.transfer_step(&mut n, &path, &mut |n| keep(app, profile, n), &mut |k, d, t| tell(k, d, t)).map_err(onlinex::code);
    tell("", 0, 0);
    keep(app, profile, &n);
    view
}

/// The linked client, unless chat is off or the parents locked the account.
fn open(app: &AppHandle) -> Result<(i64, Client), String> {
    let (profile, c) = onlinex::chat_client(app)?;
    if crate::chatx::parents_lock(&c, profile) { return Err("locked".into()) }
    Ok((profile, c))
}

#[tauri::command(async)]
pub fn online_transfer(app: AppHandle) -> Result<View, String> {
    let (profile, c) = open(&app)?;
    run(&app, &c, profile)
}

#[tauri::command(async)]
pub fn online_transfer_ask(app: AppHandle) -> Result<View, String> {
    let (profile, c) = open(&app)?;
    c.history_ask(None).map_err(onlinex::code)?;
    let mut n = notes(&app, profile, c.device_id());
    (n.off, n.got) = (false, None);
    keep(&app, profile, &n);
    run(&app, &c, profile)
}

#[tauri::command(async)]
pub fn online_transfer_cancel(app: AppHandle) -> Result<View, String> {
    let (profile, c) = open(&app)?;
    let mut n = notes(&app, profile, c.device_id());
    n.off = true;
    keep(&app, profile, &n);
    if let Some(a) = c.history_asks().map_err(onlinex::code)?.into_iter().find(|a| a.device == c.device_id()) {
        c.history_cancel(&a.id).map_err(onlinex::code)?;
    }
    run(&app, &c, profile)
}

/// Yes or no to another device.
#[tauri::command(async)]
pub fn online_transfer_answer(app: AppHandle, id: String, code: String, yes: bool) -> Result<View, String> {
    let (profile, c) = open(&app)?;
    let mut n = notes(&app, profile, c.device_id());
    c.transfer_answer(&mut n, &id, &code, yes).map_err(onlinex::code)?;
    keep(&app, profile, &n);
    run(&app, &c, profile)
}

/// The "they are here now" card was read.
#[tauri::command(async)]
pub fn online_transfer_done(app: AppHandle) -> Result<(), String> {
    let (profile, c) = onlinex::chat_client(&app)?;
    let mut n = notes(&app, profile, c.device_id());
    (n.off, n.got) = (true, None);
    keep(&app, profile, &n);
    Ok(())
}

/// Applies `change` to the kept file, if there is one and it can be read.
fn with_kept(app: &AppHandle, c: &Client, profile: i64, change: impl FnOnce(&mut Kept) -> bool) -> bool {
    let _busy = work();
    let Some(path) = file(app, profile).filter(|p| p.exists()) else { return false };
    let Ok(mut kept) = Kept::load(&path, c) else { return false };
    change(&mut kept) && kept.save(&path, c).is_ok()
}

/// The kept messages of a chat, for the top of its history. Deletes and reactions the server has count for
/// them too, and are written down while the server still has them.
pub(crate) fn brought(app: &AppHandle, c: &Client, profile: i64, conv: &str, server: &[ChatMessage]) -> Vec<Message> {
    let mut out = Vec::new();
    with_kept(app, c, profile, |k| {
        let mut changed = k.heard(server);
        let before = k.chats.get(conv).map_or(0, Vec::len);
        k.trim(too_old());
        changed |= k.chats.get(conv).map_or(0, Vec::len) != before;
        if let Some(list) = k.chats.get(conv) {
            out = list.iter().filter(|m| !server.iter().any(|s| m["id"] == json!(s.id))).filter_map(|m| Message::kept(conv, m)).collect();
        }
        changed
    });
    out
}

pub(crate) fn heard(app: &AppHandle, c: &Client, profile: i64, m: &ChatMessage) {
    with_kept(app, c, profile, |k| k.heard(std::slice::from_ref(m)));
}

/// "Delete" on a kept message. True: it was one of them.
pub(crate) fn forget(app: &AppHandle, c: &Client, profile: i64, id: &str, all: bool) -> bool {
    with_kept(app, c, profile, |k| k.forget(id, all))
}

pub(crate) fn cleared(app: &AppHandle, c: &Client, profile: i64, conv: &str) {
    with_kept(app, c, profile, |k| k.chats.remove(conv).is_some());
}
