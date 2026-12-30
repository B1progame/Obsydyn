//! PC setup for the first-run guide: which OS account is the family (console) account,
//! whether it signs in automatically, what it opens into, and Obsydyn starting with it.
//!
//! Changes that need administrator rights run as one elevated step: pkexec on Linux
//! (the system shows its own password prompt), a UAC prompt on Windows. Obsydyn never
//! sees or stores an OS password.

use serde::Serialize;
use std::process::{Command, Stdio};

#[derive(Serialize, Default)]
pub struct SysInfo {
    /// "windows" or "linux"
    pub os: String,
    /// e.g. "Bazzite 41" or "Windows"
    pub distro: String,
    /// the OS account Obsydyn runs as now
    pub me: String,
    /// normal user accounts on this PC
    pub users: Vec<String>,
    /// account that signs in by itself, if any
    pub autologin: Option<String>,
    /// session that account opens (Linux)
    pub session: Option<String>,
    /// sessions that can be chosen (Linux): (id, label)
    pub sessions: Vec<(String, String)>,
    /// accounts Obsydyn starts with for everyone (the family / console accounts)
    pub console_users: Vec<String>,
    /// the login manager (Linux): "sddm", "plasmalogin", "gdm" or "other"
    pub login: String,
}

/// Names that are safe in a command line: no leading `-`, so a name is never taken for an option.
fn safe(s: &str) -> bool {
    !s.is_empty() && s.len() <= 32 && !s.starts_with('-') && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
}

#[allow(dead_code)]
fn run(cmd: &mut Command) -> Option<String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let out = cmd.stderr(Stdio::null()).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

// ---------------------------------------------------------------- Linux

#[cfg(not(windows))]
const SESSION_FILE: &str = "/usr/local/share/wayland-sessions/obsydyn.desktop";
#[cfg(not(windows))]
const SDDM_FILE: &str = "/etc/sddm.conf.d/zz-obsydyn.conf";
#[cfg(not(windows))]
const MACHINE_CFG: &str = "/etc/obsydyn/console-users";
/// Plasma Login Manager (a fork of SDDM that newer KDE images use) reads /etc/plasmalogin.conf and its .d folder,
/// with the same [Autologin] and [Wayland] keys (see invent.kde.org/plasma/plasma-login-manager, CMakeLists.txt).
#[cfg(not(windows))]
const PLASMALOGIN_FILE: &str = "/etc/plasmalogin.conf.d/zz-obsydyn.conf";

/// A system file or folder of the PC: inside the Flatpak the sandbox has its own /etc and /usr, the host's are under /run/host.
#[cfg(not(windows))]
fn pc(path: &str) -> std::path::PathBuf {
    if obsydyn_core::host::in_flatpak() {
        let host = std::path::PathBuf::from(format!("/run/host{path}"));
        if std::fs::symlink_metadata(&host).is_ok() { return host }
    }
    path.into()
}

/// Which login manager starts the sessions: the display-manager.service link names it.
#[cfg(not(windows))]
fn login_manager() -> &'static str {
    let t = std::fs::read_link(pc("/etc/systemd/system/display-manager.service")).map(|p| p.to_string_lossy().to_lowercase()).unwrap_or_default();
    if t.contains("plasmalogin") { "plasmalogin" } else if t.contains("sddm") { "sddm" } else if t.contains("gdm") { "gdm" }
    else if pc("/etc/sddm.conf.d").is_dir() || pc("/usr/bin/sddm").exists() { "sddm" } else { "other" }
}

/// The session that starts Steam Gaming Mode on this PC: Bazzite's own image names it
/// gamescope-session-ogui-steam (usr/lib/sddm/sddm.conf.d/holo.conf), other builds gamescope-session-steam.
#[cfg(not(windows))]
fn steam_session() -> String {
    let have = |id: &str| ["/usr/share/wayland-sessions", "/usr/local/share/wayland-sessions", "/usr/share/xsessions"].iter().any(|d| pc(&format!("{d}/{id}.desktop")).is_file());
    ["gamescope-session-steam", "gamescope-session-ogui-steam"].iter().find(|id| have(id)).map(|s| s.to_string()).unwrap_or_else(|| "gamescope-session-steam".into())
}

#[cfg(not(windows))]
fn ini_value(text: &str, section: &str, key: &str) -> Option<String> {
    let mut inside = false;
    let mut found = None;
    for line in text.lines().map(str::trim) {
        if line.starts_with('[') { inside = line == format!("[{section}]"); continue }
        if inside {
            if let Some(v) = line.strip_prefix(&format!("{key}=")) { found = Some(v.trim().to_string()) }
        }
    }
    found.filter(|v| !v.is_empty())
}

