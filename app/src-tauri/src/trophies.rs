//! Achievements, read from what Steam keeps on this PC: the achievement list of each game
//! (appcache/stats/UserGameStatsSchema_<app>.bin) and which ones you earned, with the time
//! (appcache/stats/UserGameStats_<account>_<app>.bin). Both are Valve's binary key-value files.
//! Nothing is sent anywhere; only the shared rarity numbers come from Steam's public web API.
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq)]
enum Kv {
    Map(Vec<(String, Kv)>),
    Str(String),
    Int(i64),
    Float(f32),
}

impl Kv {
    fn get(&self, key: &str) -> Option<&Kv> {
        match self { Kv::Map(v) => v.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v), _ => None }
    }
    fn entries(&self) -> &[(String, Kv)] {
        match self { Kv::Map(v) => v, _ => &[] }
    }
    fn text(&self) -> Option<String> {
        match self { Kv::Str(s) => Some(s.clone()), Kv::Int(n) => Some(n.to_string()), Kv::Float(f) => Some(f.to_string()), Kv::Map(_) => None }
    }
    fn int(&self) -> Option<i64> {
        match self { Kv::Int(n) => Some(*n), Kv::Str(s) => s.trim().parse().ok(), Kv::Float(f) => Some(*f as i64), Kv::Map(_) => None }
    }
}

fn cstr(b: &[u8], i: &mut usize) -> Option<String> {
    let s = *i;
    while *i < b.len() && b[*i] != 0 { *i += 1 }
    if *i >= b.len() { return None }
    let out = String::from_utf8_lossy(&b[s..*i]).into_owned();
    *i += 1;
    Some(out)
}

fn take<const N: usize>(b: &[u8], i: &mut usize) -> Option<[u8; N]> {
    let v: [u8; N] = b.get(*i..*i + N)?.try_into().ok()?;
    *i += N;
    Some(v)
}

fn entries(b: &[u8], i: &mut usize, depth: u32) -> Option<Vec<(String, Kv)>> {
    if depth > 32 { return None }
    let mut out = Vec::new();
    loop {
        let Some(&t) = b.get(*i) else { return Some(out) };
        *i += 1;
        if t == 8 { return Some(out) }
        let k = cstr(b, i)?;
        let v = match t {
            0 => Kv::Map(entries(b, i, depth + 1)?),
            1 => Kv::Str(cstr(b, i)?),
            2 | 4 | 6 => Kv::Int(i32::from_le_bytes(take::<4>(b, i)?) as i64),
            3 => Kv::Float(f32::from_le_bytes(take::<4>(b, i)?)),
            7 | 10 => Kv::Int(i64::from_le_bytes(take::<8>(b, i)?)),
            5 => {
                let mut w = Vec::new();
                loop { let c = u16::from_le_bytes(take::<2>(b, i)?); if c == 0 { break } w.push(c) }
                Kv::Str(String::from_utf16_lossy(&w))
            }
            _ => return None,
        };
        out.push((k, v));
    }
}

fn parse(b: &[u8]) -> Option<Kv> {
    let mut i = 0;
    entries(b, &mut i, 0).map(Kv::Map)
}

#[derive(Serialize, Clone, Debug)]
pub struct Trophy {
    /// Steam's name for it, the same in every language
    pub id: String,
    pub name: String,
    pub desc: String,
    pub hidden: bool,
    pub icon: String,
    pub icon_gray: String,
    /// when it was earned (Unix time); 0 when earned but the time is unknown
    pub earned: Option<u64>,
    /// a grade the game itself gives (PlayStation trophies); otherwise it comes from rarity
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tier: Option<&'static str>,
}

#[derive(Serialize, Clone, Debug)]
pub struct GameTrophies {
    pub game: String,
    pub appid: String,
    pub list: Vec<Trophy>,
    /// where the achievements come from: steam, xbox or retro
    pub source: String,
    /// the game's name when it is not in the library (Xbox, RetroAchievements)
    pub title: String,
    /// the game's picture from that service
    pub image: String,
    /// percent of players per achievement, when the service gives it with the list
    pub rarity: BTreeMap<String, f32>,
}

