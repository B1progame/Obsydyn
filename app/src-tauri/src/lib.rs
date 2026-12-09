//! Thin Tauri layer. All rules live in obsydyn-core; this only wires them to the UI.

use obsydyn_adapters::{launch_spec, Adapter, AppsAdapter, EpicLauncherAdapter, LegendaryAdapter, PrismAdapter, RecompAdapter, SteamAdapter, XboxAdapter};
use obsydyn_core::policy::{can_launch, can_switch_profile, LaunchDecision};
use obsydyn_core::run::{self, RunHandle};
use obsydyn_core::store::Store;
use obsydyn_core::{Game, GameId, Profile, ProfileId};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Manager, State};

struct Running {
    handle: RunHandle,
    profile: ProfileId,
}

struct App {
    store: Store,
    runs: HashMap<String, Running>,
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

fn home() -> PathBuf {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_default()
}

/// Folders to look in. User-added folders come from the `scan_roots` setting (one path per line).
fn default_roots(extra: &str) -> (Vec<PathBuf>, Vec<PathBuf>, PathBuf, PathBuf) {
    let h = home();
    let mut recomp: Vec<PathBuf> = extra.lines().map(str::trim).filter(|l| !l.is_empty()).map(PathBuf::from).collect();
    recomp.push(h.join("Games"));
    recomp.push(h.join(".local/share/RecompLauncher"));
    let roots = [
        h.join(".local/share/Steam"),
        h.join(".steam/steam"),
        h.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"),
        PathBuf::from("C:/Program Files (x86)/Steam"),
        PathBuf::from("C:/Program Files/Steam"),
    ];
    // every Steam library, also on other drives, from libraryfolders.vdf
    let mut steam: Vec<PathBuf> = Vec::new();
    for r in roots.iter().filter(|r| r.exists()) {
        steam.push(r.join("steamapps"));
        let vdf = std::fs::read_to_string(r.join("steamapps/libraryfolders.vdf")).unwrap_or_default();
        for line in vdf.lines() {
            let t = line.trim();
            if let Some(rest) = t.strip_prefix("\"path\"") {
                let p = rest.trim().trim_matches('"').replace("\\\\", "/");
                steam.push(PathBuf::from(p).join("steamapps"));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    steam.retain(|p| seen.insert(p.to_string_lossy().to_lowercase().replace('\\', "/")));
    let appdata = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| h.join(".local/share"));
    let prism = if cfg!(windows) { appdata.join("PrismLauncher/instances") } else { h.join(".local/share/PrismLauncher/instances") };
    (recomp, steam, h.join(".config/legendary"), prism)
}

/// Windows stores and launcher apps. Paths that do not exist are skipped.
fn pc_adapters() -> Vec<Box<dyn Adapter>> {
    let h = home();
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| h.join("AppData/Local"));
    let pf = PathBuf::from("C:/Program Files");
    let progs = local.join("Programs");
    let flat = |id: &str| PathBuf::from(format!("/var/lib/flatpak/exports/bin/{id}"));
    let apps = vec![
        ("modrinth".to_string(), "Modrinth App".to_string(), vec![local.join("Modrinth App/Modrinth App.exe"), pf.join("Modrinth App/Modrinth App.exe"), flat("com.modrinth.ModrinthApp"), h.join("Applications/Modrinth-App.AppImage")]),
        ("lunar".into(), "Lunar Client".into(), vec![progs.join("Lunar Client/Lunar Client.exe"), h.join("Applications/Lunar Client.AppImage"), h.join("Applications/lunarclient.AppImage")]),
        ("badlion".into(), "Badlion Client".into(), vec![progs.join("Badlion Client/Badlion Client.exe")]),
        ("curseforge".into(), "CurseForge".into(), vec![progs.join("CurseForge Windows/CurseForge.exe")]),
        ("prism".into(), "Prism Launcher".into(), vec![local.join("Programs/PrismLauncher/prismlauncher.exe"), flat("org.prismlauncher.PrismLauncher")]),
    ];
    let drives = ["C", "D", "E", "F", "G"].iter().map(|d| PathBuf::from(format!("{d}:/XboxGames"))).collect();
    vec![
        Box::new(EpicLauncherAdapter::new(PathBuf::from("C:/ProgramData/Epic/UnrealEngineLauncher/LauncherInstalled.dat"))),
        Box::new(XboxAdapter::new(drives, local.join("Packages"))),
        Box::new(AppsAdapter::new(apps)),
    ]
}

fn do_scan(app: &App) -> Result<usize, String> {
    let extra = app.store.get_setting(None, "scan_roots").map_err(err)?.unwrap_or_default();
    let (recomp, steam, legendary, prism) = default_roots(&extra);
    let mut adapters: Vec<Box<dyn Adapter>> = vec![
        Box::new(RecompAdapter::new(recomp)),
        Box::new(SteamAdapter::new(steam)),
        Box::new(LegendaryAdapter::new(legendary)),
        Box::new(PrismAdapter::new(prism)),
    ];
    adapters.extend(pc_adapters());
    let existing = app.store.list_games().map_err(err)?;
    // several scanners can share a source (Legendary and the Epic launcher), so compare with everything found
    let all: Vec<Game> = adapters.iter().flat_map(|a| a.scan()).collect();
    for g in &all {
        app.store.upsert_game(g).map_err(err)?;
        app.store.mark_missing(&g.id, false).map_err(err)?;
    }
    for old in &existing {
        if !all.iter().any(|g| g.id == old.id) {
            app.store.mark_missing(&old.id, true).map_err(err)?;
        }
    }
    Ok(all.len())
}

#[tauri::command]
fn bootstrap(app: Shared) -> Result<Bootstrap, String> {
    let a = app.lock().map_err(err)?;
    Ok(Bootstrap {
        profiles: a.store.list_profiles().map_err(err)?,
        games: a.store.list_games().map_err(err)?,
        settings: a.store.all_settings(None).map_err(err)?,
        platform: if cfg!(windows) { "windows" } else { "linux" },
    })
}

#[tauri::command]
fn scan(app: Shared) -> Result<Vec<Game>, String> {
    let a = app.lock().map_err(err)?;
    do_scan(&a)?;
    a.store.list_games().map_err(err)
}

#[tauri::command]
fn add_profile(app: Shared, name: String, guest: bool) -> Result<Profile, String> {
    let a = app.lock().map_err(err)?;
    let mut p = if guest { Profile::guest(&name) } else { Profile::full(&name) };
    p.id = Some(a.store.add_profile(&p).map_err(err)?);
    Ok(p)
}

#[tauri::command]
fn delete_profile(app: Shared, id: i64) -> Result<(), String> {
    app.lock().map_err(err)?.store.delete_profile(&ProfileId(id)).map_err(err)
}

#[tauri::command]
fn keep_guest(app: Shared, id: i64) -> Result<(), String> {
    app.lock().map_err(err)?.store.keep_guest(&ProfileId(id)).map_err(err)
}

#[tauri::command]
fn purge_guests(app: Shared) -> Result<usize, String> {
    app.lock().map_err(err)?.store.purge_temporary_guests().map_err(err)
}

#[tauri::command]
fn settings_get(app: Shared, profile: Option<i64>) -> Result<BTreeMap<String, String>, String> {
    app.lock().map_err(err)?.store.all_settings(profile.map(ProfileId).as_ref()).map_err(err)
}

#[tauri::command]
fn settings_set(app: Shared, profile: Option<i64>, key: String, value: String) -> Result<(), String> {
    app.lock().map_err(err)?.store.set_setting(profile.map(ProfileId).as_ref(), &key, &value).map_err(err)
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

#[tauri::command]
fn launch(app: Shared, game: String, profile: i64, approved: bool) -> Result<LaunchResult, String> {
    let mut a = app.lock().map_err(err)?;
    let gid = GameId(game.clone());
    let pid = ProfileId(profile);
    let Some(g) = a.store.get_game(&gid).map_err(err)? else { return Ok(refuse("error", "Unknown game")) };
    let other_running = a.runs.iter().any(|(k, r)| k != &game && r.profile != pid);
    let allow_switch = a.store.get_setting(None, "allow_switch").map_err(err)?.as_deref() == Some("true");
    if !can_switch_profile(other_running, allow_switch) {
        return Ok(refuse("switch_blocked", "Close the running game before another profile starts one."));
    }
    let is_owner = g.owner.as_ref().map(|o| o == &pid).unwrap_or(true);
    match can_launch(g.share, is_owner, approved) {
        LaunchDecision::Allow => {}
        LaunchDecision::NeedApproval => return Ok(refuse("need_approval", "The owner has to approve this game.")),
        LaunchDecision::Denied(_) => return Ok(refuse("blocked", "The owner does not share this game.")),
    }
    let Some(spec) = launch_spec(&g) else { return Ok(refuse("no_launcher", "Obsydyn does not know how to start this game yet.")) };
    match run::start(&spec) {
        Ok(handle) => {
            a.runs.insert(game, Running { handle, profile: pid });
            Ok(LaunchResult { ok: true, status: "started", message: "Started".into() })
        }
        Err(e) => Ok(refuse("error", &format!("Could not start: {e}"))),
    }
}

#[derive(Serialize)]
struct RunInfo {
    game: String,
    profile: i64,
    elapsed_secs: u64,
    force_offered: bool,
}

/// Called about once a second by the UI. Records play time for games that ended.
#[tauri::command]
fn poll_runs(app: Shared) -> Result<(Vec<RunInfo>, Vec<String>), String> {
    let mut a = app.lock().map_err(err)?;
    let mut ended = Vec::new();
    for (k, r) in a.runs.iter_mut() {
        if r.handle.try_wait().is_some() {
            ended.push(k.clone());
        }
    }
    for k in &ended {
        if let Some(r) = a.runs.remove(k) {
            a.store.record_play(&r.profile, &GameId(k.clone()), r.handle.elapsed().as_secs()).map_err(err)?;
        }
    }
    let info = a
        .runs
        .iter()
        .map(|(k, r)| RunInfo { game: k.clone(), profile: r.profile.0, elapsed_secs: r.handle.elapsed().as_secs(), force_offered: r.handle.force_offered() })
        .collect();
    Ok((info, ended))
}

#[tauri::command]
fn quit_game(app: Shared, game: String) -> Result<(), String> {
    let mut a = app.lock().map_err(err)?;
    if let Some(r) = a.runs.get_mut(&game) {
        r.handle.request_quit().map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
fn force_quit(app: Shared, game: String) -> Result<(), String> {
    let mut a = app.lock().map_err(err)?;
    if let Some(r) = a.runs.get_mut(&game) {
        r.handle.force_kill().map_err(err)?;
    }
    Ok(())
}

#[tauri::command]
fn play_times(app: Shared, profile: i64) -> Result<BTreeMap<String, u64>, String> {
    app.lock().map_err(err)?.store.play_times(&ProfileId(profile)).map_err(err)
}

#[tauri::command]
fn top_row(app: Shared, profile: i64) -> Result<Vec<String>, String> {
    Ok(app.lock().map_err(err)?.store.top_row(&ProfileId(profile)).map_err(err)?.into_iter().map(|g| g.0).collect())
}

/// Power actions for the Power tile: sleep, restart, shut down, or leave Obsydyn.
#[tauri::command]
fn power(app_handle: tauri::AppHandle, what: String) -> Result<(), String> {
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
        "sleep" => Command::new("systemctl").arg("suspend").spawn(),
        "restart" => Command::new("systemctl").arg("reboot").spawn(),
        "shutdown" => Command::new("systemctl").arg("poweroff").spawn(),
        "exit" => { app_handle.exit(0); return Ok(()) }
        _ => return Err("unknown power action".into()),
    };
    r.map(|_| ()).map_err(err)
}

#[tauri::command]
fn set_fullscreen(window: tauri::WebviewWindow, on: bool) -> Result<(), String> {
    window.set_fullscreen(on).map_err(err)
}

/// Start Obsydyn with the system: a Run key on Windows, an autostart entry on Linux.
#[tauri::command]
fn set_autostart(on: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(err)?;
    #[cfg(windows)]
    {
        use std::process::Command;
        const RUN: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        let status = if on {
            Command::new("reg").args(["add", RUN, "/v", "Obsydyn", "/t", "REG_SZ", "/d"]).arg(format!("\"{}\"", exe.display())).arg("/f").status()
        } else {
            Command::new("reg").args(["delete", RUN, "/v", "Obsydyn", "/f"]).status()
        };
        status.map_err(err)?;
    }
    #[cfg(not(windows))]
    {
        let home = std::env::var("HOME").map_err(err)?;
        let dir = PathBuf::from(home).join(".config/autostart");
        let file = dir.join("obsydyn.desktop");
        if on {
            std::fs::create_dir_all(&dir).map_err(err)?;
            let body = format!("[Desktop Entry]
Type=Application
Name=Obsydyn
Exec={}
X-GNOME-Autostart-enabled=true
", exe.display());
            std::fs::write(&file, body).map_err(err)?;
        } else if file.exists() {
            std::fs::remove_file(&file).map_err(err)?;
        }
    }
    Ok(())
}

mod free;
mod setup;
mod sysctl;
mod art;

/// SteamGridDB artwork for one game, with the person's own key.
#[tauri::command]
async fn sgdb_art(key: String, title: String, steam: Option<String>) -> Result<art::Art, String> {
    tauri::async_runtime::spawn_blocking(move || art::sgdb(&key, &title, steam.as_deref())).await.map_err(err)?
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

#[tauri::command]
fn open_os(what: String) -> Result<(), String> {
    setup::open_os(&what)
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    free::open_url(&url)
}
mod homekey;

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

#[tauri::command]
fn set_home_key(on: bool) {
    homekey::set_enabled(on);
}

pub fn run() {
    let args: Vec<String> = std::env::args().collect();
    // the machine-wide start entry passes --autostart: only the family accounts keep it
    if args.iter().any(|a| a == "--autostart") && !setup::autostart_allowed() {
        return;
    }
    // troubleshooting: print what a scan finds and how each game would start, then quit
    if args.iter().any(|a| a == "--list-games") {
        let (recomp, steam, legendary, prism) = default_roots("");
        let mut adapters: Vec<Box<dyn Adapter>> = vec![Box::new(RecompAdapter::new(recomp)), Box::new(SteamAdapter::new(steam)), Box::new(LegendaryAdapter::new(legendary)), Box::new(PrismAdapter::new(prism))];
        adapters.extend(pc_adapters());
        for g in adapters.iter().flat_map(|a| a.scan()) {
            let how = launch_spec(&g).map(|l| format!("{} {}", l.program.display(), l.args.join(" "))).unwrap_or_default();
            println!("{:<10} {:<40} {}", g.source.key(), g.title, how);
        }
        return;
    }
    let console = args.iter().any(|a| a == "--console" || a == "--autostart");
    tauri::Builder::default()
        .setup(move |app| {
            let dir = app.path().app_data_dir()?;
            let store = Store::open(&dir.join("obsydyn.db"))?;
            app.manage(Mutex::new(App { store, runs: HashMap::new() }));
            homekey::install(app.handle().clone());
            if console {
                if let Some(w) = app.get_webview_window("main") { let _ = w.set_fullscreen(true); }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bootstrap, scan, add_profile, delete_profile, keep_guest, purge_guests, settings_get, settings_set, launch,
            poll_runs, quit_game, force_quit, play_times, top_row, set_fullscreen, set_autostart, set_home_key, free_games, open_url, power, system_info, create_os_user, setup_pc, open_os, display_info, set_display_mode, audio_info, set_volume, set_audio_output, sgdb_art
        ])
        .run(tauri::generate_context!())
        .expect("error while running Obsydyn");
}
