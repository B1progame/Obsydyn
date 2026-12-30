//! The download manager: one queue for everything that installs a game.
//!
//! Steam is not downloaded by Obsydyn. Steam's own install is started with `steam://install/<id>`
//! and followed by reading its `appmanifest_<id>.acf`. Epic, GOG and Amazon go through the
//! open-source tools Heroic uses (legendary, gogdl, nile), run as separate programs with the sign-in
//! Heroic already keeps. Nothing here sees a password. Details and sources: docs/research/downloads.md.

use crate::sources;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

// ---------------------------------------------------------------- pure parts

/// What Steam keeps in `appmanifest_<id>.acf` about one game.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Acf {
    pub appid: String,
    pub name: String,
    pub flags: u64,
    pub to_download: u64,
    pub downloaded: u64,
    pub to_stage: u64,
    pub staged: u64,
    pub size_on_disk: u64,
    pub installdir: String,
}

/// Reads an appmanifest. The file is Valve's text format; the keys wanted are on the top level, so
/// the first line with each key is the one used (nested sections repeat a few names).
pub fn parse_acf(text: &str) -> Option<Acf> {
    let mut m: HashMap<String, String> = HashMap::new();
    for line in text.lines() {
        let p: Vec<&str> = line.split('"').collect();
        // "key"  "value" splits into ["", key, sep, value, ""]
        if p.len() >= 4 && !p[1].is_empty() { m.entry(p[1].to_ascii_lowercase()).or_insert_with(|| p[3].to_string()); }
    }
    let num = |k: &str| m.get(k).and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0);
    let appid = m.get("appid")?.trim().to_string();
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return None }
    Some(Acf {
        appid,
        name: m.get("name").cloned().unwrap_or_default(),
        flags: num("stateflags"),
        to_download: num("bytestodownload"),
        downloaded: num("bytesdownloaded"),
        to_stage: num("bytestostage"),
        staged: num("bytesstaged"),
        size_on_disk: num("sizeondisk"),
        installdir: m.get("installdir").cloned().unwrap_or_default(),
    })
}

/// What Steam is doing with a game, from the bits of StateFlags (Valve's EAppState).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SteamPhase { Installed, Working, Paused, Waiting, Removing, Other }

pub fn steam_phase(flags: u64) -> SteamPhase {
    const UPDATE_REQUIRED: u64 = 2;
    const FULLY_INSTALLED: u64 = 4;
    const UPDATE_RUNNING: u64 = 256;
    const UPDATE_PAUSED: u64 = 512;
    const UPDATE_STARTED: u64 = 1024;
    const UNINSTALLING: u64 = 2048;
    // validating, adding files, preallocating, downloading, staging, committing
    const BUSY: u64 = 131072 | 262144 | 524288 | 1048576 | 2097152 | 4194304;
    if flags & UNINSTALLING != 0 { return SteamPhase::Removing }
    if flags & UPDATE_PAUSED != 0 { return SteamPhase::Paused }
    if flags & (UPDATE_RUNNING | UPDATE_STARTED | BUSY) != 0 { return SteamPhase::Working }
    if flags & UPDATE_REQUIRED != 0 { return SteamPhase::Waiting }
    if flags & FULLY_INSTALLED != 0 { return SteamPhase::Installed }
    SteamPhase::Other
}

/// Bytes done and bytes in all for one Steam install: the download and the staging together.
pub fn acf_progress(a: &Acf) -> (u64, u64) {
    let total = a.to_download + a.to_stage;
    let got = (a.downloaded + a.staged).min(total);
    (got, total)
}

/// Speed from the bytes seen at different times, smoothed so the number does not jump.
#[derive(Debug, Clone, Default)]
pub struct Meter { last: Option<(f64, u64)>, pub speed: f64 }

impl Meter {
    /// `t` is any steady clock in seconds. Returns the smoothed speed in bytes per second.
    pub fn feed(&mut self, t: f64, bytes: u64) -> f64 {
        match self.last {
            Some((t0, b0)) if t - t0 >= 0.4 => {
                if bytes < b0 { self.speed = 0.0 } else {
                    let inst = (bytes - b0) as f64 / (t - t0);
                    self.speed = if self.speed <= 0.0 { inst } else { self.speed * 0.7 + inst * 0.3 };
                }
                self.last = Some((t, bytes));
            }
            Some(_) => {}
            None => self.last = Some((t, bytes)),
        }
        self.speed
    }
}

/// Seconds left, when there is a speed to count with.
pub fn eta_secs(remaining: u64, speed: f64) -> Option<u64> {
    if remaining == 0 { return Some(0) }
    if speed < 1.0 { return None }
    Some((remaining as f64 / speed).ceil() as u64)
}

/// How far, 0 to 1. Unknown sizes give 0.
pub fn fraction(got: u64, total: u64) -> f32 {
    if total == 0 { 0.0 } else { (got as f64 / total as f64).clamp(0.0, 1.0) as f32 }
}

/// One thing a command-line downloader says about its progress.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Cli { Percent(f32), Eta(u64), Downloaded(f64), Speed(f64), Size(f64) }

fn num_before(s: &str, unit: &str) -> Option<f64> {
    let i = s.find(unit)?;
    let head = s[..i].trim_end();
    let tok: String = head.chars().rev().take_while(|c| c.is_ascii_digit() || *c == '.').collect::<Vec<_>>().into_iter().rev().collect();
    tok.parse().ok()
}

/// Reads one line of legendary, gogdl or nile output (they share the format Heroic parses):
/// "= Progress: 12.34% (…), Running for …, ETA: 00:01:05", "= Downloaded: 123.4 MiB, …",
/// "+ Download<tab>- 11.2 MiB/s (raw) / …", "Download size: 1234.5 MiB".
pub fn parse_cli_line(line: &str) -> Vec<Cli> {
    let mut v = Vec::new();
    if let Some(i) = line.find("Progress:") {
        if let Some(p) = num_before(&line[i..], "%") { v.push(Cli::Percent((p / 100.0).clamp(0.0, 1.0) as f32)) }
    }
    if let Some(i) = line.find("ETA:") {
        let t: Vec<u64> = line[i + 4..].trim().split(|c: char| !c.is_ascii_digit() && c != ':').next().unwrap_or("").split(':').filter_map(|x| x.parse().ok()).collect();
        if t.len() == 3 { v.push(Cli::Eta(t[0] * 3600 + t[1] * 60 + t[2])) }
    }
    if let Some(i) = line.find("Downloaded:") {
        if let Some(m) = num_before(&line[i..], "MiB") { v.push(Cli::Downloaded(m)) }
    }
    if let Some(i) = line.find("Download size:") {
        if let Some(m) = num_before(&line[i..], "MiB") { v.push(Cli::Size(m)) }
    }
    if let Some(i) = line.find("Download\t-").or_else(|| line.find("Download -")) {
        if let Some(m) = num_before(&line[i..], "MiB/s") { v.push(Cli::Speed(m)) }
    }
    v
}

