//! Heroic Games Launcher: Epic (its own Legendary), GOG, Amazon, ZOOM and added games, installed
//! and owned. Games start through Heroic's link, so Wine/Proton, cloud saves and sign-in stay
//! Heroic's job. Only Heroic's library and install lists are read, never its sign-in files, and
//! nothing of Heroic's is ever written. File layout as of Heroic 2.22.4.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Heroic config folders: `~/.config/heroic`, the flatpak's, `%APPDATA%\heroic`, or a chosen one.
pub struct HeroicAdapter {
    roots: Vec<PathBuf>,
}

/// A game as Heroic knows it: what goes into the library, plus its pictures and size.
#[derive(Debug, Clone)]
pub struct HeroicGame {
    pub game: Game,
    pub tile: Option<String>,
    pub hero: Option<String>,
    pub logo: Option<String>,
    /// bytes on disk as Heroic recorded it; 0 when unknown or not installed
    pub size: u64,
}

// ---------------------------------------------------------------- reading, guarded

/// Sign-in, token, cookie and browser storage files of Heroic and its tools. Never opened.
pub fn heroic_denied(rel: &str) -> bool {
    rel.to_lowercase().split(['/', '\\']).any(|p| {
        matches!(p, "user.json" | "auth.json" | "current_user.json" | "config.json" | "cookies" | "cookies-journal" | "local storage" | "session storage" | "indexeddb" | "network" | ".." )
            || p.ends_with(".token") || p.contains("cookie") || p.contains("credential")
    })
}

/// The last readable text of each file, so a half-written or damaged one changes nothing.
static GOOD: Mutex<Option<HashMap<PathBuf, String>>> = Mutex::new(None);

#[cfg(test)]
thread_local! { static OPENED: std::cell::RefCell<Vec<PathBuf>> = const { std::cell::RefCell::new(Vec::new()) }; }

/// One of Heroic's JSON files. `None`: not there, not allowed, or damaged and never read before.
pub fn heroic_read(root: &Path, rel: &str) -> Option<Value> {
    if heroic_denied(rel) { return None }
    let path = root.join(rel);
    let parse = |t: &str| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok();
    let mut good = GOOD.lock().unwrap_or_else(|e| e.into_inner());
    let good = good.get_or_insert_with(HashMap::new);
    if !path.is_file() {
        good.remove(&path);
        return None;
    }
    // Heroic may be writing it right now: a second look shortly after
    for attempt in 0..2 {
        #[cfg(test)]
        OPENED.with(|o| o.borrow_mut().push(path.clone()));
        if let Ok(t) = fs::read_to_string(&path) {
            if let Some(v) = parse(&t) {
                good.insert(path, t);
                return Some(v);
            }
        }
        if attempt == 0 { std::thread::sleep(std::time::Duration::from_millis(60)) }
    }
    good.get(&path).and_then(|t| parse(t))
}

// ---------------------------------------------------------------- the formats

fn text(v: &Value) -> Option<&str> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty())
}

fn web(v: &Value) -> Option<String> {
    text(v).filter(|s| s.starts_with("https://")).map(String::from)
}

/// Bytes from a number (installed.json) or Heroic's "12.3 GiB" text (library caches).
fn bytes(v: &Value) -> u64 {
    if let Some(n) = v.as_u64() { return n }
    let Some(s) = v.as_str() else { return 0 };
    let mut it = s.split_whitespace();
    let Some(n) = it.next().and_then(|n| n.parse::<f64>().ok()) else { return 0 };
    let unit = it.next().unwrap_or("B").chars().next().unwrap_or('B').to_ascii_uppercase();
    let pow = "BKMGT".find(unit).unwrap_or(0) as i32;
    (n * 1024f64.powi(pow)) as u64
}

fn folder_name(p: &str) -> String {
    p.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or(p).to_string()
}

/// What an install list says about one game.
#[derive(Default)]
struct Inst {
    path: Option<String>,
    title: Option<String>,
    size: u64,
    dlc: bool,
}

