//! Thin Tauri layer. All rules live in obsydyn-core; this only wires them to the UI.

use obsydyn_adapters::{launch_spec, launch_spec_with};
use obsydyn_core::policy::{can_launch, can_switch_profile, LaunchDecision};
use obsydyn_core::run::{self, RunHandle};
use obsydyn_core::store::Store;
use obsydyn_core::{Game, GameId, Profile, ProfileId};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::sync::Mutex;
use tauri::{Manager, State};

struct Running {
    handle: RunHandle,
    profile: ProfileId,
    /// started the way an earlier play showed it really runs (see `learned:<game>`)
    from_learned: bool,
    /// what was learned during this run is saved
    kept: bool,
    /// the folder the game's windows are looked for in (to bring the game forward)
    dir: Option<std::path::PathBuf>,
    /// the play's row in the store (saved when it began), its start (Unix time) and when it was last written
    row: i64,
    started: i64,
    beat: i64,
    /// it was still starting at the last look: the moment it stops is its start time
    was_starting: bool,
    /// not started here: found running (from Steam, from the desktop). The tracker writes its play
    outside: bool,
}

struct App {
    store: Store,
    runs: HashMap<String, Running>,
    /// plays of games that ran outside Obsydyn's eyes, and what looks for them
    track: obsydyn_core::playtrack::Tracker,
    scanner: run::Scanner,
    watcher: playwatch::Watcher,
    folders: Vec<(String, std::path::PathBuf)>,
    folders_at: i64,
}

type Shared<'a> = State<'a, Mutex<App>>;

/// Bytes as lower case hex, for checksums and random names.
pub(crate) fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }

fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Serialize)]
struct Bootstrap {
    profiles: Vec<Profile>,
    games: Vec<Game>,
    settings: BTreeMap<String, String>,
    platform: &'static str,
}

mod familyx;
mod nosteam;
mod managex;
mod onlinestore;
mod onlinex;
mod onlinepics;
mod callnote;
mod callx;
mod enginex;
mod chatx;
mod handx;
mod socialx;
#[cfg(test)]
mod bridge_test;
mod wrapx;
mod parentrep;
mod reportx;
mod guard;
mod hangdiag;
mod kidtime;
mod timeup;
mod appsx;
mod sources;
mod places;
mod localapi;
mod cloud;
mod icon;
mod artfit;
mod artimg;
mod shots;
mod configs;
mod telemetry;
mod update;
mod wiki;
mod trophies;
mod achx;
mod achlocal;
mod onlineach;
mod epic;
mod savex;
mod pad;
mod padin;
mod padmode;
mod padgame;
mod padfeed;
mod steamover;
mod steampad;
mod gyro;
mod layoutfile;
mod remap;
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
mod linuxpad;
mod addsteam;
mod battery;
mod mic;
mod buttons;
mod inputdet;
mod helper;
mod promptdet;
mod promptcap;
mod promptov;
mod gate;
mod libx;
mod livingroom;
mod wakers;
mod filepatch;
mod upscale;
mod reshade;
mod steamx;
mod steamws;
mod sensors;
mod clip;
mod moments;
mod share;
mod cleanup;
mod clipedit;
mod compat;
mod pictures;
mod wallnet;
mod screenwatch;
mod proton;
mod umu;
mod tricks;
mod tricksplan;
mod gamelang;
mod langfind;
mod playerx;
mod playername;
mod withgame;
mod spielerspiel;
mod sprachename;
mod ingame;
mod zurueck;
mod boottimes;
mod backup;
mod bakkes;
mod driveback;
mod disks;
mod konten_daten;
mod playimport;
mod playwatch;
mod steamlang;
mod relocate;
mod sharedfolder;
mod folderscan;
mod ident;
mod identx;
mod xboxauth;
mod steamacc;
mod gog;
mod pop;
mod ytdlp;
mod toolsetup;
mod extrasx;
mod appupd;
mod storex;
mod dl;
mod igx;
#[cfg(windows)]
mod ghapps;
mod cursor;
mod phone;
mod pics;
mod calib;
pub mod calibos;
mod borderless;
mod linuxdesk;
mod web;
mod ads;
mod startx;
mod perf;
mod storm;
mod modmgr;
mod perfhist;
mod lanparty;
mod handheld;

/// A game the person added by hand (any program, from any launcher).
#[derive(Serialize, serde::Deserialize, Clone)]
struct Custom {
    key: String,
    title: String,
    exe: String,
    #[serde(default)]
    args: String,
}

fn customs(app: &App) -> Vec<Custom> {
    app.store.get_setting(None, "custom_games").ok().flatten().and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default()
}

fn custom_game(c: &Custom) -> Game {
    let mut g = Game::new(obsydyn_core::Source::Native, &format!("custom:{}", c.key), &c.title);
    g.native_id = Some(format!("custom:{}", c.key));
    g.exe = Some(c.exe.clone().into());
    g.args = obsydyn_adapters::split_args(&c.args);
    g
}

/// Progress of a longer task, sent to the screen as `obs-progress`.
#[derive(Serialize, Clone)]
struct Progress<'a> {
    task: &'a str,
    done: usize,
    total: usize,
    label: &'a str,
}

fn progress_to<'a>(h: &'a tauri::AppHandle, task: &'a str) -> impl Fn(usize, usize, &str) + 'a {
    use tauri::Emitter;
    move |done, total, label| { let _ = h.emit("obs-progress", Progress { task, done, total, label }); }
}

/// A cut-short folder search says nothing about what it did not reach: a game found there before stays
/// while its program exists (unless the person said it is not a game).
fn keep_unseen(g: &Game, cut_roots: &[std::path::PathBuf], skip: &std::collections::HashSet<String>) -> bool {
    let Some(key) = g.native_id.as_deref().and_then(|n| n.strip_prefix("folder:")) else { return false };
    !skip.contains(key) && g.exe.as_ref().is_some_and(|e| cut_roots.iter().any(|r| e.starts_with(r)) && e.is_file())
}

/// Saves what a scan found: new and changed games, and which ones are gone.
fn store_scan(app: &App, mut all: Vec<Game>) -> Result<usize, String> {
    all.extend(customs(app).iter().map(custom_game));
    identx::tidy(app, &mut all);
    let existing = app.store.list_games().map_err(err)?;
    let cut: Vec<std::path::PathBuf> = folderscan::last_reports().into_iter().filter(|r| r.truncated || r.deep).map(|r| r.root.into()).collect();
    let skip = folderscan::skip_set();
    app.store.batch(|st| {
        for g in &all {
            st.upsert_game(g)?;
            st.mark_missing(&g.id, false)?;
        }
        for old in &existing {
            if !all.iter().any(|g| g.id == old.id) && !keep_unseen(old, &cut, &skip) { st.mark_missing(&old.id, true)?; }
        }
        Ok(())
    }).map_err(err)?;
    Ok(all.len())
}

/// The local API (obsydynd-lite): "off", "local" or "lan"; the token stays the same between runs.
#[derive(Serialize)]
struct ApiState { mode: String, port: u16, token: String, url: String, /// a child profile exists: a parent's PIN shows and changes this
    guarded: bool, /// a child or guest is signed in
    young: bool }

fn api_token(app: &Shared) -> Result<String, String> {
    let a = app.lock().map_err(err)?;
    if let Some(t) = a.store.get_setting(None, "local_api_token").map_err(err)?.filter(|t| t.len() == 48) { return Ok(t) }
    let t = localapi::new_token();
    a.store.set_setting(None, "local_api_token", &t).map_err(err)?;
    Ok(t)
}

#[tauri::command(async)]
fn api_get(app: Shared, pin: Option<String>) -> Result<ApiState, String> {
    let mut token = api_token(&app)?;
    let (guarded, young) = {
        let a = app.lock().map_err(err)?;
        if !familyx::api_allowed(&a, pin.as_deref()) { token.clear() }
        (familyx::api_guarded(&a), familyx::actor(&a).is_some_and(|p| familyx::is_young(&a, p)))
    };
    Ok(match localapi::info() {
        Some(i) => ApiState { mode: i.mode, port: i.port, token, url: i.url, guarded, young },
        None => ApiState { mode: "off".into(), port: localapi::PORT, token, url: String::new(), guarded, young },
    })
}

#[tauri::command(async)]
fn api_set(app: Shared, h: tauri::AppHandle, mode: String, pin: Option<String>) -> Result<ApiState, String> {
    // turning it off is always allowed
    if mode != "off" && !familyx::api_allowed(&*app.lock().map_err(err)?, pin.as_deref()) { return Err("Wrong PIN".into()) }
    // the mode is kept only when the API really started
    if mode == "off" { localapi::stop() } else { localapi::start(h, mode == "lan", api_token(&app)?)?; }
    app.lock().map_err(err)?.store.set_setting(None, "local_api", &mode).map_err(err)?;
    api_get(app, pin)
}

/// Home Assistant configuration for this PC (the token stays a placeholder).
#[tauri::command(async)]
fn api_ha_config() -> String { localapi::ha_config(&localapi::lan_ip().unwrap_or_else(|| "YOUR_PC_ADDRESS".into()), localapi::PORT) }

#[tauri::command(async)]
fn api_new_token(app: Shared, h: tauri::AppHandle, pin: Option<String>) -> Result<ApiState, String> {
    if !familyx::api_allowed(&*app.lock().map_err(err)?, pin.as_deref()) { return Err("Wrong PIN".into()) }
    let t = localapi::new_token();
    let mode = {
        let a = app.lock().map_err(err)?;
        a.store.set_setting(None, "local_api_token", &t).map_err(err)?;
        a.store.get_setting(None, "local_api").map_err(err)?.unwrap_or_default()
    };
    if localapi::info().is_some() { localapi::start(h, mode == "lan", t)?; }
    api_get(app, pin)
}

/// The interface says which game is being played, for `GET /current`.
/// A QR code (SVG) for an official address, so a phone can open it.
#[tauri::command(async)]
fn qr_for(text: String) -> String { phone::qr_svg_h(&text) }

#[tauri::command(async)]
fn api_current(id: Option<String>, title: Option<String>) { localapi::set_current(id.zip(title)) }

#[tauri::command(async)]
fn bootstrap(app: Shared) -> Result<Bootstrap, String> {
    let a = app.lock().map_err(err)?;
    Ok(Bootstrap {
        profiles: a.store.list_profiles().map_err(err)?,
        games: a.store.list_games().map_err(err)?,
        // the local API's token is handed out by api_get alone
        settings: { let mut s = a.store.all_settings(None).map_err(err)?; s.remove("local_api_token"); s },
        platform: if cfg!(windows) { "windows" } else { "linux" },
    })
}

/// Check this PC: every source, whether it is installed, and whether its games can start.
/// The Heroic folder the person chose, handed to the scan.
fn heroic_dir(a: &App) {
    let d = a.store.get_setting(None, "heroic_dir").ok().flatten().unwrap_or_default();
    if let Ok(mut s) = sources::HEROIC_DIR.lock() { *s = d }
}

/// Heroic as its own source: found or not, which folder, how many games.
#[tauri::command]
async fn heroic_state(app: Shared<'_>) -> Result<sources::HeroicState, String> {
    heroic_dir(&*app.lock().map_err(err)?);
    tauri::async_runtime::spawn_blocking(sources::heroic_state).await.map_err(err)
}

/// Opens Heroic at a game it owns and has not installed: Heroic asks there whether to install it.
#[tauri::command(async)]
fn heroic_install(app: Shared, game: String) -> Result<(), String> {
    let (g, state) = { let a = app.lock().map_err(err)?; heroic_dir(&a); (a.store.get_game(&GameId(game)).map_err(err)?.ok_or("unknown game")?, sources::heroic_state()) };
    let url = g.native_id.as_deref().and_then(|id| obsydyn_adapters::heroic_url(id, false)).ok_or("That is not a Heroic game")?;
    if !state.found { return Err("Heroic is not installed on this PC".into()) }
    cleanup::open(url)
}

#[tauri::command]
async fn analyze(app: Shared<'_>, h: tauri::AppHandle) -> Result<Vec<sources::Check>, String> {
    let extra = { let a = app.lock().map_err(err)?; identx::prime(&a); heroic_dir(&a); a.store.get_setting(None, "scan_roots").map_err(err)?.unwrap_or_default() };
    tauri::async_runtime::spawn_blocking(move || sources::analyze_with(&extra, &progress_to(&h, "analyze"))).await.map_err(err)
}

/// Looks for games everywhere, without holding the app while it looks, so the screen keeps moving
/// and shows how far it is.
#[tauri::command]
async fn scan(app: Shared<'_>, h: tauri::AppHandle) -> Result<Vec<Game>, String> {
    let extra = { let a = app.lock().map_err(err)?; identx::prime(&a); heroic_dir(&a); a.store.get_setting(None, "scan_roots").map_err(err)?.unwrap_or_default() };
    let h1 = h.clone();
    let found = tauri::async_runtime::spawn_blocking(move || sources::scan_all_with(&extra, &progress_to(&h1, "scan"))).await.map_err(err)?;
    let a = app.lock().map_err(err)?;
    store_scan(&a, found)?;
    let games = a.store.list_games().map_err(err)?;
    drop(a);
    // the button-style check of the whole library (saved; never blocks the scan's answer for long)
    let (h2, g2) = (h.clone(), games.clone());
    tauri::async_runtime::spawn_blocking(move || { buttons_check_save(&h2, &g2); });
    Ok(games)
}

#[tauri::command(async)]
fn add_profile(app: Shared, name: String, guest: bool, pin: Option<String>) -> Result<Profile, String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_add(&a, pin.as_deref()) { return Err("parent_pin".into()) }
    let mut p = if guest { Profile::guest(&name) } else { Profile::full(&name) };
    p.id = Some(a.store.add_profile(&p).map_err(err)?);
    Ok(p)
}

#[tauri::command(async)]
fn rename_profile(app: Shared, id: i64, name: String) -> Result<(), String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > 24 { return Err("A name has 1 to 24 letters".into()) }
    app.lock().map_err(err)?.store.rename_profile(&ProfileId(id), name).map_err(err)
}

#[tauri::command(async)]
fn delete_profile(h: tauri::AppHandle, app: Shared, id: i64, pin: Option<String>, saves: Option<bool>) -> Result<familyx::PinResult, String> {
    let a = app.lock().map_err(err)?;
    let r = familyx::may_remove(&a, id, pin.as_deref())?;
    if !r.ok { return Ok(r) }
    let active = familyx::signed(&a) == Some(id);
    let name = a.store.list_profiles().map_err(err)?.into_iter().find(|p| p.id == Some(ProfileId(id))).map(|p| p.name).unwrap_or_default();
    onlinex::forget_profile(&h, &a, id);
    // a guest's save copies always go with them, whatever was chosen for a player
    let guest = a.store.list_profiles().map_err(err)?.iter().any(|p| p.id == Some(ProfileId(id)) && matches!(p.kind, obsydyn_core::model::ProfileKind::Guest { .. }));
    if guest { spielerspiel::mark_guests(&a.store, &[id]); }
    a.store.delete_profile(&ProfileId(id)).map_err(err)?;
    pics::remove_profile(&h, id);
    // game saves are kept unless "delete them too" was chosen; kept ones are listed on the storage page
    let root = h.path().app_data_dir().map_err(err)?.join("saves");
    if saves == Some(true) {
        if let Err(e) = obsydyn_core::saves::SaveSwap::new(&root).delete_player(&ProfileId(id)) { eprintln!("saves of the removed profile not deleted: {e}") }
    }
    if guest { spielerspiel::sweep_guests(&a.store, &root, &spielerspiel::running(&a)); }
    else if obsydyn_core::saves::SaveSwap::new(&root).players().contains_key(&id) { a.store.set_setting(None, &format!("saves_of:{id}"), &name).map_err(err)?; }
    if active { a.store.set_setting(None, "last_profile", "none").map_err(err)?; }
    drop(a);
    // this profile's store sign-ins
    web::forget_profile(&h, id);
    Ok(r)
}

#[tauri::command(async)]
fn keep_guest(app: Shared, id: i64) -> Result<(), String> {
    app.lock().map_err(err)?.store.keep_guest(&ProfileId(id)).map_err(err)
}

#[tauri::command(async)]
fn purge_guests(h: tauri::AppHandle, app: Shared) -> Result<usize, String> {
    let data = h.path().app_data_dir().map_err(err)?;
    let a = app.lock().map_err(err)?;
    spielerspiel::purge_temporary(&a.store, &data, &spielerspiel::running(&a)).map_err(err)
}

#[tauri::command(async)]
fn settings_get(app: Shared, profile: Option<i64>) -> Result<BTreeMap<String, String>, String> {
    let a = app.lock().map_err(err)?;
    let mut s = a.store.all_settings(profile.map(ProfileId).as_ref()).map_err(err)?;
    s.remove("local_api_token");
    // another adult's settings are private: only the role and parent links (what the family screens need) are shown
    if let Some(p) = profile { if !familyx::may_read(&a, p) { s.retain(|k, _| k == "child" || k == "parents") } }
    Ok(s)
}

#[tauri::command(async)]
fn settings_set(app: Shared, profile: Option<i64>, key: String, value: String) -> Result<(), String> {
    // PINs have their own commands (hashed), family limits need the parent PIN (family_set)
    if key == "pin" || familyx::is_protected(&key) || familyx::is_internal(&key) { return Err("This setting needs the parent PIN".into()) }
    let a = app.lock().map_err(err)?;
    // a profile waiting at its PIN pad is not written by the screen behind it
    if profile.is_some() && profile == familyx::signed(&a) && familyx::actor(&a).is_none() { return Ok(()) }
    a.store.set_setting(profile.map(ProfileId).as_ref(), &key, &value).map_err(err)
}

/// How the person set a game to start (game page, Start settings). Empty fields keep what the scan found.
#[derive(Serialize, serde::Deserialize, Default, Clone)]
struct Override {
    /// a program to start instead (the game's own exe, a script, another launcher)
    #[serde(default)]
    exe: String,
    /// start the game's own launcher, as found, instead of the real game behind it
    #[serde(default)]
    keep_launcher: bool,
    #[serde(default)]
    args: String,
    #[serde(default)]
    cwd: String,
    /// NAME=value per line
    #[serde(default)]
    env: String,
}

impl Override {
    fn apply(&self, spec: Option<run::LaunchSpec>) -> Option<run::LaunchSpec> {
        let mut s = match (self.exe.trim(), spec) {
            ("", s) => s?,
            (exe, _) => { let p = std::path::PathBuf::from(exe); run::LaunchSpec { cwd: p.parent().map(|d| d.to_path_buf()), program: p, ..Default::default() } }
        };
        // Steam's form, as guides print it: NAME=value before %command%, the game's options after it
        let (before, args) = self.args.split_once("%command%").unwrap_or(("", &self.args));
        for w in obsydyn_adapters::split_args(before) {
            match w.split_once('=') { Some((k, v)) if !k.is_empty() && !k.starts_with('-') => s.env.push((k.into(), v.into())), _ => eprintln!("start options: {w} before %command% is not used") }
        }
        if !args.trim().is_empty() { s.args.extend(obsydyn_adapters::split_args(args)) }
        if !self.cwd.trim().is_empty() { s.cwd = Some(self.cwd.trim().into()) }
        s.env.extend(self.env.lines().filter_map(|l| l.split_once('=')).map(|(k, v)| (k.trim().to_string(), v.trim().to_string())).filter(|(k, _)| !k.is_empty()));
        Some(s)
    }
}

/// A path in lowercase with forward slashes, to compare paths across Windows spellings.
fn slash(p: &std::path::Path) -> String {
    p.to_string_lossy().to_lowercase().replace(std::path::MAIN_SEPARATOR, "/")
}

