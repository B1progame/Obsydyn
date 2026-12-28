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
        None => pick_hit(title, &get(&format!("/search/autocomplete/{}", enc(title)))?["data"]).ok_or("not found on SteamGridDB")?,
    };
    let first = |path: String| get(&path).ok().and_then(|v| v["data"][0]["url"].as_str().map(String::from));
    Ok(Art {
        tile: first(format!("/grids/game/{id}?dimensions=1024x1024,512x512")).or_else(|| first(format!("/grids/game/{id}"))),
        hero: first(format!("/heroes/game/{id}")),
        logo: first(format!("/logos/game/{id}")),
    })
}

/// The hit whose name fits the title. The search always answers with something, and taking the first hit blindly gave
/// "Sub Folder Game" the cover of "Sub Rosa": no picture is better than the one of another game.
fn pick_hit(title: &str, hits: &Value) -> Option<u64> {
    let words = |t: &str| -> Vec<String> { t.to_lowercase().replace(['\'', '’', '™', '®', '©'], "").split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty() && !["edition", "remastered", "definitive", "goty", "deluxe", "complete", "enhanced", "ultimate"].contains(w)).map(String::from).collect() };
    let want = words(title);
    let score = |name: &str| -> u32 {
        let have = words(name);
        if want.is_empty() || have.is_empty() { return 0 }
        let (a, b) = (want.concat(), have.concat());
        if a == b { return 100 }
        let (short, long) = if want.len() <= have.len() { (&want, &have) } else { (&have, &want) };
        if short.iter().all(|w| long.contains(w)) { return 80 }
        // small differences in spelling: pairs of letters both names share
        let pairs = |t: &str| -> Vec<(char, char)> { t.chars().zip(t.chars().skip(1)).collect() };
        let (x, mut y) = (pairs(&a), pairs(&b));
        let all = x.len() + y.len();
        if all == 0 { return 0 }
        let same = x.iter().filter(|p| y.iter().position(|q| q == *p).map(|i| y.swap_remove(i)).is_some()).count();
        (200 * same / all) as u32
    };
    let mut best: Option<(u32, u64)> = None;
    for h in hits.as_array()? {
        let (Some(id), Some(name)) = (h["id"].as_u64(), h["name"].as_str()) else { continue };
        let n = score(name);
        if n >= 65 && best.is_none_or(|(b, _)| n > b) { best = Some((n, id)) }
    }
    best.map(|(_, id)| id)
}

#[cfg(test)]
mod pick_tests {
    use super::pick_hit;
    use serde_json::json;

    #[test]
    fn only_a_fitting_name_gets_a_cover_by_itself() {
        let hits = |names: &[&str]| json!(names.iter().enumerate().map(|(i, n)| json!({ "id": i + 1, "name": n })).collect::<Vec<_>>());
        assert_eq!(pick_hit("Sub Folder Game", &hits(&["Sub Rosa", "Subnautica"])), None);
        assert_eq!(pick_hit("Hades", &hits(&["Hades II", "Hades"])), Some(2));
        assert_eq!(pick_hit("LEGO Indiana Jones 2", &hits(&["LEGO® Indiana Jones™ 2: The Adventure Continues"])), Some(1));
        assert_eq!(pick_hit("Marvels Spider-Man Miles Morales", &hits(&["Marvel's Spider-Man: Miles Morales"])), Some(1));
        assert_eq!(pick_hit("Totaly Accurate Battle Simulator", &hits(&["Totally Accurate Battle Simulator"])), Some(1));
        assert_eq!(pick_hit("原神", &hits(&["原神"])), Some(1));
        assert_eq!(pick_hit("kerbal space program", &hits(&["Kerbal Space Program 2", "Kerbal Space Program"])), Some(2));
        assert_eq!(pick_hit("Hades Definitive Edition", &hits(&["Hades II", "Hades"])), Some(2));
        assert_eq!(pick_hit("Anything", &json!(null)), None);
    }
}

/// Every picture SteamGridDB has for a game, to choose from: (full picture, small preview).
#[derive(Serialize, Default)]
pub struct Choices {
    pub tile: Vec<(String, String)>,
    pub hero: Vec<(String, String)>,
    pub logo: Vec<(String, String)>,
    pub icon: Vec<(String, String)>,
}

fn sgdb_agent_get(agent: &ureq::Agent, key: &str, path: &str) -> Result<Value, String> {
    agent
        .get(&format!("https://www.steamgriddb.com/api/v2{path}"))
        .set("Authorization", &format!("Bearer {key}"))
        .call()
        .map_err(|e| match e { ureq::Error::Status(401, _) => "the SteamGridDB key was not accepted".to_string(), e => e.to_string() })?
        .into_json::<Value>()
        .map_err(|e| e.to_string())
}

