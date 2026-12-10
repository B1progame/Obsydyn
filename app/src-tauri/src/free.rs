//! Free games from Epic (weekly giveaways) and Steam (free to keep or play right now).
use serde::Serialize;
use serde_json::Value;

#[derive(Serialize, Clone)]
pub struct FreeGame {
    pub id: String,
    pub title: String,
    pub sub: String,
    pub store: String,
    pub img: String,
    pub url: String,
    /// "now" for claimable today, "soon" for announced
    pub when: String,
}

fn get(url: &str) -> Result<Value, String> {
    ureq::get(url)
        .timeout(std::time::Duration::from_secs(12))
        .call()
        .map_err(|e| e.to_string())?
        .into_json::<Value>()
        .map_err(|e| e.to_string())
}

fn day(iso: &str) -> String {
    iso.get(..10).unwrap_or(iso).to_string()
}

pub fn epic() -> Result<Vec<FreeGame>, String> {
    let j = get("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=DE&allowCountries=DE")?;
    let els = j["data"]["Catalog"]["searchStore"]["elements"].as_array().ok_or("unexpected Epic reply")?;
    let mut out = vec![];
    for e in els {
        let free = |key: &str| -> Option<(String, String)> {
            for g in e["promotions"][key].as_array()? {
                for o in g["promotionalOffers"].as_array()? {
                    if o["discountSetting"]["discountPercentage"].as_i64() == Some(0) {
                        return Some((o["startDate"].as_str()?.into(), o["endDate"].as_str()?.into()));
                    }
                }
            }
            None
        };
        let (when, sub) = if let Some((_, end)) = free("promotionalOffers") {
            ("now", format!("Free until {}", day(&end)))
        } else if let Some((start, _)) = free("upcomingPromotionalOffers") {
            ("soon", format!("Free from {}", day(&start)))
        } else {
            continue;
        };
        let slug = e["productSlug"].as_str().or_else(|| e["offerMappings"][0]["pageSlug"].as_str()).or_else(|| e["catalogNs"]["mappings"][0]["pageSlug"].as_str()).unwrap_or("").trim_end_matches("/home");
        let img = e["keyImages"].as_array().and_then(|k| {
            k.iter().find(|i| i["type"] == "OfferImageWide").or_else(|| k.iter().find(|i| i["type"] == "Thumbnail")).and_then(|i| i["url"].as_str())
        });
        out.push(FreeGame {
            id: format!("epic:{}", e["id"].as_str().unwrap_or("")),
            title: e["title"].as_str().unwrap_or("").into(),
            sub,
            store: "Epic".into(),
            img: img.unwrap_or("").into(),
            url: if slug.is_empty() { "https://store.epicgames.com/free-games".into() } else { format!("https://store.epicgames.com/en-US/p/{slug}") },
            when: when.into(),
        });
    }
    Ok(out)
}

pub fn steam() -> Result<Vec<FreeGame>, String> {
    let j = get("https://store.steampowered.com/api/featuredcategories?cc=de&l=english")?;
    let mut out: Vec<FreeGame> = vec![];
    for cat in ["specials", "top_sellers", "new_releases"] {
        for it in j[cat]["items"].as_array().into_iter().flatten() {
            if it["final_price"].as_i64() != Some(0) || it["type"].as_i64().unwrap_or(0) != 0 {
                continue;
            }
            let id = it["id"].as_i64().unwrap_or(0);
            if id == 0 || out.iter().any(|g| g.id == format!("steam:{id}")) {
                continue;
            }
            let keep = it["discount_percent"].as_i64() == Some(100);
            out.push(FreeGame {
                id: format!("steam:{id}"),
                title: it["name"].as_str().unwrap_or("").into(),
                sub: if keep { "Free to keep for now".into() } else { "Free to play".into() },
                store: "Steam".into(),
                img: it["header_image"].as_str().or_else(|| it["large_capsule_image"].as_str()).unwrap_or("").into(),
                url: format!("https://store.steampowered.com/app/{id}"),
                when: "now".into(),
            });
        }
    }
    Ok(out)
}

