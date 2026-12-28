//! Games that no store lists but the PC knows: Start menu shortcuts and installed-app entries (Windows) whose
//! program, or the game it starts, shows real game files next to it (Unreal, Unity or Godot data, an anti-cheat
//! folder, Steamworks). That is how a community client such as "Project KNOCKOUT" is found: a small launcher in
//! `%LOCALAPPDATA%` that runs a game from another folder.
//!
//! Strict on purpose: a normal app has none of these files, so it is never added. Everything here only reads names
//! and folder listings (bounded), and starts nothing. The Windows parts (shortcut files, the registry) are small;
//! the decisions are plain functions with tests that run everywhere.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use std::fs;
use std::path::{Path, PathBuf};

/// A program the PC lists: its name, what it starts.
#[derive(Debug, Clone, PartialEq)]
pub struct Entry {
    pub name: String,
    pub exe: PathBuf,
    pub args: Vec<String>,
    /// the app's folder from the installed-apps list, when it has one
    pub dir: Option<PathBuf>,
}

/// What shows that a folder holds a game.
#[derive(Debug, Clone, PartialEq)]
pub struct Evidence {
    pub kind: &'static str,
    /// the folder the game's files are in (the game's own program lives here)
    pub root: PathBuf,
}

const MAX_ENTRIES: usize = 6000;
const MAX_DEPTH: usize = 3;

fn low(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default() }
fn slash(p: &Path) -> String { p.to_string_lossy().replace('\\', "/").to_lowercase() }

/// Game files in `dir` or up to three folders below it (a launcher that keeps its game in `runtime/`).
pub fn engine_evidence(dir: &Path) -> Option<Evidence> {
    let mut level = vec![dir.to_path_buf()];
    let mut seen = 0usize;
    for depth in 0..=MAX_DEPTH {
        let mut next = Vec::new();
        for d in &level {
            let Ok(rd) = fs::read_dir(d) else { continue };
            let items: Vec<(PathBuf, String, bool)> = rd.flatten().map(|e| { let p = e.path(); let n = low(&p); let is_dir = p.is_dir(); (p, n, is_dir) }).collect();
            seen += items.len();
            if seen > MAX_ENTRIES { return None }
            let has = |n: &str| items.iter().any(|(_, x, _)| x == n);
            for (p, n, is_dir) in &items {
                if *is_dir {
                    match n.as_str() {
                        "engine" if fs::read_dir(p).map(|r| r.flatten().any(|e| matches!(low(&e.path()).as_str(), "binaries" | "content" | "config" | "plugins" | "shaders"))).unwrap_or(false) => {
                            return Some(Evidence { kind: "Unreal Engine", root: d.clone() })
                        }
                        "easyanticheat" | "battleye" | "easyanticheat_eos" => return Some(Evidence { kind: "anti-cheat", root: d.clone() }),
                        _ => {}
                    }
                    if n.ends_with("_data") && ["globalgamemanagers", "data.unity3d", "level0", "sharedassets0.assets"].iter().any(|f| p.join(f).exists()) {
                        return Some(Evidence { kind: "Unity", root: d.clone() });
                    }
                    if !matches!(n.as_str(), "node_modules" | ".git" | "locales" | "resources" | "__pycache__" | "$recycle.bin") { next.push(p.clone()) }
                } else {
                    if has("unityplayer.dll") || has("gameassembly.dll") { return Some(Evidence { kind: "Unity", root: d.clone() }) }
                    if n.ends_with("-win64-shipping.exe") || n.ends_with("-win32-shipping.exe") {
                        // <game>/<Name>/Binaries/Win64/<Name>-Win64-Shipping.exe: the game's root is above "<Name>/Binaries"
                        let root = d.ancestors().find(|a| low(a) == "binaries").and_then(|b| b.parent()).and_then(|g| g.parent()).map(|r| r.to_path_buf()).unwrap_or_else(|| d.clone());
                        return Some(Evidence { kind: "Unreal Engine", root });
                    }
                    if n.ends_with(".pck") && fs::metadata(p).map(|m| m.len() > 1_000_000).unwrap_or(false) { return Some(Evidence { kind: "Godot", root: d.clone() }) }
                    if n == "steam_api64.dll" || n == "steam_api.dll" { return Some(Evidence { kind: "Steamworks", root: d.clone() }) }
                }
            }
        }
        if depth == MAX_DEPTH { break }
        level = next;
    }
    None
}

