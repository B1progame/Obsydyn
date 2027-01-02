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
    // the Steam app's store page for a game, and any web page the person chose (Media, the store menu)
    let steam = ["steam://store/", "steam://install/", "steam://controllerconfig/", "steam://gameproperties/", "steam://nav/games/details/", "steam://friends/message/"].iter().any(|p| url.strip_prefix(p).is_some_and(|s| !s.is_empty() && s.len() < 20 && s.chars().all(|c| c.is_ascii_digit())))
        || url == "steam://open/friends"
        || url == "steam://open/storage"
        || url == "steam://open/settings"
        || url.strip_prefix("com.epicgames.launcher://store/p/").is_some_and(|s| !s.is_empty() && s.len() < 120 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
    let web = url.starts_with("https://") && url.len() < 2000 && !url.chars().any(|c| c.is_whitespace() || c == '"' || c == '<' || c == '>' || c == '^' || c == '`');
    let ok = pack || steam || web || ["https://store.epicgames.com/", "https://store.steampowered.com/", "https://www.gog.com/", "https://www.youtube.com/results?", "https://en.wikipedia.org/w/index.php?", "https://www.pcgamingwiki.com/w/index.php?", "https://www.steamgriddb.com/profile/preferences/api", "https://store.steampowered.com/about/", "https://heroicgameslauncher.com/", "https://ubisoftconnect.com/", "https://www.gog.com/galaxy", "https://recomplauncher.com/", "https://modrinth.com/", "https://www.youtube.com/tv", "https://www.twitch.tv/", "https://www.netflix.com/", "https://www.disneyplus.com/", "https://open.spotify.com/", "https://kodi.tv/download/", "https://ko-fi.com/", "https://steamstore-a.akamaihd.net/news/", "https://store.steampowered.com/news/", "https://www.minecraft.net/", "https://www.curseforge.com/download/app", "https://www.lunarclient.com/download", "https://prismlauncher.org/download/", "https://flathub.org/apps/", "https://github.com/BedrockLauncher/BedrockLauncher/releases", "https://store.epicgames.com/download"].iter().any(|p| url.starts_with(p));
    // a page of a game's wiki read in Obsydyn, opened in the browser
    let wiki = url.starts_with("https://www.pcgamingwiki.com/wiki/") || url.strip_prefix("https://").and_then(|r| r.split_once(".fandom.com/wiki/")).is_some_and(|(h, _)| !h.is_empty() && h.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'));
    if !ok && !wiki {
        return Err("not an allowed address".into());
    }
    #[cfg(windows)]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// A real store item for the Store tab: Steam's own featured lists, prices in the person's currency.
#[derive(Serialize, Clone, Default)]
pub struct StoreItem {
    pub id: String,
    pub title: String,
    pub sub: String,
    pub store: String,
    pub img: String,
    /// a smaller picture that always exists, shown when `img` does not load
    pub small: String,
    /// wide background for the featured banner
    pub hero: String,
    pub url: String,
    pub price: String,
    pub was: String,
    pub tag: String,
    /// for the search filters: price in cents (0 = free), discount in percent, Linux, controller, Metacritic
    pub cents: i64,
    pub off: i64,
    pub linux: bool,
    pub pad: bool,
    pub score: i64,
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

#[derive(Serialize, Clone)]
pub struct NewsItem {
    pub title: String,
    /// the article as BBCode or HTML, as Steam has it (turned into text and pictures by the UI)
    pub body: String,
    pub url: String,
    pub author: String,
    pub feed: String,
    /// Unix seconds
    pub date: u64,
}

/// The latest announcements and patch notes of a Steam game (Steam's public news, no key).
pub fn steam_news(appid: &str, count: u32) -> Result<Vec<NewsItem>, String> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return Ok(vec![]) }
    let v = get(&format!("https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid={appid}&count={}&maxlength=0&format=json", count.min(20)))?;
    // the game's name, to tell a post about it from an advert for something else (not there: nothing is dropped for it)
    let name = get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&filters=basic&l=english")).ok().and_then(|d| d[appid]["data"]["name"].as_str().map(String::from)).unwrap_or_default();
    Ok(v["appnews"]["newsitems"].as_array().into_iter().flatten()
        .filter(|i| own_news(i, appid, &name))
        // the game's own posts first: press articles are often only a link
        .filter(|i| i["feedname"].as_str().map_or(true, |f| f.starts_with("steam_community") || f == "steam_updates" || !i["is_external_url"].as_bool().unwrap_or(false)))
        .map(|i| NewsItem {
            title: i["title"].as_str().unwrap_or_default().into(),
            body: i["contents"].as_str().unwrap_or_default().into(),
            url: i["url"].as_str().unwrap_or_default().into(),
            author: i["author"].as_str().unwrap_or_default().into(),
            feed: i["feedlabel"].as_str().unwrap_or_default().into(),
            date: i["date"].as_u64().unwrap_or(0),
        }).collect())
}

/// Whether a news post belongs to this game. Dropped: posts filed under another app, and adverts for another game
/// (a store page of another app, or "our new game", with this game's name nowhere in the post).
fn own_news(i: &Value, appid: &str, name: &str) -> bool {
    if i["appid"].as_u64().is_some_and(|a| a.to_string() != appid) { return false }
    let fold = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let name = fold(name);
    if name.is_empty() { return true }
    let (title, body) = (i["title"].as_str().unwrap_or_default(), i["contents"].as_str().unwrap_or_default());
    if fold(title).contains(&name) || fold(body).contains(&name) { return true }
    let low = body.to_lowercase();
    let other_page = low.split("store.steampowered.com/app/").skip(1).any(|rest| { let id: String = rest.chars().take_while(char::is_ascii_digit).collect(); !id.is_empty() && id != appid });
    let head = title.to_lowercase();
    !other_page && !["my new game", "our new game", "our next game", "my next game"].iter().any(|w| head.contains(w) || low.contains(w))
}

/// The newest Minecraft Java release and snapshot, from Mojang's version list.
pub fn minecraft_latest() -> Result<NewsItem, String> {
    let v = get("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")?;
    let id = v["latest"]["release"].as_str().unwrap_or_default().to_string();
    let when = v["versions"].as_array().into_iter().flatten().find(|x| x["id"] == id.as_str()).and_then(|x| x["releaseTime"].as_str()).unwrap_or_default().to_string();
    let snap = v["latest"]["snapshot"].as_str().unwrap_or_default();
    let body = if snap != id { format!("The newest snapshot is {snap}.") } else { String::new() };
    Ok(NewsItem { title: format!("Minecraft Java {id} is out"), body, url: "https://www.minecraft.net/en-us/articles".into(), author: "Mojang".into(), feed: "Minecraft releases".into(), date: iso_secs(&when) })
}

/// Seconds since 1970 for an ISO time like 2026-12-08T09:55:40+00:00 (UTC date and time only).
fn iso_secs(iso: &str) -> u64 {
    let n = |a: usize, b: usize| iso.get(a..b).and_then(|x| x.parse::<i64>().ok()).unwrap_or(0);
    let (y, m, d) = (n(0, 4), n(5, 7), n(8, 10));
    if y == 0 { return 0 }
    // days from civil (Howard Hinnant)
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    (days * 86400 + n(11, 13) * 3600 + n(14, 16) * 60 + n(17, 19)).max(0) as u64
}

/// A game's trailer from its Steam store page, for the moving background: a plain video file when
/// Steam still has one, otherwise its HLS stream. The highlighted trailer first.
pub fn steam_trailer(appid: &str) -> Result<Option<String>, String> {
    if !appid.chars().all(|c| c.is_ascii_digit()) || appid.is_empty() { return Ok(None) }
    let v = get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}"))?;
    Ok(resolve_trailer(&v[appid]["data"]["movies"]))
}