/// Is there room? `margin` stays free after the install.
pub fn space_ok(free: u64, need: u64, margin: u64) -> bool { free >= need.saturating_add(margin) }

/// A drive: where it is mounted, and its free and total bytes.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Drive {
    pub name: String, pub path: String, pub games_dir: String, pub free: u64, pub total: u64,
    /// Linux only: other mounts of the same disk
    #[serde(skip)]
    pub aliases: Vec<String>,
}

/// The drive a folder is on: the mount whose path is the longest start of the folder's path.
pub fn drive_for<'a>(drives: &'a [Drive], dir: &str) -> Option<&'a Drive> {
    let norm = |s: &str| s.replace('\\', "/").to_lowercase();
    let d = norm(dir);
    let holds = |path: &str| { let m = norm(path); let m = m.trim_end_matches('/'); if m.is_empty() { d.starts_with('/') } else { d == m || d.strip_prefix(m).is_some_and(|r| r.starts_with('/')) } };
    drives.iter().filter_map(|x| std::iter::once(&x.path).chain(&x.aliases).filter(|p| holds(p)).map(|p| p.len()).max().map(|n| (n, x))).max_by_key(|x| x.0).map(|x| x.1)
}

// ---------------------------------------------------------------- jobs and the queue

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum State { Queued, Active, Paused, Done, Failed, Canceled }

impl State { fn open(self) -> bool { matches!(self, State::Queued | State::Active | State::Paused) } }

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Job {
    /// "<store>:<app>", for example steam:620 or epic:Sugar
    pub id: String,
    /// the id of the game in Obsydyn's library, when known
    pub game: String,
    pub title: String,
    /// steam, epic, gog, amazon
    pub store: String,
    pub app: String,
    pub dir: String,
    pub state: State,
    pub got: u64,
    pub total: u64,
    pub pct: f32,
    pub speed: f64,
    pub eta: Option<u64>,
    /// a short line for the person: why it waits, what went wrong
    pub note: String,
    pub added: u64,
    /// paused by Obsydyn itself (a game is running, metered connection), not by the person
    pub auto_paused: bool,
    /// Steam does the download; Obsydyn can follow it but not pause it
    pub external: bool,
    pub dlcs: bool,
}

impl Job {
    pub fn new(store: &str, app: &str, title: &str, game: &str, dir: &str, dlcs: bool, now: u64) -> Job {
        Job {
            id: format!("{store}:{app}"), game: game.into(), title: title.into(), store: store.into(), app: app.into(), dir: dir.into(),
            state: State::Queued, got: 0, total: 0, pct: 0.0, speed: 0.0, eta: None, note: String::new(), added: now, auto_paused: false,
            external: store == "steam", dlcs,
        }
    }
}

#[derive(Default, Serialize, Deserialize, Debug, Clone)]
pub struct Queue { pub jobs: Vec<Job> }

impl Queue {
    pub fn get(&mut self, id: &str) -> Option<&mut Job> { self.jobs.iter_mut().find(|j| j.id == id) }
    pub fn has_open(&self, id: &str) -> bool { self.jobs.iter().any(|j| j.id == id && j.state.open()) }

    /// Adds a job at the end. False when the same game is already waiting or running.
    /// An older finished or cancelled entry of it is replaced.
    pub fn enqueue(&mut self, j: Job) -> bool {
        if self.has_open(&j.id) { return false }
        self.jobs.retain(|x| x.id != j.id);
        self.jobs.push(j);
        true
    }

    pub fn pause(&mut self, id: &str, auto: bool) -> Result<(), String> {
        let j = self.get(id).ok_or("No such download")?;
        if j.external { return Err("Steam does the download, so only Steam can pause it".into()) }
        match j.state {
            State::Queued | State::Active => { j.state = State::Paused; j.speed = 0.0; j.eta = None; j.auto_paused = auto; Ok(()) }
            State::Paused => { if !auto { j.auto_paused = false } Ok(()) }
            _ => Err("This download is over".into()),
        }
    }

    pub fn resume(&mut self, id: &str) -> Result<(), String> {
        let j = self.get(id).ok_or("No such download")?;
        match j.state {
            State::Paused | State::Failed | State::Canceled => { j.state = State::Queued; j.auto_paused = false; j.note.clear(); Ok(()) }
            _ => Ok(()),
        }
    }

    pub fn cancel(&mut self, id: &str) -> Result<(), String> {
        let j = self.get(id).ok_or("No such download")?;
        if j.state.open() { j.state = State::Canceled; j.speed = 0.0; j.eta = None; j.auto_paused = false; }
        Ok(())
    }

    /// Moves a waiting download to the front of the line.
    pub fn to_front(&mut self, id: &str) {
        if let Some(i) = self.jobs.iter().position(|j| j.id == id) {
            let j = self.jobs.remove(i);
            let at = self.jobs.iter().position(|x| x.state == State::Queued && !x.external).unwrap_or(self.jobs.len());
            self.jobs.insert(at, j);
        }
    }

    /// Which waiting downloads Obsydyn runs itself may start now, with `max` at a time.
    pub fn to_start(&self, max: usize) -> Vec<String> {
        let busy = self.jobs.iter().filter(|j| !j.external && j.state == State::Active).count();
        self.jobs.iter().filter(|j| !j.external && j.state == State::Queued).take(max.saturating_sub(busy)).map(|j| j.id.clone()).collect()
    }

    /// A game is running or the connection is metered: running downloads wait.
    pub fn hold(&mut self) -> Vec<String> {
        let ids: Vec<String> = self.jobs.iter().filter(|j| !j.external && j.state == State::Active).map(|j| j.id.clone()).collect();
        for id in &ids { let _ = self.pause(id, true); }
        ids
    }

    /// The hold is over: what Obsydyn paused goes on.
    pub fn release(&mut self) {
        for j in self.jobs.iter_mut().filter(|j| j.state == State::Paused && j.auto_paused) { j.state = State::Queued; j.auto_paused = false; j.note.clear(); }
    }

    /// Takes finished entries away, keeping the newest `keep`.
    pub fn tidy(&mut self, keep: usize) {
        let mut seen = 0;
        let mut idx: Vec<usize> = self.jobs.iter().enumerate().filter(|(_, j)| !j.state.open()).map(|(i, _)| i).collect();
        idx.reverse();
        let mut drop = Vec::new();
        for i in idx { seen += 1; if seen > keep { drop.push(i) } }
        drop.sort_unstable_by(|a, b| b.cmp(a));
        for i in drop { self.jobs.remove(i); }
    }
}

// ---------------------------------------------------------------- where the tools are

#[derive(Serialize, Debug, Clone, Default)]
pub struct Tool { pub bin: Option<String>, pub signed_in: bool, pub ready: bool, pub via: String }

#[derive(Serialize, Debug, Clone, Default)]
pub struct Tools { pub heroic: Option<String>, pub epic: Tool, pub gog: Tool, pub amazon: Tool, pub steam_running: bool, pub steam: bool }

fn app_data() -> PathBuf {
    std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| sources::home().join("AppData/Roaming"))
}

