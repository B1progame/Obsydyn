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
    /// every version newer than this one, newest first (the ones skipped included)
    #[serde(default)]
    pub versions: Vec<String>,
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

fn is_lite(name: &str) -> bool {
    let n = name.to_lowercase();
    ["obsydyn-lite", "obsydyn.lite", "obsydyn lite", "obsydyn_lite"].iter().any(|p| n.starts_with(p))
}

fn asset_for_this_system(name: &str) -> bool {
    let n = name.to_lowercase();
    // Obsydyn Lite lives in the same releases and must never be taken for this program
    if is_lite(&n) { return false }
    if cfg!(windows) { n.ends_with("-setup.exe") } else if obsydyn_core::host::in_flatpak() { n.ends_with(".flatpak") } else { n.ends_with(".appimage") }
}

const FLATPAK_REPO: &str = "https://b1progame.github.io/Obsydyn/obsydyn.flatpakrepo";
fn flatpak_id() -> String { std::env::var("FLATPAK_ID").unwrap_or_else(|_| "dev.obsydyn.app".into()) }
/// One answer of the host's flatpak, None when it fails or says nothing.
fn flatpak_says(args: &[&str]) -> Option<String> {
    let out = obsydyn_core::host::command("timeout").args(["-k", "10", "90", "flatpak"]).args(args).output().ok()?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (out.status.success() && !s.is_empty()).then_some(s)
}
/// `--user` or `--system`: where this copy is installed.
fn flatpak_scope(id: &str) -> &'static str { if flatpak_says(&["info", "--user", "--show-commit", id]).is_some() { "--user" } else { "--system" } }

/// (the build installed here, the build its source offers)
fn flatpak_builds(id: &str, scope: &str) -> (Option<String>, Option<String>) {
    let here = flatpak_says(&["info", scope, "--show-commit", id]);
    let there = flatpak_says(&["info", scope, "--show-origin", id]).and_then(|o| flatpak_says(&["remote-info", scope, "--show-commit", &o, id]));
    (here, there)
}

const FLATHUB: &str = "https://dl.flathub.org/repo/flathub.flatpakrepo";

