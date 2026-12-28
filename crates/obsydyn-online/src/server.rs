use crate::{Error, Result};

/// A checked server origin such as `https://online.example.org`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Server {
    secure: bool,
    host: String,
    port: u16,
}

impl Server {
    /// Accepts `https://host[:port]`, and `http://` only for localhost, 127.0.0.1 or [::1].
    pub fn parse(address: &str) -> Result<Server> {
        let address = address.trim();
        let (secure, rest) = if let Some(r) = address.strip_prefix("https://") {
            (true, r)
        } else if let Some(r) = address.strip_prefix("http://") {
            (false, r)
        } else {
            return Err(Error::BadServer);
        };
        let rest = rest.strip_suffix('/').unwrap_or(rest);
        let (host, port) = match rest.strip_prefix('[') {
            Some(v6) => {
                let (h, after) = v6.split_once(']').ok_or(Error::BadServer)?;
                if h.is_empty() || !h.chars().all(|c| c.is_ascii_hexdigit() || c == ':') {
                    return Err(Error::BadServer);
                }
                let port = match after {
                    "" => None,
                    a => Some(a.strip_prefix(':').ok_or(Error::BadServer)?),
                };
                (format!("[{h}]"), port)
            }
            None => {
                let (h, port) = match rest.split_once(':') {
                    Some((h, p)) => (h, Some(p)),
                    None => (rest, None),
                };
                if h.is_empty() || !h.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-') {
                    return Err(Error::BadServer);
                }
                (h.to_ascii_lowercase(), port)
            }
        };
        let port = match port {
            Some(p) => p.parse::<u16>().ok().filter(|p| *p != 0).ok_or(Error::BadServer)?,
            None => if secure { 443 } else { 80 },
        };
        if !secure && !matches!(host.as_str(), "localhost" | "127.0.0.1" | "[::1]") {
            return Err(Error::BadServer);
        }
        Ok(Server { secure, host, port })
    }

    fn authority(&self) -> String {
        if self.port == if self.secure { 443 } else { 80 } {
            self.host.clone()
        } else {
            format!("{}:{}", self.host, self.port)
        }
    }

    pub fn origin(&self) -> String {
        format!("{}://{}", if self.secure { "https" } else { "http" }, self.authority())
    }

    pub(crate) fn ws_url(&self) -> String {
        format!("{}://{}/api/ws", if self.secure { "wss" } else { "ws" }, self.authority())
    }

    /// Host without brackets, for name resolution.
    pub(crate) fn socket_target(&self) -> (&str, u16) {
        (self.host.trim_start_matches('[').trim_end_matches(']'), self.port)
    }
}

/// A link the app may show or open: https, or http on localhost. Path and fragment are allowed.
pub(crate) fn safe_link(url: &str) -> bool {
    if url.len() > 512 || url.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\') {
        return false;
    }
    let Some(start) = url.find("://").map(|i| i + 3) else { return false };
    let end = url[start..].find(['/', '?', '#']).map_or(url.len(), |i| start + i);
    Server::parse(&url[..end]).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_https_or_local_http() {
        for ok in ["https://a.example.org", "https://a.example.org:8443/", "http://localhost:8799", "http://127.0.0.1", "http://[::1]:8787"] {
            assert!(Server::parse(ok).is_ok(), "{ok}");
        }
        for bad in ["http://example.org", "ws://localhost", "example.org", "https://", "https://u:p@example.org", "https://a.org/path",
            "https://a.org?x=1", "http://localhost.evil.com", "http://localhost@evil.com", "https://a.org:0", "https://a.org:99999", "https://[zz]",
            "https://a.org#x", "https://a%2eorg", "https://a b.org", "https://a.org\\@evil.com", "https://ä.org", "https://a.org:80@evil.com",
            "https://[::1]x", "http://127.0.0.2", "http://0.0.0.0", "HTTPS://a.org", "file://localhost", "https://a.org//"] {
            assert!(Server::parse(bad).is_err(), "{bad}");
        }
        assert_eq!(Server::parse("https://A.org:443").unwrap().origin(), "https://a.org");
        assert_eq!(Server::parse("http://localhost:8799").unwrap().ws_url(), "ws://localhost:8799/api/ws");
    }

    #[test]
    fn links_to_show() {
        assert!(safe_link("https://x.org/#/link/ABCD-EFGH"));
        assert!(safe_link("http://localhost:8787/#/link"));
        for bad in ["javascript:alert(1)", "http://evil.com/#/link", "file:///c:/x", "https://a.org/ x"] {
            assert!(!safe_link(bad), "{bad}");
        }
    }
}
