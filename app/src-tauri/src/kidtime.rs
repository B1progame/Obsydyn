//! Time codes for children, voice starts and wake-up (beta 27).
//!
//! A parent makes a temporary code (phone page or Settings): X minutes for one game or any game. The
//! child types it on the TV with the controller. Codes are stored only as salted hashes, expire, work
//! once and are rate limited. The time itself is enforced here in the native core: a stored session
//! (so a restart does not reset it) is checked every two seconds, the child gets a warning 5 minutes and
//! 1 minute before, then the game is asked to quit and, if it does not, ended. After that the console
//! is locked until a parent code (the parent PIN) or a new time code.
//!
//! The same session is made by the local API (`POST /play`), which the Siri Shortcut and Home Assistant
//! use, and Wake-on-LAN helpers live here too. Obsydyn never asks for passwords of other services; the
//! codes and the parent PIN are its own.

use super::{err, App, LaunchResult, Shared};
use crate::familyx;
use obsydyn_core::family::Lock;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};

const K_CODES: &str = "kt:codes";
const K_SESSION: &str = "kt:session";
const K_LOCK: &str = "kt:locked";
const K_TRIES: &str = "kt:tries";
/// When a parent last gave a code, a session or a lock.
const K_USED: &str = "kt:used";
/// That long after it, a home still counts as using time codes, also with nothing open.
const USED_FOR: u64 = 90 * 86400;
const K_WOL: &str = "kt:wol_mac";

/// Digits of a time code (the on-screen pad has room for six).
pub const DIGITS: usize = 6;
/// A started voice or code session that never sees its game start is dropped after this.
pub const ARM_WAIT: u64 = 900;
/// Seconds between asking a game to quit and ending it.
pub const KILL_GRACE: u64 = 30;
const MAX_CODES: usize = 20;
const DEFAULT_TTL: u64 = 24 * 3600;

fn unix() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }
fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }
fn same(a: &str, b: &str) -> bool { a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0 }
fn rnd(buf: &mut [u8]) { if getrandom::getrandom(buf).is_err() { let t = unix().to_le_bytes(); for (i, b) in buf.iter_mut().enumerate() { *b = t[i % 8].wrapping_mul(31).wrapping_add(i as u8) } } }

// ---- the code book ----

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Code {
    pub id: String,
    pub salt: String,
    pub hash: String,
    pub minutes: u32,
    pub game: Option<String>,
    pub made: u64,
    pub expires: u64,
}

fn hash_code(salt: &str, code: &str) -> String { hex(&Sha256::digest(format!("{salt}:{code}").as_bytes())) }

/// Six random digits, no modulo bias.
fn random_digits() -> String {
    loop {
        let mut b = [0u8; 4];
        rnd(&mut b);
        let n = u32::from_le_bytes(b);
        if n < 4_294_000_000 { return format!("{:0width$}", n % 1_000_000, width = DIGITS) }
    }
}

/// Adds a code to the book and returns the plain digits (shown once, never stored). Expired codes are dropped first.
pub fn book_add(book: &mut Vec<Code>, now: u64, minutes: u32, game: Option<String>, ttl: u64) -> Result<String, String> {
    book.retain(|c| c.expires > now);
    if book.len() >= MAX_CODES { return Err("There are too many open codes. Remove one first.".into()) }
    let mut plain = random_digits();
    // two open codes never share digits (a child could otherwise get the other one's time)
    while book.iter().any(|c| same(&c.hash, &hash_code(&c.salt, &plain))) { plain = random_digits() }
    let mut s = [0u8; 8]; rnd(&mut s);
    let mut i = [0u8; 4]; rnd(&mut i);
    let salt = hex(&s);
    book.push(Code { id: hex(&i), hash: hash_code(&salt, &plain), salt, minutes: minutes.clamp(1, 480), game, made: now, expires: now + ttl.clamp(300, 7 * 86400) });
    Ok(plain)
}

/// A code used: it is removed from the book (one use) and returned. None for a wrong or expired code.
pub fn book_redeem(book: &mut Vec<Code>, plain: &str, now: u64) -> Option<Code> {
    book.retain(|c| c.expires > now);
    let i = book.iter().position(|c| same(&c.hash, &hash_code(&c.salt, plain)))?;
    Some(book.remove(i))
}

fn load_book(a: &App) -> Vec<Code> { a.store.get_setting(None, K_CODES).ok().flatten().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }
fn save_book(a: &App, b: &[Code]) { let _ = a.store.set_setting(None, K_CODES, &serde_json::to_string(b).unwrap_or_default()); }

// ---- the session: what is allowed right now, and its clock ----

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Session {
    /// one game, or any game
    pub game: Option<String>,
    pub secs: u64,
    pub armed: u64,
    /// set when the game really started: Unix end time
    pub ends: Option<u64>,
    /// 0 nothing said yet, 1 the 5 minute warning, 2 the 1 minute warning
    pub warned: u8,
    pub quit_at: Option<u64>,
    /// "code" or "voice"
    pub how: String,
    /// whose time this is (sessions stored before have none)
    #[serde(default)]
    pub profile: Option<i64>,
}

#[derive(Debug, PartialEq)]
pub enum Act { Nothing, Warn(u64), Quit, Kill, Drop, Lock }

pub fn covers(s: &Session, game: &str) -> bool { s.game.as_deref().map_or(true, |g| g == game) }

