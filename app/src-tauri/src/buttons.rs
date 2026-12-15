//! Button style: which buttons a game should show and use (Xbox, PlayStation, Nintendo). A small
//! database shipped with the app (`data/buttons.json`) says per game what Obsydyn can do about it:
//! the game picks its own pictures, Obsydyn writes the game's own setting, sets environment
//! variables, only tells the person where the option is, or nothing can be done. Settings files are
//! backed up first (see configs.rs). Nothing here changes a game's files; that is filepatch.rs.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Style { Xbox, PlayStation, Nintendo }

impl Style {
    pub fn parse(s: &str) -> Option<Style> {
        match s.trim().to_lowercase().as_str() { "xbox" => Some(Style::Xbox), "playstation" => Some(Style::PlayStation), "nintendo" => Some(Style::Nintendo), _ => None }
    }
    pub fn key(self) -> &'static str { match self { Style::Xbox => "xbox", Style::PlayStation => "playstation", Style::Nintendo => "nintendo" } }
    pub fn label(self) -> &'static str { match self { Style::Xbox => "Xbox", Style::PlayStation => "PlayStation", Style::Nintendo => "Nintendo" } }
}

/// The style of a controller by its USB vendor: Sony and Nintendo pads say what they are, anything else is treated as Xbox.
pub fn style_of_vendor(vendor: u16) -> Style {
    match vendor { 0x054C => Style::PlayStation, 0x057E => Style::Nintendo, _ => Style::Xbox }
}

/// The controller Obsydyn sees now: a PlayStation or Nintendo pad when one is connected, else Xbox.
pub fn detect() -> Style {
    #[cfg(windows)]
    {
        if let Ok(api) = hidapi::HidApi::new() {
            let mut found = None;
            for d in api.device_list() {
                // generic desktop page, joystick or gamepad
                if d.usage_page() != 1 || !(d.usage() == 4 || d.usage() == 5) { continue }
                let s = style_of_vendor(d.vendor_id());
                if s == Style::PlayStation { return s }
                if s == Style::Nintendo { found = Some(s) }
            }
            if let Some(s) = found { return s }
        }
    }
    #[cfg(not(windows))]
    {
        let mut found = None;
        for e in std::fs::read_dir("/sys/class/hidraw").into_iter().flatten().flatten() {
            let Ok(ev) = std::fs::read_to_string(e.path().join("device/uevent")) else { continue };
            // HID_ID=0003:0000054C:00000CE6 : bus, vendor, product
            let Some(id) = ev.lines().find_map(|l| l.strip_prefix("HID_ID=")) else { continue };
            let p: Vec<u32> = id.split(':').filter_map(|x| u32::from_str_radix(x, 16).ok()).collect();
            if p.len() != 3 { continue }
            let s = style_of_vendor(p[1] as u16);
            if s == Style::PlayStation { return s }
            if s == Style::Nintendo { found = Some(s) }
        }
        if let Some(s) = found { return s }
    }
    Style::Xbox
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Entry {
    #[serde(default)]
    pub store: String,
    /// the ids only count in this store (apps and ports); titles match in any store otherwise
    #[serde(default)]
    pub bound: bool,
    #[serde(default)]
    pub ids: Vec<String>,
    pub title: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    /// auto | config-key | env | launch-arg | steam-input | hint | none
    pub action: String,
    #[serde(default)]
    pub hint: String,
    #[serde(default)]
    pub note: String,
    /// config-key: a built-in writer ("zelda64recomp", "retroarch") or a plain INI key from `file`
    #[serde(default)]
    pub writer: String,
    #[serde(default)]
    pub file: String,
    #[serde(default)]
    pub section: String,
    #[serde(default)]
    pub key: String,
    /// config-key: the value to write per style
    #[serde(default)]
    pub values: BTreeMap<String, String>,
    /// env: variables per style ("xbox", "playstation", "nintendo") or for every style ("any")
    #[serde(default)]
    pub env: BTreeMap<String, BTreeMap<String, String>>,
    /// launch-arg: the game's documented launch options per style ("xbox", "playstation", "nintendo") or for every style ("any")
    #[serde(default)]
    pub launch: BTreeMap<String, Vec<String>>,
    /// env: the game uses SDL2, so its button-label hint follows the style
    #[serde(default)]
    pub sdl_labels: bool,
    #[serde(default)]
    pub anticheat: Option<bool>,
    #[serde(default)]
    pub online: Option<bool>,
    /// the game uses the Steam Input API: Steam's controller settings can give it the right glyphs
    #[serde(default)]
    pub steam_input: bool,
    /// a community mod that changes the prompts; only shown, never downloaded or installed
    #[serde(default)]
    pub mod_hint: Option<ModHint>,
    /// the console the game comes from, for the button helper: "n64", "gc" or "switch"
    #[serde(default)]
    pub system: String,
    /// the game shows only these prompts, whatever the controller: "xbox" or "nintendo"
    #[serde(default)]
    pub prompts: String,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq)]
pub struct ModHint {
    pub name: String,
    pub url: String,
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct PatchFile {
    pub target: String,
    /// inside `<app data>/patches/`
    pub source: String,
}

#[derive(Deserialize, Clone, Debug, Default)]
pub struct Patch {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub store: String,
    #[serde(default)]
    pub ids: Vec<String>,
    #[serde(default)]
    pub title: String,
    pub files: Vec<PatchFile>,
    #[serde(default)]
    pub anticheat: Option<bool>,
    #[serde(default)]
    pub online: Option<bool>,
}

#[derive(Deserialize, Default, Debug)]
pub struct Db {
    #[serde(default)]
    pub games: Vec<Entry>,
    #[serde(default)]
    pub patches: Vec<Patch>,
}

pub fn parse(text: &str) -> Db { serde_json::from_str(text).unwrap_or_default() }

/// The database shipped with the app.
pub fn db() -> &'static Db {
    static DB: OnceLock<Db> = OnceLock::new();
    DB.get_or_init(|| parse(include_str!("../data/buttons.json")))
}

/// Letters and digits only, lowercase.
pub fn norm(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

/// The game's identity for the lookup.
pub struct Who<'a> { pub store: &'a str, pub game_id: &'a str, pub native_id: Option<&'a str>, pub title: &'a str }

fn id_hit(bound_store: &str, ids: &[String], w: &Who) -> bool {
    if !bound_store.is_empty() && w.store != bound_store { return false }
    let local = w.game_id.split_once(':').map(|x| x.1).unwrap_or(w.game_id);
    ids.iter().any(|i| w.native_id == Some(i.as_str()) || local == i || local.ends_with(&format!(":{i}")))
}

/// The entry for a game: its id in the entry's store first, then its title.
pub fn lookup<'a>(db: &'a Db, w: &Who) -> Option<&'a Entry> {
    if let Some(e) = db.games.iter().find(|e| !e.ids.is_empty() && id_hit(&e.store, &e.ids, w)) { return Some(e) }
    let t = norm(w.title);
    if t.len() < 3 { return None }
    db.games.iter().find(|e| (!e.bound || e.store == w.store) && (norm(&e.title) == t || e.aliases.iter().any(|a| norm(a) == t)))
}

