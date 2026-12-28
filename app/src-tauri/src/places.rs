//! Drives, cards and folders, for the file browser a controller can use (the system's picker cannot be
//! driven with a pad) and for noticing that a drive or card appeared.
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Place { pub path: String, pub name: String, /** "home", "drive" or "system" */ pub kind: &'static str }

#[derive(Serialize)]
pub struct Entry { pub name: String, pub path: String, pub dir: bool }

#[derive(Serialize)]
pub struct Folder { pub path: String, /// none: the list of drives lies above
    pub parent: Option<String>, pub entries: Vec<Entry> }

fn place(p: &Path, name: impl Into<String>, kind: &'static str) -> Place { Place { path: p.display().to_string(), name: name.into(), kind } }

/// Folders directly under `base`, each a place.
#[cfg_attr(windows, allow(dead_code))]
fn mounted_under(base: &Path) -> Vec<Place> {
    let mut v: Vec<Place> = std::fs::read_dir(base).into_iter().flatten().flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| place(&e.path(), e.file_name().to_string_lossy().to_string(), "drive")).collect();
    v.sort_by(|a, b| a.path.cmp(&b.path));
    v
}

#[cfg(windows)]
fn drives() -> Vec<Place> {
    use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives};
    const REMOVABLE: u32 = 2;
    let mask = unsafe { GetLogicalDrives() };
    (0..26u8).filter(|i| mask & (1 << i) != 0).filter_map(|i| {
        let letter = (b'A' + i) as char;
        let root = format!("{letter}:\\");
        let wide: Vec<u16> = root.encode_utf16().chain([0]).collect();
        // an empty card reader has a letter but no card; network drives are not touched, they can hang
        if unsafe { GetDriveTypeW(wide.as_ptr()) } == REMOVABLE && !Path::new(&root).is_dir() { return None }
        Some(Place { name: format!("{letter}:"), path: root, kind: "drive" })
    }).collect()
}

#[cfg(not(windows))]
fn drives() -> Vec<Place> {
    let user = std::env::var("USER").unwrap_or_default();
    let mut v = Vec::new();
    for base in ["/run/media", "/media"] {
        let base = Path::new(base);
        // /run/media/<user>/<label> (udisks); a disk mounted straight under /run/media counts too
        for p in mounted_under(base) {
            if p.name == user && !user.is_empty() { v.extend(mounted_under(Path::new(&p.path))) } else { v.push(p) }
        }
    }
    v.extend(mounted_under(Path::new("/mnt")));
    v.push(place(Path::new("/"), "/", "system"));
    v
}

#[tauri::command(async)]
pub fn drive_list() -> Vec<Place> {
    let home = crate::sources::home();
    let mut v = vec![place(&home, home.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), "home")];
    v.extend(drives());
    v
}

/// A program the person may pick. Linux games often have no extension at all.
fn program(name: &str, windows: bool) -> bool {
    let ext = Path::new(name).extension().map(|e| e.to_string_lossy().to_lowercase());
    match ext.as_deref() {
        Some("exe" | "bat" | "cmd") => true,
        Some("lnk") => windows,
        Some("sh" | "appimage" | "x86_64" | "x86") | None => !windows,
        _ => false,
    }
}

/// Folders, and with `files` the programs, of one folder. `hidden` also shows hidden and system entries.
fn read(path: &Path, files: bool, hidden: bool) -> Result<Folder, String> {
    let mut entries: Vec<Entry> = std::fs::read_dir(path).map_err(|_| "This folder cannot be opened".to_string())?.flatten().filter_map(|e| {
        let name = e.file_name().to_string_lossy().to_string();
        if !hidden && (name.starts_with('.') || name.starts_with('$') || name == "System Volume Information") { return None }
        let p: PathBuf = e.path();
        let dir = p.is_dir();
        if !dir && !(files && program(&name, cfg!(windows))) { return None }
        Some(Entry { path: p.display().to_string(), name, dir })
    }).collect();
    entries.sort_by_cached_key(|e| (!e.dir, e.name.to_lowercase()));
    Ok(Folder { path: path.display().to_string(), parent: path.parent().filter(|p| !p.as_os_str().is_empty()).map(|p| p.display().to_string()), entries })
}

#[tauri::command(async)]
pub fn browse(path: String, files: bool, hidden: bool) -> Result<Folder, String> { read(Path::new(&path), files, hidden) }

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_lists_folders_first_and_only_programs() {
        let t = tempfile::tempdir().unwrap();
        for d in ["Zeta", ".hidden"] { std::fs::create_dir(t.path().join(d)).unwrap(); }
        for f in ["game.exe", "notes.txt"] { std::fs::write(t.path().join(f), b"x").unwrap(); }
        let names = |f: Folder| f.entries.into_iter().map(|e| e.name).collect::<Vec<_>>();
        assert_eq!(names(read(t.path(), true, false).unwrap()), ["Zeta", "game.exe"]);
        assert_eq!(names(read(t.path(), false, false).unwrap()), ["Zeta"]);
        assert_eq!(names(read(t.path(), false, true).unwrap()), [".hidden", "Zeta"]);
        assert!(read(&t.path().join("missing"), true, false).is_err());
    }

    #[test]
    fn drives_and_mounts_are_listed() {
        assert!(drive_list().len() > 1);
        let t = tempfile::tempdir().unwrap();
        std::fs::create_dir(t.path().join("CARD")).unwrap();
        assert_eq!(mounted_under(t.path())[0].name, "CARD");
        assert!(program("Game", false) && program("run.sh", false) && !program("run.sh", true) && program("a.EXE", true));
    }
}
