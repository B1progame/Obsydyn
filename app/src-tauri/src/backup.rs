//! Backup to a folder or external drive the person chose, with a verified restore.
//!
//! A backup is a new folder (never an existing one): a copy of the database without credentials or PINs, the
//! per-profile save backups, and a manifest with every file's size and SHA-256. A restore checks all of it,
//! is put aside as "pending" and applied before the database is opened at the next start; what was there
//! before is moved to `before-restore-<time>`, and today's credentials and PINs stay.

use super::{driveback, err, familyx, Shared};
use rusqlite::{Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Component, Path, PathBuf};
use tauri::Manager;

const DB: &str = "obsydyn.db";
const PREFIX: &str = "Obsydyn-backup-";
const PENDING: &str = "restore-pending";
/// Settings that are credentials or belong to this PC only: never copied out, kept at a restore.
const PRIVATE: &str = "lower(key) LIKE '%key%' OR lower(key) LIKE '%token%' OR lower(key) LIKE '%secret%' OR lower(key) LIKE '%password%' OR lower(key) LIKE '%cookie%' OR key LIKE 'online!_%' ESCAPE '!' OR key LIKE 'pinlock:%' OR key = 'pin'";

#[derive(Serialize, Deserialize)]
struct Entry { path: String, size: u64, sha256: String }
/// In the manifest of every backup this app wrote: only such a backup is ever thinned out.
const MARK: &str = "dev.obsydyn.app";
#[derive(Serialize, Deserialize)]
struct Manifest { files: Vec<Entry>, #[serde(default)] app: String, #[serde(default)] scheduled: bool }

fn hash(p: &Path) -> std::io::Result<(u64, String)> {
    let mut h = Sha256::new();
    let mut f = std::fs::File::open(p)?;
    let (mut n, mut buf) = (0u64, [0u8; 64 * 1024]);
    loop {
        let got = std::io::Read::read(&mut f, &mut buf)?;
        if got == 0 { break }
        h.update(&buf[..got]);
        n += got as u64;
    }
    Ok((n, crate::hapcore::hex(&h.finalize())))
}

/// Copies a tree (links are not followed) and returns the copied files relative to `to`'s parent.
fn copy_tree(from: &Path, to: &Path, out: &mut Vec<PathBuf>) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let (kind, target) = (e.file_type()?, to.join(e.file_name()));
        if kind.is_dir() { copy_tree(&e.path(), &target, out)? } else if kind.is_file() { std::fs::copy(e.path(), &target)?; out.push(target) }
    }
    Ok(())
}

/// A full drive gets its own message.
fn full(e: std::io::Error) -> String { if e.kind() == std::io::ErrorKind::StorageFull { "full".into() } else { err(e) } }

/// A link or junction anywhere below `dir` on the way to `rel`: following it could leave the backup.
fn through_link(dir: &Path, rel: &str) -> bool {
    let mut p = dir.to_path_buf();
    Path::new(rel).components().any(|c| { p.push(c); std::fs::symlink_metadata(&p).is_ok_and(|m| m.file_type().is_symlink()) })
}

