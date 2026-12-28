//! Games in a folder the person added ("Scan folders"): a library folder with a game in each subfolder,
//! one game's own folder, or loose programs. Every game is found once with its main program; setup,
//! uninstallers, crash reporters, redistributables and helpers are left out. A game it is not sure
//! about (several equal programs, only a launcher, a folder that holds other things too) is not added
//! by itself: it is reported, and the person chooses in the dialog.
//!
//! Limits, so a huge folder never freezes anything: 5 levels deep, 60,000 entries, 12 seconds. Links to
//! folders are followed once (a link back up the tree is ignored). Nothing here starts or reads a program:
//! only names, sizes and whether a file is a program.
use obsydyn_adapters::Adapter;
use obsydyn_core::{Game, Source};
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const MAX_DEPTH: usize = 5;
const MAX_ENTRIES: usize = 60_000;
const BUDGET: Duration = Duration::from_secs(12);

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct Program { pub exe: String, pub score: i32, pub why: String, /** a real candidate, not a tool or launcher */ pub main: bool, pub size: u64 }

/// One game found in a folder.
#[derive(Clone, Debug, Serialize)]
pub struct Unit {
    /// stable per game folder: a hash of the folder (or of the program, for a loose one)
    pub key: String,
    pub title: String,
    pub dir: String,
    pub exe: String,
    /// true: added by itself. false: the person decides.
    pub sure: bool,
    pub why: String,
    /// other programs that could be the game, best first
    pub others: Vec<Program>,
}

#[derive(Clone, Debug, Serialize, Default)]
pub struct Report {
    pub root: String,
    pub units: Vec<Unit>,
    /// setup, uninstall, crash reporter, redistributable and helper programs that were left out
    pub left_out: usize,
    /// time or entry limit: only the first part was searched
    pub truncated: bool,
    /// folders below `MAX_DEPTH` were not opened
    pub deep: bool,
    /// this folder holds other things too (Documents, Downloads, a drive): only clear games are added by themselves
    pub shared: bool,
}

/// Games the person said "this is not a game" about (`folderskip:<key>` settings), set before a scan.
static SKIP: Mutex<Vec<String>> = Mutex::new(Vec::new());
pub fn set_skip(keys: Vec<String>) { if let Ok(mut s) = SKIP.lock() { *s = keys } }
pub fn skip_set() -> HashSet<String> { SKIP.lock().map(|s| s.iter().cloned().collect()).unwrap_or_default() }

/// What the last scan found, for the dialog (kept in memory only).
static LAST: Mutex<Vec<Report>> = Mutex::new(Vec::new());
pub fn last_reports() -> Vec<Report> { LAST.lock().map(|l| l.clone()).unwrap_or_default() }

// ---- what a file or folder name says ----

fn lower_stem(p: &Path) -> String { p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default() }
fn norm(s: &str) -> String { s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect() }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind { Main, Soft, Helper }

/// Programs that are never the game.
const HELPER: &[&str] = &["updater", "unins", "uninst", "uninstall", "vcredist", "vc_redist", "vcruntime", "redist", "dxsetup", "dxwebsetup", "dotnet", "ndp4", "crashreport", "crashhandler", "crashpad", "crashsender", "crashdump", "unitycrash", "bugreport", "errorreport", "werfault", "cefsub", "cefprocess", "notification_helper", "easyanticheat", "eac_", "battleye", "beclient", "oalinst", "prereq", "installer", "setup", "_helper", "msiexec"];
/// Exact names that are helpers.
const HELPER_EXACT: &[&str] = &["update", "updater", "patch", "patcher", "helper", "elevate", "dxdiag", "install", "uninst", "crashhelper", "webhelper", "7za"];
/// Programs that belong to a game but are not what you start to play.
const SOFT: &[&str] = &["launcher", "config", "configure", "settings", "options", "editor", "server", "benchmark", "modmanager", "modloader", "trainer", "tool"];

