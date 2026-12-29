//! A game's picture as a data URL, for the Wrapped share card. A canvas that has drawn a picture from another origin
//! cannot be saved as a PNG unless that server sends CORS headers, and most art servers do not, so the card would
//! fall back to drawn scenery. The bytes come through here instead: https only, only from hosts the app already
//! takes art from, redirects checked the same way, size capped, and the answer must really be a picture.

use base64::Engine;
use std::io::Read;
use std::time::Duration;

const MAX_BYTES: u64 = 12 * 1024 * 1024;
const MAX_HOPS: usize = 4;
/// Art hosts the app already uses (stores, SteamGridDB, RecompLauncher's catalog, wikis), by domain; subdomains count.
const HOSTS: &[&str] = &[
    "steamstatic.com", "steamgriddb.com", "akamaihd.net", "githubusercontent.com", "github.com", "gog-statics.com", "epicgames.com",
    "wikimedia.org", "wikia.nocookie.net", "pcgamingwiki.com", "retroachievements.org", "recomplauncher.com", "microsoft.com", "xboxlive.com",
];

/// The host of an https URL when it is one the app takes art from (no user info, no port).
pub(crate) fn art_host(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://")?;
    let authority = rest.split(['/', '?', '#']).next()?;
    if authority.is_empty() || authority.contains('@') || authority.contains(':') || authority.contains('\\') { return None; }
    let host = authority.to_ascii_lowercase();
    HOSTS.iter().any(|h| host == *h || host.ends_with(&format!(".{h}"))).then_some(host)
}

/// The picture type when the bytes start like a PNG, JPEG, GIF or WebP.
pub(crate) fn sniff(b: &[u8]) -> Option<&'static str> {
    if b.starts_with(&[0x89, b'P', b'N', b'G']) { Some("image/png") }
    else if b.starts_with(&[0xFF, 0xD8, 0xFF]) { Some("image/jpeg") }
    else if b.starts_with(b"GIF8") { Some("image/gif") }
    else if b.len() > 12 && &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" { Some("image/webp") }
    else { None }
}

/// The next URL of a redirect: absolute https, or a path on the same host.
fn next_url(from_host: &str, loc: &str) -> String {
    if loc.starts_with('/') && !loc.starts_with("//") { format!("https://{from_host}{loc}") } else { loc.to_string() }
}

fn data_url(kind: &str, bytes: &[u8]) -> String {
    format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

pub fn fetch(url: &str) -> Result<String, String> {
    let (bytes, kind) = fetch_bytes(url)?;
    Ok(data_url(kind, &bytes))
}

fn fetch_bytes(url: &str) -> Result<(Vec<u8>, &'static str), String> {
    let agent = ureq::AgentBuilder::new().redirects(0).timeout(Duration::from_secs(12)).user_agent("Obsydyn/0.2 (game launcher)").build();
    let mut cur = url.to_string();
    for _ in 0..=MAX_HOPS {
        let host = art_host(&cur).ok_or("that picture is not from a place Obsydyn takes art from")?;
        let res = match agent.get(&cur).call() {
            Ok(r) => r,
            Err(ureq::Error::Status(code, r)) if (300..400).contains(&code) => r,
            Err(e) => return Err(e.to_string()),
        };
        if (300..400).contains(&res.status()) {
            let loc = res.header("location").ok_or("redirect without a place")?.to_string();
            cur = next_url(&host, &loc);
            continue;
        }
        let mut bytes = Vec::new();
        res.into_reader().take(MAX_BYTES + 1).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        if bytes.len() as u64 > MAX_BYTES { return Err("the picture is too large".into()); }
        let kind = sniff(&bytes).ok_or("that is not a picture")?;
        return Ok((bytes, kind));
    }
    Err("too many redirects".into())
}

/// Pictures at least this wide are shown as they are.
const SHARP_ENOUGH: u32 = 2560;
const SHARP_LOGO: u32 = 1200;

/// Steam keeps a double size of many pictures next to the normal one.
fn steam_2x(url: &str) -> Option<String> {
    if !url.contains("steamstatic.com/") { return None }
    let clean = url.split('?').next()?;
    let stem = clean.strip_suffix("/library_hero.jpg").map(|s| format!("{s}/library_hero_2x.jpg"));
    stem.or_else(|| clean.strip_suffix("/logo.png").map(|s| format!("{s}/logo_2x.png")))
}

/// A picture too small for a background or title logo, enlarged once (Lanczos, then a light sharpening).
/// `None` when it is large enough already. Logos (PNG) keep their transparency.
fn enlarge(bytes: &[u8], png: bool) -> Result<Option<(Vec<u8>, &'static str)>, String> {
    use image::{imageops, GenericImageView};
    let img = image::load_from_memory(bytes).map_err(|e| e.to_string())?;
    let (w, h) = img.dimensions();
    let enough = if png { SHARP_LOGO } else { SHARP_ENOUGH };
    if w >= enough || w == 0 || h == 0 { return Ok(None) }
    let nw = (w * 2).min(3840);
    let nh = (h as u64 * nw as u64 / w as u64) as u32;
    if nh > 4320 { return Ok(None) }
    let mut up = imageops::resize(&img.to_rgba8(), nw, nh, imageops::FilterType::Lanczos3);
    let soft = imageops::fast_blur(&up, 1.0);
    for (p, s) in up.pixels_mut().zip(soft.pixels()) {
        for c in 0..3 {
            let d = p[c] as i32 - s[c] as i32;
            if d.abs() > 2 { p[c] = (p[c] as i32 + d / 2).clamp(0, 255) as u8 }
        }
    }
    let mut out = std::io::Cursor::new(Vec::new());
    let up = image::DynamicImage::ImageRgba8(up);
    if png {
        up.write_to(&mut out, image::ImageFormat::Png).map_err(|e| e.to_string())?;
        return Ok(Some((out.into_inner(), "image/png")));
    }
    up.to_rgb8().write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 92)).map_err(|e| e.to_string())?;
    Ok(Some((out.into_inner(), "image/jpeg")))
}