/// `installed.json` of one store; `None` when there is nothing readable.
fn installed(root: &Path, rel: &str) -> Option<HashMap<String, Inst>> {
    let v = heroic_read(root, rel)?;
    let one = |e: &Value, path: &str, size: &str| Inst {
        path: text(&e[path]).map(String::from),
        title: text(&e["title"]).map(String::from),
        size: bytes(&e[size]),
        dlc: e["is_dlc"].as_bool() == Some(true),
    };
    let mut out = HashMap::new();
    if let Some(list) = v["installed"].as_array() {
        // GOG and ZOOM: {"installed":[{appName, install_path, ...}]}
        for e in list {
            if let Some(a) = text(&e["appName"]) { out.insert(a.to_string(), one(e, "install_path", "install_size")); }
        }
    } else if let Some(list) = v.as_array() {
        // Amazon (nile): [{id, path, size}]
        for e in list {
            if let Some(a) = text(&e["id"]) { out.insert(a.to_string(), one(e, "path", "size")); }
        }
    } else if let Some(m) = v.as_object() {
        // Legendary: {"<app>":{title, install_path, ...}}
        for (a, e) in m {
            if e.is_object() { out.insert(a.clone(), one(e, "install_path", "install_size")); }
        }
    }
    Some(out)
}

/// One owned game from a library cache (Heroic's GameInfo).
#[derive(Default)]
struct Owned {
    app: String,
    title: String,
    tile: Option<String>,
    hero: Option<String>,
    logo: Option<String>,
    cached_installed: bool,
    third_party: bool,
    dlc: bool,
    path: Option<String>,
    size: u64,
}

fn owned(root: &Path, rel: &str, list: &str) -> Vec<Owned> {
    let v = heroic_read(root, rel).unwrap_or(Value::Null);
    v[list].as_array().into_iter().flatten().filter_map(|g| {
        let o = &g["overrides"];
        let square = web(&o["art_square"]).or_else(|| web(&g["art_square"]));
        let cover = web(&o["art_cover"]).or_else(|| web(&g["art_cover"]));
        Some(Owned {
            app: text(&g["app_name"])?.to_string(),
            title: text(&o["title"]).or_else(|| text(&g["title"]))?.to_string(),
            tile: square.clone().or_else(|| cover.clone()),
            hero: web(&g["art_background"]).or(cover),
            logo: web(&g["art_logo"]),
            cached_installed: g["is_installed"].as_bool() == Some(true),
            third_party: text(&g["thirdPartyManagedApp"]).is_some(),
            dlc: g["install"]["is_dlc"].as_bool() == Some(true),
            path: text(&g["install"]["install_path"]).map(String::from),
            size: bytes(&g["install"]["install_size"]),
        })
    }).collect()
}

/// Epic without a library cache: Legendary keeps one metadata file per owned game.
fn epic_metadata(root: &Path) -> Vec<Owned> {
    const DIR: &str = "legendaryConfig/legendary/metadata";
    let mut out = Vec::new();
    for f in fs::read_dir(root.join(DIR)).into_iter().flatten().flatten() {
        let name = f.file_name().to_string_lossy().to_string();
        if !name.ends_with(".json") || f.file_type().map(|t| !t.is_file()).unwrap_or(true) { continue }
        let Some(v) = heroic_read(root, &format!("{DIR}/{name}")) else { continue };
        let m = &v["metadata"];
        let (Some(app), Some(title)) = (text(&v["app_name"]), text(&m["title"]).or_else(|| text(&v["app_title"]))) else { continue };
        let not_a_game = text(&m["namespace"]) == Some("ue")
            || m["categories"].as_array().into_iter().flatten().any(|c| matches!(c["path"].as_str(), Some("mods" | "assets" | "asset-format" | "plugins" | "projects")));
        if not_a_game { continue }
        let art = |kinds: &[&str]| m["keyImages"].as_array().into_iter().flatten().find(|i| i["type"].as_str().is_some_and(|t| kinds.contains(&t))).and_then(|i| web(&i["url"]));
        let wide = art(&["DieselGameBox", "OfferImageWide"]);
        out.push(Owned {
            app: app.into(),
            title: title.into(),
            tile: art(&["DieselGameBoxTall", "OfferImageTall", "DieselStoreFrontTall"]).or_else(|| wide.clone()),
            hero: wide,
            logo: art(&["DieselGameBoxLogo"]),
            dlc: m["mainGameItem"].is_object(),
            ..Default::default()
        });
    }
    out
}

