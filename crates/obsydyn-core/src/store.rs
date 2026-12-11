//! SQLite library: games, profiles, play time and settings.

use crate::model::*;
use crate::Result;
use rusqlite::{params, Connection, OptionalExtension};
use std::path::Path;

pub const DEFAULT_TOP_ROW: i64 = 9;
const GLOBAL: i64 = 0;

pub struct Store {
    db: Connection,
}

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
                 PRIMARY KEY (profile, key));",
        )?;
        // when each play ended (Unix time), for the weekly stats; older plays have none
        let has_at: bool = db.prepare("SELECT 1 FROM pragma_table_info('plays') WHERE name = 'at'")?.exists([])?;
        if !has_at { db.execute("ALTER TABLE plays ADD COLUMN at INTEGER NOT NULL DEFAULT 0", [])?; }
        Ok(Store { db })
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
        Ok(ProfileId(self.db.last_insert_rowid()))
    }

    pub fn list_profiles(&self) -> Result<Vec<Profile>> {
        let mut st = self.db.prepare("SELECT id, name, kind, pin FROM profiles ORDER BY id")?;
        let rows = st.query_map([], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<String>>(3)?))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (id, name, kind, pin) = row?;
            out.push(Profile { id: Some(ProfileId(id)), name, kind: serde_json::from_str(&kind)?, pin });
        }
        Ok(out)
    }

    pub fn delete_profile(&self, id: &ProfileId) -> Result<()> {
        self.db.execute("DELETE FROM plays WHERE profile = ?1", params![id.0])?;
        self.db.execute("DELETE FROM settings WHERE profile = ?1", params![id.0])?;
        self.db.execute("DELETE FROM profiles WHERE id = ?1", params![id.0])?;
        Ok(())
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
        self.db.execute(
            "INSERT INTO plays (profile, game, secs, at) VALUES (?1, ?2, ?3, ?4)",
            params![profile.0, game.0, secs as i64, std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)],
        )?;
        Ok(())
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
        let mut st = self.db.prepare("SELECT key, value FROM settings WHERE profile = ?1")?;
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