/// Where a trailer might be, best first. Steam's store API no longer lists plain video files, only streams
/// (HLS and DASH), but the files themselves are still on its CDN under the movie's id: those play everywhere
/// without a player library. Linux (WebKitGTK) may have no H.264 decoder and decodes in software, so it gets the
/// small VP9 WebM first. The HLS stream comes last; it needs no check.
fn trailer_candidates(movies: &Value, linux: bool) -> Vec<String> {
    let mut list: Vec<&Value> = movies.as_array().map(|a| a.iter().collect()).unwrap_or_default();
    list.sort_by_key(|m| !m["highlight"].as_bool().unwrap_or(false));
    let Some(m) = list.first() else { return Vec::new() };
    let fix = |u: &str| u.replace("http://", "https://");
    let mut out: Vec<String> = Vec::new();
    // older API answers still carry the files
    let legacy: [(&str, &[&str]); 2] = if linux { [("webm", &["480", "max"]), ("mp4", &["max", "480"])] } else { [("mp4", &["max", "480"]), ("webm", &["max", "480"])] };
    for (k, q) in legacy { for q in q { if let Some(u) = m[k][q].as_str() { out.push(fix(u)) } } }
    if let Some(id) = m["id"].as_u64() {
        let base = format!("https://cdn.akamai.steamstatic.com/steam/apps/{id}/");
        let files: [&str; 3] = if linux { ["movie480_vp9.webm", "movie480.mp4", "movie_max.mp4"] } else { ["movie_max.mp4", "movie480.mp4", "movie480_vp9.webm"] };
        for f in files { out.push(format!("{base}{f}")) }
    }
    if let Some(u) = m["hls_h264"].as_str() { out.push(fix(u)) }
    out
}

