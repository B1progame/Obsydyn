//! Updates for the other apps on this PC (Modrinth, launchers, tools): winget on Windows, Flatpak on
//! Linux. Both ask the system's package tool, so nothing is downloaded from anywhere else.

use serde::Serialize;
use std::process::{Command, Stdio};

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct AppUpdate {
    pub id: String,
    pub name: String,
    pub version: String,
    pub available: String,
}

fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    cmd.stdin(Stdio::null())
}

#[cfg(windows)]
fn winget() -> std::path::PathBuf {
    // winget lives in WindowsApps, which a program started without a shell may not have on PATH
    std::env::var_os("LOCALAPPDATA").map(|d| std::path::PathBuf::from(d).join(r"Microsoft\WindowsApps\winget.exe")).filter(|p| p.is_file()).unwrap_or_else(|| "winget".into())
}

/// winget's table, in any language: the columns start where the header's words start, and the
/// header is the line right above the dashes.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn parse_winget(out: &str) -> Vec<AppUpdate> {
    let lines: Vec<&str> = out.lines().map(|l| l.rsplit('\r').next().unwrap_or(l)).collect();
    let Some(dash) = lines.iter().position(|l| l.trim_start().starts_with("----") && l.trim().chars().all(|c| c == '-')) else { return vec![] };
    if dash == 0 { return vec![] }
    let head: Vec<char> = lines[dash - 1].chars().collect();
    let mut starts = Vec::new();
    for i in 0..head.len() { if head[i] != ' ' && (i == 0 || head[i - 1] == ' ') { starts.push(i) } }
    if starts.len() < 4 { return vec![] }
    let mut out_list = Vec::new();
    for l in &lines[dash + 1..] {
        if l.trim().is_empty() { break }
        let c: Vec<char> = l.chars().collect();
        // a line shorter than the table is the closing "N upgrades available."
        if c.len() < starts[3] { break }
        let col = |k: usize| -> String {
            let a = starts[k].min(c.len());
            let b = starts.get(k + 1).copied().unwrap_or(c.len()).min(c.len());
            c[a..b].iter().collect::<String>().trim().to_string()
        };
        let (name, id, version, available) = (col(0), col(1), col(2), col(3));
        if id.is_empty() || id.ends_with('…') || available.is_empty() || id.contains(' ') { continue }
        // "< 175.4" up to 175.4: Windows doesn't know the real version, so it is not an update
        if version.trim_start_matches('<').trim() == available { continue }
        if self_updating(&id) { continue }
        let name = name.strip_prefix("Uninstall ").unwrap_or(&name).to_string();
        out_list.push(AppUpdate { id, name, version, available });
    }
    out_list
}

/// Launchers that update themselves when opened. winget reads their version wrong (Epic shows
/// 0.133 while 1.3 is installed), so an update through it never ends: they are left to themselves.
pub fn self_updating(id: &str) -> bool {
    const IDS: [&str; 10] = ["EpicGames.EpicGamesLauncher", "Ubisoft.Connect", "Valve.Steam", "ElectronicArts.EADesktop", "ElectronicArts.Origin", "Blizzard.BattleNet", "Moonsworth.LunarClient", "Discord.Discord", "GOG.Galaxy", "RiotGames.LeagueOfLegends.EUW"];
    IDS.iter().any(|x| x.eq_ignore_ascii_case(id)) || id.starts_with("RiotGames.")
}

/// winget's progress, from a line like "  ███▒▒▒  12.0 MB / 45.6 MB" or "  ███▒▒  37%".
pub fn progress_of(line: &str) -> Option<f32> {
    if let Some(i) = line.find('%') {
        let num: String = line[..i].chars().rev().take_while(|c| c.is_ascii_digit() || *c == '.').collect::<Vec<_>>().into_iter().rev().collect();
        if let Ok(v) = num.parse::<f32>() { return Some((v / 100.0).clamp(0.0, 1.0)) }
    }
    let parts: Vec<&str> = line.split('/').collect();
    if parts.len() == 2 {
        let num = |s: &str, last: bool| -> Option<f32> {
            let w: Vec<&str> = s.split_whitespace().collect();
            let t = if last { w.first() } else { w.get(w.len().checked_sub(2)?) }?;
            t.replace(',', ".").parse().ok()
        };
        if let (Some(a), Some(b)) = (num(parts[0], false), num(parts[1], true)) { if b > 0.0 { return Some((a / b).clamp(0.0, 1.0)) } }
    }
    None
}