/// One line in logs/update.log, so a failed update can be looked at afterwards.
fn note(line: &str) {
    use std::io::Write;
    let Some(dir) = crate::hangdiag::log_dir() else { return };
    let _ = std::fs::create_dir_all(&dir);
    let file = dir.join("update.log");
    if std::fs::metadata(&file).is_ok_and(|m| m.len() > 200_000) { let _ = std::fs::remove_file(&file); }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(file) { let _ = writeln!(f, "{} {line}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)); }
}

/// Runs the host's flatpak, at most `secs`: a download that stands still, or a password question nobody sees behind
/// the update screen, must not hold it forever.
fn flatpak_run(secs: u32, args: &[&str]) -> Result<(), String> {
    let secs = secs.to_string();
    let out = obsydyn_core::host::command("timeout").args(["-k", "10", &secs, "flatpak"]).args(args).output().map_err(|e| format!("flatpak could not start: {e}"))?;
    let said = String::from_utf8_lossy(&out.stderr).trim().to_string();
    note(&format!("flatpak {} -> {:?} {said}", args.join(" "), out.status.code()));
    if out.status.success() { return Ok(()) }
    if matches!(out.status.code(), Some(124 | 137)) { return Err("The update took too long and was stopped. Please try again later.".into()) }
    Err(format!("flatpak update failed: {}", said.lines().last().unwrap_or("unknown error")))
}

#[derive(Debug, PartialEq)]
enum Step { Restart, NotThereYet, OwnCopy }
/// What follows. A copy installed for the whole system can ask for the administrator's password, which nobody sees
/// behind the update screen: then this user gets an own copy from the Obsydyn source, which starts instead of the
/// system's and updates without a password. Games and settings are the same folder for both.
fn flatpak_step(scope: &str, after: After, ran: bool) -> Step {
    match after {
        After::Done => Step::Restart,
        After::OtherSource => Step::OwnCopy,
        After::NotThereYet if scope == "--system" && !ran => Step::OwnCopy,
        After::NotThereYet => Step::NotThereYet,
    }
}

#[derive(Debug, PartialEq)]
enum After { Done, NotThereYet, OtherSource }
/// What an update by flatpak came to. It also reports success when it had nothing to do, and a copy installed
/// from a downloaded file has no source it could ever update from.
fn flatpak_result(before: &Option<String>, now: &Option<String>, offered: &Option<String>) -> After {
    if before != now { After::Done } else if offered.is_none() { After::OtherSource } else { After::NotThereYet }
}

/// Whether the new version is started by the update, so this one has to close.
pub fn comes_back() -> bool { cfg!(windows) || std::env::var_os("APPIMAGE").is_some() || obsydyn_core::host::in_flatpak() }

/// The build this running copy belongs to, out of the sandbox's own description.
fn running_build(info: &str) -> Option<String> { info.lines().find_map(|l| l.strip_prefix("app-commit=")).map(|c| c.trim().to_string()).filter(|c| !c.is_empty()) }

/// The Flatpak updates itself through flatpak, from the Obsydyn remote it was installed from
/// (the release's .flatpak file only shows the update is built). Runs on the host, like the
/// desktop's software centre would, then starts the new version.
fn flatpak_update() -> Result<(), String> {
    let id = flatpak_id();
    let scope = flatpak_scope(&id);
    let (before, offered) = flatpak_builds(&id, scope);
    note(&format!("--- {VERSION}, installed {scope}, build {before:?}, offered {offered:?}"));
    // updated already while this copy kept running: only the restart is missing
    let running = std::fs::read_to_string("/.flatpak-info").ok().and_then(|t| running_build(&t));
    let base = running.or(before);
    if scope == "--user" {
        // a new version may need a newer runtime, which comes from Flathub; without network this is not worth stopping for
        let _ = flatpak_run(60, &["remote-add", scope, "--if-not-exists", "flathub", FLATHUB]);
    }
    let first = if scope == "--system" && offered.is_none() { Ok(()) } else { flatpak_run(1800, &["update", scope, "-y", "--noninteractive", &id]) };
    let now = flatpak_says(&["info", scope, "--show-commit", &id]);
    match flatpak_step(scope, flatpak_result(&base, &now, &offered), first.is_ok()) {
        Step::Restart => {}
        Step::NotThereYet => { first?; return Err("This update is not in the Flatpak source yet. Please try again later.".into()) }
        Step::OwnCopy => {
            flatpak_run(60, &["remote-add", "--user", "--if-not-exists", "flathub", FLATHUB])?;
            flatpak_run(60, &["remote-add", "--user", "--if-not-exists", "obsydyn", FLATPAK_REPO])?;
            let how = if scope == "--user" { "--reinstall" } else { "--or-update" };
            flatpak_run(1800, &["install", "--user", "-y", "--noninteractive", how, "obsydyn", &id])?;
        }
    }
    note("installed, starting it");
    // the new version starts once this one has closed
    let line = format!("sleep 3; flatpak run {id} >/dev/null 2>&1 &");
    obsydyn_core::host::command_in("sh", ["-c", line.as_str()], None, &obsydyn_core::host::screen_env()).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Which releases a channel offers. Stable: full releases. Beta: also pre-releases, except nightly builds.
/// Nightly (a developer channel): everything, builds tagged like `v0.3.0-nightly.20261214` included.
/// Nightly builds are not made by the project's CI yet; until then this channel finds nothing new.
pub fn channel_allows(channel: &str, version: &str, prerelease: bool) -> bool {
    let nightly = version.to_lowercase().contains("nightly");
    match channel { "nightly" => true, "beta" => !nightly, _ => !prerelease && !nightly }
}

/// Whether a release may be offered: its channel allows it and it is not a version that stopped responding.
pub fn eligible(channel: &str, version: &str, prerelease: bool, bad: &[String]) -> bool {
    channel_allows(channel, version, prerelease) && !bad.iter().any(|b| b == version)
}

/// The newest of (version, prerelease) pairs that is newer than `current` and eligible.
pub fn newest_eligible(list: &[(String, bool)], channel: &str, current: &str, bad: &[String]) -> Option<String> {
    list.iter().filter(|(v, pre)| eligible(channel, v, *pre, bad) && newer(v, current)).fold(None::<&String>, |best, (v, _)| match best { Some(b) if !newer(v, b) => Some(b), _ => Some(v) }).cloned()
}

/// The newest release that is newer than this version, or None when this is the newest.
pub fn check(beta: bool) -> Result<Option<Release>, String> { check_channel(if beta { "beta" } else { "stable" }) }

/// An installer downloaded in the background that waits for a quiet moment or for the app to close.
pub static READY: std::sync::Mutex<Option<(PathBuf, String)>> = std::sync::Mutex::new(None);

pub fn check_channel(channel: &str) -> Result<Option<Release>, String> {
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
    let bad = crate::guard::bad_versions();
    // the notes of every newer release, so skipping versions still shows all that is new
    let mut all: Vec<(String, String)> = Vec::new();
    for r in list.as_array().into_iter().flatten() {
        if r["draft"].as_bool().unwrap_or(false) { continue }
        let pre = r["prerelease"].as_bool().unwrap_or(false);
        let version = r["tag_name"].as_str().unwrap_or_default().trim_start_matches('v').to_string();
        if !eligible(channel, &version, pre, &bad) { continue }
        if newer(&version, VERSION) { all.push((version.clone(), r["body"].as_str().unwrap_or_default().chars().take(4000).collect())) }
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
            versions: Vec::new(),
        });
    }
    // the Flatpak source is filled a little after the release: until then there is nothing to install
    if best.is_some() && obsydyn_core::host::in_flatpak() {
        let id = flatpak_id();
        let (here, there) = flatpak_builds(&id, flatpak_scope(&id));
        if here.is_some() && here == there { return Ok(None) }
    }
    if let Some(b) = best.as_mut() {
        combine(b, all);
        // installed from a .deb or .rpm: nothing Obsydyn could replace itself with, the card opens the release's page
        if cfg!(target_os = "linux") && !obsydyn_core::host::in_flatpak() && std::env::var_os("APPIMAGE").is_none() { b.download = None }
    }
    Ok(best)
}

/// After an update: the notes of every release newer than `from` up to this version, newest first.
pub fn notes_since(from: &str) -> Result<String, String> {
    let list: serde_json::Value = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases?per_page=30"))
        .set("User-Agent", "Obsydyn-updater").set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(5)).call().map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string())?;
    let all = list.as_array().into_iter().flatten()
        .filter(|r| !r["draft"].as_bool().unwrap_or(false))
        .map(|r| (r["tag_name"].as_str().unwrap_or_default().trim_start_matches('v').to_string(), r["body"].as_str().unwrap_or_default().chars().take(4000).collect::<String>()))
        .collect::<Vec<_>>();
    Ok(between(from, VERSION, all))
}

