//! Backups of a game's saves and the person's own cloud folder.
//!
//! - Backups: a dated copy before a game starts (switch `autosave`, on unless turned off), by hand,
//!   a list per game with sizes, one-click restore (the saves now are backed up first), delete, and
//!   clean up down to the number the person wants to keep (`savekeep`, 5 by default).
//! - Cloud: the person picks a folder their own sync program already handles (OneDrive, Dropbox,
//!   Nextcloud, a drive). Obsydyn only copies files into it. It never logs in anywhere, never reads a
//!   token or cookie file, and never touches game memory. A conflict (both sides changed) is never
//!   decided by Obsydyn: the person picks which side wins, and the other is kept as a backup.
//! - Only games `spielerspiel::verdict` calls fine (single player, no anti-cheat, no crack files).
use crate::{err, spielerspiel, App, Shared};
use obsydyn_core::cloudsync::{self as cs, Plan};
use obsydyn_core::saves::{folder_stats, replace_folder, Owner, SaveSwap};
use obsydyn_core::{GameId, ProfileId, ProfileKind};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::Manager;

static ROOT: OnceLock<PathBuf> = OnceLock::new();
static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
/// One copy at a time: two would share the same half-written folder.
static BUSY: Mutex<()> = Mutex::new(());
/// What was already said this session, so the same reason is not repeated on every start.
static TOLD: Mutex<std::collections::BTreeSet<(String, &str)>> = Mutex::new(std::collections::BTreeSet::new());

#[derive(Clone, Serialize)]
struct Note { kind: &'static str, name: String }

fn first_time(game: &str, kind: &'static str) -> bool {
    TOLD.lock().map(|mut t| t.insert((game.to_string(), kind))).unwrap_or(false)
}

/// One calm message on screen. `kind`: folder | incomplete | failed | conflict.
fn tell(a: &App, game: &str, kind: &'static str) {
    use tauri::Emitter;
    let Some(h) = APP.get() else { return };
    // a missing folder is one reason, whatever game met it first
    if !first_time(if kind == "folder" { "" } else { game }, kind) { return }
    let name = a.store.get_game(&GameId(game.to_string())).ok().flatten().map(|g| g.title).unwrap_or_else(|| game.to_string());
    let _ = h.emit("cloud-note", Note { kind, name });
}
/// A folder bigger than this is not backed up by itself before a start (it would delay the game).
const AUTO_MAX: u64 = 400 * 1024 * 1024;

fn setting(a: &App, k: &str) -> String { a.store.get_setting(None, k).ok().flatten().unwrap_or_default() }
fn put(a: &App, k: &str, v: &str) { let _ = a.store.set_setting(None, k, v); }
fn keep_of(a: &App) -> usize { setting(a, "savekeep").parse::<usize>().ok().filter(|n| (1..=50).contains(n)).unwrap_or(obsydyn_core::saves::KEEP_BACKUPS) }
fn device() -> String { std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).ok().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| "This PC".into()) }
fn root() -> Option<PathBuf> { ROOT.get().cloned() }
fn running(a: &App, game: &str) -> bool { a.runs.contains_key(game) }

/// The newest modification time (ms) of any file in a folder.
fn newest_ms(p: &Path) -> u64 {
    let mut n = 0;
    if let Ok(d) = std::fs::read_dir(p) {
        for e in d.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() { n = n.max(newest_ms(&e.path())) }
            else if let Some(t) = e.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()) { n = n.max(t.as_millis() as u64) }
        }
    }
    n
}

/// What one game needs for backups and the cloud, read while the app lock is held.
struct Ctx { game: String, folder: PathBuf, root: PathBuf, keep: usize, sync: Option<PathBuf>, cloud_on: bool, last: String, verdict: String }

fn ctx(a: &App, game: &str) -> Option<Ctx> {
    let g = a.store.get_game(&GameId(game.to_string())).ok().flatten()?;
    let verdict = spielerspiel::verdict(&g).kind;
    let folder = spielerspiel::folder_for(a, &g)?;
    obsydyn_core::saves::bring_back(&folder);
    let folder = spielerspiel::safe_folder(&folder).ok()?;
    let sync = Some(setting(a, "cloud_dir")).filter(|s| !s.trim().is_empty()).map(PathBuf::from).filter(|p| p.is_dir());
    Some(Ctx { game: game.to_string(), folder, root: root()?, keep: keep_of(a), sync, cloud_on: setting(a, &format!("cloudgame:{game}")) == "on", last: setting(a, &format!("cloudlast:{game}")), verdict })
}

