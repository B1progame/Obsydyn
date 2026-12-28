//! Play time the launchers counted themselves, shown as part of a game's total.
//!
//! The counting rule (nothing is ever added twice):
//! - one launcher's own places (Minecraft instances, saved worlds) are added up per game;
//! - the same game in two launchers: the larger of the two, not the sum;
//! - the shown total is the larger of (the launcher's number) and (Obsydyn's own count + hours entered
//!   by hand), because a launcher also counts what was started through Obsydyn (done in the frontend);
//! - every counted place is remembered at its highest value, so a reset or removed launcher loses nothing.
//!
//! Imported time has no dates: it never touches limits, week graphs, streaks, quests or parents' views.
//! It belongs to the player the launcher accounts belong to (never a child or a guest).
//! Every file is only read, only the named fields; anything unreadable is skipped without a word.

use crate::{err, Shared};
use obsydyn_core::store::Store;
use obsydyn_core::{ProfileId, ProfileKind};
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// Global setting with what was seen so far, and the player's switch ("off" turns the import off).
const SEEN: &str = "playimport_seen";
const SWITCH: &str = "import_playtime";
const DAYS: &str = "playimport_days";

/// One counted place. `game` is a game id, or "title:a|b" for every library game with such a title.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Found {
    pub game: String,
    pub key: String,
    pub secs: u64,
    pub last: u64,
    pub from: String,
}

/// Where to look. A test points these at sample folders.
pub struct Roots {
    pub home: PathBuf,
    pub roaming: PathBuf,
    pub local: PathBuf,
    pub programdata: PathBuf,
    pub heroic: Vec<PathBuf>,
}

impl Roots {
    pub fn here() -> Self {
        let home = crate::sources::home();
        let var = |k: &str, or: &str| std::env::var_os(k).map(PathBuf::from).unwrap_or_else(|| home.join(or));
        Roots {
            roaming: var("APPDATA", "AppData/Roaming"),
            local: var("LOCALAPPDATA", "AppData/Local"),
            programdata: std::env::var_os("PROGRAMDATA").map(PathBuf::from).unwrap_or_default(),
            heroic: crate::sources::heroic_roots_pub(),
            home,
        }
    }
    fn flat(&self, id: &str, rest: &str) -> PathBuf { self.home.join(".var/app").join(id).join(rest) }
}

fn found(out: &mut Vec<Found>, from: &str, game: String, key: String, secs: u64, last: u64) {
    if secs > 0 { out.push(Found { game, key: format!("{from}/{key}"), secs, last, from: from.to_string() }) }
}

fn json(p: &Path) -> Option<Value> {
    if std::fs::metadata(p).ok()?.len() > 32 << 20 { return None }
    let t = std::fs::read(p).ok()?;
    serde_json::from_slice(t.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(&t)).ok()
}

fn dirs(p: &Path) -> Vec<(String, PathBuf)> {
    std::fs::read_dir(p).into_iter().flatten().flatten().filter(|e| e.path().is_dir()).map(|e| (e.file_name().to_string_lossy().into_owned(), e.path())).collect()
}

fn date(v: &Value) -> u64 { v.as_str().map(|t| crate::sources::iso_secs(&t.replace(' ', "T"))).unwrap_or(0) }

/// Read-only. Without a write-ahead log the file is opened as unchangeable, so nothing appears beside it.
fn database(p: &Path) -> Option<Connection> {
    if !p.is_file() { return None }
    let mut wal = p.as_os_str().to_owned();
    wal.push("-wal");
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    if Path::new(&wal).is_file() { return Connection::open_with_flags(p, flags).ok() }
    let path = p.to_string_lossy().replace('\\', "/").replace('%', "%25").replace('?', "%3f").replace('#', "%23");
    let lead = if path.starts_with('/') { "file:" } else { "file:/" };
    Connection::open_with_flags(format!("{lead}{path}?immutable=1"), flags | OpenFlags::SQLITE_OPEN_URI).ok()
}