/// One look at the clock. `running`: ids of the games that run now. Pure, so it is tested without a window.
pub fn step(s: &mut Session, now: u64, running: &[String]) -> Act {
    let mine = running.iter().filter(|r| covers(s, r)).count();
    let Some(ends) = s.ends else {
        if mine > 0 { s.ends = Some(now + s.secs); return Act::Nothing }
        return if now >= s.armed + ARM_WAIT { Act::Drop } else { Act::Nothing };
    };
    // the clock was set back: the time left never grows past the time given
    let ends = if ends > now + s.secs { s.ends = Some(now + s.secs); now + s.secs } else { ends };
    if now < ends {
        let left = ends - now;
        if left <= 60 {
            if s.warned < 2 { s.warned = 2; return Act::Warn(left) }
        } else if left <= 300 && s.warned < 1 {
            s.warned = 1;
            // a short code does not start with a "5 minutes left"
            if s.secs > 360 { return Act::Warn(left) }
        }
        return Act::Nothing;
    }
    if mine == 0 { return Act::Lock }
    match s.quit_at {
        None => { s.quit_at = Some(now); Act::Quit }
        Some(t) if now >= t + KILL_GRACE => Act::Kill,
        Some(_) => Act::Nothing,
    }
}

fn load_session(a: &App) -> Option<Session> { a.store.get_setting(None, K_SESSION).ok().flatten().filter(|s| !s.is_empty()).and_then(|s| serde_json::from_str(&s).ok()) }
fn save_session(a: &App, s: Option<&Session>) { let _ = a.store.set_setting(None, K_SESSION, &s.map(|s| serde_json::to_string(s).unwrap_or_default()).unwrap_or_default()); }
/// The locks, comma separated: "1" everyone (a parent's lock), "kids" children and guests, "p3" that profile.
fn locks(a: &App) -> Vec<String> { a.store.get_setting(None, K_LOCK).ok().flatten().unwrap_or_default().split(',').filter(|s| !s.is_empty()).map(str::to_string).collect() }
fn save_locks(a: &App, l: &[String]) { let _ = a.store.set_setting(None, K_LOCK, &l.join(",")); }
pub fn is_locked(a: &App) -> bool { !locks(a).is_empty() }
fn set_locked(a: &App, on: bool) { save_locks(a, &if on { vec!["1".to_string()] } else { Vec::new() }); }
pub fn locked_for(a: &App, pid: i64) -> bool { locks(a).iter().any(|l| l == "1" || (l == "kids" && ruled(a, pid)) || *l == format!("p{pid}")) }
/// A session ran out: locked for whose time it was.
fn lock_after(a: &App, owner: Option<i64>) {
    let key = owner.map(|p| format!("p{p}")).unwrap_or_else(|| "kids".into());
    let mut l = locks(a);
    if !l.contains(&key) { l.push(key); save_locks(a, &l) }
}

/// Whom time codes are for: children and guests. In a home without a child profile, every profile.
fn ruled(a: &App, pid: i64) -> bool { a.store.accounts().map_or(true, |acc| !acc.is_adult(pid) || !acc.list.iter().any(|p| p.child)) }
/// The profile a new session belongs to; none when an adult of a home with children started it (then any child).
fn owner(a: &App) -> Option<i64> { familyx::signed(a).filter(|p| ruled(a, *p)) }
/// Does this session count for that profile's games?
fn applies(a: &App, s: &Session, pid: i64) -> bool { s.profile.map_or_else(|| ruled(a, pid), |p| p == pid) }

fn mark_used(a: &App, now: u64) { let _ = a.store.set_setting(None, K_USED, &now.to_string()); }

/// Does this home use time codes: a lock, a running or run-out session, a code in the book, or one of them lately.
pub fn in_use(a: &App, now: u64) -> bool {
    is_locked(a) || load_session(a).is_some() || !load_book(a).is_empty()
        || a.store.get_setting(None, K_USED).ok().flatten().and_then(|v| v.parse::<u64>().ok()).is_some_and(|t| now < t.saturating_add(USED_FOR))
}

/// Gives time: a new session, or more time on the running one of the same scope.
pub fn grant(a: &App, game: Option<String>, secs: u64, how: &str, now: u64, profile: Option<i64>) {
    let mut s = match load_session(a) {
        Some(mut s) if s.game == game && s.profile == profile && s.ends.is_some_and(|e| e > now) => {
            let e = s.ends.unwrap_or(now) + secs;
            s.ends = Some(e); s.secs += secs; s.quit_at = None;
            if e - now > 300 { s.warned = 0 } else if e - now > 60 { s.warned = s.warned.min(1) }
            s
        }
        _ => Session { game, secs, armed: now, how: how.into(), profile, ..Default::default() },
    };
    s.how = how.into();
    save_session(a, Some(&s));
    mark_used(a, now);
    // the code opens its own profile's lock and a parent's lock, not another child's
    let mut l = locks(a);
    l.retain(|x| profile.is_some_and(|p| x.starts_with('p') && *x != format!("p{p}")));
    save_locks(a, &l);
}

/// May this game start now? None: yes. With `parent` (a right parent PIN) a lock or another game's code does not count.
pub fn gate(a: &App, game: &str, title: &str, parent: bool, pid: i64) -> Option<LaunchResult> {
    if parent { return None }
    let now = unix();
    match load_session(a) {
        Some(s) if s.ends.map_or(true, |e| e > now) && applies(a, &s, pid) => {
            if covers(&s, game) { None } else { Some(LaunchResult { ok: false, status: "kid_game", message: format!("This time code is for another game, not {title}.") }) }
        }
        _ if locked_for(a, pid) => Some(LaunchResult { ok: false, status: "kid_locked", message: "The console is locked. Enter a time code, or ask a parent.".into() }),
        _ => None,
    }
}

/// Is a time code running for this game (the daily limit does not count then)?
pub fn active_for(a: &App, game: &str, pid: i64) -> bool { load_session(a).is_some_and(|s| applies(a, &s, pid) && covers(&s, game) && s.ends.map_or(true, |e| e > unix())) }

// ---- redeeming ----

