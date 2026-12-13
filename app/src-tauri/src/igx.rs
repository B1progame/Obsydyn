//! Instant Gaming (a key reseller), read only in the ways its robots.txt allows: the public sitemaps to find a
//! game's product page, and that one page when the person opens the game. The price is read from the page's
//! structured data (schema.org Offer), never from the layout. Their search pages are not touched: robots.txt
//! disallows them. Everything fetched is treated as untrusted text: ids and slugs are validated, prices bounded.
//! Politeness: a descriptive User-Agent, no cookies or personal data, one request at most every 3 seconds,
//! the sitemap index kept on disk for 4 days and a price kept for 3 hours.
use crate::storex::Offer;
use std::io::Read;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

const UA: &str = concat!("Obsydyn/", env!("CARGO_PKG_VERSION"), " (game launcher)");
const SITEMAP: &str = "https://www.instant-gaming.com/sitemap_ig.xml";
const HOST: &str = "https://www.instant-gaming.com/";

static LAST: Mutex<Option<Instant>> = Mutex::new(None);
static BUILD: Mutex<()> = Mutex::new(());
static PRICES: Mutex<Vec<(String, Instant, Option<Offer>)>> = Mutex::new(Vec::new());

fn get_text(url: &str, max: u64) -> Result<String, String> {
    if !url.starts_with(HOST) { return Err("not an Instant Gaming address".into()) }
    {
        let mut last = LAST.lock().map_err(|_| "busy")?;
        if let Some(t) = *last {
            let gap = Duration::from_secs(3);
            if t.elapsed() < gap { std::thread::sleep(gap - t.elapsed()) }
        }
        *last = Some(Instant::now());
    }
    let mut body = String::new();
    ureq::get(url).set("User-Agent", UA).timeout(Duration::from_secs(60)).call().map_err(|e| e.to_string())?.into_reader().take(max).read_to_string(&mut body).map_err(|e| e.to_string())?;
    Ok(body)
}

/// `(id, slug)` of every product page named in a sitemap (the French pages are the ones the sitemaps list).
pub fn parse_locs(xml: &str) -> Vec<(u64, String)> {
    let mut out = vec![];
    let mut rest = xml;
    while let Some(a) = rest.find("<loc>") {
        let Some(b) = rest[a..].find("</loc>") else { break };
        let url = &rest[a + 5..a + b];
        rest = &rest[a + b + 6..];
        let Some(p) = url.strip_prefix("https://www.instant-gaming.com/fr/") else { continue };
        let Some((id, tail)) = p.trim_end_matches('/').split_once("-acheter-") else { continue };
        let Ok(id) = id.parse::<u64>() else { continue };
        if !tail.is_empty() && tail.len() < 200 && tail.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-') { out.push((id, tail.to_string())) }
    }
    out
}

fn slugify(s: &str) -> String {
    let mut out = String::new();
    for c in s.chars() {
        if c.is_ascii_alphanumeric() { out.push(c.to_ascii_lowercase()) } else if !out.ends_with('-') { out.push('-') }
    }
    out.trim_matches('-').to_string()
}

/// The PC key of this exact game: its slug is the title's, then "pc ...". Steam keys first, then the lowest id.
pub fn pick(index: &[(u64, String)], title: &str) -> Option<(u64, String)> {
    let t = slugify(title);
    if t.len() < 2 { return None }
    index.iter().filter_map(|(id, slug)| {
        let rest = slug.strip_prefix(t.as_str())?.strip_prefix('-')?;
        let tokens: Vec<&str> = rest.split('-').collect();
        if tokens[0] != "pc" { return None }
        let rank = if tokens.contains(&"steam") { 0 } else { 1 };
        Some((rank, *id, slug.clone()))
    }).min_by_key(|(r, id, _)| (*r, *id)).map(|(_, id, slug)| (id, slug))
}

