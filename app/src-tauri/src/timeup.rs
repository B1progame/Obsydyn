//! The family's time rules for what is not a game: Obsydyn's browser (and YouTube) and the programs a child
//! started from the Apps tab. The browser is refused and closed like a game; a program is never ended (unsaved
//! work): the child is warned, then the time-up screen comes to the front. Time codes end in kidtime.rs.

use super::{err, familyx, kidtime, web, App};
use obsydyn_core::family::{self, Local};
use obsydyn_core::ProfileId;
use serde_json::json;
use std::collections::BTreeSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// What a time code for any game counts this as.
pub const WEB: &str = "web";
/// The last answer of the server about the profile's online lock, for when it can not be asked.
const SEEN: &str = "online_lock_seen";

/// Children who started a program from the Apps tab since Obsydyn started.
static STARTED: Mutex<BTreeSet<i64>> = Mutex::new(BTreeSet::new());

pub fn started(pid: i64) { if let Ok(mut s) = STARTED.lock() { s.insert(pid); } }

/// Is the browser open, or a child's own program in front?
pub fn in_use(h: &AppHandle, a: &App, pid: i64) -> bool { web::is_open(h) || (familyx::is_young(a, pid) && crate::appsx::child_in_front(a, pid)) }

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Why { Locked, Code, Bedtime, Limit, Online }

impl Why {
    fn name(self) -> &'static str { match self { Why::Locked => "locked", Why::Code => "code", Why::Bedtime => "bedtime", Why::Limit => "limit", Why::Online => "online" } }
    fn message(self) -> &'static str {
        match self {
            Why::Locked => "The console is locked. Enter a time code, or ask a parent.",
            Why::Code => "This time code is for one game. The browser stays closed.",
            Why::Bedtime => "It is past bedtime. The browser stays closed.",
            Why::Limit => "The time for today is used up. A parent can add time.",
            Why::Online => "A parent has locked this account. The browser stays closed.",
        }
    }
}

/// Seconds left by each rule of the profile; `None`: that rule does not count now.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Time { pub limit: Option<i64>, pub bed: Option<i64>, pub warn_only: bool }

fn times(a: &App, pid: i64, t: &Local, now: u64) -> Time {
    let id = ProfileId(pid);
    let s = a.store.all_settings(Some(&id)).unwrap_or_default();
    let r = familyx::rules_at(&s, t);
    let (used, bonus) = a.store.daily(&id, t.day).unwrap_or((0, 0));
    let bed_ok = s.get("bed_ok").and_then(|v| v.parse::<u64>().ok()).is_some_and(|u| u >= now);
    Time {
        // a running time code replaces the daily limit, as for games
        limit: r.limit_secs.filter(|_| !kidtime::active_for(a, WEB, pid)).map(|l| (l + bonus) as i64 - used as i64),
        bed: r.bed.filter(|_| !bed_ok).map(|(b, w)| family::bed_left(b, w, t.minutes) as i64 * 60),
        warn_only: r.mode == "warn",
    }
}

fn lock_of(a: &App, pid: i64) -> Option<Why> {
    kidtime::gate(a, WEB, "", false, pid).map(|r| if r.status == "kid_game" { Why::Code } else { Why::Locked })
}

/// May the browser be opened? The same rules as a game start: after bedtime never, over the limit unless it only warns.
pub fn refusal(lock: Option<Why>, t: &Time) -> Option<Why> {
    lock.or_else(|| t.bed.is_some_and(|l| l <= 0).then_some(Why::Bedtime))
        .or_else(|| (!t.warn_only && t.limit.is_some_and(|l| l <= 0)).then_some(Why::Limit))
}

/// 0: nothing to say, 1: the early warning, 2: one minute, 3: over.
fn stage_of(left: i64, early: i64) -> u8 { if left <= 0 { 3 } else if left <= 60 { 2 } else if left <= early { 1 } else { 0 } }

