//! Every place Obsydyn finds games, in one list, and the "Check this PC" analyser built on it.
//! A source that is not installed costs nothing: its paths simply do not exist.

use obsydyn_adapters::{AmazonAdapter, BattleNetAdapter, BottlesAdapter, EaAppAdapter, FolderLibraryAdapter, HumbleAdapter, ItchAdapter, MinigalaxyAdapter, MultiMcAdapter, RemotePlayAdapter, RetroArchAdapter, RiotAdapter, ROCKSTAR_PROGRAMS, AddonAdapter, load_addons, GogInfoAdapter, LutrisAdapter, SteamShortcutsAdapter, DesktopAdapter, GogGalaxyAdapter, UbisoftAdapter, catalog_art, launch_spec, Adapter, AppEntry, AppsAdapter, RecompLauncherAdapter, EpicLauncherAdapter, HeroicAdapter, LegendaryAdapter, PrismAdapter, RecompAdapter, SteamAdapter, XboxAdapter};
use obsydyn_core::{Game, Source};
use serde::Serialize;
use std::path::{Path, PathBuf};

pub fn home() -> PathBuf {
    std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from).unwrap_or_default()
}

fn env_dir(k: &str, or: PathBuf) -> PathBuf {
    std::env::var_os(k).map(PathBuf::from).unwrap_or(or)
}

/// A flatpak's start script, system-wide (Bazzite's default) or per user.
pub fn flatpak(id: &str) -> Vec<PathBuf> {
    vec![PathBuf::from(format!("/var/lib/flatpak/exports/bin/{id}")), home().join(format!(".local/share/flatpak/exports/bin/{id}"))]
}

fn flatpak_dirs() -> Vec<PathBuf> {
    vec![PathBuf::from("/var/lib/flatpak/exports/bin"), home().join(".local/share/flatpak/exports/bin")]
}

/// A program on PATH, as `which` would find it.
pub fn on_path(name: &str) -> Option<PathBuf> {
    let exts: Vec<String> = if cfg!(windows) { vec![String::new(), ".exe".into(), ".cmd".into(), ".bat".into()] } else { vec![String::new()] };
    std::env::split_paths(&std::env::var_os("PATH")?).find_map(|d| exts.iter().map(|e| d.join(format!("{name}{e}"))).find(|p| p.is_file()))
}

/// A program the PC can start: inside a Flatpak the host is asked, not the sandbox's own PATH.
fn on_host(name: &str) -> Option<PathBuf> {
    if obsydyn_core::host::in_flatpak() { crate::proton::on_path(name) } else { on_path(name) }
}

pub fn steam_roots() -> Vec<PathBuf> {
    let h = home();
    let mut v = vec![h.join(".local/share/Steam"), h.join(".steam/steam"), h.join(".var/app/com.valvesoftware.Steam/.local/share/Steam"), PathBuf::from("C:/Program Files (x86)/Steam"), PathBuf::from("C:/Program Files/Steam")];
    v.extend(registry_steam());
    unique_dirs(v)
}

/// The same folder written twice (other slashes or letter case on Windows) is listed once.
fn unique_dirs(mut v: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut seen = std::collections::HashSet::new();
    v.retain(|p| {
        let s = p.to_string_lossy().replace('\\', "/").trim_end_matches('/').to_string();
        seen.insert(if cfg!(windows) { s.to_lowercase() } else { s })
    });
    v
}

/// Where Windows says Steam was installed (the person may have chosen another drive). Remembered for a
/// minute: a scan asks several times.
fn registry_steam() -> Vec<PathBuf> {
    #[cfg(windows)]
    {
        static LAST: std::sync::Mutex<Option<(std::time::Instant, Vec<PathBuf>)>> = std::sync::Mutex::new(None);
        let Ok(mut last) = LAST.lock() else { return Vec::new() };
        if let Some((at, v)) = last.as_ref() { if at.elapsed().as_secs() < 60 { return v.clone() } }
        let v: Vec<PathBuf> = [(r"HKCU\Software\Valve\Steam", "SteamPath"), (r"HKLM\SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath")].into_iter()
            .filter_map(|(key, name)| {
                use std::os::windows::process::CommandExt;
                let o = std::process::Command::new("reg").args(["query", key, "/v", name]).creation_flags(0x0800_0000).output().ok()?;
                steam_dir(&String::from_utf8_lossy(&o.stdout), name)
            }).collect();
        *last = Some((std::time::Instant::now(), v.clone()));
        v
    }
    #[cfg(not(windows))]
    Vec::new()
}

#[cfg_attr(not(windows), allow(dead_code))]
fn steam_dir(out: &str, name: &str) -> Option<PathBuf> {
    crate::steamacc::parse_reg_value(out, name).filter(|p| !p.is_empty()).map(PathBuf::from)
}

/// Steam's own play time per game: (game id, seconds, last played Unix time), from every Steam
/// account on this machine (the most of each).
pub fn steam_play() -> Vec<(String, u64, u64)> {
    let mut best: std::collections::HashMap<String, (u64, u64)> = Default::default();
    for r in steam_roots().iter().filter(|r| r.is_dir()) {
        for u in std::fs::read_dir(r.join("userdata")).into_iter().flatten().flatten() {
            let text = std::fs::read_to_string(u.path().join("config/localconfig.vdf")).unwrap_or_default();
            for (app, mins, last) in obsydyn_adapters::steam_playtimes(&text) {
                let e = best.entry(app).or_default();
                e.0 = e.0.max(mins * 60);
                e.1 = e.1.max(last);
            }
        }
    }
    best.into_iter().map(|(app, (secs, last))| (format!("steam:{app}"), secs, last)).collect()
}