/// The first candidate that is really there (a video answer, not a 404 page); the stream when nothing is checkable.
fn first_alive(c: Vec<String>) -> Option<String> {
    let last = c.last().cloned();
    for u in &c {
        if u.contains(".m3u8") { return Some(u.clone()) }
        let ok = ureq::head(u).timeout(std::time::Duration::from_secs(5)).call().ok().map(|r| r.status() == 200 && r.content_type().starts_with("video/")).unwrap_or(false);
        if ok { return Some(u.clone()) }
    }
    last
}

/// The trailer address without any network check (tests, offline fallbacks).
fn pick_trailer_for(movies: &Value, linux: bool) -> Option<String> { trailer_candidates(movies, linux).into_iter().next() }

/// The trailer of a store page's movie list, with the check that the file exists.
fn resolve_trailer(movies: &Value) -> Option<String> { first_alive(trailer_candidates(movies, !cfg!(windows))) }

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
                small: it["small_capsule_image"].as_str().unwrap_or("").into(),
                hero: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_hero.jpg"),
                url: format!("https://store.steampowered.com/app/{id}"),
                price: if soon && fin == 0 { "Soon".into() } else { money(fin, cur) },
                was: if pct > 0 { money(orig, cur) } else { String::new() },
                tag: if pct > 0 { format!("-{pct}%") } else if soon { "Soon".into() } else if key == "new_releases" { "New".into() } else { String::new() },
                cents: fin,
                off: pct,
                ..Default::default()
            });
        }
        if !items.is_empty() { out.push(StoreSection { name: name.into(), items }) }
    }
    Ok(out)
}

fn cc_of(cc: &str) -> String {
    let c: String = cc.chars().filter(|c| c.is_ascii_alphabetic()).take(2).collect();
    if c.is_empty() { "us".into() } else { c }
}

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// Obsydyn has children's profiles: store search leaves out games whose name says they are adult-only.
pub fn adult(name: &str) -> bool {
    let n = name.to_lowercase();
    ["hentai", "brothel", "sex", "porn", "nsfw", "nude", "naked", "lewd", "erotic", "18+", "xxx", "strip"].iter().any(|w| n.contains(w))
}

/// The two-letter country of a locale name such as `de_DE.UTF-8`.
pub fn region_of(locale: &str) -> Option<String> {
    let r = locale.split(['.', '@']).next()?.split(['_', '-']).nth(1)?;
    (r.len() == 2 && r.chars().all(|c| c.is_ascii_alphabetic())).then(|| r.to_ascii_lowercase())
}

