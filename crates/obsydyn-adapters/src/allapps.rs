//! Every program on this PC, not only games (beta 28, tab "All apps"): the Start menu shortcuts and the packaged
//! apps of Windows (`Get-StartApps`), the `.desktop` entries of Linux. Only names and shortcut files are read;
//! nothing is started here. The decisions are plain functions with tests that run everywhere.

use obsydyn_core::appusage::app_key;
use serde::Serialize;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

/// A program the PC lists and Obsydyn can start.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PcApp {
    /// the key the time counter uses (`appusage::app_key`), also the id in the interface
    pub key: String,
    pub name: String,
    /// the program file, when there is one (its icon is read from it)
    pub exe: Option<PathBuf>,
    pub args: Vec<String>,
    /// a packaged Windows app: started through the shell with this id
    pub aumid: Option<String>,
    /// a Linux command (the Exec line) when there is no program file to point at
    pub command: Option<String>,
    /// the `Icon=` name of a Linux desktop entry (looked up in the icon theme)
    pub icon_name: Option<String>,
}

/// Shortcut names that are not programs to open: removers, help, license files, web links.
pub fn skip_name(name: &str) -> bool {
    let n = name.to_lowercase();
    ["uninstall", "unins", "remove ", "readme", "read me", "license", "licence", "eula", "release notes", "documentation", "user guide", "website", "web site", "online help", "help", "hilfe", "manual", "support", "repair", "updater", "crash report", "redistributable"]
        .iter().any(|w| n.contains(w))
}

fn skip_exe(exe: &str) -> bool {
    let f = exe.replace('\\', "/").to_lowercase();
    let f = f.rsplit('/').next().unwrap_or("").to_string();
    ["unins", "uninstall", "setup", "install", "update", "crashpad", "vc_redist", "dxsetup", "msiexec", "cmd.exe", "conhost", "rundll32", "regedit", "mmc.exe"].iter().any(|w| f.contains(w))
}

/// Packaged apps that belong to Windows itself.
fn system_package(aumid: &str) -> bool {
    let a = aumid.to_lowercase();
    ["microsoft.windows.", "microsoftwindows.", "windows.", "microsoft.aad", "microsoft.lockapp", "microsoft.creddialog", "microsoft.xboxgamecallableui", "microsoft.gethelp", "microsoft.getstarted", "microsoft.accountscontrol", "microsoft.bioenrollment", "microsoft.ui.xaml", "microsoft.vclibs", "microsoft.net."]
        .iter().any(|p| a.starts_with(p))
}

/// `Get-StartApps | ConvertTo-Json`: an object or an array of objects with `Name` and `AppID`. Only packaged apps
/// (their id has a `!`) are taken here; classic programs come from their shortcut files, with a program file.
pub fn parse_start_apps(json: &str) -> Vec<PcApp> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(json.trim_start_matches('\u{feff}')) else { return Vec::new() };
    let list: Vec<serde_json::Value> = match v { serde_json::Value::Array(a) => a, o @ serde_json::Value::Object(_) => vec![o], _ => Vec::new() };
    let mut out = Vec::new();
    for e in list {
        let (Some(name), Some(id)) = (e["Name"].as_str(), e["AppID"].as_str()) else { continue };
        let name = name.trim();
        if name.is_empty() || !id.contains('!') || id.contains('\\') || id.contains('/') || system_package(id) || skip_name(name) { continue }
        let pkg = id.split('!').next().unwrap_or("").split('_').next().unwrap_or("").to_lowercase();
        if pkg.is_empty() { continue }
        out.push(PcApp { key: format!("pkg:{pkg}"), name: name.to_string(), exe: None, args: Vec::new(), aumid: Some(id.to_string()), command: None, icon_name: None });
    }
    out
}

/// Shortcuts (`.lnk`) in a Start menu folder and up to three folders below it.
pub fn walk_shortcuts(dir: &Path) -> Vec<PcApp> {
    fn walk(d: &Path, depth: usize, out: &mut Vec<PcApp>) {
        let Ok(rd) = fs::read_dir(d) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() { if depth < 3 { walk(&p, depth + 1, out) } continue }
            if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) { continue }
            let name = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            if name.is_empty() || skip_name(&name) { continue }
            let Some((exe, args)) = fs::read(&p).ok().and_then(|b| crate::pcapps::read_lnk(&b)) else { continue };
            let exe_s = exe.to_string_lossy().to_string();
            if !exe_s.to_lowercase().ends_with(".exe") || skip_exe(&exe_s) { continue }
            let key = app_key(&exe_s);
            if key.is_empty() { continue }
            out.push(PcApp { key, name, exe: Some(exe), args, aumid: None, command: None, icon_name: None });
        }
    }
    let mut out = Vec::new();
    walk(dir, 0, &mut out);
    out
}