/// Games Windows recognised that aren't in the library yet, to add with one press.
#[tauri::command]
async fn suggestions(app: Shared<'_>) -> Result<Vec<obsydyn_adapters::Suggestion>, String> {
    let known: Vec<String> = {
        let a = app.lock().map_err(err)?;
        a.store.list_games().map_err(err)?.iter().filter_map(|g| g.exe.as_ref()).map(|p| { let p = if p.is_file() { p.parent().map(|d| d.to_path_buf()).unwrap_or_default() } else { p.clone() }; slash(&p) }).filter(|p| p.len() > 3).collect()
    };
    let all = tauri::async_runtime::spawn_blocking(obsydyn_adapters::windows_suggestions).await.map_err(err)?;
    Ok(all.into_iter().filter(|s| { let e = slash(&s.exe); !known.iter().any(|k| e.starts_with(k.as_str())) }).collect())
}

/// The icon of a game's program (or of the main program in its folder), as a PNG data URL.
#[tauri::command]
async fn game_icon(app: Shared<'_>, id: String) -> Result<Option<String>, String> {
    let exe = {
        let a = app.lock().map_err(err)?;
        a.store.get_game(&GameId(id)).map_err(err)?.and_then(|g| g.exe)
    };
    let Some(exe) = exe else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || {
        let prog = if exe.is_dir() { icon::main_exe(&exe)? } else { exe };
        icon::exe_icon(&prog)
    }).await.map_err(err)
}

/// Achievements of the Steam games played on this PC, read from Steam's own files.
#[tauri::command]
async fn trophies(h: tauri::AppHandle, lang: String) -> Result<Vec<trophies::GameTrophies>, String> {
    let lang = if lang == "de" { "german".to_string() } else { "english".to_string() };
    let names = steam_names_file(&h);
    tauri::async_runtime::spawn_blocking(move || {
        let mut v = trophies::steam_all(&sources::steam_roots(), &lang);
        if let Some(f) = names { trophies::name_steam_games(&mut v, &f) }
        v
    }).await.map_err(err)
}
/// Where the names of Steam games not on this PC are kept after Steam's store told them once.
fn steam_names_file(h: &tauri::AppHandle) -> Option<std::path::PathBuf> { h.path().app_local_data_dir().ok().map(|d| d.join("steam_names.json")) }

/// How rare each achievement of a Steam game is (percent of players who have it).
/// Xbox achievements through OpenXBL, with the person's own key.
#[tauri::command]
async fn trophies_xbox(key: String) -> Result<Vec<trophies::GameTrophies>, String> {
    tauri::async_runtime::spawn_blocking(move || achx::xbox(key.trim())).await.map_err(err)?
}
fn xbox_file(h: &tauri::AppHandle) -> Result<std::path::PathBuf, String> { Ok(h.path().app_local_data_dir().map_err(err)?.join("xbox.json")) }
/// Xbox sign-in, step 1: the code to show (enter it at microsoft.com/link).
#[tauri::command]
async fn xbox_signin_start(client_id: String) -> Result<xboxauth::Code, String> {
    tauri::async_runtime::spawn_blocking(move || xboxauth::start(&client_id)).await.map_err(err)?
}
/// Xbox sign-in, step 2, every few seconds: the gamertag once the person finished, else nothing.
#[tauri::command]
async fn xbox_signin_poll(h: tauri::AppHandle, client_id: String, device_code: String) -> Result<Option<String>, String> {
    let f = xbox_file(&h)?;
    tauri::async_runtime::spawn_blocking(move || xboxauth::poll(&client_id, &device_code, &f)).await.map_err(err)?
}
/// Whether a Microsoft app (client) ID looks right; the person makes their own, see Settings.
#[tauri::command(async)]
fn xbox_ready(client_id: String) -> bool { xboxauth::valid_client(&client_id) }
/// The signed-in gamertag, if any.
#[tauri::command(async)]
fn xbox_account(h: tauri::AppHandle) -> Option<String> { xbox_file(&h).ok().and_then(|f| xboxauth::load(&f)).map(|s| if s.gamertag.is_empty() { "Signed in".into() } else { s.gamertag }) }
#[tauri::command(async)]
fn xbox_signout(h: tauri::AppHandle) { if let Ok(f) = xbox_file(&h) { xboxauth::sign_out(&f) } }
/// Xbox achievements with Obsydyn's own sign-in.
#[tauri::command]
async fn trophies_xbox_live(h: tauri::AppHandle) -> Result<Vec<trophies::GameTrophies>, String> {
    let f = xbox_file(&h)?;
    tauri::async_runtime::spawn_blocking(move || { let (auth, xuid) = xboxauth::session(&f)?; achx::xbox_signed_in(&auth, &xuid) }).await.map_err(err)?
}
/// RetroAchievements for emulated games, with the person's user name and web API key.
#[tauri::command]
async fn trophies_retro(user: String, key: String) -> Result<Vec<trophies::GameTrophies>, String> {
    tauri::async_runtime::spawn_blocking(move || achx::retro(user.trim(), key.trim())).await.map_err(err)?
}
/// One Steam game's achievements, read while it runs to notice new ones.
/// Achievements kept in files on this PC: Steam emulator saves and RPCS3 trophies.
#[tauri::command]
async fn trophies_local(h: tauri::AppHandle, lang: String, key: String, skip: Vec<String>, rpcs3: Vec<String>) -> Result<Vec<trophies::GameTrophies>, String> {
    let names = steam_names_file(&h);
    // pictures fetched or taken from the installed games once are kept here
    let cache = h.path().app_local_data_dir().map(|d| d.join("cache")).unwrap_or_else(|_| std::env::temp_dir().join("obsydyn_cache"));
    tauri::async_runtime::spawn_blocking(move || {
        let mut v = achlocal::steam_emu(&lang, key.trim(), &skip, &cache);
        if let Some(f) = names { trophies::name_steam_games(&mut v, &f) }
        v.extend(achlocal::rpcs3(&rpcs3.iter().map(std::path::PathBuf::from).collect::<Vec<_>>()));
        v.extend(achlocal::minecraft(&cache));
        v
    }).await.map_err(err)
}

/// GOG sign-in on GOG's own page (a window), like Epic's.
#[tauri::command(async)]
fn gog_signin(h: tauri::AppHandle) -> Result<(), String> { gog::start(&h) }
#[tauri::command(async)]
fn gog_account(h: tauri::AppHandle) -> Option<String> { gog::file(&h).ok().and_then(|f| gog::load(&f)).map(|s| if s.name.is_empty() { "Signed in".into() } else { s.name }) }
#[tauri::command(async)]
fn gog_signout(h: tauri::AppHandle) { if let Ok(f) = gog::file(&h) { gog::sign_out(&f) } }
/// Whether GOG Galaxy's local database is on this PC.
#[tauri::command(async)]
fn gog_galaxy() -> bool { gog::galaxy_db().is_some() }
/// GOG achievements: Galaxy's local file first, GOG's own list when signed in. Games are (id, GOG product id, title).
#[tauri::command]
async fn trophies_gog(h: tauri::AppHandle, games: Vec<(String, String, String)>) -> Result<Vec<trophies::GameTrophies>, String> {
    let f = gog::file(&h)?;
    tauri::async_runtime::spawn_blocking(move || gog::trophies(&f, &games)).await.map_err(err)?
}

/// The Steam accounts this PC remembers (names only, no secrets).
#[tauri::command(async)]
fn steam_accounts() -> Vec<steamacc::Remembered> { steamacc::remembered() }
/// Opens Steam so the person can sign in once with "Remember me".
#[tauri::command(async)]
fn steam_open() -> Result<(), String> { steamacc::open() }

#[tauri::command(async)]
fn epic_signin(h: tauri::AppHandle) -> Result<(), String> { epic::start(&h) }

#[tauri::command(async)]
fn epic_account(h: tauri::AppHandle) -> Option<String> { epic::file(&h).ok().and_then(|f| epic::load(&f)).map(|s| if s.name.is_empty() { "Signed in".into() } else { s.name }) }

#[tauri::command(async)]
fn epic_signout(h: tauri::AppHandle) { if let Ok(f) = epic::file(&h) { epic::sign_out(&f) } }

#[tauri::command]
async fn trophies_epic(h: tauri::AppHandle, games: Vec<(String, String)>, locale: String) -> Result<Vec<trophies::GameTrophies>, String> {
    let f = epic::file(&h)?;
    tauri::async_runtime::spawn_blocking(move || epic::trophies(&f, &games, &locale)).await.map_err(err)?
}

/// Real achievement lists found online for games with no list on this PC (nothing earned), and trophies of recompiled games.
#[tauri::command]
async fn trophies_online(h: tauri::AppHandle, lang: String, games: Vec<(String, String, String)>) -> Result<Vec<trophies::GameTrophies>, String> {
    let cache = h.path().app_local_data_dir().map(|d| d.join("cache")).unwrap_or_else(|_| std::env::temp_dir().join("obsydyn_cache"));
    let lang = if lang == "de" { "german".to_string() } else { "english".to_string() };
    tauri::async_runtime::spawn_blocking(move || onlineach::online(&games, &lang, &cache)).await.map_err(err)
}
#[tauri::command]
async fn trophies_recomp(games: Vec<(String, String, String)>) -> Result<Vec<trophies::GameTrophies>, String> {
    tauri::async_runtime::spawn_blocking(move || onlineach::recomp(&games)).await.map_err(err)
}

#[tauri::command]
async fn trophies_steam_game(appid: String, lang: String) -> Result<Vec<trophies::Trophy>, String> {
    tauri::async_runtime::spawn_blocking(move || trophies::steam_one(&sources::steam_roots(), &appid, &lang)).await.map_err(err)
}
/// Which of these Steam games can be played together on one screen.
#[tauri::command]
async fn steam_couch(appids: Vec<String>) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || steamx::couch(&appids)).await.unwrap_or_default()
}
/// The Steam account last signed in on this PC.
#[tauri::command(async)]
fn steam_me() -> Option<String> {
    steamx::my_steamid(&sources::steam_roots())
}
/// Steam friends and what they play, with the person's own Web API key.
#[tauri::command]
async fn steam_friends(key: String, me: String) -> Result<Vec<steamx::Friend>, String> {
    tauri::async_runtime::spawn_blocking(move || steamx::friends(&key, &me)).await.map_err(err)?
}
/// Current prices of wishlisted Steam games.
#[tauri::command]
async fn steam_prices(appids: Vec<String>, cc: String) -> Vec<steamx::Price> {
    tauri::async_runtime::spawn_blocking(move || steamx::prices(&appids, &cc)).await.unwrap_or_default()
}
/// CPU and GPU load and temperature, and memory.
#[tauri::command]
async fn sensors() -> sensors::Reading {
    tauri::async_runtime::spawn_blocking(sensors::read).await.unwrap_or_default()
}
/// Saves the last moments of the game as a clip (Windows Game Bar).
#[tauri::command(async)]
fn record_that() -> Result<(), String> {
    clip::record_that()
}
/// A picture of the game for a trophy that was just earned: the file.
#[tauri::command]
async fn capture_moment(game: String, trophy: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || moments::capture(&game, &trophy).map(|p| p.to_string_lossy().into())).await.map_err(err)?
}
#[tauri::command]
async fn moment_image(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || moments::image(&path)).await.map_err(err)?
}
/// Saves the Obsydyn Wrapped card picture in Pictures/Obsydyn; the file.
#[tauri::command]
async fn save_wrapped(year: u32, png: String, kind: Option<String>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || shots::save_card(year, kind.as_deref().unwrap_or(""), &png).map(|p| p.to_string_lossy().into())).await.map_err(err)?
}
/// One game picture (https, from the hosts the app takes art from) as a data URL, so the Wrapped card can draw it and still be saved.
#[tauri::command]
async fn art_data(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || artimg::fetch(&url)).await.map_err(err)?
}
/// A sharper version of a small background or logo ("" when the picture is good as it is); cached on disk.
#[tauri::command]
async fn art_sharp(app: tauri::AppHandle, url: String) -> Result<String, String> {
    use tauri::Manager;
    let cache = app.path().app_cache_dir().map_err(err)?.join("art");
    tauri::async_runtime::spawn_blocking(move || artimg::sharp(&url, &cache)).await.map_err(err)?
}
/// A background cut and brought to the size of the area it is shown in (screen pixels); empty: good as it is. On disk once made.
#[tauri::command]
async fn art_fit(app: tauri::AppHandle, src: String, w: u32, h: u32, x: f32, y: f32) -> Result<tauri::ipc::Response, String> {
    use tauri::Manager;
    let cache = app.path().app_cache_dir().map_err(err)?.join("art").join("fit");
    let b = tauri::async_runtime::spawn_blocking(move || artfit::background(&src, w, h, (x, y), &cache)).await.map_err(err)??;
    Ok(tauri::ipc::Response::new(b))
}
/// Serves one capture once to a phone on the home network; the QR code and address.
#[tauri::command]
async fn share_capture(app: tauri::AppHandle, path: String) -> Result<share::Info, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (tok, name) = share::create(&path)?;
        let info = phone::start(app)?;
        let base = info.url.split("/?").next().unwrap_or_default().to_string();
        let url = format!("{base}/share/{tok}");
        Ok(share::Info { qr: phone::qr_svg(&url), url, name, secs: share::LIFE.as_secs() })
    }).await.map_err(err)?
}
/// Clips in the clips folder, newest first: (path, name, Unix ms, bytes).
#[tauri::command]
async fn list_clips() -> Vec<(String, String, u64, u64)> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut v: Vec<(String, String, u64, u64)> = std::fs::read_dir(clip::folder()).into_iter().flatten().flatten().filter(|e| e.path().extension().map_or(false, |x| x.eq_ignore_ascii_case("mp4"))).filter_map(|e| {
            let m = e.metadata().ok()?;
            let ms = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
            Some((e.path().to_string_lossy().into(), e.file_name().to_string_lossy().into(), ms, m.len()))
        }).collect();
        v.sort_by(|a, b| b.2.cmp(&a.2));
        v
    }).await.unwrap_or_default()
}
#[tauri::command(async)]
fn clip_status() -> clip::Status { clip::status() }
#[tauri::command(async)]
fn clip_start() -> Result<(), String> { clip::start() }
#[tauri::command(async)]
fn clip_stop() { clip::stop() }
/// Saves the last 30 seconds (Linux: the file; Windows: Game Bar does it, empty text).
#[tauri::command(async)]
fn clip_save() -> Result<String, String> { clip::save() }

/// Shows a trophy over the game that is running.
#[tauri::command(async)]
fn trophy_pop(app: tauri::AppHandle, pop: pop::Pop) -> Result<(), String> {
    pop::show(&app, &pop)
}

#[tauri::command]
async fn trophy_rarity(appid: String) -> Result<BTreeMap<String, f32>, String> {
    tauri::async_runtime::spawn_blocking(move || trophies::steam_rarity(&appid)).await.map_err(err)?
}

/// Every play of a profile: (game, seconds, ended at Unix time or 0).
#[tauri::command(async)]
fn play_sessions(app: Shared, profile: i64) -> Result<Vec<(String, u64, u64)>, String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    a.store.play_sessions(&ProfileId(profile)).map_err(err)
}

/// Play time Steam and other launchers counted themselves, per game: (game id, seconds, last played Unix time).
#[tauri::command]
async fn steam_play() -> Result<Vec<(String, u64, u64)>, String> {
    tauri::async_runtime::spawn_blocking(playimport::last_played).await.map_err(err)
}

/// The phone controller: starts the page on the home network and gives its address and QR code.
#[tauri::command(async)]
fn phone_start(app: tauri::AppHandle) -> Result<phone::PhoneInfo, String> { phone::start(app) }
/// Who a phone can pick on "who is playing" (names, colours, whether a PIN is asked).
#[tauri::command(async)]
fn phone_profiles(list: serde_json::Value) { phone::set_profiles(list) }
/// The profile that is playing now, or none on "Who is playing?": only it may hold a phone's remote.
#[tauri::command(async)]
fn phone_set_active(id: Option<i64>, name: Option<String>) { phone::set_active(id, name.unwrap_or_default()) }
/// The interface's answer to a phone that wants to join.
#[tauri::command(async)]
fn phone_reply(id: u32, answer: serde_json::Value) { phone::reply(id, answer) }
#[tauri::command(async)]
fn phone_seats() -> Vec<phone::PhoneSeat> { phone::seats() }
#[tauri::command(async)]
fn phone_kick(id: u32) { phone::kick(id) }

/// Takes a real screenshot. Obsydyn steps aside for a moment so the game underneath is saved.
#[tauri::command]
async fn take_screenshot(window: tauri::WebviewWindow, title: String) -> Result<String, String> {
    let shown = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false);
    if shown { let _ = window.hide(); std::thread::sleep(std::time::Duration::from_millis(350)); }
    let r = tauri::async_runtime::spawn_blocking(move || shots::grab(&title)).await.map_err(err);
    if shown { let _ = window.show(); let _ = window.set_focus(); }
    Ok(r??.to_string_lossy().into())
}

#[tauri::command]
async fn list_screenshots() -> Result<Vec<shots::Shot>, String> {
    tauri::async_runtime::spawn_blocking(shots::list).await.map_err(err)
}

#[tauri::command]
async fn screenshot_image(path: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || shots::image(&path)).await.map_err(err)?
}

#[tauri::command(async)]
fn delete_screenshot(path: String) -> Result<(), String> {
    shots::delete(&path)
}

/// Where a capture was saved, when that is not the normal Pictures folder: one calm sentence and the folder.
/// Used for the Wrapped card, screenshots and trophy moments (their commands return the file path as before).
#[tauri::command(async)]
fn capture_saved_note(path: String) -> Option<shots::SavedNote> { shots::saved_note(&path) }

/// Opens the folder captures are in: the fallback one when a file was saved there, else Pictures/Obsydyn.
#[tauri::command(async)]
fn open_screenshots(path: Option<String>) -> Result<(), String> {
    let dir = match path.as_deref().and_then(shots::saved_note) { Some(n) => std::path::PathBuf::from(n.folder), None => shots::folders().into_iter().find(|d| d.is_dir()).unwrap_or_else(shots::folder) };
    let _ = std::fs::create_dir_all(&dir);
    let prog = if cfg!(windows) { "explorer" } else { "xdg-open" };
    std::process::Command::new(prog).arg(dir).spawn().map(|_| ()).map_err(err)
}

/// The game's own fan wiki, if Fandom has one.
#[tauri::command]
async fn wiki_find(title: String) -> Result<Option<wiki::Site>, String> {
    tauri::async_runtime::spawn_blocking(move || wiki::find(&title)).await.map_err(err)?
}

/// A page of that wiki (the game's own page when no title is given).
#[tauri::command]
async fn wiki_page(base: String, title: Option<String>, game: String) -> Result<wiki::Page, String> {
    tauri::async_runtime::spawn_blocking(move || wiki::page(&base, title.as_deref(), &game)).await.map_err(err)?
}

#[tauri::command]
async fn wiki_search(base: String, q: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || wiki::search(&base, &q)).await.map_err(err)?
}

/// Any game in the Steam store by name.
#[tauri::command]
async fn store_search(term: String, cc: String) -> Result<Vec<free::StoreItem>, String> {
    tauri::async_runtime::spawn_blocking(move || free::store_search(&term, &cc)).await.map_err(err)?
}

/// A Steam game's store page: description, genres, screenshots, trailer, price.
#[tauri::command]
async fn store_details(appid: String, cc: String) -> Result<free::StoreDetails, String> {
    tauri::async_runtime::spawn_blocking(move || free::store_details(&appid, &cc)).await.map_err(err)?
}

