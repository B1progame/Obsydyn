//! What a game's folder says about how it reads controllers: its engine, the input library it
//! ships, whether it speaks Steam Input. Read-only (file names, and a byte search in the main
//! program for a few well-known function names). It is a hint about the likely behaviour, never a
//! proof: only the database or the game itself knows which buttons it really draws.
use serde::{Deserialize, Serialize};
use std::io::Read;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Detect {
    pub engine: Option<String>,
    /// input libraries and APIs found: "Rewired", "InControl", "Unity Input System", "SDL2", "SDL3", "XInput", "Steam Input"
    #[serde(default)]
    pub libs: Vec<String>,
    /// the game ships the Steamworks library
    #[serde(default)]
    pub steam_api: bool,
    /// the game reads the controller's type through SDL (so SDL games show its own pictures)
    #[serde(default)]
    pub sdl_type: bool,
    /// changes when the files looked at change: the saved result is reused while this is the same
    #[serde(default)]
    pub stamp: String,
}

impl Detect {
    pub fn has(&self, lib: &str) -> bool { self.libs.iter().any(|l| l == lib) }
    /// The game talks to Steam Input itself, so Steam's controller settings decide its buttons.
    pub fn steam_input(&self) -> bool { self.has("Steam Input") }
    /// An input library that tells controllers apart: the game very likely shows the buttons of the one in hand.
    pub fn likely_follows(&self) -> Option<&'static str> {
        if self.has("Rewired") { Some("Rewired") }
        else if self.has("InControl") { Some("InControl") }
        else if self.has("Unity Input System") { Some("Unity Input System") }
        else if self.sdl_type { Some("SDL game controller API") }
        else { None }
    }
}

/// Files looked at: two levels deep below the game's folder, never more than a few thousand.
fn walk(root: &Path) -> Vec<(PathBuf, String, bool)> {
    let mut out = Vec::new();
    let mut todo = vec![(root.to_path_buf(), 0usize)];
    while let Some((d, depth)) = todo.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            if out.len() > 6000 { return out }
            let name = e.file_name().to_string_lossy().to_lowercase();
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if is_dir && depth < 3 && !matches!(name.as_str(), "node_modules" | ".git" | "saves" | "savegame" | "movies") { todo.push((e.path(), depth + 1)) }
            out.push((e.path(), name, is_dir));
        }
    }
    out
}

/// For each token whether it appears in the file (first `cap` bytes), reading in chunks.
pub(crate) fn scan_file(path: &Path, tokens: &[&[u8]], cap: u64) -> Vec<bool> {
    let mut found = vec![false; tokens.len()];
    let Ok(f) = std::fs::File::open(path) else { return found };
    let mut f = f.take(cap);
    let keep = tokens.iter().map(|t| t.len()).max().unwrap_or(0);
    let mut buf = vec![0u8; 4 << 20];
    let mut tail: Vec<u8> = Vec::new();
    loop {
        let n = match f.read(&mut buf) { Ok(0) | Err(_) => break, Ok(n) => n };
        let mut hay = std::mem::take(&mut tail);
        hay.extend_from_slice(&buf[..n]);
        for (i, t) in tokens.iter().enumerate() {
            if !found[i] && hay.windows(t.len()).any(|w| w == *t) { found[i] = true }
        }
        if found.iter().all(|x| *x) { break }
        tail = hay[hay.len().saturating_sub(keep)..].to_vec();
    }
    found
}

pub(crate) const CAP: u64 = 320 << 20;