fn swap(c: &Ctx) -> SaveSwap { SaveSwap::new(&c.root).with_keep(c.keep) }

// ---------------------------------------------------------------- the cloud step

#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Done { Same, Uploaded, Downloaded, Conflict, Nothing }
impl Done { fn name(self) -> &'static str { match self { Done::Same => "same", Done::Uploaded => "uploaded", Done::Downloaded => "downloaded", Done::Conflict => "conflict", Done::Nothing => "nothing" } } }

/// One sync of one game. `choice`: None (what the plan says; a conflict is left alone), "mine" (this PC's saves
/// win; the cloud copy is kept as `previous`), "cloud" (the cloud copy wins; this PC's saves are backed up first).
/// Returns what happened and the fingerprint both sides hold now.
fn sync_core(c: &Ctx, profile: i64, choice: Option<&str>) -> Result<(Done, String), String> {
    let sync = c.sync.as_ref().ok_or("Choose a cloud folder first")?;
    let _one = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let local = cs::fingerprint(&c.folder);
    let cloud = cs::read_manifest(sync, &c.game);
    let mut plan = cs::plan(&local, cloud.as_ref(), Some(c.last.as_str()).filter(|l| !l.is_empty()));
    match choice {
        Some("mine") if local.files > 0 => plan = Plan::Upload,
        Some("cloud") if cloud.as_ref().map_or(false, |m| m.files > 0) => plan = Plan::Download,
        _ => {}
    }
    match plan {
        Plan::Nothing => Ok((Done::Nothing, String::new())),
        Plan::Same => Ok((Done::Same, local.hash)),
        Plan::Conflict => Ok((Done::Conflict, c.last.clone())),
        Plan::Upload => {
            // replacing a different cloud copy by hand: the old one stays as `previous`
            if cloud.as_ref().map_or(false, |m| m.hash != local.hash) {
                let src = cs::game_dir(sync, &c.game).join("saves");
                // without that copy the old one is not replaced
                if src.is_dir() { replace_folder(&src, &cs::game_dir(sync, &c.game).join("previous")).map_err(err)?; }
            }
            let m = cs::upload(sync, &c.game, &c.folder, &device()).map_err(err)?;
            Ok((Done::Uploaded, m.hash))
        }
        Plan::Download => {
            // this PC's saves are backed up first, always
            swap(c).backup_now(&GameId(c.game.clone()), &ProfileId(profile), &c.folder).map_err(err)?;
            let m = cs::download(sync, &c.game, &c.folder).map_err(err)?;
            Ok((Done::Downloaded, m.hash))
        }
    }
}

/// Whose saves are in the folder right now (None: nobody manages them). Err: a switch was cut off.
fn holder(a: &App, c: &Ctx) -> Result<Option<i64>, ()> {
    if !spielerspiel::enabled(a, &c.game) { return Ok(None) }
    match swap(c).owner(&GameId(c.game.clone())) { Owner::Player(p) => Ok(Some(p)), Owner::Nobody => Ok(None), Owner::Moving(..) => Err(()) }
}

/// The cloud folder holds one copy per game, so it follows one player's saves. Guests never reach it.
fn may_sync(holder: Option<i64>, cloud_of: Option<i64>, players: &[i64]) -> bool {
    holder.is_none_or(|h| players.contains(&h) && cloud_of.filter(|c| players.contains(c)).is_none_or(|c| c == h))
}

fn players(a: &App) -> Vec<i64> {
    a.store.list_profiles().unwrap_or_default().into_iter().filter(|p| !matches!(p.kind, ProfileKind::Guest { .. })).filter_map(|p| p.id.map(|i| i.0)).collect()
}

fn record(a: &App, game: &str, d: Done, hash: &str) {
    if !hash.is_empty() { put(a, &format!("cloudlast:{game}"), hash) }
    put(a, &format!("cloudconf:{game}"), if d == Done::Conflict { "1" } else { "" });
}

/// Games whose saves are being copied without the app lock. A start of that game, or putting a backup back, waits.
static AWAY: Mutex<Vec<String>> = Mutex::new(Vec::new());
struct Away(String);
impl Away {
    /// None: that game is being copied already.
    fn take(game: &str) -> Option<Away> {
        let mut l = AWAY.lock().unwrap_or_else(|e| e.into_inner());
        if l.iter().any(|g| g == game) { return None }
        l.push(game.to_string());
        Some(Away(game.to_string()))
    }
}
impl Drop for Away { fn drop(&mut self) { AWAY.lock().unwrap_or_else(|e| e.into_inner()).retain(|g| *g != self.0) } }
pub fn copying(game: &str) -> bool { AWAY.lock().unwrap_or_else(|e| e.into_inner()).iter().any(|g| g == game) }

/// The app lock, once nothing copies this game's saves any more. While it is held no new copy of them starts.
pub fn lock_settled<'a>(app: &'a Mutex<App>, game: &str) -> Result<std::sync::MutexGuard<'a, App>, String> {
    loop {
        let a = app.lock().map_err(err)?;
        if !copying(game) { return Ok(a) }
        drop(a);
        std::thread::sleep(std::time::Duration::from_millis(60));
    }
}

