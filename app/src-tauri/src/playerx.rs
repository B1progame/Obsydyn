//! Players on one PC (beta 28): the quick switch from the controller, each player's own controller
//! layout, colour and "continue playing" row. Everything is local. Who may switch, and with which PIN, is
//! decided by `familyx::sign_in`; this file only plans the switch, keeps the per-player pieces and
//! answers what the interface asks for.

use super::{err, familyx, App, Shared};
use obsydyn_core::policy::can_switch_profile;
use obsydyn_core::ProfileId;
use serde::Serialize;

// ---------------------------------------------------------------- switching

#[derive(Serialize, Debug, PartialEq)]
pub struct RunningGame { pub game: String, pub title: String, /// the player it runs for
    pub profile: i64 }

#[derive(Serialize, Debug, PartialEq)]
pub struct SwitchPlan {
    /// the player has a PIN (asked on the controller)
    pub pin: bool,
    /// games that are running right now
    pub running: Vec<RunningGame>,
    /// the switch has to wait until those games are closed
    pub blocked: bool,
}

/// Switching is blocked while a game of another player runs, unless the person allowed it in Settings.
pub fn blocked(others_running: bool, allow_switch: bool) -> bool { !can_switch_profile(others_running, allow_switch) }

pub fn plan(a: &App, profile: i64) -> Result<SwitchPlan, String> {
    let target = ProfileId(profile);
    let pin = a.store.profile_pin(&target).map_err(err)?.is_some();
    let mut running: Vec<RunningGame> = a.runs.iter().map(|(g, r)| RunningGame {
        game: g.clone(),
        title: a.store.get_game(&obsydyn_core::GameId(g.clone())).ok().flatten().map(|x| x.title).unwrap_or_else(|| g.clone()),
        profile: r.profile.0,
    }).collect();
    running.sort_by(|x, y| x.game.cmp(&y.game));
    let allow = a.store.get_setting(None, "allow_switch").map_err(err)?.as_deref() == Some("true");
    let others = running.iter().any(|r| r.profile != profile);
    Ok(SwitchPlan { pin, running, blocked: blocked(others, allow) })
}

/// What the switch will do, before anything is changed: whether it must wait for a game, and the PIN.
#[tauri::command(async)]
pub fn player_switch_plan(app: Shared, profile: i64) -> Result<SwitchPlan, String> {
    plan(&*app.lock().map_err(err)?, profile)
}

// ---------------------------------------------------------------- controller layouts per player

#[derive(Serialize, Clone, Debug)]
pub struct PadTemplate { pub id: &'static str, pub name: &'static str, pub note: &'static str, /// the remap layout, `{}` for none
    pub layout: &'static str, /// rumble strength in percent that goes with it
    pub rumble: Option<u32> }

const LEFT_HANDED: &str = r#"{"a":"down","b":"right","x":"left","y":"up","down":"a","right":"b","left":"x","up":"y","lb":"rb","rb":"lb","lt":"rt","rt":"lt"}"#;
const EASY_REACH: &str = r#"{"lb":"lt","lt":"lb","rb":"rt","rt":"rb"}"#;
const NINTENDO: &str = r#"{"a":"b","b":"a","x":"y","y":"x"}"#;

/// The ready-made layouts. The right stick cannot be moved by a remap, so "left-handed" swaps the face
/// buttons with the D-pad and the two sides of the shoulder buttons instead.
pub fn templates() -> Vec<PadTemplate> {
    vec![
        PadTemplate { id: "default", name: "Standard", note: "Every button does what it says.", layout: "{}", rumble: None },
        PadTemplate { id: "nintendo", name: "Nintendo", note: "A and B, X and Y swap places.", layout: NINTENDO, rumble: None },
        PadTemplate { id: "left_handed", name: "Left-handed", note: "The face buttons and the D-pad swap, so does left and right on top.", layout: LEFT_HANDED, rumble: None },
        PadTemplate { id: "easy_reach", name: "Easy reach", note: "Shoulder buttons and triggers swap, with gentle vibration.", layout: EASY_REACH, rumble: Some(50) },
    ]
}
pub fn template(id: &str) -> Option<PadTemplate> { templates().into_iter().find(|t| t.id == id) }

