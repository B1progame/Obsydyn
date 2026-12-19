//! Family rules in native code: PINs (salted hashes, lock-out), the daily time and bedtime checks a
//! launch must pass, extra time, the weekly report and the age ratings of games.

use super::{err, App, LaunchResult, Shared};
use obsydyn_core::family::{self, AgeCheck, Lock};
use obsydyn_core::{Game, GameId, ProfileId, ProfileKind, SharePolicy};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::Mutex;
use tauri::Manager;

/// Settings only a parent may change once a parent PIN exists.
const PROTECTED: &[&str] = &["limit", "limit_mode", "bedtime", "wake", "age", "child", "age_unknown", "family_manager"];
pub fn is_protected(key: &str) -> bool { PROTECTED.contains(&key) || key == "limit_wd" || is_day_key(key) || key.starts_with("age_allow:") }
/// `limit_d0` (Monday) to `limit_d6` (Sunday): the daily minutes of one weekday.
fn is_day_key(key: &str) -> bool { key.len() == 8 && key.starts_with("limit_d") && key.as_bytes()[7].is_ascii_digit() && key.as_bytes()[7] <= b'6' }
/// Values only this file writes (bedtime exception, PIN lock-out, cached age ratings), never the interface.
pub fn is_internal(key: &str) -> bool { key == "bed_ok" || key.starts_with("pinlock:") || key.starts_with("age:") || key.starts_with("kt:") }

fn unix() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Seconds the local time is ahead of UTC right now.
fn tz_offset() -> i64 {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::SYSTEMTIME;
        use windows_sys::Win32::System::SystemInformation::GetLocalTime;
        let mut t: SYSTEMTIME = unsafe { std::mem::zeroed() };
        unsafe { GetLocalTime(&mut t) };
        let local = family::days_from_civil(t.wYear as i64, t.wMonth as i64, t.wDay as i64) * 86400 + t.wHour as i64 * 3600 + t.wMinute as i64 * 60 + t.wSecond as i64;
        // the clock moves between the two reads at most by a second: round to the minute
        ((local - unix() as i64) as f64 / 60.0).round() as i64 * 60
    }
    #[cfg(unix)]
    {
        let t = unix() as libc::time_t;
        let mut tm: libc::tm = unsafe { std::mem::zeroed() };
        unsafe { libc::localtime_r(&t, &mut tm) };
        tm.tm_gmtoff as i64
    }
    #[cfg(not(any(windows, unix)))]
    { 0 }
}

pub fn now() -> family::Local { family::local_from(unix() as i64, tz_offset()) }

// ---- PINs ----

#[derive(Serialize, Default)]
pub struct PinResult { pub ok: bool, /// seconds to wait before the next try
    pub locked: u64, pub left: u32 }

/// For time codes (kidtime.rs): is there a parent PIN, whose profile is it, and is this PIN right.
pub fn has_parent(a: &App) -> bool { manager(a).is_some() }
pub fn parent_id(a: &App) -> Option<i64> { manager(a).map(|m| m.0) }
pub fn parent_verify(a: &App, pin: Option<&str>) -> PinResult {
    match manager(a) { None => PinResult { ok: true, ..Default::default() }, Some(m) => check_pin(a, &m, pin.unwrap_or("")) }
}

/// Checks a profile's PIN and counts wrong tries (kept on disk, so a restart does not reset them).
fn check_pin(a: &App, pid: &ProfileId, pin: &str) -> PinResult {
    let Some(stored) = a.store.profile_pin(pid).ok().flatten() else { return PinResult { ok: true, ..Default::default() } };
    let key = format!("pinlock:{}", pid.0);
    let now = unix();
    let mut lock = a.store.get_setting(None, &key).ok().flatten().map(|s| Lock::parse(&s)).unwrap_or_default();
    if let Some(w) = lock.wait(now) { return PinResult { ok: false, locked: w, left: 0 } }
    if family::verify_pin(&stored, pin) {
        if lock.fails > 0 { let _ = a.store.set_setting(None, &key, ""); }
        return PinResult { ok: true, ..Default::default() };
    }
    lock.fail(now);
    let _ = a.store.set_setting(None, &key, &lock.text());
    PinResult { ok: false, locked: lock.wait(now).unwrap_or(0), left: 5u32.saturating_sub(lock.fails) }
}

/// The profile whose PIN approves things: the chosen family manager, else the first full profile with a PIN.
fn manager(a: &App) -> Option<ProfileId> {
    let chosen = a.store.get_setting(None, "family_manager").ok().flatten().and_then(|s| s.parse::<i64>().ok()).map(ProfileId);
    if let Some(c) = chosen.filter(|c| a.store.profile_pin(c).ok().flatten().is_some()) { return Some(c) }
    a.store.list_profiles().ok()?.into_iter().find(|p| p.kind == ProfileKind::Full && p.pin.is_some()).and_then(|p| p.id)
}

