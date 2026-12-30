//! Mod manager: mods per game, kept in Obsydyn's own library and copied into the game's folder only while
//! they are switched on. Switching off removes exactly the files that were placed and puts back any file
//! they replaced. Profiles are named sets of switched-on mods.
//!
//! Hard limits, checked before anything is written:
//! - games with anti-cheat (files in the folder, or marked in the database) and online games are left alone
//! - copies that look cracked or emulated are left alone, and no emulator or crack file is ever written
//! - programs that would replace the game's own program are never placed (only files under a folder)
//! - nothing is read from or written to a running game
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::io::Read;
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Mod {
    pub id: String,
    pub name: String,
    pub version: String,
    /// "file", "modrinth" or "thunderstore"
    pub source: String,
    pub url: String,
    pub added: i64,
    pub enabled: bool,
    /// where each file goes, relative to the game's folder
    pub files: Vec<String>,
    /// files this mod replaced when it was switched on (the originals are kept)
    #[serde(default)]
    pub backed: Vec<String>,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
pub struct State {
    pub mods: Vec<Mod>,
    pub profiles: BTreeMap<String, Vec<String>>,
    pub active: String,
    /// target file -> the mod that placed it
    pub placed: BTreeMap<String, String>,
}

/// The files of one game's mods: `root` holds the state, the library and the kept originals; `folder` is the game.
pub struct Lib { pub root: PathBuf, pub folder: PathBuf }

// ---------------------------------------------------------------- limits

const CRACK_FILES: [&str; 14] = ["steam_emu.ini", "steamclient_loader", "steam_settings", "cream_api.ini", "smartsteamemu", "codex.ini", "rune.ini", "ali213.ini", "steamstart.exe", "goldberg", "empress", "tenoke", "onlinefix", "skidrow"];
const CRACK_TARGETS: [&str; 8] = ["steam_api.dll", "steam_api64.dll", "steamclient.dll", "steamclient64.dll", "galaxy.dll", "galaxy64.dll", "eossdk-win64-shipping.dll", "eosovh-win64-shipping.dll"];
const PROGRAMS: [&str; 10] = ["exe", "bat", "cmd", "ps1", "msi", "scr", "com", "vbs", "lnk", "appimage"];

/// The first crack or emulator marker in the folder (two levels deep).
pub fn crack_found(folder: &Path) -> Option<String> {
    fn look(dir: &Path, depth: usize) -> Option<String> {
        for e in std::fs::read_dir(dir).ok()?.flatten() {
            let name = e.file_name().to_string_lossy().to_lowercase();
            if CRACK_FILES.iter().any(|w| name.contains(w)) || name.ends_with(".nfo") { return Some(e.file_name().to_string_lossy().to_string()) }
            if depth > 0 && e.path().is_dir() { if let Some(f) = look(&e.path(), depth - 1) { return Some(f) } }
        }
        None
    }
    look(folder, 2)
}

/// Why this game gets no mods, or None. `anticheat` and `online` come from the database (None = unknown, allowed).
pub fn refusal(folder: &Path, anticheat: Option<bool>, online: Option<bool>) -> Option<String> {
    if let Some(f) = crate::filepatch::anticheat_found(folder) { return Some(format!("This game has anti-cheat ({f}). Obsydyn adds no mods to it.")) }
    if anticheat == Some(true) { return Some("This game has anti-cheat. Obsydyn adds no mods to it.".into()) }
    if online == Some(true) { return Some("This is an online game. Obsydyn adds no mods to it.".into()) }
    if let Some(f) = crack_found(folder) { return Some(format!("This copy looks modified or emulated ({f}). Obsydyn leaves it alone.")) }
    None
}

/// Why a target path may not be written, or None. Targets stay inside the game's folder.
pub fn blocked_target(rel: &str) -> Option<&'static str> {
    let t = rel.replace('\\', "/");
    let p = Path::new(&t);
    if t.trim().is_empty() || p.is_absolute() || t.contains(':') { return Some("a path outside the game's folder") }
    let mut depth = 0;
    for c in p.components() {
        match c { std::path::Component::Normal(_) => depth += 1, std::path::Component::CurDir => {}, _ => return Some("a path outside the game's folder") }
    }
    let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    if CRACK_TARGETS.contains(&name.as_str()) || CRACK_FILES.iter().any(|w| name.contains(w)) || name.ends_with(".nfo") { return Some("a store or emulator file") }
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if PROGRAMS.contains(&ext.as_str()) { return Some("a program") }
    if matches!(ext.as_str(), "dll" | "so" | "sh") && depth < 2 { return Some("a library in the game's main folder") }
    if t.starts_with("obsydyn") || t.to_lowercase().starts_with(".obsydyn") { return Some("Obsydyn's own folder") }
    None
}