/// Flatpak's "remote-ls --updates" columns: application, name, version, separated by tabs.
#[cfg_attr(windows, allow(dead_code))]
pub fn parse_flatpak(out: &str) -> Vec<AppUpdate> {
    out.lines().filter_map(|l| {
        let mut p = l.split('\t');
        let id = p.next()?.trim().to_string();
        let name = p.next().unwrap_or_default().trim().to_string();
        let available = p.next().unwrap_or_default().trim().to_string();
        (!id.is_empty() && id.contains('.')).then(|| AppUpdate { name: if name.is_empty() { id.clone() } else { name }, id, version: String::new(), available })
    }).collect()
}

/// The apps that have a newer version.
pub fn list() -> Result<Vec<AppUpdate>, String> {
    #[cfg(windows)]
    {
        let o = quiet(Command::new(winget()).args(["upgrade", "--include-unknown", "--accept-source-agreements", "--disable-interactivity"]))
            .stderr(Stdio::null()).output().map_err(|_| "winget is not on this PC. Install the App Installer from the Microsoft Store.".to_string())?;
        let mut v = parse_winget(&String::from_utf8_lossy(&o.stdout));
        v.extend(crate::ghapps::list());
        Ok(v)
    }
    #[cfg(not(windows))]
    {
        let o = quiet(obsydyn_core::host::command("flatpak").args(["remote-ls", "--updates", "--app", "--columns=application,name,version"]))
            .output().map_err(|_| "Flatpak is not on this system".to_string())?;
        let v = parse_flatpak(&String::from_utf8_lossy(&o.stdout));
        // a failed look (no network) is not "everything is up to date"
        if v.is_empty() && !o.status.success() {
            return Err(format!("Flatpak said no: {}", String::from_utf8_lossy(&o.stderr).trim().lines().last().unwrap_or("unknown reason")));
        }
        Ok(v)
    }
}

fn safe_id(id: &str) -> bool {
    id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) && id.len() < 120 && id.chars().all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
}

/// Why an update did not happen, in plain words. Some answers start with a word the app acts on:
/// "SELF|" the app updates itself, "NONE|" there is no newer version for this PC, "REINSTALL|"
/// the new version needs the old one removed first. winget's own text is in the system's language
/// and often only points to a log, so the log is read for the real reason.
pub fn reason(code: u32, said: &str) -> String {
    match code {
        0x8A15_0114 => return "SELF|This app updates itself. Obsydyn leaves it to its own updater.".into(),
        0x8A15_002B => return "NONE|There is no newer version for this PC.".into(),
        0x8A15_008E => return "REINSTALL|The new version installs differently, so the old one has to go first. Reinstall does both; your settings stay.".into(),
        0x8A15_0011 => return "The download did not match what the publisher announced. Try again later.".into(),
        0x8A15_0109 | 1618 => return "Another installer was running. Try again.".into(),
        0x8A15_0101 | 0x8A15_0102 => return "The app is open. Close it, then try again.".into(),
        0x8A15_0107 | 0x8A15_010D => return "Not enough space on the drive.".into(),
        0x8A15_010A | 0x8A15_0106 => return "The update was refused by Windows or by an app that is open. Close the app and try again.".into(),
        0x8A15_0108 => return "The update needs a restart of the PC to finish.".into(),
        _ => {}
    }
    // two updates at once reached for the same file: fine again once the other one is done
    if code == 0x8007_0020 || said.to_lowercase().contains("0x80070020") {
        return "RETRY|Another update was using the same file. It is tried again when the others are done.".into()
    }
    // a portable app whose folder was changed after it was installed: winget only replaces it when forced
    if said.contains("--force") {
        return "REINSTALL|Files in its folder were changed after it was installed, so it can't simply be replaced. Reinstall puts in a fresh copy; files you added to its folder are removed.".into()
    }
    // a line pointing to the installer's log: the log says what went wrong
    if let Some(log) = log_path(said) {
        if let Some(why) = std::fs::read(&log).ok().and_then(|b| from_log(&String::from_utf8_lossy(&b))) { return why }
    }
    let plain = log_path(said).map(|_| String::new()).unwrap_or_else(|| said.trim().to_string());
    if plain.is_empty() { format!("The installer stopped (code {code:X}).") } else { plain }
}

