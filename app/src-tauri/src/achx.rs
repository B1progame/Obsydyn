//! Achievements from services other than Steam: Xbox (through OpenXBL, with the person's own key)
//! and RetroAchievements (emulated games, with the person's user name and web API key).
//! Each becomes the same trophy list Steam's achievements do.
use crate::trophies::{GameTrophies, Trophy};
use serde_json::Value;
use std::collections::BTreeMap;
use std::time::Duration;

fn get(url: &str, header: Option<(&str, &str)>) -> Result<Value, String> {
    let mut r = ureq::get(url).timeout(Duration::from_secs(20)).set("Accept", "application/json").set("User-Agent", "Obsydyn");
    if let Some((k, v)) = header { r = r.set(k, v) }
    match r.call() {
        Ok(x) => x.into_json().map_err(|e| e.to_string()),
        Err(ureq::Error::Status(401 | 403, _)) => Err("The key was not accepted".into()),
        Err(ureq::Error::Status(429, _)) => Err("Too many requests for now. Try again in an hour.".into()),
        Err(e) => Err(e.to_string()),
    }
}

/// Days since 1970 for a date (Howard Hinnant's civil-from-days, reversed).
fn days(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468
}
/// "2024-03-05T18:22:10.123Z" or "2024-03-05 18:22:10" as Unix time (UTC).
pub fn unix(s: &str) -> Option<u64> {
    let n: Vec<i64> = s.split(|c: char| !c.is_ascii_digit()).filter(|x| !x.is_empty()).take(6).map(|x| x.parse().unwrap_or(0)).collect();
    if n.len() < 6 || n[0] < 1990 { return None }
    let t = days(n[0], n[1], n[2]) * 86400 + n[3] * 3600 + n[4] * 60 + n[5];
    (t > 0).then_some(t as u64)
}

fn s(v: &Value, k: &str) -> String {
    match &v[k] { Value::String(x) => x.clone(), Value::Number(x) => x.to_string(), _ => String::new() }
}

/// Xbox achievements of the games played on the account the OpenXBL key belongs to.
pub fn xbox(key: &str) -> Result<Vec<GameTrophies>, String> {
    let h = Some(("X-Authorization", key));
    xbox_with(&|url: &str| get(&url.replace("{titles}", "https://xbl.io/api/v2/achievements").replace("{title}/", "https://xbl.io/api/v2/achievements/title/"), h))
}

/// Xbox achievements straight from Xbox, with Obsydyn's own sign-in (see `xboxauth`).
pub fn xbox_signed_in(auth: &str, xuid: &str) -> Result<Vec<GameTrophies>, String> {
    let x: String = xuid.chars().filter(|c| c.is_ascii_digit()).collect();
    xbox_with(&|url: &str| {
        let u = if url == "{titles}" { format!("https://titlehub.xboxlive.com/users/xuid({x})/titles/titlehistory/decoration/achievement,image") }
            else { format!("https://achievements.xboxlive.com/users/xuid({x})/achievements?titleId={}&maxItems=1000", url.trim_start_matches("{title}/")) };
        let lang = if std::env::var("LANG").unwrap_or_default().starts_with("de") { "de-DE" } else { "en-US" };
        match ureq::get(&u).timeout(Duration::from_secs(20)).set("Authorization", auth).set("x-xbl-contract-version", "2").set("Accept-Language", lang).set("Accept", "application/json").call() {
            Ok(r) => r.into_json().map_err(|e| e.to_string()),
            Err(ureq::Error::Status(401 | 403, _)) => Err("signin".into()),
            Err(e) => Err(e.to_string()),
        }
    })
}

