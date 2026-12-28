//! The Store tab beyond Steam's own lists: deals in other stores and the price of one game in each of
//! them (CheapShark), free games in other stores, review summaries, genre lists (SteamSpy) and the wishlist
//! price check. All public and keyless. Only app ids, a game name the person typed and the country code leave
//! the PC. Every parser is a plain function over JSON so it can be tested without the network.
use crate::free::{self, FreeGame, StoreItem};
use crate::steamx;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// CheapShark asks every client to say who it is. No contact details, no personal data.
const UA: &str = concat!("Obsydyn/", env!("CARGO_PKG_VERSION"), " (game launcher)");

fn fetch(url: &str) -> Result<Value, String> {
    ureq::get(url)
        .set("User-Agent", UA)
        .timeout(std::time::Duration::from_secs(12))
        .call()
        .map_err(|e| e.to_string())?
        .into_json::<Value>()
        .map_err(|e| e.to_string())
}

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

fn digits(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit()).collect()
}

/// A CheapShark price (a string like "17.99", or a number) in cents.
fn cents_of(v: &Value) -> i64 {
    let f = v.as_str().and_then(|s| s.parse::<f64>().ok()).or_else(|| v.as_f64()).unwrap_or(0.0);
    (f * 100.0).round() as i64
}

fn usd(c: i64) -> String {
    if c == 0 { "Free".into() } else { format!("${}.{:02}", c / 100, c % 100) }
}

/// CheapShark's store numbers. The same names the rest of the Store uses ("Epic", "Steam").
pub fn store_name(id: &str) -> &'static str {
    match id {
        "1" => "Steam", "2" => "GamersGate", "3" => "Green Man Gaming", "4" => "Amazon", "5" => "GameStop", "6" => "Direct2Drive", "7" => "GOG",
        "8" => "EA App", "9" => "Get Games", "10" => "Shiny Loot", "11" => "Humble Store", "12" => "Desura", "13" => "Ubisoft Store",
        "14" => "IndieGameStand", "15" => "Fanatical", "16" => "Gamesrocket", "17" => "Games Republic", "18" => "SilaGames", "19" => "Playfield",
        "20" => "ImperialGames", "21" => "WinGameStore", "22" => "FunStockDigital", "23" => "GameBillet", "24" => "Voidu", "25" => "Epic",
        "26" => "Razer Game Store", "27" => "Gamesplanet", "28" => "Gamesload", "29" => "2Game", "30" => "IndieGala", "31" => "Blizzard Shop",
        "32" => "AllYouPlay", "33" => "DLGamer", "34" => "Noctre", "35" => "DreamGame",
        _ => "Other store",
    }
}

/// A store's own logo as CheapShark serves it (its `/stores` list names the file after the store number minus one).
pub fn store_logo(id: &str) -> String {
    match id.parse::<u32>() { Ok(n) if n >= 1 => format!("https://www.cheapshark.com/img/stores/logos/{}.png", n - 1), _ => String::new() }
}

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(|c| c.to_lowercase()).collect()
}

fn steam_header(id: &str) -> String {
    format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/header.jpg")
}

/// A store item with the extra things the Store's lists and filters use.
#[derive(Serialize, Clone, Default)]
pub struct Rich {
    #[serde(flatten)]
    pub item: StoreItem,
    /// share of positive user reviews in percent (0 = not known)
    pub rating: i64,
    /// players right now (0 = not known)
    pub pop: i64,
    /// Unix seconds (0 = not known)
    pub release: i64,
}

// ---------- deals in other stores ----------

