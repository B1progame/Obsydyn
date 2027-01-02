//! The parents' view, the play history and the comparison at home (beta 28). Everything here is read from the
//! local database of this PC: plays (store), the daily clock, the time per program and the family log. Nothing
//! is sent anywhere. A profile reads its own numbers and the parents of a child read the child's
//! (`familyx::may_read`); the comparison shows only people who allowed it.

use super::{err, App, Shared};
use crate::{appsx, familyx, shots};
use obsydyn_core::family;
use obsydyn_core::store::PlayRow;
use obsydyn_core::ProfileId;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};

const DAY: i64 = 86400;

fn unix() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0) }
fn day_of(t: i64, off: i64) -> i64 { (t + off).div_euclid(DAY) }
pub fn date(d: i64) -> String { let (y, m, dd) = family::civil_from_days(d); format!("{y:04}-{m:02}-{dd:02}") }
pub fn weekday(d: i64) -> u8 { ((d + 3).rem_euclid(7)) as u8 }

/// One play spread over the local days it ran through (a game left on over midnight counts on both days).
/// `secs` is the real play time; it is shared by how long the play was on each day, nothing is lost or made up.
pub fn split_play(started: i64, end: i64, secs: u64, off: i64) -> Vec<(i64, u64)> {
    if end <= 0 || secs == 0 { return Vec::new() }
    let end_day = day_of(end, off);
    if started <= 0 || started >= end || day_of(started, off) >= end_day { return vec![(end_day, secs)] }
    let span = (end - started) as u128;
    let mut out: Vec<(i64, u64)> = Vec::new();
    let mut given = 0u64;
    let mut from = started;
    for d in day_of(started, off)..=end_day {
        let to = if d == end_day { end } else { (d + 1) * DAY - off };
        let part = if d == end_day { secs - given } else { ((secs as u128 * (to - from) as u128) / span) as u64 };
        given += part;
        if part > 0 { out.push((d, part)) }
        from = to;
    }
    out
}

/// Seconds per local day and per (day, game), from the plays.
pub fn spread(plays: &[PlayRow], off: i64) -> (BTreeMap<i64, u64>, BTreeMap<(i64, String), u64>) {
    let (mut per, mut by) = (BTreeMap::new(), BTreeMap::new());
    for p in plays {
        for (d, s) in split_play(p.started, p.at, p.secs, off) {
            *per.entry(d).or_insert(0) += s;
            *by.entry((d, p.game.clone())).or_insert(0) += s;
        }
    }
    (per, by)
}

#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct Tot { pub games: u64, pub apps: u64, /// days with any play
    pub days: u32, /// the busiest day (date, seconds)
    pub best: (String, u64), pub sessions: u32, pub longest: u64 }

#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct DayRow { pub date: String, pub wd: u8, pub secs: u64, pub apps: u64, /// the limit of that weekday, if any
    pub limit: Option<u64> }
#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct WeekRow { pub from: String, pub secs: u64, pub apps: u64 }
#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct Item { pub id: String, pub title: String, pub week: u64, pub month: u64, pub before: u64 }

#[derive(Serialize, Default, Clone, Debug, PartialEq)]
pub struct Overview {
    pub profile: i64,
    /// the last 30 days, oldest first
    pub days: Vec<DayRow>,
    /// the last 8 weeks (Monday first), the running week last
    pub weeks: Vec<WeekRow>,
    pub week: Tot, pub prev_week: Tot, pub month: Tot, pub prev_month: Tot,
    pub games: Vec<Item>, pub apps: Vec<Item>,
    pub hits_week: Vec<(String, u32)>, pub hits_month: Vec<(String, u32)>,
    /// days over the last 30 on which the day's limit was used up, and the same for this week
    pub limit_days_month: u32, pub limit_days_week: u32,
    /// the weekday limits in seconds, Monday first
    pub limits: Vec<Option<u64>>,
}

pub struct Input<'a> {
    pub today: i64,
    pub off: i64,
    pub plays: &'a [PlayRow],
    /// the daily clock (day, seconds)
    pub daily: &'a [(i64, u64)],
    /// (day, program key, seconds)
    pub apps: &'a [(i64, String, u64)],
    pub limits: Vec<Option<u64>>,
    /// (day, kind)
    pub log: &'a [(i64, String)],
}

