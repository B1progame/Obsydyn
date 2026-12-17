//! "Which game is this?": a game added by hand or found in a folder often has a name like `legoindy2`.
//! Several signals together say which game it really is, and nothing is guessed from one weak hint:
//!  - the program's own version info (product name, file description), read from the file itself;
//!  - the folder name and the folders above it;
//!  - `steam_appid.txt` (only its number is read), Steam's `appmanifest_*.acf` and GOG's `goggame-*.info`;
//!  - the Ludusavi manifest (github.com/mtkennerly/ludusavi-manifest, MIT license, about 18 MB as YAML), which
//!    lists per game its install folder names and launch programs. It is downloaded once (a fixed address, no
//!    game name or path is sent), boiled down to a small table in the app's data folder and refreshed at most
//!    monthly.
//! A match is taken by itself only when it is clear; a doubtful one is kept as a list of candidates.
//! Nothing here reads emulator or crack files; only the names above are looked at.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

const UA: &str = concat!("Obsydyn/", env!("CARGO_PKG_VERSION"), " (game launcher)");
const MANIFEST: &str = "https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/master/data/manifest.yaml";
const MONTH: Duration = Duration::from_secs(30 * 24 * 3600);

pub fn norm(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

/// A name without trademark marks and stray spaces ("LEGO® Indiana Jones™ 2" -> "LEGO Indiana Jones 2").
pub fn clean(s: &str) -> String {
    s.replace(['\u{2122}', '\u{00ae}', '\u{00a9}', '\0'], "").split_whitespace().collect::<Vec<_>>().join(" ")
}

// ---------------------------------------------------------------- the program's own version info

/// ProductName, FileDescription and so on from a Windows program's version resource.
pub fn version_info(path: &Path) -> HashMap<String, String> {
    read_version(path).unwrap_or_default()
}

fn u16_at(b: &[u8], o: usize) -> Option<usize> { Some(u16::from_le_bytes(b.get(o..o + 2)?.try_into().ok()?) as usize) }
fn u32_at(b: &[u8], o: usize) -> Option<usize> { Some(u32::from_le_bytes(b.get(o..o + 4)?.try_into().ok()?) as usize) }

fn read_at(f: &mut std::fs::File, off: u64, len: usize) -> Option<Vec<u8>> {
    f.seek(SeekFrom::Start(off)).ok()?;
    let mut v = vec![0u8; len];
    let n = f.read(&mut v).ok()?;
    v.truncate(n);
    Some(v)
}

fn read_version(path: &Path) -> Option<HashMap<String, String>> {
    let mut f = std::fs::File::open(path).ok()?;
    let head = read_at(&mut f, 0, 4096)?;
    if head.get(0..2)? != b"MZ" { return None }
    let pe = u32_at(&head, 0x3c)?;
    let h = if pe + 264 <= head.len() { head.clone() } else { read_at(&mut f, pe as u64, 4096)? };
    let base = if pe + 264 <= head.len() { pe } else { 0 };
    if h.get(base..base + 4)? != b"PE\0\0" { return None }
    let nsec = u16_at(&h, base + 6)?;
    let opt_size = u16_at(&h, base + 20)?;
    let opt = base + 24;
    let dd = opt + match u16_at(&h, opt)? { 0x10b => 96, 0x20b => 112, _ => return None };
    let rsrc_rva = u32_at(&h, dd + 16)?;
    if rsrc_rva == 0 { return None }
    // sections: rva -> file offset
    let sec = read_at(&mut f, pe as u64 + 24 + opt_size as u64, nsec * 40)?;
    let to_off = |rva: usize| -> Option<u64> {
        (0..nsec).find_map(|i| {
            let s = i * 40;
            let (vsize, va, raw, ptr) = (u32_at(&sec, s + 8)?, u32_at(&sec, s + 12)?, u32_at(&sec, s + 16)?, u32_at(&sec, s + 20)?);
            (rva >= va && rva < va + vsize.max(raw)).then(|| (ptr + (rva - va)) as u64)
        })
    };
    let rsrc = to_off(rsrc_rva)?;
    // a resource directory: (id, offset, is a folder) for every entry
    let dir = |f: &mut std::fs::File, rel: usize| -> Option<Vec<(usize, usize, bool)>> {
        let d = read_at(f, rsrc + rel as u64, 16)?;
        let n = u16_at(&d, 12)? + u16_at(&d, 14)?;
        if n > 200 { return None }
        let e = read_at(f, rsrc + rel as u64 + 16, n * 8)?;
        (0..n).map(|i| { let (id, off) = (u32_at(&e, i * 8)?, u32_at(&e, i * 8 + 4)?); Some((id, off & 0x7fff_ffff, off & 0x8000_0000 != 0)) }).collect()
    };
    // RT_VERSION (16) -> first name -> first language -> data entry
    let (_, o1, _) = dir(&mut f, 0)?.into_iter().find(|(id, _, _)| *id == 16)?;
    let (_, o2, _) = dir(&mut f, o1)?.into_iter().next()?;
    let (_, o3, is_dir) = dir(&mut f, o2)?.into_iter().next()?;
    if is_dir { return None }
    let de = read_at(&mut f, rsrc + o3 as u64, 8)?;
    let (rva, size) = (u32_at(&de, 0)?, u32_at(&de, 4)?);
    if size == 0 || size > 200_000 { return None }
    let blob = read_at(&mut f, to_off(rva)?, size)?;
    Some(parse_strings(&blob))
}

/// The strings of a VS_VERSIONINFO block: each is `length, value length, type, UTF-16 key, padding, UTF-16 value`.
fn parse_strings(blob: &[u8]) -> HashMap<String, String> {
    let mut out = HashMap::new();
    for key in ["ProductName", "FileDescription", "OriginalFilename", "InternalName", "CompanyName"] {
        let k: Vec<u8> = key.encode_utf16().flat_map(|c| c.to_le_bytes()).chain([0, 0]).collect();
        let Some(pos) = blob.windows(k.len()).position(|w| w == k.as_slice()) else { continue };
        if pos < 6 { continue }
        let end_of_entry = (pos - 6 + u16_at(blob, pos - 6).unwrap_or(0)).min(blob.len());
        let value_at = (pos + k.len() + 3) & !3;
        let units: Vec<u16> = blob.get(value_at..end_of_entry).unwrap_or(&[]).chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|&c| c != 0).collect();
        let v = clean(&String::from_utf16_lossy(&units));
        if !v.is_empty() { out.insert(key.to_string(), v); }
    }
    out
}