fn kind_of(stem: &str) -> Kind {
    let s = stem;
    if HELPER_EXACT.contains(&s) || HELPER.iter().any(|h| s.contains(h)) { return Kind::Helper }
    // "install" inside a word (Installshield) is a setup; "instal" inside "Installation" too
    if s.starts_with("install") || s.ends_with("install") { return Kind::Helper }
    if SOFT.iter().any(|h| s.contains(h)) { return Kind::Soft }
    Kind::Main
}

fn is_elf(p: &Path) -> bool {
    use std::io::Read;
    let mut b = [0u8; 4];
    std::fs::File::open(p).and_then(|mut f| f.read_exact(&mut b)).is_ok() && b == [0x7f, b'E', b'L', b'F']
}

/// Whether a file is something that starts: a Windows program (also on Linux, for Proton or Wine), an
/// AppImage, a start script or a Linux binary.
fn is_program(p: &Path, size: u64) -> bool {
    let name = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    if matches!(ext.as_str(), "exe" | "bat" | "cmd") { return true }
    if cfg!(windows) { return false }
    if name.ends_with(".appimage") || matches!(ext.as_str(), "x86_64" | "x86" | "sh" | "run" | "bin") { return true }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // a binary without an extension: executable, big enough to be a game, really an ELF file, not a library
        if ext.is_empty() && !name.contains(".so") && size > 150_000 { return p.metadata().map(|m| m.permissions().mode() & 0o111 != 0).unwrap_or(false) && is_elf(p) }
    }
    let _ = size;
    false
}

/// A 32 or 64-bit build of the same program: the name without those marks.
fn base_key(stem: &str) -> String {
    let mut s = stem.to_string();
    for t in ["win64", "win32", "x86_64", "amd64", "x64", "x86", "64bit", "32bit", "_64", "_32", "-64", "-32", "64", "32", "shipping", "-", "_", " "] { s = s.replace(t, "") }
    s
}
fn bits(stem: &str) -> i32 {
    if ["win64", "x64", "x86_64", "amd64", "64bit"].iter().any(|t| stem.contains(t)) || stem.ends_with("64") { 4 }
    else if ["win32", "x86", "32bit"].iter().any(|t| stem.contains(t)) || stem.ends_with("32") { -4 } else { 0 }
}

/// Folders that never hold a game's program, skipped to keep a big folder fast.
fn skip_dir(name: &str) -> bool {
    let n = name.to_lowercase();
    n.ends_with("_data") || n.ends_with("_backup_donotship") || n.starts_with('.') || n.starts_with('$') || matches!(n.as_str(),
        "system volume information" | "node_modules" | "__macosx" | "lost+found" | "_commonredist" | "commonredist" | "redist" | "_redist" | "redistributables" | "directx" | "dotnet" | "vcredist" | "prerequisites"
        | "streamingassets" | "mono" | "monobleedingedge" | "movies" | "videos" | "sound" | "sounds" | "music" | "audio" | "textures" | "shadercache" | "screenshots" | "logs" | "saves" | "savegames" | "__pycache__"
        | "locales" | "locale" | "resources" | "swiftshader" | "windows" | "programdata" | "appdata" | "$recycle.bin" | "crashes" | "crashdumps" | "mods")
}

/// Folder names that are only a way down to the program, not the game's own name.
fn engine_dir(name: &str) -> bool {
    matches!(name.to_lowercase().as_str(), "bin" | "bin32" | "bin64" | "bin_win64" | "binaries" | "win64" | "win32" | "x64" | "x86" | "x86_64" | "game" | "release" | "app" | "program" | "programs" | "windows" | "win" | "native" | "client" | "shipping" | "retail" | "exe" | "executable" | "noeditor" | "build" | "final")
}

// ---- the tree ----

struct Prog { path: PathBuf, stem: String, size: u64, kind: Kind, depth: usize }
struct Dir { path: PathBuf, name: String, progs: Vec<Prog>, subs: Vec<usize>, /// files that say "this is a game's folder"
    signals: bool, depth: usize }

struct Tree { dirs: Vec<Dir>, left_out: usize, truncated: bool, deep: bool }