/// Price and currency from the page's schema.org Offer (microdata), or from JSON-LD when it has one.
pub fn parse_page(html: &str) -> Option<(f64, String)> {
    let html = &html[..html.len().min(3_000_000)];
    let after = |key: &str, from: usize| -> Option<String> {
        let i = html[from..].find(key)? + from + key.len();
        let seg = &html[i..(i + 160).min(html.len())];
        let seg = seg.get(..seg.find('>').unwrap_or(seg.len()))?;
        let v = seg.split("content=\"").nth(1)?.split('"').next()?;
        Some(v.to_string())
    };
    let (price, cur) = match (after("itemprop=\"price\"", 0), after("itemprop=\"priceCurrency\"", 0)) {
        (Some(p), Some(c)) => (p, c),
        _ => {
            let grab = |k: &str| -> Option<String> { let i = html.find(k)? + k.len(); Some(html[i..].trim_start_matches([' ', '"']).split('"').next()?.to_string()) };
            (grab("\"price\":")?, grab("\"priceCurrency\":")?)
        }
    };
    let p: f64 = price.replace(',', ".").parse().ok()?;
    if !(p > 0.0 && p < 1000.0) || cur.len() != 3 || !cur.chars().all(|c| c.is_ascii_uppercase()) { return None }
    Some((p, cur))
}

fn money(p: f64, cur: &str) -> String {
    let c = (p * 100.0).round() as i64;
    match cur { "EUR" => format!("{},{:02} €", c / 100, c % 100), "USD" => format!("${}.{:02}", c / 100, c % 100), "GBP" => format!("£{}.{:02}", c / 100, c % 100), o => format!("{}.{:02} {o}", c / 100, c % 100) }
}

fn load_index(dir: &Path) -> Result<Vec<(u64, String)>, String> {
    let file = dir.join("ig_index.tsv");
    let fresh = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok()).is_some_and(|d| d < Duration::from_secs(4 * 86400));
    let read = || -> Vec<(u64, String)> {
        std::fs::read_to_string(&file).unwrap_or_default().lines().filter_map(|l| { let (a, b) = l.split_once('\t')?; Some((a.parse().ok()?, b.to_string())) }).collect()
    };
    if fresh { let l = read(); if !l.is_empty() { return Ok(l) } }
    let _one = BUILD.lock().map_err(|_| "busy")?;
    // another call may have built it while this one waited
    if std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| SystemTime::now().duration_since(t).ok()).is_some_and(|d| d < Duration::from_secs(60)) { let l = read(); if !l.is_empty() { return Ok(l) } }
    let built = (|| -> Result<Vec<(u64, String)>, String> {
        let index = get_text(SITEMAP, 2_000_000)?;
        let mut all = vec![];
        for loc in index.split("<loc>").skip(1).filter_map(|s| s.split("</loc>").next()).filter(|u| u.starts_with(HOST) && u.contains("sitemap_ig_products")).take(6) {
            all.extend(parse_locs(&get_text(loc, 40_000_000)?));
        }
        if all.is_empty() { Err("no products in the sitemaps".to_string()) } else { Ok(all) }
    })();
    match built {
        Ok(all) => {
            let _ = std::fs::create_dir_all(dir);
            let _ = std::fs::write(&file, all.iter().map(|(i, s)| format!("{i}\t{s}\n")).collect::<String>());
            Ok(all)
        }
        // the network failed: an old index is better than none
        Err(e) => { let l = read(); if l.is_empty() { Err(e) } else { Ok(l) } }
    }
}

