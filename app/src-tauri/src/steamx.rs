//! More from Steam: which games have couch co-op, friends and what they play (with the person's own
//! Web API key), and current prices for wishlist alerts.
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;
use std::time::Duration;

fn get(url: &str) -> Result<Value, String> {
    match ureq::get(url).timeout(Duration::from_secs(20)).set("User-Agent", "Obsydyn").call() {
        Ok(x) => x.into_json().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(401 | 403, _)) => Err("Steam did not accept the key".into()),
        Err(e) => Err(e.to_string()),
    }
}
fn digits(s: &str) -> String { s.chars().filter(char::is_ascii_digit).collect() }

/// Steam's category ids for playing together on one screen: shared/split screen, its PvP and co-op
/// kinds, and Remote Play Together.
const COUCH: [i64; 4] = [24, 37, 39, 44];

/// The given Steam games that have couch co-op or split screen.
pub fn couch(appids: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for id in appids.iter().map(|a| digits(a)).filter(|a| !a.is_empty()).take(60) {
        let Ok(v) = get(&format!("https://store.steampowered.com/api/appdetails?appids={id}&filters=categories")) else { continue };
        let cats = v[&id]["data"]["categories"].as_array().cloned().unwrap_or_default();
        if cats.iter().any(|c| c["id"].as_i64().is_some_and(|i| COUCH.contains(&i))) { out.push(id) }
        std::thread::sleep(Duration::from_millis(250));
    }
    out
}

/// The SteamID of the account last signed in on this PC, from Steam's loginusers.vdf.
pub fn my_steamid(roots: &[PathBuf]) -> Option<String> {
    for r in roots {
        let Ok(t) = std::fs::read_to_string(r.join("config/loginusers.vdf")) else { continue };
        let mut cur = String::new();
        let mut first = None;
        for line in t.lines() {
            let l = line.trim().trim_matches('"');
            if l.len() == 17 && l.starts_with("7656") && l.chars().all(|c| c.is_ascii_digit()) { cur = l.to_string(); first.get_or_insert(cur.clone()); }
            let parts: Vec<&str> = line.split('"').filter(|x| !x.trim().is_empty()).collect();
            if parts.len() == 2 && parts[0].eq_ignore_ascii_case("MostRecent") && parts[1] == "1" && !cur.is_empty() { return Some(cur) }
        }
        if first.is_some() { return first }
    }
    None
}

#[derive(Serialize, Debug, Clone)]
pub struct Friend {
    pub id: String,
    pub name: String,
    pub avatar: String,
    /// offline, online, busy, away, snooze, playing
    pub state: String,
    pub game: String,
    pub gameid: String,
}

pub fn friends(key: &str, me: &str) -> Result<Vec<Friend>, String> {
    let (key, me) = (key.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>(), digits(me));
    let list = get(&format!("https://api.steampowered.com/ISteamUser/GetFriendList/v1/?key={key}&steamid={me}&relationship=friend"))?;
    let ids: Vec<String> = list["friendslist"]["friends"].as_array().into_iter().flatten().filter_map(|f| f["steamid"].as_str().map(String::from)).collect();
    let mut out = Vec::new();
    for chunk in ids.chunks(100) {
        let v = get(&format!("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key={key}&steamids={}", chunk.join(",")))?;
        for p in v["response"]["players"].as_array().into_iter().flatten() {
            let game = p["gameextrainfo"].as_str().unwrap_or("").to_string();
            let st = p["personastate"].as_i64().unwrap_or(0);
            let state = if !game.is_empty() { "playing" } else { ["offline", "online", "busy", "away", "snooze", "online", "online"].get(st as usize).copied().unwrap_or("online") };
            out.push(Friend { id: p["steamid"].as_str().unwrap_or("").into(), name: p["personaname"].as_str().unwrap_or("").into(), avatar: p["avatarfull"].as_str().unwrap_or("").into(), state: state.into(), game, gameid: p["gameid"].as_str().unwrap_or("").into() });
        }
    }
    let rank = |s: &str| match s { "playing" => 0, "online" => 1, "away" | "snooze" | "busy" => 2, _ => 3 };
    out.sort_by(|a, b| rank(&a.state).cmp(&rank(&b.state)).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

#[derive(Serialize, Debug, Clone)]
pub struct Price {
    pub appid: String,
    pub cents: i64,
    pub was: i64,
    pub off: i64,
    pub text: String,
}

/// Current prices of several Steam games at once, in the person's country.
pub fn prices(appids: &[String], cc: &str) -> Vec<Price> {
    let ids: Vec<String> = appids.iter().map(|a| digits(a)).filter(|a| !a.is_empty()).collect();
    let cc: String = cc.chars().filter(|c| c.is_ascii_alphabetic()).take(2).collect();
    let mut out = Vec::new();
    for chunk in ids.chunks(50) {
        let Ok(v) = get(&format!("https://store.steampowered.com/api/appdetails?appids={}&filters=price_overview&cc={cc}", chunk.join(","))) else { continue };
        for id in chunk {
            let p = &v[id.as_str()]["data"]["price_overview"];
            let Some(c) = p["final"].as_i64() else { continue };
            out.push(Price { appid: id.clone(), cents: c, was: p["initial"].as_i64().unwrap_or(c), off: p["discount_percent"].as_i64().unwrap_or(0), text: p["final_formatted"].as_str().unwrap_or("").into() });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_the_most_recent_steam_account() {
        let d = std::env::temp_dir().join(format!("obs-lu-{}", std::process::id()));
        std::fs::create_dir_all(d.join("config")).unwrap();
        std::fs::write(d.join("config/loginusers.vdf"), "\"users\"\n{\n\t\"76561190000000001\"\n\t{\n\t\t\"MostRecent\"\t\t\"0\"\n\t}\n\t\"76561190000000002\"\n\t{\n\t\t\"MostRecent\"\t\t\"1\"\n\t}\n}\n").unwrap();
        assert_eq!(my_steamid(&[d.clone()]).as_deref(), Some("76561190000000002"));
        let _ = std::fs::remove_dir_all(d);
    }
}
