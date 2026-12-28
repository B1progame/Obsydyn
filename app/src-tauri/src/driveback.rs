//! Backup drives: which volumes are there, finding the chosen one again under another letter or mount
//! point, and whether a backup fits. The backup itself (and its checked restore) is in backup.rs.

use std::path::{Component, Path, PathBuf};

/// The folder Obsydyn makes on a drive chosen from the list.
pub const FOLDER: &str = "Obsydyn Backup";
/// In a copy that is still being written. Only a folder with it is ever cleared away as unfinished.
pub const PARTIAL_MARK: &str = "obsydyn-unfinished";
pub const PARTIAL_END: &str = ".partial";

#[derive(serde::Serialize, Clone, Debug, PartialEq)]
pub struct Vol {
    /// The file system's own number (Windows volume serial, Linux UUID); empty when it cannot be read.
    pub id: String,
    pub root: PathBuf,
    pub name: String,
    pub free: u64,
    pub total: u64,
    pub removable: bool,
}

/// The volume a path lies on: the longest root that holds it.
pub fn on<'a>(vols: &'a [Vol], path: &Path) -> Option<&'a Vol> {
    vols.iter().filter(|v| path.starts_with(&v.root)).max_by_key(|v| v.root.components().count())
}

/// Only plain names: a stored folder cannot climb out of the drive.
fn plain(rel: &Path) -> bool { rel.components().all(|c| matches!(c, Component::Normal(_))) }

/// What to keep so that `dir` is found again: "id|folder on the drive". None when the drive has no id.
pub fn remember(vols: &[Vol], dir: &Path) -> Option<String> {
    let v = on(vols, dir).filter(|v| !v.id.is_empty())?;
    let rel = dir.strip_prefix(&v.root).ok()?;
    if !plain(rel) { return None }
    Some(format!("{}|{}", v.id, rel.to_string_lossy().replace('\\', "/")))
}

/// Where the remembered folder is now, or None while its drive is not plugged in. A different drive under
/// the old letter is never taken for it.
pub fn resolve(vols: &[Vol], saved: &str) -> Option<PathBuf> {
    let (id, rel) = saved.split_once('|')?;
    if id.is_empty() || !plain(Path::new(rel)) { return None }
    let v = vols.iter().find(|v| v.id == id)?;
    Some(if rel.is_empty() { v.root.clone() } else { v.root.join(rel) })
}

/// The folder backups go to: the remembered drive wherever it is now, else the chosen folder.
pub fn target(vols: &[Vol], saved_volume: &str, dir: &str) -> Result<PathBuf, &'static str> {
    if !saved_volume.is_empty() { return resolve(vols, saved_volume).ok_or("unplugged") }
    if dir.trim().is_empty() { return Err("folder") }
    Ok(PathBuf::from(dir))
}

fn size_of(p: &Path) -> u64 {
    let Ok(m) = std::fs::symlink_metadata(p) else { return 0 };
    if m.is_file() { return m.len() }
    if !m.is_dir() { return 0 }
    std::fs::read_dir(p).map_or(0, |r| r.filter_map(|e| e.ok()).map(|e| size_of(&e.path())).sum())
}

/// Bytes a backup of this data folder needs: database and saves, with room for the list and the file system.
pub fn needed(data: &Path) -> u64 {
    let b = size_of(&data.join("obsydyn.db")) + size_of(&data.join("obsydyn.db-wal")) + size_of(&data.join("saves"));
    b + b / 20 + 16 * 1024 * 1024
}

/// Checked before anything is written. An unknown free space does not stop a backup.
pub fn fits(data: &Path, free: Option<u64>) -> Result<(), &'static str> {
    match free { Some(f) if f < needed(data) => Err("full"), _ => Ok(()) }
}

/// Copies an earlier run started and never finished (drive pulled, power lost).
pub fn unfinished(parent: &Path, prefix: &str) -> Vec<PathBuf> {
    let Ok(r) = std::fs::read_dir(parent) else { return vec![] };
    r.filter_map(|e| e.ok())
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| { let n = e.file_name().to_string_lossy().to_string(); n.starts_with(prefix) && n.ends_with(PARTIAL_END) })
        .map(|e| e.path())
        .filter(|p| p.join(PARTIAL_MARK).is_file())
        .collect()
}

