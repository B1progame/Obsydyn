//! Family rules in native code: PINs (salted hashes, lock-out), the daily time and bedtime checks a
//! launch must pass, extra time, the weekly report and the age ratings of games.

use super::{err, App, LaunchResult, Shared};
use obsydyn_core::accounts::{join_ids, parse_ids, Removal};
use obsydyn_core::family::{self, AgeCheck, Lock};
use obsydyn_core::{Game, GameId, ProfileId, ProfileKind, SharePolicy};
use serde::Serialize;
use std::collections::BTreeMap;
use std::sync::Mutex;
use tauri::Manager;

/// Settings only a parent may change once a parent PIN exists.
const PROTECTED: &[&str] = &["limit", "limit_mode", "bedtime", "wake", "age", "child", "age_unknown", "family_manager", "parents", "pc_admin"];
pub fn is_protected(key: &str) -> bool { PROTECTED.contains(&key) || key == "limit_wd" || key == "bedtime_wd" || is_day_key(key) || is_bed_day_key(key) || key.starts_with("age_allow:") }
/// `limit_d0` (Monday) to `limit_d6` (Sunday): the daily minutes of one weekday.
/// `bed_d0`..`bed_d6`: the bedtime of the night that starts on that weekday (0 = Monday).
fn is_bed_day_key(key: &str) -> bool { key.len() == 6 && key.starts_with("bed_d") && key.as_bytes()[5].is_ascii_digit() && key.as_bytes()[5] <= b'6' }

fn is_day_key(key: &str) -> bool { key.len() == 8 && key.starts_with("limit_d") && key.as_bytes()[7].is_ascii_digit() && key.as_bytes()[7] <= b'6' }
/// Values only this file writes (bedtime exception, PIN lock-out, cached age ratings), never the interface.
pub fn is_internal(key: &str) -> bool { key.starts_with("online_managed") || key == "bed_ok" || key == "pinwait" || key == "local_api" || key == "local_api_token" || key == "guest_saves_gone" || key == "compare_ok" || key == "acct_v" || key == "profile_uid" || key.starts_with("saves_of:") || key == "last_profile" || key.starts_with("online_") || key.starts_with("pinlock:") || key.starts_with("age:") || key.starts_with("kt:") || key.starts_with("withgame:") }