// ---------------------------------------------------------------- where an archive's files go

fn clean(n: &str) -> String { n.replace('\\', "/").trim_start_matches("./").trim_matches('/').to_string() }

/// Maps the files of a mod archive to places in the game's folder. `has_dir` says whether the game already has that top folder.
/// Thunderstore packages (with a manifest.json) go under BepInEx; an archive that already starts with one of the
/// game's own folders keeps its layout; a lone file goes to mods/; anything else to mods/<name>/.
pub fn plan(names: &[String], mod_name: &str, has_dir: &dyn Fn(&str) -> bool) -> Vec<(String, String)> {
    let all: Vec<String> = names.iter().map(|n| clean(n)).filter(|n| !n.is_empty() && !n.ends_with("/")).collect();
    if all.is_empty() { return vec![] }
    let safe = {
        let s: String = mod_name.chars().map(|c| if c.is_ascii_alphanumeric() || "-_. ".contains(c) { c } else { '_' }).collect();
        let s = s.trim().to_string();
        if s.is_empty() { "mod".to_string() } else { s }
    };
    // one wrapping folder around everything: dropped unless the game itself has a folder of that name
    let top: Vec<&str> = all.iter().map(|n| n.split('/').next().unwrap_or("")).collect();
    let wrapped = all.iter().all(|n| n.contains('/')) && top.iter().all(|t| *t == top[0]) && !has_dir(top[0]) && !["bepinex", "mods", "plugins", "data"].contains(&top[0].to_lowercase().as_str());
    let inner: Vec<(String, String)> = all.iter().map(|n| (n.clone(), if wrapped { n.splitn(2, '/').nth(1).unwrap_or(n).to_string() } else { n.clone() })).collect();
    let ts = inner.iter().any(|(_, i)| i.eq_ignore_ascii_case("manifest.json"));
    if ts {
        return inner.into_iter().filter_map(|(src, i)| {
            let low = i.to_lowercase();
            if !i.contains('/') && ["manifest.json", "icon.png", "readme.md", "changelog.md", "license", "license.txt", "license.md"].contains(&low.as_str()) { return None }
            let t = if let Some(r) = i.strip_prefix("BepInEx/").or_else(|| i.strip_prefix("bepinex/")) { format!("BepInEx/{r}") }
                else if let Some(r) = low.strip_prefix("config/").map(|_| &i[7..]) { format!("BepInEx/config/{r}") }
                else if let Some(r) = ["plugins/", "patchers/", "monomod/", "core/"].iter().find(|p| low.starts_with(*p)).map(|p| (p.trim_end_matches('/'), &i[p.len()..])) { format!("BepInEx/{}/{safe}/{}", r.0, r.1) }
                else { format!("BepInEx/plugins/{safe}/{i}") };
            Some((src, t))
        }).collect();
    }
    if inner.len() == 1 && !inner[0].1.contains('/') { return vec![(inner[0].0.clone(), format!("mods/{}", inner[0].1))] }
    let first: Vec<&str> = inner.iter().map(|(_, i)| i.split('/').next().unwrap_or("")).collect();
    if inner.iter().all(|(_, i)| i.contains('/')) && first.iter().all(|f| has_dir(f)) { return inner }
    if inner.iter().all(|(_, i)| i.contains('/')) && first.iter().all(|f| ["bepinex", "mods", "plugins", "data", "content", "paks", "~mods", "smapi-internal"].contains(&f.to_lowercase().as_str())) { return inner }
    inner.into_iter().map(|(src, i)| (src, format!("mods/{safe}/{i}"))).collect()
}

// ---------------------------------------------------------------- state on disk

impl Lib {
    fn state_file(&self) -> PathBuf { self.root.join("state.json") }
    fn lib_dir(&self, id: &str) -> PathBuf { self.root.join("library").join(id) }
    fn backup_dir(&self, id: &str) -> PathBuf { self.root.join("backup").join(id) }

