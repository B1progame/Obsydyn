//! The commands behind "Which game is this?" and the folder dialog: what the app remembers about a
//! game's identity (`ident:<game id>` in the settings), the automatic guess, the search by hand, and the
//! decisions about programs a folder scan was not sure of. The signals and the deciding are in ident.rs
//! and folderscan.rs.
//!
//! A game's id, play time and start settings never change here; only its name (and with it everything the
//! app looks up by name) and, when known, the Steam id used for pictures and Steam data.

use crate::ident::{self, Cand};
use crate::{err, App, Shared};
use obsydyn_core::{Game, GameId};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::Manager;

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
pub struct Rec {
    /// "auto" (found by itself), "user" (chosen), "maybe" (candidates only), "none" (nothing found), "off" (reset: never looked at again)
    pub by: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub steam: Option<u32>,
    #[serde(default)]
    pub gog: Option<u64>,
    #[serde(default)]
    pub sgdb: Option<u64>,
    /// the name the game had before: what "Reset to the original name" brings back
    #[serde(default)]
    pub orig: String,
    #[serde(default)]
    pub at: u64,
    #[serde(default)]
    pub cands: Vec<Cand>,
}

fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }

fn rec_of(a: &App, id: &str) -> Option<Rec> {
    a.store.get_setting(None, &format!("ident:{id}")).ok().flatten().and_then(|j| serde_json::from_str(&j).ok())
}
fn save(a: &App, id: &str, r: &Rec) -> Result<(), String> {
    a.store.set_setting(None, &format!("ident:{id}"), &serde_json::to_string(r).map_err(err)?).map_err(err)
}

/// The name the person or the automatic recognition gave a game: a scan keeps it instead of the found name.
pub fn title_override(a: &App, id: &str) -> Option<String> {
    rec_of(a, id).filter(|r| (r.by == "auto" || r.by == "user") && !r.title.trim().is_empty()).map(|r| r.title)
}

/// Before a scan: the programs a person said are no games.
pub fn prime(a: &App) {
    let keys = a.store.all_settings(None).map(|m| m.into_iter().filter(|(k, v)| k.starts_with("folderskip:") && v == "1").map(|(k, _)| k["folderskip:".len()..].to_string()).collect()).unwrap_or_default();
    crate::folderscan::set_skip(keys);
}

/// After a scan: names the person or the recognition chose stay, and a game a folder scan found that the
/// person also added by hand is listed once.
pub fn tidy(a: &App, all: &mut Vec<Game>) {
    let mine: Vec<String> = crate::customs(a).iter().filter_map(|c| PathBuf::from(&c.exe).to_str().map(|s| s.replace('\\', "/").to_lowercase())).collect();
    all.retain(|g| !(g.id.0.starts_with("native:folder:") && g.exe.as_ref().and_then(|e| e.to_str()).is_some_and(|e| mine.contains(&e.replace('\\', "/").to_lowercase()))));
    for g in all.iter_mut() { if let Some(t) = title_override(a, &g.id.0) { g.title = t } }
}

/// Takes a folder game out of the library for good: the next scan leaves it out.
pub fn remove_folder_game(a: &App, id: &str) -> Result<bool, String> {
    let Some(key) = id.strip_prefix("native:folder:") else { return Ok(false) };
    a.store.set_setting(None, &format!("folderskip:{key}"), "1").map_err(err)?;
    a.store.mark_missing(&GameId(id.to_string()), true).map_err(err)?;
    Ok(true)
}

fn data_dir(h: &tauri::AppHandle) -> Result<PathBuf, String> { h.path().app_data_dir().map_err(err) }

fn apply(a: &App, id: &str, title: &str, steam: Option<u32>, gog: Option<u64>, sgdb: Option<u64>, by: &str) -> Result<(), String> {
    let title = ident::clean(title);
    if title.is_empty() || title.chars().count() > 120 { return Err("That name is empty or too long".into()) }
    let mut g = a.store.get_game(&GameId(id.to_string())).map_err(err)?.ok_or("unknown game")?;
    let old = rec_of(a, id);
    let orig = old.as_ref().map(|r| r.orig.clone()).filter(|o| !o.is_empty()).unwrap_or_else(|| g.title.clone());
    g.title = title.clone();
    a.store.upsert_game(&g).map_err(err)?;
    save(a, id, &Rec { by: by.into(), title, steam, gog, sgdb, orig, at: now(), cands: vec![] })
}

// ------------------------------------------------------------------ automatic

#[derive(Serialize, Default)]
pub struct Guess {
    /// applied, same, maybe, none, skipped, unavailable
    pub status: String,
    pub title: String,
    pub steam: Option<u32>,
    pub why: String,
    pub cands: Vec<Cand>,
}

fn g(status: &str) -> Guess { Guess { status: status.into(), ..Default::default() } }

