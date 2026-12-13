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
}

fn safe(s: &str) -> bool {
    !s.is_empty() && s.len() <= 32 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.')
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
    let rel = std::fs::read_to_string("/etc/os-release").unwrap_or_default();
    s.distro = rel.lines().find_map(|l| l.strip_prefix("PRETTY_NAME=")).map(|v| v.trim_matches('"').to_string()).unwrap_or_else(|| "Linux".into());
    s.me = std::env::var("USER").unwrap_or_default();
    for l in std::fs::read_to_string("/etc/passwd").unwrap_or_default().lines() {
        let f: Vec<&str> = l.split(':').collect();
        if f.len() < 7 { continue }
        let uid: u32 = f[2].parse().unwrap_or(0);
        if (1000..60000).contains(&uid) && !f[6].ends_with("nologin") && !f[6].ends_with("false") { s.users.push(f[0].to_string()) }
    }
    // SDDM reads /etc/sddm.conf, then sddm.conf.d in name order; the last value wins
    let mut files = vec![std::path::PathBuf::from("/etc/sddm.conf")];
    if let Ok(rd) = std::fs::read_dir("/etc/sddm.conf.d") {
        let mut v: Vec<_> = rd.flatten().map(|e| e.path()).collect();
        v.sort();
        files.extend(v);
    }
    for f in files {
        if let Ok(t) = std::fs::read_to_string(&f) {
            if let Some(u) = ini_value(&t, "Autologin", "User") { s.autologin = Some(u) }
            if let Some(x) = ini_value(&t, "Autologin", "Session") { s.session = Some(x.trim_end_matches(".desktop").to_string()) }
        }
    }
    for dir in ["/usr/share/wayland-sessions", "/usr/local/share/wayland-sessions", "/usr/share/xsessions"] {
        let Ok(rd) = std::fs::read_dir(dir) else { continue };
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
    s.console_users = std::fs::read_to_string(MACHINE_CFG).unwrap_or_default().lines().map(str::trim).filter(|l| safe(l)).map(String::from).collect();
    s
}

/// Run a shell script as root through pkexec. The system asks for the password itself.
#[cfg(not(windows))]
fn as_root(script: &str) -> Result<(), String> {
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
        return as_root(&format!("rm -f {SDDM_FILE} {SESSION_FILE} {MACHINE_CFG} /etc/xdg/autostart/obsydyn-family.desktop\nexit 0\n"));
    }
    let user = user.filter(|u| safe(u)).ok_or("Pick an account")?;
    // the real binary: an AppImage reports its own file in $APPIMAGE
    let src = std::env::var("APPIMAGE").ok().map(std::path::PathBuf::from).or_else(|| std::env::current_exe().ok()).ok_or("cannot find Obsydyn")?;
    let src = src.display().to_string().replace('\'', "");
    let session = match mode {
        "console" => "obsydyn".to_string(),
        "steam" => "gamescope-session-steam".to_string(),
        _ => desktop_session.filter(|s| safe(s)).unwrap_or("plasma").to_string(),
    };
    let mut sh = String::from("set -e\n");
    sh += &format!("install -Dm755 '{src}' /usr/local/bin/obsydyn\n");
    sh += &format!("mkdir -p /etc/obsydyn && printf '%s\\n' '{user}' > {MACHINE_CFG}\n");
    // console session: gamescope runs Obsydyn alone, like a console
    sh += "mkdir -p /usr/local/share/wayland-sessions\n";
    sh += &format!("cat > {SESSION_FILE} <<'EOF'\n[Desktop Entry]\nName=Obsydyn\nComment=Obsydyn console mode\nExec=gamescope -e -f -- /usr/local/bin/obsydyn --console\nType=Application\nDesktopNames=gamescope\nEOF\n");
    // in a desktop session Obsydyn starts for the family account only (it checks the list itself)
    sh += "cat > /etc/xdg/autostart/obsydyn-family.desktop <<'EOF'\n[Desktop Entry]\nType=Application\nName=Obsydyn\nExec=/usr/local/bin/obsydyn --autostart\nX-GNOME-Autostart-enabled=true\nEOF\n";
    sh += "mkdir -p /etc/sddm.conf.d\n";
    if autologin {
        sh += &format!("cat > {SDDM_FILE} <<'EOF'\n[Autologin]\nUser={user}\nSession={session}.desktop\nRelogin=true\n\n[Wayland]\nSessionDir=/usr/local/share/wayland-sessions,/usr/share/wayland-sessions\nEOF\n");
    } else {
        sh += &format!("cat > {SDDM_FILE} <<'EOF'\n[Wayland]\nSessionDir=/usr/local/share/wayland-sessions,/usr/share/wayland-sessions\nEOF\n");
    }
    as_root(&sh)
}

#[cfg(not(windows))]
pub fn open_os(what: &str) -> Result<(), String> {
    let target = match what { "accounts" => "systemsettings kcm_users", "login" => "systemsettings kcm_sddm", "sound" => "systemsettings kcm_pulseaudio", "display" | "hdr" => "systemsettings kcm_kscreen", "network" => "systemsettings kcm_networkmanagement", "bluetooth" => "systemsettings kcm_bluetooth", "microphone" => "systemsettings kcm_pulseaudio", _ => return Err("unknown".into()) };
    let mut it = target.split(' ');
    obsydyn_core::host::command(it.next().unwrap()).args(it).spawn().map(|_| ()).map_err(|e| e.to_string())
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

/// Run a PowerShell script elevated. Windows shows its UAC prompt.
#[cfg(windows)]
fn as_admin(script: &str) -> Result<(), String> {
    let path = std::env::temp_dir().join(format!("obsydyn-setup-{}.ps1", std::process::id()));
    std::fs::write(&path, format!("$ErrorActionPreference = 'Stop'\ntry {{\n{script}\n  exit 0\n}} catch {{ exit 3 }}\n")).map_err(|e| e.to_string())?;
    let outer = format!("try {{ $p = Start-Process powershell -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"{}\"'; exit $p.ExitCode }} catch {{ exit 2 }}", path.display());
    let mut cmd = Command::new("powershell");
    cmd.args(["-NoProfile", "-Command", &outer]);
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let code = cmd.status().map_err(|e| e.to_string())?.code();
    let _ = std::fs::remove_file(&path);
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
    let path = std::path::PathBuf::from(MACHINE_CFG);
    std::fs::read_to_string(path).unwrap_or_default().lines().map(str::trim).filter(|l| safe(l)).map(String::from).collect()
}