/// Open a store page in the system browser. Only the known stores are allowed.
pub fn open_url(url: &str) -> Result<(), String> {
    let pack = url.strip_prefix("modrinth://modpack/").map_or(false, |s| !s.is_empty() && s.len() < 80 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
    let ok = pack || ["https://store.epicgames.com/", "https://store.steampowered.com/", "https://www.gog.com/", "https://www.youtube.com/results?", "https://en.wikipedia.org/w/index.php?", "https://www.pcgamingwiki.com/w/index.php?", "https://www.steamgriddb.com/profile/preferences/api", "https://store.steampowered.com/about/", "https://heroicgameslauncher.com/", "https://ubisoftconnect.com/", "https://www.gog.com/galaxy", "https://recomplauncher.com/", "https://modrinth.com/", "https://www.youtube.com/tv", "https://www.twitch.tv/", "https://www.netflix.com/", "https://www.disneyplus.com/", "https://open.spotify.com/", "https://kodi.tv/download/", "https://ko-fi.com/", "https://www.curseforge.com/download/app", "https://www.lunarclient.com/download", "https://prismlauncher.org/download/", "https://flathub.org/apps/", "https://github.com/BedrockLauncher/BedrockLauncher/releases", "https://store.epicgames.com/download"].iter().any(|p| url.starts_with(p));
    if !ok {
        return Err("not an allowed address".into());
    }
    #[cfg(windows)]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// A real store item for the Store tab: Steam's own featured lists, prices in the person's currency.
#[derive(Serialize, Clone)]
pub struct StoreItem {
    pub id: String,
    pub title: String,
    pub sub: String,
    pub store: String,
    pub img: String,
    /// wide background for the featured banner
    pub hero: String,
    pub url: String,
    pub price: String,
    pub was: String,
    pub tag: String,
}

#[derive(Serialize, Clone)]
pub struct StoreSection {
    pub name: String,
    pub items: Vec<StoreItem>,
}

fn money(cents: i64, cur: &str) -> String {
    if cents == 0 { return "Free".into() }
    let v = format!("{},{:02}", cents / 100, cents % 100);
    match cur { "EUR" => format!("{v} €"), "USD" => format!("${}", v.replace(',', ".")), "GBP" => format!("£{}", v.replace(',', ".")), c => format!("{v} {c}") }
}

/// A game's trailer from its Steam store page, for the moving background: a plain video file when
/// Steam still has one, otherwise its HLS stream. The highlighted trailer first.
pub fn steam_trailer(appid: &str) -> Result<Option<String>, String> {
    if !appid.chars().all(|c| c.is_ascii_digit()) || appid.is_empty() { return Ok(None) }
    let v = get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}"))?;
    Ok(pick_trailer(&v[appid]["data"]["movies"]))
}

fn pick_trailer(movies: &Value) -> Option<String> {
    let mut list: Vec<&Value> = movies.as_array()?.iter().collect();
    list.sort_by_key(|m| !m["highlight"].as_bool().unwrap_or(false));
    let m = list.first()?;
    ["mp4", "webm"].iter().find_map(|k| m[k]["max"].as_str().or(m[k]["480"].as_str())).or(m["hls_h264"].as_str()).map(|u| u.replace("http://", "https://"))
}

/// Steam's specials, top sellers, new releases and coming soon, as shown on its front page.
pub fn store_feed(cc: &str) -> Result<Vec<StoreSection>, String> {
    let cc: String = cc.chars().filter(|c| c.is_ascii_alphabetic()).take(2).collect();
    let j = get(&format!("https://store.steampowered.com/api/featuredcategories?cc={}&l=english", if cc.is_empty() { "de" } else { &cc }))?;
    let mut out = Vec::new();
    for (key, name) in [("specials", "On sale"), ("top_sellers", "Top sellers"), ("new_releases", "New releases"), ("coming_soon", "Coming soon")] {
        let mut items: Vec<StoreItem> = Vec::new();
        for it in j[key]["items"].as_array().into_iter().flatten() {
            let id = it["id"].as_i64().unwrap_or(0);
            if id == 0 || it["type"].as_i64().unwrap_or(0) != 0 || items.iter().any(|x| x.id == format!("steam:{id}")) {
                continue;
            }
            let cur = it["currency"].as_str().unwrap_or("EUR");
            let fin = it["final_price"].as_i64().unwrap_or(0);
            let orig = it["original_price"].as_i64().unwrap_or(fin);
            let pct = it["discount_percent"].as_i64().unwrap_or(0);
            let soon = key == "coming_soon";
            items.push(StoreItem {
                id: format!("steam:{id}"),
                title: it["name"].as_str().unwrap_or("").into(),
                sub: "Steam".into(),
                store: "Steam".into(),
                img: it["large_capsule_image"].as_str().or_else(|| it["header_image"].as_str()).unwrap_or("").into(),
                hero: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_hero.jpg"),
                url: format!("https://store.steampowered.com/app/{id}"),
                price: if soon && fin == 0 { "Soon".into() } else { money(fin, cur) },
                was: if pct > 0 { money(orig, cur) } else { String::new() },
                tag: if pct > 0 { format!("-{pct}%") } else if soon { "Soon".into() } else if key == "new_releases" { "New".into() } else { String::new() },
            });
        }
        if !items.is_empty() { out.push(StoreSection { name: name.into(), items }) }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_highlighted_trailer_is_chosen_as_a_file_or_a_stream() {
        let v: Value = serde_json::json!([{ "hls_h264": "https://v/a.m3u8" }, { "highlight": true, "hls_h264": "https://v/b.m3u8" }]);
        assert_eq!(pick_trailer(&v).as_deref(), Some("https://v/b.m3u8"));
        let old: Value = serde_json::json!([{ "mp4": { "480": "http://v/c480.mp4", "max": "http://v/c.mp4" } }]);
        assert_eq!(pick_trailer(&old).as_deref(), Some("https://v/c.mp4"));
    }
}