fn heroic_root() -> Option<PathBuf> {
    let h = sources::home();
    [h.join(".config/heroic"), h.join(".var/app/com.heroicgameslauncher.hgl/config/heroic"), app_data().join("heroic")].into_iter().find(|p| p.is_dir())
}

/// Where Heroic keeps the programs it brings: next to its own files.
fn heroic_bins() -> Vec<PathBuf> {
    let h = sources::home();
    let local = std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(|| h.join("AppData/Local"));
    let plat = if cfg!(windows) { "x64/win32" } else { "x64/linux" };
    let tail = format!("resources/app.asar.unpacked/build/bin/{plat}");
    let mut v = vec![local.join("Programs/heroic").join(&tail), PathBuf::from("C:/Program Files/Heroic").join(&tail), PathBuf::from("/opt/Heroic").join(&tail),
        PathBuf::from("/var/lib/flatpak/app/com.heroicgameslauncher.hgl/current/active/files/heroic").join(&tail), h.join(".local/share/flatpak/app/com.heroicgameslauncher.hgl/current/active/files/heroic").join(&tail)];
    if let Some(r) = heroic_root() { v.push(r.join("tools")); }
    v
}

fn find_bin(name: &str) -> Option<(PathBuf, &'static str)> {
    if let Some(p) = sources::on_path(name) { return Some((p, "path")) }
    let file = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    for d in heroic_bins() {
        for p in [d.join(&file), d.join(name).join(&file)] { if p.is_file() { return Some((p, "heroic")) } }
    }
    None
}

/// Sign-in files: Heroic's, or the tool's own folder in the home folder.
fn login_file(store: &str) -> Option<(PathBuf, bool)> {
    let h = sources::home();
    let root = heroic_root();
    let (rel, own) = match store {
        "epic" => ("legendaryConfig/legendary/user.json", h.join(".config/legendary/user.json")),
        "gog" => ("gog_store/auth.json", h.join(".config/gogdl/auth.json")),
        _ => ("nile_config/nile/user.json", h.join(".config/nile/user.json")),
    };
    if let Some(r) = root { let p = r.join(rel); if p.is_file() { return Some((p, true)) } }
    own.is_file().then_some((own, false))
}

pub fn tools() -> Tools {
    let one = |bin: &str, store: &str| {
        let b = find_bin(bin);
        let l = login_file(store);
        Tool { signed_in: l.is_some(), ready: b.is_some() && l.is_some(), via: b.as_ref().map(|x| x.1.to_string()).unwrap_or_default(), bin: b.map(|x| x.0.display().to_string()) }
    };
    Tools {
        heroic: heroic_root().map(|p| p.display().to_string()),
        epic: one("legendary", "epic"), gog: one("gogdl", "gog"), amazon: one("nile", "amazon"),
        steam_running: steam_running(), steam: sources::steam_roots().iter().any(|r| r.is_dir()),
    }
}

fn steam_running() -> bool { obsydyn_core::host::program_running(&["steam.exe", "steam"]) }

/// The command line that installs one game with the store's open-source tool, and the environment
/// that points the tool at Heroic's sign-in. `workers` is 0 for the tool's own choice.
pub fn cli_command(store: &str, bin: &str, app: &str, dir: &str, dlcs: bool, workers: u32, heroic: Option<&Path>) -> (Vec<String>, Vec<(String, String)>) {
    let s = |x: &str| x.to_string();
    let mut args: Vec<String> = Vec::new();
    let mut env: Vec<(String, String)> = Vec::new();
    let w = if workers > 0 { vec![s("--max-workers"), workers.to_string()] } else { vec![] };
    match store {
        "epic" => {
            args.extend([s("-y"), s("install"), s(app), s("--base-path"), s(dir), s(if dlcs { "--with-dlcs" } else { "--skip-dlcs" }), s("--skip-sdl")]);
            args.extend(w);
            if let Some(h) = heroic { let p = h.join("legendaryConfig/legendary"); if p.join("user.json").is_file() { env.push((s("LEGENDARY_CONFIG_PATH"), p.display().to_string())) } }
        }
        "gog" => {
            if let Some(h) = heroic { let a = h.join("gog_store/auth.json"); if a.is_file() { args.extend([s("--auth-config-path"), a.display().to_string()]) } }
            args.extend([s("download"), s(app), s("--platform"), s("windows"), s("--path"), s(dir)]);
            args.extend(if dlcs { vec![s("--with-dlcs")] } else { vec![s("--skip-dlcs")] });
            args.extend(w);
        }
        _ => {
            args.extend([s("install"), s("--base-path"), s(dir)]);
            args.extend(w);
            args.push(s(app));
            if let Some(h) = heroic { let p = h.join("nile_config/nile"); if p.join("user.json").is_file() { env.push((s("NILE_CONFIG_PATH"), p.display().to_string())) } }
        }
    }
    let _ = bin;
    (args, env)
}

#[derive(Serialize, Debug, Clone)]
pub struct Owned { pub store: String, pub id: String, pub title: String, pub installed: bool }

/// The games Heroic lists as owned, from its cached libraries.
pub fn owned() -> Vec<Owned> {
    let Some(root) = heroic_root() else { return vec![] };
    let mut out = Vec::new();
    for (file, store) in [("legendary_library.json", "epic"), ("gog_library.json", "gog"), ("nile_library.json", "amazon")] {
        let Ok(t) = std::fs::read_to_string(root.join("store_cache").join(file)) else { continue };
        out.extend(parse_library(&t, store));
    }
    out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    out
}

pub fn parse_library(text: &str, store: &str) -> Vec<Owned> {
    let v: serde_json::Value = serde_json::from_str(text).unwrap_or_default();
    let arr = v["library"].as_array().or_else(|| v["games"].as_array()).or_else(|| v.as_array()).cloned().unwrap_or_default();
    arr.iter().filter_map(|g| {
        let id = g["app_name"].as_str().or_else(|| g["id"].as_str()).or_else(|| g["appName"].as_str())?.to_string();
        let title = g["title"].as_str().unwrap_or(&id).to_string();
        Some(Owned { store: store.into(), id, title, installed: g["is_installed"].as_bool().unwrap_or(false) })
    }).collect()
}

// ---------------------------------------------------------------- the running manager

#[derive(Deserialize, Serialize, Debug, Clone)]
pub struct Config {
    /// a game is running: downloads wait
    pub pause_playing: bool,
    /// the connection is marked metered by the system: downloads wait
    pub pause_metered: bool,
    /// at most this many downloads of Obsydyn's own tools at once
    pub parallel: u32,
    /// fewer connections for the tools: slower, kinder to the rest of the network
    pub gentle: bool,
    /// the PC does not go to sleep by itself while downloads run (a sleeping PC cannot download)
    #[serde(default = "yes")]
    pub keep_awake: bool,
}
fn yes() -> bool { true }
impl Default for Config { fn default() -> Self { Config { pause_playing: true, pause_metered: false, parallel: 1, gentle: false, keep_awake: true } } }

