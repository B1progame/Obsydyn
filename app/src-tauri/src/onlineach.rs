//! Real achievement lists for games that have no list on this PC, found online without any login or key,
//! and trophy files written by recompiled PlayStation games (`_trophy` folders).
//! Only a game's name (to find its Steam app id) or the app id itself is ever sent. Results are kept on disk.
use crate::trophies::{GameTrophies, Trophy};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Lower case letters and digits only, without "(...)" and edition words, to compare names.
pub fn norm(t: &str) -> String {
    let mut s = String::new();
    let mut depth = 0;
    for c in t.chars() {
        match c { '(' | '[' => depth += 1, ')' | ']' => depth = (depth - 1).max(0), c if depth == 0 && c.is_alphanumeric() => s.extend(c.to_lowercase()), _ => {} }
    }
    for w in ["gameoftheyearedition", "definitiveedition", "completeedition", "deluxeedition", "remastered", "goty"] {
        if s.len() > w.len() + 2 { if let Some(x) = s.strip_suffix(w) { s = x.to_string() } }
    }
    s
}

/// Steam games that left the store (so no search finds them) but whose achievement list is still public.
const KNOWN: &[(&str, &str)] = &[("rocketleague", "252950")];

/// The Steam app id whose name is exactly this one, from the built-in list or Steam's public searches.
fn find_id(title: &str) -> Result<Option<String>, ()> {
    let want = norm(title);
    if want.len() < 3 { return Ok(None) }
    if let Some((_, id)) = KNOWN.iter().find(|(n, _)| *n == want) { return Ok(Some((*id).into())) }
    let q: String = title.chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect::<String>().split_whitespace().collect::<Vec<_>>().join("%20");
    let v: serde_json::Value = match ureq::get(&format!("https://store.steampowered.com/api/storesearch/?term={q}&cc=us&l=english")).timeout(std::time::Duration::from_secs(8)).call() {
        Ok(r) => r.into_json().map_err(|_| ())?,
        Err(ureq::Error::Status(..)) => return Ok(None),
        Err(_) => return Err(()),
    };
    Ok(pick_id(&v, &want))
}

/// The id of the store result named exactly like the wanted name (only apps, never DLC or soundtracks).
fn pick_id(v: &serde_json::Value, want: &str) -> Option<String> {
    v["items"].as_array()?.iter().find(|i| i["type"].as_str().unwrap_or("app") == "app" && i["name"].as_str().map(norm).as_deref() == Some(want)).and_then(|i| i["id"].as_u64().map(|n| n.to_string()))
}

/// Looks up each game ((library id, title, Steam app id if it is a Steam game)) and returns the real list of
/// every game that has one. The lists carry nothing earned: the source is "online", the room says so.
pub fn online(games: &[(String, String, String)], lang: &str, cache: &Path) -> Vec<GameTrophies> {
    let idx = cache.join("online_ids.json");
    // title -> [app id or "" when nothing was found, when it was looked up (Unix seconds)]
    let mut ids: BTreeMap<String, (String, u64)> = std::fs::read_to_string(&idx).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (mut out, mut changed, mut fails) = (Vec::new(), false, 0);
    for (id, title, native) in games {
        let key = norm(title);
        let appid = if !native.is_empty() && native.chars().all(|c| c.is_ascii_digit()) { native.clone() } else {
            match ids.get(&key) {
                // a found id is kept for good, "not found" is tried again after two weeks
                Some((a, t)) if !a.is_empty() || now.saturating_sub(*t) < 14 * 86400 => a.clone(),
                _ if fails >= 3 => continue,
                _ => match find_id(title) {
                    Ok(a) => { let a = a.unwrap_or_default(); ids.insert(key, (a.clone(), now)); changed = true; a }
                    Err(()) => { fails += 1; continue }
                },
            }
        };
        if appid.is_empty() { continue }
        let (list, rarity) = crate::trophies::steam_public(&appid, lang, cache);
        if list.is_empty() { continue }
        out.push(GameTrophies { game: id.clone(), appid, list, source: "online".into(), title: title.clone(), image: String::new(), rarity });
    }
    if changed {
        let _ = std::fs::create_dir_all(cache);
        if let Ok(t) = serde_json::to_string(&ids) { let _ = std::fs::write(&idx, t); }
    }
    out
}

// ------------------------------------------------------------------ recompiled PlayStation games

/// 100-nanosecond-free tick of the PlayStation runtime (microseconds since 0001-01-01 UTC) as Unix seconds.
fn tick_to_unix(tick: u64) -> u64 { (tick / 1000).saturating_sub(62_135_596_800_000) / 1000 }

/// "<id> <tick>" lines of a recomp runtime's trophy file.
fn parse_trophy_file(text: &str) -> Vec<(String, u64)> {
    text.lines().filter_map(|l| {
        let mut p = l.split_whitespace();
        let id = p.next()?;
        let tick: u64 = p.next()?.parse().ok()?;
        id.chars().all(|c| c.is_ascii_digit()).then(|| (id.to_string(), tick_to_unix(tick)))
    }).collect()
}