/// Makes a backup under `parent`; returns its folder.
pub fn create(data: &Path, parent: &Path, stamp: &str, scheduled: bool) -> Result<PathBuf, String> {
    if !parent.is_dir() { return Err("folder".into()) }
    // a folder inside the data would be copied into itself until the drive is full
    if let (Ok(p), Ok(d)) = (parent.canonicalize(), data.canonicalize()) { if p.starts_with(d) { return Err("folder".into()) } }
    let last = parent.join(format!("{PREFIX}{stamp}"));
    if last.exists() { return Err("exists".into()) } // never into an existing one
    // unfinished copies of an earlier run (drive pulled, power lost); only folders Obsydyn marked
    for old in driveback::unfinished(parent, PREFIX) { let _ = std::fs::remove_dir_all(old); }
    // written under a temporary name and renamed only when whole and checked
    let dir = parent.join(format!("{PREFIX}{stamp}{}", driveback::PARTIAL_END));
    std::fs::create_dir(&dir).map_err(err)?;
    let done = (|| -> Result<(), String> {
        std::fs::write(dir.join(driveback::PARTIAL_MARK), "").map_err(err)?;
        let db = dir.join(DB);
        Connection::open(data.join(DB)).map_err(err)?.execute("VACUUM INTO ?1", [db.to_string_lossy().as_ref()]).map_err(err)?;
        let c = Connection::open(&db).map_err(err)?;
        // which profiles were protected (never the PIN itself): a restore that cannot bring a PIN back locks them
        c.execute_batch(&format!("PRAGMA secure_delete = ON; DELETE FROM settings WHERE key = 'had_pin';
            INSERT OR REPLACE INTO settings (profile, key, value) SELECT id, 'had_pin', '1' FROM profiles WHERE pin IS NOT NULL AND pin != '';
            INSERT OR REPLACE INTO settings (profile, key, value) VALUES (0, 'pins_marked', '1'); DELETE FROM settings WHERE {PRIVATE}; UPDATE profiles SET pin = NULL; VACUUM;")).map_err(err)?;
        drop(c);
        let mut files = vec![db];
        if data.join("saves").is_dir() { copy_tree(&data.join("saves"), &dir.join("saves"), &mut files).map_err(full)? }
        let files = files.iter().map(|p| {
            let (size, sha256) = hash(p).map_err(err)?;
            Ok(Entry { path: p.strip_prefix(&dir).map_err(err)?.to_string_lossy().replace('\\', "/"), size, sha256 })
        }).collect::<Result<Vec<_>, String>>()?;
        std::fs::write(dir.join("manifest.json"), serde_json::to_string(&Manifest { files, app: MARK.into(), scheduled }).map_err(err)?).map_err(err)
    })();
    // an unfinished or unreadable backup does not stay behind
    let done = done.and_then(|_| verify(&dir).map(drop))
        .and_then(|_| std::fs::remove_file(dir.join(driveback::PARTIAL_MARK)).map_err(err))
        .and_then(|_| std::fs::rename(&dir, &last).map_err(err));
    if let Err(e) = done { let _ = std::fs::remove_dir_all(&dir); return Err(e) }
    Ok(last)
}

/// Every file the manifest names is there, unchanged. Returns the manifest's files.
pub fn verify(dir: &Path) -> Result<Vec<String>, String> {
    let file = dir.join("manifest.json");
    // a made-up manifest must not fill the memory
    if std::fs::metadata(&file).map_or(true, |m| m.len() > 16 * 1024 * 1024) { return Err("damaged".into()) }
    let m: Manifest = serde_json::from_str(&std::fs::read_to_string(file).map_err(|_| "damaged".to_string())?).map_err(|_| "damaged".to_string())?;
    if !m.files.iter().any(|f| f.path == DB) { return Err("damaged".into()) }
    for f in &m.files {
        // only plain names below the backup: a manifest cannot point elsewhere
        if Path::new(&f.path).components().any(|c| !matches!(c, Component::Normal(_))) || through_link(dir, &f.path) { return Err("damaged".into()) }
        let (size, sha) = hash(&dir.join(&f.path)).map_err(|_| "damaged".to_string())?;
        if size != f.size || sha != f.sha256 { return Err("damaged".into()) }
    }
    Ok(m.files.into_iter().map(|f| f.path).collect())
}

/// Copies a checked backup aside; `apply_pending` puts it in place at the next start.
/// `new_pin`: an adult's new PIN, needed when PINs cannot be brought back and no adult would have one left
/// (then "newpin" comes back without it).
pub fn stage(backup: &Path, data: &Path, new_pin: Option<&str>) -> Result<(), String> {
    let files = verify(backup)?;
    let pending = data.join(PENDING);
    let _ = std::fs::remove_dir_all(&pending);
    let done = (|| -> Result<(), String> {
        // the manifest last: a copy cut short is never taken for a whole one
        for f in files.iter().map(String::as_str).chain(["manifest.json"]) {
            let to = pending.join(f);
            if let Some(p) = to.parent() { std::fs::create_dir_all(p).map_err(err)? }
            std::fs::copy(backup.join(f), to).map_err(err)?;
        }
        verify(&pending)?;
        // a trial on a copy: would somebody be locked out with nobody able to open it again?
        let (trial, cur) = (data.join(MERGED), data.join(DB));
        let _ = std::fs::remove_file(&trial);
        std::fs::copy(pending.join(DB), &trial).map_err(err)?;
        let hash = new_pin.filter(|p| p.len() == 4 && p.chars().all(|c| c.is_ascii_digit())).map(obsydyn_core::family::hash_pin);
        let needs = merge(&trial, cur.is_file().then_some(cur.as_path()), hash.as_deref());
        let _ = std::fs::remove_file(&trial);
        if needs? && hash.is_none() { return Err("newpin".into()) }
        if let Some(h) = hash { std::fs::write(pending.join(NEW_PIN), h).map_err(err)? }
        Ok(())
    })();
    if done.is_err() { let _ = std::fs::remove_dir_all(&pending); }
    done
}

/// Written while the files are swapped: the folder the old data goes to, and whether there were saves.
const JOURNAL: &str = "restore-swap";
/// The restored database with this PC's credentials, put together beside the untouched staged copy.
const MERGED: &str = "restore-new.db";
/// The hash of a new adult PIN typed for this restore, beside the staged files.
const NEW_PIN: &str = "adult-pin";
const PARTS: [&str; 4] = [DB, "obsydyn.db-wal", "obsydyn.db-shm", "saves"];

/// Puts the old data back after a swap that did not finish (error, crash, power loss).
fn undo_swap(data: &Path) -> Result<(), String> {
    let journal = data.join(JOURNAL);
    let Ok(text) = std::fs::read_to_string(&journal) else { return Ok(()) };
    let Some((aside, had_saves)) = text.split_once('|') else { return std::fs::remove_file(&journal).map_err(err) };
    if !aside.starts_with("before-restore-") || aside.contains(['/', '\\']) { return Err("damaged".into()) }
    let aside = data.join(aside);
    let (saves, staged) = (data.join("saves"), data.join(PENDING).join("saves"));
    // restored saves that were already moved in go back to the staged copy
    if (aside.join("saves").exists() || had_saves == "0") && saves.exists() && !staged.exists() && data.join(PENDING).is_dir() {
        std::fs::rename(&saves, &staged).map_err(err)?;
    }
    for name in PARTS {
        let (old, now) = (aside.join(name), data.join(name));
        if !old.exists() { continue }
        if now.is_file() { std::fs::remove_file(&now).map_err(err)? }
        std::fs::rename(old, now).map_err(err)?;
    }
    let _ = std::fs::remove_dir(&aside);
    std::fs::remove_file(&journal).map_err(err)
}

/// This PC's credentials and PINs into the restored database. A PIN follows its profile's identity, not the
/// name. A protected profile whose PIN cannot be found is locked, never left open. Returns whether that left
/// no adult with a PIN (`new_pin`, a hash, then goes to the locked adults).
fn merge(new: &Path, cur: Option<&Path>, new_pin: Option<&str>) -> Result<bool, String> {
    let c = Connection::open(new).map_err(err)?;
    let has = |db: &str, t: &str| c.prepare(&format!("SELECT 1 FROM {db}.sqlite_master WHERE name = '{t}'")).and_then(|mut s| s.exists([]));
    if let Some(cur) = cur {
        c.execute("ATTACH DATABASE ?1 AS cur", [cur.to_string_lossy().as_ref()]).map_err(err)?;
        // credentials of profiles the backup does not know are not carried over
        c.execute_batch(&format!("INSERT OR REPLACE INTO main.settings (profile, key, value) SELECT profile, key, value FROM cur.settings WHERE ({PRIVATE}) AND (profile = 0 OR profile IN (SELECT id FROM main.profiles))")).map_err(err)?;
    }
    let text = |sql: &str, p: &[&dyn rusqlite::ToSql]| c.query_row(sql, p, |r| r.get::<_, Option<String>>(0)).optional().map(Option::flatten).map_err(err);
    // an older backup does not say which profiles were protected: then every profile that cannot be matched
    // counts as protected, as long as PINs are used on this PC
    let marked = text("SELECT value FROM main.settings WHERE profile = 0 AND key = 'pins_marked'", &[])?.is_some();
    let used = cur.is_some() && text("SELECT pin FROM cur.profiles WHERE pin IS NOT NULL AND pin != '' LIMIT 1", &[])?.is_some();
    let ids: Vec<(i64, String)> = {
        let mut st = c.prepare("SELECT id, name FROM main.profiles ORDER BY id").map_err(err)?;
        let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
        rows
    };
    let mut locked: Vec<i64> = Vec::new();
    for (id, name) in &ids {
        let uid = text("SELECT value FROM main.settings WHERE profile = ?1 AND key = 'profile_uid'", &[id])?;
        let found: Option<Option<String>> = match (&uid, cur) {
            (_, None) => None,
            (Some(u), _) => c.query_row("SELECT p.pin FROM cur.profiles p JOIN cur.settings s ON s.profile = p.id AND s.key = 'profile_uid' WHERE s.value = ?1", [u], |r| r.get(0)).optional().map_err(err)?,
            // from before profiles had an identity: number and name together
            (None, _) => c.query_row("SELECT pin FROM cur.profiles WHERE id = ?1 AND name = ?2", rusqlite::params![id, name], |r| r.get(0)).optional().map_err(err)?,
        };
        let protected = text("SELECT value FROM main.settings WHERE profile = ?1 AND key = 'had_pin'", &[id])?.is_some() || (!marked && used);
        let pin = match found {
            Some(pin) => pin.filter(|p| !p.is_empty()),
            None if protected => Some(obsydyn_core::family::PIN_LOCKED.to_string()),
            None => None,
        };
        if pin.as_deref() == Some(obsydyn_core::family::PIN_LOCKED) { locked.push(*id) }
        c.execute("UPDATE main.profiles SET pin = ?2 WHERE id = ?1", rusqlite::params![id, pin]).map_err(err)?;
    }
    let mut needs = false;
    if !locked.is_empty() {
        let adults: Vec<(i64, Option<String>)> = {
            let mut st = c.prepare("SELECT id, pin FROM main.profiles p WHERE kind NOT LIKE '%guest%' AND NOT EXISTS (SELECT 1 FROM main.settings s WHERE s.profile = p.id AND s.key = 'child' AND s.value = 'true') ORDER BY id").map_err(err)?;
            let rows = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?.collect::<Result<_, _>>().map_err(err)?;
            rows
        };
        let works = |p: &Option<String>| p.as_deref().is_some_and(|p| !p.is_empty() && p != obsydyn_core::family::PIN_LOCKED);
        needs = !adults.iter().any(|a| works(&a.1));
        if let (true, Some(hash)) = (needs, new_pin) {
            let mut to: Vec<i64> = adults.iter().map(|a| a.0).filter(|i| locked.contains(i)).collect();
            if to.is_empty() { to.extend(adults.first().map(|a| a.0)) }
            for id in to { c.execute("UPDATE main.profiles SET pin = ?2 WHERE id = ?1", rusqlite::params![id, hash]).map_err(err)?; }
        }
        // someone has to sign in: nobody is signed in after such a restore
        c.execute("INSERT OR REPLACE INTO main.settings (profile, key, value) VALUES (0, 'last_profile', 'none')", []).map_err(err)?;
    }
    // a profile number that was used since the backup is not given out again: what is still stored under
    // it (store sign-ins, online link) would pass to the new profile
    if cur.is_some() && has("main", "sqlite_sequence").map_err(err)? && has("cur", "sqlite_sequence").map_err(err)? {
        c.execute_batch("INSERT INTO main.sqlite_sequence (name, seq) SELECT 'profiles', 0 WHERE NOT EXISTS (SELECT 1 FROM main.sqlite_sequence WHERE name = 'profiles');
            UPDATE main.sqlite_sequence SET seq = MAX(seq, COALESCE((SELECT seq FROM cur.sqlite_sequence WHERE name = 'profiles'), 0)) WHERE name = 'profiles';").map_err(err)?;
    }
    // the markers of the backup have done their work
    c.execute("DELETE FROM main.settings WHERE key IN ('had_pin', 'pins_marked')", []).map_err(err)?;
    if cur.is_some() { c.execute_batch("DETACH DATABASE cur").map_err(err)? }
    Ok(needs)
}

/// The failed restore of the last start, kept until it was shown.
const FAILED: &str = "restore-failed";

/// Before the database is opened. Does nothing without a pending restore; on any failure the old data stays.
pub fn apply_pending(data: &Path, stamp: &str) -> Result<bool, String> {
    let r = swap_in(data, stamp);
    if let Err(e) = &r { let _ = std::fs::write(data.join(FAILED), e); }
    r
}

fn swap_in(data: &Path, stamp: &str) -> Result<bool, String> {
    // first of all: a swap that was interrupted. Failing that, everything is kept for the next start
    undo_swap(data).map_err(|e| format!("incomplete: {e}"))?;
    let (pending, merged) = (data.join(PENDING), data.join(MERGED));
    let _ = std::fs::remove_file(&merged);
    if !pending.is_dir() { return Ok(false) }
    let result = (|| -> Result<(), String> {
        verify(&pending)?;
        std::fs::copy(pending.join(DB), &merged).map_err(err)?;
        let cur = data.join(DB);
        let hash = std::fs::read_to_string(pending.join(NEW_PIN)).ok();
        if merge(&merged, cur.is_file().then_some(cur.as_path()), hash.as_deref())? && hash.is_none() { return Err("newpin".into()) }
        let name = format!("before-restore-{stamp}");
        let aside = data.join(&name);
        std::fs::create_dir(&aside).map_err(err)?;
        std::fs::write(data.join(JOURNAL), format!("{name}|{}", u8::from(data.join("saves").exists()))).map_err(err)?;
        for part in PARTS {
            if data.join(part).exists() { std::fs::rename(data.join(part), aside.join(part)).map_err(err)? }
        }
        std::fs::rename(&merged, data.join(DB)).map_err(err)?;
        if pending.join("saves").is_dir() { std::fs::rename(pending.join("saves"), data.join("saves")).map_err(err)? }
        std::fs::remove_file(data.join(JOURNAL)).map_err(err)
    })();
    if result.is_err() { undo_swap(data)?; }
    let _ = std::fs::remove_file(&merged);
    let _ = std::fs::remove_dir_all(&pending);
    result.map(|_| true)
}

/// (month "YYYYMM" from the folder name, folder, listed files) of a scheduled backup that this app wrote and
/// that is whole.
fn own_scheduled(dir: &Path) -> Option<(String, PathBuf, Vec<String>)> {
    let digits: String = dir.file_name()?.to_str()?.strip_prefix(PREFIX)?.chars().take(6).collect();
    let file = dir.join("manifest.json");
    if std::fs::metadata(&file).ok()?.len() > 16 * 1024 * 1024 { return None }
    let m: Manifest = serde_json::from_str(&std::fs::read_to_string(file).ok()?).ok()?;
    if m.app != MARK || !m.scheduled { return None }
    Some((digits, dir.to_path_buf(), verify(dir).ok()?))
}

/// Thins out the scheduled backups: the newest five stay, and the newest of each of the three months before
/// this one. Backups made by hand, damaged ones and anything else are never touched; of a removed backup only
/// the files its manifest lists go.
pub fn prune(parent: &Path, stamp: &str) -> usize {
    let Ok(read) = std::fs::read_dir(parent) else { return 0 };
    let mut all: Vec<_> = read.filter_map(|e| e.ok()).filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).filter_map(|e| own_scheduled(&e.path())).collect();
    all.sort_by(|a, b| b.1.cmp(&a.1));
    let (year, month) = (stamp.get(..4).and_then(|y| y.parse::<i64>().ok()).unwrap_or(0), stamp.get(4..6).and_then(|m| m.parse::<i64>().ok()).unwrap_or(1));
    let mut months: Vec<String> = (1..=3).map(|back| { let n = year * 12 + month - 1 - back; format!("{:04}{:02}", n / 12, n % 12 + 1) }).collect();
    let mut removed = 0;
    for (n, (m, dir, files)) in all.into_iter().enumerate() {
        let monthly = months.iter().position(|x| *x == m).map(|i| months.remove(i)).is_some();
        if n < 5 || monthly { continue }
        // the manifest first: a removal cut short leaves no backup that looks whole
        if std::fs::remove_file(dir.join("manifest.json")).is_err() { continue }
        for f in &files { let _ = std::fs::remove_file(dir.join(f)); }
        let mut folders: Vec<PathBuf> = files.iter().flat_map(|f| Path::new(f).ancestors().skip(1).filter(|p| !p.as_os_str().is_empty()).map(|p| dir.join(p))).collect();
        folders.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
        for f in folders { let _ = std::fs::remove_dir(f); }
        let _ = std::fs::remove_dir(&dir);
        removed += 1;
    }
    removed
}

/// Why the restore chosen before the last start did not happen; asked once.
pub fn take_notice(data: &Path) -> Option<String> {
    let text = std::fs::read_to_string(data.join(FAILED)).ok()?;
    let _ = std::fs::remove_file(data.join(FAILED));
    Some(text.chars().take(200).collect())
}

#[tauri::command(async)]
pub fn backup_notice(app: tauri::AppHandle) -> Result<Option<String>, String> { Ok(take_notice(&app.path().app_data_dir().map_err(err)?)) }

pub fn stamp() -> String { crate::hangdiag::utc_text(obsydyn_core::store::unix_now()).chars().filter(|c| c.is_ascii_digit()).collect() }

fn setting(a: &crate::App, k: &str) -> String { a.store.get_setting(None, k).ok().flatten().unwrap_or_default() }

/// The chosen folder as stored, and the drive it was remembered on.
fn chosen(app: &tauri::AppHandle) -> Result<(String, String), String> {
    let st = app.state::<std::sync::Mutex<crate::App>>();
    let a = st.lock().map_err(err)?;
    Ok((setting(&a, "backup_volume"), setting(&a, "backup_dir")))
}

/// The folder as it is reachable now ("unplugged" while its drive is away). Looks at the drives, so it is
/// never called while the app lock is held.
fn place(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let (volume, dir) = chosen(app)?;
    let vols = if volume.is_empty() { vec![] } else { driveback::volumes() };
    let target = driveback::target(&vols, &volume, &dir)?;
    // the folder Obsydyn made on the drive is made again if somebody removed it
    if !volume.is_empty() && target.ends_with(driveback::FOLDER) { let _ = std::fs::create_dir(&target); }
    Ok(target)
}

/// One backup at a time: a second one must not take the first one's unfinished folder for a leftover.
static BUSY: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn run_backup(app: &tauri::AppHandle, scheduled: bool) -> Result<(), String> {
    let _one = BUSY.try_lock().map_err(|_| "busy".to_string())?;
    let data = app.path().app_data_dir().map_err(err)?;
    let dir = place(app)?;
    if !dir.is_dir() { return Err("folder".into()) }
    let free = driveback::on(&driveback::volumes(), &dir).map(|v| v.free);
    driveback::fits(&data, free)?;
    // the copy itself runs without the app lock
    let now = stamp();
    create(&data, &dir, &now, scheduled)?;
    // only after the new one is written and checked
    if scheduled { prune(&dir, &now); }
    let st = app.state::<std::sync::Mutex<crate::App>>();
    let a = st.lock().map_err(err)?;
    a.store.set_setting(None, "backup_last", &obsydyn_core::store::unix_now().to_string()).map_err(err)
}

/// Once after a start: the scheduled backup when it is due. No timer keeps running.
pub fn scheduled(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(60));
        let due = {
            let st = app.state::<std::sync::Mutex<crate::App>>();
            let Ok(a) = st.lock() else { return };
            let get = |k: &str| a.store.get_setting(None, k).ok().flatten().unwrap_or_default();
            let every = match get("backup").as_str() { "daily" => 86_400, "weekly" => 7 * 86_400, _ => return };
            obsydyn_core::store::unix_now() - get("backup_last").parse::<i64>().unwrap_or(0) >= every
        };
        if due { if let Err(e) = run_backup(&app, true) { eprintln!("scheduled backup not made: {e}") } }
    });
}

