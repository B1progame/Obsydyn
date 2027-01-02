//! Play time reports of a child profile for the parents' page of the website. A parent links the two with a code,
//! behind the parent PIN. Every few minutes the day is sealed here for the parents' devices and sent; the server
//! cannot read it. Only play time and program time leave this PC: no chats, no pictures. The child always sees
//! in its own settings that this is on.
use crate::{appsx, familyx, onlinex, parentrep, App, Shared};
use obsydyn_core::store::PlayRow;
use obsydyn_core::{GameId, ProfileId};
use obsydyn_online::{report, Error, Server};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};

// names that begin with "online_managed" cannot be changed from the interface (familyx::is_internal)
const MARK: &str = "online_managed_rep";
/// The last day that was sent, the version of the parents' devices it was sent to, and when (Unix seconds).
const DAY: &str = "online_managed_rep_day";
const VERSION: &str = "online_managed_rep_ver";
const AT: &str = "online_managed_rep_at";
/// New devices of the parents cannot read older reports, so this many days are sent again.
const BACK: i64 = 34;

type Store = Arc<crate::onlinestore::OsStore>;
static WAITING: Mutex<Option<(i64, String)>> = Mutex::new(None);

fn setting(a: &App, p: i64, k: &str) -> Option<String> { a.store.get_setting(Some(&ProfileId(p)), k).ok().flatten() }
fn on(a: &App, p: i64) -> bool { setting(a, p, MARK).as_deref() == Some("1") }
fn keep(app: &AppHandle, p: i64, values: &[(&str, &str)]) -> Result<(), String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    for (k, v) in values { a.store.set_setting(Some(&ProfileId(p)), k, v).map_err(|e| e.to_string())?; }
    Ok(())
}

/// The parent's PIN, checked here.
fn parent(app: &AppHandle, child: i64, pin: &str) -> Result<(Server, Store), String> {
    let st = app.state::<Mutex<App>>();
    let a = st.lock().map_err(|e| e.to_string())?;
    let r = onlinex::rules(&a, child);
    if !r.restricted { return Err("adult".into()) }
    if !r.parent_pin { return Err("nopin".into()) }
    if !familyx::parent_ok(&a, Some(child), Some(pin), false) { return Err("parent".into()) }
    Ok((onlinex::server(&a).ok_or("unavailable")?, Arc::new(crate::onlinestore::OsStore::new(&onlinex::install_id(&a)?, child))))
}

#[derive(Serialize)]
pub struct Row { profile: i64, name: String, on: bool, /// when a report was last sent (Unix seconds, 0: never)
    at: i64 }

/// The children and guests of this PC. Nothing secret, no request.
#[tauri::command(async)]
pub fn reports_children(app: Shared) -> Result<Vec<Row>, String> {
    let a = app.lock().map_err(|e| e.to_string())?;
    if onlinex::server(&a).is_none() { return Ok(Vec::new()) }
    Ok(a.store.list_profiles().map_err(|e| e.to_string())?.into_iter().filter_map(|p| {
        let id = p.id.as_ref()?.0;
        onlinex::rules(&a, id).restricted.then(|| Row { profile: id, name: p.name, on: on(&a, id), at: setting(&a, id, AT).and_then(|v| v.parse().ok()).unwrap_or(0) })
    }).collect())
}

/// For the signed-in profile: do parents get its play time on the website?
#[tauri::command(async)]
pub fn reports_mine(app: Shared) -> bool { app.lock().ok().is_some_and(|a| familyx::actor(&a).is_some_and(|p| on(&a, p))) }

#[tauri::command(async)]
pub fn reports_link(app: AppHandle, child: i64, pin: String) -> Result<report::Offer, String> {
    let (server, store) = parent(&app, child, &pin)?;
    let o = report::offer(&server, store.as_ref()).map_err(onlinex::code)?;
    *WAITING.lock().unwrap_or_else(|e| e.into_inner()) = Some((child, o.code_hash.clone()));
    Ok(o)
}

