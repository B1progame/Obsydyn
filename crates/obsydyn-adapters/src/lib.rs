//! Source adapters: find installed games and say how to start them.
//! A scan never fails because a folder is missing or a file is odd. It returns what it can read.

mod fake;
mod heroic;
mod legendary;
mod others;
mod pc;
mod prism;
mod recomp;
mod recomplauncher;
mod steam;

pub use fake::FakeAdapter;
pub use heroic::HeroicAdapter;
pub use legendary::LegendaryAdapter;
pub use others::{exec_parts, split_args, title_for, windows_suggestions, DesktopAdapter, GogGalaxyAdapter, Suggestion, UbisoftAdapter};
pub use pc::{AppEntry, AppsAdapter, EpicLauncherAdapter, XboxAdapter};
pub use prism::PrismAdapter;
pub use recomp::{RecompAdapter, PORTS};
pub use recomplauncher::{catalog_art, RecompLauncherAdapter};
pub use steam::{steam_playtimes, SteamAdapter};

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

/// How to start a game. Programs start directly; stores whose games need them running (Steam,
/// Epic, Xbox, Heroic) start them through their link, hidden, and Obsydyn follows the game itself.
pub fn launch_spec(game: &Game) -> Option<LaunchSpec> {
    let id = game.native_id.clone().unwrap_or_default();
    match game.source {
        // installed through Heroic: its link starts the game with the right Wine/Proton and sign-in
        _ if id.starts_with("heroic:") => {
            let mut p = id[7..].splitn(2, ':');
            let (runner, app) = (p.next().unwrap_or_default(), p.next().unwrap_or_default());
            Some(open_link(format!("heroic://launch/{runner}/{app}"), game))
        }
        Source::Steam => Some(open_link(format!("steam://rungameid/{id}"), game)),
        _ if id.starts_with("ubisoft:") => Some(open_link(format!("uplay://launch/{}/0", &id[8..]), game)),
        // installed by the Epic Games Launcher: start through it; otherwise through legendary
        Source::Epic => match id.strip_prefix("egl:").map(|r| r.splitn(3, ':').collect::<Vec<_>>()) {
            Some(p) if p.len() == 3 => Some(open_link(format!("com.epicgames.launcher://apps/{}%3A{}%3A{}?action=launch&silent=true", p[0], p[1], p[2]), game)),
            _ => Some(LaunchSpec { program: "legendary".into(), args: vec!["launch".into(), id], watch: folder(game), ..Default::default() }),
        },
        _ if id.starts_with("xbox:") => Some(LaunchSpec { program: "explorer.exe".into(), args: vec![format!("shell:AppsFolder\\{}", &id[5..])], watch: folder(game), ..Default::default() }),
        Source::MinecraftJava => {
            // exe: where Prism Launcher itself is (a flatpak on Bazzite), filled in by the app
            Some(LaunchSpec { program: game.exe.clone().unwrap_or_else(|| "prismlauncher".into()), args: vec!["--launch".into(), id], ..Default::default() })
        }
        // a port that describes how it starts (recomplauncher.json): its game program directly,
        // never the port's own launcher window
        _ if game.exe.as_ref().and_then(|e| port_start(e.parent()?)).is_some() => game.exe.as_ref().and_then(|e| port_start(e.parent()?)),
        _ => game.exe.as_ref().filter(|e| !e.is_dir()).map(|exe| LaunchSpec {
            program: exe.clone(),
            args: game.args.clone(),
            cwd: exe.parent().map(|p| p.to_path_buf()),
            ..Default::default()
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
        // without the file: the program as found
        std::fs::remove_file(d.join("recomplauncher.json")).unwrap();
        assert!(launch_spec(&g).unwrap().program.ends_with("wonder-launcher.exe"));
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
    fn heroic_games_start_through_the_heroic_link() {
        let mut g = Game::new(Source::Epic, "Sugar", "Rocket League");
        g.native_id = Some("heroic:legendary:Sugar".into());
        assert_eq!(launch_spec(&g).unwrap().args, vec!["heroic://launch/legendary/Sugar"]);
    }

    #[test]
    fn a_game_with_no_way_to_start_gives_none() {
        assert!(launch_spec(&Game::new(Source::Native, "x", "X")).is_none());
    }
}