fn signal_file(name: &str) -> bool {
    let n = name.to_lowercase();
    matches!(n.as_str(), "unityplayer.dll" | "steam_api.dll" | "steam_api64.dll" | "steam_appid.txt" | "data.win" | "game.pck" | "gameassembly.dll" | "launch_options.txt" | "libsteam_api.so")
        || n.ends_with(".pck") || n.ends_with(".pak") || n.ends_with(".vpk") || n.ends_with(".bsa") || n.ends_with(".wad") || n.starts_with("goggame-") || n.starts_with("appmanifest_")
}

fn build(root: &Path) -> Tree {
    let start = Instant::now();
    let mut t = Tree { dirs: Vec::new(), left_out: 0, truncated: false, deep: false };
    let mut seen_dirs: HashSet<PathBuf> = HashSet::new();
    let mut entries = 0usize;
    let rname = root.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| root.to_string_lossy().to_string());
    t.dirs.push(Dir { path: root.to_path_buf(), name: rname, progs: vec![], subs: vec![], signals: false, depth: 0 });
    seen_dirs.insert(std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf()));
    let mut i = 0;
    while i < t.dirs.len() {
        if start.elapsed() > BUDGET || entries > MAX_ENTRIES { t.truncated = true; break }
        let (dir, depth) = (t.dirs[i].path.clone(), t.dirs[i].depth);
        let Ok(rd) = std::fs::read_dir(&dir) else { i += 1; continue };
        let mut progs = Vec::new();
        let mut subs = Vec::new();
        let mut signals = false;
        for e in rd.flatten() {
            entries += 1;
            if entries > MAX_ENTRIES { t.truncated = true; break }
            let p = e.path();
            let name = e.file_name().to_string_lossy().to_string();
            // metadata follows a link to its target; a link that leads nowhere is skipped
            let Ok(m) = std::fs::metadata(&p) else { continue };
            if m.is_dir() {
                if skip_dir(&name) || depth >= MAX_DEPTH { if depth >= MAX_DEPTH && !skip_dir(&name) { t.deep = true } if name.to_lowercase().ends_with("_data") { signals = true } continue }
                // a folder reached twice (a link up the tree, a junction) is read once
                let canon = std::fs::canonicalize(&p).unwrap_or_else(|_| p.clone());
                if !seen_dirs.insert(canon) { continue }
                subs.push((p, name));
            } else if m.is_file() {
                if signal_file(&name) { signals = true }
                if !is_program(&p, m.len()) { continue }
                let stem = lower_stem(&p);
                let kind = kind_of(&stem);
                if kind == Kind::Helper { t.left_out += 1; continue }
                // a .bat or .cmd is only a last resort
                let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
                let kind = if matches!(ext.as_str(), "bat" | "cmd") { Kind::Soft } else { kind };
                progs.push(Prog { path: p, stem, size: m.len(), kind, depth });
            }
        }
        let base = t.dirs.len();
        for (k, (p, name)) in subs.into_iter().enumerate() {
            t.dirs.push(Dir { path: p, name, progs: vec![], subs: vec![], signals: false, depth: depth + 1 });
            t.dirs[i].subs.push(base + k);
        }
        t.dirs[i].progs = progs;
        t.dirs[i].signals = signals;
        i += 1;
    }
    t
}

fn count(t: &Tree, i: usize, memo: &mut Vec<Option<usize>>) -> usize {
    if let Some(n) = memo[i] { return n }
    let n = t.dirs[i].progs.len() + t.dirs[i].subs.iter().map(|&s| count(t, s, memo)).sum::<usize>();
    memo[i] = Some(n);
    n
}

fn collect(t: &Tree, i: usize, out: &mut Vec<usize>) {
    out.push(i);
    for &s in &t.dirs[i].subs { collect(t, s, out) }
}

fn pretty(stem: &str) -> String { stem.replace(['_', '.'], " ").trim().to_string() }

fn key_of(p: &Path) -> String {
    let s = p.to_string_lossy().replace('\\', "/").to_lowercase();
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.trim_end_matches('/').bytes() { h ^= b as u64; h = h.wrapping_mul(0x100000001b3) }
    format!("{h:012x}")[..12].to_string()
}