fn tot(range: std::ops::RangeInclusive<i64>, per: &BTreeMap<i64, u64>, apps: &BTreeMap<i64, u64>, plays: &[PlayRow], off: i64) -> Tot {
    let mut t = Tot::default();
    for d in range.clone() {
        let s = per.get(&d).copied().unwrap_or(0);
        t.games += s;
        t.apps += apps.get(&d).copied().unwrap_or(0);
        if s > 0 { t.days += 1; if s > t.best.1 { t.best = (date(d), s) } }
    }
    for p in plays { if p.secs > 0 && p.at > 0 && range.contains(&day_of(p.at, off)) { t.sessions += 1; t.longest = t.longest.max(p.secs) } }
    t
}

/// The overview the parents see. Pure, so it is tested across midnight, weeks and months.
pub fn build(i: &Input) -> Overview {
    let (mut per, by) = spread(i.plays, i.off);
    // the daily clock counts while a game runs; the larger of the two is the day
    for (d, s) in i.daily { let e = per.entry(*d).or_insert(0); if *s > *e { *e = *s } }
    let mut apps_day: BTreeMap<i64, u64> = BTreeMap::new();
    for (d, _, s) in i.apps { *apps_day.entry(*d).or_insert(0) += s }
    let today = i.today;
    let ws = today - weekday(today) as i64;
    let limits = i.limits.clone();
    let lim = |d: i64| limits.get(weekday(d) as usize).copied().flatten().filter(|l| *l > 0);
    let days: Vec<DayRow> = (today - 29..=today).map(|d| DayRow { date: date(d), wd: weekday(d), secs: per.get(&d).copied().unwrap_or(0), apps: apps_day.get(&d).copied().unwrap_or(0), limit: lim(d) }).collect();
    let weeks: Vec<WeekRow> = (0..8).rev().map(|k| {
        let from = ws - 7 * k;
        let r = from..=(from + 6).min(today);
        WeekRow { from: date(from), secs: r.clone().map(|d| per.get(&d).copied().unwrap_or(0)).sum(), apps: r.map(|d| apps_day.get(&d).copied().unwrap_or(0)).sum() }
    }).collect();
    let week = tot(ws..=today, &per, &apps_day, i.plays, i.off);
    let prev_week = tot(ws - 7..=ws - 1, &per, &apps_day, i.plays, i.off);
    let month = tot(today - 29..=today, &per, &apps_day, i.plays, i.off);
    let prev_month = tot(today - 59..=today - 30, &per, &apps_day, i.plays, i.off);

    let mut g: BTreeMap<String, Item> = BTreeMap::new();
    for ((d, id), s) in &by {
        if *d < today - 59 || *d > today { continue }
        let it = g.entry(id.clone()).or_insert_with(|| Item { id: id.clone(), ..Default::default() });
        if *d >= ws { it.week += s }
        if *d >= today - 29 { it.month += s } else { it.before += s }
    }
    let mut games: Vec<Item> = g.into_values().filter(|x| x.month > 0 || x.week > 0).collect();
    games.sort_by(|a, b| b.month.cmp(&a.month).then(b.week.cmp(&a.week)));
    games.truncate(8);

    let mut a: BTreeMap<String, Item> = BTreeMap::new();
    for (d, k, s) in i.apps {
        if *d < today - 59 || *d > today { continue }
        let it = a.entry(k.clone()).or_insert_with(|| Item { id: k.clone(), ..Default::default() });
        if *d >= ws { it.week += s }
        if *d >= today - 29 { it.month += s } else { it.before += s }
    }
    let mut apps: Vec<Item> = a.into_values().filter(|x| x.month > 0).collect();
    apps.sort_by(|x, y| y.month.cmp(&x.month));
    apps.truncate(8);

    let count = |from: i64| -> Vec<(String, u32)> {
        let mut m: BTreeMap<String, u32> = BTreeMap::new();
        for (d, k) in i.log { if *d >= from && *d <= today { *m.entry(k.clone()).or_insert(0) += 1 } }
        m.into_iter().collect()
    };
    let over = |from: i64| (from..=today).filter(|d| lim(*d).is_some_and(|l| per.get(d).copied().unwrap_or(0) >= l)).count() as u32;
    Overview { profile: 0, days, weeks, week, prev_week, month, prev_month, games, apps, hits_week: count(ws), hits_month: count(today - 29), limit_days_month: over(today - 29), limit_days_week: over(ws), limits }
}