#[tauri::command]
pub fn pad_templates() -> Vec<PadTemplate> { templates() }

fn identity(layout: &str) -> bool { crate::remap::Layout::parse(layout).is_identity() }

/// Writes a template into one player's settings: for the whole profile (`game` None) or for one game.
pub fn apply_template(a: &App, profile: i64, t: &PadTemplate, game: Option<&str>) -> Result<(), String> {
    let p = ProfileId(profile);
    let (remap, rumble) = match game {
        // an own layout for a game that says "no changes" is `{}`; the profile's own key is empty then
        Some(g) => (format!("remap:{g}"), format!("rumble:{g}")),
        None => ("remap".to_string(), "rumble".to_string()),
    };
    let value = if identity(t.layout) { if game.is_some() { "{}" } else { "" } } else { t.layout };
    a.store.set_setting(Some(&p), &remap, value).map_err(err)?;
    a.store.set_setting(Some(&p), &rumble, &t.rumble.map(|r| r.to_string()).unwrap_or_default()).map_err(err)?;
    Ok(())
}

#[tauri::command(async)]
pub fn pad_template_apply(app: Shared, profile: i64, template: String, game: Option<String>) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    let t = self::template(&template).ok_or("Unknown layout")?;
    apply_template(&a, profile, &t, game.as_deref().filter(|g| !g.is_empty()))
}

/// A new player starts with the layout the person saved as the default for new players (`pad_default`,
/// a template id), unless the player already has a layout of their own.
pub fn apply_default(a: &App, profile: i64) -> Result<bool, String> {
    let p = ProfileId(profile);
    let Some(id) = a.store.get_setting(None, "pad_default").map_err(err)?.filter(|s| !s.is_empty()) else { return Ok(false) };
    let Some(t) = template(&id) else { return Ok(false) };
    if a.store.get_setting(Some(&p), "remap").map_err(err)?.is_some_and(|v| !v.is_empty()) { return Ok(false) }
    apply_template(a, profile, &t, None)?;
    Ok(true)
}

#[tauri::command(async)]
pub fn pad_default_apply(app: Shared, profile: i64) -> Result<bool, String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    apply_default(&a, profile)
}

/// The default for new players: a template id, or empty for none.
#[tauri::command(async)]
pub fn pad_default_set(app: Shared, template: String) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    if !template.is_empty() && self::template(&template).is_none() { return Err("Unknown layout".into()) }
    a.store.set_setting(None, "pad_default", &template).map_err(err)
}

// ---------------------------------------------------------------- colour per player

/// `#rrggbb`, or empty for "the default colour".
pub fn valid_color(c: &str) -> bool { c.is_empty() || (c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|x| x.is_ascii_hexdigit())) }

/// The colour that tints a player's card, the controller light and the phone. Only the player themselves
/// (or a parent) changes it.
#[tauri::command(async)]
pub fn player_color_set(app: Shared, profile: i64, color: String) -> Result<(), String> {
    let a = app.lock().map_err(err)?;
    if !valid_color(&color) { return Err("That is not a colour".into()) }
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    a.store.set_setting(None, &format!("pcolor:{profile}"), &color.to_lowercase()).map_err(err)
}

// ---------------------------------------------------------------- continue playing

#[derive(Serialize, Debug, PartialEq, Clone)]
pub struct ContinueItem { pub game: String, /// when it was last played (Unix seconds, 0 unknown)
    pub last_at: u64, /// how long the last time was
    pub last_secs: u64, /// everything this player played of it
    pub total_secs: u64 }

#[derive(Serialize, Debug, PartialEq)]
pub struct ContinueRow { pub items: Vec<ContinueItem>, /// play time left today (limit and extra time), None: no limit
    pub left_today: Option<u64> }

