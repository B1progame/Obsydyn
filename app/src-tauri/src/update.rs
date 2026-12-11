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
        // a release whose installers are still being built is not offered yet (it showed as "Open")
        if asset.is_none() { continue }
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

/// Downloads the installer (or reuses a finished earlier download of the same file), telling
/// `progress` how far it is (0 to 1). Returns the saved file and the speed in bytes per second.
pub fn download(url: &str, progress: impl Fn(f32)) -> Result<(PathBuf, u64), String> {
    if !from_github(url) { return Err("Updates are only taken from the project's GitHub releases".into()) }
    let name = url.rsplit('/').next().unwrap_or("obsydyn-update");
    if name.contains("..") || name.contains('\\') { return Err("bad file name".into()) }
    let dir: PathBuf = std::env::temp_dir().join("obsydyn-update");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = dir.join(name);
    let started = std::time::Instant::now();
    let resp = ureq::get(url).set("User-Agent", "Obsydyn-updater").timeout(std::time::Duration::from_secs(1800)).call().map_err(|e| e.to_string())?;
    let total: usize = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    // fail-safe: a complete file from before is used again instead of downloading it twice
    if total > 0 && std::fs::metadata(&file).map(|m| m.len() as usize == total).unwrap_or(false) { progress(1.0); return Ok((file, 0)) }
    let mut bytes = Vec::with_capacity(total);
    let mut reader = resp.into_reader().take(400 * 1024 * 1024);
    let mut buf = [0u8; 64 * 1024];
    let mut last = 0usize;
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 { break }
        bytes.extend_from_slice(&buf[..n]);
        if total > 0 && bytes.len() - last > total / 100 { last = bytes.len(); progress(bytes.len() as f32 / total as f32) }
    }
    progress(1.0);
    if bytes.len() < 1024 * 1024 || (total > 0 && bytes.len() != total) { return Err("The download is incomplete".into()) }
    if cfg!(windows) && !bytes.starts_with(b"MZ") { return Err("The download is not a Windows installer".into()) }
    let part = file.with_extension("part");
    std::fs::write(&part, &bytes).map_err(|e| e.to_string())?;
    std::fs::rename(&part, &file).map_err(|e| e.to_string())?;
    let secs = started.elapsed().as_secs_f64().max(0.5);
    Ok((file, (bytes.len() as f64 / secs) as u64))
}

/// Starts a downloaded installer. Windows: the installer is per user, so it runs without
/// administrator rights, silently (/S), and starts Obsydyn again (/R). Linux AppImage: the file is replaced.
pub fn apply(file: &std::path::Path) -> Result<(), String> {
    if !file.starts_with(std::env::temp_dir().join("obsydyn-update")) || !file.is_file() { return Err("The update file is missing".into()) }
    if cfg!(windows) {
        let mut cmd = std::process::Command::new(file);
        cmd.args(["/S", "/R"]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        return match cmd.spawn() {
            Ok(_) => Ok(()),
            // an older all-users installation can still ask for administrator rights: Windows asks
            #[cfg(windows)]
            Err(e) if e.raw_os_error() == Some(740) => run_as_admin(file, "/S /R"),
            Err(e) => Err(format!("The installer could not start: {e}")),
        };
    }
    let Some(current) = std::env::var_os("APPIMAGE").map(PathBuf::from) else {
        return Err(format!("Saved to {}. Install it the way you installed Obsydyn.", file.display()));
    };
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o755));
    }
    // fail-safe: the running version is kept next to the new one until the new one is in place
    let keep = current.with_extension("previous");
    let _ = std::fs::copy(&current, &keep);
    std::fs::rename(file, &current).or_else(|_| std::fs::copy(file, &current).map(|_| ())).map_err(|e| e.to_string())?;
    std::process::Command::new(&current).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Downloads and starts the installer in one go.
pub fn install(url: &str, progress: impl Fn(f32)) -> Result<(), String> {
    let (file, _) = download(url, progress)?;
    apply(&file)
}

/// Obsydyn used to be installed for all accounts (Program Files). Updates now install it for this
/// account without administrator rights; the old copy can then be removed once.
#[cfg(windows)]
pub fn legacy_copy() -> Option<PathBuf> {
    let pf = std::env::var_os("ProgramFiles").map(PathBuf::from)?;
    let un = pf.join("Obsydyn").join("uninstall.exe");
    let me = std::env::current_exe().ok()?;
    (un.is_file() && !me.starts_with(&pf)).then_some(un)
}
#[cfg(not(windows))]
pub fn legacy_copy() -> Option<PathBuf> { None }

pub fn remove_legacy() -> Result<(), String> {
    #[cfg(windows)]
    { let Some(un) = legacy_copy() else { return Ok(()) }; return run_as_admin(&un, "/S") }
    #[cfg(not(windows))]
    Ok(())
}

use std::io::Read as _;

#[cfg(windows)]
pub fn run_as_admin(file: &std::path::Path, args: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
    let (f, a) = (HSTRING::from(file.as_os_str()), HSTRING::from(args));
    let h = unsafe { ShellExecuteW(None, w!("runas"), &f, &a, PCWSTR::null(), SW_HIDE) };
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
        assert!(install("https://example.com/x.exe", |_| {}).is_err());
    }
}