/// The overview of one profile, read from the database. The caller has already checked who may see it.
pub fn overview_of(a: &App, profile: i64, names: &std::collections::HashMap<String, String>, games: &std::collections::HashSet<String>) -> Result<Overview, String> {
    let pid = ProfileId(profile);
    let off = familyx::tz_offset();
    let today = familyx::now().day;
    let plays = a.store.plays_detail(&pid).map_err(err)?;
    let daily = a.store.daily_since(&pid, today - 59).map_err(err)?;
    let apps = appsx::without_games(a.store.app_time_between(&pid, today - 59, today).map_err(err)?, games);
    let log: Vec<(i64, String)> = a.store.family_log_since(&pid, today - 59).map_err(err)?.into_iter().map(|(d, k, _)| (d, k)).collect();
    let settings = a.store.all_settings(Some(&pid)).unwrap_or_default();
    let mut o = build(&Input { today, off, plays: &plays, daily: &daily, apps: &apps, limits: familyx::week_limits(&settings), log: &log });
    o.profile = profile;
    for g in &mut o.games { g.title = a.store.get_game(&obsydyn_core::GameId(g.id.clone())).ok().flatten().map(|x| x.title).unwrap_or_else(|| g.id.clone()) }
    for x in &mut o.apps { x.title = appsx::name_in(names, &x.id) }
    Ok(o)
}

/// The parents' overview of one child (or the profile's own).
#[tauri::command(async)]
pub fn family_overview(app: Shared, profile: i64) -> Result<Overview, String> {
    let names = appsx::names();
    let games = appsx::games_programs(&app);
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("Only the parents of this child see this".into()) }
    overview_of(&a, profile, &names, &games)
}

/// The weekly report for the phone page of a parent: only the children this account is a parent of, only on the
/// home network, nothing leaves the PC. `{t:"kr", kids:[...]}`.
pub fn phone_report(app: &tauri::AppHandle, account: Option<i64>) -> serde_json::Value {
    use tauri::Manager;
    let Some(me) = account else { return serde_json::json!({"t": "kr", "kids": []}) };
    let names = appsx::names();
    let st = app.state::<std::sync::Mutex<App>>();
    let games = appsx::games_programs(&st);
    let Ok(a) = st.lock() else { return serde_json::json!({"t": "kr", "kids": []}) };
    let Ok(acc) = a.store.accounts() else { return serde_json::json!({"t": "kr", "kids": []}) };
    let mut kids = Vec::new();
    for p in a.store.list_profiles().unwrap_or_default() {
        let Some(id) = p.id.as_ref().map(|i| i.0) else { continue };
        if !acc.is_child(id) || !acc.can_read(me, id) { continue }
        let Ok(o) = overview_of(&a, id, &names, &games) else { continue };
        kids.push(report_json(&p.name, &o));
    }
    serde_json::json!({"t": "kr", "kids": kids})
}

/// The short weekly report of one child as the phone shows it.
pub fn report_json(name: &str, o: &Overview) -> serde_json::Value {
    serde_json::json!({
        "name": name,
        "week": o.week.games, "prev": o.prev_week.games, "apps": o.week.apps,
        "days": o.days.iter().rev().take(7).rev().map(|d| serde_json::json!({"date": d.date, "wd": d.wd, "secs": d.secs})).collect::<Vec<_>>(),
        "games": o.games.iter().filter(|g| g.week > 0).take(3).map(|g| serde_json::json!({"title": g.title, "secs": g.week})).collect::<Vec<_>>(),
        "limit_days": o.limit_days_week,
        "hits": o.hits_week.iter().map(|h| h.1).sum::<u32>(),
    })
}

// ---- the play history: when, which game, how long, with the pictures taken during it ----

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct ShotRef { pub path: String, pub thumb: String, pub ts: u64 }
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Sitting { pub id: i64, pub game: String, pub title: String, pub started: i64, pub end: i64, pub secs: u64, pub open: bool, pub shots: Vec<ShotRef>, /// all pictures of the sitting, also the ones not shown
    pub shot_count: u32 }

/// The window of a play: its start (or end minus its length) to its end. A little slack for a picture taken at the very start or end.
pub fn window(p: &PlayRow, now: i64) -> (i64, i64) {
    let end = if p.open { now.max(p.at) } else { p.at };
    let start = if p.started > 0 { p.started } else { end - p.secs as i64 };
    (start - 20, end + 20)
}

