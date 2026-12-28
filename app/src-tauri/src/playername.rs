//! Player name: the name a single-player game shows is the active Obsydyn profile's name, set before
//! the game starts, where the program has an official, documented setting for it.
//!
//! - Emulators (verified in each project's own source, see docs/research/player-name.md): RetroArch
//!   (`netplay_nickname`), PPSSPP (`[SystemParam] NickName`), RPCS3 (`localusername`), Ryujinx
//!   (`Profiles.json`), melonDS (`Firmware.Username`) and GZDoom (`name` in `[<game>.Player]`).
//! - A Windows program on Linux keeps its files inside its Proton/Wine prefix: they are looked for
//!   there, never among the Linux files.
//! - DRM-free games: `data/playername.json` names a settings file, key and length per game.
//! - Account games (Steam, Epic, Xbox, Ubisoft): the account decides. Nothing is written.
//! - Cracked or Steam-emulator folders are never touched, and show nothing.
//!
//! Every file is copied to `<file>.obsydyn-original` before the first change, only the changed
//! line is edited (all other bytes stay as they were), and nothing is written while the emulator runs.

use crate::{err, App, Shared};
use obsydyn_core::run::LaunchSpec;
use obsydyn_core::{GameId, Source};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

// ---- the name ----

/// The profile name as a game may show it: no control characters, trimmed, at most `max` characters.
pub fn clean(name: &str, max: usize) -> String {
    let s: String = name.chars().filter(|c| !c.is_control()).collect();
    s.trim().chars().take(max).collect::<String>().trim().to_string()
}

/// RPCS3 only accepts letters, digits, `_` and `-`, 3 to 16 characters. Anything else becomes `_`.
pub fn rpcs3_name(name: &str) -> Option<String> {
    let s: String = clean(name, 64).chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' }).take(16).collect();
    if s.chars().count() >= 3 { Some(s) } else { None }
}

// ---- editing text without disturbing the rest ----

fn eol_of(text: &str) -> &'static str { if text.contains("\r\n") { "\r\n" } else { "\n" } }

/// Splits a line into its text and its line ending.
fn split_eol(line: &str) -> (&str, &str) {
    if let Some(t) = line.strip_suffix("\r\n") { (t, "\r\n") } else if let Some(t) = line.strip_suffix('\n') { (t, "\n") } else { (line, "") }
}

/// Sets `key<sep>value` in `[section]` (section "" is the top of the file). Only that line changes: its key
/// and spacing stay, and so does every other byte. A missing key is added at the end of its section, a
/// missing section at the end of the file. `quote` writes the value in double quotes (quotes inside the
/// value are dropped). Keys match without regard to case.
pub fn ini_set(text: &str, section: &str, key: &str, sep: char, value: &str, quote: bool) -> String {
    let value: String = value.chars().filter(|c| *c != '"' && *c != '\\').collect();
    let val = if quote { format!("\"{value}\"") } else { value };
    let lines: Vec<&str> = text.split_inclusive('\n').collect();
    let mut out = String::with_capacity(text.len() + 32);
    let mut in_target = section.is_empty();
    let mut last_in_section: Option<usize> = None;
    let mut found = false;
    for (i, raw) in lines.iter().enumerate() {
        let (body, eol) = split_eol(raw);
        let t = body.trim();
        if t.starts_with('[') && t.ends_with(']') {
            in_target = t[1..t.len() - 1].trim().eq_ignore_ascii_case(section);
            if in_target { last_in_section = Some(i) }
            out.push_str(raw);
            continue;
        }
        if in_target && !found {
            if !t.is_empty() && !t.starts_with('#') && !t.starts_with(';') { last_in_section = Some(i) }
            if let Some(p) = body.find(sep) {
                if body[..p].trim().eq_ignore_ascii_case(key) {
                    let rest = &body[p + sep.len_utf8()..];
                    let pad = rest.len() - rest.trim_start().len();
                    out.push_str(&body[..p + sep.len_utf8() + pad]);
                    out.push_str(&val);
                    out.push_str(eol);
                    found = true;
                    continue;
                }
            }
        } else if in_target && !t.is_empty() && !t.starts_with('#') && !t.starts_with(';') { last_in_section = Some(i) }
        out.push_str(raw);
    }
    if found { return out }
    let eol = eol_of(text);
    let new = if sep == '=' { format!("{key} = {val}") } else { format!("{key}{sep}{val}") };
    if section.is_empty() {
        // top of the file (before any section)
        let first_section = lines.iter().position(|l| { let t = l.trim(); t.starts_with('[') && t.ends_with(']') });
        let at = match first_section { Some(i) => i, None => lines.len() };
        let mut o = String::new();
        for l in &lines[..at] { o.push_str(l) }
        if !o.is_empty() && !o.ends_with('\n') { o.push_str(eol) }
        o.push_str(&new);
        o.push_str(eol);
        for l in &lines[at..] { o.push_str(l) }
        return o;
    }
    match last_in_section {
        Some(idx) => {
            let mut o = String::new();
            for (i, l) in lines.iter().enumerate() {
                o.push_str(l);
                if i == idx {
                    if !l.ends_with('\n') { o.push_str(eol) }
                    o.push_str(&new);
                    o.push_str(eol);
                }
            }
            o
        }
        None => {
            let mut o = text.to_string();
            if !o.is_empty() && !o.ends_with('\n') { o.push_str(eol) }
            o.push_str(&format!("[{section}]{eol}{new}{eol}"));
            o
        }
    }
}

/// The value of `key` in `[section]`, quotes removed.
pub fn ini_get(text: &str, section: &str, key: &str, sep: char) -> Option<String> {
    let mut in_target = section.is_empty();
    for raw in text.lines() {
        let t = raw.trim();
        if t.starts_with('[') && t.ends_with(']') { in_target = t[1..t.len() - 1].trim().eq_ignore_ascii_case(section); continue }
        if !in_target { continue }
        if let Some((k, v)) = t.split_once(sep) { if k.trim().eq_ignore_ascii_case(key) { return Some(v.trim().trim_matches('"').to_string()) } }
    }
    None
}

