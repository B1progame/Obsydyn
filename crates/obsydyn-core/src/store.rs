//! SQLite library: games, profiles, play time and settings.

use crate::model::*;
use crate::Result;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;

pub const DEFAULT_TOP_ROW: i64 = 9;
const GLOBAL: i64 = 0;

/// Now as Unix seconds.
pub fn unix_now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// How old the last heartbeat of an open play may be for it to be continued instead of closed (seconds).
const OPEN_FRESH: i64 = 150;

pub struct Store {
    db: Connection,
}

/// One recorded play: see `Store::plays_detail`.
#[derive(Debug, Clone, PartialEq)]
pub struct PlayRow { pub id: i64, pub game: String, pub secs: u64, pub started: i64, pub at: i64, pub open: bool }

impl Store {
    pub fn open(path: &Path) -> Result<Store> {
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let db = Connection::open(path)?;
        // write-ahead log and fewer disk syncs: a settings change no longer waits for the disk,
        // which kept the screen from moving while a scan or artwork saved many values at once
        let _ = db.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;");
        Self::init(db)
    }

    /// Opens the database of an installed Obsydyn for the background recorder: never creates it, never changes
    /// its layout and never closes other programs' plays. `None` when the file is missing or still has the
    /// layout of an older version (Obsydyn migrates it at its next start; the recorder waits until then).
    pub fn open_light(path: &Path) -> Result<Option<Store>> {
        if !path.is_file() { return Ok(None) }
        let db = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
        // short waits: a locked database means Obsydyn is writing; the recorder tries again at its next look
        db.busy_timeout(std::time::Duration::from_millis(1500))?;
        let ok = Self::has_layout(&db)?;
        Ok(ok.then_some(Store { db }))
    }

    fn has_layout(db: &Connection) -> Result<bool> {
        let cols = |t: &str, want: &[&str]| -> Result<bool> {
            let mut st = db.prepare(&format!("SELECT name FROM pragma_table_info('{t}')"))?;
            let have: Vec<String> = st.query_map([], |r| r.get::<_, String>(0))?.filter_map(|r| r.ok()).collect();
            Ok(want.iter().all(|w| have.iter().any(|h| h == w)))
        };
        Ok(cols("plays", &["id", "profile", "game", "secs", "at", "started", "open", "via"])?
            && cols("games", &["id", "json", "missing"])?
            && cols("settings", &["profile", "key", "value"])?
            && cols("profiles", &["id", "name", "kind"])?)
    }

