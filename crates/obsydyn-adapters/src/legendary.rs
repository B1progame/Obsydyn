use crate::Adapter;
use obsydyn_core::{Game, Source};
use serde_json::Value;
use std::fs;
use std::path::PathBuf;

/// Reads Legendary's `installed.json` (Epic Games). One config folder per Obsydyn profile.
pub struct LegendaryAdapter {
    config_dir: PathBuf,
}

impl LegendaryAdapter {
    pub fn new(config_dir: PathBuf) -> Self {
        LegendaryAdapter { config_dir }
    }
}

impl Adapter for LegendaryAdapter {
    fn source(&self) -> Source {
        Source::Epic
    }

    fn scan(&self) -> Vec<Game> {
        let Ok(text) = fs::read_to_string(self.config_dir.join("installed.json")) else { return Vec::new() };
        let Ok(Value::Object(map)) = serde_json::from_str::<Value>(&text) else { return Vec::new() };
        let mut out = Vec::new();
        for (app_name, v) in map {
            let Some(title) = v.get("title").and_then(Value::as_str) else { continue };
            let mut g = Game::new(Source::Epic, &app_name, title);
            g.native_id = Some(app_name);
            if let (Some(p), Some(x)) = (v.get("install_path").and_then(Value::as_str), v.get("executable").and_then(Value::as_str)) {
                g.exe = Some(PathBuf::from(p).join(x));
            }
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
    fn legendary_reads_installed_json() {
        let t = tempdir().unwrap();
        fs::write(
            t.path().join("installed.json"),
            r#"{"Sugar":{"title":"Rocket League","install_path":"/g/RL","executable":"RL.exe"},"Broken":{"x":1}}"#,
        )
        .unwrap();
        let games = LegendaryAdapter::new(t.path().into()).scan();
        assert_eq!(games.len(), 1);
        assert_eq!(games[0].title, "Rocket League");
        assert_eq!(games[0].native_id.as_deref(), Some("Sugar"));
    }

    #[test]
    fn missing_or_broken_file_gives_nothing() {
        let t = tempdir().unwrap();
        assert!(LegendaryAdapter::new(t.path().into()).scan().is_empty());
        fs::write(t.path().join("installed.json"), "{{{").unwrap();
        assert!(LegendaryAdapter::new(t.path().into()).scan().is_empty());
    }
}
