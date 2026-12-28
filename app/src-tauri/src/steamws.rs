//! Steam Workshop and the developer's own start options, for a Steam game's page.
//! Everything is read-only: Steam's local files, and Steam's public metadata. Subscribing and
//! unsubscribing happen in Steam; Obsydyn never downloads Workshop files.
use obsydyn_adapters::steam_meta::{self, LaunchEntry};
use obsydyn_core::run::LaunchSpec;
use obsydyn_core::Game;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::Manager;

fn digits(s: &str) -> Option<String> {
    (!s.is_empty() && s.len() < 20 && s.chars().all(|c| c.is_ascii_digit())).then(|| s.to_string())
}

#[derive(Serialize, Default, Clone, Debug)]
pub struct WsItem {
    pub id: String,
    /// "" when neither the cache nor Steam's public metadata knew it
    pub title: String,
    pub size: u64,
    pub updated: u64,
    /// Steam has a newer version than the installed one, or has not downloaded it yet
    pub pending: bool,
}

#[derive(Serialize, Default, Clone, Debug)]
pub struct WsInfo {
    /// the game has a Workshop (local Workshop files exist, or its Steam store page says so)
    pub available: bool,
    pub items: Vec<WsItem>,
    /// Steam still has Workshop downloads to do for this game
    pub pending: bool,
    pub size_on_disk: u64,
    pub last_updated: u64,
}

fn dir_size(p: &Path, depth: u8) -> u64 {
    if depth > 6 { return 0 }
    std::fs::read_dir(p).into_iter().flatten().flatten().map(|e| match e.metadata() {
        Ok(m) if m.is_dir() => dir_size(&e.path(), depth + 1),
        Ok(m) => m.len(),
        Err(_) => 0,
    }).sum()
}

fn load(cache: &Path) -> Value {
    std::fs::read_to_string(cache).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_else(|| json!({}))
}

/// Titles from Steam's public `GetPublishedFileDetails` (a POST, no key). Only what it answers
/// with a title is kept.
fn fetch_titles(ids: &[String]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for chunk in ids.chunks(100) {
        let mut form: Vec<(String, String)> = vec![("itemcount".into(), chunk.len().to_string())];
        for (i, id) in chunk.iter().enumerate() { form.push((format!("publishedfileids[{i}]"), id.clone())) }
        let pairs: Vec<(&str, &str)> = form.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
        let r = ureq::post("https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/")
            .set("User-Agent", "Obsydyn")
            .timeout(Duration::from_secs(15))
            .send_form(&pairs);
        let Ok(r) = r else { break };
        let Ok(v) = r.into_json::<Value>() else { break };
        for d in v["response"]["publishedfiledetails"].as_array().into_iter().flatten() {
            if let (Some(id), Some(t)) = (d["publishedfileid"].as_str(), d["title"].as_str()) {
                if !t.is_empty() { out.insert(id.to_string(), t.to_string()); }
            }
        }
    }
    out
}

/// Whether the store page lists the Steam Workshop category (id 30).
fn store_has_workshop(appid: &str) -> Option<bool> {
    let v: Value = ureq::get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&filters=categories"))
        .set("User-Agent", "Obsydyn").timeout(Duration::from_secs(15)).call().ok()?.into_json().ok()?;
    let cats = v[appid]["data"]["categories"].as_array()?;
    Some(cats.iter().any(|c| c["id"].as_i64() == Some(30)))
}

pub fn workshop(libraries: &[PathBuf], appid: &str, cache: Option<&Path>) -> WsInfo {
    let Some(appid) = digits(appid) else { return WsInfo::default() };
    let mut state = None;
    let mut content: Option<PathBuf> = None;
    for lib in libraries {
        if state.is_none() { state = steam_meta::read_workshop(lib, &appid) }
        let c = lib.join("workshop/content").join(&appid);
        if content.is_none() && c.is_dir() { content = Some(c) }
    }
    let mut info = WsInfo::default();
    if let Some(s) = &state {
        info.size_on_disk = s.size_on_disk;
        info.last_updated = s.last_updated;
        info.pending = s.needs_download || s.needs_update || s.items.iter().any(|i| i.pending);
        info.items = s.items.iter().map(|i| WsItem { id: i.id.clone(), title: String::new(), size: i.size, updated: i.updated, pending: i.pending }).collect();
    }
    // folders Steam has but its list does not mention
    if let Some(c) = &content {
        for e in std::fs::read_dir(c).into_iter().flatten().flatten() {
            let id = e.file_name().to_string_lossy().to_string();
            if digits(&id).is_some() && e.path().is_dir() && !info.items.iter().any(|i| i.id == id) {
                let updated = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
                info.items.push(WsItem { id, size: dir_size(&e.path(), 0), updated, ..Default::default() });
            }
        }
    }
    let mut store = cache.map(load).unwrap_or_else(|| json!({}));
    let mut dirty = false;
    // does it have a Workshop at all? Local files say so; otherwise ask the store page once
    info.available = state.is_some() || content.is_some();
    if !info.available {
        match store["ws"][&appid].as_bool() {
            Some(b) => info.available = b,
            None => if let Some(b) = store_has_workshop(&appid) { store["ws"][&appid] = json!(b); info.available = b; dirty = true },
        }
    }
    // titles: from the cache, the rest from Steam's public metadata
    let missing: Vec<String> = info.items.iter().filter(|i| store["t"][&i.id].as_str().is_none()).map(|i| i.id.clone()).collect();
    if !missing.is_empty() {
        for (id, t) in fetch_titles(&missing) { store["t"][id] = json!(t); dirty = true }
    }
    for i in info.items.iter_mut() { i.title = store["t"][&i.id].as_str().unwrap_or("").to_string() }
    if dirty { if let Some(c) = cache { let _ = std::fs::create_dir_all(c.parent().unwrap_or(Path::new("."))); let _ = std::fs::write(c, store.to_string()); } }
    info.items.sort_by(|a, b| b.updated.cmp(&a.updated));
    info
}

