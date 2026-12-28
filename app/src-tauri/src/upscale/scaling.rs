//! Lossless Scaling (Windows) and lsfg-vk (Linux): what a game gets, and how it is switched on.
//!
//! Lossless Scaling has no programming interface. What it does have: per-game profiles in
//! `%LOCALAPPDATA%\Lossless Scaling\Settings.xml` (read only when it starts; `Filter` names the program,
//! `AutoScale` scales by itself) and its own shortcut. Obsydyn only adds or updates a profile called
//! "Obsydyn: <game>", only while Lossless Scaling is closed, and only after keeping a copy of the file.
//! Where a profile cannot be written, the program's own shortcut is pressed once the game is in front.
//! Linux: lsfg-vk (frame generation only) takes its settings from environment variables.
use std::path::{Path, PathBuf};

/// Our profiles are named like this; nothing else in the file is ever changed.
const PREFIX: &str = "Obsydyn: ";
const BACKUP: &str = "Settings.xml.obsydyn-backup";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Plan { pub upscale: bool, pub frames: bool, pub mult: u8, pub fsr: bool }

/// `general` is the effective "upscale" choice, `own` the game's Lossless Scaling choice ("" = like all
/// games), `all` what Lossless Scaling does for all games. None: leave it alone.
pub fn plan(general: &str, own: &str, all: &str, mult: &str, kind: &str) -> Option<Plan> {
    let mode = match own { "off" => return None, "upscale" | "frame" | "both" => own, _ => if general == "lossless" { all } else { return None } };
    Some(Plan { upscale: mode == "upscale" || mode == "both", frames: mode != "upscale", mult: if mult == "3" { 3 } else { 2 }, fsr: kind == "FSR" })
}

/// What lsfg-vk reads instead of its file (frame generation only).
pub fn lsfg_env(p: Plan) -> Vec<(String, String)> {
    if !p.frames { return vec![] }
    vec![("LSFGVK_ENV".into(), "1".into()), ("LSFGVK_MULTIPLIER".into(), p.mult.to_string())]
}

/// Is lsfg-vk's Vulkan layer installed?
pub fn lsfg_vk() -> bool {
    let home = std::env::var("HOME").unwrap_or_default();
    [format!("{home}/.local/share/vulkan/implicit_layer.d"), "/usr/share/vulkan/implicit_layer.d".into(), "/usr/local/share/vulkan/implicit_layer.d".into(), "/etc/vulkan/implicit_layer.d".into()]
        .iter().any(|d| std::fs::read_dir(d).into_iter().flatten().flatten().any(|e| e.file_name().to_string_lossy().to_lowercase().contains("lsfg")))
}

/// Programs in a game's folder that are not the game: launchers, installers, crash and anti-cheat tools.
pub fn helper_program(name: &str) -> bool {
    let n = name.to_lowercase();
    ["launcher", "setup", "install", "unins", "redist", "crash", "anticheat", "battleye", "beservice", "splash", "helper", "updater", "dxsetup", "dotnet", "prereq"].iter().any(|w| n.contains(w))
}

/// The programs a game may show its picture with (for the profile's filter): at most eight, biggest first.
pub fn programs(dir: &Path, program: &Path) -> Vec<PathBuf> {
    fn look(dir: &Path, depth: usize, seen: &mut usize, out: &mut Vec<(u64, PathBuf)>) {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            *seen += 1;
            if *seen > 6000 { return }
            let path = e.path();
            let Ok(kind) = e.file_type() else { continue };
            if kind.is_dir() { if depth > 0 { look(&path, depth - 1, seen, out) } continue }
            let name = e.file_name().to_string_lossy().to_string();
            if name.to_lowercase().ends_with(".exe") && !helper_program(&name) { out.push((e.metadata().map(|m| m.len()).unwrap_or(0), path)) }
        }
    }
    let mut found = Vec::new();
    look(dir, 3, &mut 0, &mut found);
    found.sort_by(|a, b| b.0.cmp(&a.0));
    let mut out: Vec<PathBuf> = found.into_iter().map(|x| x.1).collect();
    if program.starts_with(dir) && program.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) && program.is_file() {
        out.retain(|p| p != program);
        out.insert(0, program.to_path_buf());
    }
    out.truncate(8);
    out
}

