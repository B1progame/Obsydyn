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

/// A Steam game's achievement list: from Steam on this PC, else Steam's public list (names and pictures,
/// no key), else Steam's web API with the person's key, else only the names Steam's rarity list gives.
fn steam_list(appid: &str, lang: &str, key: &str, rarity: &mut BTreeMap<String, f32>, cache: &Path) -> Vec<Trophy> {
    let local = crate::trophies::steam_schema(&crate::sources::steam_roots(), appid, lang);
    if !local.is_empty() { return local }
    let (public, pct) = crate::trophies::steam_public(appid, lang, cache);
    if !public.is_empty() {
        if rarity.is_empty() { *rarity = pct }
        return public;
    }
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
pub fn steam_emu(lang: &str, key: &str, skip: &[String], cache: &Path) -> Vec<GameTrophies> {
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
        let mut rarity = crate::trophies::steam_rarity(&app).unwrap_or_default();
        let mut list = steam_list(&app, lang, key, &mut rarity, cache);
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

// ------------------------------------------------------------------ Minecraft Java

/// Java Edition advancements (not recipes): path under minecraft:, name, description, frame, icon item
/// (read from the game's own advancement files, `display.icon.id`)
const MC_ADV: &str = include_str!("mc_advancements.tsv");

// ---- the pictures of the advancements, from the person's own installed game ----

/// A zip file (the Minecraft client jar) read in place: its central directory, and entries on request.
struct Jar { bytes: Vec<u8>, at: BTreeMap<String, (u16, usize, usize)> }

impl Jar {
    fn open(path: &Path) -> Option<Jar> {
        let bytes = std::fs::read(path).ok()?;
        let le16 = |i: usize| bytes.get(i..i + 2).map(|x| u16::from_le_bytes([x[0], x[1]]));
        let le32 = |i: usize| bytes.get(i..i + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]]));
        // the end-of-directory record: the last "PK\5\6", within the comment's reach
        let end = (bytes.len().saturating_sub(22 + 65535)..=bytes.len().checked_sub(22)?).rev().find(|&i| le32(i) == Some(0x0605_4b50))?;
        let (count, mut p) = (le16(end + 10)? as usize, le32(end + 16)? as usize);
        let mut at = BTreeMap::new();
        for _ in 0..count {
            if le32(p)? != 0x0201_4b50 { break }
            let (method, csize, local) = (le16(p + 10)?, le32(p + 20)? as usize, le32(p + 42)? as usize);
            let (n, e, c) = (le16(p + 28)? as usize, le16(p + 30)? as usize, le16(p + 32)? as usize);
            let name = String::from_utf8_lossy(bytes.get(p + 46..p + 46 + n)?).into_owned();
            at.insert(name, (method, csize, local));
            p += 46 + n + e + c;
        }
        Some(Jar { bytes, at })
    }
    fn read(&self, name: &str) -> Option<Vec<u8>> {
        let &(method, csize, local) = self.at.get(name)?;
        let b = &self.bytes;
        let le16 = |i: usize| b.get(i..i + 2).map(|x| u16::from_le_bytes([x[0], x[1]]) as usize);
        let start = local + 30 + le16(local + 26)? + le16(local + 28)?;
        let raw = b.get(start..start + csize)?;
        match method { 0 => Some(raw.to_vec()), 8 => miniz_oxide::inflate::decompress_to_vec(raw).ok(), _ => None }
    }
    fn json(&self, name: &str) -> Option<Value> { serde_json::from_slice(&self.read(name)?).ok() }
}