/// Whether the sync nobody asked for by hand may run, and whose saves are in the folder.
fn quiet_plan(a: &App, c: &Ctx) -> Option<Option<i64>> {
    if c.verdict != "ok" || !c.cloud_on { return None }
    if c.sync.is_none() {
        if !setting(a, "cloud_dir").trim().is_empty() { tell(a, &c.game, "folder") }
        return None;
    }
    let h = holder(a, c).ok()?;
    let cloud_of = setting(a, &format!("cloudowner:{}", c.game)).parse::<i64>().ok();
    may_sync(h, cloud_of, &players(a)).then_some(h)
}

fn quiet_done(a: &App, c: &Ctx, h: Option<i64>, res: Result<(Done, String), String>) {
    match res {
        Ok((d, hash)) => {
            record(a, &c.game, d, &hash);
            if let Some(h) = h { if d != Done::Nothing { put(a, &format!("cloudowner:{}", c.game), &h.to_string()) } }
            if d == Done::Conflict { tell(a, &c.game, "conflict") }
        }
        Err(e) => {
            eprintln!("cloud saves of {} not synced: {e}", c.game);
            tell(a, &c.game, if e.contains("not complete yet") { "incomplete" } else { "failed" });
        }
    }
}

/// The sync before a start: the game waits for it, so it runs under the app lock.
fn sync_quietly(a: &App, c: &Ctx, profile: i64) {
    let Some(h) = quiet_plan(a, c) else { return };
    quiet_done(a, c, h, sync_core(c, h.unwrap_or(profile), None));
}

/// Before a start, once this player's saves are in place: a backup (when on), and the newer cloud copy when there is one.
pub fn on_launch(a: &App, game: &str, profile: i64) {
    let Some(c) = ctx(a, game) else { return };
    if c.verdict != "ok" { return }
    if setting(a, "autosave") != "off" {
        let (files, bytes) = folder_stats(&c.folder);
        let sw = swap(&c);
        let id = GameId(game.to_string());
        // filed under whoever's saves these are
        let whose = ProfileId(holder(a, &c).ok().flatten().unwrap_or(profile));
        let newest_backup = sw.backups(&id, &whose).last().and_then(|b| SaveSwap::backup_time_ms(b)).unwrap_or(0);
        if files > 0 && bytes <= AUTO_MAX && newest_ms(&c.folder) > newest_backup {
            if let Err(e) = sw.backup_now(&id, &whose, &c.folder) { eprintln!("backup of {game} saves not made: {e}") }
        }
    }
    sync_quietly(a, &c, profile);
}

