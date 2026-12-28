//! Games from launchers without a scanner of their own, and from the system itself:
//! Ubisoft Connect and GOG Galaxy (Windows registry), desktop entries in the "Game" category (Linux,
//! which covers Lutris, Bottles, itch, emulators and anything else that installs a shortcut), and
//! the programs Windows itself recognised as games (Game Bar), offered as suggestions to add.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::{Path, PathBuf};

// ---------- Windows registry ----------

/// Subkeys of a registry key with their string values, in HKLM (32-bit view on 64-bit Windows).
#[cfg(windows)]
fn reg_children(path: &str) -> Vec<(String, std::collections::HashMap<String, String>)> {
    let Ok(k) = winreg::HKLM.open_subkey(path) else { return vec![] };
    k.enum_keys().flatten().filter_map(|name| {
        let sub = k.open_subkey(&name).ok()?;
        let vals = sub.enum_values().flatten().map(|(n, v)| (n.to_lowercase(), v.to_string())).collect();
        Some((name, vals))
    }).collect()
}

/// Ubisoft Connect: installed games and their folders. Started through its link (its DRM needs it).
pub struct UbisoftAdapter;

impl Adapter for UbisoftAdapter {
    fn source(&self) -> Source {
        Source::Ubisoft
    }
    #[cfg(windows)]
    fn scan(&self) -> Vec<Game> {
        reg_children(r"SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs")
            .into_iter()
            .filter_map(|(id, v)| {
                let dir = PathBuf::from(v.get("installdir")?.trim_end_matches(['/', '\\']));
                if !dir.is_dir() { return None }
                let title = dir.file_name()?.to_string_lossy().to_string();
                let mut g = Game::new(Source::Ubisoft, &id, &title);
                g.native_id = Some(format!("ubisoft:{id}"));
                g.exe = Some(dir);
                Some(g)
            })
            .collect()
    }
    #[cfg(not(windows))]
    fn scan(&self) -> Vec<Game> {
        vec![]
    }
}

/// GOG Galaxy: its games are DRM-free, so they start directly with their own program.
pub struct GogGalaxyAdapter;

impl Adapter for GogGalaxyAdapter {
    fn source(&self) -> Source {
        Source::Gog
    }
    #[cfg(windows)]
    fn scan(&self) -> Vec<Game> {
        reg_children(r"SOFTWARE\WOW6432Node\GOG.com\Games")
            .into_iter()
            .filter_map(|(id, v)| {
                let exe = PathBuf::from(v.get("exe")?);
                if !exe.is_file() { return None }
                let title = v.get("gamename").cloned().unwrap_or_else(|| id.clone());
                let mut g = Game::new(Source::Gog, &id, &title);
                g.native_id = Some(format!("gog:{id}"));
                g.args = v.get("launchparam").map(|p| split_args(p)).unwrap_or_default();
                g.exe = Some(exe);
                Some(g)
            })
            .collect()
    }
    #[cfg(not(windows))]
    fn scan(&self) -> Vec<Game> {
        vec![]
    }
}

/// Splits a command line on spaces, keeping "quoted parts" together.
pub fn split_args(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut q = false;
    for c in s.chars() {
        match c {
            '"' => q = !q,
            ' ' | '\t' if !q => { if !cur.is_empty() { out.push(std::mem::take(&mut cur)) } }
            _ => cur.push(c),
        }
    }
    if !cur.is_empty() { out.push(cur) }
    out
}

// ---------- Linux desktop entries ----------

/// Desktop entries (`.desktop`) whose Categories include Game: whatever installed them, Obsydyn
/// starts the same command the system menu does.
pub struct DesktopAdapter {
    dirs: Vec<PathBuf>,
    /// lowercase names of launchers Obsydyn already lists as apps or reads itself (Steam, Heroic, ...)
    skip: Vec<String>,
}

impl DesktopAdapter {
    pub fn new(dirs: Vec<PathBuf>, skip: Vec<String>) -> Self {
        DesktopAdapter { dirs, skip }
    }
}

/// The [Desktop Entry] group of a .desktop file, as key → value (no translations).
pub(crate) fn desktop_entry(text: &str) -> std::collections::HashMap<String, String> {
    let mut m = std::collections::HashMap::new();
    let mut inside = false;
    for line in text.lines() {
        let l = line.trim();
        if l.starts_with('[') { inside = l == "[Desktop Entry]"; continue }
        if !inside || l.starts_with('#') { continue }
        if let Some((k, v)) = l.split_once('=') {
            if !k.contains('[') { m.insert(k.trim().to_string(), v.trim().to_string()); }
        }
    }
    m
}