/// The texture of an item or block as one flat picture: the item's own texture, else the one its model
/// names (the front or side of a block, the first layer of an item).
fn mc_texture(jar: &Jar, id: &str) -> Option<Vec<u8>> {
    let tex = |p: &str| jar.read(&format!("assets/minecraft/textures/{}.png", p.trim_start_matches("minecraft:")));
    if let Some(b) = tex(&format!("item/{id}")).or_else(|| tex(&format!("block/{id}"))) { return Some(b) }
    // blocks drawn from several textures or models: the front, the side, the first state
    const SUFFIX: [&str; 6] = ["", "_front", "_side", "_0", "_empty", "_hydration_0"];
    for start in [format!("item/{id}")].into_iter().chain(SUFFIX.iter().map(|x| format!("block/{id}{x}"))) {
        let mut textures: BTreeMap<String, String> = BTreeMap::new();
        let mut cur = start;
        for _ in 0..8 {
            let Some(m) = jar.json(&format!("assets/minecraft/models/{cur}.json")) else { break };
            for (k, v) in m["textures"].as_object().into_iter().flatten() { if let Some(v) = v.as_str() { textures.entry(k.clone()).or_insert_with(|| v.to_string()); } }
            match m["parent"].as_str() { Some(p) => cur = p.trim_start_matches("minecraft:").to_string(), None => break }
        }
        for key in ["layer0", "front", "side", "all", "texture", "top", "north", "east", "end", "cross", "particle"] {
            let mut v = textures.get(key).cloned();
            for _ in 0..6 { match v { Some(ref s) if s.starts_with('#') => v = textures.get(&s[1..]).cloned(), _ => break } }
            if let Some(b) = v.filter(|s| !s.starts_with('#')).and_then(|s| tex(&s)) { return Some(b) }
        }
    }
    None
}

/// An animated texture is a tall strip of frames: its first frame.
fn first_frame(b: Vec<u8>) -> Vec<u8> {
    let Ok(mut r) = png::Decoder::new(std::io::Cursor::new(&b)).read_info() else { return b };
    let (w, h) = (r.info().width, r.info().height);
    if h <= w { return b }
    let mut buf = vec![0; r.output_buffer_size().unwrap_or(0)];
    let Ok(f) = r.next_frame(&mut buf) else { return b };
    let (ct, bd) = (f.color_type, f.bit_depth);
    let bytes_per_row = f.line_size;
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, w, w);
    enc.set_color(ct); enc.set_depth(bd);
    match enc.write_header().and_then(|mut x| x.write_image_data(&buf[..bytes_per_row * w as usize])) { Ok(()) => out, Err(_) => b }
}

/// The client jar of the newest version installed by the official launcher (Lunar shares it), Modrinth or Prism.
fn mc_jar(roaming: &Path) -> Option<PathBuf> {
    let h = crate::sources::home();
    let mut found: Vec<(Vec<u32>, PathBuf)> = Vec::new();
    let key = |v: &str| -> Vec<u32> { if v.chars().all(|c| c.is_ascii_digit() || c == '.') { v.split('.').filter_map(|x| x.parse().ok()).collect() } else { vec![] } };
    for root in [roaming.join(".minecraft/versions"), h.join(".minecraft/versions"), roaming.join("ModrinthApp/meta/versions"), roaming.join("com.modrinth.theseus/meta/versions")] {
        for e in std::fs::read_dir(&root).into_iter().flatten().flatten() {
            let v = e.file_name().to_string_lossy().to_string();
            let jar = e.path().join(format!("{v}.jar"));
            if jar.is_file() { found.push((key(&v), jar)) }
        }
    }
    for e in std::fs::read_dir(roaming.join("PrismLauncher/libraries/com/mojang/minecraft")).into_iter().flatten().flatten() {
        let v = e.file_name().to_string_lossy().to_string();
        let jar = e.path().join(format!("minecraft-{v}-client.jar"));
        if jar.is_file() { found.push((key(&v), jar)) }
    }
    found.into_iter().max_by(|a, b| a.0.cmp(&b.0)).map(|x| x.1)
}

/// The picture of every advancement's icon item as a PNG data URL: item id -> picture. The textures are
/// taken from the installed game once and kept as files in `cache`; with no game installed there are none.
fn mc_icons(roaming: &Path, cache: &Path) -> BTreeMap<String, String> {
    use base64::Engine;
    let dir = cache.join("mc_icons");
    let ids: std::collections::BTreeSet<&str> = MC_ADV.lines().filter_map(|l| l.split('\t').nth(4)).filter(|s| !s.is_empty()).collect();
    let mut jar: Option<Option<Jar>> = None;
    let mut out = BTreeMap::new();
    for id in ids {
        let file = dir.join(format!("{id}.png"));
        let mut bytes = std::fs::read(&file).ok();
        if bytes.is_none() && !dir.join(format!("{id}.none")).exists() {
            let j = jar.get_or_insert_with(|| mc_jar(roaming).and_then(|p| Jar::open(&p)));
            if let Some(j) = j {
                bytes = mc_texture(j, id).map(first_frame);
                let _ = std::fs::create_dir_all(&dir);
                match &bytes { Some(b) => { let _ = std::fs::write(&file, b); } None => { let _ = std::fs::write(dir.join(format!("{id}.none")), b""); } }
            }
        }
        if let Some(b) = bytes { out.insert(id.to_string(), format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(b))); }
    }
    out
}