    pub fn load(&self) -> State { std::fs::read_to_string(self.state_file()).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default() }
    pub fn save(&self, s: &State) -> Result<(), String> {
        std::fs::create_dir_all(&self.root).map_err(|e| e.to_string())?;
        let tmp = self.root.join("state.json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(s).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, self.state_file()).map_err(|e| e.to_string())
    }

    /// Puts a mod in the library, switched off. `entries` are (name in the archive, bytes).
    pub fn add(&self, name: &str, version: &str, source: &str, url: &str, entries: Vec<(String, Vec<u8>)>, now: i64) -> Result<Mod, String> {
        let has = |d: &str| std::fs::read_dir(&self.folder).map(|r| r.flatten().any(|e| e.path().is_dir() && e.file_name().to_string_lossy().eq_ignore_ascii_case(d))).unwrap_or(false);
        let names: Vec<String> = entries.iter().map(|e| e.0.clone()).collect();
        let placed = plan(&names, name, &has);
        if placed.is_empty() { return Err("There are no files in this mod".into()) }
        for (_, t) in &placed { if let Some(why) = blocked_target(t) { return Err(format!("This mod wants to place {why} ({t}). Obsydyn does not install that.")) } }
        let mut st = self.load();
        let slug: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase();
        let mut id = if slug.is_empty() { "mod".to_string() } else { slug.chars().take(24).collect() };
        let base = id.clone();
        let mut n = 2;
        while st.mods.iter().any(|m| m.id == id) { id = format!("{base}-{n}"); n += 1 }
        let dir = self.lib_dir(&id);
        let mut files = Vec::new();
        let mut size = 0u64;
        for (src, target) in &placed {
            let bytes = entries.iter().find(|e| clean(&e.0) == *src).map(|e| &e.1).ok_or("The mod is damaged")?;
            let to = dir.join(target);
            if let Some(p) = to.parent() { std::fs::create_dir_all(p).map_err(|e| e.to_string())? }
            std::fs::write(&to, bytes).map_err(|e| e.to_string())?;
            size += bytes.len() as u64;
            files.push(target.clone());
        }
        let m = Mod { id, name: name.to_string(), version: version.to_string(), source: source.to_string(), url: url.to_string(), added: now, enabled: false, files, backed: vec![], size };
        st.mods.push(m.clone());
        self.save(&st)?;
        Ok(m)
    }

    /// Switches a mod on: its files are copied into the game; a file that was there before is kept aside.
    pub fn enable(&self, id: &str) -> Result<(), String> {
        let mut st = self.load();
        let i = st.mods.iter().position(|m| m.id == id).ok_or("Unknown mod")?;
        if st.mods[i].enabled { return Ok(()) }
        let m = st.mods[i].clone();
        for f in &m.files {
            if let Some(why) = blocked_target(f) { return Err(format!("{why} is not placed")) }
            if let Some(other) = st.placed.get(f).filter(|o| *o != id) {
                let who = st.mods.iter().find(|x| &x.id == other).map(|x| x.name.clone()).unwrap_or_default();
                return Err(format!("{who} already uses {f}. Switch it off first."));
            }
        }
        let mut done: Vec<String> = Vec::new();
        let mut backed: Vec<String> = Vec::new();
        let result: Result<(), String> = (|| {
            for f in &m.files {
                let from = self.lib_dir(id).join(f);
                let to = self.folder.join(f);
                if let Some(p) = to.parent() { std::fs::create_dir_all(p).map_err(|e| e.to_string())? }
                if to.is_file() {
                    let keep = self.backup_dir(id).join(f);
                    if let Some(p) = keep.parent() { std::fs::create_dir_all(p).map_err(|e| e.to_string())? }
                    std::fs::copy(&to, &keep).map_err(|e| e.to_string())?;
                    backed.push(f.clone());
                }
                // noted first: a copy cut short (full drive) is taken out again as well
                done.push(f.clone());
                std::fs::copy(&from, &to).map_err(|e| format!("{f}: {e}"))?;
            }
            Ok(())
        })();
        if let Err(e) = result {
            // half done: put back what was touched
            for f in &done { self.take_out(f, id, backed.contains(f)); }
            return Err(e);
        }
        for f in &m.files { st.placed.insert(f.clone(), id.to_string()); }
        st.mods[i].enabled = true;
        st.mods[i].backed = backed;
        self.save(&st)
    }

    /// False when the original could not be put back.
    fn take_out(&self, f: &str, id: &str, restore: bool) -> bool {
        let to = self.folder.join(f);
        let _ = std::fs::remove_file(&to);
        let back = !restore || std::fs::copy(self.backup_dir(id).join(f), &to).is_ok();
        // folders the mod made go away when empty, never the game's own folder
        let mut p = to.parent().map(Path::to_path_buf);
        while let Some(d) = p {
            if d == self.folder || !d.starts_with(&self.folder) || std::fs::remove_dir(&d).is_err() { break }
            p = d.parent().map(Path::to_path_buf);
        }
        back
    }

    /// Switches a mod off: its files leave the game and the originals come back.
    pub fn disable(&self, id: &str) -> Result<(), String> {
        let mut st = self.load();
        let i = st.mods.iter().position(|m| m.id == id).ok_or("Unknown mod")?;
        if !st.mods[i].enabled { return Ok(()) }
        let m = st.mods[i].clone();
        let mut stuck = None;
        for f in &m.files {
            if st.placed.get(f).map(|o| o == id).unwrap_or(false) {
                if self.take_out(f, id, m.backed.contains(f)) { st.placed.remove(f); } else { stuck = Some(f) }
            }
        }
        // the kept originals stay until every one is back
        if let Some(f) = stuck {
            self.save(&st)?;
            return Err(format!("The original of {f} could not be put back. It is still kept; try again."));
        }
        st.mods[i].enabled = false;
        st.mods[i].backed.clear();
        let _ = std::fs::remove_dir_all(self.backup_dir(id));
        self.save(&st)
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        self.disable(id)?;
        let mut st = self.load();
        st.mods.retain(|m| m.id != id);
        for set in st.profiles.values_mut() { set.retain(|x| x != id) }
        let _ = std::fs::remove_dir_all(self.lib_dir(id));
        self.save(&st)
    }

    /// The profile keeps the mods that are on right now.
    pub fn save_profile(&self, name: &str) -> Result<(), String> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 40 { return Err("Give the profile a short name".into()) }
        let mut st = self.load();
        let on: Vec<String> = st.mods.iter().filter(|m| m.enabled).map(|m| m.id.clone()).collect();
        st.profiles.insert(name.to_string(), on);
        st.active = name.to_string();
        self.save(&st)
    }

