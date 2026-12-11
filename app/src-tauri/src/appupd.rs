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
        out_list.push(AppUpdate { id, name, version, available });
    }
    out_list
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
        Ok(parse_winget(&String::from_utf8_lossy(&o.stdout)))
    }
    #[cfg(not(windows))]
    {
        let o = quiet(Command::new("flatpak").args(["remote-ls", "--updates", "--app", "--columns=application,name,version"]))
            .stderr(Stdio::null()).output().map_err(|_| "Flatpak is not on this system".to_string())?;
        Ok(parse_flatpak(&String::from_utf8_lossy(&o.stdout)))
    }
}

fn safe_id(id: &str) -> bool {
    id.chars().next().is_some_and(|c| c.is_ascii_alphanumeric()) && id.len() < 120 && id.chars().all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
}

/// Updates one app, silently. Installers that need administrator rights ask Windows for them.
pub fn update(id: &str) -> Result<(), String> {
    if !safe_id(id) { return Err("not a package id".into()) }
    #[cfg(windows)]
    let st = quiet(Command::new(winget()).args(["upgrade", "--id", id, "--exact", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]))
        .stdout(Stdio::null()).stderr(Stdio::null()).status();
    #[cfg(not(windows))]
    let st = quiet(Command::new("flatpak").args(["update", "-y", "--noninteractive", id])).stdout(Stdio::null()).stderr(Stdio::null()).status();
    match st {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => Err(format!("the update did not finish (code {})", s.code().unwrap_or(-1))),
        Err(e) => Err(e.to_string()),
    }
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
}