pub fn patch_for<'a>(db: &'a Db, w: &Who) -> Option<&'a Patch> {
    let t = norm(w.title);
    db.patches.iter().find(|p| (!p.ids.is_empty() && id_hit(&p.store, &p.ids, w)) || (!p.title.is_empty() && norm(&p.title) == t))
}

/// "auto", or the style for this game: the game's own choice, else the default for all games, else automatic.
pub fn chosen(per_game: Option<&str>, global: Option<&str>) -> String {
    let ok = |s: &&str| Style::parse(s).is_some() || *s == "auto";
    per_game.filter(ok).or(global.filter(ok)).unwrap_or("auto").to_string()
}

/// The style to use: the choice, or the controller in the hand for "auto".
pub fn effective(choice: &str, pad: Style) -> Style { Style::parse(choice).unwrap_or(pad) }

// ---- words for the game page ----

/// What Obsydyn will do, in one plain sentence, and a second line with the detail (hint or note).
pub fn describe(e: Option<&Entry>, style: Style) -> (&'static str, String, String) {
    let Some(e) = e else {
        return ("unknown", "Obsydyn does not know this game yet. If it shows the wrong buttons, look for a prompts or controller option in the game.".into(), String::new());
    };
    let note = e.note.clone();
    match e.action.as_str() {
        "auto" => ("auto", "This game picks its buttons itself.".into(), note),
        "config-key" => {
            let s = match (e.writer.as_str(), style) {
                ("zelda64recomp", Style::Nintendo) => "This game shows N64 button names. Obsydyn puts A and B where a Nintendo controller has them before it starts.".to_string(),
                ("zelda64recomp", _) => "This game shows N64 button names. Obsydyn keeps A and B in the usual places before it starts.".to_string(),
                ("retroarch", Style::Nintendo) => "Obsydyn sets the menus to confirm with the Nintendo layout before it starts.".to_string(),
                ("retroarch", _) => "Obsydyn sets the menus to confirm with the bottom button before it starts.".to_string(),
                _ => format!("Obsydyn sets {} buttons in the game's settings before it starts.", style.label()),
            };
            ("config-key", s, note)
        }
        "env" => ("env", format!("Obsydyn tells this game to use {} buttons when it starts.", style.label()), note),
        "launch-arg" => ("launch-arg", format!("Obsydyn starts this game with its option for {} buttons.", style.label()), note),
        "steam-input" => ("steam-input", "This game follows your controller through Steam Input.".into(), note),
        "hint" => ("hint", "This game has its own setting for this. Obsydyn cannot change it.".into(), if e.hint.is_empty() { note } else { e.hint.clone() }),
        _ => ("none", "This game only knows Xbox buttons.".into(), note),
    }
}

// ---- settings files ----

fn expand(s: &str) -> PathBuf {
    let mut out = s.to_string();
    for (k, v) in [("%LOCALAPPDATA%", "LOCALAPPDATA"), ("%APPDATA%", "APPDATA"), ("%USERPROFILE%", "USERPROFILE")] {
        if out.contains(k) { out = out.replace(k, &std::env::var(v).unwrap_or_default()) }
    }
    if let Some(r) = out.strip_prefix("~/") { out = crate::sources::home().join(r).to_string_lossy().to_string() }
    PathBuf::from(out)
}

/// Like `expand`, and `{program_dir}` is the folder of the game's program (a port's settings file lies beside it).
pub fn expand_in(s: &str, program: Option<&Path>) -> PathBuf {
    match (s.strip_prefix("{program_dir}"), program.and_then(|p| p.parent())) {
        (Some(rest), Some(dir)) => dir.join(rest.trim_start_matches(['/', '\\'])),
        (Some(_), None) => PathBuf::new(),
        _ => expand(s),
    }
}

/// Sets `key = value` (and `key="value"` style files too) in INI-like text. Without a section the
/// first match anywhere counts; a missing key is added to the end, or to its section.
pub fn set_ini(text: &str, section: &str, key: &str, value: &str, quote: bool) -> String {
    let eol = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let val = if quote { format!("\"{value}\"") } else { value.to_string() };
    let mut lines: Vec<String> = text.lines().map(String::from).collect();
    let mut cur = String::new();
    let mut last_in_section: Option<usize> = None;
    for i in 0..lines.len() {
        let t = lines[i].trim();
        if t.starts_with('[') && t.ends_with(']') { cur = t[1..t.len() - 1].to_string(); if cur.eq_ignore_ascii_case(section) { last_in_section = Some(i) } continue }
        if !section.is_empty() && !cur.eq_ignore_ascii_case(section) { continue }
        if section.is_empty() || cur.eq_ignore_ascii_case(section) { if !t.is_empty() && !t.starts_with('#') && !t.starts_with(';') { last_in_section = Some(i) } }
        if let Some((k, _)) = t.split_once('=') {
            if k.trim().eq_ignore_ascii_case(key) { lines[i] = format!("{} = {}", k.trim(), val); return lines.join(eol) + eol }
        }
    }
    let line = format!("{key} = {val}");
    match (section.is_empty(), last_in_section) {
        (_, Some(i)) => lines.insert(i + 1, line),
        (true, None) => lines.push(line),
        (false, None) => { lines.push(format!("[{section}]")); lines.push(line) }
    }
    lines.join(eol) + eol
}

/// N64Recomp's controls.json: which SDL button each N64 input uses. Nintendo layout puts A on the
/// east button, B on the south one and C-right on the west one; any other style is the default.
/// Only bindings that still have the default (or the Nintendo) place are moved: the person's own
/// choices stay. Returns whether anything changed.
pub fn zelda_layout(v: &mut serde_json::Value, nintendo: bool) -> bool {
    const DIGITAL: u64 = 3; // InputType::ControllerDigital
    // input name, button in the default layout, button in the Nintendo layout (SDL: 0 south, 1 east, 2 west)
    const MOVES: [(&str, i64, i64); 4] = [("a", 0, 1), ("b", 2, 0), ("c_right", 1, 2), ("accept_menu", 0, 1)];
    let mut changed = false;
    let Some(pad) = v.get_mut("controller").and_then(|c| c.as_object_mut()) else { return false };
    for (name, from, to) in MOVES {
        let (from, to) = if nintendo { (from, to) } else { (to, from) };
        let Some((_, arr)) = pad.iter_mut().find(|(k, _)| k.eq_ignore_ascii_case(name)) else { continue };
        for b in arr.as_array_mut().into_iter().flatten() {
            if b.get("input_type").and_then(|t| t.as_u64()) == Some(DIGITAL) && b.get("input_id").and_then(|t| t.as_i64()) == Some(from) {
                b["input_id"] = serde_json::json!(to);
                changed = true;
            }
        }
    }
    changed
}