#[derive(Default)]
struct Inner {
    q: Queue,
    cfg: Config,
    holds: Vec<String>,
    children: HashMap<String, Arc<Mutex<Child>>>,
    meters: HashMap<String, Meter>,
    seen_busy: Vec<String>,
    last_json: String,
    file: Option<PathBuf>,
}

static STATE: OnceLock<Arc<Mutex<Inner>>> = OnceLock::new();
fn st() -> Arc<Mutex<Inner>> { STATE.get_or_init(|| Arc::new(Mutex::new(Inner::default()))).clone() }
fn now_s() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

fn quiet(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    c.stdin(Stdio::null())
}

fn kill_tree(c: &mut Child) {
    #[cfg(windows)]
    { let _ = quiet(Command::new("taskkill").args(["/T", "/F", "/PID", &c.id().to_string()])).stdout(Stdio::null()).stderr(Stdio::null()).status(); }
    let _ = c.kill();
}

fn save(i: &Inner) {
    if let Some(f) = &i.file {
        if let Some(d) = f.parent() { let _ = std::fs::create_dir_all(d); }
        let _ = std::fs::write(f, serde_json::to_string(&i.q).unwrap_or_default());
    }
}

/// Opens a link of a store's launcher that only this module needs.
fn open_link(url: &str) -> Result<(), String> {
    let ok = url == "steam://open/downloads" || url.strip_prefix("steam://uninstall/").or_else(|| url.strip_prefix("steam://install/")).is_some_and(|s| !s.is_empty() && s.len() < 20 && s.chars().all(|c| c.is_ascii_digit()));
    if !ok { return Err("not an allowed address".into()) }
    #[cfg(windows)]
    let r = Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(not(windows))]
    let r = Command::new("xdg-open").arg(url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// Starts Steam minimised (it keeps downloading in the tray) when it is not running yet.
fn steam_quiet() {
    if steam_running() { return }
    #[cfg(windows)]
    for r in sources::steam_roots() { let e = r.join("steam.exe"); if e.is_file() { let _ = quiet(Command::new(e).arg("-silent")).spawn(); return } }
    #[cfg(not(windows))]
    { let _ = quiet(obsydyn_core::host::command("steam").arg("-silent")).spawn(); }
}

fn dir_size(p: &Path, depth: u32) -> u64 {
    if depth > 6 { return 0 }
    std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| match e.metadata() { Ok(m) if m.is_dir() => dir_size(&e.path(), depth + 1), Ok(m) => m.len(), _ => 0 }).sum()
}

pub fn drives() -> Vec<Drive> {
    let mut home = sources::home();
    if !cfg!(windows) { if let Ok(h) = std::fs::canonicalize(&home) { home = h } }
    let disks = crate::disks::real();
    let home_disk = crate::disks::holding(&disks, &home).map(|d| d.mount.clone());
    let mut list: Vec<&crate::disks::Disk> = disks.iter().filter(|d| d.total > 4_000_000_000 && d.for_games()).collect();
    // a disk that shows only system folders cannot take games, unless it is all there is
    if list.iter().any(|d| !d.system_only) { list.retain(|d| !d.system_only) }
    let mut v: Vec<Drive> = list.into_iter().map(|d| {
        let mp = d.mount.to_string_lossy().to_string();
        let on_home = if cfg!(windows) { home.starts_with(&d.mount) } else { d.system_only || home_disk.as_ref() == Some(&d.mount) };
        let games = if on_home && !cfg!(windows) { home.join("Games") } else { d.mount.join("Games") };
        let short = mp.trim_end_matches(['\\', '/']);
        let name = if d.label == crate::disks::SYSTEM { d.label.clone() } else if !d.label.is_empty() { format!("{} ({short})", d.label) } else if d.name.is_empty() { mp.clone() } else { format!("{} ({short})", d.name) };
        Drive { name, path: mp, games_dir: games.display().to_string(), free: d.free, total: d.total, aliases: d.aliases.iter().map(|a| a.to_string_lossy().to_string()).collect() }
    }).collect();
    v.sort_by(|a, b| a.path.cmp(&b.path));
    // Linux: the home disk stays first, it is the default install place
    if !cfg!(windows) { if let Some(h) = &home_disk { v.sort_by_key(|x| Path::new(&x.path) != h.as_path()) } }
    v
}

fn free_in(dir: &str) -> Option<u64> { let d = drives(); drive_for(&d, dir).map(|x| x.free) }

fn emit(h: &AppHandle, i: &mut Inner, force: bool) {
    let json = serde_json::to_string(&i.q.jobs).unwrap_or_default();
    let busy = i.q.jobs.iter().any(|j| j.state == State::Active);
    if force || busy || json != i.last_json {
        if json != i.last_json { save(i); }
        i.last_json = json;
        let _ = h.emit("obs-dl", &i.q.jobs);
    }
}

/// Steam is downloading or updating something right now.
pub(crate) fn steam_busy() -> bool { steam_manifests(true).iter().any(|(_, a)| steam_phase(a.flags) == SteamPhase::Working) }

fn steam_manifests(all: bool) -> Vec<(PathBuf, Acf)> {
    let mut out = Vec::new();
    for lib in sources::steam_libraries() {
        for e in std::fs::read_dir(&lib).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if !n.starts_with("appmanifest_") || !n.ends_with(".acf") { continue }
            if !all {
                let fresh = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|d| d < Duration::from_secs(120));
                if !fresh { continue }
            }
            if let Some(a) = std::fs::read_to_string(e.path()).ok().and_then(|t| parse_acf(&t)) { out.push((lib.clone(), a)); }
        }
    }
    out
}

