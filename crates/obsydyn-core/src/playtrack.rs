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

struct Active { row: i64, started: i64, last_seen: i64, written: i64 }
struct Pending { row: i64, started: i64, until: i64 }

#[derive(Default)]
pub struct Tracker {
    active: HashMap<String, Active>,
    /// plays Obsydyn started that ended at once, waiting to see if the real game shows up
    pending: HashMap<String, Pending>,
    /// games whose Obsydyn play just ended: not looked for until this time
    cool: HashMap<String, i64>,
}

impl Tracker {
    pub fn is_active(&self, game: &str) -> bool { self.active.contains_key(game) }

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
        // games that started or still run
        for g in found {
            if busy.contains(g) || self.cool.get(g).is_some_and(|t| now < *t) { continue }
            if let Some(a) = self.active.get_mut(g) {
                a.last_seen = now;
                if now - a.written >= 30 { store.touch_play(a.row, (now - a.started).max(0) as u64)?; a.written = now }
                continue
            }
            let mut started = now;
            if let Some(p) = self.pending.remove(g) {
                if now <= p.until { started = p.started; store.drop_play(p.row)? } else { self.pending.insert(g.clone(), p); }
            }
            let row = store.begin_play(profile, &GameId(g.clone()), started)?;
            store.touch_play(row, (now - started).max(0) as u64)?;
            self.active.insert(g.clone(), Active { row, started, last_seen: now, written: now });
        }
        // games that are gone
        let gone: Vec<String> = self.active.iter().filter(|(g, a)| !found.contains(*g) && !busy.contains(*g) && now - a.last_seen >= GONE_AFTER).map(|(g, _)| g.clone()).collect();
        for g in gone {
            let Some(a) = self.active.remove(&g) else { continue };
            let secs = (a.last_seen - a.started).max(0);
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
        t.tick(&s, 1010, &p, &set(&["steam:7"]), &none).unwrap();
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
    fn an_open_play_survives_a_restart_with_its_last_heartbeat() {
        let s = Store::open_memory().unwrap();
        let p = ProfileId(1);
        let row = s.begin_play(&p, &GameId("a".into()), 1000).unwrap();
        s.touch_play(row, 500).unwrap();
        let log = s.play_log(&p).unwrap();
        assert_eq!(log[0].3, 500);
    }
}