#[derive(Serialize, Default, Debug)]
pub struct Redeemed { pub ok: bool, /// seconds to wait after too many wrong tries
    pub locked: u64, pub left: u32, pub minutes: u32, pub game: Option<String> }

pub fn redeem(a: &App, plain: &str, now: u64) -> Redeemed {
    let mut tries = a.store.get_setting(None, K_TRIES).ok().flatten().map(|s| Lock::parse(&s)).unwrap_or_default();
    if let Some(w) = tries.wait(now) { return Redeemed { locked: w, ..Default::default() } }
    let plain: String = plain.chars().filter(|c| !c.is_whitespace() && *c != '-').collect();
    let mut book = load_book(a);
    let hit = if plain.len() == DIGITS && plain.bytes().all(|b| b.is_ascii_digit()) { book_redeem(&mut book, &plain, now) } else { None };
    match hit {
        Some(c) => {
            save_book(a, &book);
            if tries.fails > 0 { let _ = a.store.set_setting(None, K_TRIES, ""); }
            grant(a, c.game.clone(), c.minutes as u64 * 60, "code", now, owner(a));
            Redeemed { ok: true, minutes: c.minutes, game: c.game, ..Default::default() }
        }
        None => {
            tries.fail(now);
            let _ = a.store.set_setting(None, K_TRIES, &tries.text());
            Redeemed { locked: tries.wait(now).unwrap_or(0), left: 5u32.saturating_sub(tries.fails), ..Default::default() }
        }
    }
}

// ---- what the interface and the phone page see ----

#[derive(Serialize)]
pub struct SessionView { pub game: Option<String>, pub title: String, pub secs: u64, pub left: Option<u64>, pub how: String }
#[derive(Serialize)]
pub struct CodeView { pub id: String, pub minutes: u32, pub game: Option<String>, pub title: String, pub expires: u64 }
#[derive(Serialize)]
pub struct View { pub locked: bool, /// the lock counts for the signed-in profile
    pub here: bool, pub parent: bool, pub session: Option<SessionView>, pub codes: Vec<CodeView>, pub games: Vec<(String, String)>, pub target: bool }

fn title_of(a: &App, id: &str) -> String { a.store.get_game(&obsydyn_core::GameId(id.to_string())).ok().flatten().map(|g| g.title).unwrap_or_else(|| id.to_string()) }

pub fn view(a: &App, with_games: bool) -> View {
    let now = unix();
    let session = load_session(a).map(|s| SessionView { title: s.game.as_deref().map(|g| title_of(a, g)).unwrap_or_default(), left: s.ends.map(|e| e.saturating_sub(now)), game: s.game, secs: s.secs, how: s.how });
    let codes = load_book(a).into_iter().filter(|c| c.expires > now).map(|c| CodeView { title: c.game.as_deref().map(|g| title_of(a, g)).unwrap_or_default(), id: c.id, minutes: c.minutes, game: c.game, expires: c.expires }).collect();
    let games = if with_games { a.store.list_games().unwrap_or_default().into_iter().filter(|g| g.installed).take(300).map(|g| (g.id.0, g.title)).collect() } else { Vec::new() };
    View { locked: is_locked(a), here: familyx::signed(a).map_or_else(|| is_locked(a), |p| locked_for(a, p)), parent: familyx::has_parent(a), session, codes, games, target: !a.store.get_setting(None, K_WOL).ok().flatten().unwrap_or_default().is_empty() }
}

#[derive(Serialize, Default)]
pub struct Made { pub ok: bool, pub locked: u64, pub left: u32, pub code: String, pub error: String }

fn parent_check(a: &App, pin: Option<&str>) -> Result<(), Made> {
    if !familyx::has_parent(a) { return Err(Made { error: "A parent PIN is needed first. Set one in Settings, Family.".into(), ..Default::default() }) }
    let r = familyx::parent_verify(a, pin);
    if r.ok { Ok(()) } else { Err(Made { locked: r.locked, left: r.left, ..Default::default() }) }
}

fn make(a: &App, minutes: u32, game: Option<String>, ttl_min: u32) -> Made {
    if let Some(g) = &game { if a.store.get_game(&obsydyn_core::GameId(g.clone())).ok().flatten().is_none() { return Made { error: "That game is not in the library.".into(), ..Default::default() } } }
    let mut book = load_book(a);
    match book_add(&mut book, unix(), minutes, game, if ttl_min == 0 { DEFAULT_TTL } else { ttl_min as u64 * 60 }) {
        Ok(code) => { save_book(a, &book); mark_used(a, unix()); Made { ok: true, code, ..Default::default() } }
        Err(e) => Made { error: e, ..Default::default() },
    }
}

// ---- Tauri commands ----

#[tauri::command(async)]
pub fn kt_state(app: Shared, games: Option<bool>) -> Result<View, String> { Ok(view(&*app.lock().map_err(err)?, games.unwrap_or(false))) }

#[tauri::command(async)]
pub fn kt_create(app: Shared, minutes: u32, game: Option<String>, ttl_min: u32, pin: Option<String>) -> Result<Made, String> {
    let a = app.lock().map_err(err)?;
    if let Err(m) = parent_check(&a, pin.as_deref()) { return Ok(m) }
    Ok(make(&a, minutes, game, ttl_min))
}

#[tauri::command(async)]
pub fn kt_revoke(app: Shared, id: String, pin: Option<String>) -> Result<Made, String> {
    let a = app.lock().map_err(err)?;
    if let Err(m) = parent_check(&a, pin.as_deref()) { return Ok(m) }
    let mut b = load_book(&a);
    b.retain(|c| c.id != id);
    save_book(&a, &b);
    Ok(Made { ok: true, ..Default::default() })
}