/// A parent approves with the manager PIN. Without any parent PIN there is nobody to ask: `soft` decides.
fn parent_ok(a: &App, pin: Option<&str>, soft: bool) -> bool {
    match manager(a) {
        None => soft,
        Some(m) => pin.map(|p| check_pin(a, &m, p).ok).unwrap_or(false),
    }
}

#[tauri::command(async)]
pub fn pin_check(app: Shared, profile: i64, pin: String) -> Result<PinResult, String> {
    Ok(check_pin(&*app.lock().map_err(err)?, &ProfileId(profile), &pin))
}

/// Is this the parent PIN? Without any PIN set up everything is ok.
#[tauri::command(async)]
pub fn parent_check(app: Shared, pin: String) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    Ok(match manager(&a) { None => PinResult { ok: true, ..Default::default() }, Some(m) => check_pin(&a, &m, &pin) })
}

/// Sets or (empty) removes a profile's PIN. Changing an existing one needs the old PIN or the parent PIN.
#[tauri::command(async)]
pub fn pin_set(app: Shared, profile: i64, pin: String, current: Option<String>) -> Result<PinResult, String> {
    if !pin.is_empty() && (pin.len() != 4 || !pin.chars().all(|c| c.is_ascii_digit())) { return Err("A PIN has 4 digits".into()) }
    let a = app.lock().map_err(err)?;
    let pid = ProfileId(profile);
    if a.store.profile_pin(&pid).map_err(err)?.is_some() {
        let cur = current.unwrap_or_default();
        let own = check_pin(&a, &pid, &cur);
        if !own.ok && !parent_ok(&a, Some(&cur), false) { return Ok(own) }
    }
    a.store.set_profile_pin(&pid, &pin).map_err(err)?;
    Ok(PinResult { ok: true, ..Default::default() })
}

/// Forgot PIN: removes a profile's PIN after 5 recent wrong tries, but only while no family rules are
/// in use (see `may_forget`), so it can not be used to get around them. On Windows the Windows
/// sign-in (Windows Hello: PIN, face or fingerprint) is asked as well when it is set up.
#[tauri::command]
pub async fn pin_forgot(app: Shared<'_>, h: tauri::AppHandle, profile: i64) -> Result<PinResult, String> {
    let pid = ProfileId(profile);
    {
        let a = app.lock().map_err(err)?;
        if a.store.profile_pin(&pid).map_err(err)?.is_none() { return Ok(PinResult { ok: true, ..Default::default() }) }
        may_forget(&a, &pid, unix())?;
    }
    // Windows also asks for the Windows sign-in when Windows Hello is set up
    #[cfg(windows)]
    {
        let hwnd = h.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|w| w.0 as isize).unwrap_or(0);
        match tauri::async_runtime::spawn_blocking(move || windows_hello(hwnd)).await.map_err(err)? {
            Ok(true) | Err(Hello::Missing) => {}
            Ok(false) => return Ok(PinResult { ok: false, ..Default::default() }),
            Err(Hello::Failed(e)) => return Err(e),
        }
    }
    #[cfg(not(windows))]
    let _ = &h;
    let a = app.lock().map_err(err)?;
    // the sign-in above can take a while and the rules may have changed: look again before removing
    may_forget(&a, &pid, unix())?;
    a.store.set_profile_pin(&pid, "").map_err(err)?;
    let _ = a.store.set_setting(None, &format!("pinlock:{}", pid.0), "");
    Ok(PinResult { ok: true, ..Default::default() })
}

/// How old the last of the 5 wrong tries may be. The lock-out wait after the fifth one (30 s) is inside it.
const FORGET_WINDOW: u64 = 600;

/// Why a PIN may not be removed with "Forgot PIN" right now. Pure checks, no sign-in.
fn may_forget(a: &App, pid: &ProfileId, now: u64) -> Result<(), String> {
    let lock = a.store.get_setting(None, &format!("pinlock:{}", pid.0)).ok().flatten().map(|s| Lock::parse(&s)).unwrap_or_default();
    if lock.recent_fails(now, FORGET_WINDOW) < 5 { return Err("Try the PIN 5 times first".into()) }
    if rules_in_use(a, pid)? { return Err("Family rules are set up, so the PIN can only be removed by a parent".into()) }
    Ok(())
}