/// Reads the game's folder. `quick` skips the byte search in the program (names only).
pub fn detect(folder: &Path, quick: bool) -> Detect {
    let files = walk(folder);
    let mut d = Detect::default();
    let (mut unity, mut unreal, mut godot) = (false, false, false);
    let mut libs: Vec<&str> = Vec::new();
    let mut metadata: Vec<PathBuf> = Vec::new();
    let mut exes: Vec<PathBuf> = Vec::new();
    let mut stamp = format!("{}", files.len());
    for (p, n, is_dir) in &files {
        let rel_top = p.parent() == Some(folder);
        if *is_dir {
            if n == "engine" && p.join("Binaries").is_dir() { unreal = true }
            if n == "steam_input" { libs.push("Steam Input") }
            continue;
        }
        match n.as_str() {
            "unityplayer.dll" | "unitycrashhandler64.exe" | "unitycrashhandler32.exe" | "gameassembly.dll" => unity = true,
            "sdl2.dll" | "libsdl2.so" | "libsdl2-2.0.so.0" => libs.push("SDL2"),
            "sdl3.dll" | "libsdl3.so" | "libsdl3.so.0" => libs.push("SDL3"),
            "xinput1_3.dll" | "xinput1_4.dll" | "xinput9_1_0.dll" => libs.push("XInput"),
            "rewired_core.dll" | "rewired_windows.dll" | "rewired_dmcsharp.dll" => libs.push("Rewired"),
            "incontrol.dll" => libs.push("InControl"),
            "unity.inputsystem.dll" => libs.push("Unity Input System"),
            "steam_api.dll" | "steam_api64.dll" | "libsteam_api.so" => d.steam_api = true,
            "global-metadata.dat" => metadata.push(p.clone()),
            "globalgamemanagers" => unity = true,
            _ => {}
        }
        if n.ends_with("-win64-shipping.exe") || n.ends_with("-win64-shipping") { unreal = true }
        if n.ends_with(".pck") { godot = true }
        // Steam's own action manifest: `game_actions_<appid>.vdf`, or a vdf in a steam_input folder
        if n.starts_with("game_actions_") && n.ends_with(".vdf") { libs.push("Steam Input") }
        if n.ends_with(".vdf") && p.parent().and_then(|x| x.file_name()).map(|f| f.to_string_lossy().eq_ignore_ascii_case("steam_input")).unwrap_or(false) { libs.push("Steam Input") }
        // the program to look into: an exe at the top, or the Unreal shipping exe (never installers and helpers)
        if n.ends_with(".exe") && !n.contains("unins") && !n.contains("crash") && !n.contains("redist") && !n.contains("setup") && !n.contains("launcher") && (rel_top || n.ends_with("-win64-shipping.exe")) {
            exes.push(p.clone());
        }
    }
    // Unity's managed folder: `<name>_Data/Managed/*.dll` is two levels down, so the walk above has seen it; IL2CPP keeps names in the metadata file
    d.engine = if unity { Some("Unity".into()) } else if unreal { Some("Unreal Engine".into()) } else if godot { Some("Godot".into()) } else { None };
    // the metadata of IL2CPP builds names every class the game uses
    for m in metadata.iter().take(1) {
        let r = scan_file(m, &[b"Rewired", b"InControl", b"UnityEngine.InputSystem"], CAP);
        if r[0] { libs.push("Rewired") }
        if r[1] { libs.push("InControl") }
        if r[2] { libs.push("Unity Input System") }
        stamp += &format!(":{}", std::fs::metadata(m).map(|x| x.len()).unwrap_or(0));
    }
    if !quick {
        // the biggest few programs: Unreal's shipping exe holds the whole game
        exes.sort_by_key(|p| std::cmp::Reverse(std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)));
        for e in exes.iter().take(2) {
            let r = scan_file(e, &[b"SDL_GameControllerGetType", b"SDL_GetGamepadType", b"XInputGetState", b"SteamAPI_SteamInput_v", b"SteamAPI_ISteamInput_Init"], CAP);
            if r[0] || r[1] { d.sdl_type = true; if !libs.contains(&"SDL2") && !libs.contains(&"SDL3") { libs.push(if r[1] { "SDL3" } else { "SDL2" }) } }
            if r[2] { libs.push("XInput") }
            if r[3] || r[4] { libs.push("Steam Input") }
            stamp += &format!(":{}", std::fs::metadata(e).map(|x| x.len()).unwrap_or(0));
        }
    }
    let mut seen = Vec::new();
    for l in libs { if !seen.contains(&l) { seen.push(l) } }
    d.libs = seen.into_iter().map(String::from).collect();
    d.stamp = stamp;
    d
}

