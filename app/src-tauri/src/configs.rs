//! A game's real settings files: found in its folder and where games keep settings (Documents,
//! My Games, AppData, Unreal's Saved/Config, ~/.config on Linux), read and written with a backup
//! of the original taken before the first change.

use serde::Serialize;
use std::path::{Path, PathBuf};

const EXTS: [&str; 10] = ["ini", "cfg", "conf", "json", "toml", "xml", "yaml", "yml", "properties", "vdf"];
const MAX: u64 = 512 * 1024;

#[derive(Serialize, Debug)]
pub struct ConfigFile {
    pub path: String,
    pub name: String,
    /// where it was found, in words: "Game folder", "Documents", "AppData", ...
    pub place: String,
    pub size: u64,
    /// a backup of the original exists
    pub backed_up: bool,
}

fn is_config(p: &Path) -> bool {
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    // plain text only for the well-known settings names (Minecraft's options.txt, Source's autoexec)
    let txt = ext == "txt" && ["options.txt", "settings.txt", "config.txt", "autoexec.txt", "prefs.txt"].contains(&name.as_str());
    if !EXTS.contains(&ext.as_str()) && !txt { return false }
    // files that are data, not settings
    const NOT: [&str; 12] = ["manifest", "package", "deps.json", "runtimeconfig", "appxmanifest", "steam_api", "unins", "license", "eula", "achievements", "localization", "catalog"];
    !NOT.iter().any(|n| name.contains(n)) && std::fs::metadata(p).map(|m| m.len() > 0 && m.len() <= MAX).unwrap_or(false)
}

/// Letters and digits only, lowercase: "Hollow Knight: Silksong" and "HollowKnightSilksong" match.
fn squash(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

fn walk(dir: &Path, depth: usize, place: &str, out: &mut Vec<(PathBuf, String)>) {
    if out.len() >= 400 { return }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        if out.len() >= 400 { return }
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_lowercase();
        if p.is_dir() {
            // engine and content folders are big and hold no settings
            const SKIP: [&str; 9] = ["engine", "content", "paks", "movies", "shadercache", "__pycache__", "node_modules", "mono", "_commonredist"];
            if depth > 0 && !SKIP.contains(&name.as_str()) && !name.ends_with("_data") { walk(&p, depth - 1, place, out) }
        } else if is_config(&p) {
            out.push((p, place.to_string()));
        }
    }
}