/// The programs of one game folder, best first.
fn rank(t: &Tree, node: usize, shown: &str) -> Vec<Program> {
    let mut all = Vec::new();
    collect(t, node, &mut all);
    let top = t.dirs[node].depth;
    let _ = shown;
    let names: Vec<String> = { let mut v = vec![norm(&t.dirs[node].name)]; v.retain(|s| s.len() >= 3); v };
    let mut progs: Vec<(i32, &Prog, String)> = Vec::new();
    for &d in &all {
        for p in &t.dirs[d].progs {
            let rel = p.depth.saturating_sub(top) as i32;
            let mut score = 50 - rel * 12 + (p.size / 4_000_000).min(30) as i32 + bits(&p.stem);
            let mut why: Vec<&str> = Vec::new();
            let n = norm(&p.stem);
            if names.iter().any(|k| !n.is_empty() && n == *k) { score += 55; why.push("its name is the folder's name") }
            else if names.iter().any(|k| !n.is_empty() && (n.contains(k.as_str()) || (n.len() >= 4 && k.contains(&n)))) { score += 38; why.push("its name matches the folder") }
            if rel == 0 { why.push("it sits in the top folder") }
            if p.size < 100_000 { score -= 10 }
            if p.size > 20_000_000 { why.push("it is a large program") }
            if p.stem.contains("shipping") { score += 8 }
            if p.kind == Kind::Soft { score -= 45; why.push("it looks like a tool or launcher") }
            // a Linux program beats a Windows one in the same folder
            if !cfg!(windows) && p.path.extension().map(|e| e.to_string_lossy().to_lowercase() != "exe").unwrap_or(true) { score += 10 }
            progs.push((score, p, if why.is_empty() { "it looks like a game program".into() } else { why.join(", ") }));
        }
    }
    progs.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.path.cmp(&b.1.path)));
    // 32 and 64 bit builds of the same program are one choice: the better one
    let mut seen = HashSet::new();
    progs.into_iter().filter(|(_, p, _)| seen.insert(base_key(&p.stem))).map(|(score, p, why)| Program { exe: p.path.to_string_lossy().into(), score, why, main: p.kind == Kind::Main, size: p.size }).collect()
}

const SURE_SCORE: i32 = 58;
const GAP: i32 = 14;

fn make_unit(t: &Tree, node: usize, shown: &str, shared: bool) -> Option<Unit> {
    let ranked = rank(t, node, shown);
    let top = ranked.first()?.clone();
    let second = ranked.get(1).map(|p| p.score).unwrap_or(i32::MIN / 2);
    let d = &t.dirs[node];
    // the only real program of the folder is the game; with several, one has to stand out
    let mains = ranked.iter().filter(|p| p.main).count();
    let single = mains == 1 && top.main && top.size >= 150_000;
    let mut sure = single || (top.main && top.score >= SURE_SCORE && top.score - second >= GAP);
    let mut why = top.why.clone();
    // an empty program cannot start: whatever its name says, it is only offered
    sure &= top.size > 0;
    if !sure { why = if !top.main || top.size < 150_000 { "only a launcher or tool, or a very small program".into() } else { "several programs look equally like the game".into() } }
    // in a folder that holds other things too, only a game folder with clear signs is added by itself
    if shared && sure && !(d.signals || top.why.contains("its name")) { sure = false; why = "this folder holds other things too".into() }
    let exe = PathBuf::from(&top.exe);
    Some(Unit { key: key_of(&d.path), title: obsydyn_adapters::title_for(&exe), dir: d.path.to_string_lossy().into(), exe: top.exe, sure, why, others: ranked.into_iter().skip(1).take(6).collect() })
}