/// Looks at one game and, when it is clear which game it is, names it. A doubtful result is only remembered
/// (as candidates), a failed one too, so the same lookup is not repeated at every start (it is tried again after 30 days).
#[tauri::command]
pub async fn ident_guess(app: Shared<'_>, h: tauri::AppHandle, game: String, online: bool) -> Result<Guess, String> {
    let (exe, cur, dir) = {
        let a = app.lock().map_err(err)?;
        if !(game.starts_with("native:custom:") || game.starts_with("native:folder:")) { return Ok(g("skipped")) }
        if let Some(r) = rec_of(&a, &game) {
            if r.by == "auto" || r.by == "user" || r.by == "off" || (now().saturating_sub(r.at) < 30 * 86400) { return Ok(g("skipped")) }
        }
        let gm = a.store.get_game(&GameId(game.clone())).map_err(err)?.ok_or("unknown game")?;
        (gm.exe.clone(), gm.title.clone(), data_dir(&h)?)
    };
    let Some(exe) = exe.filter(|e| e.is_file()) else { return Ok(g("skipped")) };
    // a name the person typed themselves is theirs: only names that came from the file or its folders are looked at
    {
        let stem = exe.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let mut names = vec![ident::norm(&stem), ident::norm(&obsydyn_adapters::title_for(&exe))];
        names.extend(exe.ancestors().skip(1).take(4).filter_map(|d| d.file_name()).map(|n| ident::norm(&n.to_string_lossy())));
        if !names.contains(&ident::norm(&cur)) {
            let a = app.lock().map_err(err)?;
            save(&a, &game, &Rec { by: "user".into(), title: cur.clone(), orig: cur, at: now(), ..Default::default() })?;
            return Ok(g("skipped"));
        }
    }
    let r = tauri::async_runtime::spawn_blocking(move || {
        let ix = if online { ident::refresh(&dir, false).ok().and_then(|_| ident::load(&dir)).or_else(|| ident::load(&dir)) } else { ident::load(&dir) };
        let v = ident::decide(&ident::signals_of(&exe), ix.as_deref());
        // the name the stores use: the id is the only thing asked
        let title = v.best.as_ref().and_then(|c| {
            if online { if let Some((n, _)) = c.steam.and_then(ident::steam_info) { return Some(n) } }
            (!c.title.is_empty()).then(|| ident::clean(&c.title))
        });
        (v, ix.is_some(), title)
    }).await.map_err(err)?;
    let (v, had_index, title) = r;
    let Some(best) = v.best.clone() else {
        // nothing found: remembered only when the list was there to look in
        if had_index { let a = app.lock().map_err(err)?; save(&a, &game, &Rec { by: "none".into(), orig: cur.clone(), at: now(), ..Default::default() })?; return Ok(g("none")) }
        return Ok(g("unavailable"));
    };
    let a = app.lock().map_err(err)?;
    match (v.status, title) {
        ("sure", Some(t)) => {
            if ident::norm(&t) == ident::norm(&cur) { save(&a, &game, &Rec { by: "auto".into(), title: cur.clone(), steam: best.steam, gog: best.gog, sgdb: None, orig: cur.clone(), at: now(), cands: vec![] })?; return Ok(Guess { status: "same".into(), title: t, steam: best.steam, why: best.why, cands: vec![] }) }
            apply(&a, &game, &t, best.steam, best.gog, None, "auto")?;
            Ok(Guess { status: "applied".into(), title: t, steam: best.steam, why: best.why, cands: v.cands })
        }
        ("sure", None) => Ok(g("unavailable")),
        _ => {
            let cands: Vec<Cand> = v.cands.into_iter().filter(|c| !c.title.is_empty()).collect();
            if cands.is_empty() { return Ok(g("unavailable")) }
            save(&a, &game, &Rec { by: "maybe".into(), orig: cur, at: now(), cands: cands.clone(), ..Default::default() })?;
            Ok(Guess { status: "maybe".into(), cands, ..Default::default() })
        }
    }
}

/// What the app knows about a game's identity (for the game's menu).
#[tauri::command(async)]
pub fn ident_info(app: Shared, game: String) -> Result<Option<Rec>, String> {
    { let a = app.lock().map_err(err)?; Ok(rec_of(&a, &game)) }
}

/// The person chose which game this is.
#[tauri::command(async)]
pub fn ident_apply(app: Shared, game: String, title: String, steam: Option<u32>, gog: Option<u64>, sgdb: Option<u64>) -> Result<(), String> {
    { let a = app.lock().map_err(err)?; apply(&a, &game, &title, steam, gog, sgdb, "user") }
}

/// Back to the name the game had; the automatic recognition leaves it alone from then on.
#[tauri::command(async)]
pub fn ident_reset(app: Shared, game: String) -> Result<String, String> {
    let a = app.lock().map_err(err)?;
    let r = rec_of(&a, &game).ok_or("This game kept its name")?;
    let mut gm = a.store.get_game(&GameId(game.clone())).map_err(err)?.ok_or("unknown game")?;
    if !r.orig.is_empty() { gm.title = r.orig.clone(); a.store.upsert_game(&gm).map_err(err)? }
    save(&a, &game, &Rec { by: "off".into(), orig: r.orig.clone(), at: now(), ..Default::default() })?;
    Ok(gm.title)
}