    /// Switches to a profile: mods outside it go off first, then its mods go on.
    pub fn apply_profile(&self, name: &str) -> Result<usize, String> {
        let st = self.load();
        let set = st.profiles.get(name).ok_or("Unknown profile")?.clone();
        let off: Vec<String> = st.mods.iter().filter(|m| m.enabled && !set.contains(&m.id)).map(|m| m.id.clone()).collect();
        for id in &off { self.disable(id)? }
        let mut n = 0;
        for id in &set { if self.load().mods.iter().any(|m| &m.id == id) { self.enable(id)?; n += 1 } }
        let mut st = self.load();
        st.active = name.to_string();
        self.save(&st)?;
        Ok(n)
    }

    pub fn delete_profile(&self, name: &str) -> Result<(), String> {
        let mut st = self.load();
        st.profiles.remove(name);
        if st.active == name { st.active.clear() }
        self.save(&st)
    }
}

// ---------------------------------------------------------------- reading archives and the web

/// The files of a zip, or the one file itself, or every file of a folder.
pub fn read_source(path: &Path) -> Result<(String, Vec<(String, Vec<u8>)>), String> {
    let title = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "Mod".into());
    if path.is_dir() {
        let mut out = Vec::new();
        fn walk(base: &Path, dir: &Path, out: &mut Vec<(String, Vec<u8>)>, n: &mut usize) -> Result<(), String> {
            for e in std::fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
                let p = e.path();
                if p.is_dir() { walk(base, &p, out, n)? } else {
                    *n += 1;
                    if *n > 5000 { return Err("This folder has too many files for one mod".into()) }
                    let rel = p.strip_prefix(base).unwrap_or(&p).to_string_lossy().replace('\\', "/");
                    out.push((rel, std::fs::read(&p).map_err(|e| e.to_string())?));
                }
            }
            Ok(())
        }
        walk(path, path, &mut out, &mut 0)?;
        return Ok((title, out));
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if ext == "zip" || bytes.starts_with(b"PK\x03\x04") && ext != "jar" { return Ok((title, unzip(&bytes)?)) }
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    Ok((title, vec![(name, bytes)]))
}

pub fn unzip(bytes: &[u8]) -> Result<Vec<(String, Vec<u8>)>, String> {
    let (entries, delta) = crate::reshade::zip_entries(bytes)?;
    if entries.len() > 5000 { return Err("This archive has too many files for one mod".into()) }
    let mut out = Vec::new();
    for e in &entries {
        if e.name.ends_with('/') { continue }
        if blocked_target(&clean(&e.name)).map(|w| w.contains("outside")).unwrap_or(false) { return Err("This archive wants to write outside the game's folder".into()) }
        out.push((e.name.clone(), crate::reshade::zip_read(bytes, delta, e)?));
    }
    Ok(out)
}

/// A page address of Modrinth or Thunderstore, as what it names.
#[derive(Debug, PartialEq)]
pub enum Link { Modrinth(String), Thunderstore(String, String), Direct(String) }

pub fn parse_link(url: &str) -> Option<Link> {
    let u = url.trim();
    let rest = u.strip_prefix("https://")?;
    let (host, path) = rest.split_once('/').unwrap_or((rest, ""));
    let host = host.trim_start_matches("www.");
    let seg: Vec<&str> = path.split(['?', '#']).next().unwrap_or("").split('/').filter(|s| !s.is_empty()).collect();
    match host {
        "modrinth.com" if seg.len() >= 2 && ["mod", "plugin", "datapack", "shader", "resourcepack"].contains(&seg[0]) => Some(Link::Modrinth(seg[1].to_string())),
        "thunderstore.io" => {
            // /c/<community>/p/<owner>/<name>/ or /package/<owner>/<name>/
            let at = seg.iter().position(|s| *s == "p" || *s == "package")?;
            Some(Link::Thunderstore(seg.get(at + 1)?.to_string(), seg.get(at + 2)?.to_string()))
        }
        "cdn.modrinth.com" | "gcdn.thunderstore.io" => Some(Link::Direct(u.to_string())),
        _ => None,
    }
}