/// A key the game never filled in (NEW_ACHIEVEMENT_3_4_DESC, #Ach_Desc): nothing to show a person.
pub(crate) fn raw_key(t: &str) -> bool {
    let t = t.trim();
    let body = t.strip_prefix('#').unwrap_or(t);
    !body.is_empty() && !body.contains(char::is_whitespace) && (t.starts_with('#') || (body.contains('_') && body.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_')))
}

/// A text of the schema in the person's language, else English, else any language. Steam keeps the string's
/// own key next to the translations ("token"); a key is never shown as a text.
fn localized(v: Option<&Kv>, lang: &str) -> String {
    let Some(v) = v else { return String::new() };
    let real = |x: &Kv| x.text().filter(|t| !t.trim().is_empty() && !raw_key(t));
    if v.text().is_some() { return real(v).unwrap_or_default() }
    v.get(lang).and_then(real).or_else(|| v.get("english").and_then(real)).or_else(|| v.entries().iter().filter(|(k, _)| k != "token").find_map(|(_, x)| real(x))).unwrap_or_default()
}

/// The achievements of one game from its schema, marked with what the user file says was earned.
fn build(appid: &str, schema: &Kv, user: Option<&Kv>, lang: &str) -> Vec<Trophy> {
    let root = schema.get(appid).or_else(|| schema.entries().first().map(|(_, v)| v));
    let Some(stats) = root.and_then(|r| r.get("stats")) else { return vec![] };
    let cache = user.and_then(|u| u.get("cache"));
    let mut out = Vec::new();
    for (sid, st) in stats.entries() {
        let Some(bits) = st.get("bits") else { continue };
        let mine = cache.and_then(|c| c.get(sid));
        let data = mine.and_then(|m| m.get("data")).and_then(Kv::int).unwrap_or(0);
        let times = mine.and_then(|m| m.get("AchievementTimes"));
        for (bit, a) in bits.entries() {
            let Ok(n) = bit.parse::<u32>() else { continue };
            let d = a.get("display");
            let icon = |k: &str| d.and_then(|d| d.get(k)).and_then(Kv::text).filter(|s| !s.is_empty()).map(|f| format!("https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/{appid}/{f}")).unwrap_or_default();
            let got = n < 64 && (data >> n) & 1 == 1;
            out.push(Trophy {
                id: a.get("name").and_then(Kv::text).unwrap_or_else(|| format!("{sid}.{bit}")),
                name: localized(d.and_then(|d| d.get("name")), lang),
                desc: localized(d.and_then(|d| d.get("desc")), lang),
                hidden: d.and_then(|d| d.get("hidden")).and_then(Kv::int).unwrap_or(0) != 0,
                icon: icon("icon"),
                icon_gray: icon("icon_gray"),
                earned: got.then(|| times.and_then(|t| t.get(bit)).and_then(Kv::int).unwrap_or(0).max(0) as u64),
                tier: None,
            });
        }
    }
    out
}

/// Every Steam game on this PC that has achievements and was played here, with its achievements.
pub fn steam_all(roots: &[PathBuf], lang: &str) -> Vec<GameTrophies> {
    // newest user file per game (several Steam accounts may have played it)
    let mut users: BTreeMap<String, (PathBuf, std::time::SystemTime)> = BTreeMap::new();
    let mut dirs = Vec::new();
    for r in roots {
        let d = r.join("appcache/stats");
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        dirs.push(d);
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            let Some(rest) = name.strip_prefix("UserGameStats_").and_then(|s| s.strip_suffix(".bin")) else { continue };
            let Some((_, app)) = rest.rsplit_once('_') else { continue };
            let t = e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
            if users.get(app).map(|(_, old)| t > *old).unwrap_or(true) { users.insert(app.to_string(), (e.path(), t)); }
        }
    }
    let mut out = Vec::new();
    for (app, (path, _)) in users {
        let Some(schema) = dirs.iter().find_map(|d| std::fs::read(d.join(format!("UserGameStatsSchema_{app}.bin"))).ok()).and_then(|b| parse(&b)) else { continue };
        let user = std::fs::read(&path).ok().and_then(|b| parse(&b));
        let list = build(&app, &schema, user.as_ref(), lang);
        if !list.is_empty() { out.push(GameTrophies { game: format!("steam:{app}"), appid: app, list, source: "steam".into(), title: String::new(), image: String::new(), rarity: BTreeMap::new() }) }
    }
    out
}

/// One Steam game's achievements, read again while it runs to notice new ones.
pub fn steam_one(roots: &[PathBuf], appid: &str, lang: &str) -> Vec<Trophy> {
    let mut best: Option<(PathBuf, std::time::SystemTime)> = None;
    let mut schema = None;
    for r in roots {
        let d = r.join("appcache/stats");
        if schema.is_none() { schema = std::fs::read(d.join(format!("UserGameStatsSchema_{appid}.bin"))).ok().and_then(|b| parse(&b)) }
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if !(name.starts_with("UserGameStats_") && name.ends_with(&format!("_{appid}.bin"))) { continue }
            let t = e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
            if best.as_ref().map(|(_, o)| t > *o).unwrap_or(true) { best = Some((e.path(), t)) }
        }
    }
    let Some(schema) = schema else { return vec![] };
    let user = best.and_then(|(p, _)| std::fs::read(p).ok()).and_then(|b| parse(&b));
    build(appid, &schema, user.as_ref(), lang)
}

