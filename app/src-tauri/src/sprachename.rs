//! The detector: how does THIS game take its language and its player name?
//!
//! It looks in three places, in order, and says for each finding how sure it is:
//! (a) rules for known engines (Unity, Unreal, Godot, Ren'Py, RPG Maker, Source, Minecraft, GOG, recomp ports),
//! (b) the game's own settings files (install folder, Documents, My Games, Saved Games, AppData) for keys such as
//!     `Language=` or `PlayerName=`,
//! (c) start options the game accepts.
//! A finding that is `sure` is used at the start; anything less waits until the person confirms it once.
//! The rule is stored per game; before a start it is applied for the active player: the file is backed up once,
//! only that one key changes, and the original value is put back when the player has no setting of their own or
//! when the game does not start.
//!
//! Never touched: anti-cheat and online games, Steam emulator and crack files, emulator frontends. Steam's own
//! files are never written; Steam games keep the Steam name. Game memory is never read or written.

use crate::{err, App, Shared};
use obsydyn_core::run::LaunchSpec;
use obsydyn_core::{Game, GameId, Source};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

// ---- languages ----

/// code, English name (lower case), native name, default locale
const LANGS: [(&str, &str, &str, &str); 9] = [
    ("en", "english", "English", "en_US"), ("de", "german", "Deutsch", "de_DE"), ("fr", "french", "Français", "fr_FR"),
    ("es", "spanish", "Español", "es_ES"), ("it", "italian", "Italiano", "it_IT"), ("pt", "portuguese", "Português", "pt_PT"),
    ("pl", "polish", "Polski", "pl_PL"), ("nl", "dutch", "Nederlands", "nl_NL"), ("tr", "turkish", "Türkçe", "tr_TR"),
];
const EXTRA: [(&str, &str); 15] = [
    ("ja", "japanese"), ("ru", "russian"), ("zh", "chinese"), ("ko", "korean"), ("tr", "turkish"), ("nl", "dutch"), ("sv", "swedish"),
    ("cs", "czech"), ("da", "danish"), ("fi", "finnish"), ("hu", "hungarian"), ("ar", "arabic"), ("el", "greek"), ("uk", "ukrainian"), ("ro", "romanian"),
];

/// The two-letter code a text means (`de`, `de_DE`, `German`, `Deutsch`), or None when it is no language.
pub fn lang_token(v: &str) -> Option<String> {
    let t = v.trim().trim_matches('"').to_lowercase();
    if t.is_empty() || t.chars().count() > 24 { return None }
    for (c, en, nat, _) in LANGS { if t == c || t == en || t == nat.to_lowercase() { return Some(c.into()) } }
    for (c, n) in EXTRA { if t == c || t == n { return Some(c.into()) } }
    if let Some((a, b)) = t.split_once(['_', '-']) {
        if a.len() == 2 && (2..=8).contains(&b.len()) && b.chars().all(|c| c.is_ascii_alphabetic()) { return lang_token(a) }
    }
    None
}

fn ours(code: &str) -> Option<&'static (&'static str, &'static str, &'static str, &'static str)> { LANGS.iter().find(|l| l.0 == code) }

/// The text for `code` in the same style the game uses now (`de`, `de_DE`, `de-de`, `German`, `GERMAN`, `Deutsch`).
/// An empty current value gives the plain code. None: a style Obsydyn cannot write (a number, an unknown word).
pub fn render(code: &str, current: &str) -> Option<String> {
    let code = lang_token(code)?;
    let row = ours(&code)?;
    let cur = current.trim().trim_matches('"');
    if cur.is_empty() { return Some(code) }
    let low = cur.to_lowercase();
    if let Some((a, b)) = cur.split_once(['_', '-']) {
        lang_token(a)?;
        lang_token(&low)?;
        let sep = cur.chars().nth(a.chars().count())?;
        let country = row.3.split_once('_')?.1;
        let c2 = if b.chars().all(|c| !c.is_uppercase()) { country.to_lowercase() } else { country.to_string() };
        let a2 = if a.chars().all(|c| c.is_uppercase()) { code.to_uppercase() } else { code };
        return Some(format!("{a2}{sep}{c2}"));
    }
    if cur.chars().count() == 2 {
        lang_token(cur)?;
        return Some(if cur.chars().all(|c| c.is_uppercase()) { code.to_uppercase() } else { code });
    }
    lang_token(cur)?;
    let nat = LANGS.iter().find(|l| l.2.to_lowercase() == low && l.2.to_lowercase() != l.1);
    if nat.is_some() { return Some(row.2.to_string()) }
    let en = row.1;
    Some(if cur.chars().all(|c| c.is_uppercase()) { en.to_uppercase() } else if cur.chars().next().map(|c| c.is_uppercase()).unwrap_or(false) { format!("{}{}", en[..1].to_uppercase(), &en[1..]) } else { en.to_string() })
}

// ---- reading settings text ----

/// One value in a settings file.
#[derive(Clone, Debug, PartialEq)]
pub struct Item { pub section: String, pub key: String, pub value: String, pub sep: &'static str, pub quoted: bool }

fn push(out: &mut Vec<Item>, section: &str, key: &str, value: &str, sep: &'static str, quoted: bool) {
    if out.len() < 600 && !key.is_empty() && key.chars().count() <= 64 { out.push(Item { section: section.into(), key: key.into(), value: value.into(), sep, quoted }) }
}

fn walk_json(v: &serde_json::Value, path: &str, out: &mut Vec<Item>, depth: usize) {
    let Some(o) = v.as_object() else { return };
    for (k, x) in o {
        match x {
            serde_json::Value::Object(_) if depth < 6 => walk_json(x, &if path.is_empty() { k.clone() } else { format!("{path}.{k}") }, out, depth + 1),
            serde_json::Value::String(s) => push(out, path, k, s, "json", true),
            serde_json::Value::Number(n) => push(out, path, k, &n.to_string(), "json", false),
            serde_json::Value::Bool(b) => push(out, path, k, &b.to_string(), "json", false),
            _ => {}
        }
    }
}

fn scan_xml(text: &str) -> Vec<Item> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(i) = rest.find('<') {
        rest = &rest[i + 1..];
        let Some(end) = rest.find('>') else { break };
        let tag = &rest[..end];
        let after = &rest[end + 1..];
        if tag.starts_with(['/', '?', '!']) || tag.ends_with('/') { continue }
        let name = tag.split_whitespace().next().unwrap_or("");
        let close = after.find('<').unwrap_or(after.len());
        let body = after[..close].trim();
        if name == "pref" {
            if let Some(n) = tag.split("name=\"").nth(1).and_then(|s| s.split('"').next()) { push(&mut out, "", n, body, "pref", false) }
        } else if !body.is_empty() && after[close..].starts_with(&format!("</{name}")) {
            push(&mut out, "", name, body, "xml", false);
        }
    }
    out
}

/// Every plain value of a settings file: ini/cfg/properties (`key=value`, `key:value`, `key "value"`), JSON and simple XML.
pub fn scan_text(file_name: &str, text: &str) -> Vec<Item> {
    let ext = Path::new(file_name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let t = text.trim_start_matches('\u{feff}').trim();
    let mut out = Vec::new();
    if ext == "json" || (t.starts_with('{') && t.ends_with('}')) {
        if let Ok(v) = serde_json::from_str::<serde_json::Value>(t) { walk_json(&v, "", &mut out, 0) }
        return out;
    }
    if ext == "xml" || t.starts_with("<?xml") || (t.starts_with('<') && t.ends_with('>')) { return scan_xml(t) }
    let mut section = String::new();
    for raw in t.lines() {
        let l = raw.trim();
        if l.is_empty() || l.starts_with([';', '#']) || l.starts_with("//") { continue }
        if l.starts_with('[') && l.ends_with(']') { section = l[1..l.len() - 1].trim().to_string(); continue }
        if let Some((k, v)) = l.split_once('=') {
            let v = v.trim();
            let q = v.len() >= 2 && v.starts_with('"') && v.ends_with('"');
            push(&mut out, &section, k.trim(), if q { &v[1..v.len() - 1] } else { v }, "=", q);
        } else if let Some((k, v)) = l.split_once(':').filter(|(k, _)| !k.contains(char::is_whitespace)) {
            push(&mut out, &section, k.trim(), v.trim(), ":", false);
        } else if let Some((k, v)) = l.split_once(char::is_whitespace).filter(|(_, v)| v.trim().starts_with('"') && v.trim().ends_with('"') && v.trim().len() >= 2) {
            let v = v.trim();
            push(&mut out, &section, k.trim(), &v[1..v.len() - 1], " ", true);
        }
    }
    out
}

fn same(a: &str, b: &str) -> bool { a.eq_ignore_ascii_case(b) }

fn find_item<'a>(items: &'a [Item], c: &Cand) -> Option<&'a Item> {
    items.iter().find(|i| same(&i.key, &c.key) && same(&i.section, &c.section)).or_else(|| items.iter().find(|i| same(&i.key, &c.key) && c.section.is_empty()))
}

// ---- writing one value, leaving every other byte alone ----

fn json_escape(s: &str) -> String { serde_json::to_string(s).unwrap_or_default().trim_matches('"').to_string() }