/// A cheap fingerprint of what `detect` would read, to know whether a saved result is still good.
pub fn stamp_of(folder: &Path) -> String {
    let files = walk(folder);
    let mut s = format!("{}", files.len());
    for (p, n, is_dir) in &files {
        if *is_dir { continue }
        if n.ends_with(".exe") && p.parent() == Some(folder) || n == "global-metadata.dat" || n.ends_with("-win64-shipping.exe") {
            if let Ok(m) = std::fs::metadata(p) { s += &format!(":{}", m.len()) }
        }
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(root: &Path, rel: &str, bytes: &[u8]) {
        let p = root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, bytes).unwrap();
    }

    #[test]
    fn an_empty_folder_shows_nothing() {
        let t = tempfile::tempdir().unwrap();
        let d = detect(t.path(), false);
        assert_eq!((d.engine.clone(), d.libs.len(), d.steam_api, d.likely_follows()), (None, 0, false, None));
    }

    #[test]
    fn unity_with_rewired_follows_the_controller_and_names_its_libraries() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "Game.exe", b"MZ");
        touch(t.path(), "UnityPlayer.dll", b"x");
        touch(t.path(), "Game_Data/Managed/Rewired_Core.dll", b"x");
        touch(t.path(), "Game_Data/Managed/Rewired_Windows.dll", b"x");
        let d = detect(t.path(), false);
        assert_eq!(d.engine.as_deref(), Some("Unity"));
        assert!(d.has("Rewired") && d.libs.iter().filter(|l| *l == "Rewired").count() == 1);
        assert_eq!(d.likely_follows(), Some("Rewired"));
    }

    #[test]
    fn unity_input_libraries_are_found_in_managed_folders_and_in_il2cpp_metadata() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "UnityPlayer.dll", b"x");
        touch(t.path(), "G_Data/Managed/Unity.InputSystem.dll", b"x");
        assert_eq!(detect(t.path(), false).likely_follows(), Some("Unity Input System"));
        let u = tempfile::tempdir().unwrap();
        touch(u.path(), "GameAssembly.dll", b"x");
        touch(u.path(), "G_Data/il2cpp_data/Metadata/global-metadata.dat", b"....AB\0InControl.InputDevice\0....");
        let d = detect(u.path(), false);
        assert_eq!((d.engine.as_deref(), d.likely_follows()), (Some("Unity"), Some("InControl")));
        // a metadata file without any of the names says nothing
        let v = tempfile::tempdir().unwrap();
        touch(v.path(), "GameAssembly.dll", b"x");
        touch(v.path(), "G_Data/il2cpp_data/Metadata/global-metadata.dat", b"nothing here");
        assert_eq!(detect(v.path(), false).likely_follows(), None);
    }

    #[test]
    fn unreal_is_found_by_its_folders_and_its_shipping_program() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "Engine/Binaries/ThirdParty/x.dll", b"x");
        assert_eq!(detect(t.path(), false).engine.as_deref(), Some("Unreal Engine"));
        let u = tempfile::tempdir().unwrap();
        touch(u.path(), "Game/Binaries/Win64/Game-Win64-Shipping.exe", b"MZ XInputGetState");
        let d = detect(u.path(), false);
        assert_eq!(d.engine.as_deref(), Some("Unreal Engine"));
        assert!(d.has("XInput") && d.likely_follows().is_none());
    }

    #[test]
    fn sdl_games_that_ask_for_the_controller_type_follow_it() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "SDL2.dll", b"x");
        touch(t.path(), "game.exe", b"MZ ..SDL_GameControllerGetType..");
        let d = detect(t.path(), false);
        assert!(d.has("SDL2") && d.sdl_type);
        assert_eq!(d.likely_follows(), Some("SDL game controller API"));
        // the library alone does not say how the game uses it
        let u = tempfile::tempdir().unwrap();
        touch(u.path(), "SDL2.dll", b"x");
        touch(u.path(), "game.exe", b"MZ");
        let d = detect(u.path(), false);
        assert!(d.has("SDL2") && !d.sdl_type && d.likely_follows().is_none());
        // quick mode reads names only
        assert!(!detect(t.path(), true).sdl_type);
        // SDL3's own function name
        let v = tempfile::tempdir().unwrap();
        touch(v.path(), "game.exe", b"MZ SDL_GetGamepadType");
        assert!(detect(v.path(), false).has("SDL3"));
    }

    #[test]
    fn steam_input_shows_in_an_actions_file_or_in_the_program() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "steam_api64.dll", b"SteamAPI_SteamInput_v006 is in every Steam library");
        let d = detect(t.path(), false);
        assert!(d.steam_api && !d.steam_input(), "the Steam library alone says nothing");
        touch(t.path(), "game_actions_480.vdf", b"\"Action Set\"");
        assert!(detect(t.path(), false).steam_input());
        let u = tempfile::tempdir().unwrap();
        touch(u.path(), "steam_input/manifest.vdf", b"x");
        assert!(detect(u.path(), true).steam_input());
        let v = tempfile::tempdir().unwrap();
        touch(v.path(), "game.exe", b"MZ..SteamAPI_SteamInput_v006..");
        assert!(detect(v.path(), false).steam_input());
    }

    #[test]
    fn xinput_only_games_show_no_following_library_and_big_files_are_read_in_chunks() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "xinput1_3.dll", b"x");
        touch(t.path(), "game.exe", b"MZ");
        let d = detect(t.path(), false);
        assert!(d.has("XInput") && d.likely_follows().is_none() && d.engine.is_none());
        // a token that straddles two reads is still found
        let u = tempfile::tempdir().unwrap();
        let mut big = vec![0u8; (4 << 20) - 5];
        big.extend_from_slice(b"XInputGetState");
        touch(u.path(), "game.exe", &big);
        assert!(detect(u.path(), false).has("XInput"));
    }

    #[test]
    fn the_stamp_changes_when_the_programs_change() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "game.exe", b"MZ");
        let a = stamp_of(t.path());
        assert_eq!(a, stamp_of(t.path()));
        touch(t.path(), "game.exe", b"MZ longer now");
        assert_ne!(a, stamp_of(t.path()));
    }
}