/// The bytes of a picture: Steam's double size first where there is one, or a picture that came as a data URL.
pub(crate) fn source(src: &str) -> Result<Vec<u8>, String> {
    if let Some(rest) = src.strip_prefix("data:image/") {
        let b64 = rest.split_once(";base64,").ok_or("that is not a picture")?.1;
        if b64.len() as u64 > MAX_BYTES * 2 { return Err("the picture is too large".into()) }
        return base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string());
    }
    if let Some(Ok(x)) = steam_2x(src).map(|u| fetch_bytes(&u)) { return Ok(x.0) }
    Ok(fetch_bytes(src)?.0)
}

/// A better version of a background or logo as a data URL, kept in `cache`; "" when the picture at `url`
/// is good as it is. Steam's double size wins over enlarging.
pub fn sharp(url: &str, cache: &std::path::Path) -> Result<String, String> {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    url.hash(&mut h);
    let file = cache.join(format!("{:016x}", h.finish()));
    if let Ok(b) = std::fs::read(&file) {
        // an empty file: nothing to improve
        return Ok(sniff(&b).map(|k| data_url(k, &b)).unwrap_or_default());
    }
    let better = match steam_2x(url).and_then(|u| fetch_bytes(&u).ok()) {
        Some(x) => Some(x),
        None => {
            let (bytes, kind) = fetch_bytes(url)?;
            enlarge(&bytes, kind == "image/png")?
        }
    };
    let _ = std::fs::create_dir_all(cache);
    let _ = std::fs::write(&file, better.as_ref().map(|b| b.0.as_slice()).unwrap_or(&[]));
    Ok(better.map(|(b, k)| data_url(k, &b)).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_small_picture_is_enlarged_once_and_a_large_one_left_alone() {
        let png = |w: u32, h: u32| { let mut o = std::io::Cursor::new(Vec::new()); image::DynamicImage::new_rgba8(w, h).write_to(&mut o, image::ImageFormat::Png).unwrap(); o.into_inner() };
        let (big, kind) = enlarge(&png(640, 100), true).unwrap().unwrap();
        assert_eq!(kind, "image/png");
        assert_eq!(image::load_from_memory(&big).unwrap().to_rgba8().dimensions(), (1280, 200));
        assert!(enlarge(&png(1280, 100), true).unwrap().is_none());
        assert_eq!(steam_2x("https://cdn.cloudflare.steamstatic.com/steam/apps/1/library_hero.jpg").unwrap(), "https://cdn.cloudflare.steamstatic.com/steam/apps/1/library_hero_2x.jpg");
        assert!(steam_2x("https://cdn2.steamgriddb.com/hero/x.jpg").is_none());
    }

    #[test]
    fn only_https_art_hosts() {
        assert!(art_host("https://cdn.cloudflare.steamstatic.com/steam/apps/1/library_600x900_2x.jpg").is_some());
        assert!(art_host("https://shared.akamai.steamstatic.com/store_item_assets/a.jpg").is_some());
        assert!(art_host("https://cdn2.steamgriddb.com/grid/x.png").is_some());
        assert!(art_host("https://raw.githubusercontent.com/a/b/c.png").is_some());
        assert!(art_host("http://cdn.cloudflare.steamstatic.com/a.jpg").is_none());
        assert!(art_host("https://evil.example/steamstatic.com/a.jpg").is_none());
        assert!(art_host("https://steamstatic.com.evil.example/a.jpg").is_none());
        assert!(art_host("https://notsteamstatic.com/a.jpg").is_none());
        assert!(art_host("https://steamstatic.com@evil.example/a.jpg").is_none());
        assert!(art_host("https://127.0.0.1/a.jpg").is_none());
        assert!(art_host("https://localhost:8080/a.jpg").is_none());
        assert!(art_host("file:///C:/a.jpg").is_none());
        assert!(art_host("data:image/png;base64,AAAA").is_none());
    }

    #[test]
    fn pictures_are_told_by_their_bytes() {
        assert_eq!(sniff(&[0x89, b'P', b'N', b'G', 13, 10]), Some("image/png"));
        assert_eq!(sniff(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        assert_eq!(sniff(b"RIFF\0\0\0\0WEBPVP8 "), Some("image/webp"));
        assert_eq!(sniff(b"<svg xmlns='http://www.w3.org/2000/svg'/>"), None);
        assert_eq!(sniff(b"<html></html>"), None);
    }

    /// Needs the internet: `cargo test -p obsydyn-app live_cover -- --ignored`
    #[test]
    #[ignore]
    fn live_cover() {
        let d = fetch("https://cdn.cloudflare.steamstatic.com/steam/apps/526870/library_600x900_2x.jpg").unwrap();
        assert!(d.starts_with("data:image/jpeg;base64,") && d.len() > 20_000);
        assert!(fetch("https://example.com/").is_err());
    }

    #[test]
    fn relative_redirects_stay_on_the_host() {
        assert_eq!(next_url("cdn.example.com", "/a/b.jpg"), "https://cdn.example.com/a/b.jpg");
        assert_eq!(next_url("cdn.example.com", "//evil.example/a.jpg"), "//evil.example/a.jpg");
    }
}
