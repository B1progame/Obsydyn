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
}

struct App {
    store: Store,
    runs: HashMap<String, Running>,
    /// plays of games that ran outside Obsydyn's eyes, and what looks for them
    track: obsydyn_core::playtrack::Tracker,
    scanner: run::Scanner,
    folders: Vec<(String, std::path::PathBuf)>,
    folders_at: i64,
}

type Shared<'a> = State<'a, Mutex<App>>;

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
mod kidtime;
mod sources;
mod localapi;
mod hapnum;
mod hapcore;
mod homekit;
mod cloud;
mod icon;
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
mod pad;
mod padin;
mod padmode;
mod gyro;
mod layoutfile;
mod remap;
mod battery;
mod mic;
mod buttons;
mod inputdet;
mod helper;
mod promptdet;
mod promptcap;
mod promptov;
mod libx;
mod filepatch;
mod upscale;
mod reshade;
mod steamx;
mod steamws;
mod sensors;
mod clip;
mod moments;
mod share;
mod proton;
mod umu;
mod tricks;
mod tricksplan;
mod gamelang;
mod playername;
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
mod borderless;
mod web;
mod ads;
mod startx;
mod perf;
mod storm;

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

/// Saves what a scan found: new and changed games, and which ones are gone.
fn store_scan(app: &App, mut all: Vec<Game>) -> Result<usize, String> {
    all.extend(customs(app).iter().map(custom_game));
    identx::tidy(app, &mut all);
    let existing = app.store.list_games().map_err(err)?;
    app.store.batch(|st| {
        for g in &all {
            st.upsert_game(g)?;
            st.mark_missing(&g.id, false)?;
        }
        for old in &existing {
            if !all.iter().any(|g| g.id == old.id) { st.mark_missing(&old.id, true)?; }
        }
        Ok(())
    }).map_err(err)?;
    Ok(all.len())
}

/// The local API (obsydynd-lite): "off", "local" or "lan"; the token stays the same between runs.
#[derive(Serialize)]
struct ApiState { mode: String, port: u16, token: String, url: String }

fn api_token(app: &Shared) -> Result<String, String> {
    let a = app.lock().map_err(err)?;
    if let Some(t) = a.store.get_setting(None, "local_api_token").map_err(err)?.filter(|t| t.len() == 48) { return Ok(t) }
    let t = localapi::new_token();
    a.store.set_setting(None, "local_api_token", &t).map_err(err)?;
    Ok(t)
}

#[tauri::command(async)]
fn api_get(app: Shared) -> Result<ApiState, String> {
    let token = api_token(&app)?;
    Ok(match localapi::info() {
        Some(i) => ApiState { mode: i.mode, port: i.port, token, url: i.url },
        None => ApiState { mode: "off".into(), port: localapi::PORT, token, url: String::new() },
    })
}

#[tauri::command(async)]
fn api_set(app: Shared, h: tauri::AppHandle, mode: String) -> Result<ApiState, String> {
    // the mode is kept only when the API really started
    if mode == "off" { localapi::stop() } else { localapi::start(h, mode == "lan", api_token(&app)?)?; }
    app.lock().map_err(err)?.store.set_setting(None, "local_api", &mode).map_err(err)?;
    api_get(app)
}

/// Home Assistant configuration for this PC (the token stays a placeholder).
#[tauri::command(async)]
fn api_ha_config() -> String { localapi::ha_config(&localapi::lan_ip().unwrap_or_else(|| "YOUR_PC_ADDRESS".into()), localapi::PORT) }

#[tauri::command(async)]
fn api_new_token(app: Shared, h: tauri::AppHandle) -> Result<ApiState, String> {
    let t = localapi::new_token();
    let mode = {
        let a = app.lock().map_err(err)?;
        a.store.set_setting(None, "local_api_token", &t).map_err(err)?;
        a.store.get_setting(None, "local_api").map_err(err)?.unwrap_or_default()
    };
    if localapi::info().is_some() { localapi::start(h, mode == "lan", t)?; }
    api_get(app)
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
        settings: a.store.all_settings(None).map_err(err)?,
        platform: if cfg!(windows) { "windows" } else { "linux" },
    })
}

