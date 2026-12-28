//! Time in programs (beta 28, "All apps"). How long a program had the window in front on this PC, per profile
//! and day. Only the name of the program and the seconds are kept, in the local database, and nothing leaves
//! the PC. Pure rules here: the key of a program, which programs are not counted, splitting a time step at
//! midnight, the day and week summaries, and who may look (the person, and the parents of a child).

use crate::accounts::Accounts;
use serde::Serialize;
use std::collections::BTreeMap;

/// How many days of history are kept.
pub const KEEP_DAYS: i64 = 120;
/// No keyboard or mouse for this long: the PC is not in use, nothing is counted.
pub const IDLE_SECS: u64 = 900;
/// One step of the clock is never longer than this (a sleeping PC must not add the whole sleep).
pub const MAX_STEP: u64 = 30;

/// The key of a program from the path of its file: the file name in lower case ("code.exe"), or for a packaged
/// Windows app the package name ("pkg:claude"), so an update that moves the folder keeps the same key.
pub fn app_key(exe: &str) -> String {
    let p = exe.replace('\\', "/").to_lowercase();
    if let Some(i) = p.find("/windowsapps/") {
        let rest = &p[i + "/windowsapps/".len()..];
        let seg = rest.split('/').next().unwrap_or("");
        let name = seg.split('_').next().unwrap_or("");
        if !name.is_empty() { return format!("pkg:{name}") }
    }
    p.rsplit('/').next().unwrap_or("").trim().to_string()
}

/// Programs that are never counted: Obsydyn itself, and the parts of the system that only host other windows.
pub fn ignored(key: &str) -> bool {
    let k = key.to_lowercase();
    k.is_empty() || k.starts_with("obsydyn") || k == "pkg:obsydyn" || [
        "explorer.exe", "applicationframehost.exe", "searchhost.exe", "searchapp.exe", "startmenuexperiencehost.exe", "shellexperiencehost.exe",
        "lockapp.exe", "steamwebhelper.exe", "textinputhost.exe", "dwm.exe", "csrss.exe", "sihost.exe", "taskmgr.exe", "logonui.exe", "systemsettings.exe",
        "gnome-shell", "plasmashell", "xdg-desktop-portal", "ksmserver", "mutter",
    ].contains(&k.as_str())
}

/// A step of `dt` seconds that ended at `end` (Unix seconds, `offset` = local time minus UTC) as (local day, seconds)
/// pieces: a step over midnight is split, so no day gets time from the other one.
pub fn split_days(end: i64, dt: u64, offset: i64) -> Vec<(i64, u64)> {
    let dt = dt.min(MAX_STEP) as i64;
    if dt <= 0 { return Vec::new() }
    let end_l = end + offset;
    let start_l = end_l - dt;
    let (d0, d1) = (start_l.div_euclid(86400), end_l.div_euclid(86400));
    if d0 >= d1 { return vec![(d1, dt as u64)] }
    let mut out = Vec::new();
    let mut at = start_l;
    for d in d0..=d1 {
        let stop = ((d + 1) * 86400).min(end_l);
        if stop > at { out.push((d, (stop - at) as u64)); at = stop }
    }
    out
}

/// Monday = 0, like the family rules.
pub fn weekday_of(day: i64) -> u8 { ((day + 3).rem_euclid(7)) as u8 }

/// One row of a list: a program and its seconds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Row { pub app: String, pub secs: u64 }

/// What the interface shows: the last seven days (the last one is today), the programs of each day, of the whole
/// week, and the average time per weekday over the last weeks.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Summary {
    pub today: i64,
    pub weekday: u8,
    /// seconds per day, oldest first, seven values, the last one is today
    pub days: Vec<u64>,
    /// the programs of each of those days, longest first (at most `TOP` each)
    pub by_day: Vec<Vec<Row>>,
    /// the programs over the seven days
    pub week: Vec<Row>,
    /// average seconds per weekday (Monday first) over the days with a record in the last eight weeks
    pub weekday_avg: [u64; 7],
}

const TOP: usize = 12;
const AVG_WEEKS: i64 = 8;

fn sorted(m: BTreeMap<String, u64>) -> Vec<Row> {
    let mut v: Vec<Row> = m.into_iter().filter(|(_, s)| *s > 0).map(|(app, secs)| Row { app, secs }).collect();
    v.sort_by(|a, b| b.secs.cmp(&a.secs).then(a.app.cmp(&b.app)));
    v
}