/// After the game ended: this PC's newer saves go to the cloud folder. Called with the app lock held; the copy
/// itself runs beside the app, which would otherwise stand still for as long as large saves take.
pub fn on_end(a: &App, game: &str, profile: i64) {
    let Some(job) = prepare(a, game, profile) else { return };
    let Some(h) = APP.get().cloned() else { return };
    std::thread::spawn(move || job.run(&h.state::<Mutex<App>>()));
}

struct Job { c: Ctx, holder: Option<i64>, profile: i64, away: Away }
fn prepare(a: &App, game: &str, profile: i64) -> Option<Job> {
    let c = ctx(a, game)?;
    let holder = quiet_plan(a, &c)?;
    Some(Job { away: Away::take(game)?, c, holder, profile })
}
impl Job {
    fn run(self, app: &Mutex<App>) {
        let res = sync_core(&self.c, self.holder.unwrap_or(self.profile), None);
        if let Ok(a) = app.lock() { quiet_done(&a, &self.c, self.holder, res) }
        drop(self.away);
    }
}

/// Whether the game runs, also when it was not started from Obsydyn.
fn runs_outside(a: &App, game: &str) -> bool {
    let Some(g) = a.store.get_game(&GameId(game.to_string())).ok().flatten() else { return false };
    let folders: Vec<(String, PathBuf)> = crate::game_watch_folders(&g).into_iter().map(|f| (game.to_string(), f)).collect();
    !folders.is_empty() && !obsydyn_core::run::Scanner::default().running(&folders).is_empty()
}

/// Every ten minutes, games with the cloud switched on are synced while they are not running.
pub fn start(h: tauri::AppHandle) {
    if let Ok(d) = h.path().app_data_dir() { let _ = ROOT.set(d.join("saves")); }
    let _ = APP.set(h.clone());
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(90));
        loop {
            let st = h.state::<Mutex<App>>();
            let todo: Vec<(String, i64)> = match st.lock() {
                Ok(a) if !setting(&a, "cloud_dir").is_empty() => {
                    let me = a.store.list_profiles().ok().and_then(|p| p.into_iter().find_map(|p| p.id.map(|i| i.0))).unwrap_or(1);
                    a.store.list_games().unwrap_or_default().into_iter().filter(|g| setting(&a, &format!("cloudgame:{}", g.id.0)) == "on" && !running(&a, &g.id.0)).map(|g| (g.id.0, me)).collect()
                }
                _ => Vec::new(),
            };
            for (game, profile) in todo {
                let job = st.lock().ok().and_then(|a| if running(&a, &game) || runs_outside(&a, &game) { None } else { prepare(&a, &game, profile) });
                if let Some(j) = job { j.run(&st) }
            }
            std::thread::sleep(std::time::Duration::from_secs(600));
        }
    });
}

// ---------------------------------------------------------------- what the screens show

#[derive(Serialize)]
pub struct BackupInfo { pub path: String, pub at_ms: u64, pub bytes: u64, pub files: u64 }

#[derive(Serialize, Default)]
pub struct CloudRow {
    pub on: bool,
    /// same | upload | download | conflict | nothing | busy | none (no folder chosen)
    pub plan: String,
    pub cloud_device: String,
    pub cloud_at: u64,
    pub cloud_files: u64,
    pub cloud_bytes: u64,
    pub has_previous: bool,
}

#[derive(Serialize)]
pub struct SaveInfo {
    pub game: String,
    pub folder: Option<String>,
    /// ok | online | anticheat | crack | nosource
    pub verdict: String,
    pub live_files: u64,
    pub live_bytes: u64,
    pub live_ms: u64,
    pub backups: Vec<BackupInfo>,
    pub backup_bytes: u64,
    pub cloud: CloudRow,
}

fn cloud_row(a: &App, c: &Ctx, live: &cs::Print) -> CloudRow {
    let mut r = CloudRow { on: c.cloud_on, plan: "none".into(), ..Default::default() };
    let Some(sync) = &c.sync else { return r };
    let m = cs::read_manifest(sync, &c.game);
    if let Some(m) = &m { r.cloud_device = m.device.clone(); r.cloud_at = m.at_ms; r.cloud_files = m.files; r.cloud_bytes = m.bytes }
    r.has_previous = cs::game_dir(sync, &c.game).join("previous").is_dir();
    r.plan = if running(a, &c.game) { "busy".into() } else {
        match cs::plan(live, m.as_ref(), Some(c.last.as_str()).filter(|l| !l.is_empty())) { Plan::Same => "same", Plan::Upload => "upload", Plan::Download => "download", Plan::Conflict => "conflict", Plan::Nothing => "nothing" }.into()
    };
    r
}

