//! Epic Games achievements, the way Playnite's SuccessStory and Heroic do it: the person signs in on
//! Epic's own page in a window of Obsydyn, Epic hands back a one-time code, and that code becomes a
//! session kept on this PC. Obsydyn never sees the password. Each game's achievement list and its
//! rarity are public; which ones you earned comes with the session.
use crate::trophies::{GameTrophies, Trophy};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

/// The Epic Games Launcher's public client, the one Legendary, Heroic and Playnite sign in with.
const CLIENT: &str = "MzRhMDJjZjhmNDQxNGUyOWIxNTkyMTg3NmRhMzZmOWE6ZGFhZmJjY2M3Mzc3NDUwMzlkZmZlNTNkOTRmYzc2Y2Y=";
const TOKEN: &str = "https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token";
const GRAPHQL: &str = "https://launcher.store.epicgames.com/graphql";
const AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) EpicGamesLauncher";
const LOGIN: &str = "https://www.epicgames.com/id/login?redirectUrl=https%3A%2F%2Fwww.epicgames.com%2Fid%2Fapi%2Fredirect%3FclientId%3D34a02cf8f4414e29b15921876da36f9a%26responseType%3Dcode";
/// The sign-in window hands the code over by going to this address, which never loads.
const HANDOFF: &str = "obsydyn-epic.invalid";
const LABEL: &str = "epic-signin";

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
pub struct Saved { access: String, refresh: String, pub account: String, pub name: String, expires: u64 }

fn now() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0) }
pub fn file(h: &AppHandle) -> Result<std::path::PathBuf, String> { Ok(h.path().app_local_data_dir().map_err(|e| e.to_string())?.join("epic.json")) }
pub fn load(p: &Path) -> Option<Saved> { std::fs::read_to_string(p).ok().and_then(|s| serde_json::from_str(&s).ok()) }
pub fn sign_out(p: &Path) { let _ = std::fs::remove_file(p); }

fn token(form: &[(&str, &str)], p: &Path) -> Result<Saved, String> {
    let v: Value = match ureq::post(TOKEN).set("Authorization", &format!("basic {CLIENT}")).timeout(std::time::Duration::from_secs(15)).send_form(form) {
        Ok(r) => r.into_json().map_err(|e| e.to_string())?,
        Err(ureq::Error::Status(_, r)) => { let v: Value = r.into_json().unwrap_or_default(); return Err(v["errorMessage"].as_str().unwrap_or("Epic did not accept the sign-in").to_string()) }
        Err(e) => return Err(e.to_string()),
    };
    let s = Saved {
        access: v["access_token"].as_str().unwrap_or_default().into(),
        refresh: v["refresh_token"].as_str().unwrap_or_default().into(),
        account: v["account_id"].as_str().unwrap_or_default().into(),
        name: v["displayName"].as_str().unwrap_or_default().into(),
        expires: now() + v["expires_in"].as_u64().unwrap_or(7200).saturating_sub(120),
    };
    if s.access.is_empty() || s.account.is_empty() { return Err("Epic did not accept the sign-in".into()) }
    if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); }
    std::fs::write(p, serde_json::to_string(&s).unwrap_or_default()).map_err(|e| e.to_string())?;
    Ok(s)
}

/// A session that works now, renewed when it ran out.
fn session(p: &Path) -> Result<Saved, String> {
    let s = load(p).ok_or("Not signed in to Epic")?;
    if now() < s.expires { return Ok(s) }
    token(&[("grant_type", "refresh_token"), ("refresh_token", &s.refresh), ("token_type", "eg1")], p).map_err(|e| { sign_out(p); format!("Sign in to Epic again ({e})") })
}

