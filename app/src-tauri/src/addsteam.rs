//! "Add to Steam" for a game Steam does not know (added by hand, or a recompiled one), for people who want it
//! there. Only Steam's own link is used, `steam://addnonsteamgame/<path>`: the running Steam writes the entry
//! itself. None of Steam's files is written or edited.
use obsydyn_core::Game;
use std::path::Path;
use std::sync::Mutex;

/// The link, with the path as Python's `quote(path, safe="")` writes it (what SteamOS' own
/// steamos-add-to-steam sends).
pub fn link(path: &str) -> String {
    let mut out = String::from("steam://addnonsteamgame/");
    for b in path.bytes() {
        if b.is_ascii_alphanumeric() || b"_.-~".contains(&b) { out.push(b as char) } else { out.push_str(&format!("%{b:02X}")) }
    }
    out
}

fn offered(source: &str, id: &str) -> bool { source == "recomp" || id.starts_with("native:custom:") || id.starts_with("native:folder:") }

fn game(app: &tauri::State<'_, Mutex<crate::App>>, id: String) -> Option<Game> {
    let a = app.lock().ok()?;
    a.store.get_game(&obsydyn_core::GameId(id)).ok().flatten().filter(|g| offered(g.source.key(), &g.id.0))
}

fn steam_here() -> bool { crate::sources::steam_roots().iter().any(|r| r.is_dir()) }

/// Whether the game's page offers it.
#[tauri::command(async)]
pub fn steam_add_offered(app: tauri::State<'_, Mutex<crate::App>>, id: String) -> bool {
    steam_here() && game(&app, id).is_some_and(|g| g.exe.as_deref().is_some_and(Path::is_file))
}

#[tauri::command(async)]
pub fn steam_add(app: tauri::State<'_, Mutex<crate::App>>, id: String) -> Result<(), String> {
    let exe = game(&app, id).and_then(|g| g.exe).filter(|p| p.is_file()).ok_or("The game's program was not found.")?;
    if !steam_here() { return Err("Steam was not found on this PC".into()) }
    hand_to_steam(&exe)
}

/// Bazzite's Game Mode runs no start entries. Obsydyn's own console session is not meant: it is started for Obsydyn.
fn steam_game_mode(args: &[String], gamescope: bool) -> bool { gamescope && !args.iter().any(|a| a == "--console") }

#[derive(serde::Serialize)]
pub struct GameMode { pub on: bool, /// false inside a Flatpak, whose program Steam cannot start by its path
    pub can_add: bool }

#[tauri::command(async)]
pub fn game_mode() -> GameMode {
    #[cfg(target_os = "linux")]
    let gamescope = crate::gamebar_linux::in_gamescope();
    #[cfg(not(target_os = "linux"))]
    let gamescope = false;
    GameMode { on: steam_game_mode(&std::env::args().collect::<Vec<_>>(), gamescope), can_add: !obsydyn_core::host::in_flatpak() && steam_here() }
}

/// "Add to Steam" for Obsydyn itself, to start it from the library in Game Mode.
#[tauri::command(async)]
pub fn steam_add_self() -> Result<(), String> {
    if obsydyn_core::host::in_flatpak() || !steam_here() { return Err("Steam was not found on this PC".into()) }
    let exe = std::env::var_os("APPIMAGE").map(std::path::PathBuf::from).or_else(|| std::env::current_exe().ok()).ok_or("cannot find Obsydyn")?;
    hand_to_steam(&exe)
}

fn hand_to_steam(exe: &Path) -> Result<(), String> {
    let url = link(&std::path::absolute(exe).map_err(|e| e.to_string())?.to_string_lossy());
    #[cfg(windows)]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", &url]).spawn();
    #[cfg(not(windows))]
    let r = {
        // Steam on Linux takes the link only next to this empty file (steamos-add-to-steam makes it too)
        let _ = obsydyn_core::host::command("touch").arg("/tmp/addnonsteamgamefile").status();
        obsydyn_core::host::command("xdg-open").arg(&url).spawn()
    };
    r.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_link_and_who_gets_it() {
        assert!(steam_game_mode(&["obsydyn".into()], true));
        assert!(!steam_game_mode(&["obsydyn".into(), "--console".into()], true) && !steam_game_mode(&[], false));
        assert_eq!(link("/home/a b/Spiel ü&x.exe"), "steam://addnonsteamgame/%2Fhome%2Fa%20b%2FSpiel%20%C3%BC%26x.exe");
        assert!(offered("recomp", "recomp:x") && offered("native", "native:custom:1") && offered("native", "native:folder:x"));
        assert!(!offered("steam", "steam:620") && !offered("epic", "epic:x"));
    }
}
