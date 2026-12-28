//! Play sessions of games that ran without Obsydyn watching them closely: a game started outside
//! Obsydyn, or through a store link whose helper ended in seconds. Every session is saved in the
//! store when it begins and kept up to date, so nothing is lost when Obsydyn closes first.

use crate::model::{GameId, ProfileId};
use crate::store::Store;
use crate::Result;
use std::collections::{HashMap, HashSet};

/// A session this short that nothing else explains is noise (a program that only flashed up).
const MIN_SECS: i64 = 15;
/// How long a game may be missing from the scans before its session counts as ended.
const GONE_AFTER: i64 = 20;
/// How long after a store helper ended the real game is waited for.
const ADOPT_WITHIN: i64 = 90;
/// Two looks further apart than this mean the PC slept (or the program was frozen): the gap is not played time.
const SLEEP_GAP: i64 = 180;

/// `lost`: seconds inside the session the PC slept or was frozen (they do not count as played)
struct Active { row: i64, started: i64, last_seen: i64, written: i64, lost: i64 }
struct Pending { row: i64, started: i64, until: i64 }

#[derive(Default)]
pub struct Tracker {
    active: HashMap<String, Active>,
    /// plays Obsydyn started that ended at once, waiting to see if the real game shows up
    pending: HashMap<String, Pending>,
    /// games whose Obsydyn play just ended: not looked for until this time
    cool: HashMap<String, i64>,
    /// when the last look was (0: none yet)
    last_tick: i64,
    /// how new plays are marked in the store: "outside" (empty means the same) or "recorder"
    pub via: &'static str,
}

impl Tracker {
    pub fn is_active(&self, game: &str) -> bool { self.active.contains_key(game) }

    /// A tracker that marks its plays as noticed by the background recorder.
    pub fn recorder() -> Tracker { Tracker { via: "recorder", ..Default::default() } }

    /// Takes over plays another writer left open with a fresh heartbeat (the app closed or restarted, the recorder
    /// stopped, a crash): they are continued, not started again. A session whose game is no longer found ends at
    /// its last heartbeat.
    pub fn adopt(&mut self, store: &Store, now: i64) -> Result<usize> {
        let mut n = 0;
        for (row, _profile, game, started, at) in store.open_plays(now - Store::open_fresh())? {
            if self.active.contains_key(&game) { continue }
            let started = if started > 0 { started } else { at };
            self.active.insert(game, Active { row, started, last_seen: at, written: at, lost: 0 });
            n += 1;
        }
        Ok(n)
    }

    /// Lets go of every session without closing it: another writer continues them (see `adopt`).
    pub fn release(&mut self) {
        self.active.clear();
        self.pending.clear();
        self.last_tick = 0;
    }

    /// Games being followed right now.
    pub fn active_games(&self) -> Vec<String> { self.active.keys().cloned().collect() }

    /// An Obsydyn-started play (its row is already in the store) ended after `secs`. A short one is held back:
    /// if the game turns up running, the session is the game's real one and this row is dropped.
    pub fn run_ended(&mut self, store: &Store, game: &str, row: i64, started: i64, secs: u64, now: i64) -> Result<()> {
        if let Some(a) = self.active.get_mut(game) {
            // the tracker follows the real game already: this row is a part of it
            a.started = a.started.min(started);
            store.set_play_start(a.row, a.started)?;
            store.drop_play(row)?;
        } else if (secs as i64) < ADOPT_WITHIN {
            store.end_play(row, secs)?;
            self.pending.insert(game.to_string(), Pending { row, started, until: now + ADOPT_WITHIN });
        } else {
            // a normal play: its leftovers are not a new one for a while
            store.end_play(row, secs)?;
            self.cool.insert(game.to_string(), now + 60);
        }
        Ok(())
    }

    /// One look at what runs. `found`: games with a program running; `busy`: games Obsydyn itself is
    /// timing right now (they have their own row); `profile`: who is signed in.
    pub fn tick(&mut self, store: &Store, now: i64, profile: &ProfileId, found: &HashSet<String>, busy: &HashSet<String>) -> Result<()> {
        self.tick_at(store, now, profile, found, busy, &HashMap::new())
    }