fn between(from: &str, to: &str, mut all: Vec<(String, String)>) -> String {
    all.retain(|(v, _)| newer(v, from) && !newer(v, to));
    all.sort_by(|a, b| if newer(&a.0, &b.0) { std::cmp::Ordering::Less } else if newer(&b.0, &a.0) { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal });
    all.dedup_by(|a, b| a.0 == b.0);
    all.iter().map(|(_, n)| n.trim()).collect::<Vec<_>>().join("\n\n")
}

/// Joins the notes of every release up to the one offered, newest first.
fn combine(best: &mut Release, mut all: Vec<(String, String)>) {
    all.retain(|(v, _)| v == &best.version || newer(&best.version, v));
    all.sort_by(|a, b| if newer(&a.0, &b.0) { std::cmp::Ordering::Less } else if newer(&b.0, &a.0) { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal });
    all.dedup_by(|a, b| a.0 == b.0);
    best.versions = all.iter().map(|(v, _)| v.clone()).collect();
    if all.len() > 1 { best.notes = all.iter().map(|(_, n)| n.trim()).collect::<Vec<_>>().join("\n\n").chars().take(30000).collect() }
}

fn from_github(url: &str) -> bool {
    url.starts_with(&format!("https://github.com/{REPO}/releases/download/"))
}

/// A folder only this user can use, for downloaded installers (never a shared /tmp: another account could
/// plant a file there that would be run as this user).
pub(crate) fn update_dir() -> Result<PathBuf, String> {
    let dir = data_base().ok_or("No folder for the update")?.join("Obsydyn").join("update");
    private_dir(&dir)?;
    Ok(dir)
}

/// Creates `dir` (mode 700 on Linux) and refuses a link or a folder that belongs to someone else.
pub(crate) fn private_dir(dir: &std::path::Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
        std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(|e| e.to_string())?;
        let m = std::fs::symlink_metadata(dir).map_err(|e| e.to_string())?;
        if !m.is_dir() || m.uid() != unsafe { libc::geteuid() } { return Err("The update folder is not private".into()) }
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).map_err(|e| e.to_string())?;
    }
    #[cfg(not(unix))]
    {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        if !std::fs::symlink_metadata(dir).map_err(|e| e.to_string())?.is_dir() { return Err("The update folder is not a folder".into()) }
    }
    Ok(())
}

/// The sha256 GitHub publishes for a release asset (`digest`: "sha256:..."), when the release has one.
fn digest_in(release: &serde_json::Value, name: &str) -> Option<String> {
    let a = release["assets"].as_array()?.iter().find(|a| a["name"].as_str() == Some(name))?;
    let d = a["digest"].as_str()?.strip_prefix("sha256:")?.to_lowercase();
    (d.len() == 64 && d.chars().all(|c| c.is_ascii_hexdigit())).then_some(d)
}