/// `rows`: (day, program, seconds) from the database, any order.
pub fn summarize(rows: &[(i64, String, u64)], today: i64) -> Summary {
    let from = today - 6;
    let mut per_day: BTreeMap<i64, u64> = BTreeMap::new();
    let mut by_day: Vec<BTreeMap<String, u64>> = vec![BTreeMap::new(); 7];
    let mut week: BTreeMap<String, u64> = BTreeMap::new();
    for (d, a, s) in rows {
        if *d > today { continue }
        *per_day.entry(*d).or_default() += s;
        if *d >= from {
            *by_day[(*d - from) as usize].entry(a.clone()).or_default() += s;
            *week.entry(a.clone()).or_default() += s;
        }
    }
    let first = per_day.keys().next().copied().unwrap_or(today);
    let start = first.max(today - 7 * AVG_WEEKS + 1);
    let (mut sum, mut cnt) = ([0u64; 7], [0u64; 7]);
    for d in start..=today {
        let w = weekday_of(d) as usize;
        sum[w] += per_day.get(&d).copied().unwrap_or(0);
        cnt[w] += 1;
    }
    let mut avg = [0u64; 7];
    for w in 0..7 { if cnt[w] > 0 { avg[w] = sum[w] / cnt[w] } }
    Summary {
        today,
        weekday: weekday_of(today),
        days: (from..=today).map(|d| per_day.get(&d).copied().unwrap_or(0)).collect(),
        by_day: by_day.into_iter().map(|m| { let mut v = sorted(m); v.truncate(TOP); v }).collect(),
        week: { let mut v = sorted(week); v.truncate(TOP * 2); v },
        weekday_avg: avg,
    }
}

/// May `actor` see the program time of `target`? The person itself, and the parents of a child; never another adult.
pub fn may_view(acc: &Accounts, actor: i64, target: i64) -> bool { actor == target || acc.can_read(actor, target) }

#[cfg(test)]
mod tests {
    use super::*;
    use crate::accounts::{Acct, Accounts};
    use crate::store::Store;
    use crate::ProfileId;

    #[test]
    fn a_program_has_one_key_wherever_it_lives() {
        assert_eq!(app_key(r"C:\Users\Player\AppData\Local\Programs\Microsoft VS Code\Code.exe"), "code.exe");
        assert_eq!(app_key("/usr/bin/Firefox"), "firefox");
        assert_eq!(app_key(r"C:\Program Files\WindowsApps\Claude_1.2.3.0_x64__pzs8sxrjxfjjc\app\claude.exe"), "pkg:claude");
        assert_eq!(app_key(r"C:\Program Files\WindowsApps\Claude_1.9.0.0_x64__pzs8sxrjxfjjc\app\claude.exe"), "pkg:claude");
    }

    #[test]
    fn the_system_and_obsydyn_are_not_counted() {
        assert!(ignored("explorer.exe") && ignored("obsydyn.exe") && ignored("") && ignored("ApplicationFrameHost.exe"));
        assert!(!ignored("code.exe") && !ignored("pkg:claude"));
    }

    #[test]
    fn a_step_over_midnight_is_split() {
        // 23:59:50 + 20 s with a 2 h offset: local midnight is 22:00 UTC
        let d = 20_000i64;
        let mid_utc = d * 86400 - 7200 + 86400;
        assert_eq!(split_days(mid_utc + 10, 20, 7200), vec![(d, 10), (d + 1, 10)]);
        // a step inside a day stays whole, an over-long step (the PC slept) is cut
        assert_eq!(split_days(mid_utc + 3000, 5, 7200), vec![(d + 1, 5)]);
        assert_eq!(split_days(mid_utc + 3000, 5000, 7200), vec![(d + 1, MAX_STEP)]);
        assert!(split_days(mid_utc, 0, 7200).is_empty());
        // exactly at midnight the whole step belongs to the day before
        assert_eq!(split_days(mid_utc, 10, 7200), vec![(d, 10)]);
        // negative offsets (west of UTC) work too
        let s = split_days(86400 * 5 + 20, 30, -3600);
        assert_eq!(s.iter().map(|x| x.1).sum::<u64>(), 30);
    }

