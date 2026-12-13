//! GOG achievements, two honest ways (see docs/research/gog-achievements.md):
//! 1. GOG Galaxy's own local database (`galaxy-2.0.db`), opened read-only, when the person uses Galaxy.
//! 2. GOG's `gameplay.gog.com` achievement list, with the person's own sign-in: GOG's login page opens in
//!    a window of Obsydyn (like Heroic does), GOG hands back a one-time code, and that becomes a session
//!    kept on this PC. Obsydyn never sees the password.
use crate::trophies::{GameTrophies, Trophy};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// GOG Galaxy's public client, the one Heroic, lgogdownloader and Minigalaxy sign in with. Public, not a secret.
const CLIENT_ID: &str = "46899977096215655";
const CLIENT_SECRET: &str = "9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9";
const REDIRECT: &str = "https://embed.gog.com/on_login_success?origin=client";
const REDIRECT_ENC: &str = "https%3A%2F%2Fembed.gog.com%2Fon_login_success%3Forigin%3Dclient";
const TOKEN: &str = "https://auth.gog.com/token";
const LABEL: &str = "gog-signin";

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
pub struct Saved { access: String, refresh: String, pub user: String, pub name: String, expires: u64 }

fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }
pub fn file(h: &AppHandle) -> Result<PathBuf, String> { Ok(h.path().app_local_data_dir().map_err(|e| e.to_string())?.join("gog.json")) }
pub fn load(p: &Path) -> Option<Saved> { std::fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok()) }
pub fn sign_out(p: &Path) { let _ = std::fs::remove_file(p); }

fn token(grant: &[(&str, &str)], p: &Path, keep_name: &str) -> Result<Saved, String> {
    let mut q = vec![("client_id", CLIENT_ID), ("client_secret", CLIENT_SECRET)];
    q.extend_from_slice(grant);
    let mut r = ureq::get(TOKEN).timeout(std::time::Duration::from_secs(15));
    for (k, v) in &q { r = r.query(k, v) }
    let v: Value = match r.call() {
        Ok(r) => r.into_json().map_err(|e| e.to_string())?,
        Err(ureq::Error::Status(_, r)) => { let v: Value = r.into_json().unwrap_or_default(); return Err(v["error_description"].as_str().unwrap_or("GOG did not accept the sign-in").to_string()) }
        Err(e) => return Err(e.to_string()),
    };
    let mut s = parse_token(&v, now()).ok_or("GOG did not accept the sign-in")?;
    s.name = if keep_name.is_empty() { username(&s).unwrap_or_default() } else { keep_name.to_string() };
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    std::fs::write(p, serde_json::to_string(&s).unwrap_or_default()).map_err(|e| e.to_string())?;
    Ok(s)
}

/// GOG's token answer as a session; `at` is the current time.
pub fn parse_token(v: &Value, at: u64) -> Option<Saved> {
    let id = |k: &str| match &v[k] { Value::String(s) => s.clone(), Value::Number(n) => n.to_string(), _ => String::new() };
    let s = Saved { access: id("access_token"), refresh: id("refresh_token"), user: id("user_id"), name: String::new(), expires: at + v["expires_in"].as_u64().unwrap_or(3600).saturating_sub(120) };
    (!s.access.is_empty() && !s.user.is_empty() && s.user.chars().all(|c| c.is_ascii_digit())).then_some(s)
}

fn username(s: &Saved) -> Option<String> {
    let v: Value = ureq::get(&format!("https://users.gog.com/users/{}", s.user)).set("Authorization", &format!("Bearer {}", s.access)).timeout(std::time::Duration::from_secs(10)).call().ok()?.into_json().ok()?;
    v["username"].as_str().map(String::from).filter(|n| !n.is_empty())
}

fn session(p: &Path) -> Result<Saved, String> {
    let s = load(p).ok_or("Not signed in to GOG")?;
    if now() < s.expires { return Ok(s) }
    token(&[("grant_type", "refresh_token"), ("refresh_token", &s.refresh)], p, &s.name).map_err(|e| { sign_out(p); format!("Sign in to GOG again ({e})") })
}