/// The Exec line without its field codes (%u, %F, ...), split into program and arguments.
pub fn exec_parts(exec: &str) -> Option<(String, Vec<String>)> {
    let parts: Vec<String> = split_args(exec).into_iter().filter(|p| !(p.len() == 2 && p.starts_with('%'))).collect();
    let (prog, args) = parts.split_first()?;
    Some((prog.clone(), args.to_vec()))
}

/// `words` appears in `name` as whole words: "itch" is in "itch.io", not in "Witcher".
fn has_words(name: &str, words: &str) -> bool {
    let split = |s: &str| format!(" {} ", s.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" "));
    split(name).contains(&split(words))
}

#[cfg(test)]
mod name_filter_tests {
    #[test]
    fn launchers_are_skipped_by_whole_words_only() {
        use super::has_words;
        assert!(has_words("itch", "itch") && has_words("Steam (Runtime)", "steam") && has_words("Minecraft Launcher", "minecraft launcher"));
        assert!(!has_words("The Witcher 3", "itch") && !has_words("Lunarlander", "lunar") && !has_words("Minecraft", "minecraft launcher"));
    }
}

impl Adapter for DesktopAdapter {
    fn source(&self) -> Source {
        Source::Native
    }
    fn scan(&self) -> Vec<Game> {
        let mut out: Vec<Game> = Vec::new();
        for d in &self.dirs {
            let Ok(rd) = fs::read_dir(d) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                if p.extension().and_then(|x| x.to_str()) != Some("desktop") { continue }
                let Ok(text) = fs::read_to_string(&p) else { continue };
                let m = desktop_entry(&text);
                let cats = m.get("Categories").map(String::as_str).unwrap_or("");
                if !cats.split(';').any(|c| c == "Game") { continue }
                if m.get("Type").map(String::as_str).unwrap_or("Application") != "Application" { continue }
                if ["NoDisplay", "Hidden"].iter().any(|k| m.get(*k).map(String::as_str) == Some("true")) { continue }
                let (Some(name), Some(exec)) = (m.get("Name"), m.get("Exec")) else { continue };
                let low = name.to_lowercase();
                // a store's own shortcut to one of its games is found by that store already
                if self.skip.iter().any(|s| has_words(&low, s)) || exec.contains("steam://") || exec.contains("heroic://") { continue }
                let Some((prog, args)) = exec_parts(exec) else { continue };
                let key = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| low.clone());
                if out.iter().any(|g| g.title.eq_ignore_ascii_case(name)) { continue }
                let mut g = Game::new(Source::Native, &format!("desktop:{key}"), name);
                g.native_id = Some(format!("desktop:{key}"));
                g.exe = Some(PathBuf::from(prog));
                g.args = args;
                out.push(g);
            }
        }
        out.sort_by(|a, b| a.title.cmp(&b.title));
        out
    }
}

// ---------- Windows: games the system recognised ----------

#[derive(Debug, Clone, serde::Serialize)]
pub struct Suggestion {
    pub title: String,
    pub exe: PathBuf,
}

/// Program files that are not games even when Game Bar once saw them run.
#[cfg_attr(not(any(windows, test)), allow(dead_code))]
fn not_a_game(exe: &Path) -> bool {
    let name = exe.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let path = exe.to_string_lossy().to_lowercase().replace('\\', "/");
    const NAMES: [&str; 12] = ["java.exe", "javaw.exe", "client.exe", "launcher.exe", "unitycrashhandler64.exe", "crashreporter.exe", "setup.exe", "uninstall.exe", "unins000.exe", "robloxstudiobeta.exe", "steam.exe", "epicgameslauncher.exe"];
    const PARTS: [&str; 8] = ["/steamapps/", "/epic games/", "/windowsapps/", "/xboxgames/", "/oculus/", "/java/", "/recomp library/", "/modrinthapp/"];
    NAMES.contains(&name.as_str()) || PARTS.iter().any(|p| path.contains(p)) || name.contains("launcher") && !name.contains("game")
}

