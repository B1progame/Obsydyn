//! Bringing an added game into Obsydyn's own games folder: copied (the original stays) or moved.
//! Only a game's own folder is ever copied or moved, never a folder like Downloads or a drive.
use std::path::{Path, PathBuf};

/// Obsydyn's games folder unless the person chose another: ~/Games/Obsydyn.
pub fn default_dir() -> PathBuf { crate::sources::home().join("Games").join("Obsydyn") }

/// The game's folder for a program, or why it can't be moved: a folder that holds other things too.
pub fn game_folder(exe: &Path) -> Result<PathBuf, String> {
    let dir = if exe.is_dir() { exe.to_path_buf() } else { exe.parent().ok_or("No folder")?.to_path_buf() };
    let home = crate::sources::home();
    let low = dir.to_string_lossy().to_lowercase().replace(char::from(92), "/").trim_end_matches('/').to_string();
    let named = |n: &str| home.join(n).to_string_lossy().to_lowercase().replace(char::from(92), "/");
    let shared = ["desktop", "downloads", "documents", "dokumente", "music", "pictures", "videos", "onedrive", "games"].iter().map(|n| named(n))
        .chain([home.to_string_lossy().to_lowercase().replace(char::from(92), "/")])
        .chain(["c:/program files", "c:/program files (x86)", "c:/windows", "/usr", "/usr/bin", "/opt", "/home", "/var", "/tmp"].iter().map(|s| s.to_string()))
        .any(|s| s == low);
    let root = dir.parent().is_none() || dir.components().count() <= 2;
    if shared || root { return Err(format!("{} holds other things too, so the game stays where it is", dir.display())) }
    Ok(dir)
}

fn size(p: &Path) -> u64 {
    std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| { let t = e.path(); if t.is_dir() { size(&t) } else { e.metadata().map(|m| m.len()).unwrap_or(0) } }).sum()
}
fn copy_dir(from: &Path, to: &Path, done: &mut u64, total: u64, tell: &dyn Fn(u64, u64)) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)?.flatten() {
        let (s, d) = (e.path(), to.join(e.file_name()));
        if e.file_type()?.is_dir() { copy_dir(&s, &d, done, total, tell)? } else {
            *done += std::fs::copy(&s, &d)?;
            tell(*done, total);
        }
    }
    Ok(())
}

/// Copies or moves the game's folder into `dest_root`, and returns the program's new path.
pub fn relocate(exe: &Path, dest_root: &Path, mv: bool, tell: &dyn Fn(u64, u64)) -> Result<PathBuf, String> {
    let dir = game_folder(exe)?;
    let name = dir.file_name().ok_or("No folder name")?;
    let mut dest = dest_root.join(name);
    if dest == dir { return Ok(exe.to_path_buf()) }
    if dest.starts_with(&dir) { return Err("The games folder is inside the game's folder".into()) }
    let mut n = 2;
    while dest.exists() { dest = dest_root.join(format!("{} {n}", name.to_string_lossy())); n += 1 }
    std::fs::create_dir_all(dest_root).map_err(|e| e.to_string())?;
    let rel = exe.strip_prefix(&dir).map(|r| r.to_path_buf()).unwrap_or_default();
    // the same drive: moving is only renaming
    if mv && std::fs::rename(&dir, &dest).is_ok() { return Ok(dest.join(rel)) }
    let total = size(&dir);
    let mut done = 0;
    if let Err(e) = copy_dir(&dir, &dest, &mut done, total, tell) {
        let _ = std::fs::remove_dir_all(&dest);
        return Err(format!("Copying stopped: {e}. Nothing was changed."));
    }
    // moved to another drive: the original goes only after every file arrived
    if mv && size(&dest) >= total { let _ = std::fs::remove_dir_all(&dir); }
    Ok(dest.join(rel))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn copies_and_moves_only_the_game_folder() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("src/Celeste");
        std::fs::create_dir_all(g.join("Content")).unwrap();
        std::fs::write(g.join("Celeste.exe"), "x").unwrap();
        std::fs::write(g.join("Content/a.dat"), "yy").unwrap();
        let dest = t.path().join("lib");
        let c = relocate(&g.join("Celeste.exe"), &dest, false, &|_, _| {}).unwrap();
        assert!(c.is_file() && g.join("Celeste.exe").is_file() && dest.join("Celeste/Content/a.dat").is_file());
        let m = relocate(&g.join("Celeste.exe"), &dest, true, &|_, _| {}).unwrap();
        assert!(m.ends_with("Celeste 2/Celeste.exe") && m.is_file() && !g.exists());
    }
    #[test]
    fn never_moves_shared_folders() {
        assert!(game_folder(&crate::sources::home().join("Downloads").join("setup.exe")).is_err());
    }
}