/// Do family rules rely on a parent PIN? A child profile, a time limit, bedtime or age limit on any
/// profile, a chosen family manager, or shared games that this profile's PIN approves.
fn rules_in_use(a: &App, pid: &ProfileId) -> Result<bool, String> {
    let profiles = a.store.list_profiles().map_err(err)?;
    for p in &profiles {
        let s = settings_of(a, p.id.as_ref().unwrap_or(pid));
        if s.get("child").map(String::as_str) == Some("true") { return Ok(true) }
        let r = rules_of(&s);
        if r.limit_secs.is_some() || week_limits(&s).iter().any(Option::is_some) || r.bed.is_some() || r.age.is_some() { return Ok(true) }
    }
    let chosen = a.store.get_setting(None, "family_manager").ok().flatten().and_then(|s| s.parse::<i64>().ok());
    if chosen.is_some_and(|c| profiles.iter().any(|p| p.id.as_ref().map(|i| i.0) == Some(c))) { return Ok(true) }
    let fallback = manager(a);
    // approval_ok: the game's owner, else the manager, approves a share with the PIN
    Ok(a.store.list_games().map_err(err)?.iter().any(|g| g.share == SharePolicy::AskOwner && (g.owner.as_ref() == Some(pid) || (g.owner.is_none() && fallback.as_ref() == Some(pid)))))
}

#[cfg(windows)]
enum Hello { Missing, Failed(String) }

#[cfg(windows)]
fn windows_hello(hwnd: isize) -> Result<bool, Hello> {
    use windows::core::{factory, HSTRING};
    use windows::Security::Credentials::UI::{UserConsentVerifier, UserConsentVerifierAvailability, UserConsentVerificationResult};
    use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
    use windows::Win32::Foundation::HWND;
    let f = |e: windows::core::Error| Hello::Failed(e.to_string());
    let avail = UserConsentVerifier::CheckAvailabilityAsync().and_then(|o| o.join()).map_err(f)?;
    if avail != UserConsentVerifierAvailability::Available { return Err(Hello::Missing) }
    let interop = factory::<UserConsentVerifier, IUserConsentVerifierInterop>().map_err(f)?;
    let msg = HSTRING::from("Obsydyn: confirm it is you to remove the profile PIN");
    let op: windows_future::IAsyncOperation<UserConsentVerificationResult> = unsafe { interop.RequestVerificationForWindowAsync(HWND(hwnd as *mut _), &msg) }.map_err(f)?;
    Ok(op.join().map_err(f)? == UserConsentVerificationResult::Verified)
}

/// A family setting (limit, bedtime, age, child, ...). With a parent PIN set up, it needs that PIN.
#[tauri::command(async)]
pub fn family_set(app: Shared, profile: Option<i64>, key: String, value: String, pin: Option<String>) -> Result<PinResult, String> {
    if !is_protected(&key) { return Err("Not a family setting".into()) }
    let a = app.lock().map_err(err)?;
    if let Some(m) = manager(&a) {
        // the parent's own first PIN setup: the manager may choose who the manager is without asking again
        let r = check_pin(&a, &m, pin.as_deref().unwrap_or(""));
        if !r.ok { return Ok(r) }
    }
    a.store.set_setting(profile.map(ProfileId).as_ref(), &key, &value).map_err(err)?;
    Ok(PinResult { ok: true, ..Default::default() })
}

/// Called on start: hashes PINs older versions kept as plain text.
pub fn migrate(a: &App) { let _ = a.store.migrate_pins(); }

// ---- the launch gate ----

fn settings_of(a: &App, pid: &ProfileId) -> BTreeMap<String, String> { a.store.all_settings(Some(pid)).unwrap_or_default() }

/// The daily limit in seconds for one weekday (0 = Monday). With `limit_wd` on, every day has its own minutes
/// (`limit_d0`..`limit_d6`, empty or "off" = no limit that day, "0" = no play); otherwise `limit` counts every day.
pub fn limit_for(s: &BTreeMap<String, String>, weekday: u8) -> Option<u64> {
    let g = |k: &str| s.get(k).map(String::as_str).unwrap_or("");
    if g("limit_wd") == "true" {
        return g(&format!("limit_d{}", weekday.min(6))).trim().parse::<u64>().ok().map(|m| m.min(1440) * 60)
    }
    g("limit").parse::<u64>().ok().filter(|m| *m > 0).map(|m| m * 60)
}

/// The seven limits in seconds, Monday first.
pub fn week_limits(s: &BTreeMap<String, String>) -> Vec<Option<u64>> { (0..7).map(|d| limit_for(s, d)).collect() }

pub struct Rules { pub limit_secs: Option<u64>, pub mode: String, pub bed: Option<(i32, i32)>, pub age: Option<u8> }