/// "2020-06-07 13:05:40 +0530" as Unix time
fn mc_time(s: &str) -> Option<u64> {
    let mut p = s.split_whitespace();
    let (d, t, z) = (p.next()?, p.next()?, p.next().unwrap_or("+0000"));
    let n = |v: &str| v.parse::<i64>().ok();
    let mut d = d.split('-').filter_map(n);
    let (y, m, day) = (d.next()?, d.next()?, d.next()?);
    let mut t = t.split(':').filter_map(n);
    let (hh, mm, ss) = (t.next()?, t.next()?, t.next().unwrap_or(0));
    // days from 1970-01-01 to the date (proleptic Gregorian)
    let (y2, m2) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * m2 + 2) / 5 + day - 1;
    let days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
    let off = z.get(1..3).and_then(n).unwrap_or(0) * 3600 + z.get(3..5).and_then(n).unwrap_or(0) * 60;
    let off = if z.starts_with('-') { -off } else { off };
    u64::try_from(days * 86400 + hh * 3600 + mm * 60 + ss - off).ok()
}

/// Earned advancements in one world's save: path under minecraft: -> when (the last criterion met)
fn mc_world(world: &Path, got: &mut BTreeMap<String, u64>) {
    let Ok(dir) = std::fs::read_dir(world.join("advancements")) else { return };
    for f in dir.filter_map(|e| e.ok()).map(|e| e.path()).filter(|p| p.extension().is_some_and(|x| x == "json")) {
        let Some(Value::Object(all)) = std::fs::read_to_string(&f).ok().and_then(|s| serde_json::from_str(&s).ok()) else { continue };
        for (id, v) in all {
            let Some(path) = id.strip_prefix("minecraft:") else { continue };
            if path.starts_with("recipes/") || v.get("done").and_then(Value::as_bool) != Some(true) { continue }
            let at = v.get("criteria").and_then(Value::as_object).map(|c| c.values().filter_map(|t| t.as_str().and_then(mc_time)).max().unwrap_or(0)).unwrap_or(0);
            got.entry(path.to_string()).and_modify(|t| if at > 0 && (*t == 0 || at < *t) { *t = at }).or_insert(at);
        }
    }
}

/// One list from the worlds in `saves` folders; None when no world has advancements yet.
fn mc_list(saves: &[PathBuf], game: String, title: &str, icons: &BTreeMap<String, String>) -> Option<GameTrophies> {
    let mut got = BTreeMap::new();
    for s in saves {
        let Ok(dir) = std::fs::read_dir(s) else { continue };
        for w in dir.filter_map(|e| e.ok()) { mc_world(&w.path(), &mut got) }
    }
    if got.is_empty() { return None }
    let list = MC_ADV.lines().filter_map(|l| {
        let c: Vec<&str> = l.split('\t').collect();
        (c.len() >= 4).then(|| Trophy {
            id: c[0].into(),
            name: c[1].into(),
            desc: c[2].into(),
            hidden: false,
            icon: c.get(4).and_then(|i| icons.get(*i)).cloned().unwrap_or_default(),
            icon_gray: c.get(4).and_then(|i| icons.get(*i)).cloned().unwrap_or_default(),
            earned: got.get(c[0]).copied(),
            // Minecraft's own frames: a challenge is the hard kind
            tier: Some(match c[3] { "challenge" => "gold", "goal" => "silver", _ => "bronze" }),
        })
    }).collect();
    Some(GameTrophies { appid: game.clone(), game, list, source: "minecraft".into(), title: title.into(), image: String::new(), rarity: BTreeMap::new() })
}