fn set_json_text(text: &str, key: &str, old: &str, new: &str) -> Option<String> {
    let pat = format!("\"{key}\"");
    let mut from = 0;
    while let Some(i) = text[from..].find(&pat) {
        let at = from + i + pat.len();
        let rest = &text[at..];
        let ws = rest.len() - rest.trim_start().len();
        if let Some(r) = rest.trim_start().strip_prefix(':') {
            let ws2 = r.len() - r.trim_start().len();
            let val = r.trim_start();
            let esc_old = format!("\"{}\"", json_escape(old));
            if val.starts_with(&esc_old) {
                let s = at + ws + 1 + ws2;
                return Some(format!("{}\"{}\"{}", &text[..s], json_escape(new), &text[s + esc_old.len()..]));
            }
        }
        from = at;
    }
    None
}

fn xml_escape(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;") }

fn set_xml_text(text: &str, key: &str, new: &str, pref: bool) -> Option<String> {
    let (start, close) = if pref {
        let i = text.find(&format!("name=\"{key}\""))?;
        (i + text[i..].find('>')? + 1, "</pref>".to_string())
    } else {
        let open = format!("<{key}>");
        (text.find(&open)? + open.len(), format!("</{key}>"))
    };
    let end = start + text[start..].find(&close)?;
    Some(format!("{}{}{}", &text[..start], xml_escape(new), &text[end..]))
}

fn set_space_text(text: &str, section: &str, key: &str, new: &str) -> Option<String> {
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut cur = String::new();
    let mut done = false;
    let lines: Vec<String> = text.lines().map(|l| {
        let t = l.trim();
        if t.starts_with('[') && t.ends_with(']') { cur = t[1..t.len() - 1].trim().to_string() }
        if !done && same(&cur, section) {
            if let Some((k, v)) = t.split_once(char::is_whitespace) {
                if same(k, key) && v.trim().starts_with('"') { done = true; return format!("{k} \"{}\"", new.replace('"', "")) }
            }
        }
        l.to_string()
    }).collect();
    done.then(|| lines.join(eol) + eol)
}

fn set_in_text(text: &str, c: &Cand, item: Option<&Item>, new: &str) -> Option<String> {
    let quoted = item.map(|i| i.quoted).unwrap_or(false);
    let old = item.map(|i| i.value.as_str()).unwrap_or("");
    match c.sep.as_str() {
        "json" => if item?.quoted { set_json_text(text, &c.key, old, new) } else { None },
        "xml" => set_xml_text(text, &c.key, new, false),
        "pref" => set_xml_text(text, &c.key, new, true),
        ":" => Some(crate::gamelang::set_kv(text, &c.key, ":", new)),
        " " => set_space_text(text, &c.section, &c.key, new),
        _ => Some(crate::playername::ini_set(text, &c.section, &c.key, '=', new, quoted)),
    }
}

// ---- what is found ----

/// One finding: where the game keeps its language or name, and how sure the detector is.
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Cand {
    /// lang | name
    pub what: String,
    /// file | registry | arg | binary | info
    pub how: String,
    /// the settings file, the registry key, or (arg) the start option with `{code}` or `{name}` in it
    pub file: String,
    pub section: String,
    pub key: String,
    /// = : " " json xml pref
    pub sep: String,
    pub current: String,
    /// sure | likely | guess
    pub sure: String,
    pub engine: String,
    #[serde(default)]
    pub note: String,
    /// stored by Obsydyn on its own because the finding was sure
    #[serde(default)]
    pub auto: bool,
}

fn norm_key(k: &str) -> String { k.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

const LANG_STRONG: [&str; 16] = ["language", "lang", "locale", "culture", "languagecode", "langcode", "currentlanguage", "selectedlanguage", "uilanguage", "textlanguage", "gamelanguage", "interfacelanguage", "languagename", "systemlanguage", "displaylanguage", "currentlocale"];

/// How sure a key is the game's text language: sure | likely | guess, or None.
fn lang_class(key: &str, value: &str) -> Option<&'static str> {
    let k = norm_key(key);
    if ["audio", "voice", "speech", "subtitle", "sound", "dub", "input", "keyboard", "country", "region", "available", "supported"].iter().any(|w| k.contains(w)) { return None }
    let strong = LANG_STRONG.contains(&k.as_str());
    let weak = k.contains("language") || k.contains("locale") || k.contains("culture") || k.starts_with("lang");
    if !strong && !weak { return None }
    let rec = lang_token(value).is_some();
    Some(match (strong, rec) { (true, true) => "sure", (_, true) => "likely", _ => "guess" })
}

const NAME_STRONG: [&str; 12] = ["playername", "playernickname", "playernick", "nickname", "nick", "username", "displayname", "profilename", "gamertag", "playertag", "yourname", "localplayername"];

fn name_class(section: &str, key: &str, value: &str, engine: &str) -> Option<&'static str> {
    let k = norm_key(key);
    let v = value.trim();
    if v.is_empty() || v.chars().count() > 32 || v.chars().all(|c| c.is_ascii_digit() || c == '.' || c == '-') || v.contains(['/', '\\']) { return None }
    if ["true", "false", "on", "off", "none", "default"].contains(&v.to_lowercase().as_str()) { return None }
    if ["server", "host", "file", "map", "level", "class", "weapon", "world", "save", "mod", "folder", "path", "resolution", "display"].iter().any(|w| k.contains(w)) { return None }
    if NAME_STRONG.contains(&k.as_str()) || k.ends_with("playername") || k.ends_with("username") || k.ends_with("nickname") { return Some("likely") }
    if k == "name" {
        let s = section.to_lowercase();
        if ["player", "profile", "user", "account"].iter().any(|w| s.contains(w)) || engine == "source" { return Some("likely") }
        return Some("guess");
    }
    None
}

fn rank(s: &str) -> u8 { match s { "sure" => 0, "likely" => 1, _ => 2 } }

fn cand_of(what: &str, file: &Path, it: &Item, sure: &str, engine: &str) -> Cand {
    let ro = protected(file);
    Cand { what: what.into(), how: if ro { "info" } else { "file" }.into(), note: if ro { "Windows protects this game's folder. Obsydyn can only read it.".into() } else { String::new() }, file: file.to_string_lossy().to_string(), section: it.section.clone(), key: it.key.clone(), sep: it.sep.into(), current: it.value.clone(), sure: sure.into(), engine: engine.into(), ..Default::default() }
}

// ---- the registry (Unity's PlayerPrefs on Windows) ----

pub struct RegVal { pub name: String, pub kind: String, pub value: String }

pub trait Reg {
    fn list(&self, key: &str) -> Vec<RegVal>;
    fn set(&self, key: &str, name: &str, kind: &str, value: &str) -> Result<(), String>;
}

pub struct RealReg;

fn hex_text(h: &str) -> Option<String> {
    let b: Option<Vec<u8>> = (0..h.len() / 2).map(|i| u8::from_str_radix(h.get(i * 2..i * 2 + 2)?, 16).ok()).collect();
    let mut b = b?;
    while b.last() == Some(&0) { b.pop(); }
    String::from_utf8(b).ok()
}

impl Reg for RealReg {
    #[cfg(windows)]
    fn list(&self, key: &str) -> Vec<RegVal> {
        use std::os::windows::process::CommandExt;
        let Ok(o) = std::process::Command::new("reg").args(["query", &format!("HKCU\\{key}")]).creation_flags(0x0800_0000).output() else { return Vec::new() };
        let mut out = Vec::new();
        for line in String::from_utf8_lossy(&o.stdout).lines() {
            let parts: Vec<&str> = line.trim().splitn(3, "    ").collect();
            if parts.len() != 3 || !parts[1].starts_with("REG_") { continue }
            let value = match parts[1] {
                "REG_BINARY" => hex_text(parts[2].trim()).unwrap_or_default(),
                "REG_DWORD" => u64::from_str_radix(parts[2].trim().trim_start_matches("0x"), 16).map(|n| n.to_string()).unwrap_or_default(),
                "REG_SZ" => parts[2].trim().to_string(),
                _ => continue,
            };
            out.push(RegVal { name: parts[0].trim().to_string(), kind: parts[1].into(), value });
        }
        out
    }
    #[cfg(not(windows))]
    fn list(&self, _key: &str) -> Vec<RegVal> { Vec::new() }

    #[cfg(windows)]
    fn set(&self, key: &str, name: &str, kind: &str, value: &str) -> Result<(), String> {
        use std::os::windows::process::CommandExt;
        let data = if kind == "REG_BINARY" { value.bytes().chain([0u8]).map(|b| format!("{b:02X}")).collect::<String>() } else { value.to_string() };
        let o = std::process::Command::new("reg").args(["add", &format!("HKCU\\{key}"), "/v", name, "/t", kind, "/d", &data, "/f"]).creation_flags(0x0800_0000).output().map_err(err)?;
        if o.status.success() { Ok(()) } else { Err("The registry value could not be changed".into()) }
    }
    #[cfg(not(windows))]
    fn set(&self, _key: &str, _name: &str, _kind: &str, _value: &str) -> Result<(), String> { Err("There is no registry here".into()) }
}

/// Unity's PlayerPrefs name is `key_h<hash>`; the part before the hash is the key the game's author chose.
fn unity_base(name: &str) -> &str {
    match name.rfind("_h") { Some(i) if name[i + 2..].chars().all(|c| c.is_ascii_digit()) && i + 2 < name.len() => &name[..i], _ => name }
}