/// A readable name for a program: the folder it is in, skipping generic ones like "bin" or
/// "Win64"; its own name when the folders say nothing ("Games", "Program Files").
pub fn title_for(exe: &Path) -> String {
    const GENERIC: [&str; 11] = ["bin", "binaries", "win64", "win32", "x64", "game", "content", "base-game", "release", "products", "versions"];
    const ROOTS: [&str; 6] = ["games", "program files", "program files (x86)", "users", "appdata", "local"];
    let stem = exe.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    let mut dir = exe.parent();
    for _ in 0..4 {
        let Some(d) = dir else { break };
        let n = d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let low = n.to_lowercase();
        if n.is_empty() || ROOTS.contains(&low.as_str()) { break }
        // version folders ("2.12.0", "v1.4") say nothing either
        let version = low.trim_start_matches('v').chars().all(|c| c.is_ascii_digit() || c == '.' || c == '-');
        if !GENERIC.contains(&low.as_str()) && !version { return n.replace(['_', '.'], " ") }
        dir = d.parent();
    }
    stem
}

/// Games Windows recognised (Game Bar's list) that no store scanner covers, still on disk.
/// Offered to the person to add; never added on their own.
#[cfg(windows)]
pub fn windows_suggestions() -> Vec<Suggestion> {
    let Ok(k) = winreg::HKCU.open_subkey(r"System\GameConfigStore\Children") else { return vec![] };
    let mut out: Vec<Suggestion> = Vec::new();
    for name in k.enum_keys().flatten() {
        let Ok(sub) = k.open_subkey(&name) else { continue };
        let Ok(path) = sub.get_value::<String, _>("MatchedExeFullPath") else { continue };
        let exe = PathBuf::from(path);
        if !exe.is_file() || not_a_game(&exe) || out.iter().any(|s| s.exe == exe) { continue }
        out.push(Suggestion { title: title_for(&exe), exe });
    }
    out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    out
}

#[cfg(not(windows))]
pub fn windows_suggestions() -> Vec<Suggestion> {
    vec![]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_games_start_their_exec_without_field_codes() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("supertux2.desktop"), "[Desktop Entry]\nType=Application\nName=SuperTux\nName[de]=SuperTux DE\nExec=supertux2 --fullscreen %U\nCategories=Game;ArcadeGame;\n").unwrap();
        fs::write(t.path().join("steam-620.desktop"), "[Desktop Entry]\nName=Portal 2\nExec=steam steam://rungameid/620\nCategories=Game;\n").unwrap();
        fs::write(t.path().join("gimp.desktop"), "[Desktop Entry]\nName=GIMP\nExec=gimp %F\nCategories=Graphics;\n").unwrap();
        fs::write(t.path().join("hidden.desktop"), "[Desktop Entry]\nName=Hidden\nExec=x\nCategories=Game;\nNoDisplay=true\n").unwrap();
        fs::write(t.path().join("heroic.desktop"), "[Desktop Entry]\nName=Heroic Games Launcher\nExec=heroic\nCategories=Game;\n").unwrap();
        let g = DesktopAdapter::new(vec![t.path().into()], vec!["heroic".into()]).scan();
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].title, "SuperTux");
        assert_eq!(g[0].exe.as_deref(), Some(Path::new("supertux2")));
        assert_eq!(g[0].args, vec!["--fullscreen"]);
        assert_eq!(g[0].id.0, "native:desktop:supertux2");
    }

    #[test]
    fn suggestions_get_readable_names_and_skip_non_games() {
        assert_eq!(title_for(Path::new("C:/Games/Base-Game/Among Us.exe")), "Among Us");
        assert_eq!(title_for(Path::new("C:/Program Files (x86)/Ubisoft/games/Assassin's Creed II/AC2.exe")), "Assassin's Creed II");
        assert_eq!(title_for(Path::new("D:/Hollow_Knight/bin/x64/hk.exe")), "Hollow Knight");
        assert_eq!(title_for(Path::new("C:/L/TmForever/products/TmForever/2.12.0/TmForever.exe")), "TmForever");
        assert!(not_a_game(Path::new("C:/Program Files/Java/jdk/bin/java.exe")));
        assert!(not_a_game(Path::new("C:/Program Files (x86)/Steam/steamapps/common/X/x.exe")));
        assert!(!not_a_game(Path::new("C:/Games/Celeste/Celeste.exe")));
        assert_eq!(split_args(r#"-a "two words" b"#), vec!["-a", "two words", "b"]);
    }
}
