//! Every player has their own game: own save game, own language, own name, per single-player game.
//!
//! - Saves: before a game starts the active player's saves are put in the game's save folder; after it
//!   quits they are stored under that player (`obsydyn_core::saves::SaveSwap`: backup first, copy checked,
//!   switched by renaming, the owner kept on disk so a crash never loses a save).
//! - Language: the player's own choice per game (a profile setting `glang:<game>`), else the game's own.
//! - Name: the profile name (or the player's own name for this game, `pname:<game>`) where the game keeps
//!   it in its own settings file; see `playername`. Steam games keep the Steam name.
//! - Never for online or anti-cheat games, never for games with Steam emulator or crack files, never
//!   for a save folder that is a drive, the home folder or a folder shared with other things.
//!   Game memory is never read or written; only files in the save folder.

use crate::{err, App, Shared};
use obsydyn_core::saves::{Owner, SaveSwap};
use obsydyn_core::store::Store;
use obsydyn_core::{Game, GameId, ProfileId, ProfileKind, Source};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

// ---- where Obsydyn keeps the stored saves ----

fn root_cell() -> &'static Mutex<Option<PathBuf>> {
    static R: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();
    R.get_or_init(|| Mutex::new(None))
}

/// Remembered at every start, so the step after a quit (which has no app handle) finds the same folder.
pub fn set_root(root: PathBuf) { if let Ok(mut r) = root_cell().lock() { *r = Some(root) } }
fn root() -> Option<PathBuf> { root_cell().lock().ok().and_then(|r| r.clone()) }

fn setting(a: &App, profile: Option<i64>, k: &str) -> String {
    a.store.get_setting(profile.map(ProfileId).as_ref(), k).ok().flatten().unwrap_or_default()
}

// ---- who is left out, and why ----

/// Titles that only make sense online (their saves live on the publisher's servers).
const ONLINE_TITLES: [&str; 22] = [
    "fortnite", "valorant", "league of legends", "apex legends", "counter-strike", "rainbow six", "warzone", "overwatch", "destiny 2", "dota 2",
    "rocket league", "pubg", "battlegrounds", "genshin", "fall guys", "roblox", "world of warcraft", "final fantasy xiv", "escape from tarkov",
    "the finals", "marvel rivals", "call of duty",
];

/// Known games that ship anti-cheat (Easy Anti-Cheat, BattlEye) even when no file shows it in the folder.
const ANTICHEAT_TITLES: [&str; 14] = [
    "elden ring", "dark souls iii", "armored core vi", "dead by daylight", "back 4 blood", "hunt: showdown", "halo infinite",
    "grand theft auto v", "gta v", "dayz", "sea of thieves", "lost ark", "ark: survival", "paladins",
];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Verdict {
    /// ok | online | anticheat | crack | nosource
    pub kind: String,
    /// one calm English sentence for the screen (empty when ok)
    pub reason: String,
}

fn ok() -> Verdict { Verdict { kind: "ok".into(), reason: String::new() } }
fn no(kind: &str, reason: &str) -> Verdict { Verdict { kind: kind.into(), reason: reason.into() } }

/// Pure part of the decision, so it can be tested: the database's flags, the file names and the title.
pub fn verdict_for(title: &str, exe_name: &str, anticheat: Option<bool>, online: Option<bool>, ac_file: Option<&str>, crack_file: Option<&str>) -> Verdict {
    if crack_file.is_some() { return no("crack", "This game has Steam emulator or crack files. Obsydyn never touches those, so it leaves this game alone.") }
    let low = title.to_lowercase();
    if anticheat == Some(true) || ac_file.is_some() || ANTICHEAT_TITLES.iter().any(|w| low.contains(w)) || crate::filepatch::anticheat_names(exe_name) {
        return no("anticheat", "This game has anti-cheat. Obsydyn stays away from it, so every player keeps the one shared game.");
    }
    let t = title.to_lowercase();
    if online == Some(true) || ONLINE_TITLES.iter().any(|w| t.contains(w)) {
        return no("online", "This game is played online. Its saves live with the game's servers, so Obsydyn leaves it alone.");
    }
    ok()
}