fn norm_key(k: &str) -> String { k.chars().filter(|c| *c != '_' && *c != '-').flat_map(char::to_lowercase).collect() }

/// The byte range (inside the quotes) of the `name` value of every profile in Ryujinx's `Profiles.json`
/// (root object, a list, then the profile objects), in file order. Key names match without case or `_`.
fn profile_name_spans(text: &str) -> Vec<(usize, usize)> {
    let b = text.as_bytes();
    let mut out = Vec::new();
    let mut stack: Vec<u8> = Vec::new();
    let mut i = 0;
    let mut last_key: Option<String> = None;
    while i < b.len() {
        match b[i] {
            b'{' | b'[' => { stack.push(b[i]); last_key = None; i += 1 }
            b'}' | b']' => { stack.pop(); last_key = None; i += 1 }
            b',' => { last_key = None; i += 1 }
            b'"' => {
                let start = i + 1;
                let mut j = start;
                while j < b.len() && b[j] != b'"' { if b[j] == b'\\' { j += 1 } j += 1 }
                let end = j.min(b.len());
                let s = &text[start..end];
                let mut k = end + 1;
                while k < b.len() && (b[k] as char).is_whitespace() { k += 1 }
                if k < b.len() && b[k] == b':' { last_key = Some(norm_key(s)) }
                else if stack.len() == 3 && stack[2] == b'{' && last_key.as_deref() == Some("name") { out.push((start, end)); last_key = None }
                i = end + 1;
            }
            _ => i += 1,
        }
    }
    out
}

/// Sets the name of the profile Ryujinx opened last (else the first) in `Profiles.json` text. None when the
/// file is not in the expected shape; the same text when the name is already set.
pub fn ryujinx_set(text: &str, name: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let obj = v.as_object()?;
    let get = |o: &serde_json::Map<String, serde_json::Value>, k: &str| o.iter().find(|(x, _)| norm_key(x) == k).map(|(_, v)| v.clone());
    let list = get(obj, "profiles")?;
    let list = list.as_array()?;
    let last = get(obj, "lastopened").and_then(|l| l.as_str().map(|s| s.replace('-', "").to_lowercase()));
    let idx = last.and_then(|l| list.iter().position(|p| p.as_object().and_then(|o| get(o, "userid")).and_then(|u| u.as_str().map(|s| s.replace('-', "").to_lowercase())) == Some(l.clone()))).unwrap_or(0);
    let spans = profile_name_spans(text);
    if spans.len() != list.len() { return None }
    let (s, e) = *spans.get(idx)?;
    let esc = serde_json::to_string(name).ok()?;
    let esc = &esc[1..esc.len() - 1];
    if &text[s..e] == esc { return Some(text.to_string()) }
    Some(format!("{}{}{}", &text[..s], esc, &text[e..]))
}

// ---- files with a backup ----

pub fn backup_of(p: &Path) -> PathBuf { crate::configs::backup_of(p) }

/// Writes `new` over `file` (when different), keeping the original once. Whether anything changed.
pub fn write_kept(file: &Path, old: &str, new: &str) -> Result<bool, String> {
    if old == new { return Ok(false) }
    let bak = backup_of(file);
    if !bak.exists() { std::fs::copy(file, &bak).map_err(|e| format!("Could not back up the original: {e}"))?; }
    std::fs::write(file, new.as_bytes()).map_err(|e| e.to_string())?;
    Ok(true)
}

fn read_text(file: &Path) -> Result<String, String> {
    String::from_utf8(std::fs::read(file).map_err(|e| e.to_string())?).map_err(|_| "The file is not plain text".to_string())
}

/// Puts a file back as it was before Obsydyn changed the name.
pub fn restore_file(file: &Path) -> Result<(), String> {
    let bak = backup_of(file);
    if !bak.is_file() { return Err("There is no original to restore".into()) }
    std::fs::copy(&bak, file).map_err(|e| e.to_string())?;
    std::fs::remove_file(&bak).map_err(|e| e.to_string())
}

// ---- emulators ----

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Emu { RetroArch, Ppsspp, Rpcs3, Ryujinx, MelonDs, GzDoom }

impl Emu {
    pub fn label(self) -> &'static str {
        match self { Emu::RetroArch => "RetroArch", Emu::Ppsspp => "PPSSPP", Emu::Rpcs3 => "RPCS3", Emu::Ryujinx => "Ryujinx", Emu::MelonDs => "melonDS", Emu::GzDoom => "GZDoom" }
    }
    /// How many characters the system the emulator imitates keeps.
    pub fn max(self) -> usize {
        match self { Emu::RetroArch => 32, Emu::Ppsspp => 20, Emu::Rpcs3 => 16, Emu::Ryujinx => 10, Emu::MelonDs => 10, Emu::GzDoom => 15 }
    }
}

/// Which emulator a program is, by its file name.
pub fn emulator_of(program: &Path) -> Option<Emu> {
    let n = program.file_stem()?.to_string_lossy().to_lowercase();
    if n.starts_with("retroarch") { Some(Emu::RetroArch) }
    else if n.starts_with("ppsspp") { Some(Emu::Ppsspp) }
    else if n.starts_with("rpcs3") { Some(Emu::Rpcs3) }
    else if n.starts_with("ryujinx") { Some(Emu::Ryujinx) }
    else if n.starts_with("melonds") { Some(Emu::MelonDs) }
    else if n == "gzdoom" { Some(Emu::GzDoom) }
    else { None }
}

/// The emulator's file that holds the name: beside the program (portable) or in the usual place.
pub fn locate(emu: Emu, program: Option<&Path>) -> Option<PathBuf> { locate_in(emu, program, None) }

