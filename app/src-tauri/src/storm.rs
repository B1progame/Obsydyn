//! Storage manager (drives, install sizes, moving hand-added games) and save backups.
//! Sizes are counted in the background and kept in a file, so the list opens at once.
//! Steam, Epic and GOG folders are never moved by hand: Steam has its own storage manager.
use crate::{err, Shared};
use obsydyn_core::model::{GameId, ProfileId};
use obsydyn_core::saves::SaveSwap;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::Manager;

#[derive(Serialize, Deserialize, Clone, Default)]
struct Cached { folder: String, bytes: u64, at: u64 }

fn cache() -> &'static Mutex<HashMap<String, Cached>> { static C: OnceLock<Mutex<HashMap<String, Cached>>> = OnceLock::new(); C.get_or_init(|| Mutex::new(HashMap::new())) }
static SCANNING: AtomicBool = AtomicBool::new(false);
static LOADED: AtomicBool = AtomicBool::new(false);

fn running(app: &Shared, id: &str) -> bool { app.lock().map(|a| a.runs.contains_key(id)).unwrap_or(false) }

fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Total size of the files in a folder, without following links.
pub fn dir_size(p: &Path) -> u64 {
    let mut total = 0;
    let mut stack = vec![p.to_path_buf()];
    while let Some(d) = stack.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            let Ok(t) = e.file_type() else { continue };
            if t.is_dir() { stack.push(e.path()) } else if t.is_file() { total += e.metadata().map(|m| m.len()).unwrap_or(0) }
        }
    }
    total
}

/// `installdir` from a Steam appmanifest.
pub fn installdir(acf: &str) -> Option<String> {
    acf.lines().find_map(|l| {
        let mut q = l.split('"').filter(|s| !s.trim().is_empty());
        (q.next()? == "installdir").then(|| q.next().map(String::from)).flatten()
    })
}

fn steam_folder(appid: &str) -> Option<PathBuf> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return None }
    for lib in crate::sources::steam_libraries() {
        if let Some(d) = std::fs::read_to_string(lib.join(format!("appmanifest_{appid}.acf"))).ok().and_then(|t| installdir(&t)) {
            let p = lib.join("common").join(d);
            if p.is_dir() { return Some(p) }
        }
    }
    None
}

fn folder_of(g: &obsydyn_core::model::Game) -> Option<PathBuf> {
    if let Some(f) = crate::game_folder(g) { return Some(f) }
    if g.source == obsydyn_core::Source::Steam { return steam_folder(g.native_id.as_deref().unwrap_or("")) }
    None
}

fn load(file: &Path) {
    if LOADED.swap(true, Ordering::Relaxed) { return }
    if let Some(m) = std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str::<HashMap<String, Cached>>(&t).ok()) { *cache().lock().unwrap() = m }
}

#[derive(Serialize)]
pub struct DriveInfo { pub name: String, pub mount: String, pub free: u64, pub total: u64 }

#[derive(Serialize)]
pub struct GameSize {
    pub id: String, pub title: String, pub source: String, pub folder: String,
    /// None: not counted yet
    pub bytes: Option<u64>,
    /// "move": Obsydyn can move it; "steam": Steam's own storage manager; "launcher": leave it to its launcher; "": no folder known
    pub how: &'static str,
    pub drive: String,
}

#[derive(Serialize)]
pub struct Overview { pub drives: Vec<DriveInfo>, pub games: Vec<GameSize>, pub scanning: bool }

fn drives() -> Vec<DriveInfo> {
    let Ok(d) = sysinfo::Disks::new_with_refreshed_list() else { return vec![] };
    (&d).into_iter().filter(|d| d.total_space() > 1_000_000_000 && !d.is_removable()).map(|d| DriveInfo { name: d.name().to_string_lossy().to_string(), mount: d.mount_point().display().to_string(), free: d.available_space(), total: d.total_space() }).collect()
}