// ---- the game's surroundings ----

pub struct Ctx<'a> {
    pub title: &'a str,
    pub folder: Option<&'a Path>,
    /// where games keep settings: AppData/Local, LocalLow, Roaming, Documents, My Games, Saved Games, ~/.config, ~/.local/share
    pub roots: Vec<PathBuf>,
    pub source: Source,
    pub reg: &'a dyn Reg,
}

#[derive(Default, Debug)]
pub struct Found {
    pub engine: String,
    pub files: Vec<(PathBuf, String)>,
    pub lang: Vec<Cand>,
    pub name: Vec<Cand>,
}

pub fn real_roots() -> Vec<PathBuf> {
    let h = crate::sources::home();
    ["AppData/Local", "AppData/LocalLow", "AppData/Roaming", "Documents", "Documents/My Games", "Saved Games", ".config", ".local/share", "AppData/Local/Packages"].iter().map(|p| h.join(p)).collect()
}

/// Settings places inside a Wine prefix (`drive_c/users/<user>/...`): Heroic, Lutris, Bottles, Steam's compatdata, ~/.wine.
pub fn wine_roots(drive_c: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    for u in subdirs(&drive_c.join("users")) {
        if dir_name(&u).eq_ignore_ascii_case("public") { continue }
        for r in ["AppData/Local", "AppData/LocalLow", "AppData/Roaming", "Documents", "Documents/My Games", "Saved Games", "My Documents"] { out.push(u.join(r)) }
    }
    out
}

/// The `drive_c` a game folder lies in, when the game runs in a Wine prefix.
fn drive_c_of(folder: &Path) -> Option<PathBuf> {
    folder.ancestors().find(|a| a.file_name().map(|n| n.to_string_lossy().eq_ignore_ascii_case("drive_c")).unwrap_or(false)).map(|p| p.to_path_buf())
}

/// Wine prefixes that may belong to the game: the one the folder lies in, and tool prefixes named like the game.
pub(crate) fn prefixes_for(title: &str, folder: Option<&Path>, home: &Path) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = folder.and_then(drive_c_of).into_iter().collect();
    let k = squash(title);
    let mut bases = vec![home.join(".wine"), home.join("Games"), home.join(".local/share/bottles/bottles"), home.join(".var/app/com.usebottles.bottles/data/bottles/bottles"), home.join(".local/share/lutris/runners/wine")];
    let mut more = Vec::new();
    for b in &bases { for d in subdirs(b) { more.push(d.clone()); for e in subdirs(&d) { more.push(e) } } }
    bases.extend(more);
    for b in bases {
        for c in [b.join("drive_c"), b.join("pfx/drive_c")] {
            let named = squash(&b.to_string_lossy()).contains(&k) && k.len() >= 4;
            if c.join("users").is_dir() && (named || b.ends_with(".wine")) && !out.contains(&c) { out.push(c) }
        }
    }
    out
}

/// Windows keeps Microsoft Store games in folders it protects: they can be read, not changed.
fn protected(p: &Path) -> bool { p.components().any(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case("WindowsApps")) }

fn squash(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

fn subdirs(d: &Path) -> Vec<PathBuf> { std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect() }

fn dir_name(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default() }

fn top_files(d: &Path) -> Vec<String> { std::fs::read_dir(d).into_iter().flatten().flatten().filter(|e| e.path().is_file()).map(|e| e.file_name().to_string_lossy().to_lowercase()).collect() }

/// The engine of a game, by the files in its folder: unity, unreal, godot, renpy, rpgmaker, source, minecraft, recomp or "".
pub fn engine_of(folder: Option<&Path>, title: &str, source: Source) -> &'static str {
    if source == Source::Recomp { return "recomp" }
    let t = title.to_lowercase();
    if t.contains("minecraft") && !t.contains("bedrock") { return "minecraft" }
    let Some(f) = folder.filter(|f| f.is_dir()) else { return "" };
    let dirs = subdirs(f);
    let files = top_files(f);
    let has_dir = |n: &str| dirs.iter().any(|d| dir_name(d).eq_ignore_ascii_case(n));
    if files.iter().any(|n| n == "unityplayer.dll" || n == "unityplayer.so") || dirs.iter().any(|d| dir_name(d).ends_with("_Data") && (d.join("globalgamemanagers").exists() || d.join("boot.config").exists() || d.join("data.unity3d").exists())) { return "unity" }
    if (has_dir("Engine") && dirs.iter().any(|d| d.join("Content").is_dir())) || dirs.iter().any(|d| d.join("Binaries").is_dir() && d.join("Content").is_dir()) { return "unreal" }
    if has_dir("renpy") || f.join("game").join("script_version.txt").exists() || top_files(&f.join("game")).iter().any(|n| n.ends_with(".rpyc") || n.ends_with(".rpa")) { return "renpy" }
    if files.iter().any(|n| n.ends_with(".pck") || n == "project.godot" || n == "override.cfg") { return "godot" }
    if f.join("www/js/rpg_core.js").exists() || f.join("js/rmmz_core.js").exists() || files.iter().any(|n| n == "package.nw" || n.starts_with("rgss") || n == "game.rvproj2") { return "rpgmaker" }
    if files.iter().any(|n| n == "hl2.exe" || n == "srcds.exe") || dirs.iter().any(|d| d.join("gameinfo.txt").exists()) { return "source" }
    ""
}

const SKIP_DIRS: [&str; 10] = ["engine", "content", "paks", "movies", "shadercache", "__pycache__", "node_modules", "mono", "_commonredist", "streamingassets"];

fn is_cfg(p: &Path) -> bool {
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let stem = p.file_stem().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let txt = ext == "txt" && ["options.txt", "settings.txt", "config.txt", "prefs.txt", "playerprefs.txt", "user.txt"].contains(&name.as_str());
    let ok_ext = ["ini", "cfg", "conf", "json", "xml", "properties"].contains(&ext.as_str()) || txt || name == "prefs";
    if !ok_ext { return false }
    // language tables (de_de.cfg), manifests and other data are no settings
    let table = stem.len() == 5 && (stem.as_bytes()[2] == b'_' || stem.as_bytes()[2] == b'-');
    const NOT: [&str; 14] = ["manifest", "package", "deps.json", "runtimeconfig", "appxmanifest", "steam_api", "unins", "license", "eula", "achievements", "localization", "catalog", "goggame", "steam_appid"];
    if table || NOT.iter().any(|n| name.contains(n)) { return false }
    // the emulator and crack files are never read, let alone written
    if p.components().any(|c| crate::playername::crack_name(&c.as_os_str().to_string_lossy())) || crate::playername::crack_name(&name) { return false }
    std::fs::metadata(p).map(|m| m.len() > 0 && m.len() <= 512 * 1024).unwrap_or(false)
}

fn walk(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if out.len() >= 120 { return }
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_lowercase();
        if p.is_dir() {
            if depth > 0 && !SKIP_DIRS.contains(&name.as_str()) && !crate::playername::crack_name(&name) { walk(&p, depth - 1, out) }
        } else if is_cfg(&p) && out.len() < 120 { out.push(p) }
    }
}

/// Unity: the company and product name from `<Game>_Data/app.info`.
fn unity_info(folder: &Path) -> Option<(String, String)> {
    for d in subdirs(folder) {
        if !dir_name(&d).ends_with("_Data") { continue }
        let t = std::fs::read_to_string(d.join("app.info")).ok()?;
        let mut l = t.lines().map(|x| x.trim().to_string()).filter(|x| !x.is_empty());
        return Some((l.next()?, l.next()?));
    }
    None
}

const UNREAL_CONFIG: [&str; 5] = ["Windows", "WindowsNoEditor", "WindowsClient", "Linux", "LinuxNoEditor"];