/// Pictures (path, ts in ms) that were taken inside a window.
pub fn shots_in(shots: &[(String, u64)], w: (i64, i64)) -> Vec<(String, u64)> {
    let mut v: Vec<(String, u64)> = shots.iter().filter(|(_, ms)| { let t = (*ms / 1000) as i64; t >= w.0 && t <= w.1 }).cloned().collect();
    v.sort_by_key(|x| x.1);
    v
}

/// Plays of a profile, newest first, with their pictures.
#[tauri::command(async)]
pub fn sessions_list(app: Shared, profile: i64, limit: Option<u32>) -> Result<Vec<Sitting>, String> {
    let index = shots::index_light();
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's history is private".into()) }
    let pid = ProfileId(profile);
    let mut plays = a.store.plays_detail(&pid).map_err(err)?;
    plays.retain(|p| p.secs > 0 || p.open);
    plays.sort_by_key(|p| std::cmp::Reverse(if p.open { i64::MAX } else { p.at.max(p.started) }));
    plays.truncate(limit.unwrap_or(60).clamp(1, 400) as usize);
    let all: Vec<(String, u64)> = index.into_iter().map(|(p, _, ts)| (p, ts)).collect();
    let now = unix();
    Ok(plays.into_iter().map(|p| {
        let found = shots_in(&all, window(&p, now));
        let (s, e) = window(&p, now);
        Sitting {
            title: a.store.get_game(&obsydyn_core::GameId(p.game.clone())).ok().flatten().map(|g| g.title).unwrap_or_else(|| p.game.clone()),
            shot_count: found.len() as u32,
            shots: found.iter().take(4).map(|(path, ts)| ShotRef { path: path.clone(), thumb: shots::thumb_data(path), ts: *ts }).collect(),
            id: p.id, game: p.game, started: s + 20, end: e - 20, secs: p.secs, open: p.open,
        }
    }).collect())
}

/// Deletes entries of the history, and with `pictures` the pictures taken during them too. Only the profile itself or its parents.
#[tauri::command(async)]
pub fn session_delete(app: Shared, profile: i64, ids: Vec<i64>, pictures: bool) -> Result<u32, String> {
    let index = if pictures { shots::index_light() } else { Vec::new() };
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's history is private".into()) }
    let pid = ProfileId(profile);
    let plays = a.store.plays_detail(&pid).map_err(err)?;
    let all: Vec<(String, u64)> = index.into_iter().map(|(p, _, ts)| (p, ts)).collect();
    let now = unix();
    let mut n = 0;
    for id in ids {
        let Some(p) = plays.iter().find(|p| p.id == id) else { continue };
        if p.open { continue }
        if pictures {
            // a picture that also lies in the window of another profile's play stays: it is theirs too
            for (path, _) in shots_in(&all, window(p, now)) { let _ = shots::delete(&path); }
        }
        if a.store.delete_play(&pid, id).map_err(err)? { n += 1 }
    }
    Ok(n)
}

// ---- the comparison at home: only people who allowed it ----

/// The Obsydyn play trophies a profile earned in one game, from its plays: (secs, started, end). Mirrors the interface's list.
pub fn own_trophies(plays: &[(u64, i64, i64)], off: i64) -> u32 {
    let mut ses: Vec<(u64, i64, i64)> = plays.iter().filter(|p| p.0 > 0).cloned().collect();
    if ses.is_empty() { return 0 }
    ses.sort_by_key(|s| s.2);
    let mut got: BTreeSet<&str> = BTreeSet::new();
    got.insert("first");
    let (mut sum, mut prev) = (0u64, 0i64);
    let mut days: BTreeSet<i64> = BTreeSet::new();
    for (secs, started, end) in &ses {
        let start = if *started > 0 { *started } else { end - *secs as i64 };
        if prev > 0 && start - prev > 30 * DAY { got.insert("back"); }
        prev = *end;
        if *secs >= 2 * 3600 { got.insert("long"); }
        if *secs >= 4 * 3600 { got.insert("marathon"); }
        days.insert(day_of(*end, off));
        if days.len() >= 7 { got.insert("days"); }
        sum += secs;
        for (id, h) in [("hour", 1u64), ("5h", 5), ("20h", 20), ("50h", 50), ("100h", 100)] { if sum >= h * 3600 { got.insert(id); } }
    }
    got.len() as u32
}
pub const OWN_TOTAL: u32 = 10;

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Person { pub id: i64, pub name: String, pub secs: u64, /// the last 7 days
    pub week: u64, pub trophies: u32, pub games: u32 }
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Shared2 { pub game: String, pub title: String, /// per person, in the order of `people`: (seconds, trophies)
    pub by: Vec<(u64, u32)> }
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
pub struct Compare { pub me: i64, pub me_ok: bool, pub people: Vec<Person>, pub shared: Vec<Shared2>, /// profiles that did not allow it: names only
    pub waiting: Vec<String>, pub trophy_total: u32 }

