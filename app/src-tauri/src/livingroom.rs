//! Small helpers for the living room: the TV over HDMI-CEC (Linux, through an installed cec-ctl or cec-client),
//! the system voice where the web view has none, and finding and starting Sunshine and Moonlight.
//! Nothing here installs anything or runs by itself: CEC is off until it is turned on.

use super::{err, Shared};
use serde::Serialize;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Runs a command with a time limit and gives back what it printed. None: not there, failed or too slow.
fn run(mut c: Command, input: &str, limit: Duration) -> Option<String> {
    use std::io::{Read, Write};
    c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child = c.spawn().ok()?;
    if let Some(mut i) = child.stdin.take() { let _ = i.write_all(input.as_bytes()); }
    let mut out = child.stdout.take()?;
    let reader = std::thread::spawn(move || { let mut s = String::new(); let _ = out.read_to_string(&mut s); s });
    let end = Instant::now() + limit;
    loop {
        match child.try_wait() {
            Ok(Some(st)) => return reader.join().ok().filter(|_| st.success()),
            Ok(None) if Instant::now() < end => std::thread::sleep(Duration::from_millis(50)),
            _ => { let _ = child.kill(); let _ = child.wait(); return None }
        }
    }
}

fn host(program: &str, args: &[&str]) -> Command { let mut c = obsydyn_core::host::command(program); c.args(args); c }

// ------------------------------------------------------------ HDMI-CEC

#[derive(Serialize, Clone, PartialEq, Debug)]
pub struct CecDevice { pub id: String, pub name: String }

#[derive(Serialize, Default)]
pub struct CecInfo {
    /// this system can have CEC at all (Linux)
    pub supported: bool,
    /// "cec-ctl", "cec-client" or empty when neither is installed
    pub tool: String,
    pub devices: Vec<CecDevice>,
}

/// "1.0.0.0" out of the adapter's description, None when it is not connected to a TV ("f.f.f.f").
pub fn physical_address(text: &str) -> Option<String> {
    let line = text.lines().find(|l| l.trim_start().starts_with("Physical Address"))?;
    let a = line.split(':').nth(1)?.trim();
    (a.split('.').count() == 4 && a.chars().all(|c| c.is_ascii_hexdigit() || c == '.') && a != "f.f.f.f").then(|| a.to_string())
}

fn detect() -> CecInfo {
    if !cfg!(target_os = "linux") { return CecInfo::default() }
    let mut v = CecInfo { supported: true, ..Default::default() };
    if run(host("cec-ctl", &["--version"]), "", Duration::from_secs(3)).is_some() {
        v.tool = "cec-ctl".into();
        let list = run(host("sh", &["-c", "ls /dev/cec* 2>/dev/null"]), "", Duration::from_secs(3)).unwrap_or_default();
        v.devices = list.split_whitespace().filter(|d| d.starts_with("/dev/cec")).map(|d| {
            let about = run(host("cec-ctl", &["-d", d]), "", Duration::from_secs(3)).unwrap_or_default();
            let name = match physical_address(&about) { Some(a) => format!("{d} (HDMI {a})"), None => d.to_string() };
            CecDevice { id: d.to_string(), name }
        }).collect();
    } else if run(host("sh", &["-c", "command -v cec-client"]), "", Duration::from_secs(3)).is_some() {
        v.tool = "cec-client".into();
        v.devices = vec![CecDevice { id: "default".into(), name: "CEC adapter".into() }];
    }
    v
}

/// Switches one TV on (and to this PC's input) or off.
fn power_one(tool: &str, device: &str, on: bool) -> bool {
    power_with(tool, device, on, &|program, args, input, limit| run(host(program, args), input, limit))
}

/// The same with the program runner handed in, so tests can stand in for the TV.
fn power_with(tool: &str, device: &str, on: bool, exec: &dyn Fn(&str, &[&str], &str, Duration) -> Option<String>) -> bool {
    let limit = Duration::from_secs(4);
    if tool == "cec-client" {
        let send = |line: &str| exec("cec-client", &["-s", "-d", "1"], line, limit).is_some();
        return if on { send("on 0\n") & send("as\n") } else { send("standby 0\n") };
    }
    let ctl = |args: &[&str]| { let mut a = vec!["-d", device]; a.extend_from_slice(args); exec("cec-ctl", &a, "", limit) };
    if ctl(&["--playback"]).is_none() { return false }
    if !on { return ctl(&["--to", "0", "--standby"]).is_some() }
    if ctl(&["--to", "0", "--image-view-on"]).is_none() { return false }
    match ctl(&[]).as_deref().and_then(physical_address) {
        Some(a) => ctl(&["--active-source", &format!("phys-addr={a}")]).is_some(),
        None => true,
    }
}

