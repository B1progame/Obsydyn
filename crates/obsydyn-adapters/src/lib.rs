//! Source adapters: find installed games and say how to start them.
//! A scan never fails because a folder is missing or a file is odd. It returns what it can read.

mod fake;
mod legendary;
mod pc;
mod prism;
mod recomp;
mod steam;

pub use fake::FakeAdapter;
pub use legendary::LegendaryAdapter;
pub use pc::{AppsAdapter, EpicLauncherAdapter, XboxAdapter};
pub use prism::PrismAdapter;
pub use recomp::RecompAdapter;
pub use steam::SteamAdapter;

use obsydyn_core::run::LaunchSpec;
use obsydyn_core::{Game, Source};

pub trait Adapter {
    fn source(&self) -> Source;
    fn scan(&self) -> Vec<Game>;
}

/// A store link: Windows opens it with the store's app, Linux with xdg-open (Steam handles steam:// itself).
fn open_link(url: String) -> LaunchSpec {
    if cfg!(windows) {
        LaunchSpec { program: "explorer.exe".into(), args: vec![url], ..Default::default() }
    } else if url.starts_with("steam://") {
        LaunchSpec { program: "steam".into(), args: vec![url], ..Default::default() }
    } else {
        LaunchSpec { program: "xdg-open".into(), args: vec![url], ..Default::default() }
    }
}

/// How to start a game. Obsydyn starts games itself. Exceptions are Minecraft (own launcher)
/// and protected Steam games, which only run through Steam.
pub fn launch_spec(game: &Game) -> Option<LaunchSpec> {
    let id = game.native_id.clone().unwrap_or_default();
    match game.source {
        Source::Steam => Some(open_link(format!("steam://rungameid/{id}"))),
        // installed by the Epic Games Launcher: start through it; otherwise through legendary
        Source::Epic => match id.strip_prefix("egl:").map(|r| r.splitn(3, ':').collect::<Vec<_>>()) {
            Some(p) if p.len() == 3 => Some(open_link(format!("com.epicgames.launcher://apps/{}%3A{}%3A{}?action=launch&silent=true", p[0], p[1], p[2]))),
            _ => Some(LaunchSpec { program: "legendary".into(), args: vec!["launch".into(), id], ..Default::default() }),
        },
        _ if id.starts_with("xbox:") => Some(LaunchSpec { program: "explorer.exe".into(), args: vec![format!("shell:AppsFolder\\{}", &id[5..])], ..Default::default() }),
        Source::MinecraftJava => {
            Some(LaunchSpec { program: "prismlauncher".into(), args: vec!["--launch".into(), id], ..Default::default() })
        }
        _ => game.exe.as_ref().map(|exe| LaunchSpec {
            program: exe.clone(),
            args: game.args.clone(),
            cwd: exe.parent().map(|p| p.to_path_buf()),
            env: Vec::new(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn a_game_with_no_way_to_start_gives_none() {
        assert!(launch_spec(&Game::new(Source::Native, "x", "X")).is_none());
    }
}