/// Every picture of one SteamGridDB game (its id is known).
fn choices_of(agent: &ureq::Agent, key: &str, id: u64) -> Choices {
    let list = |path: String| -> Vec<(String, String)> {
        sgdb_agent_get(agent, key, &path).ok().and_then(|v| v["data"].as_array().cloned()).unwrap_or_default().iter()
            .filter(|x| x["nsfw"].as_bool() != Some(true))
            .filter_map(|x| Some((x["url"].as_str()?.to_string(), x["thumb"].as_str().unwrap_or(x["url"].as_str()?).to_string())))
            .take(40).collect()
    };
    Choices {
        tile: list(format!("/grids/game/{id}?dimensions=600x900,1024x1024,512x512")),
        hero: list(format!("/heroes/game/{id}")),
        logo: list(format!("/logos/game/{id}")),
        icon: list(format!("/icons/game/{id}")),
    }
}

pub fn sgdb_choices(key: &str, title: &str, steam: Option<&str>) -> Result<Choices, String> {
    let key = key.trim();
    if key.is_empty() { return Err("no key".into()) }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).build();
    let by_steam = steam.filter(|s| s.chars().all(|c| c.is_ascii_digit())).and_then(|s| sgdb_agent_get(&agent, key, &format!("/games/steam/{s}")).ok()).and_then(|v| v["data"]["id"].as_u64());
    let id = match by_steam {
        Some(id) => id,
        None => {
            let hits = sgdb_agent_get(&agent, key, &format!("/search/autocomplete/{}", enc(title)))?;
            pick_hit(title, &hits["data"]).ok_or("not found on SteamGridDB")?
        }
    };
    Ok(choices_of(&agent, key, id))
}

/// `sgdb_choices` for a SteamGridDB game the person picked from the list.
pub fn sgdb_choices_id(key: &str, id: u64) -> Result<Choices, String> {
    let key = key.trim();
    if key.is_empty() { return Err("no key".into()) }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).build();
    Ok(choices_of(&agent, key, id))
}

/// A SteamGridDB game for the person to pick: id, name, release year, a small cover.
#[derive(Serialize)]
pub struct SgdbGame { pub id: u64, pub name: String, pub year: Option<u32>, pub thumb: Option<String> }

/// The games SteamGridDB finds for a name, with a small cover each, for "which one is it?".
pub fn sgdb_games(key: &str, term: &str) -> Vec<SgdbGame> {
    let hits = sgdb_search(key, term);
    let handles: Vec<_> = hits.into_iter().take(6).map(|(id, name, year)| { let key = key.to_string(); std::thread::spawn(move || SgdbGame { id, name, year, thumb: sgdb_thumb(&key, id) }) }).collect();
    handles.into_iter().filter_map(|h| h.join().ok()).collect()
}

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// Whether a Steam page is this game: a game (no DLC, demo or soundtrack) with exactly this name, and, when the
/// developer or publisher is known, one of the page's. No page is better than the page of another game.
fn page_fits(data: &Value, want: &str, developer: &str) -> bool {
    if data["type"].as_str() != Some("game") || data["name"].as_str().map(norm).as_deref() != Some(want) { return false }
    let known: Vec<String> = developer.split([',', ';']).map(norm).filter(|d| d.len() >= 3).collect();
    if known.is_empty() { return true }
    let theirs: Vec<String> = ["developers", "publishers"].iter().flat_map(|k| data[*k].as_array().into_iter().flatten()).filter_map(|x| x.as_str().map(norm)).filter(|x| !x.is_empty()).collect();
    theirs.is_empty() || theirs.iter().any(|t| known.iter().any(|k| t.contains(k.as_str()) || k.contains(t.as_str())))
}

/// The Steam ids Wikidata holds for the entries named exactly like the game.
fn wikidata_appids(entities: &Value, want: &str) -> Vec<u64> {
    entities["entities"].as_object().into_iter().flatten().filter(|(_, e)| {
        let label = e["labels"]["en"]["value"].as_str().map(norm);
        label.as_deref() == Some(want) || e["aliases"]["en"].as_array().into_iter().flatten().any(|a| a["value"].as_str().map(norm).as_deref() == Some(want))
    }).flat_map(|(_, e)| e["claims"]["P1733"].as_array().into_iter().flatten())
        .filter_map(|c| c["mainsnak"]["datavalue"]["value"].as_str().and_then(|v| v.parse().ok())).collect()
}