/// The country set in the system's region settings (not the display language: a PC in Germany may run in English).
pub fn user_region() -> Option<String> {
    #[cfg(windows)]
    {
        let code = windows::Globalization::GeographicRegion::new().ok()?.CodeTwoLetter().ok()?.to_string_lossy().to_ascii_lowercase();
        (code.len() == 2 && code.chars().all(|c| c.is_ascii_alphabetic())).then_some(code)
    }
    #[cfg(not(windows))]
    { ["LC_ALL", "LC_MONETARY", "LANG"].iter().filter_map(|k| std::env::var(k).ok()).find_map(|v| region_of(&v)) }
}

/// What one US dollar is worth in a currency, from the European Central Bank's daily rates (no key).
pub fn usd_rate(currency: &str) -> Result<f64, String> {
    if currency.len() != 3 || !currency.chars().all(|c| c.is_ascii_uppercase()) { return Err("no such currency".into()) }
    let v = get(&format!("https://api.frankfurter.app/latest?from=USD&to={currency}"))?;
    v["rates"][currency].as_f64().filter(|r| *r > 0.0).ok_or_else(|| "no rate".into())
}

/// Which of these games are free. Steam's search gives no price for a free game and none for one that is not out
/// yet, so the few without a price are looked up (and remembered); without an answer a game is not called free.
fn really_free(ids: Vec<u64>) -> std::collections::HashSet<u64> {
    static KNOWN: std::sync::Mutex<std::collections::BTreeMap<u64, bool>> = std::sync::Mutex::new(std::collections::BTreeMap::new());
    let known = || KNOWN.lock().unwrap_or_else(|e| e.into_inner());
    let ask: Vec<u64> = { let k = known(); ids.iter().copied().filter(|i| !k.contains_key(i)).take(6).collect() };
    std::thread::scope(|s| for id in ask {
        s.spawn(move || {
            let d = get(&format!("https://store.steampowered.com/api/appdetails?appids={id}&filters=basic&l=english"));
            if let Some(free) = d.ok().and_then(|d| d[id.to_string()]["data"]["is_free"].as_bool()) { KNOWN.lock().unwrap_or_else(|e| e.into_inner()).insert(id, free); }
        });
    });
    let k = known();
    ids.into_iter().filter(|i| k.get(i) == Some(&true)).collect()
}

/// The price and the cents of a search result: nothing (-1) when Steam names no price and the game is not free.
fn price_of(fin: Option<i64>, cur: &str, free: bool) -> (String, i64) {
    match fin { Some(f) => (money(f, cur), f), None if free => ("Free".into(), 0), None => (String::new(), -1) }
}

/// Any game in the Steam store by name, with its price in the person's currency.
pub fn store_search(term: &str, cc: &str) -> Result<Vec<StoreItem>, String> {
    let term: String = term.chars().take(60).collect();
    if term.trim().is_empty() { return Ok(Vec::new()) }
    let j = get(&format!("https://store.steampowered.com/api/storesearch/?term={}&l=english&cc={}", enc(term.trim()), cc_of(cc)))?;
    let free = really_free(j["items"].as_array().into_iter().flatten().filter(|it| it["type"] == "app" && it["price"]["final"].is_null()).filter_map(|it| it["id"].as_u64()).collect());
    Ok(j["items"].as_array().into_iter().flatten().filter(|it| it["type"] == "app" && !adult(it["name"].as_str().unwrap_or_default())).filter_map(|it| {
        let id = it["id"].as_u64()?;
        let cur = it["price"]["currency"].as_str().unwrap_or("USD");
        let (fin, ini) = (it["price"]["final"].as_i64(), it["price"]["initial"].as_i64());
        let (price, cents) = price_of(fin, cur, free.contains(&id));
        let pct = match (fin, ini) { (Some(f), Some(i)) if i > f && i > 0 => (i - f) * 100 / i, _ => 0 };
        Some(StoreItem {
            id: format!("steam:{id}"),
            title: it["name"].as_str().unwrap_or("").into(),
            sub: "Steam".into(),
            store: "Steam".into(),
            img: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/header.jpg"),
            small: it["tiny_image"].as_str().unwrap_or("").into(),
            hero: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_hero.jpg"),
            url: format!("https://store.steampowered.com/app/{id}"),
            price,
            was: if pct > 0 { money(ini.unwrap_or(0), cur) } else { String::new() },
            tag: if pct > 0 { format!("-{pct}%") } else { String::new() },
            cents,
            off: pct,
            linux: it["platforms"]["linux"].as_bool().unwrap_or(false),
            pad: it["controller_support"].as_str().map(|c| !c.is_empty()).unwrap_or(false),
            score: it["metascore"].as_str().and_then(|m| m.parse().ok()).unwrap_or(0),
        })
    }).take(25).collect())
}

