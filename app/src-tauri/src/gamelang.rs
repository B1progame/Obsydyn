//! Game language: which language a game should run in. Steam games: the languages the store lists,
//! and Steam's own properties window to change it (Obsydyn never edits Steam's files). Other
//! games: a small database shipped with the app (`data/languages.json`, verified entries only, see
//! docs/research/game-language.md) says per game which settings file key, launch argument or
//! variable sets the language. Settings files are backed up first and restored with the button
//! style files (see configs.rs and buttons.rs). Windows games under Proton can also get `LANG`.

use crate::buttons::{norm, Outcome};
use crate::{err, langfind, App, Shared};
use langfind::{Found, How};
use obsydyn_core::run::LaunchSpec;
use obsydyn_core::GameId;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
pub struct Lang { pub code: String, pub name: String }

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Entry {
    #[serde(default)]
    pub store: String,
    #[serde(default)]
    pub ids: Vec<String>,
    pub title: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    /// config-key | arg | env | hint
    pub method: String,
    /// config-key: candidate files; the first that exists is used
    #[serde(default)]
    pub files: Vec<String>,
    #[serde(default)]
    pub section: String,
    #[serde(default)]
    pub key: String,
    /// ":" (key:value) or "=" (key = value)
    #[serde(default)]
    pub separator: String,
    #[serde(default)]
    pub values: BTreeMap<String, String>,
    #[serde(default)]
    pub args: BTreeMap<String, Vec<String>>,
    /// env: variables per language code
    #[serde(default)]
    pub env: BTreeMap<String, BTreeMap<String, String>>,
    /// the id of an engine pattern in `engines` that this game is known to honour
    #[serde(default)]
    pub engine: String,
    #[serde(default)]
    pub anticheat: Option<bool>,
    #[serde(default)]
    pub online: Option<bool>,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub hint: String,
    #[serde(default)]
    pub source: String,
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Engine {
    pub id: String,
    #[serde(default)]
    pub args: BTreeMap<String, Vec<String>>,
}

#[derive(Deserialize, Default, Debug)]
pub struct Db {
    #[serde(default)]
    pub languages: Vec<Lang>,
    #[serde(default)]
    pub engines: Vec<Engine>,
    #[serde(default)]
    pub games: Vec<Entry>,
}

pub fn parse(text: &str) -> Db { serde_json::from_str(text).unwrap_or_default() }

pub fn db() -> &'static Db {
    static DB: OnceLock<Db> = OnceLock::new();
    DB.get_or_init(|| parse(include_str!("../data/languages.json")))
}

/// The entry for a game: its id in the entry's store first, then its title.
pub fn lookup<'a>(db: &'a Db, w: &crate::buttons::Who) -> Option<&'a Entry> {
    let local = w.game_id.split_once(':').map(|x| x.1).unwrap_or(w.game_id);
    if let Some(e) = db.games.iter().find(|e| !e.ids.is_empty() && (e.store.is_empty() || e.store == w.store) && e.ids.iter().any(|i| w.native_id == Some(i.as_str()) || local == i)) { return Some(e) }
    let t = norm(w.title);
    if t.len() < 3 { return None }
    db.games.iter().find(|e| norm(&e.title) == t || e.aliases.iter().any(|a| norm(a) == t))
}

/// What the person chose for a game: "" follow Obsydyn, "off" leave alone, or a language code.
/// The code to apply, or None when the game is left alone.
pub fn launch_code(choice: &str, obsydyn: &str) -> Option<String> {
    match choice.trim() {
        "off" => None,
        "" | "follow" => Some(obsydyn.trim().to_lowercase()).filter(|c| !c.is_empty()),
        c => Some(c.to_lowercase()),
    }
}

/// The language codes an entry can set.
pub fn supported(e: &Entry, db: &Db) -> Vec<String> {
    let codes: Vec<String> = if !e.engine.is_empty() {
        db.engines.iter().find(|x| x.id == e.engine).map(|x| x.args.keys().cloned().collect()).unwrap_or_default()
    } else if e.method == "arg" { e.args.keys().cloned().collect() }
    else if e.method == "env" { e.env.keys().cloned().collect() }
    else if e.method == "config-key" { e.values.keys().cloned().collect() }
    else { Vec::new() };
    // in the order of the language list
    db.languages.iter().filter(|l| codes.contains(&l.code)).map(|l| l.code.clone()).collect()
}