/// The Steam app id of this game, for games from other stores: from Steam's public store search, and for games
/// Steam no longer sells (the search leaves those out, Rocket League for one) from Wikidata. Either way the Steam
/// page itself must carry the same name. `Ok(None)` is a clean "not on Steam"; `Err` means the look failed.
pub fn steam_find(title: &str, developer: &str) -> Result<Option<String>, String> {
    let want = norm(title);
    if want.len() < 3 { return Ok(None) }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).user_agent("Obsydyn/0.2 (game launcher)").build();
    let get = |url: String| -> Result<Value, String> { agent.get(&url).call().map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string()) };
    let fits = |id: u64| -> Result<bool, String> {
        let v = get(format!("https://store.steampowered.com/api/appdetails?appids={id}&l=english"))?;
        Ok(page_fits(&v[id.to_string().as_str()]["data"], &want, developer))
    };
    let plain: String = title.replace(['™', '®', '©'], "");
    let term = enc(plain.trim());
    for cc in ["US", "DE"] {
        let v = get(format!("https://store.steampowered.com/api/storesearch/?term={term}&l=english&cc={cc}"))?;
        for id in v["items"].as_array().into_iter().flatten().filter(|i| i["type"] == "app" && i["name"].as_str().map(norm).as_deref() == Some(want.as_str())).filter_map(|i| i["id"].as_u64()).take(3) {
            if fits(id)? { return Ok(Some(id.to_string())) }
        }
    }
    let found = get(format!("https://www.wikidata.org/w/api.php?action=wbsearchentities&search={term}&language=en&type=item&limit=7&format=json"))?;
    let ids: Vec<&str> = found["search"].as_array().into_iter().flatten().filter_map(|x| x["id"].as_str()).collect();
    if ids.is_empty() { return Ok(None) }
    let entities = get(format!("https://www.wikidata.org/w/api.php?action=wbgetentities&ids={}&props=claims%7Clabels%7Caliases&languages=en&format=json", ids.join("%7C")))?;
    for id in wikidata_appids(&entities, &want).into_iter().take(3) {
        if fits(id)? { return Ok(Some(id.to_string())) }
    }
    Ok(None)
}

#[cfg(test)]
mod find_tests {
    use super::{norm, page_fits, wikidata_appids};
    use serde_json::json;

    #[test]
    fn a_steam_page_counts_only_when_it_is_the_same_game() {
        let page = json!({ "type": "game", "name": "Rocket League®", "developers": ["Psyonix LLC"], "publishers": ["Psyonix LLC"] });
        let want = norm("Rocket League");
        assert!(page_fits(&page, &want, "") && page_fits(&page, &want, "Psyonix"));
        assert!(!page_fits(&page, &want, "Someone Else Games"), "another maker's game of the same name");
        assert!(!page_fits(&page, &norm("Rocket League Sideswipe"), ""));
        assert!(!page_fits(&json!({ "type": "dlc", "name": "Rocket League" }), &want, ""));
        assert!(!page_fits(&json!(null), &want, ""));
    }

    #[test]
    fn wikidata_gives_the_id_of_the_exact_name_only() {
        let e = json!({ "entities": {
            "Q1": { "labels": { "en": { "value": "Rocket League" } }, "claims": { "P1733": [{ "mainsnak": { "datavalue": { "value": "252950" } } }] } },
            "Q2": { "labels": { "en": { "value": "Rocket League Sideswipe" } }, "claims": { "P1733": [{ "mainsnak": { "datavalue": { "value": "1" } } }] } },
        } });
        assert_eq!(wikidata_appids(&e, &norm("Rocket League")), vec![252950]);
        assert!(wikidata_appids(&json!(null), "x").is_empty());
    }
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

const UA: &str = concat!("Obsydyn/", env!("CARGO_PKG_VERSION"), " (game launcher)");

/// Steam's store search for a name: (app id, name), games only (no key). Only the name is sent.
pub fn steam_search(term: &str) -> Vec<(u32, String)> {
    let t = term.trim();
    if t.len() < 2 { return vec![] }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).user_agent(UA).build();
    let Ok(res) = agent.get(&format!("https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US", enc(t))).call() else { return vec![] };
    let v: Value = res.into_json().unwrap_or_default();
    v["items"].as_array().into_iter().flatten().filter(|i| i["type"] == "app").filter_map(|i| Some((i["id"].as_u64()? as u32, i["name"].as_str()?.to_string()))).take(8).collect()
}

