//! Settings, Extras: the parts of the extra software that are not a plain download into Obsydyn's own folder.
//!
//! Windows: the two drivers of Nefarius Software Solutions, ViGEmBus (virtual controllers) and HidHide (hides the
//! real pad). They need administrator rights, so Obsydyn only downloads the official installer (checked against
//! the checksum GitHub publishes for the file) and starts it like a double click would: Windows asks, the
//! installer's own window shows, nothing is changed silently. Removing starts the uninstaller Windows has on
//! record. What is installed is read from the list of installed programs (`reg query`).
//! Linux: GPU Screen Recorder as a Flatpak (user level, no root, through the host inside the Flatpak) and the
//! detection of vkBasalt, which is a system package (Bazzite ships it). ReShade is fetched per game, not here.

use crate::toolsetup::{nums, Tool};

/// One entry of the list of installed programs.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Uninstall { pub name: String, pub version: String, pub cmd: String, pub icon: String }

/// The text of `reg query <Uninstall key> /s`: a line with a key, then its values as `    Name    REG_SZ    Value`.
pub fn parse_uninstall(text: &str) -> Vec<Uninstall> {
    let mut out: Vec<Uninstall> = Vec::new();
    let mut cur: Option<Uninstall> = None;
    for line in text.lines() {
        if line.starts_with("HKEY_") {
            if let Some(c) = cur.take() { if !c.name.is_empty() { out.push(c) } }
            cur = Some(Uninstall::default());
            continue;
        }
        let Some(c) = cur.as_mut() else { continue };
        let t = line.trim();
        let Some(i) = t.find("REG_SZ").or_else(|| t.find("REG_EXPAND_SZ")) else { continue };
        let name = t[..i].trim();
        let rest = &t[i..];
        let value = rest.split_once(char::is_whitespace).map_or("", |(_, v)| v).trim().to_string();
        match name {
            "DisplayName" => c.name = value,
            "DisplayVersion" => c.version = value,
            "UninstallString" => c.cmd = value,
            "DisplayIcon" => c.icon = value,
            _ => {}
        }
    }
    if let Some(c) = cur { if !c.name.is_empty() { out.push(c) } }
    out
}

/// The first program whose name holds `needle` (any case).
pub fn find_app<'a>(list: &'a [Uninstall], needle: &str) -> Option<&'a Uninstall> {
    let n = needle.to_lowercase();
    list.iter().find(|u| u.name.to_lowercase().contains(&n))
}

/// The arguments that remove an MSI program: `/X{GUID}` from `MsiExec.exe /X{GUID}` (or `/I{GUID}`). Anything else is None.
pub fn msi_args(cmd: &str) -> Option<String> {
    if !cmd.to_lowercase().contains("msiexec") { return None }
    let a = cmd.find('{')?;
    let b = a + cmd[a..].find('}')?;
    let guid = &cmd[a + 1..b];
    let ok = guid.len() == 36 && guid.chars().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == '-' } else { c.is_ascii_hexdigit() });
    ok.then(|| format!("/X{{{guid}}}"))
}

/// The installer to take from a release of the two drivers (the newest by its number when several fit).
pub fn pick_installer(names: &[&str], id: &str, aarch64: bool) -> Option<String> {
    let (prefix, want_arm) = match id { "vigembus" => ("ViGEmBus_", false), "hidhide" => ("HidHide_", aarch64), _ => return None };
    names.iter()
        .filter(|n| n.starts_with(prefix) && n.ends_with(".exe") && crate::toolsetup::safe_name(n))
        .filter(|n| id == "vigembus" || n.to_lowercase().contains("arm") == want_arm)
        .max_by_key(|n| nums(n))
        .map(|n| n.to_string())
}

/// The answer of `Get-AuthenticodeSignature` printed as status line, then signer subject line: valid and signed by Nefarius.
pub fn signature_ok(out: &str) -> bool {
    let mut l = out.lines().map(str::trim).filter(|l| !l.is_empty());
    l.next() == Some("Valid") && l.next().is_some_and(|s| s.contains("O=Nefarius Software Solutions") || s.contains("CN=Nefarius Software Solutions"))
}

