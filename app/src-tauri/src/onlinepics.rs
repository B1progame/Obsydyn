//! The game pictures the person's own website shows. A small copy of each cover the library already uses is
//! made here, off the interface and one at a time, and only what changed goes up, sealed (obsydyn-online
//! pics.rs). Follows "Show my library online"; a game that is not shared never gets one.

use base64::{engine::general_purpose::STANDARD, Engine};
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;
use obsydyn_core::{GameId, ProfileId};
use obsydyn_online::pics::{self, Pack, Pic};
use obsydyn_online::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

use crate::App;

/// For the website's lists, and for the picture that travels inside a "send a game" message.
const COVER: (u32, u32) = (160, 240);
const MESSAGE: (u32, u32) = (96, 144);
/// A picture that could not be had is tried again after this.
const RETRY: Duration = Duration::from_secs(6 * 3600);

/// Where one game's cover comes from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Source {
    Data(String),
    Url(String),
    File(PathBuf),
}

impl Source {
    /// Changes when the picture may have changed.
    fn key(&self) -> String {
        let mut h = Sha256::new();
        match self {
            Source::Data(d) => h.update(d.as_bytes()),
            Source::Url(u) => h.update(u.as_bytes()),
            Source::File(p) => {
                h.update(p.to_string_lossy().as_bytes());
                if let Ok(m) = std::fs::metadata(p) {
                    h.update(m.len().to_le_bytes());
                    h.update(m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs()).to_le_bytes());
                }
            }
        }
        h.finalize().iter().take(16).map(|b| format!("{b:02x}")).collect()
    }

    /// The picture's bytes. A web address is one the app already shows this cover from.
    fn read(&self) -> Option<Vec<u8>> {
        let data = |d: &str| STANDARD.decode(d.split_once(";base64,")?.1).ok();
        match self {
            Source::Data(d) => data(d),
            Source::Url(u) => data(&crate::artimg::fetch(u).ok()?),
            Source::File(p) => std::fs::metadata(p).ok().filter(|m| m.len() <= 12 * 1024 * 1024).and_then(|_| std::fs::read(p).ok()),
        }
    }
}

