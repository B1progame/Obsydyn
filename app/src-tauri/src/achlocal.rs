//! Achievements that live in files on this PC, outside Steam's own: the save files of Steam emulators
//! (Goldberg, GSE, CODEX, RUNE, OnlineFix), used for LAN and offline play, and RPCS3's PlayStation 3
//! trophies. Only files are read; names and pictures of Steam achievements come from Steam.
use crate::trophies::{GameTrophies, Trophy};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

fn get(url: &str) -> Option<Value> {
    ureq::get(url).timeout(std::time::Duration::from_secs(8)).call().ok()?.into_json().ok()
}

// ------------------------------------------------------------------ Steam emulators

/// What an emulator's save says was earned: Steam's name of each achievement, with the time (0 unknown).
type Earned = BTreeMap<String, u64>;

/// Goldberg and GSE: `{"ACH_NAME": {"earned": true, "earned_time": 1700000000}}`.
fn goldberg(text: &str) -> Earned {
    let mut out = Earned::new();
    let Ok(Value::Object(m)) = serde_json::from_str::<Value>(text) else { return out };
    for (k, v) in m {
        if v["earned"].as_bool().unwrap_or(false) { out.insert(k, v["earned_time"].as_u64().unwrap_or(0)); }
    }
    out
}

/// CODEX, RUNE and OnlineFix: an INI file with one section per achievement
/// (`Achieved=1` and `UnlockTime=`, or `achieved=true` and `timestamp=`).
fn ini(text: &str) -> Earned {
    let mut out = Earned::new();
    let mut sec = String::new();
    let (mut got, mut when) = (false, 0u64);
    let flush = |sec: &str, got: bool, when: u64, out: &mut Earned| { if got && !sec.is_empty() && !sec.eq_ignore_ascii_case("SteamAchievements") { out.insert(sec.to_string(), when); } };
    for line in text.lines().map(str::trim) {
        if let Some(name) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            flush(&sec, got, when, &mut out);
            sec = name.trim().to_string(); got = false; when = 0;
        } else if let Some((k, v)) = line.split_once('=') {
            let (k, v) = (k.trim().to_ascii_lowercase(), v.trim());
            if k == "achieved" { got = v == "1" || v.eq_ignore_ascii_case("true") }
            if k == "unlocktime" || k == "timestamp" { when = v.parse().unwrap_or(0) }
        }
    }
    flush(&sec, got, when, &mut out);
    out
}

/// Folders the emulators keep their saves in, each holding one folder per Steam app id.
fn emu_dirs() -> Vec<(PathBuf, &'static str)> {
    let h = crate::sources::home();
    let env = |k: &str, or: PathBuf| std::env::var_os(k).map(PathBuf::from).unwrap_or(or);
    let roaming = env("APPDATA", h.join("AppData/Roaming"));
    let public = env("PUBLIC", PathBuf::from("C:/Users/Public"));
    let share = h.join(".local/share");
    vec![
        (roaming.join("Goldberg SteamEmu Saves"), "achievements.json"),
        (roaming.join("GSE Saves"), "achievements.json"),
        (share.join("Goldberg SteamEmu Saves"), "achievements.json"),
        (share.join("GSE Saves"), "achievements.json"),
        (public.join("Documents/Steam/CODEX"), "achievements.ini"),
        (public.join("Documents/Steam/RUNE"), "achievements.ini"),
        (roaming.join("Steam/CODEX"), "achievements.ini"),
        (public.join("Documents/OnlineFix"), "Stats/Achievements.ini"),
    ]
}

/// "ACH_WIN_10_GAMES" as "Win 10 Games", when nothing better is known.
fn pretty(id: &str) -> String {
    let t = id.trim_start_matches("ACH_").trim_start_matches("ACHIEVEMENT_").replace(['_', '-'], " ");
    t.split_whitespace().map(|w| { let l = w.to_lowercase(); let mut c = l.chars(); c.next().map(|f| f.to_uppercase().chain(c).collect::<String>()).unwrap_or_default() }).collect::<Vec<_>>().join(" ")
}

/// A Steam game's achievement list: from Steam on this PC, else Steam's web API with the person's key,
/// else only the names Steam's public rarity list gives.
fn steam_list(appid: &str, lang: &str, key: &str, rarity: &BTreeMap<String, f32>) -> Vec<Trophy> {
    let local = crate::trophies::steam_schema(&crate::sources::steam_roots(), appid, lang);
    if !local.is_empty() { return local }
    if !key.is_empty() {
        let k: String = key.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
        if let Some(v) = get(&format!("https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key={k}&appid={appid}&l={lang}")) {
            let list: Vec<Trophy> = v["game"]["availableGameStats"]["achievements"].as_array().into_iter().flatten().map(|a| Trophy {
                id: a["name"].as_str().unwrap_or_default().into(),
                name: a["displayName"].as_str().unwrap_or_default().into(),
                desc: a["description"].as_str().unwrap_or_default().into(),
                hidden: a["hidden"].as_i64().unwrap_or(0) != 0,
                icon: a["icon"].as_str().unwrap_or_default().into(),
                icon_gray: a["icongray"].as_str().unwrap_or_default().into(),
                earned: None, tier: None,
            }).collect();
            if !list.is_empty() { return list }
        }
    }
    rarity.keys().map(|id| Trophy { id: id.clone(), name: pretty(id), desc: String::new(), hidden: false, icon: String::new(), icon_gray: String::new(), earned: None, tier: None }).collect()
}