/// Rows of (name, value, unix seconds) from a database; nothing when the table is not as expected.
fn rows(p: &Path, sql: &str) -> Vec<(String, f64, Value)> {
    let Some(c) = database(p) else { return Vec::new() };
    let Ok(mut st) = c.prepare(sql) else { return Vec::new() };
    let got = st.query_map([], |r| {
        let third = match r.get::<_, rusqlite::types::Value>(2)? {
            rusqlite::types::Value::Integer(i) => Value::from(i),
            rusqlite::types::Value::Text(t) => Value::from(t),
            _ => Value::Null,
        };
        Ok((r.get::<_, String>(0)?, r.get::<_, f64>(1)?, third))
    });
    got.into_iter().flatten().flatten().collect()
}

/// Modrinth App: the instances table only (the rest of that file is the account). Seconds.
fn modrinth(r: &Roots, out: &mut Vec<Found>) {
    for db in [r.roaming.join("ModrinthApp/app.db"), r.flat("com.modrinth.ModrinthApp", "data/ModrinthApp/app.db"), r.home.join(".local/share/ModrinthApp/app.db")] {
        for (id, secs, last) in rows(&db, "SELECT CAST(id AS TEXT), CAST(COALESCE(submitted_time_played, 0) + COALESCE(recent_time_played, 0) AS REAL), last_played FROM instances") {
            found(out, "Modrinth App", "app:modrinth".into(), id, secs.max(0.0) as u64, last.as_u64().unwrap_or(0));
        }
    }
}

/// Prism, MultiMC, PolyMC: instance.cfg, totalTimePlayed in seconds, lastLaunchTime in milliseconds.
fn instance_cfgs(r: &Roots, out: &mut Vec<Found>) {
    let prism = [r.roaming.join("PrismLauncher/instances"), r.home.join(".local/share/PrismLauncher/instances"), r.flat("org.prismlauncher.PrismLauncher", "data/PrismLauncher/instances")];
    let multi = [r.home.join(".local/share/multimc/instances"), r.home.join(".local/share/PolyMC/instances"), r.roaming.join("MultiMC/instances")];
    for (from, prefix, roots) in [("Prism Launcher", "mcj:", prism), ("MultiMC", "native:multimc-", multi)] {
        for (name, dir) in roots.iter().flat_map(|d| dirs(d)) {
            let cfg = std::fs::read_to_string(dir.join("instance.cfg")).unwrap_or_default();
            let val = |k: &str| cfg.lines().find_map(|l| l.strip_prefix(k)).and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0);
            found(out, from, format!("{prefix}{name}"), name.clone(), val("totalTimePlayed="), val("lastLaunchTime=") / 1000);
        }
    }
}

/// CurseForge: minecraftinstance.json, timePlayed in milliseconds.
fn curseforge(r: &Roots, out: &mut Vec<Found>) {
    for root in [r.home.join("curseforge/minecraft/Instances"), r.home.join("Documents/curseforge/minecraft/Instances")] {
        for (name, dir) in dirs(&root) {
            let Some(v) = json(&dir.join("minecraftinstance.json")) else { continue };
            let key = v["guid"].as_str().map(str::to_string).unwrap_or(name);
            found(out, "CurseForge", "app:curseforge".into(), key, v["timePlayed"].as_u64().unwrap_or(0) / 1000, date(&v["lastPlayed"]));
        }
    }
}

/// GDLauncher (Carbon): instance.json, seconds_played. FTB App: instance.json, totalPlayTime in milliseconds.
fn gdl_and_ftb(r: &Roots, out: &mut Vec<Found>) {
    for root in [r.roaming.join("gdlauncher_carbon/data/instances"), r.home.join(".local/share/gdlauncher_carbon/data/instances")] {
        for (name, dir) in dirs(&root) {
            let Some(v) = json(&dir.join("instance.json")) else { continue };
            found(out, "GDLauncher", "title:gdlauncher".into(), name, v["seconds_played"].as_u64().unwrap_or(0), date(&v["last_played"]));
        }
    }
    for root in [r.local.join(".ftba/instances"), r.home.join(".ftba/instances")] {
        for (name, dir) in dirs(&root) {
            let Some(v) = json(&dir.join("instance.json")) else { continue };
            found(out, "FTB App", "title:ftb app|ftb electron app".into(), name, v["totalPlayTime"].as_u64().unwrap_or(0) / 1000, v["lastPlayed"].as_u64().unwrap_or(0));
        }
    }
}

