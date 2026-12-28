//! The player profiles a game keeps itself: found in the game's own save and settings places, read only.
//!
//! - Euro / American Truck Simulator: one folder per profile, named with the profile name in hex.
//! - Stardew Valley: one save folder per farmer (`Name_123456`). Terraria: one `.plr` file per character.
//! - RPCS3 (`localusername` per user) and Ryujinx (`Profiles.json`): the emulator's own user lists.
//! - Every other game: the player name the detector finds in the game's settings file.
//!
//! Nothing is read from account, token or Steam emulator files; games with those are left alone.
//! A profile whose name is the player's is taken as theirs; otherwise the person says which one it is.

use crate::{err, App, Shared};
use obsydyn_core::{Game, GameId, ProfileId, Source};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct InGame {
    pub name: String,
    /// the folder or file it was found in
    pub place: String,
    /// this is the asked player's profile
    pub mine: bool,
    /// recognised by its name, not chosen by the person
    pub auto: bool,
}

#[derive(Serialize, Debug)]
pub struct Found {
    pub profiles: Vec<InGame>,
    /// why this game is left alone ("" = it is not)
    pub reason: String,
}

fn entries(d: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).collect();
    v.sort();
    v
}
fn leaf(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default() }

/// `4AC3BC7267656E` -> the text, None when it is not hex of a name.
pub fn hex_name(s: &str) -> Option<String> {
    if s.len() < 2 || s.len() % 2 != 0 || !s.is_ascii() { return None }
    let b: Option<Vec<u8>> = (0..s.len() / 2).map(|i| u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).ok()).collect();
    String::from_utf8(b?).ok().filter(|t| !t.trim().is_empty() && !t.chars().any(char::is_control))
}

/// The known layouts. `roots`: Documents, AppData, ... (also of a Wine prefix). `program`: the emulator's exe.
pub fn scan(title: &str, roots: &[PathBuf], program: Option<&Path>) -> Vec<(String, PathBuf)> {
    let t = title.to_lowercase();
    let mut out: Vec<(String, PathBuf)> = Vec::new();
    for truck in ["Euro Truck Simulator 2", "American Truck Simulator"] {
        if !t.contains(&truck.to_lowercase()) { continue }
        for r in roots {
            for sub in ["profiles", "steam_profiles"] {
                for d in entries(&r.join(truck).join(sub)).into_iter().filter(|p| p.is_dir()) {
                    if let Some(n) = hex_name(&leaf(&d)) { out.push((n, d)) }
                }
            }
        }
    }
    if t.contains("stardew valley") {
        for r in roots {
            for d in entries(&r.join("StardewValley/Saves")).into_iter().filter(|p| p.is_dir()) {
                if let Some((n, id)) = leaf(&d).rsplit_once('_') {
                    if !n.is_empty() && !id.is_empty() && id.chars().all(|c| c.is_ascii_digit()) { out.push((n.to_string(), d.clone())) }
                }
            }
        }
    }
    if t == "terraria" {
        for r in roots {
            for f in entries(&r.join("My Games/Terraria/Players")) {
                if f.is_file() && f.extension().map(|e| e.eq_ignore_ascii_case("plr")).unwrap_or(false) {
                    if let Some(n) = f.file_stem() { out.push((n.to_string_lossy().replace('_', " "), f.clone())) }
                }
            }
        }
    }
    if let Some(p) = program {
        use crate::playername::Emu;
        let dir = p.parent().map(Path::to_path_buf).unwrap_or_default();
        match crate::playername::emulator_of(p) {
            Some(Emu::Rpcs3) => {
                for b in std::iter::once(dir.join("dev_hdd0/home")).chain(roots.iter().map(|r| r.join("rpcs3/dev_hdd0/home"))) {
                    for u in entries(&b) {
                        let f = u.join("localusername");
                        if let Ok(n) = std::fs::read_to_string(&f) { out.push((n.trim().to_string(), f)) }
                    }
                }
            }
            Some(Emu::Ryujinx) => {
                for f in std::iter::once(dir.join("portable/system/Profiles.json")).chain(roots.iter().map(|r| r.join("Ryujinx/system/Profiles.json"))) {
                    let Some(v) = std::fs::read_to_string(&f).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok()) else { continue };
                    for p in v.get("profiles").and_then(|p| p.as_array()).into_iter().flatten() {
                        if let Some(n) = p.get("name").and_then(|n| n.as_str()) { out.push((n.to_string(), f.clone())) }
                    }
                }
            }
            _ => {}
        }
    }
    out.retain(|(n, p)| !n.trim().is_empty() && !p.components().any(|c| crate::playername::crack_name(&c.as_os_str().to_string_lossy())));
    let mut seen = std::collections::HashSet::new();
    out.retain(|x| seen.insert(x.clone()));
    out
}