pub fn rules_of(s: &BTreeMap<String, String>) -> Rules {
    let g = |k: &str| s.get(k).map(String::as_str).unwrap_or("");
    Rules {
        limit_secs: limit_for(s, now().weekday),
        mode: if g("limit_mode").is_empty() { "quit".into() } else { g("limit_mode").to_string() },
        bed: family::parse_hhmm(g("bedtime")).map(|b| (b, family::parse_hhmm(g("wake")).unwrap_or(family::WAKE_DEFAULT))),
        age: g("age").parse::<u8>().ok(),
    }
}

fn cached_age(a: &App, gid: &str) -> Option<(u8, String)> {
    let v = a.store.get_setting(None, &format!("age:{gid}")).ok().flatten()?;
    let (n, label) = v.split_once('|')?;
    Some((n.parse().ok()?, label.to_string()))
}

fn refuse(status: &'static str, m: &str) -> LaunchResult { LaunchResult { ok: false, status, message: m.into() } }

/// Everything a child's profile must pass before a game starts. None: allowed.
pub fn gate(a: &App, g: &Game, pid: &ProfileId, approved: bool, pin: Option<&str>) -> Option<LaunchResult> {
    let s = settings_of(a, pid);
    let r = rules_of(&s);
    let t = now();
    let gid = &g.id.0;
    let log = |kind: &str| { let _ = a.store.log_family(pid, t.day, kind, gid); };
    // a time code or a locked console (kidtime.rs); a right parent PIN passes
    let parent = pin.is_some() && manager(a).is_some() && check_pin(a, &manager(a).unwrap_or(ProfileId(0)), pin.unwrap_or("")).ok;
    if let Some(r) = super::kidtime::gate(a, gid, &g.title, parent) { log("refused_locked"); return Some(r) }
    let kid_time = super::kidtime::active_for(a, gid);
    if r.age.is_some() {
        let allow_unknown = a.store.get_setting(None, "age_unknown").ok().flatten().as_deref() == Some("allow");
        let allowed = a.store.get_setting(None, &format!("age_allow:{gid}")).ok().flatten().as_deref() == Some("true");
        match family::age_check(r.age, cached_age(a, gid).map(|x| x.0), allow_unknown, allowed) {
            AgeCheck::Ok => {}
            AgeCheck::TooOld => { log("refused_age"); return Some(refuse("age", "This game is rated for an older age. A parent can allow it.")) }
            AgeCheck::Unknown => { log("refused_age"); return Some(refuse("age_unknown", "This game has no age rating. A parent can allow it.")) }
        }
    }
    if let Some((bed, wake)) = r.bed {
        let allowed_until = a.store.get_setting(Some(pid), "bed_ok").ok().flatten().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
        if family::bed_left(bed, wake, t.minutes) <= 0 && allowed_until < unix() {
            if parent_ok(a, pin, !manager_exists(a) && approved) {
                // one more game is allowed for two hours
                let _ = a.store.set_setting(Some(pid), "bed_ok", &(unix() + 7200).to_string());
            } else { log("refused_bedtime"); return Some(refuse("bedtime", "It is past bedtime. A parent can allow one more game.")) }
        }
    }
    if let (Some(limit), true, false) = (r.limit_secs, r.mode != "warn", kid_time) {
        let (used, bonus) = a.store.daily(pid, t.day).unwrap_or((0, 0));
        if used >= limit + bonus { log("refused_limit"); return Some(refuse("limit", "The time for today is used up. A parent can add time.")) }
    }
    None
}

fn manager_exists(a: &App) -> bool { manager(a).is_some() }

/// Whether the share approval of a game's owner holds: the owner's PIN, or just the click when the owner has none.
pub fn approval_ok(a: &App, g: &Game, approved: bool, pin: Option<&str>) -> bool {
    let owner = g.owner.clone().or_else(|| manager(a)).or_else(|| a.store.list_profiles().ok()?.into_iter().find(|p| p.kind == ProfileKind::Full).and_then(|p| p.id));
    match owner {
        Some(o) if a.store.profile_pin(&o).ok().flatten().is_some() => pin.map(|p| check_pin(a, &o, p).ok).unwrap_or(false),
        _ => approved,
    }
}

// ---- status, extra time, weekly report ----

#[derive(Serialize)]
pub struct Status { used: u64, limit: Option<u64>, /// every weekday's limit (Monday first) and today's index
    week: Vec<Option<u64>>, weekday: u8, bonus: u64, /// minutes to bedtime (zero or less: it is bedtime)
    bed_left: Option<i32>, bed_ok: bool, mode: String, has_parent_pin: bool }

#[tauri::command(async)]
pub fn family_status(app: Shared, profile: i64) -> Result<Status, String> {
    let a = app.lock().map_err(err)?;
    let pid = ProfileId(profile);
    let r = rules_of(&settings_of(&a, &pid));
    let t = now();
    let (used, bonus) = a.store.daily(&pid, t.day).map_err(err)?;
    let ok_until = a.store.get_setting(Some(&pid), "bed_ok").ok().flatten().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    Ok(Status { used, limit: r.limit_secs, week: week_limits(&settings_of(&a, &pid)), weekday: t.weekday, bonus, bed_left: r.bed.map(|(b, w)| family::bed_left(b, w, t.minutes)), bed_ok: ok_until > unix(), mode: r.mode, has_parent_pin: manager(&a).is_some() })
}

/// Extra time today, with the parent PIN.
#[tauri::command(async)]
pub fn family_extra(app: Shared, profile: i64, minutes: u64, pin: String) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    if let Some(m) = manager(&a) { let r = check_pin(&a, &m, &pin); if !r.ok { return Ok(r) } }
    a.store.add_bonus(&ProfileId(profile), now().day, minutes.clamp(1, 240) * 60).map_err(err)?;
    Ok(PinResult { ok: true, ..Default::default() })
}