#[derive(Serialize)]
pub struct State { dir: String, last: i64, /// newest first
    backups: Vec<String>, /// the folder is on a drive that is recognised again
    drive: bool, present: bool, free: Option<u64>, unfinished: usize }

fn listed(dir: &Path) -> Vec<String> {
    let mut l: Vec<String> = std::fs::read_dir(dir).ok().map(|r| r.filter_map(|e| e.ok()).filter(|e| e.path().join("manifest.json").is_file()).map(|e| e.file_name().to_string_lossy().to_string()).filter(|n| n.starts_with(PREFIX) && !n.ends_with(driveback::PARTIAL_END)).collect()).unwrap_or_default();
    l.sort_by(|a, b| b.cmp(a));
    l
}

#[tauri::command(async)]
pub fn backup_state(app: tauri::AppHandle) -> Result<State, String> {
    let (volume, dir) = chosen(&app)?;
    let last = { let st = app.state::<std::sync::Mutex<crate::App>>(); let a = st.lock().map_err(err)?; setting(&a, "backup_last").parse().unwrap_or(0) };
    let vols = driveback::volumes();
    let now = driveback::target(&vols, &volume, &dir).ok();
    let present = now.as_ref().is_some_and(|d| d.is_dir() || (!volume.is_empty() && d.ends_with(driveback::FOLDER)));
    Ok(State {
        backups: now.as_deref().map(listed).unwrap_or_default(),
        free: now.as_deref().filter(|_| present).and_then(|d| driveback::on(&vols, d)).map(|v| v.free),
        unfinished: now.as_deref().map_or(0, |d| driveback::unfinished(d, PREFIX).len()),
        dir: now.map(|d| d.to_string_lossy().to_string()).unwrap_or(dir), last, drive: !volume.is_empty(), present,
    })
}

