use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::{Path, PathBuf};

/// Known PC ports and recomps: (id, title, names). A file matches when one part of its name
/// (split at dots, dashes, spaces) equals a name, or, for names ending in "recomp", starts with it
/// ("Zelda64Recompiled-1.2-x86_64.AppImage", flatpak "io.github.zelda64recomp.zelda64recomp").
/// Names are lowercase; the ones not marked as known are guesses at the release names.
pub const PORTS: &[(&str, &str, &[&str])] = &[
    ("zelda64", "Zelda 64: Recompiled", &["zelda64recomp"]),
    ("soh", "Ship of Harkinian", &["soh", "shipofharkinian"]),
    ("2ship", "2 Ship 2 Harkinian", &["2s2h", "2ship", "2ship2harkinian"]),
    ("starship", "Starship", &["starship"]),
    ("sm64", "Super Mario 64 PC", &["ghostship", "sm64coopdx", "sm64ex"]),
    ("spaghetti", "Spaghetti Kart", &["spaghettikart", "spaghetti"]),
    ("unleashed", "Unleashed Recompiled", &["unleashedrecomp"]),
    ("banjo", "Banjo-Kazooie: Recompiled", &["banjorecomp", "bkrecomp"]),
    ("mk64", "Mario Kart 64: Recompiled", &["mk64recomp", "mariokart64recomp"]),
    ("starfox64", "Star Fox 64: Recompiled", &["starfox64recomp", "sf64recomp"]),
    ("perfectdark", "Perfect Dark", &["perfectdark", "pd.x86_64"]),
    ("marathon", "Marathon", &["alephone"]),
    ("mkw", "Mario Kart World: Recompiled", &["mkwrecomp", "mkw"]),
];

/// Program-like files only: not save files, configs or notes named after the game.
fn runnable(p: &Path) -> bool {
    match p.extension().map(|e| e.to_string_lossy().to_lowercase()) {
        None => true,
        Some(e) => matches!(e.as_str(), "exe" | "appimage" | "sh" | "x86_64") || e.contains("recomp") || e.chars().all(|c| c.is_ascii_alphanumeric()) && e.len() > 6,
    }
}

/// Which port a file is, if any.
pub fn port_of(p: &Path) -> Option<usize> {
    if !runnable(p) { return None }
    let full = p.file_name()?.to_string_lossy().to_lowercase();
    let parts: Vec<&str> = full.split(|c: char| !c.is_ascii_alphanumeric()).filter(|s| !s.is_empty()).collect();
    PORTS.iter().position(|(_, _, names)| names.iter().any(|n| {
        n.contains('.') && full.starts_with(n) || parts.iter().any(|s| s == n || n.ends_with("recomp") && s.starts_with(n))
    }))
}

pub struct RecompAdapter {
    roots: Vec<PathBuf>,
}

impl RecompAdapter {
    pub fn new(roots: Vec<PathBuf>) -> Self {
        RecompAdapter { roots }
    }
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
                    let Some(i) = port_of(&f) else { continue };
                    let (id, title, _) = PORTS[i];
                    if out.iter().any(|g| g.id.0.ends_with(&format!(":{id}"))) { continue }
                    let mut g = Game::new(Source::Recomp, id, title);
                    g.exe = Some(f.clone());
                    out.push(g);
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
    fn appimages_and_flatpaks_are_recognised_but_not_notes() {
        let n = |s: &str| port_of(Path::new(s)).map(|i| PORTS[i].0);
        assert_eq!(n("/a/Zelda64Recompiled-1.2.0-x86_64.AppImage"), Some("zelda64"));
        assert_eq!(n("/var/lib/flatpak/exports/bin/io.github.zelda64recomp.zelda64recomp"), Some("zelda64"));
        assert_eq!(n("/a/soh.appimage"), Some("soh"));
        assert_eq!(n("/a/UnleashedRecomp.exe"), Some("unleashed"));
        assert_eq!(n("/a/StarshipTroopers.exe"), None);
        assert_eq!(n("/a/soh.ini"), None);
        assert_eq!(n("/a/zelda64recomp.txt"), None);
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