#[derive(Serialize)]
pub struct Report { /// seven days, oldest first: (date as YYYY-MM-DD, weekday 0 = Monday, seconds)
    days: Vec<(String, u8, u64)>, top: Vec<(String, u64)>, /// (kind, count) of limits hit and refused starts this week
    hits: Vec<(String, u32)>, total: u64 }

#[tauri::command(async)]
pub fn family_report(app: Shared, profile: i64) -> Result<Report, String> {
    let a = app.lock().map_err(err)?;
    let pid = ProfileId(profile);
    let off = tz_offset();
    let today = now().day;
    let from = today - 6;
    let mut per: BTreeMap<i64, u64> = (from..=today).map(|d| (d, 0)).collect();
    // plays that ended on a day (older than the daily table), and the daily table itself: the larger wins
    let mut games: BTreeMap<String, u64> = BTreeMap::new();
    let mut from_plays: BTreeMap<i64, u64> = BTreeMap::new();
    for (g, secs, at) in a.store.play_sessions(&pid).map_err(err)? {
        if at == 0 { continue }
        let d = family::local_from(at as i64, off).day;
        if d >= from { *from_plays.entry(d).or_default() += secs; *games.entry(g).or_default() += secs }
    }
    for (d, s) in a.store.daily_since(&pid, from).map_err(err)? { *per.entry(d).or_default() = s }
    for (d, s) in from_plays { let e = per.entry(d).or_default(); if s > *e { *e = s } }
    let mut top: Vec<(String, u64)> = games.into_iter().map(|(id, s)| (a.store.get_game(&GameId(id.clone())).ok().flatten().map(|g| g.title).unwrap_or(id), s)).collect();
    top.sort_by(|x, y| y.1.cmp(&x.1));
    top.truncate(5);
    let mut hits: BTreeMap<String, u32> = BTreeMap::new();
    for (_, kind, _) in a.store.family_log_since(&pid, from).map_err(err)? { *hits.entry(kind).or_default() += 1 }
    let days: Vec<(String, u8, u64)> = per.iter().map(|(d, s)| { let (y, m, dd) = family::civil_from_days(*d); (format!("{y:04}-{m:02}-{dd:02}"), ((d + 3).rem_euclid(7)) as u8, *s) }).collect();
    let total = days.iter().map(|d| d.2).sum();
    Ok(Report { days, top, hits: hits.into_iter().collect(), total })
}

// ---- age ratings ----

#[tauri::command(async)]
pub fn age_ratings(app: Shared) -> Result<BTreeMap<String, (Option<u8>, String)>, String> {
    let a = app.lock().map_err(err)?;
    Ok(a.store.all_settings(None).map_err(err)?.into_iter().filter_map(|(k, v)| {
        let id = k.strip_prefix("age:")?.to_string();
        let (n, label) = v.split_once('|')?;
        Some((id, (n.parse().ok(), if n == "?" { String::new() } else { label.to_string() })))
    }).collect())
}

fn fetch_age(appid: &str) -> Option<(u8, String)> {
    let url = format!("https://store.steampowered.com/api/appdetails?appids={appid}&cc=us&l=english");
    let v: serde_json::Value = ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(8)).build().get(&url).call().ok()?.into_json().ok()?;
    let d = &v[appid];
    if d["success"].as_bool() != Some(true) { return None }
    family::age_from_details(&d["data"])
}