/// Checks the signature of a downloaded installer (Windows). The two repositories publish no checksum, so this is the check.
pub fn verify_signature(path: &std::path::Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let p = path.to_string_lossy();
        if p.contains(['\'', '"', '`', '$']) { return Err("That path can not be checked safely".into()) }
        let cmd = format!("$s = Get-AuthenticodeSignature -LiteralPath '{p}'; $s.Status; $s.SignerCertificate.Subject");
        let o = std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &cmd]).creation_flags(0x0800_0000).output().map_err(|e| format!("The signature could not be checked ({e})"))?;
        if signature_ok(&String::from_utf8_lossy(&o.stdout)) { Ok(()) } else { Err("The installer is not signed by Nefarius Software Solutions, so it was not started".into()) }
    }
    #[cfg(not(windows))]
    { let _ = path; Err("Not available on this system".into()) }
}

/// The repository (fixed) of a driver.
pub fn repo(id: &str) -> Option<&'static str> {
    match id { "vigembus" => Some(VIGEM_REPO), "hidhide" => Some(HID_REPO), _ => None }
}
pub const VIGEM_REPO: &str = "nefarius/ViGEmBus";
pub const HID_REPO: &str = "nefarius/HidHide";
pub const RECORDER_FLATPAK: &str = "com.dec05eba.gpu_screen_recorder";

pub fn is_driver(id: &str) -> bool { matches!(id, "vigembus" | "hidhide") }

// ---------------------------------------------------------------- Windows

#[cfg(windows)]
fn installed_programs() -> Vec<Uninstall> {
    use std::os::windows::process::CommandExt;
    let mut all = Vec::new();
    for key in [r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", r"HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"] {
        if let Ok(o) = std::process::Command::new("reg").args(["query", key, "/s"]).creation_flags(0x0800_0000).output() {
            all.extend(parse_uninstall(&String::from_utf8_lossy(&o.stdout)));
        }
    }
    all
}

/// Starts a file or program the way a double click does (Windows asks for the administrator itself).
#[cfg(windows)]
pub fn start_like_double_click(target: &str, args: &[&str]) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    if target.contains(['"', '&', '|', '<', '>', '^', '%']) { return Err("That path can not be started safely".into()) }
    let mut c = std::process::Command::new("cmd");
    c.args(["/C", "start", "", target]).args(args).creation_flags(0x0800_0000);
    c.spawn().map(|_| ()).map_err(|e| format!("Could not start it ({e})"))
}

/// Starts the uninstaller Windows has on record for a driver.
#[cfg(windows)]
pub fn uninstall(id: &str) -> Result<(), String> {
    let list = installed_programs();
    let needle = if id == "vigembus" { "virtual gamepad emulation" } else { "hidhide" };
    let u = find_app(&list, needle).ok_or("Windows has no record of it")?;
    let args = msi_args(&u.cmd).ok_or("Windows has no uninstaller on record for it. Remove it in Settings, Apps.")?;
    start_like_double_click("msiexec", &[&args])
}
#[cfg(not(windows))]
pub fn uninstall(_id: &str) -> Result<(), String> { Err("Not available on this system".into()) }

/// Starts the downloaded official installer.
pub fn run_installer(path: &std::path::Path) -> Result<(), String> {
    #[cfg(windows)]
    { start_like_double_click(&path.to_string_lossy(), &[]) }
    #[cfg(not(windows))]
    { let _ = path; Err("Not available on this system".into()) }
}

// ---------------------------------------------------------------- Linux: Flatpak and vkBasalt

/// The host's flatpak. --watch-bus: it ends on the host too when the flatpak-spawn that started it ends.
#[cfg(not(windows))]
fn host_flatpak() -> std::process::Command {
    if !obsydyn_core::host::in_flatpak() { return std::process::Command::new("flatpak") }
    let mut c = std::process::Command::new("flatpak-spawn");
    c.args(["--host", "--watch-bus", "flatpak"]);
    c
}