fn steam_tick(i: &mut Inner, discover: bool) {
    let tracked: Vec<String> = i.q.jobs.iter().filter(|j| j.store == "steam" && j.state.open()).map(|j| j.app.clone()).collect();
    if tracked.is_empty() && !discover { return }
    let mans = steam_manifests(discover);
    let t = Instant::now();
    let clock = t.elapsed().as_secs_f64() + now_s() as f64;
    let now = now_s();
    for (lib, a) in &mans {
        let id = format!("steam:{}", a.appid);
        let phase = steam_phase(a.flags);
        let known = i.q.jobs.iter().any(|j| j.id == id && j.state.open());
        if !known {
            // something started in Steam itself shows up here too
            if matches!(phase, SteamPhase::Working | SteamPhase::Paused) && !i.q.jobs.iter().any(|j| j.id == id && matches!(j.state, State::Canceled)) {
                let mut j = Job::new("steam", &a.appid, if a.name.is_empty() { &a.appid } else { &a.name }, &id, &lib.display().to_string(), false, now);
                j.state = if phase == SteamPhase::Paused { State::Paused } else { State::Active };
                i.q.enqueue(j);
            } else { continue }
        }
        let was_busy = i.seen_busy.contains(&id);
        let (got, total) = acf_progress(a);
        let fallback = if total == 0 && phase == SteamPhase::Working { dir_size(&lib.join("downloading").join(&a.appid), 0) } else { 0 };
        let meter = i.meters.entry(id.clone()).or_default();
        let speed = meter.feed(clock, got.max(fallback));
        let Some(j) = i.q.get(&id) else { continue };
        if !j.state.open() { continue }
        if !a.name.is_empty() { j.title = a.name.clone(); }
        j.dir = lib.display().to_string();
        match phase {
            SteamPhase::Working => {
                j.state = State::Active; j.note.clear();
                if total > 0 { j.got = got; j.total = total; j.pct = fraction(got, total) } else { j.got = fallback }
                j.speed = speed; j.eta = if total > 0 { eta_secs(total - got, speed) } else { None };
                if !was_busy { let id2 = id.clone(); i.seen_busy.push(id2); }
            }
            SteamPhase::Paused => { j.state = State::Paused; j.speed = 0.0; j.eta = None; j.note = "Paused in Steam".into(); }
            SteamPhase::Waiting => { j.state = State::Queued; j.note = "Waiting in Steam's queue".into(); }
            SteamPhase::Installed => {
                let age = now.saturating_sub(j.added);
                if was_busy || age > 45 { j.state = State::Done; j.got = j.total.max(a.size_on_disk).max(j.got); j.pct = 1.0; j.speed = 0.0; j.eta = Some(0); j.note.clear(); }
            }
            _ => {}
        }
    }
    // an install that began and then vanished from Steam was cancelled there
    let present: Vec<String> = mans.iter().map(|(_, a)| a.appid.clone()).collect();
    if discover {
        for j in i.q.jobs.iter_mut().filter(|j| j.store == "steam" && j.state.open() && now.saturating_sub(j.added) > 30) {
            if i.seen_busy.contains(&j.id) && !present.contains(&j.app) && !steam_manifest_exists(&j.app) { j.state = State::Canceled; j.speed = 0.0; j.eta = None; }
        }
    }
    for j in i.q.jobs.iter_mut().filter(|j| j.store == "steam" && j.state == State::Queued && j.note.is_empty()) {
        j.note = if now.saturating_sub(j.added) > 20 { "Waiting for Steam. If its window asks where to install, answer there.".into() } else { "Starting in Steam".into() };
    }
}

fn steam_manifest_exists(app: &str) -> bool {
    sources::steam_libraries().iter().any(|l| l.join(format!("appmanifest_{app}.acf")).is_file())
}

fn metered() -> bool {
    #[cfg(windows)]
    {
        let ps = "[void][Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime];$p=[Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile();if($p){$p.GetConnectionCost().NetworkCostType}";
        quiet(Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", ps])).stderr(Stdio::null()).output().map(|o| { let s = String::from_utf8_lossy(&o.stdout).to_lowercase(); s.contains("fixed") || s.contains("variable") }).unwrap_or(false)
    }
    #[cfg(not(windows))]
    {
        quiet(obsydyn_core::host::command("nmcli").args(["-g", "GENERAL.METERED", "device", "show"])).stderr(Stdio::null()).output().map(|o| String::from_utf8_lossy(&o.stdout).lines().any(|l| l.trim().starts_with("yes"))).unwrap_or(false)
    }
}

fn start_cli(h: &AppHandle, inner: &mut Inner, id: &str) {
    let tools = tools();
    let (store, app, dir, dlcs) = match inner.q.get(id) { Some(j) => (j.store.clone(), j.app.clone(), j.dir.clone(), j.dlcs), None => return };
    let tool = match store.as_str() { "epic" => &tools.epic, "gog" => &tools.gog, _ => &tools.amazon };
    let fail = |inner: &mut Inner, why: &str| { if let Some(j) = inner.q.get(id) { j.state = State::Failed; j.note = why.into(); } };
    let Some(bin) = tool.bin.clone() else { return fail(inner, "The download tool for this store was not found") };
    if !tool.signed_in { return fail(inner, "Sign in to this store in Heroic first") }
    if let Some(f) = free_in(&dir) { if !space_ok(f, 0, 2_000_000_000) { return fail(inner, "Not enough space on that drive") } }
    let _ = std::fs::create_dir_all(&dir);
    let workers = if inner.cfg.gentle { 2 } else { 0 };
    let heroic = heroic_root();
    let (args, env) = cli_command(&store, &bin, &app, &dir, dlcs, workers, heroic.as_deref());
    let mut cmd = Command::new(&bin);
    cmd.args(&args).envs(env).stdout(Stdio::piped()).stderr(Stdio::piped());
    quiet(&mut cmd);
    let mut child = match cmd.spawn() { Ok(c) => c, Err(e) => return fail(inner, &format!("Could not start the tool: {e}")) };
    let (out, err) = (child.stdout.take(), child.stderr.take());
    let child = Arc::new(Mutex::new(child));
    inner.children.insert(id.to_string(), child.clone());
    if let Some(j) = inner.q.get(id) { j.state = State::Active; j.note.clear(); }
    let last_line = Arc::new(Mutex::new(String::new()));
    let readers: Vec<_> = [out.map(|o| Box::new(o) as Box<dyn std::io::Read + Send>), err.map(|e| Box::new(e) as Box<dyn std::io::Read + Send>)].into_iter().flatten().map(|r| {
        let (id, last) = (id.to_string(), last_line.clone());
        std::thread::spawn(move || {
            use std::io::{BufRead, BufReader};
            // the tools end progress lines with \r or \n
            let mut buf = BufReader::new(r);
            let mut line = Vec::new();
            loop {
                line.clear();
                let mut b = [0u8; 1];
                let mut done = false;
                loop {
                    match std::io::Read::read(&mut buf, &mut b) { Ok(0) | Err(_) => { done = true; break } Ok(_) => { if b[0] == b'\n' || b[0] == b'\r' { break } line.push(b[0]) } }
                }
                let _ = buf.fill_buf();
                if !line.is_empty() {
                    let text = String::from_utf8_lossy(&line).to_string();
                    let found = parse_cli_line(&text);
                    let stt = st();
                    let mut g = stt.lock().unwrap_or_else(|e| e.into_inner());
                    if found.is_empty() { if text.to_lowercase().contains("error") || text.to_lowercase().contains("critical") { *last.lock().unwrap_or_else(|e| e.into_inner()) = text.trim().chars().take(160).collect(); } }
                    if let Some(j) = g.q.get(&id) {
                        for f in found {
                            match f {
                                Cli::Percent(p) => { j.pct = p; if j.total > 0 { j.got = (p as f64 * j.total as f64) as u64 } }
                                Cli::Eta(s) => j.eta = Some(s),
                                Cli::Downloaded(m) => if j.total == 0 { j.got = (m * 1_048_576.0) as u64 },
                                Cli::Speed(m) => j.speed = m * 1_048_576.0,
                                Cli::Size(m) => { j.total = (m * 1_048_576.0) as u64; j.got = (j.pct as f64 * j.total as f64) as u64 }
                            }
                        }
                    }
                }
                if done { break }
            }
        })
    }).collect();
    let (h2, id2) = (h.clone(), id.to_string());
    std::thread::spawn(move || {
        let code = loop {
            let r = child.lock().unwrap_or_else(|e| e.into_inner()).try_wait();
            match r { Ok(Some(s)) => break Some(s.success()), Ok(None) => std::thread::sleep(Duration::from_millis(300)), Err(_) => break None }
        };
        for r in readers { let _ = r.join(); }
        let s = st();
        let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
        g.children.remove(&id2);
        let why = last_line.lock().unwrap_or_else(|e| e.into_inner()).clone();
        if let Some(j) = g.q.get(&id2) {
            // paused or cancelled by the person: the state was set before the tool was stopped
            if j.state == State::Active {
                if code == Some(true) { j.state = State::Done; j.pct = 1.0; j.got = j.total.max(j.got); j.speed = 0.0; j.eta = Some(0); }
                else { j.state = State::Failed; j.speed = 0.0; j.eta = None; j.note = if why.is_empty() { "The download tool stopped before it finished".into() } else { why }; }
            }
        }
        emit(&h2, &mut g, true);
    });
}

fn stop_child(inner: &mut Inner, id: &str) {
    if let Some(c) = inner.children.remove(id) { if let Ok(mut c) = c.lock() { kill_tree(&mut c); } }
}

/// One second of work: follow Steam, start what waits, honour the holds, tell the window.
fn tick(h: &AppHandle, n: u64) {
    let s = st();
    let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
    steam_tick(&mut g, n % 5 == 0);
    // not enough space left for what is still to come: wait and say so
    let low: Vec<String> = g.q.jobs.iter().filter(|j| !j.external && j.state == State::Active && j.total > j.got).filter(|j| free_in(&j.dir).is_some_and(|f| !space_ok(f, j.total - j.got, 200_000_000))).map(|j| j.id.clone()).collect();
    if n % 5 == 0 { for id in low { let _ = g.q.pause(&id, false); stop_child(&mut g, &id); if let Some(j) = g.q.get(&id) { j.note = "Not enough space left on the drive".into(); } } }
    let held = !g.holds.is_empty();
    let working = g.q.jobs.iter().any(|j| j.state == State::Active || (j.state == State::Queued && !j.external));
    crate::perf::keep_awake(g.cfg.keep_awake && working && !held);
    if held { let ids = g.q.hold(); for id in ids { stop_child(&mut g, &id); if let Some(j) = g.q.get(&id) { j.note = "Waiting: a game is running or the connection is metered".into(); } } }
    else { g.q.release(); }
    if !held {
        let max = g.cfg.parallel.clamp(1, 3) as usize;
        for id in g.q.to_start(max) { start_cli(h, &mut g, &id); }
    }
    emit(h, &mut g, false);
}

fn ensure(h: &AppHandle) {
    static ON: OnceLock<()> = OnceLock::new();
    if ON.set(()).is_err() { return }
    {
        let s = st();
        let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
        g.file = h.path().app_local_data_dir().ok().map(|d| d.join("dl_queue.json"));
        if let Some(q) = g.file.as_ref().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str::<Queue>(&t).ok()) {
            g.q = q;
            // what ran when Obsydyn closed waits for the person to continue it
            for j in g.q.jobs.iter_mut().filter(|j| j.state == State::Active || (j.state == State::Queued && !j.external)) { if j.external { continue } j.state = State::Paused; j.speed = 0.0; j.eta = None; j.note = "Paused when Obsydyn closed".into(); }
            for j in g.q.jobs.iter_mut().filter(|j| j.external && j.state == State::Active) { j.speed = 0.0; }
        }
    }
    let h = h.clone();
    std::thread::spawn(move || {
        let mut n = 0u64;
        loop {
            std::thread::sleep(Duration::from_secs(1));
            n += 1;
            tick(&h, n);
            // a metered connection is asked about once a minute, and only when the person wants that
            if n % 60 == 1 {
                let want = st().lock().unwrap_or_else(|e| e.into_inner()).cfg.pause_metered;
                let m = want && metered();
                let s = st();
                let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
                g.holds.retain(|x| x != "metered");
                if m { g.holds.push("metered".into()); }
            }
        }
    });
}

