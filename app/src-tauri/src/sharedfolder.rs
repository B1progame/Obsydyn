//! "This folder is shared, not one game's folder": a drive's root, the home folder, Desktop,
//! Documents, Downloads, Pictures, Music and Videos (also where OneDrive moved them), the OneDrive
//! root, Program Files and similar. Searching, counting, copying or moving such a folder would
//! take in everything else in it, so every place that works on "the game's folder" asks here.
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// What this PC says its special folders are.
pub struct Known {
    pub home: PathBuf,
    /// the user folders and system folders, as the operating system reports them
    pub dirs: Vec<PathBuf>,
}

fn norm(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/");
    let s = s.strip_prefix("//?/").unwrap_or(&s).to_lowercase();
    s.trim_end_matches('/').to_string()
}

/// `XDG_*_DIR="$HOME/..."` lines of user-dirs.dirs.
#[cfg_attr(windows, allow(dead_code))]
fn parse_user_dirs(text: &str, home: &Path) -> Vec<PathBuf> {
    text.lines().filter_map(|l| {
        let (k, v) = l.trim().split_once('=')?;
        if !(k.starts_with("XDG_") && k.ends_with("_DIR")) { return None }
        let v = v.trim().trim_matches('"');
        let p = match v.strip_prefix("$HOME") { Some(rest) => home.join(rest.trim_start_matches('/')), None => PathBuf::from(v) };
        // a folder set to the home itself means "not set up"
        (p.has_root() && norm(&p) != norm(home)).then_some(p)
    }).collect()
}

#[cfg(windows)]
fn os_dirs(_home: &Path) -> Vec<PathBuf> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::*;
    let ids = [&FOLDERID_Desktop, &FOLDERID_Documents, &FOLDERID_Downloads, &FOLDERID_Pictures, &FOLDERID_Music, &FOLDERID_Videos, &FOLDERID_Profile,
        &FOLDERID_ProgramFiles, &FOLDERID_ProgramFilesX86, &FOLDERID_ProgramData, &FOLDERID_Windows, &FOLDERID_UserProfiles, &FOLDERID_PublicDesktop, &FOLDERID_PublicDocuments];
    let mut v: Vec<PathBuf> = ids.into_iter().filter_map(|id| unsafe {
        let p = SHGetKnownFolderPath(id, KF_FLAG_DEFAULT, None).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const _));
        s.filter(|s| !s.is_empty()).map(PathBuf::from)
    }).collect();
    for k in ["OneDrive", "OneDriveConsumer", "OneDriveCommercial", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "SystemRoot", "PUBLIC"] {
        if let Some(p) = std::env::var_os(k).filter(|p| !p.is_empty()) { v.push(PathBuf::from(p)) }
    }
    v
}

#[cfg(not(windows))]
fn os_dirs(home: &Path) -> Vec<PathBuf> {
    let cfg = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| home.join(".config"));
    let mut v = parse_user_dirs(&std::fs::read_to_string(cfg.join("user-dirs.dirs")).unwrap_or_default(), home);
    // the defaults, for a desktop that never wrote the file
    v.extend(["Desktop", "Documents", "Downloads", "Music", "Pictures", "Videos", "Public"].map(|n| home.join(n)));
    v.extend(["/usr", "/usr/bin", "/usr/local", "/opt", "/home", "/var", "/tmp", "/etc", "/bin", "/mnt", "/media", "/srv", "/run/media"].map(PathBuf::from));
    v
}

fn known() -> &'static Known {
    static K: OnceLock<Known> = OnceLock::new();
    K.get_or_init(|| {
        let home = crate::sources::home();
        let dirs = os_dirs(&home);
        Known { home, dirs }
    })
}

/// Folders named like this, directly in the home, in a OneDrive folder or in a drive's root, are shared
/// whatever the operating system says (it may not be asked, or the folder was renamed by hand).
const SHARED_NAMES: [&str; 14] = ["desktop", "downloads", "documents", "dokumente", "music", "musik", "pictures", "bilder", "videos", "program files", "program files (x86)", "programdata", "windows", "users"];

pub fn shared(f: &Path) -> bool { shared_in(f, known()) }