/// Heroic: store/timestamp.json, minutes per app name (which store is not said: every id is given).
fn heroic(r: &Roots, out: &mut Vec<Found>) {
    for root in &r.heroic {
        let Some(v) = obsydyn_adapters::heroic_read(root, "store/timestamp.json") else { continue };
        for (app, g) in v.as_object().into_iter().flatten() {
            let secs = (g["totalPlayed"].as_f64().unwrap_or(0.0).max(0.0) * 60.0) as u64;
            for s in ["epic", "gog", "native"] { found(out, "Heroic", format!("{s}:{app}"), format!("{s}:{app}"), secs, date(&g["lastPlayed"])) }
        }
    }
}

/// Lutris: hours per game.
fn lutris(r: &Roots, out: &mut Vec<Found>) {
    for db in [r.home.join(".local/share/lutris/pga.db"), r.flat("net.lutris.Lutris", "data/lutris/pga.db")] {
        for (id, hours, last) in rows(&db, "SELECT CAST(id AS TEXT), CAST(COALESCE(playtime, 0) AS REAL), lastplayed FROM games") {
            found(out, "Lutris", format!("lutris:{id}"), id, (hours.max(0.0) * 3600.0) as u64, last.as_u64().unwrap_or(0));
        }
    }
}

/// GOG Galaxy: the GameTimes table only (minutes). Its release keys also name games of connected platforms.
fn galaxy(r: &Roots, out: &mut Vec<Found>) {
    let db = r.programdata.join("GOG.com/Galaxy/storage/galaxy-2.0.db");
    for (key, mins, _) in rows(&db, "SELECT releaseKey, CAST(SUM(minutesInGame) AS REAL), NULL FROM GameTimes GROUP BY releaseKey") {
        let Some((platform, id)) = key.split_once('_') else { continue };
        let prefix = match platform { "gog" => "gog", "steam" => "steam", "epic" => "epic", "uplay" => "ubisoft", _ => continue };
        found(out, "GOG Galaxy", format!("{prefix}:{id}"), key.clone(), (mins.max(0.0) * 60.0) as u64, 0);
    }
}

/// itch: seconds_run per installed game ("cave") in butler's database.
fn itch(r: &Roots, out: &mut Vec<Found>) {
    for db in [r.roaming.join("itch/db/butler.db"), r.home.join(".config/itch/db/butler.db"), r.flat("io.itch.itch", "config/itch/db/butler.db")] {
        for (id, secs, last) in rows(&db, "SELECT id, CAST(COALESCE(seconds_run, 0) AS REAL), last_touched_at FROM caves") {
            found(out, "itch", format!("native:itch-{id}"), id, secs.max(0.0) as u64, date(&last));
        }
    }
}

/// Bottles (newer versions): playtime_totals, seconds per program.
fn bottles(r: &Roots, out: &mut Vec<Found>) {
    let slug = |s: &str| s.to_lowercase().replace(' ', "-");
    for db in [r.home.join(".local/share/bottles/process_metrics.sqlite"), r.flat("com.usebottles.bottles", "data/bottles/process_metrics.sqlite")] {
        for (names, secs, last) in rows(&db, "SELECT bottle_name || char(31) || program_name, CAST(total_seconds AS REAL), last_played FROM playtime_totals") {
            let Some((bottle, program)) = names.split_once('\u{1f}') else { continue };
            found(out, "Bottles", format!("native:bottles-{}-{}", slug(bottle), slug(program)), names.clone(), secs.max(0.0) as u64, last.as_u64().unwrap_or(0));
        }
    }
}

