//! Language options read from a game's own folder, for games the shipped database does not know.
//! Only what the files or the engine's documentation prove is offered. The scan is bounded (depth,
//! entries, file size) and must not run while the app is locked.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Clone, Debug, PartialEq)]
pub enum How {
    /// Ren'Py reads RENPY_LANGUAGE (renpy.org/doc/html/translation.html)
    Renpy,
    /// `-culture=xx`; `proven`: the game has the culture folders on disk
    Unreal { proven: bool },
    /// `--language xx` (Godot command line reference)
    Godot,
    /// one `key = value` line of a settings file in the game folder
    Ini { file: PathBuf, key: String },
    /// nothing to change: the languages GOG installed
    Gog { installed: String },
}

#[derive(Clone, Debug)]
pub struct Found {
    pub how: How,
    /// language code -> folder name, culture or value to write
    pub values: BTreeMap<String, String>,
    /// where this comes from, relative to the game folder
    pub from: String,
}

/// (code, names a game may use for it)
const NAMES: [(&str, &[&str]); 15] = [
    ("en", &["english"]), ("de", &["german", "deutsch"]), ("fr", &["french", "francais", "français"]),
    ("es", &["spanish", "espanol", "español"]), ("it", &["italian", "italiano"]), ("pt", &["portuguese", "portugues", "português", "brazilian"]),
    ("pl", &["polish", "polski"]), ("ru", &["russian"]), ("ja", &["japanese"]), ("ko", &["korean", "koreana"]),
    ("zh", &["chinese", "schinese"]), ("nl", &["dutch"]), ("tr", &["turkish"]), ("sv", &["swedish"]), ("cs", &["czech"]),
];

#[derive(Clone, Copy, PartialEq, Debug)]
enum Style { Name, Short, Locale }

fn classify(t: &str) -> Option<(&'static str, Style)> {
    let l = t.to_lowercase();
    if let Some((c, _)) = NAMES.iter().find(|(_, n)| n.contains(&l.as_str())) { return Some((*c, Style::Name)) }
    let code = |s: &str| NAMES.iter().find(|(c, _)| *c == s).map(|(c, _)| *c);
    if let Some(c) = code(&l) { return Some((c, Style::Short)) }
    let (a, b) = l.split_once(['-', '_'])?;
    if !(b.len() == 2 || b == "hans") || !b.bytes().all(|x| x.is_ascii_alphabetic()) { return None }
    code(a).map(|c| (c, Style::Locale))
}

const MAX_ENTRIES: usize = 4000;
const MAX_FILE: u64 = 256 * 1024;

fn children(dir: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(dir).map(|r| r.flatten().take(MAX_ENTRIES).map(|e| e.path()).collect()).unwrap_or_default();
    v.sort();
    v
}

fn name_of(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default() }

fn rel(root: &Path, p: &Path) -> String { p.strip_prefix(root).unwrap_or(p).to_string_lossy().replace('\\', "/") }

/// An Unreal program sits in `<Project>/Binaries/<system>`: the game folder is above that.
pub fn root_of(folder: &Path) -> PathBuf {
    let binaries = folder.parent().filter(|p| name_of(p).eq_ignore_ascii_case("binaries"));
    binaries.and_then(|b| b.parent()).and_then(|project| project.parent()).map(Path::to_path_buf).unwrap_or_else(|| folder.to_path_buf())
}

fn renpy(root: &Path) -> Option<Found> {
    if !root.join("renpy").is_dir() { return None }
    let tl = root.join("game").join("tl");
    let mut values = BTreeMap::new();
    for d in children(&tl).into_iter().filter(|p| p.is_dir()) {
        let n = name_of(&d);
        if let Some((c, _)) = classify(&n) { values.entry(c.to_string()).or_insert(n); }
    }
    (!values.is_empty()).then(|| Found { how: How::Renpy, values, from: rel(root, &tl) })
}

fn unreal(root: &Path) -> Option<Found> {
    if !root.join("Engine").is_dir() { return None }
    let project = children(root).into_iter().find(|p| name_of(p) != "Engine" && p.join("Content").join("Paks").is_dir())?;
    let loc = project.join("Content").join("Localization");
    let mut values = BTreeMap::new();
    for target in children(&loc) {
        for d in children(&target).into_iter().filter(|p| p.is_dir()) {
            let n = name_of(&d);
            if let Some((c, _)) = classify(&n) { values.entry(c.to_string()).or_insert(n); }
        }
    }
    let proven = !values.is_empty();
    if !proven {
        values = NAMES.iter().map(|(c, _)| (c.to_string(), match *c { "pt" => "pt-BR", "zh" => "zh-Hans", c => c }.to_string())).collect();
    }
    Some(Found { how: How::Unreal { proven }, values, from: rel(root, if proven { &loc } else { &project }) })
}

