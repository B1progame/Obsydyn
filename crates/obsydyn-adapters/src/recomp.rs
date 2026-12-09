use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::{Path, PathBuf};

/// Known recomp ports: (id, title, executable names without extension, lowercase).
/// The executable names are best guesses and must be checked against the user's RecompLauncher install.
pub const PORTS: &[(&str, &str, &[&str])] = &[
    ("zelda64", "Zelda 64: Recompiled", &["zelda64recompiled"]),
    ("soh", "Ship of Harkinian", &["soh"]),
    ("2ship", "2 Ship 2 Harkinian", &["2s2h", "2ship"]),
    ("starship", "Starship", &["starship"]),
    ("sm64", "Super Mario 64 PC", &["ghostship", "sm64.us.f3dex2e"]),
    ("spaghetti", "Spaghetti Kart", &["spaghettikart", "spaghetti"]),
];

pub struct RecompAdapter {
    roots: Vec<PathBuf>,
}

impl RecompAdapter {
    pub fn new(roots: Vec<PathBuf>) -> Self {
        RecompAdapter { roots }
    }
}

fn stem(p: &Path) -> String {
    p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// Files in `dir` only (no recursion).
fn files(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|d| d.filter_map(|e| e.ok()).filter(|e| e.path().is_file()).map(|e| e.path()).collect())
        .unwrap_or_default()
}

fn subdirs(dir: &Path) -> Vec<PathBuf> {
    fs::read_dir(dir)
        .map(|d| d.filter_map(|e| e.ok()).filter(|e| e.path().is_dir()).map(|e| e.path()).collect())
        .unwrap_or_default()
}

impl Adapter for RecompAdapter {
    fn source(&self) -> Source {
        Source::Recomp
    }

    fn scan(&self) -> Vec<Game> {
        let mut out: Vec<Game> = Vec::new();
        for root in &self.roots {
            let mut dirs = vec![root.clone()];
            dirs.extend(subdirs(root));
            for dir in dirs {
                for f in files(&dir) {
                    let s = stem(&f);
                    for (id, title, names) in PORTS {
                        if names.contains(&s.as_str()) && !out.iter().any(|g| g.id.0.ends_with(&format!(":{id}"))) {
                            let mut g = Game::new(Source::Recomp, id, title);
                            g.exe = Some(f.clone());
                            out.push(g);
                        }
                    }
                }
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn recomp_finds_ports_by_known_executable_names() {
        let t = tempdir().unwrap();
        fs::create_dir_all(t.path().join("Zelda64Recompiled")).unwrap();
        fs::write(t.path().join("Zelda64Recompiled").join("Zelda64Recompiled.exe"), "").unwrap();
        fs::create_dir_all(t.path().join("Starship")).unwrap();
        fs::write(t.path().join("Starship").join("Starship"), "").unwrap();
        fs::write(t.path().join("readme.txt"), "").unwrap();
        let games = RecompAdapter::new(vec![t.path().into()]).scan();
        let mut titles: Vec<_> = games.iter().map(|g| g.title.as_str()).collect();
        titles.sort();
        assert_eq!(titles, vec!["Starship", "Zelda 64: Recompiled"]);
        assert!(games.iter().all(|g| g.exe.is_some()));
    }

    #[test]
    fn missing_scan_path_returns_empty_not_error() {
        assert!(RecompAdapter::new(vec!["/definitely/not/here".into()]).scan().is_empty());
    }

    #[test]
    fn the_same_port_in_two_folders_is_listed_once() {
        let t = tempdir().unwrap();
        for d in ["a", "b"] {
            fs::create_dir_all(t.path().join(d)).unwrap();
            fs::write(t.path().join(d).join("soh.exe"), "").unwrap();
        }
        assert_eq!(RecompAdapter::new(vec![t.path().into()]).scan().len(), 1);
    }
}
