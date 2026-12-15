//! More launchers, read from their local files without any sign-in: Battle.net, EA app, Rockstar,
//! Riot, itch.io, Humble App, Legacy Games, IndieGala, Amazon Games, Bottles, Minigalaxy, MultiMC
//! style Minecraft launchers and RetroArch playlists. Where each keeps its list is in
//! `docs/research/launchers.md`. Every adapter takes its folders as arguments, so tests use samples.

use crate::Adapter;
use obsydyn_core::{Game, Source};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

fn text(p: &Path) -> String {
    fs::read_to_string(p).map(|t| t.trim_start_matches('\u{feff}').to_string()).unwrap_or_default()
}
fn json(p: &Path) -> Value {
    serde_json::from_str(&text(p)).unwrap_or(Value::Null)
}
fn mk(local: &str, title: &str, native: Option<String>, exe: Option<PathBuf>) -> Game {
    let mut g = Game::new(Source::Native, local, title);
    g.native_id = native;
    g.exe = exe;
    g
}
fn dir_name(p: &Path) -> String {
    p.file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default()
}
fn subdirs(p: &Path) -> Vec<PathBuf> {
    let mut v: Vec<PathBuf> = fs::read_dir(p).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    v.sort();
    v
}

// ---------- Battle.net ----------

/// The wire format of Protocol Buffers, just enough to read Battle.net's `product.db`.
fn pb(b: &[u8]) -> Vec<(u32, Vec<u8>)> {
    let (mut i, mut out) = (0, Vec::new());
    let varint = |i: &mut usize| -> Option<u64> {
        let (mut v, mut s) = (0u64, 0);
        loop {
            let c = *b.get(*i)?;
            *i += 1;
            v |= ((c & 0x7f) as u64) << s;
            if c & 0x80 == 0 { return Some(v) }
            s += 7;
            if s > 63 { return None }
        }
    };
    while i < b.len() {
        let Some(tag) = varint(&mut i) else { break };
        let (field, kind) = ((tag >> 3) as u32, tag & 7);
        match kind {
            0 => { if varint(&mut i).is_none() { break } }
            1 => i += 8,
            5 => i += 4,
            2 => {
                let Some(n) = varint(&mut i) else { break };
                let Some(s) = b.get(i..i + n as usize) else { break };
                out.push((field, s.to_vec()));
                i += n as usize;
            }
            _ => break,
        }
    }
    out
}

/// Battle.net: `product.db` lists each installed product (uid, product code, install path).
/// Started through the `battlenet://<uid>` link.
pub struct BattleNetAdapter { db: PathBuf }
impl BattleNetAdapter { pub fn new(db: PathBuf) -> Self { BattleNetAdapter { db } } }

fn bnet_title(code: &str) -> String {
    match code {
        "wow" | "wow_classic" | "wow_classic_era" => "World of Warcraft",
        "prometheus" | "pro" => "Overwatch 2",
        "fenris" | "fen" => "Diablo IV",
        "d3" => "Diablo III",
        "s2" => "StarCraft II",
        "s1" => "StarCraft",
        "hs_beta" | "hero" => "Hearthstone",
        "w3" => "Warcraft III",
        "viper" => "Call of Duty: Black Ops 4",
        "zeus" => "Call of Duty: Black Ops Cold War",
        "odin" => "Call of Duty: Modern Warfare",
        "lazarus" => "Call of Duty: MW II",
        _ => "",
    }.to_string()
}