#[cfg(not(windows))]
pub fn info() -> SysInfo {
    let mut s = SysInfo { os: "linux".into(), ..Default::default() };
    let rel = std::fs::read_to_string(pc("/etc/os-release")).unwrap_or_default();
    s.distro = rel.lines().find_map(|l| l.strip_prefix("PRETTY_NAME=")).map(|v| v.trim_matches('"').to_string()).unwrap_or_else(|| "Linux".into());
    s.me = std::env::var("USER").unwrap_or_default();
    for l in std::fs::read_to_string(pc("/etc/passwd")).unwrap_or_default().lines() {
        let f: Vec<&str> = l.split(':').collect();
        if f.len() < 7 { continue }
        let uid: u32 = f[2].parse().unwrap_or(0);
        if (1000..60000).contains(&uid) && !f[6].ends_with("nologin") && !f[6].ends_with("false") { s.users.push(f[0].to_string()) }
    }
    s.login = login_manager().into();
    // SDDM reads /usr/lib/sddm/sddm.conf.d, /etc/sddm.conf.d and /etc/sddm.conf (the last value wins; names in order);
    // Plasma Login Manager the same with its own names
    let mut files: Vec<std::path::PathBuf> = Vec::new();
    for (lib, etc, main) in [("/usr/lib/sddm/sddm.conf.d", "/etc/sddm.conf.d", "/etc/sddm.conf"), ("/usr/lib/plasmalogin/plasmalogin.conf.d", "/etc/plasmalogin.conf.d", "/etc/plasmalogin.conf")] {
        if (s.login == "plasmalogin") != main.contains("plasmalogin") { continue }
        for dir in [lib, etc] {
            if let Ok(rd) = std::fs::read_dir(pc(dir)) {
                let mut v: Vec<_> = rd.flatten().map(|e| e.path()).collect();
                v.sort();
                files.extend(v);
            }
        }
        files.push(pc(main));
    }
    for f in files {
        if let Ok(t) = std::fs::read_to_string(&f) {
            if let Some(u) = ini_value(&t, "Autologin", "User") { s.autologin = Some(u) }
            if let Some(x) = ini_value(&t, "Autologin", "Session") { s.session = Some(x.trim_end_matches(".desktop").to_string()) }
        }
    }
    for dir in ["/usr/share/wayland-sessions", "/usr/local/share/wayland-sessions", "/usr/share/xsessions"] {
        let Ok(rd) = std::fs::read_dir(pc(dir)) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()) != Some("desktop") { continue }
            let id = p.file_stem().and_then(|x| x.to_str()).unwrap_or_default().to_string();
            let text = std::fs::read_to_string(&p).unwrap_or_default();
            let name = ini_value(&text, "Desktop Entry", "Name").unwrap_or_else(|| id.clone());
            if !s.sessions.iter().any(|(i, _)| i == &id) { s.sessions.push((id, name)) }
        }
    }
    if !s.sessions.iter().any(|(i, _)| i == "obsydyn") { s.sessions.insert(0, ("obsydyn".into(), "Obsydyn".into())) }
    s.console_users = std::fs::read_to_string(pc(MACHINE_CFG)).unwrap_or_default().lines().map(str::trim).filter(|l| safe(l)).map(String::from).collect();
    s
}

/// Run a shell script as root through pkexec. The system asks for the password itself.
#[cfg(not(windows))]
pub(crate) fn as_root(script: &str) -> Result<(), String> {
    use std::io::Write;
    let mut child = obsydyn_core::host::command("pkexec").args(["sh", "-s"]).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| format!("pkexec not available: {e}"))?;
    child.stdin.take().ok_or("no stdin")?.write_all(script.as_bytes()).map_err(|e| e.to_string())?;
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    match out.status.code() {
        Some(0) => Ok(()),
        Some(126) | Some(127) => Err("cancelled".into()),
        _ => Err(String::from_utf8_lossy(&out.stderr).trim().to_string()),
    }
}

#[cfg(not(windows))]
pub fn create_user(name: &str) -> Result<(), String> {
    if !safe(name) { return Err("Use letters, numbers, dot, dash or underscore".into()) }
    let name = name.to_lowercase();
    // no password: the account is only reached by automatic sign-in or from an admin account
    as_root(&format!("id -u {name} >/dev/null 2>&1 || useradd -m -c 'Obsydyn family' {name}\nfor g in input video audio gamemode; do getent group $g >/dev/null && usermod -aG $g {name}; done\nexit 0\n"))
}

