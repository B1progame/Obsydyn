//! Rocket League with BakkesMod. The mod works only while the game runs without Easy Anti-Cheat, a start the
//! developer offers for training, offline, LAN and replays (`-noeac`, or Steam's own start option). Online matches
//! need the anti-cheat, so this is a switch the person turns on and off. Obsydyn never touches the anti-cheat's
//! files and never injects anything: BakkesMod is started beside the game and does that itself.

use crate::{err, withgame, App};
use obsydyn_adapters::steam_meta::{self, LaunchEntry};
use obsydyn_core::run::LaunchSpec;
use obsydyn_core::{Game, GameId, Source};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::Manager;

const KEY: &str = "bakkes:";
const NOEAC: &str = "-noeac";

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Way { Steam, Heroic, Legendary, Epic }

/// How this copy of Rocket League starts; None for every other game.
pub fn way(g: &Game) -> Option<Way> {
    let id = g.native_id.as_deref()?;
    match g.source {
        Source::Steam => (id == "252950").then_some(Way::Steam),
        Source::Epic if id == "heroic:legendary:Sugar" => Some(Way::Heroic),
        Source::Epic if id == "Sugar" => Some(Way::Legendary),
        Source::Epic if id.rsplit(':').next() == Some("Sugar") => Some(Way::Epic),
        _ => None,
    }
}

/// The place of the start without anti-cheat among the options Steam lists.
fn steam_place(entries: &[LaunchEntry]) -> Option<usize> {
    crate::steamws::options_from(entries, "en").iter().find(|o| {
        let t = format!("{} {}", o.label, o.detail).to_lowercase();
        t.contains("noeac") || (t.contains("without") && (t.contains("anti-cheat") || t.contains("eac")))
    }).map(|o| o.index)
}
fn steam_place_here() -> Option<usize> {
    let path = crate::sources::steam_roots().iter().find_map(|r| steam_meta::appinfo_path(r))?;
    steam_place(&steam_meta::read_launch_entries(&path, "252950").ok()?)
}

/// The start without anti-cheat. Steam without a known option stays as it is: Steam then asks which start is meant.
fn without_eac(way: Way, base: Option<LaunchSpec>, g: &Game, place: Option<&str>) -> Option<LaunchSpec> {
    if way == Way::Steam { return crate::steamws::option_spec(g, place).or(base) }
    let mut s = base?;
    match way {
        // the short form of Heroic's link takes no start options
        Way::Heroic => for a in &mut s.args { if a.starts_with("heroic://launch/") { *a = format!("heroic://launch?appName=Sugar&runner=legendary&gui=false&arg={NOEAC}") } },
        Way::Legendary => if !s.args.iter().any(|a| a == NOEAC) { s.args.push(NOEAC.into()) },
        _ => {}
    }
    Some(s)
}

fn is_mod(path: &str) -> bool { path.rsplit(['/', '\\']).next().is_some_and(|n| n.eq_ignore_ascii_case("BakkesMod.exe")) }

pub fn start(a: &App, g: &Game, base: Option<LaunchSpec>) -> Option<LaunchSpec> {
    let Some(w) = way(g) else { return base };
    let v = a.store.get_setting(None, &format!("{KEY}{}", g.id.0)).ok().flatten().unwrap_or_default();
    let Some(place) = v.strip_prefix("on") else { return base };
    without_eac(w, base, g, Some(place.trim_start_matches(':')))
}

fn installed() -> Option<PathBuf> {
    ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(std::env::var_os).map(|d| PathBuf::from(d).join("BakkesMod").join("BakkesMod.exe")).find(|p| p.is_file())
}

#[derive(Serialize)]
pub struct Info { way: Way, on: bool, /* BakkesMod is on this PC or in the game's list */ found: bool }

