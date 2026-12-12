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
    /// auto | config-key | env | hint | none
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
    /// env: the game uses SDL2, so its button-label hint follows the style
    #[serde(default)]
    pub sdl_labels: bool,
    #[serde(default)]
    pub anticheat: Option<bool>,
    #[serde(default)]
    pub online: Option<bool>,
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

/// Does what the database says for this game before it starts: settings are written (with a
/// backup), environment variables are added to `env`. Returns what could not be done, in words.
pub fn before_launch(e: &Entry, style: Style, pad: Style, program: Option<&Path>, folder: Option<&Path>, env: &mut Vec<(String, String)>) -> Vec<String> {
    let mut problems = Vec::new();
    match e.action.as_str() {
        "env" => env.extend(env_for(e, style, pad)),
        "config-key" => {
            let nin = style == Style::Nintendo;
            let r = match e.writer.as_str() {
                "zelda64recomp" => zelda_file(folder).map(|f| write_zelda(&f, nin)),
                "retroarch" => retroarch_file(program).map(|f| write_retroarch(&f, nin)),
                "" if !e.file.is_empty() && !e.key.is_empty() => {
                    let f = expand(&e.file);
                    match (f.is_file(), e.values.get(style.key())) {
                        (true, Some(v)) => Some((|| { let t = crate::configs::read(&f.to_string_lossy())?; let n = set_ini(&t, &e.section, &e.key, v, false); if n == t { return Ok(false) } crate::configs::write(&f.to_string_lossy(), &n).map(|_| true) })()),
                        _ => None,
                    }
                }
                _ => None,
            };
            // no settings file yet (the game never ran): nothing to change, and nothing to report
            if let Some(Err(m)) = r { problems.push(format!("{}: {m}", e.title)) }
        }
        _ => {}
    }
    problems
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
    fn before_launch_adds_env_and_writes_through_the_writer() {
        let t = tempfile::tempdir().unwrap();
        let mut e = Entry { title: "SDL game".into(), action: "env".into(), sdl_labels: true, ..Default::default() };
        e.env.insert("any".into(), [("X".to_string(), "1".to_string())].into());
        e.env.insert("playstation".into(), [("PS".to_string(), "yes".to_string())].into());
        let mut env = Vec::new();
        assert!(before_launch(&e, Style::PlayStation, Style::Nintendo, None, None, &mut env).is_empty());
        assert!(env.contains(&("X".into(), "1".into())) && env.contains(&("PS".into(), "yes".into())));
        assert!(env.contains(&("SDL_GAMECONTROLLER_USE_BUTTON_LABELS".into(), "0".into())));
        let mut env2 = Vec::new();
        before_launch(&e, Style::Nintendo, Style::Nintendo, None, None, &mut env2);
        assert!(env2.contains(&("SDL_GAMECONTROLLER_USE_BUTTON_LABELS".into(), "1".into())));

        // a plain INI key, with the file named in the database
        let f = t.path().join("Game.ini");
        std::fs::write(&f, "[Input]\nPrompts=0\n").unwrap();
        let mut c = Entry { title: "Cfg".into(), action: "config-key".into(), file: f.to_string_lossy().to_string(), section: "Input".into(), key: "Prompts".into(), ..Default::default() };
        c.values = [("playstation".to_string(), "1".to_string())].into();
        let mut env3 = Vec::new();
        assert!(before_launch(&c, Style::PlayStation, Style::PlayStation, None, None, &mut env3).is_empty());
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "[Input]\nPrompts = 1\n");
        assert!(crate::configs::backup_of(&f).is_file());
        // a style with no value in the database writes nothing
        before_launch(&c, Style::Xbox, Style::Xbox, None, None, &mut env3);
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "[Input]\nPrompts = 1\n");
    }
}