/// `prefix_user`: the Windows user folder inside the game's Proton/Wine prefix, for a Windows program
/// on Linux. Then the files are looked for beside the program and inside that folder.
pub fn locate_in(emu: Emu, program: Option<&Path>, prefix_user: Option<&Path>) -> Option<PathBuf> {
    let dir = program.and_then(|p| p.parent()).map(|p| p.to_path_buf());
    let home = prefix_user.map(Path::to_path_buf).unwrap_or_else(crate::sources::home);
    let appdata = match prefix_user { Some(u) => Some(u.join("AppData/Roaming")), None => std::env::var_os("APPDATA").map(PathBuf::from) };
    let mut c: Vec<PathBuf> = Vec::new();
    match emu {
        Emu::RetroArch if prefix_user.is_none() => return crate::buttons::retroarch_file(program),
        Emu::RetroArch => {
            if let Some(d) = &dir { c.push(d.join("retroarch.cfg")) }
            if let Some(a) = &appdata { c.push(a.join("RetroArch/retroarch.cfg")) }
        }
        Emu::GzDoom => {
            if let Some(d) = &dir { c.push(d.join("gzdoom_portable.ini")) }
            c.push(home.join("Documents/My Games/GZDoom/gzdoom.ini"));
            c.push(home.join(".config/gzdoom/gzdoom.ini"));
            c.push(home.join(".var/app/org.zdoom.GZDoom/.config/gzdoom/gzdoom.ini"));
        }
        Emu::Ppsspp => {
            if let Some(d) = &dir { c.push(d.join("memstick/PSP/SYSTEM/ppsspp.ini")) }
            c.push(home.join("Documents/PPSSPP/PSP/SYSTEM/ppsspp.ini"));
            c.push(home.join(".config/ppsspp/PSP/SYSTEM/ppsspp.ini"));
            c.push(home.join(".var/app/org.ppsspp.PPSSPP/config/ppsspp/PSP/SYSTEM/ppsspp.ini"));
        }
        Emu::Rpcs3 => {
            let mut bases: Vec<PathBuf> = Vec::new();
            if let Some(d) = &dir { bases.push(d.join("dev_hdd0/home")) }
            bases.push(home.join(".config/rpcs3/dev_hdd0/home"));
            bases.push(home.join(".var/app/net.rpcs3.RPCS3/config/rpcs3/dev_hdd0/home"));
            for b in bases {
                if !b.is_dir() { continue }
                // the user that was active last (config/active_user.yml), else the first account
                let active = b.parent().and_then(|h| h.parent()).map(|r| r.join("config/active_user.yml")).and_then(|f| std::fs::read_to_string(f).ok())
                    .and_then(|t| t.split(|c: char| !c.is_ascii_digit()).find(|s| s.len() == 8).map(String::from));
                let id = active.filter(|a| b.join(a).is_dir()).unwrap_or_else(|| "00000001".into());
                c.push(b.join(id).join("localusername"));
            }
        }
        Emu::Ryujinx => {
            if let Some(d) = &dir { c.push(d.join("portable/system/Profiles.json")) }
            if let Some(a) = &appdata { c.push(a.join("Ryujinx/system/Profiles.json")) }
            c.push(home.join(".config/Ryujinx/system/Profiles.json"));
        }
        Emu::MelonDs => {
            if let Some(d) = &dir { c.push(d.join("melonDS.toml")) }
            if let Some(a) = &appdata { c.push(a.join("melonDS/melonDS.toml")) }
            c.push(home.join(".config/melonDS/melonDS.toml"));
        }
    }
    c.into_iter().find(|p| p.is_file())
}

/// What the file would hold with `name` set, or why it stays as it is.
pub fn emulator_text(emu: Emu, old: &str, name: &str) -> Result<String, String> {
    let n = clean(name, emu.max());
    if n.is_empty() { return Err("The profile has no name".into()) }
    match emu {
        Emu::RetroArch => Ok(ini_set(old, "", "netplay_nickname", '=', &n, true)),
        Emu::Ppsspp => Ok(ini_set(old, "SystemParam", "NickName", '=', &n, false)),
        Emu::Rpcs3 => {
            let r = rpcs3_name(name).ok_or("RPCS3 needs a name of at least 3 letters, digits, _ or -")?;
            Ok(if old.ends_with('\n') { format!("{r}\n") } else { r })
        }
        Emu::Ryujinx => ryujinx_set(old, &n).ok_or_else(|| "Ryujinx's profile file has a shape Obsydyn does not know".to_string()),
        Emu::MelonDs => {
            // the firmware name only counts when melonDS is set to override the firmware's settings
            let sec = "Instance0.Firmware";
            if ini_get(old, sec, "OverrideSettings", '=').as_deref() != Some("true") { return Err("melonDS uses the firmware's own name until \"Override firmware settings\" is on".into()) }
            Ok(ini_set(old, sec, "Username", '=', &n, true))
        }
        Emu::GzDoom => {
            // one section per game the engine has run; only those that are there are changed
            let mut text = old.to_string();
            let mut found = false;
            for game in ["Doom", "Heretic", "Hexen", "Strife", "Chex"] {
                let sec = format!("{game}.Player");
                if old.lines().any(|l| l.trim().eq_ignore_ascii_case(&format!("[{sec}]"))) { text = ini_set(&text, &sec, "name", '=', &n, false); found = true }
            }
            if found { Ok(text) } else { Err("GZDoom has no player section yet. Start a game in it once".to_string()) }
        }
    }
}

/// Whether a program with this file name runs now.
pub fn process_running(exe_name: &str) -> bool {
    obsydyn_core::host::program_running(&[exe_name])
}

/// Writes the name into the emulator's file. Whether anything changed.
pub fn apply_emulator(emu: Emu, file: &Path, name: &str, running: bool) -> Result<bool, String> {
    if running { return Err(format!("{} is running, so its name was left alone", emu.label())) }
    let old = read_text(file)?;
    let new = emulator_text(emu, &old, name)?;
    write_kept(file, &old, &new)
}