/// The digest for a download URL (https://github.com/<repo>/releases/download/<tag>/<name>). None for
/// older releases without one, or when GitHub can not be asked: the download then goes on without.
fn published_digest(url: &str) -> Option<String> {
    let rest = url.strip_prefix(&format!("https://github.com/{REPO}/releases/download/"))?;
    let (tag, name) = rest.split_once('/')?;
    let v: serde_json::Value = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases/tags/{tag}"))
        .set("User-Agent", "Obsydyn-updater").set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(10)).call().ok()?.into_json().ok()?;
    digest_in(&v, name)
}

fn sha256_hex(bytes: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    crate::hapcore::hex(&Sha256::digest(bytes))
}

/// Downloads the installer, telling `progress` how far it is (0 to 1), into the user's private update
/// folder. A file from before is used again only when it matches the published sha256. Returns the
/// saved file and the speed in bytes per second.
pub fn download(url: &str, progress: impl Fn(f32)) -> Result<(PathBuf, u64), String> {
    if !from_github(url) { return Err("Updates are only taken from the project's GitHub releases".into()) }
    let name = url.rsplit('/').next().unwrap_or("obsydyn-update");
    if name.is_empty() || name.contains("..") || name.contains('\\') { return Err("bad file name".into()) }
    let want = published_digest(url);
    let dir = update_dir()?;
    let file = dir.join(name);
    if let Some(w) = &want {
        if std::fs::read(&file).map(|b| &sha256_hex(&b) == w).unwrap_or(false) { progress(1.0); return Ok((file, 0)) }
    }
    let _ = std::fs::remove_file(&file);
    let started = std::time::Instant::now();
    let resp = ureq::get(url).set("User-Agent", "Obsydyn-updater").timeout(std::time::Duration::from_secs(1800)).call().map_err(|e| e.to_string())?;
    let total: usize = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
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
    if !cfg!(windows) && !bytes.starts_with(b"\x7fELF") { return Err("The download is not an AppImage".into()) }
    if let Some(w) = want { if sha256_hex(&bytes) != w { return Err("The download does not match the checksum GitHub published, so it was not installed".into()) } }
    let part = file.with_extension("part");
    let _ = std::fs::remove_file(&part);
    {
        use std::io::Write;
        let mut f = std::fs::OpenOptions::new().write(true).create_new(true).open(&part).map_err(|e| e.to_string())?;
        f.write_all(&bytes).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&part, &file).map_err(|e| e.to_string())?;
    let secs = started.elapsed().as_secs_f64().max(0.5);
    Ok((file, (bytes.len() as f64 / secs) as u64))
}

/// Puts `file` in place of `current`: copied next to it first (the same drive), then renamed over it.
/// Whatever fails, the old file stays.
fn replace_file(file: &std::path::Path, current: &std::path::Path) -> Result<(), String> {
    let staged = current.with_extension("new");
    let _ = std::fs::remove_file(&staged);
    let put = || -> std::io::Result<()> {
        std::fs::copy(file, &staged)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&staged, std::fs::Permissions::from_mode(0o755))?;
        }
        std::fs::rename(&staged, current)
    };
    put().map_err(|e| { let _ = std::fs::remove_file(&staged); e.to_string() })
}

/// Starts a downloaded installer. Windows: the installer is per user, so it runs without
/// administrator rights, silently (/S), and starts Obsydyn again (/R). Linux AppImage: the file is replaced.
pub fn apply(file: &std::path::Path) -> Result<(), String> { apply_with(file, true, true) }