/// The child types a code. No PIN: the code is the permission.
#[tauri::command(async)]
pub fn kt_redeem(app: Shared, h: AppHandle, code: String) -> Result<Redeemed, String> {
    let r = redeem(&*app.lock().map_err(err)?, &code, unix());
    if r.ok { let _ = h.emit("kt-state", ()); }
    Ok(r)
}

/// A parent opens the lock (and ends a running session), or ends only the session.
#[tauri::command(async)]
pub fn kt_unlock(app: Shared, h: AppHandle, pin: Option<String>, keep_lock: Option<bool>) -> Result<Made, String> {
    let a = app.lock().map_err(err)?;
    if let Err(m) = parent_check(&a, pin.as_deref()) { return Ok(m) }
    save_session(&a, None);
    set_locked(&a, keep_lock.unwrap_or(false));
    let _ = h.emit("kt-state", ());
    Ok(Made { ok: true, ..Default::default() })
}

/// A parent locks the console now: games are refused until a time code or the parent PIN.
#[tauri::command(async)]
pub fn kt_lock(app: Shared, h: AppHandle, pin: Option<String>) -> Result<Made, String> {
    let a = app.lock().map_err(err)?;
    if let Err(m) = parent_check(&a, pin.as_deref()) { return Ok(m) }
    set_locked(&a, true);
    mark_used(&a, unix());
    let _ = h.emit("kt-state", ());
    Ok(Made { ok: true, ..Default::default() })
}

// ---- the clock (every two seconds) ----

pub fn start(h: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_secs(2));
        tick(&h);
    });
}

fn tick(h: &AppHandle) {
    let st = h.state::<Mutex<App>>();
    let Ok(mut a) = crate::hangdiag::lock_app(&st, "kidtime tick") else { return };
    let Some(mut s) = load_session(&a) else { return };
    let before = s.clone();
    let now = unix();
    // only the games of whose time it is
    let mine: std::collections::HashSet<String> = a.runs.iter().filter(|(_, r)| applies(&a, &s, r.profile.0)).map(|(k, _)| k.clone()).collect();
    let mut running: Vec<String> = a.runs.iter().filter(|(k, r)| mine.contains(*k) && !r.handle.starting()).map(|(k, _)| k.clone()).collect();
    // a time code for any game also covers Obsydyn's browser and a child's programs. A program only starts the clock:
    // it is never ended, so it must not hold back the lock when the time is over
    let ended = s.ends.is_some_and(|e| now >= e);
    let web = s.game.is_none() && familyx::signed(&a).is_some_and(|p| applies(&a, &s, p) && if ended { crate::web::is_open(h) } else { crate::timeup::in_use(h, &a, p) });
    if web { running.push(crate::timeup::WEB.into()) }
    let act = step(&mut s, now, &running);
    let mut changed = false;
    match act {
        Act::Nothing => {}
        Act::Warn(left) => { let _ = h.emit("kt-warn", left); }
        Act::Quit | Act::Kill => {
            if web { crate::web::close(h) }
            for (k, r) in a.runs.iter_mut() { if mine.contains(k) && covers(&s, k) { if act == Act::Kill { let _ = r.handle.force_kill(); } else { let _ = r.handle.request_quit(); } } }
        }
        Act::Drop => { save_session(&a, None); changed = true; }
        Act::Lock => {
            save_session(&a, None);
            // without a parent PIN nobody could open the lock again: then the game just ended
            if familyx::has_parent(&a) { lock_after(&a, s.profile); }
            changed = true;
        }
    }
    if s != before && !matches!(act, Act::Drop | Act::Lock) { save_session(&a, Some(&s)); changed = true; }
    drop(a);
    if changed { let _ = h.emit("kt-state", ()); }
}

// ---- the local API: voice and automation ----

pub fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'%' if s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()).is_some() => { out.push(u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap_or(b'%')); i += 3 }
            b'+' => { out.push(b' '); i += 1 }
            c => { out.push(c); i += 1 }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub enum Found { One(String), None, Many(Vec<String>) }

/// A spoken name to a game: the id, the exact title, else the one title that contains it (ignoring case).
pub fn resolve_game(games: &[(String, String)], q: &str) -> Found {
    let q = q.trim();
    if let Some(g) = games.iter().find(|g| g.0 == q) { return Found::One(g.0.clone()) }
    let ql = q.to_lowercase();
    if ql.is_empty() { return Found::None }
    let exact: Vec<_> = games.iter().filter(|g| g.1.to_lowercase() == ql).collect();
    if exact.len() == 1 { return Found::One(exact[0].0.clone()) }
    let part: Vec<_> = games.iter().filter(|g| g.1.to_lowercase().contains(&ql)).collect();
    match part.len() { 0 => Found::None, 1 => Found::One(part[0].0.clone()), _ => Found::Many(part.iter().take(5).map(|g| g.1.clone()).collect()) }
}

/// `POST /play/<game>?minutes=20` (or `?game=`): time for a game, then the game starts.
pub fn api_play(app: &AppHandle, query: &str, minutes: u64) -> (u16, Value) {
    let st = app.state::<Mutex<App>>();
    let Ok(a) = st.lock() else { return (500, json!({"error": "busy"})) };
    if is_locked(&a) { return (403, json!({"error": "The console is locked. A parent has to unlock it first."})) }
    let games: Vec<(String, String)> = a.store.list_games().unwrap_or_default().into_iter().filter(|g| g.installed).map(|g| (g.id.0, g.title)).collect();
    let id = match resolve_game(&games, query) {
        Found::One(id) => id,
        Found::None => return (404, json!({"error": "no such game"})),
        Found::Many(l) => return (409, json!({"error": "more than one game fits", "games": l})),
    };
    let minutes = minutes.clamp(1, 480);
    grant(&a, Some(id.clone()), minutes * 60, "voice", unix(), owner(&a));
    let title = games.iter().find(|g| g.0 == id).map(|g| g.1.clone()).unwrap_or_default();
    drop(a);
    let _ = app.emit("kt-state", ());
    let _ = app.emit("api-start", id.clone());
    (200, json!({"ok": true, "game": id, "title": title, "minutes": minutes}))
}