/// The most urgent rule: bedtime warns ten minutes before, the daily limit five, like for games.
pub fn stage(t: &Time) -> (u8, Why, i64) {
    let bed = t.bed.map(|l| (stage_of(l, 600), Why::Bedtime, l));
    let limit = t.limit.map(|l| (stage_of(l, 300), Why::Limit, l));
    [bed, limit].into_iter().flatten().max_by_key(|x| x.0).unwrap_or((0, Why::Limit, 0))
}

/// Is a stored online lock (`""` none, else when it opens in Unix milliseconds, 0 = by a parent) still on?
fn held(seen: &str, now_ms: i64) -> bool { seen.parse::<i64>().is_ok_and(|t| t == 0 || t > now_ms) }

/// Asks the server about a child's linked account; without an answer the last one holds. Never under the app's lock.
fn online_held(h: &AppHandle) -> bool {
    let (id, stored) = {
        let st = h.state::<Mutex<App>>();
        let Ok(a) = st.lock() else { return false };
        let Some(pid) = familyx::signed(&a) else { return false };
        let id = ProfileId(pid);
        let get = |k: &str| a.store.get_setting(Some(&id), k).ok().flatten().unwrap_or_default();
        if !familyx::is_young(&a, pid) || get("online_linked") != "1" { return false }
        let stored = get(SEEN);
        (id, stored)
    };
    let seen = match crate::onlinex::linked(h).ok().and_then(|(_, c)| c.lock_state().ok()) {
        Some(l) => {
            let v = if l.locked { l.opens_at.to_string() } else { String::new() };
            if let Ok(a) = h.state::<Mutex<App>>().lock() { let _ = a.store.set_setting(Some(&id), SEEN, &v); }
            v
        }
        None => stored,
    };
    held(&seen, unix() as i64 * 1000)
}

fn unix() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Asked before the browser opens, also before a page goes to the system's browser.
pub fn web_check(h: &AppHandle) -> Result<(), String> {
    {
        let st = h.state::<Mutex<App>>();
        let a = st.lock().map_err(err)?;
        if let Some(pid) = familyx::signed(&a) {
            if let Some(why) = refusal(lock_of(&a, pid), &times(&a, pid, &familyx::now(), unix())) { return Err(why.message().into()) }
        }
    }
    if online_held(h) { return Err(Why::Online.message().into()) }
    Ok(())
}

#[tauri::command(async)]
pub fn web_allowed(app: AppHandle) -> Result<(), String> { web_check(&app) }

fn raise(h: &AppHandle) {
    if let Some(w) = h.get_webview_window("main") { let _ = w.unminimize(); let _ = w.show(); let _ = w.set_focus(); }
}

#[derive(Default)]
struct Clock { told: Option<(i64, i64, u8)>, raised: Option<Instant>, asked: Option<Instant>, online: bool }