/// All covers, backgrounds, logos and icons SteamGridDB has for a game.
#[tauri::command]
async fn sgdb_choices(key: String, title: String, steam: Option<String>) -> Result<art::Choices, String> {
    tauri::async_runtime::spawn_blocking(move || art::sgdb_choices(&key, &title, steam.as_deref())).await.map_err(err)?
}

#[tauri::command]
async fn sgdb_choices_id(key: String, id: u64) -> Result<art::Choices, String> {
    tauri::async_runtime::spawn_blocking(move || art::sgdb_choices_id(&key, id)).await.map_err(err)?
}

#[tauri::command]
async fn sgdb_games(key: String, term: String) -> Vec<art::SgdbGame> {
    tauri::async_runtime::spawn_blocking(move || art::sgdb_games(&key, &term)).await.unwrap_or_default()
}

/// This version, and whether this build was made as a pre-release.
#[tauri::command(async)]
fn app_version() -> String { update::VERSION.to_string() }

/** system and web view versions, for the Version entry in Settings */
#[tauri::command]
fn version_info() -> (String, String) {
    (sysinfo::System::long_os_version().unwrap_or_default(), tauri::webview_version().unwrap_or_default())
}

/// The newest release on GitHub that is newer than this one (pre-releases too when beta is on).
#[tauri::command]
async fn check_update(beta: bool) -> Result<Option<update::Release>, String> {
    tauri::async_runtime::spawn_blocking(move || update::check(beta)).await.map_err(err)?
}

/// Same as `check_update`, for a channel: "stable", "beta" or "nightly".
#[tauri::command]
async fn check_update_channel(channel: String) -> Result<Option<update::Release>, String> {
    tauri::async_runtime::spawn_blocking(move || update::check_channel(&channel)).await.map_err(err)?
}

/// After an update: what is new in every version since `from`.
#[tauri::command]
async fn update_notes_since(from: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || update::notes_since(&from)).await.map_err(err)?
}

/// The older version "Go back" would install, when there is one.
#[tauri::command]
async fn update_rollback_info() -> Result<Option<update::Rollback>, String> {
    tauri::async_runtime::spawn_blocking(update::rollback_info).await.map_err(err)?
}

/// Installs the older version; Obsydyn closes so the installer can replace it.
#[tauri::command]
async fn update_rollback(app: tauri::AppHandle, version: String, source: String, file: Option<String>, url: Option<String>) -> Result<(), String> {
    let r = update::Rollback { version, source, file, url };
    // the new copy (Linux starts it at once) must not find this one and hand itself over
    tauri_plugin_single_instance::destroy(&app);
    tauri::async_runtime::spawn_blocking(move || update::rollback_apply(&r)).await.map_err(err)??;
    std::thread::sleep(std::time::Duration::from_millis(900));
    if cfg!(windows) || std::env::var_os("APPIMAGE").is_some() || obsydyn_core::host::in_flatpak() { callx::goodbye(&app); app.exit(0) }
    Ok(())
}

/// Downloads and starts the update; Obsydyn closes so the installer can replace it.
#[tauri::command]
async fn install_update(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri::Emitter;
    let h = app.clone();
    // Windows locks a running program: the background recorder ends first (the installer starts it again)
    recorder::stop_running();
    // the new copy (Linux starts it at once) must not find this one and hand itself over
    let keeps = obsydyn_core::host::in_flatpak();
    if !keeps { tauri_plugin_single_instance::destroy(&app) }
    tauri::async_runtime::spawn_blocking(move || update::install(&url, |p| { let _ = h.emit("obs-upd", p); })).await.map_err(err)??;
    // the Flatpak's new copy starts seconds later: a failed try leaves this one as it was
    if keeps { tauri_plugin_single_instance::destroy(&app) }
    if let Ok(mut r) = update::READY.lock() { *r = None }
    // a moment for the "back in a moment" screen before the installer replaces the program
    std::thread::sleep(std::time::Duration::from_millis(900));
    if update::comes_back() { callx::goodbye(&app); app.exit(0) }
    Ok(())
}

/// Downloads the update in the background (no screen), for installing later. Returns the file and
/// the download speed in bytes per second.
#[tauri::command]
async fn update_download(app: tauri::AppHandle, url: String) -> Result<(String, u64), String> {
    use tauri::Emitter;
    let h = app.clone();
    let (f, speed) = tauri::async_runtime::spawn_blocking(move || update::download(&url, |p| { let _ = h.emit("obs-upd-bg", p); })).await.map_err(err)??;
    // kept for the moment Obsydyn closes: an update that is ready installs then
    if let Some(v) = f.file_name().and_then(|n| update::version_in_name(&n.to_string_lossy())) { if let Ok(mut r) = update::READY.lock() { *r = Some((f.clone(), v)) } }
    Ok((f.display().to_string(), speed))
}

/// A way back that happened: what the guard (guard.rs) left to tell, once.
#[tauri::command(async)]
fn guard_notice() -> Option<guard::Notice> { guard::take_notice() }

/// Installs an update downloaded before; Obsydyn closes so the installer can replace it.
#[tauri::command]
async fn update_apply(app: tauri::AppHandle, file: String) -> Result<(), String> {
    recorder::stop_running();
    // the new copy (Linux starts it at once) must not find this one and hand itself over
    tauri_plugin_single_instance::destroy(&app);
    tauri::async_runtime::spawn_blocking(move || update::apply(std::path::Path::new(&file))).await.map_err(err)??;
    if let Ok(mut r) = update::READY.lock() { *r = None }
    std::thread::sleep(std::time::Duration::from_millis(900));
    if update::comes_back() { callx::goodbye(&app); app.exit(0) }
    Ok(())
}

/// The older all-accounts copy of Obsydyn, when one is left from before updates went per user.
#[tauri::command(async)]
fn update_legacy() -> Option<String> { update::legacy_copy().map(|p| p.display().to_string()) }

#[tauri::command]
async fn update_remove_legacy() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(update::remove_legacy).await.map_err(err)?
}

/// The system's own file picker (Explorer on Windows): a program, or a folder with `folder`.
#[tauri::command]
async fn pick_path(app: tauri::AppHandle, folder: bool, title: String) -> Option<String> {
    use tauri_plugin_dialog::DialogExt;
    let d = app.dialog().file().set_title(&title);
    tauri::async_runtime::spawn_blocking(move || {
        let p = if folder { d.blocking_pick_folder() } else {
            #[cfg(windows)]
            let d = d.add_filter("Programs", &["exe", "bat", "cmd", "lnk", "url"]).add_filter("All files", &["*"]);
            d.blocking_pick_file()
        };
        p.and_then(|f| f.into_path().ok()).map(|p| p.display().to_string())
    }).await.ok().flatten()
}

/// Apps on this PC with a newer version (winget on Windows, Flatpak on Linux).
#[tauri::command]
async fn app_updates() -> Result<Vec<appupd::AppUpdate>, String> {
    tauri::async_runtime::spawn_blocking(appupd::list).await.map_err(err)?
}

/// Updates one app through the system's package tool.
#[tauri::command]
async fn app_update(h: tauri::AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Emitter;
        // only changes are sent, a few times a second
        let last = std::sync::Mutex::new(None);
        appupd::update(&id, &|st| {
            let mut l = last.lock().unwrap();
            if *l == Some(st) { return }
            *l = Some(st);
            let _ = h.emit("obs-appupd", (id.as_str(), st));
        })
    }).await.map_err(err)?
}

/// What upscaling this PC can use.
#[tauri::command]
async fn upscale_caps() -> upscale::Caps { tauri::async_runtime::spawn_blocking(upscale::caps).await.unwrap_or_default() }

#[tauri::command(async)]
fn open_nvidia_app() -> Result<(), String> { upscale::open_nvidia_app() }

/// Rumbles the controller: PlayStation ones directly, Xbox ones through XInput.
#[tauri::command(async)]
fn pad_rumble(strong: f32, weak: f32, ms: u64) -> bool { pad::rumble(strong, weak, ms) }

/// Removes an app and installs its newest version.
#[tauri::command]
async fn app_reinstall(h: tauri::AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        use tauri::Emitter;
        appupd::reinstall(&id, &|st| { let _ = h.emit("obs-appupd", (id.as_str(), st)); })
    }).await.map_err(err)?
}

/// Opens a site in Obsydyn's own browser window. mode: "media" or "game".
#[tauri::command(async)]
fn web_open(app: tauri::AppHandle, url: String, title: String, mode: String, accent: Option<String>, profile: Option<i64>, esc: Option<String>, block: Option<String>, say: Option<String>) -> Result<(), String> {
    timeup::web_check(&app)?;
    web::open(&app, &url, &title, &mode, accent.as_deref().unwrap_or("#ffffff"), profile.unwrap_or(0), esc.as_deref().unwrap_or("Hold Esc to close"), block.as_deref().unwrap_or(""), say.as_deref().unwrap_or(""))
}

/// Closes Obsydyn's browser, back to Obsydyn. Returns whether it was open.
#[tauri::command(async)]
fn web_close(app: tauri::AppHandle) -> bool {
    let was = web::is_open(&app);
    web::close(&app);
    was
}

/// A Steam game's latest news.
#[tauri::command]
async fn steam_news(appid: String, count: u32) -> Result<Vec<free::NewsItem>, String> {
    tauri::async_runtime::spawn_blocking(move || free::steam_news(&appid, count)).await.map_err(err)?
}

#[tauri::command(async)]
fn user_region() -> Option<String> { free::user_region() }

#[tauri::command]
async fn usd_rate(currency: String) -> Result<f64, String> {
    tauri::async_runtime::spawn_blocking(move || free::usd_rate(&currency)).await.map_err(err)?
}

#[tauri::command]
async fn minecraft_latest() -> Result<free::NewsItem, String> {
    tauri::async_runtime::spawn_blocking(free::minecraft_latest).await.map_err(err)?
}

/// Free and total space of the drive the home folder is on, in bytes.
#[tauri::command]
async fn disk_space() -> (u64, u64) {
    tauri::async_runtime::spawn_blocking(|| {
        let home = sources::home();
        let home = std::fs::canonicalize(&home).ok().filter(|_| !cfg!(windows)).unwrap_or(home);
        disks::holding(&disks::real(), &home).map(|d| (d.free, d.total)).unwrap_or((0, 0))
    }).await.unwrap_or((0, 0))
}

/// A Steam game's trailer address (video file or HLS stream), for the moving background.
#[tauri::command]
async fn steam_trailer(appid: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || free::steam_trailer(&appid)).await.map_err(err)?
}

/// Whether yt-dlp is there for YouTube trailers: its path, or nothing.
#[tauri::command(async)]
fn yt_dlp_status(app: tauri::AppHandle) -> Option<String> {
    let dir = app.path().app_data_dir().ok()?;
    ytdlp::find(&dir).map(|p| p.display().to_string())
}

/// Fetches the official yt-dlp release into Obsydyn's data folder.
#[tauri::command]
async fn yt_dlp_install(app: tauri::AppHandle) -> Result<String, String> {
    let dir = app.path().app_data_dir().map_err(err)?;
    tauri::async_runtime::spawn_blocking(move || ytdlp::install(&dir).map(|p| p.display().to_string())).await.map_err(err)?
}

/// A trailer from YouTube through yt-dlp: a direct video address, or nothing when yt-dlp is missing.
#[tauri::command]
async fn youtube_trailer(app: tauri::AppHandle, title: String) -> Result<Option<String>, String> {
    let dir = app.path().app_data_dir().map_err(err)?;
    let Some(bin) = ytdlp::find(&dir) else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || ytdlp::trailer(&bin, &title)).await.map_err(err)?
}

/// The folder a game lives in (its program's folder, or the folder itself). None when that folder is shared
/// with everything else, such as a drive's root, the home folder or Downloads: a program kept there has no
/// folder of its own, and counting or searching it would take in the whole drive.
pub(crate) fn game_folder(g: &Game) -> Option<std::path::PathBuf> {
    let e = g.exe.as_ref()?;
    let f = if e.is_dir() { Some(e.clone()) } else { e.parent().map(|p| p.to_path_buf()).filter(|p| p.is_dir()) }?;
    (!sharedfolder::shared(&f)).then_some(f)
}

/// The folders whose running programs count as playing a game: its own folder, or, for a program found among the
/// PC's apps that starts its game from elsewhere (Project KNOCKOUT), the folders the game runs from.
pub(crate) fn game_watch_folders(g: &Game) -> Vec<std::path::PathBuf> {
    let runtime = obsydyn_adapters::pcapp_parts(g.native_id.as_deref()).1;
    if runtime.is_empty() { return game_folder(g).into_iter().collect() }
    runtime.into_iter().filter(|d| d.is_dir() && !sharedfolder::shared(d)).collect()
}

/// A game's real settings files.
#[tauri::command]
async fn game_configs(app: Shared<'_>, id: String) -> Result<Vec<configs::ConfigFile>, String> {
    let g = { let a = app.lock().map_err(err)?; a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")? };
    tauri::async_runtime::spawn_blocking(move || configs::find(&g.title, game_folder(&g).as_deref())).await.map_err(err)
}

#[tauri::command(async)]
fn read_config(path: String) -> Result<String, String> { configs::read(&path) }

#[tauri::command(async)]
fn write_config(path: String, text: String) -> Result<(), String> { configs::write(&path, &text) }

#[tauri::command(async)]
fn restore_config(path: String) -> Result<(), String> { configs::restore(&path) }

/// Opens a game's folder in the file manager.
#[tauri::command(async)]
fn open_game_folder(app: Shared, id: String) -> Result<(), String> {
    let g = { let a = app.lock().map_err(err)?; a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")? };
    let dir = game_folder(&g).ok_or("This game has no folder on this PC (it is started through its store)")?;
    std::process::Command::new(if cfg!(windows) { "explorer" } else { "xdg-open" }).arg(dir).spawn().map(|_| ()).map_err(err)
}

// ---- button style ----

/// The database entry, the style to use and the controller in the hand, for a game.
fn button_plan(a: &App, g: &Game) -> (Option<buttons::Entry>, buttons::Style, buttons::Style) {
    let get = |k: String| a.store.get_setting(None, &k).ok().flatten();
    let choice = buttons::chosen(get(format!("buttons:{}", g.id.0)).as_deref(), get("buttons".into()).as_deref());
    let pad = buttons::detect();
    let who = buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    (buttons::lookup(buttons::db(), &who).cloned(), buttons::effective(&choice, pad), pad)
}

#[derive(Serialize)]
struct PatchInfo {
    /// a change to the game's files is in place now
    applied: bool,
    /// the database lists a patch for this game
    listed: Option<String>,
    /// a change may be offered for this game at all
    allowed: bool,
    reason: String,
    warning: &'static str,
}

#[derive(Serialize)]
struct ButtonInfo {
    /// the choice: auto, xbox, playstation, nintendo
    chosen: String,
    style: &'static str,
    pad: &'static str,
    action: &'static str,
    sentence: String,
    detail: String,
    patch: PatchInfo,
    mod_hint: Option<buttons::ModHint>,
    /// what covers this game: set | ps | steam | likely | hint | helper, and the sentence for it
    state: String,
    state_text: String,
    /// engine and input libraries the game's folder shows
    detected: Vec<String>,
}

#[tauri::command(async)]
fn button_info(app: Shared, id: String) -> Result<ButtonInfo, String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    let (e, style, pad) = button_plan(&a, &g);
    let get = |k: String| a.store.get_setting(None, &k).ok().flatten();
    let chosen = buttons::chosen(get(format!("buttons:{}", g.id.0)).as_deref(), get("buttons".into()).as_deref());
    let (action, sentence, detail) = buttons::describe(e.as_ref(), style);
    let folder = game_folder(&g);
    let who = buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    let listed = buttons::patch_for(buttons::db(), &who).map(|p| p.name.clone());
    let (ac, on) = (e.as_ref().and_then(|e| e.anticheat), e.as_ref().and_then(|e| e.online));
    let (allowed, reason) = match folder.as_deref() {
        None => (false, "This game has no folder on this PC.".to_string()),
        Some(f) => match filepatch::refusal(f, ac, on) { Some(r) => (false, r), None => (true, String::new()) },
    };
    let applied = folder.as_deref().map(|f| filepatch::status(f).is_some()).unwrap_or(false);
    let row = buttons::classify(e.as_ref(), &who, folder.as_deref());
    let mut detected: Vec<String> = row.detect.iter().flat_map(|d| d.engine.iter().cloned().chain(d.libs.iter().cloned())).collect();
    if !row.steam_support.is_empty() { detected.push(format!("Steam: {} controller support", row.steam_support)) }
    Ok(ButtonInfo { chosen, style: style.key(), pad: pad.key(), action, sentence, detail, patch: PatchInfo { applied, listed, allowed, reason, warning: filepatch::WARNING }, mod_hint: e.as_ref().and_then(|e| e.mod_hint.clone()), state: row.state, state_text: row.state_text, detected })
}

/// The button helper card for a game: what its prompts mean on the controller in the hand, with the game's remap.
/// Without `force` only a game whose prompts do not match the controller gets one.
fn helper_card(a: &App, g: &Game, remap: Option<&str>, force: bool) -> Option<helper::Card> {
    let (e, style, pad) = button_plan(a, g);
    let auto_on = a.store.get_setting(None, "buttons_auto").ok().flatten().as_deref() != Some("false");
    let rm = remap.map(remap::Layout::parse).unwrap_or_else(remap::Layout::identity);
    match e.as_ref().and_then(|e| helper::layout_now(e, style, pad, auto_on)) {
        Some((l, swap)) => { let c = helper::card(l, swap, pad, &rm, true); (force || c.needed).then_some(c) }
        // a game the database does not list: unless its folder shows Steam Input or an input library that follows the controller, it is treated as an Xbox-button game
        None if !force && e.is_none() => {
            let det = game_folder(g).map(|f| inputdet::detect(&f, true));
            if det.as_ref().map(|d| d.steam_input() || d.likely_follows().is_some()).unwrap_or(false) { return None }
            let c = helper::card(helper::Layout::Xbox, false, pad, &rm, true);
            c.needed.then_some(c)
        }
        None if !force => None,
        None => {
            let mut c = helper::card(helper::Layout::Xbox, false, pad, &rm, false);
            c.needed = false;
            if e.as_ref().map(|e| e.action == "auto" || e.action == "config-key" || e.action == "env").unwrap_or(false) {
                c.says = "This game picks its buttons from the controller you hold.".into();
                c.rows.clear();
            } else {
                c.says = "Obsydyn does not know this game's prompts yet. Most PC games show Xbox buttons.".into();
            }
            Some(c)
        }
    }
}

/// "Buttons in this game": the card for the game page and the control center.
#[tauri::command(async)]
fn button_helper(app: Shared, id: String, remap: Option<String>) -> Result<Option<helper::Card>, String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    Ok(helper_card(&a, &g, remap.as_deref(), true))
}

/// Shows the card over the running game, in the trophy pop-up window, when this game needs one.
/// `force`: also when the prompts match. Returns whether a card was shown.
#[tauri::command(async)]
fn button_helper_pop(app: Shared, h: tauri::AppHandle, id: String, remap: Option<String>, force: bool, heading: Option<String>) -> Result<bool, String> {
    let (card, title) = {
        let a = app.lock().map_err(err)?;
        let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
        (helper_card(&a, &g, remap.as_deref(), force), g.title.clone())
    };
    let Some(card) = card else { return Ok(false) };
    let heading = heading.unwrap_or_else(|| "In this game: {0} prompts".into());
    let name = if card.says.is_empty() { heading.replace("{0}", card.layout_name) } else { heading };
    pop::show(&h, &pop::Pop { name, desc: String::new(), icon: String::new(), tier: "buttons".into(), game: title, card: serde_json::to_value(&card).ok() }).map(|_| true)
}

