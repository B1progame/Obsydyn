//! A bought Steam game's language, changed from Obsydyn. Steam keeps it per game in
//! `steamapps/appmanifest_<appid>.acf`: `"UserConfig" { "language" "german" }` (and the same in
//! `"MountedConfig"`). Steam rewrites that file while it runs, so Steam is closed first (cleanly,
//! with `steam -shutdown`, after the person agreed), only the language value is edited (a `.bak`
//! of the original is kept once) and Steam is started again; Steam downloads missing language files
//! itself. When the manifest cannot be edited safely, the game's page in Steam opens instead.
//! Files of cracks and emulators are never touched: a game folder that has them shows nothing.
//! Sources and what is verified: docs/research/game-language.md.

use crate::{err, Shared};
use obsydyn_core::GameId;
use serde::Serialize;
use std::path::{Path, PathBuf};

// ---- Steam's language names ----

/// (name in the store's language list, Steam's own name for the language, label shown)
const NAMES: [(&str, &str, &str); 30] = [
    ("English", "english", "English"), ("German", "german", "Deutsch"), ("French", "french", "Français"),
    ("Italian", "italian", "Italiano"), ("Spanish - Spain", "spanish", "Español (España)"), ("Spanish - Latin America", "latam", "Español (Latinoamérica)"),
    ("Portuguese - Brazil", "brazilian", "Português (Brasil)"), ("Portuguese - Portugal", "portuguese", "Português (Portugal)"), ("Polish", "polish", "Polski"),
    ("Russian", "russian", "Русский"), ("Japanese", "japanese", "日本語"), ("Korean", "koreana", "한국어"),
    ("Simplified Chinese", "schinese", "简体中文"), ("Traditional Chinese", "tchinese", "繁體中文"), ("Dutch", "dutch", "Nederlands"),
    ("Turkish", "turkish", "Türkçe"), ("Swedish", "swedish", "Svenska"), ("Czech", "czech", "Čeština"),
    ("Arabic", "arabic", "العربية"), ("Bulgarian", "bulgarian", "Български"), ("Danish", "danish", "Dansk"),
    ("Finnish", "finnish", "Suomi"), ("Greek", "greek", "Ελληνικά"), ("Hungarian", "hungarian", "Magyar"),
    ("Norwegian", "norwegian", "Norsk"), ("Romanian", "romanian", "Română"), ("Thai", "thai", "ไทย"),
    ("Ukrainian", "ukrainian", "Українська"), ("Vietnamese", "vietnamese", "Tiếng Việt"), ("Spanish", "spanish", "Español"),
];

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct SteamLang { pub api: String, pub label: String }

/// Steam's name for a store language name ("Spanish - Spain" is "spanish"). Unknown names give None.
pub fn api_name(store_name: &str) -> Option<&'static str> {
    NAMES.iter().find(|n| n.0.eq_ignore_ascii_case(store_name.trim())).map(|n| n.1)
}

pub fn label_of(api: &str) -> String { NAMES.iter().find(|n| n.1 == api).map(|n| n.2.to_string()).unwrap_or_else(|| api.to_string()) }

/// The store's language list as Steam names, without repeats.
pub fn available(store_names: &[String]) -> Vec<SteamLang> {
    let mut out: Vec<SteamLang> = Vec::new();
    for n in store_names {
        if let Some(a) = api_name(n) { if !out.iter().any(|l| l.api == a) { out.push(SteamLang { api: a.into(), label: label_of(a) }) } }
    }
    out
}

// ---- the manifest text ----

#[allow(dead_code)]
enum Tok { Str(usize, usize), Open(usize), Close(usize) }

/// The quoted strings (content ranges) and braces of Valve's text format.
fn tokens(t: &str) -> Vec<Tok> {
    let b = t.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'"' => {
                let s = i + 1;
                i += 1;
                while i < b.len() && b[i] != b'"' { if b[i] == b'\\' { i += 1 } i += 1 }
                out.push(Tok::Str(s, i.min(b.len())));
                i += 1;
            }
            b'{' => { out.push(Tok::Open(i)); i += 1 }
            b'}' => { out.push(Tok::Close(i)); i += 1 }
            b'/' if b.get(i + 1) == Some(&b'/') => { while i < b.len() && b[i] != b'\n' { i += 1 } }
            _ => i += 1,
        }
    }
    out
}

