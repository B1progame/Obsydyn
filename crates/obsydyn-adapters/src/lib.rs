//! Source adapters: find installed games and say how to start them.
//! A scan never fails because a folder is missing or a file is odd. It returns what it can read.

mod addons;
mod fake;
mod heroic;
mod launchers;
mod legendary;
mod more;
mod others;
mod pc;
pub mod allapps;
pub mod pcapps;
mod prism;
mod recomp;
mod recomplauncher;
mod steam;
pub mod steam_meta;

pub use addons::{expand_glob, load_addons, Addon, AddonAdapter};
pub use fake::FakeAdapter;
pub use launchers::{link_for, parse_bottle, AmazonAdapter, BattleNetAdapter, BottlesAdapter, EaAppAdapter, FolderLibraryAdapter, HumbleAdapter, ItchAdapter, MinigalaxyAdapter, MultiMcAdapter, RemotePlayAdapter, RetroArchAdapter, RiotAdapter, ROCKSTAR_PROGRAMS};
pub use heroic::{heroic_denied, heroic_read, heroic_url, HeroicAdapter, HeroicGame};
pub use legendary::LegendaryAdapter;
pub use more::{parse_shortcuts, read_goggame, GogInfoAdapter, LutrisAdapter, SteamShortcutsAdapter};
pub use others::{exec_parts, split_args, title_for, windows_suggestions, DesktopAdapter, GogGalaxyAdapter, Suggestion, UbisoftAdapter};
pub use pcapps::PcAppsAdapter;
pub use pc::{AppEntry, AppsAdapter, EpicLauncherAdapter, XboxAdapter};
pub use prism::PrismAdapter;
pub use recomp::{RecompAdapter, PORTS};
pub use recomplauncher::{catalog_art, RecompLauncherAdapter};
pub use steam::{steam_playtimes, SteamAdapter};
pub mod shortcut;

use obsydyn_core::run::LaunchSpec;
use obsydyn_core::{Game, Source};

pub trait Adapter {
    fn source(&self) -> Source;
    fn scan(&self) -> Vec<Game>;
}

/// A store link: Windows opens it with the store's app, Linux with xdg-open (Steam handles steam:// itself).
/// These helpers exit at once, so the game's folder (when known) is watched for its own process.
fn open_link(url: String, game: &Game) -> LaunchSpec {
    let program = if cfg!(windows) { "explorer.exe" } else if url.starts_with("steam://") { "steam" } else { "xdg-open" };
    LaunchSpec { program: program.into(), args: vec![url], watch: folder(game), ..Default::default() }
}

/// The game's install folder: Steam, Epic, Heroic and Xbox games keep it in `exe`.
fn folder(game: &Game) -> Option<std::path::PathBuf> {
    let p = game.exe.as_ref()?;
    if p.is_dir() { Some(p.clone()) } else { p.parent().filter(|d| d.is_dir()).map(|d| d.to_path_buf()) }
}

/// The `start` of a port's `recomplauncher.json`: the game program (the first listed one that is
/// there), its options and environment, with `{install}` standing for the port's folder.
pub fn port_start(dir: &std::path::Path) -> Option<LaunchSpec> {
    let txt = std::fs::read_to_string(dir.join("recomplauncher.json")).ok()?;
    let j: serde_json::Value = serde_json::from_str(&txt).ok()?;
    let st = &j["start"];
    let install = dir.to_string_lossy().to_string();
    let fill = |s: &str| s.replace("{install}", &install);
    let progs: Vec<&str> = match &st["program"] {
        serde_json::Value::String(s) => vec![s.as_str()],
        serde_json::Value::Array(a) => a.iter().filter_map(|v| v.as_str()).collect(),
        _ => vec![],
    };
    let program = progs.iter().map(|p| { let p = std::path::PathBuf::from(fill(p)); if p.is_absolute() { p } else { dir.join(p) } }).find(|p| p.is_file())?;
    let args = st["args"].as_array().into_iter().flatten().filter_map(|v| v.as_str()).map(fill).collect();
    let env = st["env"].as_object().into_iter().flatten().filter_map(|(k, v)| Some((k.clone(), fill(v.as_str()?)))).collect();
    Some(LaunchSpec { program, args, cwd: Some(dir.to_path_buf()), env, ..Default::default() })
}