fn cache_file(h: &tauri::AppHandle) -> Option<PathBuf> { h.path().app_local_data_dir().ok().map(|d| d.join("steam_workshop.json")) }

/// The Workshop items of a Steam game: installed or subscribed, from Steam's local files.
#[tauri::command]
pub async fn steam_workshop(h: tauri::AppHandle, appid: String) -> WsInfo {
    let cache = cache_file(&h);
    tauri::async_runtime::spawn_blocking(move || workshop(&crate::sources::steam_libraries(), &appid, cache.as_deref())).await.unwrap_or_default()
}

/// Opens Steam's own Workshop page of a game ("browse") or of one item ("item").
#[tauri::command(async)]
pub fn steam_workshop_open(kind: String, id: String) -> Result<(), String> {
    let id = digits(&id).ok_or("bad id")?;
    let url = match kind.as_str() {
        "browse" => format!("steam://url/SteamWorkshopPage/{id}"),
        "item" => format!("steam://url/CommunityFilePage/{id}"),
        _ => return Err("not an allowed address".into()),
    };
    open(&url)
}

fn open(url: &str) -> Result<(), String> {
    #[cfg(windows)]
    let r = std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(not(windows))]
    let r = std::process::Command::new("xdg-open").arg(url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ start options

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct StartOption {
    /// the number Steam's launch link takes: the place in the list of options that apply here
    pub index: usize,
    /// the developer's description, in the person's language when they gave one
    pub label: String,
    /// the program and options as shipped
    pub detail: String,
    pub kind: String,
}

fn lang_name(l: &str) -> &'static str {
    match l { "de" => "german", "fr" => "french", "es" => "spanish", "it" => "italian", "pt" => "brazilian", "pl" => "polish", "nl" => "dutch", "tr" => "turkish", "pt-BR" => "brazilian", _ => "english" }
}

fn os_ok(e: &LaunchEntry, os: &str) -> bool {
    e.oslist.is_empty() || e.oslist.split(',').any(|o| o.trim().eq_ignore_ascii_case(os))
}

/// The entries the developer shipped that apply on this PC, as Steam lists them for the person:
/// no beta-branch or DLC-only entries. Fewer than two entries is no choice, so nothing.
pub fn options_from(entries: &[LaunchEntry], lang: &str) -> Vec<StartOption> {
    let here = if cfg!(windows) { "windows" } else { "linux" };
    // on Linux a game with no native entries runs its Windows entries through Proton
    let os = if cfg!(windows) || entries.iter().any(|e| os_ok(e, "linux")) { here } else { "windows" };
    let ln = lang_name(lang);
    let list: Vec<&LaunchEntry> = entries.iter().filter(|e| e.betakey.is_empty() && e.ownsdlc.is_empty() && os_ok(e, os)).collect();
    if list.len() < 2 { return Vec::new() }
    list.iter().enumerate().map(|(index, e)| {
        let loc = |n: &str| e.description_loc.iter().find(|(l, _)| l == n).map(|(_, d)| d.clone()).filter(|d| !d.is_empty());
        let exe = e.executable.rsplit(['/', '\\']).next().unwrap_or("").to_string();
        let detail = format!("{exe} {}", e.arguments).trim().to_string();
        let label = loc(ln).or_else(|| loc("english")).or_else(|| Some(e.description.clone()).filter(|d| !d.is_empty())).unwrap_or_else(|| if detail.is_empty() { format!("Option {}", index + 1) } else { detail.clone() });
        StartOption { index, label, detail, kind: e.kind.clone() }
    }).collect()
}