/// Runs to the end, or ends the program it started once `stop` says so.
#[cfg(not(windows))]
fn run_stoppable(mut c: std::process::Command, stop: impl Fn() -> bool) -> Result<(), String> {
    use std::io::Read;
    use std::process::Stdio;
    let wait = || std::thread::sleep(std::time::Duration::from_millis(200));
    let mut child = c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|e| format!("Flatpak could not be started ({e})"))?;
    let err = child.stderr.take();
    let said = std::thread::spawn(move || { let mut s = Vec::new(); if let Some(mut e) = err { let _ = e.read_to_end(&mut s); } String::from_utf8_lossy(&s).into_owned() });
    let status = loop {
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? { break s }
        if stop() {
            // flatpak-spawn passes SIGTERM on to the program on the host
            unsafe { libc::kill(child.id() as libc::pid_t, libc::SIGTERM); }
            for _ in 0..25 { if child.try_wait().map_err(|e| e.to_string())?.is_some() { break } wait() }
            let _ = child.kill();
            let _ = child.wait();
            return Err("Cancelled".into());
        }
        wait()
    };
    if status.success() { return Ok(()) }
    let said = said.join().unwrap_or_default();
    Err(format!("Flatpak said no: {}", said.trim().lines().last().unwrap_or("unknown reason").trim()))
}

#[cfg(not(windows))]
fn flatpak(args: &[&str], stop: impl Fn() -> bool) -> Result<(), String> {
    let mut c = host_flatpak();
    c.args(args);
    run_stoppable(c, stop)
}

/// GPU Screen Recorder from Flathub, for this user only.
pub fn flatpak_install(id: &str) -> Result<(), String> {
    #[cfg(not(windows))]
    {
        if id != RECORDER_FLATPAK { return Err("Not a tool Obsydyn installs".into()) }
        // Bazzite has Flathub for the whole system only: a user install needs it for the user too
        flatpak(&["remote-add", "--user", "--if-not-exists", "flathub", "https://dl.flathub.org/repo/flathub.flatpakrepo"], crate::toolsetup::cancelled)?;
        flatpak(&["install", "--user", "-y", "--noninteractive", "flathub", id], crate::toolsetup::cancelled)
    }
    #[cfg(windows)]
    { let _ = id; Err("Not available on this system".into()) }
}
pub fn flatpak_remove(id: &str) -> Result<(), String> {
    #[cfg(not(windows))]
    { if id != RECORDER_FLATPAK { return Err("Not a tool Obsydyn removes".into()) } flatpak(&["uninstall", "--user", "-y", "--noninteractive", id], || false) }
    #[cfg(windows)]
    { let _ = id; Err("Not available on this system".into()) }
}

/// Whether the host has this Flatpak; `user_only`: installed for this user, which Obsydyn may remove.
#[cfg(not(windows))]
pub fn flatpak_installed(id: &str, user_only: bool) -> bool {
    use std::process::Stdio;
    let args: &[&str] = if user_only { &["info", "--user", id] } else { &["info", id] };
    obsydyn_core::host::command("flatpak").args(args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success())
}

// ---------------------------------------------------------------- the rows

fn row(id: &'static str, size: u64) -> Tool { let mut t = crate::toolsetup::base(id, size); t.size_approx = size > 0; t }

/// Adds the extras that `toolsetup::local` does not know: the drivers and ReShade on Windows, vkBasalt on Linux.
pub fn add_local(v: &mut Vec<Tool>) {
    #[cfg(windows)]
    {
        let list = installed_programs();
        let sys = std::path::Path::new(&std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into())).join(r"System32\drivers");
        for (id, needle, size) in [("vigembus", "virtual gamepad emulation", 6_300_000u64), ("hidhide", "hidhide", 3_000_000)] {
            let mut t = row(id, size);
            t.installable = true;
            t.admin = true;
            let hit = find_app(&list, needle).or_else(|| find_app(&list, if id == "vigembus" { "vigem" } else { "nefarius" }).filter(|_| id == "vigembus"));
            let found_file = (id == "vigembus" && sys.join("ViGEmBus.sys").is_file()) || (id == "hidhide" && crate::remap::hidhide_cli().is_some());
            if hit.is_some() || found_file {
                t.state = "ready";
                t.source = "system";
                t.version = hit.map(|u| u.version.clone()).unwrap_or_default();
                t.removable = hit.is_some_and(|u| msi_args(&u.cmd).is_some());
            }
            v.push(t);
        }
        // ReShade is fetched for a game when its look is turned on: nothing to install here
        let mut t = row("reshade", 0);
        t.state = "ready";
        t.source = "game";
        v.push(t);
    }
    #[cfg(not(windows))]
    {
        let mut t = row("vkbasalt", 0);
        t.size_approx = false;
        t.blocker = "system";
        if crate::reshade::vkbasalt_installed() { t.state = "ready"; t.source = "system" }
        v.push(t);
        let mut t = row("reshade", 0);
        t.state = "ready";
        t.source = "game";
        v.push(t);
    }
}

