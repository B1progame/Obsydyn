//! The last resort for button pictures: replace files inside a game's folder, only when the person
//! asked for it. Never automatic. Every replaced file is copied away first (`.obsydyn-patch` in the
//! game's folder) so one step puts everything back. Refused for games with anti-cheat or online play
//! and for games the database does not know to be safe. Obsydyn never downloads files for this.

use serde::{Deserialize, Serialize};
use std::path::{Component, Path, PathBuf};

pub const DIR: &str = ".obsydyn-patch";
const MANIFEST: &str = "manifest.json";

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Record {
    /// path inside the game's folder, with forward slashes
    pub target: String,
    /// the file was there before; its copy is `orig/<n>`
    pub had_original: bool,
    pub n: usize,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct Manifest {
    pub files: Vec<Record>,
}

/// What the person must be told before anything changes.
pub const WARNING: &str = "This changes the game's files. Online play could get you banned; store updates may undo it.";

/// Names that show a game has anti-cheat. A hit refuses the change, whatever the database says.
pub fn anticheat_names(name: &str) -> bool {
    let n = name.to_lowercase();
    ["easyanticheat", "easy anti-cheat", "battleye", "beservice", "beclient", "vgc.exe", "vanguard", "xigncode", "gameguard", "nprotect", "punkbuster", "faceit", "eaanticheat"]
        .iter().any(|w| n.contains(w))
}

/// The first anti-cheat file or folder found in the game's folder (two levels deep).
pub fn anticheat_found(folder: &Path) -> Option<String> {
    fn look(dir: &Path, depth: usize) -> Option<String> {
        for e in std::fs::read_dir(dir).ok()?.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if anticheat_names(&name) { return Some(name) }
            if depth > 0 && e.path().is_dir() { if let Some(f) = look(&e.path(), depth - 1) { return Some(f) } }
        }
        None
    }
    look(folder, 2)
}

/// A target path that stays inside the folder: relative, no `..`, not code, not our own folder.
pub fn safe_target(t: &str) -> Result<PathBuf, String> {
    // one separator on every system, and no drive letters (C:/ is not absolute on Linux)
    let t = &t.replace('\\', "/");
    let p = Path::new(t);
    if t.trim().is_empty() || p.is_absolute() || t.contains(':') { return Err("The target must be a path inside the game's folder".into()) }
    let mut out = PathBuf::new();
    for c in p.components() {
        match c {
            Component::Normal(x) => out.push(x),
            Component::CurDir => {}
            _ => return Err("The target must stay inside the game's folder".into()),
        }
    }
    if out.as_os_str().is_empty() || out.components().next().map(|c| c.as_os_str() == DIR).unwrap_or(false) {
        return Err("This target is not allowed".into());
    }
    let ext = out.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if ["exe", "dll", "bat", "cmd", "ps1", "sh", "so", "msi", "scr", "com", "vbs", "js", "jar", "appimage"].contains(&ext.as_str()) {
        return Err("Obsydyn does not replace programs, only data files".into());
    }
    Ok(out)
}

fn read_manifest(folder: &Path) -> Option<Manifest> {
    serde_json::from_str(&std::fs::read_to_string(folder.join(DIR).join(MANIFEST)).ok()?).ok()
}

/// The change that is in place now, if any.
pub fn status(folder: &Path) -> Option<Manifest> { read_manifest(folder) }

/// Why a change is refused for this game, or None when it may go ahead. `anticheat` and `online`
/// come from the database: anything but a clear `false` counts as unsafe.
pub fn refusal(folder: &Path, anticheat: Option<bool>, online: Option<bool>) -> Option<String> {
    if let Some(f) = anticheat_found(folder) { return Some(format!("This game has anti-cheat ({f}). Its files are not changed.")) }
    if anticheat != Some(false) { return Some("Obsydyn does not know that this game is free of anti-cheat.".into()) }
    if online != Some(false) { return Some("Obsydyn does not know that this game has no online play.".into()) }
    None
}