#[cfg(windows)]
fn volume_id(root: &Path, _device: &str) -> String {
    use std::os::windows::ffi::OsStrExt;
    let mut w: Vec<u16> = root.as_os_str().encode_wide().collect();
    if w.last() != Some(&(b'\\' as u16)) { w.push(b'\\' as u16) }
    w.push(0);
    let mut serial = 0u32;
    // SAFETY: `w` ends in 0 and `serial` outlives the call; the other outputs are not asked for.
    let ok = unsafe { windows_sys::Win32::Storage::FileSystem::GetVolumeInformationW(w.as_ptr(), std::ptr::null_mut(), 0, &mut serial, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), 0) };
    if ok == 0 || serial == 0 { String::new() } else { format!("{serial:08X}") }
}

#[cfg(not(windows))]
fn volume_id(_root: &Path, device: &str) -> String {
    let Ok(dev) = std::fs::canonicalize(device) else { return String::new() };
    std::fs::read_dir("/dev/disk/by-uuid").ok().and_then(|r| r.filter_map(|e| e.ok()).find(|e| std::fs::canonicalize(e.path()).ok().as_deref() == Some(dev.as_path())).map(|e| e.file_name().to_string_lossy().to_string())).unwrap_or_default()
}

/// The volumes of this PC right now.
pub fn volumes() -> Vec<Vol> {
    let Ok(disks) = sysinfo::Disks::new_with_refreshed_list() else { return vec![] };
    let mut out: Vec<Vol> = vec![];
    for d in disks.iter() {
        let root = d.mount_point().to_path_buf();
        if out.iter().any(|v| v.root == root) { continue }
        let device = d.name().to_string_lossy().to_string();
        let label = if cfg!(windows) { device.clone() } else { root.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default() };
        out.push(Vol { id: volume_id(&root, &device), name: label, free: d.available_space(), total: d.total_space(), removable: d.is_removable(), root });
    }
    out
}

