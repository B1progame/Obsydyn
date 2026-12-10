//! A game's own fan wiki (Fandom) or PCGamingWiki, read inside Obsydyn: find the wiki, open pages, search it.
//! Pages come back as the wiki's HTML; the interface keeps only text, headings, lists, tables and pictures.

use serde::Serialize;
use serde_json::Value;
use std::time::Duration;

#[derive(Serialize, Clone, Debug)]
pub struct Site {
    pub name: String,
    /// https://<name>.fandom.com
    pub base: String,
    pub icon: Option<String>,
}

#[derive(Serialize)]
pub struct Page {
    pub title: String,
    pub html: String,
    pub url: String,
}

fn agent() -> ureq::Agent { ureq::AgentBuilder::new().timeout(Duration::from_secs(12)).user_agent("Obsydyn").build() }

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn words(s: &str) -> Vec<String> {
    s.split(|c: char| !c.is_alphanumeric()).filter(|w| w.len() > 2 || (!w.is_empty() && w.chars().all(|c| c.is_ascii_digit()))).map(|w| w.to_lowercase())
        .filter(|w| !["the", "and", "edition", "remastered", "deluxe", "game", "recomp", "recompiled"].contains(&w.as_str())).collect()
}

/// PCGamingWiki: fixes, settings and controller support for PC games.
pub const PCGW: &str = "https://www.pcgamingwiki.com";

/// Only Fandom wikis and PCGamingWiki are opened, by their https address.
fn base_ok(base: &str) -> bool {
    base == PCGW || base.strip_prefix("https://").and_then(|h| h.strip_suffix(".fandom.com")).is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.'))
}

/// The best Fandom wiki for a game: Fandom's own community search, checked against the title.
pub fn find(title: &str) -> Result<Option<Site>, String> {
    let v: Value = agent().get(&format!("https://services.fandom.com/unified-search/community-search?query={}&lang=en&limit=8", enc(title)))
        .call().map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string())?;
    let want = words(title);
    let mut best: Option<(i64, Site)> = None;
    for r in v["results"].as_array().into_iter().flatten() {
        let name = r["name"].as_str().unwrap_or_default();
        let url = r["url"].as_str().unwrap_or_default().trim_end_matches('/').replace("http://", "https://");
        if !base_ok(&url) { continue }
        let have = words(&format!("{name} {url}"));
        let hits = want.iter().filter(|w| have.iter().any(|h| h == *w || h.contains(w.as_str()))).count() as i64;
        if hits == 0 { continue }
        let size = r["pageCount"].as_i64().unwrap_or(0);
        let squash = |x: &str| x.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect::<String>();
        let sub = url.trim_start_matches("https://").trim_end_matches(".fandom.com");
        // the wiki named after the game wins; side wikis (esports, mods, fan stories) lose
        let exact = squash(name) == squash(&format!("{title} wiki")) || squash(sub) == squash(title);
        let side = ["esports", "mods", "fanon", "fanfiction", "roleplay", "ideas", "fan", "rp", "creative", "concepts"].iter().any(|w| have.iter().any(|h| h == w));
        let score = hits * 1000 + if exact { 800 } else { 0 } - if side { 900 } else { 0 } + (size.max(1) as f64).log10() as i64 * 60;
        if best.as_ref().map_or(true, |(s, _)| score > *s) {
            best = Some((score, Site { name: name.into(), base: url, icon: r["thumbnail"].as_str().map(String::from) }));
        }
    }
    Ok(best.map(|(_, s)| s))
}

fn api(base: &str, query: &str) -> Result<Value, String> {
    if !base_ok(base) { return Err("not a Fandom wiki".into()) }
    let api = if base == PCGW { format!("{PCGW}/w/api.php") } else { format!("{base}/api.php") };
    agent().get(&format!("{api}?{query}&format=json")).call().map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string())
}

/// A page of the wiki. Without a title: the page about the game, else the wiki's main page.
pub fn page(base: &str, title: Option<&str>, game: &str) -> Result<Page, String> {
    let title = match title {
        Some(t) => t.to_string(),
        None => {
            let hit = search(base, game)?.into_iter().next();
            match hit {
                Some(h) if words(&h).iter().any(|w| words(game).contains(w)) => h,
                _ => api(base, "action=query&meta=siteinfo")?["query"]["general"]["mainpage"].as_str().unwrap_or("Main Page").to_string(),
            }
        }
    };
    let v = api(base, &format!("action=parse&page={}&prop=text%7Cdisplaytitle&redirects=1&disableeditsection=1", enc(&title)))?;
    if let Some(e) = v["error"]["info"].as_str() { return Err(e.into()) }
    let t = v["parse"]["title"].as_str().unwrap_or(&title).to_string();
    Ok(Page { url: format!("{base}/wiki/{}", enc(&t.replace(' ', "_"))), title: t, html: v["parse"]["text"]["*"].as_str().unwrap_or_default().into() })
}

/// Page titles matching a search.
pub fn search(base: &str, q: &str) -> Result<Vec<String>, String> {
    let v = api(base, &format!("action=opensearch&search={}&limit=12&namespace=0", enc(q)))?;
    Ok(v[1].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_fandom_addresses_are_used() {
        assert!(base_ok("https://bloons.fandom.com"));
        assert!(base_ok("https://vtol-vr.fandom.com"));
        assert!(!base_ok("https://evil.example.com"));
        assert!(!base_ok("https://x.fandom.com.evil.com"));
        assert!(!base_ok("http://bloons.fandom.com"));
    }

    #[test]
    fn titles_are_compared_by_their_real_words() {
        assert_eq!(words("Bloons TD 6"), ["bloons", "6"]);
        assert_eq!(words("The Legend of Zelda: Recompiled"), ["legend", "zelda"]);
    }

    #[test]
    #[ignore = "uses the network"]
    fn finds_real_wikis() {
        for t in ["Bloons TD 6", "Among Us", "VTOL VR", "Forza Horizon 5", "Cities: Skylines", "Zelda 64: Recompiled", "Fortnite"] {
            let s = find(t).unwrap();
            let p = s.as_ref().map(|s| page(&s.base, None, t).map(|p| (p.title, p.html.len())));
            println!("{t} -> {:?} -> {:?}", s.map(|s| s.base), p);
        }
        println!("{:?}", crate::free::store_search("cyberpunk", "de").unwrap().iter().map(|i| (&i.title, &i.price, &i.tag)).collect::<Vec<_>>());
        let d = crate::free::store_details("1091500", "de").unwrap();
        println!("{} | {:?} | {} shots | trailer {}", &d.about[..60.min(d.about.len())], d.genres, d.shots.len(), d.trailer.is_some());
    }
}