/// A word that makes a shortcut a helper of the game, not the game.
pub fn helper_name(name: &str) -> bool {
    let n = name.to_lowercase();
    ["repair", "uninstall", "unins", "update", "readme", "read me", "manual", "documentation", "docs", "help", "website", "web site", "support", "licen", "eula", "config", "settings", "crash", "report", "changelog", "release notes", "browser link", "protocol", "installer", "setup", "redistributable", "benchmark", "editor", "sdk", "modding tool", "dedicated server", "soundtrack", "artbook", "wallpaper"]
        .iter().any(|w| n.contains(w))
}

/// Folders other sources know better (stores and their libraries), or that belong to Windows.
pub fn elsewhere(exe: &Path) -> bool {
    let p = slash(exe);
    ["/steamapps/", "/steam/", "/epic games/", "/gog galaxy/", "/gog games/", "/ubisoft/", "/ea desktop/", "/ea games/", "/electronic arts/", "/battle.net/", "/riot games/", "/rockstar games/", "/windowsapps/", "/xboxgames/", "/oculus/", "/windows/", "/microsoft/", "/windows kits/", "/common files/", "/recomp library/", "/modrinthapp/", "/curseforge/", "/prismlauncher/", "/lunar client/", "/minecraft"]
        .iter().any(|x| p.contains(x))
}

fn engine_tool_name(name: &str) -> bool {
    let n = name.to_lowercase();
    ["unreal", "unity hub", "unity editor", "godot", "blender", "visual studio", "android studio", "epic games launcher"].iter().any(|w| n.contains(w))
}

/// "DivineKnockout" -> "Divine Knockout"
pub fn split_camel(s: &str) -> String {
    let c: Vec<char> = s.replace(['_', '-', '.'], " ").chars().collect();
    let mut out = String::new();
    for (i, &ch) in c.iter().enumerate() {
        if i > 0 && ch.is_uppercase() && (c[i - 1].is_lowercase() || c[i - 1].is_ascii_digit()) { out.push(' ') }
        out.push(ch);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn alnum(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

/// The program in a game's root that is the game: the one named like the folder next to it
/// (`DivineKnockout.exe` beside `DivineKnockout/`), else the biggest that is not a helper.
fn main_exe(root: &Path) -> Option<PathBuf> {
    let mut exes: Vec<(PathBuf, u64)> = fs::read_dir(root).ok()?.flatten().map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) && !helper_name(&low(p)) && !low(p).contains("eac") && !low(p).contains("crash"))
        .map(|p| { let s = fs::metadata(&p).map(|m| m.len()).unwrap_or(0); (p, s) }).collect();
    exes.sort_by_key(|(_, s)| std::cmp::Reverse(*s));
    let named = exes.iter().find(|(p, _)| p.file_stem().is_some_and(|s| root.join(s).is_dir()));
    named.or(exes.first()).map(|(p, _)| p.clone())
}

/// A found game: what to show, how to start it, which folders its programs run from.
#[derive(Debug, Clone, PartialEq)]
pub struct Found {
    pub title: String,
    pub exe: PathBuf,
    pub args: Vec<String>,
    /// folders the game really runs from; empty: the program's own folder
    pub runtime: Vec<PathBuf>,
    /// a name to look pictures up under when the title finds none ("Divine Knockout" for "Project KNOCKOUT")
    pub art: String,
    pub kind: &'static str,
}

/// Decides one entry. `hardlinks`: the places the game's own program is also linked (Windows hard links), so a copy
/// kept under another folder counts as this game's too; each folder has to pass `keep` (a store's own folder does not).
pub fn judge(e: &Entry, hardlinks: &dyn Fn(&Path) -> Vec<PathBuf>, keep: &dyn Fn(&Path) -> bool) -> Option<Found> {
    if !e.exe.is_file() || elsewhere(&e.exe) || engine_tool_name(&e.name) { return None }
    let prog_dir = e.exe.parent()?.to_path_buf();
    // a drive root or a top folder would hold other programs too
    if prog_dir.components().count() < 4 { return None }
    let app_dir = e.dir.clone().filter(|d| d.is_dir() && d.components().count() >= 4 && !elsewhere(d));
    let ev = engine_evidence(&prog_dir).or_else(|| app_dir.as_ref().and_then(|d| engine_evidence(d)))?;
    let own = ev.root == prog_dir || app_dir.as_ref() == Some(&ev.root);
    let mut runtime: Vec<PathBuf> = Vec::new();
    let mut art = String::new();
    if !own {
        runtime.push(ev.root.clone());
        if let Some(m) = main_exe(&ev.root) {
            art = split_camel(&m.file_stem()?.to_string_lossy());
            for h in hardlinks(&m) { if let Some(d) = h.parent() { let d = d.to_path_buf(); if d != ev.root && keep(&d) && !runtime.contains(&d) { runtime.push(d) } } }
        }
    } else if let Some(m) = main_exe(&ev.root).filter(|m| *m != e.exe) {
        art = split_camel(&m.file_stem()?.to_string_lossy());
    }
    if alnum(&art) == alnum(&e.name) { art.clear() }
    Some(Found { title: e.name.clone(), exe: e.exe.clone(), args: e.args.clone(), runtime, art, kind: ev.kind })
}

/// A short stable key for a path (FNV-1a), for the game's id.
fn key_of(p: &Path) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in slash(p).bytes() { h ^= b as u64; h = h.wrapping_mul(0x100000001b3) }
    format!("{:010x}", h & 0xff_ffff_ffff)
}

