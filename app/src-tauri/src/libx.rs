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

/// The pattern finder: looks through a folder (five levels deep, with a time limit) for the program that most likely
/// starts the game. Setup, uninstallers, crash handlers and helpers are left out; a name like the folder's, a larger
/// file and a shallower place count for it (see folderscan.rs, which the folder scan uses too).
pub fn find_in(folder: &Path) -> Vec<Candidate> {
    crate::folderscan::candidates(folder).into_iter().map(|p| {
        let exe = PathBuf::from(&p.exe);
        Candidate { title: obsydyn_adapters::title_for(&exe), exe: p.exe, score: p.score, why: p.why }
    }).collect()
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
/// The hook logs live in the user's own data folder (private), not in a shared /tmp.
fn log_dir() -> PathBuf {
    let d = if cfg!(test) { std::env::temp_dir().join("obsydyn-hooks-test") } else { crate::update::data_base().map(|b| b.join("Obsydyn").join("hooks")).unwrap_or_else(|| std::env::temp_dir().join("obsydyn-hooks")) };
    if crate::update::private_dir(&d).is_err() { let _ = std::fs::create_dir_all(&d); }
    d
}
fn hook_log(id: &str) -> PathBuf { log_dir().join(format!("{}.log", safe(id))) }

/// What umu, Proton or Wine printed during the last start of a game (a new file each time).
pub fn run_log(id: &str) -> PathBuf { log_dir().join(format!("{}.run.log", safe(id))) }

/// The last part of a file, whole lines only.
fn tail_of(p: &std::path::Path, max: u64) -> String {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut f) = std::fs::File::open(p) else { return String::new() };
    let len = f.metadata().map(|m| m.len()).unwrap_or(0);
    let cut = len > max && f.seek(SeekFrom::Start(len - max)).is_ok();
    let mut b = Vec::new();
    if f.take(max).read_to_end(&mut b).is_err() { return String::new() }
    let t = String::from_utf8_lossy(&b).into_owned();
    if cut { t.split_once('\n').map(|x| x.1.to_string()).unwrap_or_default() } else { t }
}

/// What a start through umu is doing now, from its last lines: "download", "unpack", "setup" (or "" when it says nothing).
pub fn phase_of(log: &str) -> &'static str {
    for l in log.lines().rev().take(12) {
        let l = l.to_lowercase();
        if l.contains("extracting ") || l.contains(" is ok") { return "unpack" }
        if l.contains("downloading ") || l.contains("retrying from python") || l.contains("trying to resume") { return "download" }
        if l.contains("upgrading prefix") || l.contains("running '") || l.contains("protonfixes") { return "setup" }
    }
    ""
}
pub fn run_phase(id: &str) -> &'static str { phase_of(&tail_of(&run_log(id), 4096)) }

const NO_PROGRAM: &str = "The game's program was not found or is not a Windows program.";

/// Whether a file that is there is no Windows program (a broken or cut-off download). Unreadable files say nothing.
fn not_a_program(p: &std::path::Path) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut f) = std::fs::File::open(p) else { return false };
    let mut head = [0u8; 64];
    if f.read_exact(&mut head).is_err() || &head[..2] != b"MZ" { return true }
    let at = u32::from_le_bytes([head[60], head[61], head[62], head[63]]) as u64;
    let mut sign = [0u8; 2];
    // "PE", or "NE" for a program of the first Windows versions
    f.seek(SeekFrom::Start(at)).is_err() || f.read_exact(&mut sign).is_err() || !matches!(&sign, b"PE" | b"NE")
}

/// Why umu, Proton or Wine did not get as far as the game, in words for people ("" when the lines do not tell).
/// Proton's helper Xalia prints "No displays available" on good starts too, so that line means nothing.
pub fn why_of(log: &str) -> &'static str {
    let l = log.to_lowercase();
    let any = |w: &[&str]| w.iter().any(|x| l.contains(x));
    if any(&["no space left on device"]) { "The drive is full. Free some space and try again." }
    else if any(&["network error", "name resolution", "network is unreachable", "connection refused", "timed out", "failed to acquire release"]) { "Proton could not be downloaded. Check the internet connection and try again." }
    else if any(&["cannot open display", "can't open display", "make sure that your x server is running", "no driver could be loaded", "nodrv_createwindow"]) { "The game found no screen to open on." }
    else if any(&["creating new namespace failed", "no permissions to create new namespace", "setting up uid map: permission denied"]) { "The system does not let Proton start its own closed area (user namespaces are switched off)." }
    else if any(&["digest mismatched", "digital signature verification failed", "validation failed"]) { "The downloaded Proton is damaged. Try again: it is fetched anew." }
    else if any(&["executable not found", "file not found", "bad exe format"]) { NO_PROGRAM }
    else { "" }
}