fn unix() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Seconds the local time is ahead of UTC right now.
pub fn tz_offset() -> i64 {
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

/// Somebody whose PIN approves things for this profile (onlinex.rs).
pub fn has_approver(a: &App, profile: i64) -> bool { !approvers(a, Some(profile)).is_empty() }

/// For time codes (kidtime.rs): is there a parent PIN, whose profile is it, and is this PIN right.
pub fn has_parent(a: &App) -> bool { !approvers(a, None).is_empty() }
pub fn parent_id(a: &App) -> Option<i64> { manager(a).map(|m| m.0) }
/// Is this profile the PC admin or a parent of a child (it may make time codes)?
pub fn is_parent_account(a: &App, account: i64) -> bool { approvers(a, None).iter().any(|p| p.0 == account) }
pub fn parent_verify(a: &App, pin: Option<&str>) -> PinResult { check_any(a, &approvers(a, None), pin.unwrap_or("")) }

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

/// `approvers` target meaning "the PC admin alone".
pub const ADMIN_ONLY: i64 = -1;

/// The profiles whose PIN may approve a change for `target` (a child: its parents; an adult: only that adult;
/// none: the PC admin and every parent), those with a PIN only. Empty: nobody to ask, so nothing is asked.
fn approvers(a: &App, target: Option<i64>) -> Vec<ProfileId> {
    let Ok(acc) = a.store.accounts() else { return Vec::new() };
    // -1: the PC admin alone (choosing the PC admin)
    if target == Some(ADMIN_ONLY) { return acc.admin().filter(|i| acc.get(*i).is_some_and(|x| x.pin)).map(ProfileId).into_iter().collect() }
    let with_pin = |v: Vec<i64>| -> Vec<ProfileId> { v.into_iter().filter(|i| acc.get(*i).is_some_and(|x| x.pin)).map(ProfileId).collect() };
    // a profile locked by a restore: any adult with a PIN
    if target.and_then(|t| acc.get(t)).is_some_and(|x| x.locked) { return acc.pin_adults().into_iter().map(ProfileId).collect() }
    let own = with_pin(acc.approvers(target));
    // nobody the rules name has a PIN: the admin and the parents who have one take over, as the single parent did before
    if !own.is_empty() || target.is_none() { return own }
    // a new, PIN-less adult (about to become a child): the signed-in adult answers for it
    if let (Some(t), Some(me)) = (target, actor(a)) {
        if t != me && acc.is_adult(t) && acc.is_adult(me) { let mine = with_pin(vec![me]); if !mine.is_empty() { return mine } }
    }
    with_pin(acc.approvers(None))
}

#[derive(Serialize)]
pub struct ParentAsk { needs: bool, /// the names whose PIN is accepted
    names: Vec<String> }

/// Does a change for this child (no profile: console-wide) need a PIN, and whose?
#[tauri::command(async)]
pub fn parent_ask(app: Shared, profile: Option<i64>) -> Result<ParentAsk, String> {
    let a = app.lock().map_err(err)?;
    let ids = approvers(&a, profile);
    let names = a.store.list_profiles().map_err(err)?.into_iter().filter(|p| p.id.as_ref().is_some_and(|i| ids.contains(i))).map(|p| p.name).collect();
    Ok(ParentAsk { needs: !ids.is_empty(), names })
}

/// The first profile whose PIN approves console-wide things (the PC admin when it has a PIN).
fn manager(a: &App) -> Option<ProfileId> { approvers(a, None).into_iter().next() }

/// Any one of these profiles' PIN is right. Nobody to ask: ok. Wrong: the longest lock-out, else the fewest tries left.
fn check_any(a: &App, ids: &[ProfileId], pin: &str) -> PinResult {
    if ids.is_empty() { return PinResult { ok: true, ..Default::default() } }
    // the right PIN of one parent must not count as a wrong try for the others, or the second parent locks the first out
    let now = unix();
    let waits = |id: &ProfileId| a.store.get_setting(None, &format!("pinlock:{}", id.0)).ok().flatten().is_some_and(|s| Lock::parse(&s).wait(now).is_some());
    if let Some(id) = ids.iter().find(|id| !waits(id) && a.store.profile_pin(id).ok().flatten().is_some_and(|h| family::verify_pin(&h, pin))) {
        return check_pin(a, id, pin);
    }
    let mut worst = PinResult::default();
    for (n, id) in ids.iter().enumerate() {
        let r = check_pin(a, id, pin);
        if r.ok { return r }
        if n == 0 || r.locked > worst.locked || (r.locked == worst.locked && r.left < worst.left) { worst = r }
    }
    worst
}

/// A parent of this child (or the admin of a child without parents) approves with their PIN. Nobody has a
/// PIN: there is nobody to ask, `soft` decides.
pub fn parent_ok(a: &App, child: Option<i64>, pin: Option<&str>, soft: bool) -> bool {
    let ids = approvers(a, child);
    if ids.is_empty() { return soft }
    pin.map(|p| check_any(a, &ids, p).ok).unwrap_or(false)
}

/// The signed-in profile, unless it has a PIN that was not entered since Obsydyn started: then nobody is signed in.
pub fn actor(a: &App) -> Option<i64> { signed(a).filter(|i| waiting(a) != Some(*i)) }

fn waiting(a: &App) -> Option<i64> { a.store.get_setting(None, "pinwait").ok().flatten().and_then(|s| s.parse().ok()) }

/// On start and after sleep: the last profile does not count as signed in until its PIN was entered.
/// True when that profile has a PIN and is now waiting for it.
pub fn lock_at_start(a: &App) -> bool {
    let pinned = signed(a).filter(|i| a.store.profile_pin(&ProfileId(*i)).ok().flatten().is_some());
    let _ = a.store.set_setting(None, "pinwait", &pinned.map(|i| i.to_string()).unwrap_or_default());
    pinned.is_some()
}

/// A profile is waiting at its PIN pad.
pub fn pin_waiting(a: &App) -> bool { waiting(a).is_some() }

/// The interface after sleep. Only ever locks, so anyone may call it.
#[tauri::command(async)]
pub fn profile_lock(app: Shared) -> Result<bool, String> { Ok(lock_at_start(&*app.lock().map_err(err)?)) }

/// The profile this PC was last used with (the interface keeps it as `last_profile`), PIN entered or not.
/// For rules and counting, which must not stop at the PIN pad; never for showing its data.
pub fn signed(a: &App) -> Option<i64> {
    let ps = a.store.list_profiles().ok()?;
    let want = a.store.get_setting(None, "last_profile").ok().flatten().and_then(|s| s.parse::<i64>().ok());
    // "none": the signed-in profile was removed, so nobody is signed in until someone is picked
    if a.store.get_setting(None, "last_profile").ok().flatten().as_deref() == Some("none") { return None }
    want.filter(|w| ps.iter().any(|p| p.id.as_ref().map(|i| i.0) == Some(*w))).or_else(|| ps.first().and_then(|p| p.id.as_ref().map(|i| i.0)))
}

#[derive(Serialize)]
pub struct RemoveAsk {
    /// Empty: allowed. Else why not: "missing", "last", "adult" or "child".
    refused: String,
    /// Whose PIN is asked (empty: none).
    names: Vec<String>,
    secs: u64, games: u64, linked: bool,
    /// Games whose saves Obsydyn keeps for this profile.
    saves: Vec<String>,
}

/// What removing a profile needs and takes with it.
#[tauri::command(async)]
pub fn delete_ask(app: Shared, h: tauri::AppHandle, id: i64) -> Result<RemoveAsk, String> {
    let root = tauri::Manager::path(&h).app_data_dir().map_err(err)?.join("saves");
    let folders = obsydyn_core::saves::SaveSwap::new(&root).players().remove(&id).unwrap_or_default();
    let a = app.lock().map_err(err)?;
    let acc = a.store.accounts().map_err(err)?;
    let (refused, ids) = match acc.removal(signed(&a), id) { Removal::Refused(w) => (w.to_string(), Vec::new()), Removal::Free => (String::new(), Vec::new()), Removal::Pin(v) => (String::new(), v) };
    let names = a.store.list_profiles().map_err(err)?.into_iter().filter(|p| p.id.as_ref().is_some_and(|i| ids.contains(&i.0))).map(|p| p.name).collect();
    let (secs, games) = a.store.play_totals(&ProfileId(id)).map_err(err)?;
    let linked = a.store.get_setting(Some(&ProfileId(id)), "online_linked").ok().flatten().is_some_and(|v| !v.is_empty());
    Ok(RemoveAsk { refused, names, secs, games, linked, saves: crate::savex::titles(&a, &folders) })
}

/// The rules of a removal, checked here and not only in the interface. `ok: false` is a wrong or missing PIN;
/// the error is the reason it is not allowed at all.
pub fn may_remove(a: &App, id: i64, pin: Option<&str>) -> Result<PinResult, String> {
    match a.store.accounts().map_err(err)?.removal(signed(a), id) {
        Removal::Refused(why) => Err(why.into()),
        Removal::Free => Ok(PinResult { ok: true, ..Default::default() }),
        Removal::Pin(ids) => Ok(match pin { Some(p) if !p.is_empty() => check_any(a, &ids.into_iter().map(ProfileId).collect::<Vec<_>>(), p), _ => PinResult { left: 5, ..Default::default() } }),
    }
}

/// Signs a profile in: with its PIN when it has one (hashed, counted and locked out like every PIN), then it
/// is the signed-in profile (`last_profile`). Only this writes `last_profile`.
pub fn sign_in(a: &App, profile: i64, pin: Option<&str>) -> PinResult {
    let pid = ProfileId(profile);
    if !a.store.list_profiles().map(|p| p.iter().any(|x| x.id.as_ref() == Some(&pid))).unwrap_or(false) { return PinResult::default() }
    let r = check_pin(a, &pid, pin.unwrap_or(""));
    if r.ok { let _ = a.store.set_setting(None, "last_profile", &profile.to_string()); let _ = a.store.set_setting(None, "pinwait", ""); }
    r
}

/// The guest has no rules of its own, so opening it needs what a new profile needs. A guest that is already
/// signed in stays.
pub fn may_open(a: &App, profile: i64, parent: Option<&str>) -> bool {
    let guest = a.store.accounts().map(|x| x.role(profile) == Some(obsydyn_core::accounts::Role::Guest)).unwrap_or(true);
    !guest || (signed(a) == Some(profile) && !pin_waiting(a)) || may_add(a, parent)
}

#[tauri::command(async)]
pub fn profile_sign_in(app: Shared, profile: i64, pin: Option<String>, parent: Option<String>) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    if !may_open(&a, profile, parent.as_deref()) { return Err("parent_pin".into()) }
    Ok(sign_in(&a, profile, pin.as_deref()))
}