fn allowed(a: &App, pid: &ProfileId) -> bool { a.store.get_setting(Some(pid), "compare_ok").ok().flatten().as_deref() == Some("true") }

/// Builds the comparison for the signed-in profile from the profiles that allowed it (and the profile itself, if it did).
pub fn compare_for(a: &App, me: i64, now: i64, off: i64) -> Compare {
    let profiles = a.store.list_profiles().unwrap_or_default();
    let me_ok = allowed(a, &ProfileId(me));
    let mut c = Compare { me, me_ok, trophy_total: OWN_TOTAL, ..Default::default() };
    if !me_ok {
        c.waiting = profiles.iter().filter(|p| p.id.as_ref().is_some_and(|i| i.0 != me) && matches!(p.kind, obsydyn_core::ProfileKind::Full)).map(|p| p.name.clone()).collect();
        return c;
    }
    let week_from = day_of(now, off) - 6;
    let mut per_game: BTreeMap<String, Vec<(usize, u64, u32)>> = BTreeMap::new();
    for p in &profiles {
        let Some(id) = &p.id else { continue };
        if !matches!(p.kind, obsydyn_core::ProfileKind::Full) { continue }
        if id.0 != me && !allowed(a, id) { c.waiting.push(p.name.clone()); continue }
        let plays = a.store.plays_detail(id).unwrap_or_default();
        let mut by_game: BTreeMap<String, Vec<(u64, i64, i64)>> = BTreeMap::new();
        for r in &plays { if r.secs > 0 { by_game.entry(r.game.clone()).or_default().push((r.secs, r.started, r.at)) } }
        let (per, _) = spread(&plays, off);
        let idx = c.people.len();
        let mut person = Person { id: id.0, name: p.name.clone(), secs: plays.iter().map(|r| r.secs).sum(), week: per.range(week_from..).map(|(_, s)| *s).sum(), games: by_game.len() as u32, trophies: 0 };
        for (g, v) in &by_game {
            let t = own_trophies(v, off);
            person.trophies += t;
            per_game.entry(g.clone()).or_default().push((idx, v.iter().map(|x| x.0).sum(), t));
        }
        c.people.push(person);
    }
    // the profile itself first
    if let Some(i) = c.people.iter().position(|p| p.id == me) {
        c.people.swap(0, i);
        for v in per_game.values_mut() { for e in v.iter_mut() { if e.0 == 0 { e.0 = i } else if e.0 == i { e.0 = 0 } } }
    }
    let n = c.people.len();
    let mut shared: Vec<Shared2> = per_game.into_iter().filter(|(_, v)| v.len() >= 2).map(|(g, v)| {
        let mut by = vec![(0u64, 0u32); n];
        for (i, s, t) in v { by[i] = (s, t) }
        Shared2 { title: g.clone(), game: g, by }
    }).collect();
    shared.sort_by_key(|s| std::cmp::Reverse(s.by.iter().map(|b| b.0).sum::<u64>()));
    shared.truncate(12);
    for s in &mut shared { s.title = a.store.get_game(&obsydyn_core::GameId(s.game.clone())).ok().flatten().map(|g| g.title).unwrap_or_else(|| s.game.clone()) }
    c.shared = shared;
    c
}

/// The comparison of the signed-in profile with the other profiles on this PC that allowed it.
#[tauri::command(async)]
pub fn compare_get(app: Shared) -> Result<Compare, String> {
    let a = app.lock().map_err(err)?;
    let me = familyx::actor(&a).ok_or("No profile")?;
    Ok(compare_for(&a, me, unix(), familyx::tz_offset()))
}