/// RetroArch: the runtime logs ("H:MM:SS"), matched to playlist entries the way the game list names them.
/// The log of all cores together and the per-core logs cover the same time: the larger one counts.
fn retroarch(r: &Roots, out: &mut Vec<Found>) {
    let bases = [r.roaming.join("RetroArch"), r.home.join(".config/retroarch"), r.flat("org.libretro.RetroArch", "config/retroarch"), PathBuf::from("C:/RetroArch-Win64")];
    let runtime = |p: &Path| json(p).and_then(|v| v["runtime"].as_str().map(|t| t.split(':').fold(0u64, |n, x| n.saturating_mul(60).saturating_add(x.parse().unwrap_or(0))))).unwrap_or(0);
    for base in bases {
        let lists = base.join("playlists");
        let logs = lists.join("logs");
        if !logs.is_dir() { continue }
        let cores = dirs(&logs);
        for e in std::fs::read_dir(&lists).into_iter().flatten().flatten() {
            let p = e.path();
            if p.extension().map_or(true, |x| !x.eq_ignore_ascii_case("lpl")) { continue }
            let list = e.file_name().to_string_lossy().into_owned();
            let Some(v) = json(&p) else { continue };
            for it in v["items"].as_array().into_iter().flatten() {
                let (Some(rom), Some(label)) = (it["path"].as_str(), it["label"].as_str()) else { continue };
                let file = rom.rsplit(['#', '/', '\\']).next().unwrap_or(rom);
                let Some(stem) = Path::new(file).file_stem().map(|s| s.to_string_lossy().into_owned()) else { continue };
                let log = format!("{stem}.lrtl");
                let secs = runtime(&logs.join(&log)).max(cores.iter().map(|(_, d)| runtime(&d.join(&log))).sum());
                // the same id as the RetroArch adapter makes (folder name of the playlist file + label)
                let id: String = format!("{list}-{label}").to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { '-' }).collect();
                found(out, "RetroArch", format!("emu:retroarch-{id}"), stem, secs, 0);
            }
        }
    }
}

/// Minecraft Java from the saved worlds: play_time in ticks (20 a second), older worlds call it
/// play_one_minute. A world with several players counts its most played one, and copies count once.
fn worlds(r: &Roots, out: &mut Vec<Found>) {
    let mut seen = std::collections::HashSet::new();
    for root in [r.roaming.join(".minecraft/saves"), r.home.join(".minecraft/saves"), r.flat("com.mojang.Minecraft", ".minecraft/saves")] {
        for (world, dir) in dirs(&root) {
            let mut ticks = 0;
            for stats in [dir.join("stats"), dir.join("players/stats")] {
                for f in std::fs::read_dir(stats).into_iter().flatten().flatten() {
                    let Some(v) = json(&f.path()) else { continue };
                    let c = &v["stats"]["minecraft:custom"];
                    ticks = ticks.max(c["minecraft:play_time"].as_u64().or_else(|| c["minecraft:play_one_minute"].as_u64()).unwrap_or(0));
                }
            }
            if seen.insert(ticks) { found(out, "your worlds", "title:minecraft launcher|minecraft|minecraft: java edition|minecraft java edition".into(), world, ticks / 20, 0) }
        }
    }
}

/// Everything the local files say (Steam included).
pub fn scan(r: &Roots) -> Vec<Found> {
    let mut out = Vec::new();
    for read in [modrinth, instance_cfgs, curseforge, gdl_and_ftb, heroic, lutris, galaxy, itch, bottles, retroarch, worlds] { read(r, &mut out) }
    out
}

fn steam(out: &mut Vec<Found>) {
    for (id, secs, last) in crate::sources::steam_play() { found(out, "Steam", id.clone(), id, secs, last) }
}