/// A Steam game's achievement list as Steam keeps it on this PC, nothing earned, when Steam has it.
pub fn steam_schema(roots: &[PathBuf], appid: &str, lang: &str) -> Vec<Trophy> {
    roots.iter().find_map(|r| std::fs::read(r.join(format!("appcache/stats/UserGameStatsSchema_{appid}.bin"))).ok()).and_then(|b| parse(&b)).map(|s| build(appid, &s, None, lang)).unwrap_or_default()
}

fn steam_lang(lang: &str) -> &'static str { if lang.starts_with("de") { "german" } else { "english" } }

/// The achievements Steam's public list gives (names, pictures, percent of players), no key needed:
/// `IPlayerService/GetGameAchievements`. Nothing earned. Also gives the percent of players per achievement.
fn public_list(v: &serde_json::Value, appid: &str) -> (Vec<Trophy>, BTreeMap<String, f32>) {
    let pic = |f: &str| if f.is_empty() { String::new() } else { format!("https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/{appid}/{f}") };
    let (mut list, mut rarity) = (Vec::new(), BTreeMap::new());
    for a in v["response"]["achievements"].as_array().into_iter().flatten() {
        let Some(id) = a["internal_name"].as_str().filter(|s| !s.is_empty()) else { continue };
        if let Some(p) = a["player_percent_unlocked"].as_f64().or_else(|| a["player_percent_unlocked"].as_str().and_then(|s| s.parse().ok())) { rarity.insert(id.to_string(), p as f32); }
        list.push(Trophy {
            id: id.into(),
            name: a["localized_name"].as_str().unwrap_or(id).into(),
            desc: a["localized_desc"].as_str().filter(|d| !raw_key(d)).unwrap_or_default().into(),
            hidden: a["hidden"].as_bool().unwrap_or(false),
            icon: pic(a["icon"].as_str().unwrap_or_default()),
            icon_gray: pic(a["icon_gray"].as_str().unwrap_or_default()),
            earned: None, tier: None,
        });
    }
    (list, rarity)
}

/// A Steam game's achievement list with its pictures from Steam's public data, for games whose list is
/// not in Steam's files on this PC (Steam emulators). Fetched once, then kept in `cache` for a month.
pub fn steam_public(appid: &str, lang: &str, cache: &std::path::Path) -> (Vec<Trophy>, BTreeMap<String, f32>) {
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) { return Default::default() }
    let l = steam_lang(lang);
    let file = cache.join("steam_schema").join(format!("{appid}_{l}.json"));
    let fresh = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|e| e.as_secs() < 30 * 86400).unwrap_or(false);
    if fresh {
        if let Some(v) = std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()) { return public_list(&v, appid) }
    }
    let got: Option<serde_json::Value> = ureq::get(&format!("https://api.steampowered.com/IPlayerService/GetGameAchievements/v1/?appid={appid}&language={l}"))
        .timeout(std::time::Duration::from_secs(8)).call().ok().and_then(|r| r.into_json().ok());
    let Some(v) = got else {
        // offline: an older copy is better than none
        return std::fs::read_to_string(&file).ok().and_then(|t| serde_json::from_str(&t).ok()).map(|v| public_list(&v, appid)).unwrap_or_default();
    };
    let out = public_list(&v, appid);
    if !out.0.is_empty() {
        if let Some(d) = file.parent() { let _ = std::fs::create_dir_all(d); }
        let _ = std::fs::write(&file, v.to_string());
    }
    out
}

