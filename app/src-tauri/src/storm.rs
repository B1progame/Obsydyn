//! Storage manager (drives, install sizes, moving hand-added games) and save backups.
//! Sizes are counted in the background and kept in a file, so the list opens at once.
//! Steam, Epic and GOG folders are never moved by hand: Steam has its own storage manager.
use crate::{err, Shared};
use obsydyn_core::model::{GameId, ProfileId};
use obsydyn_core::saves::SaveSwap;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use obsydyn_core::diskscan::{self, Root};
use obsydyn_core::launcherdata::{self as ld, Env, Kind};
use std::sync::{Mutex, OnceLock};
use tauri::Manager;

#[derive(Serialize, Deserialize, Clone, Default)]
struct Cached { bytes: u64, files: u64, partial: bool, at: u64 }

fn cache() -> &'static Mutex<HashMap<String, Cached>> { static C: OnceLock<Mutex<HashMap<String, Cached>>> = OnceLock::new(); C.get_or_init(|| Mutex::new(HashMap::new())) }
static SCANNING: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);
static LOADED: AtomicBool = AtomicBool::new(false);
static DONE: AtomicUsize = AtomicUsize::new(0);
static TOTAL: AtomicUsize = AtomicUsize::new(0);

fn running(app: &Shared, id: &str) -> bool { app.lock().map(|a| a.runs.contains_key(id)).unwrap_or(false) }

fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

/// Total size of the files in a folder on the disk (see `diskscan`: allocated size, hard links once, links not followed).
pub fn dir_size(p: &Path) -> u64 { diskscan::size_of(p).bytes }

/// `installdir` from a Steam appmanifest.
pub fn installdir(acf: &str) -> Option<String> {
    acf.lines().find_map(|l| {
        let mut q = l.split('"').filter(|s| !s.trim().is_empty());
        (q.next()? == "installdir").then(|| q.next().map(String::from)).flatten()
    })
}

/// The `steamapps` folder that holds a game's manifest, and the game's folder in it.
fn steam_lib(appid: &str) -> Option<(PathBuf, PathBuf)> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return None }
    for lib in crate::sources::steam_libraries() {
        if let Some(d) = std::fs::read_to_string(lib.join(format!("appmanifest_{appid}.acf"))).ok().and_then(|t| installdir(&t)) {
            let p = lib.join("common").join(d);
            if p.is_dir() { return Some((lib, p)) }
        }
    }
    None
}

fn folder_of(g: &obsydyn_core::model::Game) -> Option<PathBuf> {
    if let Some(f) = crate::game_folder(g) { return Some(f) }
    if g.source == obsydyn_core::Source::Steam { return steam_lib(g.native_id.as_deref().unwrap_or("")).map(|x| x.1) }
    None
}

fn load(file: &Path) {
    if LOADED.swap(true, Ordering::Relaxed) { return }
    if let Some(m) = std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str::<HashMap<String, Cached>>(&t).ok()) { *cache().lock().unwrap_or_else(|e| e.into_inner()) = m }
}

fn cache_file(h: &tauri::AppHandle) -> Result<PathBuf, String> { Ok(h.path().app_local_data_dir().map_err(err)?.join("storage_parts.json")) }

#[derive(Serialize)]
pub struct DriveInfo {
    pub name: String, pub mount: String, pub free: u64, pub total: u64,
    /// Linux only: a readable name, and the other mounts of the same disk
    #[serde(skip_serializing_if = "String::is_empty")]
    pub label: String,
    #[serde(skip)]
    pub aliases: Vec<String>,
}

/// One place a game keeps data: program, worlds, mods, instances, saves, workshop, cache, other data.
#[derive(Serialize)]
pub struct Part {
    pub kind: &'static str, pub label: String, pub path: String,
    /// None: not counted yet
    pub bytes: Option<u64>, pub files: u64,
    /// something in there could not be read: the real size is larger
    pub partial: bool,
    pub drive: String,
    /// other games that use the same folder (it is counted once in the drive totals, under the first)
    pub shared_with: Vec<String>,
    pub counted: bool,
}

#[derive(Serialize)]
pub struct GameSize {
    pub id: String, pub title: String, pub source: String, pub folder: String,
    /// None: nothing counted yet
    pub bytes: Option<u64>,
    /// "move": Obsydyn can move it; "steam": Steam's own storage manager; "launcher": leave it to its launcher; "": no folder known
    pub how: &'static str,
    pub drive: String,
    pub parts: Vec<Part>,
    pub partial: bool,
    /// some parts are still being counted
    pub counting: bool,
}