/// Why nothing may be changed for this game, or None. Anti-cheat and online games are refused for
/// everything; a settings file is only written when the entry says there is no anti-cheat.
pub fn refusal(e: &Entry, folder: Option<&Path>) -> Option<String> {
    if e.anticheat == Some(true) { return Some("This game has anti-cheat. Obsydyn leaves it alone.".into()) }
    if e.online == Some(true) { return Some("This game is online. Obsydyn leaves it alone.".into()) }
    if let Some(f) = folder.and_then(crate::filepatch::anticheat_found) { return Some(format!("This game has anti-cheat ({f}). Obsydyn leaves it alone.")) }
    if e.method == "config-key" && e.anticheat != Some(false) { return Some("Obsydyn does not know that this game is free of anti-cheat.".into()) }
    None
}

// ---- writing a settings file ----

/// Sets `key<sep>value` in text made of such lines (Minecraft's options.txt is `lang:de_de`). A
/// missing key is added at the end. Line endings stay as they were.
pub fn set_kv(text: &str, key: &str, sep: &str, value: &str) -> String {
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.lines().map(String::from).collect();
    let new = format!("{key}{sep}{value}");
    match lines.iter().position(|l| l.split_once(sep).map(|(k, _)| k.trim() == key).unwrap_or(false)) {
        Some(i) => lines[i] = new,
        None => lines.push(new),
    }
    lines.join(eol) + eol
}

/// The first of the entry's files that exists.
pub fn find_file(e: &Entry) -> Option<PathBuf> {
    e.files.iter().map(|f| crate::buttons::expand_in(f, None)).find(|p| p.is_file())
}

/// Writes the language into the game's settings file, keeping the original once. Whether anything changed.
pub fn write_file(file: &Path, e: &Entry, value: &str) -> Result<bool, String> {
    let f = file.to_string_lossy().to_string();
    let text = crate::configs::read(&f)?;
    let new = if e.separator == ":" { set_kv(&text, &e.key, ":", value) } else { crate::buttons::set_ini(&text, &e.section, &e.key, value, false) };
    if new == text { return Ok(false) }
    crate::configs::write(&f, &new)?;
    Ok(true)
}

/// Applies a language before a start: the file, the launch arguments or the variables.
pub fn apply(e: &Entry, db: &Db, code: &str, folder: Option<&Path>, args: &mut Vec<String>, env: &mut Vec<(String, String)>) -> Outcome {
    if let Some(why) = refusal(e, folder) { return Outcome { refused: Some(why), ..Default::default() } }
    let mut o = Outcome::default();
    if !e.engine.is_empty() {
        if let Some(a) = db.engines.iter().find(|x| x.id == e.engine).and_then(|x| x.args.get(code)) { args.extend(a.iter().cloned()) }
        return o;
    }
    match e.method.as_str() {
        "arg" => { if let Some(a) = e.args.get(code) { args.extend(a.iter().cloned()) } }
        "env" => { if let Some(v) = e.env.get(code) { env.extend(v.iter().map(|(k, v)| (k.clone(), v.clone()))) } }
        "config-key" => {
            if let (Some(v), Some(f)) = (e.values.get(code), find_file(e)) {
                match write_file(&f, e, v) { Ok(true) => o.files.push(f), Ok(false) => {}, Err(m) => o.problems.push(format!("{}: {m}", e.title)) }
            }
        }
        _ => {}
    }
    o
}

// ---- Steam ----

/// The language names in Steam's `supported_languages` text, without the audio stars and tags.
pub fn parse_supported(html: &str) -> Vec<String> {
    let head = html.split("<br").next().unwrap_or(html);
    let mut text = String::new();
    let mut tag = false;
    for c in head.chars() { match c { '<' => tag = true, '>' => tag = false, _ if !tag => text.push(c), _ => {} } }
    text.split(',').map(|s| s.replace('*', "").trim().to_string()).filter(|s| !s.is_empty()).collect()
}

