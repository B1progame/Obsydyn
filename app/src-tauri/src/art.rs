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

/// A cover from the web for games neither SteamGridDB nor Steam know: the box art from the game's
/// Wikipedia article. Only an article about a game whose name matches counts.
pub fn web_art(title: &str) -> Option<String> {
    let want = norm(title);
    if want.len() < 3 { return None }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).user_agent("Obsydyn/0.2 (game launcher)").build();
    let url = format!(
        "https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrsearch={}&gsrlimit=6&prop=pageprops%7Cdescription&ppprop=page_image%7Cpage_image_free",
        enc(&format!("{title} video game"))
    );
    let v: Value = agent.get(&url).call().ok()?.into_json().ok()?;
    let mut pages: Vec<&Value> = v["query"]["pages"].as_array()?.iter().collect();
    pages.sort_by_key(|p| p["index"].as_i64().unwrap_or(99));
    let file = pages.into_iter().find_map(|p| cover_of(p, &want))?;
    // the article names its picture; the file's address comes from a second question
    let v: Value = agent.get(&format!("https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&prop=imageinfo&iiprop=url&titles={}", enc(&format!("File:{file}")))).call().ok()?.into_json().ok()?;
    v["query"]["pages"][0]["imageinfo"][0]["url"].as_str().map(|u| u.split('?').next().unwrap_or(u).to_string())
}

fn cover_of(p: &Value, want: &str) -> Option<String> {
    let name = p["title"].as_str()?;
    let name = norm(name.split(" (").next().unwrap_or(name));
    let desc = p["description"].as_str().unwrap_or_default().to_lowercase();
    if name != want || !desc.contains("game") { return None }
    let src = p["pageprops"]["page_image"].as_str().or(p["pageprops"]["page_image_free"].as_str())?;
    let lower = src.to_lowercase();
    (lower.ends_with(".jpg") || lower.ends_with(".jpeg") || lower.ends_with(".png") || lower.ends_with(".webp")).then(|| src.to_string())
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_web_cover_needs_a_game_article_with_the_same_name() {
        let page = |t: &str, d: &str, src: &str| serde_json::json!({ "title": t, "description": d, "pageprops": { "page_image": src } });
        let want = super::norm("Celeste");
        assert_eq!(super::cover_of(&page("Celeste (video game)", "2018 video game", "c.jpg"), &want).as_deref(), Some("c.jpg"));
        assert!(super::cover_of(&page("Celeste", "Mineral", "m.jpg"), &want).is_none());
        assert!(super::cover_of(&page("Celeste 2", "video game", "c2.jpg"), &want).is_none());
        assert!(super::cover_of(&page("Celeste (video game)", "video game", "logo.svg"), &want).is_none());
    }

    #[test]
    #[ignore]
    fn finds_a_cover_on_the_web() {
        println!("{:?}", super::web_art("Hollow Knight"));
        println!("{:?}", super::web_art("Super Mario Bros. Wonder"));
    }

    #[test]
    fn names_compare_without_marks_and_case() {
        assert_eq!(super::norm("Rocket League®"), super::norm("rocket league"));
        assert_ne!(super::norm("Portal"), super::norm("Portal 2"));
    }
}
