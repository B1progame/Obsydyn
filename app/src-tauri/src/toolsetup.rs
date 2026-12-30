//! Settings, Extras: the tools Obsydyn really uses, what is missing, and a calm way to fetch the ones that
//! can be fetched without administrator rights. Nothing is downloaded unless a person said yes.
//!
//! Fetched here (per user, no root, the system stays as it is): umu-launcher (the official zipapp, run with the
//! system's python3), GE-Proton (into umu's compatibility folder) and yt-dlp. Everything comes over https from
//! the project's fixed GitHub repositories, is checked against the checksum the release publishes, is unpacked
//! with every path and link checked, and is put in place only when it is complete. MangoHud, gamescope,
//! GameMode, winetricks and the screen recorder belong to the system: they are only detected, with the steps.
//! Inside the Flatpak the tools are looked for on the host (`flatpak-spawn --host`); the files this module
//! writes live under the real home folder, which the host sees at the same path.

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use tauri::Emitter;

const UMU_REPO: &str = "Open-Wine-Components/umu-launcher";
const GE_REPO: &str = "GloriousEggroll/proton-ge-custom";
const YT_REPO: &str = "yt-dlp/yt-dlp";

/// What one tool is, as facts. The words for people live in the interface (`toolsui.ts`).
#[derive(Serialize, Clone, Debug, Default)]
pub struct Tool {
    pub id: &'static str,
    /// "ready", "missing" or "update"
    pub state: &'static str,
    /// "system", "own" (fetched by Obsydyn), or "" when missing
    pub source: &'static str,
    pub version: String,
    /// the newest release, once asked (empty before)
    pub latest: String,
    /// download size in bytes (an estimate until the release was asked)
    pub size: u64,
    pub size_approx: bool,
    pub installable: bool,
    pub removable: bool,
    /// why it can not be fetched here: "python3", "system", ""
    pub blocker: &'static str,
    /// the installer asks Windows for administrator rights (the drivers)
    pub admin: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct PlanItem { pub id: String, pub version: String, pub size: u64, pub admin: bool }

#[derive(Serialize, Clone, Debug, Default)]
pub struct Job {
    pub active: bool,
    /// the tool being fetched now
    pub id: String,
    /// "download", "verify", "unpack" or "place"
    pub phase: String,
    pub fraction: f32,
    /// tools still waiting behind this one
    pub left: Vec<String>,
    pub done: Vec<String>,
    /// tools that could not be fetched, each with its reason
    pub failed: Vec<(String, String)>,
    pub error: String,
    pub cancelled: bool,
}

static JOB: LazyLock<Mutex<Job>> = LazyLock::new(Default::default);
static CANCEL: AtomicBool = AtomicBool::new(false);
/// "No" to the question at a game start: not asked again until the app is restarted or something was fetched.
static DECLINED: AtomicBool = AtomicBool::new(false);

pub fn declined() -> bool { DECLINED.load(Ordering::Relaxed) }

fn fail<T>(m: impl Into<String>) -> Result<T, String> { Err(m.into()) }
fn e2s(e: impl std::fmt::Display) -> String { e.to_string() }

// ---------------------------------------------------------------- where things go

fn home() -> Option<PathBuf> { std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from) }

/// Obsydyn's own tools folder. Linux: ~/.local/share/obsydyn/tools (the real home, also inside the Flatpak, so
/// the host sees the same path). Windows: %LOCALAPPDATA%\Obsydyn\tools.
pub fn tools_root() -> Option<PathBuf> {
    #[cfg(windows)]
    { std::env::var_os("LOCALAPPDATA").map(|b| PathBuf::from(b).join("Obsydyn").join("tools")) }
    #[cfg(not(windows))]
    { Some(home()?.join(".local/share/obsydyn/tools")) }
}

/// umu's compatibility folder, where GE-Proton goes (`proton::protons` already looks there).
fn ge_parent() -> Option<PathBuf> { Some(home()?.join(".local/share/umu/compatibilitytools")) }

/// A tool Obsydyn fetched itself, by the name of its program.
pub fn own_path(name: &str) -> Option<PathBuf> {
    if name != "umu-run" { return None }
    let p = tools_root()?.join("umu").join("umu-run");
    p.is_file().then_some(p)
}

// ---------------------------------------------------------------- what Obsydyn installed itself

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
struct Record { items: Vec<Rec> }
#[derive(Serialize, Deserialize, Clone, Debug)]
struct Rec { id: String, version: String, path: String }

fn record_file() -> Option<PathBuf> { Some(tools_root()?.join("installed.json")) }
fn load_record() -> Record {
    record_file().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}
fn save_record(r: &Record) -> Result<(), String> {
    let f = record_file().ok_or("no folder")?;
    crate::update::private_dir(f.parent().ok_or("no folder")?)?;
    let part = f.with_extension("part");
    std::fs::write(&part, serde_json::to_vec_pretty(r).map_err(e2s)?).map_err(e2s)?;
    std::fs::rename(&part, &f).map_err(e2s)
}
fn remember(id: &str, version: &str, path: &Path) -> Result<(), String> {
    let mut r = load_record();
    // an older GE-Proton stays on disk after an update: its record stays too, so it can still be removed
    r.items.retain(|i| i.id != id || (id == "ge-proton" && Path::new(&i.path) != path && Path::new(&i.path).exists()));
    r.items.push(Rec { id: id.into(), version: version.into(), path: path.to_string_lossy().into() });
    save_record(&r)
}

// ---------------------------------------------------------------- versions

/// The numbers in a version name, to compare: "GE-Proton10-3" is [10, 3], "1.4.4" is [1, 4, 4].
pub fn nums(s: &str) -> Vec<u32> { s.split(|c: char| !c.is_ascii_digit()).filter_map(|x| x.parse().ok()).collect() }
pub fn newer(latest: &str, have: &str) -> bool {
    let (mut a, mut b) = (nums(latest), nums(have));
    // "1.5.230.0" is the same version as "1.5.230"
    let n = a.len().max(b.len());
    a.resize(n, 0);
    b.resize(n, 0);
    a > b
}

// ---------------------------------------------------------------- what is on this PC

#[cfg(not(windows))]
fn on_path_flag(name: &str) -> bool { crate::proton::on_path(name).is_some() }

/// A program of the host (inside the Flatpak this asks the host).
#[cfg(not(windows))]
fn host_has(name: &str) -> bool { on_path_flag(name) }

#[cfg(not(windows))]
fn mangohud_present() -> bool {
    on_path_flag("mangohud") || Path::new("/usr/lib/mangohud").exists() || Path::new("/usr/lib64/mangohud").exists()
}

/// The newest record of a tool (only GE-Proton can have several).
fn rec_of(id: &str) -> Option<Rec> { load_record().items.into_iter().filter(|i| i.id == id).max_by_key(|i| (Path::new(&i.path).exists(), nums(&i.version))) }