/// Every Steam library, also on other drives, from libraryfolders.vdf.
pub fn steam_libraries() -> Vec<PathBuf> {
    let mut steam: Vec<PathBuf> = Vec::new();
    for r in steam_roots().iter().filter(|r| r.exists()) {
        steam.push(r.join("steamapps"));
        let vdf = std::fs::read_to_string(r.join("steamapps/libraryfolders.vdf")).unwrap_or_default();
        for line in vdf.lines() {
            if let Some(rest) = line.trim().strip_prefix("\"path\"") {
                steam.push(PathBuf::from(rest.trim().trim_matches('"').replace("\\\\", "/")).join("steamapps"));
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    steam.retain(|p| seen.insert(p.to_string_lossy().to_lowercase().replace('\\', "/")));
    steam
}

pub fn heroic_roots_pub() -> Vec<PathBuf> { heroic_roots() }

/// Heroic's config folder when the person chose one (the "heroic_dir" setting), else empty.
pub static HEROIC_DIR: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());

/// Linux (also the AppImage), flatpak and Windows; a chosen folder comes first.
fn heroic_roots() -> Vec<PathBuf> {
    let h = home();
    // `.config` too: inside a Flatpak XDG_CONFIG_HOME points into the sandbox, where a native Heroic is not
    let mut v = vec![env_dir("XDG_CONFIG_HOME", h.join(".config")).join("heroic"), h.join(".config/heroic"), h.join(".var/app/com.heroicgameslauncher.hgl/config/heroic"), env_dir("APPDATA", h.join("AppData/Roaming")).join("heroic")];
    let own = HEROIC_DIR.lock().map(|d| d.trim().to_string()).unwrap_or_default();
    if !own.is_empty() { v.insert(0, PathBuf::from(own)) }
    unique_dirs(v)
}

#[derive(Serialize, Clone, Default)]
pub struct HeroicState {
    /// Heroic itself or its folder is on this PC
    pub found: bool,
    pub dir: String,
    pub installed: usize,
    /// owned and not installed
    pub owned: usize,
    /// disk space of the installed games, as Heroic recorded it
    pub bytes: u64,
}

pub fn heroic_state() -> HeroicState {
    let roots = heroic_roots();
    let dir = roots.iter().find(|r| r.is_dir());
    let program = app_entries().into_iter().find(|a| a.key == "heroic").and_then(|a| a.find(&search_dirs()));
    let games = HeroicAdapter::new(roots.clone()).read();
    let installed = games.iter().filter(|g| g.game.installed).count();
    HeroicState { found: dir.is_some() || program.is_some(), dir: dir.map(|d| d.display().to_string()).unwrap_or_default(), installed, owned: games.len() - installed, bytes: games.iter().map(|g| g.size).sum() }
}

/// "2026-01-02T10:11:12.345Z" (Heroic's lastPlayed) as seconds since 1970; 0 when it is something else.
pub(crate) fn iso_secs(t: &str) -> u64 {
    let n: Vec<i64> = t.split(['-', 'T', ':', '.', 'Z']).take(6).filter_map(|p| p.parse().ok()).collect();
    let [y, m, d, hh, mm, ss] = n[..] else { return 0 };
    if !(1970..3000).contains(&y) || !(1..=12).contains(&m) { return 0 }
    // days since 1970, counting years from March so a leap day comes last
    let (y, m) = if m > 2 { (y, m - 3) } else { (y - 1, m + 9) };
    let days = y * 365 + y / 4 - y / 100 + y / 400 + (153 * m + 2) / 5 + d - 1 - 719468;
    (days * 86400 + hh * 3600 + mm * 60 + ss).max(0) as u64
}

/// RecompLauncher's data folders: its own, and the flatpak's.
pub fn recomplauncher_data() -> Vec<PathBuf> {
    let h = home();
    vec![env_dir("APPDATA", h.join(".local/share")).join("com.recomplauncher.app"), h.join(".local/share/com.recomplauncher.app"), h.join(".var/app/com.recomplauncher.RecompLauncher/data/com.recomplauncher.app")]
}

/// Cover, background and logo for RecompLauncher's ports, by Obsydyn game id, from its cached catalog.
pub fn local_art() -> Vec<(String, [Option<String>; 3])> {
    let mut v: Vec<_> = catalog_art(&recomplauncher_data()).into_iter().map(|(id, a)| (format!("recomp:rl:{id}"), a)).collect();
    v.extend(HeroicAdapter::new(heroic_roots()).read().into_iter().filter(|g| g.tile.is_some()).map(|g| (g.game.id.0, [g.tile, g.hero, g.logo])));
    v
}

/// Folders where people keep AppImages, portable launchers and downloads.
pub fn search_dirs() -> Vec<PathBuf> {
    let h = home();
    let local = env_dir("LOCALAPPDATA", h.join("AppData/Local"));
    let mut v = vec![h.join("Applications"), h.join("AppImages"), h.join(".local/bin"), h.join("Games"), h.join("Desktop"), h.join("Downloads")];
    if cfg!(windows) {
        v.extend([local.join("Programs"), env_dir("APPDATA", h.join("AppData/Roaming")), PathBuf::from("C:/Program Files"), PathBuf::from("C:/Program Files (x86)")]);
    }
    v
}

/// Launcher apps. Paths that do not exist are skipped; names are looked for in `search_dirs`.
pub fn app_entries() -> Vec<AppEntry> {
    let h = home();
    let local = env_dir("LOCALAPPDATA", h.join("AppData/Local"));
    let roaming = env_dir("APPDATA", h.join("AppData/Roaming"));
    let pf = PathBuf::from("C:/Program Files");
    let progs = local.join("Programs");
    let with = |mut a: Vec<PathBuf>, b: Vec<PathBuf>| { a.extend(b); a };
    vec![
        AppEntry::new("recomplauncher", "RecompLauncher", Source::App, with(vec![local.join("RecompLauncher/recomplauncher.exe"), local.join("RecompLauncher/RecompLauncher.exe"), progs.join("RecompLauncher/recomplauncher.exe"), PathBuf::from("/usr/bin/recomplauncher")], flatpak("com.recomplauncher.RecompLauncher")), &["recomplauncher"]),
        AppEntry::new("heroic", "Heroic Games Launcher", Source::App, with(vec![progs.join("heroic/Heroic.exe"), PathBuf::from("/usr/bin/heroic")], flatpak("com.heroicgameslauncher.hgl")), &["heroic"]),
        AppEntry::new("modrinth", "Modrinth App", Source::App, with(vec![local.join("Modrinth App/Modrinth App.exe"), pf.join("Modrinth App/Modrinth App.exe"), PathBuf::from("/usr/bin/ModrinthApp"), PathBuf::from("/usr/bin/modrinth-app")], flatpak("com.modrinth.ModrinthApp")), &["modrinth"]),
        AppEntry::new("curseforge", "CurseForge", Source::App, vec![progs.join("CurseForge Windows/CurseForge.exe"), PathBuf::from("/opt/CurseForge/curseforge")], &["curseforge"]),
        AppEntry::new("lunar", "Lunar Client", Source::App, with(vec![progs.join("Lunar Client/Lunar Client.exe")], flatpak("com.lunarclient.LunarClient")), &["lunar client", "lunarclient", "lunar-client"]),
        AppEntry::new("badlion", "Badlion Client", Source::App, vec![progs.join("Badlion Client/Badlion Client.exe")], &["badlion"]),
        AppEntry::new("prism", "Prism Launcher", Source::App, with(vec![progs.join("PrismLauncher/prismlauncher.exe"), PathBuf::from("/usr/bin/prismlauncher")], flatpak("org.prismlauncher.PrismLauncher")), &["prismlauncher"]),
        // Bedrock: on Linux the mcpelauncher flatpak, on Windows the BedrockLauncher or MCLauncher version managers
        AppEntry::new("mcpelauncher", "Minecraft Bedrock", Source::MinecraftBedrock, flatpak("io.mrarm.mcpelauncher"), &["mcpelauncher"]),
        AppEntry::new("bedrocklauncher", "Bedrock Launcher", Source::MinecraftBedrock, vec![roaming.join(".minecraft_bedrock/launcher/BedrockLauncher.exe"), progs.join("BedrockLauncher/BedrockLauncher.exe")], &["bedrocklauncher.exe", "mclauncher.exe"]),
    ]
}

/// Emulators worth knowing about, for the analyser (games from them come from game folders).
const EMULATORS: &[(&str, &str, &str)] = &[
    ("RetroArch", "org.libretro.RetroArch", "retroarch"), ("Dolphin", "org.DolphinEmu.dolphin-emu", "dolphin-emu"), ("PCSX2", "net.pcsx2.PCSX2", "pcsx2-qt"),
    ("DuckStation", "org.duckstation.DuckStation", "duckstation-qt"), ("PPSSPP", "org.ppsspp.PPSSPP", "ppsspp"), ("melonDS", "net.kuribo64.melonDS", "melonds"),
    ("mGBA", "io.mgba.mGBA", "mgba-qt"), ("Cemu", "info.cemu.Cemu", "cemu"), ("RPCS3", "net.rpcs3.RPCS3", "rpcs3"), ("Azahar", "org.azahar_emu.Azahar", "azahar"),
    ("xemu", "app.xemu.xemu", "xemu"), ("Ryujinx", "io.github.ryubing.Ryujinx", "ryujinx"), ("EmuDeck", "", "emudeck"),
];

/// One place games come from. `present` says whether its launcher is installed, even with no games yet.
pub struct Src {
    pub id: &'static str,
    pub name: &'static str,
    pub adapter: Box<dyn Adapter>,
    pub present: bool,
    pub install: Option<&'static str>,
    pub how: &'static str,
}

pub fn all(extra: &str) -> Vec<Src> {
    let h = home();
    let win = cfg!(windows);
    let local = env_dir("LOCALAPPDATA", h.join("AppData/Local"));
    let roaming = env_dir("APPDATA", h.join(".local/share"));
    let mut recomp: Vec<PathBuf> = extra.lines().map(str::trim).filter(|l| !l.is_empty()).map(PathBuf::from).collect();
    recomp.extend([h.join("Games"), h.join(".local/share/RecompLauncher"), h.join("Applications"), h.join("AppImages")]);
    recomp.extend(flatpak_dirs());
    let prism = if win { roaming.join("PrismLauncher/instances") } else { h.join(".local/share/PrismLauncher/instances") };
    let prism_flat = h.join(".var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/instances");
    let apps = app_entries();
    let app_present = |k: &str| apps.iter().find(|a| a.key == k).and_then(|a| a.find(&search_dirs())).is_some();
    let egl = PathBuf::from("C:/ProgramData/Epic/UnrealEngineLauncher/LauncherInstalled.dat");
    let xbox_app = std::fs::read_dir(local.join("Packages")).into_iter().flatten().flatten().any(|e| e.file_name().to_string_lossy().starts_with("Microsoft.GamingApp_"));
    let mut v = vec![
        Src { id: "steam", name: "Steam", present: steam_roots().iter().any(|r| r.exists()) || on_host("steam").is_some(), install: Some("https://store.steampowered.com/about/"), how: "Starts through Steam", adapter: Box::new(SteamAdapter::new(steam_libraries())) },
        Src { id: "heroic", name: "Heroic (Epic, GOG, Amazon)", present: heroic_roots().iter().any(|r| r.is_dir()) || app_present("heroic"), install: Some("https://heroicgameslauncher.com/"), how: "Starts through Heroic, with its Wine or Proton", adapter: Box::new(HeroicAdapter::new(heroic_roots())) },
        Src { id: "legendary", name: "Legendary (Epic)", present: h.join(".config/legendary").is_dir() || on_host("legendary").is_some(), install: None, how: "Starts with legendary", adapter: Box::new(LegendaryAdapter::new(h.join(".config/legendary"))) },
        Src { id: "prism", name: "Prism Launcher instances", present: prism.is_dir() || prism_flat.is_dir(), install: None, how: "Starts the instance in Prism Launcher", adapter: Box::new(PrismAdapter::new(if prism_flat.is_dir() { prism_flat } else { prism })) },
        Src { id: "recomplauncher", name: "RecompLauncher ports", present: recomplauncher_data().iter().any(|d| d.join("library.json").is_file()) || app_present("recomplauncher"), install: Some("https://recomplauncher.com/"), how: "Starts the port's own program; RecompLauncher only sets it up", adapter: Box::new(RecompLauncherAdapter::new(recomplauncher_data(), apps.iter().find(|a| a.key == "recomplauncher").and_then(|a| a.find(&search_dirs())))) },
        Src { id: "recomp", name: "Other PC ports and recomps", present: true, install: None, how: "Starts the port's own program", adapter: Box::new(RecompAdapter::new(recomp)) },
        Src { id: "folders", name: "Your game folders", present: !crate::folderscan::roots(extra).is_empty(), install: None, how: "Starts each game's own program", adapter: Box::new(crate::folderscan::FolderScanAdapter::new(crate::folderscan::roots(extra), crate::folderscan::skip_set())) },
        Src { id: "steamsc", name: "Non-Steam games in Steam", present: steam_roots().iter().any(|r| r.join("userdata").is_dir()), install: None, how: "Starts through Steam, with its controller setup", adapter: Box::new(SteamShortcutsAdapter::new(steam_roots().into_iter().filter(|r| r.is_dir()).collect())) },
        Src { id: "goginfo", name: "GOG games without Galaxy", present: true, install: None, how: "Starts the game's own program (DRM-free)", adapter: Box::new(GogInfoAdapter::new({
            let mut r: Vec<PathBuf> = ["C", "D", "E", "F"].iter().flat_map(|d| [PathBuf::from(format!("{d}:/GOG Games")), PathBuf::from(format!("{d}:/Games"))]).collect();
            r.extend([PathBuf::from("C:/Program Files (x86)/GOG Galaxy/Games"), h.join("GOG Games"), h.join("Games"), h.join("Games/Heroic")]);
            r.extend(extra.lines().map(str::trim).filter(|l| !l.is_empty()).map(PathBuf::from));
            r
        })) },
        Src { id: "apps", name: "Launcher apps", present: true, install: None, how: "Opens the app", adapter: Box::new(AppsAdapter::new(apps.clone(), search_dirs())) },
    ];
    // programs the PC lists (Start menu, installed apps) that carry game files: community clients and the like
    if win { v.push(Src { id: "pcapps", name: "Games the PC lists", present: true, install: None, how: "Starts its own launcher", adapter: Box::new(obsydyn_adapters::PcAppsAdapter) }) }
    if !win {
        let lutris = vec![h.join(".local/share/lutris/pga.db"), h.join(".var/app/net.lutris.Lutris/data/lutris/pga.db")];
        v.push(Src { id: "lutris", name: "Lutris", present: lutris.iter().any(|d| d.is_file()), install: Some("https://flathub.org/apps/net.lutris.Lutris"), how: "Starts through Lutris, with its runner", adapter: Box::new(LutrisAdapter::new(lutris)) });
        // every game the system menu knows (Lutris, Bottles, itch, emulators, ...), minus launchers listed above
        let skip = ["steam", "heroic", "prism", "modrinth", "curseforge", "lunar", "recomplauncher", "lutris", "bottles", "itch", "minecraft launcher"].map(String::from).to_vec();
        #[cfg_attr(not(target_os = "linux"), allow(unused_mut))]
        let mut dirs = vec![h.join(".local/share/applications"), PathBuf::from("/usr/share/applications"), PathBuf::from("/var/lib/flatpak/exports/share/applications"), h.join(".local/share/flatpak/exports/share/applications")];
        #[cfg(target_os = "linux")]
        if obsydyn_core::host::in_flatpak() { dirs.extend(host_menu_copy()) }
        v.push(Src { id: "desktop", name: "Games in the system menu", present: true, install: None, how: "Starts the menu entry's command", adapter: Box::new(DesktopAdapter::new(dirs, skip)) });
    }
    if win {
        v.push(Src { id: "ubisoft", name: "Ubisoft Connect", present: PathBuf::from("C:/Program Files (x86)/Ubisoft/Ubisoft Game Launcher").is_dir(), install: Some("https://ubisoftconnect.com/"), how: "Starts through Ubisoft Connect", adapter: Box::new(UbisoftAdapter) });
        v.push(Src { id: "gog", name: "GOG Galaxy", present: PathBuf::from("C:/Program Files (x86)/GOG Galaxy").is_dir(), install: Some("https://www.gog.com/galaxy"), how: "Starts the game's own program (DRM-free)", adapter: Box::new(GogGalaxyAdapter) });
        v.push(Src { id: "epic", name: "Epic Games Launcher", present: egl.exists(), install: Some("https://store.epicgames.com/download"), how: "Starts through the Epic Games Launcher", adapter: Box::new(EpicLauncherAdapter::new(egl)) });
        let drives = ["C", "D", "E", "F", "G"].iter().map(|d| PathBuf::from(format!("{d}:/XboxGames"))).collect();
        v.push(Src { id: "xbox", name: "Xbox app and Game Pass", present: xbox_app, install: None, how: "Starts as a Windows app", adapter: Box::new(XboxAdapter::new(drives, local.join("Packages"))) });
    }
    more_sources(&mut v, extra);
    v
}

/// Where the person's source add-ons live (`<app data>/sources`), set once at start.
pub static ADDON_DIR: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

/// Names of add-ons live as long as the program: each is made once.
fn intern(s: &str) -> &'static str {
    static NAMES: std::sync::Mutex<Vec<&'static str>> = std::sync::Mutex::new(Vec::new());
    let mut n = NAMES.lock().unwrap();
    if let Some(x) = n.iter().find(|x| **x == s) { return x }
    let x: &'static str = Box::leak(s.to_string().into_boxed_str());
    n.push(x);
    x
}

/// The add-on files that could not be read, with why (for Find games).
#[allow(dead_code)]
pub fn addon_problems() -> Vec<String> {
    ADDON_DIR.get().map(|d| load_addons(d).1).unwrap_or_default()
}

/// More launchers, read from their own files, and the person's add-ons.
fn more_sources(v: &mut Vec<Src>, extra: &str) {
    let h = home();
    let win = cfg!(windows);
    let local = env_dir("LOCALAPPDATA", h.join("AppData/Local"));
    let roaming = env_dir("APPDATA", h.join(".config"));
    let drives = ["C", "D", "E", "F"];
    let both = |f: &dyn Fn(&str) -> PathBuf| -> Vec<PathBuf> { drives.iter().map(|d| f(d)).collect() };
    if win {
        let bn = PathBuf::from("C:/ProgramData/Battle.net/Agent/product.db");
        v.push(Src { id: "battlenet", name: "Battle.net", present: bn.is_file() || PathBuf::from("C:/Program Files (x86)/Battle.net").is_dir(), install: Some("https://download.battle.net/"), how: "Starts through Battle.net", adapter: Box::new(BattleNetAdapter::new(bn)) });
        let ea = both(&|d| PathBuf::from(format!("{d}:/Program Files/EA Games"))).into_iter().chain(both(&|d| PathBuf::from(format!("{d}:/Program Files (x86)/Origin Games")))).chain(both(&|d| PathBuf::from(format!("{d}:/Program Files (x86)/EA Games")))).collect::<Vec<_>>();
        v.push(Src { id: "ea", name: "EA app", present: PathBuf::from("C:/Program Files/Electronic Arts/EA Desktop").is_dir() || ea.iter().any(|d| d.is_dir()), install: Some("https://www.ea.com/ea-app"), how: "Starts through the EA app", adapter: Box::new(EaAppAdapter::new(ea)) });
        let rs = both(&|d| PathBuf::from(format!("{d}:/Program Files/Rockstar Games")));
        v.push(Src { id: "rockstar", name: "Rockstar Games Launcher", present: rs.iter().any(|d| d.is_dir()), install: Some("https://socialclub.rockstargames.com/rockstar-games-launcher"), how: "Starts the game's program (it opens the Rockstar launcher itself)", adapter: Box::new(FolderLibraryAdapter::new("rockstar", rs, ROCKSTAR_PROGRAMS)) });
        let riot = PathBuf::from("C:/ProgramData/Riot Games");
        v.push(Src { id: "riot", name: "Riot Client", present: riot.join("RiotClientInstalls.json").is_file(), install: Some("https://www.riotgames.com/"), how: "Starts through the Riot Client", adapter: Box::new(RiotAdapter::new(riot)) });
        let am = local.join("Amazon Games/Data/Games/Sql/GameInstallInfo.sqlite");
        v.push(Src { id: "amazon", name: "Amazon Games", present: am.is_file() || local.join("Amazon Games").is_dir(), install: Some("https://gaming.amazon.com/amazon-games-app"), how: "Starts through the Amazon Games app", adapter: Box::new(AmazonAdapter::new(am)) });
        let hb = roaming.join("Humble App/config.json");
        v.push(Src { id: "humble", name: "Humble App", present: hb.is_file(), install: Some("https://www.humblebundle.com/app"), how: "Starts the game's own program", adapter: Box::new(HumbleAdapter::new(hb)) });
        let lg = vec![PathBuf::from("C:/Program Files (x86)/Legacy Games"), PathBuf::from("C:/Legacy Games"), h.join("Documents/Legacy Games")];
        v.push(Src { id: "legacy", name: "Legacy Games", present: lg.iter().any(|d| d.is_dir()), install: Some("https://www.legacygames.com/"), how: "Starts the game's own program", adapter: Box::new(FolderLibraryAdapter::new("legacy", lg, &[])) });
        let ig = vec![h.join("IGClient/Games"), local.join("IGClient/Games"), roaming.join("IGClient/games")];
        v.push(Src { id: "indiegala", name: "IndieGala Client", present: ig.iter().any(|d| d.is_dir()), install: Some("https://www.indiegala.com/client"), how: "Starts the game's own program", adapter: Box::new(FolderLibraryAdapter::new("indiegala", ig, &[])) });
    } else {
        let bottles = h.join(".local/share/bottles/bottles");
        let bottles_flat = h.join(".var/app/com.usebottles.bottles/data/bottles/bottles");
        v.push(Src { id: "bottles", name: "Bottles", present: bottles.is_dir() || bottles_flat.is_dir(), install: Some("https://flathub.org/apps/com.usebottles.bottles"), how: "Starts with bottles-cli, in its bottle", adapter: Box::new(BottlesAdapter::new(if bottles_flat.is_dir() { bottles_flat } else { bottles }, h.join(".var/app/com.usebottles.bottles").is_dir())) });
        let mg = vec![h.join("GOG Games")];
        v.push(Src { id: "minigalaxy", name: "Minigalaxy", present: h.join(".config/minigalaxy").is_dir() || mg.iter().any(|d| d.is_dir()), install: Some("https://flathub.org/apps/io.github.sharkwouter.Minigalaxy"), how: "Starts the game's start.sh", adapter: Box::new(MinigalaxyAdapter::new(mg)) });
        let mm = [("multimc", h.join(".local/share/multimc/instances")), ("polymc", h.join(".local/share/PolyMC/instances"))].into_iter().find(|(_, d)| d.is_dir());
        let (mname, mdir) = mm.clone().unwrap_or(("multimc", h.join(".local/share/multimc/instances")));
        v.push(Src { id: "multimc", name: "MultiMC and PolyMC instances", present: mm.is_some(), install: None, how: "Starts the instance in its launcher", adapter: Box::new(MultiMcAdapter::new(mdir, on_host(mname))) });
    }
    let itch = [roaming.join("itch/db/butler.db"), h.join(".var/app/io.itch.itch/config/itch/db/butler.db")].into_iter().find(|p| p.is_file()).unwrap_or_else(|| roaming.join("itch/db/butler.db"));
    v.push(Src { id: "itch", name: "itch.io app", present: itch.is_file(), install: Some("https://itch.io/app"), how: "Starts the game's own program, or through the itch app", adapter: Box::new(ItchAdapter::new(itch)) });
    let ra_dirs = vec![env_dir("APPDATA", h.join(".config")).join("RetroArch/playlists"), h.join(".config/retroarch/playlists"), h.join(".var/app/org.libretro.RetroArch/config/retroarch/playlists"), PathBuf::from("C:/RetroArch-Win64/playlists")];
    let ra_exe = on_host("retroarch").or_else(|| flatpak("org.libretro.RetroArch").into_iter().find(|p| p.is_file())).or_else(|| [PathBuf::from("C:/RetroArch-Win64/retroarch.exe"), PathBuf::from("C:/Program Files/RetroArch/retroarch.exe"), PathBuf::from("C:/RetroArch/retroarch.exe")].into_iter().find(|p| p.is_file()));
    v.push(Src { id: "retroarch", name: "RetroArch playlists", present: ra_dirs.iter().any(|d| d.is_dir()), install: Some("https://www.retroarch.com/"), how: "Starts RetroArch with the playlist's core and game", adapter: Box::new(RetroArchAdapter::new(ra_dirs, ra_exe)) });
    let _ = extra;
    // streaming: Moonlight, Steam Link, Xbox Cloud Gaming
    let moon = on_host("moonlight").or_else(|| flatpak("com.moonlight_stream.Moonlight").into_iter().find(|p| p.is_file())).or_else(|| [PathBuf::from("C:/Program Files/Moonlight Game Streaming/Moonlight.exe"), local.join("Programs/Moonlight Game Streaming/Moonlight.exe")].into_iter().find(|p| p.is_file()));
    let link = on_host("steamlink").or_else(|| flatpak("com.valvesoftware.SteamLink").into_iter().find(|p| p.is_file()));
    v.push(Src { id: "remote", name: "Remote play", present: true, install: None, how: "Opens the streaming app or web page", adapter: Box::new(RemotePlayAdapter::new(moon, link)) });
    // add-ons: one source per file in <app data>/sources
    if let Some(dir) = ADDON_DIR.get() {
        let vars: std::collections::HashMap<String, String> = [("home", h.clone()), ("appdata", env_dir("APPDATA", h.join(".config"))), ("localappdata", local.clone()), ("programfiles", PathBuf::from("C:/Program Files")), ("programfilesx86", PathBuf::from("C:/Program Files (x86)")), ("programdata", PathBuf::from("C:/ProgramData")), ("xdgdata", h.join(".local/share")), ("xdgconfig", h.join(".config"))]
            .into_iter().map(|(k, p)| (k.to_string(), p.to_string_lossy().replace('\\', "/"))).collect();
        for a in load_addons(dir).0.into_iter().filter(|a| a.on_this_os()) {
            let present = a.scan.iter().any(|r| !obsydyn_adapters::expand_glob(&r.glob.split(['{', '*', '?']).next().unwrap_or("").trim_end_matches('/').to_string()).is_empty());
            v.push(Src { id: intern(&format!("addon-{}", a.id)), name: intern(&a.name), present, install: None, how: "Source add-on", adapter: Box::new(AddonAdapter::new(a, vars.clone())) });
        }
    }
}

/// What one source finds, with Prism instances pointed at wherever Prism Launcher is installed.
pub fn scan(s: &Src) -> Vec<Game> {
    let mut games = s.adapter.scan();
    if games.iter().any(|g| g.source == Source::MinecraftJava) {
        let prism = on_host("prismlauncher").or_else(|| app_entries().into_iter().find(|a| a.key == "prism").and_then(|a| a.find(&[])));
        for g in games.iter_mut().filter(|g| g.source == Source::MinecraftJava) {
            g.exe = prism.clone();
        }
    }
    games
}

/// In a Flatpak `/usr` and the system Flatpaks are the sandbox's own. The host's game entries are copied,
/// through the host bridge Obsydyn already uses to start games, into its own cache.
#[cfg(target_os = "linux")]
fn host_menu_copy() -> Option<PathBuf> {
    let dir = env_dir("XDG_CACHE_HOME", home().join(".cache")).join("obsydyn-host-menu");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).ok()?;
    let script = r#"for f in /usr/share/applications/*.desktop /var/lib/flatpak/exports/share/applications/*.desktop; do if [ -f "$f" ] && grep -qE '^Categories=(.*;)?Game(;|$)' "$f"; then cp -L "$f" "$1/"; fi; done"#;
    obsydyn_core::host::command("sh").args(["-c", script, "sh"]).arg(&dir).status().ok()?;
    Some(dir)
}