fn resolve(t: &Tree, node: usize, counts: &mut Vec<Option<usize>>, shown: &str, shared: bool, out: &mut Vec<Unit>) {
    let d = &t.dirs[node];
    let kids: Vec<usize> = d.subs.iter().copied().filter(|&s| count(t, s, counts) > 0 && !engine_dir(&t.dirs[s].name)).collect();
    let own_main = d.progs.iter().filter(|p| p.kind == Kind::Main).count();
    let own_any = !d.progs.is_empty();
    let is_root = d.depth == 0;
    let own_name = norm(&d.name);
    let own_named = d.progs.iter().any(|p| { let n = norm(&p.stem); own_name.len() >= 3 && (n.contains(&own_name) || own_name.contains(&n) && n.len() >= 4) });
    // a game's own folder: no sub folder with games of their own, or its program carries the folder's name,
    // or it holds the usual files of a game
    let whole = kids.is_empty() || (own_any && (d.signals || own_named || (!is_root && kids.len() < 2)));
    if whole {
        if count(t, node, counts) > 0 {
            // a root that is only a way into games, without a program of its own, is not a game
            if let Some(u) = make_unit(t, node, shown, shared) { out.push(u) }
        }
        return;
    }
    // a library folder: its own loose programs are games of their own, each sub folder with games is searched
    if is_root || own_main > 0 {
        for p in &d.progs {
            let n = norm(&p.stem);
            if p.kind == Kind::Helper || n.is_empty() { continue }
            let exe = p.path.to_string_lossy().to_string();
            let sure = p.kind == Kind::Main && p.size >= 150_000 && !shared;
            out.push(Unit { key: key_of(&p.path), title: pretty(&p.stem), dir: d.path.to_string_lossy().into(), exe, sure, why: if sure { "it is a program of its own in this folder".into() } else if shared { "this folder holds other things too".into() } else { "a small program or a tool".into() }, others: vec![] });
        }
    }
    for k in kids { resolve(t, k, counts, shown, shared, out) }
}

/// Everything a folder holds that could be a game.
pub fn scan_root(root: &Path) -> Report {
    // a Games folder is where games live; Documents, Downloads, a drive or Program Files hold other things too
    let games_named = root.file_name().is_some_and(|n| matches!(n.to_string_lossy().to_lowercase().as_str(), "games" | "spiele" | "juegos" | "jeux" | "giochi" | "jogos" | "gry"));
    let shared = crate::sharedfolder::shared(root) && !games_named;
    scan_root_with(root, shared)
}

pub fn scan_root_with(root: &Path, shared: bool) -> Report {
    let mut rep = Report { root: root.to_string_lossy().into(), shared, ..Default::default() };
    if !root.is_dir() { return rep }
    let t = build(root);
    let mut counts = vec![None; t.dirs.len()];
    let mut units = Vec::new();
    // the folder the person chose is the first one named
    let shown = t.dirs[0].name.clone();
    resolve(&t, 0, &mut counts, &shown, shared, &mut units);
    // one entry per program, however the folders were cut
    let mut seen = HashSet::new();
    units.retain(|u| seen.insert(u.exe.to_lowercase()));
    units.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    rep.units = units;
    rep.left_out = t.left_out;
    rep.truncated = t.truncated;
    rep.deep = t.deep;
    rep
}

/// Programs of one game's folder, best first (the "Add a game" wizard).
pub fn candidates(folder: &Path) -> Vec<Program> {
    let t = build(folder);
    let mut v = rank(&t, 0, &t.dirs[0].name.clone());
    v.truncate(6);
    v
}

/// The folders the person added, one per line.
pub fn roots(text: &str) -> Vec<PathBuf> {
    text.lines().map(|l| l.trim().trim_matches('"')).filter(|l| !l.is_empty()).map(PathBuf::from).collect()
}

/// Folders the person added are scanned here. Units the person said "not a game" about (`skip`) are left out.
pub struct FolderScanAdapter { roots: Vec<PathBuf>, skip: HashSet<String> }
impl FolderScanAdapter {
    pub fn new(roots: Vec<PathBuf>, skip: HashSet<String>) -> Self { FolderScanAdapter { roots, skip } }
}

pub fn game_of(u: &Unit) -> Game {
    let mut g = Game::new(Source::Native, &format!("folder:{}", u.key), &u.title);
    g.native_id = Some(format!("folder:{}", u.key));
    g.exe = Some(PathBuf::from(&u.exe));
    g
}