/// The settings files of a game, the engine's well-known ones first.
pub fn settings_files(ctx: &Ctx, engine: &str) -> Vec<(PathBuf, String)> {
    let mut first: Vec<(PathBuf, String)> = Vec::new();
    let mut more: Vec<PathBuf> = Vec::new();
    let folder_name = ctx.folder.map(dir_name).unwrap_or_default();
    let keys: Vec<String> = [squash(ctx.title), squash(&folder_name)].into_iter().filter(|k| k.len() >= 4).collect();
    let hit = |n: &str| { let n = squash(n); n.len() >= 4 && keys.iter().any(|k| n == *k || (n.len() >= 6 && (k.starts_with(&n) || n.starts_with(k.as_str())))) };
    let mut dirs: Vec<(PathBuf, &str)> = Vec::new();
    if let Some(f) = ctx.folder.filter(|f| f.is_dir()) { dirs.push((f.to_path_buf(), "Game folder")) }
    for root in &ctx.roots {
        for d in subdirs(root) {
            if hit(&dir_name(&d)) { dirs.push((d.clone(), "Settings folder")) }
            // Unity and others: a company folder with the game below it
            else if root.ends_with("Packages") {
                // Microsoft Store and Xbox games: Publisher.Game_<id>/LocalState
                if squash(&dir_name(&d)).contains(&keys.first().cloned().unwrap_or_else(|| "\u{0}".into())) && keys.first().map(|k| k.len() >= 5).unwrap_or(false) { for sub in ["LocalState", "RoamingState"] { dirs.push((d.join(sub), "Microsoft Store settings")) } }
            }
            else { for s in subdirs(&d).into_iter().take(80) { if hit(&dir_name(&s)) { dirs.push((s, "Settings folder")) } } }
        }
    }
    // engine rules: where the engine puts its settings
    let project_dirs: Vec<String> = ctx.folder.map(|f| subdirs(f).iter().filter(|d| d.join("Binaries").is_dir() || d.join("Content").is_dir() || d.join("Saved").is_dir()).map(|d| dir_name(d)).collect()).unwrap_or_default();
    if engine == "unreal" {
        for proj in &project_dirs {
            let mut bases: Vec<PathBuf> = vec![];
            if let Some(f) = ctx.folder { bases.push(f.join(proj).join("Saved/Config")) }
            for r in &ctx.roots { bases.push(r.join(proj).join("Saved/Config")) }
            for b in bases { for os in UNREAL_CONFIG { for n in ["GameUserSettings.ini", "Game.ini", "Engine.ini"] { let p = b.join(os).join(n); if p.is_file() { first.push((p, "Unreal settings".into())) } } } }
        }
    }
    if engine == "unity" {
        if let Some((company, product)) = ctx.folder.and_then(unity_info) {
            for r in &ctx.roots {
                for p in [r.join(&company).join(&product), r.join("unity3d").join(&company).join(&product)] { if p.is_dir() { dirs.push((p, "Unity settings")) } }
            }
        }
    }
    if engine == "godot" {
        for r in &ctx.roots { for base in [r.join("Godot/app_userdata"), r.join("godot/app_userdata")] { for d in subdirs(&base) { if hit(&dir_name(&d)) { dirs.push((d, "Godot user folder")) } } } }
    }
    if engine == "minecraft" {
        for r in ctx.roots.iter() { let p = r.join(".minecraft/options.txt"); if p.is_file() { first.push((p, "Minecraft".into())) } }
        if let Some(f) = ctx.folder { let p = f.join("options.txt"); if p.is_file() { first.push((p, "Minecraft".into())) } }
        let h = crate::sources::home();
        for p in [h.join(".minecraft/options.txt"), h.join("AppData/Roaming/.minecraft/options.txt")] { if p.is_file() && ctx.roots == real_roots() { first.push((p, "Minecraft".into())) } }
    }
    for (d, _) in &dirs { walk(d, 4, &mut more) }
    let mut seen = std::collections::HashSet::new();
    let mut out: Vec<(PathBuf, String)> = Vec::new();
    for (p, place) in first { if seen.insert(p.to_string_lossy().to_lowercase()) { out.push((p, place)) } }
    // the rest: names that look like settings first
    const HINT: [&str; 10] = ["setting", "config", "option", "pref", "user", "profile", "game", "player", "launcher", "client"];
    more.sort_by_key(|p| { let n = p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default(); (!HINT.iter().any(|h| n.contains(h)), p.components().count()) });
    for p in more {
        if seen.insert(p.to_string_lossy().to_lowercase()) {
            let place = if ctx.folder.map(|f| p.starts_with(f)).unwrap_or(false) { "Game folder" } else { "Settings folder" };
            out.push((p, place.into()));
        }
        if out.len() >= 60 { break }
    }
    out
}

fn read_text(file: &Path) -> Result<String, String> {
    let b = std::fs::read(file).map_err(|e| e.to_string())?;
    String::from_utf8(b.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(&b).to_vec()).map_err(|_| "The file is not plain text".to_string())
}

/// The start options a game of this kind accepts (c). Only for games that are started directly, never Steam's.
fn arg_cands(engine: &str, source: Source) -> Vec<Cand> {
    if source == Source::Steam { return Vec::new() }
    let mk = |tpl: &str, note: &str| Cand { what: "lang".into(), how: "arg".into(), file: tpl.into(), key: tpl.split_whitespace().next().unwrap_or("").into(), sure: "likely".into(), engine: engine.into(), note: note.into(), ..Default::default() };
    match engine {
        "unreal" => vec![mk("-culture={code}", "Unreal games accept the language as a start option.")],
        "source" => vec![mk("-language {name}", "Source games accept the language as a start option.")],
        _ => Vec::new(),
    }
}

pub const ARG_TEMPLATES: [&str; 2] = ["-culture={code}", "-language {name}"];

fn expand_arg(tpl: &str, code: &str) -> Vec<String> {
    let name = ours(code).map(|l| l.1).unwrap_or("english");
    tpl.replace("{code}", code).replace("{name}", name).split_whitespace().map(String::from).collect()
}

/// The whole detection. Pure: it only reads, so it can run on fixture folders.
pub fn detect(ctx: &Ctx) -> Found {
    let engine = engine_of(ctx.folder, ctx.title, ctx.source);
    let files = settings_files(ctx, engine);
    let mut f = Found { engine: engine.into(), files: files.clone(), ..Default::default() };
    for (p, _) in &files {
        let Ok(text) = read_text(p) else { continue };
        for it in scan_text(&p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), &text) {
            if let Some(s) = lang_class(&it.key, &it.value) { f.lang.push(cand_of("lang", p, &it, s, engine)) }
            if let Some(s) = name_class(&it.section, &it.key, &it.value, engine) { f.name.push(cand_of("name", p, &it, s, engine)) }
        }
    }
    // Unreal: the key is added to GameUserSettings.ini when the game has not written it yet
    if engine == "unreal" && !f.lang.iter().any(|c| c.engine == "unreal" && c.sure != "guess") {
        if let Some((p, _)) = files.iter().find(|(p, _)| p.file_name().map(|n| n.to_string_lossy().eq_ignore_ascii_case("GameUserSettings.ini")).unwrap_or(false)) {
            f.lang.push(Cand { what: "lang".into(), how: "file".into(), file: p.to_string_lossy().to_string(), section: "Internationalization".into(), key: "Culture".into(), sep: "=".into(), sure: "likely".into(), engine: "unreal".into(), note: "Unreal reads the language from this key. Obsydyn would add it.".into(), ..Default::default() });
        }
    }
    // Unity on Windows: PlayerPrefs live in the registry
    if engine == "unity" {
        if let Some((company, product)) = ctx.folder.and_then(unity_info) {
            let key = format!("Software\\{company}\\{product}");
            for v in ctx.reg.list(&key) {
                let base = unity_base(&v.name).to_string();
                let it = Item { section: String::new(), key: base.clone(), value: v.value.clone(), sep: "reg", quoted: false };
                let c = |what: &str, s: &str| Cand { what: what.into(), how: "registry".into(), file: key.clone(), key: v.name.clone(), sep: "reg".into(), current: v.value.clone(), sure: s.into(), engine: "unity".into(), note: v.kind.clone(), ..Default::default() };
                if v.kind != "REG_DWORD" { if let Some(s) = lang_class(&it.key, &it.value) { f.lang.push(c("lang", s)) } }
                if v.kind != "REG_DWORD" { if let Some(s) = name_class("", &it.key, &it.value, "unity") { f.name.push(c("name", s)) } }
            }
        }
    }
    // Ren'Py keeps the choice in a binary file; GOG records the language it installed
    if engine == "renpy" {
        let mut tl: Vec<String> = ctx.folder.map(|d| subdirs(&d.join("game/tl")).iter().map(|x| dir_name(x)).collect()).unwrap_or_default();
        tl.sort();
        let place = ctx.roots.iter().find_map(|r| subdirs(&r.join("RenPy")).into_iter().find(|d| { let n = squash(&dir_name(d)); let k = squash(ctx.title); n.len() >= 4 && (k.starts_with(&n) || n.starts_with(&k)) }).map(|d| d.join("persistent")));
        f.lang.push(Cand { what: "lang".into(), how: "binary".into(), file: place.map(|p| p.to_string_lossy().to_string()).unwrap_or_default(), key: "persistent".into(), sure: "sure".into(), engine: "renpy".into(), current: tl.join(", "), note: "Ren'Py keeps the language in a binary file. Obsydyn cannot change it.".into(), ..Default::default() });
    }
    if let Some(folder) = ctx.folder {
        for e in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().to_lowercase();
            if n.starts_with("goggame-") && n.ends_with(".info") {
                if let Some(l) = std::fs::read_to_string(e.path()).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()).and_then(|v| v.get("language").and_then(|l| l.as_str()).map(String::from)) {
                    f.lang.push(Cand { what: "lang".into(), how: "info".into(), file: e.path().to_string_lossy().to_string(), key: "language".into(), current: l, sure: "sure".into(), engine: "gog".into(), note: "GOG recorded this language at install.".into(), ..Default::default() });
                }
            }
        }
    }
    f.lang.extend(arg_cands(engine, ctx.source));
    for list in [&mut f.lang, &mut f.name] {
        let mut seen = std::collections::HashSet::new();
        list.retain(|c| seen.insert((c.how.clone(), c.file.to_lowercase(), c.section.to_lowercase(), c.key.to_lowercase())));
        list.sort_by_key(|c| (rank(&c.sure), if c.how == "file" || c.how == "registry" { 0 } else { 1 }));
        list.truncate(8);
    }
    f
}

/// Every plain value of one file, the likely keys first (the key picker).
pub fn keys_of(file: &Path, what: &str, engine: &str) -> Vec<Cand> {
    let Ok(text) = read_text(file) else { return Vec::new() };
    let mut v: Vec<Cand> = scan_text(&file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(), &text).iter().map(|it| {
        let s = if what == "lang" { lang_class(&it.key, &it.value) } else { name_class(&it.section, &it.key, &it.value, engine) };
        cand_of(what, file, it, s.unwrap_or("guess"), engine)
    }).collect();
    v.sort_by_key(|c| rank(&c.sure));
    v.truncate(150);
    v
}