// ------------------------------------------------------------------ by hand

#[derive(Serialize, Clone, Default)]
pub struct Hit {
    pub title: String,
    pub year: Option<u32>,
    pub steam: Option<u32>,
    pub gog: Option<u64>,
    pub sgdb: Option<u64>,
    pub thumb: String,
    pub from: &'static str,
}

fn steam_thumb(id: u32) -> String { format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_600x900_2x.jpg") }

/// Games that fit a name: this PC's list first, then (online) Steam's store search, and SteamGridDB with the
/// person's own key. Only the typed name is sent.
#[tauri::command]
pub async fn ident_search(h: tauri::AppHandle, query: String, key: String, online: bool) -> Result<Vec<Hit>, String> {
    let dir = data_dir(&h)?;
    tauri::async_runtime::spawn_blocking(move || {
        let q = query.trim().to_string();
        if q.chars().count() < 2 { return Vec::new() }
        let mut hits: Vec<Hit> = Vec::new();
        let mut ix = ident::load(&dir);
        if ix.is_none() && online { ix = ident::refresh(&dir, false).ok().and_then(|_| ident::load(&dir)) }
        if let Some(ix) = &ix {
            for e in ix.search(&q, 6) { hits.push(Hit { title: ident::clean(&e.title), steam: (e.steam != 0).then_some(e.steam), gog: (e.gog != 0).then_some(e.gog), thumb: if e.steam != 0 { steam_thumb(e.steam) } else { String::new() }, from: "list", ..Default::default() }) }
        }
        if online {
            for (id, name) in crate::art::steam_search(&q).into_iter().take(6) {
                if !hits.iter().any(|x| x.steam == Some(id)) { hits.push(Hit { title: ident::clean(&name), steam: Some(id), thumb: steam_thumb(id), from: "Steam", ..Default::default() }) }
            }
            for (id, name, year) in crate::art::sgdb_search(&key, &q).into_iter().take(5) {
                let n = ident::norm(&name);
                match hits.iter_mut().find(|x| ident::norm(&x.title) == n) {
                    Some(x) => { x.sgdb = Some(id); if x.year.is_none() { x.year = year } }
                    None => hits.push(Hit { title: ident::clean(&name), year, sgdb: Some(id), thumb: crate::art::sgdb_thumb(&key, id).unwrap_or_default(), from: "SteamGridDB", ..Default::default() }),
                }
            }
            // the release year, from Steam by id, a few at a time
            std::thread::scope(|s| {
                let mut hs = Vec::new();
                for x in hits.iter_mut().filter(|x| x.year.is_none() && x.steam.is_some()).take(8) {
                    hs.push(s.spawn(move || { if let Some((_, y)) = x.steam.and_then(ident::steam_info) { x.year = y } }));
                }
                for h in hs { let _ = h.join(); }
            });
        }
        hits.truncate(12);
        hits
    }).await.map_err(err)
}

/// A game's pictures from SteamGridDB, by its SteamGridDB id (with the person's own key).
#[tauri::command]
pub async fn sgdb_art_id(key: String, id: u64) -> Result<crate::art::Art, String> {
    tauri::async_runtime::spawn_blocking(move || crate::art::sgdb_by_id(&key, id)).await.map_err(err)?
}

/// Free pictures for a search words (Openverse, Wikimedia Commons).
#[tauri::command]
pub async fn web_images(query: String) -> Vec<crate::art::WebPic> {
    tauri::async_runtime::spawn_blocking(move || crate::art::web_images(&query)).await.unwrap_or_default()
}

/// A picture from a link as a data URL (see art::fetch_any for what is allowed).
#[tauri::command]
pub async fn art_fetch_any(url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || crate::art::fetch_any(&url)).await.map_err(err)?
}

// ------------------------------------------------------------------ folders

/// What the last scan of the added folders found, with the programs it was not sure about.
#[tauri::command(async)]
pub fn folder_report() -> Vec<crate::folderscan::Report> { crate::folderscan::last_reports() }

/// The person decided about a program the folder scan was unsure of: `exe` is the game's program (added as
/// a game), or empty for "this is not a game" (not offered again).
#[tauri::command(async)]
pub fn folder_decide(app: Shared, key: String, title: String, exe: String) -> Result<String, String> {
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_hexdigit()) { return Err("unknown program".into()) }
    let id = if exe.trim().is_empty() { String::new() } else { crate::add_game(app.clone(), title, exe, String::new())? };
    app.lock().map_err(err)?.store.set_setting(None, &format!("folderskip:{key}"), "1").map_err(err)?;
    Ok(id)
}