/// The game's price at Instant Gaming, if it has a PC key for exactly this title.
pub fn offer(dir: &Path, title: &str) -> Result<Option<Offer>, String> {
    let key = slugify(title);
    if let Ok(c) = PRICES.lock() {
        if let Some((_, t, o)) = c.iter().find(|(k, t, _)| *k == key && t.elapsed() < Duration::from_secs(3 * 3600)) { let _ = t; return Ok(o.clone()) }
    }
    let index = load_index(dir)?;
    let result = match pick(&index, title) {
        None => None,
        Some((id, slug)) => {
            let html = get_text(&format!("{HOST}fr/{id}-acheter-{slug}/"), 3_000_000)?;
            parse_page(&html).map(|(p, cur)| Offer {
                store: "Instant Gaming".into(),
                logo: String::new(),
                cur: cur.clone(),
                note: "Key reseller".into(),
                price: money(p, &cur),
                was: String::new(),
                off: 0,
                cents: (p * 100.0).round() as i64,
                url: format!("{HOST}en/{id}-buy-{slug}/"),
            })
        }
    };
    if let Ok(mut c) = PRICES.lock() { c.retain(|(k, _, _)| *k != key); c.push((key, Instant::now(), result.clone())); if c.len() > 100 { c.remove(0); } }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SITEMAP_XML: &str = r#"<urlset><url><loc>https://www.instant-gaming.com/fr/840-acheter-cyberpunk-2077-pc-jeu-gog-com/</loc></url><url><loc>https://www.instant-gaming.com/fr/3578-acheter-cyberpunk-2077-xbox-one-xbox-series-x-s-jeu-microsoft-store-europe/</loc></url><url><loc>https://www.instant-gaming.com/fr/9-acheter-cyberpunk-2077-pc-jeu-steam/</loc></url><url><loc>https://www.instant-gaming.com/fr/77-acheter-cyberpunk-2077-phantom-liberty-dlc-pc-jeu-steam/</loc></url><url><loc>https://evil.example/fr/1-acheter-x/</loc></url><url><loc>https://www.instant-gaming.com/fr/abc-acheter-x/</loc></url><url><loc>https://www.instant-gaming.com/fr/5-acheter-Bad_Slug/</loc></url></urlset>"#;

    #[test]
    fn sitemap_addresses_become_ids_and_slugs() {
        let l = parse_locs(SITEMAP_XML);
        assert_eq!(l.len(), 4);
        assert_eq!(l[0], (840, "cyberpunk-2077-pc-jeu-gog-com".to_string()));
    }

    #[test]
    fn the_pc_key_of_the_exact_title_is_chosen() {
        let l = parse_locs(SITEMAP_XML);
        // Steam first, no console key, no DLC
        assert_eq!(pick(&l, "Cyberpunk 2077™").map(|x| x.0), Some(9));
        assert_eq!(pick(&l, "Cyberpunk"), None);
        assert_eq!(pick(&l, "Cyberpunk 2077: Phantom Liberty").map(|x| x.0), None);
        assert_eq!(pick(&[(840, "cyberpunk-2077-pc-jeu-gog-com".into())], "cyberpunk 2077").map(|x| x.0), Some(840));
        assert_eq!(pick(&l, ""), None);
    }

    #[test]
    fn the_price_comes_from_structured_data() {
        let micro = r#"<div itemprop="offers" itemtype="https://schema.org/Offer"><meta itemprop="priceCurrency" content="EUR" /><meta itemprop="price" content="31.39" data-price-eur="31.39" /></div>"#;
        assert_eq!(parse_page(micro), Some((31.39, "EUR".to_string())));
        let ld = r#"<script type="application/ld+json">{"@type":"Offer","priceCurrency":"USD","price":"12.50"}</script>"#;
        assert_eq!(parse_page(ld), Some((12.5, "USD".to_string())));
        assert_eq!(parse_page(r#"<meta itemprop="price" content="-3" /><meta itemprop="priceCurrency" content="EUR" />"#), None);
        assert_eq!(parse_page(r#"<meta itemprop="price" content="9.99" /><meta itemprop="priceCurrency" content="euro" />"#), None);
        assert_eq!(parse_page("<html>nothing</html>"), None);
        assert_eq!(money(31.39, "EUR"), "31,39 €");
    }

    /// Live check (downloads the sitemaps): cargo test -p obsydyn-app live_instant_gaming -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_instant_gaming_price() {
        let dir = std::env::temp_dir().join("obs-ig-live");
        let o = offer(&dir, "Hades").unwrap();
        println!("{o:?}");
        assert!(o.is_some_and(|o| o.cents > 0));
    }

    #[test]
    fn only_their_own_addresses_are_fetched() {
        assert!(get_text("https://evil.example/", 10).is_err());
    }
}
