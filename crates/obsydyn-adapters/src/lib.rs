//! Source adapters: find installed games and say how to start them.
//! A scan never fails because a folder is missing or a file is odd. It returns what it can read.

mod fake;
mod legendary;
mod prism;
mod recomp;
mod steam;

pub use fake::FakeAdapter;
pub use legendary::LegendaryAdapter;
pub use prism::PrismAdapter;
pub use recomp::RecompAdapter;
pub use steam::SteamAdapter;

use obsydyn_core::run::LaunchSpec;
use obsydyn_core::{Game, Source};

pub trait Adapter {
    fn source(&self) -> Source;
    fn scan(&self) -> Vec<Game>;
}

/// How to start a game. Obsydyn starts games itself. Exceptions are Minecraft (own launcher)
/// and protected Steam games, which only run through Steam.
pub fn launch_spec(game: &Game) -> Option<LaunchSpec> {
    let id = game.native_id.clone().unwrap_or_default();
    match game.source {
        Source::Steam => Some(LaunchSpec {
            program: "steam".into(),
            args: vec![format!("steam://rungameid/{id}")],
            ..Default::default()
        }),
        Source::Epic => Some(LaunchSpec { program: "legendary".into(), args: vec!["launch".into(), id], ..Default::default() }),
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
    fn a_game_with_no_way_to_start_gives_none() {
        assert!(launch_spec(&Game::new(Source::Native, "x", "X")).is_none());
    }
}