/// Achievements from Steam emulator saves, with the list and pictures from Steam.
pub fn steam_emu(lang: &str, key: &str, skip: &[String]) -> Vec<GameTrophies> {
    let mut found: BTreeMap<String, Earned> = BTreeMap::new();
    for (dir, file) in emu_dirs() {
        for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            let app = e.file_name().to_string_lossy().to_string();
            if !app.chars().all(|c| c.is_ascii_digit()) || skip.contains(&app) { continue }
            let Ok(text) = std::fs::read_to_string(e.path().join(file)) else { continue };
            let got = if file.ends_with(".json") { goldberg(&text) } else { ini(&text) };
            found.entry(app).or_default().extend(got);
        }
    }
    let mut out = Vec::new();
    for (app, got) in found {
        let rarity = crate::trophies::steam_rarity(&app).unwrap_or_default();
        let mut list = steam_list(&app, lang, key, &rarity);
        // an achievement the list does not know still counts
        for id in got.keys() { if !list.iter().any(|t| &t.id == id) { list.push(Trophy { id: id.clone(), name: pretty(id), desc: String::new(), hidden: false, icon: String::new(), icon_gray: String::new(), earned: None, tier: None }) } }
        for t in &mut list { t.earned = got.get(&t.id).copied() }
        if list.is_empty() { continue }
        let info = get(&format!("https://store.steampowered.com/api/appdetails?appids={app}&filters=basic"));
        let d = info.as_ref().map(|v| &v[&app]["data"]);
        let title = d.and_then(|d| d["name"].as_str()).unwrap_or_default().to_string();
        let image = d.and_then(|d| d["header_image"].as_str()).unwrap_or_default().to_string();
        out.push(GameTrophies { game: format!("steamemu:{app}"), appid: app, list, source: "steam".into(), title, image, rarity });
    }
    out
}

// ------------------------------------------------------------------ RPCS3

/// Where RPCS3 keeps its virtual PS3 drive: its own folder on Windows, the config folder on Linux.
pub fn rpcs3_roots(extra: &[PathBuf]) -> Vec<PathBuf> {
    let h = crate::sources::home();
    let mut v = vec![h.join(".config/rpcs3"), h.join(".var/app/net.rpcs3.RPCS3/config/rpcs3"), h.join("RPCS3"), PathBuf::from("C:/RPCS3"), PathBuf::from("C:/Program Files/RPCS3"), h.join("Documents/RPCS3"), h.join("Emulation/RPCS3")];
    if let Some(p) = crate::sources::on_path("rpcs3").and_then(|p| p.parent().map(Path::to_path_buf)) { v.push(p) }
    for e in extra { v.push(if e.is_file() { e.parent().map(Path::to_path_buf).unwrap_or_default() } else { e.clone() }) }
    v.sort(); v.dedup();
    v
}

fn unxml(s: &str) -> String {
    s.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&#39;", "'").replace("&amp;", "&").trim().to_string()
}
fn tag<'a>(s: &'a str, name: &str) -> Option<&'a str> {
    let open = format!("<{name}");
    let i = s.find(&open)?;
    let start = i + s[i..].find('>')? + 1;
    let end = start + s[start..].find(&format!("</{name}>"))?;
    Some(&s[start..end])
}
fn attr(head: &str, name: &str) -> String {
    let k = format!("{name}=\"");
    head.find(&k).and_then(|i| head[i + k.len()..].split('"').next()).map(unxml).unwrap_or_default()
}

/// The trophy list from TROPCONF.SFM: (number, name, description, hidden, grade letter), and the game's name.
fn rpcs3_conf(xml: &str) -> (String, Vec<(u32, String, String, bool, String)>) {
    let title = tag(xml, "title-name").map(unxml).unwrap_or_default();
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(i) = rest.find("<trophy ") {
        let after = &rest[i..];
        let Some(end) = after.find("</trophy>") else { break };
        let body = &after[..end];
        let head = &body[..body.find('>').unwrap_or(0)];
        if let Ok(n) = attr(head, "id").parse::<u32>() {
            out.push((n, tag(body, "name").map(unxml).unwrap_or_default(), tag(body, "detail").map(unxml).unwrap_or_default(), attr(head, "hidden") == "yes", attr(head, "ttype")));
        }
        rest = &after[end..];
    }
    (title, out)
}