/// Check this PC: every source, whether it is installed, and whether its games can start.
#[tauri::command]
async fn analyze(app: Shared<'_>, h: tauri::AppHandle) -> Result<Vec<sources::Check>, String> {
    let extra = { let a = app.lock().map_err(err)?; identx::prime(&a); a.store.get_setting(None, "scan_roots").map_err(err)?.unwrap_or_default() };
    tauri::async_runtime::spawn_blocking(move || sources::analyze_with(&extra, &progress_to(&h, "analyze"))).await.map_err(err)
}

/// Looks for games everywhere, without holding the app while it looks, so the screen keeps moving
/// and shows how far it is.
#[tauri::command]
async fn scan(app: Shared<'_>, h: tauri::AppHandle) -> Result<Vec<Game>, String> {
    let extra = { let a = app.lock().map_err(err)?; identx::prime(&a); a.store.get_setting(None, "scan_roots").map_err(err)?.unwrap_or_default() };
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
fn add_profile(app: Shared, name: String, guest: bool) -> Result<Profile, String> {
    let a = app.lock().map_err(err)?;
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
fn delete_profile(app: Shared, id: i64) -> Result<(), String> {
    app.lock().map_err(err)?.store.delete_profile(&ProfileId(id)).map_err(err)
}

#[tauri::command(async)]
fn keep_guest(app: Shared, id: i64) -> Result<(), String> {
    app.lock().map_err(err)?.store.keep_guest(&ProfileId(id)).map_err(err)
}

#[tauri::command(async)]
fn purge_guests(app: Shared) -> Result<usize, String> {
    app.lock().map_err(err)?.store.purge_temporary_guests().map_err(err)
}

#[tauri::command(async)]
fn settings_get(app: Shared, profile: Option<i64>) -> Result<BTreeMap<String, String>, String> {
    app.lock().map_err(err)?.store.all_settings(profile.map(ProfileId).as_ref()).map_err(err)
}

#[tauri::command(async)]
fn settings_set(app: Shared, profile: Option<i64>, key: String, value: String) -> Result<(), String> {
    // PINs have their own commands (hashed), family limits need the parent PIN (family_set)
    if key == "pin" || familyx::is_protected(&key) || familyx::is_internal(&key) { return Err("This setting needs the parent PIN".into()) }
    app.lock().map_err(err)?.store.set_setting(profile.map(ProfileId).as_ref(), &key, &value).map_err(err)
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
        if !self.args.trim().is_empty() { s.args.extend(obsydyn_adapters::split_args(&self.args)) }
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
    app.lock().map_err(err)?.store.play_sessions(&ProfileId(profile)).map_err(err)
}

/// Play time Steam and other launchers counted themselves, per game: (game id, seconds, last played Unix time).
#[tauri::command]
async fn steam_play() -> Result<Vec<(String, u64, u64)>, String> {
    tauri::async_runtime::spawn_blocking(|| { let mut v = sources::steam_play(); v.extend(sources::other_play()); v }).await.map_err(err)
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
    tauri::async_runtime::spawn_blocking(move || update::rollback_apply(&r)).await.map_err(err)??;
    std::thread::sleep(std::time::Duration::from_millis(900));
    if cfg!(windows) || std::env::var_os("APPIMAGE").is_some() || obsydyn_core::host::in_flatpak() { app.exit(0) }
    Ok(())
}

/// Downloads and starts the update; Obsydyn closes so the installer can replace it.
#[tauri::command]
async fn install_update(app: tauri::AppHandle, url: String) -> Result<(), String> {
    use tauri::Emitter;
    let h = app.clone();
    // Windows locks a running program: the background recorder ends first (the installer starts it again)
    recorder::stop_running();
    tauri::async_runtime::spawn_blocking(move || update::install(&url, |p| { let _ = h.emit("obs-upd", p); })).await.map_err(err)??;
    // a moment for the "back in a moment" screen before the installer replaces the program
    std::thread::sleep(std::time::Duration::from_millis(900));
    if cfg!(windows) || std::env::var_os("APPIMAGE").is_some() { app.exit(0) }
    Ok(())
}

/// Downloads the update in the background (no screen), for installing later. Returns the file and
/// the download speed in bytes per second.
#[tauri::command]
async fn update_download(app: tauri::AppHandle, url: String) -> Result<(String, u64), String> {
    use tauri::Emitter;
    let h = app.clone();
    let (f, speed) = tauri::async_runtime::spawn_blocking(move || update::download(&url, |p| { let _ = h.emit("obs-upd-bg", p); })).await.map_err(err)??;
    Ok((f.display().to_string(), speed))
}

/// Installs an update downloaded before; Obsydyn closes so the installer can replace it.
#[tauri::command]
async fn update_apply(app: tauri::AppHandle, file: String) -> Result<(), String> {
    recorder::stop_running();
    tauri::async_runtime::spawn_blocking(move || update::apply(std::path::Path::new(&file))).await.map_err(err)??;
    std::thread::sleep(std::time::Duration::from_millis(900));
    if cfg!(windows) || std::env::var_os("APPIMAGE").is_some() { app.exit(0) }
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
fn web_open(app: tauri::AppHandle, url: String, title: String, mode: String, accent: Option<String>, profile: Option<i64>, esc: Option<String>, block: Option<String>) -> Result<(), String> {
    web::open(&app, &url, &title, &mode, accent.as_deref().unwrap_or("#ffffff"), profile.unwrap_or(0), esc.as_deref().unwrap_or("Hold Esc to close"), block.as_deref().unwrap_or(""))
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

#[tauri::command]
async fn minecraft_latest() -> Result<free::NewsItem, String> {
    tauri::async_runtime::spawn_blocking(free::minecraft_latest).await.map_err(err)?
}

/// Free and total space of the drive the home folder is on, in bytes.
#[tauri::command]
async fn disk_space() -> (u64, u64) {
    tauri::async_runtime::spawn_blocking(|| {
        let home = sources::home();
        let Ok(disks) = sysinfo::Disks::new_with_refreshed_list() else { return (0, 0) };
        (&disks).into_iter().filter(|d| home.starts_with(d.mount_point())).max_by_key(|d| d.mount_point().as_os_str().len()).map(|d| (d.available_space(), d.total_space())).unwrap_or((0, 0))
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
        let path = sources::steam_roots().into_iter().map(|r| r.join("appcache/appinfo.vdf")).find(|p| p.is_file())?;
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
    let path = std::path::PathBuf::from(exe.trim().trim_matches('"'));
    if !path.exists() && path.components().count() > 1 { return Err(format!("{} was not found", path.display())) }
    let title = if title.trim().is_empty() { obsydyn_adapters::title_for(&path) } else { title.trim().to_string() };
    let mut list = customs(&a);
    let key: String = format!("{}-{}", title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).take(24).collect::<String>(), list.len() + 1);
    let c = Custom { key, title, exe: path.to_string_lossy().into(), args };
    let g = custom_game(&c);
    list.push(c);
    a.store.set_setting(None, "custom_games", &serde_json::to_string(&list).map_err(err)?).map_err(err)?;
    a.store.upsert_game(&g).map_err(err)?;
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
    let (spec, from_learned) = match plan_launch(&app, &game, profile, approved, pin.as_deref())? { Ok(s) => s, Err(r) => return Ok(r) };
    let Some(_starting) = Starting::reserve(&game) else { return Ok(refuse("already_running", "This game is already running.")) };
    // a profile with its own Steam account: Steam is switched to it first (only after every check above passed)
    if let Some(r) = steam_account_for(&app, &h, &game, profile, &spec).await { return Ok(r) }
    // a Windows program on Linux: through umu, Proton or Wine, without Steam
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
            let (cfg, locale) = { let a = app.lock().map_err(err)?; let c = umu::load_cfg(&a, &game); let l = gamelang::code_for_launch(&a, &game).and_then(|c| umu::locale_for(&c)); (c, l) };
            match umu::wrap(spec, &game, &prefixes, &cfg, &roots, locale) { Ok(Some(s)) => s, Ok(None) => return Err("umu-launcher is not available".into()), Err(e) => return Err(e) }
        } else {
            let mut s = proton::wrap(spec, &game, &prefixes, &roots)?;
            // the game's own switches (sync, Wayland, DLL overrides ...) also apply without umu-launcher
            let cfg = { let a = app.lock().map_err(err)?; umu::load_cfg(&a, &game) };
            for (k, v) in umu::tweak_env(&umu::prefix_dir(&prefixes, &game), &cfg) { s.env.retain(|(e, _)| e != &k); s.env.push((k, v)) }
            s
        };
        // its own shader cache folder (Proton or Wine without Steam), unless switched off in the game's settings
        if app.lock().map_err(err)?.store.get_setting(None, &format!("shadercache:{game}")).ok().flatten().as_deref() != Some("off") { libx::add_cache_env(&game, &mut w.env) }
        w
    };
    // a Steam game started directly (its own launcher skipped) needs Steam running; waiting for it
    // happens without holding the app, so the screen keeps moving
    if spec.env.iter().any(|(k, _)| k == "SteamAppId") {
        if let Some(dir) = spec.watch.clone() { tauri::async_runtime::spawn_blocking(move || run::ensure_steam(&dir)).await.map_err(err)? }
    }
    // the game's own command before it starts: runs with a time limit, its output goes to the start log
    let pre = { let a = app.lock().map_err(err)?; libx::pre_of(&libx::hooks_of(&a, &game)) };
    if let Some((cmd, secs)) = pre { let id = game.clone(); tauri::async_runtime::spawn_blocking(move || { libx::run_hook(&id, "before start", &cmd, secs); }).await.map_err(err)?; }
    let mut a = app.lock().map_err(err)?;
    // the awaits above gave room for another start of the same game that is not a second click of ours
    if a.runs.contains_key(&game) { return Ok(refuse("already_running", "This game is already running.")) }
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
    gamelang::on_launch(&a, &game, &mut spec);
    // the profile's name where the emulator or game keeps its player name; never fatal, never for account games
    playername::on_launch(&a, &game, profile, &spec);
    if up == "lossless" && cfg!(windows) { std::thread::spawn(upscale::start_lossless); }
    let started = run::start(&spec);
    libx::log_start(&a, &game, &spec, started.is_ok(), &match &started { Ok(_) => "Started".to_string(), Err(e) => format!("Could not start: {e}") }, &format!("{}", if a.runs.contains_key(&game) { "already running" } else if spec.learn { "found by scan" } else { "start command" }));
    match started {
        Ok(handle) => {
            // fullscreen windowed: apps by default, every game too when chosen, or per game
            let mode = a.store.get_setting(None, "borderless").ok().flatten().unwrap_or_else(|| "apps".into());
            let own = a.store.get_setting(None, &format!("borderless:{game}")).ok().flatten();
            let is_app = game.starts_with("app:");
            let on = match own.as_deref() { Some("on") => true, Some("off") => false, _ => mode == "all" || (mode == "apps" && is_app) };
            let dir = spec.watch.clone().or_else(|| spec.cwd.clone()).or_else(|| spec.program.parent().map(|p| p.to_path_buf()).filter(|p| p.is_dir()));
            if let (true, Some(dir)) = (on, dir.clone()) { borderless::watch(dir) }
            // the play is saved as it begins, so closing Obsydyn or a crash does not lose it
            let now = obsydyn_core::store::unix_now();
            let row = a.store.begin_play(&ProfileId(profile), &GameId(game.clone()), now).unwrap_or(0);
            a.runs.insert(game, Running { handle, profile: ProfileId(profile), from_learned, kept: false, dir, row, started: now, beat: now });
            Ok(LaunchResult { ok: true, status: "started", message: "Started".into() })
        }
        Err(e) => { perf::restore(&game); Ok(refuse("error", &format!("Could not start: {e}"))) }
    }
}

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
        None => launch_spec_with(g, skip).map(|mut s| { s.learn = skip && !own_program && learnable(g); s }),
    };
    // a start option the developer shipped, chosen on the game's page: Steam's own launch link
    let opt = if g.source == obsydyn_core::Source::Steam { steamws::option_spec(g, a.store.get_setting(None, &format!("steamopt:{}", g.id.0)).map_err(err)?.as_deref()) } else { None };
    let from_learned = from_learned && opt.is_none();
    let base = opt.or(base);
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
}

/// Called about once a second by the UI. Records play time for games that ended.
#[tauri::command(async)]
fn poll_runs(app: Shared) -> Result<(Vec<RunInfo>, Vec<String>), String> {
    let mut a = app.lock().map_err(err)?;
    let mut ended = Vec::new();
    let mut learned_now: Vec<(String, LearnedStart)> = Vec::new();
    for (k, r) in a.runs.iter_mut() {
        if r.handle.try_wait().is_some() {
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
    for (k, l) in learned_now {
        let saved = serde_json::to_string(&l).map_err(err).and_then(|j| a.store.set_setting(None, &format!("learned:{k}"), &j).map_err(err));
        if let Err(e) = saved { eprintln!("learned start of {k} not saved: {e}") }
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
    for k in &ended {
        if let Some(r) = a.runs.remove(k) {
            perf::restore(k);
            if r.handle.never_started() {
                if r.row > 0 { let _ = a.store.drop_play(r.row); }
                not_started.push(k.clone());
                continue;
            }
            // a learned start that ended at once did not work: back to the usual start next time
            if r.from_learned && r.handle.elapsed().as_secs() < 20 {
                if let Err(e) = a.store.set_setting(None, &format!("learned:{k}"), "") { eprintln!("learned start of {k} not reset: {e}") }
            }
            let secs = r.handle.elapsed().as_secs();
            let saved = if r.row > 0 {
                // a short play may be a store helper handing over: the tracker waits to see the real game
                let ap = &mut *a;
                ap.track.run_ended(&ap.store, k, r.row, r.started, secs, obsydyn_core::store::unix_now()).map_err(err)
            } else { Err("no row".to_string()) };
            // no saved row, or the tracker failed: the play is still written the plain way
            if saved.is_err() {
                if let Err(e) = a.store.record_play(&r.profile, &GameId(k.clone()), secs) { eprintln!("play of {k} not saved: {e}") }
            }
            if let Some((cmd, secs)) = libx::post_of(&libx::hooks_of(&a, k)) { let id = k.clone(); std::thread::spawn(move || { libx::run_hook(&id, "after close", &cmd, secs); }); }
        }
    }
    let info = a
        .runs
        .iter()
        .map(|(k, r)| RunInfo { game: k.clone(), profile: r.profile.0, elapsed_secs: r.handle.elapsed().as_secs(), force_offered: r.handle.force_offered(), starting: r.handle.starting() })
        .collect::<Vec<RunInfo>>();
    esckey::set_game_running(!info.is_empty());
    homekit::note_runs(info.iter().map(|r| r.game.as_str()));
    let ended = ended.into_iter().map(|k| if not_started.contains(&k) { format!("!{k}") } else { k }).collect();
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
    app.lock().map_err(err)?.store.play_log(&ProfileId(profile)).map_err(err)
}

/// Looks every few seconds for installed games that run without Obsydyn having started them (or whose
/// store helper ended at once), and saves their plays. Called by the UI's poll loop.
#[tauri::command(async)]
fn track_external(app: Shared, profile: i64) -> Result<(), String> {
    let mut a = app.lock().map_err(err)?;
    let now = obsydyn_core::store::unix_now();
    let a = &mut *a;
    // game folders, looked up again once a minute
    if now - a.folders_at >= 60 {
        a.folders = a.store.list_games().map_err(err)?.into_iter()
            .filter(|g| g.installed && !g.id.0.starts_with("app:"))
            .flat_map(|g| game_watch_folders(&g).into_iter().map(move |d| (g.id.0.clone(), d)))
            // a drive root or a top-level folder would match every program in it
            .filter(|(_, d)| d.components().count() >= 4)
            .collect();
        a.folders_at = now;
    }
    let starts = a.scanner.running_starts(&a.folders);
    let found: std::collections::HashSet<String> = starts.keys().cloned().collect();
    let busy: std::collections::HashSet<String> = a.runs.keys().cloned().collect();
    a.track.tick_at(&a.store, now, &ProfileId(profile), &found, &busy, &starts).map_err(err)
}

#[tauri::command(async)]
fn play_times(app: Shared, profile: i64) -> Result<BTreeMap<String, u64>, String> {
    app.lock().map_err(err)?.store.play_times(&ProfileId(profile)).map_err(err)
}

#[tauri::command(async)]
fn top_row(app: Shared, profile: i64) -> Result<Vec<String>, String> {
    Ok(app.lock().map_err(err)?.store.top_row(&ProfileId(profile)).map_err(err)?.into_iter().map(|g| g.0).collect())
}

/// Power actions for the Power tile: sleep, restart, shut down, or leave Obsydyn.
#[tauri::command(async)]
fn power(app_handle: tauri::AppHandle, what: String) -> Result<(), String> {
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
        use std::process::Command;
        const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        let status = if on {
            Command::new("reg").args(["add", RUN, "/v", "Obsydyn", "/t", "REG_SZ", "/d"]).arg(format!("\"{}\" --boot", exe.display())).arg("/f").status()
        } else {
            Command::new("reg").args(["delete", RUN, "/v", "Obsydyn", "/f"]).status()
        };
        status.map_err(err)?;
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

mod free;
pub mod recorder;
mod setup;
mod sysctl;
mod netctl;
mod btctl;
mod voice;
mod art;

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
async fn steam_find(title: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || art::steam_find(&title)).await.ok().flatten()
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
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(move |app| {
            pad::start(app.handle().clone());
            let dir = app.path().app_data_dir()?;
            let _ = std::fs::create_dir_all(dir.join("sources"));
            let _ = sources::ADDON_DIR.set(dir.join("sources"));
            // the background recorder follows this build's own identifier, so a test build never opens the real data
            recorder::set_app_id(&app.config().identifier);
            // the background recorder waits while this lock is held
            recorder::hold_app_lock();
            let store = Store::open(&dir.join("obsydyn.db"))?;
            // sittings of one game less than two minutes apart are one play (idempotent, a few rows at most)
            let _ = store.merge_close_plays(120);
            app.manage(Mutex::new(App { store, runs: HashMap::new(), track: Default::default(), scanner: Default::default(), folders: Vec::new(), folders_at: 0 }));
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
                    let g = st.lock();
                    if let Ok(mut a) = g {
                        let a = &mut *a;
                        let _ = a.track.adopt(&a.store, obsydyn_core::store::unix_now());
                        recorder::ensure(&a.store);
                    }
                });
            }
            std::thread::spawn(perf::recover);
            homekit::autostart(app.handle().clone());
            { let st = app.state::<Mutex<App>>(); if let Ok(a) = st.lock() { familyx::migrate(&a) }; }
            familyx::start(app.handle().clone());
            kidtime::start(app.handle().clone());
            homekey::install(app.handle().clone());
            startx::install(app.handle().clone());
            esckey::install();
            if console {
                if let Some(w) = app.get_webview_window("main") { let _ = w.set_fullscreen(true); }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            familyx::pin_check, familyx::parent_check, familyx::pin_set, familyx::pin_forgot, familyx::family_set, familyx::family_status, familyx::family_extra, familyx::family_report, familyx::age_ratings, familyx::age_fill, familyx::age_allow, kidtime::kt_state, kidtime::kt_create, kidtime::kt_revoke, kidtime::kt_redeem, kidtime::kt_unlock, kidtime::kt_lock, kidtime::kt_wake_info, kidtime::kt_wake_target, kidtime::kt_wake_send, kidtime::kt_open_devmgr, phone::phone_field, check_update_channel, update_notes_since, update_rollback_info, update_rollback, perf::perf_info, perf::perf_set_hdr, perf::perf_overlay, perf::perf_open_vrr, perf::preset_apply, storm::storage_overview, storm::storage_scan, storm::storage_cancel, storm::storage_open, storm::storage_move, storm::saves_folder, storm::saves_list, storm::saves_backup, storm::saves_restore, voice::voice_match, capture_moment, moment_image, save_wrapped, capture_saved_note, art_data, share_capture, list_clips, clip_status, clip_start, clip_stop, clip_save, phone_start, phone_profiles, phone_set_active, phone_reply, phone_seats, phone_kick,
            identx::ident_guess, identx::ident_info, identx::ident_apply, identx::ident_reset, identx::ident_search, identx::sgdb_art_id, identx::web_images, identx::art_fetch_any, identx::folder_report, identx::folder_decide,
            api_get, api_set, api_new_token, api_ha_config, api_current, qr_for, homekit::homekit_state, homekit::homekit_set_enabled, homekit::homekit_set, homekit::homekit_set_games, homekit::homekit_pairing, homekit::homekit_unpair, homekit::homekit_regenerate, cloud::cloud_status, bootstrap, scan, add_profile, delete_profile, keep_guest, purge_guests, settings_get, settings_set, launch,
            tricks::tricks_status, tricks::tricks_start, tricks::tricks_job, tricks::tricks_cancel, reshade::reshade_status, reshade::reshade_save, reshade::reshade_install, reshade::reshade_uninstall, reshade::reshade_shaders, tricks::tricks_tool, tricks::tricks_run_exe, tricks::tricks_open_log, tricks::tricks_pt_status, tricks::tricks_pt_install, tricks::tricks_open_launcher, umu::proton_status, umu::proton_probe, umu::proton_lookup, umu::proton_add, umu::proton_run_installer, umu::proton_candidates, umu::proton_finish, umu::proton_prefix, umu::proton_open_prefix, umu::proton_reset_prefix, umu::proton_winetricks, gamelang::lang_info, gamelang::lang_steam, gamelang::lang_open_steam, gamelang::lang_restore, playername::playername_info, playername::playername_open_steam, playername::playername_restore, steamlang::steam_lang_info, steamlang::steam_lang_set, steamlang::steam_lang_reset,
            startx::start_flags, startx::bring_to_front, startx::focus_game, startx::handheld_info, startx::sys_battery, startx::wol_send, startx::save_support_log,
            poll_runs, quit_game, force_quit, play_times, top_row, set_fullscreen, set_autostart, set_home_key, set_esc_hold, free_games, open_url, power, system_info, create_os_user, setup_pc, open_os, net_info, net_connect, net_forget, net_disconnect, net_wifi_power, bt_info, bt_power, bt_pair, bt_connect, bt_disconnect, bt_forget, voice_info, voice_listen, voice_cancel, voice_level, display_info, set_display_mode, audio_info, set_volume, set_audio_output, sgdb_choices_id, sgdb_games, sgdb_art, analyze, steam_find, local_art, store_feed, suggestions, add_game, remove_game, game_icon, steam_play, take_screenshot, list_screenshots, screenshot_image, delete_screenshot, open_screenshots, steam_trailer, game_configs, button_info, button_helper, button_helper_pop, button_patch_apply, button_patch_restore, buttons_overview, buttons_restore_all, read_config, write_config, restore_config, open_game_folder, launch_info, libx::find_game_exe, libx::start_log, libx::save_start_report, libx::soundtrack_list, libx::soundtrack_read, telemetry_preview, telemetry_tick, telemetry_ready, steam_news, minecraft_latest, disk_space, app_version, check_update, install_update, to_desktop, wiki_find, wiki_page, wiki_search, store_search, store_details, store_deals, store_free_more, store_compare, store_reviews, store_genre, store_wish_check, store_ig, store_gamepass, sgdb_choices, trophies, trophy_rarity, trophies_xbox, trophies_xbox_live, xbox_ready, xbox_signin_start, xbox_signin_poll, xbox_account, xbox_signout, trophies_retro, trophies_local, trophies_online, trophies_recomp, epic_signin, epic_account, epic_signout, trophies_epic, trophies_steam_game, trophy_pop, steam_couch, steam_me, steam_accounts, steam_open, gog_signin, gog_account, gog_signout, gog_galaxy, trophies_gog, steam_friends, steam_prices, sensors, record_that, relocate_check, relocate_game, rename_profile, play_sessions, play_log, track_external, yt_dlp_status, yt_dlp_install, toolsetup::tools_list, toolsetup::tools_check, toolsetup::tools_plan, toolsetup::tools_install, toolsetup::tools_cancel, toolsetup::tools_job, toolsetup::tools_decline, toolsetup::tools_remove, extrasx::tool_icon, youtube_trailer, web_art, update_download, update_apply, update_legacy, update_remove_legacy, pick_path, app_updates, app_update, app_reinstall, pad_rumble, pad::pad_config, pad::pad_game_fx, padmode::pad_game_state, padmode::pad_bt_status, padmode::pad_bt_reset, padin::pad_blockers, gyro::pad_gyro, layoutfile::layout_export, layoutfile::layout_import, battery::pad_batteries, remap::remap_status, remap::remap_apply, upscale_caps, open_nvidia_app, web_open, web_close, ads::ads_lists, ads::ads_update, dl::dl_list, dl::dl_tools, dl::dl_drives, dl::dl_owned, dl::dl_install, dl::dl_pause, dl::dl_resume, dl::dl_cancel, dl::dl_top, dl::dl_clear, dl::dl_config, dl::dl_playing, dl::dl_steam_page, dl::dl_uninstall, promptov::prompt_overlay_config, promptov::prompt_overlay_status, promptov::prompt_overlay_test, steamws::steam_workshop, steamws::steam_workshop_open, steamws::steam_start_options, recorder::recorder_info, recorder::recorder_set
        ])
        .build(tauri::generate_context!())
        .expect("error while building Obsydyn")
        .run(|app, event| match event {
            // quitting while a virtual controller feeds a running game would kill the controller mid-game: stay in the background until the game ends
            tauri::RunEvent::ExitRequested { api, code, .. } if code.is_none() && remap::feeding() => {
                api.prevent_exit();
                let h = app.clone();
                std::thread::spawn(move || {
                    loop {
                        std::thread::sleep(std::time::Duration::from_secs(2));
                        let any = h.state::<Mutex<App>>().lock().map(|mut a| a.runs.values_mut().any(|r| r.handle.try_wait().is_none())).unwrap_or(false);
                        if !any || !remap::feeding() { break }
                    }
                    h.exit(0);
                });
            }
            tauri::RunEvent::Exit => pad::shutdown(),
            _ => {}
        });
}
