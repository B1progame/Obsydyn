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

pub fn fetch(url: &str) -> Result<String, String> {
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
        return Ok(format!("data:{kind};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes)));
    }
    Err("too many redirects".into())
}

#[cfg(test)]
mod tests {
    use super::*;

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