#[tauri::command(async)]
pub fn backup_now(app: tauri::AppHandle, scheduled: Option<bool>) -> Result<(), String> { run_backup(&app, scheduled.unwrap_or(false)) }

/// The drives a backup can go to.
#[tauri::command(async)]
pub fn backup_drives(app: tauri::AppHandle) -> Result<Vec<driveback::Vol>, String> {
    Ok(driveback::choosable(&driveback::volumes(), &app.path().app_data_dir().map_err(err)?))
}

fn keep(app: &tauri::AppHandle, pairs: &[(&str, &str)]) -> Result<(), String> {
    let st = app.state::<std::sync::Mutex<crate::App>>();
    let a = st.lock().map_err(err)?;
    for (k, v) in pairs { a.store.set_setting(None, k, v).map_err(err)? }
    Ok(())
}

/// A drive picked from the list: Obsydyn's own folder on it, remembered by the drive's number.
#[tauri::command(async)]
pub fn backup_use_drive(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let data = app.path().app_data_dir().map_err(err)?;
    let vols = driveback::volumes();
    let v = driveback::choosable(&vols, &data).into_iter().find(|v| v.id == id).ok_or("unplugged")?;
    let dir = v.root.join(driveback::FOLDER);
    if !dir.is_dir() { std::fs::create_dir(&dir).map_err(full)? }
    let saved = driveback::remember(&vols, &dir).ok_or("folder")?;
    // a new drive is asked about again
    keep(&app, &[("backup_dir", &dir.to_string_lossy()), ("backup_volume", &saved), ("backup_plug", "")])
}