/// Every launcher's (game, seconds, last played), also the ones with no time: for "last played" lists.
pub fn last_played() -> Vec<(String, u64, u64)> {
    let mut v = crate::sources::steam_play();
    v.extend(scan(&Roots::here()).into_iter().filter(|f| !f.game.starts_with("title:")).map(|f| (f.game, f.secs, f.last)));
    v
}

/// Takes the new readings into what was seen before and gives the number per game:
/// (seconds, last played, launcher).
pub fn merge(seen: &mut BTreeMap<String, Found>, now: Vec<Found>) -> BTreeMap<String, (u64, u64, String)> {
    for f in now {
        match seen.get_mut(&f.key) {
            Some(o) => { o.secs = o.secs.max(f.secs); o.last = o.last.max(f.last); o.game = f.game }
            None => { seen.insert(f.key.clone(), f); }
        }
    }
    let mut per: BTreeMap<(&str, &str), (u64, u64)> = BTreeMap::new();
    for f in seen.values() {
        let e = per.entry((&f.game, &f.from)).or_default();
        e.0 = e.0.saturating_add(f.secs);
        e.1 = e.1.max(f.last);
    }
    let mut best: BTreeMap<String, (u64, u64, String)> = BTreeMap::new();
    for ((game, from), (secs, last)) in per {
        let e = best.entry(game.to_string()).or_default();
        e.1 = e.1.max(last);
        if secs > e.0 { e.0 = secs; e.2 = from.to_string() }
    }
    best
}

/// Puts "title:…" numbers on the library games with such a title.
pub fn by_title(best: BTreeMap<String, (u64, u64, String)>, games: &[(String, String)]) -> Vec<(String, u64, u64, String)> {
    let mut out: BTreeMap<String, (u64, u64, String)> = BTreeMap::new();
    for (game, v) in best {
        let ids: Vec<String> = match game.strip_prefix("title:") {
            // one entry only: two library entries of one launcher would show the same hours twice
            Some(titles) => titles.split('|').find_map(|t| games.iter().find(|(_, n)| n.trim().to_lowercase() == t)).map(|g| g.0.clone()).into_iter().collect(),
            None => vec![game],
        };
        for id in ids {
            if out.get(&id).map_or(true, |o| o.0 < v.0) { out.insert(id, v.clone()); }
        }
    }
    out.into_iter().map(|(id, (secs, last, from))| (id, secs, last, from)).collect()
}

/// Is imported time this player's? Only the owner of the launcher accounts, never a child or a guest.
fn allowed(a: &crate::App, profile: i64) -> bool {
    a.store.get_setting(Some(&ProfileId(profile)), SWITCH).ok().flatten().as_deref() != Some("off")
        && crate::konten_daten::owner(a) == Some(profile)
        && crate::familyx::may_read(a, profile)
        && !a.store.accounts().map(|x| x.is_child(profile)).unwrap_or(true)
        && a.store.list_profiles().unwrap_or_default().iter().any(|p| p.id == Some(ProfileId(profile)) && !matches!(p.kind, ProfileKind::Guest { .. }))
}

/// Imported play time for this player: (game id, seconds, last played, launcher).
#[tauri::command]
pub async fn imported_play(app: Shared<'_>, h: tauri::AppHandle, profile: i64) -> Result<Vec<(String, u64, u64, String)>, String> {
    if !allowed(&*app.lock().map_err(err)?, profile) { return Ok(Vec::new()) }
    let epic = crate::epic::file(&h).ok();
    let now = tauri::async_runtime::spawn_blocking(move || {
        let mut now = scan(&Roots::here());
        steam(&mut now);
        // Epic keeps the time on its server: only through the sign-in the person made inside Obsydyn
        for (id, secs) in epic.and_then(|f| crate::epic::playtime(&f).ok()).unwrap_or_default() {
            found(&mut now, "Epic", format!("epic:{id}"), id, secs, 0);
        }
        now
    }).await.map_err(err)?;
    let a = app.lock().map_err(err)?;
    if !allowed(&a, profile) { return Ok(Vec::new()) }
    keep(&a.store, now)
}