/// The last resort: puts files from the person (or the listed patch) into the game's folder. Needs `confirmed`.
#[tauri::command(async)]
fn button_patch_apply(app: Shared, h: tauri::AppHandle, id: String, source: Option<String>, target: Option<String>, confirmed: bool) -> Result<(), String> {
    if !confirmed { return Err(filepatch::WARNING.into()) }
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    let folder = game_folder(&g).ok_or("This game has no folder on this PC.")?;
    let (e, _, _) = button_plan(&a, &g);
    let who = buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    let listed = buttons::patch_for(buttons::db(), &who);
    let (files, ac, on): (Vec<(String, std::path::PathBuf)>, _, _) = match (source, target, listed) {
        (Some(s), Some(t), _) => (vec![(t, std::path::PathBuf::from(s))], e.as_ref().and_then(|e| e.anticheat), e.as_ref().and_then(|e| e.online)),
        (None, None, Some(p)) => {
            let root = h.path().app_data_dir().map_err(err)?.join("patches");
            (p.files.iter().map(|f| (f.target.clone(), root.join(&f.source))).collect(), p.anticheat, p.online)
        }
        _ => return Err("Choose a file and where it goes".into()),
    };
    filepatch::apply(&folder, &files, ac, on)
}

#[tauri::command(async)]
fn button_patch_restore(app: Shared, id: String) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    filepatch::restore(&game_folder(&g).ok_or("This game has no folder on this PC.")?)
}

/// Settings files Obsydyn changed for button styles (each has its backup next to it).
fn buttons_log(a: &App) -> Vec<std::path::PathBuf> {
    a.store.get_setting(None, "buttons_log").ok().flatten().and_then(|j| serde_json::from_str::<Vec<String>>(&j).ok()).unwrap_or_default().into_iter().map(std::path::PathBuf::from).collect()
}

fn buttons_log_add(a: &App, files: &[std::path::PathBuf]) {
    let mut all = buttons_log(a);
    for f in files { if !all.contains(f) { all.push(f.clone()) } }
    let list: Vec<String> = all.iter().map(|p| p.to_string_lossy().to_string()).collect();
    let _ = a.store.set_setting(None, "buttons_log", &serde_json::to_string(&list).unwrap_or_default());
}

/// Every installed game against the database, its folder and Steam's own app info: what covers its buttons.
/// A game whose files did not change keeps its saved folder reading, so the check stays quick.
fn buttons_rows(games: &[Game], prev: &[buttons::Row]) -> Vec<buttons::Row> {
    let steam: std::collections::HashMap<u32, (String, bool)> = (|| {
        let path = sources::steam_roots().iter().find_map(|r| obsydyn_adapters::steam_meta::appinfo_path(r))?;
        let ids: Vec<u32> = games.iter().filter(|g| g.installed && g.source.key() == "steam").filter_map(|g| g.native_id.as_deref()?.parse().ok()).collect();
        if ids.is_empty() { return None }
        let v = obsydyn_adapters::steam_meta::read_controller_info(&path, &ids).ok()?;
        Some(v.into_iter().map(|(id, c)| (id, (c.support, c.input_manifest))).collect())
    })().unwrap_or_default();
    let mut rows: Vec<buttons::Row> = games.iter().filter(|g| g.installed).map(|g| {
        let who = buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
        let folder = game_folder(g);
        let det = folder.as_deref().map(|f| {
            let stamp = inputdet::stamp_of(f);
            match prev.iter().find(|r| r.id == g.id.0).and_then(|r| r.detect.clone()).filter(|d| d.stamp.split(':').next() == stamp.split(':').next() && !d.stamp.is_empty() && inputdet_same(&d.stamp, &stamp)) {
                Some(d) => d,
                None => inputdet::detect(f, false),
            }
        });
        let st = g.native_id.as_deref().and_then(|n| n.parse::<u32>().ok()).and_then(|id| steam.get(&id).cloned());
        buttons::classify_with(buttons::lookup(buttons::db(), &who), &who, folder.as_deref(), det, st)
    }).collect();
    rows.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    rows
}

/// A saved reading is still good when the sizes it was made from are all still there.
fn inputdet_same(saved: &str, now: &str) -> bool {
    let n: Vec<&str> = now.split(':').collect();
    let s: Vec<&str> = saved.split(':').collect();
    // `detect` writes the file count and then the sizes of what it read; `stamp_of` writes the same kinds of sizes
    s.first() == n.first() && s[1..].iter().all(|x| n[1..].contains(x))
}

fn buttons_cache(h: &tauri::AppHandle) -> Option<std::path::PathBuf> { h.path().app_data_dir().ok().map(|d| d.join("buttons-check.json")) }

fn buttons_saved(h: &tauri::AppHandle) -> Vec<buttons::Row> {
    buttons_cache(h).and_then(|p| std::fs::read_to_string(p).ok()).and_then(|t| serde_json::from_str::<Vec<buttons::Row>>(&t).ok()).unwrap_or_default()
}

/// The library check, saved so the overview opens at once. Runs in the background after every scan and on demand;
/// tells the interface (`buttons-checked`) when it is done.
fn buttons_check_save(h: &tauri::AppHandle, games: &[Game]) -> Vec<buttons::Row> {
    use tauri::Emitter;
    let rows = buttons_rows(games, &buttons_saved(h));
    if let Some(p) = buttons_cache(h) { if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); } let _ = std::fs::write(p, serde_json::to_string(&rows).unwrap_or_default()); }
    let _ = h.emit("buttons-checked", rows.len());
    rows
}

/// "Button style for your games": the saved check, or a fresh one.
#[tauri::command]
async fn buttons_overview(app: Shared<'_>, h: tauri::AppHandle, refresh: bool) -> Result<Vec<buttons::Row>, String> {
    if !refresh {
        // a check saved by an older version has no states: it is made again
        let rows = buttons_saved(&h);
        if !rows.is_empty() && rows.iter().all(|r| !r.state.is_empty()) { return Ok(rows) }
    }
    let games = app.lock().map_err(err)?.store.list_games().map_err(err)?;
    tauri::async_runtime::spawn_blocking(move || buttons_check_save(&h, &games)).await.map_err(err)
}

#[derive(Serialize)]
struct RestoreReport { restored: usize, failed: Vec<String> }

/// Undoes every automatic settings change, from the backups. Files that failed stay on the list.
#[tauri::command(async)]
fn buttons_restore_all(app: Shared) -> Result<RestoreReport, String> {
    let a = app.lock().map_err(err)?;
    let files = buttons_log(&a);
    let mut restored = 0; let mut failed = Vec::new(); let mut left = Vec::new();
    for f in &files {
        let (n, bad) = buttons::restore_files(std::slice::from_ref(f));
        restored += n;
        // a file whose backup is gone or that vanished has nothing more to undo
        if !bad.is_empty() { failed.extend(bad); if f.is_file() && crate::configs::backup_of(f).is_file() { left.push(f.to_string_lossy().to_string()) } }
    }
    a.store.set_setting(None, "buttons_log", &serde_json::to_string(&left).unwrap_or_default()).map_err(err)?;
    Ok(RestoreReport { restored, failed })
}

/// How a game starts now, in words, for the Start settings.
#[tauri::command(async)]
fn launch_info(app: Shared, id: String) -> Result<String, String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    // as found: without the person's own program or options, but with the launcher choice
    let over: Option<Override> = a.store.get_setting(None, &format!("launch:{}", g.id.0)).map_err(err)?.and_then(|j| serde_json::from_str(&j).ok());
    let line = |l: &run::LaunchSpec| format!("{} {}", l.program.display(), l.args.join(" ")).trim().to_string();
    // a learned start (and nothing chosen by hand) says so: "learned|<program and options>"
    if over.as_ref().map(|o| o.exe.trim().is_empty() && !o.keep_launcher).unwrap_or(true) {
        if let Some((s, true)) = spec_for(&a, &g)? { return Ok(format!("learned|{}", line(&s))) }
    }
    Ok(launch_spec_with(&g, !over.map(|o| o.keep_launcher).unwrap_or(false)).map(|l| line(&l)).unwrap_or_else(|| "Not known yet".into()))
}

/// The anonymous report exactly as it would be sent, for the person to read first.
#[tauri::command]
async fn telemetry_preview(app: Shared<'_>) -> Result<String, String> {
    let (extra, added) = { let a = app.lock().map_err(err)?; (a.store.get_setting(None, "scan_roots").map_err(err)?.unwrap_or_default(), customs(&a).len()) };
    let r = tauri::async_runtime::spawn_blocking(move || telemetry::build(&extra, added)).await.map_err(err)?;
    serde_json::to_string_pretty(&r).map_err(err)
}

/// Sends the report when it is on and a week has passed. Ok(false): nothing was due or allowed.
#[tauri::command]
async fn telemetry_tick(app: Shared<'_>) -> Result<bool, String> {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (on, last, extra, added) = {
        let a = app.lock().map_err(err)?;
        let get = |k: &str| a.store.get_setting(None, k).ok().flatten().unwrap_or_default();
        (get("telemetry") == "on", get("telemetry_last").parse::<u64>().unwrap_or(0), get("scan_roots"), customs(&a).len())
    };
    if !on || telemetry::URL.is_none() || now.saturating_sub(last) < 7 * 86400 { return Ok(false) }
    tauri::async_runtime::spawn_blocking(move || telemetry::send(&telemetry::build(&extra, added))).await.map_err(err)??;
    app.lock().map_err(err)?.store.set_setting(None, "telemetry_last", &now.to_string()).map_err(err)?;
    Ok(true)
}

/// Whether this build can send reports at all.
#[tauri::command(async)]
fn telemetry_ready() -> bool { telemetry::URL.is_some() }

/// Adds any program as a game. Title empty: a name from its folder.
#[tauri::command(async)]
fn add_game(app: Shared, title: String, exe: String, args: String) -> Result<String, String> {
    let a = app.lock().map_err(err)?;
    let mut path = std::path::PathBuf::from(exe.trim().trim_matches('"'));
    let store_link = obsydyn_adapters::shortcut::store_link(exe.trim().trim_matches('"'));
    if !store_link && !path.exists() && path.components().count() > 1 { return Err(format!("{} was not found", path.display())) }
    let title = if title.trim().is_empty() { obsydyn_adapters::title_for(&path) } else { title.trim().to_string() };
    // a shortcut (.lnk, .url) is not a program: what it leads to is added
    let (mut args, mut cwd) = (args, String::new());
    if let Some(s) = obsydyn_adapters::shortcut::resolve(&path) {
        let s = s?;
        path = s.target.into();
        args = format!("{} {args}", s.args).trim().to_string();
        cwd = s.cwd;
    }
    let mut list = customs(&a);
    let key: String = format!("{}-{}", title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).take(24).collect::<String>(), list.len() + 1);
    let c = Custom { key, title, exe: path.to_string_lossy().into(), args };
    let g = custom_game(&c);
    list.push(c);
    a.store.set_setting(None, "custom_games", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    a.store.upsert_game(&g).map_err(err)?;
    // the shortcut's working folder shows on the game's page with its other start settings
    if !cwd.is_empty() && std::path::Path::new(&cwd).is_dir() {
        let over = serde_json::to_string(&Override { cwd, ..Default::default() }).map_err(err)?;
        a.store.set_setting(None, &format!("launch:{}", g.id.0), &over).map_err(err)?;
    }
    Ok(g.id.0)
}

/// Where a game's folder would go, or why it stays: (folder, Obsydyn's games folder) or an error.
#[tauri::command(async)]
fn relocate_check(app: Shared, exe: String) -> Result<(String, String), String> {
    let root = app.lock().map_err(err)?.store.get_setting(None, "games_dir").map_err(err)?.filter(|s| !s.trim().is_empty()).map(std::path::PathBuf::from).unwrap_or_else(relocate::default_dir);
    let dir = relocate::game_folder(std::path::Path::new(exe.trim().trim_matches('"')))?;
    Ok((dir.display().to_string(), root.display().to_string()))
}
/// Copies or moves an added game's folder into Obsydyn's games folder; returns the program's new path.
#[tauri::command]
async fn relocate_game(app: Shared<'_>, h: tauri::AppHandle, exe: String, mv: bool) -> Result<String, String> {
    let root = app.lock().map_err(err)?.store.get_setting(None, "games_dir").map_err(err)?.filter(|s| !s.trim().is_empty()).map(std::path::PathBuf::from).unwrap_or_else(relocate::default_dir);
    let exe = std::path::PathBuf::from(exe.trim().trim_matches('"'));
    tauri::async_runtime::spawn_blocking(move || {
        let tell = progress_to(&h, "relocate");
        relocate::relocate(&exe, &root, mv, &|d, t| tell((d / 1_048_576) as usize, (t / 1_048_576).max(1) as usize, "MB"))
    }).await.map_err(err)?.map(|p| p.display().to_string())
}

/// Removes a game the person added by hand.
#[tauri::command(async)]
fn remove_game(app: Shared, id: String) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    // a game a folder scan found: left out from now on
    if identx::remove_folder_game(&a, &id)? { return Ok(()) }
    let list: Vec<Custom> = customs(&a).into_iter().filter(|c| format!("native:custom:{}", c.key) != id).collect();
    a.store.set_setting(None, "custom_games", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    a.store.mark_missing(&GameId(id), true).map_err(err)?;
    Ok(())
}

#[derive(Serialize)]
struct LaunchResult {
    ok: bool,
    /// "started", "need_approval", "blocked", "no_launcher", "switch_blocked" or "error"
    status: &'static str,
    message: String,
}

fn refuse(status: &'static str, message: &str) -> LaunchResult {
    LaunchResult { ok: false, status, message: message.into() }
}

/// Games that are on their way to start (between the check and the entry in `runs`, which has awaits and
/// a hook of up to 2 minutes in it). A second start of the same game is refused meanwhile.
static STARTING: std::sync::LazyLock<Mutex<std::collections::HashSet<String>>> = std::sync::LazyLock::new(Default::default);

/// What a failed start says. Windows' code 740: the program asks for administrator rights, which
/// Obsydyn does not raise on its own.
fn start_error(e: &str) -> String {
    if cfg!(windows) && e.contains("os error 740") { "This game needs administrator rights. Obsydyn does not start programs as administrator: change the game's compatibility settings, or start it yourself.".into() } else { format!("Could not start: {e}") }
}

/// Starts that were given up on: when the game still shows up within this time, it counts as running again.
/// Games found running whose programs cannot be followed: not tried again while they run.
static UNSEEN: std::sync::LazyLock<Mutex<std::collections::HashSet<String>>> = std::sync::LazyLock::new(Default::default);
static LATE: Mutex<Vec<(String, Running)>> = Mutex::new(Vec::new());
const LATE_FOR: std::time::Duration = std::time::Duration::from_secs(20 * 60);

fn late_runs(a: &mut App) {
    let mut late = LATE.lock().unwrap_or_else(|e| e.into_inner());
    let now = obsydyn_core::store::unix_now();
    for (game, mut r) in std::mem::take(&mut *late) {
        // started again meanwhile, or too long ago
        if a.runs.contains_key(&game) || r.handle.elapsed() > LATE_FOR { continue }
        // looked for every few seconds only
        if now - r.beat >= 3 { r.beat = now; r.handle.try_wait(); }
        if r.handle.starting() { late.push((game, r)); continue }
        r.handle.restart_clock();
        r.row = a.store.begin_play(&r.profile, &GameId(game.clone()), now).unwrap_or(0);
        (r.started, r.was_starting) = (now, false);
        a.runs.insert(game, r);
    }
}

/// The place of a starting game; freed on every way out, errors included.
struct Starting(String);
impl Starting {
    fn reserve(game: &str) -> Option<Starting> {
        STARTING.lock().unwrap_or_else(|e| e.into_inner()).insert(game.to_string()).then(|| Starting(game.to_string()))
    }
}
impl Drop for Starting {
    fn drop(&mut self) { STARTING.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.0); }
}

#[cfg(test)]
mod launch_tests {
    use super::Starting;

    #[test]
    fn a_game_that_needs_administrator_rights_says_so() {
        assert_eq!(super::start_error("io: The requested operation requires elevation. (os error 740)").contains("administrator"), cfg!(windows));
        assert_eq!(super::start_error("no such file"), "Could not start: no such file");
    }

    #[test]
    fn a_game_that_is_starting_is_not_started_again() {
        let a = Starting::reserve("test:game-a").expect("free");
        assert!(Starting::reserve("test:game-a").is_none());
        // another game is not held up
        let b = Starting::reserve("test:game-b");
        assert!(b.is_some());
        drop(a);
        // every way out frees the place, an early return with an error too
        let early = |fail: bool| -> Result<(), String> { let _s = Starting::reserve("test:game-a").ok_or("busy")?; if fail { return Err("start failed".into()) } Ok(()) };
        assert!(early(true).is_err());
        assert!(early(false).is_ok());
        assert!(Starting::reserve("test:game-a").is_some());
    }
}