pub fn verdict(g: &Game) -> Verdict {
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    let e = crate::gamelang::lookup(crate::gamelang::db(), &who);
    let folder = crate::game_folder(g);
    let exe = g.exe.as_deref().and_then(|p| p.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let ac = folder.as_deref().and_then(crate::filepatch::anticheat_found);
    let crack = folder.as_deref().and_then(crate::playername::crack_found);
    verdict_for(&g.title, &exe, e.and_then(|e| e.anticheat), e.and_then(|e| e.online), ac.as_deref(), crack.as_deref())
}

// ---- where a game keeps its saves ----

/// A small list of single-player games whose save folder is well known (Windows). `{game}` is the game's folder.
const KNOWN: [(&str, &str); 9] = [
    ("stardew valley", "%APPDATA%/StardewValley/Saves"),
    ("terraria", "%USERPROFILE%/Documents/My Games/Terraria"),
    ("hollow knight", "%USERPROFILE%/AppData/LocalLow/Team Cherry/Hollow Knight"),
    ("undertale", "%LOCALAPPDATA%/UNDERTALE"),
    ("cuphead", "%APPDATA%/Cuphead"),
    ("hades", "%USERPROFILE%/Documents/Saved Games/Hades"),
    ("skyrim special edition", "%USERPROFILE%/Documents/My Games/Skyrim Special Edition/Saves"),
    ("celeste", "{game}/Saves"),
    ("the witcher 3", "%USERPROFILE%/Documents/The Witcher 3/gamesaves"),
];

fn expand(t: &str, game_dir: Option<&Path>, env: &dyn Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let mut s = t.to_string();
    for v in ["APPDATA", "LOCALAPPDATA", "USERPROFILE"] {
        let tag = format!("%{v}%");
        if s.contains(&tag) { s = s.replace(&tag, &env(v)?) }
    }
    if s.contains("{game}") { s = s.replace("{game}", &game_dir?.to_string_lossy()) }
    Some(PathBuf::from(s))
}

/// The same place inside a Windows folder of Proton or Wine (`drive_c/users/<user>/...`), where it exists.
fn in_prefix(t: &str, drive_c: &Path) -> Option<PathBuf> {
    if !t.starts_with('%') { return None }
    let users = std::fs::read_dir(drive_c.join("users")).ok()?;
    users.flatten().map(|u| u.path()).filter(|u| !u.file_name().is_some_and(|n| n.eq_ignore_ascii_case("public"))).find_map(|user| {
        let env = |v: &str| Some(match v { "APPDATA" => user.join("AppData/Roaming"), "LOCALAPPDATA" => user.join("AppData/Local"), _ => user.clone() }.to_string_lossy().into_owned());
        expand(t, None, &env).filter(|p| p.is_dir())
    })
}

/// Linux: the Windows folders this game may run in: Steam's compatdata, Obsydyn's own, and Heroic's, Lutris' or Bottles'.
fn prefixes(g: &Game, game_dir: Option<&Path>) -> Vec<PathBuf> {
    let mut all: Vec<PathBuf> = Vec::new();
    if let Some(id) = g.native_id.as_deref().filter(|_| g.source == Source::Steam) {
        all.extend(crate::tricks::steam_compat(&crate::sources::steam_libraries(), id).map(|c| c.join("pfx/drive_c")));
    }
    if let Some(r) = root() {
        let own = crate::umu::prefix_dir(&r.join("prefixes"), &g.id.0);
        all.extend([own.join("pfx/drive_c"), own.join("drive_c")]);
    }
    all.extend(crate::sprachename::prefixes_for(&g.title, game_dir, &crate::sources::home()));
    all
}

/// The recomp port's own save folder: `Output` next to its program (one folder per user inside).
pub fn recomp_output(g: &Game) -> Option<PathBuf> {
    if g.source != Source::Recomp { return None }
    let p = g.exe.as_deref()?.parent()?.join("Output");
    p.is_dir().then_some(p)
}

/// Where Obsydyn thinks the saves are (not the folder the person chose): recomp ports, Minecraft Java, the small list.
pub fn guess(g: &Game) -> Option<PathBuf> {
    if let Some(p) = recomp_output(g) { return Some(p) }
    if g.id.0.starts_with("minecraft:java") || g.id.0 == "native:minecraft-java" {
        let p = crate::sources::home().join(".minecraft").join("saves");
        return p.is_dir().then_some(p);
    }
    let t = g.title.to_lowercase();
    let game_dir = crate::game_folder(g);
    let known = || KNOWN.iter().filter(|(w, _)| t == *w || (t.starts_with(w) && !t.contains("silksong") && !t.contains("2")));
    let env = |v: &str| std::env::var(v).ok();
    let here = known().filter_map(|(_, path)| expand(path, game_dir.as_deref(), &env)).find(|p| p.is_dir());
    if here.is_some() || cfg!(windows) || known().next().is_none() { return here }
    let all = prefixes(g, game_dir.as_deref());
    known().find_map(|(_, path)| all.iter().find_map(|c| in_prefix(path, c)))
}

/// A save folder that is safe to swap: it exists, it is not shared with other things, and it is not
/// inside a Steam emulator or crack folder.
pub fn safe_folder(p: &Path) -> Result<PathBuf, String> {
    let p = PathBuf::from(p.to_string_lossy().trim().trim_matches('"'));
    if !p.is_dir() { return Err("That save folder does not exist".into()) }
    if p.components().count() < 3 { return Err("That is a whole drive, not a save folder".into()) }
    if p.components().any(|c| crate::playername::crack_name(&c.as_os_str().to_string_lossy())) { return Err("Obsydyn never touches Steam emulator or crack folders".into()) }
    crate::relocate::game_folder(&p.join("x"))?;
    Ok(p)
}

/// The save folder in use for a game: the one the person chose, else the guess.
pub fn folder_for(a: &App, g: &Game) -> Option<PathBuf> {
    let own = setting(a, None, &format!("savedir:{}", g.id.0));
    if !own.trim().is_empty() { return Some(PathBuf::from(own.trim())) }
    guess(g)
}

/// The person's switch for this game: on unless switched off.
pub fn enabled(a: &App, game: &str) -> bool { setting(a, None, &format!("ownsave:{game}")) != "off" }

fn players(a: &App) -> Vec<(i64, String)> {
    a.store.list_profiles().unwrap_or_default().into_iter()
        .filter(|p| !matches!(p.kind, ProfileKind::Guest { .. }))
        .filter_map(|p| p.id.map(|i| (i.0, p.name))).collect()
}

/// Who played this game most (the first run: the saves already there are theirs).
fn most_played(a: &App, game: &str) -> Option<i64> {
    players(a).into_iter().map(|(id, _)| (a.store.play_time(&ProfileId(id), &GameId(game.to_string())).unwrap_or(0), id)).filter(|(t, _)| *t > 0).max().map(|(_, id)| id)
}

// ---- the steps around a start and a quit ----

/// Everything about the game that decides whether saves are swapped. None: leave this game alone.
fn plan(a: &App, game: &str) -> Option<(Game, PathBuf, SaveSwap)> {
    if !enabled(a, game) { return None }
    let g = a.store.get_game(&GameId(game.to_string())).ok().flatten()?;
    if verdict(&g).kind != "ok" { return None }
    let folder = safe_folder(&folder_for(a, &g)?).ok()?;
    Some((g, folder, SaveSwap::new(&root()?.join("saves"))))
}

/// Games whose question was answered with "Not now": their next start leaves the save folder exactly as it is.
static LATER: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn waiting(game: &str) -> bool { LATER.lock().map(|l| l.iter().any(|g| g == game)).unwrap_or(false) }

/// Which player got the saves that were on this PC before (so the choice can be shown and changed later).
fn chosen_key(game: &str) -> String { format!("saveowner:{game}") }

fn chosen(a: &App, game: &str) -> Option<i64> {
    let id: i64 = setting(a, None, &chosen_key(game)).parse().ok()?;
    players(a).iter().any(|p| p.0 == id).then_some(id)
}

/// Another player only counts as the owner when they clearly played more: over a quarter more than the player signed in.
fn clearly_more(mine: u64, other: u64) -> bool { other > mine + mine / 4 }

/// Unclaimed saves go to the player signed in, without a question, unless another player clearly played this game
/// more. Returns that player's name when the saves were taken (a backup is made first; nothing is deleted).
pub fn claim(a: &App, game: &str, profile: i64) -> Option<String> {
    if !needs_owner(a, game) { return None }
    let real = players(a);
    let name = real.iter().find(|p| p.0 == profile)?.1.clone(); // a guest never takes saves over
    let id = GameId(game.to_string());
    let time = |p: i64| a.store.play_time(&ProfileId(p), &id).unwrap_or(0);
    let other = real.iter().filter(|p| p.0 != profile).map(|p| time(p.0)).max().unwrap_or(0);
    if clearly_more(time(profile), other) { return None }
    let (_, folder, swap) = plan(a, game)?;
    if let Err(e) = swap.adopt(&id, &ProfileId(profile), &folder) { eprintln!("saves of {game} not taken over: {e}"); return None }
    let _ = a.store.set_setting(None, &chosen_key(game), &profile.to_string());
    Some(name)
}

/// "Not now": the game starts with the saves as they are; the question comes again another time.
#[tauri::command]
pub fn players_later(game: String) {
    if let Ok(mut l) = LATER.lock() { if !l.contains(&game) { l.push(game) } }
}

/// True when the saves in the folder are unmanaged, several players exist, and nobody said whose they are yet.
pub fn needs_owner(a: &App, game: &str) -> bool {
    if waiting(game) { return false }
    let Some((_, folder, swap)) = plan(a, game) else { return false };
    swap.owner(&GameId(game.to_string())) == Owner::Nobody && players(a).len() > 1 && std::fs::read_dir(&folder).map(|mut d| d.next().is_some()).unwrap_or(false)
}

/// Whether the game runs right now with the saves of another player in its folder.
pub fn in_use_by_other(a: &App, game: &str, profile: i64) -> bool {
    let Some((g, _, swap)) = plan(a, game) else { return false };
    if matches!(swap.owner(&g.id), Owner::Nobody) || swap.owner(&g.id) == Owner::Player(profile) { return false }
    let folders: Vec<(String, PathBuf)> = crate::game_watch_folders(&g).into_iter().map(|f| (game.to_string(), f)).collect();
    !folders.is_empty() && !obsydyn_core::run::Scanner::default().running(&folders).is_empty()
}

/// Before a start: puts the player's saves in place. Never fatal for the start itself; says why when it did not swap.
pub fn before_start(a: &App, game: &str, profile: i64) -> Result<(), String> {
    let Some((_, folder, swap)) = plan(a, game) else { return Ok(()) };
    // "Not now" was the answer for this start: nobody takes the unclaimed saves, the folder stays as it is
    if waiting(game) {
        if let Ok(mut l) = LATER.lock() { l.retain(|g| g != game) }
        if swap.owner(&GameId(game.to_string())) == Owner::Nobody { return Ok(()) }
    }
    let real = players(a);
    // a guest never takes over saves nobody manages yet: they stay with a real player
    let holder = if real.iter().any(|p| p.0 == profile) { None } else { most_played(a, game).or_else(|| real.first().map(|p| p.0)) };
    let placed = put_in_place(&swap, &GameId(game.to_string()), profile, holder, &folder);
    // a deleted guest's saves may just have left the game folder
    if let Some(r) = root() { sweep_guests(&a.store, &r.join("saves"), &running(a)); }
    placed
}

/// Deleted guests whose save copies are not all gone yet (profile numbers, never used again).
const GONE: &str = "guest_saves_gone";

fn gone(store: &Store) -> Vec<i64> {
    store.get_setting(None, GONE).ok().flatten().unwrap_or_default().split(',').filter_map(|v| v.parse().ok()).collect()
}

pub fn running(a: &App) -> Vec<String> { a.runs.keys().map(|g| SaveSwap::folder_name(&GameId(g.clone()))).collect() }

/// Call while the guests still exist: afterwards nothing says whose numbers they were.
pub fn mark_guests(store: &Store, ids: &[i64]) {
    let mut all = gone(store);
    all.extend(ids.iter().filter(|i| !all.contains(i)).copied().collect::<Vec<_>>());
    let _ = store.set_setting(None, GONE, &all.iter().map(i64::to_string).collect::<Vec<_>>().join(","));
}

/// Removes what can be removed now; the rest stays on the list. A number that still has a profile is skipped.
pub fn sweep_guests(store: &Store, saves: &Path, busy: &[String]) {
    let ids = gone(store);
    if ids.is_empty() { return }
    let Ok(profiles) = store.list_profiles() else { return };
    let swap = SaveSwap::new(saves);
    let left: Vec<String> = ids.into_iter()
        .filter(|id| !profiles.iter().any(|p| p.id == Some(ProfileId(*id))))
        .filter(|id| !swap.purge_guest(&ProfileId(*id), &|f| busy.iter().any(|b| b == f)))
        .map(|id| id.to_string()).collect();
    let _ = store.set_setting(None, GONE, &left.join(","));
}

/// Temporary guests end with Obsydyn: their profiles, and then the save copies made for them.
pub fn purge_temporary(store: &Store, data: &Path, busy: &[String]) -> obsydyn_core::Result<usize> {
    let temporary: Vec<i64> = store.list_profiles()?.into_iter().filter(|p| p.kind == ProfileKind::Guest { temporary: true }).filter_map(|p| p.id.map(|i| i.0)).collect();
    mark_guests(store, &temporary);
    // and their own screensaver pictures
    for id in &temporary { let _ = std::fs::remove_dir_all(data.join("pictures").join(id.to_string())); }
    let n = store.purge_temporary_guests()?;
    sweep_guests(store, &data.join("saves"), busy);
    Ok(n)
}

fn put_in_place(swap: &SaveSwap, game: &GameId, profile: i64, holder: Option<i64>, folder: &Path) -> Result<(), String> {
    if let Some(h) = holder {
        if swap.owner(game) == Owner::Nobody { swap.switch_to(game, &ProfileId(h), folder).map_err(err)?; }
    }
    swap.switch_to(game, &ProfileId(profile), folder).map_err(err)
}

/// After the game ended: the player's saves go back under that player.
pub fn after_end(a: &App, game: &str, profile: i64) {
    let Some((_, folder, swap)) = plan(a, game) else { return };
    if let Err(e) = swap.finish(&GameId(game.to_string()), &ProfileId(profile), &folder) { eprintln!("saves of {game} not stored: {e}") }
    if let Some(r) = root() { sweep_guests(&a.store, &r.join("saves"), &running(a)); }
}

/// The step before a start for a Steam game's own language: only while Steam is closed (it rewrites the file otherwise).
pub fn steam_language(a: &App, g: &Game, profile: i64) {
    let own = setting(a, Some(profile), &format!("glang:{}", g.id.0));
    let choice = if own.is_empty() { setting(a, Some(profile), "glang_all") } else { own };
    if choice.is_empty() || choice == "off" || choice == "follow" { return }
    let manifest = g.native_id.as_deref().and_then(|id| crate::steamlang::manifest_in(&crate::sources::steam_libraries(), id));
    let set = || crate::steamlang::set_quietly(g, &choice);
    let done = match &manifest { Some(m) => crate::zurueck::around(a, &g.id.0, m, set), None => set() };
    match done { Ok(_) => {}, Err(e) => eprintln!("Steam language for {} left alone: {e}", g.title) }
}

// ---- the game page ----

#[derive(Serialize)]
pub struct PlayerRow {
    pub id: i64,
    pub name: String,
    /// the player's own language choice ("" = the game's setting), the code that applies, the player's own name for this game
    pub lang: String,
    pub effective: Option<String>,
    pub nick: String,
    /// the name used when there is none for this game: their name for all games, else the profile name
    pub default_name: String,
    pub backups: usize,
    pub has_saves: bool,
    pub owns_live: bool,
}

#[derive(Serialize)]
pub struct PlayersInfo {
    pub verdict: Verdict,
    pub enabled: bool,
    pub folder: Option<String>,
    pub own_folder: bool,
    pub needs_owner: bool,
    pub suggested_owner: Option<i64>,
    /// the player the saves already on this PC were given to (none while nobody has them)
    pub saves_of: Option<i64>,
    /// ok | account | emulator | config | none, who keeps the name, and the sentence for it
    pub name_kind: String,
    pub name_who: String,
    pub name_sentence: String,
    pub steam: bool,
    pub lang_method: String,
    pub languages: Vec<crate::gamelang::Lang>,
    pub players: Vec<PlayerRow>,
}

#[tauri::command(async)]
pub fn players_info(app: Shared, h: tauri::AppHandle, id: String) -> Result<PlayersInfo, String> {
    use tauri::Manager;
    // disk scan before the lock
    let found = crate::gamelang::look_id(&app, &id);
    let a = app.lock().map_err(err)?;
    if let Ok(d) = h.path().app_data_dir() { set_root(d) }
    let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
    let v = verdict(&g);
    let folder = folder_for(&a, &g);
    let gid = GameId(id.clone());
    let swap = root().map(|r| SaveSwap::new(&r.join("saves")));
    let owner = swap.as_ref().map(|s| s.owner(&gid)).unwrap_or(Owner::Nobody);
    let li = crate::gamelang::info_for(&a, &g, found.as_ref());
    let ni = crate::playername::info_for(&a, &g, players(&a).first().map(|p| p.0).unwrap_or(0));
    let holders = swap.as_ref().map(|s| s.holders(&gid)).unwrap_or_default();
    let rows = players(&a).into_iter().map(|(pid, name)| {
        let lang = setting(&a, Some(pid), &format!("glang:{id}"));
        let effective = crate::gamelang::code_for_profile(&a, &id, pid);
        let all = setting(&a, Some(pid), "pname");
        let default_name = if all.trim().is_empty() { name.clone() } else { all.trim().to_string() };
        PlayerRow {
            id: pid, name, default_name, lang, effective,
            nick: setting(&a, Some(pid), &format!("pname:{id}")),
            backups: swap.as_ref().map(|s| s.backups(&gid, &ProfileId(pid)).len()).unwrap_or(0),
            has_saves: holders.contains(&pid),
            owns_live: owner == Owner::Player(pid),
        }
    }).collect::<Vec<_>>();
    let ask = v.kind == "ok" && folder.is_some() && enabled(&a, &id) && needs_owner_with(&a, &id, &swap, folder.as_deref());
    Ok(PlayersInfo {
        verdict: v,
        enabled: enabled(&a, &id),
        own_folder: !setting(&a, None, &format!("savedir:{id}")).trim().is_empty(),
        folder: folder.map(|f| f.display().to_string()),
        needs_owner: ask,
        suggested_owner: most_played(&a, &id).or_else(|| players(&a).first().map(|p| p.0)),
        saves_of: chosen(&a, &id).or(match owner { Owner::Player(p) => Some(p), _ => None }),
        name_kind: ni.kind, name_who: ni.who, name_sentence: ni.sentence,
        steam: g.source == Source::Steam,
        lang_method: li.method, languages: li.languages,
        players: rows,
    })
}

fn needs_owner_with(a: &App, game: &str, swap: &Option<SaveSwap>, folder: Option<&Path>) -> bool {
    let (Some(s), Some(f)) = (swap, folder) else { return false };
    s.owner(&GameId(game.to_string())) == Owner::Nobody && players(a).len() > 1 && std::fs::read_dir(f).map(|mut d| d.next().is_some()).unwrap_or(false)
}

/// Says whose the saves in the folder are (the first-run question, or a later change of that answer).
/// They are copied under that player, checked; whoever had them keeps a copy.
#[tauri::command(async)]
pub fn players_adopt(app: Shared, h: tauri::AppHandle, game: String, profile: i64) -> Result<(), String> {
    use tauri::Manager;
    let a = app.lock().map_err(err)?;
    if a.runs.contains_key(&game) { return Err("Close the game first".into()) }
    set_root(h.path().app_data_dir().map_err(err)?);
    let Some((_, folder, swap)) = plan(&a, &game) else { return Err("Obsydyn does not manage this game's saves".into()) };
    let gid = GameId(game.clone());
    let to = ProfileId(profile);
    let had = chosen(&a, &game).or(match swap.owner(&gid) { Owner::Player(p) => Some(p), _ => None });
    match had {
        Some(from) if swap.owner(&gid) != Owner::Nobody => swap.hand_over(&gid, &ProfileId(from), &to, &folder),
        _ => swap.adopt(&gid, &to, &folder),
    }.map_err(err)?;
    a.store.set_setting(None, &chosen_key(&game), &profile.to_string()).map_err(err)
}

/// Puts one of a player's backups back. When the folder belongs to another player right now, only the player's
/// stored saves change. The saves as they are now are backed up first.
#[tauri::command(async)]
pub fn players_restore(app: Shared, h: tauri::AppHandle, game: String, profile: i64, backup: String) -> Result<(), String> {
    use tauri::Manager;
    let a = app.lock().map_err(err)?;
    if a.runs.contains_key(&game) { return Err("Close the game first".into()) }
    set_root(h.path().app_data_dir().map_err(err)?);
    let Some((_, folder, swap)) = plan(&a, &game) else { return Err("Obsydyn does not manage this game's saves".into()) };
    let gid = GameId(game);
    let p = ProfileId(profile);
    if swap.owner(&gid) == Owner::Player(profile) { swap.restore(&gid, &p, Path::new(&backup), &folder).map_err(err) } else { swap.restore_stored(&gid, &p, Path::new(&backup)).map_err(err) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deleted_guests_lose_their_copies_and_players_keep_theirs() {
        let t = tempfile::tempdir().unwrap();
        let store = Store::open(&t.path().join("obsydyn.db")).unwrap();
        let ada = store.add_profile(&obsydyn_core::Profile::full("Ada")).unwrap().0;
        let guest = store.add_profile(&obsydyn_core::Profile::guest("Lu")).unwrap().0;
        let dir = |id: i64| t.path().join(format!("saves/g/p{id}"));
        for id in [ada, guest] { std::fs::create_dir_all(dir(id)).unwrap(); std::fs::write(dir(id).join("s"), b"x").unwrap(); }
        // a number that still has a profile is never purged, whatever the list says
        mark_guests(&store, &[ada]);
        sweep_guests(&store, &t.path().join("saves"), &[]);
        assert!(dir(ada).exists() && gone(&store).is_empty());
        assert_eq!(purge_temporary(&store, t.path(), &["g".into()]).unwrap(), 1);
        assert!(dir(guest).exists() && gone(&store) == [guest], "waits while the game runs");
        sweep_guests(&store, &t.path().join("saves"), &[]);
        assert!(!dir(guest).exists() && dir(ada).exists() && gone(&store).is_empty());
    }

    #[test]
    fn saves_are_found_inside_a_proton_prefix() {
        let t = tempfile::tempdir().unwrap();
        let c = t.path().join("compatdata/1145360/pfx/drive_c");
        let saves = c.join("users/steamuser/Documents/Saved Games/Hades");
        std::fs::create_dir_all(&saves).unwrap();
        std::fs::create_dir_all(c.join("users/Public")).unwrap();
        assert_eq!(in_prefix("%USERPROFILE%/Documents/Saved Games/Hades", &c).map(|p| p.canonicalize().unwrap()), Some(saves.canonicalize().unwrap()));
        assert_eq!(in_prefix("%APPDATA%/Cuphead", &c), None);
        assert_eq!(in_prefix("{game}/Saves", &c), None);
    }

    #[test]
    fn only_a_clearly_higher_play_time_asks() {
        assert!(!clearly_more(0, 0), "nobody has played: the player signed in");
        assert!(!clearly_more(600, 600) && !clearly_more(600, 750), "about the same is not clearly more");
        assert!(!clearly_more(3600, 60), "the player signed in has the most");
        assert!(clearly_more(600, 751) && clearly_more(0, 60));
    }

    #[test]
    fn a_guest_starts_empty_and_never_takes_the_players_saves() {
        let t = tempfile::tempdir().unwrap();
        let (live, swap, game) = (t.path().join("live"), SaveSwap::new(&t.path().join("saves")), GameId("g".into()));
        std::fs::create_dir_all(&live).unwrap();
        std::fs::write(live.join("a.sav"), b"ada").unwrap();
        // the guest is the first to start it through Obsydyn
        put_in_place(&swap, &game, 9, Some(1), &live).unwrap();
        assert!(!live.join("a.sav").exists(), "the guest sees an empty game");
        std::fs::create_dir_all(&live).unwrap();
        std::fs::write(live.join("a.sav"), b"guest").unwrap();
        swap.finish(&game, &ProfileId(9), &live).unwrap();
        put_in_place(&swap, &game, 1, None, &live).unwrap();
        assert_eq!(std::fs::read(live.join("a.sav")).unwrap(), b"ada");
    }

    #[test]
    fn online_and_anticheat_games_are_left_out_with_a_reason() {
        assert_eq!(verdict_for("Celeste", "Celeste.exe", None, None, None, None).kind, "ok");
        assert_eq!(verdict_for("Some Shooter", "game.exe", Some(true), None, None, None).kind, "anticheat");
        assert_eq!(verdict_for("Some Shooter", "game.exe", None, None, Some("EasyAntiCheat"), None).kind, "anticheat");
        assert_eq!(verdict_for("Some Shooter", "BEService.exe", None, None, None, None).kind, "anticheat");
        assert_eq!(verdict_for("ELDEN RING", "eldenring.exe", None, None, None, None).kind, "anticheat");
        assert_eq!(verdict_for("Unknown Game", "game.exe", None, None, Some("BattlEye"), None).kind, "anticheat");
        assert_eq!(verdict_for("Unknown Game", "game.exe", None, None, Some("EasyAntiCheat_EOS"), None).kind, "anticheat");
        assert_eq!(verdict_for("Fortnite", "fn.exe", None, None, None, None).kind, "online");
        assert_eq!(verdict_for("Odd Game", "odd.exe", None, Some(true), None, None).kind, "online");
        assert_eq!(verdict_for("Game", "g.exe", None, None, None, Some("steam_emu.ini")).kind, "crack");
        assert!(!verdict_for("Fortnite", "fn.exe", None, None, None, None).reason.is_empty());
    }

    #[test]
    fn a_game_folder_with_easy_anti_cheat_or_battleye_is_excluded() {
        for (dir, file) in [("EasyAntiCheat", "x.dll"), ("BattlEye", "BEClient.dll"), ("Engine", "EasyAntiCheat_EOS_Setup.exe")] {
            let t = tempfile::tempdir().unwrap();
            std::fs::create_dir_all(t.path().join(dir)).unwrap();
            std::fs::write(t.path().join(dir).join(file), "x").unwrap();
            let found = crate::filepatch::anticheat_found(t.path());
            assert!(found.is_some(), "{dir}");
            assert_eq!(verdict_for("Some Unknown Game", "game.exe", None, None, found.as_deref(), None).kind, "anticheat");
        }
    }

    #[test]
    fn save_folders_that_are_unsafe_are_refused() {
        let t = tempfile::tempdir().unwrap();
        assert!(safe_folder(&t.path().join("missing")).is_err());
        let emu = t.path().join("game").join("steam_settings");
        std::fs::create_dir_all(&emu).unwrap();
        assert!(safe_folder(&emu).is_err());
        let fine = t.path().join("game").join("Saves");
        std::fs::create_dir_all(&fine).unwrap();
        assert!(safe_folder(&fine).is_ok());
        assert!(safe_folder(Path::new(if cfg!(windows) { "C:\\" } else { "/" })).is_err());
    }

    #[test]
    fn recomp_ports_keep_their_saves_in_output_next_to_the_program() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("playroomnative");
        std::fs::create_dir_all(dir.join("Output").join("player")).unwrap();
        let mut g = Game::new(Source::Recomp, "playroom", "Astro's Playroom");
        g.exe = Some(dir.join("PlayroomNative.exe"));
        assert_eq!(recomp_output(&g), Some(dir.join("Output")));
        assert_eq!(guess(&g), Some(dir.join("Output")));
        g.source = Source::Steam;
        assert_eq!(recomp_output(&g), None);
    }

    #[test]
    fn a_players_swap_through_the_game_folder_keeps_two_players_apart() {
        let t = tempfile::tempdir().unwrap();
        let live = t.path().join("game").join("Output");
        std::fs::create_dir_all(live.join("user")).unwrap();
        std::fs::write(live.join("user").join("save.bin"), "one").unwrap();
        let swap = SaveSwap::new(&t.path().join("saves"));
        let g = GameId("recomp:playroom".into());
        let (a, b) = (ProfileId(1), ProfileId(2));
        swap.adopt(&g, &a, &live).unwrap();
        swap.switch_to(&g, &b, &live).unwrap();
        assert!(std::fs::read_dir(&live).unwrap().next().is_none());
        std::fs::create_dir_all(live.join("user")).unwrap();
        std::fs::write(live.join("user").join("save.bin"), "two").unwrap();
        swap.finish(&g, &b, &live).unwrap();
        swap.switch_to(&g, &a, &live).unwrap();
        assert_eq!(std::fs::read_to_string(live.join("user").join("save.bin")).unwrap(), "one");
    }

    fn app_with(game: &Game) -> App {
        let store = obsydyn_core::store::Store::open_memory().unwrap();
        store.add_profile(&obsydyn_core::Profile::full("Ben")).unwrap();
        store.add_profile(&obsydyn_core::Profile::full("Leo")).unwrap();
        store.upsert_game(game).unwrap();
        App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 }
    }

    #[test]
    fn each_player_has_their_own_language_and_name_for_a_game() {
        let mut g = Game::new(Source::Recomp, "lang", "Lang Game");
        g.installed = true;
        let a = app_with(&g);
        let ps = players(&a);
        let (ben, leo) = (ps[0].0, ps[1].0);
        a.store.set_setting(None, "lang", "en").unwrap();
        // nobody chose: Obsydyn's language
        assert_eq!(crate::gamelang::code_for_profile(&a, &g.id.0, ben).as_deref(), Some("en"));
        // the game's own choice applies to every player ...
        a.store.set_setting(None, &format!("glang:{}", g.id.0), "fr").unwrap();
        assert_eq!(crate::gamelang::code_for_profile(&a, &g.id.0, leo).as_deref(), Some("fr"));
        // ... until a player has their own
        a.store.set_setting(Some(&ProfileId(ben)), &format!("glang:{}", g.id.0), "de").unwrap();
        assert_eq!(crate::gamelang::code_for_profile(&a, &g.id.0, ben).as_deref(), Some("de"));
        assert_eq!(crate::gamelang::code_for_profile(&a, &g.id.0, leo).as_deref(), Some("fr"));
        a.store.set_setting(Some(&ProfileId(leo)), &format!("glang:{}", g.id.0), "off").unwrap();
        assert_eq!(crate::gamelang::code_for_profile(&a, &g.id.0, leo), None);
        // names: the profile name, or the player's own name for this game
        assert_eq!(crate::playername::name_for(&a, ben, &g.id.0).as_deref(), Some("Ben"));
        a.store.set_setting(Some(&ProfileId(ben)), &format!("pname:{}", g.id.0), "Benny").unwrap();
        assert_eq!(crate::playername::name_for(&a, ben, &g.id.0).as_deref(), Some("Benny"));
        assert_eq!(crate::playername::name_for(&a, leo, &g.id.0).as_deref(), Some("Leo"));
    }

    #[test]
    fn start_and_quit_swap_the_saves_of_the_active_player() {
        let t = tempfile::tempdir().unwrap();
        let dir = t.path().join("ports").join("astro");
        std::fs::create_dir_all(dir.join("Output").join("user")).unwrap();
        std::fs::write(dir.join("Output").join("user").join("s.bin"), "ben-first").unwrap();
        let mut g = Game::new(Source::Recomp, "astro", "Astro Port");
        g.exe = Some(dir.join("Astro.exe"));
        g.installed = true;
        let a = app_with(&g);
        set_root(t.path().join("data"));
        let ps = players(&a);
        let (ben, leo) = (ps[0].0, ps[1].0);
        let id = g.id.0.clone();
        // the first run asks whose the saves are; the most played player is suggested
        assert!(needs_owner(&a, &id));
        a.store.record_play(&ProfileId(ben), &g.id, 3600).unwrap();
        assert_eq!(most_played(&a, &id), Some(ben));
        SaveSwap::new(&t.path().join("data").join("saves")).adopt(&g.id, &ProfileId(ben), &dir.join("Output")).unwrap();
        assert!(!needs_owner(&a, &id));
        let file = dir.join("Output").join("user").join("s.bin");
        before_start(&a, &id, ben).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "ben-first");
        std::fs::write(&file, "ben-second").unwrap();
        after_end(&a, &id, ben);
        before_start(&a, &id, leo).unwrap();
        assert!(!file.exists());
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "leo-first").unwrap();
        after_end(&a, &id, leo);
        before_start(&a, &id, ben).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "ben-second");
        // switched off for this game: nothing moves
        a.store.set_setting(None, &format!("ownsave:{id}"), "off").unwrap();
        before_start(&a, &id, leo).unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "ben-second");
    }
}
