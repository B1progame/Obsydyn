//! Cloud save status, from what Steam itself keeps on this PC: `userdata/<user>/<appid>/remotecache.vdf`
//! lists each cloud file with a `syncstate`. Nothing is sent anywhere and no token file is read.
//! Epic, GOG and others keep no documented local sync state, so they report nothing.

/// Some(true): every cloud file of the game is in sync; Some(false): at least one is not; None: no cloud files known.
pub fn parse_remotecache(vdf: &str) -> Option<bool> {
    let states: Vec<&str> = vdf.lines().filter_map(|l| {
        let mut q = l.split('"').filter(|s| !s.trim().is_empty());
        (q.next()? == "syncstate").then(|| q.next()).flatten()
    }).collect();
    if states.is_empty() { None } else { Some(states.iter().all(|s| *s == "1")) }
}

pub fn steam_status(appid: &str) -> Option<bool> {
    if !appid.chars().all(|c| c.is_ascii_digit()) || appid.is_empty() { return None }
    let mut best: Option<bool> = None;
    for r in crate::sources::steam_roots() {
        for u in std::fs::read_dir(r.join("userdata")).into_iter().flatten().flatten() {
            if let Ok(t) = std::fs::read_to_string(u.path().join(appid).join("remotecache.vdf")) {
                if let Some(s) = parse_remotecache(&t) { best = Some(best.unwrap_or(true) && s) }
            }
        }
    }
    best
}

/// "Cloud saved", "Not synced yet", or nothing when it cannot be told.
#[tauri::command(async)]
pub fn cloud_status(game: String) -> Option<&'static str> {
    let appid = game.strip_prefix("steam:")?;
    steam_status(appid).map(|ok| if ok { "Cloud saved" } else { "Not synced yet" })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_state_is_read_from_remotecache() {
        let ok = "\"620\"\n{\n\t\"save.dat\"\n\t{\n\t\t\"root\"\t\t\"0\"\n\t\t\"syncstate\"\t\t\"1\"\n\t}\n}";
        assert_eq!(parse_remotecache(ok), Some(true));
        assert_eq!(parse_remotecache(&ok.replace("\"1\"", "\"3\"")), Some(false));
        assert_eq!(parse_remotecache("\"620\"\n{\n}"), None);
        assert_eq!(steam_status("../x"), None);
    }
}
