//! Which processes are a started game, and which only show that its start is still going on (store
//! wrappers, launchers in its folder, shader processing). Pure: it works on a process list, whether
//! that came from this system or from the host's `ps`, so Linux cases are tested everywhere.

use crate::run::{belongs_to, helper, is_wine, norm, wants_of, wine_path, Proc, Want};
use std::path::{Path, PathBuf};
use std::time::Duration;

/// A program started by Obsydyn itself that never shows the game: this long, then the start failed.
pub const START_GRACE: Duration = Duration::from_secs(60);
/// A store may first update, sign in, process shaders or show its own dialog.
pub const STORE_GRACE: Duration = Duration::from_secs(180);
/// The longest a start is waited for while the store is evidently still preparing the game.
pub const PREPARE_MAX: Duration = Duration::from_secs(30 * 60);
/// Evidence of preparing older than this no longer counts.
const PREPARE_FRESH: Duration = Duration::from_secs(20);

/// Whether a start whose game has not shown up is given up on.
pub fn gave_up(elapsed: Duration, since_preparing: Option<Duration>, store: bool, quit_asked: bool) -> bool {
    if quit_asked { return true }
    if elapsed < if store { STORE_GRACE } else { START_GRACE } { return false }
    elapsed >= PREPARE_MAX || since_preparing.is_none_or(|d| d > PREPARE_FRESH)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Role {
    Game,
    /// not the game, but a sign that it is still being started
    Preparing,
    Other,
}

/// What is known about one started game.
pub struct Target {
    want: Want,
    /// Steam's app id, when Steam starts it
    pub steam: Option<String>,
    /// the store's own name for it (Heroic, legendary)
    app: Option<String>,
    /// the program Obsydyn starts, when it is one from the game's folder
    program: Option<PathBuf>,
    /// started through a link: what was started is the store's opener or client, never to be signalled
    pub link: bool,
    /// a store does the starting, so it may take long
    pub store: bool,
}

fn stem(p: &str) -> String {
    let p = p.replace('\\', "/");
    Path::new(&p).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default()
}

/// A store's client or Obsydyn: never the game, whatever folder it is in.
fn client(name: &str) -> bool {
    matches!(name.to_lowercase().as_str(), "steam" | "heroic" | "obsydyn")
}

impl Target {
    pub fn new(program: &Path, args: &[String], env: &[(String, String)], dir: &Path) -> Target {
        let name = stem(&program.to_string_lossy()).to_lowercase();
        let link = matches!(name.as_str(), "steam" | "xdg-open" | "explorer") || args.iter().any(|a| a.contains("://") || a.starts_with("lutris:"));
        let mut steam = env.iter().find(|(k, _)| k == "SteamAppId").map(|(_, v)| v.clone());
        let mut app = None;
        for a in args {
            if let Some(id) = a.strip_prefix("steam://rungameid/") {
                // a non-Steam game's link carries a 64-bit id; Steam's processes name its upper half
                if let Ok(n) = id.parse::<u64>() { steam = Some(if n > u32::MAX as u64 { n >> 32 } else { n }.to_string()) }
            }
            // the long form, which carries start options
            if let Some(q) = a.strip_prefix("heroic://launch?") {
                app = q.split('&').find_map(|p| p.strip_prefix("appName=")).map(String::from);
            }
            if let Some(r) = a.strip_prefix("heroic://launch/") {
                app = r.split('?').next().and_then(|r| r.rsplit('/').next()).map(String::from);
            }
        }
        if name == "legendary" && args.first().is_some_and(|a| a == "launch") { app = args.get(1).cloned() }
        let want = wants_of(&[(String::from("game"), dir.to_path_buf())]).remove(0);
        let program_norm = norm(program);
        let program = want.native.iter().any(|f| program_norm.starts_with(f.as_str())).then(|| program.to_path_buf());
        let store = link || name == "legendary";
        Target { want, steam: steam.filter(|s| !s.is_empty() && s != "0"), app, program, link, store }
    }

    /// `env_app`: the SteamAppId / SteamGameId in the process's environment, asked only when needed.
    pub fn role(&self, p: &Proc, env_app: impl FnOnce() -> Option<String>) -> Role {
        let exe_stem = p.exe.as_deref().map(|e| stem(&e.to_string_lossy())).unwrap_or_default();
        if client(&exe_stem) { return Role::Other }
        let wants = std::slice::from_ref(&self.want);
        if !belongs_to(p, wants).is_empty() { return Role::Game }
        if let Some(exe) = p.exe.as_deref() {
            if self.program.as_deref().is_some_and(|g| norm(g) == norm(exe)) { return Role::Game }
            // a native game's start script, run by the shell
            if matches!(exe_stem.as_str(), "sh" | "bash" | "dash") && p.cmd.get(1).is_some_and(|a| { let a = norm(Path::new(a)); self.want.native.iter().any(|f| a.starts_with(f.as_str())) }) { return Role::Game }
            // Proton showing the game under a drive letter that is not known: its Steam id tells
            if is_wine(exe) {
                let windows = p.cmd.first().and_then(|a| Some((wine_path(a)?, stem(a))));
                if let (Some((w, s)), Some(id)) = (windows, self.steam.as_deref()) {
                    if !w.starts_with("c:/windows/") && !w.starts_with("c:/program files (x86)/steam/") && !helper(&s) && env_app().as_deref() == Some(id) { return Role::Game }
                }
            }
        }
        if self.preparing(p) { Role::Preparing } else { Role::Other }
    }

    fn preparing(&self, p: &Proc) -> bool {
        let text = p.line.clone().unwrap_or_else(|| p.cmd.join(" "));
        let slashed = text.replace('\\', "/");
        let low = slashed.to_lowercase();
        if let Some(id) = &self.steam {
            let flag = format!("AppId={id}");
            if text.contains("SteamLaunch") && text.split_whitespace().any(|w| w == flag) { return true }
            if low.contains(&format!("/shadercache/{id}/")) { return true }
        }
        if let Some(app) = &self.app {
            if low.contains("legendary") && text.split_whitespace().any(|w| w == "launch") && text.split_whitespace().any(|w| w == app) { return true }
        }
        // a wrapper carrying the game's path (proton, umu-run, gogdl), or a launcher or helper from its folder
        let exe = p.exe.as_deref().map(norm).unwrap_or_default();
        let line = if cfg!(windows) { &low } else { &slashed };
        self.want.native.iter().any(|f| exe.starts_with(f.as_str()) || names(line, f))
            || self.want.wine.iter().filter(|f| f.as_bytes().get(1) == Some(&b':')).any(|f| names(&low, f))
    }
}

/// Whether a command line names this folder (given with a `/` at its end) or something in it.
fn names(line: &str, folder: &str) -> bool {
    let f = folder.trim_end_matches('/');
    line.match_indices(f).any(|(i, _)| matches!(line[i + f.len()..].chars().next(), None | Some('/' | ' ' | '"' | '\'')))
}

/// `SteamAppId` or `SteamGameId` out of the bytes of a `/proc/<pid>/environ`.
pub fn env_app_id(environ: &[u8]) -> Option<String> {
    ["SteamAppId=", "SteamGameId="].iter().find_map(|key| {
        environ.split(|b| *b == 0).find_map(|v| v.strip_prefix(key.as_bytes()))
            .map(|v| String::from_utf8_lossy(v).into_owned()).filter(|v| !v.is_empty() && v != "0")
    })
}

/// Steam is downloading for this game right now: its folder is in `steamapps/common`, and
/// `steamapps/downloading/<id>` exists.
pub fn steam_downloading(game_dir: &Path, id: &str) -> bool {
    let Some(common) = game_dir.parent().filter(|p| p.file_name().is_some_and(|n| n.eq_ignore_ascii_case("common"))) else { return false };
    !id.is_empty() && id.chars().all(|c| c.is_ascii_digit()) && common.parent().is_some_and(|s| s.join("downloading").join(id).is_dir())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::run::parse_ps;

    const LIB: &str = "/home/me/.local/share/Steam/steamapps";

    fn hk() -> Target {
        Target::new(Path::new("steam"), &["steam://rungameid/367520".into()], &[], Path::new(&format!("{LIB}/common/Hollow Knight")))
    }

    /// As `/proc` shows them: exe link and command line.
    fn proc(exe: &str, cmd: &[&str]) -> Proc {
        Proc { pid: 5, start: 1, exe: Some(exe.into()), cmd: cmd.iter().map(|s| s.to_string()).collect(), line: None }
    }

    fn role(t: &Target, p: &Proc) -> Role { t.role(p, || None) }

    #[test]
    fn proton_games_are_the_wine_process_and_wrappers_only_prepare() {
        let t = hk();
        assert!(t.link && t.store);
        let wine = format!("{LIB}/common/Proton 9.0/files/bin/wine64-preloader");
        for path in ["Z:\\home\\me\\.local\\share\\Steam\\steamapps\\common\\Hollow Knight\\hollow_knight.exe", "S:\\common\\Hollow Knight\\hollow_knight.exe", "S:\\steamapps\\common\\Hollow Knight\\hollow_knight.exe"] {
            assert_eq!(role(&t, &proc(&wine, &[path, "-screen-fullscreen"])), Role::Game, "{path}");
        }
        assert_eq!(role(&t, &proc(&wine, &["C:\\windows\\system32\\services.exe"])), Role::Other);
        let game = format!("{LIB}/common/Hollow Knight/hollow_knight.exe");
        let reaper = proc("/home/me/.local/share/Steam/ubuntu12_32/reaper", &["reaper", "SteamLaunch", "AppId=367520", "--", "proton", "waitforexitandrun", &game]);
        assert_eq!(role(&t, &reaper), Role::Preparing);
        let other = proc("/home/me/.local/share/Steam/ubuntu12_32/reaper", &["reaper", "SteamLaunch", "AppId=3675200", "--", "x"]);
        assert_eq!(role(&t, &other), Role::Other);
        let pv = proc("/usr/lib/pressure-vessel/from-host/bin/pv-bwrap", &["pv-bwrap", "--args", "20", "--", &game]);
        assert_eq!(role(&t, &pv), Role::Preparing);
        let python = proc("/usr/bin/python3", &["python3", "/home/me/proton", "waitforexitandrun", &game]);
        assert_eq!(role(&t, &python), Role::Preparing);
        let shaders = proc("/usr/bin/fossilize_replay", &["fossilize_replay", &format!("{LIB}/shadercache/367520/fozpipelinesv6/steamapprun.foz")]);
        assert_eq!(role(&t, &shaders), Role::Preparing);
        assert_eq!(role(&t, &proc("/home/me/.local/share/Steam/ubuntu12_32/steam", &["steam", "steam://rungameid/367520"])), Role::Other);
    }

    #[test]
    fn an_unknown_drive_letter_is_told_by_the_steam_id_in_the_environment() {
        let t = hk();
        let p = proc("/x/wine64-preloader", &["E:\\lib\\hollow_knight.exe"]);
        let env = b"HOME=/home/me\0SteamGameId=367520\0";
        assert_eq!(env_app_id(env).as_deref(), Some("367520"));
        assert_eq!(t.role(&p, || env_app_id(env)), Role::Game);
        assert_eq!(t.role(&p, || Some("1".into())), Role::Other);
        // Wine's own programs carry the id too
        for own in ["C:\\windows\\system32\\winedevice.exe", "C:\\Program Files (x86)\\Steam\\steam.exe"] {
            assert_eq!(t.role(&proc("/x/wine64-preloader", &[own]), || Some("367520".into())), Role::Other, "{own}");
        }
    }

    /// The host's list in a Flatpak: a Heroic game through legendary and gogdl, umu-run, a native game.
    #[test]
    fn heroic_umu_and_native_starts_from_the_hosts_list() {
        let ps = "  10 20 /usr/bin/python3 /app/bin/legendary launch Sugar --wine /x/wine\n\
                  11 20 /usr/bin/python3 /app/bin/gogdl launch /home/me/Games/Heroic/RL 123\n\
                  12 20 /usr/bin/python3 /usr/bin/umu-run /home/me/Games/Heroic/RL/RL.exe\n\
                  13 9 Z:\\home\\me\\Games\\Heroic\\RL\\Binaries\\RocketLeague.exe -x\n\
                  14 9 Z:\\home\\me\\Games\\Heroic\\RL\\RLLauncher.exe\n\
                  15 9 /home/me/Games/Heroic/RL/start.x86_64 --windowed\n\
                  16 9 /usr/bin/wine64-preloader /usr/bin/wine64 Z:\\home\\me\\Games\\Heroic\\RL\\RL.exe\n\
                  17 9 /usr/bin/heroic --no-gui heroic://launch/legendary/Sugar\n";
        let t = Target::new(Path::new("xdg-open"), &["heroic://launch/legendary/Sugar?gui=false".into()], &[], Path::new("/home/me/Games/Heroic/RL"));
        let roles: Vec<Role> = parse_ps(ps, 1000).iter().map(|p| role(&t, p)).collect();
        use Role::*;
        assert_eq!(roles, vec![Preparing, Preparing, Preparing, Game, Preparing, Game, Game, Other]);
    }

    #[test]
    fn links_are_never_the_game_and_direct_starts_are() {
        let dir = Path::new("/home/me/Games/Celeste");
        let t = Target::new(&dir.join("TLauncher"), &[], &[], dir);
        assert!(!t.link && !t.store);
        assert_eq!(role(&t, &proc("/home/me/Games/Celeste/TLauncher", &[])), Role::Game);
        assert_eq!(role(&t, &proc("/usr/bin/bash", &["bash", "/home/me/Games/Celeste/start.sh"])), Role::Game);
        let sc = Target::new(Path::new("steam"), &["steam://rungameid/12884901888".into()], &[], dir);
        assert_eq!(sc.steam.as_deref(), Some("3"));
    }

    #[test]
    fn patience_is_longer_for_stores_and_while_preparing() {
        let s = Duration::from_secs;
        assert!(gave_up(s(61), None, false, false));
        assert!(!gave_up(s(61), None, true, false));
        assert!(gave_up(s(181), None, true, false));
        assert!(!gave_up(s(600), Some(s(2)), true, false));
        assert!(gave_up(s(600), Some(s(60)), true, false));
        assert!(gave_up(PREPARE_MAX, Some(s(0)), true, false));
        assert!(gave_up(s(1), None, true, true));
    }

    #[test]
    fn a_download_folder_means_steam_is_still_busy() {
        let t = tempfile::tempdir().unwrap();
        let game = t.path().join("steamapps/common/Game");
        std::fs::create_dir_all(&game).unwrap();
        assert!(!steam_downloading(&game, "42"));
        std::fs::create_dir_all(t.path().join("steamapps/downloading/42")).unwrap();
        assert!(steam_downloading(&game, "42"));
        assert!(!steam_downloading(t.path(), "42"));
    }
}
