//! Saves in the person's own sync folder (OneDrive, Dropbox, Nextcloud, a drive, ...). Obsydyn only
//! copies files into a folder the person picked; their sync program moves them between PCs. Nothing
//! here logs in anywhere or talks to a server.
//!
//! One game lives in `<folder>/Obsydyn/<game>/saves` with a small `obsydyn-sync.json` beside it that
//! says what is in there (a fingerprint, the PC, the time). Whether to upload, download or ask is
//! decided from three fingerprints: this PC's saves, the cloud copy, and the one both had at the
//! last sync.

use crate::saves::{folder_stats, replace_folder};
use crate::Result;
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const MANIFEST: &str = "obsydyn-sync.json";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Manifest {
    pub hash: String,
    pub device: String,
    pub at_ms: u64,
    pub files: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize)]
pub struct Print {
    pub hash: String,
    pub files: u64,
    pub bytes: u64,
    pub newest_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Plan {
    /// both sides hold the same saves
    Same,
    /// this PC has newer saves than the cloud
    Upload,
    /// the cloud has newer saves than this PC
    Download,
    /// both changed since the last sync: the person decides
    Conflict,
    /// no saves anywhere yet
    Nothing,
}

fn safe(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' }).collect()
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

fn is_temp(name: &str) -> bool {
    name.ends_with(".obsydyn-new") || name.ends_with(".obsydyn-old") || name == MANIFEST
}

fn feed(h: &mut u64, bytes: &[u8]) {
    for b in bytes {
        *h ^= *b as u64;
        *h = h.wrapping_mul(0x100000001b3);
    }
}

fn walk(base: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if is_temp(&name) { continue }
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_symlink() { continue }
        let p = e.path();
        if ft.is_dir() {
            walk(base, &p, out)
        } else if let Ok(rel) = p.strip_prefix(base) {
            out.push((rel.to_string_lossy().replace('\\', "/"), p));
        }
    }
}

/// A fingerprint of a folder's files: their names, sizes and contents (not their dates, which a
/// copy changes). The files are only read, never changed.
pub fn fingerprint(dir: &Path) -> Print {
    let mut files = Vec::new();
    walk(dir, dir, &mut files);
    files.sort();
    let mut h: u64 = 0xcbf29ce484222325;
    let (mut bytes, mut newest) = (0u64, 0u64);
    for (rel, p) in &files {
        let md = fs::metadata(p).ok();
        let len = md.as_ref().map(|m| m.len()).unwrap_or(0);
        if let Some(t) = md.and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(UNIX_EPOCH).ok()) {
            newest = newest.max(t.as_millis() as u64);
        }
        bytes += len;
        feed(&mut h, rel.as_bytes());
        feed(&mut h, &len.to_le_bytes());
        // saves are small; a huge file is hashed by its first 64 MB and its size
        if let Ok(f) = fs::File::open(p) {
            let mut r = f.take(64 * 1024 * 1024);
            let mut buf = [0u8; 65536];
            while let Ok(n) = r.read(&mut buf) {
                if n == 0 { break }
                feed(&mut h, &buf[..n]);
            }
        }
    }
    Print { hash: format!("{h:016x}"), files: files.len() as u64, bytes, newest_ms: newest }
}

/// What to do, from this PC's saves, the cloud copy and the fingerprint both had at the last sync.
pub fn plan(local: &Print, cloud: Option<&Manifest>, last: Option<&str>) -> Plan {
    let Some(c) = cloud.filter(|c| c.files > 0) else {
        return if local.files == 0 { Plan::Nothing } else { Plan::Upload };
    };
    if local.files == 0 { return Plan::Download }
    if local.hash == c.hash { return Plan::Same }
    match last {
        Some(l) if l == local.hash => Plan::Download,
        Some(l) if l == c.hash => Plan::Upload,
        _ => Plan::Conflict,
    }
}

/// The sync folder must be a real folder that can be written to, and not a whole drive.
pub fn check_folder(p: &Path) -> std::result::Result<PathBuf, String> {
    let p = PathBuf::from(p.to_string_lossy().trim().trim_matches('"'));
    if !p.is_dir() { return Err("That folder does not exist".into()) }
    if p.components().count() < 3 { return Err("That is a whole drive. Choose a folder inside it.".into()) }
    let probe = p.join(".obsydyn-probe");
    fs::write(&probe, b"x").map_err(|_| "Obsydyn cannot write into that folder".to_string())?;
    let _ = fs::remove_file(&probe);
    Ok(p)
}

/// A friendly name for the program that probably syncs this folder.
pub fn provider_of(p: &Path) -> &'static str {
    let s = p.to_string_lossy().to_lowercase();
    for (k, n) in [("onedrive", "OneDrive"), ("dropbox", "Dropbox"), ("nextcloud", "Nextcloud"), ("google drive", "Google Drive"), ("googledrive", "Google Drive"), ("icloud", "iCloud Drive"), ("pcloud", "pCloud"), ("mega", "MEGA"), ("syncthing", "Syncthing"), ("owncloud", "ownCloud")] {
        if s.contains(k) { return n }
    }
    ""
}

pub fn game_dir(sync: &Path, game: &str) -> PathBuf {
    sync.join("Obsydyn").join(safe(game))
}

pub fn read_manifest(sync: &Path, game: &str) -> Option<Manifest> {
    serde_json::from_str(&fs::read_to_string(game_dir(sync, game).join(MANIFEST)).ok()?).ok()
}