/// The drive a folder is on: the longest mount point it starts with.
pub fn drive_of(folder: &Path, d: &[DriveInfo]) -> String {
    d.iter().filter(|x| folder.starts_with(&x.mount)).max_by_key(|x| x.mount.len()).map(|x| x.mount.clone()).unwrap_or_default()
}

/// Drives, and every game with its cached size. Counting new sizes is started by `storage_scan`.
#[tauri::command]
pub async fn storage_overview(app: Shared<'_>, h: tauri::AppHandle) -> Result<Overview, String> {
    let games = app.lock().map_err(err)?.store.list_games().map_err(err)?;
    let file = h.path().app_local_data_dir().map_err(err)?.join("storage_sizes.json");
    tauri::async_runtime::spawn_blocking(move || {
        load(&file);
        let d = drives();
        let c = cache().lock().unwrap().clone();
        let mut out: Vec<GameSize> = games.iter().filter(|g| g.installed).filter_map(|g| {
            let f = folder_of(g)?;
            let id = g.id.0.clone();
            let how = if id.starts_with("native:custom:") { "move" } else if g.source == obsydyn_core::Source::Steam { "steam" } else { "launcher" };
            let bytes = c.get(&id).filter(|x| x.folder == f.display().to_string()).map(|x| x.bytes);
            Some(GameSize { id, title: g.title.clone(), source: format!("{:?}", g.source).to_lowercase(), drive: drive_of(&f, &d), folder: f.display().to_string(), bytes, how })
        }).collect();
        out.sort_by(|a, b| b.bytes.unwrap_or(0).cmp(&a.bytes.unwrap_or(0)).then(a.title.cmp(&b.title)));
        Overview { drives: d, games: out, scanning: SCANNING.load(Ordering::Relaxed) }
    }).await.map_err(err)
}

/// Counts the sizes in the background (one folder at a time, so the PC stays calm). Sizes newer than a day are kept.
#[tauri::command]
pub async fn storage_scan(app: Shared<'_>, h: tauri::AppHandle, force: bool) -> Result<(), String> {
    if SCANNING.swap(true, Ordering::Relaxed) { return Ok(()) }
    let games = app.lock().map_err(err)?.store.list_games().map_err(err)?;
    let file = h.path().app_local_data_dir().map_err(err)?.join("storage_sizes.json");
    std::thread::spawn(move || {
        load(&file);
        for g in games.iter().filter(|g| g.installed) {
            let Some(f) = folder_of(g) else { continue };
            let folder = f.display().to_string();
            let fresh = cache().lock().unwrap().get(&g.id.0).is_some_and(|c| c.folder == folder && now().saturating_sub(c.at) < 86_400);
            if fresh && !force { continue }
            let bytes = dir_size(&f);
            cache().lock().unwrap().insert(g.id.0.clone(), Cached { folder, bytes, at: now() });
        }
        if let Some(p) = file.parent() { let _ = std::fs::create_dir_all(p); }
        if let Ok(t) = serde_json::to_string(&*cache().lock().unwrap()) { let _ = std::fs::write(&file, t); }
        SCANNING.store(false, Ordering::Relaxed);
    });
    Ok(())
}