/// SteamGridDB's name search with the person's own key: (game id, name, release year).
pub fn sgdb_search(key: &str, term: &str) -> Vec<(u64, String, Option<u32>)> {
    let key = key.trim();
    if key.is_empty() || term.trim().len() < 2 { return vec![] }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).build();
    let Ok(res) = agent.get(&format!("https://www.steamgriddb.com/api/v2/search/autocomplete/{}", enc(term.trim()))).set("Authorization", &format!("Bearer {key}")).call() else { return vec![] };
    let v: Value = res.into_json().unwrap_or_default();
    v["data"].as_array().into_iter().flatten().filter_map(|g| Some((g["id"].as_u64()?, g["name"].as_str()?.to_string(), g["release_date"].as_i64().map(|t| (1970 + t / 31_556_952) as u32)))).take(8).collect()
}

/// The first cover SteamGridDB has for one of its games (a small preview, for the choice list).
pub fn sgdb_thumb(key: &str, id: u64) -> Option<String> {
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).build();
    let v: Value = agent.get(&format!("https://www.steamgriddb.com/api/v2/grids/game/{id}?dimensions=600x900")).set("Authorization", &format!("Bearer {}", key.trim())).call().ok()?.into_json().ok()?;
    v["data"].as_array()?.iter().find(|x| x["nsfw"].as_bool() != Some(true)).and_then(|x| x["thumb"].as_str().or(x["url"].as_str())).map(String::from)
}

/// `sgdb`, for a SteamGridDB game id already known (picked in "Which game is this?").
pub fn sgdb_by_id(key: &str, id: u64) -> Result<Art, String> {
    let key = key.trim();
    if key.is_empty() { return Err("no key".into()) }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).build();
    let get = |path: &str| -> Option<String> {
        let v: Value = agent.get(&format!("https://www.steamgriddb.com/api/v2{path}")).set("Authorization", &format!("Bearer {key}")).call().ok()?.into_json().ok()?;
        v["data"].as_array()?.iter().find(|x| x["nsfw"].as_bool() != Some(true)).and_then(|x| x["url"].as_str()).map(String::from)
    };
    Ok(Art { tile: get(&format!("/grids/game/{id}?dimensions=600x900,1024x1024,512x512")).or_else(|| get(&format!("/grids/game/{id}"))), hero: get(&format!("/heroes/game/{id}")), logo: get(&format!("/logos/game/{id}")) })
}

/// A picture found on the open web: full picture, small preview, title, where it came from.
#[derive(Serialize)]
pub struct WebPic { pub url: String, pub thumb: String, pub title: String, pub from: &'static str }

/// Free pictures for a search, from Openverse and Wikimedia Commons: both are documented, key-free
/// picture search services. (Google, Bing and DuckDuckGo give a program no results without a browser:
/// that search is done in Obsydyn's own browser window, and the picture is pasted back.)
pub fn web_images(query: &str) -> Vec<WebPic> {
    let q = query.trim();
    if q.len() < 2 { return vec![] }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(10)).user_agent(UA).build();
    let mut out: Vec<WebPic> = Vec::new();
    if let Some(v) = agent.get(&format!("https://api.openverse.org/v1/images/?q={}&page_size=20", enc(q))).call().ok().and_then(|r| r.into_json::<Value>().ok()) {
        for x in v["results"].as_array().into_iter().flatten() {
            let (Some(url), Some(thumb)) = (x["url"].as_str(), x["thumbnail"].as_str()) else { continue };
            if url.starts_with("https://") { out.push(WebPic { url: url.into(), thumb: thumb.into(), title: x["title"].as_str().unwrap_or("").chars().take(80).collect(), from: "Openverse" }) }
        }
    }
    if let Some(v) = agent.get(&format!("https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch={}&prop=imageinfo&iiprop=url%7Cmime&iiurlwidth=320", enc(q))).call().ok().and_then(|r| r.into_json::<Value>().ok()) {
        for p in v["query"]["pages"].as_array().into_iter().flatten() {
            let i = &p["imageinfo"][0];
            if !matches!(i["mime"].as_str(), Some("image/jpeg" | "image/png" | "image/webp")) { continue }
            if let (Some(url), Some(thumb)) = (i["url"].as_str(), i["thumburl"].as_str()) { out.push(WebPic { url: url.into(), thumb: thumb.into(), title: p["title"].as_str().unwrap_or("").trim_start_matches("File:").chars().take(80).collect(), from: "Wikimedia Commons" }) }
        }
    }
    out
}