pub(crate) fn base(id: &'static str, size: u64) -> Tool { Tool { id, state: "missing", size, size_approx: true, ..Default::default() } }

/// The tools of this system and their state, from what is on disk. No network.
pub fn local(app_dir: &Path) -> Vec<Tool> {
    let mut v = Vec::new();
    #[cfg(not(windows))]
    {
        // umu-launcher: the system's (Bazzite ships it) or the one Obsydyn fetched
        let mut t = base("umu", 430_080);
        let python = host_has("python3");
        t.installable = python;
        t.blocker = if python { "" } else { "python3" };
        if let Some(p) = crate::proton::on_path("umu-run") {
            let mine = own_path("umu-run").is_some_and(|o| o == p);
            t.state = "ready";
            t.source = if mine { "own" } else { "system" };
            if mine { t.version = rec_of("umu").map(|r| r.version).unwrap_or_default(); t.removable = true }
        }
        v.push(t);
        // a Proton with the fixes games need: GE-Proton
        let mut t = base("ge-proton", 600_000_000);
        t.installable = true;
        let roots = crate::sources::steam_roots();
        let best = crate::proton::protons(&roots).into_iter().filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("GE-Proton"))).max_by_key(|p| nums(&p.file_name().unwrap_or_default().to_string_lossy()));
        if let Some(p) = best {
            let name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
            let mine = load_record().items.iter().any(|r| r.id == "ge-proton" && Path::new(&r.path) == p);
            t.state = "ready";
            t.source = if mine { "own" } else { "system" };
            t.version = name;
            t.removable = mine;
        }
        v.push(t);
        // used only when present: detected, never installed from here
        for (id, present) in [("mangohud", mangohud_present()), ("gamescope", on_path_flag("gamescope")), ("gamemode", on_path_flag("gamemoderun")), ("recorder", false)] {
            let mut t = base(id, 0);
            t.size_approx = false;
            t.blocker = "system";
            if present { t.state = "ready"; t.source = "system" }
            if id == "recorder" {
                if on_path_flag("gpu-screen-recorder") { t.state = "ready"; t.source = "system" }
                // asked from Flatpak itself: its data folder appears only after a first run and stays after removal
                else if crate::extrasx::flatpak_installed(crate::extrasx::RECORDER_FLATPAK, false) { t.state = "ready"; t.source = "flatpak" }
            }
            v.push(t);
        }
    }
    // Windows components. umu-launcher brings its own winetricks (`umu-run winetricks`), so nothing has to be
    // installed for games Obsydyn starts; the system's winetricks is used for plain Wine. protontricks is for Steam games.
    #[cfg(not(windows))]
    {
        let mut t = base("winetricks", 0);
        t.size_approx = false;
        t.blocker = "system";
        if on_path_flag("winetricks") { t.state = "ready"; t.source = "system" }
        else if crate::proton::on_path("umu-run").is_some() { t.state = "ready"; t.source = "umu" }
        v.push(t);
        let mut t = base("protontricks", 20_000_000);
        t.blocker = if crate::tricks::flatpak_present() { "" } else { "flatpak" };
        t.installable = false;
        match crate::tricks::find_protontricks() {
            Some(crate::tricks::Pt::Native(_)) => { t.state = "ready"; t.source = "system" }
            Some(crate::tricks::Pt::Flatpak) => { t.state = "ready"; t.source = "flatpak" }
            None => {}
        }
        v.push(t);
    }
    // yt-dlp: trailers from YouTube, on both systems
    let mut t = base("ytdlp", if cfg!(windows) { 18_000_000 } else { 36_000_000 });
    t.installable = true;
    if let Some(p) = crate::ytdlp::find(app_dir) {
        let mine = p.starts_with(app_dir);
        t.state = "ready";
        t.source = if mine { "own" } else { "system" };
        if mine { t.version = rec_of("ytdlp").map(|r| r.version).unwrap_or_default(); t.removable = true }
    }
    v.push(t);
    // Whisper, speech typing (dictate.rs): the program with the small model, and the better model as its own line
    if let Some(engine) = crate::dictate::engine_file() {
        let there = crate::dictate::engine_there();
        for (id, model, ready) in [("whisper", crate::dictate::BASE, crate::dictate::ready_here()), ("whisper-small", crate::dictate::SMALL, there && crate::dictate::model_there(&crate::dictate::SMALL))] {
            let mut t = base(id, if there { 0 } else { engine.size } + model.size);
            t.size_approx = false;
            t.installable = true;
            if ready { t.state = "ready"; t.source = "own"; t.version = crate::dictate::VERSION.into(); t.removable = rec_of(id).is_some() }
            v.push(t);
        }
    }
    if let Some(r) = v.iter_mut().find(|t| t.id == "recorder") { crate::extrasx::refine_recorder(r) }
    crate::extrasx::add_local(&mut v);
    v
}

// ---------------------------------------------------------------- GitHub releases

#[derive(Clone, Debug)]
pub struct Asset { pub name: String, pub size: u64, pub digest: Option<String> }
#[derive(Clone, Debug)]
pub struct Release { pub tag: String, pub assets: Vec<Asset> }

pub fn parse_release(v: &serde_json::Value) -> Option<Release> {
    let tag = v["tag_name"].as_str()?.to_string();
    if !safe_name(&tag) { return None }
    let assets = v["assets"].as_array()?.iter().filter_map(|a| {
        let digest = a["digest"].as_str().and_then(|d| d.strip_prefix("sha256:")).map(str::to_lowercase).filter(|d| d.len() == 64 && d.chars().all(|c| c.is_ascii_hexdigit()));
        Some(Asset { name: a["name"].as_str()?.to_string(), size: a["size"].as_u64().unwrap_or(0), digest })
    }).collect();
    Some(Release { tag, assets })
}

/// A tag or file name that is safe in a URL and a path: letters, digits, dot, dash, underscore.
pub fn safe_name(s: &str) -> bool {
    !s.is_empty() && s.len() < 120 && s != "." && !s.contains("..") && s.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
}

/// The one address a file of a release is fetched from. Only the three fixed repositories.
pub fn asset_url(repo: &str, tag: &str, name: &str) -> Result<String, String> {
    if ![UMU_REPO, GE_REPO, YT_REPO, crate::extrasx::VIGEM_REPO, crate::extrasx::HID_REPO].contains(&repo) || !safe_name(tag) || !safe_name(name) { return fail("Not an address Obsydyn downloads from") }
    Ok(format!("https://github.com/{repo}/releases/download/{tag}/{name}"))
}

/// The host of an https address, or None for anything else (no port, no login in it).
pub fn https_host(url: &str) -> Option<&str> {
    let rest = url.strip_prefix("https://")?;
    let host = rest.split(['/', '?', '#']).next()?;
    (!host.is_empty() && !host.contains(['@', ':', '\\', ' '])).then_some(host)
}

/// GitHub and the places it serves release files from.
pub fn github_host(host: &str) -> bool {
    host == "github.com" || host == "api.github.com" || host == "githubusercontent.com" || host.ends_with(".githubusercontent.com")
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().redirects(0).timeout_connect(std::time::Duration::from_secs(12)).timeout_read(std::time::Duration::from_secs(40)).user_agent("Obsydyn-tools").build()
}

/// Hugging Face and the places it serves model files from (only for the pinned Whisper models).
pub fn model_host(host: &str) -> bool { host == "huggingface.co" || host.ends_with(".huggingface.co") || host.ends_with(".hf.co") }