/// Whether an update failed only because it needs administrator rights.
#[cfg_attr(not(windows), allow(dead_code))]
fn needs_admin(code: u32, said: &str) -> bool {
    let low = said.to_lowercase();
    code == 0x8007_3D28 || code == 0x8A15_0056 || low.contains("0x80073d28") || low.contains("administrator privileges") || low.contains("administratorrechte")
}

/// Marks a reason that means: install for all accounts, with administrator rights.
const MACHINE: &str = "MACHINE|";

/// Runs the update again with administrator rights: Windows asks the person first. `machine`:
/// installed for every account, so the new version goes there too.
#[cfg(windows)]
fn as_admin(id: &str, machine: bool) -> Result<(), String> {
    let exe = winget();
    let scope = if machine { ",'--scope','machine'" } else { "" };
    let args = format!("'upgrade','--id','{id}','--exact','--silent','--include-unknown','--accept-package-agreements','--accept-source-agreements','--disable-interactivity'{scope}");
    let script = format!("try {{ $p = Start-Process -FilePath '{}' -ArgumentList {args} -Verb RunAs -WindowStyle Hidden -Wait -PassThru; exit $p.ExitCode }} catch {{ exit 1223 }}", exe.display().to_string().replace('\'', "''"));
    let st = quiet(Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &script])).stdout(Stdio::null()).stderr(Stdio::null()).status().map_err(|e| e.to_string())?;
    match st.code().unwrap_or(-1) as u32 {
        0 => Ok(()),
        1223 => Err("This update needs administrator rights, and Windows' permission prompt was declined.".into()),
        c => Err(reason(c, "")),
    }
}

/// A Windows path to a .log file in a line of text.
fn log_path(line: &str) -> Option<std::path::PathBuf> {
    let end = line.to_ascii_lowercase().rfind(".log")? + 4;
    let start = line[..end].char_indices().rev().find(|(i, c)| *c == ':' && *i > 0 && line.as_bytes()[i - 1].is_ascii_alphabetic()).map(|(i, _)| i - 1)?;
    Some(std::path::PathBuf::from(&line[start..end]))
}

/// The reason in an installer's log: programs that keep files in use, most often.
pub fn from_log(log: &str) -> Option<String> {
    let mut names: Vec<String> = log.lines().filter_map(|l| { let l = l.trim(); let i = l.find("(PID")?; Some(l[..i].trim().rsplit(['\\', ' ']).next()?.to_string()) }).filter(|n| !n.is_empty()).collect();
    names.sort(); names.dedup();
    if !names.is_empty() { return Some(format!("In use by {}. Close {}, then try again.", names.join(", "), if names.len() == 1 { "it" } else { "them" })) }
    let low = log.to_lowercase();
    if low.contains("installed for everyone") || low.contains("allusers=1") || low.contains("per-machine installation") { return Some(format!("{MACHINE}The old version is installed for every account, so the update has to be too. That needs administrator rights.")) }
    if low.contains("1618") || low.contains("another installation is in progress") { return Some("Another installer was running. Try again.".into()) }
    if low.contains("reboot") && low.contains("required") || low.contains("restart is required") { return Some("The update needs a restart of the PC to finish.".into()) }
    if low.contains("access is denied") || low.contains("zugriff verweigert") { return Some("Windows refused access. Close the app and try again.".into()) }
    None
}