// ---- the database for DRM-free games ----

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Entry {
    #[serde(default)]
    pub store: String,
    #[serde(default)]
    pub ids: Vec<String>,
    pub title: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    /// candidate settings files; the first that exists is used
    pub files: Vec<String>,
    #[serde(default)]
    pub section: String,
    pub key: String,
    /// "=" or ":"
    #[serde(default)]
    pub separator: String,
    #[serde(default)]
    pub quote: bool,
    pub max: usize,
    #[serde(default)]
    pub anticheat: Option<bool>,
    #[serde(default)]
    pub online: Option<bool>,
    #[serde(default)]
    pub source: String,
}

#[derive(Deserialize, Default, Debug)]
pub struct Db { #[serde(default)] pub games: Vec<Entry> }

pub fn parse(text: &str) -> Db { serde_json::from_str(text).unwrap_or_default() }

pub fn db() -> &'static Db {
    static DB: OnceLock<Db> = OnceLock::new();
    DB.get_or_init(|| parse(include_str!("../data/playername.json")))
}

pub fn lookup<'a>(db: &'a Db, w: &crate::buttons::Who) -> Option<&'a Entry> {
    let local = w.game_id.split_once(':').map(|x| x.1).unwrap_or(w.game_id);
    if let Some(e) = db.games.iter().find(|e| !e.ids.is_empty() && (e.store.is_empty() || e.store == w.store) && e.ids.iter().any(|i| w.native_id == Some(i.as_str()) || local == i)) { return Some(e) }
    let t = crate::buttons::norm(w.title);
    if t.len() < 3 { return None }
    db.games.iter().find(|e| crate::buttons::norm(&e.title) == t || e.aliases.iter().any(|a| crate::buttons::norm(a) == t))
}

pub fn entry_file(e: &Entry, program: Option<&Path>, prefix_user: Option<&Path>) -> Option<PathBuf> {
    e.files.iter().filter_map(|f| match prefix_user {
        None => Some(crate::buttons::expand_in(f, program)),
        // inside the prefix: the Windows places only, never a file of the Linux system
        Some(_) if f.starts_with("{program_dir}") => Some(crate::buttons::expand_in(f, program)),
        Some(u) => f.strip_prefix("%APPDATA%/").map(|r| u.join("AppData/Roaming").join(r))
            .or_else(|| f.strip_prefix("%LOCALAPPDATA%/").map(|r| u.join("AppData/Local").join(r)))
            .or_else(|| f.strip_prefix("%USERPROFILE%/").map(|r| u.join(r))),
    }).find(|p| p.is_file())
}

// ---- a Windows program on Linux ----

/// The Windows user folder inside a Proton or Wine prefix (umu: `drive_c` in it, Proton: `pfx/drive_c`).
pub fn prefix_user(prefix: &Path) -> Option<PathBuf> {
    for users in [prefix.join("pfx/drive_c/users"), prefix.join("drive_c/users")] {
        let steam = users.join("steamuser");
        if steam.is_dir() { return Some(steam) }
        let other = std::fs::read_dir(&users).ok().and_then(|d| d.flatten().map(|e| e.path()).find(|p| p.is_dir() && p.file_name().is_some_and(|n| n != "Public")));
        if other.is_some() { return other }
    }
    None
}

/// What really runs in a start through umu, Proton or Wine: the program and its prefix.
pub fn inside_wine(spec: &LaunchSpec) -> Option<(PathBuf, PathBuf)> {
    let tool = spec.program.file_name()?.to_string_lossy().to_string();
    if !["umu-run", "proton", "wine"].contains(&tool.as_str()) { return None }
    let prefix = spec.env.iter().find(|(k, _)| k == "WINEPREFIX" || k == "STEAM_COMPAT_DATA_PATH").map(|(_, v)| PathBuf::from(v))?;
    let program = spec.args.iter().find(|a| a.to_lowercase().ends_with(".exe")).map(PathBuf::from)?;
    Some((program, prefix))
}

/// Why nothing is written for a database game: anti-cheat, online play or an unknown status.
pub fn entry_refusal(e: &Entry, folder: Option<&Path>) -> Option<String> {
    if e.anticheat != Some(false) { return Some("Obsydyn does not know that this game is free of anti-cheat.".into()) }
    if e.online == Some(true) { return Some("This game is online. Obsydyn leaves its name alone.".into()) }
    if let Some(f) = folder.and_then(crate::filepatch::anticheat_found) { return Some(format!("This game has anti-cheat ({f}). Obsydyn leaves its name alone.")) }
    None
}

pub fn entry_text(e: &Entry, old: &str, name: &str) -> String {
    let sep = e.separator.chars().next().unwrap_or('=');
    ini_set(old, &e.section, &e.key, sep, &clean(name, e.max), e.quote)
}

// ---- cracks and Steam emulators: never touched ----

/// Files and folders of cracks and Steam emulators. One in a game's folder means: show nothing, write nothing.
pub fn crack_name(name: &str) -> bool {
    let n = name.to_lowercase();
    ["steam_emu.ini", "steam_settings", "account_name.txt", "smartsteamemu", "ali213.ini", "codex.ini", "rune.ini", "cream_api.ini", "steamconfig.ini", "goldberg", "local_save.txt", "user_steam_id.txt"].iter().any(|w| n == *w || n.contains(w))
        || n.ends_with(".cdx") || n.ends_with(".rld")
}

pub fn crack_found(folder: &Path) -> Option<String> {
    fn look(dir: &Path, depth: usize) -> Option<String> {
        for e in std::fs::read_dir(dir).ok()?.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if crack_name(&name) { return Some(name) }
            if depth > 0 && e.path().is_dir() { if let Some(f) = look(&e.path(), depth - 1) { return Some(f) } }
        }
        None
    }
    look(folder, 2)
}

// ---- deciding what applies to a game ----