/// GET with the redirects followed by hand: every step stays on https and on GitHub's own hosts, or, for an
/// address at Hugging Face, on Hugging Face's.
fn get(url: &str) -> Result<ureq::Response, String> {
    let mut url = url.to_string();
    let allowed: fn(&str) -> bool = if https_host(&url) == Some("huggingface.co") { model_host } else { github_host };
    for _ in 0..6 {
        if !https_host(&url).is_some_and(allowed) { return fail("Not an address Obsydyn downloads from") }
        match agent().get(&url).set("Accept", "application/octet-stream, application/vnd.github+json").call() {
            Ok(r) if (301..=308).contains(&r.status()) && r.status() != 304 => {
                let loc = r.header("Location").ok_or("The redirect has no address")?;
                url = if loc.starts_with("https://") { loc.to_string() } else if loc.starts_with('/') { format!("https://{}{}", https_host(&url).unwrap_or(""), loc) } else { return fail("Not an address Obsydyn downloads from") };
            }
            Ok(r) => return Ok(r),
            Err(ureq::Error::Status(403 | 429, _)) => return fail("GitHub is busy right now. Try again in a few minutes."),
            Err(ureq::Error::Status(c, _)) => return fail(format!("The download server answered {c}")),
            Err(e) => return fail(format!("No connection to GitHub ({})", e.kind())),
        }
    }
    fail("Too many redirects")
}

static CACHE: LazyLock<Mutex<std::collections::HashMap<String, (std::time::Instant, Release)>>> = LazyLock::new(Default::default);

fn latest(repo: &str) -> Result<Release, String> {
    if let Some((at, r)) = CACHE.lock().map_err(e2s)?.get(repo) { if at.elapsed().as_secs() < 600 { return Ok(r.clone()) } }
    let v: serde_json::Value = get(&format!("https://api.github.com/repos/{repo}/releases/latest"))?.into_json().map_err(e2s)?;
    let r = parse_release(&v).ok_or("GitHub's answer was not understood")?;
    CACHE.lock().map_err(e2s)?.insert(repo.into(), (std::time::Instant::now(), r.clone()));
    Ok(r)
}

fn arch() -> &'static str { if cfg!(target_arch = "aarch64") { "aarch64" } else { "x86_64" } }

#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { Umu, Ge, Yt, Vigem, Hid }

fn kind_of(id: &str) -> Option<Kind> { match id { "umu" => Some(Kind::Umu), "ge-proton" => Some(Kind::Ge), "ytdlp" => Some(Kind::Yt), "vigembus" => Some(Kind::Vigem), "hidhide" => Some(Kind::Hid), _ => None } }
fn repo_of(k: Kind) -> &'static str { match k { Kind::Umu => UMU_REPO, Kind::Ge => GE_REPO, Kind::Yt => YT_REPO, Kind::Vigem => crate::extrasx::VIGEM_REPO, Kind::Hid => crate::extrasx::HID_REPO } }

/// The release file for a tool on this system, and the file with its published checksum (when there is one).
fn wanted(k: Kind, tag: &str) -> (String, Option<String>) {
    match k {
        Kind::Umu => (format!("umu-launcher-{tag}-zipapp.tar"), None),
        Kind::Ge => (format!("{tag}-{}.tar.gz", arch()), Some(format!("{tag}-{}.sha512sum", arch()))),
        Kind::Vigem | Kind::Hid => (String::new(), None),
        Kind::Yt => (if cfg!(windows) { "yt-dlp.exe".into() } else if cfg!(target_arch = "aarch64") { "yt-dlp_linux_aarch64".into() } else { "yt-dlp_linux".into() }, None),
    }
}

/// The file of a release for a tool: the fixed names, or the installer picked from the release's own files.
fn file_for(k: Kind, id: &str, rel: &Release) -> (String, Option<String>) {
    if matches!(k, Kind::Vigem | Kind::Hid) {
        let names: Vec<&str> = rel.assets.iter().map(|a| a.name.as_str()).collect();
        return (crate::extrasx::pick_installer(&names, id, cfg!(target_arch = "aarch64")).unwrap_or_default(), None);
    }
    wanted(k, &rel.tag)
}

/// The same list with the newest releases (network): states become "update", sizes exact.
pub fn check(app_dir: &Path) -> Vec<Tool> {
    let mut v = local(app_dir);
    for t in v.iter_mut() {
        let Some(k) = kind_of(t.id) else { continue };
        let Ok(rel) = latest(repo_of(k)) else { continue };
        let (name, _) = file_for(k, t.id, &rel);
        if let Some(a) = rel.assets.iter().find(|a| a.name == name) { t.size = a.size; t.size_approx = false }
        t.latest = rel.tag.clone();
        // only a tool Obsydyn fetched itself, or a GE-Proton, is offered an update: the system's own stay the system's
        if t.state == "ready" && !t.version.is_empty() && (t.source == "own" || t.id == "ge-proton" || t.admin) && newer(&rel.tag, &t.version) { t.state = "update" }
    }
    v
}

pub fn plan(app_dir: &Path, ids: &[String]) -> Result<Vec<PlanItem>, String> {
    let mut out = Vec::new();
    for t in check(app_dir) {
        if !ids.iter().any(|i| i == t.id) || !t.installable { continue }
        let github = kind_of(t.id).is_some();
        // asked once more for the reason: no connection, or GitHub's rate limit
        if let Some(k) = kind_of(t.id).filter(|_| t.latest.is_empty()) { return latest(repo_of(k)).and_then(|_| fail("GitHub could not be reached, so the size is not known yet.")) }
        let pinned = t.id.starts_with("whisper");
        out.push(PlanItem { id: t.id.into(), version: if github { t.latest } else if pinned { crate::dictate::VERSION.into() } else { "Flathub".into() }, size: if github || pinned { t.size } else { 0 }, admin: t.admin });
    }
    Ok(out)
}

// ---------------------------------------------------------------- download with a checksum

struct Progress<'a> { report: &'a dyn Fn(&str, f32) }

/// Saves `url` into `dest` (a file that does not exist yet), counting up to `max` bytes, checking the sha256
/// and sha512 that were published. Stops at once when cancelled.
fn download(url: &str, dest: &Path, max: u64, sha256: Option<&str>, sha512: Option<&str>, p: &Progress) -> Result<u64, String> {
    use sha2::{Digest, Sha256, Sha512};
    let resp = get(url)?;
    let total: u64 = resp.header("Content-Length").and_then(|v| v.parse().ok()).unwrap_or(0);
    if total > max { return fail("The file is bigger than expected, so it was not downloaded") }
    let mut reader = resp.into_reader().take(max + 1);
    let mut out = std::fs::OpenOptions::new().write(true).create_new(true).open(dest).map_err(e2s)?;
    let (mut h256, mut h512) = (Sha256::new(), Sha512::new());
    let mut buf = vec![0u8; 128 * 1024];
    let mut got = 0u64;
    let mut last = 0.0f32;
    loop {
        if CANCEL.load(Ordering::Relaxed) { return fail("Cancelled") }
        let n = reader.read(&mut buf).map_err(|e| format!("The download was interrupted ({e})"))?;
        if n == 0 { break }
        got += n as u64;
        if got > max { return fail("The file is bigger than expected, so it was not saved") }
        h256.update(&buf[..n]);
        h512.update(&buf[..n]);
        out.write_all(&buf[..n]).map_err(|e| format!("Could not save the file ({e})"))?;
        if total > 0 { let f = got as f32 / total as f32; if f - last >= 0.005 { last = f; (p.report)("download", f) } }
    }
    out.flush().map_err(e2s)?;
    if got == 0 || (total > 0 && got != total) { return fail("The download is incomplete") }
    (p.report)("verify", 0.0);
    if let Some(w) = sha256 { if crate::hapcore::hex(&h256.finalize()) != w { return fail(if url.contains("huggingface.co") { "The download does not match the published checksum, so it was not installed" } else { "The download does not match the checksum GitHub published, so it was not installed" }) } }
    if let Some(w) = sha512 { if crate::hapcore::hex(&h512.finalize()) != w { return fail("The download does not match the published checksum, so it was not installed") } }
    Ok(got)
}