/// `restart`: the installer starts Obsydyn again (/R). `note`: guard.rs copies the database and notes the update,
/// so a bad version can be left again (not for the way back itself).
pub fn apply_with(file: &std::path::Path, restart: bool, note: bool) -> Result<(), String> {
    // only a file this program downloaded into the private update folder is ever run
    let inside = update_dir().ok().and_then(|d| Some(file.canonicalize().ok()?.starts_with(d.canonicalize().ok()?))).unwrap_or(false);
    if !inside || !file.is_file() { return Err("The update file is missing".into()) }
    if note { crate::guard::before_update(file) }
    if cfg!(windows) {
        keep_installer(file);
        let mut cmd = std::process::Command::new(file);
        cmd.arg("/S");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
            // Obsydyn starts again by itself once the installer is done. The installer's own /R did not do
            // that reliably, so a hidden helper waits for the installer and then starts the new Obsydyn.
            if restart {
                if let Ok(exe) = std::env::current_exe() {
                    let line = format!("/C start \"\" /wait \"{}\" /S & start \"\" \"{}\"", file.display(), exe.display());
                    cmd = std::process::Command::new("cmd");
                    cmd.raw_arg(line).creation_flags(0x0800_0000 | 0x0000_0008);
                }
            }
        }
        return match cmd.spawn() {
            Ok(_) => Ok(()),
            // an older all-users installation can still ask for administrator rights: Windows asks
            #[cfg(windows)]
            Err(e) if e.raw_os_error() == Some(740) => run_as_admin(file, if restart { "/S /R" } else { "/S" }),
            Err(e) => Err(format!("The installer could not start: {e}")),
        };
    }
    let Some(current) = std::env::var_os("APPIMAGE").map(PathBuf::from) else {
        return Err(format!("Saved to {}. Install it the way you installed Obsydyn.", file.display()));
    };
    // fail-safe: the running version is kept next to the new one until the new one is in place (and for "go back")
    let keep = current.with_extension("previous");
    let _ = std::fs::copy(&current, &keep);
    replace_file(file, &current)?;
    let _ = std::fs::remove_file(file);
    std::process::Command::new(&current).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

// ---- going back to the previous version

/// The user's own data folder: %LOCALAPPDATA%, or ~/.local/share.
pub(crate) fn data_base() -> Option<PathBuf> {
    #[cfg(windows)]
    { std::env::var_os("LOCALAPPDATA").map(PathBuf::from) }
    #[cfg(not(windows))]
    { std::env::var_os("XDG_DATA_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/share"))) }
}

pub(crate) fn keep_dir() -> Option<PathBuf> { Some(data_base()?.join("Obsydyn").join("installers")) }

/// The version a installer file name carries: Obsydyn_0.2.0_x64-setup.exe gives 0.2.0.
pub fn version_in_name(name: &str) -> Option<String> {
    name.split(|c| c == '_' || c == ' ').find(|p| p.chars().next().is_some_and(|c| c.is_ascii_digit()) && parse(p).is_some()).map(String::from)
}

/// Every installer that is run is kept (the last three), so the next update can be undone.
fn keep_installer(file: &std::path::Path) {
    let Some(dir) = keep_dir() else { return };
    let Some(name) = file.file_name() else { return };
    if std::fs::create_dir_all(&dir).is_err() { return }
    let _ = std::fs::copy(file, dir.join(name));
    let mut all: Vec<(String, PathBuf)> = std::fs::read_dir(&dir).into_iter().flatten().flatten().filter_map(|e| Some((version_in_name(&e.file_name().to_string_lossy())?, e.path()))).collect();
    all.sort_by(|a, b| if newer(&a.0, &b.0) { std::cmp::Ordering::Less } else if newer(&b.0, &a.0) { std::cmp::Ordering::Greater } else { std::cmp::Ordering::Equal });
    for (_, p) in all.into_iter().skip(3) { let _ = std::fs::remove_file(p); }
}

/// The kept installer of exactly this version.
pub fn kept_installer(version: &str) -> Option<PathBuf> {
    let dir = keep_dir()?;
    std::fs::read_dir(&dir).ok()?.flatten().find(|e| version_in_name(&e.file_name().to_string_lossy()).as_deref() == Some(version)).map(|e| e.path())
}

/// The download address of this version's installer on the project's releases (any release, pre-releases too).
pub fn release_installer_url(version: &str) -> Result<String, String> {
    let v: serde_json::Value = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases/tags/v{version}"))
        .set("User-Agent", "Obsydyn-updater").set("Accept", "application/vnd.github+json")
        .timeout(std::time::Duration::from_secs(12)).call().map_err(|e| format!("GitHub could not be reached: {e}"))?.into_json().map_err(|e| e.to_string())?;
    v["assets"].as_array().into_iter().flatten().find(|a| asset_for_this_system(a["name"].as_str().unwrap_or_default()))
        .and_then(|a| a["browser_download_url"].as_str()).map(String::from).ok_or_else(|| "no installer for the earlier version".into())
}

#[derive(Serialize, Debug, Clone)]
pub struct Rollback {
    /// the older version, when it is known
    pub version: String,
    /// "kept": already on this PC; "github": downloaded from the project's releases
    pub source: String,
    pub file: Option<String>,
    pub url: Option<String>,
}

/// The newest kept installer that is older than `current`.
pub fn pick_kept(names: &[String], current: &str) -> Option<String> {
    names.iter().filter_map(|n| version_in_name(n).map(|v| (v, n))).filter(|(v, _)| newer(current, v)).fold(None::<(String, &String)>, |best, c| match best { Some(b) if !newer(&c.0, &b.0) => Some(b), _ => Some(c) }).map(|(_, n)| n.clone())
}