/// The signed-in profile allows (or stops allowing) the others to see its time and trophies in the comparison.
#[tauri::command(async)]
pub fn compare_set(app: Shared, on: bool) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    let me = familyx::actor(&a).ok_or("No profile")?;
    a.store.set_setting(Some(&ProfileId(me)), "compare_ok", if on { "true" } else { "" }).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use obsydyn_core::store::Store;
    use obsydyn_core::{Game, Profile, Source};

    const OFF: i64 = 2 * 3600;
    // 2025-03-12 is a Wednesday
    fn t(d: i64, h: i64, m: i64) -> i64 { family::days_from_civil(2025, 3, 12) * DAY + (d * DAY) + h * 3600 + m * 60 - OFF }
    fn play(id: i64, g: &str, secs: u64, started: i64, at: i64) -> PlayRow { PlayRow { id, game: g.into(), secs, started, at, open: false } }

    #[test]
    fn a_play_over_midnight_is_shared_by_the_time_on_each_day() {
        // 23:00 to 01:00 next day, two hours: one hour each
        let v = split_play(t(0, 23, 0), t(1, 1, 0), 7200, OFF);
        assert_eq!(v.len(), 2);
        assert_eq!(v[0].1, 3600);
        assert_eq!(v[1].1, 3600);
        assert_eq!(v[1].0, v[0].0 + 1);
        assert_eq!(v.iter().map(|x| x.1).sum::<u64>(), 7200);
        // 22:00 to 02:00 but only 2 h of real play: the 2 h are shared 2:2
        let w = split_play(t(0, 22, 0), t(1, 2, 0), 7200, OFF);
        assert_eq!(w.iter().map(|x| x.1).sum::<u64>(), 7200);
        assert_eq!(w[0].1, 3600);
        // a play inside one day, one without a start and an empty one
        assert_eq!(split_play(t(0, 10, 0), t(0, 11, 0), 3600, OFF).len(), 1);
        assert_eq!(split_play(0, t(0, 11, 0), 900, OFF), vec![(day_of(t(0, 11, 0), OFF), 900)]);
        assert!(split_play(t(0, 10, 0), t(0, 11, 0), 0, OFF).is_empty());
    }

    #[test]
    fn the_phone_report_holds_the_week_and_only_what_it_needs() {
        let p = vec![play(1, "a", 3600, t(0, 9, 0), t(0, 10, 0))];
        let o = build(&input(&p, &[], &[], &[]));
        let j = report_json("Cy", &o);
        assert_eq!(j["name"], "Cy");
        assert_eq!(j["week"], 3600);
        assert_eq!(j["days"].as_array().unwrap().len(), 7);
        assert_eq!(j["days"][6]["secs"], 3600);
        assert!(j.get("apps").is_some() && j.get("pin").is_none());
    }

    #[test]
    fn a_play_over_three_days_loses_nothing() {
        let v = split_play(t(0, 20, 0), t(2, 4, 0), 30 * 3600, OFF);
        assert_eq!(v.len(), 3);
        assert_eq!(v.iter().map(|x| x.1).sum::<u64>(), 30 * 3600);
    }

    fn input<'a>(plays: &'a [PlayRow], daily: &'a [(i64, u64)], apps: &'a [(i64, String, u64)], log: &'a [(i64, String)]) -> Input<'a> {
        Input { today: day_of(t(0, 12, 0), OFF), off: OFF, plays, daily, apps, limits: vec![Some(3600); 7], log }
    }

    #[test]
    fn week_and_month_sums_follow_the_calendar() {
        let today = day_of(t(0, 12, 0), OFF);
        assert_eq!(weekday(today), 2, "a Wednesday");
        let plays = vec![
            play(1, "a", 3600, t(0, 9, 0), t(0, 10, 0)),            // today
            play(2, "a", 1800, t(-2, 9, 0), t(-2, 9, 30)),          // Monday: still this week
            play(3, "b", 5400, t(-3, 9, 0), t(-3, 10, 30)),         // Sunday: last week
            play(4, "b", 7200, t(-20, 9, 0), t(-20, 11, 0)),        // this month, not this week
            play(5, "b", 600, t(-45, 9, 0), t(-45, 9, 10)),         // the month before
            play(6, "b", 600, t(-70, 9, 0), t(-70, 9, 10)),         // too old for any number
        ];
        let o = build(&input(&plays, &[], &[], &[]));
        assert_eq!(o.week.games, 3600 + 1800);
        assert_eq!(o.prev_week.games, 5400);
        assert_eq!(o.month.games, 3600 + 1800 + 5400 + 7200);
        assert_eq!(o.prev_month.games, 600);
        assert_eq!(o.days.len(), 30);
        assert_eq!(o.days[29].secs, 3600);
        assert_eq!(o.weeks.len(), 8);
        assert_eq!(o.weeks[7].secs, 5400, "the running week");
        assert_eq!(o.weeks[6].secs, 5400, "last week");
        assert_eq!(o.week.days, 2);
        assert_eq!(o.week.sessions, 2);
        assert_eq!(o.week.longest, 3600);
        assert_eq!(o.games[0].id, "b");
        assert_eq!(o.games[0].month, 12600);
        assert_eq!(o.games[0].week, 0);
        assert_eq!(o.games.iter().find(|g| g.id == "a").map(|g| g.week), Some(5400));
        // today and Monday reached the limit of 3600? only today (3600), Monday had 1800
        assert_eq!(o.limit_days_week, 1);
    }

    #[test]
    fn a_play_over_midnight_lands_on_both_days_in_the_report() {
        let p = vec![play(1, "a", 7200, t(-1, 23, 0), t(0, 1, 0))];
        let o = build(&input(&p, &[], &[], &[]));
        assert_eq!(o.days[28].secs, 3600);
        assert_eq!(o.days[29].secs, 3600);
    }

    #[test]
    fn the_daily_clock_and_programs_count_and_the_larger_clock_wins() {
        let today = day_of(t(0, 12, 0), OFF);
        let p = vec![play(1, "a", 1000, t(0, 9, 0), t(0, 9, 17))];
        let daily = vec![(today, 4000u64), (today - 1, 100)];
        let apps = vec![(today, "chrome.exe".to_string(), 600u64), (today - 1, "chrome.exe".to_string(), 300), (today - 40, "chrome.exe".to_string(), 50), (today, "code.exe".to_string(), 60)];
        let log = vec![(today, "limit".to_string()), (today, "limit".to_string()), (today - 10, "bedtime".to_string()), (today - 50, "limit".to_string())];
        let o = build(&input(&p, &daily, &apps, &log));
        assert_eq!(o.days[29].secs, 4000);
        assert_eq!(o.days[28].secs, 100);
        assert_eq!(o.week.apps, 960);
        assert_eq!(o.apps[0].id, "chrome.exe");
        assert_eq!(o.apps[0].month, 900);
        assert_eq!(o.apps[0].before, 50);
        assert_eq!(o.hits_week, vec![("limit".to_string(), 2)]);
        assert_eq!(o.hits_month.len(), 2);
    }

    #[test]
    fn the_start_of_a_month_and_a_year_do_not_break_the_days() {
        // 2025-01-01 is a Wednesday: the 30 days reach back into December
        let today = family::days_from_civil(2025, 1, 1);
        let inp = Input { today, off: 0, plays: &[], daily: &[], apps: &[], limits: vec![None; 7], log: &[] };
        let o = build(&inp);
        assert_eq!(o.days[0].date, "2024-12-03");
        assert_eq!(o.days[29].date, "2025-01-01");
        assert_eq!(o.weeks[7].from, "2024-12-30");
    }

    #[test]
    fn pictures_belong_to_the_play_they_were_taken_in() {
        let p = play(1, "a", 3600, t(0, 9, 0), t(0, 10, 0));
        let ms = |h: i64, m: i64| (t(0, h, m) as u64) * 1000;
        let shots = vec![("in".to_string(), ms(9, 30)), ("start".to_string(), ms(9, 0)), ("late".to_string(), ms(10, 5)), ("before".to_string(), ms(8, 0))];
        let v = shots_in(&shots, window(&p, 0));
        assert_eq!(v.iter().map(|x| x.0.as_str()).collect::<Vec<_>>(), vec!["start", "in"]);
        // a play that still runs reaches up to now
        let open = PlayRow { open: true, ..p.clone() };
        assert_eq!(shots_in(&shots, window(&open, t(0, 10, 10))).len(), 3);
    }

    fn app() -> App {
        App { store: Store::open_memory().unwrap(), runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 }
    }

    #[test]
    fn own_trophies_follow_time_and_long_sittings() {
        assert_eq!(own_trophies(&[], 0), 0);
        assert_eq!(own_trophies(&[(600, 1000, 1600)], 0), 1);
        // one 4 h sitting: first, hour, long, marathon
        assert_eq!(own_trophies(&[(4 * 3600, 0, 4 * 3600 + 50)], 0), 4);
        // 6 sittings on 6 days of an hour each, then a 7th day: hour, 5h, days
        let v: Vec<(u64, i64, i64)> = (0..7).map(|d| (3600u64, d * DAY, d * DAY + 3600)).collect();
        assert_eq!(own_trophies(&v, 0), 4, "first, hour, 5h, days");
        // back after 30+ days
        assert_eq!(own_trophies(&[(600, 0, 600), (600, 40 * DAY, 40 * DAY + 600)], 0), 2);
    }

    #[test]
    fn the_comparison_shows_only_people_who_allowed_it_and_only_shared_games() {
        let a = app();
        let (ada, bo, cy) = (a.store.add_profile(&Profile::full("Ada")).unwrap(), a.store.add_profile(&Profile::full("Bo")).unwrap(), a.store.add_profile(&Profile::full("Cy")).unwrap());
        for (id, n) in [("g1", "One"), ("g2", "Two")] { a.store.upsert_game(&Game::new(Source::Steam, id, n)).unwrap() }
        let now = unix();
        let mk = |p: &ProfileId, g: &str, secs: u64| { let r = a.store.begin_play(p, &obsydyn_core::GameId(g.into()), now - secs as i64).unwrap(); a.store.end_play(r, secs).unwrap(); };
        mk(&ada, "steam:g1", 3600); mk(&bo, "steam:g1", 7200); mk(&bo, "steam:g2", 600); mk(&cy, "steam:g1", 100);
        // nobody allowed anything: Ada sees nothing and the others are only listed as waiting
        let c = compare_for(&a, ada.0, now, 0);
        assert!(!c.me_ok && c.people.is_empty() && c.shared.is_empty());
        assert_eq!(c.waiting, vec!["Bo".to_string(), "Cy".to_string()]);
        // Ada allows, Bo allows, Cy does not
        a.store.set_setting(Some(&ada), "compare_ok", "true").unwrap();
        a.store.set_setting(Some(&bo), "compare_ok", "true").unwrap();
        let c = compare_for(&a, ada.0, now, 0);
        assert_eq!(c.people.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), vec!["Ada", "Bo"]);
        assert_eq!(c.waiting, vec!["Cy".to_string()]);
        assert_eq!(c.shared.len(), 1, "g2 is Bo's alone");
        assert_eq!(c.shared[0].by[0].0, 3600);
        assert_eq!(c.shared[0].by[1].0, 7200);
        assert_eq!(c.people[1].secs, 7800);
        // Bo looks: Ada is first for Bo's own view
        let c = compare_for(&a, bo.0, now, 0);
        assert_eq!(c.people[0].name, "Bo");
        assert_eq!(c.shared[0].by[0].0, 7200);
        // Cy has not allowed it: Cy sees nobody
        let c = compare_for(&a, cy.0, now, 0);
        assert!(c.people.is_empty() && !c.me_ok);
    }

    #[test]
    fn history_entries_are_deleted_one_profile_at_a_time_and_a_running_play_stays() {
        let a = app();
        let (ada, bo) = (a.store.add_profile(&Profile::full("Ada")).unwrap(), a.store.add_profile(&Profile::full("Bo")).unwrap());
        a.store.upsert_game(&Game::new(Source::Steam, "g1", "One")).unwrap();
        let g = obsydyn_core::GameId("steam:g1".into());
        let r1 = a.store.begin_play(&ada, &g, 100).unwrap(); a.store.end_play(r1, 50).unwrap();
        let r2 = a.store.begin_play(&bo, &g, 100).unwrap(); a.store.end_play(r2, 50).unwrap();
        let r3 = a.store.begin_play(&ada, &g, 500).unwrap();
        assert!(!a.store.delete_play(&bo, r1).unwrap(), "not another profile's entry");
        assert!(!a.store.delete_play(&ada, r3).unwrap(), "not a play that still runs");
        assert!(a.store.delete_play(&ada, r1).unwrap());
        assert_eq!(a.store.plays_detail(&ada).unwrap().len(), 1);
        assert_eq!(a.store.plays_detail(&bo).unwrap().len(), 1);
    }
}