/// The sha512 in a `.sha512sum` file for `name`.
pub fn sha512_for(text: &str, name: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let (h, n) = l.split_once(char::is_whitespace)?;
        (n.trim().trim_start_matches('*') == name && h.len() == 128 && h.chars().all(|c| c.is_ascii_hexdigit())).then(|| h.to_lowercase())
    })
}

// ---------------------------------------------------------------- unpacking a tar safely

/// A path inside the archive, made relative: no `..`, no root, no drive.
pub fn clean_rel(p: &Path) -> Result<PathBuf, String> {
    let mut out = PathBuf::new();
    for c in p.components() {
        match c { Component::Normal(s) => out.push(s), Component::CurDir => {}, _ => return fail("The archive holds a path outside its folder") }
    }
    if out.as_os_str().is_empty() { return fail("The archive holds an empty path") }
    Ok(out)
}

/// Whether a link at `link_rel` (inside the archive) pointing at `target` stays inside the archive's folder.
pub fn link_inside(link_rel: &Path, target: &Path) -> bool {
    if target.has_root() || target.is_absolute() || target.as_os_str().is_empty() { return false }
    let mut depth = link_rel.parent().map_or(0, |p| p.components().count() as i64);
    for c in target.components() {
        match c {
            Component::Normal(_) => depth += 1,
            Component::ParentDir => { depth -= 1; if depth < 0 { return false } }
            Component::CurDir => {}
            _ => return false,
        }
    }
    true
}

/// Creates the folders above `rel` one by one, refusing a link or a file where a folder should be.
fn make_parents(root: &Path, rel: &Path) -> Result<PathBuf, String> {
    let mut cur = root.to_path_buf();
    for c in rel.parent().into_iter().flat_map(|p| p.components()) {
        cur.push(c);
        match std::fs::symlink_metadata(&cur) {
            Ok(m) if m.is_dir() && !m.file_type().is_symlink() => {}
            Ok(_) => return fail("The archive wants to write through a link"),
            Err(_) => std::fs::create_dir(&cur).map_err(e2s)?,
        }
    }
    Ok(root.join(rel))
}

struct Count<R> { inner: R, n: Arc<AtomicU64> }
impl<R: Read> Read for Count<R> {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> { let k = self.inner.read(b)?; self.n.fetch_add(k as u64, Ordering::Relaxed); Ok(k) }
}

/// Unpacks a tar into the empty folder `root`. Files, folders and links inside the folder only; nothing is
/// overwritten; at most `max_bytes` and 300 000 entries. `seen` counts the compressed bytes read, for progress.
pub fn unpack_tar<R: Read>(reader: R, root: &Path, max_bytes: u64, cancel: &AtomicBool, mut tick: impl FnMut()) -> Result<(), String> {
    let mut ar = tar::Archive::new(reader);
    let mut bytes = 0u64;
    let mut count = 0u32;
    for entry in ar.entries().map_err(|e| format!("The archive is damaged ({e})"))? {
        let mut entry = entry.map_err(|e| format!("The archive is damaged ({e})"))?;
        if cancel.load(Ordering::Relaxed) { return fail("Cancelled") }
        count += 1;
        if count > 300_000 { return fail("The archive holds too many files") }
        tick();
        use tar::EntryType as T;
        let kind = entry.header().entry_type();
        if matches!(kind, T::XGlobalHeader | T::XHeader | T::GNULongName | T::GNULongLink) { continue }
        let rel = clean_rel(&entry.path().map_err(e2s)?)?;
        let full = make_parents(root, &rel)?;
        match kind {
            T::Directory => {
                match std::fs::symlink_metadata(&full) { Ok(m) if m.is_dir() && !m.file_type().is_symlink() => {}, Ok(_) => return fail("The archive wants to replace a file with a folder"), Err(_) => std::fs::create_dir(&full).map_err(e2s)? }
            }
            T::Regular | T::Continuous => {
                let size = entry.header().size().map_err(e2s)?;
                bytes = bytes.saturating_add(size);
                if bytes > max_bytes { return fail("The archive is bigger than expected") }
                let mut f = std::fs::OpenOptions::new().write(true).create_new(true).open(&full).map_err(|e| format!("Could not write {} ({e})", rel.display()))?;
                let mut left = size;
                let mut buf = vec![0u8; 64 * 1024];
                while left > 0 {
                    if cancel.load(Ordering::Relaxed) { return fail("Cancelled") }
                    let want = left.min(buf.len() as u64) as usize;
                    let n = entry.read(&mut buf[..want]).map_err(|e| format!("The archive is damaged ({e})"))?;
                    if n == 0 { return fail("The archive is cut short") }
                    f.write_all(&buf[..n]).map_err(|e| format!("Could not write {} ({e})", rel.display()))?;
                    left -= n as u64;
                }
                drop(f);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let exec = entry.header().mode().unwrap_or(0o644) & 0o111 != 0;
                    std::fs::set_permissions(&full, std::fs::Permissions::from_mode(if exec { 0o755 } else { 0o644 })).map_err(e2s)?;
                }
            }
            T::Symlink => {
                let target = entry.link_name().map_err(e2s)?.ok_or("A link has no target")?.into_owned();
                if !link_inside(&rel, &target) { return fail("The archive holds a link that leaves its folder") }
                #[cfg(unix)]
                std::os::unix::fs::symlink(&target, &full).map_err(|e| format!("Could not link {} ({e})", rel.display()))?;
                // links only exist in the Linux tools; elsewhere they are left out
                #[cfg(not(unix))]
                let _ = &target;
            }
            T::Link => {
                let target = clean_rel(&entry.link_name().map_err(e2s)?.ok_or("A link has no target")?)?;
                let from = make_parents(root, &target)?;
                match std::fs::symlink_metadata(&from) { Ok(m) if m.is_file() && !m.file_type().is_symlink() => {}, _ => return fail("The archive holds a link to something that is not a file") }
                std::fs::hard_link(&from, &full).map_err(e2s)?;
            }
            _ => return fail("The archive holds something that is not a file, folder or link"),
        }
    }
    Ok(())
}

/// Unpacks a tar or tar.gz file into `root`, reporting how far through the file it is.
fn unpack_file(file: &Path, gz: bool, root: &Path, max_bytes: u64, p: &Progress) -> Result<(), String> {
    let total = std::fs::metadata(file).map_err(e2s)?.len().max(1);
    let seen = Arc::new(AtomicU64::new(0));
    let f = Count { inner: std::io::BufReader::new(std::fs::File::open(file).map_err(e2s)?), n: seen.clone() };
    let mut i = 0u32;
    let tick = || { i += 1; if i % 200 == 0 { (p.report)("unpack", (seen.load(Ordering::Relaxed) as f32 / total as f32).min(1.0)) } };
    if gz { unpack_tar(flate2::read::GzDecoder::new(f), root, max_bytes, &CANCEL, tick) } else { unpack_tar(f, root, max_bytes, &CANCEL, tick) }
}