/// May the signed-in profile read the private data (stats, library, trophies, Wrapped) of `target`?
pub fn may_read(a: &App, target: i64) -> bool {
    // the PIN pad is up, or the signed-in profile was removed: nothing private behind it
    if waiting(a).is_some() || a.store.get_setting(None, "last_profile").ok().flatten().as_deref() == Some("none") { return false }
    match (actor(a), a.store.accounts()) { (Some(x), Ok(acc)) => acc.get(target).is_none() || acc.can_read(x, target), _ => true }
}

fn has_child(a: &App) -> bool { a.store.accounts().map(|x| x.list.iter().any(|p| p.child)).unwrap_or(true) }

/// The local API starts games: where a child profile exists, its token and switch are a parent's.
pub fn api_guarded(a: &App) -> bool { has_child(a) && has_parent(a) }
pub fn api_allowed(a: &App, pin: Option<&str>) -> bool { !has_child(a) || parent_ok(a, None, pin, true) }
/// Is the signed-in profile a child or a guest?
pub fn is_young(a: &App, profile: i64) -> bool { a.store.accounts().map(|x| !x.is_adult(profile)).unwrap_or(true) }

/// A new profile has no rules, so where family rules and a parent PIN exist it needs that PIN, unless an adult
/// who entered their own PIN is signed in. First set-up and homes without rules are not asked.
pub fn may_add(a: &App, pin: Option<&str>) -> bool {
    if !has_parent(a) { return true }
    if !family_ruled(a).unwrap_or(true) { return true }
    if actor(a).is_some_and(|m| !is_young(a, m) && a.store.profile_pin(&ProfileId(m)).ok().flatten().is_some()) { return true }
    parent_ok(a, None, pin, false)
}
#[tauri::command(async)]
pub fn pin_check(app: Shared, profile: i64, pin: String) -> Result<PinResult, String> {
    Ok(check_pin(&*app.lock().map_err(err)?, &ProfileId(profile), &pin))
}

/// Is this the PIN of a parent of that child (no profile: of the admin or any parent)? Without any PIN set up everything is ok.
#[tauri::command(async)]
pub fn parent_check(app: Shared, pin: String, profile: Option<i64>) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    Ok(check_any(&a, &approvers(&a, profile), &pin))
}

/// Sets or (empty) removes a profile's PIN. Changing an existing one needs the old PIN or the parent PIN.
#[tauri::command(async)]
pub fn pin_set(app: Shared, profile: i64, pin: String, current: Option<String>) -> Result<PinResult, String> {
    if !pin.is_empty() && (pin.len() != 4 || !pin.chars().all(|c| c.is_ascii_digit())) { return Err("A PIN has 4 digits".into()) }
    set_pin(&*app.lock().map_err(err)?, profile, &pin, current)
}

fn set_pin(a: &App, profile: i64, pin: &str, current: Option<String>) -> Result<PinResult, String> {
    let pid = ProfileId(profile);
    let stored = a.store.profile_pin(&pid).map_err(err)?;
    if stored.as_deref() == Some(family::PIN_LOCKED) {
        // locked by a restore: an adult's PIN, and only for a new PIN
        if pin.is_empty() { return Err("A PIN has 4 digits".into()) }
        let ids = approvers(a, Some(profile));
        let r = if ids.is_empty() { PinResult::default() } else { check_any(a, &ids, &current.unwrap_or_default()) };
        if !r.ok { return Ok(r) }
        let _ = a.store.set_setting(None, &format!("pinlock:{profile}"), "");
    } else if stored.is_some() {
        let cur = current.unwrap_or_default();
        let own = check_pin(a, &pid, &cur);
        // a child's PIN can also be reset by its parents; an adult's only by the adult
        let child = a.store.accounts().map(|x| x.is_child(profile)).unwrap_or(false);
        if !own.ok && !(child && parent_ok(a, Some(profile), Some(&cur), false)) { return Ok(own) }
    }
    a.store.set_profile_pin(&pid, pin).map_err(err)?;
    // wrong tries counted against the old PIN must not lock the new one
    let _ = a.store.set_setting(None, &format!("pinlock:{profile}"), "");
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
    if a.store.profile_pin(pid).map_err(err)?.as_deref() == Some(family::PIN_LOCKED) { return Err("An adult has to set a new PIN".into()) }
    let lock = a.store.get_setting(None, &format!("pinlock:{}", pid.0)).ok().flatten().map(|s| Lock::parse(&s)).unwrap_or_default();
    if lock.recent_fails(now, FORGET_WINDOW) < 5 { return Err("Try the PIN 5 times first".into()) }
    if rules_in_use(a, pid)? { return Err("Family rules are set up, so the PIN can only be removed by a parent".into()) }
    Ok(())
}

/// Do a profile's settings hold a family rule: a child, a time limit, a bedtime or age limit on any day, or a
/// managed online account.
fn has_rules(s: &BTreeMap<String, String>) -> bool {
    let on = |k: &str, v: &str| s.get(k).map(String::as_str) == Some(v);
    on("child", "true") || on("online_managed", "1") || week_limits(s).iter().any(Option::is_some) || (0..7).any(|d| bed_for(s, d).is_some()) || rules_of(s).age.is_some()
}