/// CheapShark's list of deals as store items. A Steam deal keeps the Steam id, any other store's deal is `cs:<game id>`.
pub fn parse_deals(v: &Value) -> Vec<Rich> {
    let mut out: Vec<Rich> = vec![];
    for d in v.as_array().into_iter().flatten() {
        let title = d["title"].as_str().unwrap_or("");
        if title.is_empty() || free::adult(title) { continue }
        let store_id = d["storeID"].as_str().unwrap_or("");
        let game = d["gameID"].as_str().unwrap_or("");
        let app = d["steamAppID"].as_str().map(digits).filter(|a| !a.is_empty() && a != "0").unwrap_or_default();
        let steam = store_id == "1" && !app.is_empty();
        let id = if steam { format!("steam:{app}") } else { format!("cs:{game}") };
        // one card per game: the list is best deal first, so the first one is kept
        if game.is_empty() && !steam || out.iter().any(|o| o.item.id == id) { continue }
        let (sale, normal) = (cents_of(&d["salePrice"]), cents_of(&d["normalPrice"]));
        let off = d["savings"].as_str().and_then(|s| s.parse::<f64>().ok()).or_else(|| d["savings"].as_f64()).map(|f| f.round() as i64).unwrap_or(0);
        let thumb = d["thumb"].as_str().unwrap_or("").to_string();
        out.push(Rich {
            item: StoreItem {
                id,
                title: title.into(),
                sub: store_name(store_id).into(),
                store: store_name(store_id).into(),
                img: if app.is_empty() { thumb.clone() } else { steam_header(&app) },
                small: thumb,
                hero: if app.is_empty() { String::new() } else { format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{app}/library_hero.jpg") },
                url: if steam { format!("https://store.steampowered.com/app/{app}") } else { format!("https://www.cheapshark.com/redirect?dealID={}", d["dealID"].as_str().unwrap_or("")) },
                price: usd(sale),
                was: if off > 0 { usd(normal) } else { String::new() },
                tag: if off > 0 { format!("-{off}%") } else { String::new() },
                cents: sale,
                off,
                score: d["metacriticScore"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0),
                ..Default::default()
            },
            rating: d["steamRatingPercent"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0),
            pop: 0,
            release: d["releaseDate"].as_i64().unwrap_or(0),
        });
    }
    out
}

/// Deals: `stores` is a comma list of CheapShark store numbers ("" = all), `term` an optional name,
/// `sort` one of CheapShark's own orders, `upper` the highest price in whole dollars (-1 = no limit).
pub fn deals(stores: &str, term: &str, sort: &str, upper: i64, n: u32) -> Result<Vec<Rich>, String> {
    let stores: String = stores.chars().filter(|c| c.is_ascii_digit() || *c == ',').take(40).collect();
    let sort = ["Deal Rating", "Savings", "Price", "Metacritic", "Reviews", "Recent"].iter().find(|s| **s == sort).copied().unwrap_or("Deal Rating");
    let term: String = term.chars().take(60).collect();
    let mut url = format!("https://www.cheapshark.com/api/1.0/deals?pageSize={}&sortBy={}&onSale=1", n.clamp(1, 60), enc(sort));
    if !stores.is_empty() { url += &format!("&storeID={stores}") }
    if !term.trim().is_empty() { url += &format!("&title={}", enc(term.trim())) }
    if upper >= 0 { url += &format!("&upperPrice={upper}") }
    Ok(parse_deals(&fetch(&url)?))
}

/// Games that cost nothing right now in stores other than Steam and Epic (those two have their own lists).
pub fn free_more() -> Result<Vec<FreeGame>, String> {
    let list = deals("2,3,7,8,11,13,15,21,23,24,26,27,28,29,30,31,32,33,34,35", "", "Recent", 0, 60)?;
    Ok(list.into_iter().filter(|r| r.item.cents == 0 && !r.item.was.is_empty()).map(|r| FreeGame {
        id: r.item.id,
        title: r.item.title,
        sub: format!("Free on {}", r.item.store),
        store: r.item.store,
        img: r.item.img,
        url: r.item.url,
        when: "now".into(),
    }).collect())
}

// ---------- one game, every store ----------

#[derive(Serialize, Default, Debug, PartialEq, Clone)]
pub struct Offer {
    pub store: String,
    /// the store's logo, "" when there is none
    pub logo: String,
    /// currency of `price` and `cents` ("USD" for CheapShark)
    pub cur: String,
    /// a short remark shown next to the store ("Key reseller")
    pub note: String,
    pub price: String,
    pub was: String,
    pub off: i64,
    pub cents: i64,
    pub url: String,
}

#[derive(Serialize, Default, Debug)]
pub struct Compare {
    /// CheapShark's number for the game ("" = not found)
    pub game: String,
    pub steam_app: String,
    pub offers: Vec<Offer>,
    pub lowest: String,
    pub lowest_cents: i64,
    /// Unix seconds
    pub lowest_when: i64,
    /// pictures of the game from GOG's catalog, for games that are not on Steam
    pub shots: Vec<String>,
    /// which offer the Buy button opens: the cheapest in the currency most offers share (None: no offer)
    pub buy: Option<usize>,
}

/// The offer to buy from: the lowest price among the offers in the currency most of them use, so that a price in
/// euros is never "cheaper" than one in dollars just by its number. Offers without a page address are skipped.
pub fn best_offer(offers: &[Offer]) -> Option<usize> {
    let usable: Vec<(usize, &Offer)> = offers.iter().enumerate().filter(|(_, o)| o.url.starts_with("https://")).collect();
    let cur = usable.iter().map(|(_, o)| o.cur.as_str()).max_by_key(|c| usable.iter().filter(|(_, o)| o.cur == *c).count())?;
    usable.iter().filter(|(_, o)| o.cur == cur).min_by_key(|(_, o)| o.cents).map(|(i, _)| *i)
}

/// `games?id=...`: every store's current price, cheapest first, one line per store, and the lowest price ever.
pub fn parse_compare(v: &Value) -> Compare {
    let mut offers: Vec<Offer> = vec![];
    for d in v["deals"].as_array().into_iter().flatten() {
        let sid = d["storeID"].as_str().unwrap_or("");
        let (price, retail) = (cents_of(&d["price"]), cents_of(&d["retailPrice"]));
        let off = d["savings"].as_str().and_then(|s| s.parse::<f64>().ok()).map(|f| f.round() as i64).unwrap_or(0);
        let o = Offer {
            store: store_name(sid).into(),
            logo: store_logo(sid),
            cur: "USD".into(),
            note: String::new(),
            price: usd(price),
            was: if off > 0 { usd(retail) } else { String::new() },
            off,
            cents: price,
            url: format!("https://www.cheapshark.com/redirect?dealID={}", d["dealID"].as_str().unwrap_or("")),
        };
        match offers.iter_mut().find(|x| x.store == o.store) {
            Some(x) => if o.cents < x.cents { *x = o },
            None => offers.push(o),
        }
    }
    offers.sort_by_key(|o| o.cents);
    let low = &v["cheapestPriceEver"];
    Compare {
        game: String::new(),
        steam_app: v["info"]["steamAppID"].as_str().map(digits).unwrap_or_default(),
        offers,
        lowest: if low["price"].is_null() { String::new() } else { usd(cents_of(&low["price"])) },
        lowest_cents: cents_of(&low["price"]),
        lowest_when: low["date"].as_i64().unwrap_or(0),
        shots: vec![],
        buy: None,
    }
}

/// Which CheapShark game a title is: the exact name (ignoring case and marks), otherwise nothing.
pub fn pick_game(list: &Value, title: &str) -> Option<String> {
    let want = norm(title);
    list.as_array()?.iter().find(|g| norm(g["external"].as_str().unwrap_or("")) == want).and_then(|g| g["gameID"].as_str().map(String::from))
}

/// GOG's own catalog (public, no key): the game with exactly this name, priced in the person's currency.
pub fn parse_gog(v: &Value, title: &str) -> Option<(Offer, Vec<String>)> {
    let want = norm(title);
    let p = v["products"].as_array()?.iter().find(|p| norm(p["title"].as_str().unwrap_or("")) == want)?;
    let (fin, base) = (&p["price"]["finalMoney"], &p["price"]["baseMoney"]);
    let cur = fin["currency"].as_str()?.to_string();
    let (c, b) = (cents_of(&fin["amount"]), cents_of(&base["amount"]));
    let off = if b > c && b > 0 { (b - c) * 100 / b } else { 0 };
    let fmt = |x: i64| if x == 0 { "Free".to_string() } else { match cur.as_str() { "EUR" => format!("{},{:02} €", x / 100, x % 100), "USD" => format!("${}.{:02}", x / 100, x % 100), "GBP" => format!("£{}.{:02}", x / 100, x % 100), o => format!("{}.{:02} {o}", x / 100, x % 100) } };
    // GOG's picture links carry a size placeholder
    let shots = p["screenshots"].as_array().into_iter().flatten().filter_map(|u| u.as_str()).filter(|u| u.starts_with("https://images.gog-statics.com/")).map(|u| u.replace("{formatter}", "product_card_v2_mobile_slider_639")).take(8).collect();
    Some((Offer { store: "GOG".into(), logo: store_logo("7"), cur: cur.clone(), note: String::new(), price: fmt(c), was: if off > 0 { fmt(b) } else { String::new() }, off, cents: c, url: p["storeLink"].as_str().unwrap_or("https://www.gog.com/").into() }, shots))
}

pub fn compare(appid: &str, title: &str, cc: &str) -> Result<Compare, String> {
    let app = digits(appid);
    let game = if !app.is_empty() {
        fetch(&format!("https://www.cheapshark.com/api/1.0/games?steamAppID={app}"))?.get(0).and_then(|g| g["gameID"].as_str().map(String::from))
    } else if !title.trim().is_empty() {
        let t: String = title.chars().take(80).collect();
        pick_game(&fetch(&format!("https://www.cheapshark.com/api/1.0/games?title={}&limit=6", enc(t.trim())))?, &t)
    } else {
        None
    };
    let mut c = match &game {
        Some(game) => parse_compare(&fetch(&format!("https://www.cheapshark.com/api/1.0/games?id={}", digits(game)))?),
        None => Compare::default(),
    };
    c.game = game.unwrap_or_default();
    // GOG is also asked directly: its own price in the person's currency when CheapShark has none, and its pictures for a game that is not on Steam
    let has_gog = c.offers.iter().any(|o| o.store == "GOG");
    if !title.trim().is_empty() && (!has_gog || app.is_empty()) {
        let t: String = title.chars().take(80).collect();
        let country: String = cc.chars().filter(|c| c.is_ascii_alphabetic()).take(2).collect::<String>().to_uppercase();
        let country = if country.is_empty() { "US".to_string() } else { country };
        if let Some((o, shots)) = fetch(&format!("https://catalog.gog.com/v1/catalog?query=like:{}&limit=10&productType=in:game&countryCode={country}&locale=en-US", enc(t.trim()))).ok().and_then(|v| parse_gog(&v, &t)) {
            if !has_gog { c.offers.push(o) }
            c.shots = shots;
        }
    }
    c.buy = best_offer(&c.offers);
    Ok(c)
}

// ---------- Game Pass ----------

pub fn parse_gamepass_ids(v: &Value) -> Vec<String> {
    v.as_array().into_iter().flatten().filter_map(|x| x["id"].as_str()).filter(|i| i.len() < 20 && i.chars().all(|c| c.is_ascii_alphanumeric())).map(String::from).collect()
}

pub fn parse_gamepass_titles(v: &Value) -> Vec<String> {
    v["Products"].as_array().into_iter().flatten().filter_map(|p| p["LocalizedProperties"][0]["ProductTitle"].as_str()).map(String::from).collect()
}

/// The titles on PC Game Pass right now: Microsoft's public catalog list, then the names of those products.
pub fn gamepass() -> Result<Vec<String>, String> {
    let ids = parse_gamepass_ids(&fetch("https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=en-us&market=US")?);
    if ids.is_empty() { return Err("empty list".into()) }
    let mut out = vec![];
    for chunk in ids.chunks(100) {
        if let Ok(v) = fetch(&format!("https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds={}&market=US&languages=en-US&MS-CV=DGU1mcuYo0WMMp%2BF.1", chunk.join(","))) { out.extend(parse_gamepass_titles(&v)) }
    }
    if out.is_empty() { Err("no titles".into()) } else { Ok(out) }
}

// ---------- reviews ----------

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct Reviews {
    pub label: String,
    pub percent: i64,
    pub total: i64,
}

/// Steam's own wording for a review score.
pub fn review_label(pos: i64, neg: i64) -> String {
    let total = pos + neg;
    if total < 10 { return String::new() }
    let pct = pos * 100 / total;
    let l = match pct {
        95.. if total >= 500 => "Overwhelmingly Positive",
        80.. if total >= 50 => "Very Positive",
        80.. => "Positive",
        70..=79 => "Mostly Positive",
        40..=69 => "Mixed",
        20..=39 => "Mostly Negative",
        _ if total >= 500 => "Overwhelmingly Negative",
        _ if total >= 50 => "Very Negative",
        _ => "Negative",
    };
    l.into()
}

pub fn parse_reviews(v: &Value) -> Option<Reviews> {
    let s = &v["query_summary"];
    let (pos, neg) = (s["total_positive"].as_i64()?, s["total_negative"].as_i64().unwrap_or(0));
    if pos + neg == 0 { return None }
    let label = s["review_score_desc"].as_str().filter(|l| !l.is_empty() && !l.starts_with("No user") && !l.contains("review")).map(String::from).unwrap_or_else(|| review_label(pos, neg));
    Some(Reviews { label, percent: pos * 100 / (pos + neg), total: pos + neg })
}

/// SteamSpy's counts of a game's reviews (positive, negative).
pub fn parse_spy_reviews(v: &Value) -> Option<Reviews> {
    let (pos, neg) = (v["positive"].as_i64()?, v["negative"].as_i64().unwrap_or(0));
    if pos + neg < 10 { return None }
    Some(Reviews { label: review_label(pos, neg), percent: pos * 100 / (pos + neg), total: pos + neg })
}

pub fn reviews(appid: &str) -> Result<Option<Reviews>, String> {
    let app = digits(appid);
    if app.is_empty() { return Ok(None) }
    if let Ok(v) = fetch(&format!("https://store.steampowered.com/appreviews/{app}?json=1&language=all&num_per_page=0&purchase_type=all")) {
        if let Some(r) = parse_reviews(&v) { return Ok(Some(r)) }
    }
    Ok(parse_spy_reviews(&fetch(&format!("https://steamspy.com/api.php?request=appdetails&appid={app}"))?))
}

// ---------- genres ----------

pub const GENRES: [&str; 12] = ["Action", "Adventure", "Casual", "Early Access", "Free to Play", "Indie", "Massively Multiplayer", "RPG", "Racing", "Simulation", "Sports", "Strategy"];

#[derive(Debug, PartialEq)]
pub struct Spy {
    pub appid: u64,
    pub name: String,
    pub positive: i64,
    pub negative: i64,
    pub price: i64,
    pub ccu: i64,
}

/// SteamSpy's list for a genre, the most played games first.
pub fn parse_spy(v: &Value, n: usize) -> Vec<Spy> {
    let int = |x: &Value| x.as_i64().or_else(|| x.as_str().and_then(|s| s.parse().ok())).unwrap_or(0);
    let mut l: Vec<Spy> = v.as_object().into_iter().flat_map(|m| m.values()).filter_map(|g| {
        let name = g["name"].as_str()?.trim();
        if name.is_empty() || free::adult(name) { return None }
        Some(Spy { appid: g["appid"].as_u64()?, name: name.into(), positive: int(&g["positive"]), negative: int(&g["negative"]), price: int(&g["price"]), ccu: int(&g["ccu"]) })
    }).collect();
    l.sort_by(|a, b| b.ccu.cmp(&a.ccu).then(a.appid.cmp(&b.appid)));
    l.truncate(n);
    l
}

/// A price written like `sample` (its currency sign and decimal mark) for another amount: "19,99 €" and 2999 give "29,99 €".
fn like(sample: &str, cents: i64) -> String {
    let (Some(a), Some(b)) = (sample.find(|c: char| c.is_ascii_digit()), sample.rfind(|c: char| c.is_ascii_digit())) else { return String::new() };
    let num = &sample[a..=b];
    let sep = if num.rfind(',') > num.rfind('.') { ',' } else { '.' };
    format!("{}{}{sep}{:02}{}", &sample[..a], cents / 100, cents % 100, &sample[b + 1..])
}

pub fn genre(genre: &str, cc: &str) -> Result<Vec<Rich>, String> {
    let g = GENRES.iter().find(|x| x.eq_ignore_ascii_case(genre)).ok_or("unknown genre")?;
    let list = parse_spy(&fetch(&format!("https://steamspy.com/api.php?request=genre&genre={}", enc(g)))?, 40);
    let ids: Vec<String> = list.iter().map(|s| s.appid.to_string()).collect();
    let prices = steamx::prices(&ids, cc);
    Ok(list.into_iter().map(|s| {
        let id = s.appid.to_string();
        let p = prices.iter().find(|p| p.appid == id);
        let total = s.positive + s.negative;
        let (cents, off) = p.map(|p| (p.cents, p.off)).unwrap_or((s.price, 0));
        Rich {
            item: StoreItem {
                id: format!("steam:{id}"),
                title: s.name,
                sub: "Steam".into(),
                store: "Steam".into(),
                img: steam_header(&id),
                small: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/capsule_184x69.jpg"),
                hero: format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_hero.jpg"),
                url: format!("https://store.steampowered.com/app/{id}"),
                price: match p { Some(p) => p.text.clone(), None => if cents == 0 { "Free".into() } else { usd(cents) } },
                was: match p { Some(p) if p.off > 0 => like(&p.text, p.was), _ => String::new() },
                tag: if off > 0 { format!("-{off}%") } else { String::new() },
                cents,
                off,
                ..Default::default()
            },
            rating: if total >= 10 { s.positive * 100 / total } else { 0 },
            pop: s.ccu,
            release: 0,
        }
    }).collect())
}

// ---------- the wishlist check ----------

/// What to say about a wishlisted game that was last seen at `prev_*` and looks like `now_*` today.
/// Prices are in cents, -1 means not seen before. The first sighting only remembers, so nothing old is announced.
pub fn judge(prev_cents: i64, prev_soon: bool, now_cents: i64, now_soon: bool) -> &'static str {
    if prev_soon && !now_soon { return "released" }
    if now_soon || prev_cents < 0 || now_cents < 0 { return "" }
    if now_cents == 0 && prev_cents > 0 { return "free" }
    // a real drop: at least 2 percent, so a rounding change in the price is not a sale
    if now_cents > 0 && prev_cents - now_cents >= (prev_cents / 50).max(1) { return "cheaper" }
    ""
}