pub fn info(a: &App, g: &Game, listed: bool) -> Option<Info> {
    let way = way(g)?;
    let on = a.store.get_setting(None, &format!("{KEY}{}", g.id.0)).ok().flatten().is_some_and(|v| v.starts_with("on"));
    Some(Info { way, on, found: listed || installed().is_some() })
}

/// Turns playing with BakkesMod on or off: the start without anti-cheat and the program in the game's list together.
#[tauri::command(async)]
pub fn bakkes_set(h: tauri::AppHandle, id: String, on: bool, path: Option<String>, pin: Option<String>) -> Result<(), String> {
    let st = h.state::<Mutex<App>>();
    let g = { let a = st.lock().map_err(err)?; a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")? };
    let w = way(&g).ok_or("This is not Rocket League.")?;
    // Steam's file is read without holding the app
    let place = if on && w == Way::Steam { steam_place_here() } else { None };
    let a = st.lock().map_err(err)?;
    let mut items = withgame::load(&a, &id);
    match items.iter_mut().find(|e| is_mod(&e.path)) {
        Some(e) => e.on = on,
        None if on => {
            let p = path.filter(|p| is_mod(p)).or_else(|| installed().map(|p| p.to_string_lossy().to_string())).ok_or("BakkesMod.exe was not found. Install it from bakkesmod.com or choose the file.")?;
            // the game has to be there before the mod looks for it
            items.push(withgame::Extra { path: p, args: String::new(), after: 10, close: true, on: true });
        }
        None => {}
    }
    withgame::save(&a, &id, &items, pin.as_deref())?;
    let v = match (on, place) { (false, _) => String::new(), (true, Some(n)) => format!("on:{n}"), (true, None) => "on".into() };
    a.store.set_setting(None, &format!("{KEY}{id}"), &v).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(source: &str, native: &str) -> Game {
        let mut g = Game::new(if source == "steam" { Source::Steam } else { Source::Epic }, native, "Rocket League");
        g.native_id = Some(native.into());
        g
    }
    fn link(url: &str) -> LaunchSpec { LaunchSpec { program: "xdg-open".into(), args: vec![url.into()], ..Default::default() } }

    #[test]
    fn only_rocket_league_is_meant() {
        assert_eq!(way(&game("steam", "252950")), Some(Way::Steam));
        assert_eq!(way(&game("steam", "620")), None);
        assert_eq!(way(&game("epic", "heroic:legendary:Sugar")), Some(Way::Heroic));
        assert_eq!(way(&game("epic", "ns:item:Sugar")), Some(Way::Epic));
        assert_eq!(way(&game("epic", "heroic:gog:1")), None);
    }

    #[test]
    fn the_start_without_anticheat_uses_each_stores_own_way() {
        let g = game("epic", "heroic:legendary:Sugar");
        let s = without_eac(Way::Heroic, Some(link("heroic://launch/legendary/Sugar?gui=false")), &g, None).unwrap();
        assert_eq!(s.args, ["heroic://launch?appName=Sugar&runner=legendary&gui=false&arg=-noeac"]);
        let s = without_eac(Way::Legendary, Some(LaunchSpec { program: "legendary".into(), args: vec!["launch".into(), "Sugar".into()], ..Default::default() }), &g, None).unwrap();
        assert_eq!(s.args, ["launch", "Sugar", "-noeac"]);
        let st = game("steam", "252950");
        assert!(without_eac(Way::Steam, None, &st, Some("1")).unwrap().args[0].ends_with("/1"));
        // no known option: the usual start, and Steam asks
        assert_eq!(without_eac(Way::Steam, Some(link("steam://rungameid/252950")), &st, Some("")).unwrap().args, ["steam://rungameid/252950"]);
    }

    #[test]
    fn the_mod_is_known_by_its_file() {
        assert!(is_mod(r"C:\Program Files\BakkesMod\BakkesMod.exe") && is_mod("/home/player/bakkesmod.exe") && !is_mod("/x/other.exe"));
    }
}
