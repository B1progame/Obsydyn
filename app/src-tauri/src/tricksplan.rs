//! Which Windows folder ("prefix"), which Wine or Proton and which tool belong to a game, whoever starts it.
//! One pure function, `choose`, answers for every kind of game, or says plainly why it cannot (or that the
//! game has no such section at all). Launcher settings are read only for the one game asked about:
//! Heroic `GamesConfig/<app>.json` (`winePrefix`, `wineVersion {bin, type}`; Heroic's `GameSettings`),
//! Lutris `pga.db` (`games.configpath`, `games.runner`) and `config/lutris/games/<configpath>.yml`
//! (`game: prefix`, `wine: version`), Bottles `bottles/<bottle>/bottle.yml` (`Name`, `Runner`) with the
//! runner builds in `runners/<Runner>/bin/wine`, Steam `compatdata/<appid>` (a shortcut's id is the high half of
//! the long id `shortcuts.vdf` gives). No account, token or login file is opened.

use crate::tricks::steam_compat;
use std::path::{Path, PathBuf};

pub struct GameInfo { pub id: String, pub source: String, pub native_id: String, pub exe: Option<PathBuf> }

pub struct LutrisRoot { pub data: PathBuf, pub config: PathBuf, pub flatpak: bool }

pub struct Env {
    /// Obsydyn's own `prefixes` folder
    pub prefixes: PathBuf,
    /// Steam's `steamapps` folders
    pub steam_libs: Vec<PathBuf>,
    pub heroic_roots: Vec<PathBuf>,
    pub lutris: Vec<LutrisRoot>,
    /// Bottles data folders (hold `bottles/` and `runners/`)
    pub bottles: Vec<PathBuf>,
    pub home: PathBuf,
    pub umu: bool,
    pub winetricks: bool,
    pub wine: bool,
    pub protontricks: bool,
    /// a Proton Obsydyn would start Windows games with exists (when umu-launcher is missing)
    pub direct_proton: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Runner {
    /// `umu-run winetricks` with this Proton (None: the game's own choice, or umu's)
    Umu { prefix: PathBuf, proton: Option<String> },
    /// protontricks with the app id
    Steam { appid: String, prefix: PathBuf },
    /// winetricks with this Wine build (None: the system's `wine`)
    Wine { prefix: PathBuf, wine: Option<PathBuf> },
}

#[derive(Debug, Clone, PartialEq)]
pub struct Plan { pub who: &'static str, pub runner: Runner }

#[derive(Debug, Clone, PartialEq)]
pub enum No {
    /// this kind of game has no such section (emulated games, native Linux games, apps ...)
    Hidden,
    /// not now: the reason as a code the screen puts into words
    Why(&'static str),
    /// not safe from here: the launcher's own settings do it. (launcher, reason code, runs as a Flatpak)
    Launcher(&'static str, &'static str, bool),
}

fn ok_proton(s: &str) -> bool { s.contains("GE-Proton") || s.contains("UMU-Proton") }

/// `key: value` at the given indent inside a top-level `section:` of a simple YAML file.
pub fn yaml_value(text: &str, section: &str, key: &str) -> Option<String> {
    let mut inside = false;
    for l in text.lines() {
        let t = l.trim_end();
        if t.trim().is_empty() || t.trim_start().starts_with('#') { continue }
        let indent = t.len() - t.trim_start().len();
        if indent == 0 { inside = t.trim() == format!("{section}:"); continue }
        if inside {
            if let Some(v) = t.trim().strip_prefix(&format!("{key}:")) {
                let v = v.trim().trim_matches(|c| c == '"' || c == '\'');
                return (!v.is_empty()).then(|| v.to_string());
            }
        }
    }
    None
}

fn expand(p: &str, home: &Path) -> PathBuf {
    match p.strip_prefix("~/") { Some(r) => home.join(r), None => if p == "~" { home.to_path_buf() } else { PathBuf::from(p) } }
}

fn steam_plan(libs: &[PathBuf], appid: &str, who: &'static str, pt: bool) -> Result<Plan, No> {
    let prefix = steam_compat(libs, appid).ok_or(No::Why("no_prefix"))?;
    if !pt { return Err(No::Why("no_protontricks")) }
    Ok(Plan { who, runner: Runner::Steam { appid: appid.to_string(), prefix } })
}

/// A Wine or Proton build a launcher chose: Proton goes through umu (GE-Proton or UMU-Proton only, because
/// only those bring winetricks), a Wine build through winetricks with that build.
fn build_plan(who: &'static str, launcher: &'static str, flat: bool, prefix: PathBuf, kind: &str, bin: Option<PathBuf>, e: &Env) -> Result<Plan, No> {
    if prefix.as_os_str().is_empty() { return Err(No::Launcher(launcher, "no_prefix", flat)) }
    if !prefix.is_dir() { return Err(No::Why("no_prefix_launcher")) }
    match kind {
        "proton" => {
            let dir = bin.as_deref().and_then(|b| b.parent()).map(|p| p.to_path_buf()).ok_or(No::Launcher(launcher, "no_runner", flat))?;
            if !ok_proton(&dir.to_string_lossy()) { return Err(No::Launcher(launcher, "valve_proton", flat)) }
            if !e.umu { return Err(No::Why("umu_missing")) }
            Ok(Plan { who, runner: Runner::Umu { prefix, proton: Some(dir.to_string_lossy().to_string()) } })
        }
        "wine" => {
            if !e.winetricks { return Err(No::Why("no_winetricks")) }
            match bin {
                Some(b) if b.is_file() => Ok(Plan { who, runner: Runner::Wine { prefix, wine: Some(b) } }),
                Some(_) => Err(No::Launcher(launcher, "no_runner", flat)),
                None => if e.wine { Ok(Plan { who, runner: Runner::Wine { prefix, wine: None } }) } else { Err(No::Why("no_tools")) },
            }
        }
        _ => Err(No::Launcher(launcher, "not_possible", flat)),
    }
}

fn heroic(g: &GameInfo, e: &Env) -> Result<Plan, No> {
    let app = g.native_id.splitn(3, ':').nth(2).unwrap_or("");
    if app.is_empty() || !app.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.')) { return Err(No::Hidden) }
    for r in e.heroic_roots.iter().filter(|r| r.is_dir()) {
        let flat = r.to_string_lossy().contains("com.heroicgameslauncher");
        let Ok(text) = std::fs::read_to_string(r.join("GamesConfig").join(format!("{app}.json"))) else { continue };
        let v: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
        let s = &v[app];
        let prefix = s["winePrefix"].as_str().map(|p| expand(p, &e.home)).unwrap_or_default();
        let wv = &s["wineVersion"];
        let kind = wv["type"].as_str().unwrap_or("");
        let bin = wv["bin"].as_str().map(|b| expand(b, &e.home));
        return build_plan("heroic", "heroic", flat, prefix, kind, bin, e);
    }
    // Heroic has not written this game's settings: it was never started there
    Err(No::Launcher("heroic", "no_settings", e.heroic_roots.iter().any(|r| r.to_string_lossy().contains("com.heroicgameslauncher") && r.is_dir())))
}

fn lutris(g: &GameInfo, e: &Env) -> Result<Plan, No> {
    let rest = g.native_id.strip_prefix("lutris:").unwrap_or("");
    let (flat, id) = match rest.strip_prefix('f') { Some(i) => (true, i), None => (false, rest) };
    let Ok(id) = id.parse::<i64>() else { return Err(No::Hidden) };
    let Some(root) = e.lutris.iter().find(|r| r.flatpak == flat) else { return Err(No::Hidden) };
    let row = rusqlite::Connection::open_with_flags(root.data.join("pga.db"), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX).ok()
        .and_then(|c| c.query_row("SELECT COALESCE(configpath, ''), COALESCE(runner, '') FROM games WHERE id = ?1", [id], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))).ok());
    let Some((cfgpath, runner)) = row else { return Err(No::Hidden) };
    if runner != "wine" { return Err(No::Hidden) }
    if cfgpath.is_empty() || cfgpath.contains(['/', '\\']) || cfgpath.starts_with('.') { return Err(No::Launcher("lutris", "no_settings", flat)) }
    let text = std::fs::read_to_string(root.config.join("games").join(format!("{cfgpath}.yml"))).map_err(|_| No::Launcher("lutris", "no_settings", flat))?;
    let prefix = yaml_value(&text, "game", "prefix").map(|p| expand(&p, &e.home)).unwrap_or_default();
    let version = yaml_value(&text, "wine", "version").unwrap_or_default();
    if prefix.as_os_str().is_empty() { return Err(No::Launcher("lutris", "no_prefix", flat)) }
    if version.is_empty() || version.contains(['/', '\\']) { return build_plan("lutris", "lutris", flat, prefix, "wine", None, e) }
    let wine = root.data.join("runners/wine").join(&version).join("bin/wine");
    if wine.is_file() { return build_plan("lutris", "lutris", flat, prefix, "wine", Some(wine), e) }
    let proton = root.data.join("runners/proton").join(&version).join("proton");
    if proton.is_file() { return build_plan("lutris", "lutris", flat, prefix, "proton", Some(proton), e) }
    Err(No::Launcher("lutris", "no_runner", flat))
}

fn bottles(g: &GameInfo, e: &Env) -> Result<Plan, No> {
    let name = g.native_id.strip_prefix("bottles:").unwrap_or("");
    if name.is_empty() { return Err(No::Hidden) }
    for root in &e.bottles {
        let flat = root.to_string_lossy().contains("com.usebottles.bottles");
        for d in std::fs::read_dir(root.join("bottles")).into_iter().flatten().flatten() {
            let Ok(text) = std::fs::read_to_string(d.path().join("bottle.yml")) else { continue };
            let n = text.lines().find_map(|l| l.strip_prefix("Name:")).map(|v| v.trim().trim_matches(|c| c == '"' || c == '\'').to_string()).unwrap_or_default();
            if n != name { continue }
            let runner = text.lines().find_map(|l| l.strip_prefix("Runner:")).map(|v| v.trim().trim_matches(|c| c == '"' || c == '\'').to_string()).unwrap_or_default();
            let prefix = d.path();
            if runner.is_empty() || runner.contains(['/', '\\']) { return Err(No::Launcher("bottles", "no_runner", flat)) }
            // Bottles' own marker for the system's Wine
            if runner.starts_with("sys-") { return build_plan("bottles", "bottles", flat, prefix, "wine", None, e) }
            let dir = root.join("runners").join(&runner);
            if dir.join("bin/wine").is_file() { return build_plan("bottles", "bottles", flat, prefix, "wine", Some(dir.join("bin/wine")), e) }
            if dir.join("proton").is_file() { return build_plan("bottles", "bottles", flat, prefix, "proton", Some(dir.join("proton")), e) }
            return Err(No::Launcher("bottles", "no_runner", flat));
        }
    }
    Err(No::Launcher("bottles", "no_settings", e.bottles.iter().any(|r| r.to_string_lossy().contains("com.usebottles.bottles") && r.join("bottles").is_dir())))
}

/// The one decision. Prefix, runner and tool for a game, or why not.
pub fn choose(g: &GameInfo, e: &Env) -> Result<Plan, No> {
    let n = g.native_id.as_str();
    if n.starts_with("heroic:") { return heroic(g, e) }
    if n.starts_with("lutris:") { return lutris(g, e) }
    if n.starts_with("bottles:") { return bottles(g, e) }
    if let Some(gid) = n.strip_prefix("steamsc:") {
        // the long id of a shortcut holds its app id in the high 32 bits
        let id = gid.parse::<u64>().map_err(|_| No::Hidden)? >> 32;
        return steam_plan(&e.steam_libs, &id.to_string(), "steamshortcut", e.protontricks);
    }
    if let Some(app) = g.id.strip_prefix("steam:") { return steam_plan(&e.steam_libs, app, "steam", e.protontricks) }
    // started by Obsydyn itself: added by hand, found in a folder, a Windows program
    let windows = g.exe.as_deref().is_some_and(|p| p.extension().is_some_and(|x| { let x = x.to_string_lossy().to_lowercase(); x == "exe" || x == "bat" || x == "msi" }));
    if g.source != "native" || !windows { return Err(No::Hidden) }
    let prefix = crate::umu::prefix_dir(&e.prefixes, &g.id);
    if e.umu { return Ok(Plan { who: "obsydyn", runner: Runner::Umu { prefix, proton: None } }) }
    if e.direct_proton { return Err(No::Why("umu_missing")) }
    if !e.wine { return Err(No::Why("no_tools")) }
    if !e.winetricks { return Err(No::Why("no_winetricks")) }
    Ok(Plan { who: "obsydyn", runner: Runner::Wine { prefix, wine: None } })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env(d: &Path) -> Env {
        Env { prefixes: d.join("prefixes"), steam_libs: vec![d.join("steam/steamapps")], heroic_roots: vec![d.join("heroic"), d.join("flat/com.heroicgameslauncher.hgl/config/heroic")],
            lutris: vec![LutrisRoot { data: d.join("lutris/data"), config: d.join("lutris/config"), flatpak: false }, LutrisRoot { data: d.join("lflat/data"), config: d.join("lflat/config"), flatpak: true }],
            bottles: vec![d.join("bottles"), d.join("flat/com.usebottles.bottles/data/bottles")], home: d.join("home"), umu: true, winetricks: true, wine: true, protontricks: true, direct_proton: false }
    }
    fn game(id: &str, source: &str, native: &str, exe: Option<&str>) -> GameInfo { GameInfo { id: id.into(), source: source.into(), native_id: native.into(), exe: exe.map(PathBuf::from) } }
    fn put(p: PathBuf, text: &str) { std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(p, text).unwrap() }

    #[test]
    fn games_started_by_obsydyn_use_umu_in_their_own_prefix_even_before_it_exists() {
        let d = tempfile::tempdir().unwrap();
        let e = env(d.path());
        for id in ["native:custom:a-1", "native:folder:b-2"] {
            let p = choose(&game(id, "native", "", Some("/g/Game.exe")), &e).unwrap();
            assert_eq!(p.who, "obsydyn");
            assert_eq!(p.runner, Runner::Umu { prefix: crate::umu::prefix_dir(&e.prefixes, id), proton: None });
        }
        // no umu: plain Wine with winetricks, or the reason
        let mut w = env(d.path()); w.umu = false;
        assert!(matches!(choose(&game("native:custom:a", "native", "", Some("/g/Game.exe")), &w).unwrap().runner, Runner::Wine { wine: None, .. }));
        w.winetricks = false;
        assert_eq!(choose(&game("native:custom:a", "native", "", Some("/g/Game.exe")), &w), Err(No::Why("no_winetricks")));
        w.winetricks = true; w.direct_proton = true;
        assert_eq!(choose(&game("native:custom:a", "native", "", Some("/g/Game.exe")), &w), Err(No::Why("umu_missing")));
        w.direct_proton = false; w.wine = false;
        assert_eq!(choose(&game("native:custom:a", "native", "", Some("/g/Game.exe")), &w), Err(No::Why("no_tools")));
    }

    #[test]
    fn emulated_native_and_app_games_have_no_section() {
        let d = tempfile::tempdir().unwrap();
        let e = env(d.path());
        assert_eq!(choose(&game("emu:1", "emu", "", Some("/r/game.iso")), &e), Err(No::Hidden));
        assert_eq!(choose(&game("native:x", "native", "", Some("/g/game.x86_64")), &e), Err(No::Hidden));
        assert_eq!(choose(&game("app:1", "app", "", Some("/usr/bin/app")), &e), Err(No::Hidden));
        assert_eq!(choose(&game("mcj:1", "mcj", "", None), &e), Err(No::Hidden));
        assert_eq!(choose(&game("xbox:1", "xbox", "", None), &e), Err(No::Hidden));
    }

    #[test]
    fn steam_games_and_shortcuts_use_protontricks_with_their_compatdata() {
        let d = tempfile::tempdir().unwrap();
        let e = env(d.path());
        let compat = |id: &str| d.path().join("steam/steamapps/compatdata").join(id);
        assert_eq!(choose(&game("steam:620", "steam", "620", None), &e), Err(No::Why("no_prefix")));
        std::fs::create_dir_all(compat("620").join("pfx")).unwrap();
        assert_eq!(choose(&game("steam:620", "steam", "620", None), &e).unwrap(), Plan { who: "steam", runner: Runner::Steam { appid: "620".into(), prefix: compat("620") } });
        // a shortcut: long id = (app id << 32) | 0x02000000
        let appid: u64 = 2_931_025_216;
        let gid = (appid << 32) | 0x0200_0000;
        std::fs::create_dir_all(compat(&appid.to_string()).join("pfx")).unwrap();
        let p = choose(&game("native:steamsc1", "native", &format!("steamsc:{gid}"), Some("/g/x.exe")), &e).unwrap();
        assert_eq!(p, Plan { who: "steamshortcut", runner: Runner::Steam { appid: appid.to_string(), prefix: compat(&appid.to_string()) } });
        let mut n = env(d.path()); n.protontricks = false;
        assert_eq!(choose(&game("steam:620", "steam", "620", None), &n), Err(No::Why("no_protontricks")));
    }

    #[test]
    fn heroic_with_ge_proton_goes_through_umu_with_its_prefix_and_proton() {
        let d = tempfile::tempdir().unwrap();
        let e = env(d.path());
        let pfx = d.path().join("Games/Heroic/Prefixes/default/Hades");
        std::fs::create_dir_all(&pfx).unwrap();
        let ge = d.path().join("heroic/tools/proton/GE-Proton10-3");
        put(d.path().join("heroic/GamesConfig/Sugar.json"), &format!(r#"{{"version":"v0","explicit":true,"Sugar":{{"winePrefix":"{}","wineVersion":{{"bin":"{}/proton","name":"GE-Proton10-3","type":"proton"}}}}}}"#, pfx.to_string_lossy().replace('\\', "/"), ge.to_string_lossy().replace('\\', "/")));
        let p = choose(&game("epic:Sugar", "epic", "heroic:legendary:Sugar", None), &e).unwrap();
        assert_eq!(p.who, "heroic");
        match p.runner { Runner::Umu { prefix, proton } => { assert_eq!(prefix, pfx); assert!(proton.unwrap().ends_with("GE-Proton10-3")) } r => panic!("{r:?}") }
        // never started in Heroic: no settings file yet
        assert_eq!(choose(&game("epic:New", "epic", "heroic:legendary:New", None), &e), Err(No::Launcher("heroic", "no_settings", false)));
        // Valve's Proton has no winetricks
        put(d.path().join("heroic/GamesConfig/Valve.json"), &format!(r#"{{"Valve":{{"winePrefix":"{}","wineVersion":{{"bin":"/x/Proton 9.0/proton","type":"proton"}}}}}}"#, pfx.to_string_lossy().replace('\\', "/")));
        assert_eq!(choose(&game("gog:Valve", "gog", "heroic:gog:Valve", None), &e), Err(No::Launcher("heroic", "valve_proton", false)));
    }

    #[test]
    fn heroic_with_a_wine_build_uses_that_build_through_winetricks() {
        let d = tempfile::tempdir().unwrap();
        let e = env(d.path());
        let pfx = d.path().join("pfx");
        std::fs::create_dir_all(&pfx).unwrap();
        let wine = d.path().join("heroic/tools/wine/Wine-GE-8/bin/wine");
        put(wine.clone(), "");
        put(d.path().join("heroic/GamesConfig/W.json"), &format!(r#"{{"W":{{"winePrefix":"{}","wineVersion":{{"bin":"{}","type":"wine"}}}}}}"#, pfx.to_string_lossy().replace('\\', "/"), wine.to_string_lossy().replace('\\', "/")));
        assert_eq!(choose(&game("epic:W", "epic", "heroic:legendary:W", None), &e).unwrap().runner, Runner::Wine { prefix: pfx.clone(), wine: Some(wine) });
        // a prefix that is not there yet, and a build that is gone
        put(d.path().join("heroic/GamesConfig/Gone.json"), r#"{"Gone":{"winePrefix":"/nope/x","wineVersion":{"bin":"/nope/wine","type":"wine"}}}"#);
        assert_eq!(choose(&game("epic:Gone", "epic", "heroic:legendary:Gone", None), &e), Err(No::Why("no_prefix_launcher")));
        put(d.path().join("heroic/GamesConfig/Cx.json"), &format!(r#"{{"Cx":{{"winePrefix":"{}","wineVersion":{{"bin":"/x","type":"crossover"}}}}}}"#, pfx.to_string_lossy().replace('\\', "/")));
        assert_eq!(choose(&game("epic:Cx", "epic", "heroic:legendary:Cx", None), &e), Err(No::Launcher("heroic", "not_possible", false)));
        // an app name that could climb out of the config folder is not looked up
        assert_eq!(choose(&game("epic:x", "epic", "heroic:legendary:../x", None), &e), Err(No::Hidden));
    }

    #[test]
    fn lutris_reads_only_its_own_game_row_and_config() {
        let d = tempfile::tempdir().unwrap();
        let e = env(d.path());
        let db = d.path().join("lutris/data/pga.db");
        std::fs::create_dir_all(db.parent().unwrap()).unwrap();
        let c = rusqlite::Connection::open(&db).unwrap();
        c.execute_batch("CREATE TABLE games (id INTEGER PRIMARY KEY, name TEXT, runner TEXT, configpath TEXT); INSERT INTO games VALUES (1, 'A', 'wine', 'a-1700000000'); INSERT INTO games VALUES (2, 'B', 'linux', 'b-1'); INSERT INTO games VALUES (3, 'C', 'wine', 'c-1');").unwrap();
        drop(c);
        let pfx = d.path().join("Games/a");
        std::fs::create_dir_all(&pfx).unwrap();
        let wine = d.path().join("lutris/data/runners/wine/lutris-9.7-x86_64/bin/wine");
        put(wine.clone(), "");
        put(d.path().join("lutris/config/games/a-1700000000.yml"), &format!("game:\n  exe: /x/a.exe\n  prefix: {}\nwine:\n  version: lutris-9.7-x86_64\n  dxvk: true\n", pfx.to_string_lossy().replace('\\', "/")));
        assert_eq!(choose(&game("lutris:1", "lutris", "lutris:1", None), &e).unwrap(), Plan { who: "lutris", runner: Runner::Wine { prefix: pfx.clone(), wine: Some(wine) } });
        // a native Linux Lutris game has no section; a game whose config is missing sends to Lutris
        assert_eq!(choose(&game("lutris:2", "lutris", "lutris:2", None), &e), Err(No::Hidden));
        assert_eq!(choose(&game("lutris:3", "lutris", "lutris:3", None), &e), Err(No::Launcher("lutris", "no_settings", false)));
        // a Proton build under Lutris goes through umu when it is GE-Proton
        let ge = d.path().join("lutris/data/runners/proton/GE-Proton9-5/proton");
        put(ge, "");
        put(d.path().join("lutris/config/games/c-1.yml"), &format!("game:\n  prefix: {}\nwine:\n  version: GE-Proton9-5\n", pfx.to_string_lossy().replace('\\', "/")));
        assert!(matches!(choose(&game("lutris:3", "lutris", "lutris:3", None), &e).unwrap().runner, Runner::Umu { .. }));
        assert_eq!(yaml_value("game:\n  prefix: '~/x'\nwine:\n  prefix: other\n", "game", "prefix").as_deref(), Some("~/x"));
        assert_eq!(yaml_value("game:\n  exe: a\n", "wine", "version"), None);
    }

    #[test]
    fn bottles_use_the_bottle_folder_and_its_runner() {
        let d = tempfile::tempdir().unwrap();
        let e = env(d.path());
        let bottle = d.path().join("bottles/bottles/Gaming");
        put(bottle.join("bottle.yml"), "Name: Gaming\nPath: Gaming\nRunner: soda-9.0-1\n");
        let wine = d.path().join("bottles/runners/soda-9.0-1/bin/wine");
        put(wine.clone(), "");
        assert_eq!(choose(&game("native:bottles-gaming-x", "native", "bottles:Gaming", Some("bottles-cli")), &e).unwrap(), Plan { who: "bottles", runner: Runner::Wine { prefix: bottle.clone(), wine: Some(wine) } });
        put(d.path().join("bottles/bottles/Sys/bottle.yml"), "Name: Sys\nRunner: sys-wine-9.0\n");
        assert!(matches!(choose(&game("native:b", "native", "bottles:Sys", None), &e).unwrap().runner, Runner::Wine { wine: None, .. }));
        put(d.path().join("bottles/bottles/Gone/bottle.yml"), "Name: Gone\nRunner: soda-1\n");
        assert_eq!(choose(&game("native:b", "native", "bottles:Gone", None), &e), Err(No::Launcher("bottles", "no_runner", false)));
        assert_eq!(choose(&game("native:b", "native", "bottles:Nobody", None), &e), Err(No::Launcher("bottles", "no_settings", false)));
    }
}