#[tauri::command]
async fn launch(app: Shared<'_>, h: tauri::AppHandle, game: String, profile: i64, approved: bool, pin: Option<String>) -> Result<LaunchResult, String> {
    let (mut spec, mut from_learned) = match plan_launch(&app, &game, profile, approved, pin.as_deref())? { Ok(s) => s, Err(r) => return Ok(r) };
    let Some(_starting) = Starting::reserve(&game) else { return Ok(refuse("already_running", "This game is already running.")) };
    // saves nobody has claimed yet: ask once whose they are (a calm sheet), before anything else changes
    { let a = app.lock().map_err(err)?; spielerspiel::set_root(h.path().app_data_dir().map_err(err)?); if let Some(name) = spielerspiel::claim(&a, &game, profile) { use tauri::Emitter; let _ = h.emit("saves-claimed", name); } if spielerspiel::needs_owner(&a, &game) { return Ok(refuse("save_owner", "Whose saves are these?")) } }
    // "Start without Steam": the game's own program instead (see nosteam.rs)
    let (ask, over) = {
        let a = app.lock().map_err(err)?;
        let ask = a.store.get_game(&GameId(game.clone())).map_err(err)?.and_then(|g| nosteam::ask(&a.store, &g, Some(profile)));
        let over: Option<Override> = a.store.get_setting(None, &format!("launch:{game}")).map_err(err)?.and_then(|j| serde_json::from_str(&j).ok());
        (ask, over)
    };
    let mut direct: Option<nosteam::Run> = None;
    let mut note = "";
    let mut install = None;
    nosteam::take(&game);
    if let Some(q) = ask {
        let auto = q.mode == nosteam::Mode::Auto;
        install = Some(q.install.clone());
        match tauri::async_runtime::spawn_blocking(move || (nosteam::decide(&q), steamacc::steam_running())).await.map_err(err)? {
            (nosteam::Decision::Direct(s), steam_was_running) => {
                if let Some(s) = match &over { Some(o) => o.apply(Some(s)), None => Some(s) } { spec = s; from_learned = false; direct = Some(nosteam::Run { auto, steam_was_running, ended: None }) }
            }
            (nosteam::Decision::Steam(why), _) => note = why.unwrap_or(""),
        }
    }
    // a profile with its own Steam account: Steam is switched to it first (only after every check above passed)
    if direct.is_none() { if let Some(r) = steam_account_for(&app, &h, &game, profile, &spec).await { return Ok(r) } }
    // a moved game or an unplugged drive: in a Flatpak the start itself would not fail, so nothing was said
    if spec.program.is_absolute() && obsydyn_core::host::visible_here(&spec.program) && std::fs::symlink_metadata(&spec.program).is_err_and(|e| e.kind() == std::io::ErrorKind::NotFound) {
        return Ok(refuse("error", &format!("{} was not found", spec.program.display())));
    }
    // only a Flatpak Steam here: there is no `steam` program, its links open through the desktop
    #[cfg(target_os = "linux")]
    if spec.program.as_os_str() == "steam" && proton::on_path("steam").is_none() { spec.program = "xdg-open".into(); }
    // a Windows program on Linux: through umu, Proton or Wine, without Steam
    #[cfg(target_os = "linux")]
    if picked_by_hand(&game, over.as_ref().is_some_and(|o| !o.exe.trim().is_empty())) && !proton::is_windows_program(&spec.program) { spec = runnable(spec); }
    let win_prog = !cfg!(windows) && proton::is_windows_program(&spec.program);
    let spec = if cfg!(windows) || !win_prog { spec } else {
        let prefixes = h.path().app_data_dir().map_err(err)?.join("prefixes");
        let roots = sources::steam_roots();
        // nothing to start a Windows game with (no umu-launcher, no Proton, no Wine): the screen asks once to fetch umu-launcher, then starts the game
        if !toolsetup::declined() && umu::find_umu().is_none() && proton::protons(&roots).is_empty() && proton::on_path("wine").is_none() {
            return Ok(refuse("tools_missing", "A Windows game needs umu-launcher, which is not on this PC yet."))
        }
        // umu-launcher with the game's own Proton settings when it is installed, else Proton or Wine as before
        let mut w = if umu::find_umu().is_some() {
            let (cfg, locale) = { let a = app.lock().map_err(err)?; let c = umu::load_cfg(&a, &game); let l = gamelang::code_for_profile(&a, &game, profile).and_then(|c| umu::locale_for(&c)); (c, l) };
            match umu::wrap(spec, &game, &prefixes, &cfg, &roots, locale) { Ok(Some(s)) => s, Ok(None) => return Err("umu-launcher is not available".into()), Err(e) => return Err(e) }
        } else {
            let mut s = proton::wrap(spec, &game, &prefixes, &roots)?;
            // the game's own switches (sync, Wayland, DLL overrides ...) also apply without umu-launcher
            let cfg = { let a = app.lock().map_err(err)?; umu::load_cfg(&a, &game) };
            for (k, v) in umu::tweak_env(&umu::prefix_dir(&prefixes, &game), &cfg) { s.env.retain(|(e, _)| e != &k); s.env.push((k, v)) }
            s
        };
        // a PlayStation pad for a game that only knows XInput (see padgame.rs); a variable of the person's own wins
        {
            let (g, choice) = { let a = app.lock().map_err(err)?; (a.store.get_game(&GameId(game.clone())).map_err(err)?, a.store.get_setting(Some(&ProfileId(profile)), &format!("btgame:{game}")).ok().flatten().unwrap_or_default()) };
            if let Some(g) = g {
                let mut input = tauri::async_runtime::spawn_blocking(move || padgame::of(&g)).await.map_err(err)?;
                // without Steam there is no Steam Input to translate for the game
                if direct.is_some() { input.steam = false; note = nosteam::OWN_PREFIX }
                if let Some((k, v)) = padgame::proton_env(input, &choice) { if !w.env.iter().any(|(e, _)| e == k) { w.env.push((k.into(), v.into())) } }
            }
        }
        // its own shader cache folder (Proton or Wine without Steam), unless switched off in the game's settings
        if app.lock().map_err(err)?.store.get_setting(None, &format!("shadercache:{game}")).ok().flatten().as_deref() != Some("off") { libx::add_cache_env(&game, &mut w.env) }
        // umu and Proton build their own command: the game's folder is still what is watched
        if direct.is_some() { w.watch = install.clone() }
        w
    };
    // a Steam game started directly (its own launcher skipped) needs Steam running; waiting for it
    // happens without holding the app, so the screen keeps moving
    if spec.env.iter().any(|(k, _)| k == "SteamAppId") {
        if let Some(dir) = spec.watch.clone() { tauri::async_runtime::spawn_blocking(move || run::ensure_steam(&dir)).await.map_err(err)? }
    }
    // a game that goes through Steam while Steam is closed: Steam is opened in the background first, without its window
    else if spec.args.iter().any(|x| x.starts_with("steam://")) {
        let dir = spec.watch.clone();
        tauri::async_runtime::spawn_blocking(move || {
            let roots = sources::steam_roots();
            if let Some(exe) = roots.iter().map(|r| r.join(if cfg!(windows) { "steam.exe" } else { "steam.sh" })).find(|e| e.is_file()) { run::ensure_steam_at(&exe) } else if let Some(d) = dir { run::ensure_steam(&d) }
        }).await.map_err(err)?
    }
    // the game's own command before it starts: runs with a time limit, its output goes to the start log
    let pre = { let a = app.lock().map_err(err)?; libx::pre_of(&libx::hooks_of(&a, &game)) };
    if let Some((cmd, secs)) = pre { let id = game.clone(); tauri::async_runtime::spawn_blocking(move || { libx::run_hook(&id, "before start", &cmd, secs); }).await.map_err(err)?; }
    // a Flatpak asks the PC where its screen is: before the lock is taken, the start then has the answer
    if obsydyn_core::host::in_flatpak() { tauri::async_runtime::spawn_blocking(obsydyn_core::host::screen_env).await.map_err(err)?; }
    // the game folder is read for its language option before the app is locked
    let lang_found = gamelang::look_for_launch(&app, &game, profile);
    let mut a = savex::lock_settled(&app, &game)?;
    // the awaits above gave room for another start of the same game that is not a second click of ours
    if a.runs.contains_key(&game) { return Ok(refuse("already_running", "This game is already running.")) }
    // it runs already without Obsydyn having started it, with another player's saves: they are not taken away under it
    if spielerspiel::in_use_by_other(&a, &game, profile) { return Ok(refuse("already_running", "This game is already running.")) }
    // the chosen upscaler: per game, else for every game
    let up = a.store.get_setting(None, &format!("upscale:{game}")).ok().flatten().filter(|s| !s.is_empty()).or_else(|| a.store.get_setting(None, "upscale").ok().flatten()).unwrap_or_default();
    let mut spec = spec;
    // only programs Obsydyn starts itself take it; a store link starts the game elsewhere
    let link = ["explorer.exe", "xdg-open", "steam"].iter().any(|l| spec.program.as_os_str() == *l);
    if !link { spec.env.extend(upscale::env_for(&up)) }
    // the game's own look through vkBasalt (Linux); Windows uses the ReShade dll in the game folder
    if !link { spec.env.extend(reshade::launch_env(&a, &h, &game)) }
    // performance profile: frame overlay and limit (Linux, MangoHud), screen refresh rate and power profile (undone when the game ends)
    perf_prepare(&a, &h, &game, &mut spec, link, win_prog);
    // button style: for every game with a safe, reversible method (when "automatic" is on, or this game has its own choice);
    // anti-cheat and online games are refused inside apply_auto. Never fatal.
    if let Ok(Some(g)) = a.store.get_game(&GameId(game.clone())) {
        let auto_on = a.store.get_setting(None, "buttons_auto").ok().flatten().as_deref() != Some("false");
        let own = a.store.get_setting(None, &format!("buttons:{}", g.id.0)).ok().flatten().map(|v| !v.is_empty()).unwrap_or(false);
        let (e, style, pad) = button_plan(&a, &g);
        // a game the database does not list but whose folder ships SDL: SDL's documented label hint, for a Nintendo pad only
        if e.is_none() && (auto_on || own) && pad == buttons::Style::Nintendo && !link {
            if let Some(f) = game_folder(&g) {
                let det = inputdet::detect(&f, true);
                let mut env = Vec::new();
                match buttons::apply_detected(&det, style, pad, Some(&f), &mut env) { Some(why) => eprintln!("button style left alone for {}: {why}", g.title), None => spec.env.extend(env) }
            }
        }
        if let (Some(e), true) = (e, auto_on || own) {
            let folder = game_folder(&g);
            let program = Some(spec.program.clone());
            let mut env = Vec::new();
            let o = buttons::apply_auto(&e, style, pad, program.as_deref(), folder.as_deref(), &mut env);
            if !link { spec.env.extend(env); spec.args.extend(o.args.clone()) }
            if !o.files.is_empty() { buttons_log_add(&a, &o.files) }
            if let Some(why) = &o.refused { eprintln!("button style left alone for {}: {why}", g.title) }
            for p in &o.problems { eprintln!("button style: {p}") }
        }
    }
    // game language: the database's method for this game (Steam games are never touched); never fatal
    // this player's own saves are put in place first (backup, checked copy); a failure never stops the game, it only means the saves stay as they are
    if let Err(e) = spielerspiel::before_start(&a, &game, profile) { eprintln!("own saves for {game} not put in place: {e}") }
    // a dated backup of the saves, and the newer cloud copy when the person's own cloud folder has one; never fatal.
    // Only now: before the swap the folder may still hold another player's saves
    savex::on_launch(&a, &game, profile);
    // what an earlier start left changed (a crash, Steam open) goes back before this player's values go in
    zurueck::restore(&a, &game);
    gamelang::on_launch(&a, &game, profile, &mut spec, lang_found.as_ref());
    // the profile's name where the emulator or game keeps its player name; never fatal, never for account games
    playername::on_launch(&a, &game, profile, &spec);
    // how this game takes its language and name (found by the detector): the player's own value, backed up first
    sprachename::on_launch(&a, &game, profile, &mut spec);
    // borderless fullscreen and Lossless Scaling (see borderless.rs and upscale.rs)
    let screen = screen_prepare(&a, &game, &mut spec, &up, link);
    // the person's own programs for this game (see withgame.rs): those that run first, and a note of the rest
    withgame::before_start(&a, Some(&h), &game, &mut spec);
    // Linux: the translated controller stands, so the game is told to leave the real one alone
    linuxpad::launch_env(&mut spec.env);
    // what umu, Proton or Wine say is kept: without it a failed start had no reason
    let started = if run::through_runner(&spec) { run::start_logged(&spec, &libx::run_log(&game)) } else { run::start(&spec) };
    libx::log_start(&a, &game, &spec, started.is_ok(), &match &started { Ok(_) => "Started".to_string(), Err(e) => format!("Could not start: {e}") }, &format!("{}", if a.runs.contains_key(&game) { "already running" } else if spec.learn { "found by scan" } else { "start command" }));
    match started {
        Ok(handle) => {
            let dir = screen_start(&h, &game, &spec, &screen);
            // the play is saved as it begins, so closing Obsydyn or a crash does not lose it
            let now = obsydyn_core::store::unix_now();
            let title = a.store.get_game(&GameId(game.clone())).ok().flatten().map(|g| g.title).unwrap_or_default();
            let window_only = playwatch::is_launcher(&game, &title) && !a.store.accounts().map(|x| x.is_child(profile)).unwrap_or(true);
            let row = if window_only { 0 } else { a.store.begin_play(&ProfileId(profile), &GameId(game.clone()), now).unwrap_or(0) };
            if perfhist::enabled(&a.store) { perfhist::start(&game) }
            if let Some(d) = direct { nosteam::started(&game, d) }
            a.runs.insert(game, Running { handle, profile: ProfileId(profile), from_learned, kept: false, dir, row, started: now, beat: now, was_starting: false, outside: false });
            Ok(LaunchResult { ok: true, status: "started", message: if !note.is_empty() { note.into() } else if direct.is_some() { nosteam::DIRECT.into() } else { "Started".into() } })
        }
        Err(e) => { upscale::ended(&game); withgame::ended(&game); perf::restore(&game); sprachename::start_failed(&a, &game); spielerspiel::after_end(&a, &game, profile); Ok(refuse("error", &start_error(&e.to_string()))) }
    }
}

/// What the screen should look like for this start: borderless, and Lossless Scaling.
struct Screen { title: String, borderless: bool, titleless: bool, scaling: Option<upscale::scaling::Plan>, folder: Option<std::path::PathBuf> }

/// Before the start: the engine's own borderless options (only for a game's own program without
/// anti-cheat) and what lsfg-vk needs on Linux.
fn screen_prepare(a: &App, game: &str, spec: &mut run::LaunchSpec, up: &str, link: bool) -> Screen {
    let get = |k: &str| a.store.get_setting(None, k).ok().flatten().unwrap_or_default();
    let row = a.store.get_game(&GameId(game.to_string())).ok().flatten();
    let title = row.as_ref().map(|g| g.title.clone()).unwrap_or_default();
    let folder = row.as_ref().and_then(game_folder);
    let is_app = game.starts_with("app:");
    let on = match get(&format!("borderless:{game}")).as_str() { "on" => true, "off" => false, _ => match get("borderless").as_str() { "off" => false, "apps" => is_app, _ => true } };
    // not for Steam's games: one that asks for Steam hands its options on, and Steam then stops at a question about them
    if on && cfg!(windows) && !is_app && !link && !game.starts_with("steam:") {
        if let Some(f) = folder.as_deref().filter(|f| spec.program.starts_with(f) && filepatch::anticheat_found(f).is_none()) {
            let extra = borderless::launch_args(buttons::engine_of(f), &spec.args);
            spec.args.extend(extra);
        }
    }
    let either = |k: &str| Some(get(&format!("{k}:{game}"))).filter(|v| !v.is_empty()).unwrap_or_else(|| get(k));
    let all = Some(get("ls_mode")).filter(|v| !v.is_empty()).unwrap_or_else(|| "frame".into());
    let scaling = if is_app || title.is_empty() { None } else { upscale::scaling::plan(up, &get(&format!("ls:{game}")), &all, &either("ls_mult"), &either("ls_type")) };
    if let Some(p) = scaling.filter(|_| !cfg!(windows) && !link) {
        if upscale::scaling::lsfg_vk() && !spec.env.iter().any(|(k, _)| k.starts_with("LSFGVK_")) { spec.env.extend(upscale::scaling::lsfg_env(p)) }
    }
    if cfg!(windows) && scaling.is_none() && !title.is_empty() { upscale::lossless_off(&title) }
    let titleless = spec.args.iter().any(|a| a.eq_ignore_ascii_case("-popupwindow"));
    Screen { title, borderless: on, titleless, scaling, folder }
}

/// After the start: the window watcher and Lossless Scaling. Returns the folder the game runs from.
fn screen_start(h: &tauri::AppHandle, game: &str, spec: &run::LaunchSpec, screen: &Screen) -> Option<std::path::PathBuf> {
    let dir = spec.watch.clone().or_else(|| spec.cwd.clone()).or_else(|| spec.program.parent().map(|p| p.to_path_buf()).filter(|p| p.is_dir()));
    let Some(from) = dir.clone() else { return dir };
    // a program straight in Downloads, the desktop or a folder full of games: its neighbours are not this game
    if sharedfolder::shared(&from) { return dir }
    if screen.borderless {
        let (h, key, title) = (h.clone(), format!("borderless_hint:{game}"), screen.title.clone());
        borderless::watch(game, from.clone(), game.starts_with("app:"), screen.titleless, move || {
            use tauri::{Emitter, Manager};
            let app = h.state::<Mutex<App>>();
            let Ok(a) = app.lock() else { return };
            // said once for each game
            if a.store.get_setting(None, &key).ok().flatten().is_none() && h.emit("fullscreen-hint", title).is_ok() { let _ = a.store.set_setting(None, &key, "1"); }
        });
    }
    if let (Some(plan), true) = (screen.scaling, cfg!(windows)) {
        upscale::start_lossless(game.to_string(), screen.title.clone(), spec.watch.clone().or_else(|| screen.folder.clone()).filter(|f| f.is_dir()).unwrap_or(from), spec.program.clone(), plan, {
            let (h, key, title) = (h.clone(), format!("lossless_hint:{game}"), screen.title.clone());
            move || {
                use tauri::{Emitter, Manager};
                let app = h.state::<Mutex<App>>();
                let Ok(a) = app.lock() else { return };
                // said once for each game
                if a.store.get_setting(None, &key).ok().flatten().is_none() && h.emit("lossless-hint", title).is_ok() { let _ = a.store.set_setting(None, &key, "1"); }
            }
        });
    }
    dir
}

/// Takes Obsydyn's profiles out of Lossless Scaling's settings again.
#[tauri::command]
async fn lossless_restore() -> Result<(), String> { tauri::async_runtime::spawn_blocking(upscale::restore_lossless).await.map_err(|e| e.to_string())? }

/// The game's performance profile (page: Performance), applied just before it starts.
fn perf_prepare(a: &App, h: &tauri::AppHandle, game: &str, spec: &mut run::LaunchSpec, link: bool, win_prog: bool) {
    let get = |k: String| a.store.get_setting(None, &k).ok().flatten().unwrap_or_default();
    let p = perf::parse_profile(&get(format!("perf:{game}")));
    let show = perf::hud_on(&p, get("perf_hud".into()) == "true");
    if !perf::apply(game, &p).is_empty() { eprintln!("performance profile applied for {game}") }
    if link { return }
    if cfg!(windows) {
        if show {
            perf::set_handle(h);
            let _ = perf::overlay_show(h);
            if let Some(n) = spec.program.file_name().and_then(|n| n.to_str()) { if let Err(e) = perf::monitor_start(game, n) { eprintln!("frame rate: {e}") } }
        } else if perfhist::enabled(&a.store) && perf::find_presentmon().is_some() {
            // no overlay, but the history wants the frame rate when PresentMon is there
            if let Some(n) = spec.program.file_name().and_then(|n| n.to_str()) { let _ = perf::monitor_start(game, n); }
        }
        return;
    }
    let env = perf::mango_env(show, p.cap);
    if env.is_empty() { return }
    spec.env.extend(env);
    // a Linux program (not through Proton) needs MangoHud's wrapper for OpenGL games too
    if !win_prog && spec.program.is_absolute() && perf::on_path("mangohud") {
        let prog = std::mem::replace(&mut spec.program, std::path::PathBuf::from("mangohud"));
        spec.args.insert(0, prog.display().to_string());
    }
}

/// Switches Steam to the profile's own account when the game goes through Steam and Steam is signed in as
/// someone else. None: nothing to do, or done. Some: the reason the game must not start yet.
async fn steam_account_for(app: &Shared<'_>, h: &tauri::AppHandle, game: &str, profile: i64, spec: &run::LaunchSpec) -> Option<LaunchResult> {
    use tauri::Emitter;
    let (account, busy) = {
        let a = app.lock().ok()?;
        let g = a.store.get_game(&GameId(game.to_string())).ok().flatten()?;
        let via_steam = g.source == obsydyn_core::Source::Steam || spec.env.iter().any(|(k, _)| k == "SteamAppId");
        if !via_steam || a.store.get_setting(None, "steam_personal").ok().flatten().as_deref() != Some("true") { return None }
        let acc = a.store.get_setting(Some(&ProfileId(profile)), "steam_user").ok().flatten().filter(|s| !s.is_empty())?;
        (acc, !a.runs.is_empty())
    };
    let who = account.clone();
    let (plan, found) = tauri::async_runtime::spawn_blocking(move || steamacc::plan(&account)).await.ok()?;
    let name = found.as_ref().map(|f| f.persona.clone()).unwrap_or(who);
    match plan {
        steamacc::Plan::Ready | steamacc::Plan::NoSteam => None,
        steamacc::Plan::NotRemembered => Some(refuse("steam_account", &name)),
        steamacc::Plan::Switch => {
            // closing Steam would end the game that runs through it
            if busy { return Some(refuse("switch_blocked", "Close the running game before Steam switches to another account.")) }
            let target = found?;
            let (hh, nm) = (h.clone(), name.clone());
            let r = tauri::async_runtime::spawn_blocking(move || steamacc::switch(&target, &|pct, step| { let _ = hh.emit("steam-switch", serde_json::json!({ "name": nm, "pct": pct, "step": step })); })).await;
            match r { Ok(Ok(())) => { let _ = h.emit("steam-switch", serde_json::json!({ "name": name, "pct": 100, "step": "Done" })); None } Ok(Err(e)) => Some(refuse("error", &e)), Err(e) => Some(refuse("error", &e.to_string())) }
        }
    }
}

