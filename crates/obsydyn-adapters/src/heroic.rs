//! Heroic Games Launcher: Epic (its own Legendary), GOG, Amazon and added games.
//! Games start through Heroic's link, so Wine/Proton, cloud saves and sign-in stay Heroic's job.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

/// One Heroic config folder: `~/.config/heroic`, the flatpak's, or `%APPDATA%\heroic`.
pub struct HeroicAdapter {
    roots: Vec<PathBuf>,
}

impl HeroicAdapter {
    pub fn new(roots: Vec<PathBuf>) -> Self {
        HeroicAdapter { roots }
    }
}

fn json(p: &Path) -> Value {
    fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

fn folder_name(p: &str) -> String {
    Path::new(p).file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_else(|| p.to_string())
}

/// app_name -> title from one of Heroic's library caches
fn titles(v: &Value, list: &str) -> Vec<(String, String)> {
    v[list].as_array().into_iter().flatten().filter_map(|g| Some((g["app_name"].as_str()?.to_string(), g["title"].as_str()?.to_string()))).collect()
}

fn game(source: Source, runner: &str, app: &str, title: &str, path: Option<&str>) -> Game {
    let mut g = Game::new(source, app, title);
    g.native_id = Some(format!("heroic:{runner}:{app}"));
    g.exe = path.map(PathBuf::from);
    g
}

impl Adapter for HeroicAdapter {
    fn source(&self) -> Source {
        Source::Epic
    }

    fn scan(&self) -> Vec<Game> {
        let mut out: Vec<Game> = Vec::new();
        for root in self.roots.iter().filter(|r| r.is_dir()) {
            // Epic, through Heroic's own copy of Legendary
            if let Value::Object(m) = json(&root.join("legendaryConfig/legendary/installed.json")) {
                for (app, v) in m {
                    let Some(t) = v["title"].as_str() else { continue };
                    out.push(game(Source::Epic, "legendary", &app, t, v["install_path"].as_str()));
                }
            }
            // GOG: installed.json has no titles, the library cache does
            let mut gog_t = titles(&json(&root.join("store_cache/gog_library.json")), "games");
            gog_t.extend(titles(&json(&root.join("gog_store/library.json")), "games"));
            for v in json(&root.join("gog_store/installed.json"))["installed"].as_array().into_iter().flatten() {
                let (Some(app), Some(path)) = (v["appName"].as_str(), v["install_path"].as_str()) else { continue };
                let t = gog_t.iter().find(|(a, _)| a == app).map(|(_, t)| t.clone()).unwrap_or_else(|| folder_name(path));
                out.push(game(Source::Gog, "gog", app, &t, Some(path)));
            }
            // Amazon (nile)
            let nile_t = titles(&json(&root.join("store_cache/nile_library.json")), "library");
            for v in json(&root.join("nile_config/nile/installed.json")).as_array().into_iter().flatten() {
                let (Some(app), Some(path)) = (v["id"].as_str(), v["path"].as_str()) else { continue };
                let t = nile_t.iter().find(|(a, _)| a == app).map(|(_, t)| t.clone()).unwrap_or_else(|| folder_name(path));
                out.push(game(Source::Native, "nile", app, &t, Some(path)));
            }
            // games added to Heroic by hand
            for v in json(&root.join("sideload_apps/library.json"))["games"].as_array().into_iter().flatten() {
                let (Some(app), Some(t)) = (v["app_name"].as_str(), v["title"].as_str()) else { continue };
                if v["is_installed"].as_bool() == Some(false) { continue }
                out.push(game(Source::Native, "sideload", app, t, None));
            }
        }
        let mut seen = std::collections::HashSet::new();
        out.retain(|g| seen.insert(g.id.clone()));
        out.sort_by(|a, b| a.title.cmp(&b.title));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn heroic_reads_epic_gog_amazon_and_added_games() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        for d in ["legendaryConfig/legendary", "gog_store", "store_cache", "nile_config/nile", "sideload_apps"] {
            fs::create_dir_all(r.join(d)).unwrap();
        }
        fs::write(r.join("legendaryConfig/legendary/installed.json"), r#"{"Sugar":{"title":"Rocket League","install_path":"/g/RL"}}"#).unwrap();
        fs::write(r.join("gog_store/installed.json"), r#"{"installed":[{"appName":"1207658924","install_path":"/g/Witcher","platform":"windows"},{"appName":"2","install_path":"/g/Untitled Folder"}]}"#).unwrap();
        fs::write(r.join("store_cache/gog_library.json"), r#"{"games":[{"app_name":"1207658924","title":"The Witcher"}]}"#).unwrap();
        fs::write(r.join("nile_config/nile/installed.json"), r#"[{"id":"amzn1","path":"/g/Quake"}]"#).unwrap();
        fs::write(r.join("sideload_apps/library.json"), r#"{"games":[{"app_name":"x1","title":"My Game","is_installed":true},{"app_name":"x2","title":"Gone","is_installed":false}]}"#).unwrap();
        let g = HeroicAdapter::new(vec![r.into(), "/not/here".into()]).scan();
        let names: Vec<_> = g.iter().map(|g| (g.title.as_str(), g.native_id.as_deref().unwrap())).collect();
        assert_eq!(names, vec![("My Game", "heroic:sideload:x1"), ("Quake", "heroic:nile:amzn1"), ("Rocket League", "heroic:legendary:Sugar"), ("The Witcher", "heroic:gog:1207658924"), ("Untitled Folder", "heroic:gog:2")]);
        assert_eq!(g.iter().find(|g| g.title == "The Witcher").unwrap().source, Source::Gog);
    }
}