pub fn game_of(f: &Found) -> Game {
    let key = key_of(&f.exe);
    let mut g = Game::new(Source::Native, &format!("pcapp:{key}"), &f.title);
    let mut id = format!("pcapp:{key}|{}", f.art);
    for r in &f.runtime { id.push('|'); id.push_str(&r.to_string_lossy()) }
    g.native_id = Some(id);
    g.exe = Some(f.exe.clone());
    g.args = f.args.clone();
    g
}

// ------------------------------------------------------------------ Windows: shortcuts and the installed-apps list

/// What a Windows shortcut (.lnk) starts: (program, arguments). Reads the file format directly.
pub fn read_lnk(bytes: &[u8]) -> Option<(PathBuf, Vec<String>)> {
    lnk_parts(bytes).map(|(t, a, _)| (t, crate::split_args(&a)))
}

/// (program, arguments as written, working folder or empty) of a shortcut.
pub(crate) fn lnk_parts(bytes: &[u8]) -> Option<(PathBuf, String, String)> {
    let u16le = |o: usize| bytes.get(o..o + 2).map(|b| u16::from_le_bytes([b[0], b[1]]) as usize);
    let u32le = |o: usize| bytes.get(o..o + 4).map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    if u32le(0)? != 0x4c { return None }
    let flags = u32le(0x14)?;
    let unicode = flags & 0x80 != 0;
    let mut at = 0x4c;
    if flags & 1 != 0 { at += 2 + u16le(at)? }
    let mut target = None;
    if flags & 2 != 0 {
        let base = at;
        let size = u32le(base)?;
        let hdr = u32le(base + 4)?;
        let lf = u32le(base + 8)?;
        if lf & 1 != 0 {
            let cstr = |o: usize, wide: bool| -> Option<String> {
                if wide {
                    let mut v = Vec::new();
                    let mut i = o;
                    loop { let c = u16le(i)? as u16; if c == 0 { break } v.push(c); i += 2 }
                    Some(String::from_utf16_lossy(&v))
                } else {
                    let end = bytes.get(o..)?.iter().position(|b| *b == 0)?;
                    Some(String::from_utf8_lossy(&bytes[o..o + end]).to_string())
                }
            };
            let (b, s) = if hdr >= 0x24 { (cstr(base + u32le(base + 28)?, true)?, cstr(base + u32le(base + 32)?, true).unwrap_or_default()) } else { (cstr(base + u32le(base + 16)?, false)?, cstr(base + u32le(base + 24)?, false).unwrap_or_default()) };
            target = Some(format!("{b}{s}"));
        }
        at += size;
    }
    // Name, RelativePath, WorkingDir, Arguments, IconLocation
    let mut strings: Vec<String> = Vec::new();
    for bit in [4usize, 8, 16, 32, 64] {
        if flags & bit == 0 { strings.push(String::new()); continue }
        let n = u16le(at)?;
        at += 2;
        let s = if unicode {
            let w: Vec<u16> = (0..n).map(|i| u16le(at + i * 2).unwrap_or(0) as u16).collect();
            at += n * 2;
            String::from_utf16_lossy(&w)
        } else {
            let s = String::from_utf8_lossy(bytes.get(at..at + n)?).to_string();
            at += n;
            s
        };
        strings.push(s);
    }
    Some((PathBuf::from(target?), strings[3].clone(), strings[2].clone()))
}

