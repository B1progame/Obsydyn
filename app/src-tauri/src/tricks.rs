//! Windows components and per-game Wine tools on Linux: winetricks verbs for a game's own Windows
//! folder (through umu-launcher, or system winetricks for plain Wine), protontricks for Steam games
//! (the program or its Flatpak, also from inside Obsydyn's own Flatpak through the host), winecfg,
//! the registry editor, another .exe in the same folder, a log and the folder reset.
//! Everything that builds a command is plain code without `cfg`, so it is tested on every system; only
//! starting programs depends on the platform. Commands are argument lists, never shell text, and every
//! verb and DLL name passes a strict character check first.
//! Sources: winetricks (`winetricks -q`, `winetricks.log` in the prefix, verbs checked against its
//! source), umu-launcher's man page (`umu-run winetricks ...` needs GE-Proton or UMU-Proton),
//! protontricks' README (`protontricks <APPID> <ACTIONS>`, parameters go to winetricks; `protontricks-launch`;
//! Flatpak id com.github.Matoking.protontricks), Wine's `WINEDLLOVERRIDES`, Proton's and GE-Proton's READMEs.

use crate::umu::{self, Cfg, Tools};
use crate::{err, Shared};
use obsydyn_core::run::LaunchSpec;
use serde::Serialize;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Stdio};
use std::sync::{LazyLock, Mutex};

pub const FLATPAK_ID: &str = "com.github.Matoking.protontricks";

// ---- names that may reach a command line ----

/// A winetricks verb: letters, digits, `_` and `.`, starting with a letter or digit (so it can never be an option).
pub fn valid_verb(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=40).contains(&b.len()) && b[0].is_ascii_alphanumeric() && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'.'))
}

/// Verbs separated by spaces, commas or semicolons: all valid, no repeats, at most 16. None when one is not allowed.
pub fn verb_list(text: &str) -> Option<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for v in text.split(|c: char| c.is_whitespace() || c == ',' || c == ';').filter(|v| !v.is_empty()) {
        if !valid_verb(v) { return None }
        if !out.iter().any(|o| o == v) { out.push(v.to_string()) }
    }
    (!out.is_empty() && out.len() <= 16).then_some(out)
}

/// A DLL name for `WINEDLLOVERRIDES`: letters, digits, `_` and `-`, no extension, no path.
pub fn valid_dll(s: &str) -> bool {
    let b = s.as_bytes();
    (1..=32).contains(&b.len()) && b[0].is_ascii_alphanumeric() && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
}

/// DLL names from text (spaces, commas or semicolons; a trailing `.dll` is dropped); anything not allowed is left out.
pub fn dll_names(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in text.split(|c: char| c.is_whitespace() || c == ',' || c == ';').filter(|t| !t.is_empty()) {
        let t = t.to_ascii_lowercase();
        let t = t.strip_suffix(".dll").unwrap_or(&t).to_string();
        if valid_dll(&t) && !out.contains(&t) { out.push(t) }
    }
    out.truncate(16);
    out
}

/// `WINEDLLOVERRIDES` for names that should load the game's own copy first and Wine's after it:
/// `dinput8=n,b;version=n,b` ("n,b" is native, then builtin, as Wine's documentation writes it).
pub fn dll_overrides(names: &[String]) -> String {
    names.iter().filter(|n| valid_dll(n)).map(|n| format!("{n}=n,b")).collect::<Vec<_>>().join(";")
}

// ---- what is installed in a prefix ----

/// The verbs winetricks wrote down in `winetricks.log` (one per line), each once, in order.
pub fn parse_log(text: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for l in text.lines() {
        let t = l.trim();
        if t.is_empty() || t.starts_with('#') { continue }
        let v = t.split_whitespace().next().unwrap_or("");
        if valid_verb(v) && !out.iter().any(|o| o == v) { out.push(v.to_string()) }
    }
    out
}

/// The folder holding the Windows files: `pfx` inside a Proton folder, else the folder itself.
pub fn wine_dir(prefix: &Path) -> PathBuf {
    if prefix.join("pfx/drive_c").is_dir() || prefix.join("pfx/system.reg").is_file() { prefix.join("pfx") } else { prefix.to_path_buf() }
}

pub fn installed(prefix: &Path) -> Vec<String> {
    parse_log(&std::fs::read_to_string(wine_dir(prefix).join("winetricks.log")).unwrap_or_default())
}

/// The newest `steam-*.log` Proton wrote (`PROTON_LOG=1`): in the game's own folder first, then the home folder.
pub fn latest_log(dirs: &[PathBuf]) -> Option<PathBuf> {
    let mut best: Option<(std::time::SystemTime, PathBuf)> = None;
    for d in dirs {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if !(n.starts_with("steam-") && n.ends_with(".log")) { continue }
            let t = e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
            if best.as_ref().map_or(true, |(b, _)| t > *b) { best = Some((t, e.path())) }
        }
        if best.is_some() { break }
    }
    best.map(|(_, p)| p)
}

// ---- Steam games ----

/// A Steam app id: digits only.
pub fn appid_ok(s: &str) -> bool { !s.is_empty() && s.len() <= 12 && s.bytes().all(|b| b.is_ascii_digit()) }

/// Steam's Windows folder for a game: `<library>/compatdata/<appid>` with a `pfx` inside, in the first library that has one.
/// `libs` are the `steamapps` folders.
pub fn steam_compat(libs: &[PathBuf], appid: &str) -> Option<PathBuf> {
    if !appid_ok(appid) { return None }
    libs.iter().map(|l| l.join("compatdata").join(appid)).find(|p| p.join("pfx").is_dir())
}

/// protontricks: the program, or its Flatpak.
#[derive(Clone, Debug, PartialEq)]
pub enum Pt { Native(PathBuf), Flatpak }

impl Pt {
    pub fn name(&self) -> &'static str { match self { Pt::Native(_) => "native", Pt::Flatpak => "flatpak" } }
}