/// Moves a hand-added game's folder to `dest_root` (copy, check every byte count, then delete the original)
/// and points the game at its new place. Returns the new program path.
#[tauri::command]
pub async fn storage_move(app: Shared<'_>, h: tauri::AppHandle, id: String, dest_root: String) -> Result<String, String> {
    let Some(key) = id.strip_prefix("native:custom:").map(String::from) else { return Err("Only games you added by hand are moved by Obsydyn. Steam and other launchers move their own games.".into()) };
    if running(&app, &id) { return Err("Close the game first".into()) }
    let exe = { let g = app.lock().map_err(err)?; crate::customs(&g) }.into_iter().find(|c| c.key == key).map(|c| c.exe).ok_or("This game is not in your list")?;
    let dest = PathBuf::from(dest_root.trim().trim_matches('"'));
    if !dest.is_dir() { return Err("Choose an existing folder".into()) }
    let new = tauri::async_runtime::spawn_blocking(move || {
        let tell = crate::progress_to(&h, "relocate");
        crate::relocate::relocate(Path::new(&exe), &dest, true, &|d, t| tell((d / 1_048_576) as usize, (t / 1_048_576).max(1) as usize, "MB"))
    }).await.map_err(err)??;
    let a = app.lock().map_err(err)?;
    let mut list = crate::customs(&a);
    for c in list.iter_mut().filter(|c| c.key == key) { c.exe = new.display().to_string() }
    a.store.set_setting(None, "custom_games", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    cache().lock().unwrap().remove(&id);
    Ok(new.display().to_string())
}

// ------------------------------------------------------------ save backups

#[derive(Serialize)]
pub struct Backup { pub path: String, pub at_ms: u64 }

fn root(h: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(h.path().app_data_dir().map_err(err)?.join("saves")) }

/// The save folder Obsydyn knows for a game: the one the person chose, else Minecraft Java's worlds.
#[tauri::command(async)]
pub fn saves_folder(app: Shared, game: String) -> Option<String> {
    let own = app.lock().ok()?.store.get_setting(None, &format!("savedir:{game}")).ok().flatten().filter(|s| !s.trim().is_empty());
    if own.is_some() { return own }
    if game.starts_with("minecraft:java") || game == "native:minecraft-java" {
        let p = crate::sources::home().join(".minecraft").join("saves");
        if p.is_dir() { return Some(p.display().to_string()) }
    }
    None
}

/// A save folder is never a drive, the home folder or a folder holding other things (same rule as moving games).
fn checked(live: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(live.trim().trim_matches('"'));
    if !p.is_dir() { return Err("That save folder does not exist".into()) }
    crate::relocate::game_folder(&p.join("x"))?;
    Ok(p)
}

#[tauri::command(async)]
pub fn saves_list(h: tauri::AppHandle, game: String, profile: i64) -> Result<Vec<Backup>, String> {
    let s = SaveSwap::new(&root(&h)?);
    let mut v: Vec<Backup> = s.backups(&GameId(game), &ProfileId(profile)).into_iter().map(|p| Backup { at_ms: SaveSwap::backup_time_ms(&p).unwrap_or(0), path: p.display().to_string() }).collect();
    v.reverse();
    Ok(v)
}

#[tauri::command(async)]
pub fn saves_backup(h: tauri::AppHandle, game: String, profile: i64, live: String) -> Result<(), String> {
    let live = checked(&live)?;
    SaveSwap::new(&root(&h)?).backup_now(&GameId(game), &ProfileId(profile), &live).map_err(err)
}

/// Puts a backup back; the saves as they are now are backed up first.
#[tauri::command(async)]
pub fn saves_restore(app: Shared, h: tauri::AppHandle, game: String, profile: i64, backup: String, live: String) -> Result<(), String> {
    if running(&app, &game) { return Err("Close the game first".into()) }
    let live = checked(&live)?;
    SaveSwap::new(&root(&h)?).restore(&GameId(game), &ProfileId(profile), Path::new(&backup), &live).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sizes_and_manifests() {
        let t = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(t.path().join("a/b")).unwrap();
        std::fs::write(t.path().join("a/x.bin"), vec![0u8; 1000]).unwrap();
        std::fs::write(t.path().join("a/b/y.bin"), vec![0u8; 24]).unwrap();
        assert_eq!(dir_size(t.path()), 1024);
        assert_eq!(installdir("\"AppState\"\n{\n\t\"installdir\"\t\t\"Half-Life 2\"\n}").as_deref(), Some("Half-Life 2"));
    }

    #[test]
    fn drive_is_the_longest_mount() {
        let d = vec![DriveInfo { name: "a".into(), mount: "/".into(), free: 1, total: 2 }, DriveInfo { name: "b".into(), mount: "/games".into(), free: 1, total: 2 }];
        assert_eq!(drive_of(Path::new("/games/x"), &d), "/games");
        assert_eq!(drive_of(Path::new("/home/x"), &d), "/");
    }
}