fn info_of(a: &App, game: &str, profile: i64) -> Option<SaveInfo> {
    let g = a.store.get_game(&GameId(game.to_string())).ok().flatten()?;
    let verdict = spielerspiel::verdict(&g).kind;
    let folder = spielerspiel::folder_for(a, &g);
    let root = root()?;
    let sw = SaveSwap::new(&root);
    let mut backups: Vec<BackupInfo> = sw.backups(&GameId(game.to_string()), &ProfileId(profile)).into_iter().map(|p| {
        let (bytes, files) = SaveSwap::backup_size(&p);
        BackupInfo { at_ms: SaveSwap::backup_time_ms(&p).unwrap_or(0), path: p.display().to_string(), bytes, files }
    }).collect();
    backups.reverse();
    let (live_files, live_bytes, live_ms, cloud) = match folder.as_ref().filter(|f| f.is_dir()) {
        Some(f) => {
            let p = cs::fingerprint(f);
            let row = ctx(a, game).map(|c| cloud_row(a, &c, &p)).unwrap_or_default();
            (p.files, p.bytes, p.newest_ms, row)
        }
        None => (0, 0, 0, CloudRow::default()),
    };
    let backup_bytes = backups.iter().map(|b| b.bytes).sum();
    Some(SaveInfo { game: game.to_string(), folder: folder.map(|f| f.display().to_string()), verdict, live_files, live_bytes, live_ms, backups, backup_bytes, cloud })
}

/// One game's saves: where, how big, every backup, and the cloud state.
#[tauri::command(async)]
pub fn savex_info(app: Shared, game: String, profile: i64) -> Option<SaveInfo> {
    let a = app.lock().ok()?;
    info_of(&a, &game, profile)
}

/// The same for many games (the saves overview): only games with a known folder or any backup.
#[tauri::command(async)]
pub fn savex_overview(app: Shared, games: Vec<String>, profile: i64) -> Vec<SaveInfo> {
    let Ok(a) = app.lock() else { return Vec::new() };
    games.iter().filter_map(|g| info_of(&a, g, profile)).filter(|i| i.folder.is_some() || !i.backups.is_empty()).collect()
}

// ---------------------------------------------------------------- backups

fn checked(live: &str) -> Result<PathBuf, String> {
    spielerspiel::safe_folder(Path::new(live))
}

#[tauri::command(async)]
pub fn savex_backup(app: Shared, game: String, profile: i64, live: String) -> Result<(), String> {
    let live = checked(&live)?;
    let (root, keep) = { let a = app.lock().map_err(err)?; (root().ok_or("not ready")?, keep_of(&a)) };
    SaveSwap::new(&root).with_keep(keep).backup_now(&GameId(game), &ProfileId(profile), &live).map_err(err)
}

/// Puts a backup back; the saves as they are now are backed up first (so this can be undone).
#[tauri::command(async)]
pub fn savex_restore(app: Shared, game: String, profile: i64, backup: String, live: String) -> Result<(), String> {
    let live = checked(&live)?;
    let (root, keep) = {
        let a = lock_settled(&app, &game)?;
        if running(&a, &game) { return Err("Close the game first".into()) }
        (root().ok_or("not ready")?, keep_of(&a))
    };
    SaveSwap::new(&root).with_keep(keep).restore(&GameId(game), &ProfileId(profile), Path::new(&backup), &live).map_err(err)
}

#[tauri::command(async)]
pub fn savex_delete(game: String, profile: i64, backup: String) -> Result<(), String> {
    SaveSwap::new(&root().ok_or("not ready")?).delete_backup(&GameId(game), &ProfileId(profile), Path::new(&backup)).map_err(err)
}