/// The program and arguments for `protontricks <appid> <tail...>`.
pub fn pt_command(pt: &Pt, appid: &str, tail: &[String]) -> (PathBuf, Vec<String>) {
    match pt {
        Pt::Native(p) => (p.clone(), std::iter::once(appid.to_string()).chain(tail.iter().cloned()).collect()),
        Pt::Flatpak => (PathBuf::from("flatpak"), ["run".to_string(), FLATPAK_ID.to_string(), appid.to_string()].into_iter().chain(tail.iter().cloned()).collect()),
    }
}

/// The program and arguments that start a Windows program in a Steam game's folder (`protontricks-launch --appid`).
pub fn pt_launch(pt: &Pt, appid: &str, exe: &str) -> (PathBuf, Vec<String>) {
    match pt {
        Pt::Native(p) => (p.with_file_name("protontricks-launch"), vec!["--appid".into(), appid.into(), exe.into()]),
        Pt::Flatpak => (PathBuf::from("flatpak"), vec!["run".into(), "--command=protontricks-launch".into(), FLATPAK_ID.into(), "--appid".into(), appid.into(), exe.into()]),
    }
}

fn flatpak_has(id: &str) -> bool {
    obsydyn_core::host::command("flatpak").args(["info", id]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
}

pub fn flatpak_present() -> bool {
    obsydyn_core::host::command("flatpak").arg("--version").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
}

pub fn find_protontricks() -> Option<Pt> {
    if cfg!(windows) { return None }
    crate::proton::on_path("protontricks").map(Pt::Native).or_else(|| flatpak_has(FLATPAK_ID).then_some(Pt::Flatpak))
}

fn steam_open() -> bool {
    if cfg!(windows) { return false }
    obsydyn_core::host::command("pgrep").args(["-x", "steam"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
}

// ---- the commands ----

pub enum Backend<'a> {
    /// a game Obsydyn starts itself, through umu-launcher
    Umu(&'a Tools),
    /// a Steam game: protontricks, by app id
    Steam { pt: &'a Pt, appid: &'a str },
    /// plain Wine: the system's winetricks
    Wine { winetricks: &'a Path, wine: Option<&'a Path> },
}

/// Environment for Wine's own tools in a folder: the prefix, and the chosen build when a launcher uses one.
fn wine_env(prefix: &Path, wine: Option<&Path>) -> Vec<(String, String)> {
    let mut env = vec![("WINEPREFIX".to_string(), prefix.to_string_lossy().to_string())];
    if let Some(w) = wine {
        env.push(("WINE".into(), w.to_string_lossy().into()));
        if let Some(ws) = w.parent().map(|d| d.join("wineserver")).filter(|p| p.is_file()) { env.push(("WINESERVER".into(), ws.to_string_lossy().into())) }
    }
    env
}

fn set(env: &mut Vec<(String, String)>, k: &str, v: &str) {
    env.retain(|(e, _)| e != k);
    env.push((k.into(), v.into()));
}

/// umu's winetricks needs GE-Proton or UMU-Proton (its man page): the game's own choice when it is one,
/// else the newest one found, else the one umu fetches by itself.
pub fn tricks_proton(cfg: &Cfg, detected: &[PathBuf]) -> String {
    let ok = |s: &str| s.contains("GE-Proton") || s.contains("UMU-Proton");
    if let Some(p) = umu::proton_path(&cfg.proton, detected).filter(|p| ok(p)) { return p }
    detected.iter().map(|p| p.to_string_lossy().to_string()).find(|p| ok(p)).unwrap_or_else(|| "GE-Proton".into())
}

fn umu_env(prefix: &Path, cfg: &Cfg, detected: &[PathBuf]) -> Vec<(String, String)> {
    let mut env = umu::game_env(prefix, cfg, detected, false, None);
    set(&mut env, "PROTONPATH", &tricks_proton(cfg, detected));
    env
}

/// `winetricks -q <verbs>` in the game's folder. `-q` (unattended) so nothing waits for a click.
pub fn components_spec(b: &Backend, verbs: &[String], prefix: &Path, cfg: &Cfg, detected: &[PathBuf]) -> Option<LaunchSpec> {
    if verbs.is_empty() || verbs.iter().any(|v| !valid_verb(v)) { return None }
    let mut tail = vec!["-q".to_string()];
    tail.extend(verbs.iter().cloned());
    Some(match b {
        Backend::Umu(t) => LaunchSpec { program: t.umu.clone(), args: std::iter::once("winetricks".to_string()).chain(tail).collect(), env: umu_env(prefix, cfg, detected), ..Default::default() },
        Backend::Steam { pt, appid } => { let (program, args) = pt_command(pt, appid, &tail); LaunchSpec { program, args, ..Default::default() } }
        Backend::Wine { winetricks, wine } => LaunchSpec { program: winetricks.to_path_buf(), args: tail, env: wine_env(prefix, *wine), ..Default::default() },
    })
}

/// `winecfg` or the registry editor in the game's folder. Only these two names pass.
pub fn tool_spec(b: &Backend, tool: &str, prefix: &Path, cfg: &Cfg, detected: &[PathBuf]) -> Option<LaunchSpec> {
    if tool != "winecfg" && tool != "regedit" { return None }
    Some(match b {
        Backend::Umu(t) => LaunchSpec { program: t.umu.clone(), args: vec![tool.into()], env: umu_env(prefix, cfg, detected), ..Default::default() },
        Backend::Steam { pt, appid } => { let (program, args) = pt_command(pt, appid, &[tool.to_string()]); LaunchSpec { program, args, ..Default::default() } }
        Backend::Wine { wine, .. } => LaunchSpec { program: wine.map(|w| w.to_path_buf()).unwrap_or_else(|| PathBuf::from("wine")), args: vec![tool.into()], env: wine_env(prefix, *wine), ..Default::default() },
    })
}

/// A Windows program (a patch, an installer, a mod tool) started in the same folder as the game.
pub fn exe_spec(b: &Backend, exe: &Path, prefix: &Path, cfg: &Cfg, detected: &[PathBuf]) -> Option<LaunchSpec> {
    let ext = exe.extension()?.to_string_lossy().to_lowercase();
    if !["exe", "msi", "bat"].contains(&ext.as_str()) { return None }
    let cwd = exe.parent().map(|p| p.to_path_buf());
    Some(match b {
        Backend::Umu(t) => umu::installer_spec(exe, prefix, cfg, detected, t),
        Backend::Steam { pt, appid } => { let (program, args) = pt_launch(pt, appid, &exe.to_string_lossy()); LaunchSpec { program, args, cwd, ..Default::default() } }
        Backend::Wine { wine, .. } => {
            let args = if ext == "msi" { vec!["msiexec".into(), "/i".into(), exe.to_string_lossy().to_string()] } else { vec![exe.to_string_lossy().to_string()] };
            LaunchSpec { program: wine.map(|w| w.to_path_buf()).unwrap_or_else(|| PathBuf::from("wine")), args, cwd, env: wine_env(prefix, *wine), ..Default::default() }
        }
    })
}

// ---- resetting a prefix: moved aside, never deleted ----

/// (year, month, day, hour, minute, second) in UTC from Unix seconds.
pub fn civil(secs: u64) -> (i64, u32, u32, u32, u32, u32) {
    let days = (secs / 86400) as i64;
    let rest = secs % 86400;
    // Howard Hinnant's days-to-civil
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d, (rest / 3600) as u32, (rest % 3600 / 60) as u32, (rest % 60) as u32)
}

/// `<name>.old-20261216-101500`: the dot cannot occur in a prefix name, so it never collides with another game's folder.
pub fn aside_name(name: &str, secs: u64) -> String {
    let (y, mo, d, h, mi, s) = civil(secs);
    format!("{name}.old-{y:04}{mo:02}{d:02}-{h:02}{mi:02}{s:02}")
}

/// Moves a game's prefix next to itself under a dated name. Only a direct child of the prefixes folder moves.
pub fn move_aside(root: &Path, prefix: &Path, secs: u64) -> Result<PathBuf, String> {
    if prefix.parent() != Some(root) || prefix == root { return Err("Not a prefix folder".into()) }
    if !prefix.is_dir() { return Err("This game has no Windows folder yet.".into()) }
    let name = prefix.file_name().ok_or("Not a prefix folder")?.to_string_lossy().to_string();
    let mut to = root.join(aside_name(&name, secs));
    let mut n = 2;
    while to.exists() { to = root.join(format!("{}-{n}", aside_name(&name, secs))); n += 1 }
    std::fs::rename(prefix, &to).map_err(err)?;
    Ok(to)
}

pub fn unix_now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

// ---- the running job, with progress ----

#[derive(Serialize, Clone, Debug, Default)]
pub struct Job {
    pub active: bool,
    pub game: String,
    /// "components" or "install" (protontricks)
    pub what: String,
    pub verbs: Vec<String>,
    /// the last thing the tool said
    pub line: String,
    pub tail: Vec<String>,
    pub ok: bool,
    pub cancelled: bool,
    /// verbs found in the prefix's winetricks.log afterwards, and the ones that are not
    pub done: Vec<String>,
    pub missing: Vec<String>,
    pub error: String,
}

static JOB: LazyLock<Mutex<Job>> = LazyLock::new(Default::default);
static CHILD: LazyLock<Mutex<Option<Child>>> = LazyLock::new(Default::default);
static CANCEL: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { m.lock().unwrap_or_else(|e| e.into_inner()) }

fn publish(h: &tauri::AppHandle, f: impl FnOnce(&mut Job)) {
    use tauri::Emitter;
    let snap = { let mut j = lock(&JOB); f(&mut j); j.clone() };
    let _ = h.emit("obs-tricks", &snap);
}

/// Terminal control sequences and the like out of a line, cut to a readable length.
pub fn clean_line(s: &str) -> String {
    let mut out = String::new();
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c == '\u{1b}' { if it.peek() == Some(&'[') { it.next(); while let Some(n) = it.next() { if n.is_ascii_alphabetic() { break } } } continue }
        if !c.is_control() { out.push(c) }
    }
    let t = out.trim();
    t.chars().take(180).collect()
}

/// Runs a command in the background with its output going to the job. `after` runs when it has ended.
fn run_job(h: tauri::AppHandle, spec: LaunchSpec, game: String, what: &str, verbs: Vec<String>, prefix: Option<PathBuf>) -> Result<(), String> {
    {
        let mut j = lock(&JOB);
        if j.active { return Err("Something is already being installed. Wait for it to end.".into()) }
        *j = Job { active: true, game: game.clone(), what: what.into(), verbs: verbs.clone(), ..Default::default() };
    }
    CANCEL.store(false, std::sync::atomic::Ordering::Relaxed);
    let mut cmd = obsydyn_core::host::command_in(&spec.program, spec.args.iter(), spec.cwd.as_deref().filter(|d| d.is_dir()), &spec.env);
    cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => { publish(&h, |j| { j.active = false; j.error = format!("Could not start it: {e}") }); return Err(format!("Could not start it: {e}")) }
    };
    let (tx, rx) = std::sync::mpsc::channel::<String>();
    for pipe in [child.stdout.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>), child.stderr.take().map(|p| Box::new(p) as Box<dyn std::io::Read + Send>)].into_iter().flatten() {
        let tx = tx.clone();
        std::thread::spawn(move || { for l in BufReader::new(pipe).split(b'\n').flatten() { let _ = tx.send(clean_line(&String::from_utf8_lossy(&l))); } });
    }
    drop(tx);
    *lock(&CHILD) = Some(child);
    publish(&h, |_| {});
    std::thread::spawn(move || {
        let mut last_emit = std::time::Instant::now();
        let status = loop {
            while let Ok(l) = rx.recv_timeout(std::time::Duration::from_millis(150)) {
                if l.is_empty() { continue }
                let quick = last_emit.elapsed() < std::time::Duration::from_millis(200);
                if quick { let mut j = lock(&JOB); j.line = l.clone(); j.tail.push(l); if j.tail.len() > 60 { j.tail.remove(0); } }
                else { last_emit = std::time::Instant::now(); publish(&h, |j| { j.line = l.clone(); j.tail.push(l); if j.tail.len() > 60 { j.tail.remove(0); } }) }
            }
            let done = { let mut c = lock(&CHILD); match c.as_mut() { Some(ch) => ch.try_wait().ok().flatten().map(|s| s.success()), None => Some(false) } };
            if let Some(ok) = done { break ok }
        };
        // what was left in the pipes
        while let Ok(l) = rx.try_recv() { if !l.is_empty() { let mut j = lock(&JOB); j.line = l.clone(); j.tail.push(l); if j.tail.len() > 60 { j.tail.remove(0); } } }
        *lock(&CHILD) = None;
        let cancelled = CANCEL.load(std::sync::atomic::Ordering::Relaxed);
        let have = prefix.as_deref().map(installed).unwrap_or_default();
        let (done, missing): (Vec<String>, Vec<String>) = verbs.iter().cloned().partition(|v| have.contains(v));
        publish(&h, |j| {
            j.active = false;
            j.cancelled = cancelled;
            j.ok = status && !cancelled && (j.what != "components" || missing.is_empty());
            if j.what == "components" { j.done = done; j.missing = missing }
            if !status && !cancelled { j.error = if j.what == "install" { "protontricks could not be installed. Check the connection and try again.".into() } else { "winetricks stopped with an error. The lines below say why.".into() } }
        });
    });
    Ok(())
}