/// "emulator", "config", "account" or "none".
pub fn account_store(s: Source) -> Option<&'static str> {
    match s { Source::Steam => Some("Steam"), Source::Epic => Some("Epic Games"), Source::Xbox => Some("Xbox"), Source::Ubisoft => Some("Ubisoft Connect"), _ => None }
}

fn setting(a: &App, profile: Option<i64>, k: &str) -> String {
    a.store.get_setting(profile.map(obsydyn_core::ProfileId).as_ref(), k).ok().flatten().unwrap_or_default()
}

/// The name for this game: the player's own name for it (`pname:<game>`), else their in-game name for
/// every game (`pname`), else the profile name.
pub fn name_for(a: &App, profile: i64, game: &str) -> Option<String> {
    let nick = setting(a, Some(profile), &format!("pname:{game}"));
    if !nick.trim().is_empty() { return Some(nick.trim().to_string()) }
    let all = setting(a, Some(profile), "pname");
    if !all.trim().is_empty() { return Some(all.trim().to_string()) }
    profile_name(a, profile)
}

pub fn profile_name(a: &App, profile: i64) -> Option<String> {
    a.store.list_profiles().ok()?.into_iter().find(|p| p.id.as_ref().map(|i| i.0) == Some(profile)).map(|p| p.name).filter(|n| !n.trim().is_empty())
}