/// Whether this profile may start the game, and how it starts.
fn plan_launch(app: &Shared, game: &str, profile: i64, approved: bool, pin: Option<&str>) -> Result<Result<(run::LaunchSpec, bool), LaunchResult>, String> {
    let a = app.lock().map_err(err)?;
    let game = game.to_string();
    let gid = GameId(game.clone());
    let pid = ProfileId(profile);
    if familyx::pin_waiting(&a) { return Ok(Err(refuse("blocked", "Enter your PIN first."))) }
    let Some(g) = a.store.get_game(&gid).map_err(err)? else { return Ok(Err(refuse("error", "Unknown game"))) };
    // never a second copy of a game that is still running (the interface brings the running one forward)
    if a.runs.contains_key(&game) { return Ok(Err(refuse("already_running", "This game is already running."))) }
    let other_running = a.runs.iter().any(|(k, r)| k != &game && r.profile != pid);
    let allow_switch = a.store.get_setting(None, "allow_switch").map_err(err)?.as_deref() == Some("true");
    if !can_switch_profile(other_running, allow_switch) {
        return Ok(Err(refuse("switch_blocked", "Close the running game before another profile starts one.")));
    }
    let is_owner = g.owner.as_ref().map(|o| o == &pid).unwrap_or(true);
    // a "yes" from the parent counts only with the owner's PIN (or when the owner has none)
    let approved = approved && familyx::approval_ok(&a, &g, approved, pin);
    match can_launch(g.share, is_owner, approved) {
        LaunchDecision::Allow => {}
        LaunchDecision::NeedApproval => return Ok(Err(refuse("need_approval", "The owner has to approve this game."))),
        LaunchDecision::Denied(_) => return Ok(Err(refuse("blocked", "The owner does not share this game."))),
    }
    // time of day, daily time and age: checked here, whatever the interface says
    if let Some(r) = familyx::gate(&a, &g, &pid, approved, pin) { return Ok(Err(r)) }
    match spec_for(&a, &g)? {
        Some(s) => Ok(Ok(s)),
        None => Ok(Err(refuse("no_launcher", "Obsydyn does not know how to start this game yet. Set its program on the game page."))),
    }
}

/// A game whose program the person chose: added by hand, found in their own folder, or set on the game page.
#[cfg_attr(windows, allow(dead_code))]
fn picked_by_hand(game: &str, own_program: bool) -> bool { own_program || game.starts_with("native:folder:") || game.starts_with("native:custom:") }

/// A script copied from a Windows disk or unzipped cannot be started by itself: it goes through `sh`.
#[cfg_attr(windows, allow(dead_code))]
fn through_sh(mut s: run::LaunchSpec) -> run::LaunchSpec {
    if s.program.extension().is_some_and(|e| e.eq_ignore_ascii_case("sh")) {
        s.args.insert(0, s.program.display().to_string());
        s.program = "sh".into();
    }
    s
}

/// Sets the owner's execute bit where it is missing (a disk without Unix rights refuses, and needs none).
#[cfg(target_os = "linux")]
fn runnable(s: run::LaunchSpec) -> run::LaunchSpec {
    use std::os::unix::fs::PermissionsExt;
    let s = through_sh(s);
    if s.program.is_absolute() {
        if let Ok(m) = std::fs::metadata(&s.program) {
            let mode = m.permissions().mode();
            if m.is_file() && mode & 0o100 == 0 { let _ = std::fs::set_permissions(&s.program, std::fs::Permissions::from_mode(mode | 0o100)); }
        }
    }
    s
}

/// What an earlier play showed about how a game really runs (saved as `learned:<game>`).
#[derive(Serialize, serde::Deserialize)]
struct LearnedStart {
    program: String,
    #[serde(default)]
    args: Vec<String>,
}

/// Games whose real start can be learned: programs started from their folder, and Steam games on
/// Windows that turn out to have a launcher (Linux runs them through Proton).
fn learnable(g: &Game) -> bool {
    // a game with anti-cheat only starts through its store, never by its own program
    if g.exe.as_ref().is_some_and(|e| obsydyn_adapters::has_anticheat(&if e.is_dir() { e.clone() } else { e.parent().map(|p| p.to_path_buf()).unwrap_or_default() })) { return false }
    matches!(g.source, obsydyn_core::Source::Recomp | obsydyn_core::Source::Native | obsydyn_core::Source::Gog) || (g.source == obsydyn_core::Source::Steam && cfg!(windows))
}

/// How a game starts, with the person's changes from its game page, and whether it is a learned start.
fn spec_for(a: &App, g: &Game) -> Result<Option<(run::LaunchSpec, bool)>, String> {
    let over: Option<Override> = a.store.get_setting(None, &format!("launch:{}", g.id.0)).map_err(err)?.and_then(|j| serde_json::from_str(&j).ok());
    let skip = !over.as_ref().map(|o| o.keep_launcher).unwrap_or(false);
    let own_program = over.as_ref().map(|o| !o.exe.trim().is_empty()).unwrap_or(false);
    let learned: Option<LearnedStart> = if skip && !own_program && learnable(g) {
        a.store.get_setting(None, &format!("learned:{}", g.id.0)).map_err(err)?.and_then(|j| serde_json::from_str(&j).ok()).filter(|l: &LearnedStart| std::path::Path::new(&l.program).is_file())
    } else { None };
    let from_learned = learned.is_some();
    let base = match learned {
        Some(l) => {
            let p = std::path::PathBuf::from(&l.program);
            let mut s = run::LaunchSpec { cwd: p.parent().map(|d| d.to_path_buf()), program: p, args: l.args, ..Default::default() };
            if g.source == obsydyn_core::Source::Steam {
                let id = g.native_id.clone().unwrap_or_default();
                s.env = vec![("SteamAppId".into(), id.clone()), ("SteamGameId".into(), id)];
                s.watch = g.exe.clone().filter(|e| e.is_dir());
            }
            Some(s)
        }
        None => launch_spec_with(g, skip).map(|mut s| { s.learn = skip && !own_program && learnable(g) && !s.program.parent().is_some_and(sharedfolder::shared); s }),
    };
    // a start option the developer shipped, chosen on the game's page: Steam's own launch link
    let opt = if g.source == obsydyn_core::Source::Steam { steamws::option_spec(g, a.store.get_setting(None, &format!("steamopt:{}", g.id.0)).map_err(err)?.as_deref()) } else { None };
    let from_learned = from_learned && opt.is_none();
    let base = bakkes::start(a, g, opt.or(base));
    Ok(match over { Some(o) => o.apply(base), None => base }.map(|s| (s, from_learned)))
}

#[derive(Serialize)]
struct RunInfo {
    game: String,
    profile: i64,
    elapsed_secs: u64,
    force_offered: bool,
    /// started through its store, which hasn't opened the game yet
    starting: bool,
    /// what a start through umu is doing: "download", "unpack", "setup", or ""
    phase: &'static str,
    /// not started from Obsydyn: found running
    outside: bool,
}

/// Called about once a second by the UI. Records play time for games that ended.
#[tauri::command(async)]
fn poll_runs(app: Shared) -> Result<(Vec<RunInfo>, Vec<String>), String> {
    let mut a = app.lock().map_err(err)?;
    let mut ended = Vec::new();
    let mut learned_now: Vec<(String, LearnedStart)> = Vec::new();
    let mut booted: Vec<(String, u32)> = Vec::new();
    let mut needs_steam: Vec<String> = Vec::new();
    // closed themselves right after a direct start: Steam is about to bring them back
    let mut held: std::collections::HashSet<String> = Default::default();
    late_runs(&mut a);
    for (k, r) in a.runs.iter_mut() {
        let mut done = r.handle.try_wait().is_some();
        if let Some(d) = nosteam::get(k) {
            // the program is gone and nothing from its folder ever showed up
            done = done || r.handle.gone_early();
            // a crash is not a request for Steam: nothing is waited for or repeated
            if done && r.handle.crashed() { nosteam::take(k); }
            else if done && nosteam::hold(k, r.handle.elapsed().as_secs(), steamacc::steam_running, r.handle.quit_was_asked()) {
                done = false;
                held.insert(k.clone());
            } else if !done && d.ended.is_some() {
                // Steam has started it again: from here on it is a play like any other
                nosteam::take(k);
                needs_steam.push(k.clone());
            }
        }
        let starting = !done && (r.handle.starting() || held.contains(k));
        if r.was_starting && !starting && !done { booted.push((k.clone(), r.handle.elapsed().as_secs() as u32)) }
        r.was_starting = starting;
        if done {
            ended.push(k.clone());
        } else if !r.kept && !r.from_learned {
            let steam = k.starts_with("steam:");
            if let Some(l) = r.handle.learned(steam) {
                r.kept = true;
                learned_now.push((k.clone(), LearnedStart { program: l.program.to_string_lossy().to_string(), args: l.args }));
            }
        }
    }
    // from here on nothing returns early: the list of ended games must always reach the interface
    for k in needs_steam {
        if let Err(e) = a.store.set_setting(None, &format!("needssteam:{k}"), "1") { eprintln!("{k} needs Steam: not saved: {e}") }
    }
    for (k, l) in learned_now {
        let saved = serde_json::to_string(&l).map_err(err).and_then(|j| a.store.set_setting(None, &format!("learned:{k}"), &j).map_err(err));
        if let Err(e) = saved { eprintln!("learned start of {k} not saved: {e}") }
    }
    for (k, secs) in booted {
        let key = format!("boot:{k}");
        let old = a.store.get_setting(None, &key).ok().flatten().unwrap_or_default();
        if let Err(e) = a.store.set_setting(None, &key, &boottimes::push(&old, secs)) { eprintln!("start time of {k} not saved: {e}") }
    }
    // heartbeat: a running play's length is written every 30 s
    let now = obsydyn_core::store::unix_now();
    {
        let a = &mut *a;
        for (k, r) in a.runs.iter_mut() {
            if r.row > 0 && !ended.contains(k) && now - r.beat >= 30 {
                let _ = a.store.touch_play(r.row, r.handle.elapsed().as_secs());
                r.beat = now;
            }
        }
    }
    // a store-started game whose own program never showed up did not start: no play, no "Playing" (the id gets a "!")
    let mut not_started: Vec<String> = Vec::new();
    // direct starts that asked for Steam: the screen starts them again, the normal way (the id gets a "~")
    let mut wants_steam: Vec<String> = Vec::new();
    let mut silent: Vec<String> = Vec::new();
    for k in &ended {
        if let Some(r) = a.runs.remove(k) {
            perf::restore(k);
            // not started here: nothing was put in place for it, and the tracker ends its play
            if r.outside { silent.push(k.clone()); continue }
            perfhist::finish(&a.store, k, r.started, r.handle.elapsed().as_secs());
            let direct = nosteam::take(k);
            let again = direct.is_some_and(|d| d.again(r.handle.elapsed().as_secs(), steamacc::steam_running(), r.handle.quit_was_asked()));
            if again { if let Err(e) = a.store.set_setting(None, &format!("needssteam:{k}"), "1") { eprintln!("{k} needs Steam: not saved: {e}") } }
            if again || (direct.is_none() && r.handle.never_started()) {
                // what was put in place for this start goes back as after any start
                spielerspiel::after_end(&a, k, r.profile.0);
                zurueck::restore(&a, k);
                if r.row > 0 { let _ = a.store.drop_play(r.row); }
                if again { wants_steam.push(k.clone()) } else if !r.handle.quit_was_asked() {
                    not_started.push(k.clone());
                    if r.handle.may_come_late() { LATE.lock().unwrap_or_else(|e| e.into_inner()).push((k.clone(), r)) }
                }
                continue;
            }
            // the player's saves go back under that player, and the game's own name and language come back
            spielerspiel::after_end(&a, k, r.profile.0);
            zurueck::restore(&a, k);
            savex::on_end(&a, k, r.profile.0);
            // a learned start that ended at once did not work: back to the usual start next time
            if r.from_learned && r.handle.elapsed().as_secs() < 20 {
                if let Err(e) = a.store.set_setting(None, &format!("learned:{k}"), "") { eprintln!("learned start of {k} not reset: {e}") }
            }
            let secs = r.handle.elapsed().as_secs();
            let saved = if r.row > 0 {
                // a short play may be a store helper handing over: the tracker waits to see the real game
                let ap = &mut *a;
                ap.track.run_ended(&ap.store, k, r.row, r.started, secs, obsydyn_core::store::unix_now()).map_err(err)
            } else if playwatch::is_launcher(k, &a.store.get_game(&GameId(k.clone())).ok().flatten().map(|g| g.title).unwrap_or_default()) {
                Ok(())
            } else { Err("no row".to_string()) };
            // no saved row, or the tracker failed: the play is still written the plain way
            if saved.is_err() {
                if let Err(e) = a.store.record_play(&r.profile, &GameId(k.clone()), secs) { eprintln!("play of {k} not saved: {e}") }
            }
            if let Some((cmd, secs)) = libx::post_of(&libx::hooks_of(&a, k)) { let id = k.clone(); std::thread::spawn(move || { libx::run_hook(&id, "after close", &cmd, secs); }); }
        }
    }
    let mut info = a
        .runs
        .iter()
        .map(|(k, r)| RunInfo { game: k.clone(), profile: r.profile.0, elapsed_secs: r.handle.elapsed().as_secs(), force_offered: r.handle.force_offered(), starting: r.handle.starting() || held.contains(k), phase: if r.handle.starting() && !r.handle.may_come_late() { libx::run_phase(k) } else { "" }, outside: r.outside })
        .collect::<Vec<RunInfo>>();

    // the game started last comes first: the bar, Quit and the overlay act on that one
    info.sort_by_key(|r| r.elapsed_secs);
    for r in &info { withgame::tick(&r.game, r.starting) }
    for k in &ended { withgame::ended(k); upscale::ended(k); borderless::stop(k) }
    esckey::set_game_running(!info.is_empty());
    let ended = ended.into_iter().filter(|k| !silent.contains(k)).map(|k| if not_started.contains(&k) { format!("!{k}") } else if wants_steam.contains(&k) { format!("~{k}") } else { k }).collect();
    Ok((info, ended))
}

#[tauri::command(async)]
fn quit_game(app: Shared, game: String) -> Result<(), String> {
    let mut a = app.lock().map_err(err)?;
    if let Some(r) = a.runs.get_mut(&game) {
        r.handle.request_quit().map_err(err)?;
    }
    Ok(())
}

#[tauri::command(async)]
fn force_quit(app: Shared, game: String) -> Result<(), String> {
    let mut a = app.lock().map_err(err)?;
    if let Some(r) = a.runs.get_mut(&game) {
        r.handle.force_kill().map_err(err)?;
    }
    Ok(())
}

/// Every saved play of a profile: (game, start, end, seconds), oldest first.
#[tauri::command(async)]
fn play_log(app: Shared, profile: i64) -> Result<Vec<(String, i64, i64, u64)>, String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    a.store.play_log(&ProfileId(profile)).map_err(err)
}

/// Looks every few seconds for installed games that run without Obsydyn having started them (or whose
/// store helper ended at once), and saves their plays. Called by the UI's poll loop.
#[tauri::command(async)]
fn track_external(app: Shared, profile: i64) -> Result<Vec<String>, String> {
    let mut a = app.lock().map_err(err)?;
    let now = obsydyn_core::store::unix_now();
    let a = &mut *a;
    // game folders, looked up again once a minute
    if now - a.folders_at >= 60 {
        a.folders = playwatch::watch_folders(&a.store.list_games().map_err(err)?);
        a.folders_at = now;
    }
    let mut starts = a.scanner.running_starts(&a.folders);
    let games: Vec<(String, String)> = a.store.list_games().map_err(err)?.into_iter().map(|g| (g.id.0, g.title)).collect();
    a.watcher.look(&a.folders, &games, &mut starts);
    let found: std::collections::HashSet<String> = starts.keys().cloned().collect();
    // a launcher started from here keeps no play row of its own, so its game is not "busy"
    let busy: std::collections::HashSet<String> = a.runs.iter().filter(|(_, r)| r.row > 0).map(|(id, _)| id.clone()).collect();
    a.track.tick_at(&a.store, now, &ProfileId(profile), &found, &busy, &starts).map_err(err)?;
    // what runs without Obsydyn having started it: the screen may give it the virtual controller too
    let mut outside: Vec<String> = found.difference(&busy).cloned().collect();
    outside.sort();
    // it gets the bar, the PS button and Quit like a game started here
    for id in &outside {
        if a.runs.contains_key(id) || UNSEEN.lock().is_ok_and(|u| u.contains(id)) { continue }
        let Some(dir) = a.folders.iter().find(|(g, _)| g == id).map(|(_, d)| d.clone()) else { continue };
        let Some(g) = a.store.get_game(&GameId(id.clone())).ok().flatten() else { continue };
        if playwatch::is_launcher(id, &g.title) { continue }
        let Some(mut spec) = launch_spec_with(&g, false) else { continue };
        spec.watch = Some(dir.clone());
        let started = starts.get(id).copied().filter(|s| *s > 0 && *s <= now).unwrap_or(now);
        match run::follow(&spec, (now - started).clamp(0, 86_400) as u64) {
            Some(handle) => { a.runs.insert(id.clone(), Running { handle, profile: ProfileId(profile), from_learned: false, kept: true, dir: Some(dir), row: 0, started, beat: now, was_starting: false, outside: true }); }
            None => { if let Ok(mut u) = UNSEEN.lock() { u.insert(id.clone()); } }
        }
    }
    if let Ok(mut u) = UNSEEN.lock() { u.retain(|id| found.contains(id)) }
    Ok(outside)
}

#[tauri::command(async)]
fn play_times(app: Shared, profile: i64) -> Result<BTreeMap<String, u64>, String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    a.store.play_times(&ProfileId(profile)).map_err(err)
}

#[tauri::command(async)]
fn top_row(app: Shared, profile: i64) -> Result<Vec<String>, String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    Ok(a.store.top_row(&ProfileId(profile)).map_err(err)?.into_iter().map(|g| g.0).collect())
}

/// Power actions for the Power tile: sleep, restart, shut down, or leave Obsydyn.
#[tauri::command(async)]
fn power(app_handle: tauri::AppHandle, what: String) -> Result<(), String> {
    callx::goodbye(&app_handle);
    #[cfg(windows)]
    use std::process::Command;
    #[cfg(windows)]
    let r = match what.as_str() {
        "sleep" => Command::new("rundll32").args(["powrprof.dll,SetSuspendState", "0,1,0"]).spawn(),
        "restart" => Command::new("shutdown").args(["/r", "/t", "0"]).spawn(),
        "shutdown" => Command::new("shutdown").args(["/s", "/t", "0"]).spawn(),
        "exit" => { app_handle.exit(0); return Ok(()) }
        _ => return Err("unknown power action".into()),
    };
    #[cfg(not(windows))]
    let r = match what.as_str() {
        "sleep" => obsydyn_core::host::command("systemctl").arg("suspend").spawn(),
        "restart" => obsydyn_core::host::command("systemctl").arg("reboot").spawn(),
        "shutdown" => obsydyn_core::host::command("systemctl").arg("poweroff").spawn(),
        "exit" => { app_handle.exit(0); return Ok(()) }
        _ => return Err("unknown power action".into()),
    };
    r.map(|_| ()).map_err(err)
}