    /// `tick`, with the time each found game's program started (Unix time), so a game noticed late still
    /// gets its real start.
    pub fn tick_at(&mut self, store: &Store, now: i64, profile: &ProfileId, found: &HashSet<String>, busy: &HashSet<String>, starts: &HashMap<String, i64>) -> Result<()> {
        // sleep, hibernation or a frozen program: what ran in between is not played time; a clock set back
        // must not make a session negative
        if self.last_tick > 0 {
            let gap = now - self.last_tick;
            if gap > SLEEP_GAP { for a in self.active.values_mut() { a.lost += gap } }
            else if gap < 0 { for a in self.active.values_mut() { a.started = a.started.min(now); a.last_seen = a.last_seen.min(now); a.written = a.written.min(now) } }
        }
        self.last_tick = now;
        // games that started or still run
        for g in found {
            if busy.contains(g) || self.cool.get(g).is_some_and(|t| now < *t) { continue }
            if let Some(a) = self.active.get_mut(g) {
                a.last_seen = now;
                if now - a.written >= 30 { store.touch_play(a.row, (now - a.started - a.lost).max(0) as u64)?; a.written = now }
                continue
            }
            let mut started = starts.get(g).copied().filter(|s| *s > 0 && *s <= now && now - *s < 86_400).unwrap_or(now);
            if let Some(p) = self.pending.remove(g) {
                if now <= p.until { started = p.started; store.drop_play(p.row)? } else { self.pending.insert(g.clone(), p); }
            }
            // Obsydyn was closed for a while and the game ran on: the minutes already written are not counted again
            if let Some(t) = store.last_played(profile, &GameId(g.clone()))? { if t <= now { started = started.max(t) } }
            let row = store.begin_play_via(profile, &GameId(g.clone()), started, if self.via.is_empty() { "outside" } else { self.via })?;
            store.touch_play(row, (now - started).max(0) as u64)?;
            self.active.insert(g.clone(), Active { row, started, last_seen: now, written: now, lost: 0 });
        }
        // games that are gone
        let gone: Vec<String> = self.active.iter().filter(|(g, a)| !found.contains(*g) && !busy.contains(*g) && now - a.last_seen >= GONE_AFTER).map(|(g, _)| g.clone()).collect();
        for g in gone {
            let Some(a) = self.active.remove(&g) else { continue };
            let secs = (a.last_seen - a.started - a.lost).max(0);
            if secs < MIN_SECS { store.drop_play(a.row)? } else { store.end_play(a.row, secs as u64)? }
        }
        // short Obsydyn plays whose game never showed up stay as they are
        self.pending.retain(|_, p| now <= p.until);
        self.cool.retain(|_, t| now < *t);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(v: &[&str]) -> HashSet<String> { v.iter().map(|s| s.to_string()).collect() }

    #[test]
    fn a_game_found_running_is_saved_while_it_runs_and_closed_when_gone() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let mut t = Tracker::default();
        let none = HashSet::new();
        t.tick(&s, 1000, &p, &set(&["steam:1"]), &none).unwrap();
        t.tick(&s, 1100, &p, &set(&["steam:1"]), &none).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log.len(), 1);
        assert_eq!(log[0].1, 1000);
        assert_eq!(log[0].3, 100);
        t.tick(&s, 1200, &p, &none, &none).unwrap(); // gone 100 s after the last sighting: ended at the last sighting
        let log = s.play_log(&p).unwrap();
        assert_eq!(log[0].3, 100);
        assert!(!t.is_active("steam:1"));
    }

    #[test]
    fn a_flash_of_a_program_is_not_a_session() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let mut t = Tracker::default();
        let none = HashSet::new();
        t.tick(&s, 1000, &p, &set(&["x"]), &none).unwrap();
        t.tick(&s, 1040, &p, &none, &none).unwrap();
        assert!(s.play_log(&p).unwrap().is_empty());
    }

    #[test]
    fn a_launcher_that_ended_at_once_is_replaced_by_the_real_game() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let g = GameId("steam:7".into());
        let mut t = Tracker::default();
        let none = HashSet::new();
        let row = s.begin_play(&p, &g, 1000).unwrap();
        t.run_ended(&s, &g.0, row, 1000, 3, 1003).unwrap();
        for at in (1010..=4600).step_by(60) { t.tick(&s, at, &p, &set(&["steam:7"]), &none).unwrap(); }
        t.tick(&s, 4600, &p, &set(&["steam:7"]), &none).unwrap();
        t.tick(&s, 4700, &p, &none, &none).unwrap();
        t.tick(&s, 4800, &p, &none, &none).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log.len(), 1, "{log:?}");
        assert_eq!(log[0].1, 1000);
        assert_eq!(log[0].3, 3600);
    }

    #[test]
    fn a_short_play_without_a_game_behind_it_stays() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let g = GameId("native:a".into());
        let mut t = Tracker::default();
        let row = s.begin_play(&p, &g, 1000).unwrap();
        t.run_ended(&s, &g.0, row, 1000, 40, 1040).unwrap();
        t.tick(&s, 2000, &p, &HashSet::new(), &HashSet::new()).unwrap();
        assert_eq!(s.play_log(&p).unwrap().len(), 1);
    }

    #[test]
    fn a_play_left_open_is_continued_by_the_next_writer_not_doubled() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let none = HashSet::new();
        let now = crate::store::unix_now();
        // the app wrote a session and closed
        let row = s.begin_play(&p, &GameId("epic:a".into()), now - 600).unwrap();
        s.touch_play(row, 590).unwrap();
        // the recorder starts: it adopts the row and goes on with it
        let mut rec = Tracker { via: "recorder", ..Default::default() };
        assert_eq!(rec.adopt(&s, now).unwrap(), 1);
        rec.tick(&s, now + 10, &p, &set(&["epic:a"]), &none).unwrap();
        rec.tick(&s, now + 70, &p, &set(&["epic:a"]), &none).unwrap();
        rec.tick(&s, now + 200, &p, &none, &none).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log.len(), 1, "{log:?}");
        assert_eq!(log[0].1, now - 600);
        assert!(log[0].3 >= 670 && log[0].3 <= 680, "{log:?}");
    }

    #[test]
    fn an_old_open_play_is_closed_by_a_new_start_and_not_adopted() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let now = crate::store::unix_now();
        let row = s.begin_play(&p, &GameId("x".into()), now - 5000).unwrap();
        s.touch_play(row, 100).unwrap();
        s.close_stale_plays(now + 1).unwrap();
        let mut t = Tracker::default();
        assert_eq!(t.adopt(&s, now).unwrap(), 0);
    }

    #[test]
    fn sleep_time_does_not_count() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let none = HashSet::new();
        let mut t = Tracker { via: "recorder", ..Default::default() };
        t.tick(&s, 1000, &p, &set(&["g"]), &none).unwrap();
        t.tick(&s, 1060, &p, &set(&["g"]), &none).unwrap();
        // the PC slept 8 hours and the game was still there afterwards
        t.tick(&s, 1060 + 28_800, &p, &set(&["g"]), &none).unwrap();
        t.tick(&s, 1120 + 28_800, &p, &set(&["g"]), &none).unwrap();
        t.tick(&s, 1130 + 28_800, &p, &none, &none).unwrap();
        t.tick(&s, 1200 + 28_800, &p, &none, &none).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log.len(), 1);
        assert_eq!(log[0].3, 120, "{log:?}");
    }

    #[test]
    fn a_clock_set_back_never_makes_a_session_negative() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let none = HashSet::new();
        let mut t = Tracker::default();
        t.tick(&s, 10_000, &p, &set(&["g"]), &none).unwrap();
        t.tick(&s, 10_060, &p, &set(&["g"]), &none).unwrap();
        t.tick(&s, 4_000, &p, &set(&["g"]), &none).unwrap();
        t.tick(&s, 4_060, &p, &set(&["g"]), &none).unwrap();
        t.tick(&s, 4_200, &p, &none, &none).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log.len(), 1, "{log:?}");
        assert!(log[0].3 <= 120, "{log:?}");
    }

    #[test]
    fn a_game_noticed_late_keeps_the_start_of_its_program_and_how_it_was_noticed() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let now = crate::store::unix_now();
        let mut t = Tracker { via: "recorder", ..Default::default() };
        let starts: HashMap<String, i64> = [("g".to_string(), now - 45)].into();
        t.tick_at(&s, now, &p, &set(&["g"]), &HashSet::new(), &starts).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log[0].1, now - 45);
        assert_eq!(log[0].3, 45);
        let row = s.open_plays(0).unwrap()[0].0;
        assert_eq!(s.play_via(row).unwrap(), "recorder");
    }

    #[test]
    fn releasing_leaves_the_row_open_for_the_other_writer() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let now = crate::store::unix_now();
        let mut rec = Tracker::default();
        rec.tick(&s, now, &p, &set(&["g"]), &HashSet::new()).unwrap();
        rec.release();
        assert!(rec.active_games().is_empty());
        let mut app = Tracker::default();
        assert_eq!(app.adopt(&s, now + 5).unwrap(), 1);
        assert_eq!(s.play_log(&p).unwrap().len(), 1);
    }

    #[test]
    fn an_open_play_survives_a_restart_with_its_last_heartbeat() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let row = s.begin_play(&p, &GameId("a".into()), 1000).unwrap();
        s.touch_play(row, 500).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log[0].3, 500);
    }

    #[test]
    fn a_game_that_outlived_obsydyn_is_not_counted_twice() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
        let (found, none) = (set(&["steam:1"]), HashSet::new());
        let starts = HashMap::from([("steam:1".to_string(), now - 600)]);
        Tracker::default().tick_at(&s, now, &p, &found, &none, &starts).unwrap();
        // the app is opened again while the same game still runs
        Tracker::default().tick_at(&s, now + 5, &p, &found, &none, &starts).unwrap();
        let total: i64 = s.play_log(&p).unwrap().iter().map(|r| r.3 as i64).sum();
        assert!((595..=610).contains(&total), "{total}");
    }
}
