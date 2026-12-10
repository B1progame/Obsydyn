//! Game artwork from SteamGridDB: a square cover, a wide background (hero) and a logo.
//! Needs the person's own free API key (steamgriddb.com, Preferences, API).

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Serialize, Default)]
pub struct Art {
    pub tile: Option<String>,
    pub hero: Option<String>,
    pub logo: Option<String>,
}

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

pub fn sgdb(key: &str, title: &str, steam: Option<&str>) -> Result<Art, String> {
    let key = key.trim();
    if key.is_empty() { return Err("no key".into()) }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).build();
    let get = |path: &str| -> Result<Value, String> {
        agent
            .get(&format!("https://www.steamgriddb.com/api/v2{path}"))
            .set("Authorization", &format!("Bearer {key}"))
            .call()
            .map_err(|e| match e { ureq::Error::Status(401, _) => "the SteamGridDB key was not accepted".to_string(), e => e.to_string() })?
            .into_json::<Value>()
            .map_err(|e| e.to_string())
    };
    let by_steam = steam.filter(|s| s.chars().all(|c| c.is_ascii_digit())).and_then(|s| get(&format!("/games/steam/{s}")).ok()).and_then(|v| v["data"]["id"].as_u64());
    let id = match by_steam {
        Some(id) => id,
        None => get(&format!("/search/autocomplete/{}", enc(title)))?["data"][0]["id"].as_u64().ok_or("not found on SteamGridDB")?,
    };
    let first = |path: String| get(&path).ok().and_then(|v| v["data"][0]["url"].as_str().map(String::from));
    Ok(Art {
        tile: first(format!("/grids/game/{id}?dimensions=1024x1024,512x512")).or_else(|| first(format!("/grids/game/{id}"))),
        hero: first(format!("/heroes/game/{id}")),
        logo: first(format!("/logos/game/{id}")),
    })
}

/// Every picture SteamGridDB has for a game, to choose from: (full picture, small preview).
#[derive(Serialize, Default)]
pub struct Choices {
    pub tile: Vec<(String, String)>,
    pub hero: Vec<(String, String)>,
    pub logo: Vec<(String, String)>,
    pub icon: Vec<(String, String)>,
}

pub fn sgdb_choices(key: &str, title: &str, steam: Option<&str>) -> Result<Choices, String> {
    let key = key.trim();
    if key.is_empty() { return Err("no key".into()) }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).build();
    let get = |path: &str| -> Result<Value, String> {
        agent
            .get(&format!("https://www.steamgriddb.com/api/v2{path}"))
            .set("Authorization", &format!("Bearer {key}"))
            .call()
            .map_err(|e| match e { ureq::Error::Status(401, _) => "the SteamGridDB key was not accepted".to_string(), e => e.to_string() })?
            .into_json::<Value>()
            .map_err(|e| e.to_string())
    };
    let by_steam = steam.filter(|s| s.chars().all(|c| c.is_ascii_digit())).and_then(|s| get(&format!("/games/steam/{s}")).ok()).and_then(|v| v["data"]["id"].as_u64());
    let id = match by_steam {
        Some(id) => id,
        None => get(&format!("/search/autocomplete/{}", enc(title)))?["data"][0]["id"].as_u64().ok_or("not found on SteamGridDB")?,
    };
    let list = |path: String| -> Vec<(String, String)> {
        get(&path).ok().and_then(|v| v["data"].as_array().cloned()).unwrap_or_default().iter()
            .filter(|x| x["nsfw"].as_bool() != Some(true))
            .filter_map(|x| Some((x["url"].as_str()?.to_string(), x["thumb"].as_str().unwrap_or(x["url"].as_str()?).to_string())))
            .take(40).collect()
    };
    Ok(Choices {
        tile: list(format!("/grids/game/{id}?dimensions=600x900,1024x1024,512x512")),
        hero: list(format!("/heroes/game/{id}")),
        logo: list(format!("/logos/game/{id}")),
        icon: list(format!("/icons/game/{id}")),
    })
}

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// The Steam app id of a game with exactly this name, from Steam's public store search (no key).
/// Gives Steam's covers to Epic, GOG and Xbox games that are also sold on Steam.
pub fn steam_find(title: &str) -> Option<String> {
    let want = norm(title);
    if want.len() < 3 { return None }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).build();
    for cc in ["US", "DE"] {
        let v: Value = agent.get(&format!("https://store.steampowered.com/api/storesearch/?term={}&l=english&cc={cc}", enc(title))).call().ok()?.into_json().ok()?;
        if let Some(id) = v["items"].as_array().into_iter().flatten().find(|i| i["type"] == "app" && i["name"].as_str().map(norm).as_deref() == Some(want.as_str())).and_then(|i| i["id"].as_u64()) {
            return Some(id.to_string());
        }
    }
    None
}

#[cfg(test)]
mod tests {
    #[test]
    fn names_compare_without_marks_and_case() {
        assert_eq!(super::norm("Rocket League®"), super::norm("rocket league"));
        assert_ne!(super::norm("Portal"), super::norm("Portal 2"));
    }
}