fn tick(h: &AppHandle, c: &mut Clock, dt: u64) {
    let open = web::is_open(h);
    if open && c.asked.is_none_or(|t| t.elapsed() >= Duration::from_secs(60)) { c.asked = Some(Instant::now()); c.online = online_held(h); }
    if !open { c.asked = None; c.online = false; }
    let st = h.state::<Mutex<App>>();
    let Ok(a) = st.lock() else { return };
    let Some(pid) = familyx::signed(&a) else { return };
    let young = familyx::is_young(&a, pid);
    let front = young && crate::appsx::child_in_front(&a, pid);
    let program = front || (young && STARTED.lock().is_ok_and(|s| s.contains(&pid)));
    // a running game has its own clock, which also counts the time
    let playing = !a.runs.is_empty();
    if !open && (playing || !program) { c.told = None; return }
    let t = familyx::now();
    let mut left = times(&a, pid, &t, unix());
    if open && !playing && (young || left.limit.is_some()) {
        let _ = a.store.add_daily(&ProfileId(pid), t.day, dt);
        left = times(&a, pid, &t, unix());
    }
    let lock = lock_of(&a, pid).or_else(|| c.online.then_some(Why::Online));
    drop(a);
    let (mut now_stage, mut why, secs) = stage(&left);
    // a time code warns by itself (kidtime.rs); a lock has no warning
    if let Some(l) = lock { (now_stage, why) = (3, l); }
    let before = c.told.filter(|x| x.0 == pid && x.1 == t.day).map_or(0, |x| x.2);
    c.told = Some((pid, t.day, now_stage));
    let over = now_stage == 3 && (lock.is_some() || !left.warn_only);
    if over && open {
        web::close(h);
        raise(h);
        c.raised = Some(Instant::now());
        let _ = h.emit("timeup", json!({ "why": why.name(), "web": true }));
    } else if over && program && (before < 3 || (front && c.raised.is_none_or(|r| r.elapsed() >= Duration::from_secs(300)))) {
        raise(h);
        c.raised = Some(Instant::now());
        let _ = h.emit("timeup", json!({ "why": why.name(), "web": false }));
    } else if now_stage < 3 && now_stage > before {
        let _ = h.emit("timeup-warn", json!({ "why": why.name(), "left": secs.max(0) }));
    }
}

pub fn start(h: AppHandle) {
    std::thread::spawn(move || {
        let (mut c, mut last) = (Clock::default(), Instant::now());
        loop {
            std::thread::sleep(Duration::from_secs(5));
            let dt = last.elapsed().as_secs().min(30);
            last = Instant::now();
            tick(&h, &mut c, dt);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use obsydyn_core::{store::Store, Profile};

    #[test]
    fn the_browser_follows_limit_bedtime_and_lock() {
        let t = |limit, bed, warn_only| Time { limit, bed, warn_only };
        assert_eq!(refusal(None, &Time::default()), None);
        assert_eq!(refusal(None, &t(Some(1), Some(60), false)), None);
        assert_eq!(refusal(None, &t(Some(0), None, false)), Some(Why::Limit));
        assert_eq!(refusal(None, &t(Some(0), None, true)), None);
        assert_eq!(refusal(None, &t(None, Some(-60), true)), Some(Why::Bedtime));
        assert_eq!(refusal(Some(Why::Locked), &Time::default()), Some(Why::Locked));
    }

    #[test]
    fn warnings_come_before_the_end() {
        assert_eq!(stage(&Time::default()).0, 0);
        let limit = |l| stage(&Time { limit: Some(l), ..Default::default() }).0;
        assert_eq!((limit(301), limit(300), limit(60), limit(0)), (0, 1, 2, 3));
        let both = stage(&Time { limit: Some(200), bed: Some(30), warn_only: false });
        assert_eq!((both.0, both.1), (2, Why::Bedtime));
        assert_eq!(stage(&Time { bed: Some(600), ..Default::default() }).0, 1);
    }

    #[test]
    fn an_online_lock_holds_until_it_opens() {
        assert!(!held("", 5));
        assert!(held("0", 5) && held("9", 5) && !held("4", 5));
    }

    #[test]
    fn a_childs_used_up_day_and_a_lock_refuse_the_browser() {
        let store = Store::open_memory().unwrap();
        let kid = store.add_profile(&Profile::full("Leo")).unwrap();
        store.set_setting(Some(&kid), "child", "true").unwrap();
        store.set_setting(Some(&kid), "limit", "10").unwrap();
        let a = App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
        let t = familyx::now();
        assert_eq!(refusal(lock_of(&a, kid.0), &times(&a, kid.0, &t, unix())), None);
        a.store.add_daily(&kid, t.day, 600).unwrap();
        assert_eq!(refusal(lock_of(&a, kid.0), &times(&a, kid.0, &t, unix())), Some(Why::Limit));
        a.store.set_setting(None, "kt:locked", "kids").unwrap();
        assert_eq!(lock_of(&a, kid.0), Some(Why::Locked));
    }
}