// ---- who may be touched at all ----

/// Why this game is left alone, or None. Anti-cheat, online games, Steam emulator/crack files, emulator frontends.
pub fn skip_reason(g: &Game) -> Option<String> {
    if g.source == Source::Emulator { return Some("This is an emulator. Obsydyn sets the player name there on its own.".into()) }
    let v = crate::spielerspiel::verdict(g);
    (v.kind != "ok").then_some(v.reason)
}

// ---- applying ----

pub enum Want<'a> { Lang(&'a str), Name(&'a str), Original }

/// Changes the one value of a settings file (backup of the original kept once). Whether the file changed.
pub fn apply_file(c: &Cand, want: Want) -> Result<bool, String> {
    let file = Path::new(&c.file);
    if file.components().any(|x| crate::playername::crack_name(&x.as_os_str().to_string_lossy())) { return Err("Obsydyn never touches Steam emulator or crack files".into()) }
    if protected(file) { return Err("Windows protects this folder, so the file cannot be changed".into()) }
    if !file.is_file() { return Err("The settings file is not there".into()) }
    let text = read_text(file)?;
    let name = file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let items = scan_text(&name, &text);
    let item = find_item(&items, c);
    let cur = item.map(|i| i.value.clone()).unwrap_or_default();
    let target = match want {
        Want::Lang(code) => render(code, &cur).ok_or("Obsydyn cannot write this kind of value yet")?,
        Want::Name(n) => crate::playername::clean(n, 24),
        Want::Original => {
            let bak = crate::playername::backup_of(file);
            if !bak.is_file() { return Ok(false) }
            let old = read_text(&bak)?;
            let oi = scan_text(&name, &old);
            match find_item(&oi, c) { Some(i) => i.value.clone(), None => return Ok(false) }
        }
    };
    if target.is_empty() || target == cur { return Ok(false) }
    let new = set_in_text(&text, c, item, &target).ok_or("Obsydyn could not change this value")?;
    if c.sep == "json" { serde_json::from_str::<serde_json::Value>(&new).map_err(|e| format!("This is not valid JSON any more: {e}"))?; }
    crate::playername::write_kept(file, &text, &new)
}

pub fn apply_registry(reg: &dyn Reg, c: &Cand, want: Want, original: Option<&str>) -> Result<Option<String>, String> {
    let cur = reg.list(&c.file).into_iter().find(|v| v.name == c.key).ok_or("The registry value is not there")?;
    let target = match want {
        Want::Lang(code) => render(code, &cur.value).ok_or("Obsydyn cannot write this kind of value yet")?,
        Want::Name(n) => crate::playername::clean(n, 24),
        Want::Original => match original { Some(o) => o.to_string(), None => return Ok(None) },
    };
    if target.is_empty() || target == cur.value { return Ok(None) }
    reg.set(&c.file, &c.key, &cur.kind, &target)?;
    Ok(Some(cur.value))
}

// ---- stored rules ----

fn rule_key(game: &str, what: &str) -> String { format!("sn:{game}:{what}") }
fn bak_key(game: &str, what: &str) -> String { format!("snbak:{game}:{what}") }

fn get(a: &App, k: &str) -> String { a.store.get_setting(None, k).ok().flatten().unwrap_or_default() }
fn put(a: &App, k: &str, v: &str) { let _ = a.store.set_setting(None, k, v); }

pub enum Stored { Nothing, Off, Searched, Rule(Cand) }

pub fn stored(a: &App, game: &str, what: &str) -> Stored {
    match get(a, &rule_key(game, what)).as_str() {
        "" => Stored::Nothing,
        "off" => Stored::Off,
        "none" => Stored::Searched,
        j => serde_json::from_str(j).map(Stored::Rule).unwrap_or(Stored::Nothing),
    }
}

/// Where a game may keep its settings and saves: the user folders, and those of its Wine prefixes.
pub(crate) fn roots_for(g: &Game, folder: Option<&Path>) -> Vec<PathBuf> {
    let mut roots = real_roots();
    let mut prefixes = prefixes_for(&g.title, folder, &crate::sources::home());
    // Steam on Linux: steamapps/compatdata/<appid>/pfx
    if let (Some(f), Some(id)) = (folder, g.native_id.as_deref().filter(|i| !i.is_empty() && i.chars().all(|c| c.is_ascii_digit()))) {
        if let Some(sa) = f.ancestors().find(|a| a.file_name().map(|n| n == "steamapps").unwrap_or(false)) { let c = sa.join("compatdata").join(id).join("pfx/drive_c"); if c.is_dir() && !prefixes.contains(&c) { prefixes.push(c) } }
    }
    for dc in prefixes { roots.extend(wine_roots(&dc)) }
    roots
}

fn ctx_for<'a>(g: &'a Game, folder: &'a Option<PathBuf>, reg: &'a dyn Reg) -> Ctx<'a> {
    Ctx { title: &g.title, folder: folder.as_deref(), roots: roots_for(g, folder.as_deref()), source: g.source, reg }
}

/// The player names the game's own settings hold now, with the file of each (for the game page).
pub(crate) fn found_names(g: &Game) -> Vec<(String, String)> {
    let folder = crate::game_folder(g);
    detect(&ctx_for(g, &folder, &RealReg)).name.into_iter()
        .filter(|c| matches!(c.how.as_str(), "file" | "registry") && c.sure != "guess" && !c.current.trim().is_empty())
        .map(|c| (c.current, c.file)).collect()
}

/// What the existing database (gamelang / playername) already handles for this game, so the detector does not do it twice.
fn handled(g: &Game, what: &str) -> Option<String> {
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    if what == "lang" {
        crate::gamelang::lookup(crate::gamelang::db(), &who).filter(|e| e.method != "hint").map(|e| match e.method.as_str() {
            "config-key" if e.engine.is_empty() => format!("{}|{}", crate::gamelang::find_file(e).map(|p| p.display().to_string()).unwrap_or_default(), e.key),
            "env" => "env".to_string(),
            _ => "arg".to_string(),
        })
    } else {
        let emu = g.exe.as_deref().and_then(crate::playername::emulator_of).is_some();
        let e = crate::playername::lookup(crate::playername::db(), &who);
        (emu || e.is_some()).then(|| e.map(|e| format!("{}|{}", crate::playername::entry_file(e, g.exe.as_deref(), None).map(|p| p.display().to_string()).unwrap_or_default(), e.key)).unwrap_or_default())
    }
}

// ---- before a start ----

/// The rule for a game: the stored one, or (once, for a sure finding) a new one. None: nothing to do.
fn rule_for(a: &App, g: &Game, what: &str, folder: &Option<PathBuf>) -> Option<Cand> {
    match stored(a, &g.id.0, what) {
        Stored::Rule(c) => return Some(c),
        Stored::Off | Stored::Searched => return None,
        Stored::Nothing => {}
    }
    let f = detect(&ctx_for(g, folder, &RealReg));
    let list = if what == "lang" { &f.lang } else { &f.name };
    match list.iter().find(|c| c.sure == "sure" && matches!(c.how.as_str(), "file" | "registry") && (what == "name" || render("de", &c.current).is_some() || c.current.is_empty())) {
        Some(c) => { let c = Cand { auto: true, ..c.clone() }; put(a, &rule_key(&g.id.0, what), &serde_json::to_string(&c).unwrap_or_default()); Some(c) }
        None => { put(a, &rule_key(&g.id.0, what), "none"); None }
    }
}

/// The step before a start. Never fatal; says on stderr what it left alone.
pub fn on_launch(a: &App, game: &str, profile: i64, spec: &mut LaunchSpec) {
    let Ok(Some(g)) = a.store.get_game(&GameId(game.to_string())) else { return };
    if let Some(why) = skip_reason(&g) { eprintln!("language and name left alone for {}: {why}", g.title); return }
    let folder = crate::game_folder(&g);
    let link = ["explorer.exe", "xdg-open", "steam"].iter().any(|l| spec.program.as_os_str() == *l);
    let running = a.runs.contains_key(game) || spec.program.file_name().map(|n| crate::playername::process_running(&n.to_string_lossy())).unwrap_or(false);
    let own_lang = a.store.get_setting(Some(&obsydyn_core::ProfileId(profile)), &format!("glang:{game}")).ok().flatten().unwrap_or_default();
    // language
    if handled(&g, "lang").is_none() {
        if let Some(c) = rule_for(a, &g, "lang", &folder) {
            let code = crate::gamelang::code_for_profile(a, game, profile).and_then(|c| lang_token(&c)).filter(|c| ours(c).is_some());
            let _ = &own_lang;
            run_rule(a, &g, &c, code.as_deref().map(Want::Lang).unwrap_or(Want::Original), running, link, spec);
        }
    }
    // name: never for account games (Steam, Epic, Xbox, Ubisoft), emulators or games the name database knows
    let account = crate::playername::account_store(g.source).is_some();
    let pname_on = get_profile(a, profile, "pname_use") != "false" && get(a, &format!("pname_game:{game}")) != "off";
    if !account && handled(&g, "name").is_none() {
        if let Some(c) = rule_for(a, &g, "name", &folder) {
            let name = if pname_on { crate::playername::name_for(a, profile, game) } else { None };
            run_rule(a, &g, &c, name.as_deref().map(Want::Name).unwrap_or(Want::Original), running, link, spec);
        }
    }
}