// ---------------------------------------------------------------- commands

#[derive(Deserialize)]
pub struct Request { pub store: String, pub app: String, pub title: String, #[serde(default)] pub game: String, #[serde(default)] pub dir: String, #[serde(default)] pub need: u64, #[serde(default)] pub dlcs: bool }

fn safe_app(a: &str) -> bool { !a.is_empty() && a.len() < 120 && a.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) }

fn snapshot(h: &AppHandle) -> Vec<Job> { ensure(h); st().lock().unwrap_or_else(|e| e.into_inner()).q.jobs.clone() }

/// Starts the manager (it follows Steam from then on) and returns the queue.
#[tauri::command(async)]
pub fn dl_list(h: AppHandle) -> Vec<Job> { snapshot(&h) }

#[tauri::command]
pub async fn dl_tools() -> Tools { tauri::async_runtime::spawn_blocking(tools).await.unwrap_or_default() }

/// The drives with free space, and Steam's libraries with theirs.
#[tauri::command]
pub async fn dl_drives() -> (Vec<Drive>, Vec<Drive>) {
    tauri::async_runtime::spawn_blocking(|| {
        let d = drives();
        let steam = sources::steam_libraries().into_iter().filter(|p| p.is_dir()).map(|p| {
            let s = p.display().to_string();
            let f = drive_for(&d, &s);
            Drive { name: s.clone(), path: s.clone(), games_dir: s, free: f.map(|x| x.free).unwrap_or(0), total: f.map(|x| x.total).unwrap_or(0), aliases: vec![] }
        }).collect();
        (d, steam)
    }).await.unwrap_or_default()
}

#[tauri::command]
pub async fn dl_owned() -> Vec<Owned> { tauri::async_runtime::spawn_blocking(owned).await.unwrap_or_default() }