/// mode: "console" (Obsydyn as its own session), "desktop" (desktop session, Obsydyn fullscreen on top),
/// "steam" (Steam Gaming Mode), or "off" (remove everything Obsydyn set up).
#[cfg(not(windows))]
pub fn apply(user: Option<&str>, mode: &str, autologin: bool, desktop_session: Option<&str>) -> Result<(), String> {
    if mode == "off" {
        return as_root(&format!("rm -f {SDDM_FILE} {PLASMALOGIN_FILE} {SESSION_FILE} {MACHINE_CFG} /etc/xdg/autostart/obsydyn-family.desktop\nexit 0\n"));
    }
    let lm = login_manager();
    // only SDDM and Plasma Login Manager are known well enough to change; for GDM and others nothing is written
    // when it would need the login manager (a wrong guess could leave the PC without a way to sign in)
    if lm != "sddm" && lm != "plasmalogin" && (autologin || mode != "desktop") { return Err(format!("login:{lm}")) }
    let user = user.filter(|u| safe(u)).ok_or("Pick an account")?;
    // what starts Obsydyn outside: a Flatpak only exists inside its sandbox (/app/bin is not on the
    // host), so it is started through flatpak; otherwise the real binary is copied to /usr/local/bin
    let flatpak = obsydyn_core::host::in_flatpak();
    let run = if flatpak { format!("flatpak run {}", std::env::var("FLATPAK_ID").ok().filter(|i| safe(i)).unwrap_or_else(|| "dev.obsydyn.app".into())) } else { "/usr/local/bin/obsydyn".to_string() };
    let session = match mode {
        "console" => "obsydyn".to_string(),
        "steam" => steam_session(),
        _ => desktop_session.filter(|s| safe(s)).unwrap_or("plasma").to_string(),
    };
    let mut sh = String::from("set -e\n");
    if !flatpak {
        // the real binary: an AppImage reports its own file in $APPIMAGE
        let src = std::env::var("APPIMAGE").ok().map(std::path::PathBuf::from).or_else(|| std::env::current_exe().ok()).ok_or("cannot find Obsydyn")?;
        let src = src.display().to_string().replace('\'', "");
        sh += &format!("install -Dm755 '{src}' /usr/local/bin/obsydyn\n");
    }
    sh += &format!("mkdir -p /etc/obsydyn && printf '%s\\n' '{user}' > {MACHINE_CFG}\n");
    // console session: gamescope runs Obsydyn alone, like a console
    sh += "mkdir -p /usr/local/share/wayland-sessions\n";
    sh += &format!("cat > {SESSION_FILE} <<'EOF'\n[Desktop Entry]\nName=Obsydyn\nComment=Obsydyn console mode\nExec=gamescope -e -f -- {run} --console\nType=Application\nDesktopNames=gamescope\nEOF\n");
    // in a desktop session Obsydyn starts for the family account only (it checks the list itself)
    sh += &format!("cat > /etc/xdg/autostart/obsydyn-family.desktop <<'EOF'\n[Desktop Entry]\nType=Application\nName=Obsydyn\nExec={run} --autostart\nX-GNOME-Autostart-enabled=true\nEOF\n");
    // nothing is written for a sign-in that could not start: the account and the session file must exist
    sh += &format!("id -u {user} >/dev/null 2>&1 || {{ echo 'no such account' >&2; exit 1; }}\n");
    sh += &format!("for d in /usr/share/wayland-sessions /usr/local/share/wayland-sessions /usr/share/xsessions; do if [ -f \"$d/{session}.desktop\" ]; then ok=1; fi; done\n[ \"$ok\" = 1 ] || {{ echo 'no such session: {session}' >&2; exit 1; }}\n");
    if lm == "sddm" || lm == "plasmalogin" {
        let file = if lm == "plasmalogin" { PLASMALOGIN_FILE } else { SDDM_FILE };
        let dir = file.rsplit_once('/').map(|x| x.0).unwrap_or("/etc");
        sh += &format!("mkdir -p {dir}\n");
        // one file of our own, named to sort last: Bazzite rewrites its own zz-bazzite-autologin.conf and zz-holo-autologin.conf
        // at every boot (usr/libexec/bazzite-autologin), and a later name wins. Removing this file is the whole undo.
        if autologin {
            sh += &format!("cat > {file} <<'EOF'\n[Autologin]\nUser={user}\nSession={session}.desktop\nRelogin=true\n\n[Wayland]\nSessionDir=/usr/local/share/wayland-sessions,/usr/share/wayland-sessions\nEOF\n");
        } else {
            sh += &format!("cat > {file} <<'EOF'\n[Wayland]\nSessionDir=/usr/local/share/wayland-sessions,/usr/share/wayland-sessions\nEOF\n");
        }
    }
    as_root(&sh)
}