/// Looks up the ratings of Steam games that have none cached (or an unknown one older than a week).
/// Games Steam does not rate stay unknown.
#[tauri::command]
pub async fn age_fill(app: Shared<'_>, ids: Vec<String>) -> Result<usize, String> {
    let todo: Vec<(String, String)> = {
        let a = app.lock().map_err(err)?;
        ids.into_iter().filter_map(|id| {
            let g = a.store.get_game(&GameId(id.clone())).ok().flatten()?;
            if g.source != obsydyn_core::Source::Steam { return None }
            let nid = g.native_id?;
            let had = a.store.get_setting(None, &format!("age:{id}")).ok().flatten();
            match had.as_deref().and_then(|v| v.split_once('|')) {
                Some(("?", ts)) if ts.parse::<u64>().map(|t| unix() < t + 7 * 86400).unwrap_or(false) => None,
                Some((n, _)) if n != "?" => None,
                _ => Some((id, nid)),
            }
        }).take(60).collect()
    };
    if todo.is_empty() { return Ok(0) }
    let found = tauri::async_runtime::spawn_blocking(move || {
        todo.into_iter().map(|(id, nid)| { let r = fetch_age(&nid); std::thread::sleep(std::time::Duration::from_millis(300)); (id, r) }).collect::<Vec<_>>()
    }).await.map_err(err)?;
    let a = app.lock().map_err(err)?;
    let mut n = 0;
    for (id, r) in found {
        let v = match r { Some((age, label)) => format!("{age}|{label}"), None => format!("?|{}", unix()) };
        let _ = a.store.set_setting(None, &format!("age:{id}"), &v);
        n += 1;
    }
    Ok(n)
}

/// A parent allows (or stops allowing) one game for every age limit.
#[tauri::command(async)]
pub fn age_allow(app: Shared, game: String, allow: bool, pin: Option<String>) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    if let Some(m) = manager(&a) { let r = check_pin(&a, &m, pin.as_deref().unwrap_or("")); if !r.ok { return Ok(r) } }
    a.store.set_setting(None, &format!("age_allow:{game}"), if allow { "true" } else { "" }).map_err(err)?;
    Ok(PinResult { ok: true, ..Default::default() })
}

// ---- the native clock: counts play time per day and backs the limits up ----

pub fn start(h: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut last = std::time::Instant::now();
        loop {
            std::thread::sleep(std::time::Duration::from_secs(5));
            let dt = last.elapsed().as_secs().min(30);
            last = std::time::Instant::now();
            let st = h.state::<Mutex<App>>();
            let Ok(mut a) = st.lock() else { continue };
            tick(&mut a, dt);
        }
    });
}