/// Which of the found profiles is the player's: the one chosen before, else the only one with the player's name.
pub fn mark(found: Vec<(String, PathBuf)>, chosen: &str, own_names: &[String]) -> Vec<InGame> {
    let mine = |n: &str| own_names.iter().any(|o| o.trim().to_lowercase() == n.trim().to_lowercase());
    let chosen = chosen.trim();
    // the same name in two places is not sure enough
    let hits = found.iter().filter(|(n, _)| mine(n)).count();
    found.into_iter().map(|(name, path)| {
        let place = path.display().to_string();
        let picked = !chosen.is_empty() && chosen == place;
        let auto = chosen.is_empty() && hits == 1 && mine(&name);
        InGame { name, place, mine: picked || auto, auto }
    }).collect()
}

fn setting(a: &App, profile: i64, k: &str) -> String { a.store.get_setting(Some(&ProfileId(profile)), k).ok().flatten().unwrap_or_default() }

/// Walks the game's and the person's folders: seconds for some games, so never call it holding the app's lock.
fn find(g: &Game) -> (Vec<(String, PathBuf)>, String) {
    let v = crate::spielerspiel::verdict(g);
    if v.kind != "ok" { return (Vec::new(), v.reason) }
    let folder = crate::game_folder(g);
    let program = g.exe.as_deref().filter(|_| g.source == Source::Emulator || g.exe.as_deref().and_then(crate::playername::emulator_of).is_some());
    let mut out = scan(&g.title, &crate::sprachename::roots_for(g, folder.as_deref()), program);
    if out.is_empty() && g.source != Source::Emulator {
        out = crate::sprachename::found_names(g).into_iter().map(|(n, f)| (n, PathBuf::from(f))).collect();
    }
    (out, String::new())
}

#[tauri::command(async)]
pub fn ingame_profiles(app: Shared, id: String, profile: i64) -> Result<Found, String> {
    let a = app.lock().map_err(err)?;
    if !crate::familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
    drop(a);
    let (found, reason) = find(&g);
    let a = app.lock().map_err(err)?;
    let own: Vec<String> = [crate::playername::name_for(&a, profile, &id), crate::playername::profile_name(&a, profile)].into_iter().flatten().collect();
    Ok(Found { profiles: mark(found, &setting(&a, profile, &format!("igp:{id}")), &own), reason })
}

/// "This one is mine" (`place` empty: none). Its name becomes the player's name for this game.
pub fn pick(a: &App, game: &str, profile: i64, place: &str, name: &str) -> Result<(), String> {
    let p = ProfileId(profile);
    a.store.set_setting(Some(&p), &format!("igp:{game}"), place).map_err(err)?;
    a.store.set_setting(Some(&p), &format!("pname:{game}"), if place.is_empty() { "" } else { name.trim() }).map_err(err)
}

#[tauri::command(async)]
pub fn ingame_pick(app: Shared, id: String, profile: i64, place: String, name: String) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    if !crate::familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    pick(&a, &id, profile, &place, &name)
}

#[cfg(test)]
mod tests {
    use super::*;


    fn dir(p: PathBuf) -> PathBuf { std::fs::create_dir_all(&p).unwrap(); p }
    fn names(v: &[(String, PathBuf)]) -> Vec<String> { let mut n: Vec<String> = v.iter().map(|x| x.0.clone()).collect(); n.sort(); n }