    #[test]
    fn weekdays_count_from_monday() {
        // 2026-12-14 (day 20801) was a Monday
        assert_eq!(weekday_of(20801), 0);
        assert_eq!(weekday_of(20807), 6);
        assert_eq!(weekday_of(0), 3);
        assert_eq!(weekday_of(-1), 2);
    }

    fn row(d: i64, a: &str, s: u64) -> (i64, String, u64) { (d, a.to_string(), s) }

    #[test]
    fn the_week_and_the_day_lists_add_up() {
        let today = 20807; // a Sunday
        let rows = vec![row(today, "code.exe", 3600), row(today, "pkg:claude", 1800), row(today - 1, "code.exe", 600), row(today - 6, "code.exe", 60), row(today - 7, "code.exe", 99_999)];
        let s = summarize(&rows, today);
        assert_eq!(s.days.len(), 7);
        assert_eq!(s.days[6], 5400);
        assert_eq!(s.days[5], 600);
        assert_eq!(s.days[0], 60);
        // the day eight days back is not in the week
        assert_eq!(s.week[0], Row { app: "code.exe".into(), secs: 4260 });
        assert_eq!(s.week[1], Row { app: "pkg:claude".into(), secs: 1800 });
        assert_eq!(s.by_day[6][0].app, "code.exe");
        assert_eq!(s.weekday, 6);
    }

    #[test]
    fn the_weekday_average_counts_only_days_since_the_first_record() {
        let today = 20807; // Sunday
        // records on two Mondays only: 20801 (1 h) and 20794 (3 h); the first record is on 20794
        let rows = vec![row(20801, "a", 3600), row(20794, "a", 10_800)];
        let s = summarize(&rows, today);
        // Monday: (3 h + 1 h) / 2 Mondays = 2 h
        assert_eq!(s.weekday_avg[0], 7200);
        // Tuesday after the first record: two Tuesdays (20795, 20802), nothing recorded
        assert_eq!(s.weekday_avg[1], 0);
        // no records at all: all zero, no division by zero
        assert_eq!(summarize(&[], today).weekday_avg, [0; 7]);
    }

    #[test]
    fn the_history_is_kept_per_profile_and_pruned() {
        let st = Store::open_memory().unwrap();
        let (a, b) = (ProfileId(1), ProfileId(2));
        st.add_app_time(&a, 100, "code.exe", 30).unwrap();
        st.add_app_time(&a, 100, "code.exe", 20).unwrap();
        st.add_app_time(&a, 101, "pkg:claude", 5).unwrap();
        st.add_app_time(&b, 100, "code.exe", 99).unwrap();
        assert_eq!(st.app_time_between(&a, 100, 101).unwrap(), vec![(100, "code.exe".to_string(), 50), (101, "pkg:claude".to_string(), 5)]);
        assert_eq!(st.app_time_between(&b, 0, 1000).unwrap().len(), 1);
        st.prune_app_time(101).unwrap();
        assert_eq!(st.app_time_between(&a, 0, 1000).unwrap().len(), 1);
        st.clear_app_time(&a).unwrap();
        assert!(st.app_time_between(&a, 0, 1000).unwrap().is_empty());
        assert_eq!(st.app_time_between(&b, 0, 1000).unwrap().len(), 0, "pruned too");
    }

    fn acct(id: i64, child: bool, parents: &[i64]) -> Acct { Acct { locked: false, id, guest: false, child, parents: parents.to_vec(), pin: true } }

    #[test]
    fn only_the_person_and_the_parents_of_a_child_may_look() {
        let acc = Accounts::new(vec![acct(1, false, &[]), acct(2, false, &[]), acct(3, true, &[1]), acct(4, true, &[1, 2])], Some(1));
        assert!(may_view(&acc, 1, 1) && may_view(&acc, 2, 2) && may_view(&acc, 3, 3));
        // adults never see each other
        assert!(!may_view(&acc, 1, 2) && !may_view(&acc, 2, 1));
        // a parent sees its own children, not the child of someone else
        assert!(may_view(&acc, 1, 3) && may_view(&acc, 1, 4) && may_view(&acc, 2, 4));
        assert!(!may_view(&acc, 2, 3));
        // a child never sees a parent or a sibling
        assert!(!may_view(&acc, 3, 1) && !may_view(&acc, 3, 4) && !may_view(&acc, 4, 3));
    }
}