/// A folder picked by hand: remember its drive, unless it is on the PC's own.
#[tauri::command(async)]
pub fn backup_remember(app: tauri::AppHandle) -> Result<(), String> {
    let data = app.path().app_data_dir().map_err(err)?;
    let (_, dir) = chosen(&app)?;
    let vols = driveback::volumes();
    let saved = driveback::on(&vols, Path::new(&dir)).filter(|v| driveback::choosable(&vols, &data).contains(v)).and_then(|_| driveback::remember(&vols, Path::new(&dir)));
    keep(&app, &[("backup_volume", saved.as_deref().unwrap_or("")), ("backup_plug", "")])
}

#[derive(Serialize)]
pub struct Plug { present: bool, name: String, /// "" not asked yet, "on", "off"
    auto: String, last: i64 }

/// Is the chosen drive plugged in? None when no drive is chosen.
#[tauri::command(async)]
pub fn backup_plug(app: tauri::AppHandle) -> Result<Option<Plug>, String> {
    let (volume, _) = chosen(&app)?;
    if volume.is_empty() { return Ok(None) }
    let (auto, last) = { let st = app.state::<std::sync::Mutex<crate::App>>(); let a = st.lock().map_err(err)?; (setting(&a, "backup_plug"), setting(&a, "backup_last").parse().unwrap_or(0)) };
    let vols = driveback::volumes();
    let dir = driveback::resolve(&vols, &volume);
    let name = dir.as_deref().and_then(|d| driveback::on(&vols, d)).map(|v| if v.name.is_empty() { v.root.to_string_lossy().to_string() } else { v.name.clone() }).unwrap_or_default();
    Ok(Some(Plug { present: dir.is_some(), name, auto, last }))
}

/// What a restore would bring back, after every check sum was compared.
#[derive(Serialize, Debug)]
pub struct Preview { files: usize, bytes: u64, saves: usize, profiles: Vec<String> }

pub fn preview(backup: &Path) -> Result<Preview, String> {
    let files = verify(backup)?;
    let c = Connection::open_with_flags(backup.join(DB), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| "damaged".to_string())?;
    let mut st = c.prepare("SELECT name FROM profiles ORDER BY id LIMIT 12").map_err(|_| "damaged".to_string())?;
    let profiles = st.query_map([], |r| r.get::<_, String>(0)).map_err(err)?.collect::<Result<Vec<_>, _>>().map_err(err)?;
    Ok(Preview { bytes: files.iter().filter_map(|f| std::fs::metadata(backup.join(f)).ok()).map(|m| m.len()).sum(), saves: files.iter().filter(|f| f.starts_with("saves/")).count(), files: files.len(), profiles })
}

fn named(dir: &Path, name: &str) -> Result<PathBuf, String> {
    if !name.starts_with(PREFIX) || name.contains(['/', '\\']) || name.ends_with(driveback::PARTIAL_END) { return Err("damaged".into()) }
    if std::fs::symlink_metadata(dir.join(name)).is_ok_and(|m| m.file_type().is_symlink()) { return Err("damaged".into()) }
    Ok(dir.join(name))
}

#[tauri::command(async)]
pub fn backup_preview(app: tauri::AppHandle, name: String) -> Result<Preview, String> { preview(&named(&place(&app)?, &name)?) }