pub fn steam_language_names(appid: &str) -> Result<Vec<String>, String> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return Err("not a Steam app".into()) }
    let v: serde_json::Value = ureq::get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&filters=basic&l=english")).timeout(std::time::Duration::from_secs(12)).call().map_err(err)?.into_json().map_err(err)?;
    let html = v.get(appid).and_then(|a| a.get("data")).and_then(|d| d.get("supported_languages")).and_then(|s| s.as_str()).ok_or("Steam lists no languages for this game")?;
    Ok(parse_supported(html))
}

// ---- the game page ----

#[derive(Serialize)]
pub struct LangInfo {
    /// "" follow Obsydyn | "off" | a code
    pub chosen: String,
    pub obsydyn: String,
    /// the code that will be applied at the next start, if any
    pub effective: Option<String>,
    /// steam | config-key | arg | env | hint | locale | none
    pub method: String,
    pub sentence: String,
    pub detail: String,
    pub languages: Vec<Lang>,
    pub steam_app: Option<String>,
    pub refused: Option<String>,
    /// the game's settings file with its original kept: can be restored
    pub restorable: bool,
    pub source: String,
}

/// A language the person picked (not "follow" or "off"): only then is a game changed that the
/// database does not know.
fn picked(choice: &str) -> bool { !matches!(choice.trim(), "" | "follow" | "off") }

/// Store links start the game elsewhere: no argument, variable or file of ours applies.
fn by_link(g: &obsydyn_core::Game) -> bool {
    obsydyn_adapters::launch_spec(g).map(|s| ["explorer.exe", "xdg-open", "steam"].iter().any(|l| s.program.as_os_str() == *l)).unwrap_or(false)
}

fn known(g: &obsydyn_core::Game) -> bool {
    lookup(db(), &crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title }).is_some()
}

/// The disk part of looking at a game the database does not know. Never called with the app locked.
pub fn look(g: &obsydyn_core::Game) -> Option<Found> {
    if g.source == obsydyn_core::Source::Steam || known(g) || by_link(g) { return None }
    let exe = g.exe.as_deref()?;
    langfind::scan(exe, &crate::game_folder(g)?)
}

/// `look` for a game id; the app is locked only to read the game.
pub fn look_id(app: &std::sync::Mutex<App>, id: &str) -> Option<Found> {
    let g = app.lock().ok()?.store.get_game(&GameId(id.to_string())).ok().flatten()?;
    look(&g)
}

/// `look` before a start: only when this player picked a language for the game.
pub fn look_for_launch(app: &std::sync::Mutex<App>, game: &str, profile: i64) -> Option<Found> {
    if !picked(&choice_for(&*app.lock().ok()?, game, profile)) { return None }
    look_id(app, game)
}

/// Applies what was found in the game's folder.
fn apply_found(f: &Found, code: &str, folder: Option<&Path>, args: &mut Vec<String>, env: &mut Vec<(String, String)>) -> Outcome {
    let mut o = Outcome::default();
    if let Some(why) = found_refusal(f, folder) { o.refused = Some(why); return o }
    let Some(v) = f.values.get(code) else { return o };
    match &f.how {
        How::Renpy => env.push(("RENPY_LANGUAGE".into(), v.clone())),
        How::Unreal { .. } => args.push(format!("-culture={v}")),
        How::Godot => args.extend(["--language".to_string(), v.clone()]),
        How::Ini { file, key } => match langfind::write_ini(file, key, v) { Ok(true) => o.files.push(file.clone()), Ok(false) => {}, Err(m) => o.problems.push(m) },
        How::Gog { .. } => {}
    }
    o
}

fn found_refusal(f: &Found, folder: Option<&Path>) -> Option<String> {
    if matches!(f.how, How::Gog { .. }) { return None }
    let root = langfind::root_of(folder?);
    crate::filepatch::anticheat_found(&root).map(|x| format!("This game has anti-cheat ({x}). Obsydyn leaves it alone."))
}