/// Remembers how the last start went (`startlog:<game>`); environment values are not stored, only their names.
pub fn log_start(a: &App, id: &str, spec: &LaunchSpec, ok: bool, message: &str, via: &str) {
    let l = StartLog { at: now(), program: spec.program.to_string_lossy().into(), args: spec.args.clone(), env: spec.env.iter().map(|(k, _)| k.clone()).collect(), ok, message: message.into(), via: via.into() };
    let _ = a.store.set_setting(None, &format!("startlog:{id}"), &serde_json::to_string(&l).unwrap_or_default());
}

#[derive(Serialize)]
pub struct StartInfo { launcher: String, log: Option<StartLog>, hooks: String, cache: String, /* the last lines umu, Proton or Wine printed */ run: String, /* what they mean, when that is clear */ why: String }

/// What Obsydyn did for a game: the detected launcher, the last start and what the hook commands printed.
#[tauri::command(async)]
pub fn start_log(app: Shared, id: String) -> Result<StartInfo, String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
    let log = a.store.get_setting(None, &format!("startlog:{id}")).map_err(err)?.and_then(|j| serde_json::from_str(&j).ok());
    let hooks = std::fs::read_to_string(hook_log(&id)).map(|t| { let l: Vec<&str> = t.lines().collect(); l[l.len().saturating_sub(30)..].join("\n") }).unwrap_or_default();
    let run = tail_of(&run_log(&id), 60_000);
    let exe = log.as_ref().and_then(|l: &StartLog| l.args.iter().find(|a| a.to_lowercase().ends_with(".exe")).cloned());
    let why = if exe.is_some_and(|e| not_a_program(std::path::Path::new(&e))) { NO_PROGRAM } else { why_of(&run) }.to_string();
    let run = { let l: Vec<&str> = run.lines().collect(); l[l.len().saturating_sub(40)..].join("\n") };
    Ok(StartInfo { run, why, launcher: g.source.key().into(), log, hooks, cache: cache_dir_for(&id).map(|p| p.to_string_lossy().into()).unwrap_or_default() })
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

/// Reads a pipe on its own thread, keeping the first 4000 bytes and dropping the rest.
fn drain(r: Option<impl std::io::Read + Send + 'static>) -> (std::sync::Arc<std::sync::Mutex<Vec<u8>>>, std::thread::JoinHandle<()>) {
    let kept = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
    let k = kept.clone();
    let h = std::thread::spawn(move || {
        let Some(mut r) = r else { return };
        let mut buf = [0u8; 4096];
        while let Ok(n) = r.read(&mut buf) {
            if n == 0 { break }
            if let Ok(mut v) = k.lock() { let room = 4000usize.saturating_sub(v.len()); v.extend_from_slice(&buf[..n.min(room)]) }
        }
    });
    (kept, h)
}

