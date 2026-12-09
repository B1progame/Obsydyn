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