/// Amazon without a library cache: nile's own list, {product:{id, title, productDetail}}.
fn nile_raw(root: &Path) -> Vec<Owned> {
    let v = heroic_read(root, "nile_config/nile/library.json").unwrap_or(Value::Null);
    v.as_array().into_iter().flatten().filter_map(|g| {
        let p = &g["product"];
        let d = &p["productDetail"];
        Some(Owned {
            app: text(&p["id"])?.into(),
            title: text(&p["title"])?.into(),
            tile: web(&d["iconUrl"]),
            hero: web(&d["details"]["backgroundUrl1"]).or_else(|| web(&d["details"]["backgroundUrl2"])),
            logo: web(&d["details"]["logoUrl"]),
            ..Default::default()
        })
    }).collect()
}

/// Epic's image server scales on request: a library of thousands must not load full-size covers.
fn sized(url: Option<String>) -> Option<String> {
    url.map(|u| if u.contains("epicgames.com/") && !u.contains('?') { format!("{u}?h=800&w=600&resize=1") } else { u })
}

fn entry(source: Source, runner: &str, app: &str, title: &str, path: Option<&str>, here: bool) -> HeroicGame {
    let mut g = Game::new(source, app, title);
    g.native_id = Some(format!("heroic:{runner}:{app}"));
    g.exe = path.filter(|_| here).map(PathBuf::from);
    g.installed = here;
    HeroicGame { game: g, tile: None, hero: None, logo: None, size: 0 }
}

/// Joins what a store owns with what it has installed.
fn join(out: &mut Vec<HeroicGame>, source: Source, runner: &str, list: Vec<Owned>, inst: Option<HashMap<String, Inst>>, damaged: bool) {
    let mut inst = inst.unwrap_or_default();
    let mut dlc = HashSet::new();
    for o in list {
        let i = inst.remove(&o.app);
        if o.dlc || i.as_ref().is_some_and(|i| i.dlc) || o.app.starts_with("gog-redist") {
            dlc.insert(o.app);
            continue;
        }
        // the install list decides; the cache only for EA/Ubisoft titles and when that list cannot be read
        let here = i.is_some() || (o.cached_installed && (o.third_party || damaged));
        let path = i.as_ref().and_then(|i| i.path.clone()).or(o.path);
        let mut g = entry(source, runner, &o.app, &o.title, path.as_deref(), here);
        g.tile = sized(o.tile);
        g.hero = o.hero;
        g.logo = o.logo;
        if here { g.size = i.map(|i| i.size).filter(|s| *s > 0).unwrap_or(o.size) }
        out.push(g);
    }
    // installed but not (yet) in the library cache
    for (app, i) in inst {
        if i.dlc || dlc.contains(&app) || app.starts_with("gog-redist") { continue }
        let Some(title) = i.title.clone().or_else(|| i.path.as_deref().map(folder_name)) else { continue };
        let mut g = entry(source, runner, &app, &title, i.path.as_deref(), true);
        g.size = i.size;
        out.push(g);
    }
}

fn store(out: &mut Vec<HeroicGame>, root: &Path, source: Source, runner: &str, list: Vec<Owned>, rel: &str) {
    let inst = installed(root, rel);
    let damaged = inst.is_none() && root.join(rel).is_file();
    join(out, source, runner, list, inst, damaged);
}

impl HeroicAdapter {
    pub fn new(roots: Vec<PathBuf>) -> Self {
        HeroicAdapter { roots }
    }