fn godot(exe: &Path) -> Option<Found> {
    use std::io::Read;
    let pck = exe.with_extension("pck");
    let mut magic = [0u8; 4];
    std::fs::File::open(&pck).ok()?.read_exact(&mut magic).ok()?;
    if &magic != b"GDPC" { return None }
    let values = NAMES.iter().map(|(c, _)| (c.to_string(), c.to_string())).collect();
    Some(Found { how: How::Godot, values, from: name_of(&pck) })
}

/// Files of stores, copy protection and emulators are never read or written.
fn off_limits(name: &str) -> bool {
    const NOT: [&str; 17] = ["steam", "emu", "crack", "onlinefix", "cream", "codex", "ali213", "cpy", "goggame", "galaxy", "uplay", "ubisoft", "denuvo", "easyanticheat", "battleye", "goldberg", "rune"];
    let n = name.to_lowercase();
    NOT.iter().any(|x| n.contains(x))
}

/// The value part of a `key = value` line, without quotes.
fn value_of<'a>(line: &'a str, key: &str) -> Option<&'a str> {
    let (k, v) = line.split_once('=')?;
    if !k.trim().eq_ignore_ascii_case(key) { return None }
    let v = v.trim();
    Some(v.strip_prefix('"').and_then(|x| x.strip_suffix('"')).unwrap_or(v))
}

const KEYS: [&str; 5] = ["language", "lang", "locale", "culture", "slanguage"];
const DIRS: [&str; 9] = ["lang", "langs", "language", "languages", "locale", "locales", "localization", "localisation", "i18n"];

fn walk(dir: &Path, depth: usize, budget: &mut usize, files: &mut Vec<(usize, PathBuf)>, evidence: &mut Vec<(&'static str, Style, String)>) {
    let in_lang_dir = DIRS.contains(&name_of(dir).to_lowercase().as_str());
    for p in children(dir) {
        if *budget == 0 { return }
        *budget -= 1;
        let n = name_of(&p);
        if off_limits(&n) { continue }
        let is_dir = p.is_dir();
        if in_lang_dir {
            let stem = if is_dir { n.clone() } else { p.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default() };
            if let Some((c, s)) = classify(&stem) { evidence.push((c, s, stem)) }
        }
        if is_dir {
            if depth > 0 { walk(&p, depth - 1, budget, files, evidence) }
        } else if p.extension().map(|e| e.eq_ignore_ascii_case("ini") || e.eq_ignore_ascii_case("cfg")).unwrap_or(false) && std::fs::metadata(&p).map(|m| m.len() <= MAX_FILE).unwrap_or(false) {
            files.push((3 - depth.min(3), p));
        }
    }
}

/// The evidence token written the way the current value is written.
fn like(current: &str, token: &str, style: Style) -> String {
    if style == Style::Locale {
        let sep = if current.contains('_') { "_" } else { "-" };
        return token.replace(['-', '_'], sep);
    }
    if current.chars().all(|c| !c.is_uppercase()) { token.to_lowercase() }
    else if current.chars().all(|c| !c.is_lowercase()) { token.to_uppercase() }
    else { let mut c = token.chars(); c.next().map(|f| f.to_uppercase().collect::<String>() + &c.as_str().to_lowercase()).unwrap_or_default() }
}

/// A settings file that names a language, next to language files that show which others exist.
fn ini(root: &Path) -> Option<Found> {
    let (mut files, mut evidence, mut budget) = (Vec::new(), Vec::new(), MAX_ENTRIES);
    walk(root, 3, &mut budget, &mut files, &mut evidence);
    if evidence.is_empty() { return None }
    files.sort();
    for (_, file) in files.into_iter().take(40) {
        let Ok(text) = crate::configs::read(&file.to_string_lossy()) else { continue };
        for line in text.lines() {
            let Some((key, _)) = line.split_once('=') else { continue };
            let key = key.trim();
            if !KEYS.iter().any(|k| key.eq_ignore_ascii_case(k)) { continue }
            let Some(current) = value_of(line, key) else { continue };
            let Some((code, style)) = classify(current) else { continue };
            // the current language must be among the files, which ties the key to them
            if !evidence.iter().any(|(c, s, _)| *c == code && *s == style) { continue }
            let mut values = BTreeMap::new();
            for (c, s, token) in &evidence {
                if *s == style { values.entry(c.to_string()).or_insert_with(|| if *c == code { current.to_string() } else { like(current, token, style) }); }
            }
            if values.len() < 2 { continue }
            let from = rel(root, &file);
            return Some(Found { how: How::Ini { file, key: key.to_string() }, values, from });
        }
    }
    None
}

fn gog(root: &Path) -> Option<Found> {
    for p in children(root) {
        let n = name_of(&p);
        if !(n.starts_with("goggame-") && n.ends_with(".info")) || !std::fs::metadata(&p).map(|m| m.len() <= MAX_FILE).unwrap_or(false) { continue }
        let v: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&p).ok()?).ok()?;
        let list: Vec<&str> = v.get("languages").and_then(|l| l.as_array()).map(|a| a.iter().filter_map(|x| x.as_str()).collect()).unwrap_or_default();
        if list.is_empty() { continue }
        return Some(Found { how: How::Gog { installed: list.join(", ") }, values: BTreeMap::new(), from: n });
    }
    None
}

