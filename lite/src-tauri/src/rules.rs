//! The rules that decide what the server's webview may do. The address a person types is checked by
//! web/address.mjs (shared with the Linux shell); here is what the shell itself holds on to.

use tauri::Url;

/// `scheme://host[:port]` of an https page (http for this computer only, in a test build).
pub fn origin_of(url: &str, dev: bool) -> Option<String> {
    let u = Url::parse(url).ok()?;
    let local = matches!(u.host_str(), Some("localhost" | "127.0.0.1"));
    if !(u.scheme() == "https" || (dev && local && u.scheme() == "http")) { return None }
    if !u.username().is_empty() || u.password().is_some() { return None }
    Some(u.origin().ascii_serialization())
}

/// Only the saved server is shown inside.
pub fn same_server(url: &str, saved: &str, dev: bool) -> bool { !saved.is_empty() && origin_of(url, dev).as_deref() == Some(saved) }

/// The step of a sign-in mail that leads back to the server.
pub fn mail_step(url: &str) -> bool {
    Url::parse(url).is_ok_and(|u| {
        u.scheme() == "https" && u.username().is_empty() && u.path().starts_with("/__/auth/")
            && u.host_str().and_then(|h| h.strip_suffix(".firebaseapp.com")).is_some_and(|p| !p.is_empty() && !p.contains('.'))
    })
}

/// What may be handed to the normal browser.
pub fn web_link(url: &str) -> bool { Url::parse(url).is_ok_and(|u| matches!(u.scheme(), "http" | "https")) }

/// "0.2.0-beta.28.1" against "0.2.0-beta.27.3": is the first newer? A release is newer than its betas.
pub fn newer(a: &str, b: &str) -> bool {
    let parts = |v: &str| {
        let (core, pre) = v.split_once('-').map_or((v, None), |(c, p)| (c, Some(p)));
        let nums = |s: &str| s.split('.').filter_map(|x| x.parse::<u64>().ok()).collect::<Vec<_>>();
        (nums(core), pre.is_none(), pre.map(nums).unwrap_or_default())
    };
    parts(a) > parts(b)
}

#[cfg(test)]
mod tests {
    use super::*;
    const S: &str = "https://hub.example.org";

    #[test]
    fn only_the_saved_server_is_inside() {
        assert!(same_server("https://hub.example.org/#/home", S, false));
        for url in ["http://hub.example.org/", "https://hub.example.org.evil.example/", "https://evil.example/",
            "https://hub.example.org@evil.example/", "https://a@hub.example.org/", "https://hub.example.org:444/",
            "javascript:alert(1)", "data:text/html,x", "file:///c:/x"] {
            assert!(!same_server(url, S, false), "{url}");
        }
        assert!(!same_server("http://localhost:8787/", "http://localhost:8787", false));
        assert!(same_server("http://localhost:8787/x", "http://localhost:8787", true));
        assert!(!same_server("https://evil.example/", "", false));
    }

    #[test]
    fn mail_and_web_links() {
        assert!(mail_step("https://my-proj.firebaseapp.com/__/auth/action?a=1"));
        assert!(!mail_step("https://a.b.firebaseapp.com/__/auth/x"));
        assert!(!mail_step("https://firebaseapp.com.evil.example/__/auth/x"));
        assert!(web_link("https://example.org/") && !web_link("javascript:alert(1)") && !web_link("file:///x") && !web_link("ms-settings:x"));
    }

    #[test]
    fn versions() {
        assert!(newer("0.2.0-beta.28", "0.2.0-beta.27.3"));
        assert!(newer("0.2.0", "0.2.0-beta.99"));
        assert!(!newer("0.2.0-beta.27.3", "0.2.0-beta.27.3"));
        assert!(!newer("0.1.9", "0.2.0-beta.1"));
    }
}