fn get_profile(a: &App, profile: i64, k: &str) -> String { a.store.get_setting(Some(&obsydyn_core::ProfileId(profile)), k).ok().flatten().unwrap_or_default() }

fn run_rule(a: &App, g: &Game, c: &Cand, want: Want, running: bool, link: bool, spec: &mut LaunchSpec) {
    // no value of the player's own: the game's stands, it was put back when the last game ended
    if matches!(want, Want::Original) { return }
    match c.how.as_str() {
        "file" if !running => match crate::zurueck::around(a, &g.id.0, Path::new(&c.file), || apply_file(c, want)) {
            Ok(true) => crate::buttons_log_add(a, &[PathBuf::from(&c.file)]),
            Ok(false) => {}
            Err(e) => eprintln!("{} for {} not set: {e}", c.what, g.title),
        },
        "registry" if cfg!(windows) && !running => {
            let bk = bak_key(&g.id.0, &c.what);
            let original = get(a, &bk);
            match apply_registry(&RealReg, c, want, if original.is_empty() { None } else { Some(&original) }) {
                Ok(Some(old)) => {
                    if let Some(now) = RealReg.list(&c.file).into_iter().find(|v| v.name == c.key) { crate::zurueck::note(a, &g.id.0, crate::zurueck::Note { file: c.file.clone(), name: c.key.clone(), kind: now.kind, before: old.clone(), after: now.value }) }
                    if original.is_empty() { put(a, &bk, &old) }
                }
                Ok(None) => {}
                Err(e) => eprintln!("{} for {} not set: {e}", c.what, g.title),
            }
        }
        "arg" if !link => {
            if let Want::Lang(code) = want { let add = expand_arg(&c.file, code); if !spec.args.iter().any(|x| add.contains(x)) { spec.args.extend(add) } }
        }
        _ => {}
    }
}

/// The game did not start: what was changed for it goes back at once.
pub fn start_failed(a: &App, game: &str) { crate::zurueck::restore(a, game) }

// ---- the game page ----

#[derive(Serialize)]
pub struct Section {
    /// skipped | account | handled | rule | found | none
    pub state: String,
    pub sentence: String,
    pub rule: Option<Cand>,
    pub found: Vec<Cand>,
}

#[derive(Serialize)]
pub struct Detect {
    pub engine: String,
    pub steam: bool,
    pub lang: Section,
    pub name: Section,
}

fn section(state: &str, sentence: &str, rule: Option<Cand>, found: Vec<Cand>) -> Section { Section { state: state.into(), sentence: sentence.into(), rule, found, } }

/// Why nothing was found, in one calm sentence.
fn why_none(what: &str, folder: Option<&Path>, f: &Found) -> String {
    let thing = if what == "lang" { "language" } else { "name" };
    if folder.map(protected).unwrap_or(false) { return "Windows protects this game's folder, so Obsydyn can only read it, and it found nothing there.".into() }
    if folder.is_none() { return "Obsydyn does not know where this game is installed, so it cannot look for its settings.".into() }
    if f.files.is_empty() { return "No settings file was found yet. Start the game once, then look again.".into() }
    if f.engine == "renpy" || f.engine == "rpgmaker" { return format!("This game keeps its {thing} inside its save files.") }
    format!("The settings files of this game have no {thing} key. It probably keeps it inside its save files, asks in the game, or gets it from its server.")
}

fn build(a: &App, g: &Game) -> Detect {
    let steam = g.source == Source::Steam;
    let folder = crate::game_folder(g);
    if let Some(why) = skip_reason(g) {
        return Detect { engine: String::new(), steam, lang: section("skipped", &why, None, vec![]), name: section("skipped", &why, None, vec![]) };
    }
    let f = detect(&ctx_for(g, &folder, &RealReg));
    let one = |what: &str, found: Vec<Cand>| -> Section {
        if what == "name" {
            if let Some(store) = crate::playername::account_store(g.source) {
                return section("account", &format!("This game shows your {store} name. It comes from your account and cannot be set per game."), None, vec![]);
            }
        }
        if let Some(h) = handled(g, what) {
            let (file, key) = h.split_once('|').map(|(a, b)| (a.to_string(), b.to_string())).unwrap_or((h.clone(), String::new()));
            let rule = (!key.is_empty()).then(|| Cand { what: what.into(), how: "file".into(), file, key, sure: "sure".into(), ..Default::default() }).or_else(|| (h == "arg").then(|| Cand { what: what.into(), how: "arg".into(), sure: "sure".into(), ..Default::default() }));
            return section("handled", "Obsydyn already knows how this game takes it.", rule, vec![]);
        }
        match stored(a, &g.id.0, what) {
            Stored::Rule(c) => section("rule", "", Some(c), found),
            _ if found.iter().any(|c| c.sure == "sure" && matches!(c.how.as_str(), "file" | "registry")) => section("found", "", None, found),
            _ if !found.is_empty() => section("found", "", None, found),
            _ => section("none", &why_none(what, folder.as_deref(), &f), None, vec![]),
        }
    };
    Detect { engine: f.engine.clone(), steam, lang: one("lang", f.lang.clone()), name: one("name", f.name.clone()) }
}

fn game_of(a: &App, id: &str) -> Result<Game, String> { a.store.get_game(&GameId(id.to_string())).map_err(err)?.ok_or_else(|| "unknown game".to_string()) }

#[tauri::command(async)]
pub fn sn_detect(app: Shared, id: String) -> Result<Detect, String> {
    let a = app.lock().map_err(err)?;
    let g = game_of(&a, &id)?;
    Ok(build(&a, &g))
}

#[derive(Serialize)]
pub struct FileRow { pub path: String, pub name: String, pub place: String }

/// The settings files the person can choose from.
#[tauri::command(async)]
pub fn sn_files(app: Shared, id: String) -> Result<Vec<FileRow>, String> {
    let a = app.lock().map_err(err)?;
    let g = game_of(&a, &id)?;
    if skip_reason(&g).is_some() { return Ok(Vec::new()) }
    let folder = crate::game_folder(&g);
    let ctx = ctx_for(&g, &folder, &RealReg);
    let engine = engine_of(ctx.folder, ctx.title, ctx.source);
    Ok(settings_files(&ctx, engine).into_iter().map(|(p, place)| FileRow { name: dir_name(&p), path: p.to_string_lossy().to_string(), place }).collect())
}

/// The values of one chosen file (the key picker).
#[tauri::command(async)]
pub fn sn_keys(app: Shared, id: String, what: String, file: String) -> Result<Vec<Cand>, String> {
    let a = app.lock().map_err(err)?;
    let g = game_of(&a, &id)?;
    if skip_reason(&g).is_some() { return Err("Obsydyn leaves this game alone".into()) }
    let folder = crate::game_folder(&g);
    let ctx = ctx_for(&g, &folder, &RealReg);
    let engine = engine_of(ctx.folder, ctx.title, ctx.source);
    let p = PathBuf::from(&file);
    if !settings_files(&ctx, engine).iter().any(|(f, _)| *f == p) { return Err("Choose one of the files in the list".into()) }
    Ok(keys_of(&p, if what == "name" { "name" } else { "lang" }, engine))
}

/// The person confirms a finding (or picks a file and key): it is stored for the game and used from the next start.
#[tauri::command(async)]
pub fn sn_confirm(app: Shared, id: String, cand: Cand) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    let g = game_of(&a, &id)?;
    if skip_reason(&g).is_some() { return Err("Obsydyn leaves this game alone".into()) }
    if cand.what != "lang" && cand.what != "name" { return Err("Unknown kind".into()) }
    if cand.what == "name" && crate::playername::account_store(g.source).is_some() { return Err("This game shows the account name".into()) }
    let folder = crate::game_folder(&g);
    let ctx = ctx_for(&g, &folder, &RealReg);
    let engine = engine_of(ctx.folder, ctx.title, ctx.source);
    match cand.how.as_str() {
        "file" => {
            let p = PathBuf::from(&cand.file);
            if !settings_files(&ctx, engine).iter().any(|(f, _)| *f == p) { return Err("Choose one of the files in the list".into()) }
            if cand.key.trim().is_empty() { return Err("Choose a key".into()) }
            if cand.what == "lang" && !cand.current.is_empty() && render("de", &cand.current).is_none() { return Err("Obsydyn cannot write this kind of value yet. It is a number or an unknown word.".into()) }
        }
        "registry" => { if !detect(&ctx).lang.iter().chain(detect(&ctx).name.iter()).any(|c| c.how == "registry" && c.file == cand.file && c.key == cand.key) { return Err("That registry value was not found".into()) } }
        "arg" => { if cand.what != "lang" || !ARG_TEMPLATES.contains(&cand.file.as_str()) { return Err("That start option is not known".into()) } }
        _ => return Err("Obsydyn cannot change this one".into()),
    }
    put(&a, &rule_key(&id, &cand.what), &serde_json::to_string(&Cand { auto: false, ..cand }).map_err(err)?);
    Ok(())
}