/// Checks and stages one backup of the chosen folder, then restarts to put it in place. Needs a parent's or
/// the admin's PIN where one is set.
#[tauri::command(async)]
pub fn backup_restore(app: tauri::AppHandle, name: String, pin: Option<String>, new_pin: Option<String>) -> Result<(), String> {
    let data = app.path().app_data_dir().map_err(err)?;
    {
        let st = app.state::<std::sync::Mutex<crate::App>>();
        let a = st.lock().map_err(err)?;
        if !familyx::parent_ok(&a, None, pin.as_deref(), true) { return Err("parent".into()) }
    }
    stage(&named(&place(&app)?, &name)?, &data, new_pin.as_deref())?;
    app.restart()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_backup_has_no_credentials_and_restores_only_when_intact() {
        let t = tempfile::tempdir().unwrap();
        let (data, out) = (t.path().join("data"), t.path().join("out"));
        std::fs::create_dir_all(data.join("saves/g/p1")).unwrap();
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(data.join("saves/g/p1/a.sav"), b"one").unwrap();
        let db = || Connection::open(data.join(DB)).unwrap();
        db().execute_batch("CREATE TABLE settings (profile INTEGER, key TEXT, value TEXT, PRIMARY KEY (profile, key));
            CREATE TABLE profiles (id INTEGER PRIMARY KEY, name TEXT, pin TEXT, kind TEXT NOT NULL DEFAULT '');
            INSERT INTO profiles (id, name, pin) VALUES (1, 'Ada', 'hash'); INSERT INTO settings VALUES (0, 'sgdb_key', 'SECRET'), (0, 'theme', 'a');").unwrap();
        let b = create(&data, &out, "1", false).unwrap();
        let copy = std::fs::read(b.join(DB)).unwrap();
        assert!(!copy.windows(6).any(|w| w == b"SECRET") && !copy.windows(4).any(|w| w == b"hash"));
        assert!(create(&data, &out, "1", false).is_err(), "never into an existing folder");
        db().execute_batch("UPDATE settings SET value = 'b' WHERE key = 'theme'").unwrap();
        stage(&b, &data, None).unwrap();
        assert!(apply_pending(&data, "2").unwrap());
        let get = |sql: &str| db().query_row(sql, [], |r| r.get::<_, String>(0)).unwrap();
        assert_eq!(get("SELECT value FROM settings WHERE key = 'theme'"), "a");
        assert_eq!(get("SELECT value FROM settings WHERE key = 'sgdb_key'"), "SECRET", "kept");
        assert_eq!(get("SELECT pin FROM profiles"), "hash", "kept");
        assert!(data.join("before-restore-2").join(DB).is_file() && data.join("saves/g/p1/a.sav").is_file());
        std::fs::write(b.join("saves/g/p1/a.sav"), b"two").unwrap();
        assert_eq!(stage(&b, &data, None), Err("damaged".into()));
    }
}

#[cfg(test)]
mod hard_tests {
    use super::*;
    use obsydyn_core::{store::Store, GameId, Profile, ProfileId};

    /// A real library with one player and one save backup file, backed up, then changed.
    fn world() -> (tempfile::TempDir, PathBuf, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let (data, out) = (t.path().join("data"), t.path().join("out"));
        std::fs::create_dir_all(data.join("saves/g/p1")).unwrap();
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(data.join("saves/g/p1/a.sav"), b"backed up").unwrap();
        let s = Store::open(&data.join(DB)).unwrap();
        s.add_profile(&Profile::full("Ada")).unwrap();
        s.set_setting(None, "theme", "old").unwrap();
        drop(s);
        let b = create(&data, &out, "1", false).unwrap();
        Store::open(&data.join(DB)).unwrap().set_setting(None, "theme", "new").unwrap();
        std::fs::write(data.join("saves/g/p1/a.sav"), b"today").unwrap();
        (t, data, b)
    }
    fn theme(db: &Path) -> String { Store::open(db).unwrap().get_setting(None, "theme").unwrap().unwrap_or_default() }
    fn save(dir: &Path) -> Vec<u8> { std::fs::read(dir.join("saves/g/p1/a.sav")).unwrap() }
    fn restored(data: &Path) { assert_eq!((theme(&data.join(DB)), save(data)), ("old".into(), b"backed up".to_vec())); assert!(!data.join(PENDING).exists() && !data.join(JOURNAL).exists() && !data.join(MERGED).exists()); }

    /// The swap stopped by a crash or power loss after each of its steps: the next start finishes the restore,
    /// and today's data is in the folder it was moved to.
    #[test]
    fn an_interrupted_swap_is_undone_and_done_again() {
        for steps in 0..=6 {
            let (_t, data, b) = world();
            stage(&b, &data, None).unwrap();
            let aside = data.join("before-restore-9");
            std::fs::create_dir(&aside).unwrap();
            std::fs::write(data.join(JOURNAL), "before-restore-9|1").unwrap();
            std::fs::copy(data.join(PENDING).join(DB), data.join(MERGED)).unwrap();
            let moves: [(PathBuf, PathBuf); 4] = [
                (data.join(DB), aside.join(DB)), (data.join("saves"), aside.join("saves")),
                (data.join(MERGED), data.join(DB)), (data.join(PENDING).join("saves"), data.join("saves"))];
            for (from, to) in moves.iter().take(steps) { std::fs::rename(from, to).unwrap(); }
            // steps 5 and 6: everything moved, the journal still there (5) or the undo itself cut short (6)
            if steps == 6 { std::fs::rename(data.join("saves"), data.join(PENDING).join("saves")).unwrap(); }
            assert_eq!(apply_pending(&data, "10"), Ok(true), "after {steps} steps");
            restored(&data);
            let old = data.join("before-restore-10");
            assert_eq!((theme(&old.join(DB)), save(&old)), ("new".into(), b"today".to_vec()), "after {steps} steps");
        }
    }

    /// The saves cannot be moved (a file held open): everything stays as it was.
    #[cfg(windows)]
    #[test]
    fn a_failed_swap_leaves_the_old_data() {
        use std::os::windows::fs::OpenOptionsExt;
        let (_t, data, b) = world();
        stage(&b, &data, None).unwrap();
        let held = std::fs::OpenOptions::new().read(true).share_mode(1).open(data.join("saves/g/p1/a.sav")).unwrap();
        assert!(apply_pending(&data, "2").is_err());
        drop(held);
        assert_eq!((theme(&data.join(DB)), save(&data)), ("new".into(), b"today".to_vec()));
        assert!(!data.join("before-restore-2").exists() && !data.join(JOURNAL).exists() && !data.join(PENDING).exists());
        // and the same when the database itself is in use
        stage(&b, &data, None).unwrap();
        let held = std::fs::OpenOptions::new().read(true).share_mode(3).open(data.join(DB)).unwrap();
        assert!(apply_pending(&data, "3").is_err());
        drop(held);
        assert_eq!(theme(&data.join(DB)), "new");
    }

    /// Cut off before the swap (half a staged copy) or a changed staged copy: nothing is touched.
    #[test]
    fn a_broken_staged_copy_changes_nothing() {
        for harm in ["manifest", "db", "save"] {
            let (_t, data, b) = world();
            stage(&b, &data, None).unwrap();
            let p = data.join(PENDING);
            match harm {
                "manifest" => std::fs::remove_file(p.join("manifest.json")).unwrap(),
                "db" => std::fs::write(p.join(DB), b"half").unwrap(),
                _ => std::fs::remove_file(p.join("saves/g/p1/a.sav")).unwrap(),
            }
            assert!(apply_pending(&data, "2").is_err(), "{harm}");
            assert_eq!((theme(&data.join(DB)), save(&data)), ("new".into(), b"today".to_vec()), "{harm}");
        }
    }

    #[test]
    fn wrong_folders_and_manipulated_backups_are_refused() {
        let (t, data, b) = world();
        assert_eq!(create(&data, &t.path().join("gone"), "2", false), Err("folder".into()), "a vanished drive");
        assert_eq!(create(&data, &data.join("saves"), "2", false), Err("folder".into()), "into itself");
        assert_eq!(create(&data, &data, "2", false), Err("folder".into()));
        assert_eq!(verify(t.path()), Err("damaged".into()), "any other folder");
        let good = std::fs::read_to_string(b.join("manifest.json")).unwrap();
        std::fs::write(t.path().join("out/evil"), b"x").unwrap();
        let (size, sha) = hash(&t.path().join("out/evil")).unwrap();
        let outside = t.path().join("out/evil").to_string_lossy().replace('\\', "/");
        for path in ["../evil", "saves/../../evil", "..\\evil", "/evil", outside.as_str()] {
            let mut m: Manifest = serde_json::from_str(&good).unwrap();
            m.files.push(Entry { path: path.into(), size, sha256: sha.clone() });
            std::fs::write(b.join("manifest.json"), serde_json::to_string(&m).unwrap()).unwrap();
            assert_eq!(stage(&b, &data, None), Err("damaged".into()), "{path}");
        }
        for junk in [String::new(), "{".into(), "{\"files\":[]}".into(), " ".repeat(17 * 1024 * 1024)] {
            std::fs::write(b.join("manifest.json"), junk).unwrap();
            assert_eq!(stage(&b, &data, None), Err("damaged".into()));
        }
        assert!(!data.join(PENDING).exists());
    }

    #[test]
    fn a_backup_that_cannot_be_completed_leaves_nothing_behind() {
        let t = tempfile::tempdir().unwrap();
        let (data, out) = (t.path().join("data"), t.path().join("out"));
        std::fs::create_dir_all(&data).unwrap();
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(data.join(DB), b"not a database, padded to look like a file of some length........").unwrap();
        assert!(create(&data, &out, "1", false).is_err());
        assert_eq!(std::fs::read_dir(&out).unwrap().count(), 0);
    }

    /// Profile numbers made after the backup are not handed out again, and their credentials do not come along.
    #[test]
    fn a_restore_does_not_pass_data_to_a_later_profile() {
        let (_t, data, b) = world();
        let s = Store::open(&data.join(DB)).unwrap();
        let later = s.add_profile(&Profile::full("Later")).unwrap();
        s.set_setting(Some(&later), "online_ok", "1").unwrap();
        drop(s);
        stage(&b, &data, None).unwrap();
        assert_eq!(apply_pending(&data, "2"), Ok(true));
        let s = Store::open(&data.join(DB)).unwrap();
        assert_eq!(s.get_setting(Some(&later), "online_ok").unwrap(), None);
        assert!(s.add_profile(&Profile::full("Next")).unwrap().0 > later.0);
    }

    /// A backup from an older layout is brought up to date; one from a newer version keeps opening.
    #[test]
    fn older_and_newer_layouts_restore() {
        let t = tempfile::tempdir().unwrap();
        for (n, sql) in ["CREATE TABLE settings (profile INTEGER, key TEXT, value TEXT, PRIMARY KEY (profile, key));
              CREATE TABLE profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, kind TEXT NOT NULL, pin TEXT);
              CREATE TABLE plays (id INTEGER PRIMARY KEY AUTOINCREMENT, profile INTEGER NOT NULL, game TEXT NOT NULL, secs INTEGER NOT NULL);
              INSERT INTO profiles (name, kind) VALUES ('Ada', '{\"kind\":\"full\"}'); INSERT INTO plays (profile, game, secs) VALUES (1, 'native:x', 60);",
            "CREATE TABLE settings (profile INTEGER, key TEXT, value TEXT, added_later TEXT, PRIMARY KEY (profile, key));
             CREATE TABLE something_new (x INTEGER);"].iter().enumerate() {
            let (old, data, out) = (t.path().join(format!("old{n}")), t.path().join(format!("data{n}")), t.path().join(format!("out{n}")));
            for d in [&old, &data, &out] { std::fs::create_dir_all(d).unwrap(); }
            Connection::open(old.join(DB)).unwrap().execute_batch(sql).unwrap();
            if n == 1 { let s = Store::open(&old.join(DB)).unwrap(); s.add_profile(&Profile::full("Ada")).unwrap(); s.record_play(&ProfileId(1), &GameId("native:x".into()), 60).unwrap(); }
            let b = create(&old, &out, "1", false).unwrap();
            let s = Store::open(&data.join(DB)).unwrap();
            s.add_profile(&Profile::full("Ada")).unwrap();
            s.set_setting(None, "steam_key", "mine").unwrap();
            drop(s);
            stage(&b, &data, None).unwrap();
            let done = apply_pending(&data, "2");
            let s = Store::open(&data.join(DB)).unwrap();
            assert_eq!(done, Ok(true), "layout {n}");
            assert_eq!(s.play_time(&ProfileId(1), &GameId("native:x".into())).unwrap(), 60, "layout {n}");
            assert_eq!(s.get_setting(None, "steam_key").unwrap().as_deref(), Some("mine"), "layout {n}");
        }
    }
}

