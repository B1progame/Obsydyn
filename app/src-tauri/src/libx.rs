//! Library and launching helpers: the pattern finder for the Add a game wizard, the per-game start log
//! with its report file, pre- and post-launch commands, and the shader cache folders on Linux.

use crate::{err, App, Shared};
use obsydyn_core::run::LaunchSpec;
use obsydyn_core::GameId;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::Manager;

#[derive(Serialize)]
pub struct Candidate { exe: String, title: String, score: i32, why: String }

const SKIP: [&str; 22] = ["unins", "uninst", "vc_redist", "vcredist", "dxsetup", "dotnet", "crashhandler", "crashreport", "unitycrash", "setup", "redist", "installer", "updater", "launcher_helper", "eac_", "easyanticheat", "benchmark", "config", "oalinst", "cefsub", "notification_helper", "helper"];

fn is_program(p: &Path) -> bool {
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if cfg!(windows) { return ext == "exe" || ext == "bat" }
    if matches!(ext.as_str(), "exe" | "sh" | "x86_64" | "appimage") { return true }
    #[cfg(unix)]
    { use std::os::unix::fs::PermissionsExt; if ext.is_empty() { return p.metadata().map(|m| m.is_file() && m.permissions().mode() & 0o111 != 0 && m.len() > 200_000).unwrap_or(false) } }
    false
}

/// The pattern finder: looks through a folder (three levels deep) for the program that most likely starts the game.
/// Skips installers, crash handlers and helpers; prefers a name like the folder, a larger file and a shallower place.
pub fn find_in(folder: &Path) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    let fname = folder.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let norm = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let key = norm(&fname);
    let mut stack = vec![(folder.to_path_buf(), 0usize)];
    let mut seen = 0;
    while let Some((dir, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&dir) else { continue };
        for e in rd.flatten() {
            seen += 1; if seen > 6000 { break }
            let p = e.path();
            if p.is_dir() { if depth < 3 { stack.push((p, depth + 1)) } continue }
            if !is_program(&p) { continue }
            let name = p.file_stem().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
            if SKIP.iter().any(|s| name.contains(s)) { continue }
            let size = p.metadata().map(|m| m.len()).unwrap_or(0);
            let mut score = 40 - depth as i32 * 10 + (size / 5_000_000).min(30) as i32;
            let mut why = Vec::new();
            let n = norm(&name);
            if !key.is_empty() && !n.is_empty() && (n.contains(&key) || key.contains(&n)) { score += 40; why.push("its name matches the folder") }
            if depth == 0 { why.push("it sits in the top folder") }
            if size > 20_000_000 { why.push("it is a large program") }
            if name.contains("shipping") || name.ends_with("-win64") || name.contains("win64") { score += 8 }
            out.push(Candidate { title: obsydyn_adapters::title_for(&p), exe: p.to_string_lossy().into(), score, why: if why.is_empty() { "it looks like a game program".into() } else { why.join(", ") } });
        }
    }
    out.sort_by(|a, b| b.score.cmp(&a.score));
    out.truncate(6);
    out
}

/// Wizard step 2: what the pattern finder makes of a folder (or of a single program).
#[tauri::command(async)]
pub fn find_game_exe(path: String) -> Result<Vec<Candidate>, String> {
    let p = PathBuf::from(path.trim().trim_matches('"'));
    if p.is_file() {
        return Ok(vec![Candidate { title: obsydyn_adapters::title_for(&p), exe: p.to_string_lossy().into(), score: 100, why: "you chose this program".into() }]);
    }
    if !p.is_dir() { return Err(format!("{} was not found", p.display())) }
    Ok(find_in(&p))
}

// ---- the start log ----
#[derive(Serialize, Deserialize, Default, Clone)]
pub struct StartLog { pub at: u64, pub program: String, pub args: Vec<String>, pub env: Vec<String>, pub ok: bool, pub message: String, pub via: String }

fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }
fn safe(id: &str) -> String { id.chars().map(|c| if c.is_alphanumeric() { c } else { '_' }).collect() }
fn log_dir() -> PathBuf { let d = std::env::temp_dir().join("obsydyn-hooks"); let _ = std::fs::create_dir_all(&d); d }
fn hook_log(id: &str) -> PathBuf { log_dir().join(format!("{}.log", safe(id))) }