// ---------------------------------------------------------------- installing

/// A fresh private working folder next to where the result goes (the same drive, so the final step is a rename).
fn stage(parent: &Path, tag: &str) -> Result<PathBuf, String> {
    crate::update::private_dir(parent)?;
    let s = parent.join(format!(".obsydyn-part-{tag}"));
    if s.exists() { std::fs::remove_dir_all(&s).map_err(e2s)? }
    crate::update::private_dir(&s)?;
    Ok(s)
}

/// The folder of an unpacked archive that holds `marker`. The expected name first, else the only other folder that has it:
/// since GE-Proton 11 the archive's folder also names the processor ("GE-Proton11-20-x86_64", the release "GE-Proton11-20").
fn top_with(out: &Path, name: &str, marker: &str) -> Option<PathBuf> {
    let holds = |d: &Path| std::fs::symlink_metadata(d).is_ok_and(|m| m.is_dir()) && std::fs::symlink_metadata(d.join(marker)).is_ok_and(|m| m.is_file());
    let first = out.join(name);
    if holds(&first) { return Some(first) }
    let mut found = std::fs::read_dir(out).ok()?.flatten().map(|e| e.path()).filter(|d| holds(d));
    let one = found.next()?;
    if found.next().is_some() { None } else { Some(one) }
}

/// Replaces `to` with `from` (a rename). The old one is moved aside first and removed afterwards.
fn put_in_place(from: &Path, to: &Path) -> Result<(), String> {
    let old = to.with_file_name(format!("{}.old", to.file_name().unwrap_or_default().to_string_lossy()));
    let _ = std::fs::remove_dir_all(&old);
    if to.exists() { std::fs::rename(to, &old).map_err(e2s)? }
    if let Err(e) = std::fs::rename(from, to) {
        if old.exists() { let _ = std::fs::rename(&old, to); }
        return fail(format!("Could not put it in place ({e})"));
    }
    let _ = std::fs::remove_dir_all(&old);
    Ok(())
}

/// Whisper: the program (once) and one model, each against its pinned SHA-256, in one progress bar.
fn install_whisper(id: &str, p: &Progress) -> Result<(), String> {
    let engine = crate::dictate::engine_file().ok_or("This release has no file for this system")?;
    let model = if id == "whisper-small" { crate::dictate::SMALL } else { crate::dictate::BASE };
    let root = crate::dictate::dir().ok_or("No folder for the tools")?;
    crate::update::private_dir(&root)?;
    let with_engine = !crate::dictate::engine_there();
    let total = if with_engine { engine.size } else { 0 } + model.size;
    let mut before = 0u64;
    let fetch = |f: crate::dictate::File, to: &Path, before: u64| {
        let report = |phase: &str, part: f32| if phase == "download" { (p.report)(phase, (before as f32 + part * f.size as f32) / total as f32) } else { (p.report)(phase, part) };
        download(&f.url(), to, f.size, Some(f.sha256), None, &Progress { report: &report })
    };
    let st = stage(&root, "whisper")?;
    let r = (|| {
        if with_engine {
            let part = st.join("engine.part");
            fetch(engine, &part, 0)?;
            before = engine.size;
            (p.report)("unpack", 0.0);
            let out = st.join("out");
            crate::update::private_dir(&out)?;
            let top = if cfg!(windows) {
                let data = std::fs::read(&part).map_err(e2s)?;
                let (entries, delta) = crate::reshade::zip_entries(&data)?;
                // only the program and its libraries; the other examples of the archive stay out
                for e in &entries {
                    let name = e.name.rsplit('/').next().unwrap_or("");
                    if !safe_name(name) || !(name.ends_with(".dll") || name == crate::dictate::cli_name()) { continue }
                    std::fs::write(out.join(name), crate::reshade::zip_read(&data, delta, e)?).map_err(e2s)?;
                }
                out.clone()
            } else {
                unpack_file(&part, true, &out, 512 * 1024 * 1024, p)?;
                out.join(engine.name.trim_end_matches(".tar.gz"))
            };
            if !top.join(crate::dictate::cli_name()).is_file() { return fail("The download does not hold what was expected") }
            put_in_place(&top, &root.join("engine"))?;
            if !crate::dictate::engine_starts(&root.join("engine")) {
                let _ = std::fs::remove_dir_all(root.join("engine"));
                return fail(if cfg!(windows) { "The speech engine does not start. It needs the Microsoft Visual C++ Redistributable." } else { "The speech engine does not start on this system." });
            }
        }
        let part = st.join("model.part");
        fetch(model, &part, before)?;
        (p.report)("place", 1.0);
        let models = root.join("models");
        crate::update::private_dir(&models)?;
        let to = models.join(model.name);
        let _ = std::fs::remove_file(&to);
        std::fs::rename(&part, &to).map_err(e2s)?;
        // "whisper" stands for the whole folder, "whisper-small" for the better model alone
        remember("whisper", crate::dictate::VERSION, &root)?;
        if id == "whisper-small" { remember(id, crate::dictate::VERSION, &to)? }
        Ok(())
    })();
    let _ = std::fs::remove_dir_all(&st);
    r
}

#[cfg(test)]
pub(crate) fn install_for_test(id: &str) -> Result<(), String> { CANCEL.store(false, Ordering::Relaxed); install_whisper(id, &Progress { report: &|_, _| {} }) }

