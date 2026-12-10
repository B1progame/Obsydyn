//! Updates from the project's GitHub releases: stable releases, or also pre-releases (beta) when
//! the person chose that. The installer is downloaded over HTTPS from GitHub only and started; it
//! replaces Obsydyn and keeps profiles and settings.

use serde::Serialize;
use std::path::PathBuf;

pub const REPO: &str = match option_env!("OBSYDYN_UPDATE_REPO") { Some(r) => r, None => "B1progame/Obsydyn" };
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Serialize, Debug, Clone)]
pub struct Release {
    pub version: String,
    pub prerelease: bool,
    pub notes: String,
    pub page: String,
    /// the installer for this system, when the release has one
    pub download: Option<String>,
    pub size: u64,
}

/// (major, minor, patch, pre-release parts); a release sorts above its own pre-releases.
fn parse(v: &str) -> Option<(u64, u64, u64, Vec<String>)> {
    let v = v.trim().trim_start_matches('v');
    let (core, pre) = v.split_once('-').map(|(c, p)| (c, Some(p))).unwrap_or((v, None));
    let mut n = core.split('.').map(|x| x.parse::<u64>().ok());
    let (a, b, c) = (n.next()??, n.next()??, n.next().flatten().unwrap_or(0));
    Some((a, b, c, pre.map(|p| p.split('.').map(String::from).collect()).unwrap_or_default()))
}

/// Whether version `a` is newer than `b` (semantic versioning, numbers in pre-release compared as numbers).
pub fn newer(a: &str, b: &str) -> bool {
    let (Some(x), Some(y)) = (parse(a), parse(b)) else { return false };
    if (x.0, x.1, x.2) != (y.0, y.1, y.2) { return (x.0, x.1, x.2) > (y.0, y.1, y.2) }
    match (x.3.is_empty(), y.3.is_empty()) {
        (true, true) => false,
        (true, false) => true,
        (false, true) => false,
        _ => {
            for (p, q) in x.3.iter().zip(&y.3) {
                let o = match (p.parse::<u64>(), q.parse::<u64>()) { (Ok(m), Ok(n)) => m.cmp(&n), _ => p.cmp(q) };
                if o != std::cmp::Ordering::Equal { return o == std::cmp::Ordering::Greater }
            }
            x.3.len() > y.3.len()
        }
    }
}

fn asset_for_this_system(name: &str) -> bool {
    let n = name.to_lowercase();
    if cfg!(windows) { n.ends_with("-setup.exe") } else { n.ends_with(".appimage") }
}

/// The newest release that is newer than this version, or None when this is the newest.
pub fn check(beta: bool) -> Result<Option<Release>, String> {
    let resp = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases?per_page=30"))
        .set("User-Agent", "Obsydyn-updater")
        .set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(12))
        .call();
    let list: serde_json::Value = match resp {
        Ok(r) => r.into_json().map_err(|e| e.to_string())?,
        Err(ureq::Error::Status(404, _)) => return Err("No public releases yet".into()),
        Err(e) => return Err(format!("GitHub could not be reached: {e}")),
    };
    let mut best: Option<Release> = None;
    for r in list.as_array().into_iter().flatten() {
        if r["draft"].as_bool().unwrap_or(false) { continue }
        let pre = r["prerelease"].as_bool().unwrap_or(false);
        if pre && !beta { continue }
        let version = r["tag_name"].as_str().unwrap_or_default().trim_start_matches('v').to_string();
        if !newer(&version, VERSION) || best.as_ref().is_some_and(|b| !newer(&version, &b.version)) { continue }
        let asset = r["assets"].as_array().into_iter().flatten().find(|a| asset_for_this_system(a["name"].as_str().unwrap_or_default()));
        best = Some(Release {
            version,
            prerelease: pre,
            notes: r["body"].as_str().unwrap_or_default().chars().take(4000).collect(),
            page: r["html_url"].as_str().unwrap_or_default().into(),
            download: asset.and_then(|a| a["browser_download_url"].as_str()).map(String::from),
            size: asset.and_then(|a| a["size"].as_u64()).unwrap_or(0),
        });
    }
    Ok(best)
}

fn from_github(url: &str) -> bool {
    url.starts_with(&format!("https://github.com/{REPO}/releases/download/"))
}

/// Downloads the installer and starts it. Windows: the NSIS installer in passive mode, which
/// closes Obsydyn, updates it and starts it again. Linux AppImage: the file is replaced.
pub fn install(url: &str) -> Result<(), String> {
    if !from_github(url) { return Err("Updates are only taken from the project's GitHub releases".into()) }
    let resp = ureq::get(url).set("User-Agent", "Obsydyn-updater").timeout(std::time::Duration::from_secs(600)).call().map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    resp.into_reader().take(400 * 1024 * 1024).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() < 1024 * 1024 { return Err("The download is incomplete".into()) }
    let name = url.rsplit('/').next().unwrap_or("obsydyn-update");
    let dir: PathBuf = std::env::temp_dir().join("obsydyn-update");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(name);
    std::fs::write(&file, &bytes).map_err(|e| e.to_string())?;
    if cfg!(windows) {
        if !bytes.starts_with(b"MZ") { return Err("The download is not a Windows installer".into()) }
        // Obsydyn is installed for all accounts, so the installer needs administrator rights:
        // started with "runas", Windows asks the person (a plain start fails with error 740).
        #[cfg(windows)]
        return run_as_admin(&file, "/P /R");
    }
    let Some(current) = std::env::var_os("APPIMAGE").map(PathBuf::from) else {
        return Err(format!("Saved to {}. Install it the way you installed Obsydyn.", file.display()));
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755));
    }
    std::fs::rename(&file, &current).or_else(|_| std::fs::copy(&file, &current).map(|_| ())).map_err(|e| e.to_string())?;
    std::process::Command::new(&current).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

use std::io::Read as _;

#[cfg(windows)]
fn run_as_admin(file: &std::path::Path, args: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let (f, a) = (HSTRING::from(file.as_os_str()), HSTRING::from(args));
    let h = unsafe { ShellExecuteW(None, w!("runas"), &f, &a, PCWSTR::null(), SW_SHOWNORMAL) };
    match h.0 as isize {
        n if n > 32 => Ok(()),
        5 => Err("The update needs permission to install. Try again and choose Yes.".into()),
        n => Err(format!("The installer could not start (code {n})")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn versions_compare_like_semver() {
        assert!(newer("0.2.0", "0.1.0"));
        assert!(newer("0.2.0", "0.2.0-beta.3"));
        assert!(newer("0.2.0-beta.10", "0.2.0-beta.9"));
        assert!(newer("v0.2.0-beta.1", "0.1.0"));
        assert!(!newer("0.2.0-beta.1", "0.2.0"));
        assert!(!newer("0.1.0", "0.1.0"));
        assert!(!newer("junk", "0.1.0"));
    }

    #[test]
    fn only_this_projects_github_downloads_are_installed() {
        assert!(from_github(&format!("https://github.com/{REPO}/releases/download/v0.2.0/Obsydyn_0.2.0_x64-setup.exe")));
        assert!(!from_github("https://example.com/Obsydyn_0.2.0_x64-setup.exe"));
        assert!(install("https://example.com/x.exe").is_err());
    }
}