impl Adapter for BattleNetAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let Ok(b) = fs::read(&self.db) else { return vec![] };
        let mut out: Vec<Game> = Vec::new();
        for (f, inst) in pb(&b) {
            if f != 1 { continue }
            let fields = pb(&inst);
            let s = |n: u32| fields.iter().find(|(f, _)| *f == n).map(|(_, v)| String::from_utf8_lossy(v).to_string()).unwrap_or_default();
            let (uid, code) = (s(1), s(2));
            let path = fields.iter().find(|(f, _)| *f == 3).and_then(|(_, v)| pb(v).into_iter().find(|(f, _)| *f == 1)).map(|(_, v)| String::from_utf8_lossy(&v).to_string()).unwrap_or_default();
            // the Battle.net app itself and tools are listed too, with no install folder
            if uid.is_empty() || path.is_empty() || uid == "agent" || uid == "bna" { continue }
            let dir = PathBuf::from(&path);
            if !dir.is_dir() { continue }
            let t = bnet_title(&uid);
            let t = if t.is_empty() { bnet_title(&code) } else { t };
            let title = if t.is_empty() { dir_name(&dir) } else { t };
            if out.iter().any(|g| g.native_id.as_deref() == Some(&format!("battlenet:{uid}"))) { continue }
            out.push(mk(&format!("battlenet-{uid}"), &title, Some(format!("battlenet:{uid}")), Some(dir)));
        }
        out
    }
}

// ---------- EA app ----------

fn tag(xml: &str, name: &str) -> Option<String> {
    let open = format!("<{name}>");
    let s = xml.find(&open)? + open.len();
    let e = xml[s..].find(&format!("</{name}>"))? + s;
    let v = xml[s..e].trim();
    if v.is_empty() { None } else { Some(v.to_string()) }
}

/// EA app (and Origin): every game has `__Installer/installerdata.xml` in its folder, with its
/// content id. Started through `origin2://game/launch`.
pub struct EaAppAdapter { roots: Vec<PathBuf> }
impl EaAppAdapter { pub fn new(roots: Vec<PathBuf>) -> Self { EaAppAdapter { roots } } }

impl Adapter for EaAppAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for r in &self.roots {
            for d in subdirs(r) {
                let xml = text(&d.join("__Installer/installerdata.xml"));
                let Some(id) = tag(&xml, "contentID") else { continue };
                let title = tag(&xml, "gameTitle").or_else(|| tag(&xml, "title")).unwrap_or_else(|| dir_name(&d));
                out.push(mk(&format!("ea-{id}"), &title, Some(format!("ea:{id}")), Some(d)));
            }
        }
        out
    }
}

// ---------- Riot Client ----------

/// Riot Client: `Metadata/<product>.<patchline>/*.product_settings.yaml` names the install folder;
/// `RiotClientInstalls.json` the client. Started with the client's `--launch-product`.
pub struct RiotAdapter { data: PathBuf }
impl RiotAdapter { pub fn new(data: PathBuf) -> Self { RiotAdapter { data } } }

impl Adapter for RiotAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let inst = json(&self.data.join("RiotClientInstalls.json"));
        let Some(client) = ["rc_default", "rc_live", "rc_beta"].iter().filter_map(|k| inst[k].as_str()).map(PathBuf::from).find(|p| p.is_file()) else { return vec![] };
        let mut out = Vec::new();
        for d in subdirs(&self.data.join("Metadata")) {
            let name = dir_name(&d);
            let Some((product, patch)) = name.split_once('.') else { continue };
            if product == "riot_client" { continue }
            let yaml = text(&d.join(format!("{name}.product_settings.yaml")));
            let Some(path) = yaml.lines().find_map(|l| l.trim().strip_prefix("product_install_full_path:")).map(|v| v.trim().trim_matches(|c| c == '"' || c == '\'').to_string()) else { continue };
            if !Path::new(&path).is_dir() { continue }
            let title = match product {
                "valorant" => "VALORANT".to_string(),
                "league_of_legends" => "League of Legends".to_string(),
                "bacon" => "Legends of Runeterra".to_string(),
                p => p.replace('_', " "),
            };
            let mut g = mk(&format!("riot-{name}"), &title, Some(format!("riot:{name}")), Some(client.clone()));
            g.args = vec![format!("--launch-product={product}"), format!("--launch-patchline={patch}")];
            out.push(g);
        }
        out
    }
}

// ---------- Amazon Games ----------