fn install_one(id: &str, app_dir: &Path, p: &Progress) -> Result<(), String> {
    if id.starts_with("whisper") { return install_whisper(id, p) }
    if id == "recorder" { (p.report)("place", 1.0); return crate::extrasx::flatpak_install(crate::extrasx::RECORDER_FLATPAK) }
    let k = kind_of(id).ok_or("Unknown tool")?;
    let rel = latest(repo_of(k))?;
    let (name, sum) = file_for(k, id, &rel);
    if name.is_empty() { return fail("This release has no file for this system") }
    let asset = rel.assets.iter().find(|a| a.name == name).ok_or("This release has no file for this system")?;
    let url = asset_url(repo_of(k), &rel.tag, &name)?;
    let sha512 = match &sum {
        Some(s) if rel.assets.iter().any(|a| &a.name == s) => {
            let mut text = String::new();
            get(&asset_url(repo_of(k), &rel.tag, s)?)?.into_reader().take(4096).read_to_string(&mut text).map_err(e2s)?;
            Some(sha512_for(&text, &name).ok_or("The published checksum file does not list the download")?)
        }
        _ => None,
    };
    // the question promises a checked download, so one without any published checksum is refused
    if asset.digest.is_none() && sha512.is_none() && !matches!(k, Kind::Vigem | Kind::Hid) { return fail("The download does not match the published checksum, so it was not installed") }
    let max = (asset.size.max(1) + asset.size / 8 + 1_000_000).min(3_000_000_000);
    match k {
        Kind::Yt => {
            let to = crate::ytdlp::own_path(app_dir);
            let dir = to.parent().ok_or("no folder")?;
            let st = stage(dir, "ytdlp")?;
            let r = (|| {
                let part = st.join("yt-dlp.part");
                download(&url, &part, max, asset.digest.as_deref(), sha512.as_deref(), p)?;
                #[cfg(unix)]
                { use std::os::unix::fs::PermissionsExt; std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755)).map_err(e2s)?; }
                (p.report)("place", 1.0);
                std::fs::rename(&part, &to).map_err(e2s)?;
                remember("ytdlp", &rel.tag, &to)
            })();
            let _ = std::fs::remove_dir_all(&st);
            r
        }
        Kind::Vigem | Kind::Hid => {
            // only the official installer is fetched and started; Windows asks for the administrator by itself
            let dir = tools_root().ok_or("No folder for the tools")?.join("installers");
            let st = stage(&dir, id)?;
            let r = (|| {
                let part = st.join(&name);
                download(&url, &part, max, asset.digest.as_deref(), sha512.as_deref(), p)?;
                if std::fs::read(&part).map_err(e2s)?.get(..2) != Some(b"MZ") { return fail("The download is not the file it should be") }
                // these two repositories publish no checksum: the signature of the installer is checked instead
                (p.report)("verify", 0.0);
                crate::extrasx::verify_signature(&part)?;
                (p.report)("place", 1.0);
                let to = dir.join(&name);
                let _ = std::fs::remove_file(&to);
                std::fs::rename(&part, &to).map_err(e2s)?;
                crate::extrasx::run_installer(&to)
            })();
            let _ = std::fs::remove_dir_all(&st);
            r
        }
        Kind::Umu | Kind::Ge => {
            let (parent, top, final_dir, gz) = if k == Kind::Umu {
                let root = tools_root().ok_or("No folder for the tools")?;
                (root.clone(), "umu".to_string(), root.join("umu"), false)
            } else {
                let parent = ge_parent().ok_or("No folder for Proton")?;
                (parent.clone(), rel.tag.clone(), parent.join(&rel.tag), true)
            };
            if k == Kind::Ge && final_dir.exists() { return fail("This GE-Proton is already there") }
            let st = stage(&parent, id)?;
            let r = (|| {
                let part = st.join("download.part");
                download(&url, &part, max, asset.digest.as_deref(), sha512.as_deref(), p)?;
                let out = st.join("out");
                crate::update::private_dir(&out)?;
                (p.report)("unpack", 0.0);
                unpack_file(&part, gz, &out, 8 * 1024 * 1024 * 1024, p)?;
                let marker = if k == Kind::Umu { "umu-run" } else { "proton" };
                let unpacked = top_with(&out, &top, marker).ok_or("The download does not hold what was expected")?;
                (p.report)("place", 1.0);
                put_in_place(&unpacked, &final_dir)?;
                remember(id, &rel.tag, &final_dir)
            })();
            let _ = std::fs::remove_dir_all(&st);
            r
        }
    }
}

fn set_job(h: &tauri::AppHandle, f: impl FnOnce(&mut Job)) {
    let snap = { let mut j = JOB.lock().unwrap_or_else(|e| e.into_inner()); f(&mut j); j.clone() };
    let _ = h.emit("obs-tools", &snap);
}

pub fn job() -> Job { JOB.lock().unwrap_or_else(|e| e.into_inner()).clone() }

/// Fetches the tools one after the other, in the background. Progress and the end come as `obs-tools` events.
pub fn start(h: tauri::AppHandle, app_dir: PathBuf, ids: Vec<String>) -> Result<(), String> {
    let known = ["umu", "ge-proton", "ytdlp", "vigembus", "hidhide", "recorder", "whisper", "whisper-small"];
    let ids: Vec<String> = ids.into_iter().filter(|i| known.contains(&i.as_str())).collect();
    if ids.is_empty() { return fail("Nothing to download") }
    {
        let mut j = JOB.lock().unwrap_or_else(|e| e.into_inner());
        if j.active { return fail("A download is already running") }
        *j = Job { active: true, left: ids.clone(), ..Default::default() };
    }
    CANCEL.store(false, Ordering::Relaxed);
    std::thread::spawn(move || {
        let mut first_error = String::new();
        for id in &ids {
            if CANCEL.load(Ordering::Relaxed) { break }
            let me = id.clone();
            set_job(&h, |j| { j.id = me.clone(); j.phase = "download".into(); j.fraction = 0.0; j.left.retain(|x| x != &me) });
            let h2 = h.clone();
            let last = Mutex::new((String::new(), -1.0f32));
            let report = move |phase: &str, f: f32| {
                let mut l = last.lock().unwrap_or_else(|e| e.into_inner());
                if l.0 == phase && (f - l.1).abs() < 0.004 && f < 1.0 { return }
                *l = (phase.to_string(), f);
                set_job(&h2, |j| { j.phase = phase.into(); j.fraction = f });
            };
            match install_one(id, &app_dir, &Progress { report: &report }) {
                Ok(()) => { DECLINED.store(false, Ordering::Relaxed); set_job(&h, |j| j.done.push(me.clone())) }
                Err(e) => {
                    if e == "Cancelled" { break }
                    // the others do not depend on it: they go on, and this one's line says why it failed
                    set_job(&h, |j| j.failed.push((me.clone(), e.clone())));
                    if first_error.is_empty() { first_error = e }
                }
            }
        }
        let cancelled = CANCEL.load(Ordering::Relaxed);
        set_job(&h, |j| { j.active = false; j.id.clear(); j.phase.clear(); j.left.clear(); j.error = first_error; j.cancelled = cancelled });
    });
    Ok(())
}

pub fn cancel() { CANCEL.store(true, Ordering::Relaxed) }
#[cfg(not(windows))]
pub(crate) fn cancelled() -> bool { CANCEL.load(Ordering::Relaxed) }
pub fn decline() { DECLINED.store(true, Ordering::Relaxed) }

/// Removes a tool Obsydyn fetched itself (only what it wrote down, only inside its own folders).
pub fn remove(id: &str, app_dir: &Path) -> Result<(), String> {
    if job().active { return fail("A download is running") }
    if crate::extrasx::is_driver(id) { return crate::extrasx::uninstall(id) }
    if id == "recorder" { return crate::extrasx::flatpak_remove(crate::extrasx::RECORDER_FLATPAK) }
    let mut r = load_record();
    let rec = rec_of(id).ok_or("Obsydyn did not install this one")?;
    let path = PathBuf::from(&rec.path);
    let allowed: Vec<PathBuf> = [tools_root(), ge_parent(), Some(app_dir.to_path_buf())].into_iter().flatten().collect();
    if !allowed.iter().any(|a| path.starts_with(a)) || path == *app_dir || allowed.iter().any(|a| &path == a) { return fail("That folder is not one Obsydyn manages") }
    match std::fs::symlink_metadata(&path) {
        Ok(m) if m.file_type().is_symlink() => return fail("That path is a link, so it was left alone"),
        Ok(m) if m.is_dir() => std::fs::remove_dir_all(&path).map_err(e2s)?,
        Ok(_) => std::fs::remove_file(&path).map_err(e2s)?,
        Err(_) => {}
    }
    // removing Whisper takes its better model along
    r.items.retain(|i| !(i.id == id && i.path == rec.path) && !(id == "whisper" && i.id == "whisper-small"));
    save_record(&r)
}