/// A Paradox-style `launcher-settings.json` (in the game folder or its `launcher` folder): the game
/// program it names, so Play skips the Paradox launcher.
fn paradox_start(dir: &std::path::Path) -> Option<LaunchSpec> {
    let (j, at) = [dir.to_path_buf(), dir.join("launcher")].into_iter().find_map(|d| {
        let t = std::fs::read_to_string(d.join("launcher-settings.json")).ok()?;
        Some((serde_json::from_str::<serde_json::Value>(t.trim_start_matches('\u{feff}')).ok()?, d))
    })?;
    let exe = j["exePath"].as_str()?;
    let program = [dir.join(exe), at.join(exe)].into_iter().find(|p| p.is_file())?;
    let args = j["exeArgs"].as_array().into_iter().flatten().filter_map(|v| v.as_str()).map(String::from).collect();
    Some(LaunchSpec { program, args, cwd: Some(dir.to_path_buf()), ..Default::default() })
}

/// A launcher program beside the real game, named after it: `TmForeverLauncher.exe` next to
/// `TmForever.exe`, `wonder-launcher.exe` next to `wonder.exe`, `Fallout4Launcher.exe` next to
/// `Fallout4.exe`. `only`: the launcher to look at (a program found by the scan); none: any in the folder.
fn beside_launcher(dir: &std::path::Path, only: Option<&std::path::Path>) -> Option<LaunchSpec> {
    let exes: Vec<std::path::PathBuf> = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().map(|x| x.eq_ignore_ascii_case("exe")).unwrap_or(false)).collect();
    let stem = |p: &std::path::Path| p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    for l in exes.iter().filter(|p| only.map(|o| o == p.as_path()).unwrap_or(true) && stem(p).contains("launcher")) {
        let base = stem(l).replace("launcher", "");
        let base = base.trim_matches(|c: char| c == '-' || c == '_' || c == ' ' || c == '.');
        if base.len() < 2 { continue }
        if let Some(real) = exes.iter().find(|p| stem(p) == base) {
            return Some(LaunchSpec { program: real.clone(), cwd: Some(dir.to_path_buf()), ..Default::default() });
        }
    }
    None
}

/// A game found among the programs of this PC (Start menu, installed apps) carries in its `native_id`:
/// `pcapp:<key>|<name for pictures>|<folder the game really runs from>|...`. Returns the picture name (may be
/// empty) and the folders the game's own programs run from (empty: the program's folder itself).
pub fn pcapp_parts(native_id: Option<&str>) -> (String, Vec<std::path::PathBuf>) {
    let Some(id) = native_id.filter(|i| i.starts_with("pcapp:")) else { return (String::new(), Vec::new()) };
    let mut it = id.split('|').skip(1);
    let art = it.next().unwrap_or_default().to_string();
    (art, it.filter(|d| !d.is_empty()).map(std::path::PathBuf::from).collect())
}

/// The real game program behind a game's own launcher, when it can be told: a port's
/// recomplauncher.json, a Paradox launcher-settings.json, or a `…Launcher.exe` beside the game.
/// Steam games (Windows only: on Linux they run through Proton) start directly with Steam running
/// in the background; other stores keep their own start, which they need for sign-in and ownership.
/// Launcher apps (Modrinth, CurseForge, …) are wanted as they are.
fn direct(game: &Game) -> Option<LaunchSpec> {
    let exe = game.exe.as_ref()?;
    let (dir, found) = if exe.is_dir() { (exe.clone(), None) } else { (exe.parent()?.to_path_buf(), Some(exe.as_path())) };
    // a game with anti-cheat only starts through its store: the store hands over the sign-in token
    if has_anticheat(&dir) { return None }
    let steam = game.source == Source::Steam;
    if steam && !cfg!(windows) { return None }
    // started through Steam or Lutris on purpose
    if game.native_id.as_deref().is_some_and(|i| ["steamsc:", "lutris:", "battlenet:", "ea:", "amazon:", "itch:", "link:", "riot:", "bottles:", "multimc:", "pcapp:", "heroic:"].iter().any(|p| i.starts_with(p))) { return None }
    if !steam && !matches!(game.source, Source::Recomp | Source::Native | Source::Gog) { return None }
    let mut s = port_start(&dir).or_else(|| paradox_start(&dir)).or_else(|| beside_launcher(&dir, if steam { None } else { found }))?;
    if steam {
        let id = game.native_id.clone().unwrap_or_default();
        // the game talks to the running Steam directly instead of restarting itself through Steam
        s.env.push(("SteamAppId".into(), id.clone()));
        s.env.push(("SteamGameId".into(), id));
        s.watch = Some(dir);
    }
    Some(s)
}