/// Opens GOG's own sign-in page. When it is done the window closes and `gog-signed-in` tells the app the
/// account name, or `gog-signin-failed` why not.
pub fn start(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.close(); }
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("web").join("gog");
    let _ = std::fs::create_dir_all(&data);
    let save = file(app)?;
    let h = app.clone();
    let login = format!("https://auth.gog.com/auth?client_id={CLIENT_ID}&redirect_uri={REDIRECT_ENC}&response_type=code&layout=galaxy");
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(login.parse().unwrap()))
        .title("Sign in to GOG")
        .inner_size(560.0, 760.0)
        .center()
        .focused(true)
        .data_directory(data)
        .on_navigation(move |url| {
            if url.host_str() != Some("embed.gog.com") || url.path() != "/on_login_success" { return true }
            let code = url.query_pairs().find(|(k, _)| k == "code").map(|(_, v)| v.to_string()).unwrap_or_default();
            let (h, save) = (h.clone(), save.clone());
            std::thread::spawn(move || {
                match token(&[("grant_type", "authorization_code"), ("code", &code), ("redirect_uri", REDIRECT)], &save, "") {
                    Ok(s) => { let _ = h.emit("gog-signed-in", if s.name.is_empty() { "Signed in".to_string() } else { s.name }); }
                    Err(e) => { let _ = h.emit("gog-signin-failed", e); }
                }
                if let Some(w) = h.get_webview_window(LABEL) { let _ = w.close(); }
            });
            false
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn item_text(v: &Value, ks: &[&str]) -> String { ks.iter().find_map(|k| match &v[*k] { Value::String(s) if !s.is_empty() => Some(s.trim().to_string()), Value::Number(n) => Some(n.to_string()), _ => None }).unwrap_or_default() }

/// One achievement of GOG's list (the `gameplay.gog.com` answer, also what Galaxy caches): snake or camel case.
fn trophy(a: &Value) -> Option<(Trophy, Option<f32>)> {
    let id = item_text(a, &["achievement_key", "achievementKey", "key", "achievement_id", "achievementId", "id"]);
    let name = item_text(a, &["name", "title"]);
    if id.is_empty() || name.is_empty() { return None }
    let unlocked = item_text(a, &["date_unlocked", "dateUnlocked", "unlock_date", "unlockDate"]);
    let earned = if unlocked.is_empty() { None } else { Some(crate::achx::unix(&unlocked).unwrap_or(0)) };
    let lock = item_text(a, &["image_url_locked", "imageUrlLocked"]);
    let open = item_text(a, &["image_url_unlocked", "imageUrlUnlocked"]);
    let rarity = a["rarity"].as_f64().or_else(|| a["rarity"].as_str().and_then(|s| s.parse().ok())).map(|r| r as f32);
    Some((Trophy {
        id, name, desc: item_text(a, &["description"]),
        hidden: a["visible"].as_bool() == Some(false),
        icon: if open.is_empty() { lock.clone() } else { open }, icon_gray: lock,
        earned, tier: None,
    }, rarity))
}

/// The achievements of one page of `gameplay.gog.com`'s answer.
pub fn parse_items(v: &Value) -> (Vec<Trophy>, BTreeMap<String, f32>) {
    let (mut list, mut rarity) = (Vec::new(), BTreeMap::new());
    for a in v["items"].as_array().into_iter().flatten() {
        if let Some((t, r)) = trophy(a) { if let Some(r) = r { rarity.insert(t.id.clone(), r); } list.push(t) }
    }
    (list, rarity)
}

fn product(id: &str) -> String { id.chars().filter(|c| c.is_ascii_digit()).collect() }

fn game_list(s: &Saved, id: &str, pid: &str, title: &str) -> Option<GameTrophies> {
    let pid = product(pid);
    if pid.is_empty() { return None }
    let (mut list, mut rarity, mut page) = (Vec::new(), BTreeMap::new(), String::new());
    for _ in 0..10 {
        let mut r = ureq::get(&format!("https://gameplay.gog.com/clients/{pid}/users/{}/achievements", s.user)).set("Authorization", &format!("Bearer {}", s.access)).timeout(std::time::Duration::from_secs(15));
        if !page.is_empty() { r = r.query("page_token", &page) }
        let v: Value = r.call().ok()?.into_json().ok()?;
        let (l, ra) = parse_items(&v);
        list.extend(l); rarity.extend(ra);
        page = v["page_token"].as_str().unwrap_or_default().to_string();
        if page.is_empty() || v["items"].as_array().map(|a| a.is_empty()).unwrap_or(true) { break }
    }
    if list.is_empty() { return None }
    Some(GameTrophies { game: id.into(), appid: pid, list, source: "gog".into(), title: title.into(), image: String::new(), rarity })
}

// ---- GOG Galaxy's local database ----

/// Where Galaxy keeps its database on Windows.
pub fn galaxy_db() -> Option<PathBuf> {
    let base = std::env::var_os("PROGRAMDATA").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("C:/ProgramData"));
    let p = base.join("GOG.com/Galaxy/storage/galaxy-2.0.db");
    p.is_file().then_some(p)
}

/// Reads the achievements Galaxy cached, opening the file read-only. Galaxy's schema is not documented and
/// can change, so this looks for the `GamePieces` rows whose type mentions achievements and reads their JSON
/// by field names, and gives nothing when the shape is different.
pub fn galaxy_trophies(db: &Path) -> Vec<GameTrophies> {
    use rusqlite::{Connection, OpenFlags};
    // a copy: Galaxy keeps its own file open and locked while it runs
    let copy = std::env::temp_dir().join(format!("obsydyn-galaxy-{}.db", std::process::id()));
    let src = if std::fs::copy(db, &copy).is_ok() { copy.clone() } else { db.to_path_buf() };
    let out = (|| -> Option<Vec<GameTrophies>> {
        let c = Connection::open_with_flags(&src, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX).ok()?;
        let mut st = c.prepare("SELECT p.releaseKey, p.value, t.type FROM GamePieces p JOIN GamePieceTypes t ON t.id = p.gamePieceTypeId WHERE lower(t.type) LIKE '%achievement%'").ok()?;
        let rows: Vec<(String, String)> = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).ok()?.flatten().collect();
        let titles: BTreeMap<String, String> = c.prepare("SELECT p.releaseKey, p.value FROM GamePieces p JOIN GamePieceTypes t ON t.id = p.gamePieceTypeId WHERE t.type = 'originalTitle'").ok()
            .map(|mut s| s.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).map(|i| i.flatten().collect::<Vec<_>>()).unwrap_or_default())
            .unwrap_or_default().into_iter().filter_map(|(k, v)| Some((k, serde_json::from_str::<Value>(&v).ok()?["title"].as_str()?.to_string()))).collect();
        Some(rows.into_iter().filter_map(|(key, val)| galaxy_game(&key, &val, titles.get(&key).map(String::as_str).unwrap_or_default())).collect())
    })();
    let _ = std::fs::remove_file(&copy);
    out.unwrap_or_default()
}