// ---------------------------------------------------------------- what is known locally about a game

#[derive(Debug, Default, Clone)]
pub struct Signals {
    pub exe_file: String,
    pub exe_stem: String,
    pub product: Option<String>,
    pub description: Option<String>,
    /// the folder the program is in and the ones above, without generic ones ("bin", "Win64", "common")
    pub folders: Vec<String>,
    pub steam_id: Option<u32>,
    /// a name a store itself wrote next to the game (Steam's appmanifest, GOG's goggame info)
    pub local_title: Option<(String, Option<u32>, &'static str)>,
}

const GENERIC_DIRS: &[&str] = &["bin", "bin32", "bin64", "binaries", "win64", "win32", "x64", "x86", "game", "release", "app", "content", "common", "steamapps", "program files", "program files (x86)", "games", "downloads", "desktop", "documents", "users", "windows", "build", "data", "retail", "final", "shipping", "noeditor", "program", "programs", "applications", "appimages", "executable", "exe", "x86_64"];

fn number_in(path: &Path) -> Option<u32> {
    let mut s = String::new();
    std::fs::File::open(path).ok()?.take(64).read_to_string(&mut s).ok()?;
    let t = s.trim().trim_start_matches('\u{feff}');
    // only a plain number is taken, nothing else of the file is used
    if t.is_empty() || t.len() > 10 || !t.bytes().all(|b| b.is_ascii_digit()) { return None }
    t.parse::<u32>().ok().filter(|n| *n > 0)
}

/// `"key"   "value"` in a Valve text file.
fn vdf(text: &str, key: &str) -> Option<String> {
    text.lines().find_map(|l| {
        let mut q = l.split('"').skip(1).step_by(2);
        (q.next()?.eq_ignore_ascii_case(key)).then(|| q.next().map(String::from)).flatten()
    })
}

pub fn signals_of(exe: &Path) -> Signals {
    let mut s = Signals::default();
    s.exe_file = exe.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    s.exe_stem = exe.file_stem().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let v = version_info(exe);
    s.product = v.get("ProductName").cloned();
    s.description = v.get("FileDescription").cloned();
    let dirs: Vec<&Path> = exe.ancestors().skip(1).take(4).collect();
    for d in &dirs {
        let name = d.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let low = name.to_lowercase();
        let version = low.trim_start_matches('v').chars().all(|c| c.is_ascii_digit() || c == '.' || c == '-');
        if name.is_empty() || GENERIC_DIRS.contains(&low.as_str()) || version { continue }
        if s.folders.len() < 3 { s.folders.push(name.replace(['_', '.'], " ")) }
    }
    // steam_appid.txt: next to the program or one or two folders up
    for d in dirs.iter().take(3) {
        if let Some(n) = number_in(&d.join("steam_appid.txt")) { s.steam_id = Some(n); break }
    }
    // GOG: goggame-<id>.info in the game's folder
    for d in dirs.iter().take(3) {
        let found = std::fs::read_dir(d).into_iter().flatten().flatten().find(|e| { let n = e.file_name().to_string_lossy().to_lowercase(); n.starts_with("goggame-") && n.ends_with(".info") });
        if let Some(e) = found {
            let j: serde_json::Value = std::fs::read_to_string(e.path()).ok().and_then(|t| serde_json::from_str(t.trim_start_matches('\u{feff}')).ok()).unwrap_or_default();
            if let Some(n) = j["name"].as_str() { s.local_title = Some((clean(n), None, "GOG's own file")); break }
        }
    }
    // Steam: <library>/steamapps/common/<install folder>/..., and the library's appmanifest for that folder
    if s.local_title.is_none() {
        let parts: Vec<_> = exe.components().collect();
        if let Some(i) = parts.iter().position(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case("common")) {
            if i >= 1 && parts[i - 1].as_os_str().to_string_lossy().eq_ignore_ascii_case("steamapps") && i + 1 < parts.len() {
                let apps: PathBuf = parts[..i].iter().collect();
                let install = parts[i + 1].as_os_str().to_string_lossy().to_lowercase();
                for e in std::fs::read_dir(&apps).into_iter().flatten().flatten().take(600) {
                    let n = e.file_name().to_string_lossy().to_lowercase();
                    if !(n.starts_with("appmanifest_") && n.ends_with(".acf")) { continue }
                    let t = std::fs::read_to_string(e.path()).unwrap_or_default();
                    if vdf(&t, "installdir").is_some_and(|d| d.to_lowercase() == install) {
                        if let Some(name) = vdf(&t, "name") { s.local_title = Some((clean(&name), vdf(&t, "appid").and_then(|a| a.parse().ok()), "Steam's own file")); break }
                    }
                }
            }
        }
    }
    s
}

// ---------------------------------------------------------------- the manifest, boiled down

#[derive(Debug, Clone, Default)]
pub struct Entry { pub title: String, pub steam: u32, pub gog: u64, pub dirs: Vec<String>, pub exes: Vec<String> }

#[derive(Default)]
pub struct Index {
    pub entries: Vec<Entry>,
    by_exe: HashMap<String, Vec<usize>>,
    by_dir: HashMap<String, Vec<usize>>,
    by_title: HashMap<String, Vec<usize>>,
    by_steam: HashMap<u32, usize>,
}

fn unquote(s: &str) -> String {
    let s = s.trim();
    if let Some(i) = s.strip_prefix('"').and_then(|r| r.strip_suffix('"')) {
        let mut out = String::new();
        let mut it = i.chars();
        while let Some(c) = it.next() {
            if c != '\\' { out.push(c); continue }
            match it.next() { Some('n') => out.push(' '), Some('t') => out.push(' '), Some(x) => out.push(x), None => {} }
        }
        out
    } else if let Some(i) = s.strip_prefix('\'').and_then(|r| r.strip_suffix('\'')) { i.replace("''", "'") } else { s.to_string() }
}

/// The key of a YAML line `  "key": value` (quoted or not), without its value.
fn key_of(line: &str) -> String {
    let t = line.trim();
    if t.starts_with('"') {
        // up to the closing quote that is followed by a colon
        let mut esc = false;
        for (i, c) in t.char_indices().skip(1) {
            if esc { esc = false; continue }
            if c == '\\' { esc = true } else if c == '"' { return unquote(&t[..=i]) }
        }
        unquote(t)
    } else { t.rsplit_once(':').map(|(k, _)| k).unwrap_or(t).trim().to_string() }
}

/// The Ludusavi manifest as one line per game: `title <tab> steam <tab> gog <tab> dir|dir <tab> exe|exe`.
pub fn boil_down(yaml: &str) -> String {
    #[derive(PartialEq, Clone, Copy)]
    enum M { Other, Dir, Launch, Steam, Gog }
    let mut out = String::new();
    let mut cur: Option<Entry> = None;
    let mut mode = M::Other;
    let flush = |e: Option<Entry>, out: &mut String| {
        if let Some(e) = e {
            if e.steam == 0 && e.gog == 0 && e.dirs.is_empty() && e.exes.is_empty() { return }
            out.push_str(&format!("{}\t{}\t{}\t{}\t{}\n", e.title.replace(['\t', '|', '\n'], " "), e.steam, e.gog, e.dirs.join("|"), e.exes.join("|")));
        }
    };
    for line in yaml.lines() {
        if line.is_empty() || line.starts_with('#') || line == "---" { continue }
        if !line.starts_with(' ') {
            flush(cur.take(), &mut out);
            if line.trim_end().ends_with(':') { cur = Some(Entry { title: key_of(line), ..Default::default() }) }
            mode = M::Other;
            continue
        }
        let Some(e) = cur.as_mut() else { continue };
        if !line.starts_with("   ") {
            mode = match line.trim_end() { "  installDir:" => M::Dir, "  launch:" => M::Launch, "  steam:" => M::Steam, "  gog:" => M::Gog, _ => M::Other };
            continue
        }
        if line.starts_with("     ") { continue }
        let item = line.trim();
        match mode {
            M::Dir => { let k = key_of(line); if !k.is_empty() && e.dirs.len() < 12 { e.dirs.push(k.replace(['\t', '|'], " ")) } }
            M::Launch => {
                let k = key_of(line);
                if let Some(name) = k.rsplit(['/', '\\']).next().map(|n| n.to_lowercase()).filter(|n| !n.is_empty() && !n.contains('*') && !n.contains('<') && !n.ends_with(".url") && !n.ends_with(".app")) {
                    if !e.exes.contains(&name) && e.exes.len() < 24 { e.exes.push(name.replace(['\t', '|'], " ")) }
                }
            }
            M::Steam => if let Some(n) = item.strip_prefix("id:") { e.steam = n.trim().parse().unwrap_or(0) },
            M::Gog => if let Some(n) = item.strip_prefix("id:") { e.gog = n.trim().parse().unwrap_or(0) },
            M::Other => {}
        }
    }
    flush(cur.take(), &mut out);
    out
}

impl Index {
    pub fn parse(tsv: &str) -> Index {
        let mut ix = Index::default();
        for l in tsv.lines() {
            let f: Vec<&str> = l.split('\t').collect();
            if f.len() < 5 { continue }
            let e = Entry { title: f[0].to_string(), steam: f[1].parse().unwrap_or(0), gog: f[2].parse().unwrap_or(0), dirs: f[3].split('|').filter(|s| !s.is_empty()).map(String::from).collect(), exes: f[4].split('|').filter(|s| !s.is_empty()).map(String::from).collect() };
            let i = ix.entries.len();
            ix.by_title.entry(norm(&e.title)).or_default().push(i);
            for d in &e.dirs { let n = norm(d); if n.len() >= 4 { ix.by_dir.entry(n).or_default().push(i) } }
            for x in &e.exes { ix.by_exe.entry(x.clone()).or_default().push(i) }
            if e.steam != 0 { ix.by_steam.entry(e.steam).or_insert(i); }
            ix.entries.push(e);
        }
        ix
    }
    pub fn by_steam(&self, id: u32) -> Option<&Entry> { self.by_steam.get(&id).map(|&i| &self.entries[i]) }

