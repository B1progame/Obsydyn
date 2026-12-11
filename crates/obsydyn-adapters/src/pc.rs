//! Windows game sources: the Epic Games Launcher, Xbox / Game Pass games, and known launcher apps
//! (Modrinth App, Lunar Client, CurseForge, ...). Plain file reading, so it compiles and is tested everywhere.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::PathBuf;

/// "rocketleague" -> "Rocketleague", "AmongUs" -> "Among Us"
fn pretty(folder: &str) -> String {
    // Epic folder names that do not split by themselves
    const KNOWN: [(&str, &str); 6] = [("rocketleague", "Rocket League"), ("FallGuys", "Fall Guys"), ("GTAV", "Grand Theft Auto V"), ("RDR2", "Red Dead Redemption 2"), ("Hogwarts Legacy", "Hogwarts Legacy"), ("FortniteGame", "Fortnite")];
    if let Some((_, t)) = KNOWN.iter().find(|(k, _)| k.eq_ignore_ascii_case(folder)) { return t.to_string() }
    let mut out = String::new();
    let chars: Vec<char> = folder.replace(['_', '-'], " ").chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if i > 0 && c.is_uppercase() && chars[i - 1].is_lowercase() { out.push(' ') }
        out.push(if i == 0 { c.to_ascii_uppercase() } else { c });
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Epic Games Launcher: `LauncherInstalled.dat` lists installs. Started through the launcher's own link,
/// so sign-in, updates and anti-cheat work as usual.
pub struct EpicLauncherAdapter {
    installed_dat: PathBuf,
}

impl EpicLauncherAdapter {
    pub fn new(installed_dat: PathBuf) -> Self {
        EpicLauncherAdapter { installed_dat }
    }
}

impl Adapter for EpicLauncherAdapter {
    fn source(&self) -> Source {
        Source::Epic
    }
    fn scan(&self) -> Vec<Game> {
        let Ok(text) = fs::read_to_string(&self.installed_dat) else { return Vec::new() };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) else { return Vec::new() };
        let mut out: Vec<Game> = Vec::new();
        // the launcher's manifests (*.item) carry each game's real name
        let mut names = std::collections::HashMap::new();
        if let Some(m) = self.installed_dat.parent().and_then(|p| p.parent()).map(|p| p.join("EpicGamesLauncher/Data/Manifests")) {
            for e in fs::read_dir(m).into_iter().flatten().flatten().filter(|e| e.path().extension().is_some_and(|x| x == "item")) {
                let Ok(j) = fs::read_to_string(e.path()).map(|t| serde_json::from_str::<serde_json::Value>(&t).unwrap_or_default()) else { continue };
                if let (Some(a), Some(n)) = (j["AppName"].as_str(), j["DisplayName"].as_str()) { names.insert(a.to_string(), n.to_string()); }
            }
        }
        for it in v["InstallationList"].as_array().into_iter().flatten() {
            let (Some(loc), Some(ns), Some(item), Some(app)) = (it["InstallLocation"].as_str(), it["NamespaceId"].as_str(), it["ItemId"].as_str(), it["AppName"].as_str()) else { continue };
            let loc = PathBuf::from(loc);
            if !loc.exists() { continue }
            // one install folder can hold several items (a game and its parts): keep the first
            if out.iter().any(|g| g.exe.as_deref() == Some(loc.as_path())) { continue }
            let folder = loc.file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_else(|| app.to_string());
            let mut g = Game::new(Source::Epic, app, &names.get(app).cloned().unwrap_or_else(|| pretty(&folder)));
            g.native_id = Some(format!("egl:{ns}:{item}:{app}"));
            g.exe = Some(loc);
            out.push(g);
        }
        out
    }
}

/// Xbox app / Game Pass games under `XboxGames` folders. Started through Windows as an app.
pub struct XboxAdapter {
    roots: Vec<PathBuf>,
    /// %LOCALAPPDATA%\Packages, to find each game's package family name
    packages: PathBuf,
}

impl XboxAdapter {
    pub fn new(roots: Vec<PathBuf>, packages: PathBuf) -> Self {
        XboxAdapter { roots, packages }
    }
}

fn attr(text: &str, tag: &str, name: &str) -> Option<String> {
    // the tag itself, not a longer one it begins ("<Application" in "<Applications>")
    let open = format!("<{tag}");
    let start = text.match_indices(&open).map(|(i, _)| i).find(|&i| text[i + open.len()..].starts_with(|c: char| c.is_whitespace() || c == '>' || c == '/'))?;
    let end = text[start..].find('>')? + start;
    let el = &text[start..end];
    let k = format!("{name}=\"");
    let i = el.find(&k)? + k.len();
    Some(el[i..].split('"').next()?.to_string())
}