// ---------------------------------------------------------------- commands

fn app_dir(h: &tauri::AppHandle) -> Result<PathBuf, String> { use tauri::Manager; h.path().app_data_dir().map_err(e2s) }

/// The tools of this system and what is on disk (fast, no network).
#[tauri::command]
pub async fn tools_list(h: tauri::AppHandle) -> Result<Vec<Tool>, String> {
    let d = app_dir(&h)?;
    tauri::async_runtime::spawn_blocking(move || local(&d)).await.map_err(e2s)
}

/// The same with the newest releases and exact sizes (asks GitHub).
#[tauri::command]
pub async fn tools_check(h: tauri::AppHandle) -> Result<Vec<Tool>, String> {
    let d = app_dir(&h)?;
    tauri::async_runtime::spawn_blocking(move || check(&d)).await.map_err(e2s)
}

/// What would be downloaded for these tools, and how big it is.
#[tauri::command]
pub async fn tools_plan(h: tauri::AppHandle, ids: Vec<String>) -> Result<Vec<PlanItem>, String> {
    let d = app_dir(&h)?;
    tauri::async_runtime::spawn_blocking(move || plan(&d, &ids)).await.map_err(e2s)?
}

/// Starts the download of these tools (after a person said yes). Progress comes as `obs-tools` events.
#[tauri::command(async)]
pub fn tools_install(h: tauri::AppHandle, ids: Vec<String>) -> Result<(), String> {
    let d = app_dir(&h)?;
    start(h, d, ids)
}

#[tauri::command(async)]
pub fn tools_cancel() { cancel() }

#[tauri::command(async)]
pub fn tools_job() -> Job { job() }

/// "No" at the question when a game starts: it is not asked again until Obsydyn restarts.
#[tauri::command(async)]
pub fn tools_decline() { decline() }