    /// Every game of every root, one entry per game, an installed copy before an owned one.
    pub fn read(&self) -> Vec<HeroicGame> {
        let mut all: Vec<HeroicGame> = Vec::new();
        for root in self.roots.iter().filter(|r| r.is_dir()) {
            let mut epic = owned(root, "store_cache/legendary_library.json", "library");
            if epic.is_empty() { epic = epic_metadata(root) }
            store(&mut all, root, Source::Epic, "legendary", epic, "legendaryConfig/legendary/installed.json");

            let mut gog = owned(root, "store_cache/gog_library.json", "games");
            let have: HashSet<String> = gog.iter().map(|g| g.app.clone()).collect();
            gog.extend(owned(root, "gog_store/library.json", "games").into_iter().filter(|g| !have.contains(&g.app)));
            store(&mut all, root, Source::Gog, "gog", gog, "gog_store/installed.json");

            let mut amazon = owned(root, "store_cache/nile_library.json", "library");
            if amazon.is_empty() { amazon = nile_raw(root) }
            store(&mut all, root, Source::Native, "nile", amazon, "nile_config/nile/installed.json");

            let zoom = owned(root, "store_cache/zoom_library.json", "games");
            store(&mut all, root, Source::Native, "zoom", zoom, "zoom_store/installed.json");

            // games added to Heroic by hand: their library is also their install list
            let v = heroic_read(root, "sideload_apps/library.json").unwrap_or(Value::Null);
            for g in v["games"].as_array().into_iter().flatten() {
                let (Some(app), Some(title)) = (text(&g["app_name"]), text(&g["title"])) else { continue };
                if g["is_installed"].as_bool() == Some(false) || text(&g["browserUrl"]).is_some() && text(&g["install"]["executable"]).is_some() { continue }
                let exe = text(&g["install"]["executable"]).filter(|e| Path::new(e).is_file());
                let mut e = entry(Source::Native, "sideload", app, title, exe, true);
                e.tile = web(&g["art_square"]).or_else(|| web(&g["art_cover"]));
                e.hero = web(&g["art_cover"]);
                all.push(e);
            }
        }
        // installed wins when two Heroic folders know the same game
        all.sort_by(|a, b| b.game.installed.cmp(&a.game.installed));
        let mut seen = HashSet::new();
        all.retain(|g| seen.insert(g.game.id.clone()));
        all.sort_by(|a, b| a.game.title.cmp(&b.game.title).then_with(|| a.game.id.cmp(&b.game.id)));
        all
    }
}

impl Adapter for HeroicAdapter {
    fn source(&self) -> Source {
        Source::Epic
    }

    fn scan(&self) -> Vec<Game> {
        self.read().into_iter().map(|g| g.game).collect()
    }
}