const UA: &str = concat!("Obsydyn/", env!("CARGO_PKG_VERSION"), " (game launcher)");

fn get_json(url: &str) -> Result<serde_json::Value, String> {
    ureq::get(url).set("User-Agent", UA).timeout(std::time::Duration::from_secs(15)).call().map_err(|_| "The site could not be reached. Check the internet connection.".to_string())?.into_json().map_err(|e| e.to_string())
}

fn download(url: &str) -> Result<Vec<u8>, String> {
    let ok = url.starts_with("https://cdn.modrinth.com/") || url.starts_with("https://gcdn.thunderstore.io/") || url.starts_with("https://thunderstore.io/package/download/");
    if !ok { return Err("Obsydyn only downloads mods from Modrinth and Thunderstore".into()) }
    let r = ureq::get(url).set("User-Agent", UA).timeout(std::time::Duration::from_secs(180)).call().map_err(|_| "The download failed. Check the connection.".to_string())?;
    let mut v = Vec::new();
    r.into_reader().take(400 << 20).read_to_end(&mut v).map_err(|e| e.to_string())?;
    Ok(v)
}

fn hex(b: &[u8]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }

/// Downloads what a link names: (name, version, source, entries).
pub fn fetch(link: &Link) -> Result<(String, String, &'static str, Vec<(String, Vec<u8>)>), String> {
    match link {
        Link::Modrinth(slug) => {
            let proj = get_json(&format!("https://api.modrinth.com/v2/project/{slug}"))?;
            let name = proj["title"].as_str().unwrap_or(slug).to_string();
            let vers = get_json(&format!("https://api.modrinth.com/v2/project/{slug}/version"))?;
            let v = vers.as_array().and_then(|a| a.first()).ok_or("This project has no download")?;
            let files = v["files"].as_array().ok_or("This project has no download")?;
            let f = files.iter().find(|f| f["primary"].as_bool() == Some(true)).or(files.first()).ok_or("This project has no download")?;
            let (url, fname) = (f["url"].as_str().ok_or("This project has no download")?, f["filename"].as_str().unwrap_or("mod.jar"));
            if fname.ends_with(".mrpack") { return Err("This is a modpack. Modpacks install in the Modrinth App.".into()) }
            let bytes = download(url)?;
            if let Some(want) = f["hashes"]["sha512"].as_str() {
                use sha2::Digest;
                if hex(&sha2::Sha512::digest(&bytes)) != want.to_lowercase() { return Err("The download does not match its checksum".into()) }
            }
            let entries = if fname.ends_with(".zip") { unzip(&bytes)? } else { vec![(fname.to_string(), bytes)] };
            Ok((name, v["version_number"].as_str().unwrap_or("").to_string(), "modrinth", entries))
        }
        Link::Thunderstore(owner, name) => {
            let p = get_json(&format!("https://thunderstore.io/api/experimental/package/{owner}/{name}/"))?;
            let l = &p["latest"];
            let url = l["download_url"].as_str().ok_or("This package has no download")?;
            let bytes = download(url)?;
            Ok((name.replace('_', " "), l["version_number"].as_str().unwrap_or("").to_string(), "thunderstore", unzip(&bytes)?))
        }
        Link::Direct(u) => {
            let bytes = download(u)?;
            let fname = u.rsplit('/').next().unwrap_or("mod").split('?').next().unwrap_or("mod").to_string();
            let entries = if bytes.starts_with(b"PK\x03\x04") && !fname.ends_with(".jar") { unzip(&bytes)? } else { vec![(fname.clone(), bytes)] };
            Ok((fname.trim_end_matches(".zip").trim_end_matches(".jar").to_string(), String::new(), "file", entries))
        }
    }
}

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
pub struct View { pub folder: String, pub refused: String, pub running: bool, pub mods: Vec<Mod>, pub profiles: BTreeMap<String, Vec<String>>, pub active: String }

#[derive(Serialize, Clone)]
pub struct Found { pub slug: String, pub title: String, pub text: String, pub downloads: u64, pub url: String, pub icon: String }

struct Ctx { lib: Lib, refused: String, running: bool }