pub fn rollback_info() -> Result<Option<Rollback>, String> {
    if !cfg!(windows) {
        let prev = std::env::var_os("APPIMAGE").map(|c| PathBuf::from(c).with_extension("previous")).filter(|p| p.is_file());
        return Ok(prev.map(|p| Rollback { version: String::new(), source: "kept".into(), file: Some(p.display().to_string()), url: None }));
    }
    if let Some(dir) = keep_dir() {
        let names: Vec<String> = std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.file_name().to_string_lossy().to_string()).collect();
        if let Some(n) = pick_kept(&names, VERSION) {
            return Ok(Some(Rollback { version: version_in_name(&n).unwrap_or_default(), source: "kept".into(), file: Some(dir.join(&n).display().to_string()), url: None }));
        }
    }
    // nothing kept (this PC did not install the older one through Obsydyn): the project's own releases
    let list: serde_json::Value = ureq::get(&format!("https://api.github.com/repos/{REPO}/releases?per_page=30")).set("User-Agent", "Obsydyn-updater").timeout(std::time::Duration::from_secs(12)).call().map_err(|e| format!("GitHub could not be reached: {e}"))?.into_json().map_err(|e| e.to_string())?;
    let mut best: Option<Rollback> = None;
    for r in list.as_array().into_iter().flatten() {
        if r["draft"].as_bool().unwrap_or(false) || r["prerelease"].as_bool().unwrap_or(false) { continue }
        let v = r["tag_name"].as_str().unwrap_or_default().trim_start_matches('v').to_string();
        if !newer(VERSION, &v) || best.as_ref().is_some_and(|b| !newer(&v, &b.version)) { continue }
        let url = r["assets"].as_array().into_iter().flatten().find(|a| asset_for_this_system(a["name"].as_str().unwrap_or_default())).and_then(|a| a["browser_download_url"].as_str()).map(String::from);
        if url.is_some() { best = Some(Rollback { version: v, source: "github".into(), file: None, url }) }
    }
    Ok(best)
}

/// Installs the older version found by `rollback_info`.
pub fn rollback_apply(r: &Rollback) -> Result<(), String> {
    if r.source == "github" { return install(r.url.as_deref().unwrap_or_default(), |_| {}) }
    let file = PathBuf::from(r.file.clone().ok_or("No file")?);
    if cfg!(windows) {
        if keep_dir().is_none_or(|d| !file.starts_with(d)) || !file.is_file() { return Err("The saved installer is missing".into()) }
        let dir = update_dir()?;
        let to = dir.join(file.file_name().ok_or("bad name")?);
        std::fs::copy(&file, &to).map_err(|e| e.to_string())?;
        return apply(&to);
    }
    let current = std::env::var_os("APPIMAGE").map(PathBuf::from).ok_or("Not running as an AppImage")?;
    if file != current.with_extension("previous") || !file.is_file() { return Err("The saved copy is missing".into()) }
    // swap: the newer one is kept as the previous, so going back can be undone
    let tmp = current.with_extension("swap");
    std::fs::copy(&current, &tmp).map_err(|e| e.to_string())?;
    std::fs::rename(&file, &current).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &file).map_err(|e| e.to_string())?;
    std::process::Command::new(&current).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Windows: the installer of a downloaded update starts a few seconds after Obsydyn has closed, silently and
/// without starting Obsydyn again. Elsewhere nothing happens (the update is installed while Obsydyn is open).
pub fn apply_after_exit(file: &std::path::Path) -> Result<(), String> {
    let inside = update_dir().ok().and_then(|d| Some(file.canonicalize().ok()?.starts_with(d.canonicalize().ok()?))).unwrap_or(false);
    if !inside || !file.is_file() { return Err("The update file is missing".into()) }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        crate::guard::before_update(file);
        keep_installer(file);
        let line = format!("/C ping -n 4 127.0.0.1 >nul & \"{}\" /S", file.display());
        return std::process::Command::new("cmd").raw_arg(line).creation_flags(0x0800_0000 | 0x0000_0008).spawn().map(|_| ()).map_err(|e| e.to_string());
    }
    #[allow(unreachable_code)]
    Ok(())
}