/// Minecraft Java advancements from the worlds on this PC: the official launcher (and Lunar, which shares
/// its folder), each Modrinth and CurseForge profile, and each Prism Launcher instance on its own.
pub fn minecraft(cache: &Path) -> Vec<GameTrophies> {
    let h = crate::sources::home();
    let roaming = std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| h.join(".local/share"));
    let sub = |root: PathBuf, inner: &[&str]| -> Vec<PathBuf> {
        std::fs::read_dir(&root).map(|d| d.filter_map(|e| e.ok()).flat_map(|e| inner.iter().map(move |i| e.path().join(i))).filter(|p| p.is_dir()).collect()).unwrap_or_default()
    };
    let mut out = Vec::new();
    let icons = mc_icons(&roaming, cache);
    out.extend(mc_list(&[roaming.join(".minecraft/saves"), h.join(".minecraft/saves")], "minecraft:java".into(), "Minecraft: Java Edition", &icons));
    let modrinth = [roaming.join("ModrinthApp/profiles"), roaming.join("com.modrinth.theseus/profiles"), h.join(".var/app/com.modrinth.ModrinthApp/data/ModrinthApp/profiles")];
    out.extend(mc_list(&modrinth.into_iter().flat_map(|r| sub(r, &["saves"])).collect::<Vec<_>>(), "minecraft:modrinth".into(), "Modrinth App", &icons));
    out.extend(mc_list(&sub(h.join("curseforge/minecraft/Instances"), &["saves"]), "minecraft:curseforge".into(), "CurseForge", &icons));
    for root in [roaming.join("PrismLauncher/instances"), h.join(".var/app/org.prismlauncher.PrismLauncher/data/PrismLauncher/instances")] {
        let Ok(dir) = std::fs::read_dir(&root) else { continue };
        for e in dir.filter_map(|e| e.ok()) {
            let id = e.file_name().to_string_lossy().to_string();
            let name = std::fs::read_to_string(e.path().join("instance.cfg")).ok().and_then(|c| c.lines().find_map(|l| l.strip_prefix("name=")).map(|s| s.trim().to_string())).filter(|s| !s.is_empty()).unwrap_or_else(|| id.clone());
            out.extend(mc_list(&[e.path().join(".minecraft/saves"), e.path().join("minecraft/saves")], format!("mcj:{id}"), &name, &icons));
        }
    }
    out
}

#[cfg(test)]
mod mc_tests {
    use super::*;

    #[test]
    fn reads_minecraft_time() {
        assert_eq!(mc_time("1970-01-01 00:00:00 +0000"), Some(0));
        assert_eq!(mc_time("2020-06-07 13:05:40 +0530"), Some(1591515340));
    }

    #[test]
    fn every_advancement_line_has_four_parts() {
        assert!(MC_ADV.lines().count() > 100);
        for l in MC_ADV.lines() { assert_eq!(l.split('\t').count(), 5, "{l}") }
    }