/// Drives a person may pick: not the one Windows or the data is on.
pub fn choosable(vols: &[Vol], data: &Path) -> Vec<Vol> {
    let own = on(vols, data).map(|v| v.root.clone());
    let mut v: Vec<Vol> = vols.iter().filter(|v| !v.id.is_empty() && v.total > 0 && Some(&v.root) != own.as_ref())
        .filter(|v| cfg!(windows) || v.removable || v.root.starts_with("/run/media") || v.root.starts_with("/media") || v.root.starts_with("/mnt"))
        .cloned().collect();
    v.sort_by(|a, b| b.removable.cmp(&a.removable).then_with(|| a.root.cmp(&b.root)));
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vol(id: &str, root: &Path) -> Vol { Vol { id: id.into(), root: root.to_path_buf(), name: id.into(), free: 1 << 30, total: 1 << 31, removable: true } }
    fn temp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("obsydyn-drive-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_drive_is_found_again_under_another_letter_and_never_confused() {
        let base = temp("letter");
        let (e, f) = (base.join("e"), base.join("f"));
        let kept = remember(&[vol("AB12", &e)], &e.join("Obsydyn Backup")).unwrap();
        assert_eq!(kept, "AB12|Obsydyn Backup");
        assert_eq!(resolve(&[vol("AB12", &f)], &kept), Some(f.join("Obsydyn Backup")));
        // unplugged, and another drive now has its letter
        assert_eq!(resolve(&[], &kept), None);
        assert_eq!(resolve(&[vol("FFFF", &e)], &kept), None);
        assert_eq!(target(&[vol("FFFF", &e)], &kept, e.to_str().unwrap()), Err("unplugged"));
        assert_eq!(target(&[], "", "  "), Err("folder"));
        assert_eq!(target(&[], "", e.to_str().unwrap()), Ok(e.clone()));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_remembered_folder_cannot_leave_the_drive() {
        let base = temp("climb");
        let v = [vol("AB12", &base)];
        for bad in ["AB12|../other", "AB12|a/../../b", "AB12|/etc", "|x", "AB12"] { assert_eq!(resolve(&v, bad), None, "{bad}"); }
        assert_eq!(remember(&[vol("", &base)], &base.join("x")), None);
        assert_eq!(resolve(&v, "AB12|"), Some(base.clone()));
        let _ = std::fs::remove_dir_all(base);
    }

    #[test]
    fn a_full_drive_is_noticed_before_anything_is_written() {
        let data = temp("full");
        std::fs::create_dir_all(data.join("saves/game")).unwrap();
        std::fs::write(data.join("saves/game/a.sav"), vec![1u8; 4096]).unwrap();
        assert!(needed(&data) > 16 * 1024 * 1024);
        assert_eq!(fits(&data, Some(0)), Err("full"));
        assert_eq!(fits(&data, Some(needed(&data))), Ok(()));
        assert_eq!(fits(&data, None), Ok(()));
        let _ = std::fs::remove_dir_all(data);
    }

    #[test]
    fn only_marked_partial_copies_count_as_unfinished() {
        let p = temp("partial");
        for (name, marked) in [("Obsydyn-backup-1.partial", true), ("Obsydyn-backup-2.partial", false), ("Obsydyn-backup-3", true), ("Holiday.partial", true)] {
            std::fs::create_dir(p.join(name)).unwrap();
            if marked { std::fs::write(p.join(name).join(PARTIAL_MARK), "").unwrap() }
        }
        assert_eq!(unfinished(&p, "Obsydyn-backup-"), vec![p.join("Obsydyn-backup-1.partial")]);
        assert!(unfinished(&p.join("gone"), "Obsydyn-backup-").is_empty());
        let _ = std::fs::remove_dir_all(p);
    }

    #[test]
    fn a_full_round_trip_over_a_drive_that_comes_back_under_another_letter() {
        use crate::backup::{apply_pending, create, stage, verify};
        use obsydyn_core::{store::Store, Profile};
        let (data, e, g) = (temp("rt-data"), temp("rt-e"), temp("rt-g"));
        std::fs::create_dir_all(data.join("saves/g/p1")).unwrap();
        std::fs::write(data.join("saves/g/p1/a.sav"), b"backed up").unwrap();
        let db = data.join("obsydyn.db");
        let s = Store::open(&db).unwrap();
        s.add_profile(&Profile::full("Ada")).unwrap();
        s.set_setting(None, "theme", "old").unwrap();
        drop(s);
        let dir = e.join("Obsydyn Backups");
        std::fs::create_dir_all(&dir).unwrap();
        let saved = remember(&[vol("usb", &e)], &dir).unwrap();
        fits(&data, Some(1 << 30)).unwrap();
        create(&data, &target(&[vol("usb", &e)], &saved, "").unwrap(), "1", false).unwrap();
        // unplugged: nowhere to write and nothing to restore from
        assert!(target(&[], &saved, "").is_err());
        // plugged in again somewhere else
        let moved = g.join("Obsydyn Backups");
        std::fs::rename(&dir, &moved).unwrap();
        let found = target(&[vol("usb", &g)], &saved, "").unwrap();
        assert_eq!(found, moved);
        let copy = std::fs::read_dir(&found).unwrap().next().unwrap().unwrap().path();
        verify(&copy).unwrap();
        Store::open(&db).unwrap().set_setting(None, "theme", "new").unwrap();
        std::fs::write(data.join("saves/g/p1/a.sav"), b"today").unwrap();
        stage(&copy, &data, None).unwrap();
        assert!(apply_pending(&data, "2").unwrap());
        assert_eq!(Store::open(&db).unwrap().get_setting(None, "theme").unwrap().as_deref(), Some("old"));
        assert_eq!(std::fs::read(data.join("saves/g/p1/a.sav")).unwrap(), b"backed up");
        for d in [data, e, g] { let _ = std::fs::remove_dir_all(d); }
    }
}