/// Every game every source finds. A game two sources list (an old Legendary setup and the
/// Epic launcher) is kept once, from the source that can start it.
pub fn scan_all(extra: &str) -> Vec<Game> {
    scan_all_with(extra, &|_, _, _| {})
}

/// `scan_all`, telling `progress` (done, total, source name) as each source is looked at.
pub fn scan_all_with(extra: &str, progress: &dyn Fn(usize, usize, &str)) -> Vec<Game> {
    let srcs = all(extra);
    let n = srcs.len();
    let mut found: Vec<Game> = srcs.iter().enumerate().flat_map(|(i, s)| { progress(i, n, s.name); scan(s) }).collect();
    progress(n, n, "");
    drop_known_pcapps(&mut found);
    merge(found)
}

/// A game from the PC's program list that another source has already (its program or one of its folders lies inside
/// that game's folder) is that source's: not a second tile.
fn drop_known_pcapps(found: &mut Vec<Game>) {
    let slash = |p: &Path| p.to_string_lossy().replace('\\', "/").to_lowercase();
    let folders: Vec<String> = found.iter().filter(|g| !g.id.0.starts_with("native:pcapp:")).filter_map(crate::game_folder).filter(|d| d.components().count() >= 4).map(|d| format!("{}/", slash(&d).trim_end_matches('/'))).collect();
    found.retain(|g| {
        if !g.id.0.starts_with("native:pcapp:") { return true }
        let mut dirs = obsydyn_adapters::pcapp_parts(g.native_id.as_deref()).1;
        if dirs.is_empty() { dirs.extend(g.exe.as_ref().and_then(|e| e.parent()).map(|p| p.to_path_buf())) }
        !dirs.iter().any(|d| { let d = format!("{}/", slash(d).trim_end_matches('/')); folders.iter().any(|f| d.starts_with(f.as_str())) })
    });
}