    /// A zip with stored (uncompressed) entries, as much of the format as `Jar` reads.
    fn zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let (mut out, mut dir) = (Vec::new(), Vec::new());
        for (name, data) in files {
            let off = out.len() as u32;
            out.extend(0x0403_4b50u32.to_le_bytes()); out.extend([0u8; 22]);
            out[off as usize + 18..off as usize + 22].copy_from_slice(&(data.len() as u32).to_le_bytes());
            out.extend((name.len() as u16).to_le_bytes()); out.extend(0u16.to_le_bytes());
            out.extend(name.as_bytes()); out.extend(*data);
            dir.extend(0x0201_4b50u32.to_le_bytes()); dir.extend([0u8; 42]);
            let at = dir.len() - 42;
            dir[at + 16..at + 20].copy_from_slice(&(data.len() as u32).to_le_bytes());
            dir[at + 24..at + 26].copy_from_slice(&(name.len() as u16).to_le_bytes());
            dir[at + 38..at + 42].copy_from_slice(&off.to_le_bytes());
            dir.extend(name.as_bytes());
        }
        let start = out.len() as u32;
        out.extend(&dir);
        out.extend(0x0605_4b50u32.to_le_bytes()); out.extend([0u8; 4]);
        out.extend((files.len() as u16).to_le_bytes()); out.extend((files.len() as u16).to_le_bytes());
        out.extend((dir.len() as u32).to_le_bytes()); out.extend(start.to_le_bytes()); out.extend([0u8; 2]);
        out
    }

    #[test]
    fn finds_an_icon_texture_in_the_game_jar() {
        let t = tempfile::tempdir().unwrap();
        let path = t.path().join("1.21.jar");
        let tex = |n: &str| format!("assets/minecraft/textures/{n}.png");
        std::fs::write(&path, zip(&[
            (&tex("item/iron_ingot"), b"ingot"),
            (&tex("block/bee_nest_front"), b"nest"),
            (&tex("item/crossbow_standby"), b"bow"),
            ("assets/minecraft/models/item/crossbow.json", br#"{"parent":"minecraft:item/handheld","textures":{"layer0":"minecraft:item/crossbow_standby"}}"#),
            ("assets/minecraft/models/block/bee_nest.json", br##"{"parent":"minecraft:block/orientable","textures":{"front":"minecraft:block/bee_nest_front","particle":"#front"}}"##),
            ("assets/minecraft/models/block/orientable.json", br##"{"textures":{"particle":"#front"}}"##),
        ])).unwrap();
        let jar = Jar::open(&path).unwrap();
        assert_eq!(mc_texture(&jar, "iron_ingot").unwrap(), b"ingot");
        assert_eq!(mc_texture(&jar, "bee_nest").unwrap(), b"nest");
        assert_eq!(mc_texture(&jar, "crossbow").unwrap(), b"bow");
        assert!(mc_texture(&jar, "wither_skeleton_skull").is_none());
    }

    #[test]
    fn advancement_icons_are_named_in_the_list() {
        let with = MC_ADV.lines().filter(|l| l.split('\t').nth(4).is_some_and(|i| !i.is_empty())).count();
        assert!(with > 100, "{with}");
        assert!(MC_ADV.lines().any(|l| l.starts_with("story/mine_stone\t") && l.ends_with("\twooden_pickaxe")));
    }

    #[test]
    fn reads_advancements_from_worlds() {
        let t = tempfile::tempdir().unwrap();
        let adv = t.path().join("saves/World/advancements");
        std::fs::create_dir_all(&adv).unwrap();
        std::fs::write(adv.join("p.json"), r#"{"minecraft:story/mine_stone":{"criteria":{"get_stone":"2021-01-01 10:00:00 +0000"},"done":true},
            "minecraft:story/smelt_iron":{"criteria":{},"done":false},"minecraft:recipes/misc/x":{"criteria":{},"done":true},"DataVersion":3465}"#).unwrap();
        let g = mc_list(&[t.path().join("saves")], "x".into(), "X", &BTreeMap::new()).unwrap();
        let stone = g.list.iter().find(|t| t.id == "story/mine_stone").unwrap();
        assert_eq!(stone.earned, Some(1609495200));
        assert!(g.list.iter().find(|t| t.id == "story/smelt_iron").unwrap().earned.is_none());
        assert_eq!(g.list.iter().filter(|t| t.earned.is_some()).count(), 1);
    }

    #[test]
    #[ignore]
    fn prints_minecraft_on_this_pc() {
        for g in minecraft(&std::env::temp_dir().join("obsydyn_audit")) { println!("{} ({}): {} of {}", g.title, g.game, g.list.iter().filter(|t| t.earned.is_some()).count(), g.list.len()) }
    }
}

#[cfg(test)]
mod image_audit {
    use super::*;

    /// How many achievements show a picture, by source on this PC.
    /// Run with: cargo test --lib prints_picture_counts -- --ignored --nocapture
    #[test]
    #[ignore]
    fn prints_picture_counts() {
        let mut all: Vec<GameTrophies> = crate::trophies::steam_all(&crate::sources::steam_roots(), "english");
        all.extend(steam_emu("english", "", &[], &std::env::temp_dir().join("obsydyn_audit")));
        all.extend(rpcs3(&[]));
        all.extend(minecraft(&std::env::temp_dir().join("obsydyn_audit")));
        let mut by: BTreeMap<String, (usize, usize, usize)> = BTreeMap::new();
        for g in &all {
            let key = if g.game.starts_with("steamemu:") { "steam emulator".to_string() } else { g.source.clone() };
            let e = by.entry(key).or_default();
            for t in &g.list {
                e.0 += 1;
                // what the trophy room shows: the earned picture, or the grey one (the colour one as a fallback)
                let own = if t.earned.is_some() { &t.icon } else { &t.icon_gray };
                if !own.is_empty() { e.1 += 1 }
                if !t.icon.is_empty() || !t.icon_gray.is_empty() { e.2 += 1 }
            }
            let miss = g.list.iter().filter(|t| t.icon.is_empty() && t.icon_gray.is_empty()).count();
            if miss > 0 { println!("  {} ({}): {} of {} without any picture", g.title, g.game, miss, g.list.len()) }
            if miss > 0 && miss <= 10 { println!("    {:?}", g.list.iter().filter(|t| t.icon.is_empty() && t.icon_gray.is_empty()).map(|t| t.id.as_str()).collect::<Vec<_>>()) }
        }
        for (k, (n, shown, any)) in by { println!("{k}: {n} achievements, {shown} show a picture as the room picks it, {any} have any picture") }
    }
}