fn public_ip(ip: std::net::IpAddr) -> bool {
    use std::net::IpAddr::*;
    match ip {
        V4(a) => { let o = a.octets(); !(a.is_private() || a.is_loopback() || a.is_link_local() || a.is_broadcast() || a.is_unspecified() || a.is_documentation() || o[0] == 0 || (o[0] == 100 && (o[1] & 0xc0) == 64) || o[0] >= 224) }
        V6(a) => !(a.is_loopback() || a.is_unspecified() || (a.segments()[0] & 0xfe00) == 0xfc00 || (a.segments()[0] & 0xffc0) == 0xfe80 || a.to_ipv4_mapped().is_some_and(|v| !public_ip(V4(v)))),
    }
}

/// Looks a host up and keeps public addresses only, so a link can never point Obsydyn at this PC or the home network.
struct PublicOnly;
impl ureq::Resolver for PublicOnly {
    fn resolve(&self, netloc: &str) -> std::io::Result<Vec<std::net::SocketAddr>> {
        use std::net::ToSocketAddrs;
        let v: Vec<_> = netloc.to_socket_addrs()?.filter(|a| public_ip(a.ip())).collect();
        if v.is_empty() { Err(std::io::Error::other("that address is not on the internet")) } else { Ok(v) }
    }
}

/// A picture from any https address (a search result, a pasted link) as a data URL. https only, the
/// standard port, no address of this PC or network, redirects checked the same way, 12 MB at most, and the
/// bytes must really be a picture.
pub fn fetch_any(url: &str) -> Result<String, String> {
    use base64::Engine;
    use std::io::Read;
    let agent = ureq::AgentBuilder::new().redirects(0).resolver(PublicOnly).timeout(Duration::from_secs(15)).user_agent(UA).build();
    let mut cur = url.trim().to_string();
    for _ in 0..5 {
        let rest = cur.strip_prefix("https://").ok_or("only https links work")?;
        let host = rest.split(['/', '?', '#']).next().unwrap_or("");
        if host.is_empty() || host.contains('@') || host.contains(':') || host.contains('[') || host.contains('\\') || host.parse::<std::net::IpAddr>().is_ok() || host.eq_ignore_ascii_case("localhost") { return Err("that link is not a public picture address".into()) }
        let res = match agent.get(&cur).call() { Ok(r) => r, Err(ureq::Error::Status(c, r)) if (300..400).contains(&c) => r, Err(e) => return Err(e.to_string()) };
        if (300..400).contains(&res.status()) {
            let loc = res.header("location").ok_or("redirect without a place")?.to_string();
            cur = if loc.starts_with('/') && !loc.starts_with("//") { format!("https://{host}{loc}") } else { loc };
            continue;
        }
        let mut bytes = Vec::new();
        res.into_reader().take(12 * 1024 * 1024 + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        if bytes.len() > 12 * 1024 * 1024 { return Err("the picture is too large".into()) }
        let kind = crate::artimg::sniff(&bytes).ok_or("that link is not a picture")?;
        return Ok(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)));
    }
    Err("too many redirects".into())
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
    fn a_pasted_link_can_never_reach_this_pc_or_the_home_network() {
        for u in ["http://example.com/a.jpg", "https://127.0.0.1/a.jpg", "https://localhost/a.jpg", "https://192.168.1.1/a.jpg", "https://[::1]/a.jpg", "https://user@example.com/a.jpg", "https://example.com:8080/a.jpg", "file:///C:/a.jpg", "data:image/png;base64,AAAA", "ftp://example.com/a.jpg", ""] {
            assert!(super::fetch_any(u).is_err(), "{u}");
        }
        use std::net::IpAddr;
        for ip in ["10.0.0.1", "172.16.5.5", "192.168.0.10", "127.0.0.1", "169.254.1.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fe80::1", "fd00::1", "::ffff:192.168.0.1"] { assert!(!super::public_ip(ip.parse::<IpAddr>().unwrap()), "{ip}") }
        for ip in ["8.8.8.8", "93.184.216.34", "2606:4700:4700::1111"] { assert!(super::public_ip(ip.parse::<IpAddr>().unwrap()), "{ip}") }
    }

    /// Needs the internet: `cargo test -p obsydyn-app live_web_images -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_web_images() {
        let v = super::web_images("Hollow Knight");
        println!("{} pictures, first: {:?}", v.len(), v.first().map(|p| (&p.title, &p.url)));
        assert!(!v.is_empty());
        let d = super::fetch_any("https://cdn.cloudflare.steamstatic.com/steam/apps/526870/library_600x900_2x.jpg").unwrap();
        assert!(d.starts_with("data:image/"));
    }

    #[test]
    fn names_compare_without_marks_and_case() {
        assert_eq!(super::norm("Rocket League®"), super::norm("rocket league"));
        assert_ne!(super::norm("Portal"), super::norm("Portal 2"));
    }
}