impl Adapter for XboxAdapter {
    fn source(&self) -> Source {
        Source::Xbox
    }
    fn scan(&self) -> Vec<Game> {
        let families: Vec<String> = fs::read_dir(&self.packages).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
        let mut out = Vec::new();
        for root in &self.roots {
            let Ok(rd) = fs::read_dir(root) else { continue };
            for e in rd.flatten() {
                let content = e.path().join("Content");
                let Ok(cfg) = fs::read_to_string(content.join("MicrosoftGame.config")) else { continue };
                let Some(ident) = attr(&cfg, "Identity", "Name") else { continue };
                let Some(pfn) = families.iter().find(|f| f.starts_with(&format!("{ident}_")) && f.matches('_').count() == 1) else { continue };
                // The id Windows starts it by is the package's <Application Id>: Minecraft's are
                // "Game" and "Minecraft", not "App", and MicrosoftGame.config often doesn't say
                let app_id = fs::read_to_string(content.join("appxmanifest.xml")).ok().and_then(|m| attr(&m, "Application", "Id"))
                    .or_else(|| attr(&cfg, "Executable", "Id"))
                    .unwrap_or_else(|| "App".into());
                let folder = e.file_name().to_string_lossy().to_string();
                let title = attr(&cfg, "ShellVisuals", "DefaultDisplayName").filter(|t| !t.starts_with("ms-resource")).unwrap_or(folder);
                let source = if ident == "Microsoft.MinecraftUWP" { Source::MinecraftBedrock } else { Source::Xbox };
                let mut g = Game::new(source, &ident, &title);
                g.native_id = Some(format!("xbox:{pfn}!{app_id}"));
                // its folder, to watch the game's own process once Windows has started it
                g.exe = Some(content.clone());
                out.push(g);
            }
        }
        out
    }
}

/// A launcher app (Modrinth App, Heroic, Bedrock launcher, ...). Found at a known path first
/// (installer folder, flatpak), else by file name in the folders people keep AppImages and downloads in.
#[derive(Clone, Debug)]
pub struct AppEntry {
    pub key: String,
    pub title: String,
    pub source: Source,
    pub paths: Vec<PathBuf>,
    /// lowercase: an exact file name ("bedrocklauncher.exe"), or a part of an AppImage's name ("curseforge")
    pub names: Vec<String>,
}

impl AppEntry {
    pub fn new(key: &str, title: &str, source: Source, paths: Vec<PathBuf>, names: &[&str]) -> Self {
        AppEntry { key: key.into(), title: title.into(), source, paths, names: names.iter().map(|n| n.to_string()).collect() }
    }

    /// Where this app is, if it is installed.
    pub fn find(&self, search: &[PathBuf]) -> Option<PathBuf> {
        if let Some(p) = self.paths.iter().find(|p| p.is_file()) {
            return Some(p.clone());
        }
        if self.names.is_empty() {
            return None;
        }
        for dir in search {
            let mut dirs = vec![dir.clone()];
            dirs.extend(fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()));
            for d in dirs {
                for f in fs::read_dir(&d).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_file()) {
                    let n = f.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
                    if self.names.iter().any(|w| n == *w || (n.ends_with(".appimage") && n.contains(w.as_str()))) {
                        return Some(f);
                    }
                }
            }
        }
        None
    }
}

pub struct AppsAdapter {
    apps: Vec<AppEntry>,
    search: Vec<PathBuf>,
}

impl AppsAdapter {
    pub fn new(apps: Vec<AppEntry>, search: Vec<PathBuf>) -> Self {
        AppsAdapter { apps, search }
    }
}