pub fn shared_in(f: &Path, k: &Known) -> bool {
    use std::path::Component;
    let parts = f.components().filter(|c| matches!(c, Component::Normal(_))).count();
    // a drive's or the file system's root, or (Unix) a folder right in it
    if parts == 0 || (parts == 1 && cfg!(not(windows))) { return true }
    let n = norm(f);
    let home = norm(&k.home);
    let name = n.rsplit('/').next().unwrap_or("");
    let parent = f.parent().map(norm).unwrap_or_default();
    let parent_name = parent.rsplit('/').next().unwrap_or("");
    // the folder itself, or a folder that holds one of them (home, the OneDrive root, "C:\Users")
    let listed = k.dirs.iter().chain([&k.home]).map(|d| norm(d)).filter(|d| !d.is_empty());
    for d in listed { if d == n || d.strip_prefix(&n).is_some_and(|r| r.starts_with('/')) { return true } }
    if !home.is_empty() && parent == home && (SHARED_NAMES.contains(&name) || name.starts_with("onedrive") || name == "games") { return true }
    if parent_name.starts_with("onedrive") && SHARED_NAMES.contains(&name) { return true }
    // "D:\Downloads", "C:\Program Files": one level below a root
    parts <= 2 && (SHARED_NAMES.contains(&name) || ["home", "usr", "bin", "applications"].contains(&name))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up PC under a temporary folder: OneDrive moved Desktop and Documents, Downloads stayed.
    fn pc() -> (tempfile::TempDir, Known) {
        let t = tempfile::tempdir().unwrap();
        let home = t.path().join("Users").join("Ben");
        let od = home.join("OneDrive");
        for d in [od.join("Desktop"), od.join("Dokumente"), home.join("Downloads"), home.join("Games"), t.path().join("Drive2").join("Spiele")] { std::fs::create_dir_all(d).unwrap() }
        let k = Known { dirs: vec![od.join("Desktop"), od.join("Dokumente"), home.join("Downloads"), od.clone(), t.path().join("Program Files")], home };
        (t, k)
    }

    #[test]
    fn shared_folders_are_not_a_game_folder() {
        let (t, k) = pc();
        let home = k.home.clone();
        let od = home.join("OneDrive");
        for f in [&home, &od, &od.join("Desktop"), &od.join("Dokumente"), &home.join("Downloads"), &home.join("Games"), &t.path().join("Program Files"), &t.path().join("Users")] {
            assert!(shared_in(f, &k), "{}", f.display());
        }
        // a folder that holds one of them
        assert!(shared_in(t.path(), &k));
        // something the operating system was not asked about: named like a user folder in the home or in OneDrive
        assert!(shared_in(&home.join("Pictures"), &k) && shared_in(&od.join("Pictures"), &k) && shared_in(&od.join("Videos"), &k));
        assert!(shared_in(&home.join("OneDrive - Firma"), &k));
        assert!(shared_in(Path::new(if cfg!(windows) { "C:\\" } else { "/" }), &k));
        assert!(shared_in(Path::new(if cfg!(windows) { "D:\\Downloads" } else { "/downloads" }), &k));
    }

    #[test]
    fn a_games_own_folder_is_fine_also_inside_a_shared_one() {
        let (t, k) = pc();
        let home = &k.home;
        for f in [home.join("OneDrive").join("Desktop").join("Celeste"), home.join("Downloads").join("Celeste"), home.join("Games").join("Obsydyn"), t.path().join("Drive2").join("Spiele"), t.path().join("Drive2").join("Spiele").join("Forza")] {
            assert!(!shared_in(&f, &k), "{}", f.display());
        }
    }

    #[test]
    fn reads_the_linux_user_dirs_file() {
        let home = Path::new(if cfg!(windows) { "C:\\home\\ben" } else { "/home/ben" });
        let v = parse_user_dirs("# comment\nXDG_DESKTOP_DIR=\"$HOME/Schreibtisch\"\nXDG_DOWNLOAD_DIR=\"$HOME/Downloads\"\nXDG_MUSIC_DIR=\"$HOME/\"\nXDG_VIDEOS_DIR=\"/data/Videos\"\nOTHER=\"x\"\n", home);
        let n: Vec<String> = v.iter().map(|p| norm(p)).collect();
        assert_eq!(n.len(), 3);
        assert!(n[0].ends_with("/home/ben/schreibtisch") && n[1].ends_with("/home/ben/downloads"));
        assert_eq!(n[2], "/data/videos");
    }
}