/// Does this home use family rules at all? A profile with rules, or time codes and locks (kidtime.rs).
fn family_ruled(a: &App) -> Result<bool, String> {
    let profiles = a.store.list_profiles().map_err(err)?;
    Ok(profiles.iter().filter_map(|p| p.id.as_ref()).any(|id| has_rules(&settings_of(a, id))) || super::kidtime::in_use(a, unix()))
}

/// Do family rules rely on a parent PIN? Any family rule, a chosen family manager, or shared games that this
/// profile's PIN approves.
fn rules_in_use(a: &App, pid: &ProfileId) -> Result<bool, String> {
    if family_ruled(a)? { return Ok(true) }
    let profiles = a.store.list_profiles().map_err(err)?;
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
    let acc = a.store.accounts().map_err(err)?;
    // the older single "family manager" is the PC admin now
    let key = if key == "family_manager" { "pc_admin".to_string() } else { key };
    let ids = match (key.as_str(), profile) {
        // only the PC admin chooses the PC admin
        ("pc_admin", _) => approvers(&a, Some(ADMIN_ONLY)),
        (_, Some(c)) => approvers(&a, Some(c)),
        (_, None) => approvers(&a, None),
    };
    let r = check_any(&a, &ids, pin.as_deref().unwrap_or(""));
    if !r.ok { return Ok(r) }
    match key.as_str() {
        "pc_admin" => {
            let id = value.trim().parse::<i64>().map_err(|_| "Choose an adult".to_string())?;
            if !acc.is_adult(id) { return Err("Only an adult can be the PC admin".into()) }
            a.store.set_setting(None, "pc_admin", &id.to_string()).map_err(err)?;
            // the old key stays in step, so an older Obsydyn still finds its manager
            a.store.set_setting(None, "family_manager", &id.to_string()).map_err(err)?;
            return Ok(PinResult { ok: true, ..Default::default() });
        }
        "parents" => {
            let (Some(c), ids) = (profile, parse_ids(&value)) else { return Err("A child is needed".into()) };
            if !acc.valid_parents(c, &ids) { return Err("Only adults can be parents".into()) }
            a.store.set_setting(Some(&ProfileId(c)), "parents", &join_ids(&ids)).map_err(err)?;
            return Ok(PinResult { ok: true, ..Default::default() });
        }
        _ => {}
    }
    a.store.set_setting(profile.map(ProfileId).as_ref(), &key, &value).map_err(err)?;
    Ok(PinResult { ok: true, ..Default::default() })
}

#[derive(Serialize)]
pub struct AcctView { id: i64, /// "adult", "child" or "guest"
    role: &'static str, admin: bool, parents: Vec<i64>, has_pin: bool, /// the signed-in profile manages this child
    mine: bool }

#[derive(Serialize)]
pub struct AccountsView { admin: Option<i64>, actor: Option<i64>, list: Vec<AcctView> }

/// Roles and links only (never private data): who is adult, child or guest, who is parent of whom, who is admin.
#[tauri::command(async)]
pub fn accounts_get(app: Shared) -> Result<AccountsView, String> {
    let a = app.lock().map_err(err)?;
    let acc = a.store.accounts().map_err(err)?;
    let me = actor(&a);
    let list = acc.list.iter().map(|x| AcctView {
        id: x.id, role: match acc.role(x.id) { Some(obsydyn_core::accounts::Role::Child) => "child", Some(obsydyn_core::accounts::Role::Guest) => "guest", _ => "adult" },
        admin: acc.is_admin(x.id), parents: acc.parents_of(x.id), has_pin: x.pin, mine: me.is_some_and(|m| acc.can_manage(m, x.id)),
    }).collect();
    Ok(AccountsView { admin: acc.admin(), actor: me, list })
}

/// Called on start: hashes PINs older versions kept as plain text.
pub fn migrate(a: &App) { let _ = a.store.migrate_pins(); let _ = a.store.migrate_accounts(); lock_at_start(a); }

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

/// The bedtime of the night that starts on `weekday` (0 = Monday), in minutes of the day. With `bedtime_wd` on every
/// night has its own (`bed_d0`..`bed_d6`, empty or "off" = no bedtime that night); otherwise `bedtime` counts every night.
pub fn bed_for(s: &BTreeMap<String, String>, weekday: u8) -> Option<i32> {
    let g = |k: &str| s.get(k).map(String::as_str).unwrap_or("");
    if g("bedtime_wd") == "true" { return family::parse_hhmm(g(&format!("bed_d{}", weekday.min(6)))) }
    family::parse_hhmm(g("bedtime"))
}

/// The night that is active at `t`: (bedtime, wake-up). A night belongs to the weekday it starts on, so in the morning
/// hours before wake-up the night that began the day before counts (Friday's bedtime still rules Saturday 02:00, also a bedtime of 00:30).
pub fn bed_rule(s: &BTreeMap<String, String>, t: &family::Local) -> Option<(i32, i32)> {
    let wake = family::parse_hhmm(s.get("wake").map(String::as_str).unwrap_or("")).unwrap_or(family::WAKE_DEFAULT);
    let wd = if t.minutes < wake { (t.weekday + 6) % 7 } else { t.weekday };
    bed_for(s, wd).map(|b| (b, wake))
}

pub struct Rules { pub limit_secs: Option<u64>, pub mode: String, pub bed: Option<(i32, i32)>, pub age: Option<u8> }

pub fn rules_of(s: &BTreeMap<String, String>) -> Rules { rules_at(s, &now()) }