/// The 4-space JSON the game itself writes.
fn pretty4(v: &serde_json::Value) -> String {
    use serde::Serialize;
    let mut buf = Vec::new();
    let f = serde_json::ser::PrettyFormatter::with_indent(b"    ");
    let mut s = serde_json::Serializer::with_formatter(&mut buf, f);
    if v.serialize(&mut s).is_err() { return v.to_string() }
    String::from_utf8(buf).unwrap_or_default()
}

/// Zelda64Recomp's controls.json: next to the program when `portable.txt` is there, else in the
/// user's data folder (`Zelda64Recompiled`, from its source: LocalAppData on Windows, ~/.config elsewhere).
pub fn zelda_file(folder: Option<&Path>) -> Option<PathBuf> {
    if let Some(f) = folder { if f.join("portable.txt").is_file() { return Some(f.join("controls.json")).filter(|p| p.is_file()) } }
    let base = if cfg!(windows) { std::env::var_os("LOCALAPPDATA").map(PathBuf::from)? } else { std::env::var_os("APP_FOLDER_PATH").map(PathBuf::from).or_else(|| Some(crate::sources::home().join(".config")))? };
    let p = if std::env::var_os("APP_FOLDER_PATH").is_some() && !cfg!(windows) { base.join("controls.json") } else { base.join("Zelda64Recompiled").join("controls.json") };
    Some(p).filter(|p| p.is_file())
}

pub fn write_zelda(file: &Path, nintendo: bool) -> Result<bool, String> {
    let text = crate::configs::read(&file.to_string_lossy())?;
    let mut v: serde_json::Value = serde_json::from_str(&text).map_err(|e| format!("controls.json is not valid JSON: {e}"))?;
    if !zelda_layout(&mut v, nintendo) { return Ok(false) }
    crate::configs::write(&file.to_string_lossy(), &pretty4(&v))?;
    Ok(true)
}

/// RetroArch's retroarch.cfg, next to the program (portable) or in its usual folder.
pub fn retroarch_file(program: Option<&Path>) -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = Vec::new();
    if let Some(d) = program.and_then(|p| p.parent()) { c.push(d.join("retroarch.cfg")) }
    let home = crate::sources::home();
    if cfg!(windows) { if let Some(a) = std::env::var_os("APPDATA") { c.push(PathBuf::from(a).join("RetroArch/retroarch.cfg")) } }
    else { c.push(home.join(".config/retroarch/retroarch.cfg")); c.push(home.join(".var/app/org.libretro.RetroArch/config/retroarch/retroarch.cfg")) }
    c.into_iter().find(|p| p.is_file())
}

/// RetroArch confirms with the east button by default (Nintendo layout). Everyone else wants the
/// bottom button to confirm, which `menu_swap_ok_cancel_buttons` does.
pub fn write_retroarch(file: &Path, nintendo: bool) -> Result<bool, String> {
    let text = crate::configs::read(&file.to_string_lossy())?;
    let new = set_ini(&text, "", "menu_swap_ok_cancel_buttons", if nintendo { "false" } else { "true" }, true);
    if new == text { return Ok(false) }
    crate::configs::write(&file.to_string_lossy(), &new)?;
    Ok(true)
}

/// What an `env` entry sets for this style and controller.
pub fn env_for(e: &Entry, style: Style, pad: Style) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    for k in ["any", style.key()] { for (n, v) in e.env.get(k).into_iter().flatten() { out.push((n.clone(), v.clone())) } }
    // SDL2: with labels on, a Nintendo pad's A is its east button; with labels off, positions follow Xbox
    if e.sdl_labels { out.push(("SDL_GAMECONTROLLER_USE_BUTTON_LABELS".into(), if pad == Style::Nintendo && style == Style::Nintendo { "1" } else { "0" }.into())) }
    out
}

// ---- the whole library ----

/// Why Obsydyn must not change anything for this game by itself, or None when it may. Marked
/// anti-cheat or online games, and games with anti-cheat files, are always refused; a settings file
/// is only written when the database says the game has no anti-cheat.
pub fn auto_refusal(e: &Entry, folder: Option<&Path>) -> Option<String> {
    if e.anticheat == Some(true) { return Some("This game has anti-cheat. Obsydyn leaves it alone.".into()) }
    if e.online == Some(true) { return Some("This game is online. Obsydyn leaves it alone.".into()) }
    if let Some(f) = folder.and_then(crate::filepatch::anticheat_found) { return Some(format!("This game has anti-cheat ({f}). Obsydyn leaves it alone.")) }
    if e.action == "config-key" && e.anticheat != Some(false) { return Some("Obsydyn does not know that this game is free of anti-cheat.".into()) }
    None
}

/// The engine a game folder shows (two levels deep): only a hint for the person, nothing is done with it.
pub fn engine_of(folder: &Path) -> Option<&'static str> {
    let mut unity = false; let mut unreal = false; let mut godot = false;
    for e in std::fs::read_dir(folder).into_iter().flatten().flatten() {
        let n = e.file_name().to_string_lossy().to_lowercase();
        if n == "unityplayer.dll" || n == "unitycrashhandler64.exe" || n.ends_with("_data") && e.path().join("globalgamemanagers").is_file() { unity = true }
        if n == "engine" && e.path().join("Binaries").is_dir() || n.ends_with("-win64-shipping.exe") { unreal = true }
        if n.ends_with(".pck") { godot = true }
        if e.path().is_dir() && (n == "binaries" || n.ends_with("_data")) {
            for f in std::fs::read_dir(e.path().join("Win64")).into_iter().flatten().flatten() {
                if f.file_name().to_string_lossy().to_lowercase().ends_with("-win64-shipping.exe") { unreal = true }
            }
        }
    }
    if unity { Some("Unity") } else if unreal { Some("Unreal Engine") } else if godot { Some("Godot") } else { None }
}

/// One game in the library check.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Row {
    pub id: String,
    pub title: String,
    pub store: String,
    /// auto (Obsydyn sets it) | self (the game follows the controller) | steam (Steam Input) | none
    pub group: String,
    /// auto: what Obsydyn does, in one sentence
    pub method: String,
    /// none and steam: the short reason
    pub reason: String,
    /// the game's own option, when the database names it
    pub hint: String,
    pub engine: Option<String>,
    pub steam_app: Option<String>,
    pub mod_hint: Option<ModHint>,
    /// the button helper knows this game's prompts: xbox | switch | n64 | gc
    #[serde(default)]
    pub helper: Option<String>,
    /// what covers the game: set (Obsydyn sets it) | ps (shows PlayStation buttons itself) | steam (Steam Input) | likely (an input library that follows the controller) | hint (an option in the game) | helper (card and overlay only)
    #[serde(default)]
    pub state: String,
    /// the state in one sentence, and what the person can do
    #[serde(default)]
    pub state_text: String,
    /// what the folder shows (engine, input libraries); saved with the row
    #[serde(default)]
    pub detect: Option<crate::inputdet::Detect>,
    /// Steam's own words about the game's controller support: "full", "partial" or empty
    #[serde(default)]
    pub steam_support: String,
    /// how the match was made: database | folder | steam | none
    #[serde(default)]
    pub basis: String,
}