/// Amazon Games app (Windows): `GameInstallInfo.sqlite`, table `DbSet`. Started through `amazon-games://play/<id>`.
pub struct AmazonAdapter { db: PathBuf }
impl AmazonAdapter { pub fn new(db: PathBuf) -> Self { AmazonAdapter { db } } }

impl Adapter for AmazonAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        if !self.db.is_file() { return vec![] }
        let Ok(c) = rusqlite::Connection::open_with_flags(&self.db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX) else { return vec![] };
        let q = |sql: &str| -> Option<Vec<(String, String, String)>> {
            let mut st = c.prepare(sql).ok()?;
            let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).ok()?;
            Some(rows.flatten().collect())
        };
        let rows = q("SELECT Id, ProductTitle, InstallDirectory FROM DbSet WHERE Installed = 1").or_else(|| q("SELECT Id, ProductTitle, InstallDirectory FROM DbSet")).unwrap_or_default();
        rows.into_iter().filter(|(_, _, d)| Path::new(d).is_dir()).map(|(id, t, d)| mk(&format!("amazon-{id}"), &t, Some(format!("amazon:{id}")), Some(PathBuf::from(d)))).collect()
    }
}

// ---------- itch.io ----------

/// itch app: `db/butler.db` (tables `caves` and `games`). Starts the game's own program when the
/// install's verdict names one, otherwise through the `itch://caves/<id>/launch` link.
pub struct ItchAdapter { db: PathBuf }
impl ItchAdapter { pub fn new(db: PathBuf) -> Self { ItchAdapter { db } } }

impl Adapter for ItchAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        if !self.db.is_file() { return vec![] }
        let Ok(c) = rusqlite::Connection::open_with_flags(&self.db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX) else { return vec![] };
        let Ok(mut st) = c.prepare("SELECT c.id, g.title, c.verdict FROM caves c JOIN games g ON g.id = c.game_id") else { return vec![] };
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?))).into_iter().flatten().flatten();
        rows.map(|(id, title, verdict)| {
            let v: Value = verdict.and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
            let base = PathBuf::from(v["basePath"].as_str().unwrap_or_default());
            let want = if cfg!(windows) { "windows" } else { "linux" };
            let cands = v["candidates"].as_array().cloned().unwrap_or_default();
            let exe = cands.iter().filter(|c| c["flavor"].as_str().map_or(true, |f| f.starts_with(want) || f == "script" || f == "love" || f == "native" || f == "appbundle")).filter_map(|c| c["path"].as_str()).map(|p| base.join(p)).find(|p| p.is_file());
            mk(&format!("itch-{id}"), &title, Some(format!("itch:{id}")), exe.or_else(|| base.is_dir().then_some(base)))
        }).collect()
    }
}

// ---------- Humble App ----------

/// Humble App: `config.json`, list `game-collection-4`.
pub struct HumbleAdapter { config: PathBuf }
impl HumbleAdapter { pub fn new(config: PathBuf) -> Self { HumbleAdapter { config } } }

impl Adapter for HumbleAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let j = json(&self.config);
        j["game-collection-4"].as_array().into_iter().flatten().filter_map(|g| {
            if !g["status"].as_str().is_some_and(|s| s.eq_ignore_ascii_case("installed")) { return None }
            let (name, key) = (g["gameName"].as_str()?, g["machineName"].as_str()?);
            let exe = PathBuf::from(g["filePath"].as_str()?).join(g["executablePath"].as_str().unwrap_or_default());
            let exe = if exe.is_file() { exe } else { PathBuf::from(g["executablePath"].as_str()?) };
            exe.is_file().then(|| mk(&format!("humble-{key}"), name, None, Some(exe)))
        }).collect()
    }
}

// ---------- Folder libraries: Rockstar, Legacy Games, IndieGala ----------

