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

fn replace_dir(from: &Path, to: &Path) -> Result<()> {
    if to.exists() {
        fs::remove_dir_all(to)?;
    }
    copy_dir(from, to)
}

impl SaveSwap {
    pub fn new(root: &Path) -> Self {
        SaveSwap { root: root.to_path_buf() }
    }

    fn store_dir(&self, game: &GameId, profile: &ProfileId) -> PathBuf {
        self.root.join(safe(&game.0)).join(format!("p{}", profile.0))
    }

    fn backup_root(&self, game: &GameId, profile: &ProfileId) -> PathBuf {
        self.root.join(safe(&game.0)).join("_backups").join(format!("p{}", profile.0))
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
        if all.len() > KEEP_BACKUPS {
            for old in &all[..all.len() - KEEP_BACKUPS] {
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
        if live_dir.exists() {
            fs::remove_dir_all(live_dir)?;
        }
        if to_store.exists() {
            copy_dir(&to_store, live_dir)?;
        } else {
            fs::create_dir_all(live_dir)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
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
}