    /// Games whose name holds every word of the query, best first (exact, then starts with, then shorter).
    pub fn search(&self, q: &str, limit: usize) -> Vec<&Entry> {
        let words: Vec<String> = q.split_whitespace().map(norm).filter(|w| !w.is_empty()).collect();
        let whole = norm(q);
        if whole.is_empty() { return vec![] }
        let mut v: Vec<(i32, &Entry)> = self.entries.iter().filter_map(|e| {
            let t = norm(&e.title);
            if !words.iter().all(|w| t.contains(w.as_str())) { return None }
            let rank = if t == whole { 0 } else if t.starts_with(&whole) { 1 } else { 2 };
            Some((rank * 1000 + t.len() as i32 - (e.steam != 0) as i32 * 5, e))
        }).collect();
        v.sort_by_key(|(r, _)| *r);
        v.into_iter().take(limit).map(|(_, e)| e).collect()
    }
}

static CACHE: Mutex<Option<(SystemTime, Arc<Index>)>> = Mutex::new(None);

/// The boiled-down manifest from the data folder, if it was downloaded before.
pub fn load(dir: &Path) -> Option<Arc<Index>> {
    let f = dir.join("ident_index.tsv");
    let mt = f.metadata().ok()?.modified().ok()?;
    let mut c = CACHE.lock().ok()?;
    if let Some((t, ix)) = c.as_ref() { if *t == mt { return Some(ix.clone()) } }
    let ix = Arc::new(Index::parse(&std::fs::read_to_string(&f).ok()?));
    if ix.entries.is_empty() { return None }
    *c = Some((mt, ix.clone()));
    Some(ix)
}

/// Downloads the manifest when there is none or it is older than a month (`force`: now). Only the fixed
/// address is asked, nothing about the person's games. Returns whether a table is there afterwards.
pub fn refresh(dir: &Path, force: bool) -> Result<bool, String> {
    let (tsv, tag) = (dir.join("ident_index.tsv"), dir.join("ident_index.etag"));
    let fresh = tag.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|a| a < MONTH);
    if tsv.is_file() && fresh && !force { return Ok(true) }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(150)).user_agent(UA).build();
    let mut req = agent.get(MANIFEST);
    let old = std::fs::read_to_string(&tag).unwrap_or_default();
    if tsv.is_file() && !old.trim().is_empty() { req = req.set("If-None-Match", old.trim()) }
    match req.call() {
        Ok(res) => {
            let etag = res.header("etag").unwrap_or("").to_string();
            let mut text = String::new();
            res.into_reader().take(80_000_000).read_to_string(&mut text).map_err(|e| e.to_string())?;
            let table = boil_down(&text);
            if table.lines().count() < 1000 { return Err("the game list could not be read".into()) }
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
            let tmp = dir.join("ident_index.tmp");
            std::fs::write(&tmp, table).map_err(|e| e.to_string())?;
            std::fs::rename(&tmp, &tsv).map_err(|e| e.to_string())?;
            std::fs::write(&tag, etag).map_err(|e| e.to_string())?;
            Ok(true)
        }
        Err(ureq::Error::Status(304, _)) => { let _ = std::fs::write(&tag, old); Ok(tsv.is_file()) }
        Err(e) => if tsv.is_file() { Ok(true) } else { Err(e.to_string()) },
    }
}