#[derive(Serialize)]
pub struct Overview { pub drives: Vec<DriveInfo>, pub games: Vec<GameSize>, pub scanning: bool, pub done: usize, pub total: usize, pub at: u64 }

fn drives() -> Vec<DriveInfo> {
    crate::disks::real().into_iter().filter(|d| d.total > 1_000_000_000 && d.for_games()).map(|d| DriveInfo { name: d.name, mount: d.mount.display().to_string(), free: d.free, total: d.total, label: d.label, aliases: d.aliases.iter().map(|a| a.display().to_string()).collect() }).collect()
}

/// The drive a folder is on: the longest mount point (or other mount of that disk) it starts with.
pub fn drive_of(folder: &Path, d: &[DriveInfo]) -> String {
    d.iter().filter_map(|x| crate::disks::reach(folder, std::iter::once(&x.mount).chain(&x.aliases).map(Path::new)).map(|n| (n, x))).max_by_key(|x| x.0).map(|x| x.1.mount.clone()).unwrap_or_default()
}

// ------------------------------------------------------------ what belongs to a game

pub struct PartSpec { pub kind: Kind, pub label: String, pub path: PathBuf }
pub struct Entry { pub id: String, pub title: String, pub source: String, pub how: &'static str, pub folder: Option<PathBuf>, pub parts: Vec<PartSpec> }

/// Every game with its program folder and the data places that belong to it (launcher data, workshop, saves ...).
pub fn entries(games: &[obsydyn_core::model::Game], saves: &HashMap<String, String>, env: &Env, steam: &dyn Fn(&str) -> Option<(PathBuf, PathBuf)>) -> Vec<Entry> {
    let mut out = vec![];
    for g in games.iter().filter(|g| g.installed) {
        let id = g.id.0.clone();
        let folder = folder_of(g);
        let mut parts: Vec<PartSpec> = vec![];
        if let Some(f) = &folder { parts.push(PartSpec { kind: Kind::Program, label: "Program".into(), path: f.clone() }) }
        if g.source == obsydyn_core::Source::Steam {
            if let Some((lib, _)) = steam(g.native_id.as_deref().unwrap_or("")) {
                for p in ld::steam_extras(&lib, g.native_id.as_deref().unwrap_or("")) { parts.push(PartSpec { kind: p.kind, label: p.label, path: p.path }) }
            }
        }
        if let Some(fam) = ld::family(&g.title, g.source.key()) {
            for p in ld::places(fam, env) {
                if p.children { for (n, c) in ld::children(&p) { parts.push(PartSpec { kind: p.kind, label: n, path: c }) } }
                else { parts.push(PartSpec { kind: p.kind, label: p.label, path: p.path }) }
            }
        }
        if let Some(s) = saves.get(&id) { let p = PathBuf::from(s); if p.is_dir() { parts.push(PartSpec { kind: Kind::Saves, label: "Saves".into(), path: p }) } }
        let mut seen = std::collections::HashSet::new();
        parts.retain(|p| seen.insert(diskscan::norm(&p.path)));
        if parts.is_empty() { continue }
        let how = if id.starts_with("native:custom:") { "move" } else if g.source == obsydyn_core::Source::Steam { "steam" } else { "launcher" };
        out.push(Entry { id, title: g.title.clone(), source: format!("{:?}", g.source).to_lowercase(), how, folder, parts });
    }
    out
}

/// The roots to measure (nested folders cut out of the outer one, equal folders once) and which root each part reads from.
pub fn root_plan(e: &[Entry]) -> (Vec<Root>, Vec<Vec<usize>>) {
    let paths: Vec<PathBuf> = e.iter().flat_map(|x| x.parts.iter().map(|p| p.path.clone())).collect();
    let (roots, map) = diskscan::plan(&paths);
    let mut it = map.into_iter();
    (roots, e.iter().map(|x| x.parts.iter().map(|_| it.next().unwrap()).collect()).collect())
}

fn collect(app: &Shared) -> Result<Vec<Entry>, String> {
    let a = app.lock().map_err(err)?;
    let games = a.store.list_games().map_err(err)?;
    let saves: HashMap<String, String> = games.iter().filter_map(|g| a.store.get_setting(None, &format!("savedir:{}", g.id.0)).ok().flatten().filter(|s| !s.trim().is_empty()).map(|s| (g.id.0.clone(), s))).collect();
    drop(a);
    Ok(entries(&games, &saves, &Env::real(), &steam_lib))
}

/// Drives, and every game with its cached part sizes. Counting new sizes is started by `storage_scan`.
#[tauri::command]
pub async fn storage_overview(app: Shared<'_>, h: tauri::AppHandle) -> Result<Overview, String> {
    let ents = collect(&app)?;
    let file = cache_file(&h)?;
    tauri::async_runtime::spawn_blocking(move || {
        load(&file);
        let d = drives();
        let c = cache().lock().unwrap_or_else(|e| e.into_inner()).clone();
        let (roots, idx) = root_plan(&ents);
        let mut first: HashMap<usize, usize> = HashMap::new();
        let mut users: HashMap<usize, Vec<usize>> = HashMap::new();
        for (ei, ix) in idx.iter().enumerate() { for &r in ix { first.entry(r).or_insert(ei); let u = users.entry(r).or_default(); if !u.contains(&ei) { u.push(ei) } } }
        let mut at = 0;
        let mut out: Vec<GameSize> = ents.iter().enumerate().map(|(ei, e)| {
            let parts: Vec<Part> = e.parts.iter().zip(&idx[ei]).map(|(p, &r)| {
                let cv = c.get(&diskscan::norm(&roots[r].path));
                if let Some(x) = cv { at = at.max(x.at) }
                Part { kind: p.kind.key(), label: p.label.clone(), path: p.path.display().to_string(), bytes: cv.map(|x| x.bytes), files: cv.map(|x| x.files).unwrap_or(0), partial: cv.is_some_and(|x| x.partial),
                    drive: drive_of(&p.path, &d), shared_with: users[&r].iter().filter(|&&u| u != ei).map(|&u| ents[u].title.clone()).collect(), counted: first[&r] == ei }
            }).collect();
            let known: Vec<&Part> = parts.iter().filter(|p| p.bytes.is_some()).collect();
            let main = e.folder.as_ref().or(e.parts.first().map(|p| &p.path));
            GameSize { id: e.id.clone(), title: e.title.clone(), source: e.source.clone(), folder: main.map(|p| p.display().to_string()).unwrap_or_default(), drive: main.map(|p| drive_of(p, &d)).unwrap_or_default(),
                bytes: (!known.is_empty()).then(|| known.iter().map(|p| p.bytes.unwrap_or(0)).sum()), how: e.how, partial: parts.iter().any(|p| p.partial), counting: known.len() < parts.len(), parts }
        }).collect();
        out.sort_by(|a, b| b.bytes.unwrap_or(0).cmp(&a.bytes.unwrap_or(0)).then(a.title.cmp(&b.title)));
        Overview { drives: d, games: out, scanning: SCANNING.load(Ordering::Relaxed), done: DONE.load(Ordering::Relaxed), total: TOTAL.load(Ordering::Relaxed), at }
    }).await.map_err(err)
}

/// Counts the sizes in the background, a few folders at a time on several threads. Sizes younger than an hour are kept
/// unless `force`. The page can stop it with `storage_cancel`.
#[tauri::command]
pub async fn storage_scan(app: Shared<'_>, h: tauri::AppHandle, force: bool) -> Result<(), String> {
    if SCANNING.swap(true, Ordering::Relaxed) { CANCEL.store(false, Ordering::Relaxed); return Ok(()) }
    CANCEL.store(false, Ordering::Relaxed);
    let ents = match collect(&app) { Ok(e) => e, Err(e) => { SCANNING.store(false, Ordering::Relaxed); return Err(e) } };
    let file = match cache_file(&h) { Ok(f) => f, Err(e) => { SCANNING.store(false, Ordering::Relaxed); return Err(e) } };
    std::thread::spawn(move || {
        load(&file);
        let (roots, _) = root_plan(&ents);
        let keys: Vec<String> = roots.iter().map(|r| diskscan::norm(&r.path)).collect();
        let c = cache().lock().unwrap_or_else(|e| e.into_inner()).clone();
        let mut todo: Vec<usize> = (0..roots.len()).filter(|&i| force || c.get(&keys[i]).is_none_or(|x| now().saturating_sub(x.at) > 3600)).collect();
        // new folders first, then the small ones: the page fills up quickly
        todo.sort_by_key(|&i| c.get(&keys[i]).map(|x| x.bytes + 1).unwrap_or(0));
        DONE.store(0, Ordering::Relaxed);
        TOTAL.store(todo.len(), Ordering::Relaxed);
        for chunk in todo.chunks(6) {
            if CANCEL.load(Ordering::Relaxed) { break }
            let rs: Vec<Root> = chunk.iter().map(|&i| roots[i].clone()).collect();
            let res = diskscan::measure(&rs, &CANCEL, &|_| {});
            if CANCEL.load(Ordering::Relaxed) { break }
            {
                let mut m = cache().lock().unwrap_or_else(|e| e.into_inner());
                for (&i, s) in chunk.iter().zip(&res) { if !s.missing { m.insert(keys[i].clone(), Cached { bytes: s.bytes, files: s.files, partial: s.partial, at: now() }); } }
            }
            DONE.fetch_add(chunk.len(), Ordering::Relaxed);
            if let Some(p) = file.parent() { let _ = std::fs::create_dir_all(p); }
            if let Ok(t) = serde_json::to_string(&*cache().lock().unwrap_or_else(|e| e.into_inner())) { let _ = std::fs::write(&file, t); }
        }
        SCANNING.store(false, Ordering::Relaxed);
    });
    Ok(())
}

/// The storage page was closed: stop counting.
#[tauri::command(async)]
pub fn storage_cancel() { CANCEL.store(true, Ordering::Relaxed) }

/// Opens one of a game's folders (a part listed by `storage_overview`) in the file manager. Only listed folders open.
#[tauri::command(async)]
pub fn storage_open(app: Shared, id: String, path: String) -> Result<(), String> {
    let ents = collect(&app)?;
    let ok = ents.iter().filter(|e| e.id == id).flat_map(|e| e.parts.iter()).any(|p| diskscan::norm(&p.path) == diskscan::norm(Path::new(&path)));
    if !ok { return Err("That folder does not belong to this game".into()) }
    std::process::Command::new(if cfg!(windows) { "explorer" } else { "xdg-open" }).arg(path).spawn().map(|_| ()).map_err(err)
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
    let old = PathBuf::from(&exe);
    let new = tauri::async_runtime::spawn_blocking(move || {
        let tell = crate::progress_to(&h, "relocate");
        crate::relocate::relocate(Path::new(&exe), &dest, true, &|d, t| tell((d / 1_048_576) as usize, (t / 1_048_576).max(1) as usize, "MB"))
    }).await.map_err(err)??;
    let a = app.lock().map_err(err)?;
    let mut list = crate::customs(&a);
    for c in list.iter_mut().filter(|c| c.key == key) { c.exe = new.display().to_string() }
    a.store.set_setting(None, "custom_games", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    // the library's own record too: without it the game starts from the old place until the next search
    for c in list.iter().filter(|c| c.key == key) { a.store.upsert_game(&crate::custom_game(c)).map_err(err)?; }
    // the person's start settings (a shortcut's working folder) move with the game
    let start = format!("launch:{id}");
    if let Some(s) = a.store.get_setting(None, &start).map_err(err)?.and_then(|j| moved_start(&j, &old, &new)) {
        a.store.set_setting(None, &start, &s).map_err(err)?;
    }
    Ok(new.display().to_string())
}

/// The start settings with every folder inside the moved game's old place pointing at the new one.
fn moved_start(json: &str, old: &Path, new: &Path) -> Option<String> {
    let mut v: serde_json::Value = serde_json::from_str(json).ok()?;
    let (from, to) = (old.parent()?, new.parent()?);
    let mut changed = false;
    for k in ["cwd", "exe"] {
        let Some(rest) = v.get(k).and_then(|p| p.as_str()).filter(|p| !p.trim().is_empty()).and_then(|p| Path::new(p.trim()).strip_prefix(from).ok().map(PathBuf::from)) else { continue };
        let at = if rest.as_os_str().is_empty() { to.to_path_buf() } else { to.join(rest) };
        v[k] = at.display().to_string().into();
        changed = true;
    }
    changed.then(|| v.to_string())
}

#[cfg(test)]
mod move_tests {
    use super::*;

    #[test]
    fn start_folders_follow_a_moved_game() {
        let s = moved_start(r#"{"args":"-x","cwd":"/a/Game/bin","exe":""}"#, Path::new("/a/Game/g"), Path::new("/b/Game/g")).unwrap();
        let v: serde_json::Value = serde_json::from_str(&s).unwrap();
        assert_eq!(Path::new(v["cwd"].as_str().unwrap()), Path::new("/b/Game/bin"));
        assert_eq!(v["args"], "-x");
        assert!(moved_start(r#"{"cwd":"/elsewhere"}"#, Path::new("/a/Game/g"), Path::new("/b/Game/g")).is_none());
    }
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
    // recomp ports (Output next to the program) and the small list of known single-player games
    let g = app.lock().ok()?.store.get_game(&GameId(game)).ok().flatten()?;
    crate::spielerspiel::guess(&g).map(|p| p.display().to_string())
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
        // Linux counts the blocks a file takes on disk, so small files round up to whole blocks there
        let n = dir_size(t.path());
        if cfg!(windows) { assert_eq!(n, 1024) } else { assert!((1024..=16384).contains(&n), "{n}") }
        assert_eq!(installdir("\"AppState\"\n{\n\t\"installdir\"\t\t\"Half-Life 2\"\n}").as_deref(), Some("Half-Life 2"));
    }

    #[test]
    fn drive_is_the_longest_mount() {
        let d = vec![DriveInfo { name: "a".into(), mount: "/".into(), free: 1, total: 2, label: String::new(), aliases: vec!["/var/home".into()] }, DriveInfo { name: "b".into(), mount: "/games".into(), free: 1, total: 2, label: String::new(), aliases: vec![] }];
        assert_eq!(drive_of(Path::new("/var/home/x"), &d), "/");
        assert_eq!(drive_of(Path::new("/games/x"), &d), "/games");
        assert_eq!(drive_of(Path::new("/home/x"), &d), "/");
    }

    #[test]
    fn a_launcher_counts_its_program_instances_and_workshop_once() {
        use obsydyn_core::{model::Game, Source};
        let t = tempfile::tempdir().unwrap();
        let env = Env::under(t.path(), false);
        let prog = t.path().join("apps/Modrinth App");
        std::fs::create_dir_all(&prog).unwrap();
        std::fs::write(prog.join("ModrinthApp"), vec![0u8; 4000]).unwrap();
        let data = env.home.join(".local/share/ModrinthApp");
        std::fs::create_dir_all(data.join("profiles/Fabric 1")).unwrap();
        std::fs::write(data.join("profiles/Fabric 1/world.dat"), vec![0u8; 9000]).unwrap();
        std::fs::write(data.join("meta.bin"), vec![0u8; 2000]).unwrap();
        let mut g = Game::new(Source::App, "modrinth", "Modrinth App");
        g.exe = Some(prog.join("ModrinthApp"));
        g.installed = true;
        // a second entry that claims the same launcher data
        let mut g2 = Game::new(Source::App, "modrinth2", "Modrinth App 2");
        g2.exe = Some(prog.join("ModrinthApp"));
        g2.installed = true;
        let none = |_: &str| None;
        let e = entries(&[g, g2], &HashMap::new(), &env, &none);
        assert_eq!(e.len(), 2);
        let kinds: Vec<&str> = e[0].parts.iter().map(|p| p.kind.key()).collect();
        assert!(kinds.contains(&"program") && kinds.contains(&"data") && kinds.contains(&"instances"), "{kinds:?}");
        assert!(e[0].parts.iter().any(|p| p.label == "Fabric 1"));
        let (roots, idx) = root_plan(&e);
        // the data folder is measured without the instance folder inside it, and both entries read the same roots
        assert_eq!(idx[0], idx[1].iter().copied().take(idx[0].len()).collect::<Vec<_>>());
        let r = diskscan::measure(&roots, &AtomicBool::new(false), &|_| {});
        let total: u64 = roots.iter().zip(&r).map(|(_, s)| s.bytes).sum();
        // on Linux whole disk blocks are counted (three files of 4000, 9000 and 2000 bytes take up to 24 KiB)
        let most = if cfg!(windows) { 16500 } else { 24576 + 1 };
        assert!(total >= 15000 && total < most, "counted {total}");
        let data_root = idx[0][e[0].parts.iter().position(|p| p.kind == Kind::Data).unwrap()];
        assert!(r[data_root].bytes >= 2000 && r[data_root].bytes < 9000);
    }

    #[test]
    fn steam_workshop_and_saves_belong_to_the_game() {
        use obsydyn_core::{model::Game, Source};
        let t = tempfile::tempdir().unwrap();
        let sa = t.path().join("steamapps");
        std::fs::create_dir_all(sa.join("common/Kerbal")).unwrap();
        std::fs::create_dir_all(sa.join("workshop/content/220200")).unwrap();
        std::fs::create_dir_all(t.path().join("mysaves")).unwrap();
        let mut g = Game::new(Source::Steam, "220200", "Kerbal Space Program");
        g.native_id = Some("220200".into());
        g.installed = true;
        let (sa2, inst) = (sa.clone(), sa.join("common/Kerbal"));
        let steam = move |a: &str| (a == "220200").then(|| (sa2.clone(), inst.clone()));
        let saves = HashMap::from([(g.id.0.clone(), t.path().join("mysaves").display().to_string())]);
        // folder_of finds the install folder through the real Steam libraries, so only the extras are checked here
        let e = entries(&[g], &saves, &Env::under(t.path(), false), &steam);
        let kinds: Vec<&str> = e.iter().flat_map(|x| x.parts.iter().map(|p| p.kind.key())).collect();
        assert!(kinds.contains(&"workshop") && kinds.contains(&"saves"), "{kinds:?}");
    }
}