pub fn rules_at(s: &BTreeMap<String, String>, t: &family::Local) -> Rules {
    let g = |k: &str| s.get(k).map(String::as_str).unwrap_or("");
    Rules {
        limit_secs: limit_for(s, t.weekday),
        mode: if g("limit_mode").is_empty() { "quit".into() } else { g("limit_mode").to_string() },
        bed: bed_rule(s, t),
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
    let parent = pin.is_some() && !approvers(a, Some(pid.0)).is_empty() && check_any(a, &approvers(a, Some(pid.0)), pin.unwrap_or("")).ok;
    if let Some(r) = super::kidtime::gate(a, gid, &g.title, parent, pid.0) { log("refused_locked"); return Some(r) }
    let kid_time = super::kidtime::active_for(a, gid, pid.0);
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
            // `parent` already checked this PIN: a second check would count one wrong try twice
            let ok = if approvers(a, Some(pid.0)).is_empty() { approved } else { parent };
            if ok {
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
    if !may_read(&a, profile) { return Err("This profile's data is private".into()) }
    let pid = ProfileId(profile);
    let r = rules_of(&settings_of(&a, &pid));
    let t = now();
    let (used, bonus) = a.store.daily(&pid, t.day).map_err(err)?;
    let ok_until = a.store.get_setting(Some(&pid), "bed_ok").ok().flatten().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    Ok(Status { used, limit: r.limit_secs, week: week_limits(&settings_of(&a, &pid)), weekday: t.weekday, bonus, bed_left: r.bed.map(|(b, w)| family::bed_left(b, w, t.minutes)), bed_ok: ok_until > unix(), mode: r.mode, has_parent_pin: !approvers(&a, Some(profile)).is_empty() })
}

/// Extra time today, with the parent PIN.
#[tauri::command(async)]
pub fn family_extra(app: Shared, profile: i64, minutes: u64, pin: String) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    let r = check_any(&a, &approvers(&a, Some(profile)), &pin);
    if !r.ok { return Ok(r) }
    a.store.add_bonus(&ProfileId(profile), now().day, minutes.clamp(1, 240) * 60).map_err(err)?;
    Ok(PinResult { ok: true, ..Default::default() })
}

/// When "no bedtime tonight" ends: the next wake-up time after `minutes` (minutes of the day), as Unix seconds.
pub fn skip_until(now: u64, minutes: i32, wake: i32) -> u64 {
    let to = (wake - minutes).rem_euclid(1440);
    now + (if to == 0 { 1440 } else { to }) as u64 * 60
}

/// A parent lets a child stay up one evening: games are not ended until the next wake-up time. `on` false takes it back.
#[tauri::command(async)]
pub fn family_bed_skip(app: Shared, profile: i64, on: bool, pin: String) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    let r = check_any(&a, &approvers(&a, Some(profile)), &pin);
    if !r.ok { return Ok(r) }
    let pid = ProfileId(profile);
    let wake = family::parse_hhmm(&a.store.get_setting(Some(&pid), "wake").ok().flatten().unwrap_or_default()).unwrap_or(family::WAKE_DEFAULT);
    let until = if on { skip_until(unix(), now().minutes, wake) } else { 0 };
    a.store.set_setting(Some(&pid), "bed_ok", &until.to_string()).map_err(err)?;
    let _ = a.store.log_family(&pid, now().day, if on { "bed_skip" } else { "bed_skip_off" }, "");
    Ok(PinResult { ok: true, ..Default::default() })
}

#[derive(Serialize)]
pub struct Report { /// seven days, oldest first: (date as YYYY-MM-DD, weekday 0 = Monday, seconds)
    days: Vec<(String, u8, u64)>, top: Vec<(String, u64)>, /// (kind, count) of limits hit and refused starts this week
    hits: Vec<(String, u32)>, total: u64 }

#[tauri::command(async)]
pub fn family_report(app: Shared, profile: i64) -> Result<Report, String> {
    let a = app.lock().map_err(err)?;
    if !may_read(&a, profile) { return Err("Only the parents of this child see the report".into()) }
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

/// `Ok(None)`: Steam answered and has no rating. `Err`: no answer (offline, too many requests).
type AgeAnswer = Result<Option<(u8, String)>, ()>;

fn fetch_age(appid: &str) -> AgeAnswer {
    let url = format!("https://store.steampowered.com/api/appdetails?appids={appid}&cc=us&l=english");
    let v: serde_json::Value = ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(8)).build().get(&url).call().map_err(|_| ())?.into_json().map_err(|_| ())?;
    let d = &v[appid];
    match d["success"].as_bool() {
        Some(true) => Ok(family::age_from_details(&d["data"])),
        Some(false) => Ok(None),
        None => Err(()),
    }
}

/// What to remember for an answer; nothing when there was none, so the next start asks again.
fn age_entry(r: AgeAnswer, now: u64) -> Option<String> {
    Some(match r.ok()? { Some((age, label)) => format!("{age}|{label}"), None => format!("?|{now}") })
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
        let Some(v) = age_entry(r, unix()) else { continue };
        let _ = a.store.set_setting(None, &format!("age:{id}"), &v);
        n += 1;
    }
    Ok(n)
}