/// Remembers how the last start went (`startlog:<game>`); environment values are not stored, only their names.
pub fn log_start(a: &App, id: &str, spec: &LaunchSpec, ok: bool, message: &str, via: &str) {
    let l = StartLog { at: now(), program: spec.program.to_string_lossy().into(), args: spec.args.clone(), env: spec.env.iter().map(|(k, _)| k.clone()).collect(), ok, message: message.into(), via: via.into() };
    let _ = a.store.set_setting(None, &format!("startlog:{id}"), &serde_json::to_string(&l).unwrap_or_default());
}

#[derive(Serialize)]
pub struct StartInfo { launcher: String, log: Option<StartLog>, hooks: String, cache: String }

/// What Obsydyn did for a game: the detected launcher, the last start and what the hook commands printed.
#[tauri::command(async)]
pub fn start_log(app: Shared, id: String) -> Result<StartInfo, String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
    let log = a.store.get_setting(None, &format!("startlog:{id}")).map_err(err)?.and_then(|j| serde_json::from_str(&j).ok());
    let hooks = std::fs::read_to_string(hook_log(&id)).map(|t| { let l: Vec<&str> = t.lines().collect(); l[l.len().saturating_sub(30)..].join("\n") }).unwrap_or_default();
    Ok(StartInfo { launcher: g.source.key().into(), log, hooks, cache: cache_dir_for(&id).map(|p| p.to_string_lossy().into()).unwrap_or_default() })
}

/// Saves a start report next to the other Obsydyn files; nothing is sent anywhere.
#[tauri::command(async)]
pub fn save_start_report(h: tauri::AppHandle, id: String, text: String) -> Result<String, String> {
    let dir = h.path().app_data_dir().map_err(err)?.join("reports");
    std::fs::create_dir_all(&dir).map_err(err)?;
    let f = dir.join(format!("start-{}-{}.txt", safe(&id), now()));
    std::fs::write(&f, text).map_err(err)?;
    Ok(f.to_string_lossy().into())
}

// ---- pre- and post-launch commands ----
#[derive(Deserialize, Default)]
pub struct Hooks { #[serde(default)] pre: String, #[serde(default)] post: String, #[serde(default)] timeout: u64 }

pub fn hooks_of(a: &App, id: &str) -> Hooks {
    a.store.get_setting(None, &format!("hooks:{id}")).ok().flatten().and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default()
}
fn limit(h: &Hooks) -> u64 { if h.timeout == 0 { 15 } else { h.timeout.clamp(1, 120) } }
pub fn pre_of(h: &Hooks) -> Option<(String, u64)> { (!h.pre.trim().is_empty()).then(|| (h.pre.clone(), limit(h))) }
pub fn post_of(h: &Hooks) -> Option<(String, u64)> { (!h.post.trim().is_empty()).then(|| (h.post.clone(), limit(h))) }

/// Runs one command line through the shell with a time limit, and appends what it printed to the game's log.
pub fn run_hook(id: &str, label: &str, cmd: &str, secs: u64) -> String {
    use std::io::Read;
    let mut c = if cfg!(windows) { let mut c = std::process::Command::new("cmd"); c.args(["/C", cmd]); c } else { let mut c = std::process::Command::new("sh"); c.args(["-c", cmd]); c };
    c.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).stdin(std::process::Stdio::null());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x08000000); }
    let mut note = format!("[{}] {label}: {cmd}\n", now());
    match c.spawn() {
        Err(e) => note += &format!("could not start: {e}\n"),
        Ok(mut ch) => {
            let t = Instant::now();
            let mut timed_out = false;
            let status = loop {
                match ch.try_wait() {
                    Ok(Some(s)) => break format!("finished, {}", s.code().map(|c| format!("exit code {c}")).unwrap_or_else(|| "ended by a signal".into())),
                    Ok(None) if t.elapsed() > Duration::from_secs(secs) => {
                        timed_out = true;
                        // the whole tree: a child of the shell would keep the pipes open
                        #[cfg(windows)]
                        { let _ = std::process::Command::new("taskkill").args(["/T", "/F", "/PID", &ch.id().to_string()]).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status(); }
                        let _ = ch.kill(); let _ = ch.wait(); break format!("stopped after {secs} s (time limit)") }
                    Ok(None) => std::thread::sleep(Duration::from_millis(80)),
                    Err(e) => break format!("lost: {e}"),
                }
            };
            let mut out = String::new();
            if timed_out { ch.stdout.take(); ch.stderr.take(); }
            if let Some(o) = ch.stdout.take() { let _ = o.take(4000).read_to_string(&mut out); }
            if let Some(o) = ch.stderr.take() { let _ = o.take(4000).read_to_string(&mut out); }
            note += &format!("{status}\n{}\n", out.trim());
        }
    }
    use std::io::Write;
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(hook_log(id)) { let _ = f.write_all(note.as_bytes()); }
    note
}