/// Puts `files` (target inside the folder, source file) in place, keeping the originals.
pub fn apply(folder: &Path, files: &[(String, PathBuf)], anticheat: Option<bool>, online: Option<bool>) -> Result<(), String> {
    if let Some(r) = refusal(folder, anticheat, online) { return Err(r) }
    if files.is_empty() { return Err("There is nothing to apply".into()) }
    if read_manifest(folder).is_some() { return Err("A change is already in place. Restore the original files first.".into()) }
    let mut plan = Vec::new();
    for (t, src) in files {
        let rel = safe_target(t)?;
        if !src.is_file() { return Err(format!("{} is not a file", src.display())) }
        if plan.iter().any(|(r, _): &(PathBuf, PathBuf)| r == &rel) { return Err("The same target is listed twice".into()) }
        plan.push((rel, src.clone()));
    }
    let root = folder.join(DIR);
    std::fs::create_dir_all(root.join("orig")).map_err(|e| e.to_string())?;
    let mut recs = Vec::new();
    for (n, (rel, _)) in plan.iter().enumerate() {
        let full = folder.join(rel);
        let had = full.is_file();
        if full.is_dir() { let _ = std::fs::remove_dir_all(&root); return Err(format!("{} is a folder", rel.display())) }
        if had { std::fs::copy(&full, root.join("orig").join(n.to_string())).map_err(|e| format!("Could not back up {}: {e}", rel.display()))?; }
        recs.push(Record { target: rel.to_string_lossy().replace('\\', "/"), had_original: had, n });
    }
    // the record of what is about to change is written before anything changes
    let m = Manifest { files: recs };
    std::fs::write(root.join(MANIFEST), serde_json::to_string_pretty(&m).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    for (rel, src) in &plan {
        let full = folder.join(rel);
        let done = full.parent().map(std::fs::create_dir_all).transpose().and_then(|_| std::fs::copy(src, &full).map(|_| ()));
        if let Err(e) = done {
            let _ = restore(folder);
            return Err(format!("Could not write {}: {e}. Everything was put back.", rel.display()));
        }
    }
    Ok(())
}

/// Puts every original back and removes files that were added.
pub fn restore(folder: &Path) -> Result<(), String> {
    let Some(m) = read_manifest(folder) else { return Err("There is nothing to restore".into()) };
    let root = folder.join(DIR);
    for r in &m.files {
        let rel = safe_target(&r.target)?;
        let full = folder.join(&rel);
        if r.had_original {
            std::fs::copy(root.join("orig").join(r.n.to_string()), &full).map_err(|e| format!("Could not restore {}: {e}", r.target))?;
        } else if full.is_file() {
            std::fs::remove_file(&full).map_err(|e| e.to_string())?;
        }
    }
    std::fs::remove_dir_all(&root).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game() -> (tempfile::TempDir, PathBuf) {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("game");
        std::fs::create_dir_all(g.join("data")).unwrap();
        std::fs::write(g.join("data/glyphs.png"), "xbox").unwrap();
        std::fs::write(t.path().join("mine.png"), "playstation").unwrap();
        std::fs::write(t.path().join("extra.txt"), "new").unwrap();
        (t, g)
    }

    #[test]
    fn apply_backs_up_and_restore_puts_everything_back() {
        let (t, g) = game();
        let files = vec![("data/glyphs.png".to_string(), t.path().join("mine.png")), ("data/new/extra.txt".to_string(), t.path().join("extra.txt"))];
        apply(&g, &files, Some(false), Some(false)).unwrap();
        assert_eq!(std::fs::read_to_string(g.join("data/glyphs.png")).unwrap(), "playstation");
        assert_eq!(std::fs::read_to_string(g.join("data/new/extra.txt")).unwrap(), "new");
        assert_eq!(status(&g).unwrap().files.len(), 2);
        // a second change on top is refused
        assert!(apply(&g, &files, Some(false), Some(false)).is_err());
        restore(&g).unwrap();
        assert_eq!(std::fs::read_to_string(g.join("data/glyphs.png")).unwrap(), "xbox");
        assert!(!g.join("data/new/extra.txt").exists());
        assert!(!g.join(DIR).exists());
        assert!(status(&g).is_none());
    }

    #[test]
    fn unknown_online_or_anticheat_games_are_refused() {
        let (t, g) = game();
        let f = vec![("data/glyphs.png".to_string(), t.path().join("mine.png"))];
        assert!(apply(&g, &f, None, Some(false)).is_err());
        assert!(apply(&g, &f, Some(false), None).is_err());
        assert!(apply(&g, &f, Some(true), Some(false)).is_err());
        assert!(apply(&g, &f, Some(false), Some(true)).is_err());
        assert_eq!(std::fs::read_to_string(g.join("data/glyphs.png")).unwrap(), "xbox");
        assert!(!g.join(DIR).exists());
        // anti-cheat in the folder wins over the database
        std::fs::create_dir_all(g.join("EasyAntiCheat")).unwrap();
        assert!(apply(&g, &f, Some(false), Some(false)).unwrap_err().contains("anti-cheat"));
    }

    #[test]
    fn targets_cannot_leave_the_folder_or_be_programs() {
        for bad in ["../x.png", "/etc/x.png", "C:/x.png", "", "data/../../x.png", "..\\\\x.png", "C:\\\\x.png", "game.exe", "a/b.DLL", ".obsydyn-patch/manifest.json"] {
            assert!(safe_target(bad).is_err(), "{bad}");
        }
        assert!(safe_target("data/glyphs.png").is_ok());
        assert!(safe_target("./data/glyphs.png").is_ok());
    }

    #[test]
    fn a_missing_source_changes_nothing() {
        let (t, g) = game();
        let f = vec![("data/glyphs.png".to_string(), t.path().join("nope.png"))];
        assert!(apply(&g, &f, Some(false), Some(false)).is_err());
        assert!(!g.join(DIR).exists());
        assert_eq!(std::fs::read_to_string(g.join("data/glyphs.png")).unwrap(), "xbox");
    }
}