/// Both ways give Xbox's own answers; `fetch` gets "{titles}" for the played games and
/// "{title}/<id>" for one game's achievements.
fn xbox_with(fetch: &dyn Fn(&str) -> Result<Value, String>) -> Result<Vec<GameTrophies>, String> {
    let all = fetch("{titles}")?;
    let titles = all["titles"].as_array().cloned().unwrap_or_default();
    let mut out = Vec::new();
    // the most recently played first; the free plan allows about 150 requests an hour
    for t in titles.iter().filter(|t| t["achievement"]["totalAchievements"].as_u64().unwrap_or(0) > 0 || t["achievement"]["currentAchievements"].as_u64().unwrap_or(0) > 0).take(40) {
        let id = s(t, "titleId");
        if id.is_empty() { continue }
        let Ok(v) = fetch(&format!("{{title}}/{id}")) else { continue };
        let mut list = Vec::new();
        let mut rarity = BTreeMap::new();
        for a in v["achievements"].as_array().into_iter().flatten() {
            let aid = s(a, "id");
            let icon = a["mediaAssets"].as_array().and_then(|m| m.iter().find(|x| x["type"] == "Icon").or(m.first())).map(|x| s(x, "url")).unwrap_or_default();
            let got = a["progressState"] == "Achieved";
            if let Some(p) = a["rarity"]["currentPercentage"].as_f64() { rarity.insert(aid.clone(), p as f32); }
            let desc = if got { s(a, "description") } else { Some(s(a, "lockedDescription")).filter(|x| !x.is_empty()).unwrap_or_else(|| s(a, "description")) };
            list.push(Trophy { id: aid, name: s(a, "name"), desc, hidden: a["isSecret"].as_bool().unwrap_or(false), icon: icon.clone(), icon_gray: icon, earned: got.then(|| unix(&s(&a["progression"], "timeUnlocked")).unwrap_or(0)), tier: None });
        }
        if !list.is_empty() {
            out.push(GameTrophies { game: format!("xbox:{id}"), appid: id, list, source: "xbox".into(), title: s(t, "name"), image: s(t, "displayImage"), rarity });
        }
    }
    Ok(out)
}

/// RetroAchievements of the games the user played recently (up to 50).
pub fn retro(user: &str, key: &str) -> Result<Vec<GameTrophies>, String> {
    let q = |x: &str| x.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-' || *c == '.').collect::<String>();
    let (u, k) = (q(user), q(key));
    let games = get(&format!("https://retroachievements.org/API/API_GetUserRecentlyPlayedGames.php?u={u}&y={k}&c=50"), None)?;
    let mut out = Vec::new();
    for g in games.as_array().into_iter().flatten().filter(|g| g["NumPossibleAchievements"].as_u64().unwrap_or(1) > 0) {
        let id = s(g, "GameID");
        if id.is_empty() { continue }
        let Ok(v) = get(&format!("https://retroachievements.org/API/API_GetGameInfoAndUserProgress.php?u={u}&y={k}&g={id}"), None) else { continue };
        let players = v["NumDistinctPlayers"].as_f64().or_else(|| s(&v, "NumDistinctPlayers").parse().ok()).unwrap_or(0.0);
        let mut list = Vec::new();
        let mut rarity = BTreeMap::new();
        let mut items: Vec<&Value> = v["Achievements"].as_object().map(|m| m.values().collect()).unwrap_or_default();
        items.sort_by_key(|a| a["DisplayOrder"].as_i64().unwrap_or(0));
        for a in items {
            let aid = s(a, "ID");
            let badge = s(a, "BadgeName");
            let when = Some(s(a, "DateEarnedHardcore")).filter(|x| !x.is_empty()).or_else(|| Some(s(a, "DateEarned")).filter(|x| !x.is_empty()));
            if players > 0.0 { if let Some(n) = a["NumAwarded"].as_f64() { rarity.insert(aid.clone(), (n / players * 100.0) as f32); } }
            list.push(Trophy {
                id: aid, name: s(a, "Title"), desc: s(a, "Description"), hidden: false,
                icon: format!("https://media.retroachievements.org/Badge/{badge}.png"),
                icon_gray: format!("https://media.retroachievements.org/Badge/{badge}_lock.png"),
                earned: when.map(|w| unix(&w).unwrap_or(0)),
                tier: None,
            });
        }
        let title = format!("{} ({})", s(&v, "Title"), s(&v, "ConsoleName"));
        if !list.is_empty() {
            out.push(GameTrophies { game: format!("retro:{id}"), appid: id, list, source: "retro".into(), title, image: format!("https://media.retroachievements.org{}", s(&v, "ImageIcon")), rarity });
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn dates_to_unix_time() {
        assert_eq!(unix("2000-01-01T00:00:00Z"), Some(946684800));
        assert_eq!(unix("2024-03-05T18:22:10.1234567Z"), Some(1709662930));
        assert_eq!(unix("2024-03-05 18:22:10"), Some(1709662930));
        assert_eq!(unix("0001-01-01T00:00:00Z"), None);
    }
}