/// Puts a game in the queue and, for Steam, asks Steam to install it.
#[tauri::command]
pub async fn dl_install(h: AppHandle, r: Request) -> Result<(), String> {
    ensure(&h);
    tauri::async_runtime::spawn_blocking(move || {
        if !["steam", "epic", "gog", "amazon"].contains(&r.store.as_str()) { return Err("Unknown store".to_string()) }
        if !safe_app(&r.app) { return Err("Not a valid game id".into()) }
        if r.store == "steam" {
            if !r.app.chars().all(|c| c.is_ascii_digit()) { return Err("Not a valid game id".into()) }
            if !sources::steam_roots().iter().any(|p| p.is_dir()) { return Err("Steam is not installed on this PC".into()) }
            let mut j = Job::new("steam", &r.app, &r.title, &r.game, &r.dir, false, now_s());
            j.note = "Starting in Steam".into();
            { let s = st(); let mut g = s.lock().unwrap_or_else(|e| e.into_inner()); if !g.q.enqueue(j) { return Err("It is already downloading".into()) } emit(&h, &mut g, true); }
            steam_quiet();
            // Steam needs a moment to come up before it takes the link
            if !steam_running() { std::thread::sleep(Duration::from_secs(6)); }
            return open_link(&format!("steam://install/{}", r.app));
        }
        let t = tools();
        let tool = match r.store.as_str() { "epic" => &t.epic, "gog" => &t.gog, _ => &t.amazon };
        if tool.bin.is_none() { return Err("The download tool for this store is not on this PC. Install Heroic, or use the store's own launcher.".into()) }
        if !tool.signed_in { return Err("Not signed in. Sign in to this store in Heroic, then try again.".into()) }
        let dir = if r.dir.is_empty() { drives().first().map(|d| d.games_dir.clone()).unwrap_or_default() } else { r.dir.clone() };
        if dir.is_empty() { return Err("Choose where to install it".into()) }
        // the game is put in its own folder inside the chosen one; the tools make their own, so only the base is given
        if let Some(f) = free_in(&dir) {
            let need = r.need.max(1);
            if !space_ok(f, need, 2_000_000_000) { return Err(format!("Not enough space on that drive: {} GB free", f / 1_000_000_000)) }
        }
        let j = Job::new(&r.store, &r.app, &r.title, &r.game, &dir, r.dlcs, now_s());
        let s = st();
        let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
        if !g.q.enqueue(j) { return Err("It is already in the queue".into()) }
        emit(&h, &mut g, true);
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

fn with<F: FnOnce(&mut Inner) -> Result<(), String>>(h: &AppHandle, f: F) -> Result<(), String> {
    ensure(h);
    let s = st();
    let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
    let r = f(&mut g);
    emit(h, &mut g, true);
    r
}

#[tauri::command(async)]
pub fn dl_pause(h: AppHandle, id: String) -> Result<(), String> {
    with(&h, |g| { g.q.pause(&id, false)?; stop_child(g, &id); Ok(()) })
}
#[tauri::command(async)]
pub fn dl_resume(h: AppHandle, id: String) -> Result<(), String> { with(&h, |g| g.q.resume(&id)) }
#[tauri::command(async)]
pub fn dl_cancel(h: AppHandle, id: String) -> Result<(), String> {
    with(&h, |g| { stop_child(g, &id); g.q.cancel(&id) })
}
#[tauri::command(async)]
pub fn dl_top(h: AppHandle, id: String) -> Result<(), String> { with(&h, |g| { g.q.to_front(&id); Ok(()) }) }
/// Takes finished, failed and cancelled entries off the list.
#[tauri::command(async)]
pub fn dl_clear(h: AppHandle) -> Result<(), String> { with(&h, |g| { g.q.tidy(0); Ok(()) }) }

#[tauri::command(async)]
pub fn dl_config(h: AppHandle, cfg: Config) -> Result<(), String> {
    ensure(&h);
    let s = st();
    let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
    g.cfg = cfg;
    if !g.cfg.pause_metered { g.holds.retain(|x| x != "metered"); }
    if !g.cfg.pause_playing { g.holds.retain(|x| x != "game"); }
    Ok(())
}

/// A game started or stopped: when the person chose so, downloads wait while it runs.
#[tauri::command(async)]
pub fn dl_playing(h: AppHandle, on: bool) {
    ensure(&h);
    let s = st();
    let mut g = s.lock().unwrap_or_else(|e| e.into_inner());
    g.holds.retain(|x| x != "game");
    if on && g.cfg.pause_playing { g.holds.push("game".into()); }
}

/// Opens Steam's own download page, the one place Steam's downloads can be paused.
#[tauri::command(async)]
pub fn dl_steam_page() -> Result<(), String> { steam_quiet(); open_link("steam://open/downloads") }

/// Removes a game: Steam asks the person itself; Epic goes through legendary.
#[tauri::command]
pub async fn dl_uninstall(store: String, app: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !safe_app(&app) { return Err("Not a valid game id".to_string()) }
        match store.as_str() {
            "steam" => open_link(&format!("steam://uninstall/{app}")),
            "epic" => {
                let t = tools();
                let bin = t.epic.bin.ok_or("legendary is not on this PC")?;
                let mut c = Command::new(bin);
                c.args(["-y", "uninstall", &app]);
                if let Some(h) = heroic_root() { let p = h.join("legendaryConfig/legendary"); if p.join("user.json").is_file() { c.env("LEGENDARY_CONFIG_PATH", p); } }
                let o = quiet(&mut c).output().map_err(|e| e.to_string())?;
                if o.status.success() { Ok(()) } else { Err("legendary could not remove it".into()) }
            }
            _ => Err("Remove this one in Heroic".into()),
        }
    }).await.map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- tests

#[cfg(test)]
mod tests {
    use super::*;

    const ACF: &str = r#""AppState"
{
	"appid"		"620"
	"Universe"		"1"
	"name"		"Portal 2"
	"StateFlags"		"1026"
	"installdir"		"Portal 2"
	"SizeOnDisk"		"12000000000"
	"BytesToDownload"		"1000000"
	"BytesDownloaded"		"250000"
	"BytesToStage"		"3000000"
	"BytesStaged"		"500000"
	"InstalledDepots"
	{
		"621"
		{
			"manifest"		"1"
			"size"		"99"
		}
	}
	"UserConfig"
	{
		"name"		"other"
	}
}"#;

    #[test]
    fn acf_is_read() {
        let a = parse_acf(ACF).unwrap();
        assert_eq!((a.appid.as_str(), a.name.as_str(), a.flags), ("620", "Portal 2", 1026));
        assert_eq!((a.to_download, a.downloaded, a.to_stage, a.staged), (1_000_000, 250_000, 3_000_000, 500_000));
        assert_eq!(a.installdir, "Portal 2");
        assert_eq!(a.size_on_disk, 12_000_000_000);
        assert_eq!(acf_progress(&a), (750_000, 4_000_000));
    }

    #[test]
    fn acf_without_appid_is_nothing() {
        assert!(parse_acf("\"AppState\"\n{\n}").is_none());
        assert!(parse_acf("\"appid\" \"abc\"").is_none());
    }

    #[test]
    fn steam_states() {
        assert_eq!(steam_phase(4), SteamPhase::Installed);
        assert_eq!(steam_phase(6), SteamPhase::Waiting);
        assert_eq!(steam_phase(1026), SteamPhase::Working);
        assert_eq!(steam_phase(1048576 | 2), SteamPhase::Working);
        assert_eq!(steam_phase(518), SteamPhase::Paused);
        assert_eq!(steam_phase(2048 | 4), SteamPhase::Removing);
        assert_eq!(steam_phase(1), SteamPhase::Other);
        // a game that is installed and updating counts as working
        assert_eq!(steam_phase(4 | 1024), SteamPhase::Working);
    }

    #[test]
    fn meter_smooths_and_resets() {
        let mut m = Meter::default();
        assert_eq!(m.feed(0.0, 0), 0.0);
        assert_eq!(m.feed(1.0, 1000), 1000.0);
        let s = m.feed(2.0, 3000);
        assert!((s - 1300.0).abs() < 1.0, "{s}");
        // too soon: unchanged
        assert_eq!(m.feed(2.1, 9999), s);
        // bytes went backwards (restart): speed drops to zero
        assert_eq!(m.feed(3.0, 100), 0.0);
    }

    #[test]
    fn eta_and_fraction() {
        assert_eq!(eta_secs(1000, 100.0), Some(10));
        assert_eq!(eta_secs(1001, 100.0), Some(11));
        assert_eq!(eta_secs(1000, 0.0), None);
        assert_eq!(eta_secs(0, 0.0), Some(0));
        assert_eq!(fraction(50, 200), 0.25);
        assert_eq!(fraction(5, 0), 0.0);
        assert_eq!(fraction(500, 200), 1.0);
    }

    #[test]
    fn cli_lines() {
        assert_eq!(parse_cli_line("[DLManager] INFO: = Progress: 12.34% (123/456), Running for 00:00:10, ETA: 00:01:05"), vec![Cli::Percent(0.1234), Cli::Eta(65)]);
        assert_eq!(parse_cli_line("[DLManager] INFO: = Downloaded: 123.40 MiB, Written: 120.00 MiB"), vec![Cli::Downloaded(123.4)]);
        assert_eq!(parse_cli_line("[DLManager] INFO:  + Download\t- 11.25 MiB/s (raw) / 8.80 MiB/s (decompressed)"), vec![Cli::Speed(11.25)]);
        assert_eq!(parse_cli_line("[cli] INFO: Download size: 1024.50 MiB"), vec![Cli::Size(1024.5)]);
        assert!(parse_cli_line("[cli] INFO: Preparing download").is_empty());
    }

    fn job(id: &str) -> Job { Job::new(if id.starts_with("steam") { "steam" } else { "epic" }, id.split(':').nth(1).unwrap(), id, "", "D:/Games", false, 1) }

    #[test]
    fn queue_order_and_limit() {
        let mut q = Queue::default();
        assert!(q.enqueue(job("epic:a")));
        assert!(q.enqueue(job("epic:b")));
        assert!(q.enqueue(job("steam:1")));
        assert!(!q.enqueue(job("epic:a")), "no twice");
        // Steam is not started by Obsydyn
        assert_eq!(q.to_start(1), vec!["epic:a"]);
        assert_eq!(q.to_start(2), vec!["epic:a", "epic:b"]);
        q.get("epic:a").unwrap().state = State::Active;
        assert_eq!(q.to_start(1), Vec::<String>::new());
        assert_eq!(q.to_start(2), vec!["epic:b"]);
        q.enqueue(job("epic:c"));
        q.to_front("epic:c");
        let order: Vec<&str> = q.jobs.iter().filter(|j| j.state == State::Queued && !j.external).map(|j| j.id.as_str()).collect();
        assert_eq!(order, vec!["epic:c", "epic:b"]);
    }

    #[test]
    fn pause_resume_cancel() {
        let mut q = Queue::default();
        q.enqueue(job("epic:a"));
        q.enqueue(job("steam:1"));
        q.get("epic:a").unwrap().state = State::Active;
        assert!(q.pause("steam:1", false).is_err(), "Steam pauses itself");
        q.pause("epic:a", false).unwrap();
        assert_eq!(q.jobs[0].state, State::Paused);
        assert!(!q.jobs[0].auto_paused);
        q.resume("epic:a").unwrap();
        assert_eq!(q.jobs[0].state, State::Queued);
        q.cancel("epic:a").unwrap();
        assert_eq!(q.jobs[0].state, State::Canceled);
        // a cancelled one can be queued again
        assert!(q.enqueue(job("epic:a")));
        assert_eq!(q.jobs.iter().filter(|j| j.id == "epic:a").count(), 1);
        assert!(q.pause("nothing", false).is_err());
    }

    #[test]
    fn hold_and_release_only_touch_what_obsydyn_paused() {
        let mut q = Queue::default();
        q.enqueue(job("epic:a"));
        q.enqueue(job("epic:b"));
        q.get("epic:a").unwrap().state = State::Active;
        q.get("epic:b").unwrap().state = State::Active;
        q.pause("epic:b", false).unwrap();
        assert_eq!(q.hold(), vec!["epic:a"]);
        q.release();
        assert_eq!(q.get("epic:a").unwrap().state, State::Queued);
        assert_eq!(q.get("epic:b").unwrap().state, State::Paused, "the person's own pause stays");
    }

    #[test]
    fn tidy_keeps_open_ones() {
        let mut q = Queue::default();
        for n in ["epic:a", "epic:b", "epic:c"] { q.enqueue(job(n)); }
        q.get("epic:a").unwrap().state = State::Done;
        q.get("epic:b").unwrap().state = State::Failed;
        q.tidy(1);
        let ids: Vec<&str> = q.jobs.iter().map(|j| j.id.as_str()).collect();
        assert_eq!(ids, vec!["epic:b", "epic:c"]);
        q.tidy(0);
        assert_eq!(q.jobs.len(), 1);
    }

    #[test]
    fn space_and_drives() {
        assert!(space_ok(10, 5, 5));
        assert!(!space_ok(9, 5, 5));
        let d = |p: &str, f| Drive { name: p.into(), path: p.into(), games_dir: format!("{p}Games"), free: f, total: 100, aliases: vec![] };
        let v = vec![d("C:\\", 1), d("D:\\", 2), d("/", 3), d("/mnt/games", 4)];
        assert_eq!(drive_for(&v, "d:/Games/Portal").unwrap().free, 2);
        assert_eq!(drive_for(&v, "C:\\Users\\me").unwrap().free, 1);
        assert_eq!(drive_for(&v, "/mnt/games/x").unwrap().free, 4);
        assert_eq!(drive_for(&v, "/home/me").unwrap().free, 3);
        assert!(drive_for(&v, "E:\\x").is_none());
    }

    #[test]
    fn commands_match_what_heroic_runs() {
        let (a, _) = cli_command("epic", "legendary", "Sugar", "D:/Games", false, 2, None);
        assert_eq!(a, vec!["-y", "install", "Sugar", "--base-path", "D:/Games", "--skip-dlcs", "--skip-sdl", "--max-workers", "2"]);
        let (a, _) = cli_command("gog", "gogdl", "123", "D:/Games", true, 0, None);
        assert_eq!(a, vec!["download", "123", "--platform", "windows", "--path", "D:/Games", "--with-dlcs"]);
        let (a, _) = cli_command("amazon", "nile", "amzn1.x", "D:/Games", false, 0, None);
        assert_eq!(a, vec!["install", "--base-path", "D:/Games", "amzn1.x"]);
    }

    #[test]
    fn heroic_library_is_read() {
        let l = parse_library(r#"{"library":[{"app_name":"Sugar","title":"Rocket League","is_installed":true},{"app_name":"x","title":"Other"}]}"#, "epic");
        assert_eq!(l.len(), 2);
        assert!(l[0].installed && !l[1].installed);
        assert!(parse_library("not json", "gog").is_empty());
    }
}