/// A launcher that installs each game into its own folder under one root. The game's program is
/// one of `prefer`, or the only program in the folder that is not an uninstaller or a helper.
pub struct FolderLibraryAdapter { key: &'static str, roots: Vec<PathBuf>, prefer: &'static [&'static str] }
impl FolderLibraryAdapter {
    pub fn new(key: &'static str, roots: Vec<PathBuf>, prefer: &'static [&'static str]) -> Self { FolderLibraryAdapter { key, roots, prefer } }
}
pub const ROCKSTAR_PROGRAMS: &[&str] = &["PlayGTAV.exe", "GTA5.exe", "RDR2.exe", "PlayRDR2.exe", "LANoire.exe", "MaxPayne3.exe", "GTAIV.exe", "bully.exe"];

fn plain_exe(n: &str) -> bool {
    let n = n.to_lowercase();
    n.ends_with(".exe") && !["unins", "uninst", "crash", "redist", "setup", "vc_", "dxsetup", "dotnet", "helper", "updater", "config", "installer"].iter().any(|b| n.contains(b))
}

impl Adapter for FolderLibraryAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for r in &self.roots {
            for d in subdirs(r) {
                let files: Vec<PathBuf> = fs::read_dir(&d).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_file()).collect();
                let by_name = |n: &str| files.iter().find(|p| dir_name(p).eq_ignore_ascii_case(n)).cloned();
                let exe = self.prefer.iter().find_map(|n| by_name(n)).or_else(|| {
                    let c: Vec<&PathBuf> = files.iter().filter(|p| plain_exe(&dir_name(p))).collect();
                    (c.len() == 1).then(|| c[0].clone())
                });
                let Some(exe) = exe else { continue };
                let name = dir_name(&d);
                out.push(mk(&format!("{}-{}", self.key, name.to_lowercase().replace(' ', "-")), &name, None, Some(exe)));
            }
        }
        out
    }
}

// ---------- Bottles (Linux) ----------

/// Bottles: each bottle's `bottle.yml` lists its programs. Started with `bottles-cli run`.
pub struct BottlesAdapter { dir: PathBuf, flatpak: bool }
impl BottlesAdapter { pub fn new(dir: PathBuf, flatpak: bool) -> Self { BottlesAdapter { dir, flatpak } } }

/// (program name, executable) of every program in a bottle.yml, with the bottle's name.
pub fn parse_bottle(yml: &str) -> (String, Vec<(String, String)>) {
    let (mut bottle, mut progs) = (String::new(), Vec::new());
    let (mut in_progs, mut cur): (bool, Option<(String, String)>) = (false, None);
    let val = |l: &str| l.splitn(2, ':').nth(1).unwrap_or("").trim().trim_matches(|c| c == '"' || c == '\'').to_string();
    for l in yml.lines() {
        let indent = l.len() - l.trim_start().len();
        let t = l.trim();
        if t.is_empty() || t.starts_with('#') { continue }
        if indent == 0 {
            if let Some(c) = cur.take() { if !c.0.is_empty() { progs.push(c) } }
            in_progs = t == "External_Programs:" || t == "Programs:";
            if t.starts_with("Name:") { bottle = val(t) }
        } else if in_progs {
            if indent == 2 && t.ends_with(':') { if let Some(c) = cur.take() { if !c.0.is_empty() { progs.push(c) } } cur = Some((String::new(), String::new())) }
            else if let Some(c) = cur.as_mut() {
                if t.starts_with("name:") { c.0 = val(t) }
                if t.starts_with("path:") { c.1 = val(t) }
            }
        }
    }
    if let Some(c) = cur { if !c.0.is_empty() { progs.push(c) } }
    (bottle, progs)
}

impl Adapter for BottlesAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for d in subdirs(&self.dir) {
            let (bottle, progs) = parse_bottle(&text(&d.join("bottle.yml")));
            let bottle = if bottle.is_empty() { dir_name(&d) } else { bottle };
            for (name, path) in progs {
                let mut g = mk(&format!("bottles-{}-{}", bottle.to_lowercase().replace(' ', "-"), name.to_lowercase().replace(' ', "-")), &name, Some(format!("bottles:{bottle}")), None);
                let run = ["run".to_string(), "-p".into(), name.clone(), "-b".into(), bottle.clone()];
                if self.flatpak {
                    g.exe = Some("flatpak".into());
                    g.args = ["run", "--command=bottles-cli", "com.usebottles.bottles"].map(String::from).into_iter().chain(run).collect();
                } else {
                    g.exe = Some("bottles-cli".into());
                    g.args = run.to_vec();
                }
                let _ = path;
                out.push(g);
            }
        }
        out
    }
}