fn tick(a: &mut App, dt: u64) {
    let t = now();
    let running: Vec<(String, ProfileId)> = a.runs.iter().filter(|(_, r)| !r.handle.starting()).map(|(k, r)| (k.clone(), r.profile.clone())).collect();
    for (game, pid) in running {
        let _ = a.store.add_daily(&pid, t.day, dt);
        let r = rules_of(&settings_of(a, &pid));
        let (used, bonus) = a.store.daily(&pid, t.day).unwrap_or((0, 0));
        // a minute of grace after the limit: the interface shows its warnings and closes the game itself
        let mut over: Option<u64> = None;
        // time from a time code replaces the daily limit while it runs (kidtime.rs ends the game itself)
        let kid_time = super::kidtime::active_for(a, &game);
        if let (Some(l), true, false) = (r.limit_secs, r.mode != "warn", kid_time) {
            if used >= l + bonus { let _ = a.store.log_family(&pid, t.day, "limit", &game); over = Some(used - l - bonus) }
        }
        if let Some((b, w)) = r.bed {
            let ok_until = a.store.get_setting(Some(&pid), "bed_ok").ok().flatten().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let left = family::bed_left(b, w, t.minutes);
            if left <= 0 && ok_until < unix() && r.mode != "warn" {
                let _ = a.store.log_family(&pid, t.day, "bedtime", &game);
                over = Some(over.unwrap_or(0).max((-left as u64) * 60));
            }
        }
        if let Some(o) = over {
            if let Some(run) = a.runs.get_mut(&game) {
                if o >= 90 { let _ = run.handle.request_quit(); }
                if o >= 150 && r.mode == "hard" { let _ = run.handle.force_kill(); }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use obsydyn_core::store::Store;
    use obsydyn_core::{Profile, Source};

    fn app() -> (App, ProfileId, ProfileId, Game) {
        let store = Store::open_memory().unwrap();
        let parent = store.add_profile(&Profile::full("Ben")).unwrap();
        let kid = store.add_profile(&Profile::full("Leo")).unwrap();
        let g = Game::new(Source::Steam, "1", "Game");
        store.upsert_game(&g).unwrap();
        (App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), folders: Vec::new(), folders_at: 0 }, parent, kid, g)
    }

    #[test]
    fn a_used_up_day_refuses_the_start_until_extra_time_is_added() {
        let (a, _, kid, g) = app();
        a.store.set_setting(Some(&kid), "limit", "60").unwrap();
        assert!(gate(&a, &g, &kid, false, None).is_none());
        a.store.add_daily(&kid, now().day, 3600).unwrap();
        assert_eq!(gate(&a, &g, &kid, true, Some("1234")).unwrap().status, "limit");
        a.store.add_bonus(&kid, now().day, 900).unwrap();
        assert!(gate(&a, &g, &kid, false, None).is_none());
        // warn only never refuses
        a.store.set_setting(Some(&kid), "limit_mode", "warn").unwrap();
        a.store.add_daily(&kid, now().day, 99999).unwrap();
        assert!(gate(&a, &g, &kid, false, None).is_none());
    }

    #[test]
    fn age_limits_use_the_cached_rating_and_the_parent_setting() {
        let (a, _, kid, g) = app();
        a.store.set_setting(Some(&kid), "age", "12").unwrap();
        assert_eq!(gate(&a, &g, &kid, false, None).unwrap().status, "age_unknown");
        a.store.set_setting(None, "age_unknown", "allow").unwrap();
        assert!(gate(&a, &g, &kid, false, None).is_none());
        a.store.set_setting(None, "age:steam:1", "16|PEGI 16").unwrap();
        assert_eq!(gate(&a, &g, &kid, false, None).unwrap().status, "age");
        a.store.set_setting(None, "age_allow:steam:1", "true").unwrap();
        assert!(gate(&a, &g, &kid, false, None).is_none());
    }

    fn misses(a: &App, p: &ProfileId, n: u32, at: u64) {
        let mut l = Lock::default();
        for _ in 0..n { l.fail(at) }
        a.store.set_setting(None, &format!("pinlock:{}", p.0), &l.text()).unwrap();
    }

    #[test]
    fn weekday_limits_follow_the_switch() {
        let mut s = BTreeMap::new();
        s.insert("limit".to_string(), "60".to_string());
        s.insert("limit_d0".to_string(), "30".to_string());
        s.insert("limit_d5".to_string(), "180".to_string());
        s.insert("limit_d6".to_string(), "0".to_string());
        assert_eq!(week_limits(&s), vec![Some(3600); 7]);
        s.insert("limit_wd".to_string(), "true".to_string());
        assert_eq!(limit_for(&s, 0), Some(1800));
        assert_eq!(limit_for(&s, 1), None);
        assert_eq!(limit_for(&s, 5), Some(10800));
        assert_eq!(limit_for(&s, 6), Some(0));
        s.insert("limit_d3".to_string(), "99999".to_string());
        assert_eq!(limit_for(&s, 3), Some(86400));
        assert!(is_protected("limit_wd") && is_protected("limit_d0") && is_protected("limit_d6"));
        assert!(!is_protected("limit_d7") && !is_protected("limit_dx"));
    }

    #[test]
    fn todays_weekday_limit_gates_a_launch() {
        let (a, _, kid, g) = app();
        a.store.set_setting(Some(&kid), "limit_wd", "true").unwrap();
        let today = now().weekday;
        for d in 0..7u8 { a.store.set_setting(Some(&kid), &format!("limit_d{d}"), if d == today { "1" } else { "120" }).unwrap(); }
        a.store.add_daily(&kid, now().day, 30).unwrap();
        assert!(gate(&a, &g, &kid, true, None).is_none());
        a.store.add_daily(&kid, now().day, 60).unwrap();
        assert_eq!(gate(&a, &g, &kid, true, None).unwrap().status, "limit");
        a.store.set_setting(Some(&kid), "limit_wd", "false").unwrap();
        assert!(gate(&a, &g, &kid, true, None).is_none());
    }

    #[test]
    fn forgot_pin_works_for_a_single_pin_without_family_rules() {
        let (a, parent, kid, _) = app();
        a.store.set_profile_pin(&parent, "4321").unwrap();
        // the only PIN is also the fallback manager's: still removable, nothing relies on it
        assert!(manager(&a) == Some(parent.clone()));
        misses(&a, &parent, 5, 10_000);
        assert!(may_forget(&a, &parent, 10_010).is_ok());
        // a second profile with a PIN and no rules works the same way
        a.store.set_profile_pin(&kid, "1111").unwrap();
        misses(&a, &kid, 7, 10_000);
        assert!(may_forget(&a, &kid, 10_100).is_ok());
    }

    #[test]
    fn forgot_pin_needs_five_recent_tries() {
        let (a, parent, _, _) = app();
        a.store.set_profile_pin(&parent, "4321").unwrap();
        assert!(may_forget(&a, &parent, 10_000).is_err());
        misses(&a, &parent, 4, 10_000);
        assert!(may_forget(&a, &parent, 10_001).is_err());
        misses(&a, &parent, 5, 10_000);
        assert!(may_forget(&a, &parent, 10_000).is_ok());
        assert!(may_forget(&a, &parent, 10_000 + FORGET_WINDOW).is_ok());
        assert!(may_forget(&a, &parent, 10_000 + FORGET_WINDOW + 1).is_err());
    }

    #[test]
    fn forgot_pin_is_refused_when_family_rules_are_in_use() {
        let rules = [("child", "true"), ("limit", "90"), ("bedtime", "21:00"), ("age", "12")];
        for (key, val) in rules {
            let name = key;
            let (a, parent, kid, _) = app();
            a.store.set_profile_pin(&parent, "4321").unwrap();
            a.store.set_profile_pin(&kid, "1111").unwrap();
            misses(&a, &parent, 5, 10_000);
            misses(&a, &kid, 5, 10_000);
            a.store.set_setting(Some(&kid), key, val).unwrap();
            assert!(may_forget(&a, &parent, 10_001).is_err(), "{name}: the parent PIN");
            assert!(may_forget(&a, &kid, 10_001).is_err(), "{name}: the child's PIN");
        }
        // "off" values are no rules
        let (a, parent, kid, _) = app();
        a.store.set_profile_pin(&parent, "4321").unwrap();
        misses(&a, &parent, 5, 10_000);
        a.store.set_setting(Some(&kid), "child", "false").unwrap();
        a.store.set_setting(Some(&kid), "limit", "off").unwrap();
        a.store.set_setting(Some(&kid), "age", "all").unwrap();
        assert!(may_forget(&a, &parent, 10_001).is_ok());
    }

    #[test]
    fn forgot_pin_is_refused_for_a_chosen_manager_and_for_shared_games() {
        let (a, parent, kid, g) = app();
        a.store.set_profile_pin(&kid, "1111").unwrap();
        misses(&a, &kid, 5, 10_000);
        a.store.set_setting(None, "family_manager", &parent.0.to_string()).unwrap();
        assert!(may_forget(&a, &kid, 10_001).is_err());
        a.store.set_setting(None, "family_manager", "").unwrap();
        assert!(may_forget(&a, &kid, 10_001).is_ok());
        // the PIN of a game's owner approves shares of that game
        let mut shared = g.clone();
        shared.owner = Some(kid.clone());
        shared.share = SharePolicy::AskOwner;
        a.store.upsert_game(&shared).unwrap();
        assert!(may_forget(&a, &kid, 10_001).is_err());
    }

    #[test]
    fn the_interface_can_not_write_family_state() {
        assert!(is_internal("bed_ok") && is_internal("pinlock:3") && is_internal("age:steam:620"));
        assert!(!is_internal("age_allow:steam:620") && !is_internal("launch:steam:620") && !is_internal("theme"));
        assert!(is_protected("age_allow:steam:620") && is_protected("limit"));
    }

    #[test]
    fn bedtime_needs_the_parent_pin_and_the_pin_locks_after_five_tries() {
        let (a, parent, kid, g) = app();
        a.store.set_profile_pin(&parent, "4321").unwrap();
        // a bedtime that has started a minute ago, whatever the clock says
        let m = now().minutes;
        let bed = (m - 1).rem_euclid(1440);
        a.store.set_setting(Some(&kid), "bedtime", &format!("{:02}:{:02}", bed / 60, bed % 60)).unwrap();
        a.store.set_setting(Some(&kid), "wake", &format!("{:02}:{:02}", ((bed + 600) % 1440) / 60, ((bed + 600) % 1440) % 60)).unwrap();
        assert_eq!(gate(&a, &g, &kid, true, None).unwrap().status, "bedtime");
        assert_eq!(gate(&a, &g, &kid, true, Some("0000")).unwrap().status, "bedtime");
        assert!(gate(&a, &g, &kid, false, Some("4321")).is_none());
        // five wrong tries lock the PIN, even the right one is refused for a while
        for _ in 0..5 { assert!(!check_pin(&a, &parent, "1111").ok) }
        let r = check_pin(&a, &parent, "4321");
        assert!(!r.ok && r.locked > 0);
    }
}