    #[test]
    fn truck_stardew_and_terraria_profiles_are_read_from_their_own_folders() {
        let t = tempfile::tempdir().unwrap();
        let docs = t.path().join("Documents");
        dir(docs.join("Euro Truck Simulator 2/profiles/4AC3BC7267656E")); // Jürgen
        dir(docs.join("Euro Truck Simulator 2/steam_profiles/4D6961")); // Mia
        dir(docs.join("Euro Truck Simulator 2/profiles/not-hex"));
        let roaming = t.path().join("Roaming");
        dir(roaming.join("StardewValley/Saves/Zoë_123456789"));
        dir(roaming.join("StardewValley/Saves/broken"));
        let players = dir(docs.join("My Games/Terraria/Players"));
        std::fs::write(players.join("Big_Ben.plr"), [0u8; 4]).unwrap();
        std::fs::write(players.join("Big_Ben.plr.bak"), [0u8; 4]).unwrap();
        let roots = vec![docs.clone(), roaming];
        assert_eq!(names(&scan("Euro Truck Simulator 2", &roots, None)), ["Jürgen", "Mia"]);
        assert_eq!(names(&scan("Stardew Valley", &roots, None)), ["Zoë"]);
        assert_eq!(names(&scan("Terraria", &roots, None)), ["Big Ben"]);
        assert!(scan("American Truck Simulator", &roots, None).is_empty());
        assert!(scan("Unknown Game", &roots, None).is_empty());
        assert!(scan("Stardew Valley", &[t.path().join("missing")], None).is_empty());
    }

    #[test]
    fn emulator_users_and_odd_files_and_no_steam_emulator_folders() {
        let t = tempfile::tempdir().unwrap();
        let d = dir(t.path().join("emu"));
        let u = dir(d.join("dev_hdd0/home/00000001"));
        std::fs::write(u.join("localusername"), "Mia\n").unwrap();
        dir(d.join("dev_hdd0/home/00000002"));
        assert_eq!(names(&scan("x", &[], Some(&d.join("rpcs3.exe")))), ["Mia"]);
        let s = dir(d.join("portable/system"));
        std::fs::write(s.join("Profiles.json"), r#"{"profiles":[{"name":"Ada"},{"id":1}]}"#).unwrap();
        assert_eq!(names(&scan("x", &[], Some(&d.join("Ryujinx.exe")))), ["Ada"]);
        std::fs::write(s.join("Profiles.json"), "not json").unwrap();
        assert!(scan("x", &[], Some(&d.join("Ryujinx.exe"))).is_empty());
        let bad = t.path().join("steam_settings");
        dir(bad.join("StardewValley/Saves/Max_1"));
        assert!(scan("Stardew Valley", &[bad], None).is_empty());
    }

    #[test]
    fn a_matching_name_is_recognised_and_a_choice_wins_and_unsure_stays_unmarked() {
        let f = || vec![("Mia".to_string(), PathBuf::from("a")), ("Ben".to_string(), PathBuf::from("b"))];
        let own = vec!["mia".to_string()];
        let m = mark(f(), "", &own);
        assert!(m[0].mine && m[0].auto && !m[1].mine);
        let m = mark(f(), "b", &own);
        assert!(!m[0].mine && m[1].mine && !m[1].auto);
        let twice = vec![("Mia".to_string(), PathBuf::from("a")), ("MIA".to_string(), PathBuf::from("b"))];
        assert!(mark(twice, "", &own).iter().all(|x| !x.mine));
        assert!(mark(f(), "", &["Zoë".into()]).iter().all(|x| !x.mine));
    }

    #[test]
    fn picking_a_profile_sets_the_name_for_this_player_only() {
        let a = App { store: obsydyn_core::store::Store::open_memory().unwrap(), runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 };
        let one = a.store.add_profile(&obsydyn_core::Profile::full("Mia")).unwrap().0;
        let two = a.store.add_profile(&obsydyn_core::Profile::full("Ben")).unwrap().0;
        pick(&a, "g", two, "p", "Captain").unwrap();
        assert_eq!(crate::playername::name_for(&a, two, "g").as_deref(), Some("Captain"));
        assert_eq!(crate::playername::name_for(&a, one, "g").as_deref(), Some("Mia"));
        pick(&a, "g", two, "", "").unwrap();
        assert_eq!(crate::playername::name_for(&a, two, "g").as_deref(), Some("Ben"));
    }
}