/// Newest game first, one entry per game, from this player's plays (oldest first). Taps under half a
/// minute (a game that closed at once) are not "played".
pub fn build_continue(sessions: &[(String, u64, u64)], max: usize) -> Vec<ContinueItem> {
    let mut out: Vec<ContinueItem> = Vec::new();
    for (game, secs, at) in sessions.iter().rev() {
        if let Some(i) = out.iter().position(|x| &x.game == game) { out[i].total_secs += secs; continue }
        if *secs < 30 { continue }
        if out.len() >= max { continue }
        out.push(ContinueItem { game: game.clone(), last_at: *at, last_secs: *secs, total_secs: *secs });
    }
    out
}

pub fn left_today(limit: Option<u64>, used: u64, bonus: u64) -> Option<u64> { limit.map(|l| (l + bonus).saturating_sub(used)) }

pub fn continue_row(a: &App, profile: i64, max: usize) -> Result<ContinueRow, String> {
    let p = ProfileId(profile);
    let sessions = a.store.play_sessions(&p).map_err(err)?;
    let s = a.store.all_settings(Some(&p)).map_err(err)?;
    let (used, bonus) = a.store.daily(&p, familyx::now().day).map_err(err)?;
    Ok(ContinueRow { items: build_continue(&sessions, max.clamp(1, 20)), left_today: left_today(familyx::limit_for(&s, familyx::now().weekday), used, bonus) })
}

#[tauri::command(async)]
pub fn player_continue(app: Shared, profile: i64, max: Option<usize>) -> Result<ContinueRow, String> {
    let a = app.lock().map_err(err)?;
    if !familyx::may_read(&a, profile) { return Err("This profile's data is private".into()) }
    continue_row(&a, profile, max.unwrap_or(8))
}

#[cfg(test)]
mod tests {
    use super::*;
    use obsydyn_core::store::Store;
    use obsydyn_core::{Game, Profile, Source};

    fn app() -> (App, ProfileId, ProfileId) {
        let store = Store::open_memory().unwrap();
        let a = store.add_profile(&Profile::full("Ada")).unwrap();
        let b = store.add_profile(&Profile::full("Bo")).unwrap();
        (App { store, runs: Default::default(), track: Default::default(), scanner: Default::default(), watcher: Default::default(), folders: Vec::new(), folders_at: 0 }, a, b)
    }

    #[test]
    fn every_template_is_a_real_layout_that_loses_no_button() {
        for t in templates() {
            let l = crate::remap::Layout::parse(t.layout);
            assert_eq!(l.is_identity(), t.id == "default", "{}", t.id);
            // every button still reaches some button, and none is lost: it is a permutation
            let mut hit = [false; 16];
            for i in 0..16 { hit[l.target(i)] = true }
            assert!(hit.iter().all(|h| *h), "{} drops a button", t.id);
            // the raw text names only known buttons
            let v: serde_json::Value = serde_json::from_str(t.layout).unwrap();
            for (k, x) in v.as_object().unwrap() { assert!(crate::remap::NAMES.contains(&k.as_str()) && crate::remap::NAMES.contains(&x.as_str().unwrap())) }
        }
        let l = crate::remap::Layout::parse(LEFT_HANDED);
        assert_eq!((l.target(0), l.target(12), l.target(4)), (13, 3, 5), "A is Down, Up is Y, LB is RB");
    }

    #[test]
    fn a_template_goes_to_one_player_and_one_game_only() {
        let (a, ada, bo) = app();
        apply_template(&a, ada.0, &template("left_handed").unwrap(), None).unwrap();
        apply_template(&a, ada.0, &template("easy_reach").unwrap(), Some("steam:1")).unwrap();
        assert_eq!(a.store.get_setting(Some(&ada), "remap").unwrap().unwrap(), LEFT_HANDED);
        assert_eq!(a.store.get_setting(Some(&ada), "remap:steam:1").unwrap().unwrap(), EASY_REACH);
        assert_eq!(a.store.get_setting(Some(&ada), "rumble:steam:1").unwrap().unwrap(), "50");
        assert!(a.store.get_setting(Some(&bo), "remap").unwrap().is_none(), "Bo keeps what Bo has");
        // "Standard" clears the profile's layout and, for a game, says "no changes for this game"
        apply_template(&a, ada.0, &template("default").unwrap(), None).unwrap();
        apply_template(&a, ada.0, &template("default").unwrap(), Some("steam:1")).unwrap();
        assert_eq!(a.store.get_setting(Some(&ada), "remap").unwrap().unwrap(), "");
        assert_eq!(a.store.get_setting(Some(&ada), "remap:steam:1").unwrap().unwrap(), "{}");
    }