/// Deletes the oldest backups of a game until `keep` are left. Returns how many went.
#[tauri::command(async)]
pub fn savex_prune(game: String, profile: i64, keep: usize) -> Result<usize, String> {
    Ok(SaveSwap::new(&root().ok_or("not ready")?).prune(&GameId(game), &ProfileId(profile), keep.max(1)))
}

// ---------------------------------------------------------------- the cloud folder

#[derive(Serialize)]
pub struct CloudInfo { pub dir: String, pub provider: String, pub device: String, pub ok: bool }

#[tauri::command(async)]
pub fn cloudsave_info(app: Shared) -> CloudInfo {
    let dir = app.lock().map(|a| setting(&a, "cloud_dir")).unwrap_or_default();
    let ok = !dir.is_empty() && Path::new(&dir).is_dir();
    CloudInfo { provider: cs::provider_of(Path::new(&dir)).into(), dir, device: device(), ok }
}

/// Sets (or, with an empty text, clears) the sync folder. The folder must exist and take a file.
#[tauri::command(async)]
pub fn cloudsave_set_dir(app: Shared, dir: String) -> Result<CloudInfo, String> {
    let dir = dir.trim().to_string();
    let v = if dir.is_empty() { String::new() } else { cs::check_folder(Path::new(&dir))?.display().to_string() };
    { let a = app.lock().map_err(err)?; put(&a, "cloud_dir", &v); }
    Ok(cloudsave_info(app))
}

/// Syncs one game now. `choice`: None, "mine" or "cloud". Returns same | uploaded | downloaded | conflict | nothing.
#[tauri::command(async)]
pub fn cloudsave_sync(app: Shared, game: String, profile: i64, choice: Option<String>) -> Result<String, String> {
    let c = {
        let a = lock_settled(&app, &game)?;
        if running(&a, &game) { return Err("Close the game first".into()) }
        let c = ctx(&a, &game).ok_or("This game has no save folder yet")?;
        if c.verdict != "ok" { return Err("Obsydyn leaves online and anti-cheat games alone".into()) }
        c
    };
    let h = { let a = app.lock().map_err(err)?; holder(&a, &c).ok().flatten() };
    let (d, hash) = sync_core(&c, h.unwrap_or(profile), choice.as_deref())?;
    let a = app.lock().map_err(err)?;
    record(&a, &game, d, &hash);
    // by hand: the cloud copy follows these saves from now on
    if let Some(h) = h.filter(|h| d != Done::Nothing && players(&a).contains(h)) { put(&a, &format!("cloudowner:{game}"), &h.to_string()) }
    Ok(d.name().into())
}

/// Brings the cloud copy of the last sync's `previous` back (the one a "this PC wins" replaced).
#[tauri::command(async)]
pub fn cloudsave_previous(app: Shared, game: String, profile: i64) -> Result<(), String> {
    let c = {
        let a = app.lock().map_err(err)?;
        if running(&a, &game) { return Err("Close the game first".into()) }
        ctx(&a, &game).ok_or("This game has no save folder yet")?
    };
    let sync = c.sync.clone().ok_or("Choose a cloud folder first")?;
    let prev = cs::game_dir(&sync, &game).join("previous");
    if !prev.is_dir() { return Err("There is no earlier cloud copy".into()) }
    let _one = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    swap(&c).backup_now(&GameId(game.clone()), &ProfileId(profile), &c.folder).map_err(err)?;
    replace_folder(&prev, &c.folder).map_err(err)
}

/// What the save files of a game say, from names, sizes and dates only: nothing is opened. Used for
/// Obsydyn's own achievements.
#[derive(Serialize, Default)]
pub struct Facts { pub files: u64, pub bytes: u64, pub newest_ms: u64, pub oldest_ms: u64, pub backups: usize }

fn oldest_ms(p: &Path) -> u64 {
    let mut n = u64::MAX;
    if let Ok(d) = std::fs::read_dir(p) {
        for e in d.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() { n = n.min(oldest_ms(&e.path())) }
            else if let Some(t) = e.metadata().ok().and_then(|m| m.created().or_else(|_| m.modified()).ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()) { n = n.min(t.as_millis() as u64) }
        }
    }
    n
}