#[cfg(test)]
mod pin_and_keeping_tests {
    use super::*;
    use obsydyn_core::{family, store::Store, Profile, ProfileId};

    fn pc(t: &Path, name: &str) -> (PathBuf, Store) {
        let d = t.join(name);
        std::fs::create_dir_all(&d).unwrap();
        let s = Store::open(&d.join(DB)).unwrap();
        (d, s)
    }
    /// Ada (PIN 1234) and her child Leo (PIN 5678), backed up.
    fn family_pc(t: &Path) -> (PathBuf, PathBuf, ProfileId, ProfileId) {
        let (data, s) = pc(t, "data");
        let ada = s.add_profile(&Profile::full("Ada")).unwrap();
        let leo = s.add_profile(&Profile::full("Leo")).unwrap();
        s.set_setting(Some(&leo), "child", "true").unwrap();
        s.set_profile_pin(&ada, "1234").unwrap();
        s.set_profile_pin(&leo, "5678").unwrap();
        drop(s);
        let out = t.join("out");
        std::fs::create_dir_all(&out).unwrap();
        let b = create(&data, &out, "20260101000000", false).unwrap();
        (data, b, ada, leo)
    }
    fn opens(s: &Store, p: &ProfileId, pin: &str) -> bool { s.profile_pin(p).unwrap().is_some_and(|h| family::verify_pin(&h, pin)) }
    fn locked(s: &Store, p: &ProfileId) -> bool { s.profile_pin(p).unwrap().as_deref() == Some(family::PIN_LOCKED) }

    #[test]
    fn a_renamed_profile_keeps_its_pin() {
        let t = tempfile::tempdir().unwrap();
        let (data, b, ada, leo) = family_pc(t.path());
        let s = Store::open(&data.join(DB)).unwrap();
        s.rename_profile(&ada, "Mum").unwrap();
        s.rename_profile(&leo, "Big Leo").unwrap();
        drop(s);
        stage(&b, &data, None).unwrap();
        assert_eq!(apply_pending(&data, "2"), Ok(true));
        let s = Store::open(&data.join(DB)).unwrap();
        assert!(opens(&s, &ada, "1234") && opens(&s, &leo, "5678"));
        assert_eq!(s.get_setting(Some(&ada), "had_pin").unwrap(), None);
    }

    /// Deleted since the backup: locked, never open. The adult who is left is the way back.
    #[test]
    fn a_pin_that_cannot_be_found_locks_the_profile() {
        let t = tempfile::tempdir().unwrap();
        let (data, b, ada, leo) = family_pc(t.path());
        let s = Store::open(&data.join(DB)).unwrap();
        s.delete_profile(&leo).unwrap();
        drop(s);
        stage(&b, &data, None).unwrap();
        assert_eq!(apply_pending(&data, "2"), Ok(true));
        let s = Store::open(&data.join(DB)).unwrap();
        assert!(locked(&s, &leo) && opens(&s, &ada, "1234"));
        assert_eq!(s.get_setting(None, "last_profile").unwrap().as_deref(), Some("none"));
    }

    /// Another PC: nobody would be left with a PIN, so an adult has to type a new one first.
    #[test]
    fn on_another_pc_an_adult_chooses_a_new_pin() {
        let t = tempfile::tempdir().unwrap();
        let (_, b, ada, leo) = family_pc(t.path());
        let (other, s) = pc(t.path(), "other");
        s.add_profile(&Profile::full("Somebody")).unwrap();
        drop(s);
        assert_eq!(stage(&b, &other, None), Err("newpin".into()));
        assert_eq!(stage(&b, &other, Some("12")), Err("newpin".into()));
        assert!(!other.join(PENDING).exists() && !other.join(MERGED).exists());
        stage(&b, &other, Some("9999")).unwrap();
        assert_eq!(apply_pending(&other, "2"), Ok(true));
        let s = Store::open(&other.join(DB)).unwrap();
        assert!(opens(&s, &ada, "9999") && locked(&s, &leo));
    }

    /// A backup from before profiles had an identity: number and name, else locked.
    #[test]
    fn an_older_backup_locks_what_it_cannot_match() {
        let t = tempfile::tempdir().unwrap();
        let (data, b, ada, leo) = family_pc(t.path());
        let c = Connection::open(b.join(DB)).unwrap();
        c.execute_batch("DELETE FROM settings WHERE key IN ('profile_uid', 'had_pin', 'pins_marked'); UPDATE profiles SET name = 'Old name' WHERE name = 'Leo'").unwrap();
        drop(c);
        let new = t.path().join("merged.db");
        std::fs::copy(b.join(DB), &new).unwrap();
        assert_eq!(merge(&new, Some(&data.join(DB)), None), Ok(false));
        let s = Store::open(&new).unwrap();
        assert!(opens(&s, &ada, "1234") && locked(&s, &leo));
    }

