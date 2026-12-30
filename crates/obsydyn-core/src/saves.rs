//! Per-profile saves. A game keeps its saves in one live folder; this swaps which
//! profile's files sit there, and always takes a dated backup first.

use crate::model::{GameId, ProfileId};
use crate::Result;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

pub const KEEP_BACKUPS: usize = 5;
static COUNTER: AtomicU32 = AtomicU32::new(0);

pub struct SaveSwap {
    root: PathBuf,
    keep: usize,
}

fn safe(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect()
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn is_empty_dir(p: &Path) -> bool {
    fs::read_dir(p).map(|mut d| d.next().is_none()).unwrap_or(true)
}

fn sibling(p: &Path, suffix: &str) -> PathBuf {
    let mut n = p.file_name().unwrap_or_default().to_os_string();
    n.push(suffix);
    p.with_file_name(n)
}

/// (files, bytes) of a folder tree, to check a copy before it replaces anything.
fn tree_stats(p: &Path) -> (u64, u64) {
    let mut t = (0, 0);
    if let Ok(d) = fs::read_dir(p) {
        for e in d.flatten() {
            match e.file_type() {
                Ok(ft) if ft.is_dir() => { let s = tree_stats(&e.path()); t.0 += s.0; t.1 += s.1 }
                Ok(_) => { t.0 += 1; t.1 += e.metadata().map(|m| m.len()).unwrap_or(0) }
                Err(_) => {}
            }
        }
    }
    t
}

/// Puts a folder back in order after a crash in the middle of a replace: the old copy comes back
/// when the folder is missing, a half-written new copy is dropped.
fn heal(p: &Path) {
    let (old, new) = (sibling(p, ".obsydyn-old"), sibling(p, ".obsydyn-new"));
    if !p.exists() && old.exists() {
        let _ = fs::rename(&old, p);
    }
    let _ = fs::remove_dir_all(&new);
    if p.exists() {
        let _ = fs::remove_dir_all(&old);
    }
}

/// A replace cut off between its two renames leaves no folder at all: the old one comes back before anything
/// (the game too) makes a fresh one in its place.
pub fn bring_back(p: &Path) {
    let old = sibling(p, ".obsydyn-old");
    if !p.exists() && old.is_dir() { let _ = fs::rename(&old, p); }
}

/// Replaces `to` with a copy of `from` (`None`: an empty folder). The copy is made beside it and
/// checked first, then the folders are switched by renaming, so a failure or crash at any moment
/// leaves either the old folder or the complete new one (never half of each).
fn replace_dir_with(from: Option<&Path>, to: &Path) -> Result<()> {
    heal(to);
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    let (stage, old) = (sibling(to, ".obsydyn-new"), sibling(to, ".obsydyn-old"));
    let _ = fs::remove_dir_all(&stage);
    let made = match from {
        Some(f) => copy_dir(f, &stage).and_then(|_| {
            if tree_stats(f) == tree_stats(&stage) { Ok(()) } else { Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "the copy does not match").into()) }
        }),
        None => fs::create_dir_all(&stage).map_err(Into::into),
    };
    if let Err(e) = made {
        let _ = fs::remove_dir_all(&stage);
        return Err(e);
    }
    let had = to.exists();
    if had {
        if let Err(e) = fs::rename(to, &old) {
            let _ = fs::remove_dir_all(&stage);
            return Err(e.into());
        }
    }
    if let Err(e) = fs::rename(&stage, to) {
        if had {
            let _ = fs::rename(&old, to);
        }
        let _ = fs::remove_dir_all(&stage);
        return Err(e.into());
    }
    let _ = fs::remove_dir_all(&old);
    Ok(())
}

/// Replaces `to` with a checked copy of `from` (the copy is made beside it and switched by renaming).
pub fn replace_folder(from: &Path, to: &Path) -> Result<()> { replace_dir(from, to) }

/// (files, bytes) of a folder tree.
pub fn folder_stats(p: &Path) -> (u64, u64) { tree_stats(p) }

fn replace_dir(from: &Path, to: &Path) -> Result<()> {
    replace_dir_with(Some(from), to)
}

/// Who the live folder belongs to. `Moving(from, to)`: from's folder is stored, the live folder is being switched.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Owner {
    Nobody,
    Player(i64),
    Moving(i64, i64),
}

