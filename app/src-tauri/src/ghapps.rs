//! Apps that winget does not have and that ship their updates as GitHub releases (RecompLauncher):
//! the installed version is read from the program, the newest release from GitHub, and the update
//! is that release's setup program, run silently.

use crate::appupd::{AppUpdate, Step};
use std::path::PathBuf;
use std::time::Duration;

struct GhApp { id: &'static str, name: &'static str, repo: &'static str, exe: fn() -> Vec<PathBuf>, asset: &'static str }

fn local() -> PathBuf { std::env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_default() }

const APPS: &[GhApp] = &[GhApp {
    id: "elripalda.RecompLauncher",
    name: "RecompLauncher",
    repo: "elripalda/RecompLauncher",
    exe: || vec![local().join("RecompLauncher/recomplauncher.exe"), PathBuf::from("C:/Program Files/RecompLauncher/recomplauncher.exe")],
    asset: "_x64-setup.exe",
}];

pub fn is_ours(id: &str) -> bool { APPS.iter().any(|a| a.id == id) }

/// The program's own version (its file version), through PowerShell so no extra crate is needed.
fn version_of(exe: &std::path::Path) -> Option<String> {
    let mut c = std::process::Command::new("powershell");
    c.args(["-NoProfile", "-NonInteractive", "-Command", "(Get-Item -LiteralPath $env:OBS_EXE).VersionInfo.ProductVersion"]).env("OBS_EXE", exe);
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let v = String::from_utf8_lossy(&c.output().ok()?.stdout).trim().to_string();
    (!v.is_empty()).then_some(v)
}

/// The newest release (betas count: these apps only ship betas): tag without the v, setup download URL, size.
fn latest(a: &GhApp) -> Option<(String, String, u64)> {
    let v: serde_json::Value = ureq::get(&format!("https://api.github.com/repos/{}/releases?per_page=1", a.repo))
        .timeout(Duration::from_secs(15)).set("User-Agent", "Obsydyn").set("Accept", "application/vnd.github+json").call().ok()?.into_json().ok()?;
    let r = v.get(0)?;
    let tag = r["tag_name"].as_str()?.trim_start_matches('v').to_string();
    let asset = r["assets"].as_array()?.iter().find(|x| x["name"].as_str().is_some_and(|n| n.ends_with(a.asset)))?;
    Some((tag, asset["browser_download_url"].as_str()?.to_string(), asset["size"].as_u64().unwrap_or(0)))
}

/// Versions as numbers to compare: "0.95.0-beta.1" -> [0, 95, 0, 1]; a release without "beta" is past every beta of it.
fn key(v: &str) -> Vec<u64> {
    let (main, pre) = v.split_once('-').unwrap_or((v, ""));
    let mut k: Vec<u64> = main.split('.').map(|p| p.parse().unwrap_or(0)).collect();
    k.resize(3, 0);
    k.push(if pre.is_empty() { u64::MAX } else { pre.rsplit('.').next().and_then(|n| n.parse().ok()).unwrap_or(0) });
    k
}

pub fn list() -> Vec<AppUpdate> {
    APPS.iter().filter_map(|a| {
        let exe = (a.exe)().into_iter().find(|p| p.is_file())?;
        let have = version_of(&exe)?;
        let (tag, _, _) = latest(a)?;
        (key(&tag) > key(&have)).then(|| AppUpdate { id: a.id.into(), name: a.name.into(), version: have, available: tag })
    }).collect()
}

pub fn update(id: &str, tell: &dyn Fn(Step)) -> Result<(), String> {
    let a = APPS.iter().find(|a| a.id == id).ok_or("unknown app")?;
    tell(Step { phase: "check", got: 0, total: 0 });
    let (tag, url, size) = latest(a).ok_or("Could not reach GitHub. Try again later.")?;
    let r = ureq::get(&url).timeout(Duration::from_secs(600)).set("User-Agent", "Obsydyn").call().map_err(|e| e.to_string())?;
    let file = std::env::temp_dir().join(format!("{}-{tag}-setup.exe", a.name));
    let mut out = std::fs::File::create(&file).map_err(|e| e.to_string())?;
    let mut inp = r.into_reader();
    let (mut buf, mut got) = (vec![0u8; 1 << 16], 0u64);
    loop {
        use std::io::{Read, Write};
        let n = inp.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 { break }
        out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        got += n as u64;
        tell(Step { phase: "download", got, total: size });
    }
    drop(out);
    // the app must not run while its files are replaced
    let _ = std::process::Command::new("taskkill").args(["/IM", "recomplauncher.exe", "/F"]).output();
    tell(Step { phase: "install", got: 0, total: 0 });
    let ok = std::process::Command::new(&file).arg("/S").status().map_err(|e| e.to_string())?.success();
    let _ = std::fs::remove_file(&file);
    if ok { Ok(()) } else { Err("The installer did not finish.".into()) }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compares_beta_versions() {
        assert!(key("0.95.0-beta.1") > key("0.90.0-beta.70"));
        assert!(key("0.95.0-beta.2") > key("0.95.0-beta.1"));
        assert!(key("0.95.0") > key("0.95.0-beta.9"));
        assert!(key("0.95.0-beta.1") <= key("0.95.0-beta.1"));
    }
}