/// Remembers the readings and today's totals, and gives the number per library game.
fn keep(store: &Store, now: Vec<Found>) -> Result<Vec<(String, u64, u64, String)>, String> {
    let old = store.get_setting(None, SEEN).ok().flatten().unwrap_or_default();
    let mut seen: BTreeMap<String, Found> = serde_json::from_str(&old).unwrap_or_default();
    let best = merge(&mut seen, now);
    let text = serde_json::to_string(&seen).map_err(err)?;
    if text != old { store.set_setting(None, SEEN, &text).map_err(err)? }
    let games: Vec<(String, String)> = store.list_games().map_err(err)?.into_iter().map(|g| (g.id.0, g.title)).collect();
    let out = by_title(best, &games);
    let old = store.get_setting(None, DAYS).ok().flatten().unwrap_or_default();
    let mut days: History = serde_json::from_str(&old).unwrap_or_default();
    note(&mut days, &out, obsydyn_core::store::unix_now());
    let text = serde_json::to_string(&days).map_err(err)?;
    if text != old { store.set_setting(None, DAYS, &text).map_err(err)? }
    Ok(out)
}

/// What the recorder does once a day while the window is closed (without Epic, which needs the window).
pub fn snapshot(store: &Store) -> Result<(), String> {
    let mut now = scan(&Roots::here());
    steam(&mut now);
    keep(store, now).map(|_| ())
}

/// Dated totals per game: (Unix time, seconds). A line is added only when the number changed, at most one a day.
pub type History = BTreeMap<String, Vec<(i64, u64)>>;

pub fn note(days: &mut History, now_totals: &[(String, u64, u64, String)], at: i64) {
    for (game, secs, _, _) in now_totals {
        let list = days.entry(game.clone()).or_default();
        match list.last() {
            Some(&(_, s)) if *secs <= s => {}
            // the day's line grows, unless it is the game's first: that one is where counting began
            Some(&(t, _)) if list.len() > 1 && t / 86_400 == at / 86_400 => { if let Some(l) = list.last_mut() { *l = (at, *secs) } }
            _ => list.push((at, *secs)),
        }
    }
}