/// What TROPUSR.DAT says was earned: trophy number and Unix time. Its records of kind 6 (0x60 bytes,
/// big-endian) hold the trophy number, whether it is unlocked, and the time in microseconds since year 1.
fn rpcs3_usr(b: &[u8]) -> BTreeMap<u32, u64> {
    let be32 = |i: usize| b.get(i..i + 4).map(|x| u32::from_be_bytes([x[0], x[1], x[2], x[3]]));
    let be64 = |i: usize| b.get(i..i + 8).map(|x| u64::from_be_bytes(x.try_into().unwrap()));
    let mut out = BTreeMap::new();
    let mut i = 0;
    while i + 16 + 0x60 <= b.len() {
        if be32(i) == Some(6) && be32(i + 4) == Some(0x60) {
            let d = i + 16;
            if let (Some(n), Some(1), Some(us)) = (be32(d), be32(d + 4), be64(d + 16)) {
                // microseconds since 0001-01-01 to Unix time
                out.insert(n, (us / 1_000_000).saturating_sub(62_135_596_800));
            }
            i += 16 + 0x60;
        } else { i += 4 }
    }
    out
}

fn png(p: &Path) -> String {
    use base64::Engine;
    std::fs::read(p).map(|b| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b))).unwrap_or_default()
}

/// Every PS3 game with trophies in RPCS3.
pub fn rpcs3(extra: &[PathBuf]) -> Vec<GameTrophies> {
    let mut out = Vec::new();
    for root in rpcs3_roots(extra) {
        for user in std::fs::read_dir(root.join("dev_hdd0/home")).into_iter().flatten().flatten() {
            for t in std::fs::read_dir(user.path().join("trophy")).into_iter().flatten().flatten() {
                let dir = t.path();
                let Ok(xml) = std::fs::read_to_string(dir.join("TROPCONF.SFM")) else { continue };
                let (title, defs) = rpcs3_conf(&xml);
                if defs.is_empty() { continue }
                let got = std::fs::read(dir.join("TROPUSR.DAT")).map(|b| rpcs3_usr(&b)).unwrap_or_default();
                let id = t.file_name().to_string_lossy().to_string();
                if out.iter().any(|g: &GameTrophies| g.appid == id) { continue }
                let list = defs.into_iter().map(|(n, name, desc, hidden, kind)| {
                    let icon = png(&dir.join(format!("TROP{n:03}.PNG")));
                    Trophy {
                        id: n.to_string(), name, desc, hidden, icon_gray: icon.clone(), icon,
                        earned: got.get(&n).copied(),
                        tier: Some(match kind.as_str() { "P" => "platinum", "G" => "gold", "S" => "silver", _ => "bronze" }),
                    }
                }).collect();
                out.push(GameTrophies { game: format!("rpcs3:{id}"), appid: id, list, source: "rpcs3".into(), title, image: png(&dir.join("ICON0.PNG")), rarity: BTreeMap::new() });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_emulator_saves() {
        let g = goldberg(r#"{"ACH_A":{"earned":true,"earned_time":1700000000},"ACH_B":{"earned":false,"earned_time":0}}"#);
        assert_eq!(g.get("ACH_A"), Some(&1_700_000_000));
        assert!(!g.contains_key("ACH_B"));
        let c = ini("[SteamAchievements]\nCount=2\n00000=FIRST\n[FIRST]\nAchieved=1\nUnlockTime=1600000000\n[SECOND]\nAchieved=0\n");
        assert_eq!(c.len(), 1);
        assert_eq!(c.get("FIRST"), Some(&1_600_000_000));
        let o = ini("[WIN]\nachieved=true\ntimestamp=1650000000\n");
        assert_eq!(o.get("WIN"), Some(&1_650_000_000));
        assert_eq!(pretty("ACH_WIN_10_GAMES"), "Win 10 Games");
    }

    #[test]
    fn reads_rpcs3_trophies() {
        let xml = r#"<trophyconf><title-name>Demo &amp; Co</title-name><trophy id="000" hidden="no" ttype="P" pid="-1"><name>All</name><detail>Everything</detail></trophy><trophy id="001" hidden="yes" ttype="B" pid="0"><name>First</name><detail>Start</detail></trophy></trophyconf>"#;
        let (title, defs) = rpcs3_conf(xml);
        assert_eq!(title, "Demo & Co");
        assert_eq!(defs.len(), 2);
        assert_eq!(defs[1], (1, "First".into(), "Start".into(), true, "B".into()));
        // a header, then one kind-6 record for trophy 1, unlocked at Unix 1_700_000_000
        let mut b = vec![0u8; 48];
        b.extend(6u32.to_be_bytes()); b.extend(0x60u32.to_be_bytes()); b.extend(1u32.to_be_bytes()); b.extend(0u32.to_be_bytes());
        let mut d = vec![0u8; 0x60];
        d[0..4].copy_from_slice(&1u32.to_be_bytes()); d[4..8].copy_from_slice(&1u32.to_be_bytes());
        d[16..24].copy_from_slice(&((1_700_000_000u64 + 62_135_596_800) * 1_000_000).to_be_bytes());
        b.extend(d);
        // and one still locked
        b.extend(6u32.to_be_bytes()); b.extend(0x60u32.to_be_bytes()); b.extend(2u32.to_be_bytes()); b.extend(0u32.to_be_bytes());
        b.extend(vec![0u8; 0x60]);
        let got = rpcs3_usr(&b);
        assert_eq!(got.get(&1), Some(&1_700_000_000));
        assert_eq!(got.len(), 1);
    }
}