// ---------- Minigalaxy (Linux) ----------

/// Minigalaxy: GOG's Linux installers unpack into `~/GOG Games/<game>` with a `start.sh` and a `gameinfo`
/// file whose first line is the title.
pub struct MinigalaxyAdapter { roots: Vec<PathBuf> }
impl MinigalaxyAdapter { pub fn new(roots: Vec<PathBuf>) -> Self { MinigalaxyAdapter { roots } } }

impl Adapter for MinigalaxyAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        for r in &self.roots {
            for d in subdirs(r) {
                let start = d.join("start.sh");
                if !start.is_file() { continue }
                let title = text(&d.join("gameinfo")).lines().next().map(|l| l.trim().to_string()).filter(|l| !l.is_empty()).unwrap_or_else(|| dir_name(&d));
                out.push(mk(&format!("minigalaxy-{}", dir_name(&d).to_lowercase().replace(' ', "-")), &title, None, Some(start)));
            }
        }
        out
    }
}

// ---------- MultiMC and its forks ----------

/// MultiMC, PolyMC and other forks that start an instance with `-l <name>`.
pub struct MultiMcAdapter { instances: PathBuf, launcher: Option<PathBuf> }
impl MultiMcAdapter { pub fn new(instances: PathBuf, launcher: Option<PathBuf>) -> Self { MultiMcAdapter { instances, launcher } } }

impl Adapter for MultiMcAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let Some(l) = &self.launcher else { return vec![] };
        let mut out = Vec::new();
        for d in subdirs(&self.instances) {
            let cfg = text(&d.join("instance.cfg"));
            if cfg.is_empty() { continue }
            let id = dir_name(&d);
            let title = cfg.lines().find_map(|l| l.strip_prefix("name=")).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| id.clone());
            let mut g = mk(&format!("multimc-{id}"), &title, Some(format!("multimc:{id}")), Some(l.clone()));
            g.args = vec!["-l".into(), id];
            out.push(g);
        }
        out
    }
}

// ---------- RetroArch playlists ----------

/// RetroArch: `playlists/*.lpl` (JSON). Each entry names a ROM and the core to run it with;
/// started with `retroarch -L <core> <rom>`. Entries whose core is not chosen yet ("DETECT") are skipped.
pub struct RetroArchAdapter { playlists: Vec<PathBuf>, exe: Option<PathBuf> }
impl RetroArchAdapter { pub fn new(playlists: Vec<PathBuf>, exe: Option<PathBuf>) -> Self { RetroArchAdapter { playlists, exe } } }

impl Adapter for RetroArchAdapter {
    fn source(&self) -> Source { Source::Emulator }
    fn scan(&self) -> Vec<Game> {
        let Some(exe) = &self.exe else { return vec![] };
        let mut out: Vec<Game> = Vec::new();
        for dir in &self.playlists {
            for e in fs::read_dir(dir).into_iter().flatten().flatten() {
                let p = e.path();
                if p.extension().map_or(true, |x| !x.eq_ignore_ascii_case("lpl")) { continue }
                for it in json(&p)["items"].as_array().into_iter().flatten() {
                    let (Some(rom), Some(label)) = (it["path"].as_str(), it["label"].as_str()) else { continue };
                    let core = it["core_path"].as_str().unwrap_or("DETECT");
                    if core == "DETECT" || core.is_empty() { continue }
                    let file = rom.split('#').next().unwrap_or(rom);
                    if !Path::new(file).is_file() { continue }
                    let id = format!("retroarch-{}", format!("{}-{}", dir_name(&p), label).to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect::<String>());
                    if out.iter().any(|g| g.id.0.ends_with(&id)) { continue }
                    let mut g = Game::new(Source::Emulator, &id, label);
                    g.exe = Some(exe.clone());
                    g.args = vec!["-L".into(), core.to_string(), rom.to_string()];
                    out.push(g);
                }
            }
        }
        out
    }
}