/// "waiting", "linked" or "expired". Asked every few seconds while the code is on the screen.
#[tauri::command(async)]
pub fn reports_poll(app: AppHandle, child: i64, pin: String) -> Result<&'static str, String> {
    let (server, store) = parent(&app, child, &pin)?;
    let Some(hash) = WAITING.lock().unwrap_or_else(|e| e.into_inner()).as_ref().filter(|w| w.0 == child).map(|w| w.1.clone()) else { return Ok("expired") };
    Ok(match report::linking(&server, store.as_ref(), &hash).map_err(onlinex::code)? {
        report::Linking::Waiting => "waiting",
        report::Linking::Expired => "expired",
        report::Linking::Linked => {
            keep(&app, child, &[(DAY, ""), (VERSION, ""), (AT, "0"), (MARK, "1")])?;
            *WAITING.lock().unwrap_or_else(|e| e.into_inner()) = None;
            "linked"
        }
    })
}

#[tauri::command(async)]
pub fn reports_end(app: AppHandle, child: i64, pin: String) -> Result<(), String> {
    let (_, store) = parent(&app, child, &pin)?;
    keep(&app, child, &[(MARK, ""), (DAY, ""), (VERSION, "")])?;
    report::forget(store.as_ref()).map_err(onlinex::code)
}

/// What the numbers of some days are made of, read while the app lock is held.
struct Data { plays: Vec<PlayRow>, apps: Vec<(i64, String, u64)>, titles: HashMap<String, String>, limits: Vec<Option<u64>>, off: i64 }

fn short(s: &str) -> String { s.chars().take(120).collect() }

/// One day as the website reads it. None: nothing was used that day.
fn day_json(d: &Data, names: &HashMap<String, String>, day: i64) -> Option<Value> {
    let (_, by_game) = parentrep::spread(&d.plays, d.off);
    let mut games: Vec<(&str, u64)> = by_game.iter().filter(|((x, _), s)| *x == day && **s > 0).map(|((_, g), s)| (g.as_str(), *s)).collect();
    games.sort_by_key(|g| std::cmp::Reverse(g.1));
    let mut apps: BTreeMap<String, u64> = BTreeMap::new();
    for (_, k, s) in d.apps.iter().filter(|r| r.0 == day && !obsydyn_core::appusage::ignored(&r.1.to_lowercase())) { *apps.entry(appsx::name_in(names, k)).or_default() += s }
    let mut apps: Vec<(String, u64)> = apps.into_iter().collect();
    apps.sort_by_key(|a| std::cmp::Reverse(a.1));
    if games.is_empty() && apps.is_empty() { return None }
    let begun = |g: &str| d.plays.iter().filter(|p| p.game == g && (p.started + d.off).div_euclid(86_400) == day).count().max(1);
    let mut v = json!({
        "v": 1, "day": parentrep::date(day),
        "games": { "seconds": games.iter().map(|g| g.1).sum::<u64>(), "items": games.iter().take(60).map(|(g, s)| json!({ "id": short(g), "name": short(d.titles.get(*g).map(String::as_str).unwrap_or(g)), "seconds": s, "sessions": begun(g) })).collect::<Vec<_>>() },
        "apps": { "seconds": apps.iter().map(|a| a.1).sum::<u64>(), "items": apps.iter().take(60).map(|(n, s)| json!({ "name": short(n), "seconds": s })).collect::<Vec<_>>() },
        "achievements": [],
    });
    if let Some(l) = d.limits.get(parentrep::weekday(day) as usize).copied().flatten() { v["limitSeconds"] = json!(l) }
    Some(v)
}

struct Job { child: i64, server: Server, store: Store, data: Data, sent: Option<i64>, version: String }

fn jobs(a: &App, today: i64) -> Vec<Job> {
    let Ok(list) = a.store.list_profiles() else { return Vec::new() };
    list.iter().filter_map(|p| p.id.as_ref()).filter(|id| on(a, id.0) && onlinex::rules(a, id.0).restricted).filter_map(|id| {
        let plays = a.store.plays_detail(id).ok()?;
        let titles = plays.iter().map(|p| p.game.clone()).collect::<std::collections::BTreeSet<_>>().into_iter()
            .filter_map(|g| Some((g.clone(), a.store.get_game(&GameId(g)).ok().flatten()?.title))).collect();
        Some(Job {
            child: id.0, server: onlinex::server(a)?,
            store: Arc::new(crate::onlinestore::OsStore::new(&onlinex::install_id(a).ok()?, id.0)),
            data: Data { plays, apps: a.store.app_time_between(id, today - BACK, today).ok()?, titles, limits: familyx::week_limits(&a.store.all_settings(Some(id)).unwrap_or_default()), off: familyx::tz_offset() },
            sent: setting(a, id.0, DAY).and_then(|v| v.parse().ok()), version: setting(a, id.0, VERSION).unwrap_or_default(),
        })
    }).collect()
}