/// How many Steam players earned each achievement of a game, in percent, by Steam's name for it.
pub fn steam_rarity(appid: &str) -> Result<BTreeMap<String, f32>, String> {
    if !appid.chars().all(|c| c.is_ascii_digit()) { return Err("not a Steam game".into()) }
    let v: serde_json::Value = ureq::get(&format!("https://api.steampowered.com/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid={appid}"))
        .timeout(std::time::Duration::from_secs(8)).call().map_err(|e| e.to_string())?.into_json().map_err(|e| e.to_string())?;
    let mut out = BTreeMap::new();
    for a in v["achievementpercentages"]["achievements"].as_array().into_iter().flatten() {
        let p = a["percent"].as_f64().or_else(|| a["percent"].as_str().and_then(|s| s.parse().ok()));
        if let (Some(n), Some(p)) = (a["name"].as_str(), p) { out.insert(n.to_string(), p as f32); }
    }
    Ok(out)
}

/// The "name" of an appmanifest_<id>.acf.
fn acf_name(text: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let p: Vec<&str> = l.split('"').collect();
        (p.len() >= 4 && p[1].eq_ignore_ascii_case("name") && !p[3].trim().is_empty() && !p[3].starts_with("appid_")).then(|| p[3].trim().to_string())
    })
}

/// A Steam game's name from the appmanifest of any Steam library on this PC (installed games).
fn manifest_name(appid: &str) -> Option<String> {
    crate::sources::steam_libraries().iter().find_map(|l| std::fs::read_to_string(l.join(format!("appmanifest_{appid}.acf"))).ok().and_then(|t| acf_name(&t)))
}