/// Folders where games commonly keep settings, by the game's name.
fn settings_dirs(title: &str, folder_name: &str) -> Vec<(PathBuf, &'static str)> {
    let home = crate::sources::home();
    let keys: Vec<String> = [squash(title), squash(folder_name)].into_iter().filter(|k| k.len() >= 4).collect();
    let mut roots: Vec<(PathBuf, &'static str)> = vec![
        (home.join("Documents/My Games"), "My Games"),
        (home.join("Documents"), "Documents"),
        (home.join("Saved Games"), "Saved Games"),
        (home.join("AppData/Local"), "AppData"),
        (home.join("AppData/LocalLow"), "AppData"),
        (home.join("AppData/Roaming"), "AppData"),
        (home.join(".config"), "Config"),
        (home.join(".local/share"), "Local data"),
    ];
    // Unity keeps settings under a company folder: one level deeper in LocalLow
    let low: Vec<(PathBuf, &'static str)> = std::fs::read_dir(home.join("AppData/LocalLow")).into_iter().flatten().flatten().filter(|e| e.path().is_dir()).map(|e| (e.path(), "AppData")).collect();
    roots.extend(low);
    let mut out = Vec::new();
    for (root, place) in roots {
        for e in std::fs::read_dir(&root).into_iter().flatten().flatten() {
            let n = squash(&e.file_name().to_string_lossy());
            if n.len() >= 4 && e.path().is_dir() && keys.iter().any(|k| n == *k || (n.len() >= 6 && (k.starts_with(&n) || n.starts_with(k.as_str())))) {
                out.push((e.path(), place));
            }
        }
    }
    out
}

pub fn backup_of(p: &Path) -> PathBuf {
    let mut s = p.as_os_str().to_owned();
    s.push(".obsydyn-original");
    PathBuf::from(s)
}

/// How much a file looks like settings a person would change; below 3 it is left out.
fn score(p: &Path, keys: &[String]) -> i32 {
    let stem = p.file_stem().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let parent = p.parent().and_then(|d| d.file_name()).map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    // language tables (en_us.cfg), store and sync files, caches, saves and documentation
    let lang = stem.len() == 5 && stem.as_bytes()[2] == b'_' || stem.len() == 5 && stem.as_bytes()[2] == b'-';
    const NO: [&str; 27] = ["steam_autocloud", "installscript", "contents", "languages", "metadata", "cache", "banlist", "version", "crashrpt", "crashreport", "dummy", "layout_", "icd", "app-update", "workshopiteminfo", "item", "_metadata", "eosbootstrapper", "nationslist", "regioninfo", "save", "playtime", "launched", "export", "state", "queue", "protocols"];
    if lang || NO.iter().any(|n| stem.contains(n)) || ext == "xml" && stem.contains('.') { return -10 }
    // Unreal: only the files players change (the rest are engine defaults)
    if parent == "windows" || parent == "windowsnoeditor" || parent == "windowsclient" {
        return if ["gameusersettings", "engine", "input", "game", "scalability"].contains(&stem.as_str()) { 9 } else { -10 };
    }
    let mut s = 0;
    let stem = stem.replace("optional", "");
    // XML in a game folder is mostly game data: only clearly named settings count
    if ext == "xml" && !["setting", "config", "option", "pref", "user"].iter().any(|k| stem.contains(k)) { return -3 }
    const SETTINGS: [&str; 18] = ["setting", "config", "option", "pref", "user", "graphic", "video", "display", "input", "control", "keybind", "binding", "audio", "sound", "profile", "launcher", "client", "custom"];
    if SETTINGS.iter().any(|k| stem.contains(k)) { s += 5 }
    let sq = squash(&stem);
    if sq.len() >= 3 && keys.iter().any(|k| k.contains(&sq) || sq.contains(k.as_str())) { s += 4 }
    if ["config", "configs", "cfg", "settings", "prefs", "options"].contains(&parent.as_str()) { s += 3 }
    if ext == "ini" || ext == "cfg" || ext == "toml" { s += 1 }
    s
}

/// The settings files of a game, the most settings-like first.
pub fn find(title: &str, folder: Option<&Path>) -> Vec<ConfigFile> {
    let mut found: Vec<(PathBuf, String)> = Vec::new();
    if let Some(f) = folder.filter(|f| f.is_dir()) { walk(f, 4, "Game folder", &mut found) }
    let folder_name = folder.and_then(|f| f.file_name()).map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    for (dir, place) in settings_dirs(title, &folder_name) { walk(&dir, 5, place, &mut found) }
    let keys: Vec<String> = [squash(title), squash(&folder_name)].into_iter().filter(|k| k.len() >= 3).collect();
    let mut seen = std::collections::HashSet::new();
    let mut ranked: Vec<(i32, PathBuf, String)> = found.into_iter().filter(|(p, _)| seen.insert(p.to_string_lossy().to_lowercase())).map(|(p, place)| (score(&p, &keys), p, place)).filter(|(s, _, _)| *s >= 3).collect();
    ranked.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.components().count().cmp(&b.1.components().count())));
    ranked.into_iter().take(24).map(|(_, p, place)| ConfigFile {
        name: p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        size: std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0),
        backed_up: backup_of(&p).is_file(),
        path: p.to_string_lossy().to_string(),
        place,
    }).collect()
}

fn checked(path: &str) -> Result<PathBuf, String> {
    let p = PathBuf::from(path);
    if !is_config(&p) { return Err("Only settings files can be opened here".into()) }
    Ok(p)
}

pub fn read(path: &str) -> Result<String, String> {
    let p = checked(path)?;
    let b = std::fs::read(&p).map_err(|e| e.to_string())?;
    // UTF-16 files (some Windows games) are read as such
    if b.starts_with(&[0xFF, 0xFE]) {
        let u: Vec<u16> = b[2..].chunks(2).map(|c| u16::from_le_bytes([c[0], *c.get(1).unwrap_or(&0)])).collect();
        return Ok(String::from_utf16_lossy(&u));
    }
    Ok(String::from_utf8_lossy(b.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(&b)).to_string())
}