    #[test]
    fn a_failed_restore_is_told_once() {
        let t = tempfile::tempdir().unwrap();
        let (data, b, ada, _) = family_pc(t.path());
        stage(&b, &data, None).unwrap();
        std::fs::write(data.join(PENDING).join(DB), b"broken").unwrap();
        assert!(apply_pending(&data, "2").is_err());
        assert_eq!(take_notice(&data).as_deref(), Some("damaged"));
        assert_eq!(take_notice(&data), None);
        assert!(opens(&Store::open(&data.join(DB)).unwrap(), &ada, "1234"));
    }

    #[test]
    fn scheduled_backups_are_thinned_and_nothing_else() {
        let t = tempfile::tempdir().unwrap();
        let (data, s) = pc(t.path(), "data");
        s.add_profile(&Profile::full("Ada")).unwrap();
        drop(s);
        std::fs::create_dir_all(data.join("saves/g/p1")).unwrap();
        std::fs::write(data.join("saves/g/p1/a.sav"), b"x").unwrap();
        let out = t.path().join("out");
        std::fs::create_dir_all(&out).unwrap();
        let make = |stamp: &str, scheduled: bool| create(&data, &out, stamp, scheduled).unwrap();
        let by_hand = make("20250101000000", false);
        let too_old = make("20260801000000", true);
        let september = [make("20260905000000", true), make("20260920000000", true)];
        let november = make("20261110000000", true);
        let with_notes = make("20261201000000", true);
        std::fs::write(with_notes.join("saves/mine.txt"), b"keep me").unwrap();
        let broken = make("20261202000000", true);
        std::fs::write(broken.join("saves/g/p1/a.sav"), b"y").unwrap();
        let newest: Vec<PathBuf> = (10..15).map(|d| make(&format!("202612{d}000000"), true)).collect();
        // the right name, not written by this app
        let foreign = out.join(format!("{PREFIX}20240101000000"));
        std::fs::create_dir_all(&foreign).unwrap();
        std::fs::write(foreign.join("manifest.json"), "{\"files\":[]}").unwrap();
        assert_eq!(prune(&out, "20261215000000"), 3);
        assert!(!too_old.exists() && !september[0].exists());
        assert!(september[1].exists() && november.exists(), "one per month");
        assert!(newest.iter().all(|d| verify(d).is_ok()) && by_hand.exists() && broken.exists() && foreign.exists());
        assert!(!with_notes.join("manifest.json").exists() && with_notes.join("saves/mine.txt").is_file(), "a file somebody added stays");
    }
}

#[cfg(test)]
mod drive_tests {
    use super::*;

    fn world(t: &Path) -> (PathBuf, PathBuf) {
        let (data, out) = (t.join("data"), t.join("out"));
        std::fs::create_dir_all(data.join("saves/g/p1")).unwrap();
        std::fs::create_dir_all(&out).unwrap();
        std::fs::write(data.join("saves/g/p1/a.sav"), b"one").unwrap();
        Connection::open(data.join(DB)).unwrap().execute_batch("CREATE TABLE settings (profile INTEGER, key TEXT, value TEXT, PRIMARY KEY (profile, key));
            CREATE TABLE profiles (id INTEGER PRIMARY KEY, name TEXT, pin TEXT, kind TEXT NOT NULL DEFAULT '');
            INSERT INTO profiles (id, name) VALUES (1, 'Ada'), (2, 'Ben');
            INSERT INTO settings VALUES (0, 'steam_token', 'SECRET'), (0, 'online_session', 'SECRET2');").unwrap();
        (data, out)
    }
    const STAMP: &str = "20261224100000";

    #[test]
    fn a_copy_appears_whole_and_leftovers_of_a_pulled_drive_are_cleared() {
        let t = tempfile::tempdir().unwrap();
        let (data, out) = world(t.path());
        // what a pulled drive leaves: a marked, unfinished folder; and a folder that is not ours
        let left = out.join(format!("{PREFIX}20260101000000{}", driveback::PARTIAL_END));
        let theirs = out.join("photos.partial");
        for d in [&left, &theirs] { std::fs::create_dir_all(d).unwrap(); std::fs::write(d.join("x"), b"x").unwrap(); }
        std::fs::write(left.join(driveback::PARTIAL_MARK), "").unwrap();
        let b = create(&data, &out, STAMP, false).unwrap();
        assert_eq!(b.file_name().unwrap().to_string_lossy(), format!("{PREFIX}{STAMP}"));
        assert!(!left.exists() && theirs.join("x").is_file());
        assert!(!b.join(driveback::PARTIAL_MARK).exists() && verify(&b).is_ok());
        assert_eq!(std::fs::read_dir(&out).unwrap().count(), 2);
        let copy = std::fs::read(b.join(DB)).unwrap();
        assert!(!copy.windows(6).any(|w| w == b"SECRET"), "no tokens or sign-ins");
    }

    #[test]
    fn an_unplugged_drive_writes_nothing() {
        let t = tempfile::tempdir().unwrap();
        let (data, out) = world(t.path());
        assert_eq!(create(&data, &out.join("gone"), STAMP, false), Err("folder".into()));
        assert!(!out.join("gone").exists());
    }

    #[test]
    fn a_restore_shows_first_what_it_brings_and_refuses_a_broken_copy() {
        let t = tempfile::tempdir().unwrap();
        let (data, out) = world(t.path());
        let b = create(&data, &out, STAMP, false).unwrap();
        let p = preview(&b).unwrap();
        assert_eq!((p.files, p.saves, p.profiles), (2, 1, vec!["Ada".to_string(), "Ben".to_string()]));
        assert!(named(&out, "..").is_err() && named(&out, &format!("{PREFIX}a/../b")).is_err() && named(&out, &format!("{PREFIX}1.partial")).is_err());
        std::fs::write(b.join("saves/g/p1/a.sav"), b"two").unwrap();
        assert_eq!(preview(&b).map(drop), Err("damaged".into()));
    }

    #[test]
    fn a_link_leaving_the_backup_is_refused() {
        let t = tempfile::tempdir().unwrap();
        let (data, out) = world(t.path());
        let b = create(&data, &out, STAMP, false).unwrap();
        let elsewhere = t.path().join("elsewhere");
        std::fs::rename(b.join("saves"), &elsewhere).unwrap();
        #[cfg(windows)]
        let made = std::process::Command::new("cmd").args(["/c", "mklink", "/J"]).arg(b.join("saves")).arg(&elsewhere).output().is_ok_and(|o| o.status.success());
        #[cfg(unix)]
        let made = std::os::unix::fs::symlink(&elsewhere, b.join("saves")).is_ok();
        assert!(made, "the link for this test");
        assert_eq!(verify(&b).map(drop), Err("damaged".into()));
        std::fs::remove_dir(b.join("saves")).or_else(|_| std::fs::remove_file(b.join("saves"))).unwrap();
    }
}
