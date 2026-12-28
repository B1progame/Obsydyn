//! Put back what a player's start changed: after the game ends, the settings file (or registry value)
//! holds again what it held before the start, so the next player finds the game as it was.
//!
//! Every write made for a player (name, language) is noted as before/after in `zurueck:<game>`, so it also
//! survives a crash. Only Obsydyn's own change is undone: what the person changed in the game since stays.

use crate::sprachename::Reg;
use crate::App;
use serde::{Deserialize, Serialize};
use std::path::Path;

/// Larger files are no settings files: they are not noted.
const MAX: usize = 256 * 1024;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Note {
    /// the file, or the registry key
    pub file: String,
    /// the registry value's name and kind; empty for a file
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub kind: String,
    pub before: String,
    pub after: String,
}

fn key(game: &str) -> String { format!("zurueck:{game}") }

pub fn notes(a: &App, game: &str) -> Vec<Note> {
    a.store.get_setting(None, &key(game)).ok().flatten().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

fn save(a: &App, game: &str, list: &[Note]) {
    let t = if list.is_empty() { String::new() } else { serde_json::to_string(list).unwrap_or_default() };
    if let Err(e) = a.store.set_setting(None, &key(game), &t) { eprintln!("could not note a change of {game}: {e}") }
}

fn read(file: &Path) -> Option<String> { String::from_utf8(std::fs::read(file).ok()?).ok().filter(|t| t.len() <= MAX) }

/// Runs `write`, noting what it changed in `file`.
pub fn around<T>(a: &App, game: &str, file: &Path, write: impl FnOnce() -> T) -> T {
    let before = read(file);
    let out = write();
    if let (Some(before), Some(after)) = (before, read(file)) {
        if before != after { note(a, game, Note { file: file.to_string_lossy().into_owned(), name: String::new(), kind: String::new(), before, after }) }
    }
    out
}

pub fn note(a: &App, game: &str, n: Note) {
    let mut list = notes(a, game);
    list.push(n);
    save(a, game, &list);
}

/// The text `cur` with the change before -> after taken back, or None when the person changed that place since.
pub fn undo(cur: &str, before: &str, after: &str) -> Option<String> {
    if cur == after { return Some(before.to_string()) }
    let split = |t: &str| t.split_inclusive('\n').map(String::from).collect::<Vec<_>>();
    let (b, a, mut c) = (split(before), split(after), split(cur));
    let head = b.iter().zip(&a).take_while(|(x, y)| x == y).count();
    let tail = b[head..].iter().rev().zip(a[head..].iter().rev()).take_while(|(x, y)| x == y).count();
    let (old, new) = (&b[head..b.len() - tail], &a[head..a.len() - tail]);
    let bare = |s: &str| s.trim_end_matches(['\r', '\n']).to_string();
    let once = |c: &[String], line: &str| {
        let hit: Vec<usize> = c.iter().enumerate().filter(|(_, l)| bare(l) == bare(line)).map(|(i, _)| i).collect();
        (hit.len() == 1).then(|| hit[0])
    };
    let mut changed = false;
    if old.len() == new.len() {
        for (o, n) in old.iter().zip(new) {
            if o == n { continue }
            if let Some(i) = once(&c, n) {
                let eol = &c[i][bare(&c[i]).len()..];
                c[i] = format!("{}{eol}", bare(o));
                changed = true;
            }
        }
    } else if new.len() > old.len() {
        // lines Obsydyn added (a missing key, a missing section): taken out again
        for n in new.iter().filter(|n| !old.iter().any(|o| bare(o) == bare(n))) {
            if bare(n).is_empty() { continue }
            if let Some(i) = once(&c, n) { c.remove(i); changed = true; }
        }
    }
    if changed { return Some(c.concat()) }
    undo_piece(cur, before, after)
}

/// One-line files (minified JSON): the changed piece with a little of what stands before it.
fn undo_piece(cur: &str, before: &str, after: &str) -> Option<String> {
    let pre: usize = before.chars().zip(after.chars()).take_while(|(x, y)| x == y).map(|(c, _)| c.len_utf8()).sum();
    let suf: usize = before[pre..].chars().rev().zip(after[pre..].chars().rev()).take_while(|(x, y)| x == y).map(|(c, _)| c.len_utf8()).sum();
    let (old, new) = (&before[pre..before.len() - suf], &after[pre..after.len() - suf]);
    // from the key's opening quote or the start of the word, so a short value cannot match elsewhere
    let head = &after[..pre];
    let mut from = head.len().saturating_sub(24);
    while !head.is_char_boundary(from) { from += 1 }
    let ctx = &head[from..];
    let end: String = after[after.len() - suf..].chars().take(1).collect();
    let want = format!("{ctx}{new}{end}");
    if want.len() < 6 || cur.matches(&want).count() != 1 { return None }
    Some(cur.replacen(&want, &format!("{ctx}{old}{end}"), 1))
}

/// Takes back one note. Ok: done or nothing to do any more. Err: try again later.
fn undo_note(reg: &dyn Reg, n: &Note) -> Result<(), String> {
    if !n.name.is_empty() {
        let cur = reg.list(&n.file).into_iter().find(|v| v.name == n.name).map(|v| v.value);
        return if cur.as_deref() == Some(n.after.as_str()) { reg.set(&n.file, &n.name, &n.kind, &n.before) } else { Ok(()) };
    }
    let file = Path::new(&n.file);
    if !file.exists() { return Ok(()) }
    let Some(cur) = read(file) else { return Err("The file cannot be read".into()) };
    match undo(&cur, &n.before, &n.after) {
        Some(t) => std::fs::write(file, t.as_bytes()).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

/// Takes back every noted change of a game, the latest first. What fails stays noted.
pub fn restore_with(a: &App, game: &str, reg: &dyn Reg, steam_open: bool) {
    let list = notes(a, game);
    if list.is_empty() { return }
    let mut keep: Vec<Note> = Vec::new();
    for n in list.iter().rev() {
        // Steam rewrites its manifest while it runs: later
        if steam_open && n.file.ends_with(".acf") { keep.push(n.clone()); continue }
        if let Err(e) = undo_note(reg, n) { eprintln!("could not put a setting of {game} back: {e}"); keep.push(n.clone()) }
    }
    keep.reverse();
    save(a, game, &keep);
}

/// The same, for the real PC. Not while the game still runs (a launcher handed over, Obsydyn restarted).
pub fn restore(a: &App, game: &str) {
    if notes(a, game).is_empty() || a.runs.contains_key(game) { return }
    let exe = a.store.get_game(&obsydyn_core::GameId(game.to_string())).ok().flatten().and_then(|g| g.exe).and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()));
    if exe.map(|e| crate::playername::process_running(&e)).unwrap_or(false) { return }
    let steam = notes(a, game).iter().any(|n| n.file.ends_with(".acf")) && crate::playername::process_running(if cfg!(windows) { "steam.exe" } else { "steam" });
    restore_with(a, game, &crate::sprachename::RealReg, steam);
}

/// At Obsydyn's start: whatever a crash or a power cut left changed.
pub fn restore_all(a: &App) {
    let games: Vec<String> = a.store.all_settings(None).unwrap_or_default().into_iter().filter(|(_, v)| !v.is_empty()).filter_map(|(k, _)| k.strip_prefix("zurueck:").map(String::from)).collect();
    for g in games { restore(a, &g) }
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::sprachename::RegVal;
    

    struct NoReg;
    impl Reg for NoReg {
        fn list(&self, _: &str) -> Vec<RegVal> { Vec::new() }
        fn set(&self, _: &str, _: &str, _: &str, _: &str) -> Result<(), String> { Ok(()) }
    }
    fn app() -> App { App { store: obsydyn_core::store::Store::open_memory().unwrap(), runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 } }
    fn put(f: &Path, t: &str) { std::fs::write(f, t).unwrap() }
    fn get(f: &Path) -> String { std::fs::read_to_string(f).unwrap() }

    #[test]
    fn only_obsydyns_change_is_taken_back() {
        // the game rewrote the volume while it ran: it stays
        assert_eq!(undo("name=Zoë\r\nvolume=9\r\n", "name=Host\r\nvolume=3\r\n", "name=Zoë\r\nvolume=3\r\n").as_deref(), Some("name=Host\r\nvolume=9\r\n"));
        // the person changed the name in the game: it stays
        assert_eq!(undo("name=Other\nv=1\n", "name=Host\nv=0\n", "name=Mia\nv=0\n"), None);
        // an added key is taken out
        assert_eq!(undo("a=1\nlang=de\nb=2\n", "a=1\n", "a=1\nlang=de\n").as_deref(), Some("a=1\nb=2\n"));
        // one line of JSON
        assert_eq!(undo(r#"{"language":"de","vol":9}"#, r#"{"language":"en","vol":3}"#, r#"{"language":"de","vol":3}"#).as_deref(), Some(r#"{"language":"en","vol":9}"#));
        assert_eq!(undo(r#"{"language":"fr","vol":9}"#, r#"{"language":"en","vol":3}"#, r#"{"language":"de","vol":3}"#), None);
    }

    #[test]
    fn two_players_switch_back_and_forth_and_a_crash_is_healed_later() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("Einstellungen ü.ini");
        put(&f, "Language=English\nPlayerName=Host\n");
        let a = app();
        let original = get(&f);
        for (lang, name) in [("German", "Jürgen"), ("French", "Zoë"), ("German", "Jürgen")] {
            around(&a, "g", &f, || put(&f, &format!("Language={lang}\nPlayerName=Host\n")));
            around(&a, "g", &f, || put(&f, &format!("Language={lang}\nPlayerName={name}\n")));
            assert_eq!(notes(&a, "g").len(), 2);
            restore_with(&a, "g", &NoReg, false);
            assert_eq!(get(&f), original);
            assert!(notes(&a, "g").is_empty());
        }
        // a crash: the notes are in the database and are taken back at the next start
        around(&a, "g", &f, || put(&f, "Language=German\nPlayerName=Host\n"));
        restore_all(&a);
        assert_eq!(get(&f), original);
    }

    #[test]
    fn a_read_only_file_stays_noted_and_is_healed_when_it_can_be_written() {
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("s.ini");
        put(&f, "a=1\n");
        let a = app();
        around(&a, "g", &f, || put(&f, "a=2\n"));
        let set = |ro: bool| { let mut p = std::fs::metadata(&f).unwrap().permissions(); p.set_readonly(ro); std::fs::set_permissions(&f, p).unwrap() };
        set(true);
        restore_with(&a, "g", &NoReg, false);
        assert_eq!((get(&f).as_str(), notes(&a, "g").len()), ("a=2\n", 1));
        set(false);
        restore_with(&a, "g", &NoReg, false);
        assert_eq!((get(&f).as_str(), notes(&a, "g").len()), ("a=1\n", 0));
    }

    #[test]
    fn a_missing_file_and_a_steam_manifest_while_steam_runs() {
        let t = tempfile::tempdir().unwrap();
        let m = t.path().join("appmanifest_1.acf");
        put(&m, "x");
        let a = app();
        around(&a, "g", &m, || put(&m, "y"));
        restore_with(&a, "g", &NoReg, true);
        assert_eq!(notes(&a, "g").len(), 1);
        std::fs::remove_file(&m).unwrap();
        restore_with(&a, "g", &NoReg, false);
        assert!(notes(&a, "g").is_empty() && !m.exists());
    }

    /// The whole way of a start and a quit, on a made-up game, with no Steam at all.
    #[test]
    fn two_players_share_one_install_and_the_game_is_as_before_after_each_play() {
        use crate::sprachename::Cand;
        use obsydyn_core::{Game, ProfileId, Source};
        let t = tempfile::tempdir().unwrap();
        let f = t.path().join("GameUserSettings.ini");
        let original = "[Game]\r\nCulture=en\r\nPlayerName=Host\r\nVolume=3\r\n";
        put(&f, original);
        let a = app();
        let mut g = Game::new(Source::Recomp, "fam", "Zz Made Up Family Game");
        g.installed = true;
        a.store.upsert_game(&g).unwrap();
        let id = g.id.0.clone();
        let mia = a.store.add_profile(&obsydyn_core::Profile::full("Jürgen")).unwrap().0;
        let ben = a.store.add_profile(&obsydyn_core::Profile::full("Zoë")).unwrap().0;
        for (what, key) in [("lang", "Culture"), ("name", "PlayerName")] {
            let c = Cand { what: what.into(), how: "file".into(), file: f.to_string_lossy().into_owned(), section: "Game".into(), key: key.into(), sep: "=".into(), sure: "sure".into(), ..Default::default() };
            a.store.set_setting(None, &format!("sn:{id}:{what}"), &serde_json::to_string(&c).unwrap()).unwrap();
        }
        a.store.set_setting(Some(&ProfileId(mia)), "glang_all", "de").unwrap();
        a.store.set_setting(Some(&ProfileId(ben)), &format!("glang:{id}"), "fr").unwrap();
        a.store.set_setting(Some(&ProfileId(ben)), "pname", "Captain Zoë").unwrap();
        let start = |p: i64| {
            let mut spec = obsydyn_core::run::LaunchSpec { program: t.path().join("zz-made-up.exe"), ..Default::default() };
            crate::sprachename::on_launch(&a, &id, p, &mut spec);
        };
        for (p, lang, name) in [(mia, "de", "Jürgen"), (ben, "fr", "Captain Zoë"), (mia, "de", "Jürgen")] {
            start(p);
            assert_eq!(get(&f), format!("[Game]\r\nCulture={lang}\r\nPlayerName={name}\r\nVolume=3\r\n"));
            restore_with(&a, &id, &NoReg, false);
            assert_eq!(get(&f), original);
        }
        // a player who leaves this game alone changes nothing
        a.store.set_setting(Some(&ProfileId(mia)), &format!("glang:{id}"), "off").unwrap();
        a.store.set_setting(Some(&ProfileId(mia)), "pname_use", "false").unwrap();
        start(mia);
        assert_eq!(get(&f), original);
        // a missing file is no error, and nothing is noted
        std::fs::remove_file(&f).unwrap();
        start(ben);
        assert!(notes(&a, &id).is_empty() && !f.exists());
    }
}