fn write_manifest(dir: &Path, m: &Manifest) -> Result<()> {
    fs::create_dir_all(dir)?;
    let tmp = dir.join(format!("{MANIFEST}.obsydyn-new"));
    fs::write(&tmp, serde_json::to_string_pretty(m)?)?;
    fs::rename(&tmp, dir.join(MANIFEST))?;
    Ok(())
}

/// Copies this PC's saves into the sync folder (checked copy, then switched by renaming).
pub fn upload(sync: &Path, game: &str, live: &Path, device: &str) -> Result<Manifest> {
    let dir = game_dir(sync, game);
    fs::create_dir_all(&dir)?;
    replace_folder(live, &dir.join("saves"))?;
    let p = fingerprint(&dir.join("saves"));
    let m = Manifest { hash: p.hash, device: device.to_string(), at_ms: now_ms(), files: p.files, bytes: p.bytes };
    write_manifest(&dir, &m)?;
    Ok(m)
}

/// Puts the cloud copy in place of this PC's saves. Refused while the copy in the sync folder is
/// not whole yet (the sync program may still be bringing the files). The caller backs the saves up first.
pub fn download(sync: &Path, game: &str, live: &Path) -> Result<Manifest> {
    let dir = game_dir(sync, game);
    let m = read_manifest(sync, game).ok_or_else(|| crate::Error::Other("There is nothing in the cloud folder for this game yet".into()))?;
    let src = dir.join("saves");
    if fingerprint(&src).hash != m.hash {
        return Err(crate::Error::Other("The files in the cloud folder are not complete yet. Wait until your sync program is done.".into()));
    }
    replace_folder(&src, live)?;
    debug_assert_eq!(folder_stats(live).0, m.files);
    Ok(m)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(d: &Path, name: &str, body: &str) {
        let p = d.join(name);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, body).unwrap();
    }

    fn man(p: &Print) -> Manifest {
        Manifest { hash: p.hash.clone(), device: "pc".into(), at_ms: 1, files: p.files, bytes: p.bytes }
    }

    #[test]
    fn fingerprint_follows_content_not_dates() {
        let (a, b) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        put(a.path(), "slot1/save.dat", "hello");
        put(b.path(), "slot1/save.dat", "hello");
        assert_eq!(fingerprint(a.path()), Print { newest_ms: fingerprint(a.path()).newest_ms, ..fingerprint(b.path()) });
        put(b.path(), "slot1/save.dat", "hellO");
        assert_ne!(fingerprint(a.path()).hash, fingerprint(b.path()).hash);
        assert_eq!(fingerprint(a.path()).files, 1);
    }

    #[test]
    fn plan_cases() {
        let none = Print::default();
        let a = Print { hash: "a".into(), files: 1, bytes: 1, newest_ms: 0 };
        let b = Print { hash: "b".into(), files: 1, bytes: 1, newest_ms: 0 };
        assert_eq!(plan(&none, None, None), Plan::Nothing);
        assert_eq!(plan(&a, None, None), Plan::Upload);
        assert_eq!(plan(&none, Some(&man(&a)), None), Plan::Download);
        assert_eq!(plan(&a, Some(&man(&a)), None), Plan::Same);
        // saves changed here only
        assert_eq!(plan(&b, Some(&man(&a)), Some("a")), Plan::Upload);
        // changed in the cloud only
        assert_eq!(plan(&a, Some(&man(&b)), Some("a")), Plan::Download);
        // changed on both sides, or never synced and different
        assert_eq!(plan(&b, Some(&man(&a)), Some("z")), Plan::Conflict);
        assert_eq!(plan(&b, Some(&man(&a)), None), Plan::Conflict);
    }

    #[test]
    fn upload_then_download_round_trip() {
        let (sync, pc1, pc2) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        put(pc1.path(), "w1/level.dat", "abc");
        put(pc1.path(), "w1/region/r.0", "def");
        let m = upload(sync.path(), "steam:42", pc1.path(), "PC-1").unwrap();
        assert_eq!((m.files, m.device.as_str()), (2, "PC-1"));
        assert_eq!(read_manifest(sync.path(), "steam:42"), Some(m.clone()));
        put(pc2.path(), "old.dat", "old");
        download(sync.path(), "steam:42", pc2.path()).unwrap();
        assert_eq!(fingerprint(pc2.path()).hash, m.hash);
        assert!(!pc2.path().join("old.dat").exists());
    }

    #[test]
    fn incomplete_cloud_copy_is_refused() {
        let (sync, pc1, pc2) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        put(pc1.path(), "a.dat", "abc");
        put(pc2.path(), "mine.dat", "keep");
        upload(sync.path(), "g", pc1.path(), "PC-1").unwrap();
        // the sync program has not brought the whole file yet
        fs::write(game_dir(sync.path(), "g").join("saves/a.dat"), "ab").unwrap();
        assert!(download(sync.path(), "g", pc2.path()).is_err());
        assert!(pc2.path().join("mine.dat").exists());
    }

    #[test]
    fn folder_check_refuses_missing_and_roots() {
        assert!(check_folder(Path::new("/definitely/not/here/xyz")).is_err());
        let t = tempfile::tempdir().unwrap();
        assert!(check_folder(t.path()).is_ok());
        assert_eq!(provider_of(Path::new("C:/Users/Player/OneDrive/Saves")), "OneDrive");
    }
}