pub fn cancel() {
    CANCEL.store(true, std::sync::atomic::Ordering::Relaxed);
    if let Some(c) = lock(&CHILD).as_mut() {
        // killing flatpak-spawn leaves the tool running on the PC; SIGINT is passed on to its whole process group
        #[cfg(target_os = "linux")]
        if obsydyn_core::host::in_flatpak() {
            unsafe { libc::kill(c.id() as libc::pid_t, libc::SIGINT) };
            return;
        }
        let _ = c.kill();
    }
}

// ---- finding out what can be done for a game ----

/// Where a game's tools run. Not `Backend`, which only borrows.
enum Found {
    Umu(Tools),
    Steam { pt: Pt, appid: String },
    Wine { winetricks: PathBuf, wine: Option<PathBuf> },
}

struct Ctx {
    found: Option<Found>,
    prefix: PathBuf,
    cfg: Cfg,
    detected: Vec<PathBuf>,
    steam: bool,
    /// "" when it can go ahead, else why not
    why: &'static str,
    pt: Option<Pt>,
    /// who owns the game's settings: obsydyn, steam, steamshortcut, heroic, lutris, bottles
    who: &'static str,
    /// no section for this kind of game
    hidden: bool,
    /// the launcher whose own settings do it instead: (launcher, reason, runs as a Flatpak)
    launcher: Option<(&'static str, &'static str, bool)>,
}