/// The TVs the person left on: every found one unless its own switch is off.
fn power(on: bool, off: &[String]) -> u32 {
    let i = detect();
    switch_all(&i.devices, off, |id| power_one(&i.tool, id, on))
}

fn switch_all(devices: &[CecDevice], off: &[String], mut one: impl FnMut(&str) -> bool) -> u32 {
    devices.iter().filter(|d| !off.contains(&d.id)).filter(|d| one(&d.id)).count() as u32
}

fn settings(a: &super::App) -> Option<Vec<String>> {
    let get = |k: &str| a.store.get_setting(None, k).ok().flatten();
    if get("cec").as_deref() != Some("true") { return None }
    Some(get("cec_off").and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default())
}

#[tauri::command(async)]
pub fn cec_info() -> CecInfo { detect() }

/// A test press in Settings: does not need the switch.
#[tauri::command(async)]
pub fn cec_test(on: bool) -> Result<u32, String> { match power(on, &[]) { 0 => Err("The TV did not answer.".into()), n => Ok(n) } }

/// At the start of Obsydyn (off the main thread).
pub fn tv_on(h: tauri::AppHandle) {
    use tauri::Manager;
    if !cfg!(target_os = "linux") { return }
    std::thread::spawn(move || {
        let off = { let st = h.state::<std::sync::Mutex<super::App>>(); let Ok(a) = st.lock() else { return }; settings(&a) };
        if let Some(off) = off { power(true, &off); }
    });
}

/// When Obsydyn ends: at most a few seconds, then the program goes on closing.
pub fn tv_off(h: &tauri::AppHandle) {
    use tauri::Manager;
    if !cfg!(target_os = "linux") { return }
    let off = { let st = h.state::<std::sync::Mutex<super::App>>(); let Ok(a) = st.try_lock() else { return }; settings(&a) };
    let Some(off) = off else { return };
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || { power(false, &off); let _ = tx.send(()); });
    let _ = rx.recv_timeout(Duration::from_secs(6));
}

// ------------------------------------------------------------ the system voice (for web views without one)

/// Speaks through speech-dispatcher on Linux. Elsewhere the web view has a voice of its own.
#[tauri::command(async)]
pub fn say(text: String, lang: String) -> Result<(), String> {
    if !cfg!(target_os = "linux") { return Err("No system voice".into()) }
    let lang: String = lang.chars().filter(|c| c.is_ascii_alphabetic()).take(2).collect();
    let text: String = text.chars().filter(|c| !c.is_control()).take(600).collect();
    let _ = run(host("spd-say", &["-C"]), "", Duration::from_secs(2));
    if text.is_empty() { return Ok(()) }
    run(host("spd-say", &["-l", &lang, "--", &text]), "", Duration::from_secs(3)).map(|_| ()).ok_or_else(|| "No system voice".into())
}

// ------------------------------------------------------------ Sunshine and Moonlight

#[derive(Serialize, Default)]
pub struct StreamState { pub sunshine: bool, pub running: bool, pub moonlight: bool }

fn program(which: &str) -> Option<(String, Vec<String>)> {
    let (folder, exe, unix, flatpak) = match which {
        "sunshine" => ("Sunshine", "sunshine.exe", "sunshine", "dev.lizardbyte.app.Sunshine"),
        "moonlight" => ("Moonlight Game Streaming", "Moonlight.exe", "moonlight", "com.moonlight_stream.Moonlight"),
        _ => return None,
    };
    if cfg!(windows) {
        return ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(std::env::var_os)
            .map(|p| std::path::Path::new(&p).join(folder).join(exe)).find(|p| p.is_file()).map(|p| (p.to_string_lossy().into_owned(), vec![]));
    }
    // asked on the host: inside a Flatpak, /usr and /var are the sandbox's own
    const FIND: &str = "command -v \"$1\" >/dev/null 2>&1 && echo path && exit; flatpak info \"$2\" >/dev/null 2>&1 && echo flatpak";
    match run(host("sh", &["-c", FIND, "sh", unix, flatpak]), "", Duration::from_secs(3))?.trim() {
        "path" => Some((unix.into(), vec![])),
        "flatpak" => Some(("flatpak".into(), vec!["run".into(), flatpak.into()])),
        _ => None,
    }
}