/// Whether a game's folder ships Easy Anti-Cheat or BattlEye (file names only, nothing is read). Such a game's
/// program never starts on its own: it needs what its store (Epic, Steam) hands it.
pub fn has_anticheat(dir: &std::path::Path) -> bool {
    let hit = |d: &std::path::Path| std::fs::read_dir(d).into_iter().flatten().flatten().any(|e| {
        let n = e.file_name().to_string_lossy().to_lowercase();
        n == "easyanticheat" || n == "battleye" || n.starts_with("easyanticheat") || n.starts_with("beservice") || n.ends_with("_eac.exe") || n.ends_with("_be.exe") || n == "eac_launcher.exe"
    });
    hit(dir) || ["Binaries/Win64", "Binaries/Win32", "bin", "Win64"].iter().any(|s| hit(&dir.join(s)))
}

/// The link that makes the Epic Games Launcher start an installed game (silent: no store window).
pub fn epic_launch_url(namespace: &str, item: &str, app: &str) -> String {
    format!("com.epicgames.launcher://apps/{namespace}%3A{item}%3A{app}?action=launch&silent=true")
}

/// How to start a game, skipping the game's own launcher where the real program can be told.
pub fn launch_spec(game: &Game) -> Option<LaunchSpec> {
    launch_spec_with(game, true)
}