#[cfg(not(windows))]
pub fn open_os(what: &str) -> Result<(), String> {
    let target = match what { "accounts" => "systemsettings kcm_users", "login" => "systemsettings kcm_sddm", "sound" => "systemsettings kcm_pulseaudio", "display" | "hdr" => "systemsettings kcm_kscreen", "network" => "systemsettings kcm_networkmanagement", "bluetooth" => "systemsettings kcm_bluetooth", "microphone" => "systemsettings kcm_pulseaudio", _ => return Err("unknown".into()) };
    let mut it = target.split(' ');
    // with the screen: a window started from a Flatpak may otherwise never appear
    obsydyn_core::host::command_in(it.next().unwrap(), it, None, &obsydyn_core::host::screen_env()).spawn().map(|_| ()).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------- Windows

#[cfg(windows)]
const WINLOGON: &str = r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon";

#[cfg(windows)]
fn machine_cfg() -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".into())).join(r"Obsydyn\console-users.txt")
}

#[cfg(windows)]
fn reg_value(key: &str, name: &str) -> Option<String> {
    let out = run(Command::new("reg").args(["query", key, "/v", name]))?;
    out.lines().find(|l| l.trim_start().starts_with(name)).and_then(|l| l.split("REG_SZ").nth(1)).map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

#[cfg(windows)]
pub fn info() -> SysInfo {
    let mut s = SysInfo { os: "windows".into(), ..Default::default() };
    s.distro = run(Command::new("powershell").args(["-NoProfile", "-Command", "(Get-CimInstance Win32_OperatingSystem).Caption"])).map(|v| v.trim().replace("Microsoft ", "")).filter(|v| !v.is_empty()).unwrap_or_else(|| "Windows".into());
    s.me = std::env::var("USERNAME").unwrap_or_default();
    if let Some(out) = run(Command::new("powershell").args(["-NoProfile", "-Command", "Get-LocalUser | Where-Object Enabled | ForEach-Object Name"])) {
        s.users = out.lines().map(str::trim).filter(|l| !l.is_empty() && !["WDAGUtilityAccount", "DefaultAccount", "Guest", "Administrator"].contains(l)).map(String::from).collect();
    }
    if reg_value(WINLOGON, "AutoAdminLogon").as_deref() == Some("1") { s.autologin = reg_value(WINLOGON, "DefaultUserName") }
    s.console_users = std::fs::read_to_string(machine_cfg()).unwrap_or_default().lines().map(str::trim).filter(|l| safe(l)).map(String::from).collect();
    s
}

/// The elevated script as a `-EncodedCommand` value (base64 of UTF-16LE). It travels in the
/// arguments of the elevated process, so no file in a folder other programs can write is ever run
/// as administrator. Exit code 3: the script failed; the script itself may exit 4.
#[cfg(any(windows, test))]
fn encoded_script(script: &str) -> String {
    use base64::Engine;
    let text = format!("$ErrorActionPreference = 'Stop'\ntry {{\n{script}\n  exit 0\n}} catch {{ exit 3 }}\n");
    let bytes: Vec<u8> = text.encode_utf16().flat_map(u16::to_le_bytes).collect();
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

/// Run a PowerShell script elevated. Windows shows its UAC prompt.
#[cfg(windows)]
fn as_admin(script: &str) -> Result<(), String> {
    // exit 2: the UAC prompt was cancelled (Start-Process throws)
    let outer = format!("try {{ $p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','{}'; exit $p.ExitCode }} catch {{ exit 2 }}", encoded_script(script));
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-Command", &outer]);
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let code = cmd.status().map_err(|e| e.to_string())?.code();
    match code { Some(0) => Ok(()), Some(2) => Err("cancelled".into()), Some(4) => Err("password".into()), _ => Err("Windows refused the change".into()) }
}

#[cfg(windows)]
pub fn create_user(name: &str) -> Result<(), String> {
    if !safe(name) { return Err("Use letters, numbers, dot, dash or underscore".into()) }
    // a local account without a password, so Windows can sign in to it by itself
    as_admin(&format!("  if (-not (Get-LocalUser -Name '{name}' -ErrorAction SilentlyContinue)) {{ New-LocalUser -Name '{name}' -NoPassword -FullName '{name}' -Description 'Obsydyn family' | Out-Null; Add-LocalGroupMember -Group (Get-LocalGroup -SID 'S-1-5-32-545') -Member '{name}' }}\n  Set-LocalUser -Name '{name}' -PasswordNeverExpires $true"))
}

/// Windows signs in by itself only to an account without a password. For an account
/// with a password the guide opens the Windows dialog, where the person types it.
#[cfg(windows)]
pub fn apply(user: Option<&str>, mode: &str, autologin: bool, _desktop_session: Option<&str>) -> Result<(), String> {
    let cfg = machine_cfg();
    let run_key = r"HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run";
    let wl = r"HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon";
    if mode == "off" {
        return as_admin(&format!("  Remove-ItemProperty -Path '{run_key}' -Name 'Obsydyn Family' -ErrorAction SilentlyContinue\n  Remove-Item -LiteralPath '{}' -ErrorAction SilentlyContinue\n  if ((Get-ItemProperty '{wl}').DefaultPassword -eq '') {{ Set-ItemProperty '{wl}' AutoAdminLogon '0'; Remove-ItemProperty '{wl}' -Name DefaultPassword -ErrorAction SilentlyContinue }}", cfg.display()));
    }
    let user = user.filter(|u| safe(u)).ok_or("Pick an account")?;
    let exe = std::env::current_exe().map_err(|e| e.to_string())?.display().to_string().replace('\'', "''");
    let mut ps = format!("  New-Item -ItemType Directory -Force -Path '{}' | Out-Null\n  Set-Content -LiteralPath '{}' -Value '{user}'\n", cfg.parent().unwrap().display(), cfg.display());
    ps += &format!("  Set-ItemProperty -Path '{run_key}' -Name 'Obsydyn Family' -Value '\"{exe}\" --autostart'\n");
    if autologin {
        // only for an account without a password; otherwise this fails and the guide opens the Windows dialog
        ps += &format!("  $u = Get-LocalUser -Name '{user}'\n  if ($u.PasswordRequired -or $u.PrincipalSource -ne 'Local') {{ exit 4 }}\n  Set-ItemProperty '{wl}' AutoAdminLogon '1'; Set-ItemProperty '{wl}' DefaultUserName '{user}'; Set-ItemProperty '{wl}' DefaultDomainName $env:COMPUTERNAME; Set-ItemProperty '{wl}' DefaultPassword ''\n");
    }
    as_admin(&ps)
}

#[cfg(windows)]
pub fn open_os(what: &str) -> Result<(), String> {
    let target = match what { "accounts" => "ms-settings:otherusers", "login" => "ms-settings:signinoptions", "netplwiz" => "netplwiz", "sound" => "ms-settings:sound", "display" => "ms-settings:display", "hdr" => "ms-settings:display-hdr", "network" => "ms-settings:network", "bluetooth" => "ms-settings:bluetooth", "microphone" => "ms-settings:privacy-microphone", _ => return Err("unknown".into()) };
    let mut cmd = Command::new("cmd");
    cmd.args(["/C", "start", "", target]);
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000);
    cmd.spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// `--autostart` comes from the machine-wide start entry: keep running only for the family accounts.
pub fn autostart_allowed() -> bool {
    let me = if cfg!(windows) { std::env::var("USERNAME") } else { std::env::var("USER") }.unwrap_or_default();
    info_console_users().iter().any(|u| u.eq_ignore_ascii_case(&me))
}

fn info_console_users() -> Vec<String> {
    #[cfg(windows)]
    let path = machine_cfg();
    #[cfg(not(windows))]
    let path = pc(MACHINE_CFG);
    std::fs::read_to_string(path).unwrap_or_default().lines().map(str::trim).filter(|l| safe(l)).map(String::from).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_names_are_plain_and_never_an_option() {
        assert!(safe("family") && safe("kid.1") && safe("a-b_c"));
        assert!(!safe("-D") && !safe("--help") && !safe("") && !safe("a b") && !safe("a;b") && !safe(&"x".repeat(33)));
    }

    #[test]
    fn the_elevated_script_is_passed_as_utf16_base64() {
        use base64::Engine;
        let b64 = encoded_script("  Write-Output 'ä €'");
        assert!(b64.chars().all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '/' || c == '='), "nothing the shell could split or quote");
        let raw = base64::engine::general_purpose::STANDARD.decode(b64).unwrap();
        let units: Vec<u16> = raw.chunks(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        let text = String::from_utf16(&units).unwrap();
        assert!(text.contains("Write-Output 'ä €'"));
        // the exit codes the caller maps: 0 on success, 3 when the script throws
        assert!(text.contains("exit 0") && text.contains("catch { exit 3 }"));
    }
}