/// A parent allows (or stops allowing) one game for every age limit.
#[tauri::command(async)]
pub fn age_allow(app: Shared, game: String, allow: bool, pin: Option<String>) -> Result<PinResult, String> {
    let a = app.lock().map_err(err)?;
    let r = check_any(&a, &approvers(&a, None), pin.as_deref().unwrap_or(""));
    if !r.ok { return Ok(r) }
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
            let Ok(mut a) = crate::hangdiag::lock_app(&st, "family tick") else { continue };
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
        let kid_time = super::kidtime::active_for(a, &game, pid.0);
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
        (App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 }, parent, kid, g)
    }

    /// Five wrong tries on the parent's PIN, then: may "Forgot PIN" remove it?
    fn forgettable(set: impl Fn(&App, &ProfileId)) -> bool {
        let (a, parent, kid, _) = app();
        a.store.set_profile_pin(&parent, "4711").unwrap();
        for _ in 0..5 { let _ = check_pin(&a, &parent, "0000"); }
        set(&a, &kid);
        may_forget(&a, &parent, unix()).is_ok()
    }

    #[test]
    fn every_kind_of_family_rule_stops_forgot_pin() {
        assert!(forgettable(|_, _| {}), "a home without family rules keeps it");
        for (k, v) in [("child", "true"), ("limit", "60"), ("bedtime", "20:00"), ("age", "12"), ("online_managed", "1")] {
            assert!(!forgettable(|a, kid| a.store.set_setting(Some(kid), k, v).unwrap()), "{k}");
        }
        // only one night or one day of the week
        assert!(!forgettable(|a, kid| { a.store.set_setting(Some(kid), "bedtime_wd", "true").unwrap(); a.store.set_setting(Some(kid), "bed_d4", "21:00").unwrap() }));
        assert!(!forgettable(|a, kid| { a.store.set_setting(Some(kid), "limit_wd", "true").unwrap(); a.store.set_setting(Some(kid), "limit_d5", "30").unwrap() }));
        for locks in ["1", "kids", "p2"] { assert!(!forgettable(|a, _| a.store.set_setting(None, "kt:locked", locks).unwrap()), "{locks}"); }
        // a running and a run-out session
        for ends in [unix() + 600, 1] {
            assert!(!forgettable(|a, _| a.store.set_setting(None, "kt:session", &format!("{{\"game\":null,\"secs\":600,\"armed\":1,\"ends\":{ends},\"warned\":0,\"quit_at\":null,\"how\":\"code\",\"profile\":null}}")).unwrap()));
        }
        assert!(!forgettable(|a, _| super::super::kidtime::grant(a, None, 60, "code", unix(), None)));
        // the code was used up and the console opened again: still a home with time codes
        assert!(!forgettable(|a, _| a.store.set_setting(None, "kt:used", &unix().to_string()).unwrap()));
        assert!(forgettable(|a, _| a.store.set_setting(None, "kt:used", "1").unwrap()));
    }

    #[test]
    fn the_guest_and_new_profiles_need_a_parent_where_rules_are() {
        let (a, parent, kid, _) = app();
        let guest = a.store.add_profile(&Profile::guest("Guest")).unwrap();
        a.store.set_profile_pin(&parent, "4711").unwrap();
        a.store.set_setting(None, "last_profile", &kid.0.to_string()).unwrap();
        assert!(may_open(&a, guest.0, None) && may_add(&a, None), "no family rules, nothing is asked");
        a.store.set_setting(Some(&kid), "child", "true").unwrap();
        assert!(!may_open(&a, guest.0, None) && !may_open(&a, guest.0, Some("0000")) && !may_add(&a, None));
        assert!(may_open(&a, guest.0, Some("4711")) && may_open(&a, kid.0, None) && may_open(&a, parent.0, None));
        // a signed-in guest stays; a parent who entered their PIN is not asked
        a.store.set_setting(None, "last_profile", &guest.0.to_string()).unwrap();
        assert!(may_open(&a, guest.0, None));
        assert!(sign_in(&a, parent.0, Some("4711")).ok);
        assert!(may_open(&a, guest.0, None) && may_add(&a, None));
    }

    #[test]
    fn a_failed_age_lookup_is_not_remembered() {
        assert_eq!(age_entry(Err(()), 5), None);
        assert_eq!(age_entry(Ok(None), 5).as_deref(), Some("?|5"));
        assert_eq!(age_entry(Ok(Some((16, "PEGI 16".into()))), 5).as_deref(), Some("16|PEGI 16"));
    }

    #[test]
    fn after_sleep_a_pin_profile_waits_again_and_others_do_not() {
        let (a, parent, kid, _) = app();
        a.store.set_profile_pin(&parent, "4711").unwrap();
        assert!(sign_in(&a, parent.0, Some("4711")).ok);
        assert!(lock_at_start(&a));
        assert!(pin_waiting(&a) && actor(&a).is_none() && !may_read(&a, parent.0));
        assert!(!sign_in(&a, parent.0, Some("0000")).ok && actor(&a).is_none());
        assert!(sign_in(&a, parent.0, Some("4711")).ok && actor(&a) == Some(parent.0));
        assert!(sign_in(&a, kid.0, None).ok);
        assert!(!lock_at_start(&a));
        assert_eq!(actor(&a), Some(kid.0));
    }

    #[test]
    fn a_profile_locked_by_a_restore_only_opens_with_a_new_pin_from_an_adult() {
        let (a, parent, kid, _) = app();
        a.store.set_setting(Some(&kid), "child", "true").unwrap();
        a.store.set_profile_pin(&parent, "4711").unwrap();
        a.store.set_profile_pin(&kid, "2222").unwrap();
        let lock = |p: &ProfileId| a.store.set_profile_pin(p, "1111").and_then(|_| Ok(())).unwrap();
        lock(&kid);
        a.store.put_locked_pin(&kid).unwrap();
        assert_eq!(a.store.list_profiles().unwrap()[1].pin.as_deref(), Some(family::PIN_LOCKED));
        assert_eq!(a.store.migrate_pins().unwrap(), 0, "the mark is not hashed into a PIN");
        for pin in [None, Some("1111"), Some("2222"), Some("locked"), Some("")] { assert!(!sign_in(&a, kid.0, pin).ok, "{pin:?}"); }
        assert!(may_forget(&a, &kid, unix()).is_err());
        assert!(set_pin(&a, kid.0, "", Some("4711".into())).is_err(), "not just removed");
        assert!(!set_pin(&a, kid.0, "3333", Some("0000".into())).unwrap().ok);
        assert!(!set_pin(&a, kid.0, "3333", None).unwrap().ok);
        assert!(!may_remove(&a, kid.0, None).unwrap().ok);
        assert!(set_pin(&a, kid.0, "3333", Some("4711".into())).unwrap().ok);
        assert!(sign_in(&a, kid.0, Some("3333")).ok);
    }

    #[test]
    fn a_removal_is_checked_here_with_the_pin() {
        let (a, parent, kid, _) = app();
        a.store.set_setting(Some(&kid), "child", "true").unwrap();
        a.store.set_profile_pin(&parent, "4711").unwrap();
        a.store.set_setting(None, "last_profile", &kid.0.to_string()).unwrap();
        // the signed-in child: no PIN and a wrong PIN do not remove anything, its own or the parent
        for target in [kid.0, parent.0] {
            if target == parent.0 { assert_eq!(may_remove(&a, target, Some("4711")).err().as_deref(), Some("adult")); continue }
            for pin in [None, Some(""), Some("0000")] { assert!(!may_remove(&a, target, pin).unwrap().ok, "{pin:?}"); }
            assert!(may_remove(&a, target, Some("4711")).unwrap().ok);
        }
        // wrong tries are counted and lock out, also for the right PIN
        for _ in 0..8 { let _ = may_remove(&a, kid.0, Some("0000")); }
        assert!(!may_remove(&a, kid.0, Some("4711")).unwrap().ok, "locked");
        // after the signed-in profile is gone, nobody is signed in
        a.store.set_setting(None, "last_profile", "none").unwrap();
        assert_eq!(actor(&a), None);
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
    /// Two adults (Ada admin, Bo) with PINs, Cy is Ada's child, Di is the child of both.
    fn two_families() -> (App, ProfileId, ProfileId, ProfileId, ProfileId, Game) {
        let (a, ada, bo, g) = app();
        let (cy, di) = (a.store.add_profile(&Profile::full("Cy")).unwrap(), a.store.add_profile(&Profile::full("Di")).unwrap());
        a.store.set_profile_pin(&ada, "1111").unwrap();
        a.store.set_profile_pin(&bo, "2222").unwrap();
        for k in [&cy, &di] { a.store.set_setting(Some(k), "child", "true").unwrap() }
        a.store.set_setting(Some(&cy), "parents", &ada.0.to_string()).unwrap();
        a.store.set_setting(Some(&di), "parents", &format!("{},{}", ada.0, bo.0)).unwrap();
        a.store.set_setting(None, "pc_admin", &ada.0.to_string()).unwrap();
        (a, ada, bo, cy, di, g)
    }

    #[test]
    fn only_a_childs_own_parents_approve_for_that_child() {
        let (a, ada, bo, cy, di, _) = two_families();
        assert!(parent_ok(&a, Some(cy.0), Some("1111"), false), "Ada is Cy's parent");
        assert!(!parent_ok(&a, Some(cy.0), Some("2222"), false), "Bo is not");
        assert!(parent_ok(&a, Some(di.0), Some("2222"), false) && parent_ok(&a, Some(di.0), Some("1111"), false), "both parents of Di");
        assert!(!parent_ok(&a, Some(di.0), Some("9999"), false) && !parent_ok(&a, Some(di.0), None, false));
        assert_eq!(approvers(&a, Some(cy.0)), vec![ada.clone()]);
        assert_eq!(approvers(&a, Some(bo.0)), vec![bo.clone()], "an adult is approved by the adult alone");
        assert_eq!(approvers(&a, None), vec![ada, bo]);
    }

    #[test]
    fn one_parents_right_pin_is_no_wrong_try_for_the_other() {
        let (a, ada, _bo, _cy, di, _) = two_families();
        for _ in 0..8 { assert!(parent_ok(&a, Some(di.0), Some("2222"), false), "Bo, listed second") }
        assert!(check_pin(&a, &ada, "1111").ok, "Ada was not locked out");
        // a wrong PIN still counts for both
        for _ in 0..5 { assert!(!parent_ok(&a, Some(di.0), Some("9999"), false)) }
        assert!(!parent_ok(&a, Some(di.0), Some("2222"), false), "locked after five wrong tries");
    }

    #[test]
    fn a_bedtime_exception_and_extra_time_follow_the_parents() {
        let (a, ada, _bo, cy, _di, g) = two_families();
        let m = now().minutes;
        let bed = (m - 1).rem_euclid(1440);
        a.store.set_setting(Some(&cy), "bedtime", &format!("{:02}:{:02}", bed / 60, bed % 60)).unwrap();
        a.store.set_setting(Some(&cy), "wake", &format!("{:02}:{:02}", ((bed + 600) % 1440) / 60, ((bed + 600) % 1440) % 60)).unwrap();
        assert_eq!(gate(&a, &g, &cy, true, Some("2222")).unwrap().status, "bedtime", "Bo's PIN does not release Cy");
        assert!(gate(&a, &g, &cy, false, Some("1111")).is_none(), "Ada's does");
        assert!(check_any(&a, &approvers(&a, Some(cy.0)), "2222").ok == false);
        let _ = ada;
    }

    fn m(h: i32, mi: i32) -> i32 { h * 60 + mi }
    fn at(weekday: u8, minutes: i32) -> family::Local { family::Local { day: 20000, minutes, weekday } }
    fn set(pairs: &[(&str, &str)]) -> BTreeMap<String, String> { pairs.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect() }

    #[test]
    fn every_night_can_have_its_own_bedtime_and_a_night_belongs_to_the_day_it_starts() {
        // Friday (4) 22:30, Saturday (5) 23:30, school nights 20:00, Sunday (6) none
        let s = set(&[("bedtime_wd", "true"), ("bed_d0", "20:00"), ("bed_d1", "20:00"), ("bed_d2", "20:00"), ("bed_d3", "20:00"), ("bed_d4", "22:30"), ("bed_d5", "23:30"), ("bed_d6", "off"), ("wake", "07:00")]);
        assert_eq!(bed_rule(&s, &at(2, m(19, 0))), Some((m(20, 0), m(7, 0))), "Wednesday evening");
        assert_eq!(bed_rule(&s, &at(4, m(22, 0))), Some((m(22, 30), m(7, 0))), "Friday evening");
        // Saturday 01:00 still belongs to Friday's night (22:30), not to Saturday's (23:30)
        let r = bed_rule(&s, &at(5, m(1, 0))).unwrap();
        assert_eq!(r.0, m(22, 30));
        assert!(family::bed_left(r.0, r.1, m(1, 0)) <= 0, "past bedtime at 01:00");
        assert!(family::bed_left(r.0, r.1, m(8, 0)) > 0, "after wake-up the day is free");
        // Sunday has no bedtime; Monday 03:00 follows Sunday's night: none
        assert_eq!(bed_rule(&s, &at(6, m(23, 0))), None);
        assert_eq!(bed_rule(&s, &at(0, m(3, 0))), None);
        // Monday morning after wake-up uses Monday's own
        assert_eq!(bed_rule(&s, &at(0, m(12, 0))).map(|b| b.0), Some(m(20, 0)));
        // the old single bedtime counts every night when the switch is off
        let flat = set(&[("bedtime", "21:00"), ("bed_d4", "23:00")]);
        assert_eq!(bed_rule(&flat, &at(4, m(20, 0))).map(|b| b.0), Some(m(21, 0)));
        assert_eq!(rules_at(&flat, &at(4, m(20, 0))).bed.map(|b| b.0), Some(m(21, 0)));
        assert!(is_protected("bed_d3") && is_protected("bedtime_wd") && !is_protected("bed_d7") && !is_protected("bed_d"));
    }

    #[test]
    fn the_bedtime_exception_lasts_until_the_next_wake_up_and_holds_the_gate_open() {
        let now = 1_000_000u64;
        assert_eq!(skip_until(now, m(21, 0), m(7, 0)), now + 10 * 3600, "21:00 to 07:00");
        assert_eq!(skip_until(now, m(2, 0), m(7, 0)), now + 5 * 3600);
        assert_eq!(skip_until(now, m(7, 0), m(7, 0)), now + 24 * 3600);
        let (a, _ada, _bo, cy, _di, g) = two_families();
        let t = now_min();
        let bed = (t - 1).rem_euclid(1440);
        a.store.set_setting(Some(&cy), "bedtime", &format!("{:02}:{:02}", bed / 60, bed % 60)).unwrap();
        a.store.set_setting(Some(&cy), "wake", &format!("{:02}:{:02}", ((bed + 600) % 1440) / 60, ((bed + 600) % 1440) % 60)).unwrap();
        assert_eq!(gate(&a, &g, &cy, false, None).unwrap().status, "bedtime");
        a.store.set_setting(Some(&cy), "bed_ok", &skip_until(unix(), t, (bed + 600) % 1440).to_string()).unwrap();
        assert!(gate(&a, &g, &cy, false, None).is_none(), "a parent allowed tonight");
        a.store.set_setting(Some(&cy), "bed_ok", "0").unwrap();
        assert_eq!(gate(&a, &g, &cy, false, None).unwrap().status, "bedtime", "taken back");
    }
    fn now_min() -> i32 { now().minutes }

    #[test]
    fn private_data_is_read_by_the_owner_and_the_parents_only() {
        let (a, ada, bo, cy, di, _) = two_families();
        let sign_in = |p: &ProfileId| a.store.set_setting(None, "last_profile", &p.0.to_string()).unwrap();
        sign_in(&ada);
        assert!(may_read(&a, ada.0) && may_read(&a, cy.0) && may_read(&a, di.0));
        assert!(!may_read(&a, bo.0), "not even the admin reads another adult");
        sign_in(&bo);
        assert!(may_read(&a, bo.0) && may_read(&a, di.0) && !may_read(&a, cy.0) && !may_read(&a, ada.0));
        sign_in(&cy);
        assert!(may_read(&a, cy.0) && !may_read(&a, di.0) && !may_read(&a, ada.0));
    }

    #[test]
    fn rules_and_the_pc_admin_are_protected_and_the_old_manager_key_is_the_admin() {
        assert!(is_protected("parents") && is_protected("pc_admin") && is_protected("child"));
        assert!(is_internal("acct_v"));
        let (a, ada, _bo, _, _, _) = two_families();
        assert_eq!(manager(&a), Some(ada.clone()));
        assert_eq!(parent_id(&a), Some(ada.0));
        assert!(is_parent_account(&a, ada.0));
    }

    #[test]
    fn a_pin_not_entered_since_the_start_is_not_signed_in() {
        let (a, ada, _bo, cy, _di, _) = two_families();
        assert!(sign_in(&a, ada.0, Some("1111")).ok);
        migrate(&a);
        assert_eq!((actor(&a), signed(&a)), (None, Some(ada.0)));
        assert!(!may_read(&a, ada.0) && !may_read(&a, cy.0), "nothing private behind the PIN pad");
        assert!(!sign_in(&a, ada.0, None).ok && actor(&a).is_none());
        assert!(sign_in(&a, ada.0, Some("1111")).ok);
        assert!(actor(&a) == Some(ada.0) && may_read(&a, ada.0));
        // a profile without a PIN is signed in at once
        assert!(sign_in(&a, cy.0, None).ok);
        migrate(&a);
        assert_eq!(actor(&a), Some(cy.0));
    }

    #[test]
    fn a_child_cannot_add_a_profile_without_a_parent() {
        let (a, ada, bo, cy, _di, _) = two_families();
        assert!(sign_in(&a, cy.0, None).ok);
        assert!(!may_add(&a, None) && !may_add(&a, Some("9999")) && may_add(&a, Some("1111")));
        assert!(!api_allowed(&a, None) && !api_allowed(&a, Some("9999")) && api_allowed(&a, Some("2222")) && api_guarded(&a));
        assert!(sign_in(&a, bo.0, Some("2222")).ok);
        assert!(may_add(&a, None), "an adult who entered their PIN");
        migrate(&a);
        assert!(!may_add(&a, None), "at the start, before the PIN");
        let _ = ada;
        // no rules: no question
        let (a, parent, _, _) = app();
        a.store.set_profile_pin(&parent, "4711").unwrap();
        assert!(may_add(&a, None) && api_allowed(&a, None) && !api_guarded(&a));
    }

    #[test]
    fn signing_in_needs_the_pin_and_the_interface_cannot_write_last_profile() {
        let (a, ada, bo, cy, _di, _) = two_families();
        assert!(is_internal("last_profile"), "settings_set refuses it");
        assert!(sign_in(&a, ada.0, Some("1111")).ok);
        assert_eq!(actor(&a), Some(ada.0));
        // Bo tries to become Ada with a wrong or no PIN: refused, Ada stays signed in
        assert!(!sign_in(&a, ada.0, Some("2222")).ok && !sign_in(&a, ada.0, None).ok);
        assert!(sign_in(&a, bo.0, Some("2222")).ok);
        assert!(!sign_in(&a, ada.0, Some("2222")).ok);
        assert_eq!(actor(&a), Some(bo.0));
        assert!(!may_read(&a, ada.0), "Bo still cannot read Ada's stats after the refused sign-in");
        // a profile without a PIN signs in without one
        assert!(sign_in(&a, cy.0, None).ok);
        assert_eq!(actor(&a), Some(cy.0));
    }

    #[test]
    fn wrong_sign_in_tries_lock_out_like_every_pin() {
        let (a, ada, _bo, _, _, _) = two_families();
        for _ in 0..5 { assert!(!sign_in(&a, ada.0, Some("0000")).ok) }
        let r = sign_in(&a, ada.0, Some("1111"));
        assert!(!r.ok && r.locked > 0, "the right PIN is refused while locked");
    }
}