/// The person's own choice, then what was found for it, then Steam's own cover: the order the library uses.
pub(crate) fn choose(chosen: Option<&str>, found: Option<&str>, steam_file: Option<PathBuf>, steam: Option<&str>) -> Option<Source> {
    let from = |v: &str| {
        if v.starts_with("data:image/") { Some(Source::Data(v.to_string())) }
        else if v.starts_with("https://") { Some(Source::Url(v.to_string())) }
        else { None }
    };
    match chosen.filter(|v| !v.is_empty()) {
        // the person took the picture away
        Some("none") => return None,
        Some(v) => if let Some(s) = from(v) { return Some(s) },
        None => {}
    }
    if let Some(s) = found.and_then(from) { return Some(s) }
    if let Some(f) = steam_file { return Some(Source::File(f)) }
    let id = steam.filter(|i| !i.is_empty() && i.len() <= 10 && i.bytes().all(|b| b.is_ascii_digit()))?;
    Some(Source::Url(format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/library_600x900.jpg")))
}

/// Steam's copy of a game's cover on this disk (older and newer folder layouts).
fn steam_local(roots: &[PathBuf], appid: &str) -> Option<PathBuf> {
    if appid.is_empty() || !appid.bytes().all(|b| b.is_ascii_digit()) { return None }
    for root in roots {
        let cache = root.join("appcache").join("librarycache");
        let flat = cache.join(format!("{appid}_library_600x900.jpg"));
        if flat.is_file() { return Some(flat) }
        let dir = cache.join(appid);
        let mut places = vec![dir.clone()];
        if let Ok(inner) = std::fs::read_dir(&dir) { places.extend(inner.flatten().map(|e| e.path()).filter(|p| p.is_dir())); }
        for place in places {
            for name in ["library_600x900.jpg", "library_capsule.jpg"] {
                if place.join(name).is_file() { return Some(place.join(name)) }
            }
        }
    }
    None
}

/// A centre crop to the wanted shape, small JPEG. None when the bytes are no picture.
pub(crate) fn shrink(bytes: &[u8], (w, h): (u32, u32)) -> Option<Vec<u8>> {
    let mut reader = image::ImageReader::new(std::io::Cursor::new(bytes)).with_guessed_format().ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(96 * 1024 * 1024);
    reader.limits(limits);
    let small = reader.decode().ok()?.resize_to_fill(w, h, FilterType::Triangle).to_rgba8();
    // see-through parts lie on the library's own dark
    let flat = image::RgbImage::from_fn(w, h, |x, y| {
        let p = small.get_pixel(x, y).0;
        let a = p[3] as u32;
        let mix = |c: u8, under: u32| ((c as u32 * a + under * (255 - a)) / 255) as u8;
        image::Rgb([mix(p[0], 18), mix(p[1], 20), mix(p[2], 30)])
    });
    let mut out = Vec::new();
    for quality in [68, 52, 38] {
        out.clear();
        JpegEncoder::new_with_quality(&mut out, quality).encode_image(&flat).ok()?;
        if out.len() <= (w * h / 5) as usize { break }
    }
    Some(out)
}

/// The small copy, made once per source. An empty file remembers a failure for a while.
fn cached(dir: &Path, source: &Source, size: (u32, u32)) -> Option<Vec<u8>> {
    let file = dir.join(format!("{}-{}.jpg", source.key(), size.0));
    if let Ok(bytes) = std::fs::read(&file) {
        if !bytes.is_empty() { return Some(bytes) }
        let age = std::fs::metadata(&file).and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok());
        if age.is_some_and(|a| a < RETRY) { return None }
    }
    let out = source.read().and_then(|b| shrink(&b, size));
    let _ = std::fs::create_dir_all(dir);
    let _ = std::fs::write(&file, out.as_deref().unwrap_or_default());
    // little CPU: a pause after every picture made
    std::thread::sleep(Duration::from_millis(40));
    out
}

/// (game id, title, where its cover comes from) for the games this profile shares, the last played first.
pub(crate) fn sources(a: &App, profile: i64) -> Vec<(String, String, Source)> {
    let setting = |key: String| a.store.get_setting(None, &key).ok().flatten();
    let field = |json: Option<String>, name: &str| json.and_then(|j| serde_json::from_str::<Value>(&j).ok()).and_then(|v| v.get(name)?.as_str().map(str::to_string));
    let mut last = HashMap::new();
    for (game, _, at) in a.store.play_sessions(&ProfileId(profile)).unwrap_or_default() {
        let seen = last.entry(game).or_insert(at);
        *seen = at.max(*seen);
    }
    let roots = crate::sources::steam_roots();
    let mut games = crate::onlinex::own_library(a, profile);
    games.sort_by_key(|g| std::cmp::Reverse(last.get(&g.id.0).copied().unwrap_or_default()));
    games
        .iter()
        .filter_map(|g| {
            let chosen = field(setting(format!("look:{}", g.id.0)), "tile");
            let found = field(setting(format!("art:{}", g.id.0)), "tile");
            let steam = if matches!(g.source, obsydyn_core::Source::Steam) { g.native_id.clone() } else { field(setting(format!("ident:{}", g.id.0)), "steam") };
            let file = steam.as_deref().and_then(|id| steam_local(&roots, id));
            let source = choose(chosen.as_deref(), found.as_deref(), file, steam.as_deref())?;
            Some((g.id.0.clone(), g.title.chars().filter(|c| !c.is_control()).take(80).collect(), source))
        })
        .collect()
}

/// What this PC has put on the server. Holds the pack keys, which open nothing but copies of these covers.
#[derive(Default, Serialize, Deserialize)]
struct Manifest {
    device: String,
    seen: String,
    to: Vec<String>,
    packs: Vec<Pack>,
}

fn manifest_file(app: &AppHandle, profile: i64) -> Option<PathBuf> {
    Some(app.path().app_data_dir().ok()?.join("online-pics").join(format!("{profile}.json")))
}

/// Switched off: the server drops the pictures with the PC, so nothing of them counts as sent.
pub(crate) fn forget(app: &AppHandle, profile: i64) {
    if let Some(f) = manifest_file(app, profile) { let _ = std::fs::remove_file(f); }
}

static BUSY: AtomicBool = AtomicBool::new(false);
static NEXT: Mutex<Option<Instant>> = Mutex::new(None);
/// (profile, device) whose server side was compared once since the start
static COMPARED: OnceLock<Mutex<HashSet<(i64, String)>>> = OnceLock::new();

/// Called by the online thread while the library is shared; looks at most once a minute.
pub(crate) fn kick(app: &AppHandle, client: &Client, profile: i64) {
    {
        let Ok(mut next) = NEXT.lock() else { return };
        if next.is_some_and(|t| Instant::now() < t) || BUSY.swap(true, Ordering::SeqCst) { return }
        *next = Some(Instant::now() + Duration::from_secs(60));
    }
    let (app, client) = (app.clone(), client.clone());
    let spawned = std::thread::Builder::new().name("online-pics".into()).spawn(move || {
        sync(&app, &client, profile);
        BUSY.store(false, Ordering::SeqCst);
    });
    if spawned.is_err() { BUSY.store(false, Ordering::SeqCst); }
}

fn shared_now(app: &AppHandle, profile: i64) -> bool {
    app.state::<Mutex<App>>().lock().is_ok_and(|a| crate::onlinex::shares_pc(&a, profile))
}

fn sync(app: &AppHandle, client: &Client, profile: i64) -> Option<()> {
    let devices = client.pic_devices();
    if devices.is_empty() { return None }
    let file = manifest_file(app, profile)?;
    let cache = app.path().app_cache_dir().ok()?.join("online-pics");
    let list = {
        let state = app.state::<Mutex<App>>();
        let a = state.lock().ok()?;
        if !crate::onlinex::shares_pc(&a, profile) { return None }
        sources(&a, profile)
    };
    let mut had: Manifest = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    if had.device != client.device_id() { had = Manifest { device: client.device_id().to_string(), ..Default::default() }; }

    let compared = COMPARED.get_or_init(Default::default);
    let me = (profile, had.device.clone());
    if !compared.lock().ok()?.contains(&me) {
        let (packs, to) = client.pics_on_server().ok()?;
        let before = had.packs.len();
        had.packs.retain(|p| packs.contains(&p.id));
        let mut to = to;
        to.sort();
        if before != had.packs.len() || to != had.to { had.seen.clear(); had.to = to; }
        compared.lock().ok()?.insert(me.clone());
    }

    let mut h = Sha256::new();
    for (id, title, source) in &list { h.update(format!("{id}\0{title}\0{}\n", source.key()).as_bytes()); }
    let seen: String = h.finalize().iter().map(|b| format!("{b:02x}")).collect();
    // nothing changed: nothing is made, nothing is sent
    if had.seen == seen && had.to == devices { return Some(()) }

    let mut missed = false;
    let pictures: Vec<Pic> = list.iter().filter_map(|(id, title, source)| {
        let jpeg = cached(&cache, source, COVER);
        missed |= jpeg.is_none();
        Some(Pic { id: id.clone(), title: title.clone(), jpeg: jpeg? })
    }).collect();
    let pictures = pics::within_limits(pictures);
    if !shared_now(app, profile) { return None }

    let (keep, fresh) = pics::plan(&had.packs, &pictures);
    let same = fresh.is_empty() && keep.len() == had.packs.len() && had.to == devices;
    if !same {
        let mut packs = keep;
        for group in fresh {
            let (pack, bytes) = pics::seal_pack(&group.into_iter().cloned().collect::<Vec<_>>()).ok()?;
            client.upload_pic_pack(&pack, &bytes).ok()?;
            packs.push(pack);
        }
        match client.publish_pic_index(&packs) {
            Ok(to) => { had.packs = packs; had.to = to; }
            Err(_) => {
                // the server may have lost some (the PC was removed there): look again next time
                if let Ok(mut c) = compared.lock() { c.remove(&me); }
                return None;
            }
        }
    }
    // switched off while this was on its way up
    if !shared_now(app, profile) {
        let _ = client.unpublish_pc();
        forget(app, profile);
        return None;
    }
    had.seen = if missed { String::new() } else { seen };
    std::fs::create_dir_all(file.parent()?).ok()?;
    std::fs::write(&file, serde_json::to_vec(&had).ok()?).ok()
}

/// The small picture that goes inside a "send a game" message, as base64 JPEG.
#[tauri::command]
pub(crate) async fn game_picture(app: AppHandle, id: String) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let source = {
            let state = app.state::<Mutex<App>>();
            let a = state.lock().ok()?;
            let game = a.store.get_game(&GameId(id.clone())).ok().flatten()?;
            let setting = |key: String| a.store.get_setting(None, &key).ok().flatten().and_then(|j| serde_json::from_str::<Value>(&j).ok());
            let field = |key: String, name: &str| setting(key).and_then(|v| v.get(name)?.as_str().map(str::to_string));
            let steam = if matches!(game.source, obsydyn_core::Source::Steam) { game.native_id.clone() } else { field(format!("ident:{id}"), "steam") };
            let file = steam.as_deref().and_then(|s| steam_local(&crate::sources::steam_roots(), s));
            choose(field(format!("look:{id}"), "tile").as_deref(), field(format!("art:{id}"), "tile").as_deref(), file, steam.as_deref())?
        };
        let cache = app.path().app_cache_dir().ok()?.join("online-pics");
        Some(STANDARD.encode(cached(&cache, &source, MESSAGE)?))
    })
    .await
    .ok()
    .flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A cover drawn here: two tones, a disc and stripes.
    fn drawn(w: u32, h: u32, seed: u32) -> Vec<u8> {
        let img = image::RgbImage::from_fn(w, h, |x, y| {
            let (dx, dy) = (x as i64 - w as i64 / 2, y as i64 - h as i64 / 3);
            if dx * dx + dy * dy < (w as i64 / 4).pow(2) { image::Rgb([240, 200, 90]) }
            else if (x + y + seed * 7) / 40 % 2 == 0 { image::Rgb([(seed * 40 % 200) as u8, 60, (y * 200 / h) as u8]) }
            else { image::Rgb([30, (x * 180 / w) as u8, 110]) }
        });
        let mut out = std::io::Cursor::new(Vec::new());
        img.write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    }

    #[test]
    fn a_cover_becomes_a_small_upright_jpeg() {
        for (w, h) in [(600, 900), (920, 430), (64, 64)] {
            let small = shrink(&drawn(w, h, 1), COVER).unwrap();
            assert_eq!(image::load_from_memory(&small).map(|i| (i.width(), i.height())).unwrap(), COVER);
            assert!(small.len() < 12_000, "{} bytes", small.len());
            println!("{w}x{h}: {} bytes, in a message {}", small.len(), shrink(&drawn(w, h, 1), MESSAGE).unwrap().len());
        }
        assert!(shrink(b"not a picture", COVER).is_none());
    }

    #[test]
    fn the_cover_the_library_shows_is_the_one_taken() {
        let file = Some(PathBuf::from("C:/Steam/appcache/librarycache/620/library_600x900.jpg"));
        assert_eq!(choose(Some("none"), Some("https://a.steamstatic.com/x.jpg"), file.clone(), Some("620")), None);
        assert_eq!(choose(Some("data:image/png;base64,AA=="), None, file.clone(), None), Some(Source::Data("data:image/png;base64,AA==".into())));
        assert_eq!(choose(None, Some("https://cdn2.steamgriddb.com/g.png"), file.clone(), Some("620")), Some(Source::Url("https://cdn2.steamgriddb.com/g.png".into())));
        assert_eq!(choose(None, None, file.clone(), Some("620")), file.map(Source::File));
        assert!(matches!(choose(None, None, None, Some("620")), Some(Source::Url(u)) if u.ends_with("/620/library_600x900.jpg")));
        assert_eq!(choose(None, None, None, Some("../1")), None);
        assert_eq!(choose(None, Some("file:///C:/x.png"), None, None), None);
    }

    #[test]
    fn a_picture_is_made_once_and_again_when_the_file_changed() {
        let dir = std::env::temp_dir().join(format!("obsydyn-pics-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("cover.png");
        std::fs::write(&file, drawn(600, 900, 2)).unwrap();
        let source = Source::File(file.clone());
        let first = cached(&dir, &source, COVER).unwrap();
        let key = source.key();
        assert_eq!(cached(&dir, &source, COVER).unwrap(), first);
        std::fs::write(&file, drawn(300, 450, 3)).unwrap();
        assert_ne!(source.key(), key);
        assert_ne!(cached(&dir, &source, COVER).unwrap(), first);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