fn esc(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;") }

/// The `<Profile>` blocks, as ranges of the whole text.
fn profiles(xml: &str) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    let mut at = 0;
    while let Some(s) = xml[at..].find("<Profile>").map(|i| i + at) {
        let Some(e) = xml[s..].find("</Profile>").map(|i| i + s + "</Profile>".len()) else { break };
        out.push((s, e));
        at = e;
    }
    out
}

fn get<'a>(block: &'a str, tag: &str) -> Option<&'a str> {
    let (open, close) = (format!("<{tag}>"), format!("</{tag}>"));
    let s = block.find(&open)? + open.len();
    Some(&block[s..s + block[s..].find(&close)?])
}

/// Sets one element of a profile; a missing one is added after the title.
fn set(block: &mut String, tag: &str, value: &str) {
    let (open, close) = (format!("<{tag}>"), format!("</{tag}>"));
    let value = esc(value);
    if let Some(s) = block.find(&open) {
        if let Some(e) = block[s..].find(&close) { block.replace_range(s + open.len()..s + e, &value); return }
    }
    for empty in [format!("<{tag} />"), format!("<{tag}/>")] {
        if block.contains(&empty) { *block = block.replace(&empty, &format!("{open}{value}{close}")); return }
    }
    let Some(t) = block.find("</Title>").map(|i| i + "</Title>".len()) else { return };
    let nl = if block.contains("\r\n") { "\r\n" } else { "\n" };
    let indent = block.find("<Title>").map(|i| block[..i].rsplit('\n').next().unwrap_or("").to_string()).unwrap_or_default();
    block.insert_str(t, &format!("{nl}{indent}{open}{value}{close}"));
}

/// Only a file that looks as we know it is ever written.
fn known(xml: &str) -> bool {
    let p = profiles(xml);
    xml.contains("<Settings") && xml.trim_end().ends_with("</Settings>") && xml.contains("</GameProfiles>")
        && p.first().is_some_and(|&(s, e)| ["<Title>", "<AutoScale>", "<ScalingType>", "<FrameGeneration>"].iter().all(|t| xml[s..e].contains(t)))
}

/// A profile of the person's own (not ours) whose filter covers one of these programs: true when it
/// scales by itself. None: they have none, so ours may be added.
pub fn own_profile(xml: &str, programs: &[PathBuf]) -> Option<bool> {
    let names: Vec<(String, String)> = programs.iter().map(|p| (p.to_string_lossy().replace('/', "\\").to_lowercase(), p.file_name().unwrap_or_default().to_string_lossy().to_lowercase())).collect();
    profiles(xml).into_iter().find_map(|(s, e)| {
        let block = &xml[s..e];
        if get(block, "Title").is_some_and(|t| t.starts_with(PREFIX)) { return None }
        let filter = get(block, "Filter")?.replace("&amp;", "&").to_lowercase();
        filter.split(';').map(str::trim).filter(|f| !f.is_empty()).any(|f| names.iter().any(|(full, name)| f == full || f == name))
            .then(|| get(block, "AutoScale") == Some("true"))
    })
}

/// Whether our profile for this game exists and scales by itself.
pub fn has_auto(xml: &str, title: &str) -> bool {
    let want = esc(&format!("{PREFIX}{title}"));
    profiles(xml).into_iter().any(|(s, e)| get(&xml[s..e], "Title") == Some(want.as_str()) && get(&xml[s..e], "AutoScale") == Some("true"))
}