fn setting(a: &App, k: &str) -> String { a.store.get_setting(None, k).ok().flatten().unwrap_or_default() }
/// The app's language for games: without a region ("pt-BR" -> "pt"), English until one is chosen.
fn app_lang(a: &App) -> String { let l = setting(a, "lang"); match l.split('-').next() { Some(x) if !x.is_empty() => x.to_string(), _ => "en".to_string() } }

fn is_windows_on_linux(g: &obsydyn_core::Game) -> bool { !cfg!(windows) && g.exe.as_ref().map(|e| crate::proton::is_windows_program(e)).unwrap_or(false) }

pub fn info_for(a: &App, g: &obsydyn_core::Game, found: Option<&Found>) -> LangInfo {
    let d = db();
    let chosen = setting(a, &format!("glang:{}", g.id.0));
    let obsydyn = app_lang(a);
    let code = launch_code(&chosen, &obsydyn);
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    let steam_app = if g.source == obsydyn_core::Source::Steam { g.native_id.clone().filter(|i| !i.is_empty() && i.chars().all(|c| c.is_ascii_digit())) } else { None };
    let entry = lookup(d, &who);
    let folder = crate::game_folder(g);
    let all = |codes: Vec<String>| -> Vec<Lang> { d.languages.iter().filter(|l| codes.contains(&l.code)).cloned().collect() };
    let mut i = LangInfo { chosen, obsydyn, effective: None, method: "none".into(), sentence: String::new(), detail: String::new(), languages: Vec::new(), steam_app: steam_app.clone(), refused: None, restorable: false, source: String::new() };
    if steam_app.is_some() {
        i.method = "steam".into();
        i.sentence = "Steam keeps the language of each game. Change it in the game's properties in Steam.".into();
        return i;
    }
    if let Some(e) = entry {
        i.source = e.source.clone();
        i.detail = if e.hint.is_empty() { e.note.clone() } else { e.hint.clone() };
        i.refused = refusal(e, folder.as_deref());
        i.method = if e.engine.is_empty() { e.method.clone() } else { "arg".into() };
        i.languages = all(supported(e, d));
        i.restorable = find_file(e).map(|f| crate::configs::backup_of(&f).is_file()).unwrap_or(false);
        let can = code.as_ref().map(|c| i.languages.iter().any(|l| &l.code == c)).unwrap_or(false);
        if e.method == "hint" { i.sentence = "This game has its own language option. Obsydyn cannot change it.".into() }
        else if i.refused.is_some() { i.sentence = "Obsydyn leaves this game's language alone.".into() }
        else if code.is_none() { i.sentence = "Obsydyn does not touch this game's language.".into() }
        else if can { i.effective = code; i.sentence = match e.method.as_str() { "config-key" if e.engine.is_empty() => "Obsydyn sets this language in the game's settings file before it starts.", "env" => "Obsydyn sets this language through a variable before it starts.", _ => "Obsydyn starts the game with this language." }.into() }
        else { i.sentence = "This game does not offer that language, so Obsydyn leaves it as it is.".into() }
        return i;
    }
    if let Some(f) = found {
        i.detail = f.from.clone();
        if let How::Gog { installed } = &f.how {
            i.method = "hint".into();
            i.sentence = "GOG installed this game in these languages. Change it in GOG Galaxy or Heroic.".into();
            i.detail = installed.clone();
            return i;
        }
        i.method = match &f.how { How::Ini { .. } => "config-key", How::Renpy => "env", _ => "arg" }.into();
        i.languages = d.languages.iter().filter(|l| f.values.contains_key(&l.code)).cloned().collect();
        i.refused = found_refusal(f, folder.as_deref());
        if let How::Ini { file, .. } = &f.how { i.restorable = crate::configs::backup_of(file).is_file() }
        let wanted = code.filter(|c| picked(&i.chosen) && f.values.contains_key(c));
        if i.refused.is_some() { i.sentence = "Obsydyn leaves this game's language alone.".into() }
        else if i.chosen == "off" { i.sentence = "Obsydyn does not touch this game's language.".into() }
        else if wanted.is_none() { i.sentence = "Pick a language here and Obsydyn uses it. Following Obsydyn does not change this game.".into() }
        else {
            i.effective = wanted;
            i.sentence = match &f.how {
                How::Ini { .. } => "Obsydyn sets this language in the game's settings file before it starts.",
                How::Renpy => "Obsydyn sets this language through a variable before it starts.",
                How::Unreal { proven: false } => "Unreal Engine takes a language at start. The game uses it only if it contains that language.",
                How::Godot => "Godot takes a language at start. The game uses it only if it contains that language.",
                _ => "Obsydyn starts the game with this language.",
            }.into();
        }
        return i;
    }
    if is_windows_on_linux(g) {
        i.method = "locale".into();
        i.languages = d.languages.iter().filter(|l| crate::umu::locale_for(&l.code).is_some()).cloned().collect();
        let on = crate::umu::load_cfg(a, &g.id.0).lang_env;
        i.effective = code.filter(|_| on);
        i.sentence = (if on { "Obsydyn sets the Windows language of this game's Proton prefix to this language when it starts. Many games follow it." } else { "Obsydyn does not know this game's own language option. Switch on the language setting in the Proton page so games that follow the Windows language use this one." }).into();
        return i;
    }
    i.sentence = "Obsydyn found no language option in this game's files. Look in the game's own settings.".into();
    i
}