impl SaveSwap {
    pub fn new(root: &Path) -> Self {
        SaveSwap { root: root.to_path_buf(), keep: KEEP_BACKUPS }
    }

    fn store_dir(&self, game: &GameId, profile: &ProfileId) -> PathBuf {
        self.root.join(safe(&game.0)).join(format!("p{}", profile.0))
    }

    fn backup_root(&self, game: &GameId, profile: &ProfileId) -> PathBuf {
        self.root.join(safe(&game.0)).join("_backups").join(format!("p{}", profile.0))
    }

    /// The name of a game's folder under the root.
    pub fn folder_name(game: &GameId) -> String { safe(&game.0) }

    /// Per profile number: the game folders that hold stored saves or backups of it, and their size in bytes.
    pub fn players(&self) -> std::collections::BTreeMap<i64, Vec<(String, u64)>> {
        let mut out = std::collections::BTreeMap::<i64, std::collections::BTreeMap<String, u64>>::new();
        for game in fs::read_dir(&self.root).into_iter().flatten().filter_map(|e| e.ok()) {
            let name = game.file_name().to_string_lossy().to_string();
            for dir in [game.path(), game.path().join("_backups")] {
                for e in fs::read_dir(dir).into_iter().flatten().filter_map(|e| e.ok()) {
                    let Some(id) = e.file_name().to_str().and_then(|n| n.strip_prefix('p')).and_then(|n| n.parse::<i64>().ok()) else { continue };
                    let (files, bytes) = tree_stats(&e.path());
                    if files > 0 { *out.entry(id).or_default().entry(name.clone()).or_default() += bytes; }
                }
            }
        }
        out.into_iter().map(|(id, games)| (id, games.into_iter().collect())).collect()
    }

    /// Removes one profile's stored saves and save backups of every game. The games' own folders stay.
    pub fn delete_player(&self, profile: &ProfileId) -> Result<()> {
        let name = format!("p{}", profile.0);
        for game in fs::read_dir(&self.root).into_iter().flatten().filter_map(|e| e.ok()) {
            for dir in [game.path().join(&name), game.path().join("_backups").join(&name)] {
                if dir.is_dir() { fs::remove_dir_all(dir)?; }
            }
        }
        Ok(())
    }

    /// Removes the copies Obsydyn made of one deleted guest's saves. Links and junctions are never
    /// followed, and nothing outside the store is touched. `busy` says which game folder is running.
    /// False while something has to wait (a running game, a cut-off switch, or a game folder that still
    /// holds the guest's saves, so the next switch copies them once more): call it again later.
    pub fn purge_guest(&self, guest: &ProfileId, busy: &dyn Fn(&str) -> bool) -> bool {
        // `symlink_metadata` says "directory" only for a real one, never for a link or a junction
        let real = |p: &Path| fs::symlink_metadata(p).map(|m| m.is_dir()).unwrap_or(false);
        let games = match fs::read_dir(&self.root) {
            Ok(g) => g,
            Err(e) => return e.kind() == std::io::ErrorKind::NotFound,
        };
        let name = format!("p{}", guest.0);
        let mut done = true;
        for entry in games {
            let Ok(entry) = entry else { done = false; continue };
            let game = entry.path();
            if !real(&game) { continue }
            let folder = entry.file_name().to_string_lossy().to_string();
            let owner = self.owner(&GameId(folder.clone()));
            let involved = match owner {
                Owner::Player(p) => p == guest.0,
                Owner::Moving(a, b) => a == guest.0 || b == guest.0,
                Owner::Nobody => false,
            };
            let backups = game.join("_backups");
            let mut mine = vec![game.join(&name)];
            if real(&backups) { mine.push(backups.join(&name)); }
            mine.retain(|p| real(p));
            if busy(&folder) || (involved && matches!(owner, Owner::Moving(..))) {
                done &= !involved && mine.is_empty();
                continue;
            }
            done &= !involved;
            for dir in mine {
                done &= fs::remove_dir_all(dir).is_ok();
            }
        }
        done
    }

    /// Backups of one profile's saves for one game, oldest first.
    pub fn backups(&self, game: &GameId, profile: &ProfileId) -> Vec<PathBuf> {
        let mut v: Vec<PathBuf> = fs::read_dir(self.backup_root(game, profile))
            .map(|d| d.filter_map(|e| e.ok()).map(|e| e.path()).collect())
            .unwrap_or_default();
        v.sort();
        v
    }