    #[test]
    fn a_new_player_gets_the_default_unless_they_already_have_a_layout() {
        let (a, ada, bo) = app();
        assert!(!apply_default(&a, ada.0).unwrap(), "no default saved");
        a.store.set_setting(None, "pad_default", "left_handed").unwrap();
        assert!(apply_default(&a, ada.0).unwrap());
        assert_eq!(a.store.get_setting(Some(&ada), "remap").unwrap().unwrap(), LEFT_HANDED);
        a.store.set_setting(Some(&bo), "remap", NINTENDO).unwrap();
        assert!(!apply_default(&a, bo.0).unwrap());
        assert_eq!(a.store.get_setting(Some(&bo), "remap").unwrap().unwrap(), NINTENDO);
        a.store.set_setting(None, "pad_default", "nonsense").unwrap();
        assert!(!apply_default(&a, bo.0).unwrap(), "an unknown default does nothing");
    }

    #[test]
    fn the_switch_waits_for_a_game_of_another_player_only() {
        assert!(!blocked(false, false));
        assert!(blocked(true, false));
        assert!(!blocked(true, true), "allowed in Settings");
        let (a, ada, bo) = app();
        let p = plan(&a, bo.0).unwrap();
        assert!(!p.blocked && !p.pin && p.running.is_empty());
        a.store.set_profile_pin(&bo, "1234").unwrap();
        assert!(plan(&a, bo.0).unwrap().pin, "the PIN is asked");
        assert!(!plan(&a, ada.0).unwrap().pin);
    }

    #[test]
    fn colours_are_hex_or_empty() {
        for ok in ["", "#7aa2ff", "#FFAA00"] { assert!(valid_color(ok), "{ok}") }
        for bad in ["7aa2ff", "#7aa2f", "#7aa2ffaa", "red", "#gggggg", "url(x)", "#7aa2f;"] { assert!(!valid_color(bad), "{bad}") }
    }

    #[test]
    fn continue_row_is_one_entry_per_game_newest_first() {
        let s = vec![
            ("a".to_string(), 3600, 100), ("b".to_string(), 1200, 200), ("a".to_string(), 600, 300), ("c".to_string(), 5, 400), ("d".to_string(), 900, 500),
        ];
        let r = build_continue(&s, 8);
        assert_eq!(r.iter().map(|x| x.game.as_str()).collect::<Vec<_>>(), ["d", "a", "b"], "c was closed at once");
        assert_eq!((r[1].last_secs, r[1].total_secs, r[1].last_at), (600, 4200, 300));
        assert_eq!(build_continue(&s, 2).len(), 2);
        assert!(build_continue(&[], 8).is_empty());
    }

    #[test]
    fn what_is_left_today_counts_extra_time() {
        assert_eq!(left_today(None, 5000, 0), None);
        assert_eq!(left_today(Some(3600), 1000, 600), Some(3200));
        assert_eq!(left_today(Some(3600), 9000, 0), Some(0));
    }

    #[test]
    fn each_player_has_their_own_row_and_time_left() {
        let (a, ada, bo) = app();
        let g = Game::new(Source::Steam, "1", "Game");
        a.store.upsert_game(&g).unwrap();
        a.store.record_play(&ada, &g.id, 1800).unwrap();
        a.store.set_setting(Some(&bo), "limit", "60").unwrap();
        let ra = continue_row(&a, ada.0, 8).unwrap();
        assert_eq!(ra.items.len(), 1);
        assert_eq!(ra.items[0].total_secs, 1800);
        assert_eq!(ra.left_today, None);
        let rb = continue_row(&a, bo.0, 8).unwrap();
        assert!(rb.items.is_empty());
        assert_eq!(rb.left_today, Some(3600));
    }
}