enum Way { Emulator(Emu, Option<PathBuf>), Entry(&'static Entry, Option<PathBuf>) }

fn way_for(g: &obsydyn_core::Game, program: Option<&Path>, user: Option<&Path>) -> Option<Way> {
    if let Some(emu) = program.and_then(emulator_of) { return Some(Way::Emulator(emu, locate_in(emu, program, user))) }
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    lookup(db(), &who).map(|e| Way::Entry(e, entry_file(e, program, user)))
}

/// The step before a start: writes the profile's name where the game or emulator keeps it. Never fatal.
pub fn on_launch(a: &App, game: &str, profile: i64, spec: &LaunchSpec) {
    if setting(a, Some(profile), "pname_use") == "false" || setting(a, None, &format!("pname_game:{game}")) == "off" { return }
    let Ok(Some(g)) = a.store.get_game(&GameId(game.to_string())) else { return };
    let folder = crate::game_folder(&g);
    let Some(name) = name_for(a, profile, game) else { return };
    let link = ["explorer.exe", "xdg-open", "steam"].iter().any(|l| spec.program.as_os_str() == *l);
    // through umu, Proton or Wine: the Windows program counts, and the files in its prefix
    let wine = inside_wine(spec);
    // a prefix that is not set up yet has nothing to change; the Linux files are never taken instead
    let user = wine.as_ref().map(|(_, p)| prefix_user(p).unwrap_or_else(|| p.join("not-set-up")));
    let real = match &wine { Some((p, _)) => p.as_path(), None => spec.program.as_path() };
    let program = if link { g.exe.as_deref() } else { Some(real) };
    let exe = real.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    match way_for(&g, program, user.as_deref()) {
        Some(Way::Emulator(emu, Some(file))) => {
            if account_store(g.source).is_some() || folder.as_deref().and_then(crack_found).is_some() { return }
            let running = a.runs.contains_key(game) || process_running(&exe);
            match crate::zurueck::around(a, game, &file, || apply_emulator(emu, &file, &name, running)) { Ok(_) => {}, Err(e) => eprintln!("player name for {}: {e}", g.title) }
        }
        Some(Way::Entry(e, Some(file))) => {
            if account_store(g.source).is_some() || folder.as_deref().and_then(crack_found).is_some() { return }
            if let Some(why) = entry_refusal(e, folder.as_deref()) { eprintln!("player name left alone for {}: {why}", g.title); return }
            if process_running(&exe) { return }
            let res = crate::zurueck::around(a, game, &file, || read_text(&file).and_then(|old| write_kept(&file, &old, &entry_text(e, &old, &name))));
            if let Err(m) = res { eprintln!("player name for {}: {m}", g.title) }
        }
        _ => {}
    }
}

// ---- the game page ----

#[derive(Serialize)]
pub struct NameInfo {
    /// emulator | config | account | none
    pub kind: String,
    /// "Steam", "RetroArch", ...
    pub who: String,
    /// the name that is applied at the next start, if any
    pub name: Option<String>,
    pub sentence: String,
    /// the person's own switch for this game, and for the profile
    pub game_on: bool,
    pub profile_on: bool,
    pub restorable: bool,
    pub steam_edit: bool,
}

fn none_info() -> NameInfo { NameInfo { kind: "none".into(), who: String::new(), name: None, sentence: String::new(), game_on: true, profile_on: true, restorable: false, steam_edit: false } }

pub fn info_for(a: &App, g: &obsydyn_core::Game, profile: i64) -> NameInfo { info_in(a, g, profile, None) }

/// The folder in the game's own prefix, when it is a Windows program on Linux.
fn user_for(g: &obsydyn_core::Game, prefixes: Option<&Path>) -> Option<PathBuf> {
    let windows = !cfg!(windows) && g.exe.as_deref().is_some_and(crate::proton::is_windows_program);
    let prefix = prefixes.map(|p| crate::umu::prefix_dir(p, &g.id.0))?;
    windows.then(|| prefix_user(&prefix).unwrap_or_else(|| prefix.join("not-set-up")))
}

fn info_in(a: &App, g: &obsydyn_core::Game, profile: i64, prefixes: Option<&Path>) -> NameInfo {
    let folder = crate::game_folder(g);
    let game_on = setting(a, None, &format!("pname_game:{}", g.id.0)) != "off";
    let profile_on = setting(a, Some(profile), "pname_use") != "false";
    let mut i = NameInfo { game_on, profile_on, ..none_info() };
    let program = g.exe.as_deref();
    let detected = way_for(g, program, user_for(g, prefixes).as_deref());
    if folder.as_deref().and_then(crack_found).is_some() { return none_info() }
    if let Some(store) = account_store(g.source) {
        i.kind = "account".into();
        i.who = store.into();
        i.steam_edit = g.source == Source::Steam;
        i.sentence = format!("This game shows your {store} name. It comes from your account and cannot be set per game.");
        return i;
    }
    let Some(way) = detected else { return i };
    let name = name_for(a, profile, &g.id.0);
    let on = game_on && profile_on;
    match way {
        Way::Emulator(emu, file) => {
            i.kind = "emulator".into();
            i.who = emu.label().into();
            i.restorable = file.as_deref().map(|f| backup_of(f).is_file()).unwrap_or(false);
            if file.is_none() { i.sentence = format!("Obsydyn could not find {}'s settings file, so the name is left as it is.", emu.label()) }
            else if !on { i.sentence = format!("Obsydyn leaves the name in {} alone.", emu.label()) }
            else if let Some(n) = name {
                let f = file.as_deref().unwrap();
                let shown = match read_text(f).and_then(|t| emulator_text(emu, &t, &n)) { Ok(_) => Some(if emu == Emu::Rpcs3 { rpcs3_name(&n).unwrap_or_default() } else { clean(&n, emu.max()) }), Err(e) => { i.sentence = e; None } };
                if shown.is_some() { i.sentence = format!("Obsydyn sets your profile name in {} before it starts.", emu.label()) }
                i.name = shown.filter(|s| !s.is_empty());
            }
        }
        Way::Entry(e, file) => {
            i.kind = "config".into();
            i.who = e.title.clone();
            i.restorable = file.as_deref().map(|f| backup_of(f).is_file()).unwrap_or(false);
            if let Some(why) = entry_refusal(e, folder.as_deref()) { i.sentence = why }
            else if file.is_none() { i.sentence = "Obsydyn could not find this game's settings file yet. Start the game once.".into() }
            else if !on { i.sentence = "Obsydyn leaves this game's player name alone.".into() }
            else if let Some(n) = name { i.name = Some(clean(&n, e.max)); i.sentence = "Obsydyn sets your profile name in the game's settings file before it starts.".into() }
        }
    }
    i
}

#[tauri::command(async)]
pub fn playername_info(h: tauri::AppHandle, app: Shared, id: String, profile: i64) -> Result<NameInfo, String> {
    let prefixes = tauri::Manager::path(&h).app_data_dir().map_err(err)?.join("prefixes");
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    Ok(info_in(&a, &g, profile, Some(&prefixes)))
}

/// Opens the Steam page where the account name is changed.
#[tauri::command(async)]
pub fn playername_open_steam() -> Result<(), String> { crate::free::open_url("steam://url/SteamIDEditPage") }

/// Puts the emulator's or game's file back as it was before Obsydyn set the name.
#[tauri::command(async)]
pub fn playername_restore(h: tauri::AppHandle, app: Shared, id: String) -> Result<(), String> {
    let prefixes = tauri::Manager::path(&h).app_data_dir().map_err(err)?.join("prefixes");
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    if a.runs.contains_key(&g.id.0) || g.exe.as_deref().and_then(|p| p.file_name()).map(|n| process_running(&n.to_string_lossy())).unwrap_or(false) { return Err("The game is running".into()) }
    let file = match way_for(&g, g.exe.as_deref(), user_for(&g, Some(&prefixes)).as_deref()) { Some(Way::Emulator(_, f)) | Some(Way::Entry(_, f)) => f, None => None };
    restore_file(&file.ok_or("There is no file to restore")?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_cleaned_and_cut_by_characters() {
        assert_eq!(clean("  Player\u{7} ", 10), "Player");
        assert_eq!(clean("Äöüß-Spieler-Zwölf", 6), "Äöüß-S");
        assert_eq!(clean("abc def", 4), "abc");
        assert_eq!(rpcs3_name("Ben ji!").as_deref(), Some("Ben_ji_"));
        assert_eq!(rpcs3_name("A_very_long_player_name").as_deref(), Some("A_very_long_play"));
        assert_eq!(rpcs3_name("Bo"), None);
    }

    #[test]
    fn retroarch_line_changes_and_all_other_bytes_stay() {
        let t = "video_fullscreen = \"true\"\r\nnetplay_nickname = \"\"\r\naudio_volume = \"0.0\"";
        assert_eq!(emulator_text(Emu::RetroArch, t, "Ben").unwrap(), "video_fullscreen = \"true\"\r\nnetplay_nickname = \"Ben\"\r\naudio_volume = \"0.0\"");
        // a missing key is added; a file without a final break keeps none of its own
        assert_eq!(ini_set("a = \"1\"", "", "netplay_nickname", '=', "Ben", true), "a = \"1\"\nnetplay_nickname = \"Ben\"\n");
        // a name with quotes cannot break the file
        assert_eq!(ini_set("x = 1\n", "", "k", '=', "a\"b\\c", true), "x = 1\nk = \"abc\"\n");
        // truncated to the limit
        let long = "N".repeat(50);
        assert!(emulator_text(Emu::RetroArch, "", &long).unwrap().contains(&format!("\"{}\"", "N".repeat(32))));
        // nothing to change: identical text
        assert_eq!(ini_set("netplay_nickname = \"Ben\"\n", "", "netplay_nickname", '=', "Ben", true), "netplay_nickname = \"Ben\"\n");
    }

    #[test]
    fn ppsspp_changes_only_the_systemparam_line() {
        let t = "[General]\nNickName = Wrong\n\n[SystemParam]\nPSPModel = 1\nNickName = PPSSPP\nLanguage = 1\n\n[Network]\nNickName = x\n";
        let r = emulator_text(Emu::Ppsspp, t, "Benjamin the Great, Esq.").unwrap();
        assert_eq!(r, "[General]\nNickName = Wrong\n\n[SystemParam]\nPSPModel = 1\nNickName = Benjamin the Great,\nLanguage = 1\n\n[Network]\nNickName = x\n");
        // the key is added at the end of its section, a missing section at the end of the file
        assert_eq!(ini_set("[SystemParam]\nA = 1\n\n[Z]\nB = 2\n", "SystemParam", "NickName", '=', "Ben", false), "[SystemParam]\nA = 1\nNickName = Ben\n\n[Z]\nB = 2\n");
        assert_eq!(ini_set("[A]\nx=1", "SystemParam", "NickName", '=', "Ben", false), "[A]\nx=1\n[SystemParam]\nNickName = Ben\n");
        // unspaced files stay unspaced
        assert_eq!(ini_set("[S]\nk=old\n", "S", "k", '=', "new", false), "[S]\nk=new\n");
    }

    #[test]
    fn colon_files_like_minecraft_options() {
        assert_eq!(ini_set("a:1\nname:old\nb:2\n", "", "name", ':', "Ben", false), "a:1\nname:Ben\nb:2\n");
        assert_eq!(ini_set("a:1\n", "", "name", ':', "Ben", false), "a:1\nname:Ben\n");
        // a key that only starts the same is left alone
        assert_eq!(ini_set("names:x\n", "", "name", ':', "Ben", false), "names:x\nname:Ben\n");
    }

    #[test]
    fn rpcs3_file_holds_just_the_name() {
        assert_eq!(emulator_text(Emu::Rpcs3, "User", "Ben").unwrap(), "Ben");
        assert_eq!(emulator_text(Emu::Rpcs3, "User\n", "Ben J").unwrap(), "Ben_J\n");
        assert!(emulator_text(Emu::Rpcs3, "User", "Al").is_err());
    }

    #[test]
    fn ryujinx_changes_the_last_opened_profile_only() {
        let t = "{\n  \"Profiles\": [\n    { \"UserId\": \"AAAA\", \"Name\": \"One\", \"Image\": \"x\" },\n    { \"UserId\": \"BBBB\", \"Name\": \"Two\", \"Image\": \"y\" }\n  ],\n  \"LastOpened\": \"BBBB\"\n}\n";
        let r = emulator_text(Emu::Ryujinx, t, "Ben the Brave").unwrap();
        assert_eq!(r, t.replace("\"Two\"", "\"Ben the Br\""));
        // without LastOpened the first profile; the other spelling of the keys works as well
        let u = "{\"profiles\":[{\"user_id\":\"a\",\"name\":\"One\"}],\"last_opened\":\"zzz\"}";
        assert_eq!(emulator_text(Emu::Ryujinx, u, "Ben").unwrap(), u.replace("One", "Ben"));
        // names with quotes stay valid JSON
        let q = ryujinx_set(u, "a\"b").unwrap();
        assert!(serde_json::from_str::<serde_json::Value>(&q).is_ok());
        // a different shape is refused, not guessed
        assert!(emulator_text(Emu::Ryujinx, "{\"x\":1}", "Ben").is_err());
        assert!(emulator_text(Emu::Ryujinx, "nope", "Ben").is_err());
    }

    #[test]
    fn melonds_needs_the_firmware_override() {
        let off = "[Instance0.Firmware]\nOverrideSettings = false\nUsername = \"melonDS\"\n";
        assert!(emulator_text(Emu::MelonDs, off, "Ben").is_err());
        let on = "[Instance0]\nx = 1\n\n[Instance0.Firmware]\nOverrideSettings = true\nUsername = \"melonDS\"\nColor = 0\n";
        assert_eq!(emulator_text(Emu::MelonDs, on, "Benjamin Franklin").unwrap(), on.replace("\"melonDS\"", "\"Benjamin F\""));
    }

    #[test]
    fn files_are_backed_up_once_and_restored() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("retroarch.cfg");
        std::fs::write(&f, "netplay_nickname = \"\"\nx = \"1\"\n").unwrap();
        assert!(!process_running("definitely-not-running-obsydyn.exe"));
        assert!(apply_emulator(Emu::RetroArch, &f, "Ben", false).unwrap());
        assert!(!apply_emulator(Emu::RetroArch, &f, "Ben", false).unwrap());
        assert!(apply_emulator(Emu::RetroArch, &f, "Anna", false).unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "netplay_nickname = \"Anna\"\nx = \"1\"\n");
        assert_eq!(std::fs::read_to_string(backup_of(&f)).unwrap(), "netplay_nickname = \"\"\nx = \"1\"\n");
        restore_file(&f).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "netplay_nickname = \"\"\nx = \"1\"\n");
        assert!(!backup_of(&f).exists());
        assert!(restore_file(&f).is_err());
    }

    #[test]
    fn nothing_is_written_while_the_emulator_runs() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("localusername");
        std::fs::write(&f, "User").unwrap();
        assert!(apply_emulator(Emu::Rpcs3, &f, "Ben", true).is_err());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "User");
        assert!(!backup_of(&f).exists());
    }

    #[test]
    fn emulators_are_known_by_their_program() {
        for (n, e) in [("retroarch.exe", Emu::RetroArch), ("PPSSPPWindows64.exe", Emu::Ppsspp), ("rpcs3.exe", Emu::Rpcs3), ("Ryujinx.exe", Emu::Ryujinx), ("melonDS.exe", Emu::MelonDs)] {
            assert_eq!(emulator_of(Path::new(&format!("C:/x/{n}"))), Some(e), "{n}");
        }
        for n in ["dolphin.exe", "pcsx2-qt.exe", "game.exe", "citra-qt.exe"] { assert_eq!(emulator_of(Path::new(n)), None, "{n}") }
    }

    #[test]
    fn locating_files_beside_a_portable_program() {
        let t = tempfile::tempdir().unwrap();
        let ini = t.path().join("memstick/PSP/SYSTEM/ppsspp.ini");
        std::fs::create_dir_all(ini.parent().unwrap()).unwrap();
        std::fs::write(&ini, "[SystemParam]\n").unwrap();
        assert_eq!(locate(Emu::Ppsspp, Some(&t.path().join("PPSSPPWindows64.exe"))), Some(ini));
        let u = t.path().join("dev_hdd0/home/00000001/localusername");
        std::fs::create_dir_all(u.parent().unwrap()).unwrap();
        std::fs::write(&u, "User").unwrap();
        assert_eq!(locate(Emu::Rpcs3, Some(&t.path().join("rpcs3.exe"))), Some(u));
    }

    #[test]
    fn database_games_use_their_own_file_key_and_limit() {
        assert!(db().games.iter().all(|g| !g.source.is_empty() && g.max > 0 && !g.files.is_empty()));
        let e = Entry { title: "T".into(), files: vec!["x".into()], section: "Player".into(), key: "Name".into(), separator: "=".into(), max: 8, anticheat: Some(false), online: Some(false), source: "test".into(), ..Default::default() };
        assert_eq!(entry_text(&e, "[Player]\nName=Old\n[Z]\na=1\n", "Benjamin"), "[Player]\nName=Benjamin\n[Z]\na=1\n");
        assert_eq!(entry_text(&e, "[Player]\nName=Old\n", "Benjamin Franklin"), "[Player]\nName=Benjamin\n");
        assert!(entry_refusal(&e, None).is_none());
        for (ac, on) in [(None, Some(false)), (Some(true), Some(false)), (Some(false), Some(true))] {
            assert!(entry_refusal(&Entry { anticheat: ac, online: on, ..e.clone() }, None).is_some());
        }
        let lookup_db = Db { games: vec![e] };
        let w = crate::buttons::Who { store: "native", game_id: "native:x", native_id: None, title: "t" };
        assert!(lookup(&lookup_db, &w).is_none()); // too short to match by title
        let w = crate::buttons::Who { store: "native", game_id: "native:x", native_id: None, title: "T Game" };
        assert!(lookup(&lookup_db, &w).is_none());
    }

    #[test]
    fn zero_ad_gets_the_single_player_name_and_keeps_the_original() {
        let e = lookup(db(), &crate::buttons::Who { store: "native", game_id: "native:x", native_id: None, title: "0 A.D." }).expect("listed");
        assert!(entry_refusal(e, None).is_none());
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("user.cfg");
        let old = "gui.scale = \"1.0\"\nplayername.multiplayer = \"Other\"\nplayername.singleplayer = \"Old\"\n";
        std::fs::write(&f, old).unwrap();
        assert!(write_kept(&f, old, &entry_text(e, old, "Player")).unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), old.replace("\"Old\"", "\"Player\""));
        restore_file(&f).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), old);
    }
    #[test]
    fn gzdoom_changes_the_player_sections_that_exist_and_can_be_put_back() {
        let old = "[Doom.Player]\r\ncolor=40 cf 00\r\nname=Player1\r\n\r\n[Heretic.Player]\r\nname=Player1\r\n\r\n[Doom.ConsoleVariables]\r\nname=x\r\n";
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("gzdoom_portable.ini");
        std::fs::write(&f, old).unwrap();
        assert_eq!(emulator_of(Path::new("/x/gzdoom")), Some(Emu::GzDoom));
        assert_eq!(locate(Emu::GzDoom, Some(&t.path().join("gzdoom.exe"))), Some(f.clone()));
        assert!(apply_emulator(Emu::GzDoom, &f, "Player", false).unwrap());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), old.replacen("name=Player1", "name=Player", 2));
        restore_file(&f).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), old);
        assert!(emulator_text(Emu::GzDoom, "[GlobalSettings]\n", "Player").is_err());
    }
    #[test]
    fn a_windows_program_on_linux_is_looked_for_inside_its_prefix() {
        let t = tempfile::tempdir().unwrap();
        for sub in ["pfx/drive_c", "drive_c"] {
            let prefix = t.path().join(sub.replace('/', "-"));
            let user = prefix.join(sub).join("users/steamuser");
            let cfg = user.join("AppData/Roaming/0ad/config/user.cfg");
            std::fs::create_dir_all(cfg.parent().unwrap()).unwrap();
            std::fs::write(&cfg, "").unwrap();
            assert_eq!(prefix_user(&prefix), Some(user.clone()));
            let e = &db().games[0];
            assert_eq!(entry_file(e, None, Some(&user)), Some(cfg));
        }
        let spec = LaunchSpec { program: "/usr/bin/umu-run".into(), args: vec!["/g/gzdoom.exe".into()], env: vec![("WINEPREFIX".into(), "/p".into())], ..Default::default() };
        assert_eq!(inside_wine(&spec), Some((PathBuf::from("/g/gzdoom.exe"), PathBuf::from("/p"))));
        assert!(inside_wine(&LaunchSpec { program: "/g/gzdoom".into(), ..Default::default() }).is_none());
    }
    #[test]
    fn cracks_and_steam_emulators_are_recognised() {
        let t = tempfile::tempdir().unwrap();
        assert!(crack_found(t.path()).is_none());
        std::fs::create_dir_all(t.path().join("bin/steam_settings")).unwrap();
        assert_eq!(crack_found(t.path()).as_deref(), Some("steam_settings"));
        let u = tempfile::tempdir().unwrap();
        std::fs::write(u.path().join("game.cdx"), "").unwrap();
        assert!(crack_found(u.path()).is_some());
        for n in ["steam_emu.ini", "account_name.txt", "SmartSteamEmu.ini", "ALI213.ini"] { assert!(crack_name(n), "{n}") }
        assert!(!crack_name("options.txt") && !crack_name("retroarch.cfg"));
    }

    #[test]
    fn account_games_are_named_by_their_store() {
        assert_eq!(account_store(Source::Steam), Some("Steam"));
        assert_eq!(account_store(Source::Epic), Some("Epic Games"));
        assert_eq!(account_store(Source::Gog), None);
        assert_eq!(account_store(Source::Emulator), None);
    }
}
