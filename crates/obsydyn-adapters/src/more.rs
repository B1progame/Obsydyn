//! More places games live: games added to Steam by hand (shortcuts.vdf), GOG games installed
//! without Galaxy (goggame-*.info beside the game), and Lutris' library on Linux.
use crate::Adapter;
use obsydyn_core::model::{Game, Source};
use std::path::{Path, PathBuf};

// ---------- Steam: non-Steam games ----------

/// A value in Steam's binary KeyValues: nested objects (0x00), strings (0x01), 32-bit ints (0x02), end (0x08).
#[derive(Debug, Clone)]
enum Kv { Obj(Vec<(String, Kv)>), Str(String), Int(i32) }

fn cstr(b: &[u8], i: &mut usize) -> Option<String> {
    let end = b[*i..].iter().position(|&c| c == 0)? + *i;
    let s = String::from_utf8_lossy(&b[*i..end]).to_string();
    *i = end + 1;
    Some(s)
}
fn entries(b: &[u8], i: &mut usize, depth: u32) -> Option<Vec<(String, Kv)>> {
    if depth > 16 { return None }
    let mut out = Vec::new();
    loop {
        let t = *b.get(*i)?;
        *i += 1;
        if t == 0x08 { return Some(out) }
        let k = cstr(b, i)?;
        let v = match t {
            0x00 => Kv::Obj(entries(b, i, depth + 1)?),
            0x01 => Kv::Str(cstr(b, i)?),
            0x02 => { let v = i32::from_le_bytes(b.get(*i..*i + 4)?.try_into().ok()?); *i += 4; Kv::Int(v) }
            _ => return None,
        };
        out.push((k, v));
    }
}
fn field<'a>(o: &'a [(String, Kv)], k: &str) -> Option<&'a Kv> {
    o.iter().find(|(n, _)| n.eq_ignore_ascii_case(k)).map(|(_, v)| v)
}
fn text(o: &[(String, Kv)], k: &str) -> String {
    match field(o, k) { Some(Kv::Str(s)) => s.trim_matches('"').to_string(), _ => String::new() }
}

/// One shortcut: (title, exe, start folder, options, Steam's id to start it with).
pub fn parse_shortcuts(b: &[u8]) -> Vec<(String, String, String, String, u64)> {
    let mut i = 0;
    let Some(root) = entries(b, &mut i, 0) else { return vec![] };
    let Some(Kv::Obj(list)) = root.iter().find(|(k, _)| k.eq_ignore_ascii_case("shortcuts")).map(|(_, v)| v) else { return vec![] };
    list.iter().filter_map(|(_, v)| {
        let Kv::Obj(o) = v else { return None };
        if matches!(field(o, "IsHidden"), Some(Kv::Int(1))) { return None }
        let Some(Kv::Int(id)) = field(o, "appid") else { return None };
        let name = text(o, "AppName");
        if name.is_empty() { return None }
        // Steam starts a non-Steam game by its id in the high 32 bits, with 0x02000000 below
        let gid = ((*id as u32 as u64) << 32) | 0x0200_0000;
        Some((name, text(o, "exe"), text(o, "StartDir"), text(o, "LaunchOptions"), gid))
    }).collect()
}

/// Games added to Steam as "non-Steam games", started through Steam (with its controller setup and,
/// on Linux, Proton). Obsydyn itself and Steam's own tools are left out.
pub struct SteamShortcutsAdapter { roots: Vec<PathBuf> }
impl SteamShortcutsAdapter { pub fn new(roots: Vec<PathBuf>) -> Self { SteamShortcutsAdapter { roots } } }