/// Runs one command line through the shell with a time limit, and appends what it printed to the game's log.
pub fn run_hook(id: &str, label: &str, cmd: &str, secs: u64) -> String {
    // on the host, where the person's own programs are; --watch-bus so the time limit reaches them
    let mut c = if cfg!(windows) { let mut c = std::process::Command::new("cmd"); c.args(["/C", cmd]); c }
        else if obsydyn_core::host::in_flatpak() {
            let mut c = std::process::Command::new("flatpak-spawn");
            c.args(["--host", "--watch-bus"]);
            for (k, v) in obsydyn_core::host::screen_env() { c.arg(format!("--env={k}={v}")); }
            c.args(["sh", "-c", cmd]); c
        } else { let mut c = std::process::Command::new("sh"); c.args(["-c", cmd]); c };
    c.stdout(std::process::Stdio::piped()).stderr(std::process::Stdio::piped()).stdin(std::process::Stdio::null());
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x08000000); }
    let mut note = format!("[{}] {label}: {cmd}\n", now());
    match c.spawn() {
        Err(e) => note += &format!("could not start: {e}\n"),
        Ok(mut ch) => {
            // read the output while the hook runs: a hook that prints more than a pipe holds would wait for ever
            let (out_b, out_t) = drain(ch.stdout.take());
            let (err_b, err_t) = drain(ch.stderr.take());
            let t = Instant::now();
            let status = loop {
                match ch.try_wait() {
                    Ok(Some(s)) => break format!("finished, {}", s.code().map(|c| format!("exit code {c}")).unwrap_or_else(|| "ended by a signal".into())),
                    Ok(None) if t.elapsed() > Duration::from_secs(secs) => {
                        // the whole tree, not just the shell
                        #[cfg(windows)]
                        { let _ = std::process::Command::new("taskkill").args(["/T", "/F", "/PID", &ch.id().to_string()]).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null()).status(); }
                        let _ = ch.kill(); let _ = ch.wait(); break format!("stopped after {secs} s (time limit)") }
                    Ok(None) => std::thread::sleep(Duration::from_millis(80)),
                    Err(e) => break format!("lost: {e}"),
                }
            };
            // a program the hook started may keep the pipes open: wait a moment for the rest, then go on
            let t = Instant::now();
            while t.elapsed() < Duration::from_secs(1) && !(out_t.is_finished() && err_t.is_finished()) { std::thread::sleep(Duration::from_millis(20)) }
            let mut out = String::from_utf8_lossy(&out_b.lock().map(|b| b.clone()).unwrap_or_default()).into_owned();
            out += &String::from_utf8_lossy(&err_b.lock().map(|b| b.clone()).unwrap_or_default());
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
    fn umus_lines_tell_what_a_start_is_doing_and_why_it_failed() {
        assert_eq!(phase_of("INFO: umu-launcher version 1.4.4\nINFO: Downloading UMU-Proton-11.0-2e-x86_64.tar.gz...\n"), "download");
        assert_eq!(phase_of("INFO: Downloading steamrt4 (latest), please wait...\nINFO: steamrt4: SHA256 is OK\n"), "unpack");
        assert_eq!(phase_of("INFO: Extracting UMU-Proton-11.0-2e.tar.gz...\nINFO: Running 'UMU-Proton-11.0-2e' using runtime 'steamrt4'\n"), "setup");
        assert_eq!(phase_of(""), "");
        assert!(why_of("ERROR: Aborting Proton install due to network error").contains("internet"));
        assert!(why_of("err:winediag:nodrv_CreateWindow Application tried to create a window, but no driver could be loaded.").contains("screen"));
        assert_eq!(why_of("Unhandled exception in Xalia:\nSystem.ApplicationException: No displays available"), "");
        assert!(why_of("OSError: [Errno 28] No space left on device").contains("full"));
        assert_eq!(why_of("fsync: up and running."), "");
    }

    #[test]
    fn a_broken_exe_is_told_from_a_real_one() {
        let d = std::env::temp_dir().join(format!("obsydyn-exe-{}", now()));
        std::fs::create_dir_all(&d).unwrap();
        let put = |n: &str, b: &[u8]| { let p = d.join(n); std::fs::write(&p, b).unwrap(); p };
        let mut real = vec![0u8; 128];
        real[..2].copy_from_slice(b"MZ");
        real[60] = 64;
        real[64..66].copy_from_slice(b"PE");
        let (good, short) = (put("good.exe", &real), put("short.exe", b"MZ this is no program"));
        real[64] = 0;
        let zeroed = put("zeroed.exe", &real);
        let r = (not_a_program(&good), not_a_program(&short), not_a_program(&zeroed), not_a_program(&d.join("missing.exe")));
        let _ = std::fs::remove_dir_all(&d);
        assert_eq!(r, (false, true, true, false));
    }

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
    fn a_hook_with_a_lot_of_output_is_not_held_up() {
        let t = Instant::now();
        // Windows prints a ready file: `for ... echo` wrote line by line and took over 20 s on a busy PC,
        // which tested the PC's speed and not the pipes. 400 KB is far more than a pipe holds.
        let big = std::env::temp_dir().join("obsydyn-test-hook-big.txt");
        if cfg!(windows) { std::fs::write(&big, "x".repeat(400_000)).unwrap(); }
        let cmd = if cfg!(windows) { "cd /d %TMP% && type obsydyn-test-hook-big.txt" } else { "head -c 400000 /dev/zero | tr '\\0' x" };
        let out = run_hook("test_hook_big", "test", cmd, 20);
        let _ = std::fs::remove_file(&big);
        assert!(t.elapsed().as_secs() < 15, "{out}");
        assert!(out.contains("finished, exit code 0") && out.contains("xxxx"));
    }
    #[test]
    fn hook_stops_at_the_time_limit() {
        let t = Instant::now();
        let out = run_hook("test_hook", "test", if cfg!(windows) { "ping -n 21 127.0.0.1" } else { "sleep 20" }, 1);
        assert!(t.elapsed().as_secs() < 12 && out.contains("time limit"));
    }
}