#[tauri::command(async)]
pub fn savex_facts(app: Shared, games: Vec<String>, profile: i64) -> Vec<(String, Facts)> {
    let Ok(a) = app.lock() else { return Vec::new() };
    let Some(root) = root() else { return Vec::new() };
    games.into_iter().filter_map(|id| {
        let g = a.store.get_game(&GameId(id.clone())).ok().flatten()?;
        let f = spielerspiel::folder_for(&a, &g).filter(|f| f.is_dir())?;
        let (files, bytes) = folder_stats(&f);
        let o = oldest_ms(&f);
        let backups = SaveSwap::new(&root).backups(&GameId(id.clone()), &ProfileId(profile)).len();
        (files > 0).then(|| (id, Facts { files, bytes, newest_ms: newest_ms(&f), oldest_ms: if o == u64::MAX { 0 } else { o }, backups }))
    }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn newest_and_oldest_come_from_dates_only() {
        let t = tempfile::tempdir().unwrap();
        assert_eq!(newest_ms(t.path()), 0);
        std::fs::create_dir_all(t.path().join("a")).unwrap();
        std::fs::write(t.path().join("a/x.dat"), "1").unwrap();
        assert!(newest_ms(t.path()) > 0);
        assert!(oldest_ms(t.path()) <= newest_ms(t.path()));
    }

    #[test]
    fn the_cloud_copy_follows_one_player() {
        assert!(may_sync(None, Some(1), &[1, 2]), "saves nobody manages");
        assert!(may_sync(Some(1), None, &[1, 2]));
        assert!(may_sync(Some(1), Some(1), &[1, 2]));
        assert!(!may_sync(Some(2), Some(1), &[1, 2]), "another player's saves stay here");
        assert!(may_sync(Some(2), Some(9), &[1, 2]), "that player is gone");
        assert!(!may_sync(Some(7), None, &[1, 2]), "a guest");
    }

    #[test]
    fn a_problem_is_said_once_a_session() {
        assert!(first_time("t:1", "folder"));
        assert!(!first_time("t:1", "folder"));
        assert!(first_time("t:1", "failed"));
    }

    #[test]
    fn a_wrong_cloud_folder_is_refused() {
        assert!(cs::check_folder(Path::new("/no/such/folder/here")).is_err());
    }

    #[test]
    fn restore_prune_and_delete_keep_the_newest() {
        let (root, live) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let (g, p) = (GameId("g".into()), ProfileId(1));
        let sw = SaveSwap::new(root.path()).with_keep(10);
        for i in 0..4 {
            std::fs::write(live.path().join("s.dat"), format!("v{i}")).unwrap();
            sw.backup_now(&g, &p, live.path()).unwrap();
        }
        assert_eq!(sw.backups(&g, &p).len(), 4);
        let first = sw.backups(&g, &p)[0].clone();
        sw.restore(&g, &p, &first, live.path()).unwrap();
        assert_eq!(std::fs::read_to_string(live.path().join("s.dat")).unwrap(), "v0");
        // the saves from before the restore are in the list now
        assert_eq!(sw.backups(&g, &p).len(), 5);
        assert_eq!(sw.prune(&g, &p, 2), 3);
        assert_eq!(sw.backups(&g, &p).len(), 2);
        let one = sw.backups(&g, &p)[0].clone();
        sw.delete_backup(&g, &p, &one).unwrap();
        assert_eq!(sw.backups(&g, &p).len(), 1);
        assert!(sw.delete_backup(&g, &p, Path::new("/elsewhere")).is_err());
    }
}

// ---- saves of removed profiles ----

/// Game titles for the folder names under the saves root (the folder name where the game is unknown).
pub fn titles(a: &App, folders: &[(String, u64)]) -> Vec<String> {
    let games = a.store.list_games().unwrap_or_default();
    folders.iter().map(|(f, _)| games.iter().find(|g| SaveSwap::folder_name(&g.id) == *f).map(|g| g.title.clone()).unwrap_or_else(|| f.clone())).collect()
}

#[derive(serde::Serialize)]
pub struct Left { profile: i64, /// the name the profile had ("" when not known)
    name: String, games: Vec<String>, bytes: u64 }

/// Saves under this root that belong to no profile any more.
pub fn left(a: &App, root: &Path) -> Vec<Left> {
    let have: Vec<i64> = a.store.list_profiles().map(|p| p.into_iter().filter_map(|p| p.id.map(|i| i.0)).collect()).unwrap_or_default();
    // without the list of profiles nothing counts as left over
    if have.is_empty() { return Vec::new() }
    SaveSwap::new(root).players().into_iter().filter(|(id, _)| !have.contains(id)).map(|(id, games)| Left {
        profile: id,
        name: a.store.get_setting(None, &format!("saves_of:{id}")).ok().flatten().unwrap_or_default(),
        bytes: games.iter().map(|g| g.1).sum(),
        games: titles(a, &games),
    }).collect()
}

/// Removes the left-over saves of one profile number. Never those of a profile that exists.
pub fn remove_left(a: &App, root: &Path, profile: i64) -> Result<(), String> {
    if !left(a, root).iter().any(|l| l.profile == profile) { return Err("missing".into()) }
    SaveSwap::new(root).delete_player(&ProfileId(profile)).map_err(|e| e.to_string())?;
    let _ = a.store.set_setting(None, &format!("saves_of:{profile}"), "");
    Ok(())
}

#[tauri::command(async)]
pub fn saves_left(app: Shared, h: tauri::AppHandle) -> Result<Vec<Left>, String> {
    let root = h.path().app_data_dir().map_err(|e| e.to_string())?.join("saves");
    let a = app.lock().map_err(|e| e.to_string())?;
    Ok(left(&a, &root))
}

#[tauri::command(async)]
pub fn saves_left_remove(app: Shared, h: tauri::AppHandle, profile: i64, pin: Option<String>) -> Result<(), String> {
    let root = h.path().app_data_dir().map_err(|e| e.to_string())?.join("saves");
    let a = app.lock().map_err(|e| e.to_string())?;
    if !crate::familyx::parent_ok(&a, None, pin.as_deref(), true) { return Err("parent".into()) }
    remove_left(&a, &root, profile)
}

#[cfg(test)]
mod left_tests {
    use super::*;
    use obsydyn_core::{store::Store, Game, Profile, Source};

    #[test]
    fn saves_of_a_removed_profile_are_listed_and_only_those_can_be_removed() {
        let t = tempfile::tempdir().unwrap();
        let store = Store::open_memory().unwrap();
        let stays = store.add_profile(&Profile::full("Ada")).unwrap().0;
        let gone = store.add_profile(&Profile::full("Bo")).unwrap().0;
        let g = Game::new(Source::Steam, "1", "Fine Game");
        store.upsert_game(&g).unwrap();
        let folder = t.path().join(SaveSwap::folder_name(&g.id));
        for d in [format!("p{stays}"), format!("p{gone}"), format!("_backups/p{gone}/1")] {
            std::fs::create_dir_all(folder.join(&d)).unwrap();
            std::fs::write(folder.join(&d).join("a.sav"), b"12345").unwrap();
        }
        let a = App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
        assert!(left(&a, t.path()).is_empty());
        a.store.delete_profile(&ProfileId(gone)).unwrap();
        a.store.set_setting(None, &format!("saves_of:{gone}"), "Bo").unwrap();
        let l = left(&a, t.path());
        assert_eq!((l.len(), l[0].profile, l[0].name.as_str(), l[0].bytes, l[0].games.clone()), (1, gone, "Bo", 10, vec!["Fine Game".to_string()]));
        assert!(folder.join(format!("p{gone}/a.sav")).is_file(), "removing the profile keeps them");
        assert!(remove_left(&a, t.path(), stays).is_err());
        remove_left(&a, t.path(), gone).unwrap();
        assert!(left(&a, t.path()).is_empty() && !folder.join(format!("_backups/p{gone}")).exists());
        assert!(folder.join(format!("p{stays}/a.sav")).is_file());
    }

    #[test]
    fn a_start_waits_for_a_copy_of_the_same_game_only() {
        let away = Away::take("game-a").unwrap();
        assert!(Away::take("game-a").is_none() && copying("game-a") && !copying("game-b"));
        let t = std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(50)); drop(away) });
        t.join().unwrap();
        assert!(!copying("game-a"));
    }
}