/// Opens Epic's sign-in page. When it is done the window closes and `epic-signed-in` tells the app
/// the account name, or `epic-signin-failed` why not.
pub fn start(app: &AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(LABEL) { let _ = w.close(); }
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("web").join("epic");
    let _ = std::fs::create_dir_all(&data);
    let save = file(app)?;
    let h = app.clone();
    // on Epic's redirect page the code is in the page's JSON; it is passed on as an address
    let script = format!(r#"(() => {{
      if (location.hostname !== 'www.epicgames.com' || !location.pathname.startsWith('/id/api/redirect')) return
      const go = () => {{ try {{ const j = JSON.parse(document.body.innerText); if (j.authorizationCode) location.href = 'https://{HANDOFF}/?code=' + encodeURIComponent(j.authorizationCode) }} catch (e) {{}} }}
      if (document.readyState === 'loading') addEventListener('DOMContentLoaded', go); else go()
    }})()"#);
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(LOGIN.parse().unwrap()))
        .title("Sign in to Epic Games")
        .inner_size(560.0, 760.0)
        .center()
        .focused(true)
        .data_directory(data)
        .initialization_script(&script)
        .on_navigation(move |url| {
            if url.host_str() != Some(HANDOFF) { return true }
            let code = url.query_pairs().find(|(k, _)| k == "code").map(|(_, v)| v.to_string()).unwrap_or_default();
            let (h, save) = (h.clone(), save.clone());
            std::thread::spawn(move || {
                match token(&[("grant_type", "authorization_code"), ("code", &code), ("token_type", "eg1")], &save) {
                    Ok(s) => { let _ = h.emit("epic-signed-in", if s.name.is_empty() { "Signed in".to_string() } else { s.name }); }
                    Err(e) => { let _ = h.emit("epic-signin-failed", e); }
                }
                if let Some(w) = h.get_webview_window(LABEL) { let _ = w.close(); }
            });
            false
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Seconds per game as Epic counted them (artifact id = the app name), from the library service the
/// Epic launcher and Playnite use. A failed renewal does not sign out here (the PC may just be offline).
pub fn playtime(p: &Path) -> Result<Vec<(String, u64)>, String> {
    let mut s = load(p).ok_or("Not signed in to Epic")?;
    if now() >= s.expires { s = token(&[("grant_type", "refresh_token"), ("refresh_token", &s.refresh), ("token_type", "eg1")], p)?; }
    if !s.account.bytes().all(|b| b.is_ascii_alphanumeric()) { return Err("Not signed in to Epic".into()) }
    let url = format!("https://library-service.live.use1a.on.epicgames.com/library/api/public/playtime/account/{}/all", s.account);
    let v: Value = ureq::get(&url).set("Authorization", &format!("bearer {}", s.access)).set("User-Agent", AGENT).timeout(std::time::Duration::from_secs(10))
        .call().map_err(|_| "Epic did not answer".to_string())?.into_json().map_err(|e| e.to_string())?;
    Ok(times(&v))
}

fn times(v: &Value) -> Vec<(String, u64)> {
    v.as_array().into_iter().flatten().filter_map(|g| Some((g["artifactId"].as_str()?.to_string(), g["totalTime"].as_u64().filter(|t| *t > 0)?))).collect()
}

fn graphql(q: &str, vars: Value, auth: Option<&str>) -> Result<Value, String> {
    let mut r = ureq::post(GRAPHQL).set("User-Agent", AGENT).timeout(std::time::Duration::from_secs(15));
    if let Some(a) = auth { r = r.set("Authorization", &format!("bearer {a}")) }
    r.send_json(json!({ "query": q, "variables": vars })).map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string())
}

const LIST: &str = "query Achievement($SandboxId: String!, $Locale: String!) { Achievement { productAchievementsRecordBySandbox(sandboxId: $SandboxId, locale: $Locale) { productId achievements { achievement { name hidden unlockedDisplayName unlockedDescription unlockedIconLink lockedIconLink rarity { percent } } } } } }";
const MINE: &str = "query playerProfileAchievementsByProductId($EpicAccountId: String!, $ProductId: String!) { PlayerProfile { playerProfile(epicAccountId: $EpicAccountId) { productAchievements(productId: $ProductId) { ... on PlayerProductAchievementsResponseSuccess { data { playerAchievements { playerAchievement { achievementName unlocked unlockDate } } } } } } } }";

/// One game's achievements: its list (public) and, signed in, which ones were earned.
fn game(id: &str, ns: &str, locale: &str, s: Option<&Saved>) -> Option<GameTrophies> {
    let v = graphql(LIST, json!({ "SandboxId": ns, "Locale": locale }), None).ok()?;
    let rec = &v["data"]["Achievement"]["productAchievementsRecordBySandbox"];
    let product = rec["productId"].as_str()?;
    let mut rarity = BTreeMap::new();
    let mut list: Vec<Trophy> = rec["achievements"].as_array()?.iter().map(|w| {
        let a = &w["achievement"];
        let name = a["name"].as_str().unwrap_or_default().to_string();
        if let Some(p) = a["rarity"]["percent"].as_f64() { rarity.insert(name.clone(), p as f32); }
        Trophy {
            id: name,
            name: a["unlockedDisplayName"].as_str().unwrap_or_default().trim().into(),
            desc: a["unlockedDescription"].as_str().unwrap_or_default().trim().into(),
            hidden: a["hidden"].as_bool().unwrap_or(false),
            icon: a["unlockedIconLink"].as_str().unwrap_or_default().into(),
            icon_gray: a["lockedIconLink"].as_str().unwrap_or_default().into(),
            earned: None, tier: None,
        }
    }).collect();
    if list.is_empty() { return None }
    if let Some(Ok(m)) = s.map(|s| graphql(MINE, json!({ "EpicAccountId": s.account, "ProductId": product }), Some(&s.access))) {
        for w in m["data"]["PlayerProfile"]["playerProfile"]["productAchievements"]["data"]["playerAchievements"].as_array().into_iter().flatten() {
            let a = &w["playerAchievement"];
            if !a["unlocked"].as_bool().unwrap_or(false) { continue }
            let when = a["unlockDate"].as_str().and_then(crate::achx::unix).unwrap_or(0);
            if let Some(t) = list.iter_mut().find(|t| Some(t.id.as_str()) == a["achievementName"].as_str()) { t.earned = Some(when) }
        }
    }
    Some(GameTrophies { game: id.into(), appid: ns.into(), list, source: if s.is_some() { "epic" } else { "online" }.into(), title: String::new(), image: String::new(), rarity })
}

/// A game's namespace from Legendary's game info (Heroic uses Legendary), for games known only by
/// their app name. These files describe games, they hold no sign-in.
fn namespace(app: &str) -> Option<String> {
    let h = crate::sources::home();
    let roaming = std::env::var_os("APPDATA").map(std::path::PathBuf::from).unwrap_or_else(|| h.join("AppData/Roaming"));
    let dirs = [h.join(".config/legendary"), h.join(".config/heroic/legendaryConfig/legendary"), h.join(".var/app/com.heroicgameslauncher.hgl/config/heroic/legendaryConfig/legendary"), roaming.join("heroic/legendaryConfig/legendary")];
    let safe: String = app.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').collect();
    dirs.iter().find_map(|d| {
        let v: Value = serde_json::from_str(&std::fs::read_to_string(d.join("metadata").join(format!("{safe}.json"))).ok()?).ok()?;
        v["metadata"]["namespace"].as_str().or_else(|| v["asset_infos"].as_object()?.values().find_map(|a| a["namespace"].as_str())).map(String::from)
    })
}

/// The achievements of the library's Epic games, given as (game id, Epic namespace, or "app:" and the
/// app name when the namespace is not known).
pub fn trophies(p: &Path, games: &[(String, String)], locale: &str) -> Result<Vec<GameTrophies>, String> {
    // signed in: the earned ones too; not signed in: the public list only (shown as "not tracked")
    let s = session(p).ok();
    let mut seen = std::collections::HashSet::new();
    Ok(games.iter()
        .filter_map(|(id, ns)| match ns.strip_prefix("app:") { Some(app) => namespace(app).map(|n| (id, n)), None => Some((id, ns.clone())) })
        .filter(|(_, ns)| !ns.is_empty() && seen.insert(ns.clone()))
        .filter_map(|(id, ns)| game(id, &ns, locale, s.as_ref())).collect())
}

#[cfg(test)]
mod tests {
    /// Reaches Epic: run with `cargo test epic -- --ignored`.
    #[test]
    fn reads_epics_play_time_list() {
        let v = serde_json::json!([{ "artifactId": "Sugar", "totalTime": 795600 }, { "artifactId": "x", "totalTime": 0 }, { "bad": 1 }]);
        assert_eq!(super::times(&v), vec![("Sugar".to_string(), 795600)]);
    }

    #[test]
    #[ignore]
    fn reads_a_public_achievement_list() {
        let g = super::game("x", "9773aa1aa54f4f7b80e44bef04986cea", "en-US", None).expect("Among Us has achievements");
        assert!(g.list.len() > 50 && !g.list[0].name.is_empty() && !g.rarity.is_empty());
        assert!(g.list.iter().all(|t| t.earned.is_none()));
    }
}