/// One tile per game across sources (see `scan_all`).
fn merge(found: Vec<Game>) -> Vec<Game> {
    let mut out: Vec<Game> = Vec::new();
    // the same game bought in two stores (Among Us on Steam and Epic) is one tile: an installed copy
    // that can start wins, else the first store in the list (Steam) keeps it
    let key = |g: &Game| g.title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    // two folders that happen to hold a game of the same name are two games
    let folder = |g: &Game| g.native_id.as_deref().is_some_and(|n| n.starts_with("folder:"));
    let store = |g: &Game| matches!(g.source, Source::Steam | Source::Epic | Source::Xbox | Source::Gog | Source::Lutris | Source::Ubisoft | Source::Native);
    // looked up, not searched: libraries of thousands of owned games
    let mut by_id = std::collections::HashMap::new();
    let mut by_name = std::collections::HashMap::new();
    for g in found {
        let name = store(&g).then(|| key(&g));
        let same_name = name.as_ref().and_then(|n| by_name.get(n).copied()).filter(|&i: &usize| !(folder(&g) && folder(&out[i])));
        let at = by_id.get(&g.id).copied().into_iter().chain(same_name).min();
        let i = match at {
            Some(i) => {
                let old: &Game = &out[i];
                if (g.installed && !old.installed) || (g.installed == old.installed && startable(old).is_err() && startable(&g).is_ok()) {
                    by_id.insert(g.id.clone(), i);
                    out[i] = g;
                }
                i
            }
            None => {
                by_id.insert(g.id.clone(), out.len());
                out.push(g);
                out.len() - 1
            }
        };
        if let Some(n) = name { by_name.entry(n).or_insert(i); }
    }
    out
}