/// Start menu shortcuts of this PC.
#[cfg(windows)]
fn start_menu() -> Vec<Entry> {
    fn walk(d: &Path, depth: usize, out: &mut Vec<Entry>) {
        let Ok(rd) = fs::read_dir(d) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() { if depth < 3 { walk(&p, depth + 1, out) } continue }
            if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) { continue }
            let name = p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
            if helper_name(&name) { continue }
            let Some((exe, args)) = fs::read(&p).ok().and_then(|b| read_lnk(&b)) else { continue };
            if !exe.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) { continue }
            out.push(Entry { name, exe, args, dir: None });
        }
    }
    let mut out = Vec::new();
    for var in ["APPDATA", "ProgramData"] {
        if let Some(a) = std::env::var_os(var) { walk(&PathBuf::from(a).join(r"Microsoft\Windows\Start Menu\Programs"), 0, &mut out) }
    }
    out
}

/// Installed apps with a program to start.
#[cfg(windows)]
fn installed_apps() -> Vec<Entry> {
    use winreg::{enums::*, RegKey};
    let mut out = Vec::new();
    for (hive, path) in [(HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"), (HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"), (HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall")] {
        let Ok(k) = RegKey::predef(hive).open_subkey(path) else { continue };
        for n in k.enum_keys().flatten() {
            let Ok(s) = k.open_subkey(&n) else { continue };
            let name: String = s.get_value("DisplayName").unwrap_or_default();
            if name.is_empty() || helper_name(&name) || s.get_value::<u32, _>("SystemComponent").unwrap_or(0) == 1 || s.get_value::<String, _>("ParentKeyName").is_ok() { continue }
            let un: String = s.get_value("UninstallString").unwrap_or_default();
            if un.starts_with("steam://") || un.to_lowercase().contains("steam.exe") { continue }
            let loc: String = s.get_value("InstallLocation").unwrap_or_default();
            let icon: String = s.get_value("DisplayIcon").unwrap_or_default();
            let icon = icon.trim().trim_matches('"').split(',').next().unwrap_or("").trim_matches('"').to_string();
            let dir = (!loc.trim().is_empty()).then(|| PathBuf::from(loc.trim().trim_matches('"')));
            let exe = if icon.to_lowercase().ends_with(".exe") && Path::new(&icon).is_file() { Some(PathBuf::from(&icon)) } else { dir.as_ref().and_then(|d| main_exe(d)) };
            if let Some(exe) = exe { out.push(Entry { name, exe, args: Vec::new(), dir }) }
        }
    }
    out
}

/// Other places the same file is linked (NTFS hard links), for a game two launchers share.
#[cfg(windows)]
fn hard_links(file: &Path) -> Vec<PathBuf> {
    use std::os::windows::process::CommandExt;
    let Ok(out) = std::process::Command::new("fsutil").args(["hardlink", "list"]).arg(file).current_dir(file.parent().unwrap_or(Path::new("C:\\"))).creation_flags(0x0800_0000).output() else { return Vec::new() };
    if !out.status.success() { return Vec::new() }
    let drive = file.to_string_lossy().chars().take(2).collect::<String>();
    String::from_utf8_lossy(&out.stdout).lines().map(str::trim).filter(|l| l.starts_with('\\')).map(|l| PathBuf::from(format!("{drive}{l}"))).collect()
}

/// A folder a store manages (Steam's `steamapps/common/<installdir>` of an installed game): not this game's.
pub fn store_managed(dir: &Path) -> bool {
    let mut cur = Some(dir);
    while let Some(d) = cur {
        if low(d) == "common" {
            let Some(apps) = d.parent().filter(|a| low(a) == "steamapps") else { return false };
            let want = dir.strip_prefix(d).ok().and_then(|r| r.components().next()).map(|c| c.as_os_str().to_string_lossy().to_lowercase()).unwrap_or_default();
            return fs::read_dir(apps).map(|r| r.flatten().any(|e| {
                low(&e.path()).starts_with("appmanifest_") && fs::read_to_string(e.path()).map(|t| t.lines().any(|l| { let l = l.to_lowercase(); l.contains("\"installdir\"") && l.contains(&format!("\"{want}\"")) })).unwrap_or(false)
            })).unwrap_or(false);
        }
        cur = d.parent();
    }
    false
}

/// Every game the PC lists, once each. Windows only.
pub fn scan_pc() -> Vec<Found> {
    #[cfg(windows)]
    {
        let mut entries = start_menu();
        let apps = installed_apps();
        // an installed-apps entry names the program better than its shortcut file ("Project KNOCKOUT")
        for e in &mut entries {
            if let Some(a) = apps.iter().find(|a| alnum(&a.name) == alnum(&e.name) || a.exe == e.exe) { e.dir = a.dir.clone(); e.name = a.name.clone() }
        }
        for a in apps { if !entries.iter().any(|e| e.exe == a.exe) { entries.push(a) } }
        let mut uniq: Vec<Entry> = Vec::new();
        for e in entries { if !uniq.iter().any(|u| u.exe == e.exe) { uniq.push(e) } }
        // folder listings wait on the disk: a few at a time
        let judged: Vec<Option<Found>> = std::thread::scope(|sc| {
            let chunk = uniq.len().div_ceil(6).max(1);
            let hs: Vec<_> = uniq.chunks(chunk).map(|part| sc.spawn(move || part.iter().map(|e| judge(e, &hard_links, &|d| !store_managed(d))).collect::<Vec<_>>())).collect();
            hs.into_iter().flat_map(|h| h.join().unwrap_or_default()).collect()
        });
        let mut out: Vec<Found> = Vec::new();
        for f in judged.into_iter().flatten() { if !out.iter().any(|o| alnum(&o.title) == alnum(&f.title)) { out.push(f) } }
        out
    }
    #[cfg(not(windows))]
    { Vec::new() }
}

/// The source: games found among the programs of this PC.
pub struct PcAppsAdapter;

impl Adapter for PcAppsAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> { scan_pc().iter().map(game_of).collect() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn touch(root: &Path, rel: &str, size: usize) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, vec![1u8; size]).unwrap();
    }
    fn entry(name: &str, exe: &Path) -> Entry { Entry { name: name.into(), exe: exe.into(), args: vec!["launch".into()], dir: None } }
    fn none(_: &Path) -> Vec<PathBuf> { Vec::new() }

    #[test]
    fn a_launcher_that_keeps_an_unreal_game_beside_it_is_a_game() {
        let t = tempfile::tempdir().unwrap();
        let app = t.path().join("a/b/ProjectKNOCKOUT");
        touch(&app, "Project-KNOCKOUT.exe", 5000);
        touch(&app, "runtime/DivineKnockout.exe", 3000);
        touch(&app, "runtime/DivineKnockout/Binaries/Win64/x.txt", 10);
        touch(&app, "runtime/Engine/Binaries/x.txt", 10);
        touch(&app, "runtime/EasyAntiCheat/x.txt", 10);
        let f = judge(&entry("Project KNOCKOUT", &app.join("Project-KNOCKOUT.exe")), &none, &|_| true).unwrap();
        assert_eq!(f.title, "Project KNOCKOUT");
        assert_eq!(f.runtime, vec![app.join("runtime")]);
        assert_eq!(f.art, "Divine Knockout");
        assert_eq!(f.args, vec!["launch"]);
        let g = game_of(&f);
        let (art, dirs) = crate::pcapp_parts(g.native_id.as_deref());
        assert_eq!(art, "Divine Knockout");
        assert_eq!(dirs, vec![app.join("runtime")]);
    }

    #[test]
    fn a_program_with_game_files_in_its_own_folder_runs_from_there() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("a/b/Celeste");
        touch(&g, "Celeste.exe", 100);
        touch(&g, "Celeste_Data/globalgamemanagers", 10);
        touch(&g, "UnityPlayer.dll", 10);
        let f = judge(&entry("Celeste", &g.join("Celeste.exe")), &none, &|_| true).unwrap();
        assert!(f.runtime.is_empty());
        assert_eq!(f.kind, "Unity");
    }

    #[test]
    fn normal_apps_and_helpers_are_not_games() {
        let t = tempfile::tempdir().unwrap();
        let a = t.path().join("a/b/Notes");
        touch(&a, "Notes.exe", 100);
        touch(&a, "resources/app.asar", 1000);
        touch(&a, "chrome_100_percent.pak", 10);
        assert!(judge(&entry("Notes", &a.join("Notes.exe")), &none, &|_| true).is_none());
        assert!(helper_name("Repair Project KNOCKOUT Browser Links"));
        assert!(helper_name("Uninstall Foo"));
        assert!(!helper_name("Project KNOCKOUT"));
        // Epic's own client is unreal-based: a store's folder is left to the store's source
        let e = t.path().join("a/Epic Games/Launcher/Engine/Binaries/Win64");
        touch(&e, "EpicGamesLauncher.exe", 10);
        assert!(judge(&entry("Epic Games Launcher", &e.join("EpicGamesLauncher.exe")), &none, &|_| true).is_none());
    }

    #[test]
    fn copies_of_the_game_program_under_other_folders_are_added_unless_a_store_owns_them() {
        let t = tempfile::tempdir().unwrap();
        let app = t.path().join("a/b/Client");
        touch(&app, "Client.exe", 10);
        touch(&app, "runtime/Game.exe", 100);
        touch(&app, "runtime/Engine/Binaries/x", 1);
        let other = t.path().join("x/y/.hidden-runtime");
        let steam = t.path().join("x/y/Store Game");
        let (o, s) = (other.clone(), steam.clone());
        let links = move |_: &Path| vec![o.join("Game.exe"), s.join("Game.exe")];
        let st = steam.clone();
        let f = judge(&entry("Client", &app.join("Client.exe")), &links, &move |d| d != st).unwrap();
        assert_eq!(f.runtime, vec![app.join("runtime"), other]);
    }

    #[test]
    fn a_shortcut_file_gives_program_and_arguments() {
        // a minimal shell link: header, link info (local path), then the arguments as UTF-16
        let target = b"C:\\Apps\\X\\x.exe\0";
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
        li.extend_from_slice(target);
        li.push(0);
        b.extend(li);
        let args: Vec<u8> = "launch".encode_utf16().flat_map(|c| c.to_le_bytes()).collect();
        b.extend_from_slice(&6u16.to_le_bytes());
        b.extend(args);
        let (exe, a) = read_lnk(&b).unwrap();
        assert_eq!(exe, PathBuf::from("C:\\Apps\\X\\x.exe"));
        assert_eq!(a, vec!["launch"]);
    }

    /// Read-only look at this PC: what the scanner would add.
    /// `cargo test -p obsydyn-adapters real_pc_apps -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn real_pc_apps() {
        let found = scan_pc();
        for f in &found { println!("ADD {:<30} {} {:?} runtime={:?} art={:?} ({})", f.title, f.exe.display(), f.args, f.runtime, f.art, f.kind) }
        println!("{} found", found.len());
    }
}