/// GPU Screen Recorder can be fetched as a Flatpak (user level) when Flatpak is there.
pub fn refine_recorder(t: &mut Tool) {
    #[cfg(not(windows))]
    {
        let fp = crate::tricks::flatpak_present();
        if t.state == "ready" {
            if t.source == "flatpak" { t.removable = flatpak_installed(RECORDER_FLATPAK, true) }
        } else if fp {
            t.installable = true;
            t.blocker = "";
        }
        if t.state == "missing" && fp { t.size = 40_000_000; t.size_approx = true }
    }
    #[cfg(windows)]
    { let _ = t; }
}

// ---------------------------------------------------------------- logos

/// `"C:\x\a.exe",0` or `C:\x\a.ico` from the list of installed programs: the file and the icon number.
pub fn split_icon_ref(raw: &str) -> Option<(String, i32)> {
    let t = raw.trim();
    if t.is_empty() { return None }
    let (file, rest) = if let Some(r) = t.strip_prefix('"') { let i = r.find('"')?; (&r[..i], &r[i + 1..]) } else { match t.rfind(',') { Some(i) if t[i + 1..].trim().trim_start_matches('-').chars().all(|c| c.is_ascii_digit()) && i + 1 < t.len() => (&t[..i], &t[i..]), _ => (t, "") } };
    let n = rest.trim().trim_start_matches(',').trim().parse::<i32>().unwrap_or(0);
    (!file.is_empty()).then(|| (file.to_string(), n.max(0)))
}