// ---------- Check this PC ----------

#[derive(Serialize, Clone)]
pub struct Check {
    pub id: String,
    pub group: &'static str,
    pub name: String,
    /// ok, warn (found but something is wrong), off (not installed), info
    pub status: &'static str,
    pub detail: String,
    pub how: String,
    pub games: usize,
    pub install: Option<String>,
}

/// Whether the program a game starts with is really there.
pub fn startable(g: &Game) -> Result<(), String> {
    let Some(spec) = launch_spec(g) else { return Err("no way to start it".into()) };
    let p = &spec.program;
    let ok = if p.components().count() > 1 { p.exists() } else { cfg!(windows) && p == Path::new("explorer.exe") || on_path(&p.to_string_lossy()).is_some() };
    if ok { Ok(()) } else { Err(format!("{} is missing", p.display())) }
}

fn plural(n: usize, one: &str) -> String {
    if n == 1 { format!("1 {one}") } else { format!("{n} {one}s") }
}

pub fn analyze(extra: &str) -> Vec<Check> {
    analyze_with(extra, &|_, _, _| {})
}

/// `analyze`, telling `progress` (done, total, what) as it goes. Each source is scanned once.
pub fn analyze_with(extra: &str, progress: &dyn Fn(usize, usize, &str)) -> Vec<Check> {
    let mut out = Vec::new();
    let win = cfg!(windows);
    // what the system has to offer for starting things
    if !win {
        for (id, name, need) in [("xdg-open", "Link opener (xdg-open)", "Steam, Heroic and store links open with it"), ("flatpak", "Flatpak", "Most launchers on Bazzite are flatpaks"), ("gamescope", "gamescope", "Needed for the console session")] {
            let have = on_host(id);
            out.push(Check { id: format!("tool:{id}"), group: "System", name: name.into(), status: if have.is_some() { "ok" } else if id == "gamescope" { "info" } else { "warn" }, detail: have.map(|p| p.display().to_string()).unwrap_or_else(|| format!("Not found. {need}.")), how: String::new(), games: 0, install: None });
        }
    }
    let srcs = all(extra);
    let n = srcs.len() + 1;
    let scanned: Vec<Vec<Game>> = srcs.iter().enumerate().map(|(i, s)| { progress(i, n, s.name); scan(s) }).collect();
    progress(n - 1, n, "Emulators");
    // a game that another source can start is fine, even if this one cannot
    let works: std::collections::HashSet<String> = scanned.iter().flatten().filter(|g| startable(g).is_ok()).map(|g| g.id.0.clone()).collect();
    for (s, games) in srcs.iter().zip(scanned.iter()) {
        let games = games.clone();
        if s.id == "apps" {
            // one row per launcher app, also the ones that are missing
            for a in app_entries() {
                if (a.key == "bedrocklauncher" && !win) || (a.key == "mcpelauncher" && win) || a.key == "badlion" && games.iter().all(|g| !g.id.0.ends_with(":badlion")) { continue }
                let found = games.iter().find(|g| g.native_id.as_deref() == Some(&format!("app:{}", a.key)));
                let (status, detail) = match found {
                    Some(g) => match startable(g) { Ok(()) => ("ok", g.exe.as_ref().map(|p| p.display().to_string()).unwrap_or_default()), Err(e) => ("warn", e) },
                    None => ("off", "Not installed, or not where Obsydyn looks.".to_string()),
                };
                out.push(Check { id: format!("app:{}", a.key), group: "Apps", name: a.title.clone(), status, detail, how: if win { "Opens the app".into() } else { "Opens the app (flatpak or AppImage)".into() }, games: found.is_some() as usize, install: install_url(&a.key) });
            }
            continue;
        }
        let bad: Vec<(String, String)> = games.iter().filter(|g| !works.contains(&g.id.0)).filter_map(|g| startable(g).err().map(|e| (g.title.clone(), e))).collect();
        let later = games.iter().filter(|g| !g.installed).count();
        let (status, detail) = if later > 0 && bad.is_empty() {
            ("ok", format!("{} installed, {} more to install", plural(games.len() - later, "game"), later))
        } else if !games.is_empty() && bad.is_empty() {
            ("ok", format!("{} found, all can start", plural(games.len(), "game")))
        } else if !bad.is_empty() {
            let names: Vec<String> = bad.iter().take(3).map(|(t, e)| format!("{t} ({e})")).collect();
            ("warn", format!("{} of {} cannot start: {}", bad.len(), games.len(), names.join(", ")))
        } else if s.id == "recomp" {
            ("info", "None found. Put ports in your Games or Applications folder, or add their folder under Find games.".into())
        } else if s.present {
            ("info", "Installed, no games installed in it yet".into())
        } else {
            ("off", "Not installed".into())
        };
        if status == "off" && s.install.is_none() { continue }
        out.push(Check { id: s.id.into(), group: "Games", name: s.name.into(), status, detail, how: s.how.into(), games: games.len(), install: s.install.map(String::from) });
    }
    // Minecraft Bedrock on Windows comes from the Xbox scan
    if win {
        let mc = srcs.iter().zip(scanned.iter()).find(|(s, _)| s.id == "xbox").map(|(_, g)| g.iter().any(|g| g.source == Source::MinecraftBedrock)).unwrap_or(false);
        out.push(Check { id: "mcb".into(), group: "Apps", name: "Minecraft for Windows (Bedrock)".into(), status: if mc { "ok" } else { "off" }, detail: if mc { "Installed from the Microsoft Store".into() } else { "Not installed".into() }, how: "Starts as a Windows app".into(), games: mc as usize, install: None });
    }
    // emulators
    let found: Vec<&str> = EMULATORS.iter().filter(|(_, flat, bin)| (!flat.is_empty() && flatpak(flat).iter().any(|p| p.is_file())) || on_path(bin).is_some()).map(|(n, _, _)| *n).collect();
    progress(n, n, "");
    out.push(Check { id: "emulators".into(), group: "Emulation", name: "Emulators".into(), status: if found.is_empty() { "info" } else { "ok" }, detail: if found.is_empty() { "None found. Install them from the software store (on Bazzite: EmuDeck or flatpaks).".into() } else { found.join(", ") }, how: String::new(), games: 0, install: None });
    out
}