fn prefixes_root(h: &tauri::AppHandle) -> Result<PathBuf, String> { use tauri::Manager; Ok(h.path().app_data_dir().map_err(err)?.join("prefixes")) }

fn context(app: &Shared, h: &tauri::AppHandle, id: &str) -> Result<Ctx, String> {
    use crate::tricksplan::{choose, Env, GameInfo, LutrisRoot, No, Runner};
    let (mut cfg, game) = {
        let a = app.lock().map_err(err)?;
        let g = a.store.get_game(&obsydyn_core::GameId(id.to_string())).ok().flatten();
        (umu::load_cfg(&a, id), g)
    };
    let roots = crate::sources::steam_roots();
    let detected = crate::proton::protons(&roots);
    let pt = find_protontricks();
    let blank = |why: &'static str, hidden: bool, launcher: Option<(&'static str, &'static str, bool)>, who: &'static str, steam: bool, prefix: PathBuf| Ctx { found: None, prefix, cfg: Cfg::default(), detected: vec![], steam, why, pt: None, who, hidden, launcher };
    if cfg!(windows) { return Ok(Ctx { found: None, prefix: PathBuf::new(), cfg, detected, steam: false, why: "not_linux", pt, who: "", hidden: false, launcher: None }) }
    let Some(game) = game else { return Ok(blank("", true, None, "", false, PathBuf::new())) };
    let hm = crate::sources::home();
    let info = GameInfo { id: id.to_string(), source: game.source.key().to_string(), native_id: game.native_id.clone().unwrap_or_default(), exe: game.exe.clone() };
    let env = Env {
        prefixes: prefixes_root(h)?, steam_libs: crate::sources::steam_libraries(), heroic_roots: crate::sources::heroic_roots_pub(),
        lutris: vec![
            LutrisRoot { data: hm.join(".local/share/lutris"), config: hm.join(".config/lutris"), flatpak: false },
            LutrisRoot { data: hm.join(".var/app/net.lutris.Lutris/data/lutris"), config: hm.join(".var/app/net.lutris.Lutris/config/lutris"), flatpak: true },
        ],
        bottles: vec![hm.join(".local/share/bottles"), hm.join(".var/app/com.usebottles.bottles/data/bottles")],
        home: hm, umu: umu::find_umu().is_some(), winetricks: crate::proton::on_path("winetricks").is_some(), wine: crate::proton::on_path("wine").is_some(),
        protontricks: pt.is_some(), direct_proton: !detected.is_empty(),
    };
    let plan = match choose(&info, &env) {
        Ok(p) => p,
        Err(No::Hidden) => return Ok(blank("", true, None, "", false, PathBuf::new())),
        Err(No::Why(w)) => {
            let steam = info.id.starts_with("steam:") || info.native_id.starts_with("steamsc:");
            return Ok(Ctx { found: None, prefix: PathBuf::new(), cfg, detected, steam, why: w, pt, who: if steam { "steam" } else { "obsydyn" }, hidden: false, launcher: None });
        }
        Err(No::Launcher(l, r, f)) => return Ok(Ctx { found: None, prefix: PathBuf::new(), cfg, detected, steam: false, why: "launcher", pt, who: l, hidden: false, launcher: Some((l, r, f)) }),
    };
    let steam = matches!(plan.runner, Runner::Steam { .. });
    let (found, prefix) = match plan.runner {
        Runner::Steam { appid, prefix } => (pt.clone().map(|p| Found::Steam { pt: p, appid }), prefix),
        Runner::Umu { prefix, proton } => {
            if let Some(p) = proton { cfg.proton = p }
            let t = Tools { umu: umu::find_umu().ok_or("umu-launcher is not installed.")?, mangohud: false, gamemode: None };
            (Some(Found::Umu(t)), prefix)
        }
        Runner::Wine { prefix, wine } => (crate::proton::on_path("winetricks").map(|w| Found::Wine { winetricks: w, wine }), prefix),
    };
    Ok(Ctx { found, prefix, cfg, detected, steam, why: "", pt, who: plan.who, hidden: false, launcher: None })
}