// ---------------------------------------------------------------- deciding

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Cand {
    pub title: String,
    #[serde(default)]
    pub steam: Option<u32>,
    #[serde(default)]
    pub gog: Option<u64>,
    pub score: i32,
    pub why: String,
    /// a store's own file said it: no doubt
    #[serde(default)]
    pub certain: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct Verdict {
    /// "sure", "maybe" or "none"
    pub status: &'static str,
    pub best: Option<Cand>,
    pub cands: Vec<Cand>,
}

/// Names programs share between many games.
const GENERIC_EXE: &[&str] = &["game", "main", "launcher", "start", "run", "client", "app", "play", "launch", "gamelauncher", "win64", "game64", "game32", "engine", "editor", "server", "data", "bin", "setup", "install", "program", "application", "demo", "retail", "release", "shipping", "main64", "start_game", "starter", "loader", "player", "windows", "default", "index", "run64", "exe"];
/// Names engines write into the version info of every game they make.
const GENERIC_PRODUCT: &[&str] = &["unity", "unreal engine", "ue4", "ue5", "game", "godot engine", "godot", "microsoft windows operating system", "player", "application", "launcher", "electron", "nw.js", "gamemaker", "love", "renpy", "ren'py", "rpg maker", "construct", "mono", "java", "python"];

fn distinctive(stem: &str) -> bool {
    let n = norm(stem);
    !GENERIC_EXE.contains(&n.as_str()) && (n.len() >= 6 || (n.len() >= 5 && n.chars().any(|c| c.is_ascii_digit())))
}

fn entry_cand(e: &Entry, score: i32, why: &str) -> Cand {
    Cand { title: e.title.clone(), steam: (e.steam != 0).then_some(e.steam), gog: (e.gog != 0).then_some(e.gog), score, why: why.into(), certain: false }
}

/// Adds a candidate, or its score and reasons to the same game found by another signal.
fn add(cands: &mut Vec<Cand>, c: Cand) {
    let same = |o: &Cand| (c.steam.is_some() && o.steam == c.steam) || (!c.title.is_empty() && norm(&o.title) == norm(&c.title));
    match cands.iter_mut().find(|o| same(o)) {
        Some(o) => { o.score += c.score; o.certain |= c.certain; if !o.why.contains(&c.why) { o.why = format!("{}, {}", o.why, c.why) } if o.steam.is_none() { o.steam = c.steam } if o.gog.is_none() { o.gog = c.gog } if o.title.is_empty() { o.title = c.title } }
        None => cands.push(c),
    }
}

/// What the signals say. `ix` None: only what the files themselves say.
pub fn decide(s: &Signals, ix: Option<&Index>) -> Verdict {
    let mut cands: Vec<Cand> = Vec::new();
    if let Some(id) = s.steam_id {
        match ix.and_then(|i| i.by_steam(id)) {
            Some(e) => { let mut c = entry_cand(e, 100, "steam_appid.txt"); c.certain = true; add(&mut cands, c) }
            None => add(&mut cands, Cand { title: String::new(), steam: Some(id), gog: None, score: 100, why: "steam_appid.txt".into(), certain: true }),
        }
    }
    if let Some((t, steam, why)) = &s.local_title { add(&mut cands, Cand { title: t.clone(), steam: *steam, gog: None, score: 100, why: (*why).into(), certain: true }) }
    if let Some(ix) = ix {
        if distinctive(&s.exe_stem) {
            if let Some(list) = ix.by_exe.get(&s.exe_file) {
                let mut uniq: Vec<usize> = list.clone(); uniq.sort(); uniq.dedup();
                // one game with that program name: clear. Several: each is only a hint.
                let (score, why) = if uniq.len() == 1 { (85, "the program's name") } else { (45, "the program's name, shared with other games") };
                for i in uniq.into_iter().take(8) { add(&mut cands, entry_cand(&ix.entries[i], score, why)) }
            }
        }
        for name in s.folders.iter().chain(s.product.iter()).chain(s.description.iter()) {
            let n = norm(name);
            if n.len() < 4 { continue }
            let is_info = s.product.as_ref() == Some(name) || s.description.as_ref() == Some(name);
            if let Some(l) = ix.by_title.get(&n) { for &i in l.iter().take(3) { add(&mut cands, entry_cand(&ix.entries[i], if is_info { 80 } else { 60 }, if is_info { "the program's info" } else { "the folder's name" })) } }
            if let Some(l) = ix.by_dir.get(&n) { if !is_info { for &i in l.iter().take(4) { add(&mut cands, entry_cand(&ix.entries[i], 55, "the install folder's name")) } } }
        }
    }
    // a product name no list knows is a doubtful candidate (engines write their own name there)
    if let Some(p) = &s.product {
        let low = p.to_lowercase();
        if !GENERIC_PRODUCT.contains(&low.as_str()) && norm(p).len() >= 4 && !low.contains("microsoft") && !low.contains("windows") && !cands.iter().any(|c| norm(&c.title) == norm(p)) {
            add(&mut cands, Cand { title: p.clone(), steam: None, gog: None, score: 40, why: "the program's info".into(), certain: false })
        }
    }
    cands.sort_by(|a, b| b.score.cmp(&a.score).then(a.title.cmp(&b.title)));
    cands.truncate(6);
    let Some(best) = cands.first().cloned() else { return Verdict { status: "none", best: None, cands } };
    let second = cands.get(1).map(|c| c.score).unwrap_or(0);
    let sure = best.certain || (best.score >= 85 && best.score - second >= 25);
    Verdict { status: if sure { "sure" } else if best.score >= 40 { "maybe" } else { "none" }, best: Some(best), cands }
}

// ---------------------------------------------------------------- Steam, for the proper name and the year

/// Steam's name and release year for an app id (the id is the only thing asked).
pub fn steam_info(id: u32) -> Option<(String, Option<u32>)> {
    static MEMO: Mutex<Vec<(u32, Option<(String, Option<u32>)>)>> = Mutex::new(Vec::new());
    if let Some((_, v)) = MEMO.lock().ok()?.iter().find(|(i, _)| *i == id) { return v.clone() }
    let agent = ureq::AgentBuilder::new().timeout(Duration::from_secs(8)).user_agent(UA).build();
    let v: serde_json::Value = agent.get(&format!("https://store.steampowered.com/api/appdetails?appids={id}&filters=basic,release_date&l=english")).call().ok()?.into_json().ok()?;
    let d = &v[id.to_string()]["data"];
    let r = d["name"].as_str().map(|n| (clean(n), d["release_date"]["date"].as_str().and_then(|s| s.split(|c: char| !c.is_ascii_digit()).filter(|p| p.len() == 4).last().and_then(|y| y.parse().ok()))));
    if let Ok(mut m) = MEMO.lock() { m.push((id, r.clone())); if m.len() > 400 { m.remove(0); } }
    r
}

#[cfg(test)]
mod tests {
    use super::*;

    const YAML: &str = r#"---
"Lego Indiana Jones 2: The Adventure Continues":
  cloud:
    gog: true
    steam: true
  files:
    "<winAppData>/LucasArts/LEGO® Indiana Jones™ 2/SavedGames":
      tags:
        - save
  gog:
    id: 1432943043
  id:
    lutris: lego-indiana-jones-2-the-adventure-continues
  installDir:
    Lego Indiana Jones 2: {}
  launch:
    "<base>/LEGOIndy2.exe":
      - when:
          - store: steam
  steam:
    id: 32450
"Lego Indiana Jones: The Original Adventures":
  installDir:
    LEGO Indiana Jones The Original Adventures: {}
  launch:
    "<base>/LEGOIndy.exe":
      - when:
          - store: steam
  steam:
    id: 32330
Celeste:
  installDir:
    Celeste: {}
  launch:
    "<base>/Celeste.exe":
      - when:
          - os: windows
    "<base>/Celeste.bin.x86_64":
      - when:
          - os: linux
  steam:
    id: 504230
Game A:
  installDir:
    Game A: {}
  launch:
    "<base>/game.exe": []
Game B:
  installDir:
    Game B: {}
  launch:
    "<base>/game.exe": []
"#;

    fn ix() -> Index { Index::parse(&boil_down(YAML)) }

    #[test]
    fn the_manifest_boils_down_to_names_folders_programs_and_ids() {
        let t = boil_down(YAML);
        let l = t.lines().find(|l| l.starts_with("Lego Indiana Jones 2")).unwrap();
        let f: Vec<&str> = l.split('\t').collect();
        assert_eq!((f[1], f[2], f[3], f[4]), ("32450", "1432943043", "Lego Indiana Jones 2", "legoindy2.exe"));
        // the "cloud: gog: true" lines are not ids
        assert_eq!(t.lines().count(), 5);
    }

    #[test]
    fn legoindy2_is_recognised_by_its_program_alone_and_with_its_folder() {
        let ix = ix();
        // just the file name, nothing else about it
        let v = decide(&Signals { exe_file: "legoindy2.exe".into(), exe_stem: "legoindy2".into(), ..Default::default() }, Some(&ix));
        assert_eq!(v.status, "sure");
        let b = v.best.unwrap();
        assert_eq!((b.title.as_str(), b.steam), ("Lego Indiana Jones 2: The Adventure Continues", Some(32450)));
        // with a folder as well it is still that game, more certain
        let v = decide(&Signals { exe_file: "legoindy2.exe".into(), exe_stem: "legoindy2".into(), folders: vec!["Lego Indiana Jones 2".into()], ..Default::default() }, Some(&ix));
        assert!(v.status == "sure" && v.best.unwrap().score > 130);
        // the first game's program is the first game
        let v = decide(&Signals { exe_file: "legoindy.exe".into(), exe_stem: "legoindy".into(), ..Default::default() }, Some(&ix));
        assert_eq!(v.best.unwrap().steam, Some(32330));
    }

    #[test]
    fn a_name_two_games_share_is_not_taken_by_itself() {
        let ix = ix();
        let v = decide(&Signals { exe_file: "game.exe".into(), exe_stem: "game".into(), ..Default::default() }, Some(&ix));
        assert_eq!(v.status, "none");
        // an exe name two games share, and no other hint: only a doubtful list
        let v = decide(&Signals { exe_file: "game.exe".into(), exe_stem: "game".into(), folders: vec!["Game B".into()], ..Default::default() }, Some(&ix));
        assert_eq!(v.best.unwrap().title, "Game B");
    }

    #[test]
    fn engine_names_in_the_version_info_do_not_name_a_game() {
        let v = decide(&Signals { exe_stem: "zzz".into(), exe_file: "zzz.exe".into(), product: Some("Unity".into()), ..Default::default() }, None);
        assert_eq!(v.status, "none");
        let v = decide(&Signals { exe_stem: "zzz".into(), exe_file: "zzz.exe".into(), product: Some("Some Great Game".into()), ..Default::default() }, None);
        assert_eq!(v.status, "maybe");
        assert_eq!(v.best.unwrap().title, "Some Great Game");
    }

    #[test]
    fn a_stores_own_file_is_certain_even_without_the_list() {
        let v = decide(&Signals { exe_stem: "x".into(), steam_id: Some(504230), ..Default::default() }, None);
        assert_eq!(v.status, "sure");
        assert_eq!(v.best.unwrap().steam, Some(504230));
        let v = decide(&Signals { exe_stem: "x".into(), local_title: Some(("Hades".into(), Some(1145360), "Steam's own file")), ..Default::default() }, None);
        assert_eq!((v.status, v.best.unwrap().title.as_str()), ("sure", "Hades"));
    }

    #[test]
    fn reads_the_signals_around_a_program() {
        let t = tempfile::tempdir().unwrap();
        let g = t.path().join("steamapps/common/LEGO Indiana Jones 2/bin");
        std::fs::create_dir_all(&g).unwrap();
        std::fs::write(g.join("LEGOIndy2.exe"), b"MZ not a real program").unwrap();
        std::fs::write(t.path().join("steamapps/common/LEGO Indiana Jones 2/steam_appid.txt"), "32450\r\n").unwrap();
        std::fs::write(t.path().join("steamapps/appmanifest_32450.acf"), "\"AppState\"\n{\n\t\"appid\"\t\t\"32450\"\n\t\"name\"\t\t\"LEGO® Indiana Jones™ 2: The Adventure Continues\"\n\t\"installdir\"\t\t\"LEGO Indiana Jones 2\"\n}\n").unwrap();
        let s = signals_of(&g.join("LEGOIndy2.exe"));
        assert_eq!(s.steam_id, Some(32450));
        assert_eq!(s.folders.first().map(String::as_str), Some("LEGO Indiana Jones 2"));
        let (title, id, _) = s.local_title.unwrap();
        assert_eq!((title.as_str(), id), ("LEGO Indiana Jones 2: The Adventure Continues", Some(32450)));
        // a steam_appid.txt that is not a plain number is ignored
        std::fs::write(t.path().join("steamapps/common/LEGO Indiana Jones 2/steam_appid.txt"), "abc=1").unwrap();
        assert_eq!(signals_of(&g.join("LEGOIndy2.exe")).steam_id, None);
    }

    #[cfg(windows)]
    #[test]
    fn reads_the_product_name_of_a_real_windows_program() {
        let p = Path::new("C:\\Windows\\System32\\notepad.exe");
        if !p.exists() { return }
        let v = version_info(p);
        assert!(v.get("FileDescription").is_some_and(|d| d.to_lowercase().contains("notepad")) || v.get("ProductName").is_some(), "{v:?}");
    }

    #[test]
    fn search_finds_names_by_their_words() {
        let ix = ix();
        let r: Vec<&str> = ix.search("indiana jones 2", 5).iter().map(|e| e.title.as_str()).collect();
        assert_eq!(r, vec!["Lego Indiana Jones 2: The Adventure Continues"]);
        assert!(ix.search("zzzz", 5).is_empty());
    }

    /// Needs the internet: `cargo test -p obsydyn-app live_manifest -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_manifest() {
        let d = tempfile::tempdir().unwrap();
        assert!(refresh(d.path(), true).unwrap());
        let ix = load(d.path()).unwrap();
        println!("{} games, {} bytes", ix.entries.len(), std::fs::metadata(d.path().join("ident_index.tsv")).unwrap().len());
        let v = decide(&Signals { exe_file: "legoindy2.exe".into(), exe_stem: "legoindy2".into(), ..Default::default() }, Some(&ix));
        println!("{:?}", v);
        assert_eq!(v.best.as_ref().unwrap().steam, Some(32450));
        println!("{:?}", steam_info(32450));
    }
}