/// Downloads and starts the installer in one go.
pub fn install(url: &str, progress: impl Fn(f32)) -> Result<(), String> {
    if obsydyn_core::host::in_flatpak() { progress(1.0); return flatpak_update() }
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
    fn the_running_flatpak_build_is_read() {
        assert_eq!(running_build("[Application]\nname=dev.obsydyn.app\n\n[Instance]\ninstance-id=1\napp-commit=abc123\nruntime-commit=def\n").as_deref(), Some("abc123"));
        assert_eq!(running_build("[Instance]\n"), None);
    }

    #[test]
    fn a_flatpak_update_that_did_nothing_is_not_called_done() {
        let c = |x: &str| Some(x.to_string());
        assert_eq!(flatpak_result(&c("a"), &c("b"), &c("b")), After::Done);
        assert_eq!(flatpak_result(&c("a"), &c("a"), &c("a")), After::NotThereYet);
        assert_eq!(flatpak_result(&c("a"), &c("a"), &None), After::OtherSource, "installed from a file");
    }

    #[test]
    fn a_copy_for_the_whole_system_never_waits_for_a_password() {
        assert_eq!(flatpak_step("--system", After::Done, true), Step::Restart);
        assert_eq!(flatpak_step("--system", After::OtherSource, true), Step::OwnCopy);
        assert_eq!(flatpak_step("--system", After::NotThereYet, false), Step::OwnCopy);
        assert_eq!(flatpak_step("--system", After::NotThereYet, true), Step::NotThereYet);
        assert_eq!(flatpak_step("--user", After::NotThereYet, false), Step::NotThereYet);
        assert_eq!(flatpak_step("--user", After::OtherSource, true), Step::OwnCopy);
    }

    #[test]
    fn a_lite_file_is_never_this_program() {
        for n in ["Obsydyn-Lite_1.0.0_x64-installer.exe", "Obsydyn.Lite_1.0.0_x64-setup.exe", "Obsydyn-Lite_1.0.0_x86_64.AppImage", "Obsydyn Lite_1.0.0.flatpak"] {
            assert!(!asset_for_this_system(n), "{n}");
        }
        // what Lite's release files are called must also be safe for beta 27, whose updater only looks at the ending
        for n in ["Obsydyn-Lite_1.0.0_x64-installer.exe", "Obsydyn-Lite_1.0.0_x86_64.AppImage.tar.gz", "Obsydyn-Lite_1.0.0.lite-flatpak", "Obsydyn-Lite_1.0.0_amd64.deb", "Obsydyn-Lite_1.0.0_x86_64.rpm"] {
            let n = n.to_lowercase();
            assert!(!n.ends_with("-setup.exe") && !n.ends_with(".appimage") && !n.ends_with(".flatpak"), "{n}");
        }
    }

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
    fn notes_after_an_update_cover_every_version_in_between() {
        let all = vec![("0.2.0-beta.21".into(), "**21**".into()), ("0.2.0-beta.23".into(), "**23**".into()), ("0.2.0-beta.22".into(), "**22**".into()), ("0.2.0-beta.25".into(), "**25**".into()), ("0.2.0-beta.24".into(), "**24**".into())];
        assert_eq!(between("0.2.0-beta.21", "0.2.0-beta.24", all), "**24**\n\n**23**\n\n**22**");
    }

    #[test]
    fn skipped_versions_bring_their_notes() {
        let mut b = Release { version: "9.0.0-beta.3".into(), prerelease: true, notes: "**C**".into(), page: String::new(), download: None, size: 0, versions: Vec::new() };
        combine(&mut b, vec![("9.0.0-beta.1".into(), "**A**".into()), ("9.0.0-beta.3".into(), "**C**".into()), ("9.0.0-beta.2".into(), "**B**".into()), ("9.0.0-beta.4".into(), "**D**".into())]);
        assert_eq!(b.versions, ["9.0.0-beta.3", "9.0.0-beta.2", "9.0.0-beta.1"]);
        assert_eq!(b.notes, "**C**\n\n**B**\n\n**A**");
    }

    #[test]
    fn channels_choose_releases() {
        assert!(channel_allows("stable", "0.3.0", false));
        assert!(!channel_allows("stable", "0.3.0-beta.1", true));
        assert!(channel_allows("beta", "0.3.0-beta.1", true));
        assert!(!channel_allows("beta", "0.3.0-nightly.20261214", true));
        assert!(channel_allows("nightly", "0.3.0-nightly.20261214", true));
        assert!(newer("0.3.0-nightly.20261215", "0.3.0-nightly.20261214"));
    }

    #[test]
    fn a_version_that_stopped_responding_is_skipped_until_a_newer_one_is_out() {
        let list: Vec<(String, bool)> = vec![("0.2.0-beta.28".into(), true), ("0.2.0-beta.27.1".into(), true), ("0.2.0-beta.26".into(), true)];
        let bad = vec!["0.2.0-beta.28".to_string()];
        // 28 is bad: from 27.1 nothing is offered, from 26 the good 27.1 is
        assert_eq!(newest_eligible(&list, "beta", "0.2.0-beta.27.1", &bad), None);
        assert_eq!(newest_eligible(&list, "beta", "0.2.0-beta.26", &bad).as_deref(), Some("0.2.0-beta.27.1"));
        // a newer release than the bad one is offered again
        let mut next = list.clone();
        next.push(("0.2.0-beta.28.1".into(), true));
        assert_eq!(newest_eligible(&next, "beta", "0.2.0-beta.27.1", &bad).as_deref(), Some("0.2.0-beta.28.1"));
        assert_eq!(newest_eligible(&list, "beta", "0.2.0-beta.27.1", &[]).as_deref(), Some("0.2.0-beta.28"));
    }

    #[test]
    fn a_newer_prerelease_is_offered_on_the_beta_channel_only() {
        let list: Vec<(String, bool)> = vec![("0.2.0-beta.28".into(), true), ("0.1.9".into(), false)];
        assert_eq!(newest_eligible(&list, "beta", "0.1.9", &[]).as_deref(), Some("0.2.0-beta.28"));
        assert_eq!(newest_eligible(&list, "stable", "0.1.8", &[]).as_deref(), Some("0.1.9"));
        assert_eq!(newest_eligible(&list, "stable", "0.1.9", &[]), None);
    }

    #[test]
    fn rollback_picks_the_newest_older_installer() {
        let names: Vec<String> = ["Obsydyn_0.1.0_x64-setup.exe", "Obsydyn_0.2.0_x64-setup.exe", "Obsydyn_0.3.0_x64-setup.exe", "junk.txt"].iter().map(|s| s.to_string()).collect();
        assert_eq!(pick_kept(&names, "0.3.0").as_deref(), Some("Obsydyn_0.2.0_x64-setup.exe"));
        assert_eq!(pick_kept(&names, "0.1.0"), None);
        assert_eq!(version_in_name("Obsydyn_0.2.0-beta.1_x64-setup.exe").as_deref(), Some("0.2.0-beta.1"));
    }

    #[test]
    fn the_published_checksum_is_read_from_the_release() {
        let r = serde_json::json!({ "assets": [
            { "name": "a.AppImage", "digest": format!("sha256:{}", "AB".repeat(32)) },
            { "name": "b.AppImage" },
            { "name": "c.AppImage", "digest": "sha1:abc" },
        ]});
        assert_eq!(digest_in(&r, "a.AppImage").as_deref(), Some("ab".repeat(32).as_str()));
        assert_eq!(digest_in(&r, "b.AppImage"), None);
        assert_eq!(digest_in(&r, "c.AppImage"), None);
        assert_eq!(digest_in(&r, "missing"), None);
        assert_eq!(sha256_hex(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn a_new_file_replaces_the_old_one_next_to_it_and_a_failure_keeps_the_old() {
        let t = tempfile::tempdir().unwrap();
        let (new, cur) = (t.path().join("new.bin"), t.path().join("Obsydyn.AppImage"));
        std::fs::write(&new, "new").unwrap();
        std::fs::write(&cur, "old").unwrap();
        replace_file(&new, &cur).unwrap();
        assert_eq!(std::fs::read_to_string(&cur).unwrap(), "new");
        assert!(!t.path().join("Obsydyn.new").exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&cur).unwrap().permissions().mode() & 0o111, 0o111);
        }
        // the source is gone: nothing changes, nothing is left behind
        assert!(replace_file(&t.path().join("missing"), &cur).is_err());
        assert_eq!(std::fs::read_to_string(&cur).unwrap(), "new");
        assert!(!t.path().join("Obsydyn.new").exists());
    }

    #[test]
    fn the_update_folder_is_private() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path().join("a").join("update");
        private_dir(&d).unwrap();
        private_dir(&d).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(&d).unwrap().permissions().mode() & 0o777, 0o700);
            // a link in its place is refused
            let l = t.path().join("link");
            std::os::unix::fs::symlink(&d, &l).unwrap();
            assert!(private_dir(&l).is_err());
        }
    }

    #[test]
    fn only_this_projects_github_downloads_are_installed() {
        assert!(from_github(&format!("https://github.com/{REPO}/releases/download/v0.2.0/Obsydyn_0.2.0_x64-setup.exe")));
        assert!(!from_github("https://example.com/Obsydyn_0.2.0_x64-setup.exe"));
        assert!(install("https://example.com/x.exe", |_| {}).is_err());
    }
}