fn ctx(app: &tauri::AppHandle, a: &crate::App, game: &str) -> Result<Ctx, String> {
    use tauri::Manager;
    let g = a.store.get_game(&obsydyn_core::model::GameId(game.to_string())).map_err(|e| e.to_string())?.ok_or("Unknown game")?;
    let folder = crate::game_folder(&g).ok_or("Obsydyn cannot tell which folder this game lives in")?;
    let who = crate::buttons::Who { store: g.source.key(), game_id: &g.id.0, native_id: g.native_id.as_deref(), title: &g.title };
    let db = crate::buttons::db();
    let e = crate::buttons::lookup(db, &who);
    let refused = refusal(&folder, e.and_then(|e| e.anticheat), e.and_then(|e| e.online)).unwrap_or_default();
    let safe: String = game.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect();
    let root = app.path().app_data_dir().map_err(|e| e.to_string())?.join("mods").join(safe);
    Ok(Ctx { lib: Lib { root, folder }, refused, running: a.runs.contains_key(game) })
}

fn view(c: &Ctx) -> View {
    let st = c.lib.load();
    View { folder: c.lib.folder.to_string_lossy().to_string(), refused: c.refused.clone(), running: c.running, mods: st.mods, profiles: st.profiles, active: st.active }
}

fn with<T>(app: &tauri::AppHandle, st: &tauri::State<'_, std::sync::Mutex<crate::App>>, game: &str, write: bool, f: impl FnOnce(&Ctx) -> Result<T, String>) -> Result<T, String> {
    let c = { let a = st.lock().map_err(|e| e.to_string())?; ctx(app, &a, game)? };
    if write && !c.refused.is_empty() { return Err(c.refused.clone()) }
    if write && c.running { return Err("Close the game first. Mods change only while it is not running.".into()) }
    f(&c)
}

#[tauri::command]
pub async fn mods_state(app: tauri::AppHandle, st: tauri::State<'_, std::sync::Mutex<crate::App>>, game: String) -> Result<View, String> {
    with(&app, &st, &game, false, |c| Ok(view(c)))
}