impl Ctx {
    fn backend(&self) -> Option<Backend<'_>> {
        Some(match self.found.as_ref()? {
            Found::Umu(t) => Backend::Umu(t),
            Found::Steam { pt, appid } => Backend::Steam { pt, appid },
            Found::Wine { winetricks, wine } => Backend::Wine { winetricks, wine: wine.as_deref() },
        })
    }
}

fn running(app: &Shared, id: &str) -> bool { app.lock().map(|a| a.runs.contains_key(id)).unwrap_or(false) }

#[derive(Serialize)]
pub struct Status {
    /// "umu", "steam", "wine" or "none"
    pub kind: String,
    pub ready: bool,
    /// why it is not: not_linux, no_prefix, no_protontricks, umu_missing, no_tools, no_winetricks, game_running
    pub why: String,
    pub prefix: String,
    pub prefix_exists: bool,
    pub installed: Vec<String>,
    pub steam: bool,
    pub steam_open: bool,
    pub game_running: bool,
    /// "", "native" or "flatpak"
    pub protontricks: String,
    /// a Flatpak program exists on this system, so protontricks can be set up
    pub flatpak: bool,
    /// obsydyn, steam, steamshortcut, heroic, lutris, bottles
    pub who: String,
    /// this kind of game has no section
    pub hidden: bool,
    /// the launcher whose own settings do this: heroic, lutris or bottles
    pub launcher: String,
    pub launcher_why: String,
    pub launcher_flatpak: bool,
}

#[tauri::command(async)]
pub fn tricks_status(app: Shared, h: tauri::AppHandle, id: String) -> Result<Status, String> {
    let c = context(&app, &h, &id)?;
    let game_running = running(&app, &id);
    let kind = match &c.found { Some(Found::Umu(_)) => "umu", Some(Found::Steam { .. }) => "steam", Some(Found::Wine { .. }) => "wine", None => if c.steam { "steam" } else { "none" } };
    let why = if game_running && !c.why.is_empty() { c.why } else if game_running { "game_running" } else { c.why };
    Ok(Status {
        kind: kind.into(), ready: why.is_empty(), why: why.into(),
        prefix_exists: c.prefix.is_dir(), installed: if c.prefix.is_dir() { installed(&c.prefix) } else { vec![] },
        prefix: c.prefix.to_string_lossy().into(), steam: c.steam,
        steam_open: c.steam && steam_open(), game_running,
        protontricks: c.pt.as_ref().map(|p| p.name()).unwrap_or("").into(),
        flatpak: c.pt.is_none() && flatpak_present(),
        who: c.who.into(), hidden: c.hidden,
        launcher: c.launcher.map(|l| l.0).unwrap_or("").into(), launcher_why: c.launcher.map(|l| l.1).unwrap_or("").into(), launcher_flatpak: c.launcher.map(|l| l.2).unwrap_or(false),
    })
}

fn checked(app: &Shared, h: &tauri::AppHandle, id: &str) -> Result<Ctx, String> {
    let c = context(app, h, id)?;
    if running(app, id) { return Err("Close the game first. It is using its Windows folder.".into()) }
    match c.why {
        "" => Ok(c),
        "not_linux" => Err("Windows components are for Windows games on Linux.".into()),
        "no_prefix" => Err("This game has no Windows folder yet. Start it once through Steam, then try again.".into()),
        "no_prefix_launcher" => Err("This game's Windows folder is not there yet. Start the game once from its launcher, then try again.".into()),
        "launcher" => Err("The launcher that starts this game keeps its settings. Open them there.".into()),
        "no_protontricks" => Err("protontricks is not set up yet.".into()),
        "umu_missing" => Err("umu-launcher is not installed.".into()),
        "no_winetricks" => Err("winetricks is not installed.".into()),
        _ => Err("Nothing to run Windows programs with was found on this PC.".into()),
    }
}

/// Installs Windows components (winetricks verbs) in the game's folder. Progress comes as `obs-tricks`.
#[tauri::command(async)]
pub fn tricks_start(app: Shared, h: tauri::AppHandle, id: String, verbs: Vec<String>) -> Result<(), String> {
    start_verbs(&app, &h, &id, &verbs)
}