/// How to start a game. Programs start directly; stores whose games need them running (Steam,
/// Epic, Xbox, Heroic) start them through their link, hidden, and Obsydyn follows the game itself.
/// `skip_launcher`: start the real game behind a game's own launcher (see `direct`).
pub fn launch_spec_with(game: &Game, skip_launcher: bool) -> Option<LaunchSpec> {
    // a custom game added from an internet shortcut keeps the store's link instead of a program
    if let Some(url) = game.exe.as_ref().and_then(|e| e.to_str()).filter(|u| shortcut::store_link(u)) { return Some(open_link(url.to_string(), game)) }
    if skip_launcher {
        if let Some(s) = direct(game) { return Some(s) }
    }
    let id = game.native_id.clone().unwrap_or_default();
    match game.source {
        // installed through Heroic: its link starts the game with the right Wine/Proton and sign-in
        _ if id.starts_with("heroic:") => Some(open_link(heroic_url(&id, true)?, game)),
        // a non-Steam game added to Steam: through Steam, with its controller setup (and Proton on Linux)
        _ if id.starts_with("steamsc:") => Some(open_link(format!("steam://rungameid/{}", &id[8..]), game)),
        _ if id.starts_with("lutris:") => {
            let (flat, n) = match id[7..].strip_prefix('f') { Some(n) => (true, n), None => (false, &id[7..]) };
            let uri = format!("lutris:rungameid/{n}");
            Some(if flat { LaunchSpec { program: "flatpak".into(), args: vec!["run".into(), "net.lutris.Lutris".into(), uri], watch: folder(game), ..Default::default() } } else { LaunchSpec { program: "lutris".into(), args: vec![uri], watch: folder(game), ..Default::default() } })
        }
        Source::Steam => Some(open_link(format!("steam://rungameid/{id}"), game)),
        // itch: the game's own program when the app found one
        _ if id.starts_with("itch:") && game.exe.as_ref().is_some_and(|e| e.is_file()) => game.exe.as_ref().map(|exe| LaunchSpec { program: exe.clone(), cwd: exe.parent().map(|p| p.to_path_buf()), ..Default::default() }),
        // Battle.net, EA app, Amazon Games, itch and add-ons that start through a link
        _ if launchers::link_for(&id).is_some() => Some(open_link(launchers::link_for(&id)?, game)),
        _ if id.starts_with("ubisoft:") => Some(open_link(format!("uplay://launch/{}/0", &id[8..]), game)),
        // installed by the Epic Games Launcher: start through it; otherwise through legendary
        Source::Epic => match id.strip_prefix("egl:").map(|r| r.splitn(3, ':').collect::<Vec<_>>()) {
            Some(p) if p.len() == 3 => Some(open_link(epic_launch_url(p[0], p[1], p[2]), game)),
            _ => Some(LaunchSpec { program: "legendary".into(), args: vec!["launch".into(), id], watch: folder(game), ..Default::default() }),
        },
        _ if id.starts_with("xbox:") => Some(LaunchSpec { program: "explorer.exe".into(), args: vec![format!("shell:AppsFolder\\{}", &id[5..])], watch: folder(game), ..Default::default() }),
        Source::MinecraftJava => {
            // exe: where Prism Launcher itself is (a flatpak on Bazzite), filled in by the app
            Some(LaunchSpec { program: game.exe.clone().unwrap_or_else(|| "prismlauncher".into()), args: vec!["--launch".into(), id], ..Default::default() })
        }
        _ => game.exe.as_ref().filter(|e| !e.is_dir()).map(|exe| LaunchSpec {
            program: exe.clone(),
            args: game.args.clone(),
            // a bare name ("flatpak" for Bottles) has no folder, and an empty one stops the start
            cwd: exe.parent().filter(|p| !p.as_os_str().is_empty()).map(|p| p.to_path_buf()),
            // a program found on this PC that starts its game from another folder: that folder is followed
            watch: pcapp_parts(game.native_id.as_deref()).1.into_iter().next(),
            ..Default::default()
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_known_by_name_gets_no_empty_working_folder() {
        let mut g = Game::new(Source::Native, "bottles-gaming-storm", "Storm");
        g.native_id = Some("bottles:Gaming".into());
        g.exe = Some("flatpak".into());
        assert_eq!(launch_spec(&g).unwrap().cwd, None);
    }

    #[test]
    fn a_port_starts_its_game_not_its_launcher() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path();
        std::fs::write(d.join("wonder-launcher.exe"), "").unwrap();
        std::fs::write(d.join("wonder.exe"), "").unwrap();
        std::fs::write(d.join("recomplauncher.json"), r#"{"start":{"program":["wonder.exe"],"args":["--play"],"env":{"NX_DATA_ROOT":"{install}/data"}}}"#).unwrap();
        let mut g = Game::new(Source::Recomp, "superwonders", "SuperWonders");
        g.exe = Some(d.join("wonder-launcher.exe"));
        let s = launch_spec(&g).unwrap();
        assert!(s.program.ends_with("wonder.exe"));
        assert_eq!(s.args, vec!["--play"]);
        assert_eq!(s.env, vec![("NX_DATA_ROOT".to_string(), format!("{}/data", d.display()))]);
        // without the file the launcher beside the game is still skipped by its name
        std::fs::remove_file(d.join("recomplauncher.json")).unwrap();
        assert!(launch_spec(&g).unwrap().program.ends_with("wonder.exe"));
        // and switched off: the program as found
        assert!(launch_spec_with(&g, false).unwrap().program.ends_with("wonder-launcher.exe"));
    }

    #[test]
    fn steam_games_skip_known_launchers_on_windows() {
        let t = tempfile::tempdir().unwrap();
        let (tm, cs, plain) = (t.path().join("tm"), t.path().join("cs"), t.path().join("plain"));
        for d in [&tm, &cs, &plain] { std::fs::create_dir_all(d).unwrap() }
        for f in ["TmForeverLauncher.exe", "TmForever.exe"] { std::fs::write(tm.join(f), "").unwrap() }
        for f in ["Cities.exe", "dowser.exe"] { std::fs::write(cs.join(f), "").unwrap() }
        std::fs::write(cs.join("launcher-settings.json"), "\u{feff}{\"exePath\":\"Cities.exe\"}").unwrap();
        std::fs::write(plain.join("Game.exe"), "").unwrap();
        let mk = |d: &std::path::Path, id: &str| { let mut g = Game::new(Source::Steam, id, id); g.exe = Some(d.into()); g.native_id = Some(id.into()); g };
        let (a, b, c) = (launch_spec(&mk(&tm, "11020")).unwrap(), launch_spec(&mk(&cs, "255710")).unwrap(), launch_spec(&mk(&plain, "1")).unwrap());
        if cfg!(windows) {
            assert!(a.program.ends_with("TmForever.exe"));
            assert!(a.env.contains(&("SteamAppId".into(), "11020".into())));
            assert!(b.program.ends_with("Cities.exe"));
        } else {
            assert!(a.args[0].starts_with("steam://"));
        }
        // nothing to skip: through Steam as always
        assert!(c.args[0].starts_with("steam://"));
    }

    #[test]
    fn recomp_games_start_their_own_executable_in_their_folder() {
        let mut g = Game::new(Source::Recomp, "z", "Z");
        g.exe = Some("/games/z/z.exe".into());
        let s = launch_spec(&g).unwrap();
        assert_eq!(s.program, std::path::PathBuf::from("/games/z/z.exe"));
        assert_eq!(s.cwd, Some("/games/z".into()));
    }

    #[test]
    fn steam_games_start_through_steam() {
        let mut g = Game::new(Source::Steam, "620", "Portal 2");
        g.native_id = Some("620".into());
        assert_eq!(launch_spec(&g).unwrap().args, vec!["steam://rungameid/620"]);
    }

    #[test]
    fn epic_launcher_games_start_through_the_launcher_link() {
        let mut g = Game::new(Source::Epic, "a1", "Fortnite");
        g.native_id = Some("egl:fn:i1:a1".into());
        assert_eq!(launch_spec(&g).unwrap().args, vec!["com.epicgames.launcher://apps/fn%3Ai1%3Aa1?action=launch&silent=true"]);
    }

    #[test]
    fn an_epic_anticheat_game_always_starts_through_the_epic_link_never_its_program() {
        // Rocket League as the Epic Games Launcher lists it (LauncherInstalled.dat): the program is there, but
        // started on its own it fails without Epic's sign-in
        let t = tempfile::tempdir().unwrap();
        let d = t.path().join("rocketleague");
        std::fs::create_dir_all(d.join("Binaries/Win64/EasyAntiCheat")).unwrap();
        for f in ["Binaries/Win64/RocketLeague.exe", "Binaries/Win64/RocketLeague_EAC.exe", "Binaries/Win64/Launcher.exe"] { std::fs::write(d.join(f), "").unwrap() }
        let mut g = Game::new(Source::Epic, "Sugar", "Rocket League");
        g.native_id = Some("egl:9773aa1aa54f4f7b80e44bef04986cea:530145df28a24424923f5828cc9031a1:Sugar".into());
        g.exe = Some(d.clone());
        assert!(has_anticheat(&d));
        let url = "com.epicgames.launcher://apps/9773aa1aa54f4f7b80e44bef04986cea%3A530145df28a24424923f5828cc9031a1%3ASugar?action=launch&silent=true";
        assert_eq!(epic_launch_url("9773aa1aa54f4f7b80e44bef04986cea", "530145df28a24424923f5828cc9031a1", "Sugar"), url);
        for skip in [true, false] {
            let s = launch_spec_with(&g, skip).unwrap();
            assert_eq!(s.args, vec![url], "skip_launcher={skip}");
            assert!(!s.program.to_string_lossy().to_lowercase().contains("rocketleague"));
            assert_eq!(s.watch.as_deref(), Some(d.as_path()), "the game is followed in its folder");
        }
    }

    #[test]
    fn anticheat_is_told_by_file_names_only() {
        let t = tempfile::tempdir().unwrap();
        assert!(!has_anticheat(t.path()));
        std::fs::write(t.path().join("Game.exe"), "").unwrap();
        assert!(!has_anticheat(t.path()));
        std::fs::write(t.path().join("BEService.exe"), "").unwrap();
        assert!(has_anticheat(t.path()));
    }

    #[test]
    fn heroic_games_start_through_the_heroic_link() {
        let mut g = Game::new(Source::Epic, "Sugar", "Rocket League");
        g.native_id = Some("heroic:legendary:Sugar".into());
        assert_eq!(launch_spec(&g).unwrap().args, vec!["heroic://launch/legendary/Sugar?gui=false"]);
    }

    #[test]
    fn a_game_with_no_way_to_start_gives_none() {
        assert!(launch_spec(&Game::new(Source::Native, "x", "X")).is_none());
    }
}
