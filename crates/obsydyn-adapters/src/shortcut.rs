//! A shortcut chosen as a custom game (.lnk, .url): what it really starts.

use std::path::{Path, PathBuf};

/// The store links a .url may hold. Anything else (web pages, files) is not a game start.
const SCHEMES: [&str; 10] = ["steam", "com.epicgames.launcher", "heroic", "uplay", "battlenet", "origin", "origin2", "link2ea", "goggalaxy", "amazon-games"];

/// Whether this is a link one of the game stores opens.
pub fn store_link(url: &str) -> bool {
    url.split_once("://").is_some_and(|(s, rest)| !rest.is_empty() && SCHEMES.iter().any(|x| s.eq_ignore_ascii_case(x)))
        && !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"')
}

/// The `URL=` line of an internet shortcut, when it is a store's link.
pub fn url_target(text: &str) -> Option<String> {
    let url = text.lines().find_map(|l| l.trim().trim_start_matches('\u{feff}').strip_prefix("URL="))?.trim();
    store_link(url).then(|| url.to_string())
}

#[derive(Debug, PartialEq)]
pub struct Shortcut {
    /// a program, or a store link
    pub target: String,
    /// as written
    pub args: String,
    pub cwd: String,
}

fn lnk(bytes: &[u8]) -> Option<Shortcut> {
    let (target, args, cwd) = crate::pcapps::lnk_parts(bytes)?;
    // a working folder with %VARIABLES% would be taken literally: the program's own folder is used then
    let cwd = if cwd.contains('%') { String::new() } else { cwd };
    Some(Shortcut { target: target.to_string_lossy().into_owned(), args, cwd })
}

/// None: not a shortcut, the file is started as it is. An error says why a shortcut can't be a game.
pub fn resolve(path: &Path) -> Option<Result<Shortcut, &'static str>> {
    let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
    let read = || std::fs::read(path).ok().filter(|b| b.len() < 1 << 20);
    match ext.as_str() {
        "lnk" => Some(read().and_then(|b| lnk(&b)).filter(|s| PathBuf::from(&s.target).is_file()).ok_or("This shortcut does not lead to a program. Choose the game's program instead.")),
        "url" => Some(read().and_then(|b| url_target(&String::from_utf8_lossy(&b))).map(|target| Shortcut { target, args: String::new(), cwd: String::new() }).ok_or("This internet shortcut is not a game store's link. Choose the game's program instead.")),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_store_links_are_taken_from_an_internet_shortcut() {
        for u in ["steam://rungameid/367520", "com.epicgames.launcher://apps/x?action=launch", "heroic://launch/gog/1", "uplay://launch/5/0", "battlenet://Pro"] {
            assert_eq!(url_target(&format!("[InternetShortcut]\r\nURL={u}\r\nIconIndex=0\r\n")).as_deref(), Some(u));
        }
        for u in ["https://example.com", "file:///C:/x.exe", "steam:", "steam://a b", "ms-settings://x"] {
            assert_eq!(url_target(&format!("[InternetShortcut]\nURL={u}\n")), None, "{u}");
        }
    }

    #[test]
    fn a_shortcut_gives_program_options_and_working_folder() {
        // header, then the working folder and the arguments as UTF-16, the target in the link info
        let mut b = vec![0u8; 0x4c];
        b[0] = 0x4c;
        b[0x14..0x18].copy_from_slice(&(2u32 | 16 | 32 | 0x80).to_le_bytes());
        let target = b"C:\\Games\\x.exe\0";
        let mut info = vec![0u8; 0x1c];
        for (at, v) in [(0, 0x1c + target.len() + 1), (4, 0x1c), (8, 1), (16, 0x1c), (24, 0x1c + target.len())] { info[at..at + 4].copy_from_slice(&(v as u32).to_le_bytes()) }
        b.extend(info);
        b.extend_from_slice(target);
        b.push(0);
        for s in ["C:\\Games", "-windowed \"a b\""] {
            b.extend((s.encode_utf16().count() as u16).to_le_bytes());
            b.extend(s.encode_utf16().flat_map(|c| c.to_le_bytes()));
        }
        assert_eq!(lnk(&b), Some(Shortcut { target: "C:\\Games\\x.exe".into(), args: "-windowed \"a b\"".into(), cwd: "C:\\Games".into() }));
        assert_eq!(lnk(b"not a shortcut"), None);
        assert!(resolve(Path::new("game.exe")).is_none());
    }
}