impl Adapter for SteamShortcutsAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let mut out: Vec<Game> = Vec::new();
        for r in &self.roots {
            for u in std::fs::read_dir(r.join("userdata")).into_iter().flatten().flatten() {
                let Ok(b) = std::fs::read(u.path().join("config/shortcuts.vdf")) else { continue };
                for (name, exe, dir, _opts, gid) in parse_shortcuts(&b) {
                    let low = format!("{name} {exe}").to_lowercase();
                    if low.contains("obsydyn") { continue }
                    if out.iter().any(|g| g.native_id.as_deref() == Some(&format!("steamsc:{gid}"))) { continue }
                    let mut g = Game::new(Source::Native, &format!("steamsc{gid}"), &name);
                    g.native_id = Some(format!("steamsc:{gid}"));
                    let p = PathBuf::from(&exe);
                    g.exe = Some(if p.is_file() { p } else { PathBuf::from(dir) });
                    out.push(g);
                }
            }
        }
        out
    }
}

// ---------- GOG without Galaxy ----------

/// GOG games installed from the offline installers (or by Heroic/Minigalaxy into a folder of
/// one's choice): each has a goggame-<id>.info that names its program.
pub struct GogInfoAdapter { roots: Vec<PathBuf> }
impl GogInfoAdapter { pub fn new(roots: Vec<PathBuf>) -> Self { GogInfoAdapter { roots } } }

pub fn read_goggame(dir: &Path) -> Option<Game> {
    let info = std::fs::read_dir(dir).ok()?.flatten().map(|e| e.path()).find(|p| {
        let n = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        n.starts_with("goggame-") && n.ends_with(".info")
    })?;
    let t = std::fs::read_to_string(&info).ok()?;
    let j: serde_json::Value = serde_json::from_str(t.trim_start_matches('\u{feff}')).ok()?;
    let id = j["gameId"].as_str().map(String::from).or_else(|| j["gameId"].as_u64().map(|n| n.to_string()))?;
    // DLC info files name a rootGameId other than their own
    if j["rootGameId"].as_str().is_some_and(|r| r != id) { return None }
    let name = j["name"].as_str()?.to_string();
    let tasks = j["playTasks"].as_array()?;
    let t = tasks.iter().find(|t| t["isPrimary"].as_bool() == Some(true) && t["type"] == "FileTask").or_else(|| tasks.iter().find(|t| t["type"] == "FileTask"))?;
    let exe = dir.join(t["path"].as_str()?.replace('\\', std::path::MAIN_SEPARATOR_STR));
    let mut g = Game::new(Source::Gog, &id, &name);
    g.native_id = Some(format!("gog:{id}"));
    g.args = t["arguments"].as_str().map(crate::split_args).unwrap_or_default();
    g.exe = Some(exe);
    Some(g)
}

impl Adapter for GogInfoAdapter {
    fn source(&self) -> Source { Source::Gog }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for r in &self.roots {
            for e in std::fs::read_dir(r).into_iter().flatten().flatten() {
                let d = e.path();
                if !d.is_dir() { continue }
                // the info file sits in the game folder, sometimes one level down (game/, Game/)
                if let Some(g) = read_goggame(&d).or_else(|| std::fs::read_dir(&d).ok()?.flatten().map(|x| x.path()).filter(|x| x.is_dir()).find_map(|x| read_goggame(&x))) {
                    if g.exe.as_ref().is_some_and(|x| x.exists()) { out.push(g) }
                }
            }
        }
        out
    }
}

// ---------- Lutris ----------

/// Games installed through Lutris (its pga.db), started through Lutris with their runner and settings.
pub struct LutrisAdapter { dbs: Vec<PathBuf> }
impl LutrisAdapter { pub fn new(dbs: Vec<PathBuf>) -> Self { LutrisAdapter { dbs } } }