/// The file with our profile for this game added or brought up to date. Everything else stays byte for byte.
pub fn with_profile(xml: &str, title: &str, programs: &[PathBuf], plan: Plan) -> Option<String> {
    if !known(xml) || programs.is_empty() { return None }
    let filter = programs.iter().map(|p| p.to_string_lossy().replace('/', "\\")).filter(|p| !p.contains(';')).collect::<Vec<_>>().join(";");
    let name = format!("{PREFIX}{title}");
    let all = profiles(xml);
    let mine = all.iter().copied().find(|&(s, e)| get(&xml[s..e], "Title") == Some(esc(&name).as_str()));
    // a new profile starts as a copy of the person's default one
    let mut block = xml[mine.unwrap_or(all[0]).0..mine.unwrap_or(all[0]).1].to_string();
    set(&mut block, "Title", &name);
    set(&mut block, "Filter", &filter);
    set(&mut block, "AutoScale", "true");
    set(&mut block, "AutoScaleDelay", "5");
    set(&mut block, "ScalingType", if !plan.upscale { "Off" } else if plan.fsr { "FSR" } else { "LS1" });
    set(&mut block, "FrameGeneration", if plan.frames { "LSFG3" } else { "Off" });
    if plan.frames {
        set(&mut block, "LSFG3Mode1", "FIXED");
        set(&mut block, "LSFG3Multiplier", &plan.mult.to_string());
    }
    let mut out = xml.to_string();
    match mine {
        Some((s, e)) => out.replace_range(s..e, &block),
        None => {
            let (s, e) = *all.last()?;
            let nl = if xml.contains("\r\n") { "\r\n" } else { "\n" };
            let indent = xml[..s].rsplit('\n').next().unwrap_or("").to_string();
            out.insert_str(e, &format!("{nl}{indent}{block}"));
        }
    }
    Some(out)
}

/// The file without any of our profiles: as the person had it, with their own later changes kept.
pub fn without_ours(xml: &str) -> String {
    let mut out = xml.to_string();
    for (s, e) in profiles(xml).into_iter().rev() {
        if get(&xml[s..e], "Title").is_some_and(|t| t.starts_with(PREFIX)) {
            let from = out[..s].trim_end_matches([' ', '\t', '\r', '\n']).len();
            out.replace_range(from..e, "");
        }
    }
    out
}

/// Keeps a copy (the first one, from before any change of ours, is never overwritten), then replaces the file.
fn write(file: &Path, old: &str, new: &str) -> std::io::Result<()> {
    if old == new { return Ok(()) }
    let backup = file.with_file_name(BACKUP);
    if !backup.exists() { std::fs::write(&backup, old)? }
    let tmp = file.with_file_name("Settings.xml.obsydyn-new");
    std::fs::write(&tmp, new)?;
    std::fs::rename(&tmp, file)
}

/// The file without our profiles of other games for the same program (two games of one emulator): Lossless Scaling
/// would use the first one it finds.
fn without_rivals(xml: &str, title: &str, programs: &[PathBuf]) -> String {
    let mine = esc(&format!("{PREFIX}{title}"));
    let paths: Vec<String> = programs.iter().map(|p| p.to_string_lossy().replace('/', "\\").to_lowercase()).collect();
    let mut out = xml.to_string();
    for (s, e) in profiles(xml).into_iter().rev() {
        let b = &xml[s..e];
        if !get(b, "Title").is_some_and(|t| t.starts_with(PREFIX) && t != mine) { continue }
        let filter = get(b, "Filter").unwrap_or("").replace("&amp;", "&").to_lowercase();
        if filter.split(';').any(|f| paths.iter().any(|p| p == f.trim())) {
            let from = out[..s].trim_end_matches([' ', '\t', '\r', '\n']).len();
            out.replace_range(from..e, "");
        }
    }
    out
}

/// Adds or updates the game's profile. Call only while Lossless Scaling is closed.
pub fn save_profile(file: &Path, title: &str, programs: &[PathBuf], plan: Plan) -> bool {
    let Ok(old) = std::fs::read_to_string(file) else { return false };
    if own_profile(&old, programs).is_some() { return false }
    with_profile(&without_rivals(&old, title, programs), title, programs, plan).is_some_and(|new| write(file, &old, &new).is_ok())
}

/// Takes our profiles out again. Call only while Lossless Scaling is closed.
pub fn remove_ours(file: &Path) -> std::io::Result<()> {
    let old = std::fs::read_to_string(file)?;
    if !known(&old) {
        // a file we cannot read safely stays as it is: putting the old copy back would lose the person's later changes
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "Lossless Scaling's settings look different"));
    }
    write(file, &old, &without_ours(&old))
}