impl Adapter for AppsAdapter {
    fn source(&self) -> Source {
        Source::App
    }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for a in &self.apps {
            let Some(exe) = a.find(&self.search) else { continue };
            let mut g = Game::new(a.source, &a.key, &a.title);
            g.native_id = Some(format!("app:{}", a.key));
            g.exe = Some(exe);
            out.push(g);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pretty_names() {
        assert_eq!(pretty("AmongUs"), "Among Us");
        assert_eq!(pretty("rocketleague"), "Rocket League");
        assert_eq!(pretty("Fortnite"), "Fortnite");
    }

    #[test]
    fn epic_reads_launcher_installed_and_skips_second_item_in_same_folder() {
        let t = tempfile::tempdir().unwrap();
        let game = t.path().join("Fortnite");
        fs::create_dir(&game).unwrap();
        let dat = t.path().join("LauncherInstalled.dat");
        let loc = game.display().to_string().replace('\\', "\\\\");
        fs::write(&dat, format!(r#"{{"InstallationList":[{{"InstallLocation":"{loc}","NamespaceId":"fn","ItemId":"i1","AppName":"a1"}},{{"InstallLocation":"{loc}","NamespaceId":"fn","ItemId":"i2","AppName":"a2"}},{{"InstallLocation":"/gone","NamespaceId":"x","ItemId":"y","AppName":"z"}}]}}"#)).unwrap();
        let g = EpicLauncherAdapter::new(dat).scan();
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].title, "Fortnite");
        assert_eq!(g[0].native_id.as_deref(), Some("egl:fn:i1:a1"));
    }

    #[test]
    fn apps_are_found_by_path_then_by_appimage_or_exe_name() {
        let t = tempfile::tempdir().unwrap();
        let apps = t.path().join("Applications");
        fs::create_dir_all(apps.join("tools")).unwrap();
        fs::write(apps.join("CurseForge-1.2.0-x86_64.AppImage"), "").unwrap();
        fs::write(apps.join("tools/BedrockLauncher.exe"), "").unwrap();
        fs::write(apps.join("curseforge-notes.txt"), "").unwrap();
        let flat = t.path().join("com.modrinth.ModrinthApp");
        fs::write(&flat, "").unwrap();
        let list = vec![
            AppEntry::new("modrinth", "Modrinth App", Source::App, vec!["/nope".into(), flat.clone()], &[]),
            AppEntry::new("curseforge", "CurseForge", Source::App, vec![], &["curseforge"]),
            AppEntry::new("bedrock", "Minecraft Bedrock", Source::MinecraftBedrock, vec![], &["bedrocklauncher.exe"]),
            AppEntry::new("lunar", "Lunar Client", Source::App, vec![], &["lunar client"]),
        ];
        let g = AppsAdapter::new(list, vec![apps.clone()]).scan();
        assert_eq!(g.len(), 3);
        assert_eq!(g[0].exe.as_ref(), Some(&flat));
        assert!(g[1].exe.as_ref().unwrap().to_string_lossy().ends_with(".AppImage"));
        assert_eq!(g[2].id.0, "mcb:bedrock");
    }

    #[test]
    fn xbox_finds_package_family_and_app_id() {
        let t = tempfile::tempdir().unwrap();
        let c = t.path().join("games/Flight/Content");
        fs::create_dir_all(&c).unwrap();
        fs::write(c.join("MicrosoftGame.config"), r#"<Game><Identity Name="Microsoft.Limitless" Publisher="x"/><ExecutableList><Executable Name="F.exe" Id="App"/></ExecutableList><ShellVisuals DefaultDisplayName="Flight Simulator"/></Game>"#).unwrap();
        let p = t.path().join("Packages");
        fs::create_dir_all(p.join("Microsoft.Limitless_8wekyb3d8bbwe")).unwrap();
        let g = XboxAdapter::new(vec![t.path().join("games")], p).scan();
        assert_eq!(g[0].title, "Flight Simulator");
        assert_eq!(g[0].native_id.as_deref(), Some("xbox:Microsoft.Limitless_8wekyb3d8bbwe!App"));
    }

    #[test]
    fn xbox_app_id_comes_from_the_package_manifest() {
        let t = tempfile::tempdir().unwrap();
        let c = t.path().join("games/Minecraft Launcher/Content");
        fs::create_dir_all(&c).unwrap();
        fs::write(c.join("MicrosoftGame.config"), r#"<Game><Identity Name="Microsoft.4297127D64EC6" Publisher="x"/><ExecutableList><Executable Name="Minecraft.exe"/></ExecutableList></Game>"#).unwrap();
        fs::write(c.join("appxmanifest.xml"), r#"<Package><Applications><Application Id="Minecraft" Executable="Minecraft.exe"/></Applications></Package>"#).unwrap();
        let p = t.path().join("Packages");
        fs::create_dir_all(p.join("Microsoft.4297127D64EC6_8wekyb3d8bbwe")).unwrap();
        let g = XboxAdapter::new(vec![t.path().join("games")], p).scan();
        assert_eq!(g[0].native_id.as_deref(), Some("xbox:Microsoft.4297127D64EC6_8wekyb3d8bbwe!Minecraft"));
    }
}