/// Writes a settings file. The original is kept once, next to it, before the first change;
/// JSON must still parse.
pub fn write(path: &str, text: &str) -> Result<(), String> {
    let p = checked(path)?;
    if p.extension().map_or(false, |e| e.eq_ignore_ascii_case("json")) {
        serde_json::from_str::<serde_json::Value>(text).map_err(|e| format!("This is not valid JSON any more: {e}"))?;
    }
    let bak = backup_of(&p);
    if !bak.exists() { std::fs::copy(&p, &bak).map_err(|e| format!("Could not back up the original: {e}"))?; }
    let old = std::fs::read(&p).unwrap_or_default();
    let bytes: Vec<u8> = if old.starts_with(&[0xFF, 0xFE]) {
        [0xFF, 0xFE].into_iter().chain(text.encode_utf16().flat_map(|u| u.to_le_bytes())).collect()
    } else if old.starts_with(&[0xEF, 0xBB, 0xBF]) {
        [0xEF, 0xBB, 0xBF].into_iter().chain(text.bytes()).collect()
    } else {
        text.as_bytes().to_vec()
    };
    std::fs::write(&p, bytes).map_err(|e| e.to_string())
}

/// Puts the original back (the copy taken before the first change).
pub fn restore(path: &str) -> Result<(), String> {
    let p = checked(path)?;
    let bak = backup_of(&p);
    if !bak.is_file() { return Err("There is no original to restore".into()) }
    std::fs::copy(&bak, &p).map_err(|e| e.to_string())?;
    std::fs::remove_file(&bak).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_files_in_the_game_folder_are_found_and_data_files_are_not() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path();
        std::fs::create_dir_all(d.join("Game/Saved/Config/Windows")).unwrap();
        std::fs::write(d.join("Game/Saved/Config/Windows/GameUserSettings.ini"), "[/Script/Engine.GameUserSettings]\nbUseVSync=False\n").unwrap();
        std::fs::write(d.join("settings.json"), "{\"fov\": 90}").unwrap();
        std::fs::write(d.join("de_de.cfg"), "x=1").unwrap();
        std::fs::create_dir_all(d.join("Game/Saved/Config/Windows")).unwrap();
        std::fs::write(d.join("Game/Saved/Config/Windows/DeviceProfiles.ini"), "x=1").unwrap();
        std::fs::write(d.join("Game.deps.json"), "{}").unwrap();
        std::fs::write(d.join("empty.cfg"), "").unwrap();
        let names: Vec<String> = find("Test Game", Some(d)).into_iter().map(|c| c.name).collect();
        assert!(names.contains(&"GameUserSettings.ini".to_string()) && names.contains(&"settings.json".to_string()), "{names:?}");
        assert!(!names.iter().any(|n| n.contains("deps") || n == "empty.cfg" || n == "de_de.cfg" || n == "DeviceProfiles.ini"), "{names:?}");
        assert_eq!(names[0], "GameUserSettings.ini");
    }

    #[test]
    fn writing_keeps_the_original_once_and_restore_puts_it_back() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("options.ini");
        std::fs::write(&f, "fov=70\n").unwrap();
        let path = f.to_string_lossy().to_string();
        write(&path, "fov=90\n").unwrap();
        write(&path, "fov=100\n").unwrap();
        assert_eq!(read(&path).unwrap(), "fov=100\n");
        assert_eq!(std::fs::read_to_string(backup_of(&f)).unwrap(), "fov=70\n");
        restore(&path).unwrap();
        assert_eq!(read(&path).unwrap(), "fov=70\n");
        assert!(!backup_of(&f).exists());
    }

    #[test]
    fn broken_json_is_refused_and_other_files_cannot_be_opened() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("s.json");
        std::fs::write(&f, "{}").unwrap();
        assert!(write(&f.to_string_lossy(), "{oops").is_err());
        let exe = t.path().join("game.exe");
        std::fs::write(&exe, "MZ").unwrap();
        assert!(read(&exe.to_string_lossy()).is_err());
    }
}