pub fn start_verbs(app: &Shared, h: &tauri::AppHandle, id: &str, verbs: &[String]) -> Result<(), String> {
    let verbs = verb_list(&verbs.join(" ")).ok_or("Choose at least one component. Names may only hold letters, digits, _ and .")?;
    let c = checked(app, h, id)?;
    if !c.steam { std::fs::create_dir_all(&c.prefix).map_err(err)?; }
    let b = c.backend().ok_or("Nothing to run Windows programs with was found on this PC.")?;
    let spec = components_spec(&b, &verbs, &c.prefix, &c.cfg, &c.detected).ok_or("Those components are not allowed.")?;
    run_job(h.clone(), spec, id.to_string(), "components", verbs, Some(c.prefix.clone()))
}

#[tauri::command(async)]
pub fn tricks_job() -> Job { lock(&JOB).clone() }

#[tauri::command(async)]
pub fn tricks_cancel() { cancel() }

fn detach(spec: LaunchSpec) -> Result<(), String> {
    let mut cmd = obsydyn_core::host::command_in(&spec.program, spec.args.iter(), spec.cwd.as_deref().filter(|d| d.is_dir()), &spec.env);
    cmd.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let mut child = cmd.spawn().map_err(|e| format!("Could not start it: {e}"))?;
    std::thread::spawn(move || { let _ = child.wait(); });
    Ok(())
}

/// Opens winecfg or the registry editor in the game's folder.
#[tauri::command(async)]
pub fn tricks_tool(app: Shared, h: tauri::AppHandle, id: String, tool: String) -> Result<(), String> {
    let c = checked(&app, &h, &id)?;
    if !c.steam { std::fs::create_dir_all(&c.prefix).map_err(err)?; }
    let b = c.backend().ok_or("Nothing to run Windows programs with was found on this PC.")?;
    detach(tool_spec(&b, &tool, &c.prefix, &c.cfg, &c.detected).ok_or("Unknown tool")?)
}

/// Starts another Windows program (a patch, an installer, a mod tool) in the game's own folder.
#[tauri::command(async)]
pub fn tricks_run_exe(app: Shared, h: tauri::AppHandle, id: String, path: String) -> Result<(), String> {
    let c = checked(&app, &h, &id)?;
    let p = PathBuf::from(path.trim().trim_matches('"'));
    if !p.is_file() { return Err(format!("{} was not found", p.display())) }
    if !c.steam { std::fs::create_dir_all(&c.prefix).map_err(err)?; }
    let b = c.backend().ok_or("Nothing to run Windows programs with was found on this PC.")?;
    detach(exe_spec(&b, &p, &c.prefix, &c.cfg, &c.detected).ok_or("Choose a Windows program: .exe, .msi or .bat")?)
}

/// Opens the newest Proton log of the game (written when "Write a log" is on).
#[tauri::command(async)]
pub fn tricks_open_log(h: tauri::AppHandle, id: String) -> Result<(), String> {
    let prefix = umu::prefix_dir(&prefixes_root(&h)?, &id);
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let p = latest_log(&[prefix, home]).ok_or("No log yet. Turn on Write a log, start the game once, then open it here.")?;
    std::process::Command::new(if cfg!(windows) { "explorer" } else { "xdg-open" }).arg(p).spawn().map(|_| ()).map_err(err)
}

/// Opens the launcher that owns a game's settings (a fixed list of three, nothing else can be started).
#[tauri::command(async)]
pub fn tricks_open_launcher(launcher: String, flatpak: bool) -> Result<(), String> {
    let (bin, app) = match launcher.as_str() { "heroic" => ("heroic", "com.heroicgameslauncher.hgl"), "lutris" => ("lutris", "net.lutris.Lutris"), "bottles" => ("bottles", "com.usebottles.bottles"), _ => return Err("Unknown launcher".into()) };
    let (program, args): (&str, Vec<&str>) = if flatpak { ("flatpak", vec!["run", app]) } else { (bin, vec![]) };
    detach(LaunchSpec { program: PathBuf::from(program), args: args.into_iter().map(String::from).collect(), ..Default::default() })
}

#[derive(Serialize)]
pub struct Pts { pub protontricks: String, pub flatpak: bool, pub busy: bool }

#[tauri::command(async)]
pub fn tricks_pt_status() -> Pts {
    let pt = find_protontricks();
    Pts { protontricks: pt.as_ref().map(|p| p.name()).unwrap_or("").into(), flatpak: pt.is_none() && flatpak_present(), busy: lock(&JOB).active }
}

/// Sets protontricks up from Flathub as a user install (no administrator rights). Only after the person said yes.
#[tauri::command(async)]
pub fn tricks_pt_install(h: tauri::AppHandle) -> Result<(), String> {
    if cfg!(windows) { return Err("protontricks is for Linux.".into()) }
    if find_protontricks().is_some() { return Err("protontricks is already set up.".into()) }
    if !flatpak_present() { return Err("Flatpak is not available on this system.".into()) }
    // one `sh` with fixed words: add Flathub for this user when it is not there, then install
    let script = "flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo && flatpak install --user -y --noninteractive flathub com.github.Matoking.protontricks";
    let spec = LaunchSpec { program: PathBuf::from("sh"), args: vec!["-c".into(), script.into()], ..Default::default() };
    run_job(h, spec, String::new(), "install", vec![], None)
}