fn install_url(key: &str) -> Option<String> {
    Some(match key {
        "recomplauncher" => "https://recomplauncher.com/",
        "heroic" => "https://heroicgameslauncher.com/",
        "modrinth" => "https://modrinth.com/app",
        "curseforge" => "https://www.curseforge.com/download/app",
        "lunar" => "https://www.lunarclient.com/download",
        "prism" => "https://prismlauncher.org/download/",
        "mcpelauncher" => "https://flathub.org/apps/io.mrarm.mcpelauncher",
        "bedrocklauncher" => "https://github.com/BedrockLauncher/BedrockLauncher/releases",
        _ => return None,
    }.to_string())
}

#[cfg(test)]
mod play_tests {
    #[test]
    fn heroic_dates_and_one_tile_with_the_installed_copy() {
        assert_eq!(super::iso_secs("1970-01-01T00:00:00.000Z"), 0);
        assert_eq!(super::iso_secs("2024-02-29T12:00:00.000Z"), 1_709_208_000);
        assert_eq!(super::iso_secs("soon"), 0);
        let game = |s: obsydyn_core::Source, id: &str, title: &str, here: bool| { let mut g = obsydyn_core::Game::new(s, id, title); g.installed = here; g };
        use obsydyn_core::Source::{Epic, Gog, Steam};
        // an owned Heroic entry gives way to the installed copy, whichever comes first
        let out = super::merge(vec![game(Epic, "a", "Hades", false), game(Steam, "1", "Hades", true), game(Gog, "9", "Prey", true), game(Gog, "9", "Prey", false), game(Epic, "b", "Prey", false)]);
        assert_eq!(out.iter().map(|g| (g.id.0.as_str(), g.installed)).collect::<Vec<_>>(), vec![("steam:1", true), ("gog:9", true)]);
        let many: Vec<_> = (0..2000).map(|i| game(Epic, &format!("g{i}"), &format!("Game {i}"), false)).collect();
        let started = std::time::Instant::now();
        assert_eq!(super::merge(many).len(), 2000);
        assert!(started.elapsed().as_secs() < 3);
    }

    /// Read-only: which launchers this PC has and how many games each one finds.
    /// `cargo test -p obsydyn-app real_library_scan -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_library_scan() {
        for s in super::all("") { println!("SRC {:<18} present={} games={}", s.id, s.present, s.adapter.scan().len()) }
    }
}

#[cfg(test)]
mod place_tests {
    use super::*;

    #[test]
    fn steam_outside_its_default_folder_is_read_once() {
        let out = "\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\n    SteamPath    REG_SZ    d:/my games/steam\n";
        assert_eq!(steam_dir(out, "SteamPath"), Some(PathBuf::from("d:/my games/steam")));
        assert_eq!(steam_dir("", "SteamPath"), None);
        assert_eq!(unique_dirs(vec!["/a/Steam".into(), "/a/Steam/".into(), "/b".into()]).len(), 2);
    }

    #[test]
    fn folder_games_of_the_same_name_stay_apart() {
        let folder = |k: &str| { let mut g = Game::new(Source::Native, &format!("folder:{k}"), "DOOM"); g.native_id = Some(format!("folder:{k}")); g };
        assert_eq!(merge(vec![folder("a"), folder("b"), folder("a")]).len(), 2);
    }
}