/// What the store page of a Steam game says, for the in-app store page.
#[derive(Serialize, Default)]
pub struct StoreDetails {
    pub about: String,
    pub genres: Vec<String>,
    pub developers: Vec<String>,
    pub released: String,
    pub metacritic: Option<i64>,
    pub shots: Vec<String>,
    pub trailer: Option<String>,
    pub controller: String,
    pub platforms: Vec<String>,
    pub price: String,
    pub was: String,
    /// not out yet
    pub soon: bool,
    /// price in cents (-1 = not known) and discount in percent, for the wishlist
    pub cents: i64,
    pub off: i64,
    /// play modes the page lists: single player, co-op, split screen ...
    pub modes: Vec<String>,
    /// small pictures for the gallery tiles (same order as `shots`), and the trailer's still picture
    pub thumbs: Vec<String>,
    pub movie_thumb: Option<String>,
    /// Steam achievements (0 = none), age rating text ("" = none given), number of DLC, minimum PC requirements as plain text
    pub achievements: i64,
    pub age: String,
    pub dlc: i64,
    pub reqs: String,
}

/// Steam's HTML snippets (requirements) as plain text with one line per item.
pub fn strip_html(s: &str) -> String {
    let mut out = String::new();
    let mut tag = String::new();
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => { in_tag = true; tag.clear() }
            '>' if in_tag => { in_tag = false; let t = tag.to_lowercase(); if t.starts_with("br") || t.starts_with("/li") || t.starts_with("li") || t.starts_with("/p") { if !out.ends_with('\n') { out.push('\n') } } }
            _ if in_tag => tag.push(c),
            _ => out.push(c),
        }
    }
    out.replace("&amp;", "&").replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">").lines().map(|l| l.trim()).filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n")
}

/// The age rating a page shows: PEGI where Steam has it, then USK, otherwise the plain required age.
pub fn age_of(d: &Value) -> String {
    for (k, label) in [("pegi", "PEGI"), ("usk", "USK")] {
        if let Some(r) = d["ratings"][k]["rating"].as_str().filter(|r| !r.is_empty() && r.chars().all(|c| c.is_ascii_digit())) { return format!("{label} {r}") }
    }
    let a = d["required_age"].as_i64().or_else(|| d["required_age"].as_str().and_then(|x| x.parse().ok())).unwrap_or(0);
    if a > 0 { format!("{a}+") } else { String::new() }
}

