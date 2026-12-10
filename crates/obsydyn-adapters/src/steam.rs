use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::PathBuf;

pub struct SteamAdapter {
    /// `steamapps` folders of each Steam library.
    libraries: Vec<PathBuf>,
}

impl SteamAdapter {
    pub fn new(libraries: Vec<PathBuf>) -> Self {
        SteamAdapter { libraries }
    }
}

/// Reads `"key"  "value"` lines from a Valve .acf file.
fn acf_value(text: &str, key: &str) -> Option<String> {
    for line in text.lines() {
        let parts: Vec<&str> = line.split('"').collect();
        if parts.len() >= 4 && parts[1].eq_ignore_ascii_case(key) {
            return Some(parts[3].to_string());
        }
    }
    None
}

/// Steam also installs tools and programs; they are not games for the Home row.
fn is_tool(name: &str) -> bool {
    const EXACT: [&str; 6] = ["SteamVR", "OBS Studio", "Wallpaper Engine", "Lossless Scaling", "Blender", "Steam Audio"];
    const PARTS: [&str; 6] = ["Mod Loader", "Dedicated Server", "Soundtrack", " SDK", "Modeler", "Redistributable"];
    name.starts_with("Proton")
        || name.starts_with("Steam Linux Runtime")
        || name.starts_with("Steamworks Common Redistributables")
        || EXACT.contains(&name)
        || PARTS.iter().any(|p| name.contains(p))
}

impl Adapter for SteamAdapter {
    fn source(&self) -> Source {
        Source::Steam
    }

    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for lib in &self.libraries {
            let Ok(dir) = fs::read_dir(lib) else { continue };
            for e in dir.filter_map(|e| e.ok()) {
                let name = e.file_name().to_string_lossy().to_string();
                if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                    continue;
                }
                let Ok(text) = fs::read_to_string(e.path()) else { continue };
                let (Some(appid), Some(title)) = (acf_value(&text, "appid"), acf_value(&text, "name")) else { continue };
                if is_tool(&title) {
                    continue;
                }
                let mut g = Game::new(Source::Steam, &appid, &title);
                g.native_id = Some(appid);
                // its folder: Steam starts it, Obsydyn watches the game's own process in there
                if let Some(dir) = acf_value(&text, "installdir") { g.exe = Some(lib.join("common").join(dir)) }
                out.push(g);
            }
        }
        out.sort_by(|a, b| a.title.cmp(&b.title));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn steam_reads_appmanifest_acf_name_and_appid() {
        let t = tempdir().unwrap();
        fs::write(
            t.path().join("appmanifest_620.acf"),
            "\"AppState\"\n{\n\t\"appid\"\t\t\"620\"\n\t\"name\"\t\t\"Portal 2\"\n\t\"installdir\"\t\"Portal 2\"\n}\n",
        )
        .unwrap();
        fs::write(t.path().join("appmanifest_1493710.acf"), "\"AppState\"\n{\n\t\"appid\"\t\"1493710\"\n\t\"name\"\t\"Proton Experimental\"\n}\n").unwrap();
        fs::write(t.path().join("appmanifest_bad.acf"), "not a manifest").unwrap();
        let games = SteamAdapter::new(vec![t.path().into()]).scan();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].title, "Portal 2");
        assert_eq!(games[0].native_id.as_deref(), Some("620"));
    }

    #[test]
    fn missing_library_is_skipped() {
        assert!(SteamAdapter::new(vec!["/nope".into()]).scan().is_empty());
    }
}
