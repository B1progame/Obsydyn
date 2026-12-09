use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::PathBuf;

/// Lists Prism Launcher instances (Minecraft Java, including Modrinth modpacks).
pub struct PrismAdapter {
    instances_dir: PathBuf,
}

impl PrismAdapter {
    pub fn new(instances_dir: PathBuf) -> Self {
        PrismAdapter { instances_dir }
    }
}

impl Adapter for PrismAdapter {
    fn source(&self) -> Source {
        Source::MinecraftJava
    }

    fn scan(&self) -> Vec<Game> {
        let Ok(dir) = fs::read_dir(&self.instances_dir) else { return Vec::new() };
        let mut out = Vec::new();
        for e in dir.filter_map(|e| e.ok()) {
            let Ok(cfg) = fs::read_to_string(e.path().join("instance.cfg")) else { continue };
            let id = e.file_name().to_string_lossy().to_string();
            let name = cfg
                .lines()
                .find_map(|l| l.strip_prefix("name="))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| id.clone());
            let mut g = Game::new(Source::MinecraftJava, &id, &name);
            g.native_id = Some(id);
            out.push(g);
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
    fn prism_lists_instances_from_instance_cfg() {
        let t = tempdir().unwrap();
        fs::create_dir_all(t.path().join("better-adventures")).unwrap();
        fs::write(t.path().join("better-adventures").join("instance.cfg"), "[General]\nname=Better Adventures\n").unwrap();
        fs::create_dir_all(t.path().join("not-an-instance")).unwrap();
        let games = PrismAdapter::new(t.path().into()).scan();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].title, "Better Adventures");
        assert_eq!(games[0].native_id.as_deref(), Some("better-adventures"));
    }

    #[test]
    fn missing_folder_gives_nothing() {
        assert!(PrismAdapter::new("/nope".into()).scan().is_empty());
    }
}