#[tauri::command]
pub async fn mods_add(app: tauri::AppHandle, st: tauri::State<'_, std::sync::Mutex<crate::App>>, game: String, source: String) -> Result<View, String> {
    let c = { let a = st.lock().map_err(|e| e.to_string())?; ctx(&app, &a, &game)? };
    if !c.refused.is_empty() { return Err(c.refused) }
    tauri::async_runtime::spawn_blocking(move || {
        let now = obsydyn_core::store::unix_now();
        let s = source.trim();
        let (name, version, src, entries, url) = if s.starts_with("https://") {
            let link = parse_link(s).ok_or("Use a link to a mod on Modrinth or Thunderstore")?;
            let (n, v, src, e) = fetch(&link)?;
            (n, v, src, e, s.to_string())
        } else {
            let (n, e) = read_source(Path::new(s))?;
            (n, String::new(), "file", e, String::new())
        };
        c.lib.add(&name, &version, src, &url, entries, now)?;
        Ok(view(&c))
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn mods_set(app: tauri::AppHandle, st: tauri::State<'_, std::sync::Mutex<crate::App>>, game: String, id: String, on: bool) -> Result<View, String> {
    with(&app, &st, &game, true, |c| { if on { c.lib.enable(&id)? } else { c.lib.disable(&id)? } Ok(view(c)) })
}

#[tauri::command]
pub async fn mods_remove(app: tauri::AppHandle, st: tauri::State<'_, std::sync::Mutex<crate::App>>, game: String, id: String) -> Result<View, String> {
    with(&app, &st, &game, true, |c| { c.lib.remove(&id)?; Ok(view(c)) })
}

/// `what`: "save" (keep what is on now), "apply" or "delete"
#[tauri::command]
pub async fn mods_profile(app: tauri::AppHandle, st: tauri::State<'_, std::sync::Mutex<crate::App>>, game: String, name: String, what: String) -> Result<View, String> {
    with(&app, &st, &game, what == "apply", |c| {
        match what.as_str() { "save" => c.lib.save_profile(&name)?, "apply" => { c.lib.apply_profile(&name)?; } "delete" => c.lib.delete_profile(&name)?, _ => return Err("Unknown action".into()) }
        Ok(view(c))
    })
}

/// Modrinth's public search for a game's title (Minecraft and others it lists). Only the words typed go out.
#[tauri::command]
pub async fn mods_search(query: String) -> Result<Vec<Found>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let q: String = query.chars().take(80).collect();
        if q.trim().is_empty() { return Ok(vec![]) }
        let enc: String = q.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
        let v = get_json(&format!("https://api.modrinth.com/v2/search?query={enc}&limit=12&index=relevance&facets=%5B%5B%22project_type%3Amod%22%5D%5D"))?;
        Ok(v["hits"].as_array().map(|h| h.iter().map(|x| Found {
            slug: x["slug"].as_str().unwrap_or("").into(), title: x["title"].as_str().unwrap_or("").into(), text: x["description"].as_str().unwrap_or("").chars().take(120).collect(),
            downloads: x["downloads"].as_u64().unwrap_or(0), url: format!("https://modrinth.com/mod/{}", x["slug"].as_str().unwrap_or("")), icon: x["icon_url"].as_str().unwrap_or("").into(),
        }).collect()).unwrap_or_default())
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("obsydyn-mods-{tag}-{}-{}", std::process::id(), obsydyn_core::store::unix_now()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }
    fn lib(tag: &str) -> Lib {
        let base = tmp(tag);
        let folder = base.join("game");
        std::fs::create_dir_all(&folder).unwrap();
        Lib { root: base.join("data"), folder }
    }
    fn e(n: &str, b: &str) -> (String, Vec<u8>) { (n.to_string(), b.as_bytes().to_vec()) }

    #[test]
    fn a_kept_original_survives_a_failed_restore() {
        let l = lib("stuck");
        let m = l.add("A", "1", "file", "", vec![e("mods/a.jar", "new")], 0).unwrap();
        let f = l.folder.join(&m.files[0]);
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(&f, "old").unwrap();
        l.enable(&m.id).unwrap();
        // a folder in the file's place: nothing can be written there
        std::fs::remove_file(&f).unwrap();
        std::fs::create_dir_all(f.join("x")).unwrap();
        assert!(l.disable(&m.id).is_err());
        std::fs::remove_dir_all(&f).unwrap();
        l.disable(&m.id).unwrap();
        assert_eq!(std::fs::read_to_string(&f).unwrap(), "old");
    }

    #[test]
    fn targets_stay_in_the_folder_and_skip_programs_and_emulators() {
        assert!(blocked_target("mods/a.jar").is_none());
        assert!(blocked_target("BepInEx/plugins/X/x.dll").is_none());
        assert!(blocked_target("../x.txt").is_some());
        assert!(blocked_target("C:/x.txt").is_some());
        assert!(blocked_target("/etc/x").is_some());
        assert!(blocked_target("game.exe").is_some());
        assert!(blocked_target("bin/steam_api64.dll").is_some());
        assert!(blocked_target("steam_emu.ini").is_some());
        assert!(blocked_target("x.dll").is_some(), "a library in the main folder replaces the game's own");
        assert!(blocked_target("obsydyn-reshade.json").is_some());
    }

    #[test]
    fn archives_find_their_place() {
        let none = |_: &str| false;
        let n = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        // a lone jar goes to mods/
        assert_eq!(plan(&n(&["sodium.jar"]), "Sodium", &none), vec![("sodium.jar".to_string(), "mods/sodium.jar".to_string())]);
        // Thunderstore: manifest, icon and readme stay out, plugins go under BepInEx
        let p = plan(&n(&["manifest.json", "icon.png", "README.md", "plugins/Cool.dll", "config/cool.cfg"]), "Cool Mod", &none);
        assert!(p.contains(&("plugins/Cool.dll".to_string(), "BepInEx/plugins/Cool Mod/Cool.dll".to_string())));
        assert!(p.contains(&("config/cool.cfg".to_string(), "BepInEx/config/cool.cfg".to_string())));
        assert_eq!(p.len(), 2);
        // a wrapping folder is dropped, the game's own layout is kept
        let has = |d: &str| d == "Data";
        assert_eq!(plan(&n(&["Pack/Data/a.txt"]), "Pack", &has), vec![("Pack/Data/a.txt".to_string(), "Data/a.txt".to_string())]);
        // no hint at all: a folder of its own under mods/
        assert_eq!(plan(&n(&["readme.txt", "a/b.txt"]), "My Mod", &none).iter().map(|x| x.1.clone()).collect::<Vec<_>>(), vec!["mods/My Mod/readme.txt", "mods/My Mod/a/b.txt"]);
        assert!(plan(&[], "x", &none).is_empty());
    }

    #[test]
    fn switching_on_and_off_leaves_the_game_as_it_was() {
        let l = lib("onoff");
        std::fs::create_dir_all(l.folder.join("mods")).unwrap();
        std::fs::write(l.folder.join("mods/a.jar"), "original").unwrap();
        let m = l.add("A", "1", "file", "", vec![e("a.jar", "modded")], 1).unwrap();
        assert!(!m.enabled);
        assert_eq!(std::fs::read_to_string(l.folder.join("mods/a.jar")).unwrap(), "original", "adding changes nothing in the game");
        l.enable(&m.id).unwrap();
        assert_eq!(std::fs::read_to_string(l.folder.join("mods/a.jar")).unwrap(), "modded");
        l.disable(&m.id).unwrap();
        assert_eq!(std::fs::read_to_string(l.folder.join("mods/a.jar")).unwrap(), "original", "the original comes back");
        // a mod that made its folders takes them away again
        let b = l.add("B", "1", "file", "", vec![e("manifest.json", "{}"), e("plugins/b.dll", "x")], 1).unwrap();
        l.enable(&b.id).unwrap();
        assert!(l.folder.join("BepInEx/plugins/B/b.dll").is_file());
        l.disable(&b.id).unwrap();
        assert!(!l.folder.join("BepInEx").exists());
        assert!(l.folder.is_dir());
    }

    #[test]
    fn two_mods_cannot_place_the_same_file() {
        let l = lib("conflict");
        let a = l.add("A", "", "file", "", vec![e("same.jar", "1")], 1).unwrap();
        let b = l.add("B", "", "file", "", vec![e("same.jar", "2")], 1).unwrap();
        l.enable(&a.id).unwrap();
        let err = l.enable(&b.id).unwrap_err();
        assert!(err.contains("A already uses"), "{err}");
        assert_eq!(std::fs::read_to_string(l.folder.join("mods/same.jar")).unwrap(), "1");
        l.disable(&a.id).unwrap();
        l.enable(&b.id).unwrap();
        assert_eq!(std::fs::read_to_string(l.folder.join("mods/same.jar")).unwrap(), "2");
    }

    #[test]
    fn profiles_switch_whole_sets() {
        let l = lib("profiles");
        let a = l.add("A", "", "file", "", vec![e("a.jar", "a")], 1).unwrap();
        let b = l.add("B", "", "file", "", vec![e("b.jar", "b")], 1).unwrap();
        l.enable(&a.id).unwrap();
        l.save_profile("Only A").unwrap();
        l.disable(&a.id).unwrap();
        l.enable(&b.id).unwrap();
        l.save_profile("Only B").unwrap();
        assert_eq!(l.apply_profile("Only A").unwrap(), 1);
        assert!(l.folder.join("mods/a.jar").is_file() && !l.folder.join("mods/b.jar").exists());
        l.apply_profile("Only B").unwrap();
        assert!(!l.folder.join("mods/a.jar").exists() && l.folder.join("mods/b.jar").is_file());
        assert_eq!(l.load().active, "Only B");
        // removing a mod takes it out of the profiles too
        l.remove(&b.id).unwrap();
        assert!(l.load().profiles["Only B"].is_empty() && !l.folder.join("mods/b.jar").exists());
        assert!(l.apply_profile("Nope").is_err());
        assert!(l.save_profile("  ").is_err());
    }

    #[test]
    fn refused_mods_and_games_write_nothing() {
        let l = lib("refuse");
        // a mod that brings a store file or a program is refused whole
        assert!(l.add("Bad", "", "file", "", vec![e("a.jar", "x"), e("steam_api64.dll", "x")], 1).is_err());
        assert!(l.add("Bad2", "", "file", "", vec![e("tool.exe", "x")], 1).is_err());
        assert!(l.load().mods.is_empty());
        // anti-cheat, online, cracks
        assert!(refusal(&l.folder, None, None).is_none());
        assert!(refusal(&l.folder, Some(true), None).unwrap().contains("anti-cheat"));
        assert!(refusal(&l.folder, None, Some(true)).unwrap().contains("online"));
        std::fs::create_dir_all(l.folder.join("EasyAntiCheat")).unwrap();
        assert!(refusal(&l.folder, Some(false), Some(false)).unwrap().contains("anti-cheat"));
        let c = lib("crack");
        std::fs::write(c.folder.join("steam_emu.ini"), "").unwrap();
        assert!(refusal(&c.folder, Some(false), Some(false)).unwrap().contains("emulated"));
    }

    #[test]
    fn links_are_read() {
        assert_eq!(parse_link("https://modrinth.com/mod/sodium"), Some(Link::Modrinth("sodium".into())));
        assert_eq!(parse_link("https://www.modrinth.com/mod/lithium?x=1"), Some(Link::Modrinth("lithium".into())));
        assert_eq!(parse_link("https://thunderstore.io/c/valheim/p/Owner/Name/"), Some(Link::Thunderstore("Owner".into(), "Name".into())));
        assert_eq!(parse_link("https://evil.example/mod/x"), None);
        assert_eq!(parse_link("http://modrinth.com/mod/x"), None);
        assert!(download("https://evil.example/a.zip").is_err());
    }

    #[test]
    fn zip_and_folder_sources_read() {
        let z = crate::startx::zip_stored(&[("a/b.txt".to_string(), b"hi".to_vec())]);
        let f = unzip(&z).unwrap();
        assert_eq!(f, vec![("a/b.txt".to_string(), b"hi".to_vec())]);
        let d = tmp("src");
        std::fs::create_dir_all(d.join("x")).unwrap();
        std::fs::write(d.join("x/y.txt"), "z").unwrap();
        let (_, v) = read_source(&d).unwrap();
        assert_eq!(v, vec![("x/y.txt".to_string(), b"z".to_vec())]);
    }
}