/// Desktop mode: Obsydyn is minimized; the Guide button or the Windows key brings it back.
#[tauri::command(async)]
fn to_desktop(window: tauri::WebviewWindow) -> Result<(), String> {
    homekey::to_desktop(&window).map_err(err)
}

#[tauri::command(async)]
fn set_fullscreen(window: tauri::WebviewWindow, on: bool) -> Result<(), String> {
    window.set_fullscreen(on).map_err(err)
}

/// How the host starts Obsydyn: a Flatpak through flatpak (its /app/bin is only inside the sandbox),
/// an AppImage through its own file, otherwise the program itself.
#[cfg(not(windows))]
fn host_exec(exe: &std::path::Path) -> String {
    if obsydyn_core::host::in_flatpak() { return format!("flatpak run {}", std::env::var("FLATPAK_ID").unwrap_or_else(|_| "dev.obsydyn.app".into())) }
    let p = std::env::var("APPIMAGE").ok().map(std::path::PathBuf::from).unwrap_or_else(|| exe.to_path_buf());
    let p = p.display().to_string();
    if p.contains(' ') { format!("\"{p}\"") } else { p }
}

/// Start Obsydyn with the system: a Run key on Windows, an autostart entry on Linux.
#[tauri::command(async)]
fn set_autostart(on: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(err)?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        // no console window flashing up
        let mut reg = Command::new("reg");
        reg.creation_flags(0x0800_0000);
        if on {
            let status = reg.args(["add", RUN, "/v", "Obsydyn", "/t", "REG_SZ", "/d"]).arg(format!("\"{}\" --boot", exe.display())).arg("/f").status().map_err(err)?;
            if !status.success() { return Err(format!("reg add: {status}")) }
        } else {
            // fails when there is no entry, which is what was asked for
            reg.args(["delete", RUN, "/v", "Obsydyn", "/f"]).status().map_err(err)?;
        }
    }
    #[cfg(not(windows))]
    {
        let home = std::env::var("HOME").map_err(err)?;
        let dir = std::path::PathBuf::from(home).join(".config/autostart");
        let file = dir.join("obsydyn.desktop");
        if on {
            std::fs::create_dir_all(&dir).map_err(err)?;
            let body = format!("[Desktop Entry]
Type=Application
Name=Obsydyn
Exec={} --boot
X-GNOME-Autostart-enabled=true
", host_exec(&exe));
            std::fs::write(&file, body).map_err(err)?;
        } else if file.exists() {
            std::fs::remove_file(&file).map_err(err)?;
        }
    }
    Ok(())
}

/// Uninstalling removes the start entry but keeps the settings: when the switch is on and the entry is gone, it is
/// set again. An entry that is there is left alone, and nothing is switched on for someone who had it off.
fn repair_autostart(store: &Store) {
    #[cfg(windows)]
    let present = obsydyn_core::host::command("reg").args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", "/v", "Obsydyn"]).output().map(|o| o.status.success());
    #[cfg(not(windows))]
    let present = std::env::var("HOME").map(|h| std::path::Path::new(&h).join(".config/autostart/obsydyn.desktop").exists());
    // unknown (the question failed) counts as present
    if autostart_missing(store.get_setting(None, "autostart").ok().flatten().as_deref(), present.unwrap_or(true)) {
        if let Err(e) = set_autostart(true) { eprintln!("start with the system not set again: {e}") }
    }
}

fn autostart_missing(setting: Option<&str>, present: bool) -> bool { setting == Some("true") && !present }

mod free;
pub mod recorder;
mod setup;
mod fkeys;
mod sysctl;
mod netctl;
mod btctl;
mod voice;
mod dictate;
mod art;
mod screens;
mod nightpc;
mod phoneprices;

/// SteamGridDB artwork for one game, with the person's own key.
#[tauri::command]
async fn sgdb_art(key: String, title: String, steam: Option<String>) -> Result<art::Art, String> {
    tauri::async_runtime::spawn_blocking(move || art::sgdb(&key, &title, steam.as_deref())).await.map_err(err)?
}

/// Artwork other launchers on this PC already know (RecompLauncher's catalog), by game id: no network.
#[tauri::command]
async fn local_art() -> Vec<(String, [Option<String>; 3])> {
    tauri::async_runtime::spawn_blocking(sources::local_art).await.unwrap_or_default()
}

/// Steam app id of a game with this exact name, for artwork without a key.
/// A cover from the web (the game's Wikipedia article) for games no store knows.
#[tauri::command]
async fn web_art(title: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || art::web_art(&title)).await.ok().flatten()
}

#[tauri::command]
async fn steam_find(title: String, developer: Option<String>) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || art::steam_find(&title, developer.as_deref().unwrap_or_default())).await.map_err(err)?
}

#[tauri::command]
async fn display_info() -> sysctl::Display {
    tauri::async_runtime::spawn_blocking(sysctl::display).await.unwrap_or_default()
}

#[tauri::command]
async fn set_display_mode(w: u32, h: u32, hz: u32, keep: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || sysctl::set_mode(&sysctl::Mode { w, h, hz }, keep)).await.map_err(err)?
}

#[tauri::command]
async fn audio_info() -> sysctl::Audio {
    tauri::async_runtime::spawn_blocking(sysctl::audio).await.unwrap_or_default()
}

#[tauri::command]
async fn set_volume(v: f32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || sysctl::set_volume(v)).await.map_err(err)?
}

#[tauri::command]
async fn set_audio_output(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || sysctl::set_output(&id)).await.map_err(err)?
}

#[tauri::command]
async fn system_info() -> setup::SysInfo {
    tauri::async_runtime::spawn_blocking(setup::info).await.unwrap_or_default()
}

#[tauri::command]
async fn create_os_user(name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || setup::create_user(&name)).await.map_err(err)?
}

/// Family account, automatic sign-in and what it opens into. One elevated step.
#[tauri::command]
async fn setup_pc(user: Option<String>, mode: String, autologin: bool, session: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || setup::apply(user.as_deref(), &mode, autologin, session.as_deref())).await.map_err(err)?
}

/// Wi-Fi and cable status with the networks in range. scan = look again (a few seconds).
#[tauri::command]
async fn net_info(scan: bool) -> netctl::NetInfo {
    tauri::async_runtime::spawn_blocking(move || netctl::info(scan)).await.unwrap_or_default()
}

/// The password is handed to the system and goes no further: not stored, not logged.
#[tauri::command]
async fn net_connect(ssid: String, password: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || netctl::connect(&ssid, password.as_deref())).await.map_err(err)?
}

#[tauri::command]
async fn net_forget(ssid: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || netctl::forget(&ssid)).await.map_err(err)?
}

#[tauri::command]
async fn net_disconnect() -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(netctl::disconnect).await.map_err(err)?
}

#[tauri::command]
async fn net_wifi_power(on: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || netctl::wifi_power(on)).await.map_err(err)?
}

/// Bluetooth devices. scan_secs > 0 looks for nearby ones first.
#[tauri::command]
async fn bt_info(scan_secs: u32) -> btctl::BtInfo {
    tauri::async_runtime::spawn_blocking(move || btctl::info(scan_secs)).await.unwrap_or_default()
}

#[tauri::command]
async fn bt_power(on: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || btctl::power(on)).await.map_err(err)?
}

#[tauri::command]
async fn bt_pair(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || btctl::pair(&id)).await.map_err(err)?
}

#[tauri::command]
async fn bt_connect(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || btctl::connect(&id)).await.map_err(err)?
}

#[tauri::command]
async fn bt_disconnect(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || btctl::disconnect(&id)).await.map_err(err)?
}

#[tauri::command]
async fn bt_forget(id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || btctl::forget(&id)).await.map_err(err)?
}

#[tauri::command]
async fn voice_info() -> voice::VoiceInfo {
    tauri::async_runtime::spawn_blocking(voice::info).await.unwrap_or_default()
}

/// Listens once. Game titles first; free = any words; words = only these (for "yes").
#[tauri::command]
async fn voice_listen(titles: Vec<String>, words: Vec<String>, free: bool) -> Result<voice::Heard, String> {
    tauri::async_runtime::spawn_blocking(move || voice::listen(titles, words, free)).await.map_err(err)?
}

#[tauri::command(async)]
fn voice_cancel() { voice::cancel() }

/// 0..1, the microphone's loudness right now (the waveform)
#[tauri::command(async)]
fn voice_level() -> f32 { voice::level() }

#[tauri::command(async)]
fn open_os(what: String) -> Result<(), String> {
    setup::open_os(&what)
}

#[tauri::command(async)]
fn open_url(url: String) -> Result<(), String> {
    free::open_url(&url)
}
mod homekey;
mod gamebar;
#[cfg(any(target_os = "linux", test))]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
mod gamebar_linux;
mod esckey;

/// The Store tab's real lists (Steam's front page), in the person's country's currency.
#[tauri::command]
async fn store_feed(cc: String) -> Vec<free::StoreSection> {
    tauri::async_runtime::spawn_blocking(move || free::store_feed(&cc).unwrap_or_default()).await.unwrap_or_default()
}

/// Deals in other stores (CheapShark), prices in US dollars.
#[tauri::command]
async fn store_deals(stores: String, term: String, sort: String, upper: i64, n: u32) -> Result<Vec<storex::Rich>, String> {
    tauri::async_runtime::spawn_blocking(move || storex::deals(&stores, &term, &sort, upper, n)).await.map_err(err)?
}
/// Games that are free right now in stores other than Steam and Epic.
#[tauri::command]
async fn store_free_more() -> Vec<free::FreeGame> {
    tauri::async_runtime::spawn_blocking(|| storex::free_more().unwrap_or_default()).await.unwrap_or_default()
}
/// One game's price in every store, and the lowest price it ever had.
#[tauri::command]
async fn store_compare(appid: String, title: String, cc: String) -> Result<storex::Compare, String> {
    tauri::async_runtime::spawn_blocking(move || storex::compare(&appid, &title, &cc)).await.map_err(err)?
}
/// How Steam players rate a game.
#[tauri::command]
async fn store_reviews(appid: String) -> Result<Option<storex::Reviews>, String> {
    tauri::async_runtime::spawn_blocking(move || storex::reviews(&appid)).await.map_err(err)?
}
/// The most played games of one genre.
#[tauri::command]
async fn store_genre(genre: String, cc: String) -> Result<Vec<storex::Rich>, String> {
    tauri::async_runtime::spawn_blocking(move || storex::genre(&genre, &cc)).await.map_err(err)?
}
/// Wishlist check: today's price and release state of wishlisted Steam games, and what changed since the last look.
#[tauri::command]
async fn store_wish_check(items: Vec<storex::WishIn>, cc: String) -> Vec<storex::WishNow> {
    tauri::async_runtime::spawn_blocking(move || storex::wish_check(&items, &cc)).await.unwrap_or_default()
}

/// The game's price at Instant Gaming (a key reseller), read from its product page.
#[tauri::command]
async fn store_ig(app: tauri::AppHandle, title: String) -> Result<Option<storex::Offer>, String> {
    let dir = app.path().app_data_dir().map_err(err)?;
    tauri::async_runtime::spawn_blocking(move || igx::offer(&dir, &title)).await.map_err(err)?
}
/// The titles included with PC Game Pass.
#[tauri::command]
async fn store_gamepass() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(storex::gamepass).await.map_err(err)?
}

/// Free games right now from Epic and Steam. One store failing does not hide the other.
#[tauri::command]
async fn free_games() -> Vec<free::FreeGame> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut all = free::epic().unwrap_or_default();
        all.extend(free::steam().unwrap_or_default());
        all
    })
    .await
    .unwrap_or_default()
}

#[tauri::command(async)]
fn set_home_key(on: bool) {
    homekey::set_enabled(on);
}

/// Holding Esc for 3 seconds during a game opens the control center (Windows).
#[tauri::command(async)]
fn set_esc_hold(on: bool) {
    esckey::set_enabled(on);
}

/// The command handler that also remembers which commands arrived last (for hang.log).
fn logged<R: tauri::Runtime>(inner: impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static) -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static {
    move |inv| { hangdiag::note_command(inv.message.command()); inner(inv) }
}

/// Obsydyn closes: an update that finished downloading installs now (not while a game runs, not when the
/// person turned installing by itself off, not a version that stopped responding).
/// Sound, HDR, refresh rate and power plan changed for a game do not stay when Obsydyn closes (perf.rs). Bounded.
fn put_perf_back(app: &tauri::AppHandle) {
    let (mut stays, mut pids, mut dirs) = (false, Vec::new(), Vec::new());
    if let Ok(mut a) = app.state::<Mutex<App>>().try_lock() {
        stays = recorder::stays(&a.store);
        for (id, r) in a.runs.iter_mut() {
            if id.starts_with("app:") || r.handle.try_wait().is_some() { continue }
            pids.push(r.handle.id());
            pids.extend_from_slice(r.handle.game_pids());
            if let Some(d) = r.dir.as_ref().filter(|d| d.components().count() >= 3) { dirs.push(d.clone()) }
        }
    }
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || { perf::at_exit(stays, pids, dirs); let _ = tx.send(()); });
    let _ = rx.recv_timeout(std::time::Duration::from_secs(8));
}

fn install_ready_update(app: &tauri::AppHandle) {
    let Some((file, version)) = update::READY.lock().ok().and_then(|r| r.clone()) else { return };
    if guard::bad_versions().iter().any(|b| *b == version) || !update::newer(&version, update::VERSION) { return }
    let st = app.state::<Mutex<App>>();
    let Ok(mut a) = st.try_lock() else { return };
    if a.store.get_setting(None, "upd_self").ok().flatten().as_deref() == Some("false") || a.runs.values_mut().any(|r| r.handle.try_wait().is_none()) { return }
    // noted as the interface does it, so the next start tells what is new, or counts a try that did not arrive
    for (k, v) in [("upd_from", update::VERSION), ("upd_to", version.as_str()), ("upd_by", "self")] { let _ = a.store.set_setting(None, k, v); }
    drop(a);
    let _ = update::apply_after_exit(&file);
}

/// For the uninstaller (see main.rs).
pub fn forget_accounts() { onlinex::forget_accounts() }

/// For the uninstaller: pads this program hid from games are shown again.
pub fn unhide_pads() {
    if let Some(d) = std::env::var_os("APPDATA") { remap::keep_marker_in(std::path::Path::new(&d).join("dev.obsydyn.app")) }
    remap::recover();
}