/// The dated totals, for the player imported time belongs to: since when they are noted, and per game.
#[tauri::command(async)]
pub fn play_history(app: Shared, profile: i64) -> Result<(i64, History), String> {
    let a = app.lock().map_err(err)?;
    if !allowed(&a, profile) { return Ok((0, History::new())) }
    let days: History = a.store.get_setting(None, DAYS).ok().flatten().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let since = days.values().filter_map(|l| l.first().map(|x| x.0)).min().unwrap_or(0);
    Ok((since, days))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(p: PathBuf, t: &str) {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, t).unwrap();
    }
    fn db(p: PathBuf, sql: &str) {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        Connection::open(p).unwrap().execute_batch(sql).unwrap();
    }
    fn roots(d: &Path) -> Roots {
        Roots { home: d.join("home"), roaming: d.join("roaming"), local: d.join("local"), programdata: d.join("pd"), heroic: vec![d.join("heroic")] }
    }
    fn get(v: &[Found], from: &str) -> Vec<(String, u64)> {
        v.iter().filter(|f| f.from == from).map(|f| (f.game.clone(), f.secs)).collect()
    }

    #[test]
    fn reads_each_launchers_sample_file() {
        let t = tempfile::tempdir().unwrap();
        let r = roots(t.path());
        db(r.roaming.join("ModrinthApp/app.db"), "CREATE TABLE instances(id TEXT, submitted_time_played INTEGER, recent_time_played INTEGER, last_played INTEGER); INSERT INTO instances VALUES('a', 100, 20, 5), ('b', 3, 0, NULL);");
        write(r.roaming.join("PrismLauncher/instances/One/instance.cfg"), "name=One\ntotalTimePlayed=7200\nlastLaunchTime=5000\n");
        write(r.roaming.join("MultiMC/instances/Two/instance.cfg"), "totalTimePlayed=60\n");
        write(r.home.join("curseforge/minecraft/Instances/P/minecraftinstance.json"), "\u{feff}{\"guid\":\"g1\",\"timePlayed\":573719250,\"lastPlayed\":\"2026-01-02T10:00:00Z\"}");
        write(r.home.join("curseforge/minecraft/Instances/Broken/minecraftinstance.json"), "{not json");
        write(r.roaming.join("gdlauncher_carbon/data/instances/x/instance.json"), r#"{"seconds_played": 90}"#);
        write(r.local.join(".ftba/instances/y/instance.json"), r#"{"totalPlayTime": 120000, "lastPlayed": 9}"#);
        write(t.path().join("heroic/store/timestamp.json"), r#"{"Sugar":{"totalPlayed":2}}"#);
        db(r.home.join(".local/share/lutris/pga.db"), "CREATE TABLE games(id INTEGER, playtime REAL, lastplayed INTEGER); INSERT INTO games VALUES(4, 1.5, 7);");
        db(r.programdata.join("GOG.com/Galaxy/storage/galaxy-2.0.db"), "CREATE TABLE GameTimes(releaseKey TEXT, userId INTEGER, minutesInGame INTEGER); INSERT INTO GameTimes VALUES('gog_1', 1, 10), ('uplay_2', 1, 1), ('psn_3', 1, 5);");
        db(r.roaming.join("itch/db/butler.db"), "CREATE TABLE caves(id TEXT, seconds_run INTEGER, last_touched_at DATETIME); INSERT INTO caves VALUES('c1', 33, '2026-01-02 10:00:00+00:00');");
        db(r.home.join(".local/share/bottles/process_metrics.sqlite"), "CREATE TABLE playtime_totals(bottle_name TEXT, program_name TEXT, total_seconds INTEGER, last_played INTEGER); INSERT INTO playtime_totals VALUES('My Games', 'Old Game', 44, 3);");
        write(r.roaming.join("RetroArch/playlists/SNES.lpl"), r#"{"items":[{"path":"C:/roms/Nice Game.sfc","label":"Nice Game"}]}"#);
        write(r.roaming.join("RetroArch/playlists/logs/Snes9x/Nice Game.lrtl"), r#"{"runtime":"1:02:03"}"#);
        write(r.roaming.join("RetroArch/playlists/logs/Nice Game.lrtl"), r#"{"runtime":"1:00:00"}"#);
        write(r.roaming.join(".minecraft/saves/W1/stats/u.json"), r#"{"stats":{"minecraft:custom":{"minecraft:play_time":2000}}}"#);
        write(r.roaming.join(".minecraft/saves/W1 copy/stats/u.json"), r#"{"stats":{"minecraft:custom":{"minecraft:play_time":2000}}}"#);
        write(r.roaming.join(".minecraft/saves/Old/stats/u.json"), r#"{"stats":{"minecraft:custom":{"minecraft:play_one_minute":400}}}"#);
        let v = scan(&r);
        assert_eq!(get(&v, "Modrinth App"), vec![("app:modrinth".into(), 120), ("app:modrinth".into(), 3)]);
        assert_eq!(get(&v, "Prism Launcher"), vec![("mcj:One".into(), 7200)]);
        assert_eq!(get(&v, "MultiMC"), vec![("native:multimc-Two".into(), 60)]);
        assert_eq!(get(&v, "CurseForge"), vec![("app:curseforge".into(), 573_719)]);
        assert_eq!(get(&v, "GDLauncher")[0].1, 90);
        assert_eq!(get(&v, "FTB App")[0].1, 120);
        assert!(get(&v, "Heroic").contains(&("epic:Sugar".into(), 120)));
        assert_eq!(get(&v, "Lutris"), vec![("lutris:4".into(), 5400)]);
        let mut g = get(&v, "GOG Galaxy");
        g.sort();
        assert_eq!(g, vec![("gog:1".into(), 600), ("ubisoft:2".into(), 60)]);
        assert_eq!(get(&v, "itch"), vec![("native:itch-c1".into(), 33)]);
        assert_eq!(get(&v, "Bottles"), vec![("native:bottles-my-games-old-game".into(), 44)]);
        assert_eq!(get(&v, "RetroArch"), vec![("emu:retroarch-snes-lpl-nice-game".to_string(), 3723)]);
        let mut w: Vec<u64> = get(&v, "your worlds").into_iter().map(|x| x.1).collect();
        w.sort();
        assert_eq!(w, vec![20, 100]);
        // nothing was created beside a database that had no log of its own
        assert_eq!(std::fs::read_dir(r.roaming.join("ModrinthApp")).unwrap().count(), 1);
    }

    fn f(game: &str, key: &str, secs: u64, from: &str) -> Found {
        Found { game: game.into(), key: key.into(), secs, last: 0, from: from.into() }
    }

    #[test]
    fn nothing_is_counted_twice_and_nothing_is_lost() {
        let mut seen = BTreeMap::new();
        let total = |m: BTreeMap<String, (u64, u64, String)>, g: &str| m[g].0;
        // two instances of one launcher add up
        let m = merge(&mut seen, vec![f("app:modrinth", "m/a", 100, "Modrinth App"), f("app:modrinth", "m/b", 50, "Modrinth App")]);
        assert_eq!(total(m, "app:modrinth"), 150);
        // the launcher's number grows: it replaces, it is not added
        let m = merge(&mut seen, vec![f("app:modrinth", "m/a", 130, "Modrinth App")]);
        assert_eq!(total(m, "app:modrinth"), 180);
        // reset, reinstalled or gone: the highest stays
        let m = merge(&mut seen, vec![f("app:modrinth", "m/a", 5, "Modrinth App")]);
        assert_eq!(total(m, "app:modrinth"), 180);
        assert_eq!(total(merge(&mut seen, vec![]), "app:modrinth"), 180);
        // one game in two launchers: the larger
        let m = merge(&mut seen, vec![f("gog:1", "h/1", 500, "Heroic"), f("gog:1", "g/1", 700, "GOG Galaxy")]);
        assert_eq!(m["gog:1"], (700, 0, "GOG Galaxy".into()));
    }

    #[test]
    fn totals_are_noted_once_a_day_and_the_first_stays() {
        let t = |s: u64| vec![("g".to_string(), s, 0, "Steam".to_string())];
        let mut h = History::new();
        note(&mut h, &t(100), 10);
        note(&mut h, &t(100), 90_000);
        note(&mut h, &t(150), 90_100);
        note(&mut h, &t(170), 90_200);
        note(&mut h, &t(160), 200_000);
        assert_eq!(h["g"], vec![(10, 100), (90_200, 170)]);
        note(&mut h, &t(200), 200_000);
        assert_eq!(h["g"].len(), 3);
    }

    #[test]
    fn a_title_goes_to_one_library_entry() {
        let best = BTreeMap::from([("title:minecraft launcher|minecraft".to_string(), (60, 0, "your worlds".to_string()))]);
        let games = vec![("x:1".to_string(), "Minecraft".to_string()), ("x:2".to_string(), "Minecraft Launcher".to_string())];
        assert_eq!(by_title(best, &games), vec![("x:2".to_string(), 60, 0, "your worlds".to_string())]);
    }

    /// Hours per launcher on this PC (numbers only): cargo test ... -- --ignored --nocapture
    #[test]
    #[ignore]
    fn hours_on_this_pc() {
        let mut v = scan(&Roots::here());
        steam(&mut v);
        let mut per: BTreeMap<String, (u64, usize)> = BTreeMap::new();
        for f in v { let e = per.entry(f.from).or_default(); e.0 += f.secs; e.1 += 1; }
        for (from, (s, n)) in per { println!("{from}: {:.1} h in {n} places", s as f64 / 3600.0) }
    }
}