/// `POST /stop`: the running time ends and the game is asked to close. No lock (that is for time running out).
pub fn api_stop(app: &AppHandle) -> (u16, Value) {
    let st = app.state::<Mutex<App>>();
    let Ok(mut a) = st.lock() else { return (500, json!({"error": "busy"})) };
    // the session is dropped, not run out: an ended one would lock the console
    if let Some(s) = load_session(&a) {
        let mine: Vec<String> = a.runs.iter().filter(|(k, r)| covers(&s, k) && applies(&a, &s, r.profile.0)).map(|(k, _)| k.clone()).collect();
        for k in mine { if let Some(r) = a.runs.get_mut(&k) { let _ = r.handle.request_quit(); } }
        save_session(&a, None);
        let _ = app.emit("kt-state", ());
    } else {
        for r in a.runs.values_mut() { let _ = r.handle.request_quit(); }
    }
    (200, json!({"ok": true}))
}

pub fn api_state(app: &AppHandle) -> (u16, Value) {
    let st = app.state::<Mutex<App>>();
    let Ok(a) = st.lock() else { return (500, json!({"error": "busy"})) };
    (200, serde_json::to_value(view(&a, false)).unwrap_or_default())
}

pub fn api_wake(app: &AppHandle) -> (u16, Value) {
    let st = app.state::<Mutex<App>>();
    let mac = st.lock().ok().and_then(|a| a.store.get_setting(None, K_WOL).ok().flatten()).unwrap_or_default();
    match parse_mac(&mac) { Some(m) => match wol_send(&m) { Ok(()) => (200, json!({"ok": true})), Err(e) => (500, json!({"error": e})) }, None => (400, json!({"error": "no PC address saved to wake"})) }
}

// ---- the phone page: a parent who joined (with the PIN) can make codes ----

pub fn is_parent(app: &AppHandle, account: Option<i64>) -> bool {
    let st = app.state::<Mutex<App>>();
    let Ok(a) = st.lock() else { return false };
    account.is_some_and(|x| familyx::is_parent_account(&a, x))
}

/// One message of the phone page, answered with `{t:"kc", ...}`.
pub fn phone(app: &AppHandle, account: Option<i64>, m: &Value) -> Value {
    if !is_parent(app, account) { return json!({"t": "kc", "error": "Only the family manager can make time codes."}) }
    let st = app.state::<Mutex<App>>();
    let Ok(a) = st.lock() else { return json!({"t": "kc", "error": "busy"}) };
    let mut code = String::new();
    let mut error = String::new();
    match m["t"].as_str().unwrap_or("") {
        "kc_new" => {
            let game = m["game"].as_str().filter(|g| !g.is_empty()).map(String::from);
            let r = make(&a, m["minutes"].as_u64().unwrap_or(30) as u32, game, m["ttl"].as_u64().unwrap_or(0) as u32);
            code = r.code; error = r.error;
        }
        "kc_revoke" => { let id = m["id"].as_str().unwrap_or(""); let mut b = load_book(&a); b.retain(|c| c.id != id); save_book(&a, &b); }
        "kc_unlock" => { save_session(&a, None); set_locked(&a, false); }
        "kc_lock" => { set_locked(&a, true); }
        "kc_end" => { if let Some(mut s) = load_session(&a) { s.ends = Some(unix()); s.quit_at = None; save_session(&a, Some(&s)); } }
        "kc_wake" => {
            let mac = a.store.get_setting(None, K_WOL).ok().flatten().unwrap_or_default();
            match parse_mac(&mac).map(|x| wol_send(&x)) { Some(Ok(())) => {}, Some(Err(e)) => error = e, None => error = "No PC address saved to wake.".into() }
        }
        _ => {}
    }
    let v = view(&a, m["t"] == "kc_state");
    drop(a);
    if m["t"] != "kc_state" { let _ = app.emit("kt-state", ()); }
    json!({"t": "kc", "view": v, "code": code, "error": error})
}

// ---- Wake-on-LAN ----

pub fn parse_mac(s: &str) -> Option<[u8; 6]> {
    let h: Vec<u8> = s.bytes().filter(|b| b.is_ascii_hexdigit()).collect();
    if h.len() != 12 || s.chars().any(|c| !(c.is_ascii_hexdigit() || c == ':' || c == '-' || c == '.' || c == ' ')) { return None }
    let mut out = [0u8; 6];
    for i in 0..6 { out[i] = u8::from_str_radix(std::str::from_utf8(&h[i * 2..i * 2 + 2]).ok()?, 16).ok()? }
    Some(out)
}

/// The magic packet: six 0xFF bytes, then the address 16 times.
pub fn wol_packet(mac: &[u8; 6]) -> Vec<u8> {
    let mut p = vec![0xFFu8; 6];
    for _ in 0..16 { p.extend_from_slice(mac) }
    p
}

pub fn wol_send(mac: &[u8; 6]) -> Result<(), String> {
    let sock = std::net::UdpSocket::bind("0.0.0.0:0").map_err(err)?;
    sock.set_broadcast(true).map_err(err)?;
    let p = wol_packet(mac);
    let mut sent = false;
    let mut targets = vec!["255.255.255.255".to_string()];
    // the broadcast address of this network too (some routers drop the global one)
    if let Ok(s) = std::net::UdpSocket::bind("0.0.0.0:0") { if s.connect("8.8.8.8:80").is_ok() { if let Ok(std::net::SocketAddr::V4(a)) = s.local_addr() { let o = a.ip().octets(); targets.push(format!("{}.{}.{}.255", o[0], o[1], o[2])) } } }
    for t in targets { for port in [9u16, 7] { if sock.send_to(&p, (t.as_str(), port)).is_ok() { sent = true } } }
    if sent { Ok(()) } else { Err("The wake-up packet could not be sent.".into()) }
}