/// What the game at `folder` (its program `exe`) offers, or None.
pub fn scan(exe: &Path, folder: &Path) -> Option<Found> {
    let root = root_of(folder);
    // never anything inside Steam's library folders
    if root.components().any(|c| c.as_os_str().eq_ignore_ascii_case("steamapps")) { return None }
    renpy(&root).or_else(|| unreal(&root)).or_else(|| godot(exe)).or_else(|| ini(&root)).or_else(|| gog(&root))
}

/// Writes the value into the found line only, keeping the original file once. Whether anything changed.
pub fn write_ini(file: &Path, key: &str, value: &str) -> Result<bool, String> {
    let f = file.to_string_lossy().to_string();
    let text = crate::configs::read(&f)?;
    let mut out = String::with_capacity(text.len());
    let mut done = false;
    for line in text.split_inclusive('\n') {
        let body = line.trim_end_matches(['\r', '\n']);
        match value_of(body, key).filter(|v| !done && classify(v).is_some()) {
            Some(old) => {
                done = true;
                let at = body.rfind(old).unwrap_or(body.len());
                out.push_str(&body[..at]);
                out.push_str(value);
                out.push_str(&line[at + old.len()..]);
            }
            None => out.push_str(line),
        }
    }
    if !done || out == text { return Ok(false) }
    crate::configs::write(&f, &out)?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(root: &Path, p: &str, text: &str) {
        let f = root.join(p);
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(f, text).unwrap();
    }

    #[test]
    fn a_settings_key_with_language_files_is_found_written_and_restored() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        put(r, "config/game.ini", "[General]\r\nLanguage=\"English\"\r\nVolume=5\r\n");
        put(r, "Localization/english.txt", "x");
        put(r, "Localization/german.txt", "x");
        let f = scan(&r.join("game.exe"), r).unwrap();
        assert_eq!(f.values.get("de").map(String::as_str), Some("German"));
        assert_eq!(f.from, "config/game.ini");
        let How::Ini { file, key } = f.how else { panic!() };
        assert!(write_ini(&file, &key, "German").unwrap());
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "[General]\r\nLanguage=\"German\"\r\nVolume=5\r\n");
        crate::configs::restore(&file.to_string_lossy()).unwrap();
        assert!(std::fs::read_to_string(&file).unwrap().contains("English"));
    }

    #[test]
    fn nothing_is_offered_without_proof_or_from_emulator_files() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        // a key without language files
        put(r, "game.ini", "language=english\n");
        assert!(scan(&r.join("game.exe"), r).is_none());
        // language files in another style than the value
        put(r, "lang/de.json", "{}");
        put(r, "lang/en.json", "{}");
        assert!(scan(&r.join("game.exe"), r).is_none());
        std::fs::remove_file(r.join("game.ini")).unwrap();
        put(r, "steam_emu.ini", "language=en\n");
        assert!(scan(&r.join("game.exe"), r).is_none());
    }

    #[test]
    fn engines_are_recognised() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        put(r, "renpy/common.rpy", "");
        put(r, "game/tl/german/script.rpy", "");
        let f = scan(&r.join("a.exe"), r).unwrap();
        assert_eq!((f.how, f.values.get("de").map(String::as_str)), (How::Renpy, Some("german")));

        let u = tempfile::tempdir().unwrap();
        let r = u.path();
        put(r, "Engine/x", "");
        put(r, "Game/Content/Paks/a.pak", "");
        let bin = r.join("Game/Binaries/Win64");
        let f = scan(&bin.join("g.exe"), &bin).unwrap();
        assert_eq!(f.how, How::Unreal { proven: false });
        put(r, "Game/Content/Localization/Game/de-DE/Game.locres", "");
        let f = scan(&bin.join("g.exe"), &bin).unwrap();
        assert_eq!((f.how, f.values.len()), (How::Unreal { proven: true }, 1));

        let g = tempfile::tempdir().unwrap();
        put(g.path(), "g.pck", "GDPCxxxx");
        assert_eq!(scan(&g.path().join("g.exe"), g.path()).unwrap().how, How::Godot);
    }

    #[test]
    fn gog_languages_are_only_shown() {
        let t = tempfile::tempdir().unwrap();
        put(t.path(), "goggame-1.info", r#"{"gameId":"1","languages":["en-US","de-DE"]}"#);
        let f = scan(&t.path().join("a.exe"), t.path()).unwrap();
        assert_eq!(f.how, How::Gog { installed: "en-US, de-DE".into() });
        assert!(f.values.is_empty());
    }
}