/// Our profile for this game stays, but no longer scales by itself. Call only while it is closed.
pub fn stop_auto(file: &Path, title: &str) {
    let Ok(old) = std::fs::read_to_string(file) else { return };
    if !known(&old) { return }
    let want = esc(&format!("{PREFIX}{title}"));
    let Some((s, e)) = profiles(&old).into_iter().find(|&(s, e)| get(&old[s..e], "Title") == Some(want.as_str())) else { return };
    let mut block = old[s..e].to_string();
    set(&mut block, "AutoScale", "false");
    let mut new = old.clone();
    new.replace_range(s..e, &block);
    let _ = write(file, &old, &new);
}

/// Lossless Scaling's shortcut as virtual key codes, modifiers first. None for a key we do not know.
pub fn hotkey(xml: &str) -> Option<Vec<u16>> {
    let key = get(xml, "Hotkey")?.trim();
    let number = |prefix: &str| key.strip_prefix(prefix).and_then(|n| n.parse::<u16>().ok());
    let code = match key.as_bytes() {
        [c] if c.is_ascii_uppercase() => *c as u16,
        _ => if let Some(n @ 0..=9) = number("NumPad") { 0x60 + n }
            else if let Some(n @ 1..=24) = number("F") { 0x6F + n }
            else if let Some(n @ 0..=9) = number("D") { 0x30 + n }
            else { return None },
    };
    let mut out = Vec::new();
    for m in get(xml, "HotkeyModifierKeys").unwrap_or("").split([' ', ',']).filter(|m| !m.is_empty()) {
        out.push(match m { "Control" => 0x11, "Alt" => 0x12, "Shift" => 0x10, "Windows" => 0x5B, "None" => continue, _ => return None });
    }
    out.push(code);
    Some(out)
}