/// The first day to send: the last one sent again (it may have grown), or the whole stretch for new devices.
fn first_day(sent: Option<i64>, same_version: bool, today: i64) -> i64 {
    sent.filter(|_| same_version).map_or(today - BACK, |d| d.clamp(today - BACK, today))
}

/// Sends what is new. Ok(false): the parents ended it on the website.
fn send(app: &AppHandle, j: &Job, names: &HashMap<String, String>, today: i64) -> Result<bool, Error> {
    let s = match report::Sender::open(&j.server, j.store.as_ref()) {
        Ok(Some(s)) => s,
        Ok(None) | Err(Error::Unauthorized) => return Ok(false),
        Err(e) => return Err(e),
    };
    if s.nobody() { return Ok(true) }
    for day in first_day(j.sent, s.version() == j.version, today)..=today {
        if let Some(v) = day_json(&j.data, names, day) { s.send("day", &parentrep::date(day), &v)?; }
    }
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let _ = keep(app, j.child, &[(DAY, &today.to_string()), (VERSION, s.version()), (AT, &at.to_string())]);
    Ok(true)
}

pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        // what was sent last, and when: nothing new is not sent again, but new devices are looked for every hour
        let mut last: HashMap<i64, (String, std::time::Instant)> = HashMap::new();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(20));
            let today = familyx::now().day;
            let todo = match app.state::<Mutex<App>>().lock() { Ok(a) => jobs(&a, today), Err(_) => continue };
            if !todo.is_empty() {
                let names = appsx::names();
                for j in todo {
                    let now = day_json(&j.data, &names, today).unwrap_or(Value::Null).to_string();
                    // a fresh link goes out at once
                    if j.sent.is_some() { if let Some((was, at)) = last.get(&j.child) { let e = at.elapsed().as_secs(); if e < 290 || (*was == now && e < 3600) { continue } } }
                    else if last.get(&j.child).is_some_and(|l| l.0.is_empty() && l.1.elapsed().as_secs() < 290) { continue }
                    match send(&app, &j, &names, today) {
                        Ok(true) => { last.insert(j.child, (now, std::time::Instant::now())); }
                        Ok(false) => { let _ = keep(&app, j.child, &[(MARK, ""), (DAY, ""), (VERSION, "")]); let _ = report::forget(j.store.as_ref()); last.remove(&j.child); }
                        // offline, a device that came meanwhile, too many at once: again in five minutes
                        Err(_) => { last.insert(j.child, (String::new(), std::time::Instant::now())); }
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_day_has_the_form_of_the_contract_and_splits_at_midnight() {
        let day = 20_000i64;
        let t = day * 86_400;
        let p = |id, game: &str, started, secs: u64| PlayRow { id, game: game.into(), secs, started, at: started + secs as i64, open: false };
        let d = Data {
            plays: vec![p(1, "steam:1", t - 600, 1200), p(2, "steam:1", t + 7200, 300), p(3, "exe:x", t + 9000, 100)],
            apps: vec![(day, "firefox.exe".into(), 50), (day - 1, "firefox.exe".into(), 9)],
            titles: [("steam:1".to_string(), "Fine Game".to_string())].into(), limits: vec![Some(3600); 7], off: 0,
        };
        let names = [("firefox.exe".to_string(), "Firefox".to_string())].into();
        let v = day_json(&d, &names, day).unwrap();
        assert_eq!((v["v"].as_i64(), v["day"].as_str().unwrap().len(), v["limitSeconds"].as_i64()), (Some(1), 10, Some(3600)));
        assert_eq!(v["games"]["items"][0], json!({ "id": "steam:1", "name": "Fine Game", "seconds": 900, "sessions": 1 }));
        assert_eq!(v["games"]["seconds"], 1000);
        assert_eq!(v["apps"], json!({ "seconds": 50, "items": [{ "name": "Firefox", "seconds": 50 }] }));
        assert!(day_json(&d, &names, day + 1).is_none());
    }

    #[test]
    fn new_devices_get_the_last_weeks_and_the_rest_only_what_is_new() {
        assert_eq!(first_day(Some(98), true, 100), 98);
        assert_eq!(first_day(Some(98), false, 100), 66);
        assert_eq!(first_day(None, true, 100), 66);
        assert_eq!(first_day(Some(1), true, 100), 66);
        assert_eq!(first_day(Some(300), true, 100), 100);
    }
}