/// Removes an app and installs its newest version, for updates that can't replace the old one.
pub fn reinstall(id: &str, tell: &dyn Fn(Step)) -> Result<(), String> {
    if !safe_id(id) { return Err("not a package id".into()) }
    #[cfg(windows)]
    if crate::ghapps::is_ours(id) { return crate::ghapps::update(id, tell) }
    tell(Step { phase: "install", got: 0, total: 0 });
    #[cfg(windows)]
    {
        let run = |args: &[&str]| quiet(Command::new(winget()).args(args)).stdout(Stdio::null()).stderr(Stdio::null()).status().map_err(|e| e.to_string());
        let st = run(&["uninstall", "--id", id, "--exact", "--silent", "--force", "--accept-source-agreements", "--disable-interactivity"])?;
        if !st.success() { return Err(reason(st.code().unwrap_or(-1) as u32, "")) }
        let st = run(&["install", "--id", id, "--exact", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"])?;
        if !st.success() { return Err(format!("The old version is removed, but the new one did not install: {}", reason(st.code().unwrap_or(-1) as u32, "").trim_start_matches("REINSTALL|"))) }
        Ok(())
    }
    #[cfg(not(windows))]
    { update(id, tell) }
}

/// How far an update is: its step, and while downloading the bytes so far and in all (0 when unknown).
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
pub struct Step { pub phase: &'static str, pub got: u64, pub total: u64 }

/// The installer winget is downloading for an app, in its own temp folder ("Python.Python.3.11.3.11.9"):
/// the size of the newest folder for this id.
#[cfg_attr(not(windows), allow(dead_code))]
fn downloaded(id: &str) -> u64 {
    let root = std::env::temp_dir().join("WinGet");
    let pre = format!("{}.", id.to_lowercase());
    let newest = std::fs::read_dir(&root).into_iter().flatten().flatten()
        .filter(|e| e.file_name().to_string_lossy().to_lowercase().starts_with(&pre))
        .max_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
    newest.map(|d| std::fs::read_dir(d.path()).into_iter().flatten().flatten().filter_map(|f| f.metadata().ok()).filter(|m| m.is_file()).map(|m| m.len()).sum()).unwrap_or(0)
}

/// The size of the file at an address, from the server, without downloading it.
fn size_of(url: &str) -> u64 {
    ureq::head(url).timeout(std::time::Duration::from_secs(10)).call().ok()
        .and_then(|r| r.header("Content-Length").and_then(|v| v.parse().ok())).unwrap_or(0)
}

enum Msg { Pct(f32), Url(String), Install }

/// Updates one app, silently, telling how far it is. Installers that need administrator
/// rights ask Windows for them. Afterwards it checks that the new version really arrived.
pub fn update(id: &str, tell: &dyn Fn(Step)) -> Result<(), String> {
    if !safe_id(id) { return Err("not a package id".into()) }
    #[cfg(windows)]
    let mut cmd = Command::new(winget());
    #[cfg(windows)]
    cmd.args(["upgrade", "--id", id, "--exact", "--silent", "--include-unknown", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]);
    #[cfg(not(windows))]
    let mut cmd = obsydyn_core::host::command("flatpak");
    #[cfg(not(windows))]
    cmd.args(["update", "-y", "--noninteractive", id]);
    // winget says why on its output, flatpak on its error output
    let mut child = quiet(&mut cmd).stdout(Stdio::piped()).stderr(if cfg!(windows) { Stdio::null() } else { Stdio::piped() }).spawn().map_err(|e| e.to_string())?;
    let out = child.stdout.take();
    let errors = child.stderr.take().map(|mut e| std::thread::spawn(move || {
        let mut s = Vec::new();
        let _ = std::io::Read::read_to_end(&mut e, &mut s);
        String::from_utf8_lossy(&s).trim().lines().last().unwrap_or_default().to_string()
    }));
    let last = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let (tx, rx) = std::sync::mpsc::channel::<Msg>();
    let keep = last.clone();
    let reader = std::thread::spawn(move || {
        use std::io::Read;
        let Some(mut o) = out else { return };
        let mut buf = [0u8; 4096];
        let mut line = Vec::new();
        let mut downloading = false;
        while let Ok(n) = o.read(&mut buf) {
            if n == 0 { break }
            for &b in &buf[..n] {
                if b == b'\r' || b == b'\n' {
                    let l = String::from_utf8_lossy(&line).trim().to_string();
                    // winget prints no percentage into a pipe, only its steps, in the system's
                    // language: a download address means downloading, the line after it installing
                    if let Some(p) = progress_of(&l) { let _ = tx.send(Msg::Pct(p)); }
                    else if let Some(i) = l.find("https://") { downloading = true; let _ = tx.send(Msg::Url(l[i..].split_whitespace().next().unwrap_or_default().to_string())); }
                    else if l.chars().filter(|c| c.is_alphabetic()).count() > 6 {
                        if downloading { downloading = false; let _ = tx.send(Msg::Install); }
                        *keep.lock().unwrap() = l;
                    }
                    line.clear();
                } else { line.push(b) }
            }
        }
    });
    // a hidden installer that waits for a click would hang forever: 45 minutes per step at most
    tell(Step { phase: "start", got: 0, total: 0 });
    let total = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(0));
    let mut phase = "start";
    let mut pct: Option<f32> = None;
    let mut began = std::time::Instant::now();
    let mut seen = 0u64;
    let status = loop {
        while let Ok(m) = rx.try_recv() {
            began = std::time::Instant::now();
            match m {
                Msg::Url(u) => { phase = "download"; let t = total.clone(); std::thread::spawn(move || t.store(size_of(&u), std::sync::atomic::Ordering::Relaxed)); }
                Msg::Install => { phase = "install"; }
                Msg::Pct(p) => { if phase == "start" { phase = "download" } pct = Some(p) }
            }
        }
        let all = total.load(std::sync::atomic::Ordering::Relaxed);
        if phase == "download" {
            #[cfg(windows)]
            let got = downloaded(id);
            #[cfg(not(windows))]
            let got = 0u64;
            let (got, all) = match (got, pct) { (0, Some(p)) => ((p * 1000.0) as u64, 1000), (g, _) => (if all > 0 { g.min(all) } else { g }, all) };
            if got != seen { seen = got; began = std::time::Instant::now(); }
            tell(Step { phase, got, total: all });
        } else { tell(Step { phase, got: 0, total: 0 }) }
        if let Some(st) = child.try_wait().map_err(|e| e.to_string())? { break st }
        if began.elapsed().as_secs() > 45 * 60 {
            let _ = child.kill();
            return Err("the installer did not finish within 45 minutes and was stopped".into());
        }
        std::thread::sleep(std::time::Duration::from_millis(400));
    };
    let _ = reader.join();
    tell(Step { phase: "check", got: 0, total: 0 });
    let said = last.lock().unwrap().clone();
    if !status.success() {
        let said = errors.and_then(|t| t.join().ok()).filter(|e| !e.is_empty()).unwrap_or(said);
        let code = status.code().unwrap_or(-1) as u32;
        // installed for all accounts (an app from Microsoft's package format, like WSL): winget does
        // not ask for administrator rights itself, so it is run again with Windows' own prompt
        #[cfg(windows)]
        if needs_admin(code, &said) {
            tell(Step { phase: "admin", got: 0, total: 0 });
            return as_admin(id, false);
        }
        let why = reason(code, &said);
        #[cfg(windows)]
        if why.starts_with(MACHINE) {
            tell(Step { phase: "admin", got: 0, total: 0 });
            return as_admin(id, true);
        }
        return Err(why.trim_start_matches(MACHINE).to_string())
    }
    // the installer said yes: is the new version really there?
    #[cfg(windows)]
    if list().map(|l| l.iter().any(|a| a.id.eq_ignore_ascii_case(id) && !a.version.eq_ignore_ascii_case("unknown"))).unwrap_or(false) {
        return Err("the installer finished, but Windows still lists the old version. Open the app once; it may finish updating itself.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_wingets_table_in_any_language() {
        let out = "   - \r   \\ \rName                    ID                     Version  Verfügbar Quelle\n\
---------------------------------------------------------------------------------\n\
7-Zip 26.03 (x64)       7zip.7zip              26.03    26.06     winget\n\
Modrinth App            Modrinth.ModrinthApp   0.24.1   0.25.0    winget\n\
Some Long Name…         Vendor.Truncat…        1.0      2.0       winget\n\
51 Aktualisierungen verfügbar.\n";
        let l = parse_winget(out);
        assert_eq!(l.len(), 2);
        assert_eq!(l[1], AppUpdate { id: "Modrinth.ModrinthApp".into(), name: "Modrinth App".into(), version: "0.24.1".into(), available: "0.25.0".into() });
        assert!(parse_winget("No installed package found matching input criteria.").is_empty());
    }

    #[test]
    fn skips_self_updating_and_unknown_versions() {
        let out = "Name                    ID                          Version          Available      Source\n\
-------------------------------------------------------------------------------------------\n\
Epic Games Launcher     EpicGames.EpicGamesLauncher 0.133.0          1.3.210.0      winget\n\
Ubisoft Thing           Ubi.Thing                   < 175.4.0.13459  175.4.0.13459  winget\n\
Uninstall Foo Client    Foo.Client                  3.7.23-ow        3.7.28         winget\n";
        let l = parse_winget(out);
        assert_eq!(l.len(), 1);
        assert_eq!(l[0].name, "Foo Client");
    }

    #[test]
    fn reads_wingets_progress() {
        assert_eq!(progress_of("  ██████▒▒▒▒  37%"), Some(0.37));
        assert!((progress_of("  ████▒▒  12.0 MB / 48.0 MB").unwrap() - 0.25).abs() < 0.001);
        assert_eq!(progress_of("Successfully installed"), None);
    }

    #[test]
    fn reads_flatpaks_list() {
        let l = parse_flatpak("com.modrinth.ModrinthApp\tModrinth App\t0.25.0\ncom.valvesoftware.Steam\tSteam\t1.0.0.82\n");
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].id, "com.modrinth.ModrinthApp");
    }

    #[test]
    fn only_plain_package_ids_are_passed_on() {
        assert!(safe_id("Modrinth.ModrinthApp"));
        assert!(!safe_id("x; rm -rf /"));
        assert!(!safe_id("--source evil"));
        assert!(!safe_id("--force"));
    }

    /// Reaches python.org and reads winget's folder: `cargo test measures -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn measures_a_download() {
        let t = size_of("https://www.python.org/ftp/python/3.11.9/python-3.11.9-amd64.exe");
        println!("server size {t}, winget folder {}", downloaded("Python.Python.3.11"));
        assert!(t > 10_000_000);
    }

    #[test]
    fn explains_why_an_update_failed() {
        assert!(reason(0x8A15_0114, "").starts_with("SELF|"));
        assert!(reason(0x8A15_008E, "").starts_with("REINSTALL|"));
        assert!(reason(0x8A15_0006, "0x80070020 : The process cannot access the file because it is being used by another process.").starts_with("RETRY|"));
        assert!(needs_admin(0x8A15_0006, "Installation fehlgeschlagen mit Exitcode: 0x80073d28 : The package installation failed because administrator privileges are required."));
        assert!(!needs_admin(0x8A15_0006, "Something else"));
        assert!(reason(0x8A15_0006, "Das Portable-Paket kann nicht entfernt werden, da es geändert wurde. Um dies außer Kraft zu setzen, verwenden Sie „--force“").starts_with("REINSTALL|"));
        assert!(from_log("MSI (s): Product: WordCraft -- This app is already installed for everyone. Choose Everyone to update it, or pass ALLUSERS=1 to msiexec.").unwrap().starts_with(MACHINE));
        let log = "x\nDefaulting to Cancel for suppressed message box (Retry/Cancel):\n   The following process(es) use Git for Windows:\n\n   bash.exe (PID 34864)\n   bash.exe (PID 68360)\n   Please terminate those processes and retry.\n";
        assert_eq!(from_log(log).unwrap(), "In use by bash.exe. Close it, then try again.");
        assert_eq!(log_path("Das Protokoll ist verfügbar unter: C:\\Temp\\Git.Git-26.log").unwrap(), std::path::PathBuf::from("C:\\Temp\\Git.Git-26.log"));
        // a line that only points to a missing log says no path
        assert!(!reason(0x8A15_0006, "Log: C:\\nowhere\\x.log").contains("nowhere"));
    }
}
