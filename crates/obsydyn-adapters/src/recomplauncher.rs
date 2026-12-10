//! RecompLauncher (recomplauncher.com): the ports it installed, from `library.json` in its data folder.
//! Play starts the port's own program directly, so the game opens and not a launcher. Only a port whose
//! program isn't there yet (not set up) goes through `RecompLauncher --play <id>`, so its Easy Setup finishes it.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

pub struct RecompLauncherAdapter {
    /// Its data folders (`com.recomplauncher.app` in the user's data folder, the flatpak's, a portable one)
    data: Vec<PathBuf>,
    /// The launcher's program, when installed
    launcher: Option<PathBuf>,
}

impl RecompLauncherAdapter {
    pub fn new(data: Vec<PathBuf>, launcher: Option<PathBuf>) -> Self {
        RecompLauncherAdapter { data, launcher }
    }
}

fn json(p: &Path) -> Value {
    fs::read_to_string(p).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null)
}

/// Cover, background and logo for each port id, from the launcher's cached catalog.
pub fn catalog_art(data: &[PathBuf]) -> Vec<(String, [Option<String>; 3])> {
    let mut out = Vec::new();
    for d in data {
        let c = json(&d.join("cache/pc-catalog.json"));
        for a in c["apps"].as_array().into_iter().flatten() {
            let Some(id) = a["id"].as_str() else { continue };
            let s = |k: &str| a[k].as_str().filter(|u| u.starts_with("https://")).map(String::from);
            out.push((id.to_string(), [s("grid").or_else(|| s("cover")), s("hero"), s("logo")]));
        }
    }
    out
}

impl Adapter for RecompLauncherAdapter {
    fn source(&self) -> Source {
        Source::Recomp
    }

    fn scan(&self) -> Vec<Game> {
        let mut out: Vec<Game> = Vec::new();
        for d in &self.data {
            let lib = json(&d.join("library.json"));
            let Some(map) = lib["installed"].as_object() else { continue };
            for (key, v) in map {
                let id = v["id"].as_str().unwrap_or(key);
                let title = v["name"].as_str().filter(|s| !s.is_empty()).unwrap_or(id);
                let folder = v["path"].as_str().map(PathBuf::from);
                let own = match (folder.as_ref(), v["exe"].as_str()) {
                    (Some(f), Some(x)) => Some(f.join(x)),
                    (None, Some(x)) => Some(PathBuf::from(x)),
                    _ => None,
                };
                let mut g = Game::new(Source::Recomp, &format!("rl:{id}"), title);
                g.native_id = Some(format!("rl:{id}"));
                // the port's own program, straight into the game; RecompLauncher's --play only when the
                // program isn't there (not set up yet), so its Easy Setup can finish it
                match (own.filter(|p| p.is_file()), &self.launcher) {
                    (Some(p), _) => g.exe = Some(p),
                    (None, Some(l)) => { g.exe = Some(l.clone()); g.args = vec!["--play".into(), id.to_string()]; }
                    (None, None) => g.exe = None,
                }
                if !out.iter().any(|o| o.id == g.id) { out.push(g) }
            }
        }
        out.sort_by(|a, b| a.title.cmp(&b.title));
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lib(t: &Path) {
        fs::create_dir_all(t.join("cache")).unwrap();
        let game = t.join("games/mkw-recomp");
        fs::create_dir_all(&game).unwrap();
        fs::write(game.join("mkw.exe"), "").unwrap();
        let lib = serde_json::json!({"format":3,"installed":{"mkw-recomp":{"id":"mkw-recomp","name":"MKW Recomp","path":game,"exe":"mkw.exe"},"bare":{"name":"","path":"/g/bare"}},"settings":{}});
        fs::write(t.join("library.json"), lib.to_string()).unwrap();
        fs::write(t.join("cache/pc-catalog.json"), r#"{"apps":[{"id":"mkw-recomp","grid":"https://x/grid.jpg","hero":"https://x/hero.jpg","logo":"https://x/logo.png"},{"id":"other","cover":"https://x/c.jpg"}]}"#).unwrap();
    }

    #[test]
    fn ports_start_their_own_program_not_the_launcher() {
        let t = tempfile::tempdir().unwrap();
        lib(t.path());
        let g = RecompLauncherAdapter::new(vec![t.path().into(), "/not/here".into()], Some("/opt/rl/recomplauncher".into())).scan();
        assert_eq!(g.len(), 2);
        let m = g.iter().find(|g| g.title == "MKW Recomp").unwrap();
        assert_eq!(m.id.0, "recomp:rl:mkw-recomp");
        assert!(m.exe.as_ref().unwrap().ends_with("mkw.exe"));
        assert!(m.args.is_empty());
        // no name: its id stands in; no program of its own yet: RecompLauncher sets it up
        let b = g.iter().find(|g| g.title == "bare").unwrap();
        assert_eq!(b.exe.as_deref(), Some(Path::new("/opt/rl/recomplauncher")));
        assert_eq!(b.args, vec!["--play", "bare"]);
    }

    #[test]
    fn without_the_launcher_a_port_without_its_program_cannot_start() {
        let t = tempfile::tempdir().unwrap();
        lib(t.path());
        let g = RecompLauncherAdapter::new(vec![t.path().into()], None).scan();
        assert!(g.iter().find(|g| g.title == "MKW Recomp").unwrap().exe.is_some());
        assert!(g.iter().find(|g| g.title == "bare").unwrap().exe.is_none());
    }

    #[test]
    fn artwork_comes_from_the_cached_catalog() {
        let t = tempfile::tempdir().unwrap();
        lib(t.path());
        let a = catalog_art(&[t.path().into()]);
        assert_eq!(a[0].1[0].as_deref(), Some("https://x/grid.jpg"));
        assert_eq!(a[1].1[0].as_deref(), Some("https://x/c.jpg"));
    }
}