/// Every `_trophy` folder below `dir` (a few levels, a bounded number of folders looked at).
fn trophy_dirs(dir: &Path) -> Vec<PathBuf> {
    let (mut out, mut stack, mut seen) = (Vec::new(), vec![(dir.to_path_buf(), 0u32)], 0u32);
    while let Some((d, depth)) = stack.pop() {
        for e in std::fs::read_dir(&d).into_iter().flatten().flatten() {
            seen += 1;
            if seen > 3000 { return out }
            let Ok(t) = e.file_type() else { continue };
            if !t.is_dir() { continue }
            if e.file_name() == "_trophy" { out.push(e.path()) } else if depth < 3 { stack.push((e.path(), depth + 1)) }
        }
    }
    out
}

/// The earned trophies a recompiled game wrote next to itself. Games are (library id, title, folder to look in);
/// the folder and up to three above it are searched. Names are not in these files: "Trophy 5".
pub fn recomp(games: &[(String, String, String)]) -> Vec<GameTrophies> {
    let mut out = Vec::new();
    for (id, title, dir) in games {
        let mut found = Vec::new();
        let mut d = PathBuf::from(dir);
        for _ in 0..4 {
            if d.parent().is_none() || d.to_string_lossy().len() < 4 { break }
            found = trophy_dirs(&d);
            if !found.is_empty() { break }
            if !d.pop() { break }
        }
        let mut earned: BTreeMap<u64, u64> = BTreeMap::new();
        for f in found {
            for e in std::fs::read_dir(&f).into_iter().flatten().flatten() {
                let n = e.file_name().to_string_lossy().to_string();
                if !n.ends_with(".txt") || n.ends_with(".stats.txt") { continue }
                let Ok(text) = std::fs::read_to_string(e.path()) else { continue };
                for (k, t) in parse_trophy_file(&text) { if let Ok(k) = k.parse::<u64>() { earned.entry(k).or_insert(t); } }
            }
        }
        if earned.is_empty() { continue }
        let list = earned.into_iter().map(|(k, t)| Trophy { id: k.to_string(), name: format!("Trophy {k}"), desc: String::new(), hidden: false, icon: String::new(), icon_gray: String::new(), earned: Some(t), tier: None }).collect();
        out.push(GameTrophies { game: id.clone(), appid: id.clone(), list, source: "recomp".into(), title: title.clone(), image: String::new(), rarity: BTreeMap::new() });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_compared_loosely() {
        assert_eq!(norm("Rocket League®"), "rocketleague");
        assert_eq!(norm("Hades (Early Access)"), "hades");
        assert_eq!(norm("Dark Souls Remastered"), "darksouls");
    }

    #[test]
    fn picks_only_the_exactly_named_app() {
        let v: serde_json::Value = serde_json::from_str(r#"{"items":[{"type":"app","name":"Hades II","id":1145350},{"type":"sub","name":"Hades","id":9},{"type":"app","name":"Hades","id":1145360}]}"#).unwrap();
        assert_eq!(pick_id(&v, "hades").as_deref(), Some("1145360"));
        assert_eq!(pick_id(&v, "hades3"), None);
        assert_eq!(find_id("Rocket League").unwrap().as_deref(), Some("252950"));
    }

    #[test]
    fn reads_a_recomp_trophy_file() {
        // 2026-12-10 12:00:00 UTC = 1796904000 s
        let tick = (1_796_904_000u64 * 1000 + 62_135_596_800_000) * 1000;
        let got = parse_trophy_file(&format!("5 {tick}\n11 {tick}\nbad line\n"));
        assert_eq!(got, vec![("5".to_string(), 1_796_904_000), ("11".to_string(), 1_796_904_000)]);
    }

    #[test]
    fn finds_trophies_above_the_exe_folder() {
        let t = tempfile::tempdir().unwrap();
        let tdir = t.path().join("Game/Output/anykyty/_trophy");
        std::fs::create_dir_all(&tdir).unwrap();
        let tick = (1_796_904_000u64 * 1000 + 62_135_596_800_000) * 1000;
        std::fs::write(tdir.join("268435456_0.txt"), format!("34 {tick}\n")).unwrap();
        std::fs::write(tdir.join("268435456_0.stats.txt"), "34 7\n").unwrap();
        std::fs::create_dir_all(t.path().join("Game/Build/Run")).unwrap();
        let r = recomp(&[("g1".into(), "Astro".into(), t.path().join("Game/Build/Run").to_string_lossy().into())]);
        assert_eq!(r.len(), 1);
        assert_eq!(r[0].list.len(), 1);
        assert_eq!(r[0].list[0].earned, Some(1_796_904_000));
        assert_eq!(r[0].source, "recomp");
    }
}