pub const M_FILE: &str = "Writes the button style into the game's own settings file before it starts.";
pub const M_ENV: &str = "Sets an environment variable before it starts.";
pub const M_ARG: &str = "Adds the game's own launch option for the button style before it starts.";
pub const M_SDL: &str = "Sets the controller button hint for SDL games before it starts.";

/// Sorts one game into its group, from the database entry and what its folder shows.
pub fn classify(e: Option<&Entry>, w: &Who, folder: Option<&Path>) -> Row {
    classify_with(e, w, folder, folder.map(|f| crate::inputdet::detect(f, false)), None)
}

/// Like `classify`, with what the folder showed (`det`) and Steam's own controller facts (`steam`) already known.
pub fn classify_with(e: Option<&Entry>, w: &Who, folder: Option<&Path>, det: Option<crate::inputdet::Detect>, steam: Option<(String, bool)>) -> Row {
    let steam_app = if w.store == "steam" { Some(w.native_id.map(String::from).unwrap_or_else(|| w.game_id.trim_start_matches("steam:").to_string())).filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_digit())) } else { None };
    let engine = det.as_ref().and_then(|d| d.engine.clone()).or_else(|| folder.and_then(engine_of).map(String::from));
    let (steam_support, steam_manifest) = steam.unwrap_or_default();
    let mut r = Row { id: w.game_id.into(), title: w.title.into(), store: w.store.into(), group: "none".into(), method: String::new(), reason: String::new(), hint: String::new(), engine, steam_app: steam_app.clone(), mod_hint: e.and_then(|e| e.mod_hint.clone()), helper: e.and_then(crate::helper::layout_static).map(|l| l.key().to_string()), state: String::new(), state_text: String::new(), detect: det.clone(), steam_support, basis: "none".into() };
    match e {
        None => {
            if steam_app.is_some() { r.group = "steam".into(); r.reason = "Not in Obsydyn's database yet. Steam Input gives games that support it your controller's buttons.".into() }
            else { r.reason = "Not in Obsydyn's database yet.".into() }
        }
        Some(e) => {
            r.hint = e.hint.clone();
            match e.action.as_str() {
                "auto" => { r.group = "self".into(); r.reason = e.note.clone() }
                "config-key" | "env" | "launch-arg" => match auto_refusal(e, folder) {
                    Some(why) => r.reason = why,
                    None => {
                        r.group = "auto".into();
                        r.method = match e.action.as_str() { "env" => if e.sdl_labels && e.env.is_empty() { M_SDL } else { M_ENV }, "launch-arg" => M_ARG, _ => M_FILE }.into();
                    }
                },
                "hint" => {
                    if steam_app.is_some() && e.steam_input { r.group = "steam".into(); r.reason = "The game has its own option, and Steam Input can help too.".into() }
                    else { r.reason = "Only the game's own option changes this.".into() }
                }
                "steam-input" => {
                    if steam_app.is_some() { r.group = "steam".into(); r.reason = "Steam Input shows your controller's buttons in this game.".into() }
                    else { r.reason = "Only Steam Input changes this, and this copy is not from Steam.".into() }
                }
                _ => {
                    if steam_app.is_some() && e.steam_input { r.group = "steam".into(); r.reason = "Steam Input can show your controller's buttons in this game.".into() }
                    else { r.reason = "The game only knows Xbox buttons.".into() }
                }
            }
        }
    }
    let (state, text, basis) = state_of(e, &r, steam_app.is_some(), det.as_ref(), steam_manifest);
    r.state = state.into();
    r.state_text = text;
    r.basis = basis.into();
    r
}

/// The one state that covers a game, its sentence, and where the knowledge came from (database | folder | steam | none).
fn state_of(e: Option<&Entry>, r: &Row, is_steam: bool, det: Option<&crate::inputdet::Detect>, steam_manifest: bool) -> (&'static str, String, &'static str) {
    if r.group == "auto" { return ("set", "Obsydyn sets the button style before the game starts and can put everything back.".into(), "database") }
    if let Some(e) = e {
        match e.action.as_str() {
            "auto" => return ("ps", "This game shows the buttons of the controller you hold, PlayStation ones included. Nothing to set.".into(), "database"),
            "hint" => return ("hint", "The game has its own option for button prompts. Until you set it, the helper card says which button is which.".into(), "database"),
            _ => {}
        }
        if is_steam && (e.action == "steam-input" || e.steam_input) {
            return ("steam", "This game uses Steam Input, so it follows the controller Steam sees. Turn on PlayStation controller support in Steam's controller settings so it shows PlayStation buttons.".into(), "database");
        }
    }
    if is_steam && e.is_none() && (steam_manifest || det.map(|d| d.steam_input()).unwrap_or(false)) {
        let by = if steam_manifest { "steam" } else { "folder" };
        return ("steam", "This game uses Steam Input, so it follows the controller Steam sees. Turn on PlayStation controller support in Steam's controller settings so it shows PlayStation buttons.".into(), by);
    }
    if e.is_none() {
        if let Some(lib) = det.and_then(|d| d.likely_follows()) {
            return ("likely", format!("It uses {lib}, which tells controllers apart, so it very likely shows the buttons of the controller you hold. This is not confirmed."), "folder");
        }
    }
    let basis = if e.is_some() { "database" } else { "none" };
    ("helper", "Only Xbox buttons are known for this game. Obsydyn shows a card that says which button is which, and the live overlay when you turned it on.".into(), basis)
}

/// What a launch did: problems in words, and the settings files that really changed.
#[derive(Default, Debug)]
pub struct Outcome { pub problems: Vec<String>, pub files: Vec<PathBuf>, pub refused: Option<String>, pub args: Vec<String> }

/// The automatic step before a launch: refused for anti-cheat and online games, otherwise the
/// database's action (settings file written with a backup, or variables added to `env`).
pub fn apply_auto(e: &Entry, style: Style, pad: Style, program: Option<&Path>, folder: Option<&Path>, env: &mut Vec<(String, String)>) -> Outcome {
    if let Some(why) = auto_refusal(e, folder) { return Outcome { refused: Some(why), ..Default::default() } }
    let mut o = Outcome::default();
    if e.action == "config-key" {
        let nin = style == Style::Nintendo;
        let file = match e.writer.as_str() {
            "zelda64recomp" => zelda_file(folder),
            "retroarch" => retroarch_file(program),
            "" if !e.file.is_empty() && !e.key.is_empty() => Some(expand_in(&e.file, program)).filter(|f| f.is_file()),
            _ => None,
        };
        if let Some(f) = file {
            let r = match e.writer.as_str() {
                "zelda64recomp" => write_zelda(&f, nin),
                "retroarch" => write_retroarch(&f, nin),
                _ => match e.values.get(style.key()) {
                    Some(v) => crate::configs::read(&f.to_string_lossy()).and_then(|t| { let n = set_ini(&t, &e.section, &e.key, v, false); if n == t { return Ok(false) } crate::configs::write(&f.to_string_lossy(), &n).map(|_| true) }),
                    None => Ok(false),
                },
            };
            match r { Ok(true) => o.files.push(f), Ok(false) => {}, Err(m) => o.problems.push(format!("{}: {m}", e.title)) }
        }
    } else if e.action == "env" {
        env.extend(env_for(e, style, pad));
    } else if e.action == "launch-arg" {
        for k in ["any", style.key()] { o.args.extend(e.launch.get(k).into_iter().flatten().cloned()) }
    }
    o
}