impl Adapter for LutrisAdapter {
    fn source(&self) -> Source { Source::Lutris }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for db in self.dbs.iter().filter(|d| d.is_file()) {
            let flatpak = db.to_string_lossy().contains("net.lutris.Lutris");
            let Ok(c) = rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX) else { continue };
            let Ok(mut st) = c.prepare("SELECT id, name, COALESCE(directory, ''), COALESCE(runner, '') FROM games WHERE installed = 1") else { continue };
            let rows = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)));
            for (id, name, dir, runner) in rows.into_iter().flatten().flatten() {
                // Steam games Lutris lists are already there from Steam itself
                if runner == "steam" { continue }
                let mut g = Game::new(Source::Lutris, &id.to_string(), &name);
                g.native_id = Some(format!("lutris:{}{id}", if flatpak { "f" } else { "" }));
                if !dir.is_empty() { g.exe = Some(PathBuf::from(dir)) }
                out.push(g);
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kv_obj(out: &mut Vec<u8>, k: &str) { out.push(0); out.extend(k.as_bytes()); out.push(0) }
    fn kv_str(out: &mut Vec<u8>, k: &str, v: &str) { out.push(1); out.extend(k.as_bytes()); out.push(0); out.extend(v.as_bytes()); out.push(0) }
    fn kv_int(out: &mut Vec<u8>, k: &str, v: i32) { out.push(2); out.extend(k.as_bytes()); out.push(0); out.extend(v.to_le_bytes()) }

    #[test]
    fn reads_non_steam_games_from_shortcuts_vdf() {
        let mut b = Vec::new();
        kv_obj(&mut b, "shortcuts");
        kv_obj(&mut b, "0");
        kv_int(&mut b, "appid", -1_234_567_890);
        kv_str(&mut b, "AppName", "Ship of Harkinian");
        kv_str(&mut b, "Exe", "\"C:\\Games\\soh\\soh.exe\"");
        kv_str(&mut b, "StartDir", "\"C:\\Games\\soh\\\"");
        kv_str(&mut b, "LaunchOptions", "");
        kv_int(&mut b, "IsHidden", 0);
        b.push(8);
        kv_obj(&mut b, "1");
        kv_int(&mut b, "appid", 5);
        kv_str(&mut b, "AppName", "Hidden one");
        kv_int(&mut b, "IsHidden", 1);
        b.push(8);
        b.push(8);
        b.push(8);
        let s = parse_shortcuts(&b);
        assert_eq!(s.len(), 1);
        assert_eq!(s[0].0, "Ship of Harkinian");
        assert_eq!(s[0].1, "C:\\Games\\soh\\soh.exe");
        assert_eq!(s[0].4, ((-1_234_567_890i32 as u32 as u64) << 32) | 0x0200_0000);
    }

    #[test]
    fn reads_a_gog_game_installed_without_galaxy() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path().join("Heroes");
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("goggame-1207658787.info"), r#"{"gameId":"1207658787","rootGameId":"1207658787","name":"Heroes of Might and Magic 3","playTasks":[{"category":"game","isPrimary":true,"name":"Play","path":"HD_Launcher.exe","arguments":"-windowed","type":"FileTask"}]}"#).unwrap();
        std::fs::write(d.join("HD_Launcher.exe"), "").unwrap();
        let g = GogInfoAdapter::new(vec![t.path().to_path_buf()]).scan();
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].title, "Heroes of Might and Magic 3");
        assert_eq!(g[0].args, vec!["-windowed"]);
        assert!(g[0].exe.as_ref().unwrap().ends_with("HD_Launcher.exe"));
    }

    #[test]
    fn reads_installed_lutris_games() {
        let t = tempfile::tempdir().unwrap();
        let db = t.path().join("pga.db");
        let c = rusqlite::Connection::open(&db).unwrap();
        c.execute_batch("CREATE TABLE games (id INTEGER PRIMARY KEY, name TEXT, slug TEXT, runner TEXT, directory TEXT, installed INTEGER);
            INSERT INTO games VALUES (3, 'Diablo II', 'diablo-ii', 'wine', '/home/a/Games/diablo', 1);
            INSERT INTO games VALUES (4, 'Not here', 'x', 'wine', '', 0);
            INSERT INTO games VALUES (5, 'Portal', 'portal', 'steam', '', 1);").unwrap();
        drop(c);
        let g = LutrisAdapter::new(vec![db]).scan();
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].native_id.as_deref(), Some("lutris:3"));
    }
}