/// The code a launch uses for this game (for `LANG` under Proton), None when the game is left alone.
pub fn code_for_launch(a: &App, game: &str) -> Option<String> {
    let obs = app_lang(a);
    launch_code(&setting(a, &format!("glang:{game}")), &obs)
}

/// The language for one player and game: the player's choice for this game; else "off" when the game
/// is switched off; else the player's language for every game (`glang_all`); else the game's own.
pub fn choice_for(a: &App, game: &str, profile: i64) -> String {
    let of = |k: &str| a.store.get_setting(Some(&obsydyn_core::ProfileId(profile)), k).ok().flatten().unwrap_or_default();
    let own = of(&format!("glang:{game}"));
    if !own.trim().is_empty() { return own }
    let global = setting(a, &format!("glang:{game}"));
    let all = of("glang_all");
    if global.trim() == "off" || all.trim().is_empty() { global } else { all }
}

/// Like `code_for_launch`, for one player.
pub fn code_for_profile(a: &App, game: &str, profile: i64) -> Option<String> {
    let obs = app_lang(a);
    launch_code(&choice_for(a, game, profile), &obs)
}

/// The step before a start: the database's language method for the game, never fatal.
/// Steam games: only the player's own choice, only while Steam is closed (see `spielerspiel::steam_language`).
pub fn on_launch(a: &App, game: &str, profile: i64, spec: &mut LaunchSpec, found: Option<&Found>) {
    let Ok(Some(g)) = a.store.get_game(&GameId(game.to_string())) else { return };

    let link = ["explorer.exe", "xdg-open", "steam"].iter().any(|l| spec.program.as_os_str() == *l);
    if g.source == obsydyn_core::Source::Steam { crate::spielerspiel::steam_language(a, &g, profile); return }
    if link { return }
    let Some(code) = code_for_profile(a, game, profile) else { return };
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    let d = db();
    let Some(e) = lookup(d, &who) else {
        let Some(f) = found.filter(|_| picked(&choice_for(a, game, profile))) else { return };
        let folder = crate::game_folder(&g);
        let file = match &f.how { How::Ini { file, .. } => Some(file.clone()), _ => None };
        let mut run = || apply_found(f, &code, folder.as_deref(), &mut spec.args, &mut spec.env);
        let o = match &file { Some(p) => crate::zurueck::around(a, game, p, run), None => run() };
        report(a, &g.title, &o);
        return
    };
    let folder = crate::game_folder(&g);
    let file = (e.method == "config-key" && e.engine.is_empty()).then(|| find_file(e)).flatten();
    let mut run = || apply(e, d, &code, folder.as_deref(), &mut spec.args, &mut spec.env);
    let o = match &file { Some(f) => crate::zurueck::around(a, game, f, run), None => run() };
    report(a, &g.title, &o);
}