/// Moves the game's Windows folder aside under a dated name (never deletes it) and says where it went.
pub fn reset_prefix(app: &Shared, h: &tauri::AppHandle, id: &str) -> Result<String, String> {
    if running(app, id) { return Err("Close the game first.".into()) }
    let root = prefixes_root(h)?;
    let p = umu::prefix_dir(&root, id);
    move_aside(&root, &p, unix_now()).map(|p| p.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tools() -> Tools { Tools { umu: PathBuf::from("/usr/bin/umu-run"), mangohud: false, gamemode: None } }
    fn s(v: &[&str]) -> Vec<String> { v.iter().map(|x| x.to_string()).collect() }
    fn env_of(l: &LaunchSpec, k: &str) -> Option<String> { l.env.iter().rev().find(|(e, _)| e == k).map(|(_, v)| v.clone()) }

    #[test]
    fn verbs_are_strict_and_never_an_option() {
        assert!(valid_verb("vcrun2022") && valid_verb("d3dx11_43") && valid_verb("dotnet48") && valid_verb("win10"));
        for bad in ["", "-q", "--self-update", "a b", "a;b", "$(x)", "a/b", "a=b", "..", ".x", &"a".repeat(41)] { assert!(!valid_verb(bad), "{bad}") }
        assert_eq!(verb_list("vcrun2022  d3dx9, corefonts; vcrun2022").unwrap(), s(&["vcrun2022", "d3dx9", "corefonts"]));
        assert!(verb_list("vcrun2022 --self-update").is_none());
        assert!(verb_list("vcrun2022; rm -rf").is_none());
        assert!(verb_list("   ").is_none());
        assert!(verb_list(&(0..17).map(|i| format!("v{i}")).collect::<Vec<_>>().join(" ")).is_none());
    }

    #[test]
    fn the_winetricks_log_says_what_is_installed() {
        let t = "vcrun2022\n# note\n\ncorefonts\nvcrun2022\nwin10 extra\n-q\n";
        assert_eq!(parse_log(t), s(&["vcrun2022", "corefonts", "win10"]));
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("pfx/drive_c")).unwrap();
        std::fs::write(d.path().join("pfx/winetricks.log"), "d3dx9\n").unwrap();
        assert_eq!(installed(d.path()), s(&["d3dx9"]));
        let e = tempfile::tempdir().unwrap();
        std::fs::write(e.path().join("winetricks.log"), "xact\n").unwrap();
        assert_eq!(installed(e.path()), s(&["xact"]));
        assert!(installed(&e.path().join("none")).is_empty());
    }

    #[test]
    fn components_run_unattended_through_umu_with_a_proton_that_has_winetricks() {
        let det = vec![PathBuf::from("/h/Proton - Experimental"), PathBuf::from("/h/GE-Proton10-3")];
        let l = components_spec(&Backend::Umu(&tools()), &s(&["vcrun2022", "d3dx9"]), Path::new("/p/x"), &Cfg::default(), &det).unwrap();
        assert_eq!(l.program, PathBuf::from("/usr/bin/umu-run"));
        assert_eq!(l.args, s(&["winetricks", "-q", "vcrun2022", "d3dx9"]));
        assert_eq!(env_of(&l, "WINEPREFIX").as_deref(), Some("/p/x"));
        // Valve's Proton has no winetricks for umu: GE-Proton is chosen, or umu fetches it
        assert_eq!(env_of(&l, "PROTONPATH").as_deref(), Some("/h/GE-Proton10-3"));
        let none = components_spec(&Backend::Umu(&tools()), &s(&["x"]), Path::new("/p/x"), &Cfg { proton: "Proton - Experimental".into(), ..Default::default() }, &[PathBuf::from("/h/Proton - Experimental")]).unwrap();
        assert_eq!(env_of(&none, "PROTONPATH").as_deref(), Some("GE-Proton"));
        assert!(components_spec(&Backend::Umu(&tools()), &s(&["-q"]), Path::new("/p/x"), &Cfg::default(), &[]).is_none());
        assert!(components_spec(&Backend::Umu(&tools()), &[], Path::new("/p/x"), &Cfg::default(), &[]).is_none());
        let w = components_spec(&Backend::Wine { winetricks: Path::new("/usr/bin/winetricks"), wine: None }, &s(&["corefonts"]), Path::new("/p/x"), &Cfg::default(), &[]).unwrap();
        assert_eq!((w.program.clone(), w.args.clone()), (PathBuf::from("/usr/bin/winetricks"), s(&["-q", "corefonts"])));
        assert_eq!(env_of(&w, "WINEPREFIX").as_deref(), Some("/p/x"));
    }

    #[test]
    fn protontricks_arguments_native_and_flatpak() {
        let native = Pt::Native(PathBuf::from("/usr/bin/protontricks"));
        let (p, a) = pt_command(&native, "620", &s(&["-q", "vcrun2022"]));
        assert_eq!((p, a), (PathBuf::from("/usr/bin/protontricks"), s(&["620", "-q", "vcrun2022"])));
        let (p, a) = pt_command(&Pt::Flatpak, "620", &s(&["-q", "vcrun2022"]));
        assert_eq!((p, a), (PathBuf::from("flatpak"), s(&["run", "com.github.Matoking.protontricks", "620", "-q", "vcrun2022"])));
        let (p, a) = pt_launch(&native, "620", "/d/patch.exe");
        assert_eq!((p, a), (PathBuf::from("/usr/bin/protontricks-launch"), s(&["--appid", "620", "/d/patch.exe"])));
        let (p, a) = pt_launch(&Pt::Flatpak, "620", "/d/patch.exe");
        assert_eq!((p, a), (PathBuf::from("flatpak"), s(&["run", "--command=protontricks-launch", "com.github.Matoking.protontricks", "--appid", "620", "/d/patch.exe"])));
        // the same through the spec builders
        let b = Backend::Steam { pt: &Pt::Flatpak, appid: "620" };
        assert_eq!(components_spec(&b, &s(&["d3dx9"]), Path::new("/x"), &Cfg::default(), &[]).unwrap().args, s(&["run", "com.github.Matoking.protontricks", "620", "-q", "d3dx9"]));
        assert_eq!(tool_spec(&b, "winecfg", Path::new("/x"), &Cfg::default(), &[]).unwrap().args, s(&["run", "com.github.Matoking.protontricks", "620", "winecfg"]));
        assert_eq!(exe_spec(&b, Path::new("/d/p.exe"), Path::new("/x"), &Cfg::default(), &[]).unwrap().args.last().unwrap(), "/d/p.exe");
        assert!(appid_ok("620") && !appid_ok("") && !appid_ok("62 0") && !appid_ok("../1") && !appid_ok("1234567890123"));
    }

    #[test]
    fn steam_games_use_their_compatdata_folder_when_it_exists() {
        let d = tempfile::tempdir().unwrap();
        let (a, b) = (d.path().join("a/steamapps"), d.path().join("b/steamapps"));
        std::fs::create_dir_all(b.join("compatdata/620/pfx")).unwrap();
        std::fs::create_dir_all(a.join("compatdata/730")).unwrap();
        assert_eq!(steam_compat(&[a.clone(), b.clone()], "620"), Some(b.join("compatdata/620")));
        assert_eq!(steam_compat(&[a.clone(), b.clone()], "730"), None, "no pfx yet: the game has to be started once");
        assert_eq!(steam_compat(&[a, b], "../x"), None);
    }

    #[test]
    fn tools_and_programs_are_limited() {
        let b = Backend::Umu(&tools());
        let w = tool_spec(&b, "winecfg", Path::new("/p/x"), &Cfg::default(), &[]).unwrap();
        assert_eq!(w.args, s(&["winecfg"]));
        assert_eq!(tool_spec(&b, "regedit", Path::new("/p/x"), &Cfg::default(), &[]).unwrap().args, s(&["regedit"]));
        assert!(tool_spec(&b, "cmd /c calc", Path::new("/p/x"), &Cfg::default(), &[]).is_none());
        assert!(exe_spec(&b, Path::new("/d/readme.txt"), Path::new("/p/x"), &Cfg::default(), &[]).is_none());
        let e = exe_spec(&b, Path::new("/d/Patch.EXE"), Path::new("/p/x"), &Cfg::default(), &[]).unwrap();
        assert_eq!((e.program, e.args), (PathBuf::from("/usr/bin/umu-run"), s(&["/d/Patch.EXE"])));
        let m = exe_spec(&Backend::Wine { winetricks: Path::new("/w"), wine: None }, Path::new("/d/a.msi"), Path::new("/p/x"), &Cfg::default(), &[]).unwrap();
        assert_eq!((m.program, m.args), (PathBuf::from("wine"), s(&["msiexec", "/i", "/d/a.msi"])));
    }

    #[test]
    fn dll_overrides_are_checked_and_ordered_native_first() {
        assert_eq!(dll_names("dinput8, Version.dll winmm;dxgi dinput8 ../evil a;b $x"), s(&["dinput8", "version", "winmm", "dxgi", "a", "b"]));
        assert_eq!(dll_overrides(&dll_names("dinput8 version")), "dinput8=n,b;version=n,b");
        assert_eq!(dll_overrides(&[]), "");
        assert_eq!(dll_overrides(&s(&["ok", "bad name", "x=y"])), "ok=n,b");
        assert!(valid_dll("d3d9") && valid_dll("xinput1_3") && !valid_dll("a.b") && !valid_dll("-x") && !valid_dll(""));
    }

    #[test]
    fn a_reset_moves_the_folder_aside_with_the_date_and_never_deletes() {
        // 2026-12-16 10:15:00 UTC
        assert_eq!(civil(1_797_416_100), (2026, 12, 16, 10, 15, 0));
        assert_eq!(civil(0), (1970, 1, 1, 0, 0, 0));
        assert_eq!(civil(951_782_400), (2000, 2, 29, 0, 0, 0));
        assert_eq!(aside_name("native_custom_x-1", 1_797_416_100), "native_custom_x-1.old-20261216-101500");
        let d = tempfile::tempdir().unwrap();
        let root = d.path().join("prefixes");
        let p = root.join("game-1");
        std::fs::create_dir_all(p.join("pfx/drive_c/users")).unwrap();
        std::fs::write(p.join("pfx/drive_c/users/save.dat"), "save").unwrap();
        let to = move_aside(&root, &p, 1_797_416_100).unwrap();
        assert!(!p.exists());
        assert_eq!(std::fs::read_to_string(to.join("pfx/drive_c/users/save.dat")).unwrap(), "save", "the saves inside are kept");
        assert_eq!(to.file_name().unwrap().to_string_lossy(), "game-1.old-20261216-101500");
        // the same second again does not overwrite
        std::fs::create_dir_all(&p).unwrap();
        let again = move_aside(&root, &p, 1_797_416_100).unwrap();
        assert_ne!(again, to);
        assert!(to.exists() && again.exists());
        // only a folder directly inside the prefixes folder, and only when it exists
        assert!(move_aside(&root, &root, 1).is_err());
        assert!(move_aside(&root, &d.path().join("elsewhere"), 1).is_err());
        assert!(move_aside(&root, &root.join("gone"), 1).is_err());
    }

    #[test]
    fn the_newest_proton_log_is_found_in_the_game_folder_first() {
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        assert!(latest_log(&[a.path().to_path_buf(), b.path().to_path_buf()]).is_none());
        std::fs::write(b.path().join("steam-1.log"), "x").unwrap();
        assert_eq!(latest_log(&[a.path().to_path_buf(), b.path().to_path_buf()]), Some(b.path().join("steam-1.log")));
        std::fs::write(a.path().join("steam-umu.log"), "x").unwrap();
        std::fs::write(a.path().join("other.log"), "x").unwrap();
        assert_eq!(latest_log(&[a.path().to_path_buf(), b.path().to_path_buf()]), Some(a.path().join("steam-umu.log")));
    }

    #[test]
    fn tool_output_lines_lose_terminal_codes() {
        assert_eq!(clean_line("\u{1b}[32mExecuting w_do_call vcrun2022\u{1b}[0m\r"), "Executing w_do_call vcrun2022");
        assert_eq!(clean_line(&"x".repeat(300)).len(), 180);
    }
}