/// A Steam game's name from the public store page data. Only the app id is sent.
fn store_name(appid: &str) -> Option<String> {
    let v: serde_json::Value = ureq::get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&filters=basic"))
        .timeout(std::time::Duration::from_secs(5)).call().ok()?.into_json().ok()?;
    v[appid]["data"]["name"].as_str().map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

/// Gives every Steam list without a name its real one: from the game's manifest on this PC, else
/// from a small cache file, else from Steam's store once (then cached in `cache`).
pub fn name_steam_games(list: &mut [GameTrophies], cache: &std::path::Path) {
    let mut names: BTreeMap<String, String> = std::fs::read_to_string(cache).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let (mut changed, mut offline) = (false, false);
    for g in list.iter_mut().filter(|g| g.source == "steam" && g.title.is_empty() && !g.appid.is_empty() && g.appid.chars().all(|c| c.is_ascii_digit())) {
        if let Some(n) = manifest_name(&g.appid).or_else(|| names.get(&g.appid).cloned()) { g.title = n; continue }
        if offline { continue }
        match store_name(&g.appid) {
            Some(n) => { names.insert(g.appid.clone(), n.clone()); g.title = n; changed = true }
            None => offline = true,
        }
    }
    if changed {
        if let Some(d) = cache.parent() { let _ = std::fs::create_dir_all(d); }
        if let Ok(t) = serde_json::to_string(&names) { let _ = std::fs::write(cache, t); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_steams_public_achievement_list() {
        let v: serde_json::Value = serde_json::from_str(r#"{"response":{"achievements":[
            {"internal_name":"map_discover_60","localized_name":"I Am a GPS","localized_desc":"Discover roads","icon":"aa.jpg","icon_gray":"bb.jpg","hidden":false,"player_percent_unlocked":"13.6"},
            {"internal_name":"secret","localized_name":"Secret","icon":"cc.jpg","icon_gray":"","hidden":true,"player_percent_unlocked":2.5}]}}"#).unwrap();
        let (list, rarity) = public_list(&v, "227300");
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].name, "I Am a GPS");
        assert_eq!(list[0].icon, "https://cdn.akamai.steamstatic.com/steamcommunity/public/images/apps/227300/aa.jpg");
        assert!(list[0].icon_gray.ends_with("/bb.jpg"));
        assert!(list[1].hidden && list[1].icon_gray.is_empty());
        assert_eq!(rarity.get("map_discover_60"), Some(&13.6));
        assert_eq!(rarity.get("secret"), Some(&2.5));
        assert_eq!(public_list(&serde_json::json!({}), "1").0.len(), 0);
    }

    #[test]
    fn reads_the_name_of_an_appmanifest() {
        assert_eq!(acf_name("\"AppState\"\n{\n\t\"appid\"\t\t\"1817190\"\n\t\"name\"\t\t\"Marvel's Spider-Man: Miles Morales\"\n}\n").as_deref(), Some("Marvel's Spider-Man: Miles Morales"));
        assert_eq!(acf_name("not a manifest"), None);
    }

    /// Run with: cargo test --lib names_app_1817190 -- --ignored --nocapture
    #[test]
    #[ignore]
    fn names_app_1817190() {
        let t = tempfile::tempdir().unwrap();
        let mut l = vec![GameTrophies { game: "steam:1817190".into(), appid: "1817190".into(), list: vec![], source: "steam".into(), title: String::new(), image: String::new(), rarity: BTreeMap::new() }];
        name_steam_games(&mut l, &t.path().join("steam_names.json"));
        println!("1817190 -> {:?} (cache: {})", l[0].title, std::fs::read_to_string(t.path().join("steam_names.json")).unwrap_or_default());
        assert!(!l[0].title.is_empty());
    }

    #[test]
    fn a_key_is_never_shown_as_a_description() {
        for k in ["NEW_ACHIEVEMENT_3_4_DESC", "#Achievement_Desc", "ACH_WIN_ONE_GAME_DESC"] { assert!(raw_key(k), "{k}") }
        for t in ["Win one game", "GG", "100%", "Build_it, then break it", ""] { assert!(!raw_key(t), "{t}") }
        let map = |v: &[(&str, &str)]| Kv::Map(v.iter().map(|(k, t)| (k.to_string(), Kv::Str(t.to_string()))).collect());
        assert_eq!(localized(Some(&map(&[("token", "NEW_ACHIEVEMENT_1_0_DESC")])), "german"), "");
        assert_eq!(localized(Some(&map(&[("english", "NEW_ACHIEVEMENT_1_0_DESC"), ("french", "Un pont")])), "german"), "Un pont");
        assert_eq!(localized(Some(&map(&[("german", "Baue"), ("english", "Build")])), "german"), "Baue");
    }

    fn kv(out: &mut Vec<u8>, t: u8, k: &str) { out.push(t); out.extend(k.as_bytes()); out.push(0) }

    #[test]
    fn reads_steam_achievements_and_which_were_earned() {
        // schema: 1062160 > stats > 1 > bits > { 3: first, 4: second (hidden) }
        let mut s = Vec::new();
        kv(&mut s, 0, "1062160"); kv(&mut s, 0, "stats"); kv(&mut s, 0, "1"); kv(&mut s, 0, "bits");
        for (bit, name, en, hidden) in [("3", "TUTORIAL", "Tutorial Complete!", 0), ("4", "SECRET", "Secret", 1)] {
            kv(&mut s, 0, bit);
            kv(&mut s, 1, "name"); s.extend(name.as_bytes()); s.push(0);
            kv(&mut s, 0, "display");
            kv(&mut s, 0, "name"); kv(&mut s, 1, "english"); s.extend(en.as_bytes()); s.push(0); s.push(8);
            kv(&mut s, 1, "hidden"); s.extend(hidden.to_string().as_bytes()); s.push(0);
            kv(&mut s, 1, "icon"); s.extend(b"abc.jpg"); s.push(0);
            s.push(8); s.push(8);
        }
        s.extend([8, 8, 8, 8, 8]);
        // user: cache > 1 > { data: bit 4 set, AchievementTimes > 4: 1700000000 }
        let mut u = Vec::new();
        kv(&mut u, 0, "cache"); kv(&mut u, 2, "crc"); u.extend(7i32.to_le_bytes()); kv(&mut u, 0, "1");
        kv(&mut u, 2, "data"); u.extend(16i32.to_le_bytes());
        kv(&mut u, 0, "AchievementTimes"); kv(&mut u, 2, "4"); u.extend(1_700_000_000i32.to_le_bytes()); u.push(8);
        u.extend([8, 8, 8]);
        let list = build("1062160", &parse(&s).unwrap(), parse(&u).as_ref(), "english");
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].name, "Tutorial Complete!");
        assert_eq!(list[0].earned, None);
        assert!(list[1].hidden);
        assert_eq!(list[1].earned, Some(1_700_000_000));
        assert!(list[0].icon.ends_with("/1062160/abc.jpg"));
    }
}