/// A `.desktop` file as a program (Linux), or None for entries that are not meant to be shown.
pub fn parse_desktop(text: &str) -> Option<PcApp> {
    let m = crate::others::desktop_entry(text);
    if m.get("Type").map(String::as_str).unwrap_or("Application") != "Application" { return None }
    if ["NoDisplay", "Hidden", "Terminal"].iter().any(|k| m.get(*k).map(String::as_str) == Some("true")) { return None }
    let name = m.get("Name")?.trim().to_string();
    if name.is_empty() || skip_name(&name) { return None }
    let (prog, args) = crate::exec_parts(m.get("Exec")?)?;
    // "env FOO=1 app", "flatpak run org.x.App": the program that tells the apps apart is the last plain word
    let key_src = if prog.ends_with("flatpak") { args.iter().find(|a| a.contains('.') && !a.starts_with('-')).cloned().unwrap_or_else(|| prog.clone()) } else { prog.clone() };
    let key = app_key(&key_src);
    if key.is_empty() { return None }
    let exe = if prog.starts_with('/') { Some(PathBuf::from(&prog)) } else { None };
    let command = Some(std::iter::once(prog).chain(args.iter().cloned()).collect::<Vec<_>>().join("\u{1f}"));
    Some(PcApp { key, name, exe, args: Vec::new(), aumid: None, command, icon_name: m.get("Icon").map(|i| i.trim().to_string()).filter(|i| !i.is_empty()) })
}

/// `.desktop` files in some folders.
pub fn scan_desktop(dirs: &[PathBuf]) -> Vec<PcApp> {
    let mut out = Vec::new();
    for d in dirs {
        let Ok(rd) = fs::read_dir(d) else { continue };
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()) != Some("desktop") { continue }
            if let Some(a) = fs::read_to_string(&p).ok().and_then(|t| parse_desktop(&t)) { out.push(a) }
        }
    }
    out
}

/// One entry per key (the shorter name wins: "Visual Studio Code" over "Visual Studio Code (user)"), sorted by name.
pub fn merge(list: Vec<PcApp>) -> Vec<PcApp> {
    let mut by: HashMap<String, PcApp> = HashMap::new();
    for a in list {
        match by.get(&a.key) {
            Some(old) if old.name.chars().count() <= a.name.chars().count() => {}
            _ => { by.insert(a.key.clone(), a); }
        }
    }
    let mut v: Vec<PcApp> = by.into_values().collect();
    v.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()).then(a.key.cmp(&b.key)));
    v
}

#[cfg(windows)]
fn packaged() -> Vec<PcApp> {
    use std::os::windows::process::CommandExt;
    let Ok(out) = std::process::Command::new("powershell").args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress"]).creation_flags(0x0800_0000).output() else { return Vec::new() };
    if !out.status.success() { return Vec::new() }
    parse_start_apps(&String::from_utf8_lossy(&out.stdout))
}