/// One Galaxy `GamePieces` row (release key like `gog_1207658924`, a JSON value) as a game's achievements.
pub fn galaxy_game(release_key: &str, value: &str, title: &str) -> Option<GameTrophies> {
    let pid = release_key.strip_prefix("gog_").map(product).filter(|p| !p.is_empty())?;
    let v: Value = serde_json::from_str(value).ok()?;
    let arr = if v.is_array() { v.clone() } else { ["achievements", "items", "list"].iter().find_map(|k| v[*k].as_array().map(|_| v[*k].clone()))? };
    let (list, rarity) = parse_items(&serde_json::json!({ "items": arr }));
    if list.is_empty() { return None }
    Some(GameTrophies { game: format!("gog:{pid}"), appid: pid, list, source: "gog".into(), title: title.into(), image: String::new(), rarity })
}

/// The achievements of the library's GOG games, given as (game id, GOG product id, title). Galaxy's file
/// first (no sign-in needed), GOG's own list for the rest when signed in.
pub fn trophies(p: &Path, games: &[(String, String, String)]) -> Result<Vec<GameTrophies>, String> {
    let mut out: Vec<GameTrophies> = galaxy_db().map(|d| galaxy_trophies(&d)).unwrap_or_default();
    // the game page of Galaxy's list is named by product id: the library game takes it over
    for g in out.iter_mut() { if let Some((id, _, t)) = games.iter().find(|(_, pid, _)| *pid == g.appid) { g.game = id.clone(); if g.title.is_empty() { g.title = t.clone() } } }
    let have: std::collections::HashSet<String> = out.iter().map(|g| g.appid.clone()).collect();
    match session(p) {
        Ok(s) => out.extend(games.iter().filter(|(_, pid, _)| !have.contains(&product(pid))).filter_map(|(id, pid, t)| game_list(&s, id, pid, t))),
        Err(e) if out.is_empty() && load(p).is_some() => return Err(e),
        Err(_) => {}
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn page() -> Value {
        json!({ "total_count": 3, "limit": 100, "page_token": "", "items": [
            { "achievement_id": "51", "achievement_key": "KILL_BOSS", "visible": true, "name": "Boss Slayer", "description": "Defeat the boss", "image_url_unlocked": "https://images.gog-statics.com/a_unlocked.png", "image_url_locked": "https://images.gog-statics.com/a_locked.png", "rarity": 12.5, "rarity_level_slug": "uncommon", "date_unlocked": "2023-11-14T22:13:20+0000" },
            { "achievement_id": "52", "achievement_key": "SECRET_ONE", "visible": false, "name": "???", "description": "", "image_url_unlocked": "https://images.gog-statics.com/b_unlocked.png", "image_url_locked": "https://images.gog-statics.com/b_locked.png", "rarity": 1.2, "date_unlocked": null },
            { "achievement_id": "53", "visible": true, "description": "no name: skipped" }
        ] })
    }

    #[test]
    fn reads_gogs_achievement_list() {
        let (list, rarity) = parse_items(&page());
        assert_eq!(list.len(), 2);
        assert_eq!((list[0].id.as_str(), list[0].name.as_str()), ("KILL_BOSS", "Boss Slayer"));
        assert_eq!(list[0].earned, Some(1_700_000_000));
        assert!(list[0].icon.ends_with("a_unlocked.png") && list[0].icon_gray.ends_with("a_locked.png"));
        assert!(list[1].hidden && list[1].earned.is_none());
        assert_eq!(rarity.get("KILL_BOSS"), Some(&12.5));
        assert!(parse_items(&json!({})).0.is_empty());
    }

    #[test]
    fn reads_the_token_answer() {
        let s = parse_token(&json!({ "access_token": "abc", "refresh_token": "def", "user_id": "48628349957132247", "expires_in": 3600, "session_id": "x" }), 1000).unwrap();
        assert_eq!((s.access.as_str(), s.refresh.as_str(), s.user.as_str(), s.expires), ("abc", "def", "48628349957132247", 1000 + 3480));
        assert!(parse_token(&json!({ "error": "invalid_grant" }), 0).is_none());
        assert!(parse_token(&json!({ "access_token": "a", "user_id": "../x" }), 0).is_none());
    }

    #[test]
    fn reads_what_galaxy_cached() {
        let v = json!({ "achievements": page()["items"] }).to_string();
        let g = galaxy_game("gog_1207658924", &v, "The Witcher").unwrap();
        assert_eq!((g.game.as_str(), g.appid.as_str(), g.title.as_str(), g.list.len()), ("gog:1207658924", "1207658924", "The Witcher", 2));
        assert!(galaxy_game("steam_123", &v, "x").is_none());
        assert!(galaxy_game("gog_1", "not json", "x").is_none());
        // a bare array works too
        assert_eq!(galaxy_game("gog_2", &page()["items"].to_string(), "").unwrap().list.len(), 2);
    }

    #[test]
    fn reads_a_galaxy_database_file() {
        let d = tempfile::tempdir().unwrap();
        let f = d.path().join("galaxy-2.0.db");
        let c = rusqlite::Connection::open(&f).unwrap();
        c.execute_batch("CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY, releaseKey TEXT, type TEXT); CREATE TABLE GamePieces (releaseKey TEXT, gamePieceTypeId INTEGER, userId INTEGER, value TEXT);
            INSERT INTO GamePieceTypes VALUES (1, NULL, 'achievements'), (2, NULL, 'originalTitle'), (3, NULL, 'meta');").unwrap();
        c.execute("INSERT INTO GamePieces VALUES ('gog_77', 1, 5, ?1)", [json!({ "achievements": page()["items"] }).to_string()]).unwrap();
        c.execute("INSERT INTO GamePieces VALUES ('gog_77', 2, 5, ?1)", [json!({ "title": "Hades" }).to_string()]).unwrap();
        c.execute("INSERT INTO GamePieces VALUES ('gog_77', 3, 5, '{}')", []).unwrap();
        drop(c);
        let g = galaxy_trophies(&f);
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].title.as_str(), g[0].list.len(), g[0].source.as_str()), ("Hades", 2, "gog"));
        assert!(galaxy_trophies(&d.path().join("missing.db")).is_empty());
    }
}