pub fn store_details(appid: &str, cc: &str) -> Result<StoreDetails, String> {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return Err("not a Steam game".into()) }
    let j = get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&cc={}&l=english", cc_of(cc)))?;
    let d = &j[appid]["data"];
    if d.is_null() { return Err("Steam has no page for this game".into()) }
    let names = |v: &Value, k: &str| v.as_array().into_iter().flatten().filter_map(|x| x[k].as_str().map(String::from)).collect::<Vec<_>>();
    let p = &d["price_overview"];
    let plat = &d["platforms"];
    Ok(StoreDetails {
        about: d["short_description"].as_str().unwrap_or_default().replace("&quot;", "\"").replace("&amp;", "&").replace("&#39;", "'"),
        genres: names(&d["genres"], "description"),
        developers: d["developers"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect(),
        released: d["release_date"]["date"].as_str().unwrap_or_default().into(),
        metacritic: d["metacritic"]["score"].as_i64(),
        shots: d["screenshots"].as_array().into_iter().flatten().filter_map(|x| x["path_full"].as_str().map(String::from)).take(12).collect(),
        trailer: resolve_trailer(&d["movies"]),
        controller: d["controller_support"].as_str().unwrap_or_default().into(),
        platforms: ["windows", "linux", "mac"].iter().filter(|k| plat[**k].as_bool() == Some(true)).map(|k| k.to_string()).collect(),
        price: if d["is_free"].as_bool() == Some(true) { "Free".into() } else { p["final_formatted"].as_str().unwrap_or_default().into() },
        was: if p["discount_percent"].as_i64().unwrap_or(0) > 0 { p["initial_formatted"].as_str().unwrap_or_default().into() } else { String::new() },
        soon: d["release_date"]["coming_soon"].as_bool().unwrap_or(false),
        cents: if d["is_free"].as_bool() == Some(true) { 0 } else { p["final"].as_i64().unwrap_or(-1) },
        off: p["discount_percent"].as_i64().unwrap_or(0),
        thumbs: d["screenshots"].as_array().into_iter().flatten().filter_map(|x| x["path_thumbnail"].as_str().map(String::from)).take(12).collect(),
        movie_thumb: d["movies"].as_array().and_then(|m| m.first()).and_then(|m| m["thumbnail"].as_str()).map(|u| u.replace("http://", "https://")),
        achievements: d["achievements"]["total"].as_i64().unwrap_or(0),
        age: age_of(d),
        dlc: d["dlc"].as_array().map(|a| a.len() as i64).unwrap_or(0),
        reqs: strip_html(d["pc_requirements"]["minimum"].as_str().unwrap_or_default()).chars().take(900).collect(),
        modes: names(&d["categories"], "description").into_iter().filter(|m| ["Single-player", "Multi-player", "Co-op", "Online Co-op", "LAN Co-op", "Shared/Split Screen Co-op", "Shared/Split Screen", "PvP", "Online PvP", "Cross-Platform Multiplayer", "Remote Play Together"].contains(&m.as_str())).take(5).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_without_a_price_is_only_free_when_steam_says_so() {
        assert_eq!(price_of(None, "EUR", false), (String::new(), -1));
        assert_eq!(price_of(None, "EUR", true), ("Free".into(), 0));
        assert_eq!(price_of(Some(1499), "EUR", false), ("14,99 €".into(), 1499));
    }

    #[test]
    #[ignore]
    fn the_real_search_tells_free_from_not_out_yet() {
        let first = |t: &str| store_search(t, "de").unwrap().into_iter().next().map(|i| (i.title, i.price, i.cents)).unwrap();
        println!("{:?} {:?} {:?}", first("dota 2"), first("light no fire"), first("red dead redemption 2"));
        assert_eq!(first("dota 2").1, "Free");
        assert_ne!(first("light no fire").1, "Free");
    }

    #[test]
    fn adverts_for_other_games_are_not_the_games_news() {
        let post = |appid: u64, title: &str, contents: &str| serde_json::json!({ "appid": appid, "title": title, "contents": contents });
        let own = |p: Value| own_news(&p, "367450", "Poly Bridge");
        assert!(own(post(367450, "Patch 1.2", "Fixed a crash.")));
        assert!(own(post(367450, "Poly Bridge 3 is out", "[url=https://store.steampowered.com/app/1850160]Poly Bridge 3[/url]")), "it names the game");
        assert!(!own(post(367450, "Wishlist today", "https://store.steampowered.com/app/999999/Carbonara_Crew/")));
        assert!(!own(post(367450, "MY NEW GAME", "[img]x.png[/img]")));
        // Poly Bridge's own feed, seen 2026-12
        assert!(!own(post(367450, "Carbonara Crew", "[p]Excited to share the new thing[/p][dynamiclink href=\"https://store.steampowered.com/app/5051180/Carbonara_Crew/\"][/dynamiclink]")));
        assert!(!own(post(367450, "Poly Bricks demo out now!", "I've just released the demo for my new game, Poly Bricks!")));
        assert!(!own(post(111, "Patch", "Poly Bridge")), "filed under another app");
        assert!(own_news(&post(367450, "MY NEW GAME", ""), "367450", ""));
    }

    #[test]
    fn the_region_comes_from_the_locale_name() {
        assert_eq!(region_of("de_DE.UTF-8").as_deref(), Some("de"));
        assert_eq!(region_of("en-GB").as_deref(), Some("gb"));
        assert_eq!(region_of("C"), None);
        assert_eq!(region_of("POSIX.UTF-8"), None);
    }

    #[test]
    fn iso_times_become_unix_seconds() {
        assert_eq!(iso_secs("2026-12-08T09:55:40+00:00"), 1796723740);
        assert_eq!(iso_secs("1970-01-01T00:00:00+00:00"), 0);
    }

    #[test]
    fn requirements_become_plain_lines_and_ages_are_read() {
        let t = strip_html("<strong>Minimum:</strong><br><ul class=\"bb_ul\"><li><strong>OS:</strong> 64-bit Windows 10<br></li><li>Memory: 8 GB &amp; more</li></ul>");
        assert_eq!(t, "Minimum:\nOS: 64-bit Windows 10\nMemory: 8 GB & more");
        assert_eq!(age_of(&serde_json::json!({ "ratings": { "pegi": { "rating": "18" }, "usk": { "rating": "16" } } })), "PEGI 18");
        assert_eq!(age_of(&serde_json::json!({ "ratings": { "usk": { "rating": "12" } } })), "USK 12");
        assert_eq!(age_of(&serde_json::json!({ "required_age": "17" })), "17+");
        assert_eq!(age_of(&serde_json::json!({ "required_age": 0 })), "");
    }

    #[test]
    fn the_highlighted_trailer_is_chosen_as_a_file_or_a_stream() {
        // today's Steam answer: streams only, so the CDN files by movie id come first
        let v: Value = serde_json::json!([{ "id": 1, "hls_h264": "https://v/a.m3u8" }, { "id": 2, "highlight": true, "dash_h264": "https://v/b.mpd", "hls_h264": "https://v/b.m3u8" }]);
        assert_eq!(pick_trailer_for(&v, false).as_deref(), Some("https://cdn.akamai.steamstatic.com/steam/apps/2/movie_max.mp4"));
        assert_eq!(pick_trailer_for(&v, true).as_deref(), Some("https://cdn.akamai.steamstatic.com/steam/apps/2/movie480_vp9.webm"));
        let c = trailer_candidates(&v, false);
        assert_eq!(c.last().map(String::as_str), Some("https://v/b.m3u8"));
        // no movie id: only the stream is left
        let only: Value = serde_json::json!([{ "hls_h264": "http://v/a.m3u8" }]);
        assert_eq!(pick_trailer_for(&only, false).as_deref(), Some("https://v/a.m3u8"));
        assert!(trailer_candidates(&serde_json::json!([]), false).is_empty());
        assert!(trailer_candidates(&Value::Null, false).is_empty());
        // older answers with files still win
        let old: Value = serde_json::json!([{ "mp4": { "480": "http://v/c480.mp4", "max": "http://v/c.mp4" } }]);
        assert_eq!(pick_trailer_for(&old, false).as_deref(), Some("https://v/c.mp4"));
        let both: Value = serde_json::json!([{ "mp4": { "max": "http://v/m.mp4" }, "webm": { "480": "http://v/s.webm", "max": "http://v/m.webm" } }]);
        assert_eq!(pick_trailer_for(&both, true).as_deref(), Some("https://v/s.webm"));
        assert_eq!(pick_trailer_for(&both, false).as_deref(), Some("https://v/m.mp4"));
    }
    /// Real Steam data for three games: run by hand (`cargo test live_steam_trailers -- --ignored`).
    #[test]
    #[ignore]
    fn live_steam_trailers_resolve_to_playable_files() {
        for id in ["730", "1245620", "570"] {
            let u = steam_trailer(id).unwrap().unwrap_or_default();
            println!("{id} -> {u}");
            assert!(u.ends_with(".mp4") || u.ends_with(".webm") || u.contains(".m3u8"), "{id}: {u}");
            let r = ureq::head(&u).call().unwrap();
            assert_eq!(r.status(), 200);
        }
    }
}