/// A game the database does not list, but whose folder ships SDL: with a Nintendo controller in hand,
/// SDL's documented button-label hint makes its A and B follow the style. Anti-cheat games are left alone.
/// Returns why nothing was done, or None when the variable was added (or was not needed).
pub fn apply_detected(det: &crate::inputdet::Detect, style: Style, pad: Style, folder: Option<&Path>, env: &mut Vec<(String, String)>) -> Option<String> {
    if pad != Style::Nintendo || !(det.has("SDL2") || det.has("SDL3")) || det.steam_input() { return None }
    if let Some(f) = folder.and_then(crate::filepatch::anticheat_found) { return Some(format!("This game has anti-cheat ({f}). Obsydyn leaves it alone.")) }
    env.push(("SDL_GAMECONTROLLER_USE_BUTTON_LABELS".into(), if style == Style::Nintendo { "1" } else { "0" }.into()));
    None
}

/// Puts every listed settings file back from its backup. Returns how many were restored and what failed.
pub fn restore_files(files: &[PathBuf]) -> (usize, Vec<String>) {
    let mut ok = 0; let mut bad = Vec::new();
    for f in files {
        match crate::configs::restore(&f.to_string_lossy()) { Ok(()) => ok += 1, Err(m) => bad.push(format!("{}: {m}", f.display())) }
    }
    (ok, bad)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn who<'a>(store: &'a str, id: &'a str, native: Option<&'a str>, title: &'a str) -> Who<'a> { Who { store, game_id: id, native_id: native, title } }

    #[test]
    fn the_shipped_database_parses_and_finds_games_by_id_and_title() {
        let d = db();
        assert!(d.games.len() >= 10);
        assert_eq!(lookup(d, &who("steam", "steam:367520", Some("367520"), "Whatever")).unwrap().title, "Hollow Knight");
        // by title in another store, with punctuation and case ignored
        assert_eq!(lookup(d, &who("gog", "gog:1", None, "HOLLOW  knight")).unwrap().action, "auto");
        assert_eq!(lookup(d, &who("steam", "steam:526870", Some("526870"), "Satisfactory")).unwrap().action, "hint");
        assert!(lookup(d, &who("steam", "steam:1", Some("1"), "Some Unknown Game")).is_none());
        // the id only counts in its own store
        assert!(lookup(d, &who("epic", "epic:367520", Some("367520"), "Other")).is_none());
        assert_eq!(lookup(d, &who("recomp", "recomp:zelda64", None, "Zelda 64: Recompiled")).unwrap().writer, "zelda64recomp");
        assert_eq!(lookup(d, &who("recomp", "recomp:rl:zelda64recomp", Some("rl:zelda64recomp"), "x")).unwrap().writer, "zelda64recomp");
        assert_eq!(lookup(d, &who("app", "app:retroarch", Some("app:retroarch"), "RetroArch")).unwrap().writer, "retroarch");
        // no patches are listed yet, and unknown anti-cheat status is never assumed safe
        assert!(d.patches.is_empty());
        assert!(d.games.iter().filter(|g| g.action == "none" || g.action == "auto").all(|g| g.anticheat != Some(false)));
    }

    #[test]
    fn choices_fall_back_from_the_game_to_all_games_to_automatic() {
        assert_eq!(chosen(Some("nintendo"), Some("xbox")), "nintendo");
        assert_eq!(chosen(Some("default"), Some("xbox")), "xbox");
        assert_eq!(chosen(None, Some("nonsense")), "auto");
        assert_eq!(chosen(None, None), "auto");
        assert_eq!(effective("auto", Style::PlayStation), Style::PlayStation);
        assert_eq!(effective("xbox", Style::PlayStation), Style::Xbox);
        assert_eq!(style_of_vendor(0x054C), Style::PlayStation);
        assert_eq!(style_of_vendor(0x057E), Style::Nintendo);
        assert_eq!(style_of_vendor(0x045E), Style::Xbox);
    }

    #[test]
    fn each_action_has_its_plain_sentence() {
        let d = db();
        let hk = lookup(d, &who("steam", "steam:367520", Some("367520"), "")).unwrap();
        assert_eq!(describe(Some(hk), Style::Xbox).1, "This game picks its buttons itself.");
        let fh = lookup(d, &who("steam", "steam:1551360", Some("1551360"), "")).unwrap();
        assert_eq!(describe(Some(fh), Style::Xbox).1, "This game only knows Xbox buttons.");
        let generic = Entry { title: "G".into(), action: "config-key".into(), ..Default::default() };
        assert_eq!(describe(Some(&generic), Style::PlayStation).1, "Obsydyn sets PlayStation buttons in the game's settings before it starts.");
        assert_eq!(describe(None, Style::Xbox).0, "unknown");
    }

    #[test]
    fn ini_keys_are_replaced_or_added() {
        assert_eq!(set_ini("a = 1\nb = 2\n", "", "b", "9", false), "a = 1\nb = 9\n");
        assert_eq!(set_ini("a = 1\n", "", "menu", "true", true), "a = 1\nmenu = \"true\"\n");
        assert_eq!(set_ini("[Input]\nx=1\n[Other]\nx=5\n", "Other", "x", "7", false), "[Input]\nx=1\n[Other]\nx = 7\n");
        assert_eq!(set_ini("[Input]\nx=1\n[Other]\ny=5\n", "Input", "Prompts", "2", false), "[Input]\nx=1\nPrompts = 2\n[Other]\ny=5\n");
        assert_eq!(set_ini("[A]\nx=1\n", "B", "k", "v", false), "[A]\nx=1\n[B]\nk = v\n");
        assert_eq!(set_ini("a=1\r\nb=2\r\n", "", "b", "3", false), "a=1\r\nb = 3\r\n");
    }

    fn controls() -> serde_json::Value {
        let b = |t: u32, i: i32| serde_json::json!({"input_type": t, "input_id": i});
        serde_json::json!({
            "keyboard": { "A": [b(1, 4), b(0, 0)] },
            "controller": {
                "A": [b(3, 0), b(0, 0)], "B": [b(3, 2), b(0, 0)], "C_RIGHT": [b(4, 3), b(3, 1)], "ACCEPT_MENU": [b(3, 0), b(0, 0)],
                "Z": [b(4, 5), b(0, 0)]
            }
        })
    }

    #[test]
    fn zelda_nintendo_layout_moves_the_default_buttons_and_back() {
        let orig = controls();
        let mut v = orig.clone();
        assert!(zelda_layout(&mut v, true));
        assert_eq!(v["controller"]["A"][0]["input_id"], 1);
        assert_eq!(v["controller"]["B"][0]["input_id"], 0);
        assert_eq!(v["controller"]["C_RIGHT"][1]["input_id"], 2);
        assert_eq!(v["controller"]["C_RIGHT"][0]["input_id"], 3, "the stick binding is not a button");
        assert_eq!(v["controller"]["ACCEPT_MENU"][0]["input_id"], 1);
        assert_eq!(v["keyboard"], orig["keyboard"]);
        assert_eq!(v["controller"]["Z"], orig["controller"]["Z"]);
        // doing it again changes nothing; any other style puts the defaults back
        assert!(!zelda_layout(&mut v, true));
        assert!(zelda_layout(&mut v, false));
        assert_eq!(v, orig);
        assert!(!zelda_layout(&mut v, false));
    }

    #[test]
    fn zelda_keeps_the_persons_own_bindings() {
        let mut v = controls();
        v["controller"]["A"][0]["input_id"] = serde_json::json!(7);
        assert!(zelda_layout(&mut v, true));
        assert_eq!(v["controller"]["A"][0]["input_id"], 7);
    }

    #[test]
    fn writers_change_real_files_keep_a_backup_and_the_backup_restores() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("controls.json");
        std::fs::write(&f, pretty4(&controls())).unwrap();
        assert!(write_zelda(&f, true).unwrap());
        let now: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!(now["controller"]["A"][0]["input_id"], 1);
        assert!(crate::configs::backup_of(&f).is_file());
        assert!(!write_zelda(&f, true).unwrap());
        crate::configs::restore(&f.to_string_lossy()).unwrap();
        let back: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!(back, controls());

        let r = t.path().join("retroarch.cfg");
        std::fs::write(&r, "video_fullscreen = \"true\"\nmenu_swap_ok_cancel_buttons = \"false\"\n").unwrap();
        assert!(write_retroarch(&r, false).unwrap());
        assert_eq!(std::fs::read_to_string(&r).unwrap(), "video_fullscreen = \"true\"\nmenu_swap_ok_cancel_buttons = \"true\"\n");
        assert!(crate::configs::backup_of(&r).is_file());
        assert!(write_retroarch(&r, true).unwrap());
        assert!(std::fs::read_to_string(&r).unwrap().contains("menu_swap_ok_cancel_buttons = \"false\""));
        // the very first file is still the one kept
        assert!(std::fs::read_to_string(crate::configs::backup_of(&r)).unwrap().contains("\"false\""));
    }

    #[test]
    fn apply_auto_adds_env_and_writes_through_the_writer() {
        let t = tempfile::tempdir().unwrap();
        let mut e = Entry { title: "SDL game".into(), action: "env".into(), sdl_labels: true, ..Default::default() };
        e.env.insert("any".into(), [("X".to_string(), "1".to_string())].into());
        e.env.insert("playstation".into(), [("PS".to_string(), "yes".to_string())].into());
        let mut env = Vec::new();
        assert!(apply_auto(&e, Style::PlayStation, Style::Nintendo, None, None, &mut env).problems.is_empty());
        assert!(env.contains(&("X".into(), "1".into())) && env.contains(&("PS".into(), "yes".into())));
        assert!(env.contains(&("SDL_GAMECONTROLLER_USE_BUTTON_LABELS".into(), "0".into())));
        let mut env2 = Vec::new();
        apply_auto(&e, Style::Nintendo, Style::Nintendo, None, None, &mut env2);
        assert!(env2.contains(&("SDL_GAMECONTROLLER_USE_BUTTON_LABELS".into(), "1".into())));

        // a plain INI key, with the file named in the database
        let f = t.path().join("Game.ini");
        std::fs::write(&f, "[Input]\nPrompts=0\n").unwrap();
        let mut c = Entry { title: "Cfg".into(), action: "config-key".into(), anticheat: Some(false), file: f.to_string_lossy().to_string(), section: "Input".into(), key: "Prompts".into(), ..Default::default() };
        c.values = [("playstation".to_string(), "1".to_string())].into();
        let mut env3 = Vec::new();
        assert!(apply_auto(&c, Style::PlayStation, Style::PlayStation, None, None, &mut env3).problems.is_empty());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "[Input]\nPrompts = 1\n");
        assert!(crate::configs::backup_of(&f).is_file());
        // a style with no value in the database writes nothing
        apply_auto(&c, Style::Xbox, Style::Xbox, None, None, &mut env3);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "[Input]\nPrompts = 1\n");
    }
    #[test]
    fn anticheat_and_online_games_are_never_touched() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("Game.ini");
        std::fs::write(&f, "[Input]\nPrompts=0\n").unwrap();
        let mk = |ac: Option<bool>, on: Option<bool>| { let mut c = Entry { title: "Cfg".into(), action: "config-key".into(), anticheat: ac, online: on, file: f.to_string_lossy().to_string(), section: "Input".into(), key: "Prompts".into(), ..Default::default() }; c.values = [("playstation".to_string(), "1".to_string())].into(); c };
        let mut env = Vec::new();
        for c in [mk(Some(true), Some(false)), mk(Some(false), Some(true)), mk(None, Some(false))] {
            let o = apply_auto(&c, Style::PlayStation, Style::PlayStation, None, None, &mut env);
            assert!(o.refused.is_some() && o.files.is_empty());
            assert_eq!(std::fs::read_to_string(&f).unwrap(), "[Input]\nPrompts=0\n");
            assert!(!crate::configs::backup_of(&f).exists());
        }
        // an anti-cheat folder wins over a clean database entry, for settings files and for variables
        let g = t.path().join("game");
        std::fs::create_dir_all(g.join("EasyAntiCheat")).unwrap();
        let ok = mk(Some(false), Some(false));
        assert!(apply_auto(&ok, Style::PlayStation, Style::PlayStation, None, Some(&g), &mut env).refused.unwrap().contains("anti-cheat"));
        let mut e = Entry { title: "E".into(), action: "env".into(), ..Default::default() };
        e.env.insert("any".into(), [("X".to_string(), "1".to_string())].into());
        assert!(apply_auto(&e, Style::Xbox, Style::Xbox, None, Some(&g), &mut env).refused.is_some());
        assert!(env.is_empty());
        // and without any of that it works, naming the file that changed
        let o = apply_auto(&ok, Style::PlayStation, Style::PlayStation, None, None, &mut env);
        assert_eq!(o.files, vec![f.clone()]);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "[Input]\nPrompts = 1\n");
        // restore all: the backup comes back, a second call has nothing left
        let (n, bad) = restore_files(&o.files);
        assert_eq!((n, bad.len()), (1, 0));
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "[Input]\nPrompts=0\n");
        assert_eq!(restore_files(&o.files).1.len(), 1);
    }

    #[test]
    fn the_library_check_sorts_games_into_groups() {
        let d = db();
        let row = |store: &str, id: &str, native: Option<&str>, title: &str| classify(lookup(d, &who(store, id, native, title)), &who(store, id, native, title), None);
        assert_eq!(row("steam", "steam:367520", Some("367520"), "Hollow Knight").group, "self");
        assert_eq!(row("steam", "steam:1551360", Some("1551360"), "Forza Horizon 5").group, "none");
        assert_eq!(row("recomp", "recomp:zelda64", None, "Zelda 64: Recompiled").group, "auto");
        let u = row("steam", "steam:99999999", Some("99999999"), "Never Heard Of It");
        assert_eq!((u.group.as_str(), u.steam_app.as_deref()), ("steam", Some("99999999")));
        assert_eq!(row("gog", "gog:1", None, "Never Heard Of It").group, "none");
        // a marked anti-cheat game is not "set automatically", whatever its action says
        let mut e = Entry { title: "X".into(), action: "env".into(), anticheat: Some(true), ..Default::default() };
        assert_eq!(classify(Some(&e), &who("steam", "steam:5", Some("5"), "X"), None).group, "none");
        e.anticheat = Some(false);
        assert_eq!(classify(Some(&e), &who("steam", "steam:5", Some("5"), "X"), None).group, "auto");
    }

    #[test]
    fn engines_are_recognised_from_the_folder() {
        let t = tempfile::tempdir().unwrap();
        assert_eq!(engine_of(t.path()), None);
        std::fs::write(t.path().join("UnityPlayer.dll"), "x").unwrap();
        assert_eq!(engine_of(t.path()), Some("Unity"));
        let u = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(u.path().join("Engine/Binaries")).unwrap();
        assert_eq!(engine_of(u.path()), Some("Unreal Engine"));
    }

    #[test]
    fn recomps_and_ports_are_found_by_id_and_title_with_their_system() {
        let d = db();
        let find = |store: &str, id: &str, native: Option<&str>, title: &str| lookup(d, &who(store, id, native, title));
        let mkw = find("recomp", "recomp:rl:mkw-recomp", Some("rl:mkw-recomp"), "whatever").unwrap();
        assert_eq!((mkw.system.as_str(), mkw.key.as_str(), mkw.section.as_str(), mkw.anticheat, mkw.online), ("switch", "BUTTON_ICONS", "input", Some(false), Some(false)));
        // by the program's own name, and by the launcher's title
        assert_eq!(find("recomp", "recomp:mkw", None, "mkw").unwrap().key, "BUTTON_ICONS");
        assert_eq!(find("recomp", "recomp:rl:x", Some("rl:x"), "MKW Recomp").unwrap().key, "BUTTON_ICONS");
        for (id, title, sys) in [
            ("recomp:zelda64", "Zelda 64: Recompiled", "n64"), ("recomp:soh", "Ship of Harkinian", "n64"), ("recomp:2ship", "2 Ship 2 Harkinian", "n64"),
            ("recomp:sm64", "sm64coopdx", "n64"), ("recomp:perfectdark", "Perfect Dark", "n64"), ("recomp:starfox64", "Star Fox 64: Recompiled", "n64"),
            ("recomp:rl:cv64recomp", "Castlevania 64 Recompiled", "n64"), ("app:dolphin", "Dolphin", "gc"), ("app:ryujinx", "Ryujinx", "switch"),
        ] {
            let store = if id.starts_with("app:") { "app" } else { "recomp" };
            assert_eq!(find(store, id, None, title).unwrap_or_else(|| panic!("{title}")).system, sys, "{title}");
        }
        // a port is never found in another store by its id, and only mkw gets a written setting
        assert!(find("steam", "steam:soh", Some("soh"), "Other").is_none());
        let writers: Vec<&str> = d.games.iter().filter(|g| g.action == "config-key").map(|g| g.title.as_str()).collect();
        assert_eq!(writers, ["Zelda 64: Recompiled", "Mario Kart World: Recompiled", "RetroArch"]);
        // coop can play online: it is not marked offline
        assert_eq!(find("recomp", "recomp:sm64", None, "x").unwrap().online, None);
    }

    #[test]
    fn mkw_gets_its_icon_style_written_beside_the_program_and_is_restorable() {
        let d = db();
        let e = lookup(d, &who("recomp", "recomp:rl:mkw-recomp", Some("rl:mkw-recomp"), "MKW Recomp")).unwrap();
        let t = tempfile::tempdir().unwrap();
        let exe = t.path().join("mkw.exe");
        let ini = t.path().join("mkw.ini");
        std::fs::write(&ini, "[launcher]\ngame_dir = games\n# BUTTON_ICONS = auto\n[input]\nMOTION = 1\n").unwrap();
        let mut env = Vec::new();
        let o = apply_auto(e, Style::PlayStation, Style::PlayStation, Some(&exe), None, &mut env);
        assert!(o.problems.is_empty() && o.refused.is_none(), "{:?}", o.problems);
        assert_eq!(o.files, vec![ini.clone()]);
        assert_eq!(std::fs::read_to_string(&ini).unwrap(), "[launcher]\ngame_dir = games\n# BUTTON_ICONS = auto\n[input]\nMOTION = 1\nBUTTON_ICONS = playstation\n");
        assert!(crate::configs::backup_of(&ini).is_file());
        // a new style replaces the value, without a second line
        apply_auto(e, Style::Nintendo, Style::Nintendo, Some(&exe), None, &mut env);
        let now = std::fs::read_to_string(&ini).unwrap();
        assert_eq!(now.matches("BUTTON_ICONS = nintendo").count(), 1);
        assert!(!now.contains("playstation"));
        assert!(env.is_empty());
        // no settings file yet: nothing is created, nothing breaks
        let other = tempfile::tempdir().unwrap();
        let o2 = apply_auto(e, Style::Xbox, Style::Xbox, Some(&other.path().join("mkw.exe")), None, &mut env);
        assert!(o2.files.is_empty() && o2.problems.is_empty() && !other.path().join("mkw.ini").exists());
        // restore puts the first file back
        let (n, bad) = restore_files(&o.files);
        assert_eq!((n, bad.len()), (1, 0));
        assert_eq!(std::fs::read_to_string(&ini).unwrap(), "[launcher]\ngame_dir = games\n# BUTTON_ICONS = auto\n[input]\nMOTION = 1\n");
        // a game folder with anti-cheat is still refused
        let g = t.path().join("g");
        std::fs::create_dir_all(g.join("EasyAntiCheat")).unwrap();
        assert!(apply_auto(e, Style::Xbox, Style::Xbox, Some(&exe), Some(&g), &mut env).refused.is_some());
    }

    #[test]
    fn program_dir_expands_beside_the_program() {
        assert_eq!(expand_in("{program_dir}/mkw.ini", Some(Path::new("/g/mkw.exe"))), Path::new("/g").join("mkw.ini"));
        assert_eq!(expand_in("{program_dir}/mkw.ini", None), PathBuf::new());
        assert_eq!(expand_in("/plain/file.ini", Some(Path::new("/g/mkw.exe"))), PathBuf::from("/plain/file.ini"));
    }

    #[test]
    fn the_library_check_names_the_helper_layout() {
        let d = db();
        let row = |store: &str, id: &str, title: &str| classify(lookup(d, &who(store, id, None, title)), &who(store, id, None, title), None);
        assert_eq!(row("recomp", "recomp:rl:mkw-recomp", "MKW Recomp").group, "auto");
        assert_eq!(row("recomp", "recomp:rl:mkw-recomp", "MKW Recomp").helper.as_deref(), Some("switch"));
        assert_eq!(row("recomp", "recomp:soh", "x").helper.as_deref(), Some("n64"));
        assert_eq!(row("steam", "steam:1551360", "Forza Horizon 5").helper.as_deref(), Some("xbox"));
        assert_eq!(row("steam", "steam:367520", "Hollow Knight").helper, None);
    }

    #[test]
    fn database_entries_are_sane() {
        let d = db();
        for g in &d.games {
            assert!(!g.title.is_empty());
            assert!(matches!(g.action.as_str(), "auto" | "config-key" | "env" | "launch-arg" | "steam-input" | "hint" | "none"), "{}", g.title);
            if let Some(m) = &g.mod_hint { assert!(m.url.starts_with("https://") && !m.name.is_empty(), "{}", g.title) }
            if g.store == "steam" { assert!(g.ids.iter().all(|i| i.chars().all(|c| c.is_ascii_digit())), "{}", g.title) }
            // anything Obsydyn would change by itself must be marked safe
            if matches!(g.action.as_str(), "config-key" | "env" | "launch-arg") { assert_eq!(g.anticheat, Some(false), "{}", g.title) }
        }
    }
    fn mk(files: &[(&str, &[u8])]) -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        for (r, b) in files { let p = t.path().join(r); std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(p, b).unwrap() }
        t
    }

    #[test]
    fn the_database_is_big_and_has_no_duplicate_steam_ids() {
        let d = db();
        assert!(d.games.len() >= 250, "{}", d.games.len());
        let mut seen = std::collections::HashSet::new();
        for g in d.games.iter().filter(|g| g.store == "steam") { for i in &g.ids { assert!(seen.insert(i.clone()), "duplicate id {i} ({})", g.title) } }
        for a in ["auto", "hint", "none", "steam-input"] { assert!(d.games.iter().any(|g| g.action == a), "{a}") }
        // Steam-only entries carry the flag, and every game that follows Steam Input says so
        assert!(d.games.iter().filter(|g| g.action == "steam-input").all(|g| g.steam_input && g.store == "steam"));
    }

    #[test]
    fn every_state_is_reached_from_the_database_and_the_folder() {
        let d = db();
        let st = |store: &str, id: &str, title: &str, folder: Option<&Path>| { let w = who(store, id, None, title); classify(lookup(d, &w), &w, folder) };
        assert_eq!(st("steam", "steam:367520", "Hollow Knight", None).state, "ps");
        assert_eq!(st("steam", "steam:1551360", "Forza Horizon 5", None).state, "helper");
        assert_eq!(st("steam", "steam:526870", "Satisfactory", None).state, "hint");
        assert_eq!(st("recomp", "recomp:zelda64", "x", None).state, "set");
        // unknown games: the folder decides
        let rw = mk(&[("g.exe", b"MZ"), ("UnityPlayer.dll", b"x"), ("G_Data/Managed/Rewired_Core.dll", b"x")]);
        let r = st("gog", "gog:9", "Unlisted Unity Game", Some(rw.path()));
        assert_eq!((r.state.as_str(), r.basis.as_str(), r.engine.as_deref()), ("likely", "folder", Some("Unity")));
        let si = mk(&[("g.exe", b"MZ"), ("game_actions_1.vdf", b"x")]);
        assert_eq!(st("steam", "steam:99999990", "Unlisted Steam Game", Some(si.path())).state, "steam");
        assert_eq!(st("gog", "gog:9", "Unlisted Steam Game", Some(si.path())).state, "helper", "outside Steam the file does not help");
        let plain = mk(&[("g.exe", b"MZ")]);
        let r = st("gog", "gog:9", "Unlisted Plain Game", Some(plain.path()));
        assert_eq!((r.state.as_str(), r.basis.as_str()), ("helper", "none"));
        // Steam's own app info marks a game that uses Steam Input
        let w = who("steam", "steam:99999991", Some("99999991"), "Unlisted Steam Game 2");
        let r = classify_with(None, &w, None, None, Some(("full".into(), true)));
        assert_eq!((r.state.as_str(), r.basis.as_str(), r.steam_support.as_str()), ("steam", "steam", "full"));
        // a database entry that says Steam Input only
        let e = Entry { title: "SI".into(), action: "steam-input".into(), steam_input: true, ..Default::default() };
        assert_eq!(classify(Some(&e), &who("steam", "steam:5", Some("5"), "SI"), None).state, "steam");
        assert_eq!(classify(Some(&e), &who("gog", "gog:5", None, "SI"), None).state, "helper");
    }

    #[test]
    fn launch_arguments_and_detected_sdl_hints_are_applied_only_where_safe() {
        let mut e = Entry { title: "A".into(), action: "launch-arg".into(), anticheat: Some(false), ..Default::default() };
        e.launch.insert("playstation".into(), vec!["-gamepad=ps".into()]);
        e.launch.insert("any".into(), vec!["-x".into()]);
        let mut env = Vec::new();
        assert_eq!(apply_auto(&e, Style::PlayStation, Style::PlayStation, None, None, &mut env).args, ["-x", "-gamepad=ps"]);
        assert!(apply_auto(&e, Style::Xbox, Style::Xbox, None, None, &mut env).args == ["-x"]);
        let sdl = mk(&[("SDL2.dll", b"x"), ("g.exe", b"MZ")]);
        let det = crate::inputdet::detect(sdl.path(), false);
        let mut env = Vec::new();
        assert!(apply_detected(&det, Style::Xbox, Style::PlayStation, Some(sdl.path()), &mut env).is_none() && env.is_empty(), "only a Nintendo pad needs it");
        assert!(apply_detected(&det, Style::Xbox, Style::Nintendo, Some(sdl.path()), &mut env).is_none());
        assert_eq!(env, [("SDL_GAMECONTROLLER_USE_BUTTON_LABELS".to_string(), "0".to_string())]);
        let ac = mk(&[("SDL2.dll", b"x"), ("EasyAntiCheat/x.dll", b"x")]);
        let mut env2 = Vec::new();
        assert!(apply_detected(&crate::inputdet::detect(ac.path(), false), Style::Nintendo, Style::Nintendo, Some(ac.path()), &mut env2).unwrap().contains("anti-cheat") && env2.is_empty());
    }
}