/// Lossless Scaling's settings file on this PC.
pub fn settings_file() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA").map(|d| PathBuf::from(d).join("Lossless Scaling").join("Settings.xml")).filter(|p| p.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    const XML: &str = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\r\n<Settings>\r\n  <Hotkey>S</Hotkey>\r\n  <HotkeyModifierKeys>Alt Control</HotkeyModifierKeys>\r\n  <GameProfiles>\r\n    <Profile>\r\n      <Title>Standard</Title>\r\n      <AutoScale>false</AutoScale>\r\n      <AutoScaleDelay>0</AutoScaleDelay>\r\n      <ScalingType>FSR</ScalingType>\r\n      <LSFG3Mode1>ADAPTIVE</LSFG3Mode1>\r\n      <LSFG3Multiplier>2</LSFG3Multiplier>\r\n      <SomethingNew>7</SomethingNew>\r\n      <FrameGeneration>Off</FrameGeneration>\r\n    </Profile>\r\n    <Profile>\r\n      <Title>Mine</Title>\r\n      <Filter>other.exe</Filter>\r\n      <AutoScale>true</AutoScale>\r\n    </Profile>\r\n  </GameProfiles>\r\n</Settings>";
    const PLAN: Plan = Plan { upscale: false, frames: true, mult: 3, fsr: false };

    #[test]
    fn decides_what_a_game_gets() {
        assert_eq!(plan("off", "", "frame", "", ""), None);
        assert_eq!(plan("lossless", "off", "frame", "", ""), None);
        assert_eq!(plan("lossless", "", "frame", "3", "LS1"), Some(PLAN));
        assert_eq!(plan("dlss", "both", "frame", "", "FSR"), Some(Plan { upscale: true, frames: true, mult: 2, fsr: true }));
        assert!(lsfg_env(Plan { frames: false, ..PLAN }).is_empty());
        assert_eq!(lsfg_env(PLAN)[1].1, "3");
    }

    #[test]
    fn adds_updates_and_removes_only_our_profile() {
        let programs = [PathBuf::from("C:/Games/A & B/Game.exe")];
        let one = with_profile(XML, "A & B", &programs, PLAN).unwrap();
        assert!(one.contains("<Title>Obsydyn: A &amp; B</Title>\r\n      <Filter>C:\\Games\\A &amp; B\\Game.exe</Filter>"));
        assert!(one.contains("<LSFG3Multiplier>3</LSFG3Multiplier>") && one.contains("<ScalingType>Off</ScalingType>") && one.contains("<LSFG3Mode1>FIXED</LSFG3Mode1>"));
        assert_eq!(one.matches("<SomethingNew>7</SomethingNew>").count(), 2);
        assert!(has_auto(&one, "A & B") && !has_auto(XML, "A & B"));
        let two = with_profile(&one, "A & B", &programs, Plan { mult: 2, ..PLAN }).unwrap();
        assert_eq!(profiles(&two).len(), 3);
        assert_eq!(without_ours(&two), XML);
        assert_eq!(with_profile("<Settings></Settings>", "x", &programs, PLAN), None);
    }

    #[test]
    fn the_persons_own_profile_wins_and_a_copy_is_kept() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("Settings.xml");
        std::fs::write(&f, XML).unwrap();
        assert_eq!(own_profile(XML, &[PathBuf::from("D:/x/other.exe")]), Some(true));
        assert!(!save_profile(&f, "Other", &[PathBuf::from("D:/x/other.exe")], PLAN));
        assert!(!d.path().join(BACKUP).exists());
        assert!(save_profile(&f, "Game", &[PathBuf::from("D:/x/game.exe")], PLAN));
        assert!(save_profile(&f, "Two", &[PathBuf::from("D:/y/two.exe")], PLAN));
        assert_eq!(std::fs::read_to_string(d.path().join(BACKUP)).unwrap(), XML);
        stop_auto(&f, "Game");
        let now = std::fs::read_to_string(&f).unwrap();
        assert!(!has_auto(&now, "Game") && has_auto(&now, "Two"));
        remove_ours(&f).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), XML);
        assert_eq!(std::fs::read_to_string(d.path().join(BACKUP)).unwrap(), XML, "the first copy stays");
    }

    #[test]
    fn two_games_of_one_program_do_not_compete() {
        let p = [PathBuf::from("C:/Emu/emu.exe")];
        let one = with_profile(XML, "One", &p, Plan { frames: true, upscale: false, fsr: false, mult: 2 }).unwrap();
        let two = with_profile(&without_rivals(&one, "Two", &p), "Two", &p, Plan { frames: true, upscale: false, fsr: false, mult: 3 }).unwrap();
        assert!(!has_auto(&two, "One") && has_auto(&two, "Two"));
        assert_eq!(without_ours(&two), XML, "nothing else changed");
        assert_eq!(without_rivals(&one, "Two", &[PathBuf::from("C:/Else/x.exe")]), one);
    }

    #[test]
    fn an_unknown_file_is_left_alone() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("Settings.xml");
        std::fs::write(&f, "<Settings>new kind</Settings>").unwrap();
        std::fs::write(d.path().join(BACKUP), XML).unwrap();
        assert!(remove_ours(&f).is_err());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "<Settings>new kind</Settings>");
    }

    #[test]
    fn reads_the_shortcut() {
        assert_eq!(hotkey(XML), Some(vec![0x12, 0x11, b'S' as u16]));
        assert_eq!(hotkey("<Hotkey>F10</Hotkey>"), Some(vec![0x79]));
        assert_eq!(hotkey("<Hotkey>OemTilde</Hotkey>"), None);
    }

    #[test]
    fn finds_the_games_programs_not_its_helpers() {
        let d = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(d.path().join("G/Binaries/Win64")).unwrap();
        for (f, n) in [("GameLauncher.exe", 9), ("start.exe", 2), ("G/Binaries/Win64/G-Win64-Shipping.exe", 50), ("UnityCrashHandler64.exe", 9)] { std::fs::write(d.path().join(f), vec![0u8; n]).unwrap(); }
        let p = programs(d.path(), Path::new("explorer.exe"));
        assert_eq!(p.iter().map(|p| p.file_name().unwrap().to_string_lossy().to_string()).collect::<Vec<_>>(), ["G-Win64-Shipping.exe", "start.exe"]);
    }

    /// On a copy of a real file: OBSYDYN_LS_COPY=<copy> cargo test --lib -- --ignored real_file
    #[test]
    #[ignore = "needs a copy of a real Settings.xml"]
    fn real_file_copy() {
        let f = PathBuf::from(std::env::var("OBSYDYN_LS_COPY").unwrap());
        let before = std::fs::read_to_string(&f).unwrap();
        assert!(save_profile(&f, "Test", &[PathBuf::from("D:/x/game.exe")], PLAN), "not a file we know");
        assert!(has_auto(&std::fs::read_to_string(&f).unwrap(), "Test"));
        remove_ours(&f).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), before);
    }
}