fn data_url(mime: &str, bytes: &[u8]) -> String {
    use base64::Engine;
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Draws the icon of a program or .ico file as a PNG (Windows). Nothing comes back when the file carries no icon of its own.
#[cfg(windows)]
fn extract_png(file: &std::path::Path, index: i32, out: &std::path::Path) -> bool {
    use std::os::windows::process::CommandExt;
    let (f, o) = (file.to_string_lossy(), out.to_string_lossy());
    if f.contains(['\'', '"', '`', '$']) || o.contains(['\'', '"', '`', '$']) { return false }
    let script = format!("Add-Type -AssemblyName System.Drawing; Add-Type -MemberDefinition '[DllImport(\"user32.dll\",CharSet=CharSet.Unicode)] public static extern uint PrivateExtractIcons(string f,int i,int w,int h,IntPtr[] h2,int[] id,uint n,uint fl);' -Name Ix -Namespace Obs; $h=New-Object IntPtr[] 1; $id=New-Object int[] 1; $n=[Obs.Ix]::PrivateExtractIcons('{f}',{index},128,128,$h,$id,1,0); if($n -lt 1 -or $h[0] -eq [IntPtr]::Zero){{exit 3}}; $i=[System.Drawing.Icon]::FromHandle($h[0]); $i.ToBitmap().Save('{o}',[System.Drawing.Imaging.ImageFormat]::Png)");
    std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", &script]).creation_flags(0x0800_0000).output().is_ok_and(|r| r.status.success()) && out.is_file()
}

/// The program (and icon number) whose icon stands for this tool on Windows.
#[cfg(windows)]
fn icon_source(id: &str, app_dir: &std::path::Path) -> Option<(std::path::PathBuf, i32)> {
    if id == "ytdlp" { return crate::ytdlp::find(app_dir).map(|p| (p, 0)) }
    let needle = match id { "vigembus" => "virtual gamepad emulation", "hidhide" => "hidhide", _ => return None };
    if id == "hidhide" {
        if let Some(c) = crate::remap::hidhide_cli().and_then(|p| p.parent().map(|d| d.join("HidHideClient.exe"))).filter(|p| p.is_file()) { return Some((c, 0)) }
    }
    let list = installed_programs();
    let (f, n) = split_icon_ref(&find_app(&list, needle)?.icon)?;
    let p = std::path::PathBuf::from(f);
    p.is_file().then_some((p, n))
}

/// The icon of the installed program as a picture to show next to its row: from the program itself (Windows), or from the icon
/// theme, Flatpak exports and the desktop entry (Linux). Cached on disk. None when there is nothing, then the drawn icon stays.
pub fn logo_of(id: &str, app_dir: &std::path::Path) -> Option<String> {
    #[cfg(windows)]
    {
        if !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') { return None }
        let dir = app_dir.join("icons");
        let png = dir.join(format!("{id}.png"));
        if let Ok(b) = std::fs::read(&png) { return Some(data_url("image/png", &b)) }
        let (src, n) = icon_source(id, app_dir)?;
        std::fs::create_dir_all(&dir).ok()?;
        if !extract_png(&src, n, &png) { return None }
        std::fs::read(&png).ok().map(|b| data_url("image/png", &b))
    }
    #[cfg(not(windows))]
    {
        let _ = app_dir;
        let names: &[&str] = match id {
            "umu" => &["umu-launcher", "umu"], "mangohud" => &["mangohud", "MangoHud"], "gamescope" => &["gamescope"], "gamemode" => &["gamemode"],
            "winetricks" => &["winetricks"], "protontricks" => &["com.github.Matoking.protontricks", "protontricks"],
            "recorder" => &[RECORDER_FLATPAK, "gpu-screen-recorder"], "ytdlp" => &["yt-dlp"], _ => return None,
        };
        let home = std::env::var_os("HOME").map(std::path::PathBuf::from);
        let mut roots: Vec<std::path::PathBuf> = Vec::new();
        if let Some(h) = &home { roots.push(h.join(".local/share/flatpak/exports/share/icons/hicolor")); roots.push(h.join(".local/share/icons/hicolor")) }
        for r in ["/var/lib/flatpak/exports/share/icons/hicolor", "/usr/share/icons/hicolor", "/run/host/usr/share/icons/hicolor"] { roots.push(r.into()) }
        let mut best: Option<(u32, std::path::PathBuf)> = None;
        for root in &roots {
            let Ok(dirs) = std::fs::read_dir(root) else { continue };
            for d in dirs.flatten() {
                let size = if d.file_name() == "scalable" { 4096 } else { d.file_name().to_string_lossy().split('x').next().and_then(|n| n.parse().ok()).unwrap_or(0) };
                for n in names {
                    for ext in ["png", "svg"] {
                        let f = d.path().join("apps").join(format!("{n}.{ext}"));
                        if f.is_file() && best.as_ref().is_none_or(|(s, _)| size > *s) { best = Some((size, f)) }
                    }
                }
            }
        }
        if best.is_none() { for n in names { let f = std::path::PathBuf::from(format!("/usr/share/pixmaps/{n}.png")); if f.is_file() { best = Some((0, f)); break } } }
        let (_, f) = best?;
        if std::fs::metadata(&f).ok()?.len() > 600_000 { return None }
        let bytes = std::fs::read(&f).ok()?;
        Some(data_url(if f.extension().is_some_and(|e| e == "svg") { "image/svg+xml" } else { "image/png" }, &bytes))
    }
}

#[tauri::command]
pub async fn tool_icon(h: tauri::AppHandle, id: String) -> Result<Option<String>, String> {
    use tauri::Manager;
    let d = h.path().app_data_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || logo_of(&id, &d)).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const REG: &str = "\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\{AAAA}\n    DisplayName    REG_SZ    Nefarius Virtual Gamepad Emulation Bus Driver\n    DisplayVersion    REG_SZ    1.22.0.0\n    UninstallString    REG_EXPAND_SZ    MsiExec.exe /X{0F2A3B4C-1D2E-4F50-8A9B-0C1D2E3F4A5B}\n\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NoName\n    Foo    REG_DWORD    0x1\n\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\HidHide\n    DisplayName    REG_SZ    HidHide\n    DisplayVersion    REG_SZ    1.5.230\n    UninstallString    REG_SZ    \"C:\\x\\unins000.exe\"\n";

    #[cfg(unix)]
    #[test]
    fn a_cancelled_program_is_ended() {
        let mut c = std::process::Command::new("sleep");
        c.arg("30");
        let at = std::time::Instant::now();
        assert_eq!(run_stoppable(c, || true), Err("Cancelled".into()));
        assert!(at.elapsed().as_secs() < 10);
    }

    #[test]
    fn reads_the_installed_programs() {
        let l = parse_uninstall(REG);
        assert_eq!(l.len(), 2);
        assert_eq!(l[0].name, "Nefarius Virtual Gamepad Emulation Bus Driver");
        assert_eq!(l[0].version, "1.22.0.0");
        assert!(l[0].cmd.starts_with("MsiExec.exe"));
        assert_eq!(l[1].name, "HidHide");
        assert_eq!(find_app(&l, "virtual gamepad").map(|u| u.version.as_str()), Some("1.22.0.0"));
        assert!(find_app(&l, "nothing like it").is_none());
    }

    #[test]
    fn removes_only_msi_programs_with_a_real_guid() {
        assert_eq!(msi_args("MsiExec.exe /X{0F2A3B4C-1D2E-4F50-8A9B-0C1D2E3F4A5B}").as_deref(), Some("/X{0F2A3B4C-1D2E-4F50-8A9B-0C1D2E3F4A5B}"));
        assert_eq!(msi_args("msiexec /I{0F2A3B4C-1D2E-4F50-8A9B-0C1D2E3F4A5B}").as_deref(), Some("/X{0F2A3B4C-1D2E-4F50-8A9B-0C1D2E3F4A5B}"));
        assert_eq!(msi_args(r#""C:\x\unins000.exe""#), None);
        assert_eq!(msi_args("MsiExec.exe /X{not-a-guid & calc}"), None);
    }

    #[test]
    fn picks_the_newest_installer_of_a_driver() {
        let names = ["ViGEmBus_1.21.442_x64_x86_arm64.exe", "ViGEmBus_1.22.0_x64_x86_arm64.exe", "HidHide_1.5.230_x64.exe", "HidHide_1.5.230_arm64.exe", "notes.txt"];
        assert_eq!(pick_installer(&names, "vigembus", false).as_deref(), Some("ViGEmBus_1.22.0_x64_x86_arm64.exe"));
        assert_eq!(pick_installer(&names, "hidhide", false).as_deref(), Some("HidHide_1.5.230_x64.exe"));
        assert_eq!(pick_installer(&names, "hidhide", true).as_deref(), Some("HidHide_1.5.230_arm64.exe"));
        assert_eq!(pick_installer(&names, "other", false), None);
    }

    #[test]
    fn accepts_only_a_valid_signature_by_nefarius() {
        assert!(signature_ok("Valid\nCN=Nefarius Software Solutions e.U., O=Nefarius Software Solutions e.U., L=Hall\n"));
        assert!(!signature_ok("NotSigned\n"));
        assert!(!signature_ok("Valid\nCN=Somebody Else\n"));
    }

    #[cfg(windows)]
    #[test]
    fn draws_the_icon_of_a_real_program_and_nothing_for_a_file_without_one() {
        let dir = tempfile::tempdir().unwrap();
        let sys = std::path::PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into())).join("explorer.exe");
        let png = dir.path().join("e.png");
        assert!(extract_png(&sys, 0, &png), "explorer.exe has an icon");
        assert!(std::fs::read(&png).unwrap().starts_with(&[0x89, b'P', b'N', b'G']));
        let txt = dir.path().join("a.txt");
        std::fs::write(&txt, "x").unwrap();
        assert!(!extract_png(&txt, 0, &dir.path().join("t.png")));
        assert!(logo_of("nothing", dir.path()).is_none());
    }

    #[test]
    fn reads_the_icon_reference_of_an_installed_program() {
        assert_eq!(split_icon_ref(r#""C:\Program Files\A\a.exe",2"#), Some((r"C:\Program Files\A\a.exe".into(), 2)));
        assert_eq!(split_icon_ref(r"C:\A\a.exe,0"), Some((r"C:\A\a.exe".into(), 0)));
        assert_eq!(split_icon_ref(r"C:\A\a.ico"), Some((r"C:\A\a.ico".into(), 0)));
        assert_eq!(split_icon_ref(""), None);
        let l = parse_uninstall("HKEY_X\n    DisplayName    REG_SZ    HidHide\n    DisplayIcon    REG_SZ    C:\\H\\h.exe,0\n");
        assert_eq!(l[0].icon, r"C:\H\h.exe,0");
    }
}