#[derive(Deserialize, Debug)]
pub struct WishIn {
    pub id: String,
    pub cents: i64,
    pub soon: bool,
}

#[derive(Serialize, Default, Debug, PartialEq, Clone)]
pub struct WishNow {
    pub id: String,
    pub cents: i64,
    pub was: i64,
    pub off: i64,
    pub text: String,
    pub soon: bool,
    /// "", "cheaper", "free" or "released"
    pub alert: String,
}

/// From an `appdetails?filters=release_date,price_overview` reply: is it still coming, and its price.
pub fn parse_wish_details(v: &Value, id: &str) -> Option<(bool, Option<steamx::Price>)> {
    let d = &v[id]["data"];
    if d.is_null() { return None }
    let soon = d["release_date"]["coming_soon"].as_bool().unwrap_or(false);
    let p = &d["price_overview"];
    let price = p["final"].as_i64().map(|c| steamx::Price { appid: id.into(), cents: c, was: p["initial"].as_i64().unwrap_or(c), off: p["discount_percent"].as_i64().unwrap_or(0), text: p["final_formatted"].as_str().unwrap_or("").into() });
    Some((soon, price))
}

pub fn wish_check(items: &[WishIn], cc: &str) -> Vec<WishNow> {
    let settled: Vec<String> = items.iter().filter(|i| !i.soon).map(|i| digits(&i.id)).filter(|i| !i.is_empty()).collect();
    let prices = steamx::prices(&settled, cc);
    let cc: String = cc.chars().filter(|c| c.is_ascii_alphabetic()).take(2).collect();
    let mut out = vec![];
    for it in items {
        let id = digits(&it.id);
        if id.is_empty() { continue }
        let (soon, price) = if it.soon {
            // not out yet last time: look at the page itself, one game at a time (there are few of these)
            match fetch(&format!("https://store.steampowered.com/api/appdetails?appids={id}&filters=release_date,price_overview&cc={cc}")).ok().and_then(|v| parse_wish_details(&v, &id)) {
                Some(x) => x,
                None => continue,
            }
        } else {
            match prices.iter().find(|p| p.appid == id) { Some(p) => (false, Some(p.clone())), None => continue }
        };
        let now_cents = price.as_ref().map(|p| p.cents).unwrap_or(-1);
        out.push(WishNow {
            id: format!("steam:{id}"),
            cents: now_cents,
            was: price.as_ref().map(|p| p.was).unwrap_or(0),
            off: price.as_ref().map(|p| p.off).unwrap_or(0),
            text: price.as_ref().map(|p| p.text.clone()).unwrap_or_default(),
            soon,
            alert: judge(it.cents, it.soon, now_cents, soon).into(),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn buy_button_opens_the_cheapest_offer_in_the_common_currency() {
        let o = |store: &str, cur: &str, cents: i64, url: &str| Offer { store: store.into(), cur: cur.into(), cents, url: url.into(), ..Default::default() };
        let offers = vec![o("A", "USD", 1500, "https://a"), o("B", "USD", 900, "https://b"), o("GOG", "EUR", 100, "https://g"), o("C", "USD", 700, "")];
        assert_eq!(best_offer(&offers), Some(1), "euro cents are not dollar cents, and an offer without a page is skipped");
        assert_eq!(best_offer(&[o("GOG", "EUR", 1999, "https://g")]), Some(0));
        assert_eq!(best_offer(&[]), None);
        assert_eq!(best_offer(&[o("X", "USD", 5, "javascript:1")]), None);
    }
    use serde_json::json;

    #[test]
    fn deals_become_store_items_with_prices_and_discounts() {
        let v = json!([
            { "title": "BioShock 2", "dealID": "O%2BSZ%2Fabc", "storeID": "1", "gameID": "186", "salePrice": "2.00", "normalPrice": "19.99", "savings": "89.994997", "metacriticScore": "88", "steamRatingPercent": "86", "steamAppID": "8850", "releaseDate": 1265673600, "thumb": "https://x/t.jpg" },
            { "title": "Hades", "dealID": "KTOz%2Fq", "storeID": "7", "gameID": "55", "salePrice": "0.00", "normalPrice": "24.99", "savings": "100.000000", "steamAppID": "0", "thumb": "" },
            { "title": "Hades", "dealID": "dup", "storeID": "7", "gameID": "55", "salePrice": "9.99", "normalPrice": "24.99", "savings": "60.0" },
            { "title": "Hades", "dealID": "other", "storeID": "25", "gameID": "55", "salePrice": "12.99", "normalPrice": "24.99", "savings": "48.0" },
            { "title": "", "storeID": "7", "gameID": "1" }
        ]);
        let d = parse_deals(&v);
        assert_eq!(d.len(), 2);
        assert_eq!(d[0].item.id, "steam:8850");
        assert_eq!((d[0].item.price.as_str(), d[0].item.was.as_str(), d[0].item.tag.as_str()), ("$2.00", "$19.99", "-90%"));
        assert_eq!((d[0].item.score, d[0].rating, d[0].release), (88, 86, 1265673600));
        assert_eq!(d[0].item.url, "https://store.steampowered.com/app/8850");
        assert_eq!(d[1].item.id, "cs:55");
        assert_eq!((d[1].item.store.as_str(), d[1].item.price.as_str(), d[1].item.cents), ("GOG", "Free", 0));
        assert!(d[1].item.url.starts_with("https://www.cheapshark.com/redirect?dealID=KTOz"));
    }

    #[test]
    fn prices_in_every_store_are_listed_cheapest_first() {
        let v = json!({
            "info": { "title": "Cyberpunk 2077", "steamAppID": "1091500" },
            "cheapestPriceEver": { "price": "17.99", "date": 1781701951 },
            "deals": [
                { "storeID": "1", "dealID": "a", "price": "59.99", "retailPrice": "59.99", "savings": "0.000000" },
                { "storeID": "7", "dealID": "b", "price": "17.99", "retailPrice": "59.99", "savings": "70.011669" },
                { "storeID": "7", "dealID": "c", "price": "19.99", "retailPrice": "59.99", "savings": "66.0" },
                { "storeID": "25", "dealID": "d", "price": "29.99", "retailPrice": "59.99", "savings": "50.0" }
            ]
        });
        let c = parse_compare(&v);
        assert_eq!(c.steam_app, "1091500");
        assert_eq!(c.offers.iter().map(|o| (o.store.as_str(), o.cents)).collect::<Vec<_>>(), vec![("GOG", 1799), ("Epic", 2999), ("Steam", 5999)]);
        assert_eq!(c.offers[0].was, "$59.99");
        assert_eq!(c.offers[2].was, "");
        assert!(c.offers[0].url.ends_with("dealID=b"));
        assert_eq!((c.lowest.as_str(), c.lowest_cents, c.lowest_when), ("$17.99", 1799, 1781701951));
        assert!(parse_compare(&json!({})).offers.is_empty());
    }

    #[test]
    fn a_title_finds_its_game_only_on_an_exact_name() {
        let l = json!([{ "gameID": "1", "external": "Hades II" }, { "gameID": "2", "external": "HADES" }]);
        assert_eq!(pick_game(&l, "Hades").as_deref(), Some("2"));
        assert_eq!(pick_game(&l, "hades 2"), None);
        assert_eq!(pick_game(&json!([]), "x"), None);
    }

    #[test]
    fn review_words_follow_steams_rules() {
        assert_eq!(review_label(950, 30), "Overwhelmingly Positive");
        assert_eq!(review_label(850, 150), "Very Positive");
        assert_eq!(review_label(18, 2), "Positive");
        assert_eq!(review_label(75, 25), "Mostly Positive");
        assert_eq!(review_label(50, 50), "Mixed");
        assert_eq!(review_label(30, 70), "Mostly Negative");
        assert_eq!(review_label(4, 36), "Negative");
        assert_eq!(review_label(5, 695), "Overwhelmingly Negative");
        assert_eq!(review_label(3, 2), "");
    }

    #[test]
    fn reviews_come_from_steam_or_from_steamspy() {
        let steam = json!({ "success": 1, "query_summary": { "review_score_desc": "Very Positive", "total_positive": 800, "total_negative": 200, "total_reviews": 1000 } });
        assert_eq!(parse_reviews(&steam), Some(Reviews { label: "Very Positive".into(), percent: 80, total: 1000 }));
        assert_eq!(parse_reviews(&json!({ "query_summary": { "review_score_desc": "No user reviews", "total_positive": 0, "total_negative": 0 } })), None);
        assert_eq!(parse_reviews(&json!({})), None);
        let spy = json!({ "positive": 807113, "negative": 111804 });
        assert_eq!(parse_spy_reviews(&spy), Some(Reviews { label: "Very Positive".into(), percent: 87, total: 918917 }));
        assert_eq!(parse_spy_reviews(&json!({ "positive": 2, "negative": 1 })), None);
    }

    #[test]
    fn a_genre_list_is_the_most_played_games_without_adult_ones() {
        let v = json!({
            "1": { "appid": 1, "name": "Small", "positive": 10, "negative": 1, "price": "999", "ccu": 5 },
            "2": { "appid": 2, "name": "Big", "positive": 1000, "negative": 100, "price": "0", "ccu": 90000 },
            "3": { "appid": 3, "name": "Hentai Quest", "positive": 1, "negative": 1, "price": "0", "ccu": 99999 },
            "4": { "appid": 4, "name": "Middle", "positive": 100, "negative": 10, "price": "1999", "ccu": 700 }
        });
        let l = parse_spy(&v, 2);
        assert_eq!(l.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), vec!["Big", "Middle"]);
        assert_eq!(l[1].price, 1999);
        assert!(parse_spy(&json!([]), 5).is_empty());
    }

    #[test]
    fn price_drops_free_and_releases_are_told_apart() {
        // cheaper: a real drop only
        assert_eq!(judge(2999, false, 1999, false), "cheaper");
        assert_eq!(judge(2999, false, 2999, false), "");
        assert_eq!(judge(2999, false, 2990, false), "");
        assert_eq!(judge(1999, false, 2999, false), "");
        // free
        assert_eq!(judge(1999, false, 0, false), "free");
        assert_eq!(judge(0, false, 0, false), "");
        // released
        assert_eq!(judge(-1, true, 3999, false), "released");
        assert_eq!(judge(-1, true, -1, true), "");
        assert_eq!(judge(0, true, 0, false), "released");
        // the first time a game is seen only remembers
        assert_eq!(judge(-1, false, 0, false), "");
        assert_eq!(judge(-1, false, 500, false), "");
        // a game that is still coming never counts as cheaper or free
        assert_eq!(judge(1999, true, 0, true), "");
    }

    #[test]
    fn a_coming_game_page_says_whether_it_is_out() {
        let out = json!({ "42": { "success": true, "data": { "release_date": { "coming_soon": false, "date": "3 Dec, 2026" }, "price_overview": { "final": 1999, "initial": 2999, "discount_percent": 33, "final_formatted": "19,99 €" } } } });
        let (soon, p) = parse_wish_details(&out, "42").unwrap();
        assert!(!soon);
        let p = p.unwrap();
        assert_eq!((p.cents, p.was, p.off, p.text.as_str()), (1999, 2999, 33, "19,99 €"));
        let coming = json!({ "42": { "success": true, "data": { "release_date": { "coming_soon": true, "date": "Coming soon" } } } });
        let (soon, p) = parse_wish_details(&coming, "42").unwrap();
        assert!(soon && p.is_none());
        assert!(parse_wish_details(&json!({ "42": { "success": false } }), "42").is_none());
    }

    #[test]
    fn an_old_price_is_written_like_the_new_one() {
        assert_eq!(like("19,99 €", 2999), "29,99 €");
        assert_eq!(like("$19.99", 5999), "$59.99");
        assert_eq!(like("£4.50", 1000), "£10.00");
        assert_eq!(like("Free", 100), "");
    }

    #[test]
    fn gog_price_comes_from_the_exact_title() {
        let v = json!({ "products": [
            { "title": "Hades II", "storeLink": "https://www.gog.com/en/game/hades_ii", "price": { "finalMoney": { "amount": "29.99", "currency": "EUR" }, "baseMoney": { "amount": "29.99", "currency": "EUR" } } },
            { "title": "Hades", "storeLink": "https://www.gog.com/en/game/hades", "price": { "finalMoney": { "amount": "12.49", "currency": "EUR" }, "baseMoney": { "amount": "24.99", "currency": "EUR" } } }
        ] });
        let (o, shots) = parse_gog(&v, "hades").unwrap();
        assert!(shots.is_empty());
        assert_eq!((o.store.as_str(), o.price.as_str(), o.was.as_str(), o.off, o.cur.as_str()), ("GOG", "12,49 €", "24,99 €", 50, "EUR"));
        assert_eq!(o.url, "https://www.gog.com/en/game/hades");
        assert!(parse_gog(&v, "Hades III").is_none());
        assert!(parse_gog(&json!({}), "x").is_none());
    }

    #[test]
    fn gog_pictures_get_a_size() {
        let v = json!({ "products": [{ "title": "Deadlink", "storeLink": "x", "screenshots": ["https://images.gog-statics.com/ab_{formatter}.jpg", "https://evil.example/x_{formatter}.jpg"], "price": { "finalMoney": { "amount": "5.00", "currency": "USD" }, "baseMoney": { "amount": "5.00", "currency": "USD" } } }] });
        let (_, shots) = parse_gog(&v, "Deadlink").unwrap();
        assert_eq!(shots, vec!["https://images.gog-statics.com/ab_product_card_v2_mobile_slider_639.jpg"]);
    }

    #[test]
    fn game_pass_lists_give_ids_and_titles() {
        let l = json!([{ "siglId": "x", "title": "All PC Games" }, { "id": "9AAA" }, { "id": "9BBB" }, { "nope": 1 }]);
        assert_eq!(parse_gamepass_ids(&l), vec!["9AAA", "9BBB"]);
        let p = json!({ "Products": [{ "LocalizedProperties": [{ "ProductTitle": "Hades" }] }, { "LocalizedProperties": [] }] });
        assert_eq!(parse_gamepass_titles(&p), vec!["Hades"]);
    }

    #[test]
    fn store_numbers_have_names() {
        assert_eq!(store_name("25"), "Epic");
        assert_eq!(store_name("7"), "GOG");
        assert_eq!(store_name("999"), "Other store");
        assert_eq!(store_name("8"), "EA App");
        assert_eq!(store_logo("7"), "https://www.cheapshark.com/img/stores/logos/6.png");
        assert_eq!(store_logo("x"), "");
    }
}