/// The developer's start options of an installed Steam game, from Steam's appcache/appinfo.vdf.
#[tauri::command]
pub async fn steam_start_options(appid: String, lang: String) -> Result<Vec<StartOption>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = crate::sources::steam_roots().iter().find_map(|r| obsydyn_adapters::steam_meta::appinfo_path(r)).ok_or("Steam's app info was not found")?;
        let e = steam_meta::read_launch_entries(&path, &appid)?;
        Ok(options_from(&e, &lang))
    }).await.map_err(|e| e.to_string())?
}

/// Starts a Steam game with one of its developer's options, through Steam's launch link.
/// `option`: the person's choice (the index of a start option), empty for the usual start.
pub fn option_spec(g: &Game, option: Option<&str>) -> Option<LaunchSpec> {
    if g.source != obsydyn_core::Source::Steam { return None }
    let idx = digits(option?.trim())?;
    let id = digits(g.native_id.as_deref()?)?;
    // `steam://launch/<appid>/<anything>/<index>`: reported by Steam users (see
    // docs/research/steam-workshop-launch.md); Steam is the one that starts the game
    let url = format!("steam://launch/{id}/obsydyn/{idx}");
    let program = if cfg!(windows) { "explorer.exe" } else { "steam" };
    Some(LaunchSpec { program: program.into(), args: vec![url], watch: g.exe.clone().filter(|e| e.is_dir()), ..Default::default() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(key: &str, exe: &str, args: &str, desc: &str) -> LaunchEntry {
        LaunchEntry { key: key.into(), executable: exe.into(), arguments: args.into(), description: desc.into(), ..Default::default() }
    }

    #[test]
    fn a_single_entry_is_no_choice() {
        assert!(options_from(&[e("0", "g.exe", "", "")], "en").is_empty());
    }

    #[test]
    fn options_use_the_developers_text_and_skip_gated_entries() {
        let mut beta = e("2", "b.exe", "", "Beta only");
        beta.betakey = "beta".into();
        let mut german = e("1", "g_noeac.exe", "-offline", "Play without anti-cheat");
        german.description_loc = vec![("german".into(), "Ohne Anti-Cheat spielen".into())];
        let mut dlc = e("3", "d.exe", "", "DLC");
        dlc.ownsdlc = "123".into();
        let list = options_from(&[e("0", "C:\\g\\game.exe", "", ""), german, beta, dlc], "de");
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].index, 0);
        assert_eq!(list[0].label, "game.exe");
        assert_eq!(list[1].index, 1);
        assert_eq!(list[1].label, "Ohne Anti-Cheat spielen");
        assert_eq!(list[1].detail, "g_noeac.exe -offline");
        assert_eq!(options_from(&[e("0", "a.exe", "", ""), e("1", "b.exe", "", "Safe mode")], "en")[1].label, "Safe mode");
    }

    #[test]
    fn the_launch_link_is_steams_and_only_digits() {
        let mut g = Game::new(obsydyn_core::Source::Steam, "620", "Portal 2");
        g.native_id = Some("620".into());
        let s = option_spec(&g, Some("2")).unwrap();
        assert_eq!(s.args, vec!["steam://launch/620/obsydyn/2"]);
        assert!(option_spec(&g, Some("2/../x")).is_none());
        assert!(option_spec(&g, Some("")).is_none());
        assert!(option_spec(&g, None).is_none());
    }

    #[test]
    fn workshop_lists_installed_items_without_a_network() {
        let t = tempfile::tempdir().unwrap();
        let ws = t.path().join("workshop");
        std::fs::create_dir_all(ws.join("content/7/55")).unwrap();
        std::fs::write(ws.join("content/7/55/a.bin"), [0u8; 10]).unwrap();
        std::fs::write(ws.join("appworkshop_7.acf"), "\"AppWorkshop\"\n{\n\"NeedsDownload\" \"1\"\n\"WorkshopItemsInstalled\"\n{\n\"11\"\n{\n\"size\" \"5\"\n\"timeupdated\" \"9\"\n}\n}\n}\n").unwrap();
        let cache = t.path().join("c.json");
        std::fs::write(&cache, r#"{"t":{"11":"Cached","55":"Folder only"}}"#).unwrap();
        let w = workshop(&[t.path().to_path_buf()], "7", Some(&cache));
        assert!(w.available && w.pending);
        assert_eq!(w.items.len(), 2);
        assert!(w.items.iter().any(|i| i.id == "11" && i.title == "Cached" && i.size == 5));
        assert!(w.items.iter().any(|i| i.id == "55" && i.title == "Folder only" && i.size == 10));
    }
}