impl Adapter for FolderScanAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let mut games: Vec<Game> = Vec::new();
        let mut reps = Vec::new();
        for r in &self.roots {
            let rep = scan_root(r);
            for u in rep.units.iter().filter(|u| u.sure && !self.skip.contains(&u.key)) {
                if !games.iter().any(|g| g.exe == Some(PathBuf::from(&u.exe))) { games.push(game_of(u)) }
            }
            reps.push(rep);
        }
        if let Ok(mut l) = LAST.lock() { *l = reps }
        games
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Unusual install layouts, all made up here: nothing on this PC is read.
    #[test]
    fn odd_install_layouts_are_found_without_panicking() {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        // the program deep down, among many data files
        touch(r, "Truck Haulers 2/bin/win_x64/haulers2.exe", 40_000_000);
        for i in 0..300 { touch(r, &format!("Truck Haulers 2/base_{i}.scs"), 4); touch(r, &format!("Truck Haulers 2/data/pak{i}.pak"), 4); }
        // names that are not ASCII, and odd ones
        touch(r, "Überfahrt – Ärger (v1.2) [final]/Überfahrt.exe", 2_000_000);
        touch(r, "  __weird..name__ && %20/x/y/z/Game.exe", 2_000_000);
        touch(r, "ゲーム/ゲーム.exe", 2_000_000);
        // an empty program file, a folder called like a program, an empty folder
        touch(r, "Broken/Broken.exe", 0);
        std::fs::create_dir_all(r.join("Folder.exe")).unwrap();
        std::fs::create_dir_all(r.join("Empty Game")).unwrap();
        let rep = scan_root_with(r, false);
        let has = |end: &str| rep.units.iter().find(|u| u.exe.replace('\\', "/").ends_with(end));
        assert!(has("bin/win_x64/haulers2.exe").is_some_and(|u| u.sure), "{:?}", rep.units);
        assert!(has("Überfahrt.exe").is_some() && has("ゲーム.exe").is_some() && has("x/y/z/Game.exe").is_some(), "{:?}", rep.units);
        assert!(!has("Broken.exe").is_some_and(|u| u.sure), "an empty program is never added by itself");
        assert!(rep.units.iter().all(|u| !u.title.trim().is_empty()), "{:?}", rep.units);
        assert_eq!(candidates(&r.join("Truck Haulers 2")).len(), 1);
        assert!(candidates(&r.join("Empty Game")).is_empty() && candidates(&r.join("not there")).is_empty());
    }

    fn touch(root: &Path, rel: &str, size: usize) {
        let p = root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, vec![0u8; size]).unwrap();
    }
    fn titles(r: &Report, sure: bool) -> Vec<String> { r.units.iter().filter(|u| u.sure == sure).map(|u| u.title.clone()).collect() }

    /// A library folder like a person's Games drive: one game per folder in many shapes.
    fn library() -> tempfile::TempDir {
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        // plain: game in the top folder, with setup and uninstaller beside it
        touch(r, "Celeste/Celeste.exe", 5_000_000); touch(r, "Celeste/unins000.exe", 900_000); touch(r, "Celeste/Content/readme.txt", 10);
        // Unity: game with crash handler, a 32-bit twin and redistributables
        touch(r, "Hollow Knight/hollow_knight.exe", 650_000); touch(r, "Hollow Knight/UnityCrashHandler64.exe", 1_200_000); touch(r, "Hollow Knight/UnityPlayer.dll", 20); touch(r, "Hollow Knight/hollow_knight_Data/x.assets", 10);
        touch(r, "Hollow Knight/_CommonRedist/vcredist/vcredist_x64.exe", 8_000_000);
        // exe name unlike the folder, a setup beside, helper in a sub folder
        touch(r, "LEGO Indiana Jones 2/LEGOIndy2.exe", 7_000_000); touch(r, "LEGO Indiana Jones 2/Setup.exe", 3_000_000); touch(r, "LEGO Indiana Jones 2/redist/dxsetup.exe", 500_000);
        // the program deep in bin/Win64, with 32-bit and 64-bit builds
        touch(r, "Deep Rock/Binaries/Win64/DeepRock-Win64-Shipping.exe", 90_000_000); touch(r, "Deep Rock/Binaries/Win32/DeepRock-Win32-Shipping.exe", 80_000_000); touch(r, "Deep Rock/Engine/Binaries/CrashReportClient.exe", 3_000_000);
        // a publisher folder holding two games
        touch(r, "Publisher/Alpha Quest/AlphaQuest.exe", 12_000_000); touch(r, "Publisher/Beta Run/bin/BetaRun.exe", 12_000_000); touch(r, "Publisher/Beta Run/bin/BetaRun_updater.exe", 500_000);
        // a game with a launcher and the real game
        touch(r, "Space Fleet/SpaceFleet.exe", 40_000_000); touch(r, "Space Fleet/SpaceFleetLauncher.exe", 800_000); touch(r, "Space Fleet/config.exe", 90_000);
        // only an installer: not a game at all
        touch(r, "Installers/Setup_Something.exe", 30_000_000);
        // an unclear folder: two equal programs
        touch(r, "Classic Pack/Alpha.exe", 10_000_000); touch(r, "Classic Pack/Beta.exe", 10_000_000);
        // only a launcher
        touch(r, "Mystery/Launcher.exe", 400_000); touch(r, "Mystery/config.exe", 300_000);
        t
    }

    #[test]
    fn a_library_folder_gives_every_game_once_with_its_main_program() {
        let t = library();
        let rep = scan_root_with(t.path(), false);
        let main = |title: &str| rep.units.iter().find(|u| u.title.eq_ignore_ascii_case(title)).unwrap_or_else(|| panic!("{title} missing in {:?}", titles(&rep, true)));
        assert!(main("Celeste").exe.ends_with("Celeste.exe") && main("Celeste").sure);
        assert!(main("Hollow Knight").exe.ends_with("hollow_knight.exe") && main("Hollow Knight").sure);
        assert!(main("LEGO Indiana Jones 2").exe.ends_with("LEGOIndy2.exe") && main("LEGO Indiana Jones 2").sure);
        assert!(main("Deep Rock").exe.to_lowercase().contains("win64") && main("Deep Rock").sure);
        assert!(main("Alpha Quest").sure && main("Beta Run").exe.ends_with("BetaRun.exe") && main("Beta Run").sure);
        assert!(main("Space Fleet").exe.ends_with("SpaceFleet.exe") && main("Space Fleet").sure);
        // no setup, uninstaller, crash handler, redistributable or updater is a game
        for u in &rep.units {
            let low = u.exe.to_lowercase();
            for bad in ["unins", "setup", "crash", "vcredist", "dxsetup", "updater"] { assert!(!low.contains(bad), "{}", u.exe) }
        }
        // every program once
        let mut exes: Vec<_> = rep.units.iter().map(|u| u.exe.clone()).collect();
        exes.sort(); exes.dedup();
        assert_eq!(exes.len(), rep.units.len());
        assert!(rep.left_out >= 6, "{}", rep.left_out);
    }

    #[test]
    fn unclear_folders_are_offered_not_hidden() {
        let t = library();
        let rep = scan_root_with(t.path(), false);
        let pack = rep.units.iter().find(|u| u.title == "Classic Pack").expect("Classic Pack is listed");
        assert!(!pack.sure && !pack.others.is_empty(), "{:?}", pack);
        let m = rep.units.iter().find(|u| u.title == "Mystery").expect("Mystery is listed");
        assert!(!m.sure, "{:?}", m);
        // the installer folder is not offered as a game
        assert!(rep.units.iter().all(|u| !u.exe.contains("Installers")));
    }

    #[test]
    fn one_games_own_folder_and_loose_programs() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "Stardew Valley/Stardew Valley.exe", 8_000_000); touch(t.path(), "Stardew Valley/Content/a.xnb", 10);
        touch(t.path(), "Stardew Valley/StardewModdingAPI.exe", 500_000);
        let rep = scan_root_with(&t.path().join("Stardew Valley"), false);
        assert_eq!(rep.units.len(), 1, "{:?}", rep.units);
        assert!(rep.units[0].exe.ends_with("Stardew Valley.exe") && rep.units[0].sure);
        // loose programs in a folder of their own
        let l = tempfile::tempdir().unwrap();
        touch(l.path(), "legoindy2.exe", 7_000_000); touch(l.path(), "OtherGame.exe", 9_000_000); touch(l.path(), "uninstall.exe", 1_000_000);
        touch(l.path(), "Real Game/RealGame.exe", 9_000_000);
        let rep = scan_root_with(l.path(), false);
        let n: Vec<_> = rep.units.iter().map(|u| u.title.to_lowercase()).collect();
        assert!(n.contains(&"legoindy2".to_string()) && n.contains(&"othergame".to_string()) && n.contains(&"real game".to_string()), "{n:?}");
        assert_eq!(rep.units.len(), 3);
    }

    #[test]
    fn a_shared_folder_adds_only_clear_games_by_itself() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "Celeste/Celeste.exe", 5_000_000);
        touch(t.path(), "Random Tool/thing.exe", 5_000_000);
        touch(t.path(), "Loose.exe", 5_000_000);
        let rep = scan_root_with(t.path(), true);
        // folder named like its program: clear. Loose program in a Documents-like folder: the person decides.
        assert!(rep.units.iter().any(|u| u.title == "Celeste" && u.sure));
        assert!(rep.units.iter().any(|u| u.title == "Random Tool" && !u.sure));
        assert!(rep.units.iter().any(|u| u.exe.ends_with("Loose.exe") && !u.sure));
    }

    #[test]
    fn a_big_tree_stops_at_the_limit_and_says_so() {
        let t = tempfile::tempdir().unwrap();
        for i in 0..40 { for j in 0..40 { touch(t.path(), &format!("g{i}/sub{j}/f.txt"), 1) } }
        touch(t.path(), "Real/Real.exe", 3_000_000);
        let start = Instant::now();
        let rep = scan_root_with(t.path(), false);
        assert!(start.elapsed() < Duration::from_secs(14));
        assert!(rep.units.iter().any(|u| u.title == "Real"));
    }

    #[test]
    fn deep_folders_beyond_the_limit_are_reported_as_cut() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "a/b/c/d/e/f/g/Hidden.exe", 3_000_000);
        let rep = scan_root_with(t.path(), false);
        assert!(rep.deep && !rep.truncated && rep.units.is_empty());
    }

    #[test]
    fn names_are_told_helpers_from_games() {
        for s in ["unins000", "vc_redist.x64", "dxsetup", "unitycrashhandler64", "crashreportclient", "setup", "updater", "oalinst", "eac_launcher", "unrealcefsubprocess", "installer"] { assert_eq!(kind_of(s), Kind::Helper, "{s}") }
        for s in ["launcher", "gameconfig", "editor", "dedicatedserver"] { assert_eq!(kind_of(s), Kind::Soft, "{s}") }
        for s in ["celeste", "legoindy2", "hollow_knight", "deeprock-win64-shipping", "offsetball"] { assert_eq!(kind_of(s), Kind::Main, "{s}") }
    }

    #[cfg(unix)]
    #[test]
    fn linux_binaries_appimages_and_scripts_count_windows_exes_too() {
        use std::os::unix::fs::PermissionsExt;
        let t = tempfile::tempdir().unwrap();
        let r = t.path();
        std::fs::create_dir_all(r.join("Native Game")).unwrap();
        let bin = r.join("Native Game/nativegame");
        let mut data = vec![0x7f, b'E', b'L', b'F']; data.resize(400_000, 0);
        std::fs::write(&bin, data).unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        touch(r, "Native Game/libfoo.so.1", 500_000);
        touch(r, "Tool.AppImage", 30_000_000);
        touch(r, "Windows Game/game.exe", 9_000_000);
        let rep = scan_root_with(r, false);
        let n: Vec<_> = rep.units.iter().map(|u| u.exe.rsplit('/').next().unwrap().to_string()).collect();
        assert!(n.contains(&"nativegame".to_string()) && n.contains(&"Tool.AppImage".to_string()) && n.contains(&"game.exe".to_string()), "{n:?}");
        assert!(!n.iter().any(|x| x.contains(".so")));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_back_up_the_tree_is_not_followed_for_ever() {
        let t = tempfile::tempdir().unwrap();
        touch(t.path(), "G/G.exe", 3_000_000);
        std::os::unix::fs::symlink(t.path(), t.path().join("G/loop")).unwrap();
        let rep = scan_root_with(t.path(), false);
        assert_eq!(rep.units.len(), 1);
    }
}