/// Heroic's link for a game (`heroic:<runner>:<app>`). Installed: starts it, without Heroic's
/// window. Not installed: Heroic shows itself and asks whether to install it (there is no separate
/// install link). ZOOM keeps the window: releases up to 2.22.4 do not take it in a link.
pub fn heroic_url(native_id: &str, installed: bool) -> Option<String> {
    let (runner, app) = native_id.strip_prefix("heroic:")?.split_once(':')?;
    let quiet = if installed && runner != "zoom" { "?gui=false" } else { "" };
    let safe = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    (safe(runner) && safe(app)).then(|| format!("heroic://launch/{runner}/{app}{quiet}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn put(root: &Path, rel: &str, content: &str) {
        let p = root.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, content).unwrap();
    }

    fn ids(g: &[HeroicGame]) -> Vec<(&str, &str, bool)> {
        g.iter().map(|g| (g.game.title.as_str(), g.game.native_id.as_deref().unwrap(), g.game.installed)).collect()
    }

    #[test]
    fn heroic_reads_epic_gog_amazon_and_added_games() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        put(r, "legendaryConfig/legendary/installed.json", r#"{"Sugar":{"title":"Rocket League","install_path":"/g/RL"}}"#);
        put(r, "gog_store/installed.json", r#"{"installed":[{"appName":"1207658924","install_path":"/g/Witcher","platform":"windows"},{"appName":"2","install_path":"/g/Untitled Folder"}]}"#);
        put(r, "store_cache/gog_library.json", r#"{"games":[{"app_name":"1207658924","title":"The Witcher"}]}"#);
        put(r, "nile_config/nile/installed.json", r#"[{"id":"amzn1","path":"/g/Quake"}]"#);
        put(r, "sideload_apps/library.json", r#"{"games":[{"app_name":"x1","title":"My Game","is_installed":true},{"app_name":"x2","title":"Gone","is_installed":false}]}"#);
        let g = HeroicAdapter::new(vec![r.into(), "/not/here".into()]).read();
        assert_eq!(ids(&g), vec![("My Game", "heroic:sideload:x1", true), ("Quake", "heroic:nile:amzn1", true), ("Rocket League", "heroic:legendary:Sugar", true), ("The Witcher", "heroic:gog:1207658924", true), ("Untitled Folder", "heroic:gog:2", true)]);
        assert_eq!(g.iter().find(|g| g.game.title == "The Witcher").unwrap().game.source, Source::Gog);
    }

    /// A Windows-style and a Linux-style install path, owned and installed, DLC and broken entries.
    #[test]
    fn owned_games_are_listed_with_art_size_and_state() {
        for path in [r"C:\Users\Player\Games\Heroic\Hades", "/home/player/Games/Heroic/Hades"] {
            let t = tempfile::tempdir().unwrap();
            let r = t.path();
            put(r, "store_cache/legendary_library.json", r#"{"__timestamp":{"library":"2026-01-01"},"library":[
                {"app_name":"Min","title":"Hades","art_square":"https://cdn1.epicgames.com/a.jpg","art_cover":"https://cdn1.epicgames.com/w.jpg","art_logo":"https://cdn1.epicgames.com/l.png","is_installed":false,"install":{}},
                {"app_name":"Ctl","title":"Control","art_square":"fallback","is_installed":true,"install":{}},
                {"app_name":"Ea","title":"EA Game","is_installed":true,"thirdPartyManagedApp":"Origin","install":{}},
                {"app_name":"Dlc","title":"A Season Pass","install":{"is_dlc":true}},
                {"app_name":"NoTitle"},
                {"title":"No id"}]}"#);
            put(r, "legendaryConfig/legendary/installed.json", &serde_json::json!({"Min": {"title": "Hades", "install_path": path, "install_size": 1024, "is_dlc": false}, "Extra": {"title": "Extra", "is_dlc": true}}).to_string());
            put(r, "store_cache/gog_library.json", r#"{"games":[{"app_name":"9","title":"Cyberpunk 2077","install":{"is_dlc":false}},{"app_name":"gog-redist_0","title":"Redist"}]}"#);
            put(r, "store_cache/nile_library.json", r#"{"library":[{"app_name":"amzn1.x","title":"Quake","is_installed":false}]}"#);
            put(r, "store_cache/zoom_library.json", r#"{"games":[{"app_name":"77","title":"Old Game"}]}"#);
            let g = HeroicAdapter::new(vec![r.into()]).read();
            assert_eq!(ids(&g), vec![("Control", "heroic:legendary:Ctl", false), ("Cyberpunk 2077", "heroic:gog:9", false), ("EA Game", "heroic:legendary:Ea", true), ("Hades", "heroic:legendary:Min", true), ("Old Game", "heroic:zoom:77", false), ("Quake", "heroic:nile:amzn1.x", false)]);
            let h = &g[3];
            assert_eq!(h.game.exe.as_deref(), Some(Path::new(path)));
            assert_eq!(h.size, 1024);
            assert_eq!(h.tile.as_deref(), Some("https://cdn1.epicgames.com/a.jpg?h=800&w=600&resize=1"));
            assert!(h.logo.is_some() && h.hero.is_some() && g[0].tile.is_none() && g[0].game.exe.is_none());
        }
    }

    #[test]
    fn metadata_and_niles_own_list_stand_in_for_a_missing_cache() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        put(r, "legendaryConfig/legendary/metadata/A.json", r#"{"app_name":"A","app_title":"Alpha","metadata":{"title":"Alpha","keyImages":[{"type":"DieselGameBoxTall","url":"https://x.test/t.jpg"}],"categories":[{"path":"games"}]}}"#);
        put(r, "legendaryConfig/legendary/metadata/B.json", r#"{"app_name":"B","metadata":{"title":"Alpha DLC","mainGameItem":{"id":"A"}}}"#);
        put(r, "legendaryConfig/legendary/metadata/C.json", r#"{"app_name":"C","metadata":{"title":"Asset","namespace":"ue"}}"#);
        put(r, "legendaryConfig/legendary/metadata/D.json", "{half");
        put(r, "nile_config/nile/library.json", r#"[{"product":{"id":"n1","title":"Beta","productDetail":{"iconUrl":"https://x.test/i.png","details":{}}}}]"#);
        let g = HeroicAdapter::new(vec![r.into()]).read();
        assert_eq!(ids(&g), vec![("Alpha", "heroic:legendary:A", false), ("Beta", "heroic:nile:n1", false)]);
        assert_eq!(g[0].tile.as_deref(), Some("https://x.test/t.jpg"));
    }

    #[test]
    fn a_damaged_file_changes_nothing() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        let (cache, inst) = ("store_cache/legendary_library.json", "legendaryConfig/legendary/installed.json");
        put(r, cache, r#"{"library":[{"app_name":"A","title":"Alpha"},{"app_name":"B","title":"Beta"}]}"#);
        put(r, inst, r#"{"A":{"title":"Alpha","install_path":"/g/A"}}"#);
        let a = HeroicAdapter::new(vec![r.into()]);
        let before = a.scan();
        put(r, cache, r#"{"library":[{"app_na"#);
        put(r, inst, "");
        assert_eq!(a.scan(), before);
        // damaged from the start: nothing crashes, and the cache's own flag is the best there is
        let t2 = tempfile::tempdir().unwrap();
        put(t2.path(), cache, r#"{"library":[{"app_name":"A","title":"Alpha","is_installed":true}]}"#);
        put(t2.path(), inst, "{{{");
        put(t2.path(), "gog_store/installed.json", "[[[");
        put(t2.path(), "sideload_apps/library.json", "\u{0}\u{0}");
        assert_eq!(ids(&HeroicAdapter::new(vec![t2.path().into()]).read()), vec![("Alpha", "heroic:legendary:A", true)]);
    }

    #[test]
    fn sign_in_files_are_never_opened() {
        let secrets = ["legendaryConfig/legendary/user.json", "gog_store/auth.json", "nile_config/nile/user.json", "nile_config/nile/current_user.json", "config.json", "store/config.json", "gog_store/config.json", "nile_store/config.json", "zoom_store/config.json", "zoom_store/.zoom.token", "Cookies", "Network/Cookies", "Local Storage/leveldb/000003.log"];
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        for s in secrets {
            put(r, s, r#"{"library":[{"app_name":"leak","title":"Leak"}]}"#);
            assert!(heroic_denied(s), "{s}");
            assert!(heroic_read(r, s).is_none(), "{s}");
        }
        assert!(heroic_denied(r"nile_config\nile\USER.json") && heroic_denied("store_cache/../config.json"));
        put(r, "store_cache/legendary_library.json", r#"{"library":[{"app_name":"A","title":"Alpha"}]}"#);
        put(r, "gog_store/installed.json", r#"{"installed":[]}"#);
        put(r, "store/timestamp.json", "{}");
        OPENED.with(|o| o.borrow_mut().clear());
        assert_eq!(HeroicAdapter::new(vec![r.into()]).scan().len(), 1);
        heroic_read(r, "store/timestamp.json");
        let opened = OPENED.with(|o| o.borrow().clone());
        assert!(!opened.is_empty());
        for p in &opened {
            let rel = p.strip_prefix(r).unwrap().to_string_lossy().replace('\\', "/");
            assert!(!heroic_denied(&rel) && !secrets.contains(&rel.as_str()), "opened {rel}");
        }
        // every read in this file goes through the guarded one
        let code = include_str!("heroic.rs").split("mod tests").next().unwrap();
        assert_eq!(code.matches("fs::read_to_string").count(), 1);
        assert!(!code.contains("File::open") && !code.contains("fs::read(") && !code.contains("fs::write"));
    }

    #[test]
    fn two_thousand_games_are_quick() {
        let t = tempfile::tempdir().unwrap();
        let list: Vec<Value> = (0..2000).map(|i| serde_json::json!({"app_name": format!("a{i}"), "title": format!("Game {i:04}"), "art_square": "https://x.test/a.jpg", "install": {}, "extra": {"about": {"description": "x".repeat(600)}}})).collect();
        put(t.path(), "store_cache/legendary_library.json", &serde_json::json!({"library": list}).to_string());
        let started = std::time::Instant::now();
        assert_eq!(HeroicAdapter::new(vec![t.path().into()]).read().len(), 2000);
        assert!(started.elapsed().as_secs() < 5, "{:?}", started.elapsed());
    }

    #[test]
    fn the_links_start_quietly_and_ask_to_install() {
        assert_eq!(heroic_url("heroic:legendary:Sugar", true).unwrap(), "heroic://launch/legendary/Sugar?gui=false");
        assert_eq!(heroic_url("heroic:nile:amzn1.adg.product.x", false).unwrap(), "heroic://launch/nile/amzn1.adg.product.x");
        assert_eq!(heroic_url("heroic:zoom:7", true).unwrap(), "heroic://launch/zoom/7");
        assert!(heroic_url("heroic:gog:a&b", true).is_none() && heroic_url("egl:x", true).is_none());
    }
}