fn report(a: &App, title: &str, o: &Outcome) {
    if !o.files.is_empty() { crate::buttons_log_add(a, &o.files) }
    if let Some(why) = &o.refused { eprintln!("game language left alone for {title}: {why}") }
    for p in &o.problems { eprintln!("game language: {p}") }
}

#[tauri::command(async)]
pub fn lang_info(app: Shared, id: String) -> Result<LangInfo, String> {
    let found = look_id(&app, &id);
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    Ok(info_for(&a, &g, found.as_ref()))
}

/// The languages the Steam store lists for a game.
#[tauri::command]
pub async fn lang_steam(appid: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || steam_language_names(&appid)).await.map_err(err)?
}

/// Opens the game's properties in Steam, where its language is chosen.
#[tauri::command(async)]
pub fn lang_open_steam(appid: String) -> Result<(), String> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return Err("not a Steam app".into()) }
    crate::free::open_url(&format!("steam://gameproperties/{appid}"))
}

/// Puts the game's settings file back as it was before Obsydyn changed its language.
#[tauri::command(async)]
pub fn lang_restore(app: Shared, id: String) -> Result<(), String> {
    let found = look_id(&app, &id);
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id)).map_err(err)?.ok_or("unknown game")?;
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    if a.runs.contains_key(&g.id.0) || g.exe.as_deref().and_then(|p| p.file_name()).map(|n| crate::playername::process_running(&n.to_string_lossy())).unwrap_or(false) { return Err("The game is running".into()) }
    let found = found.and_then(|f| match f.how { How::Ini { file, .. } => Some(file), _ => None });
    let f = lookup(db(), &who).and_then(find_file).or(found).ok_or("There is no settings file to restore")?;
    crate::configs::restore(&f.to_string_lossy())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::buttons::Who;

    fn who<'a>(store: &'a str, id: &'a str, title: &'a str) -> Who<'a> { Who { store, game_id: id, native_id: None, title } }

    #[test]
    fn the_shipped_database_parses_and_finds_minecraft() {
        let d = db();
        assert!(d.languages.len() >= 7 && !d.engines.is_empty());
        let e = lookup(d, &who("native", "native:custom:x-1", "MINECRAFT")).unwrap();
        assert_eq!((e.method.as_str(), e.key.as_str(), e.separator.as_str(), e.anticheat), ("config-key", "lang", ":", Some(false)));
        assert!(lookup(d, &who("native", "native:custom:y", "Some Game")).is_none());
        // every entry names a source and a method it knows
        assert!(d.games.iter().all(|g| !g.source.is_empty() && ["config-key", "arg", "env", "hint"].contains(&g.method.as_str())));
        assert!(supported(e, d).starts_with(&["en".to_string(), "de".to_string()]));
    }

    #[test]
    fn choices_become_codes() {
        assert_eq!(launch_code("", "de").as_deref(), Some("de"));
        assert_eq!(launch_code("follow", "DE").as_deref(), Some("de"));
        assert_eq!(launch_code("off", "de"), None);
        assert_eq!(launch_code("fr", "de").as_deref(), Some("fr"));
        assert_eq!(launch_code("", ""), None);
    }

    #[test]
    fn key_value_text_is_changed_in_place_or_appended_with_its_line_endings() {
        assert_eq!(set_kv("version:3\nlang:en_us\nfov:0.5\n", "lang", ":", "de_de"), "version:3\nlang:de_de\nfov:0.5\n");
        assert_eq!(set_kv("a:1\r\n", "lang", ":", "de_de"), "a:1\r\nlang:de_de\r\n");
        // a key that only starts the same is not touched
        assert_eq!(set_kv("language:x\n", "lang", ":", "y"), "language:x\nlang:y\n");
    }

    fn entry_in(dir: &Path) -> Entry {
        Entry { title: "Test".into(), method: "config-key".into(), files: vec![dir.join("options.txt").to_string_lossy().to_string()], key: "lang".into(), separator: ":".into(), values: [("de".to_string(), "de_de".to_string())].into(), anticheat: Some(false), ..Default::default() }
    }

    #[test]
    fn the_settings_file_is_written_with_a_backup_and_restored() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("options.txt");
        std::fs::write(&f, "lang:en_us\nfov:0.5\n").unwrap();
        let e = entry_in(t.path());
        let (mut a, mut env) = (vec![], vec![]);
        let o = apply(&e, db(), "de", None, &mut a, &mut env);
        assert_eq!(o.files, vec![f.clone()]);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "lang:de_de\nfov:0.5\n");
        assert_eq!(std::fs::read_to_string(crate::configs::backup_of(&f)).unwrap(), "lang:en_us\nfov:0.5\n");
        // the same again changes nothing
        assert!(apply(&e, db(), "de", None, &mut a, &mut env).files.is_empty());
        // a language the game lacks changes nothing
        assert!(apply(&e, db(), "fr", None, &mut a, &mut env).files.is_empty());
        crate::configs::restore(&f.to_string_lossy()).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "lang:en_us\nfov:0.5\n");
        assert!(find_file(&e).is_some());
    }

    #[test]
    fn anti_cheat_and_online_games_and_unknown_status_are_refused_for_files() {
        let t = tempfile::tempdir().unwrap();
        std::fs::write(t.path().join("options.txt"), "lang:en_us\n").unwrap();
        for (ac, on) in [(Some(true), None), (None, None), (Some(false), Some(true))] {
            let e = Entry { anticheat: ac, online: on, ..entry_in(t.path()) };
            let (mut a, mut env) = (vec![], vec![]);
            let o = apply(&e, db(), "de", None, &mut a, &mut env);
            assert!(o.refused.is_some() && o.files.is_empty(), "{ac:?} {on:?}");
            assert_eq!(std::fs::read_to_string(t.path().join("options.txt")).unwrap(), "lang:en_us\n");
        }
        // a folder with anti-cheat files is refused even for an argument
        let g = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(g.path().join("EasyAntiCheat")).unwrap();
        let e = Entry { title: "T".into(), method: "arg".into(), args: [("de".to_string(), vec!["-lang".to_string(), "de".to_string()])].into(), anticheat: Some(false), ..Default::default() };
        let (mut a, mut env) = (vec![], vec![]);
        assert!(apply(&e, db(), "de", Some(g.path()), &mut a, &mut env).refused.is_some() && a.is_empty());
    }

    #[test]
    fn arguments_variables_and_engine_patterns() {
        let e = Entry { title: "T".into(), method: "arg".into(), args: [("de".to_string(), vec!["-language=german".to_string()])].into(), anticheat: Some(false), ..Default::default() };
        let (mut a, mut env) = (vec!["-x".to_string()], vec![]);
        apply(&e, db(), "de", None, &mut a, &mut env);
        assert_eq!(a, vec!["-x", "-language=german"]);
        let v = Entry { title: "T".into(), method: "env".into(), env: [("de".to_string(), [("GAME_LANG".to_string(), "de".to_string())].into())].into(), anticheat: Some(false), ..Default::default() };
        apply(&v, db(), "de", None, &mut a, &mut env);
        assert_eq!(env, vec![("GAME_LANG".to_string(), "de".to_string())]);
        // an engine pattern only applies to a game that names it
        let u = Entry { title: "U".into(), method: "arg".into(), engine: "unreal".into(), anticheat: Some(false), ..Default::default() };
        let mut a2 = vec![];
        apply(&u, db(), "de", None, &mut a2, &mut vec![]);
        assert_eq!(a2, vec!["-culture=de"]);
        assert!(supported(&u, db()).contains(&"de".to_string()));
    }

    #[test]
    fn steam_language_text_is_cleaned() {
        let html = "English<strong>*</strong>, French<strong>*</strong>, German, Spanish - Spain<br><strong>*</strong>languages with full audio support";
        assert_eq!(parse_supported(html), vec!["English", "French", "German", "Spanish - Spain"]);
        assert!(parse_supported("").is_empty());
    }
}