/// The token range (after the opening brace, up to the closing one) of a top-level section of the app state.
fn block(t: &str, toks: &[Tok], name: &str) -> Option<(usize, usize)> {
    let mut depth = 0usize;
    let mut i = 0;
    while i < toks.len() {
        match &toks[i] {
            Tok::Open(_) => depth += 1,
            Tok::Close(_) => depth = depth.saturating_sub(1),
            Tok::Str(s, e) if depth == 1 && &t[*s..*e] == name && matches!(toks.get(i + 1), Some(Tok::Open(_))) => {
                let start = i + 2;
                let mut d = 1usize;
                let mut j = start;
                while j < toks.len() {
                    match toks[j] { Tok::Open(_) => d += 1, Tok::Close(_) => { d -= 1; if d == 0 { return Some((start, j)) } } _ => {} }
                    j += 1;
                }
                return None;
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// `language` inside one section: the value's byte range and its text.
fn language_in(t: &str, toks: &[Tok], range: (usize, usize)) -> Option<(usize, usize)> {
    let mut d = 0usize;
    let mut i = range.0;
    while i < range.1 {
        match &toks[i] {
            Tok::Open(_) => d += 1,
            Tok::Close(_) => d = d.saturating_sub(1),
            Tok::Str(s, e) if d == 0 && t[*s..*e].eq_ignore_ascii_case("language") => {
                if let Some(Tok::Str(vs, ve)) = toks.get(i + 1) { if i + 1 < range.1 { return Some((*vs, *ve)) } }
            }
            _ => {}
        }
        i += 1;
    }
    None
}

/// The language the manifest has now (the user's setting; "" when the section has none).
pub fn current(text: &str) -> Option<String> {
    let toks = tokens(text);
    let r = block(text, &toks, "UserConfig")?;
    Some(language_in(text, &toks, r).map(|(s, e)| text[s..e].to_string()).unwrap_or_default())
}

fn only_plain(lang: &str) -> bool { !lang.is_empty() && lang.len() < 24 && lang.chars().all(|c| c.is_ascii_lowercase()) }

/// Sets the language in `UserConfig` (which must exist) and in `MountedConfig` (when it exists).
/// Only the value is replaced; a missing `language` line is added with the neighbours' indentation.
/// Every other byte stays as it was.
pub fn set_language(text: &str, lang: &str) -> Result<String, String> {
    if !only_plain(lang) { return Err("not a Steam language name".into()) }
    let mut cur = text.to_string();
    for (section, required) in [("UserConfig", true), ("MountedConfig", false)] {
        let toks = tokens(&cur);
        let Some(r) = block(&cur, &toks, section) else {
            if required { return Err("The manifest has no UserConfig section".into()) } else { continue }
        };
        if let Some((s, e)) = language_in(&cur, &toks, r) { cur.replace_range(s..e, lang); continue }
        // add the line before the closing brace, indented like the closing brace's line plus one tab
        let Tok::Close(close) = toks[r.1] else { return Err("bad manifest".into()) };
        let line_start = cur[..close].rfind('\n').map(|i| i + 1).unwrap_or(0);
        let indent: String = cur[line_start..close].chars().take_while(|c| *c == '\t' || *c == ' ').collect();
        let eol = if cur.contains("\r\n") { "\r\n" } else { "\n" };
        let line = format!("{indent}\t\"language\"\t\t\"{lang}\"{eol}");
        let at = if cur[line_start..close].trim().is_empty() { line_start } else { close };
        let line = if at == close { format!("{eol}{line}{indent}") } else { line };
        cur.insert_str(at, &line);
    }
    Ok(cur)
}

// ---- files of cracks and emulators: nothing is shown or touched ----

/// Whether the game folder has files of a crack or an emulator for Steam.
pub fn emu_found(folder: &Path) -> bool {
    const NAMES: [&str; 8] = ["steam_emu.ini", "steam_settings", "cream_api.ini", "creamapi.ini", "steamclient_loader.exe", "codex.ini", "goldberg", "smartsteamemu.ini"];
    fn look(dir: &Path, depth: usize) -> bool {
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let n = e.file_name().to_string_lossy().to_lowercase();
            if NAMES.iter().any(|x| n == *x || n.starts_with("steam_emu")) { return true }
            if depth > 0 && e.path().is_dir() && look(&e.path(), depth - 1) { return true }
        }
        false
    }
    look(folder, 2)
}

// ---- the manifest file and Steam ----

pub fn manifest_in(libraries: &[PathBuf], appid: &str) -> Option<PathBuf> {
    libraries.iter().map(|l| l.join(format!("appmanifest_{appid}.acf"))).find(|p| p.is_file())
}

fn bak_of(p: &Path) -> PathBuf { let mut s = p.as_os_str().to_owned(); s.push(".bak"); PathBuf::from(s) }

/// Writes the new text; the original is kept once in `<file>.bak`.
pub fn write_manifest(p: &Path, new: &str) -> Result<(), String> {
    let bak = bak_of(p);
    if !bak.exists() { std::fs::copy(p, &bak).map_err(|e| format!("Could not back up the manifest: {e}"))?; }
    std::fs::write(p, new).map_err(err)
}

/// Puts the original manifest back.
pub fn restore_manifest(p: &Path) -> Result<(), String> {
    let bak = bak_of(p);
    if !bak.is_file() { return Err("There is no original to restore".into()) }
    std::fs::copy(&bak, p).map_err(err)?;
    std::fs::remove_file(&bak).map_err(err)
}

fn steam_running() -> bool { obsydyn_core::host::program_running(&["steam.exe", "steam"]) }

fn steam_exe() -> Option<PathBuf> {
    if cfg!(windows) { crate::sources::steam_roots().into_iter().map(|r| r.join("steam.exe")).find(|p| p.is_file()) } else { crate::proton::on_path("steam") }
}

/// Steam ends itself cleanly (`steam -shutdown`); waits until its process is gone.
fn shutdown_steam() -> Result<(), String> {
    let exe = steam_exe().ok_or("Steam was not found")?;
    steam_at(&exe).arg("-shutdown").spawn().map_err(|e| format!("Could not ask Steam to close: {e}"))?;
    for _ in 0..90 {
        std::thread::sleep(std::time::Duration::from_millis(1000));
        if !steam_running() { std::thread::sleep(std::time::Duration::from_millis(1500)); return Ok(()) }
    }
    Err("Steam did not close in time. Nothing was changed.".into())
}

fn start_steam() { if let Some(exe) = steam_exe() { let _ = steam_at(&exe).spawn(); } }

/// Steam's path is the host's: a Flatpak starts it there.
fn steam_at(exe: &std::path::Path) -> std::process::Command {
    if cfg!(windows) { std::process::Command::new(exe) } else { obsydyn_core::host::command(exe) }
}

/// Before a start: the player's own language in the manifest, but only while Steam is closed (Steam rewrites
/// the file while it runs, and Obsydyn does not close Steam on its own). Ok(true): changed. Ok(false): already so.
pub fn set_quietly(g: &obsydyn_core::Game, lang: &str) -> Result<bool, String> {
    let appid = appid_of(g)?;
    if !only_plain(lang) { return Err("not a Steam language name".into()) }
    if crate::game_folder(g).as_deref().map(emu_found).unwrap_or(false) { return Err("Steam emulator files are never touched".into()) }
    let path = manifest_in(&crate::sources::steam_libraries(), &appid).ok_or("no manifest found")?;
    let text = std::fs::read_to_string(&path).map_err(err)?;
    if current(&text).as_deref() == Some(lang) { return Ok(false) }
    if steam_running() { return Err("Steam is running, so the language stays as it is".into()) }
    let new = set_language(&text, lang)?;
    write_manifest(&path, &new)?;
    Ok(true)
}

// ---- commands ----

#[derive(Serialize)]
pub struct SteamLangInfo {
    /// a crack or emulator is in the game folder: show nothing
    pub emu: bool,
    pub manifest: bool,
    /// Steam's name of the language set now
    pub current: Option<String>,
    pub backup: bool,
    pub running: bool,
    pub available: Vec<SteamLang>,
}

fn appid_of(g: &obsydyn_core::Game) -> Result<String, String> {
    if g.source != obsydyn_core::Source::Steam { return Err("This is not a Steam game".into()) }
    g.native_id.clone().filter(|i| !i.is_empty() && i.chars().all(|c| c.is_ascii_digit())).ok_or_else(|| "unknown Steam app".to_string())
}

#[tauri::command]
pub async fn steam_lang_info(app: Shared<'_>, id: String) -> Result<SteamLangInfo, String> {
    let g = { let a = app.lock().map_err(err)?; a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")? };
    let appid = appid_of(&g)?;
    let folder = crate::game_folder(&g);
    tauri::async_runtime::spawn_blocking(move || {
        let emu = folder.as_deref().map(emu_found).unwrap_or(false);
        let m = manifest_in(&crate::sources::steam_libraries(), &appid);
        let text = m.as_ref().and_then(|p| std::fs::read_to_string(p).ok());
        let names = if emu { Vec::new() } else { crate::gamelang::steam_language_names(&appid).unwrap_or_default() };
        SteamLangInfo { emu, manifest: m.is_some(), current: text.as_deref().and_then(current).filter(|c| !c.is_empty()), backup: m.as_ref().map(|p| bak_of(p).is_file()).unwrap_or(false), running: steam_running(), available: available(&names) }
    }).await.map_err(err)
}

fn game_of(app: &Shared, id: &str) -> Result<(obsydyn_core::Game, bool), String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id.to_string())).map_err(err)?.ok_or("unknown game")?;
    Ok((g, a.runs.contains_key(id)))
}

#[derive(Serialize)]
pub struct SetResult {
    /// done | needs_close (ask the person, then call again with confirmed) | fallback (Steam's own page was opened) | error
    pub status: &'static str,
    pub message: String,
}

fn res(status: &'static str, message: &str) -> SetResult { SetResult { status, message: message.into() } }

/// The steps: refuse cracks and running games, find and edit the text, close Steam when it runs (after the person agreed), write, start Steam.
fn change(g: obsydyn_core::Game, game_running: bool, lang: Option<&str>, confirmed: bool) -> Result<SetResult, String> {
    if game_running { return Ok(res("error", "Close the game first.")) }
    let appid = appid_of(&g)?;
    if crate::game_folder(&g).as_deref().map(emu_found).unwrap_or(false) { return Ok(res("error", "")) }
    let open_page = || { let _ = crate::free::open_url(&format!("steam://nav/games/details/{appid}")); };
    let fallback = |why: &str| { open_page(); res("fallback", &format!("{why} Steam's page for this game was opened instead: open Properties there, then Language.")) };
    let Some(path) = manifest_in(&crate::sources::steam_libraries(), &appid) else { return Ok(fallback("Obsydyn could not find this game's Steam manifest.")) };
    let Ok(text) = std::fs::read_to_string(&path) else { return Ok(fallback("The manifest could not be read.")) };
    let new = match lang {
        Some(l) => match set_language(&text, l) { Ok(n) => n, Err(_) => return Ok(fallback("This manifest has a form Obsydyn does not edit.")) },
        None => match std::fs::read_to_string(bak_of(&path)) { Ok(t) => t, Err(_) => return Ok(res("error", "There is no original language to go back to. Use Steam's Properties to change it.")) },
    };
    let running = steam_running();
    if running && !confirmed { return Ok(res("needs_close", "Steam will close briefly to switch the language.")) }
    if running { shutdown_steam()? }
    let r = match lang { Some(_) => write_manifest(&path, &new), None => restore_manifest(&path) };
    if running { start_steam() }
    r?;
    Ok(res("done", "Steam downloads the voice and text files of this language itself if they are not installed yet."))
}

/// Sets the game's language in its Steam manifest (see the module text for the steps).
#[tauri::command]
pub async fn steam_lang_set(app: Shared<'_>, id: String, lang: String, confirmed: bool) -> Result<SetResult, String> {
    let (g, running) = game_of(&app, &id)?;
    tauri::async_runtime::spawn_blocking(move || change(g, running, Some(&lang), confirmed)).await.map_err(err)?
}

/// Back to the language the game had before Obsydyn changed it (the `.bak` of the manifest).
#[tauri::command]
pub async fn steam_lang_reset(app: Shared<'_>, id: String, confirmed: bool) -> Result<SetResult, String> {
    let (g, running) = game_of(&app, &id)?;
    tauri::async_runtime::spawn_blocking(move || change(g, running, None, confirmed)).await.map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;

    const ACF: &str = "\"AppState\"\n{\n\t\"appid\"\t\t\"1817070\"\n\t\"Universe\"\t\t\"1\"\n\t\"name\"\t\t\"Marvel's Spider-Man Remastered\"\n\t\"StateFlags\"\t\t\"4\"\n\t\"InstalledDepots\"\n\t{\n\t\t\"1817071\"\n\t\t{\n\t\t\t\"manifest\"\t\t\"123\"\n\t\t}\n\t}\n\t\"UserConfig\"\n\t{\n\t\t\"language\"\t\t\"english\"\n\t\t\"BetaKey\"\t\t\"x\"\n\t}\n\t\"MountedConfig\"\n\t{\n\t\t\"language\"\t\t\"english\"\n\t}\n}\n";

    #[test]
    fn the_language_is_read_from_user_config() {
        assert_eq!(current(ACF).as_deref(), Some("english"));
        assert_eq!(current("\"AppState\"\n{\n\t\"UserConfig\"\n\t{\n\t}\n}\n").as_deref(), Some(""));
        assert_eq!(current("\"AppState\"\n{\n\t\"appid\"\t\t\"1\"\n}\n"), None);
    }

    #[test]
    fn changing_it_touches_only_the_two_values() {
        let new = set_language(ACF, "german").unwrap();
        assert_eq!(new, ACF.replace("\"language\"\t\t\"english\"", "\"language\"\t\t\"german\""));
        assert_eq!(current(&new).as_deref(), Some("german"));
        assert_eq!(new.len(), ACF.len() - 2 * ("english".len() - "german".len()));
        // everything outside the two values is byte for byte the same
        let (a, b): (Vec<&str>, Vec<&str>) = (ACF.lines().collect(), new.lines().collect());
        assert_eq!(a.iter().zip(&b).filter(|(x, y)| x != y).count(), 2);
        // a second change, and back
        assert_eq!(set_language(&new, "english").unwrap(), ACF);
    }

    #[test]
    fn crlf_and_other_sections_stay_as_they_are() {
        let crlf = ACF.replace('\n', "\r\n");
        let new = set_language(&crlf, "french").unwrap();
        assert_eq!(new, crlf.replace("\"language\"\t\t\"english\"", "\"language\"\t\t\"french\""));
        // a "language" key somewhere else is not the user's
        let other = ACF.replace("\"BetaKey\"\t\t\"x\"", "\"BetaKey\"\t\t\"x\"\n\t\t\"Other\"\n\t\t{\n\t\t\t\"language\"\t\t\"keep\"\n\t\t}");
        assert!(set_language(&other, "german").unwrap().contains("\"language\"\t\t\"keep\""));
    }

    #[test]
    fn a_missing_language_line_is_added_and_a_missing_section_is_refused() {
        let t = "\"AppState\"\n{\n\t\"appid\"\t\t\"1\"\n\t\"UserConfig\"\n\t{\n\t\t\"BetaKey\"\t\t\"x\"\n\t}\n}\n";
        let new = set_language(t, "german").unwrap();
        assert_eq!(current(&new).as_deref(), Some("german"));
        assert!(new.contains("\"BetaKey\"\t\t\"x\"\n\t\t\"language\"\t\t\"german\"\n\t}"), "{new}");
        let empty = "\"AppState\"\n{\n\t\"UserConfig\"\n\t{\n\t}\n}\n";
        assert_eq!(current(&set_language(empty, "german").unwrap()).as_deref(), Some("german"));
        assert!(set_language("\"AppState\"\n{\n\t\"appid\"\t\t\"1\"\n}\n", "german").is_err());
        assert!(set_language(ACF, "German; rm").is_err());
        assert!(set_language(ACF, "").is_err());
    }

    #[test]
    fn names_map_to_steams_own() {
        assert_eq!(api_name("German"), Some("german"));
        assert_eq!(api_name("Spanish - Latin America"), Some("latam"));
        assert_eq!(api_name("Korean"), Some("koreana"));
        assert_eq!(api_name("Klingon"), None);
        let a = available(&["English".into(), "German".into(), "Klingon".into(), "German".into()]);
        assert_eq!(a.iter().map(|l| l.api.as_str()).collect::<Vec<_>>(), vec!["english", "german"]);
    }

    #[test]
    fn backup_is_kept_once_and_restore_puts_the_original_back() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("appmanifest_1.acf");
        std::fs::write(&p, ACF).unwrap();
        assert_eq!(manifest_in(&[t.path().to_path_buf()], "1"), Some(p.clone()));
        assert_eq!(manifest_in(&[t.path().to_path_buf()], "2"), None);
        write_manifest(&p, &set_language(ACF, "german").unwrap()).unwrap();
        write_manifest(&p, &set_language(ACF, "french").unwrap()).unwrap();
        assert_eq!(std::fs::read_to_string(bak_of(&p)).unwrap(), ACF);
        restore_manifest(&p).unwrap();
        assert_eq!(std::fs::read_to_string(&p).unwrap(), ACF);
        assert!(!bak_of(&p).exists() && restore_manifest(&p).is_err());
    }

    #[test]
    fn crack_and_emulator_files_hide_everything() {
        let t = tempfile::tempdir().unwrap();
        assert!(!emu_found(t.path()));
        std::fs::create_dir_all(t.path().join("bin")).unwrap();
        assert!(!emu_found(t.path()));
        std::fs::write(t.path().join("bin/steam_emu.ini"), "").unwrap();
        assert!(emu_found(t.path()));
        let u = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(u.path().join("steam_settings")).unwrap();
        assert!(emu_found(u.path()));
    }
}