// ---------- Remote play ----------

/// Ready-made tiles for streaming: Moonlight and Steam Link when installed, Xbox Cloud Gaming
/// (a web app, opened in the browser) always.
pub struct RemotePlayAdapter { moonlight: Option<PathBuf>, steamlink: Option<PathBuf> }
impl RemotePlayAdapter { pub fn new(moonlight: Option<PathBuf>, steamlink: Option<PathBuf>) -> Self { RemotePlayAdapter { moonlight, steamlink } } }

impl Adapter for RemotePlayAdapter {
    fn source(&self) -> Source { Source::Native }
    fn scan(&self) -> Vec<Game> {
        let mut out = Vec::new();
        if let Some(m) = &self.moonlight { out.push(mk("remote-moonlight", "Moonlight", None, Some(m.clone()))) }
        if let Some(s) = &self.steamlink { out.push(mk("remote-steamlink", "Steam Link", None, Some(s.clone()))) }
        out.push(mk("remote-xcloud", "Xbox Cloud Gaming", Some("link:https://www.xbox.com/play".into()), None));
        out
    }
}

/// The link that starts a game of a link-started launcher, from its `native_id`.
pub fn link_for(native_id: &str) -> Option<String> {
    let (k, id) = native_id.split_once(':')?;
    Some(match k {
        "battlenet" => format!("battlenet://{id}"),
        "ea" => format!("origin2://game/launch/?offerIds={id}"),
        "amazon" => format!("amazon-games://play/{id}"),
        "itch" => format!("itch://caves/{id}/launch"),
        "link" => native_id[5..].to_string(),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn enc(f: u32, b: &[u8]) -> Vec<u8> {
        let mut v = vec![((f << 3) | 2) as u8, b.len() as u8];
        v.extend_from_slice(b);
        v
    }

    #[test]
    fn battlenet_reads_product_db() {
        let t = tempfile::tempdir().unwrap();
        let game = t.path().join("Diablo IV");
        fs::create_dir_all(&game).unwrap();
        let mut inst = enc(1, b"fenris");
        inst.extend(enc(2, b"fen"));
        inst.extend(enc(3, &enc(1, game.to_string_lossy().as_bytes())));
        let mut other = enc(1, b"agent");
        other.extend(enc(3, &enc(1, b"C:/x")));
        let mut db = enc(1, &inst);
        db.extend(enc(1, &other));
        fs::write(t.path().join("product.db"), db).unwrap();
        let g = BattleNetAdapter::new(t.path().join("product.db")).scan();
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].title, "Diablo IV");
        assert_eq!(link_for(g[0].native_id.as_deref().unwrap()).unwrap(), "battlenet://fenris");
    }

    #[test]
    fn ea_reads_installerdata() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path().join("Apex");
        fs::create_dir_all(d.join("__Installer")).unwrap();
        fs::write(d.join("__Installer/installerdata.xml"), "<game><contentIDs><contentID>1019</contentID></contentIDs><metadata><title>Apex Legends</title></metadata></game>").unwrap();
        fs::create_dir_all(t.path().join("Empty")).unwrap();
        let g = EaAppAdapter::new(vec![t.path().into()]).scan();
        assert_eq!((g.len(), g[0].title.as_str()), (1, "Apex Legends"));
        assert_eq!(link_for(g[0].native_id.as_deref().unwrap()).unwrap(), "origin2://game/launch/?offerIds=1019");
    }

    #[test]
    fn riot_reads_metadata() {
        let t = tempfile::tempdir().unwrap();
        let (client, game) = (t.path().join("RiotClientServices.exe"), t.path().join("VALORANT"));
        fs::write(&client, "").unwrap();
        fs::create_dir_all(&game).unwrap();
        fs::write(t.path().join("RiotClientInstalls.json"), format!(r#"{{"rc_default":{}}}"#, serde_json::to_string(&client.to_string_lossy()).unwrap())).unwrap();
        let m = t.path().join("Metadata/valorant.live");
        fs::create_dir_all(&m).unwrap();
        fs::write(m.join("valorant.live.product_settings.yaml"), format!("product_install_full_path: \"{}\"\n", game.display().to_string().replace('\\', "/"))).unwrap();
        fs::create_dir_all(t.path().join("Metadata/riot_client.live")).unwrap();
        let g = RiotAdapter::new(t.path().into()).scan();
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].title, "VALORANT");
        assert_eq!(g[0].args, vec!["--launch-product=valorant", "--launch-patchline=live"]);
    }

    #[test]
    fn amazon_and_itch_read_their_databases() {
        let t = tempfile::tempdir().unwrap();
        let gd = t.path().join("Quake");
        fs::create_dir_all(&gd).unwrap();
        let a = t.path().join("a.sqlite");
        let c = rusqlite::Connection::open(&a).unwrap();
        c.execute("CREATE TABLE DbSet (Id TEXT, ProductTitle TEXT, InstallDirectory TEXT, Installed INTEGER)", []).unwrap();
        c.execute("INSERT INTO DbSet VALUES ('amzn1.x', 'Quake', ?1, 1), ('amzn1.y', 'Gone', '/nope', 0)", [gd.to_string_lossy()]).unwrap();
        drop(c);
        let g = AmazonAdapter::new(a).scan();
        assert_eq!((g.len(), g[0].title.as_str()), (1, "Quake"));
        assert_eq!(link_for(g[0].native_id.as_deref().unwrap()).unwrap(), "amazon-games://play/amzn1.x");

        let exe = gd.join("run.exe");
        fs::write(&exe, "").unwrap();
        let b = t.path().join("butler.db");
        let c = rusqlite::Connection::open(&b).unwrap();
        c.execute("CREATE TABLE games (id INTEGER, title TEXT)", []).unwrap();
        c.execute("CREATE TABLE caves (id TEXT, game_id INTEGER, verdict TEXT)", []).unwrap();
        c.execute("INSERT INTO games VALUES (7, 'Celeste')", []).unwrap();
        let v = format!(r#"{{"basePath":{},"candidates":[{{"path":"run.exe","flavor":"{}"}}]}}"#, serde_json::to_string(&gd.to_string_lossy()).unwrap(), if cfg!(windows) { "windows" } else { "linux" });
        c.execute("INSERT INTO caves VALUES ('cave-1', 7, ?1)", [v]).unwrap();
        drop(c);
        let g = ItchAdapter::new(b).scan();
        assert_eq!((g.len(), g[0].title.as_str()), (1, "Celeste"));
        assert_eq!(g[0].exe, Some(exe));
    }

    #[test]
    fn humble_and_folder_libraries() {
        let t = tempfile::tempdir().unwrap();
        let d = t.path().join("Hades");
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("Hades.exe"), "").unwrap();
        fs::write(t.path().join("config.json"), format!(r#"{{"game-collection-4":[{{"gameName":"Hades","machineName":"hades","status":"installed","filePath":{},"executablePath":"Hades.exe"}},{{"gameName":"X","machineName":"x","status":"downloaded","filePath":"/n","executablePath":"x"}}]}}"#, serde_json::to_string(&d.to_string_lossy()).unwrap())).unwrap();
        assert_eq!(HumbleAdapter::new(t.path().join("config.json")).scan().len(), 1);

        let root = t.path().join("lib");
        for (g, files) in [("Solo", vec!["Solo.exe", "unins000.exe"]), ("Two", vec!["a.exe", "b.exe"]), ("Grand Theft Auto V", vec!["PlayGTAV.exe", "GTA5.exe", "x.exe"])] {
            fs::create_dir_all(root.join(g)).unwrap();
            for f in files { fs::write(root.join(g).join(f), "").unwrap() }
        }
        let g = FolderLibraryAdapter::new("rockstar", vec![root], ROCKSTAR_PROGRAMS).scan();
        let names: Vec<_> = g.iter().map(|g| (g.title.as_str(), dir_name(g.exe.as_ref().unwrap()))).collect();
        assert_eq!(names, vec![("Grand Theft Auto V", "PlayGTAV.exe".to_string()), ("Solo", "Solo.exe".to_string())]);
    }

    #[test]
    fn remote_play_always_offers_the_web_app() {
        let g = RemotePlayAdapter::new(Some("/usr/bin/moonlight".into()), None).scan();
        assert_eq!(g.len(), 2);
        assert_eq!(link_for(g[1].native_id.as_deref().unwrap()).unwrap(), "https://www.xbox.com/play");
    }

    #[test]
    fn bottles_minigalaxy_multimc_retroarch() {
        let t = tempfile::tempdir().unwrap();
        let b = t.path().join("bottles/Gaming");
        fs::create_dir_all(&b).unwrap();
        fs::write(b.join("bottle.yml"), "Name: Gaming\nPath: Gaming\nExternal_Programs:\n  abc:\n    name: Hollow Knight\n    path: C:\\HK\\hk.exe\n  def:\n    name: Other\n    path: /x\nRunner: soda\n").unwrap();
        let g = BottlesAdapter::new(t.path().join("bottles"), false).scan();
        assert_eq!(g.len(), 2);
        assert_eq!(g[0].args, vec!["run", "-p", "Hollow Knight", "-b", "Gaming"]);
        assert_eq!(BottlesAdapter::new(t.path().join("bottles"), true).scan()[0].exe, Some("flatpak".into()));

        let m = t.path().join("gog/Dungeon Keeper");
        fs::create_dir_all(&m).unwrap();
        fs::write(m.join("start.sh"), "").unwrap();
        fs::write(m.join("gameinfo"), "Dungeon Keeper Gold\n1.0\n").unwrap();
        let g = MinigalaxyAdapter::new(vec![t.path().join("gog")]).scan();
        assert_eq!(g[0].title, "Dungeon Keeper Gold");

        let i = t.path().join("inst/pack1");
        fs::create_dir_all(&i).unwrap();
        fs::write(i.join("instance.cfg"), "name=Pack One\n").unwrap();
        let g = MultiMcAdapter::new(t.path().join("inst"), Some("/usr/bin/multimc".into())).scan();
        assert_eq!((g[0].title.as_str(), g[0].args.clone()), ("Pack One", vec!["-l".to_string(), "pack1".to_string()]));
        assert!(MultiMcAdapter::new(t.path().join("inst"), None).scan().is_empty());

        let pl = t.path().join("playlists");
        fs::create_dir_all(&pl).unwrap();
        let rom = t.path().join("sonic.md");
        fs::write(&rom, "").unwrap();
        fs::write(pl.join("Sega.lpl"), format!(r#"{{"items":[{{"path":{},"label":"Sonic","core_path":"/cores/genesis.so"}},{{"path":{},"label":"Undecided","core_path":"DETECT"}}]}}"#, serde_json::to_string(&rom.to_string_lossy()).unwrap(), serde_json::to_string(&rom.to_string_lossy()).unwrap())).unwrap();
        let g = RetroArchAdapter::new(vec![pl], Some("/usr/bin/retroarch".into())).scan();
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].args[0], "-L");
        assert_eq!(g[0].source, Source::Emulator);
    }
}