pub fn installed(which: &str) -> bool { program(which).is_some() }

/// Sunshine's own page answers on this PC while it runs.
fn sunshine_running() -> bool { std::net::TcpStream::connect_timeout(&([127, 0, 0, 1], 47990).into(), Duration::from_millis(250)).is_ok() }

#[tauri::command(async)]
pub fn stream_state() -> StreamState { StreamState { sunshine: program("sunshine").is_some(), running: sunshine_running(), moonlight: program("moonlight").is_some() } }

/// Starts an installed Sunshine or Moonlight, only when the person presses it. A running Sunshine stays as it is.
#[tauri::command(async)]
pub fn stream_start(which: String) -> Result<(), String> {
    if which == "sunshine" && sunshine_running() { return Ok(()) }
    let (p, args) = program(&which).ok_or("Not installed")?;
    let mut c = if cfg!(windows) { Command::new(&p) } else { obsydyn_core::host::command_in(&p, std::iter::empty::<&str>(), None, &obsydyn_core::host::screen_env()) };
    c.args(&args);
    if let Some(dir) = std::path::Path::new(&p).parent().filter(|d| d.is_absolute()) { c.current_dir(dir); }
    c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map(|_| ()).map_err(err)
}

/// Guest data never outlives the session: see also the start and end of the program.
#[tauri::command(async)]
pub fn guest_end(h: tauri::AppHandle, app: Shared, id: i64) -> Result<(), String> {
    use obsydyn_core::model::{ProfileId, ProfileKind};
    use tauri::Manager;
    let data = h.path().app_data_dir().map_err(err)?;
    let a = app.lock().map_err(err)?;
    if a.runs.values().any(|r| r.profile.0 == id) { return Err("A game of this guest is still running".into()) }
    let temporary = a.store.list_profiles().map_err(err)?.iter().any(|p| p.id == Some(ProfileId(id)) && p.kind == ProfileKind::Guest { temporary: true });
    if !temporary { return Err("This is not a temporary guest".into()) }
    super::spielerspiel::mark_guests(&a.store, &[id]);
    a.store.delete_profile(&ProfileId(id)).map_err(err)?;
    crate::pics::remove_profile(&h, id);
    super::spielerspiel::sweep_guests(&a.store, &data.join("saves"), &super::spielerspiel::running(&a));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(tool: &str, on: bool) -> (bool, Vec<String>) {
        let log = std::cell::RefCell::new(Vec::new());
        let ok = power_with(tool, "/dev/cec0", on, &|p, a, input, _| {
            log.borrow_mut().push(format!("{p} {} {}", a.join(" "), input.trim()).trim().to_string());
            Some("  Physical Address : 2.0.0.0\n".into())
        });
        (ok, log.into_inner())
    }

    #[test]
    fn the_tv_is_switched_on_to_this_pcs_input_and_off_again() {
        let (ok, on) = record("cec-ctl", true);
        assert!(ok);
        assert_eq!(on, ["cec-ctl -d /dev/cec0 --playback", "cec-ctl -d /dev/cec0 --to 0 --image-view-on", "cec-ctl -d /dev/cec0", "cec-ctl -d /dev/cec0 --active-source phys-addr=2.0.0.0"]);
        assert_eq!(record("cec-ctl", false).1, ["cec-ctl -d /dev/cec0 --playback", "cec-ctl -d /dev/cec0 --to 0 --standby"]);
        assert_eq!(record("cec-client", true).1, ["cec-client -s -d 1 on 0", "cec-client -s -d 1 as"]);
        assert_eq!(record("cec-client", false).1, ["cec-client -s -d 1 standby 0"]);
    }

    #[test]
    fn a_tv_that_is_switched_off_for_this_is_left_alone() {
        let tv = |id: &str| CecDevice { id: id.into(), name: id.into() };
        let mut asked = Vec::new();
        let n = switch_all(&[tv("a"), tv("b")], &["a".to_string()], |id| { asked.push(id.to_string()); true });
        assert_eq!((n, asked), (1, vec!["b".to_string()]));
    }
    #[test]
    fn the_tvs_address_is_read() {
        assert_eq!(physical_address("Driver Info:\n\tPhysical Address           : 1.0.0.0\n"), Some("1.0.0.0".into()));
        assert_eq!(physical_address("  Physical Address : f.f.f.f"), None);
        assert_eq!(physical_address("nothing"), None);
    }
    #[test]
    fn only_the_two_programs_are_known() { assert!(program("cmd").is_none()); }
}