    /// Plays that still look open with a heartbeat at or after `since` (Unix time): (row, profile, game, start, last heartbeat).
    pub fn open_plays(&self, since: i64) -> Result<Vec<(i64, i64, String, i64, i64)>> {
        let mut st = self.db.prepare("SELECT id, profile, game, started, at FROM plays WHERE open != 0 AND at >= ?1 ORDER BY id")?;
        let rows = st.query_map(params![since], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)))?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    /// Closes plays still marked open whose heartbeat is older than `before`.
    pub fn close_stale_plays(&self, before: i64) -> Result<usize> {
        Ok(self.db.execute("UPDATE plays SET open = 0 WHERE open != 0 AND at < ?1", params![before])?)
    }

    /// The same as `begin_play`, saying how the play was noticed (see the `via` column).
    pub fn begin_play_via(&self, profile: &ProfileId, game: &GameId, started: i64, via: &str) -> Result<i64> {
        let row = self.begin_play(profile, game, started)?;
        self.db.execute("UPDATE plays SET via = ?2 WHERE id = ?1", params![row, via])?;
        Ok(row)
    }

    /// When this profile's plays of the game were last written.
    pub fn last_played(&self, profile: &ProfileId, game: &GameId) -> Result<Option<i64>> {
        Ok(self.db.query_row("SELECT MAX(at) FROM plays WHERE profile = ?1 AND game = ?2", params![profile.0, game.0], |r| r.get(0))?)
    }

    /// How a play was noticed: "", "outside" or "recorder".
    pub fn play_via(&self, row: i64) -> Result<String> {
        Ok(self.db.query_row("SELECT via FROM plays WHERE id = ?1", params![row], |r| r.get(0))?)
    }

    /// Seconds per game of plays noticed in this way ("recorder", "outside") that ended since `since`, most first.
    pub fn plays_via_since(&self, via: &str, since: i64) -> Result<Vec<(String, i64)>> {
        let mut st = self.db.prepare("SELECT game, SUM(secs) AS s FROM plays WHERE via = ?1 AND at >= ?2 GROUP BY game ORDER BY s DESC")?;
        let rows = st.query_map(params![via, since], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.filter_map(|r| r.ok()).collect())
    }

    /// How long a heartbeat counts as fresh (seconds).
    pub fn open_fresh() -> i64 { OPEN_FRESH }

    /// Runs several changes as one write (one disk sync instead of one per change).
    pub fn batch<T>(&self, f: impl FnOnce(&Store) -> Result<T>) -> Result<T> {
        self.db.execute_batch("BEGIN")?;
        match f(self) {
            Ok(v) => { self.db.execute_batch("COMMIT")?; Ok(v) }
            Err(e) => { let _ = self.db.execute_batch("ROLLBACK"); Err(e) }
        }
    }

    pub fn open_memory() -> Result<Store> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(db: Connection) -> Result<Store> {
        db.execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS games (
                 id TEXT PRIMARY KEY, json TEXT NOT NULL, missing INTEGER NOT NULL DEFAULT 0);
             CREATE TABLE IF NOT EXISTS profiles (
                 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
                 kind TEXT NOT NULL, pin TEXT);
             CREATE TABLE IF NOT EXISTS plays (
                 id INTEGER PRIMARY KEY AUTOINCREMENT, profile INTEGER NOT NULL,
                 game TEXT NOT NULL, secs INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS settings (
                 profile INTEGER NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
                 PRIMARY KEY (profile, key));
             CREATE TABLE IF NOT EXISTS daily (
                 profile INTEGER NOT NULL, day INTEGER NOT NULL, secs INTEGER NOT NULL DEFAULT 0,
                 bonus INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (profile, day));
             CREATE TABLE IF NOT EXISTS family_log (
                 id INTEGER PRIMARY KEY AUTOINCREMENT, profile INTEGER NOT NULL, day INTEGER NOT NULL,
                 at INTEGER NOT NULL, kind TEXT NOT NULL, game TEXT NOT NULL DEFAULT '');
             CREATE TABLE IF NOT EXISTS app_time (
                 profile INTEGER NOT NULL, day INTEGER NOT NULL, app TEXT NOT NULL, secs INTEGER NOT NULL DEFAULT 0,
                 PRIMARY KEY (profile, day, app));",
        )?;
        // when each play ended (Unix time), for the weekly stats; older plays have none
        let has_at: bool = db.prepare("SELECT 1 FROM pragma_table_info('plays') WHERE name = 'at'")?.exists([])?;
        if !has_at { db.execute("ALTER TABLE plays ADD COLUMN at INTEGER NOT NULL DEFAULT 0", [])?; }
        // when each play started (Unix time; 0 = not known, then end minus length is used), and whether it still runs
        for (col, def) in [("started", "0"), ("open", "0")] {
            let has: bool = db.prepare("SELECT 1 FROM pragma_table_info('plays') WHERE name = ?1")?.exists([col])?;
            if !has { db.execute(&format!("ALTER TABLE plays ADD COLUMN {col} INTEGER NOT NULL DEFAULT {def}"), [])?; }
        }
        // how a play was noticed: "" started by Obsydyn, "outside" seen running while Obsydyn watched,
        // "recorder" seen by the background recorder
        let has_via: bool = db.prepare("SELECT 1 FROM pragma_table_info('plays') WHERE name = 'via'")?.exists([])?;
        if !has_via { db.execute("ALTER TABLE plays ADD COLUMN via TEXT NOT NULL DEFAULT ''", [])?; }
        // plays that still looked open when the app last stopped (crash, power loss): they keep what the last heartbeat wrote.
        // One whose heartbeat is fresh stays open: the background recorder (or this app, restarted) is still on it and continues it.
        db.execute("UPDATE plays SET open = 0 WHERE open != 0 AND at < ?1", params![unix_now() - OPEN_FRESH])?;
        Self::give_uids(&db)?;
        Ok(Store { db })
    }

    /// Every profile has an identity that stays when it is renamed: a restore finds its PIN by it.
    fn give_uids(db: &Connection) -> Result<()> {
        db.execute("INSERT OR IGNORE INTO settings (profile, key, value) SELECT id, 'profile_uid', lower(hex(randomblob(16))) FROM profiles", [])?;
        Ok(())
    }

    // ---- games ----

    pub fn upsert_game(&self, g: &Game) -> Result<()> {
        let json = serde_json::to_string(g)?;
        self.db.execute(
            "INSERT INTO games (id, json, missing) VALUES (?1, ?2, 0)
             ON CONFLICT(id) DO UPDATE SET json = excluded.json, missing = 0",
            params![g.id.0, json],
        )?;
        Ok(())
    }

    pub fn list_games(&self) -> Result<Vec<Game>> {
        let mut st = self.db.prepare("SELECT json, missing FROM games ORDER BY id")?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        let mut out = Vec::new();
        for row in rows {
            let (json, missing) = row?;
            let mut g: Game = serde_json::from_str(&json)?;
            if missing != 0 {
                g.installed = false;
            }
            out.push(g);
        }
        Ok(out)
    }

    pub fn get_game(&self, id: &GameId) -> Result<Option<Game>> {
        Ok(self.list_games()?.into_iter().find(|g| &g.id == id))
    }

    /// Keeps the row, only flags it. A game that vanished from disk is not deleted.
    pub fn mark_missing(&self, id: &GameId, missing: bool) -> Result<()> {
        self.db.execute("UPDATE games SET missing = ?2 WHERE id = ?1", params![id.0, missing as i64])?;
        Ok(())
    }

    // ---- profiles ----

    pub fn add_profile(&self, p: &Profile) -> Result<ProfileId> {
        self.db.execute(
            "INSERT INTO profiles (name, kind, pin) VALUES (?1, ?2, ?3)",
            params![p.name, serde_json::to_string(&p.kind)?, p.pin],
        )?;
        let id = ProfileId(self.db.last_insert_rowid());
        Self::give_uids(&self.db)?;
        Ok(id)
    }

    pub fn list_profiles(&self) -> Result<Vec<Profile>> {
        let mut st = self.db.prepare("SELECT id, name, kind, pin FROM profiles ORDER BY id")?;
        let rows = st.query_map([], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<String>>(3)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (id, name, kind, pin) = row?;
            // the hash never leaves the store: the interface only learns that a PIN is set
            let pin = pin.filter(|p| !p.is_empty()).map(|p| if p == crate::family::PIN_LOCKED { p } else { crate::family::PIN_MARK.to_string() });
            out.push(Profile { id: Some(ProfileId(id)), name, kind: serde_json::from_str(&kind)?, pin });
        }
        Ok(out)
    }

    /// The stored PIN (a salted hash, or an old plain one until `migrate_pins` ran).
    pub fn profile_pin(&self, id: &ProfileId) -> Result<Option<String>> {
        Ok(self.db.query_row("SELECT pin FROM profiles WHERE id = ?1", params![id.0], |r| r.get::<_, Option<String>>(0)).optional()?.flatten().filter(|p| !p.is_empty()))
    }

    /// Stores a PIN as a salted hash; an empty PIN removes it.
    pub fn set_profile_pin(&self, id: &ProfileId, pin: &str) -> Result<()> {
        let v = if pin.is_empty() { None } else { Some(crate::family::hash_pin(pin)) };
        self.db.execute("UPDATE profiles SET pin = ?2 WHERE id = ?1", params![id.0, v])?;
        Ok(())
    }

    /// Marks a PIN as lost (see `family::PIN_LOCKED`).
    pub fn put_locked_pin(&self, id: &ProfileId) -> Result<()> {
        self.db.execute("UPDATE profiles SET pin = ?2 WHERE id = ?1", params![id.0, crate::family::PIN_LOCKED])?;
        Ok(())
    }

    /// Older versions kept PINs as plain text, in the profile and in the settings. Hashes them all.
    pub fn migrate_pins(&self) -> Result<usize> {
        let mut n = 0;
        let mut st = self.db.prepare("SELECT id, pin FROM profiles")?;
        let rows: Vec<(i64, Option<String>)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<std::result::Result<_, _>>()?;
        drop(st);
        for (id, pin) in rows {
            let from_settings = self.get_setting(Some(&ProfileId(id)), "pin")?.filter(|p| !p.is_empty());
            let plain = pin.filter(|p| !p.is_empty() && p != crate::family::PIN_LOCKED && !crate::family::is_hashed(p)).or_else(|| from_settings.clone().filter(|_| true).filter(|_| self.profile_pin(&ProfileId(id)).ok().flatten().is_none()));
            if let Some(p) = plain { self.set_profile_pin(&ProfileId(id), &p)?; n += 1 }
            if from_settings.is_some() { self.db.execute("DELETE FROM settings WHERE profile = ?1 AND key = 'pin'", params![id])?; }
        }
        Ok(n)
    }

    // ---- daily play time, extra time and the family log ----

    pub fn add_daily(&self, profile: &ProfileId, day: i64, secs: u64) -> Result<()> {
        self.db.execute("INSERT INTO daily (profile, day, secs) VALUES (?1, ?2, ?3) ON CONFLICT(profile, day) DO UPDATE SET secs = secs + excluded.secs", params![profile.0, day, secs as i64])?;
        Ok(())
    }
    pub fn add_bonus(&self, profile: &ProfileId, day: i64, secs: u64) -> Result<()> {
        self.db.execute("INSERT INTO daily (profile, day, bonus) VALUES (?1, ?2, ?3) ON CONFLICT(profile, day) DO UPDATE SET bonus = bonus + excluded.bonus", params![profile.0, day, secs as i64])?;
        Ok(())
    }
    /// (seconds played, extra seconds granted) on one day.
    pub fn daily(&self, profile: &ProfileId, day: i64) -> Result<(u64, u64)> {
        Ok(self.db.query_row("SELECT secs, bonus FROM daily WHERE profile = ?1 AND day = ?2", params![profile.0, day], |r| Ok((r.get::<_, i64>(0)?.max(0) as u64, r.get::<_, i64>(1)?.max(0) as u64))).optional()?.unwrap_or((0, 0)))
    }
    /// Seconds played per day from `from` on: (day, secs).
    pub fn daily_since(&self, profile: &ProfileId, from: i64) -> Result<Vec<(i64, u64)>> {
        let mut st = self.db.prepare("SELECT day, secs FROM daily WHERE profile = ?1 AND day >= ?2 ORDER BY day")?;
        let r = st.query_map(params![profile.0, from], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?.max(0) as u64)))?;
        Ok(r.collect::<std::result::Result<_, _>>()?)
    }
    // ---- time in programs (the window in front), per profile, day and program ----

    /// Adds seconds to a program's day. `app` is the program's key (see `appusage::app_key`).
    pub fn add_app_time(&self, profile: &ProfileId, day: i64, app: &str, secs: u64) -> Result<()> {
        self.db.execute("INSERT INTO app_time (profile, day, app, secs) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(profile, day, app) DO UPDATE SET secs = secs + excluded.secs", params![profile.0, day, app, secs as i64])?;
        Ok(())
    }
    /// (day, program, seconds) from `from` to `to`, both included.
    pub fn app_time_between(&self, profile: &ProfileId, from: i64, to: i64) -> Result<Vec<(i64, String, u64)>> {
        let mut st = self.db.prepare("SELECT day, app, secs FROM app_time WHERE profile = ?1 AND day >= ?2 AND day <= ?3 ORDER BY day, secs DESC")?;
        let r = st.query_map(params![profile.0, from, to], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, i64>(2)?.max(0) as u64)))?;
        Ok(r.collect::<std::result::Result<_, _>>()?)
    }
    /// Drops the time of days before `keep_from` (the history is kept for a limited time).
    pub fn prune_app_time(&self, keep_from: i64) -> Result<()> {
        self.db.execute("DELETE FROM app_time WHERE day < ?1", params![keep_from])?;
        Ok(())
    }
    /// Forgets all program time of one profile.
    pub fn clear_app_time(&self, profile: &ProfileId) -> Result<()> {
        self.db.execute("DELETE FROM app_time WHERE profile = ?1", params![profile.0])?;
        Ok(())
    }
    /// Notes a limit that was hit or a start that was refused, once per kind, game and day.
    pub fn log_family(&self, profile: &ProfileId, day: i64, kind: &str, game: &str) -> Result<()> {
        let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
        let had: bool = self.db.prepare("SELECT 1 FROM family_log WHERE profile = ?1 AND day = ?2 AND kind = ?3 AND game = ?4")?.exists(params![profile.0, day, kind, game])?;
        if !had { self.db.execute("INSERT INTO family_log (profile, day, at, kind, game) VALUES (?1, ?2, ?3, ?4, ?5)", params![profile.0, day, at, kind, game])?; }
        Ok(())
    }
    /// (day, kind, game) since `from`, oldest first.
    pub fn family_log_since(&self, profile: &ProfileId, from: i64) -> Result<Vec<(i64, String, String)>> {
        let mut st = self.db.prepare("SELECT day, kind, game FROM family_log WHERE profile = ?1 AND day >= ?2 ORDER BY id")?;
        let r = st.query_map(params![profile.0, from], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        Ok(r.collect::<std::result::Result<_, _>>()?)
    }

    /// Removes a profile with everything that is only its own, and every reference to it, in one write.
    pub fn delete_profile(&self, id: &ProfileId) -> Result<()> {
        self.batch(|s| {
            // the platform accounts counted for this player (chosen, or as the first one): they must not
            // pass to the next profile
            let owner = s.get_setting(None, "accounts_owner")?.unwrap_or_default();
            let first = s.list_profiles()?.into_iter().find(|p| !matches!(p.kind, ProfileKind::Guest { .. })).and_then(|p| p.id);
            if owner == id.0.to_string() || (owner.is_empty() && first.as_ref() == Some(id)) {
                s.set_setting(None, "accounts_owner", "none")?;
            }
            for table in ["daily", "app_time", "family_log", "plays", "settings"] {
                s.db.execute(&format!("DELETE FROM {table} WHERE profile = ?1"), params![id.0])?;
            }
            s.db.execute("DELETE FROM profiles WHERE id = ?1", params![id.0])?;
            for key in ["pinlock", "avatar", "pcolor"] {
                s.db.execute("DELETE FROM settings WHERE profile = ?1 AND key = ?2", params![GLOBAL, format!("{key}:{}", id.0)])?;
            }
            s.db.execute("DELETE FROM settings WHERE profile = ?1 AND key IN ('pc_admin', 'family_manager', 'recorder_for') AND value = ?2", params![GLOBAL, id.0.to_string()])?;
            let mut st = s.db.prepare("SELECT profile, value FROM settings WHERE key = 'parents'")?;
            let lists: Vec<(i64, String)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<std::result::Result<_, _>>()?;
            drop(st);
            for (child, list) in lists {
                let old = crate::accounts::parse_ids(&list);
                let new: Vec<i64> = old.iter().copied().filter(|p| *p != id.0).collect();
                if new.len() != old.len() { s.db.execute("UPDATE settings SET value = ?2 WHERE profile = ?1 AND key = 'parents'", params![child, crate::accounts::join_ids(&new)])?; }
            }
            Ok(())
        })
    }

    /// How much play one profile has: (seconds, number of games), for the removal question.
    pub fn play_totals(&self, id: &ProfileId) -> Result<(u64, u64)> {
        Ok(self.db.query_row("SELECT COALESCE(SUM(secs), 0), COUNT(DISTINCT game) FROM plays WHERE profile = ?1", params![id.0], |r| Ok((r.get::<_, i64>(0)?.max(0) as u64, r.get::<_, i64>(1)?.max(0) as u64)))?)
    }

    /// Removes guests that were created as temporary, together with their data.
    pub fn purge_temporary_guests(&self) -> Result<usize> {
        let doomed: Vec<ProfileId> = self
            .list_profiles()?
            .into_iter()
            .filter(|p| p.kind == ProfileKind::Guest { temporary: true })
            .filter_map(|p| p.id)
            .collect();
        for id in &doomed {
            self.delete_profile(id)?;
        }
        Ok(doomed.len())
    }

    pub fn rename_profile(&self, id: &ProfileId, name: &str) -> Result<()> {
        self.db.execute("UPDATE profiles SET name = ?2 WHERE id = ?1", params![id.0, name])?;
        Ok(())
    }

    /// The Keep button: a temporary guest becomes a saved guest.
    pub fn keep_guest(&self, id: &ProfileId) -> Result<()> {
        self.db.execute(
            "UPDATE profiles SET kind = ?2 WHERE id = ?1",
            params![id.0, serde_json::to_string(&ProfileKind::Guest { temporary: false })?],
        )?;
        Ok(())
    }

    // ---- play time and top row ----

    pub fn record_play(&self, profile: &ProfileId, game: &GameId, secs: u64) -> Result<()> {
        let now = unix_now();
        self.db.execute(
            "INSERT INTO plays (profile, game, secs, at, started) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![profile.0, game.0, secs as i64, now, now - secs as i64],
        )?;
        Ok(())
    }

    /// A play begins: saved at once (with its start), so a crash or closing Obsydyn keeps what ran so far.
    /// `started` is Unix time. Returns the row to update with `touch_play` and close with `end_play`.
    pub fn begin_play(&self, profile: &ProfileId, game: &GameId, started: i64) -> Result<i64> {
        self.db.execute(
            "INSERT INTO plays (profile, game, secs, at, started, open) VALUES (?1, ?2, 0, ?3, ?3, 1)",
            params![profile.0, game.0, started],
        )?;
        Ok(self.db.last_insert_rowid())
    }

    /// Heartbeat of a running play: length so far, and now as its latest end.
    pub fn touch_play(&self, row: i64, secs: u64) -> Result<()> {
        self.db.execute("UPDATE plays SET secs = ?2, at = ?3 WHERE id = ?1", params![row, secs as i64, unix_now()])?;
        Ok(())
    }

    /// The play ended with this length.
    pub fn end_play(&self, row: i64, secs: u64) -> Result<()> {
        self.db.execute("UPDATE plays SET secs = ?2, at = ?3, open = 0 WHERE id = ?1", params![row, secs as i64, unix_now()])?;
        Ok(())
    }

    /// A play that turned out to belong to another one (a launcher handing over to the real game).
    pub fn drop_play(&self, row: i64) -> Result<()> {
        self.db.execute("DELETE FROM plays WHERE id = ?1", params![row])?;
        Ok(())
    }

    /// A play's start moved earlier (the game was found running after its launcher had ended).
    pub fn set_play_start(&self, row: i64, started: i64) -> Result<()> {
        self.db.execute("UPDATE plays SET started = ?2 WHERE id = ?1", params![row, started])?;
        Ok(())
    }

    /// Joins sittings of one game by one profile that follow each other within `gap` seconds (a launcher restart, a
    /// crash and a relaunch) into one play: the first start, the last end, the seconds added up. Plays still open and
    /// plays without dates are left alone. The same call again changes nothing. Returns how many rows are gone.
    /// Older rows are NOT rolled up into day totals: Wrapped and the statistics read each play's start and end
    /// (time of day, month, rhythm), so that detail is kept.
    pub fn merge_close_plays(&self, gap: i64) -> Result<usize> {
        let mut st = self.db.prepare("SELECT id, profile, game, secs, at, CASE WHEN started > 0 THEN started ELSE at - secs END AS s FROM plays WHERE open = 0 AND at > 0 ORDER BY profile, game, s, id")?;
        let rows: Vec<(i64, i64, String, i64, i64, i64)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?)))?.collect::<std::result::Result<_, _>>()?;
        drop(st);
        let mut gone = 0;
        let mut cur: Option<(i64, i64, String, i64, i64, i64)> = None;
        let mut dirty = false;
        let tx = self.db.unchecked_transaction()?;
        let flush = |c: &Option<(i64, i64, String, i64, i64, i64)>, dirty: bool| -> Result<()> {
            if let (Some(c), true) = (c, dirty) { tx.execute("UPDATE plays SET secs = ?2, at = ?3, started = ?4 WHERE id = ?1", params![c.0, c.3, c.4, c.5])?; }
            Ok(())
        };
        for r in rows {
            match cur.as_mut() {
                Some(c) if c.1 == r.1 && c.2 == r.2 && r.5 - c.4 < gap => {
                    c.3 += r.3;
                    c.4 = c.4.max(r.4);
                    tx.execute("DELETE FROM plays WHERE id = ?1", params![r.0])?;
                    gone += 1;
                    dirty = true;
                }
                _ => { flush(&cur, dirty)?; dirty = false; cur = Some(r); }
            }
        }
        flush(&cur, dirty)?;
        tx.commit()?;
        Ok(gone)
    }

    /// Every play with its times: (game, start, end, seconds), oldest first. Start falls back to end minus
    /// length; plays from before dates were kept (end 0) are left out, nothing is made up for them.
    pub fn play_log(&self, profile: &ProfileId) -> Result<Vec<(String, i64, i64, u64)>> {
        let mut st = self.db.prepare("SELECT game, started, at, secs FROM plays WHERE profile = ?1 AND at > 0 ORDER BY id")?;
        let rows = st.query_map(params![profile.0], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?, r.get::<_, i64>(3)?.max(0) as u64)))?;
        let mut out = Vec::new();
        for r in rows {
            let (g, s, at, secs) = r?;
            out.push((g, if s > 0 { s } else { at - secs as i64 }, at, secs));
        }
        Ok(out)
    }

    pub fn play_time(&self, profile: &ProfileId, game: &GameId) -> Result<u64> {
        let n: i64 = self.db.query_row(
            "SELECT COALESCE(SUM(secs), 0) FROM plays WHERE profile = ?1 AND game = ?2",
            params![profile.0, game.0],
            |r| r.get(0),
        )?;
        Ok(n as u64)
    }

    /// Seconds played per game by one profile.
    pub fn play_times(&self, profile: &ProfileId) -> Result<std::collections::BTreeMap<String, u64>> {
        let mut st = self.db.prepare("SELECT game, SUM(secs) FROM plays WHERE profile = ?1 GROUP BY game")?;
        let rows = st.query_map(params![profile.0], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
        let mut out = std::collections::BTreeMap::new();
        for r in rows {
            let (g, n) = r?;
            out.insert(g, n as u64);
        }
        Ok(out)
    }

    /// Every play of one profile, oldest first: (game, seconds, ended at Unix time or 0).
    pub fn play_sessions(&self, profile: &ProfileId) -> Result<Vec<(String, u64, u64)>> {
        let mut st = self.db.prepare("SELECT game, secs, at FROM plays WHERE profile = ?1 ORDER BY id")?;
        let rows = st.query_map(params![profile.0], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)? as u64, r.get::<_, i64>(2)?.max(0) as u64)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Every play of one profile with its row, start and end (Unix seconds; a start of 0 means "not known"), oldest first.
    pub fn plays_detail(&self, profile: &ProfileId) -> Result<Vec<PlayRow>> {
        let mut st = self.db.prepare("SELECT id, game, secs, started, at, open FROM plays WHERE profile = ?1 ORDER BY id")?;
        let rows = st.query_map(params![profile.0], |r| Ok(PlayRow { id: r.get(0)?, game: r.get(1)?, secs: r.get::<_, i64>(2)?.max(0) as u64, started: r.get(3)?, at: r.get(4)?, open: r.get::<_, i64>(5)? != 0 }))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Removes one play of this profile (not one that still runs). True when a row went.
    pub fn delete_play(&self, profile: &ProfileId, row: i64) -> Result<bool> {
        let n = self.db.execute("DELETE FROM plays WHERE id = ?1 AND profile = ?2 AND open = 0", params![row, profile.0])?;
        Ok(n > 0)
    }

    pub fn total_play_time(&self, profile: &ProfileId) -> Result<u64> {
        let n: i64 = self.db.query_row(
            "SELECT COALESCE(SUM(secs), 0) FROM plays WHERE profile = ?1",
            params![profile.0],
            |r| r.get(0),
        )?;
        Ok(n as u64)
    }

    /// Games this profile played, newest first, limited by the profile's top row size.
    pub fn top_row(&self, profile: &ProfileId) -> Result<Vec<GameId>> {
        let limit = self.top_row_limit(profile)?;
        let mut st = self.db.prepare(
            "SELECT game FROM plays WHERE profile = ?1 GROUP BY game ORDER BY MAX(id) DESC LIMIT ?2",
        )?;
        let rows = st.query_map(params![profile.0, limit], |r| r.get::<_, String>(0))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(GameId(r?));
        }
        Ok(out)
    }

    pub fn top_row_limit(&self, profile: &ProfileId) -> Result<i64> {
        Ok(self
            .get_setting(Some(profile), "top_row_limit")?
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(DEFAULT_TOP_ROW)
            .clamp(1, 20))
    }

    pub fn set_top_row_limit(&self, profile: &ProfileId, n: i64) -> Result<()> {
        self.set_setting(Some(profile), "top_row_limit", &n.clamp(1, 20).to_string())
    }

    // ---- settings ----

    pub fn set_setting(&self, profile: Option<&ProfileId>, key: &str, value: &str) -> Result<()> {
        let p = profile.map(|p| p.0).unwrap_or(GLOBAL);
        self.db.execute(
            "INSERT INTO settings (profile, key, value) VALUES (?1, ?2, ?3)
             ON CONFLICT(profile, key) DO UPDATE SET value = excluded.value",
            params![p, key, value],
        )?;
        Ok(())
    }

    /// Every setting of one profile (or the global ones when `profile` is None).
    pub fn all_settings(&self, profile: Option<&ProfileId>) -> Result<std::collections::BTreeMap<String, String>> {
        let p = profile.map(|p| p.0).unwrap_or(GLOBAL);
        // the profile's identity is not a setting of it
        let mut st = self.db.prepare("SELECT key, value FROM settings WHERE profile = ?1 AND key != 'profile_uid'")?;
        let rows = st.query_map(params![p], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        let mut out = std::collections::BTreeMap::new();
        for r in rows {
            let (k, v) = r?;
            out.insert(k, v);
        }
        Ok(out)
    }

    pub fn get_setting(&self, profile: Option<&ProfileId>, key: &str) -> Result<Option<String>> {
        let p = profile.map(|p| p.0).unwrap_or(GLOBAL);
        Ok(self
            .db
            .query_row("SELECT value FROM settings WHERE profile = ?1 AND key = ?2", params![p, key], |r| r.get(0))
            .optional()?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Store {
        Store::open_memory().unwrap()
    }

    fn play(s: &Store, profile: i64, game: &str, started: i64, secs: i64) {
        s.db.execute("INSERT INTO plays (profile, game, secs, at, started) VALUES (?1, ?2, ?3, ?4, ?5)", params![profile, game, secs, started + secs, started]).unwrap();
    }

    #[test]
    fn sittings_less_than_two_minutes_apart_become_one_play() {
        let s = store();
        play(&s, 1, "a", 1000, 600); // ends 1600
        play(&s, 1, "a", 1700, 300); // 100 s later: joined
        play(&s, 1, "a", 2300, 60);  // 300 s after 2000: separate
        play(&s, 1, "b", 1650, 50);  // another game: untouched
        play(&s, 2, "a", 1650, 50);  // another profile: untouched
        assert_eq!(s.merge_close_plays(120).unwrap(), 1);
        let log = s.play_log(&ProfileId(1)).unwrap();
        let a: Vec<_> = log.iter().filter(|l| l.0 == "a").collect();
        assert_eq!(a.len(), 2);
        assert_eq!((a[0].1, a[0].2, a[0].3), (1000, 2000, 900));
        assert_eq!(s.play_time(&ProfileId(1), &GameId("a".into())).unwrap(), 960);
        assert_eq!(s.merge_close_plays(120).unwrap(), 0);
    }

    /// Makes a test data folder for measuring the recorder: `OBSYDYN_MAKE_DB=<path> cargo test -p obsydyn-core make_db -- --ignored`
    #[test]
    #[ignore]
    fn make_db() {
        let Some(p) = std::env::var_os("OBSYDYN_MAKE_DB") else { return };
        let s = Store::open(Path::new(&p)).unwrap();
        let id = s.add_profile(&Profile::full("Player")).unwrap();
        s.set_setting(None, "recorder", "on").unwrap();
        s.set_setting(None, "last_profile", &id.0.to_string()).unwrap();
    }

    /// Measured size of the plays: `cargo test -p obsydyn-core play_size -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn play_size() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        let s = Store::open(&path).unwrap();
        s.db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;").unwrap();
        let base = std::fs::metadata(&path).unwrap().len();
        for i in 0..5000i64 { play(&s, 1, &format!("steam:{}", 100000 + i % 40), 1_700_000_000 + i * 20_000, 1800 + i % 3000) }
        s.db.execute_batch("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;").unwrap();
        let full = std::fs::metadata(&path).unwrap().len();
        println!("empty db {base} B, 5000 plays {full} B, {:.1} bytes per play", (full - base) as f64 / 5000.0);
    }

    #[test]
    fn empty_store_lists_nothing() {
        let s = store();
        assert!(s.list_games().unwrap().is_empty());
        assert!(s.list_profiles().unwrap().is_empty());
    }

    #[test]
    fn play_time_is_per_profile() {
        let s = store();
        let a = s.add_profile(&Profile::full("Ben")).unwrap();
        let b = s.add_profile(&Profile::full("Leo")).unwrap();
        let g = GameId::new(Source::Recomp, "zelda64");
        s.record_play(&a, &g, 600).unwrap();
        s.record_play(&b, &g, 90).unwrap();
        s.record_play(&a, &g, 60).unwrap();
        assert_eq!(s.play_time(&a, &g).unwrap(), 660);
        assert_eq!(s.play_times(&a).unwrap().get(&g.0), Some(&660));
        assert_eq!(s.play_time(&b, &g).unwrap(), 90);
    }

    #[test]
    fn top_row_orders_by_latest_play_and_respects_limit() {
        let s = store();
        let p = s.add_profile(&Profile::full("Ben")).unwrap();
        let ids: Vec<GameId> = ["a", "b", "c", "d"].iter().map(|n| GameId::new(Source::Native, n)).collect();
        for g in &ids {
            s.record_play(&p, g, 10).unwrap();
        }
        s.record_play(&p, &ids[0], 10).unwrap(); // a is now the newest
        s.set_top_row_limit(&p, 3).unwrap();
        let row = s.top_row(&p).unwrap();
        assert_eq!(row, vec![ids[0].clone(), ids[3].clone(), ids[2].clone()]);
    }

    #[test]
    fn top_row_limit_is_clamped_to_1_20() {
        let s = store();
        let p = s.add_profile(&Profile::full("Ben")).unwrap();
        assert_eq!(s.top_row_limit(&p).unwrap(), 9);
        s.set_top_row_limit(&p, 0).unwrap();
        assert_eq!(s.top_row_limit(&p).unwrap(), 1);
        s.set_top_row_limit(&p, 99).unwrap();
        assert_eq!(s.top_row_limit(&p).unwrap(), 20);
    }

    #[test]
    fn daily_time_and_bonus_are_kept_per_day() {
        let s = store();
        let p = s.add_profile(&Profile::full("Leo")).unwrap();
        s.add_daily(&p, 100, 60).unwrap();
        s.add_daily(&p, 100, 30).unwrap();
        s.add_bonus(&p, 100, 900).unwrap();
        s.add_daily(&p, 101, 5).unwrap();
        assert_eq!(s.daily(&p, 100).unwrap(), (90, 900));
        assert_eq!(s.daily(&p, 102).unwrap(), (0, 0));
        assert_eq!(s.daily_since(&p, 101).unwrap(), vec![(101, 5)]);
        s.log_family(&p, 100, "limit", "").unwrap();
        s.log_family(&p, 100, "limit", "").unwrap();
        assert_eq!(s.family_log_since(&p, 0).unwrap().len(), 1);
    }

    #[test]
    fn plain_pins_are_hashed_and_never_listed() {
        let s = store();
        let p = s.add_profile(&Profile { pin: Some("1234".into()), ..Profile::full("Ben") }).unwrap();
        let q = s.add_profile(&Profile::full("Mia")).unwrap();
        s.set_setting(Some(&q), "pin", "9999").unwrap();
        assert_eq!(s.migrate_pins().unwrap(), 2);
        let (a, b) = (s.profile_pin(&p).unwrap().unwrap(), s.profile_pin(&q).unwrap().unwrap());
        assert!(crate::family::is_hashed(&a) && crate::family::verify_pin(&a, "1234"));
        assert!(crate::family::verify_pin(&b, "9999"));
        assert_eq!(s.get_setting(Some(&q), "pin").unwrap(), None);
        assert_eq!(s.migrate_pins().unwrap(), 0);
        assert!(s.list_profiles().unwrap().iter().all(|x| x.pin.as_deref() == Some("set")));
        s.set_profile_pin(&p, "").unwrap();
        assert_eq!(s.profile_pin(&p).unwrap(), None);
    }

    #[test]
    fn missing_game_stays_in_store() {
        let s = store();
        let g = Game::new(Source::Recomp, "starship", "Starship");
        s.upsert_game(&g).unwrap();
        s.mark_missing(&g.id, true).unwrap();
        let all = s.list_games().unwrap();
        assert_eq!(all.len(), 1);
        assert!(!all[0].installed);
        s.upsert_game(&g).unwrap(); // a rescan that finds it again clears the flag
        assert!(s.list_games().unwrap()[0].installed);
    }

    #[test]
    fn guest_marked_temporary_can_be_purged_and_kept() {
        let s = store();
        s.add_profile(&Profile::full("Ben")).unwrap();
        let lucas = s.add_profile(&Profile::guest("Lucas")).unwrap();
        let mia = s.add_profile(&Profile::guest("Mia")).unwrap();
        s.keep_guest(&mia).unwrap();
        s.record_play(&lucas, &GameId::new(Source::Native, "x"), 5).unwrap();
        assert_eq!(s.purge_temporary_guests().unwrap(), 1);
        let names: Vec<String> = s.list_profiles().unwrap().into_iter().map(|p| p.name).collect();
        assert_eq!(names, vec!["Ben", "Mia"]);
        assert_eq!(s.play_time(&lucas, &GameId::new(Source::Native, "x")).unwrap(), 0);
    }

    #[test]
    fn settings_are_per_profile_with_a_global_fallback_slot() {
        let s = store();
        let p = s.add_profile(&Profile::full("Ben")).unwrap();
        s.set_setting(None, "autostart", "true").unwrap();
        s.set_setting(Some(&p), "theme", "winter").unwrap();
        assert_eq!(s.get_setting(None, "autostart").unwrap().as_deref(), Some("true"));
        assert_eq!(s.get_setting(Some(&p), "theme").unwrap().as_deref(), Some("winter"));
        assert_eq!(s.get_setting(None, "theme").unwrap(), None);
        assert_eq!(s.all_settings(Some(&p)).unwrap().len(), 1);
        assert_eq!(s.all_settings(None).unwrap().get("autostart").map(String::as_str), Some("true"));
    }
}

#[cfg(test)]
mod delete_owner_tests {
    use super::*;

    /// The platform accounts of a removed player do not count for the next one.
    #[test]
    fn the_platform_accounts_do_not_pass_on() {
        let owner = |s: &Store| s.get_setting(None, "accounts_owner").unwrap();
        let s = Store::open_memory().unwrap();
        let [a, b, c] = ["A", "B", "C"].map(|n| s.add_profile(&Profile::full(n)).unwrap());
        s.delete_profile(&c).unwrap();
        assert_eq!(owner(&s), None, "somebody else's: nothing changes");
        s.delete_profile(&a).unwrap();
        assert_eq!(owner(&s).as_deref(), Some("none"), "the first profile owned them by default");
        let d = s.add_profile(&Profile::full("D")).unwrap();
        assert!(d.0 > c.0, "numbers are not used again");
        s.set_setting(None, "accounts_owner", &d.0.to_string()).unwrap();
        s.delete_profile(&d).unwrap();
        assert_eq!(owner(&s).as_deref(), Some("none"));
        let _ = b;
    }
}