#[tauri::command]
pub async fn tools_remove(h: tauri::AppHandle, id: String) -> Result<(), String> {
    let d = app_dir(&h)?;
    tauri::async_runtime::spawn_blocking(move || remove(&id, &d)).await.map_err(e2s)?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tar_bytes(build: impl FnOnce(&mut tar::Builder<Vec<u8>>)) -> Vec<u8> {
        let mut b = tar::Builder::new(Vec::new());
        build(&mut b);
        b.into_inner().unwrap()
    }
    fn file(b: &mut tar::Builder<Vec<u8>>, path: &str, data: &[u8], mode: u32) {
        let mut h = tar::Header::new_gnu();
        h.set_size(data.len() as u64);
        h.set_mode(mode);
        h.set_cksum();
        b.append_data(&mut h, path, data).unwrap();
    }
    fn raw_path(b: &mut tar::Builder<Vec<u8>>, path: &str, data: &[u8]) {
        // append_data refuses `..` itself: write the name into the header by hand, as a hostile archive would
        let mut h = tar::Header::new_gnu();
        h.set_size(data.len() as u64);
        h.set_mode(0o644);
        let name = h.as_old_mut().name.as_mut();
        name[..path.len()].copy_from_slice(path.as_bytes());
        h.set_cksum();
        b.append(&h, data).unwrap();
    }
    fn link(b: &mut tar::Builder<Vec<u8>>, path: &str, target: &str) {
        let mut h = tar::Header::new_gnu();
        h.set_entry_type(tar::EntryType::Symlink);
        h.set_size(0);
        h.set_mode(0o777);
        let l = h.as_old_mut().linkname.as_mut();
        l[..target.len()].copy_from_slice(target.as_bytes());
        h.set_cksum();
        b.append_data(&mut h, path, std::io::empty()).unwrap();
    }
    fn unpack(data: Vec<u8>, root: &Path) -> Result<(), String> { unpack_tar(&data[..], root, 1 << 20, &AtomicBool::new(false), || {}) }

    #[test]
    fn unpacks_files_and_keeps_the_run_bit() {
        let t = tempfile::tempdir().unwrap();
        let d = tar_bytes(|b| { file(b, "umu/umu-run", b"#!/bin/sh\n", 0o744); file(b, "umu/readme", b"x", 0o600) });
        unpack(d, t.path()).unwrap();
        assert_eq!(std::fs::read(t.path().join("umu/umu-run")).unwrap(), b"#!/bin/sh\n");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(std::fs::metadata(t.path().join("umu/umu-run")).unwrap().permissions().mode() & 0o777, 0o755);
            assert_eq!(std::fs::metadata(t.path().join("umu/readme")).unwrap().permissions().mode() & 0o777, 0o644);
        }
    }

    #[test]
    fn finds_the_folder_of_the_archive_whatever_it_is_called() {
        let t = tempfile::tempdir().unwrap();
        // GE-Proton11-20 as it is published: the folder carries the processor too
        unpack(tar_bytes(|b| { file(b, "GE-Proton11-20-x86_64/proton", b"x", 0o755); file(b, "GE-Proton11-20-x86_64/files/a", b"x", 0o644) }), t.path()).unwrap();
        assert_eq!(top_with(t.path(), "GE-Proton11-20", "proton"), Some(t.path().join("GE-Proton11-20-x86_64")));
        assert_eq!(top_with(t.path(), "GE-Proton11-20", "umu-run"), None);
        // two candidates and neither has the expected name: not guessed
        unpack(tar_bytes(|b| file(b, "other/proton", b"x", 0o755)), t.path()).unwrap();
        assert_eq!(top_with(t.path(), "GE-Proton11-20", "proton"), None);
        assert_eq!(top_with(t.path(), "other", "proton"), Some(t.path().join("other")));
    }

    #[test]
    fn refuses_paths_that_leave_the_folder() {
        for bad in ["../evil", "a/../../evil", "/etc/evil"] {
            let t = tempfile::tempdir().unwrap();
            let d = tar_bytes(|b| raw_path(b, bad, b"x"));
            assert!(unpack(d, t.path()).is_err(), "{bad}");
            assert!(!t.path().parent().unwrap().join("evil").exists());
        }
    }

    #[test]
    fn link_targets_stay_inside() {
        assert!(link_inside(Path::new("a/b/l"), Path::new("../c")));
        assert!(link_inside(Path::new("l"), Path::new("a/b")));
        assert!(!link_inside(Path::new("l"), Path::new("../x")));
        assert!(!link_inside(Path::new("a/l"), Path::new("../../x")));
        assert!(!link_inside(Path::new("l"), Path::new("/etc/passwd")));
        assert!(link_inside(Path::new("a/b/l"), Path::new("../../c")));
        assert!(!link_inside(Path::new("a/b/l"), Path::new("../../../c")));
    }

    #[test]
    fn refuses_a_link_out_of_the_folder_and_writing_through_a_link() {
        let t = tempfile::tempdir().unwrap();
        assert!(unpack(tar_bytes(|b| link(b, "top/l", "../../outside")), t.path()).is_err());
        assert!(unpack(tar_bytes(|b| link(b, "top/abs", "/etc")), t.path()).is_err());
        #[cfg(unix)]
        {
            let t = tempfile::tempdir().unwrap();
            // a link to a folder inside, then a file written through it: refused (a file may never go through a link)
            let d = tar_bytes(|b| { file(b, "top/real/x", b"1", 0o644); link(b, "top/l", "real"); file(b, "top/l/y", b"2", 0o644) });
            assert!(unpack(d, t.path()).is_err());
            let t2 = tempfile::tempdir().unwrap();
            let ok = tar_bytes(|b| { file(b, "top/files/lib", b"1", 0o644); link(b, "top/lib-link", "files/lib") });
            unpack(ok, t2.path()).unwrap();
            assert!(std::fs::symlink_metadata(t2.path().join("top/lib-link")).unwrap().file_type().is_symlink());
        }
    }

    #[test]
    fn never_overwrites_and_stops_when_cancelled_or_too_big() {
        let t = tempfile::tempdir().unwrap();
        let d = tar_bytes(|b| { file(b, "a", b"1", 0o644); file(b, "a", b"2", 0o644) });
        assert!(unpack(d, t.path()).is_err());
        assert_eq!(std::fs::read(t.path().join("a")).unwrap(), b"1");
        let t = tempfile::tempdir().unwrap();
        assert!(unpack_tar(&tar_bytes(|b| file(b, "a", &[0u8; 4000], 0o644))[..], t.path(), 1000, &AtomicBool::new(false), || {}).is_err());
        let t = tempfile::tempdir().unwrap();
        assert!(unpack_tar(&tar_bytes(|b| file(b, "a", b"1", 0o644))[..], t.path(), 1000, &AtomicBool::new(true), || {}).is_err());
    }

    #[test]
    fn only_github_over_https() {
        assert_eq!(https_host("https://github.com/a/b"), Some("github.com"));
        assert_eq!(https_host("http://github.com/a"), None);
        assert_eq!(https_host("https://github.com@evil.example/x"), None);
        assert_eq!(https_host("https://github.com:8443/x"), None);
        assert!(github_host("release-assets.githubusercontent.com"));
        assert!(github_host("objects.githubusercontent.com"));
        assert!(!github_host("evilgithubusercontent.com"));
        assert!(!github_host("github.com.evil.example"));
    }

    #[test]
    fn addresses_are_built_from_fixed_repositories_and_safe_names() {
        assert_eq!(asset_url(UMU_REPO, "1.4.4", "umu-launcher-1.4.4-zipapp.tar").unwrap(), "https://github.com/Open-Wine-Components/umu-launcher/releases/download/1.4.4/umu-launcher-1.4.4-zipapp.tar");
        assert!(asset_url("evil/repo", "1.0", "x").is_err());
        assert!(asset_url(UMU_REPO, "../x", "x").is_err());
        assert!(asset_url(UMU_REPO, "1.0", "a/b").is_err());
        assert!(asset_url(UMU_REPO, "1.0", "a b").is_err());
    }

    #[test]
    fn reads_a_release_and_picks_the_file() {
        let v: serde_json::Value = serde_json::from_str(r#"{"tag_name":"GE-Proton11-19","assets":[
          {"name":"GE-Proton11-19-x86_64.tar.gz","size":599002993,"digest":"sha256:84f8a906b3bf0e8c8b3d0c6d2f6a1d3b8e2c4f5a6b7c8d9e0f1a2b3c4d5e6f70"},
          {"name":"GE-Proton11-19-x86_64.sha512sum","size":159}]}"#).unwrap();
        let r = parse_release(&v).unwrap();
        assert_eq!(r.tag, "GE-Proton11-19");
        let (n, s) = wanted(Kind::Ge, &r.tag);
        if arch() == "x86_64" { assert_eq!(n, "GE-Proton11-19-x86_64.tar.gz"); assert_eq!(s.as_deref(), Some("GE-Proton11-19-x86_64.sha512sum")) }
        let a = r.assets.iter().find(|a| a.name == "GE-Proton11-19-x86_64.tar.gz").unwrap();
        assert_eq!(a.digest.as_deref().map(str::len), Some(64));
        assert!(r.assets[1].digest.is_none());
        assert!(parse_release(&serde_json::json!({"tag_name":"../x","assets":[]})).is_none());
    }

    #[test]
    fn reads_the_published_sha512() {
        let h = "a".repeat(128);
        assert_eq!(sha512_for(&format!("{h}  GE-Proton11-19-x86_64.tar.gz\n"), "GE-Proton11-19-x86_64.tar.gz"), Some(h.clone()));
        assert_eq!(sha512_for(&format!("{h} *f.tar.gz"), "f.tar.gz"), Some(h));
        assert_eq!(sha512_for("abc  f.tar.gz", "f.tar.gz"), None);
    }

    #[test]
    fn newer_versions_by_their_numbers() {
        assert!(newer("GE-Proton10-4", "GE-Proton10-3"));
        assert!(newer("GE-Proton11-1", "GE-Proton10-33"));
        assert!(!newer("GE-Proton10-3", "GE-Proton10-3"));
        assert!(newer("1.4.4", "1.4.3"));
        assert!(!newer("1.4.4", "1.10.0"));
        assert!(!newer("v1.5.230.0", "1.5.230"));
        assert!(newer("v1.5.231.0", "1.5.230"));
    }

    #[test]
    fn puts_a_folder_in_place_and_keeps_the_old_one_on_failure() {
        let t = tempfile::tempdir().unwrap();
        let (a, b) = (t.path().join("a"), t.path().join("b"));
        std::fs::create_dir(&a).unwrap(); std::fs::write(a.join("n"), "new").unwrap();
        std::fs::create_dir(&b).unwrap(); std::fs::write(b.join("n"), "old").unwrap();
        put_in_place(&a, &b).unwrap();
        assert_eq!(std::fs::read_to_string(b.join("n")).unwrap(), "new");
        assert!(!a.exists());
        // the source is missing: the old one stays
        assert!(put_in_place(&t.path().join("gone"), &b).is_err());
        assert_eq!(std::fs::read_to_string(b.join("n")).unwrap(), "new");
    }

    /// Real network: the umu-launcher release is downloaded, its published sha256 is checked, it is unpacked.
    /// `cargo test -p obsydyn-app --lib real_umu -- --ignored`
    #[test]
    #[ignore]
    fn real_umu_download_verifies_and_unpacks() {
        let rel = latest(UMU_REPO).expect("release");
        let (name, _) = wanted(Kind::Umu, &rel.tag);
        let a = rel.assets.iter().find(|a| a.name == name).expect("asset");
        assert!(a.digest.is_some(), "GitHub publishes a digest for it");
        let t = tempfile::tempdir().unwrap();
        let part = t.path().join("d.part");
        let seen = Mutex::new(Vec::new());
        let report = |p: &str, f: f32| seen.lock().unwrap().push((p.to_string(), f));
        let p = Progress { report: &report };
        let url = asset_url(UMU_REPO, &rel.tag, &name).unwrap();
        // a wrong checksum is refused
        assert!(download(&url, &t.path().join("bad.part"), 10_000_000, Some(&"0".repeat(64)), None, &p).unwrap_err().contains("checksum"));
        let n = download(&url, &part, 10_000_000, a.digest.as_deref(), None, &p).unwrap();
        assert_eq!(n, a.size);
        let out = t.path().join("out");
        std::fs::create_dir(&out).unwrap();
        unpack_file(&part, false, &out, 1 << 30, &p).unwrap();
        assert!(out.join("umu").join("umu-run").is_file());
        assert!(seen.lock().unwrap().iter().any(|(p, _)| p == "verify"));
    }
}