/// All programs of this PC.
pub fn scan() -> Vec<PcApp> {
    let mut all = Vec::new();
    #[cfg(windows)]
    {
        for var in ["APPDATA", "ProgramData"] {
            if let Some(a) = std::env::var_os(var) { all.extend(walk_shortcuts(&PathBuf::from(a).join(r"Microsoft\Windows\Start Menu\Programs"))) }
        }
        all.extend(packaged());
    }
    #[cfg(not(windows))]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from);
        let mut dirs = vec![PathBuf::from("/usr/share/applications"), PathBuf::from("/var/lib/flatpak/exports/share/applications"), PathBuf::from("/run/host/usr/share/applications")];
        if let Some(h) = home { dirs.push(h.join(".local/share/applications")); dirs.push(h.join(".local/share/flatpak/exports/share/applications")) }
        all.extend(scan_desktop(&dirs));
    }
    merge(all)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A minimal shell link: link info with a local path, then the arguments as UTF-16.
    fn lnk(target: &str, args: &str) -> Vec<u8> {
        let target = [target.as_bytes(), &[0]].concat();
        let mut b = vec![0u8; 0x4c];
        b[0] = 0x4c;
        let flags: u32 = 2 | 32 | 0x80;
        b[0x14..0x18].copy_from_slice(&flags.to_le_bytes());
        let hdr = 0x1cusize;
        let size = hdr + target.len() + 1;
        let mut li = vec![0u8; hdr];
        li[0..4].copy_from_slice(&(size as u32).to_le_bytes());
        li[4..8].copy_from_slice(&(hdr as u32).to_le_bytes());
        li[8..12].copy_from_slice(&1u32.to_le_bytes());
        li[16..20].copy_from_slice(&(hdr as u32).to_le_bytes());
        li[24..28].copy_from_slice(&((hdr + target.len()) as u32).to_le_bytes());
        li.extend_from_slice(&target);
        li.push(0);
        b.extend(li);
        let a: Vec<u8> = args.encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
        b.extend_from_slice(&(args.encode_utf16().count() as u16).to_le_bytes());
        b.extend(a);
        b
    }

    #[test]
    fn start_menu_shortcuts_become_programs() {
        let t = tempfile::tempdir().unwrap();
        let root = t.path();
        fs::create_dir_all(root.join("Microsoft VS Code")).unwrap();
        fs::write(root.join("Microsoft VS Code").join("Visual Studio Code.lnk"), lnk(r"C:\Users\Player\AppData\Local\Programs\Microsoft VS Code\Code.exe", "")).unwrap();
        fs::write(root.join("Notes.lnk"), lnk(r"C:\Apps\Notes\notes.exe", "--new")).unwrap();
        // not programs to open: a remover, a readme, a link to a folder, a web link file
        fs::write(root.join("Uninstall Notes.lnk"), lnk(r"C:\Apps\Notes\unins000.exe", "")).unwrap();
        fs::write(root.join("Notes Readme.lnk"), lnk(r"C:\Windows\notepad.exe", "readme.txt")).unwrap();
        fs::write(root.join("Docs.lnk"), lnk(r"C:\Apps\Notes\docs", "")).unwrap();
        fs::write(root.join("Site.url"), "[InternetShortcut]\nURL=https://example.com\n").unwrap();
        // a damaged shortcut is skipped, not an error
        fs::write(root.join("Broken.lnk"), b"nope").unwrap();
        let mut found = walk_shortcuts(root);
        found.sort_by(|a, b| a.name.cmp(&b.name));
        let names: Vec<&str> = found.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, vec!["Notes", "Visual Studio Code"]);
        assert_eq!(found[1].key, "code.exe");
        assert_eq!(found[0].args, vec!["--new"]);
    }

    #[test]
    fn packaged_apps_come_from_the_start_apps_list() {
        let json = r#"[{"Name":"Claude","AppID":"Claude_pzs8sxrjxfjjc!Claude"},{"Name":"Settings","AppID":"windows.immersivecontrolpanel_cw5n1h2txyewy!microsoft.windows.immersivecontrolpanel"},
            {"Name":"Notepad","AppID":"C:\\Windows\\notepad.exe"},{"Name":"Calculator","AppID":"Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"},{"Name":"Help","AppID":"Foo_1!App"}]"#;
        let apps = parse_start_apps(json);
        let names: Vec<&str> = apps.iter().map(|a| a.name.as_str()).collect();
        assert_eq!(names, vec!["Claude", "Calculator"]);
        assert_eq!(apps[0].key, "pkg:claude");
        assert_eq!(apps[0].aumid.as_deref(), Some("Claude_pzs8sxrjxfjjc!Claude"));
        // a single app is an object, not an array; a byte order mark in front is fine
        assert_eq!(parse_start_apps("\u{feff}{\"Name\":\"Claude\",\"AppID\":\"Claude_x!Claude\"}").len(), 1);
        assert!(parse_start_apps("not json").is_empty());
    }

    #[test]
    fn desktop_files_become_programs() {
        let a = parse_desktop("[Desktop Entry]\nType=Application\nName=Firefox\nExec=/usr/bin/firefox %u\nIcon=firefox\n").unwrap();
        assert_eq!((a.key.as_str(), a.name.as_str()), ("firefox", "Firefox"));
        assert_eq!(a.exe, Some(PathBuf::from("/usr/bin/firefox")));
        assert_eq!(a.command.as_deref(), Some("/usr/bin/firefox"));
        let f = parse_desktop("[Desktop Entry]\nName=Blender\nExec=flatpak run --branch=stable org.blender.Blender @@ %f @@\n").unwrap();
        assert_eq!(f.key, "org.blender.blender");
        // hidden entries, terminal programs, links and unreadable files are not shown
        assert!(parse_desktop("[Desktop Entry]\nName=X\nExec=x\nNoDisplay=true\n").is_none());
        assert!(parse_desktop("[Desktop Entry]\nName=Htop\nExec=htop\nTerminal=true\n").is_none());
        assert!(parse_desktop("[Desktop Entry]\nType=Link\nName=Site\nURL=https://x\n").is_none());
        assert!(parse_desktop("[Desktop Entry]\nName=Uninstall Foo\nExec=foo --remove\n").is_none());
        assert!(parse_desktop("garbage").is_none());
    }

    #[test]
    fn a_folder_of_desktop_files_is_read_and_the_list_has_no_double() {
        let t = tempfile::tempdir().unwrap();
        fs::write(t.path().join("a.desktop"), "[Desktop Entry]\nName=Files\nExec=nautilus %U\n").unwrap();
        fs::write(t.path().join("b.desktop"), "[Desktop Entry]\nName=Files (Admin)\nExec=nautilus %U\n").unwrap();
        fs::write(t.path().join("c.desktop"), "[Desktop Entry]\nName=Zed\nExec=zed\n").unwrap();
        fs::write(t.path().join("d.txt"), "[Desktop Entry]\nName=No\nExec=no\n").unwrap();
        let list = merge(scan_desktop(&[t.path().to_path_buf(), PathBuf::from("/does/not/exist")]));
        assert_eq!(list.iter().map(|a| a.name.as_str()).collect::<Vec<_>>(), vec!["Files", "Zed"]);
    }

    /// Read-only look at this PC: `cargo test -p obsydyn-adapters real_pc_all_apps -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_pc_all_apps() {
        for a in scan() { println!("{:30} {:34} {:?}", a.name, a.key, a.exe.as_ref().map(|e| e.display().to_string()).or(a.aumid.clone())); }
    }
}