// ---- shader caches (Linux) ----
pub fn cache_dir_for(id: &str) -> Option<PathBuf> {
    if cfg!(windows) { return None }
    let base = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache")))?;
    Some(base.join("obsydyn").join("shadercache").join(safe(id)))
}
/// A Windows program started through Proton or Wine without Steam gets its own cache folder, so shaders
/// compiled once are not compiled again. Only variables the drivers document; values the game already has stay.
pub fn add_cache_env(id: &str, env: &mut Vec<(String, String)>) {
    let Some(d) = cache_dir_for(id) else { return };
    if std::fs::create_dir_all(&d).is_err() { return }
    let s = d.to_string_lossy().to_string();
    for (k, v) in [("DXVK_STATE_CACHE", "1".to_string()), ("DXVK_STATE_CACHE_PATH", s.clone()), ("__GL_SHADER_DISK_CACHE", "1".into()), ("__GL_SHADER_DISK_CACHE_PATH", s.clone()), ("__GL_SHADER_DISK_CACHE_SKIP_CLEANUP", "1".into()), ("MESA_SHADER_CACHE_DIR", s)] {
        if !env.iter().any(|(e, _)| e == k) { env.push((k.into(), v)) }
    }
}

// ---- a game's own music from a soundtrack folder ----
const AUDIO: [&str; 5] = ["mp3", "ogg", "wav", "flac", "m4a"];
fn is_audio(p: &Path) -> bool { p.extension().map(|e| AUDIO.contains(&e.to_string_lossy().to_lowercase().as_str())).unwrap_or(false) }

/// Music files in `<folder>/<game title>/` (any audio files in a folder named like the game). Empty: none.
#[tauri::command(async)]
pub fn soundtrack_list(folder: String, title: String) -> Vec<String> {
    let key: String = title.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect();
    let root = PathBuf::from(folder.trim());
    if key.is_empty() || !root.is_dir() { return vec![] }
    let Ok(rd) = std::fs::read_dir(&root) else { return vec![] };
    for e in rd.flatten() {
        let n: String = e.file_name().to_string_lossy().to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect();
        if e.path().is_dir() && !n.is_empty() && (n == key || n.contains(&key) || key.contains(&n)) {
            let mut v: Vec<String> = std::fs::read_dir(e.path()).into_iter().flatten().flatten().map(|f| f.path()).filter(|p| is_audio(p)).map(|p| p.to_string_lossy().into()).collect();
            v.sort();
            return v;
        }
    }
    vec![]
}

/// One music file as base64, only from inside the soundtrack folder and up to 40 MB.
#[tauri::command(async)]
pub fn soundtrack_read(folder: String, path: String) -> Result<String, String> {
    use base64::Engine;
    let root = std::fs::canonicalize(folder.trim()).map_err(err)?;
    let p = std::fs::canonicalize(&path).map_err(err)?;
    if !p.starts_with(&root) || !is_audio(&p) { return Err("That file is not in the soundtrack folder".into()) }
    if p.metadata().map_err(err)?.len() > 40_000_000 { return Err("That file is too large".into()) }
    Ok(base64::engine::general_purpose::STANDARD.encode(std::fs::read(&p).map_err(err)?))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finder_prefers_the_game_and_skips_helpers() {
        let d = std::env::temp_dir().join(format!("obsydyn-find-{}", now()));
        let g = d.join("Cool Game");
        std::fs::create_dir_all(g.join("bin")).unwrap();
        for f in ["CoolGame.exe", "unins000.exe", "bin/UnityCrashHandler64.exe", "vc_redist.x64.exe"] { std::fs::write(g.join(f), vec![0u8; 3000]).unwrap(); }
        let r = find_in(&g);
        let _ = std::fs::remove_dir_all(&d);
        if cfg!(windows) { assert_eq!(r.len(), 1); assert!(r[0].exe.ends_with("CoolGame.exe")); }
    }
    #[test]
    fn hook_stops_at_the_time_limit() {
        let t = Instant::now();
        let out = run_hook("test_hook", "test", if cfg!(windows) { "ping -n 21 127.0.0.1" } else { "sleep 20" }, 1);
        assert!(t.elapsed().as_secs() < 12 && out.contains("time limit"));
    }
}