#[derive(Serialize, Default, Clone)]
pub struct Nic { pub name: String, pub mac: String, pub desc: String, pub wifi: bool, /// "Wake on magic packet" is on (None: not known)
    pub magic: Option<bool> }

#[derive(Serialize, Default)]
pub struct WakeInfo { pub windows: bool, pub nics: Vec<Nic>, /// Bluetooth devices that may wake this PC now
    pub bt_armed: Vec<String>, /// Bluetooth devices whose wake option the user can switch on
    pub bt_programmable: Vec<String>, pub target: String }

fn run_text(cmd: &mut std::process::Command) -> String {
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; cmd.creation_flags(0x0800_0000); }
    cmd.output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default()
}

fn bt_like(l: &str) -> bool { let l = l.to_lowercase(); l.contains("bluetooth") || l.contains("wireless controller") || l.contains("dualsense") || l.contains("dualshock") }

pub fn nics_from_lines(text: &str) -> Vec<Nic> {
    text.lines().filter_map(|l| {
        let p: Vec<&str> = l.trim().split('|').collect();
        if p.len() < 3 || parse_mac(p[1]).is_none() { return None }
        let wifi = { let x = format!("{} {}", p[0], p[2]).to_lowercase(); x.contains("wi-fi") || x.contains("wifi") || x.contains("wlan") || x.contains("wireless") };
        let magic = p.get(3).and_then(|m| match m.trim().to_lowercase().as_str() { "enabled" | "true" | "g" => Some(true), "disabled" | "false" | "d" => Some(false), _ => None });
        Some(Nic { name: p[0].to_string(), mac: p[1].replace('-', ":").to_lowercase(), desc: p[2].to_string(), wifi, magic })
    }).collect()
}

fn wake_info(a: &App) -> WakeInfo {
    let mut w = WakeInfo { windows: cfg!(windows), target: a.store.get_setting(None, K_WOL).ok().flatten().unwrap_or_default(), ..Default::default() };
    #[cfg(windows)]
    {
        let script = "Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object { $m = (Get-NetAdapterPowerManagement -Name $_.Name -ErrorAction SilentlyContinue).WakeOnMagicPacket; $_.Name + '|' + $_.MacAddress + '|' + $_.InterfaceDescription + '|' + $m }";
        w.nics = nics_from_lines(&run_text(std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", script])));
        let q = |what: &str| run_text(std::process::Command::new("powercfg").args(["/devicequery", what])).lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty() && !l.eq_ignore_ascii_case("NONE") && bt_like(l)).collect::<Vec<_>>();
        w.bt_armed = q("wake_armed");
        w.bt_programmable = q("wake_programmable");
    }
    #[cfg(not(windows))]
    {
        if let Ok(rd) = std::fs::read_dir("/sys/class/net") {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                if n == "lo" || !e.path().join("device").exists() { continue }
                let mac = std::fs::read_to_string(e.path().join("address")).unwrap_or_default().trim().to_string();
                let up = std::fs::read_to_string(e.path().join("operstate")).unwrap_or_default().trim() == "up";
                if !up || parse_mac(&mac).is_none() { continue }
                let eth = run_text(obsydyn_core::host::command("ethtool").arg(&n));
                let magic = eth.lines().find_map(|l| l.trim().strip_prefix("Wake-on:")).map(|v| v.contains('g'));
                w.nics.push(Nic { wifi: e.path().join("wireless").exists(), name: n.clone(), mac, desc: n, magic });
            }
        }
    }
    w
}

#[tauri::command(async)]
pub fn kt_wake_info(app: Shared) -> Result<WakeInfo, String> { Ok(wake_info(&*app.lock().map_err(err)?)) }

/// The address a second Obsydyn (the one that stays on) wakes with `POST /wake` and the phone page's Wake button.
#[tauri::command(async)]
pub fn kt_wake_target(app: Shared, mac: String) -> Result<bool, String> {
    let a = app.lock().map_err(err)?;
    if mac.trim().is_empty() { a.store.set_setting(None, K_WOL, "").map_err(err)?; return Ok(true) }
    let Some(m) = parse_mac(&mac) else { return Ok(false) };
    a.store.set_setting(None, K_WOL, &m.iter().map(|b| format!("{b:02x}")).collect::<Vec<_>>().join(":")).map_err(err)?;
    Ok(true)
}

#[tauri::command(async)]
pub fn kt_wake_send(app: Shared, mac: Option<String>) -> Result<(), String> {
    let saved = app.lock().map_err(err)?.store.get_setting(None, K_WOL).ok().flatten().unwrap_or_default();
    let m = parse_mac(&mac.unwrap_or(saved)).ok_or("No PC address to wake")?;
    wol_send(&m)
}