    /// When a backup was taken (Unix milliseconds), from its folder name.
    pub fn backup_time_ms(backup: &Path) -> Option<u64> {
        backup.file_name()?.to_string_lossy().split('-').next()?.parse().ok()
    }

    /// Puts one of the profile's backups back as the live saves. The current saves are backed up
    /// first, so a restore can be undone. `backup` must be one of `backups(game, profile)`.
    pub fn restore(&self, game: &GameId, profile: &ProfileId, backup: &Path, live_dir: &Path) -> Result<()> {
        if !self.backups(game, profile).iter().any(|b| b == backup) {
            return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "that is not a backup of this game").into());
        }
        // copied aside first: taking the safety backup below may delete the oldest backup, maybe this one
        let staging = self.root.join("_restore_tmp");
        let _ = fs::remove_dir_all(&staging);
        copy_dir(backup, &staging)?;
        self.backup(game, profile, live_dir)?;
        let done = replace_dir(&staging, live_dir);
        let _ = fs::remove_dir_all(&staging);
        done
    }

    /// Puts one of the profile's backups back into that profile's STORED saves (the live folder
    /// belongs to someone else right now). The stored saves are backed up first.
    pub fn restore_stored(&self, game: &GameId, profile: &ProfileId, backup: &Path) -> Result<()> {
        if !self.backups(game, profile).iter().any(|b| b == backup) {
            return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "that is not a backup of this game").into());
        }
        let staging = self.root.join("_restore_tmp");
        let _ = fs::remove_dir_all(&staging);
        copy_dir(backup, &staging)?;
        let store = self.store_dir(game, profile);
        self.backup(game, profile, &store)?;
        let done = replace_dir(&staging, &store);
        let _ = fs::remove_dir_all(&staging);
        done
    }

    /// How many backups are kept per game and player (at least 1).
    pub fn with_keep(mut self, keep: usize) -> Self { self.keep = keep.max(1); self }

    /// Size in bytes and file count of one backup.
    pub fn backup_size(backup: &Path) -> (u64, u64) { let (f, b) = tree_stats(backup); (b, f) }

    /// Deletes one of the profile's backups (it must be listed in `backups`).
    pub fn delete_backup(&self, game: &GameId, profile: &ProfileId, backup: &Path) -> Result<()> {
        if !self.backups(game, profile).iter().any(|b| b == backup) {
            return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "that is not a backup of this game").into());
        }
        fs::remove_dir_all(backup)?;
        Ok(())
    }

    /// Deletes the oldest backups until `keep` are left; returns how many went.
    pub fn prune(&self, game: &GameId, profile: &ProfileId, keep: usize) -> usize {
        let all = self.backups(game, profile);
        if all.len() <= keep { return 0 }
        let n = all.len() - keep;
        all[..n].iter().filter(|b| fs::remove_dir_all(b).is_ok()).count()
    }

    /// Takes a dated backup of the live saves now (kept: the newest `KEEP_BACKUPS`).
    pub fn backup_now(&self, game: &GameId, owner: &ProfileId, live: &Path) -> Result<()> { self.backup(game, owner, live) }

    fn backup(&self, game: &GameId, owner: &ProfileId, live: &Path) -> Result<()> {
        if !live.exists() || is_empty_dir(live) {
            return Ok(());
        }
        let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = self.backup_root(game, owner).join(format!("{ms:020}-{n:06}"));
        copy_dir(live, &dir)?;
        let all = self.backups(game, owner);
        if all.len() > self.keep {
            for old in &all[..all.len() - self.keep] {
                let _ = fs::remove_dir_all(old);
            }
        }
        Ok(())
    }

    /// Makes `live_dir` hold `to`'s saves. `from` is the profile whose saves are there now.
    pub fn activate(&self, game: &GameId, from: Option<&ProfileId>, to: &ProfileId, live_dir: &Path) -> Result<()> {
        let to_store = self.store_dir(game, to);
        match from {
            Some(from) if from != to => {
                self.backup(game, from, live_dir)?;
                if live_dir.exists() {
                    replace_dir(live_dir, &self.store_dir(game, from))?;
                }
            }
            Some(_) => return Ok(()),
            None => {
                // Saves nobody manages yet. The first profile adopts them.
                if live_dir.exists() && !is_empty_dir(live_dir) && !to_store.exists() {
                    return Ok(());
                }
                self.backup(game, to, live_dir)?;
            }
        }
        replace_dir_with(if to_store.exists() { Some(&to_store) } else { None }, live_dir)
    }

    // ---- who owns the live folder (kept on disk, so a crash cannot make the next switch lose saves) ----

    fn state_file(&self, game: &GameId) -> PathBuf {
        self.root.join(safe(&game.0)).join("owner")
    }

    pub fn owner(&self, game: &GameId) -> Owner {
        let t = fs::read_to_string(self.state_file(game)).unwrap_or_default();
        let t = t.trim();
        if let Some((a, b)) = t.split_once('>') {
            if let (Ok(a), Ok(b)) = (a.parse(), b.parse()) {
                return Owner::Moving(a, b);
            }
        }
        t.parse().map(Owner::Player).unwrap_or(Owner::Nobody)
    }

    fn set_owner(&self, game: &GameId, o: Owner) -> Result<()> {
        let f = self.state_file(game);
        if let Some(p) = f.parent() {
            fs::create_dir_all(p)?;
        }
        let text = match o {
            Owner::Nobody => String::new(),
            Owner::Player(p) => p.to_string(),
            Owner::Moving(a, b) => format!("{a}>{b}"),
        };
        let tmp = sibling(&f, ".tmp");
        fs::write(&tmp, text)?;
        fs::rename(&tmp, &f)?;
        Ok(())
    }

    /// Takes a copy of folder contents nobody could be sure of (after a crash) into `_recovered`.
    fn keep_recovered(&self, game: &GameId, live: &Path) -> Result<()> {
        if !live.exists() || is_empty_dir(live) {
            return Ok(());
        }
        let ms = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
        let n = COUNTER.fetch_add(1, Ordering::Relaxed);
        let root = self.root.join(safe(&game.0)).join("_recovered");
        copy_dir(live, &root.join(format!("{ms:020}-{n:06}")))?;
        let mut all: Vec<PathBuf> = fs::read_dir(&root)?.filter_map(|e| e.ok()).map(|e| e.path()).collect();
        all.sort();
        if all.len() > self.keep {
            for old in &all[..all.len() - self.keep] {
                let _ = fs::remove_dir_all(old);
            }
        }
        Ok(())
    }

    /// The live folder still holds saves nobody manages (first run): they become `profile`'s.
    pub fn adopt(&self, game: &GameId, profile: &ProfileId, live: &Path) -> Result<()> {
        if self.owner(game) != Owner::Nobody {
            return Ok(());
        }
        if live.exists() && !is_empty_dir(live) {
            self.backup(game, profile, live)?;
            replace_dir(live, &self.store_dir(game, profile))?;
        }
        self.set_owner(game, Owner::Player(profile.0))
    }

    /// The answer "whose saves are these" was changed: `from`'s saves become `to`'s as well and `to` owns the live
    /// folder. `from` keeps their copy; what `to` had before is backed up first.
    pub fn hand_over(&self, game: &GameId, from: &ProfileId, to: &ProfileId, live: &Path) -> Result<()> {
        if from == to {
            return Ok(());
        }
        self.switch_to(game, from, live)?;
        if !live.exists() || is_empty_dir(live) {
            return Err(std::io::Error::new(std::io::ErrorKind::NotFound, "there are no saves to hand over").into());
        }
        self.backup(game, from, live)?;
        replace_dir(live, &self.store_dir(game, from))?;
        let to_store = self.store_dir(game, to);
        self.backup(game, to, &to_store)?;
        replace_dir(live, &to_store)?;
        self.set_owner(game, Owner::Player(to.0))
    }

    /// Before a start: makes the live folder hold `to`'s saves. Whatever happens, no save is lost:
    /// the previous owner's saves are backed up and stored (checked) before the live folder changes.
    pub fn switch_to(&self, game: &GameId, to: &ProfileId, live: &Path) -> Result<()> {
        self.switch_inner(game, to, live, None)
    }

    fn switch_inner(&self, game: &GameId, to: &ProfileId, live: &Path, stop_after: Option<u8>) -> Result<()> {
        heal(live);
        let crash = |step: u8| -> Result<()> {
            if stop_after == Some(step) { Err(std::io::Error::new(std::io::ErrorKind::Other, "simulated crash").into()) } else { Ok(()) }
        };
        let to_store = self.store_dir(game, to);
        let from = match self.owner(game) {
            Owner::Player(f) if f == to.0 => {
                if !live.exists() {
                    replace_dir_with(if to_store.exists() { Some(&to_store) } else { None }, live)?;
                }
                return Ok(());
            }
            Owner::Player(f) => {
                let f = ProfileId(f);
                self.backup(game, &f, live)?;
                if live.exists() {
                    replace_dir(live, &self.store_dir(game, &f))?;
                }
                self.set_owner(game, Owner::Moving(f.0, to.0))?;
                crash(1)?;
                Some(f)
            }
            Owner::Moving(f, _) => {
                // a switch was cut off: the stored folder of `f` is complete, the live folder may be either
                self.keep_recovered(game, live)?;
                Some(ProfileId(f))
            }
            Owner::Nobody => None,
        };
        if from.is_none() {
            if live.exists() && !is_empty_dir(live) && !to_store.exists() {
                // saves nobody manages yet: the first profile adopts them
                return self.adopt(game, to, live);
            }
            self.backup(game, to, live)?;
        }
        replace_dir_with(if to_store.exists() { Some(&to_store) } else { None }, live)?;
        crash(2)?;
        self.set_owner(game, Owner::Player(to.0))
    }

    /// After a quit: the saves the player just made are stored under that player (backup first).
    /// Does nothing when the live folder does not belong to `profile` (a switch failed or was cut off).
    pub fn finish(&self, game: &GameId, profile: &ProfileId, live: &Path) -> Result<bool> {
        if self.owner(game) != Owner::Player(profile.0) || !live.exists() || is_empty_dir(live) {
            return Ok(false);
        }
        self.backup(game, profile, live)?;
        replace_dir(live, &self.store_dir(game, profile))?;
        Ok(true)
    }

    /// Profiles that have saves stored for this game (and the one the live folder belongs to).
    pub fn holders(&self, game: &GameId) -> Vec<i64> {
        let mut v: Vec<i64> = fs::read_dir(self.root.join(safe(&game.0)))
            .map(|d| d.flatten().filter_map(|e| e.file_name().to_string_lossy().strip_prefix('p').and_then(|n| n.parse().ok())).collect())
            .unwrap_or_default();
        if let Owner::Player(p) | Owner::Moving(p, _) = self.owner(game) {
            if !v.contains(&p) {
                v.push(p);
            }
        }
        v.sort();
        v
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_cut_off_replace_gives_the_old_folder_back() {
        let t = tempfile::tempdir().unwrap();
        let live = t.path().join("save");
        fs::create_dir_all(sibling(&live, ".obsydyn-old")).unwrap();
        fs::write(sibling(&live, ".obsydyn-old").join("a"), "1").unwrap();
        bring_back(&live);
        assert_eq!(fs::read_to_string(live.join("a")).unwrap(), "1");
    }

    use super::*;
    use crate::model::Source;
    use tempfile::tempdir;

    fn setup() -> (tempfile::TempDir, SaveSwap, PathBuf, GameId) {
        let t = tempdir().unwrap();
        let swap = SaveSwap::new(&t.path().join("store"));
        let live = t.path().join("live");
        (t, swap, live, GameId::new(Source::Recomp, "zelda64"))
    }

    fn read(p: &Path) -> String {
        fs::read_to_string(p.join("save.dat")).unwrap()
    }

    fn link_dir(to: &Path, at: &Path) {
        #[cfg(unix)]
        std::os::unix::fs::symlink(to, at).unwrap();
        #[cfg(windows)]
        assert!(std::process::Command::new("cmd").args(["/C", "mklink", "/J"]).arg(at).arg(to).output().unwrap().status.success());
    }

    fn put_save(dir: &Path, text: &str) {
        fs::create_dir_all(dir).unwrap();
        fs::write(dir.join("save.dat"), text).unwrap();
    }

    #[test]
    fn a_deleted_guests_copies_go_and_nothing_else() {
        let t = tempdir().unwrap();
        let root = t.path().join("store");
        let swap = SaveSwap::new(&root);
        for p in ["g/p1", "g/p10", "g/p2", "g/_backups/p1/x", "g/_backups/p10/x", "h/p1"] {
            put_save(&root.join(p), p);
        }
        // links out of the store: a whole game folder, the guest's own folder, a backup folder, and one inside
        let (game, own, inside) = (t.path().join("game"), t.path().join("own"), t.path().join("inside"));
        for d in [&game, &own, &inside] { put_save(d, "keep me"); }
        put_save(&game.join("p1"), "keep me");
        link_dir(&game, &root.join("linked"));
        fs::create_dir_all(root.join("i")).unwrap();
        link_dir(&own, &root.join("i").join("p1"));
        fs::create_dir_all(root.join("j")).unwrap();
        link_dir(&game, &root.join("j").join("_backups"));
        link_dir(&inside, &root.join("h").join("p1").join("deeper"));
        assert!(swap.purge_guest(&ProfileId(1), &|_| false));
        for gone in ["g/p1", "g/_backups/p1", "h/p1"] { assert!(!root.join(gone).exists(), "{gone}"); }
        for kept in ["g/p10", "g/p2", "g/_backups/p10/x", "i/p1"] { assert!(root.join(kept).exists(), "{kept}"); }
        for d in [&game, &game.join("p1"), &own, &inside] { assert_eq!(read(d), "keep me"); }
        assert!(SaveSwap::new(&t.path().join("nothing")).purge_guest(&ProfileId(1), &|_| false));
    }

    #[test]
    fn a_guests_copies_wait_for_a_running_game_and_for_the_live_folder() {
        let (t, swap, live, g) = setup();
        let (ada, guest) = (ProfileId(1), ProfileId(2));
        put_save(&live, "ada");
        swap.switch_to(&g, &ada, &live).unwrap();
        swap.switch_to(&g, &guest, &live).unwrap();
        put_save(&live, "guest");
        swap.finish(&g, &guest, &live).unwrap();
        let folder = SaveSwap::folder_name(&g);
        let store = t.path().join("store").join(&folder);
        assert!(!swap.purge_guest(&guest, &|f| f == folder), "waits while the game runs");
        assert!(store.join("p2").exists());
        // the game folder still holds the guest's saves: it is left alone, and the job stays open
        assert!(!swap.purge_guest(&guest, &|_| false));
        assert!(!store.join("p2").exists() && live.exists());
        swap.switch_to(&g, &ada, &live).unwrap();
        assert_eq!(read(&live), "ada");
        assert!(swap.purge_guest(&guest, &|_| false));
        assert!(!store.join("p2").exists() && !store.join("_backups/p2").exists());
        assert!(store.join("p1").exists() || store.join("_backups/p1").exists(), "the player's copies stay");
    }

    #[test]
    fn swap_keeps_each_profiles_files_apart() {
        let (_t, swap, live, g) = setup();
        let (ben, leo) = (ProfileId(1), ProfileId(2));
        fs::create_dir_all(&live).unwrap();
        fs::write(live.join("save.dat"), "ben0").unwrap();
        swap.activate(&g, None, &ben, &live).unwrap();
        assert_eq!(read(&live), "ben0"); // first profile adopts the existing saves
        fs::write(live.join("save.dat"), "ben1").unwrap();

        swap.activate(&g, Some(&ben), &leo, &live).unwrap();
        assert!(!live.join("save.dat").exists());
        fs::write(live.join("save.dat"), "leo1").unwrap();

        swap.activate(&g, Some(&leo), &ben, &live).unwrap();
        assert_eq!(read(&live), "ben1");
        swap.activate(&g, Some(&ben), &leo, &live).unwrap();
        assert_eq!(read(&live), "leo1");
    }

    #[test]
    fn a_changed_answer_hands_the_saves_over_and_deletes_nothing() {
        let (_t, s, live, game) = setup();
        let (a, b) = (ProfileId(1), ProfileId(2));
        put_save(&live, "old");
        s.adopt(&game, &a, &live).unwrap();
        s.switch_to(&game, &b, &live).unwrap();
        put_save(&live, "b-new");
        s.finish(&game, &b, &live).unwrap();
        s.hand_over(&game, &a, &b, &live).unwrap();
        assert_eq!(s.owner(&game), Owner::Player(2));
        assert_eq!(read(&live), "old");
        assert_eq!(read(&s.store_dir(&game, &a)), "old", "the first player keeps a copy");
        assert!(s.backups(&game, &b).iter().any(|p| read(p) == "b-new"), "the other saves are in the backups");
    }

    #[test]
    fn restore_backs_up_the_current_saves_first() {
        let t = tempfile::tempdir().unwrap();
        let (live, root) = (t.path().join("live"), t.path().join("saves"));
        let (g, p) = (GameId("steam:1".into()), ProfileId(1));
        let s = SaveSwap::new(&root);
        fs::create_dir_all(&live).unwrap();
        fs::write(live.join("slot"), "old").unwrap();
        s.backup(&g, &p, &live).unwrap();
        fs::write(live.join("slot"), "new").unwrap();
        let old = s.backups(&g, &p)[0].clone();
        assert!(SaveSwap::backup_time_ms(&old).is_some());
        s.restore(&g, &p, &old, &live).unwrap();
        assert_eq!(fs::read_to_string(live.join("slot")).unwrap(), "old");
        // the "new" saves are now the newest backup
        let all = s.backups(&g, &p);
        assert_eq!(fs::read_to_string(all.last().unwrap().join("slot")).unwrap(), "new");
        assert!(s.restore(&g, &p, &t.path().join("elsewhere"), &live).is_err());
    }

    #[test]
    fn backup_is_taken_before_swap() {
        let (_t, swap, live, g) = setup();
        let (ben, leo) = (ProfileId(1), ProfileId(2));
        fs::create_dir_all(&live).unwrap();
        fs::write(live.join("save.dat"), "ben").unwrap();
        swap.activate(&g, None, &ben, &live).unwrap();
        swap.activate(&g, Some(&ben), &leo, &live).unwrap();
        let b = swap.backups(&g, &ben);
        assert_eq!(b.len(), 1);
        assert_eq!(read(&b[0]), "ben");
    }

    #[test]
    fn only_last_5_backups_kept() {
        let (_t, swap, live, g) = setup();
        let (ben, leo) = (ProfileId(1), ProfileId(2));
        fs::create_dir_all(&live).unwrap();
        fs::write(live.join("save.dat"), "x").unwrap();
        swap.activate(&g, None, &ben, &live).unwrap();
        for i in 0..8 {
            fs::write(live.join("save.dat"), format!("b{i}")).unwrap();
            swap.activate(&g, Some(&ben), &leo, &live).unwrap();
            fs::write(live.join("save.dat"), format!("l{i}")).unwrap();
            swap.activate(&g, Some(&leo), &ben, &live).unwrap();
        }
        assert_eq!(swap.backups(&g, &ben).len(), KEEP_BACKUPS);
        assert_eq!(swap.backups(&g, &leo).len(), KEEP_BACKUPS);
    }

    #[test]
    fn missing_live_dir_is_created_empty_without_backup() {
        let (_t, swap, live, g) = setup();
        let ben = ProfileId(1);
        swap.activate(&g, None, &ben, &live).unwrap();
        assert!(live.is_dir());
        assert!(is_empty_dir(&live));
        assert!(swap.backups(&g, &ben).is_empty());
    }

    #[test]
    fn same_profile_twice_changes_nothing() {
        let (_t, swap, live, g) = setup();
        let ben = ProfileId(1);
        swap.activate(&g, None, &ben, &live).unwrap();
        fs::write(live.join("save.dat"), "keep").unwrap();
        swap.activate(&g, Some(&ben), &ben, &live).unwrap();
        assert_eq!(read(&live), "keep");
    }

    fn put(live: &Path, v: &str) {
        fs::create_dir_all(live).unwrap();
        fs::write(live.join("save.dat"), v).unwrap();
    }

    #[test]
    fn a_backup_can_go_back_while_the_other_player_is_live() {
        let (_t, swap, live, g) = setup();
        let (a, b) = (ProfileId(1), ProfileId(2));
        put(&live, "a1");
        swap.adopt(&g, &a, &live).unwrap();
        swap.switch_to(&g, &a, &live).unwrap();
        put(&live, "a2");
        swap.finish(&g, &a, &live).unwrap();
        swap.switch_to(&g, &b, &live).unwrap();
        put(&live, "b1");
        let old = swap.backups(&g, &a)[0].clone();
        swap.restore_stored(&g, &a, &old).unwrap();
        assert_eq!(read(&live), "b1");
        swap.finish(&g, &b, &live).unwrap();
        swap.switch_to(&g, &a, &live).unwrap();
        assert_eq!(read(&live), "a1");
    }

    #[test]
    fn two_players_alternate_and_each_keeps_their_own_game() {
        let (_t, swap, live, g) = setup();
        let (a, b) = (ProfileId(1), ProfileId(2));
        put(&live, "first-run");
        swap.adopt(&g, &a, &live).unwrap();
        assert_eq!(swap.owner(&g), Owner::Player(1));
        for round in 0..3 {
            swap.switch_to(&g, &a, &live).unwrap();
            if round > 0 { assert_eq!(read(&live), format!("a{}", round - 1)); } else { assert_eq!(read(&live), "first-run"); }
            put(&live, &format!("a{round}"));
            assert!(swap.finish(&g, &a, &live).unwrap());
            swap.switch_to(&g, &b, &live).unwrap();
            if round > 0 { assert_eq!(read(&live), format!("b{}", round - 1)); } else { assert!(!live.join("save.dat").exists()); }
            put(&live, &format!("b{round}"));
            assert!(swap.finish(&g, &b, &live).unwrap());
        }
        assert_eq!(swap.holders(&g), vec![1, 2]);
    }

    #[test]
    fn same_player_twice_in_a_row_changes_nothing() {
        let (_t, swap, live, g) = setup();
        let a = ProfileId(1);
        put(&live, "x");
        swap.adopt(&g, &a, &live).unwrap();
        swap.switch_to(&g, &a, &live).unwrap();
        put(&live, "played");
        swap.switch_to(&g, &a, &live).unwrap();
        assert_eq!(read(&live), "played");
    }

    #[test]
    fn a_crash_after_storing_the_old_saves_loses_nothing() {
        let (_t, swap, live, g) = setup();
        let (a, b) = (ProfileId(1), ProfileId(2));
        put(&live, "a-saves");
        swap.adopt(&g, &a, &live).unwrap();
        assert!(swap.switch_inner(&g, &b, &live, Some(1)).is_err());
        assert_eq!(swap.owner(&g), Owner::Moving(1, 2));
        // the live folder still has a's files; finishing for b must not store them as b's
        assert!(!swap.finish(&g, &b, &live).unwrap());
        swap.switch_to(&g, &b, &live).unwrap();
        assert!(!live.join("save.dat").exists());
        put(&live, "b-saves");
        swap.finish(&g, &b, &live).unwrap();
        swap.switch_to(&g, &a, &live).unwrap();
        assert_eq!(read(&live), "a-saves");
    }

    #[test]
    fn a_crash_after_the_new_saves_are_in_place_loses_nothing() {
        let (_t, swap, live, g) = setup();
        let (a, b) = (ProfileId(1), ProfileId(2));
        put(&live, "a-saves");
        swap.adopt(&g, &a, &live).unwrap();
        swap.switch_to(&g, &b, &live).unwrap();
        put(&live, "b-saves");
        swap.finish(&g, &b, &live).unwrap();
        // switching back to a is cut off after the live folder already holds a's saves
        assert!(swap.switch_inner(&g, &a, &live, Some(2)).is_err());
        assert_eq!(read(&live), "a-saves");
        // the next switch (to b) must not store a's saves under b, and b's stored saves stay
        swap.switch_to(&g, &b, &live).unwrap();
        assert_eq!(read(&live), "b-saves");
        swap.switch_to(&g, &a, &live).unwrap();
        assert_eq!(read(&live), "a-saves");
    }

    #[test]
    fn a_replace_cut_off_in_the_middle_is_healed() {
        let t = tempdir().unwrap();
        let live = t.path().join("live");
        put(&live, "keep");
        // the old folder was moved aside and the new one is half written
        fs::rename(&live, sibling(&live, ".obsydyn-old")).unwrap();
        put(&sibling(&live, ".obsydyn-new"), "half");
        heal(&live);
        assert_eq!(read(&live), "keep");
        assert!(!sibling(&live, ".obsydyn-new").exists() && !sibling(&live, ".obsydyn-old").exists());
    }

    #[test]
    fn a_missing_save_folder_is_made_and_a_failed_copy_changes_nothing() {
        let (t, swap, live, g) = setup();
        let a = ProfileId(1);
        swap.switch_to(&g, &a, &live).unwrap();
        assert!(live.is_dir());
        // replacing from a folder that does not exist fails and leaves the target as it was
        put(&live, "safe");
        assert!(replace_dir(&t.path().join("nope"), &live).is_err());
        assert_eq!(read(&live), "safe");
        assert!(!sibling(&live, ".obsydyn-new").exists());
    }
}