/// Stops using the rule: the value goes back to what it was, and Obsydyn does not look again by itself.
#[tauri::command(async)]
pub fn sn_clear(app: Shared, id: String, what: String) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    let g = game_of(&a, &id)?;
    if a.runs.contains_key(&id) { return Err("The game is running".into()) }
    if what != "lang" && what != "name" { return Err("Unknown kind".into()) }
    if let Stored::Rule(c) = stored(&a, &id, &what) {
        if c.how == "file" { let _ = apply_file(&c, Want::Original); }
        if c.how == "registry" && cfg!(windows) { let o = get(&a, &bak_key(&id, &what)); if !o.is_empty() { let _ = apply_registry(&RealReg, &c, Want::Original, Some(&o)); } }
    }
    let _ = &g;
    put(&a, &rule_key(&id, &what), "off");
    Ok(())
}

/// Look again: forgets a "nothing found" or "stopped" mark so the detector can offer its findings.
#[tauri::command(async)]
pub fn sn_reset(app: Shared, id: String, what: String) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    if what != "lang" && what != "name" { return Err("Unknown kind".into()) }
    if !matches!(stored(&a, &id, &what), Stored::Rule(_)) { put(&a, &rule_key(&id, &what), "") }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct Fake(RefCell<Vec<(String, String, String, String)>>);
    impl Reg for Fake {
        fn list(&self, key: &str) -> Vec<RegVal> { self.0.borrow().iter().filter(|r| r.0 == key).map(|r| RegVal { name: r.1.clone(), kind: r.2.clone(), value: r.3.clone() }).collect() }
        fn set(&self, key: &str, name: &str, _kind: &str, value: &str) -> Result<(), String> {
            for r in self.0.borrow_mut().iter_mut() { if r.0 == key && r.1 == name { r.3 = value.into() } }
            Ok(())
        }
    }
    fn nothing() -> Fake { Fake(RefCell::new(vec![])) }

    fn write(p: &Path, text: &str) { std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(p, text).unwrap(); }

    fn ctx<'a>(title: &'a str, folder: &'a Path, root: &Path, reg: &'a dyn Reg) -> Ctx<'a> {
        Ctx { title, folder: Some(folder), roots: vec![root.join("AppData/Local"), root.join("AppData/LocalLow"), root.join("AppData/Roaming"), root.join("Documents")], source: Source::Native, reg }
    }

    #[test]
    fn values_follow_the_style_the_game_uses() {
        assert_eq!(render("de", "en").as_deref(), Some("de"));
        assert_eq!(render("de", "en_US").as_deref(), Some("de_DE"));
        assert_eq!(render("de", "en-us").as_deref(), Some("de-de"));
        assert_eq!(render("fr", "English").as_deref(), Some("French"));
        assert_eq!(render("fr", "ENGLISH").as_deref(), Some("FRENCH"));
        assert_eq!(render("de", "english").as_deref(), Some("german"));
        assert_eq!(render("de", "Français").as_deref(), Some("Deutsch"));
        assert_eq!(render("de", "").as_deref(), Some("de"));
        assert_eq!(render("de", "2"), None);
        assert_eq!(render("de", "klingon"), None);
        assert_eq!(render("german", "en").as_deref(), Some("de"));
        assert_eq!(lang_token("pt-BR").as_deref(), Some("pt"));
        assert_eq!(lang_token("1920x1080"), None);
    }

    #[test]
    fn unreal_ini_is_found_as_sure() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("Games/Cool Game");
        std::fs::create_dir_all(g.join("CoolGame/Binaries")).unwrap();
        std::fs::create_dir_all(g.join("CoolGame/Content")).unwrap();
        std::fs::create_dir_all(g.join("Engine")).unwrap();
        write(&t.path().join("AppData/Local/CoolGame/Saved/Config/WindowsNoEditor/GameUserSettings.ini"), "[/Script/Engine.GameUserSettings]\nbUseVSync=False\n[Internationalization]\nCulture=en\n");
        let r = nothing();
        let f = detect(&ctx("Cool Game", &g, t.path(), &r));
        assert_eq!(f.engine, "unreal");
        let c = f.lang.iter().find(|c| c.key == "Culture").unwrap();
        assert_eq!((c.sure.as_str(), c.how.as_str(), c.current.as_str(), c.section.as_str()), ("sure", "file", "en", "Internationalization"));
        assert!(f.lang.iter().any(|c| c.how == "arg" && c.file == "-culture={code}"));
        // writing changes the one value and keeps the original once
        assert!(apply_file(c, Want::Lang("de")).unwrap());
        let file = PathBuf::from(&c.file);
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "[/Script/Engine.GameUserSettings]\nbUseVSync=False\n[Internationalization]\nCulture=de\n");
        assert!(!apply_file(c, Want::Lang("de")).unwrap());
        assert!(apply_file(c, Want::Original).unwrap());
        assert!(std::fs::read_to_string(&file).unwrap().contains("Culture=en"));
    }

    #[test]
    fn unreal_without_the_key_offers_to_add_it() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("Cool Game");
        std::fs::create_dir_all(g.join("CoolGame/Binaries")).unwrap();
        std::fs::create_dir_all(g.join("CoolGame/Content")).unwrap();
        write(&g.join("CoolGame/Saved/Config/Windows/GameUserSettings.ini"), "[Sound]\nVolume=1\n");
        let r = nothing();
        let f = detect(&ctx("Cool Game", &g, t.path(), &r));
        let c = f.lang.iter().find(|c| c.key == "Culture").unwrap();
        assert_eq!(c.sure, "likely");
        assert!(apply_file(&Cand { sure: "sure".into(), ..c.clone() }, Want::Lang("de")).unwrap());
        assert!(std::fs::read_to_string(&c.file).unwrap().contains("Culture = de"));
    }

    #[test]
    fn unity_prefs_come_from_a_fake_registry() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("Tiny Quest");
        write(&g.join("TinyQuest_Data/app.info"), "Little Studio\nTiny Quest\n");
        write(&g.join("TinyQuest_Data/globalgamemanagers"), "x");
        let key = "Software\\Little Studio\\Tiny Quest";
        let r = Fake(RefCell::new(vec![
            (key.into(), "Language_h1234".into(), "REG_BINARY".into(), "English".into()),
            (key.into(), "PlayerName_h99".into(), "REG_BINARY".into(), "Anna".into()),
            (key.into(), "Volume_h5".into(), "REG_DWORD".into(), "7".into()),
        ]));
        let f = detect(&ctx("Tiny Quest", &g, t.path(), &r));
        assert_eq!(f.engine, "unity");
        let l = f.lang.iter().find(|c| c.how == "registry").unwrap();
        assert_eq!((l.sure.as_str(), l.key.as_str(), l.current.as_str()), ("sure", "Language_h1234", "English"));
        let n = f.name.iter().find(|c| c.how == "registry").unwrap();
        assert_eq!((n.sure.as_str(), n.key.as_str()), ("likely", "PlayerName_h99"));
        assert!(!f.lang.iter().any(|c| c.key.starts_with("Volume")));
        assert_eq!(unity_base("Language_h1234"), "Language");
        assert_eq!(unity_base("some_hat"), "some_hat");
        // set through the fake, the original comes back
        assert_eq!(apply_registry(&r, l, Want::Lang("de"), None).unwrap().as_deref(), Some("English"));
        assert_eq!(r.list(key).iter().find(|v| v.name == "Language_h1234").unwrap().value, "German");
        assert_eq!(apply_registry(&r, l, Want::Original, Some("English")).unwrap().as_deref(), Some("German"));
        assert_eq!(r.list(key).iter().find(|v| v.name == "Language_h1234").unwrap().value, "English");
    }

    #[test]
    fn renpy_is_recognised_and_reported_as_unwritable() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("Sweet Novel");
        write(&g.join("game/script_version.txt"), "(7, 5, 0)");
        write(&g.join("game/tl/german/x.rpy"), "# t");
        std::fs::create_dir_all(g.join("game/tl/french")).unwrap();
        let r = nothing();
        let f = detect(&ctx("Sweet Novel", &g, t.path(), &r));
        assert_eq!(f.engine, "renpy");
        let c = f.lang.iter().find(|c| c.how == "binary").unwrap();
        assert_eq!(c.sure, "sure");
        assert!(c.current.contains("german") && c.current.contains("french"));
        assert!(apply_file(c, Want::Lang("de")).is_err());
    }

    #[test]
    fn minecraft_options_txt_is_found_and_written() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("mc");
        write(&g.join("options.txt"), "version:3\nlang:en_us\nfov:0.5\n");
        let r = nothing();
        let f = detect(&ctx("Minecraft", &g, t.path(), &r));
        assert_eq!(f.engine, "minecraft");
        let c = f.lang.iter().find(|c| c.key == "lang").unwrap();
        assert_eq!((c.sure.as_str(), c.sep.as_str(), c.current.as_str()), ("sure", ":", "en_us"));
        assert!(apply_file(c, Want::Lang("de")).unwrap());
        assert_eq!(std::fs::read_to_string(g.join("options.txt")).unwrap(), "version:3\nlang:de_de\nfov:0.5\n");
    }

    #[test]
    fn a_generic_ini_gives_language_sure_and_name_only_likely() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("Old Game");
        write(&g.join("settings.ini"), "[General]\r\nLanguage=English\r\nPlayerName=Old\r\nResolution=1920x1080\r\nVoiceLanguage=English\r\n");
        let r = nothing();
        let f = detect(&ctx("Old Game", &g, t.path(), &r));
        let l = f.lang.iter().find(|c| c.key == "Language").unwrap();
        assert_eq!(l.sure, "sure");
        assert!(!f.lang.iter().any(|c| c.key == "VoiceLanguage"));
        let n = f.name.iter().find(|c| c.key == "PlayerName").unwrap();
        assert_eq!(n.sure, "likely");
        assert!(!f.name.iter().any(|c| c.key == "Resolution"));
        assert!(apply_file(l, Want::Lang("fr")).unwrap());
        assert!(apply_file(n, Want::Name("Anna Maria")).unwrap());
        let now = std::fs::read_to_string(g.join("settings.ini")).unwrap();
        assert!(now.contains("Language=French") && now.contains("PlayerName=Anna Maria") && now.contains("VoiceLanguage=English") && now.contains("\r\n"));
        // the player has no setting of their own: both values come back, nothing else is touched
        assert!(apply_file(l, Want::Original).unwrap() && apply_file(n, Want::Original).unwrap());
        let back = std::fs::read_to_string(g.join("settings.ini")).unwrap();
        assert!(back.contains("Language=English") && back.contains("PlayerName=Old") && back.contains("Resolution=1920x1080"));
    }

    #[test]
    fn a_json_config_is_changed_in_place() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("Json Game");
        write(&g.join("config.json"), "{\n  \"audio\": { \"volume\": 3 },\n  \"ui\": { \"language\": \"en-US\", \"nickname\": \"Zed\" }\n}\n");
        let r = nothing();
        let f = detect(&ctx("Json Game", &g, t.path(), &r));
        let l = f.lang.iter().find(|c| c.key == "language").unwrap();
        assert_eq!((l.sure.as_str(), l.section.as_str(), l.sep.as_str()), ("sure", "ui", "json"));
        let n = f.name.iter().find(|c| c.key == "nickname").unwrap();
        assert!(apply_file(l, Want::Lang("de")).unwrap() && apply_file(n, Want::Name("Mia")).unwrap());
        assert_eq!(std::fs::read_to_string(g.join("config.json")).unwrap(), "{\n  \"audio\": { \"volume\": 3 },\n  \"ui\": { \"language\": \"de-DE\", \"nickname\": \"Mia\" }\n}\n");
    }

    #[test]
    fn xml_prefs_and_cfg_lines_are_read_and_written() {
        let items = scan_text("prefs", "<?xml version=\"1.0\"?>\n<unity_prefs version_major=\"1\">\n<pref name=\"Language\" type=\"string\">English</pref>\n<pref name=\"Vol\" type=\"int\">3</pref>\n</unity_prefs>\n");
        assert_eq!(items.iter().find(|i| i.key == "Language").map(|i| i.value.as_str()), Some("English"));
        let c = Cand { what: "lang".into(), key: "Language".into(), sep: "pref".into(), ..Default::default() };
        let text = "<pref name=\"Language\" type=\"string\">English</pref>";
        assert_eq!(set_in_text(text, &c, None, "German").unwrap(), "<pref name=\"Language\" type=\"string\">German</pref>");
        let cfg = scan_text("config.cfg", "name \"Player\"\nfov 90\n");
        assert_eq!(cfg.iter().find(|i| i.key == "name").map(|i| (i.value.as_str(), i.sep)), Some(("Player", " ")));
        let c2 = Cand { what: "name".into(), key: "name".into(), sep: " ".into(), ..Default::default() };
        assert_eq!(set_in_text("name \"Player\"\nfov 90\n", &c2, None, "Mia").unwrap(), "name \"Mia\"\nfov 90\n");
        assert_eq!(name_class("", "name", "Player", "source"), Some("likely"));
        assert_eq!(name_class("Display", "name", "Player", ""), Some("guess"));
    }

    #[test]
    fn a_game_in_a_wine_prefix_finds_its_settings_in_the_prefix_user_folder() {
        let t = tempfile::tempdir().unwrap();
        let dc = t.path().join("Games/Heroic/Prefixes/Wine Game/pfx/drive_c");
        let g = dc.join("Program Files/Wine Game");
        write(&g.join("WineGame.exe"), "x");
        write(&dc.join("users/steamuser/AppData/Local/WineGame/Saved/Config/WindowsNoEditor/GameUserSettings.ini"), "[Internationalization]\nCulture=en\n");
        write(&dc.join("users/steamuser/Documents/My Games/Wine Game/profile.ini"), "[Player]\nPlayerName=Tux\n");
        let roots: Vec<PathBuf> = wine_roots(&drive_c_of(&g).unwrap());
        assert!(roots.iter().any(|r| r.ends_with("AppData/Local")));
        assert_eq!(prefixes_for("Wine Game", Some(&g), t.path()), vec![dc.clone()]);
        let r = nothing();
        let c = Ctx { title: "Wine Game", folder: Some(&g), roots, source: Source::Native, reg: &r };
        let f = detect(&c);
        let l = f.lang.iter().find(|c| c.key == "Culture").unwrap();
        assert!(l.file.contains("steamuser") && l.sure == "sure");
        assert!(f.name.iter().any(|c| c.key == "PlayerName" && c.file.contains("My Games")));
        assert!(apply_file(l, Want::Lang("fr")).unwrap());
    }

    #[test]
    fn a_microsoft_store_game_is_written_in_local_state_but_only_read_in_windowsapps() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("XboxGames/Cool Quest/Content");
        write(&g.join("CoolQuest.exe"), "x");
        write(&t.path().join("AppData/Local/Packages/Studio.CoolQuest_8wekyb3d8bbwe/LocalState/settings.json"), "{\"language\": \"en-US\", \"playerName\": \"Kim\"}");
        let r = nothing();
        let c = Ctx { title: "Cool Quest", folder: Some(&g), roots: vec![t.path().join("AppData/Local/Packages")], source: Source::Xbox, reg: &r };
        let f = detect(&c);
        let l = f.lang.iter().find(|c| c.key == "language").unwrap();
        assert_eq!((l.how.as_str(), l.sure.as_str()), ("file", "sure"));
        assert!(f.name.iter().any(|c| c.key == "playerName"));
        assert!(apply_file(l, Want::Lang("de")).unwrap());
        // the protected game folder itself: found, shown as read only, never written
        let wa = t.path().join("WindowsApps/Studio.CoolQuest_1.0_x64__8wekyb3d8bbwe");
        write(&wa.join("config.ini"), "Language=English\n");
        let c2 = Ctx { title: "Cool Quest", folder: Some(&wa), roots: vec![], source: Source::Xbox, reg: &r };
        let f2 = detect(&c2);
        let ro = f2.lang.iter().find(|c| c.key == "Language").unwrap();
        assert_eq!(ro.how, "info");
        assert!(apply_file(&Cand { how: "file".into(), ..ro.clone() }, Want::Lang("de")).is_err());
        assert_eq!(std::fs::read_to_string(wa.join("config.ini")).unwrap(), "Language=English\n");
        assert!(why_none("lang", Some(&wa), &Found::default()).contains("protects"));
    }

    #[test]
    fn anti_cheat_online_and_emulator_games_are_skipped_and_cracks_are_never_touched() {
        let t = tempfile::tempdir().unwrap();
        // anti-cheat folder: the shared verdict says no
        let ac = t.path().join("ac");
        std::fs::create_dir_all(ac.join("EasyAntiCheat")).unwrap();
        write(&ac.join("settings.ini"), "Language=English\n");
        let v = crate::spielerspiel::verdict_for("Some Shooter", "game.exe", None, None, crate::filepatch::anticheat_found(&ac).as_deref(), None);
        assert_eq!(v.kind, "anticheat");
        // Steam emulator folder: the verdict says crack, and the file itself is refused
        let emu = t.path().join("emu");
        write(&emu.join("steam_settings/configs.user.ini"), "[user::general]\naccount_name=Someone\nLanguage=english\n");
        write(&emu.join("steam_emu.ini"), "[Settings]\nLanguage=english\n");
        write(&emu.join("game.ini"), "Language=English\n");
        let crack = crate::playername::crack_found(&emu);
        assert!(crack.is_some());
        assert_eq!(crate::spielerspiel::verdict_for("Some Game", "game.exe", None, None, None, crack.as_deref()).kind, "crack");
        let before = std::fs::read_to_string(emu.join("steam_emu.ini")).unwrap();
        for p in [emu.join("steam_settings/configs.user.ini"), emu.join("steam_emu.ini")] {
            let c = Cand { what: "lang".into(), how: "file".into(), file: p.to_string_lossy().to_string(), key: "Language".into(), sep: "=".into(), ..Default::default() };
            assert!(apply_file(&c, Want::Lang("de")).is_err());
        }
        assert_eq!(std::fs::read_to_string(emu.join("steam_emu.ini")).unwrap(), before);
        // the detector does not even read those files
        let r = nothing();
        let f = detect(&ctx("Some Game", &emu, t.path(), &r));
        assert!(f.files.iter().all(|(p, _)| !p.to_string_lossy().contains("steam_settings") && !p.to_string_lossy().contains("steam_emu")));
        // a game that is online by title
        assert_eq!(crate::spielerspiel::verdict_for("Fortnite", "x.exe", None, None, None, None).kind, "online");
    }
}