/// Opens Windows Device Manager so the person can switch "Allow this device to wake the computer" on
/// themselves. Obsydyn changes nothing there.
#[tauri::command(async)]
pub fn kt_open_devmgr() -> Result<(), String> {
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; std::process::Command::new("cmd").args(["/C", "start", "", "devmgmt.msc"]).creation_flags(0x0800_0000).spawn().map_err(err)?; Ok(()) }
    #[cfg(not(windows))]
    { Err("Device Manager is a Windows tool".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use obsydyn_core::store::Store;
    use obsydyn_core::{Game, Profile, Source};

    fn app() -> App {
        let store = Store::open_memory().unwrap();
        store.add_profile(&Profile::full("Ben")).unwrap();
        let mut g = Game::new(Source::Steam, "1", "Space Game"); g.installed = true;
        store.upsert_game(&g).unwrap();
        let mut g2 = Game::new(Source::Steam, "2", "Race Game"); g2.installed = true;
        store.upsert_game(&g2).unwrap();
        App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 }
    }

    #[test]
    fn a_clock_set_back_gives_no_more_time_than_was_given() {
        let mut s = Session { secs: 600, ends: Some(10_600), ..Default::default() };
        assert_eq!(step(&mut s, 2_000, &["a".to_string()]), Act::Nothing);
        assert_eq!(s.ends, Some(2_600));
    }

    #[test]
    fn codes_are_six_digits_hashed_single_use_and_expire() {
        let mut b = Vec::new();
        let c = book_add(&mut b, 1000, 30, None, 3600).unwrap();
        assert_eq!(c.len(), DIGITS);
        assert!(c.bytes().all(|x| x.is_ascii_digit()));
        // only the hash is kept
        let stored = serde_json::to_string(&b).unwrap();
        assert!(!stored.contains(&format!("\"{c}\"")) && !stored.contains(&format!(":{c}")));
        assert_ne!(b[0].hash, c);
        // a wrong code does nothing, the right one works once
        assert!(book_redeem(&mut b, "000000x", 1001).is_none());
        let got = book_redeem(&mut b, &c, 1002).unwrap();
        assert_eq!(got.minutes, 30);
        assert!(book_redeem(&mut b, &c, 1003).is_none());
        // expired
        let c2 = book_add(&mut b, 1000, 15, None, 600).unwrap();
        assert!(book_redeem(&mut b, &c2, 1000 + 601).is_none());
        // many codes never share digits
        let mut b = Vec::new();
        let all: Vec<String> = (0..MAX_CODES).map(|_| book_add(&mut b, 5, 5, None, 3600).unwrap()).collect();
        assert_eq!(all.iter().collect::<std::collections::HashSet<_>>().len(), MAX_CODES);
        assert!(book_add(&mut b, 5, 5, None, 3600).is_err());
    }

    #[test]
    fn redeeming_starts_a_session_and_five_wrong_tries_lock() {
        let a = app();
        let mut book = Vec::new();
        let good = book_add(&mut book, 100, 20, Some("steam:1".into()), 3600).unwrap();
        save_book(&a, &book);
        set_locked(&a, true);
        for _ in 0..5 { assert!(!redeem(&a, "12345a", 110).ok) }
        // the right code is refused while locked out
        let r = redeem(&a, &good, 111);
        assert!(!r.ok && r.locked > 0);
        // after the wait it works, opens the lock and sets the session
        let r = redeem(&a, &good, 111 + 60);
        assert!(r.ok && r.minutes == 20 && r.game.as_deref() == Some("steam:1"));
        assert!(!is_locked(&a));
        let s = load_session(&a).unwrap();
        assert_eq!((s.secs, s.ends), (1200, None));
        assert!(redeem(&a, &good, 111 + 120).locked == 0 && !redeem(&a, &good, 111 + 121).ok);
    }

    #[test]
    fn the_clock_warns_quits_kills_and_locks() {
        let mut s = Session { game: Some("steam:1".into()), secs: 600, armed: 1000, ..Default::default() };
        let run = vec!["steam:1".to_string()];
        // not started yet: nothing happens
        assert_eq!(step(&mut s, 1010, &[]), Act::Nothing);
        assert_eq!(s.ends, None);
        // another game does not start the clock
        assert_eq!(step(&mut s, 1020, &["steam:2".to_string()]), Act::Nothing);
        assert_eq!(s.ends, None);
        // the game starts: the clock starts
        assert_eq!(step(&mut s, 1100, &run), Act::Nothing);
        assert_eq!(s.ends, Some(1700));
        assert_eq!(step(&mut s, 1300, &run), Act::Nothing);
        // 5 minutes before: one warning, not two
        assert_eq!(step(&mut s, 1400, &run), Act::Warn(300));
        assert_eq!(step(&mut s, 1402, &run), Act::Nothing);
        assert_eq!(step(&mut s, 1640, &run), Act::Warn(60));
        assert_eq!(step(&mut s, 1650, &run), Act::Nothing);
        // the time is up: asked to quit once, ended after the grace, locked when it is gone
        assert_eq!(step(&mut s, 1700, &run), Act::Quit);
        assert_eq!(step(&mut s, 1710, &run), Act::Nothing);
        assert_eq!(step(&mut s, 1700 + KILL_GRACE, &run), Act::Kill);
        assert_eq!(step(&mut s, 1735, &[]), Act::Lock);
    }

    #[test]
    fn a_short_code_has_no_five_minute_warning_and_an_unused_one_is_dropped() {
        let mut s = Session { game: None, secs: 240, armed: 0, ..Default::default() };
        step(&mut s, 10, &["x".to_string()]);
        assert_eq!(step(&mut s, 20, &["x".to_string()]), Act::Nothing);
        assert_eq!(step(&mut s, 10 + 200, &["x".to_string()]), Act::Warn(40));
        let mut u = Session { game: None, secs: 600, armed: 100, ..Default::default() };
        assert_eq!(step(&mut u, 100 + ARM_WAIT - 1, &[]), Act::Nothing);
        assert_eq!(step(&mut u, 100 + ARM_WAIT, &[]), Act::Drop);
    }

    #[test]
    fn the_session_survives_a_restart() {
        let a = app();
        grant(&a, Some("steam:1".into()), 600, "voice", 1000, None);
        let mut s = load_session(&a).unwrap();
        assert_eq!(step(&mut s, 1100, &["steam:1".to_string()]), Act::Nothing);
        save_session(&a, Some(&s));
        // "restart": read everything again from the store; the end time is absolute
        let s2 = load_session(&a).unwrap();
        assert_eq!(s2.ends, Some(1700));
        let mut s2 = s2;
        // the app was closed while the time ran out and the game is gone: the lock follows
        assert_eq!(step(&mut s2, 5000, &[]), Act::Lock);
    }

    #[test]
    fn the_gate_locks_and_keeps_a_code_to_its_game() {
        let a = app();
        assert!(gate(&a, "steam:1", "Space Game", false, 1).is_none());
        grant(&a, Some("steam:1".into()), 600, "code", unix(), None);
        assert!(gate(&a, "steam:1", "Space Game", false, 1).is_none());
        assert_eq!(gate(&a, "steam:2", "Race Game", false, 1).unwrap().status, "kid_game");
        assert!(gate(&a, "steam:2", "Race Game", true, 1).is_none());
        assert!(active_for(&a, "steam:1", 1) && !active_for(&a, "steam:2", 1));
        save_session(&a, None);
        set_locked(&a, true);
        assert_eq!(gate(&a, "steam:1", "Space Game", false, 1).unwrap().status, "kid_locked");
        assert!(gate(&a, "steam:1", "Space Game", true, 1).is_none());
        // more time on the same scope adds up and resets the warnings
        set_locked(&a, false);
        grant(&a, None, 600, "code", 1000, None);
        let mut s = load_session(&a).unwrap(); s.ends = Some(u64::MAX / 2); save_session(&a, Some(&s));
        grant(&a, None, 300, "code", 1000, None);
        assert_eq!(load_session(&a).unwrap().secs, 900);
    }

    #[test]
    fn a_session_and_its_lock_count_for_its_profile_only() {
        let a = app();
        let ids = |n: &str| a.store.add_profile(&Profile::full(n)).unwrap().0;
        let (kid, other) = (ids("Leo"), ids("Mia"));
        for k in [kid, other] { a.store.set_setting(Some(&obsydyn_core::ProfileId(k)), "child", "true").unwrap(); }
        grant(&a, Some("steam:1".into()), 600, "code", unix(), Some(kid));
        assert!(active_for(&a, "steam:1", kid) && !active_for(&a, "steam:1", other) && !active_for(&a, "steam:1", 1));
        assert_eq!(gate(&a, "steam:2", "Race Game", false, kid).unwrap().status, "kid_game");
        assert!(gate(&a, "steam:2", "Race Game", false, other).is_none() && gate(&a, "steam:2", "Race Game", false, 1).is_none());
        lock_after(&a, Some(kid));
        lock_after(&a, Some(other));
        assert!(locked_for(&a, kid) && locked_for(&a, other) && !locked_for(&a, 1));
        grant(&a, None, 600, "code", unix(), Some(other));
        assert!(locked_for(&a, kid) && !locked_for(&a, other), "a code opens its own lock only");
    }

    #[test]
    fn a_session_stored_before_has_no_profile_and_never_counts_for_an_adult_beside_a_child() {
        let a = app();
        let kid = a.store.add_profile(&Profile::full("Leo")).unwrap().0;
        let old = format!(r#"{{"game":"steam:1","secs":600,"armed":{},"ends":null,"warned":0,"quit_at":null,"how":"code"}}"#, unix());
        a.store.set_setting(None, K_SESSION, &old).unwrap();
        assert_eq!(load_session(&a).unwrap().profile, None);
        assert!(active_for(&a, "steam:1", 1) && active_for(&a, "steam:1", kid), "no child profile: everyone, as before");
        a.store.set_setting(Some(&obsydyn_core::ProfileId(kid)), "child", "true").unwrap();
        assert!(active_for(&a, "steam:1", kid) && !active_for(&a, "steam:1", 1));
    }

    #[test]
    fn spoken_names_find_their_game() {
        let g = vec![("steam:1".to_string(), "Space Game".to_string()), ("steam:2".to_string(), "Race Game".to_string()), ("steam:3".to_string(), "Space Race 2".to_string())];
        assert!(matches!(resolve_game(&g, "steam:2"), Found::One(x) if x == "steam:2"));
        assert!(matches!(resolve_game(&g, "space game"), Found::One(x) if x == "steam:1"));
        assert!(matches!(resolve_game(&g, "race game"), Found::One(x) if x == "steam:2"));
        assert!(matches!(resolve_game(&g, "space"), Found::Many(l) if l.len() == 2));
        assert!(matches!(resolve_game(&g, "zelda"), Found::None));
        assert!(matches!(resolve_game(&g, " "), Found::None));
        assert_eq!(percent_decode("Space%20Game+2%3A"), "Space Game 2:");
        assert_eq!(percent_decode("100%"), "100%");
    }

    #[test]
    fn the_wake_packet_and_addresses() {
        let m = parse_mac("AA-bb:cc.dd ee ff").unwrap();
        assert_eq!(m, [0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
        assert!(parse_mac("aa:bb:cc").is_none() && parse_mac("zz:bb:cc:dd:ee:ff").is_none());
        let p = wol_packet(&m);
        assert_eq!(p.len(), 102);
        assert!(p[..6].iter().all(|b| *b == 0xff) && p[6..12] == m && p[96..] == m);
        let n = nics_from_lines("Ethernet|AA-BB-CC-DD-EE-FF|Realtek PCIe GbE|Enabled\nWi-Fi|11-22-33-44-55-66|Intel Wi-Fi 6|Disabled\nbroken line\n");
        assert_eq!(n.len(), 2);
        assert_eq!((n[0].magic, n[0].wifi, n[0].mac.as_str()), (Some(true), false, "aa:bb:cc:dd:ee:ff"));
        assert_eq!((n[1].magic, n[1].wifi), (Some(false), true));
    }
}