pub fn run() {
    // WebView2 blocks sound before the first click or key press. Obsydyn starts by itself with the PC
    // and plays its start sound then, so the web view is told to allow it (every web view of this
    // process, whatever its data folder, gets the same flag).
    #[cfg(windows)]
    {
        let flag = "--autoplay-policy=no-user-gesture-required";
        let old = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").unwrap_or_default();
        if !old.contains(flag) { std::env::set_var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", format!("{old} {flag}").trim()); }
    }
    let args: Vec<String> = std::env::args().collect();
    // a copy of this program that watches the new version after an update (guard.rs)
    if args.iter().any(|a| a == "--guard") { std::process::exit(guard::guard_main(&args)) }
    // the machine-wide start entry passes --autostart: only the family accounts keep it
    if args.iter().any(|a| a == "--autostart") && !setup::autostart_allowed() {
        return;
    }
    // troubleshooting: print what a scan finds and how each game would start, then quit
    if args.iter().any(|a| a == "--suggestions") {
        for x in obsydyn_adapters::windows_suggestions() {
            println!("{:<34} {}", x.title, x.exe.display());
        }
        return;
    }
    if args.iter().any(|a| a == "--screenshot") {
        match shots::grab("Test") { Ok(p) => println!("{}", p.display()), Err(e) => println!("failed: {e}") }
        return;
    }
    if args.iter().any(|a| a == "--configs") {
        for g in sources::scan_all("") {
            let c = configs::find(&g.title, game_folder(&g).as_deref());
            let names: Vec<String> = c.iter().take(4).map(|f| format!("{} ({})", f.name, f.place)).collect();
            println!("{:<36} {:>3}  {}", g.title, c.len(), names.join(", "));
        }
        return;
    }
    if args.iter().any(|a| a == "--trophies") {
        for g in trophies::steam_all(&sources::steam_roots(), "english") {
            let got = g.list.iter().filter(|t| t.earned.is_some()).count();
            println!("{:<14} {got:>3} / {:<3} {}", g.game, g.list.len(), g.list.iter().find(|t| t.earned.is_some()).map(|t| t.name.as_str()).unwrap_or(""));
        }
        return;
    }
    if args.iter().any(|a| a == "--steam-play") {
        for (id, secs, last) in sources::steam_play() { println!("{id:<16} {:>6} min  last {last}", secs / 60) }
        return;
    }
    if args.iter().any(|a| a == "--list-games") {
        for g in sources::scan_all("") {
            let how = launch_spec(&g).map(|l| format!("{} {}", l.program.display(), l.args.join(" "))).unwrap_or_default();
            println!("{:<10} {:<40} {}", g.source.key(), g.title, how);
        }
        return;
    }
    if args.iter().any(|a| a == "--analyze") {
        for c in sources::analyze("") {
            println!("{:<5} {:<34} {:>3}  {}", c.status, c.name, c.games, c.detail);
        }
        return;
    }
    let console = args.iter().any(|a| a == "--console" || a == "--autostart");
    // a start that keeps failing after an update goes back to the version before
    let mut builder = tauri::Builder::default();
    // one window per signed-in user (the name lies under the app id, which a Flatpak may own). Not for the
    // console session, which would hand itself over to a desktop session of the same user and end.
    if !args.iter().any(|a| a == "--console") {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| startx::second_launch(app, &argv)));
    }
    builder
        // after the check above, so that a second launch does not count as a start of a new version
        .plugin(tauri::plugin::Builder::<tauri::Wry, ()>::new("start-guard").setup(|_, _| { if guard::early() { std::process::exit(0) } Ok(()) }).build())
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("clip", |_, req, res| { std::thread::spawn(move || res.respond(clipedit::preview(&req))); })
        .setup(move |app| {
            calibos::guard(app.handle());
            if let Some(w) = app.get_webview_window("main") { callx::allow_media(&w); }
            screenwatch::start(app.handle().clone());
            hangdiag::start(app.handle().clone());
            hangdiag::phase("setup: controller");
            pad::start(app.handle().clone());
            hangdiag::phase("setup: data folder");
            let dir = app.path().app_data_dir()?;
            let _ = std::fs::create_dir_all(dir.join("sources"));
            let _ = sources::ADDON_DIR.set(dir.join("sources"));
            // the background recorder follows this build's own identifier, so a test build never opens the real data
            recorder::set_app_id(&app.config().identifier);
            // the background recorder waits while this lock is held
            recorder::hold_app_lock();
            // a restore chosen in Settings is put in place before the database is opened
            match backup::apply_pending(&dir, &backup::stamp()) { Ok(true) => eprintln!("backup restored"), Ok(false) => {} Err(e) => eprintln!("backup not restored: {e}") }
            hangdiag::phase("setup: database open");
            if let Err(e) = guard::keep_version_copy(&dir, update::VERSION) { eprintln!("database copy before this version: {e}") }
            let store = Store::open(&dir.join("obsydyn.db"))?;
            hangdiag::phase("setup: database merge");
            // sittings of one game less than two minutes apart are one play (idempotent, a few rows at most)
            let _ = store.merge_close_plays(120);
            // a temporary guest lasts until Obsydyn is closed (a crash leaves them to the next start)
            let _ = spielerspiel::purge_temporary(&store, &dir, &[]);
            let state = App { store, runs: HashMap::new(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
            zurueck::restore_all(&state);
            app.manage(Mutex::new(state));
            chatx::remember_locks(app.handle().clone());
            savex::start(app.handle().clone());
            hangdiag::phase("setup: local api");
            {
                // the local API comes back as the person left it (off unless they turned it on)
                let st = app.state::<Mutex<App>>();
                let a = st.lock().unwrap();
                let mode = a.store.get_setting(None, "local_api").ok().flatten().unwrap_or_default();
                if mode == "local" || mode == "lan" {
                    if let Some(t) = a.store.get_setting(None, "local_api_token").ok().flatten().filter(|t| t.len() == 48) { let _ = localapi::start(app.handle().clone(), mode == "lan", t); }
                }
            }
            {
                // sessions the background recorder left open are continued here, not started again; and the recorder's
                // start entry is made to point to this file again
                // off the main thread: the recorder's start entry touches the registry and files
                let h = app.handle().clone();
                std::thread::spawn(move || {
                    let st = h.state::<Mutex<App>>();
                    let g = hangdiag::lock_app(&st, "start: adopt sessions");
                    if let Ok(mut a) = g {
                        let a = &mut *a;
                        let _ = a.track.adopt(&a.store, obsydyn_core::store::unix_now());
                        recorder::ensure(&a.store);
                        repair_autostart(&a.store);
                    }
                });
            }
            std::thread::spawn(perf::recover);
            backup::scheduled(app.handle().clone());
            hangdiag::phase("setup: family");
            // Apple Home is gone: what it kept (its pairing keys) goes too
            if let Ok(d) = app.path().app_data_dir() { for f in ["homekit.json", "homekit_aids.json"] { let _ = std::fs::remove_file(d.join(f)); } }
            { let st = app.state::<Mutex<App>>(); if let Ok(a) = st.lock() { familyx::migrate(&a) }; }
            familyx::start(app.handle().clone());
            app.manage(onlinex::Online::default());
            kidtime::start(app.handle().clone());
            timeup::start(app.handle().clone());
            managex::start(app.handle().clone());
            reportx::start(app.handle().clone());
            appsx::start(app.handle().clone());
            homekey::install(app.handle().clone());
            startx::install(app.handle().clone());
            esckey::install();
            livingroom::tv_on(app.handle().clone());
            #[cfg(windows)]
            if let Some(h) = app.get_webview_window("main").and_then(|w| w.hwnd().ok()) { hangdiag::set_main_window(h.0 as isize) }
            hangdiag::phase("running");
            if console {
                if let Some(w) = app.get_webview_window("main") { let _ = w.set_fullscreen(true); }
            }
            Ok(())
        })
        .invoke_handler(logged(tauri::generate_handler![
            managex::manage_children, managex::manage_open, managex::manage_ask, managex::manage_change, managex::manage_end, managex::manage_mine, managex::manage_info_seen, reportx::reports_children, reportx::reports_mine, reportx::reports_link, reportx::reports_poll, reportx::reports_end, timeup::web_allowed,
            callx::call_api, enginex::engine_available, enginex::engine_send, enginex::engine_stop, callx::call_state, callnote::call_notify, callnote::call_unnotify, callx::call_me, socialx::chat_social, onlinex::online_typing, chatx::chat_send, chatx::chat_delete, chatx::chat_trust, chatx::chat_trust_mark, chatx::chat_peers, chatx::chat_signal, chatx::chat_stun, chatx::chat_store_get, chatx::chat_store_put, chatx::chat_store_del, chatx::chat_store_keys, chatx::chat_store_clear, chatx::chat_pick, chatx::chat_gallery, chatx::chat_source_read, onlinex::online_state, onlinex::online_server_get, onlinex::online_server_set, onlinex::online_server_check, onlinex::online_connect, onlinex::online_link_start, onlinex::online_link_poll, onlinex::online_link_cancel, onlinex::lite::online_lite_find, onlinex::lite::online_lite_later, onlinex::lite::online_lite_start, onlinex::lite::online_lite_approve, onlinex::online_approve, onlinex::online_chat_allow, onlinex::online_unlink, onlinex::online_refresh, onlinex::online_request, onlinex::online_respond, onlinex::online_remove, onlinex::online_history, onlinex::online_send, onlinex::online_read, onlinex::online_safety, onlinex::online_open, onlinex::online_sharing_set, onlinex::online_trophies_publish, wrapx::online_wrapped_publish, onlinex::online_friend_trophies, onlinex::online_mute, onlinex::online_block, handx::online_transfer, handx::online_transfer_ask, handx::online_transfer_cancel, handx::online_transfer_answer, handx::online_transfer_done,
            savex::saves_left, savex::saves_left_remove, savex::savex_info, savex::savex_overview, savex::savex_backup, savex::savex_restore, savex::savex_delete, savex::savex_prune, savex::savex_facts, savex::cloudsave_info, savex::cloudsave_set_dir, savex::cloudsave_sync, savex::cloudsave_previous,
            clipedit::clip_trim_missing, clipedit::clip_library, clipedit::clip_trim, clipedit::clip_send, clipedit::clip_send_state, clipedit::clip_send_stop, cleanup::cleanup_uninstall, compat::pc_specs, compat::store_requirements, pictures::pictures_list, pictures::pictures_image, wallnet::wallnet_list, wallnet::wallnet_look, wallnet::wallnet_image, wallnet::wallnet_code,
            appsx::apps_list, appsx::apps_icon, appsx::apps_launch, appsx::apps_hide, appsx::apps_time, appsx::apps_time_clear, appsx::desktop_caps, familyx::pin_check, familyx::accounts_get, familyx::profile_sign_in, familyx::profile_lock, familyx::parent_ask, familyx::parent_check, familyx::delete_ask, livingroom::cec_info, livingroom::cec_test, livingroom::say, livingroom::stream_state, livingroom::stream_start, livingroom::guest_end, wakers::wakers_list, wakers::wakers_choose, wakers::waker_set, wakers::waker_press, wakers::waker_last, boottimes::boot_times, sysctl::sunshine_found, backup::backup_state, backup::backup_now, backup::backup_notice, backup::backup_restore, backup::backup_drives, backup::backup_use_drive, backup::backup_remember, backup::backup_plug, backup::backup_preview, familyx::pin_set, familyx::pin_forgot, familyx::family_set, familyx::family_status, familyx::family_extra, familyx::family_bed_skip, parentrep::family_overview, parentrep::sessions_list, parentrep::session_delete, parentrep::compare_get, parentrep::compare_set, familyx::family_report, familyx::age_ratings, familyx::age_fill, familyx::age_allow, kidtime::kt_state, kidtime::kt_create, kidtime::kt_revoke, kidtime::kt_redeem, kidtime::kt_unlock, kidtime::kt_lock, kidtime::kt_wake_info, kidtime::kt_wake_target, kidtime::kt_wake_send, kidtime::kt_open_devmgr, phone::phone_field, phone::phone_games, check_update_channel, update_notes_since, update_rollback_info, update_rollback, perf::perf_info, perf::perf_set_hdr, perf::perf_overlay, perf::perf_open_vrr, perf::preset_apply, storm::storage_overview, storm::storage_scan, storm::storage_cancel, storm::storage_open, storm::storage_move, storm::saves_folder, storm::saves_list, spielerspiel::players_info, spielerspiel::players_later, spielerspiel::players_adopt, spielerspiel::players_restore, sprachename::sn_detect, ingame::ingame_profiles, ingame::ingame_pick, konten_daten::account_data, konten_daten::account_owner_set, sprachename::sn_files, sprachename::sn_keys, sprachename::sn_confirm, sprachename::sn_clear, sprachename::sn_reset, storm::saves_backup, storm::saves_restore, voice::voice_match, dictate::dictate_state, dictate::dictate_listen, dictate::dictate_level, dictate::dictate_stop, dictate::dictate_cancel, capture_moment, moment_image, save_wrapped, capture_saved_note, art_data, onlinepics::game_picture, share_capture, list_clips, clip_status, clip_start, clip_stop, clip_save, phone_start, phone_profiles, phone_set_active, phone_reply, phone_seats, phone_kick,
            identx::ident_guess, identx::ident_info, identx::ident_apply, identx::ident_reset, identx::ident_search, identx::sgdb_art_id, identx::web_images, identx::art_fetch_any, identx::folder_report, identx::folder_decide,
            api_get, api_set, api_new_token, api_ha_config, api_current, qr_for, cloud::cloud_status, bootstrap, scan, add_profile, delete_profile, keep_guest, purge_guests, pics::pics_open, pics::pics_close, pics::pics_list, pics::pics_image, pics::pics_delete, pics::pics_add_files, calibos::calib_info, calibos::calib_apply, calibos::calib_keep, calibos::calib_suspend, calibos::calib_resume, calibos::calib_remove, settings_get, settings_set, launch,
            playerx::player_switch_plan, playerx::pad_templates, playerx::pad_template_apply, playerx::pad_default_apply, playerx::pad_default_set, playerx::player_color_set, playerx::player_continue, tricks::tricks_status, tricks::tricks_start, tricks::tricks_job, tricks::tricks_cancel, reshade::reshade_status, reshade::reshade_save, reshade::reshade_install, reshade::reshade_uninstall, reshade::reshade_shaders, tricks::tricks_tool, tricks::tricks_run_exe, tricks::tricks_open_log, tricks::tricks_pt_status, tricks::tricks_pt_install, tricks::tricks_open_launcher, umu::proton_status, umu::proton_probe, umu::proton_lookup, umu::proton_add, umu::proton_run_installer, umu::proton_candidates, umu::proton_finish, umu::proton_prefix, umu::proton_open_prefix, umu::proton_reset_prefix, umu::proton_winetricks, gamelang::lang_info, gamelang::lang_steam, gamelang::lang_open_steam, gamelang::lang_restore, withgame::withgame_info, withgame::withgame_save, bakkes::bakkes_set, playername::playername_info, playername::playername_open_steam, playername::playername_restore, steamlang::steam_lang_info, steamlang::steam_lang_set, steamlang::steam_lang_reset,
            startx::start_flags, startx::bring_to_front, startx::resume_front, addsteam::game_mode, addsteam::steam_add_self, places::drive_list, places::browse, startx::focus_game, startx::handheld_info, startx::sys_battery, startx::wol_send, startx::save_support_log,
            fkeys::fkeys_status, fkeys::fkeys_set, poll_runs, quit_game, force_quit, play_times, playimport::imported_play, playimport::play_history, top_row, set_fullscreen, set_autostart, padin::in_front, gamebar::game_bar_watch, gamebar::game_bar_focus, gamebar::game_bar_open, gamebar::game_bar_close, set_home_key, set_esc_hold, free_games, open_url, power, system_info, create_os_user, setup_pc, open_os, net_info, net_connect, net_forget, net_disconnect, net_wifi_power, bt_info, bt_power, bt_pair, bt_connect, bt_disconnect, bt_forget, voice_info, voice_listen, voice_cancel, voice_level, display_info, set_display_mode, audio_info, set_volume, set_audio_output, sgdb_choices_id, sgdb_games, sgdb_art, art_sharp, art_fit, analyze, steam_find, local_art, store_feed, suggestions, add_game, remove_game, game_icon, steam_play, take_screenshot, list_screenshots, screenshot_image, delete_screenshot, open_screenshots, steam_trailer, game_configs, button_info, button_helper, button_helper_pop, button_patch_apply, button_patch_restore, buttons_overview, buttons_restore_all, read_config, write_config, restore_config, open_game_folder, launch_info, libx::find_game_exe, libx::start_log, libx::save_start_report, libx::soundtrack_list, libx::soundtrack_read, telemetry_preview, telemetry_tick, telemetry_ready, steam_news, user_region, usd_rate, minecraft_latest, disk_space, app_version, version_info, check_update, install_update, to_desktop, wiki_find, wiki_page, wiki_search, store_search, store_details, store_deals, store_free_more, store_compare, store_reviews, store_genre, store_wish_check, store_ig, store_gamepass, sgdb_choices, trophies, trophy_rarity, trophies_xbox, trophies_xbox_live, xbox_ready, xbox_signin_start, xbox_signin_poll, xbox_account, xbox_signout, trophies_retro, trophies_local, trophies_online, trophies_recomp, epic_signin, epic_account, epic_signout, trophies_epic, trophies_steam_game, trophy_pop, steam_couch, steam_me, steam_accounts, steam_open, gog_signin, gog_account, gog_signout, gog_galaxy, heroic_state, heroic_install, trophies_gog, steam_friends, steam_prices, sensors, record_that, relocate_check, relocate_game, rename_profile, play_sessions, play_log, track_external, yt_dlp_status, yt_dlp_install, toolsetup::tools_list, toolsetup::tools_check, toolsetup::tools_plan, toolsetup::tools_install, toolsetup::tools_cancel, toolsetup::tools_job, toolsetup::tools_decline, toolsetup::tools_remove, extrasx::tool_icon, youtube_trailer, web_art, update_download, update_apply, update_legacy, update_remove_legacy, pick_path, app_updates, app_update, app_reinstall, pad_rumble, pad::pad_config, pad::pad_game_fx, padmode::pad_game_state, padmode::pad_bt_status, padmode::pad_bt_reset, padin::pad_blockers, padgame::pad_game_input, steampad::pad_steam_step, steampad::pad_steam_close, gyro::pad_gyro, layoutfile::layout_export, layoutfile::layout_import, battery::pad_batteries, remap::remap_status, remap::remap_apply, addsteam::steam_add_offered, addsteam::steam_add, upscale_caps, open_nvidia_app, lossless_restore, web_open, web_close, ads::ads_lists, ads::ads_update, dl::dl_list, dl::dl_tools, dl::dl_drives, dl::dl_owned, dl::dl_install, dl::dl_pause, dl::dl_resume, dl::dl_cancel, dl::dl_top, dl::dl_clear, dl::dl_config, dl::dl_playing, dl::dl_steam_page, dl::dl_uninstall, promptov::prompt_overlay_config, promptov::prompt_overlay_status, promptov::prompt_overlay_test, steamws::steam_workshop, steamws::steam_workshop_open, steamws::steam_start_options, recorder::recorder_info, recorder::recorder_set, guard_notice, modmgr::mods_state, modmgr::mods_add, modmgr::mods_set, modmgr::mods_remove, modmgr::mods_profile, modmgr::mods_search, perfhist::perf_history, perfhist::perf_history_clear, lanparty::lan_state, lanparty::lan_set, lanparty::lan_scan, lanparty::lan_host, lanparty::lan_invite, lanparty::lan_invite_clear, lanparty::lan_servers, lanparty::lan_server_start, handheld::handheld_levels, screens::screen_now, nightpc::night_pc, nightpc::night_pc_info, phoneprices::phone_prices, phoneprices::phone_round
        ]))
        .build(tauri::generate_context!())
        .expect("error while building Obsydyn")
        .run(|app, event| match event {
            // quitting while a virtual controller feeds a running game would kill the controller mid-game: stay in the background until the game ends
            tauri::RunEvent::ExitRequested { api, code, .. } if code.is_none() && remap::feeding() => {
                api.prevent_exit();
                std::thread::spawn(clip::stop);
                // no window and no interface now: the recorder counts, and the close limit waits
                hangdiag::set_headless(true);
                recorder::release_app_lock();
                let h = app.clone();
                std::thread::spawn(move || {
                    loop {
                        std::thread::sleep(std::time::Duration::from_secs(2));
                        // a game started elsewhere (RecompLauncher) keeps its virtual controller too
                        let any = h.state::<Mutex<App>>().lock().map(|mut a| { let a = &mut *a; a.runs.values_mut().any(|r| r.handle.try_wait().is_none()) || !a.scanner.running(&a.folders).is_empty() }).unwrap_or(false);
                        if !any || !remap::feeding() { break }
                    }
                    hangdiag::set_headless(false);
                    h.exit(0);
                });
            }
            // the window is gone: nothing may stay on screen (a hidden overlay window would also keep the program alive)
            // closed while somebody is on the line: say goodbye first, then go
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { api, .. }, .. } if label == "main" && callx::busy() => {
                api.prevent_close();
                let h = app.clone();
                std::thread::spawn(move || {
                    callx::goodbye(&h);
                    if let Some(w) = h.get_webview_window("main") { let _ = w.destroy(); }
                });
            }
            tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::Destroyed, .. } if label == "main" => { hangdiag::closing(); std::thread::spawn(enginex::engine_stop); onlinex::stop(app); gate::close_overlays(app) }
            tauri::RunEvent::Exit => {
                hangdiag::closing();
                // a recorder Obsydyn started does not outlive it
                clip::stop();
                if let Ok(a) = app.state::<Mutex<App>>().try_lock() {
                    if let Ok(data) = app.path().app_data_dir() { let _ = spielerspiel::purge_temporary(&a.store, &data, &spielerspiel::running(&a)); }
                }
                put_perf_back(app);
                livingroom::tv_off(app);
                nightpc::restore(app);
                #[cfg(target_os = "linux")]
                linuxdesk::quit();
                pad::shutdown();
                guard::clean_exit();
                install_ready_update(app);
            }
            _ => {}
        });
}

#[cfg(test)]
mod cut_scan_tests {
    use super::*;

    #[test]
    fn steams_form_of_launch_options_is_understood() {
        let o = |args: &str| Override { args: args.into(), ..Default::default() }.apply(Some(run::LaunchSpec { program: "game".into(), ..Default::default() })).unwrap();
        let s = o("WINEDLLOVERRIDES=\"dxgi=n,b;dinput8=n,b\" DXVK_HUD=1 %command% -dx11 --name \"My PC\"");
        assert_eq!(s.env, vec![("WINEDLLOVERRIDES".to_string(), "dxgi=n,b;dinput8=n,b".to_string()), ("DXVK_HUD".into(), "1".into())]);
        assert_eq!(s.args, ["-dx11", "--name", "My PC"]);
        let s = o("-windowed name=x");
        assert!(s.env.is_empty() && s.args == ["-windowed", "name=x"]);
    }

    #[test]
    fn a_hand_picked_script_starts_through_sh() {
        assert!(picked_by_hand("native:folder:abc", false) && picked_by_hand("steam:10", true));
        assert!(!picked_by_hand("steam:10", false) && !picked_by_hand("native:desktop:foo", false));
        let s = through_sh(run::LaunchSpec { program: "/g/start.sh".into(), args: vec!["-x".into()], ..Default::default() });
        assert_eq!((s.program.to_str(), s.args), (Some("sh"), vec!["/g/start.sh".to_string(), "-x".to_string()]));
        assert_eq!(through_sh(run::LaunchSpec { program: "/g/game".into(), ..Default::default() }).program.to_str(), Some("/g/game"));
    }

    #[test]
    fn a_cut_short_search_keeps_a_folder_game_whose_program_exists() {
        let t = tempfile::tempdir().unwrap();
        let exe = t.path().join("Game.exe");
        std::fs::write(&exe, b"x").unwrap();
        let mut g = Game::new(obsydyn_core::Source::Native, "folder:abc", "Game");
        g.native_id = Some("folder:abc".into());
        g.exe = Some(exe.clone());
        let roots = vec![t.path().to_path_buf()];
        let none = Default::default();
        assert!(keep_unseen(&g, &roots, &none));
        assert!(!keep_unseen(&g, &[], &none), "a complete search is believed");
        assert!(!keep_unseen(&g, &roots, &["abc".to_string()].into_iter().collect()));
        std::fs::remove_file(&exe).unwrap();
        assert!(!keep_unseen(&g, &roots, &none));
    }
}
